package io.github.llenoxinn.taptap.android.uplink

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import io.github.llenoxinn.taptap.android.mesh.MeshRuntime
import io.github.llenoxinn.taptap.mesh.ReceiveOutcome
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

data class UplinkConfig(
    val url: String = "",
    val anonKey: String = "",
)

data class UplinkSyncState(
    val syncing: Boolean = false,
    val lastSyncAt: Long? = null,
    val lastAcceptedReplies: Int = 0,
    val lastError: String? = null,
)

class UplinkCoordinator(
    private val runtime: MeshRuntime,
    private val client: UplinkClient,
    private val configProvider: () -> UplinkConfig,
    private val hasValidatedInternet: () -> Boolean,
    private val scope: CoroutineScope,
    private val pollIntervalMs: Long = 30_000L,
) {
    private val syncMutex = Mutex()
    private val _state = MutableStateFlow(UplinkSyncState())
    val state: StateFlow<UplinkSyncState> = _state.asStateFlow()

    private var loopJob: Job? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    fun start(context: Context? = null) {
        if (loopJob != null) return
        context?.let(::registerConnectivityObserver)
        loopJob = scope.launch {
            launch {
                runtime.activityPulse.collect {
                    if (hasValidatedInternet()) syncOnce()
                }
            }
            while (isActive) {
                if (hasValidatedInternet()) {
                    syncOnce()
                }
                delay(pollIntervalMs)
            }
        }
    }

    fun stop(context: Context? = null) {
        loopJob?.cancel()
        loopJob = null
        val cb = networkCallback ?: return
        networkCallback = null
        val cm = context?.getSystemService(ConnectivityManager::class.java)
        runCatching { cm?.unregisterNetworkCallback(cb) }
    }

    fun triggerNow() {
        scope.launch { syncOnce() }
    }

    suspend fun syncOnce(): Int = syncMutex.withLock {
        val cfg = configProvider()
        if (cfg.url.isBlank()) return@withLock 0

        val batch = runtime.runSerialized { it.uplinkBatch() }
        if (batch.envelopes.isEmpty() && batch.summary.isEmpty()) return@withLock 0

        _state.update { it.copy(syncing = true, lastError = null) }
        val res = client.upload(cfg.url, cfg.anonKey, batch)
        return@withLock res.fold(
            onSuccess = { result ->
                val outcomes = runtime.runSerialized { it.applyUplinkResult(result) }
                val accepted = outcomes.count { it is ReceiveOutcome.Accepted }
                _state.update {
                    it.copy(
                        syncing = false,
                        lastSyncAt = runtime.clock.now(),
                        lastAcceptedReplies = accepted,
                        lastError = null,
                    )
                }
                accepted
            },
            onFailure = { err ->
                _state.update {
                    it.copy(
                        syncing = false,
                        lastError = err.message ?: err.javaClass.simpleName,
                    )
                }
                0
            },
        )
    }

    private fun registerConnectivityObserver(context: Context) {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return
        val req = NetworkRequest.Builder()
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            .build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                triggerNow()
            }

            override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
                if (networkCapabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                    triggerNow()
                }
            }
        }
        networkCallback = cb
        runCatching { cm.registerNetworkCallback(req, cb) }
    }

    companion object {
        fun isInternetValidated(context: Context): Boolean {
            val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
            val active = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(active) ?: return false
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
        }
    }
}
