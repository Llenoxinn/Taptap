package io.github.llenoxinn.taptap.android

import android.app.Application
import io.github.llenoxinn.taptap.android.crypto.DeviceIdentity
import io.github.llenoxinn.taptap.android.crypto.KeystoreSeedStore
import io.github.llenoxinn.taptap.android.crypto.PinnedServerKeys
import io.github.llenoxinn.taptap.android.crypto.SodiumAndroidCrypto
import io.github.llenoxinn.taptap.android.db.TaptapDatabase
import io.github.llenoxinn.taptap.android.mesh.AndroidLocationProvider
import io.github.llenoxinn.taptap.android.mesh.MeshRuntime
import io.github.llenoxinn.taptap.android.mesh.PrefsStore
import io.github.llenoxinn.taptap.android.service.AutoRelayScheduler
import io.github.llenoxinn.taptap.android.service.SoakBatteryLog
import io.github.llenoxinn.taptap.android.uplink.UplinkClient
import io.github.llenoxinn.taptap.android.uplink.UplinkConfig
import io.github.llenoxinn.taptap.android.uplink.UplinkCoordinator
import io.github.llenoxinn.taptap.mesh.Clock
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.security.SecureRandom
import kotlin.random.asKotlinRandom

data class RelayStatus(
    val running: Boolean = false,
    val radioActive: Boolean = false,
    val lowBattery: Boolean = false,
    val lastError: String? = null,
)

class TaptapApp : Application() {
    val prefsStore: PrefsStore by lazy { PrefsStore(this) }
    val soakBatteryLog: SoakBatteryLog by lazy { SoakBatteryLog(this) }
    val database: TaptapDatabase by lazy { TaptapDatabase.open(this) }
    val crypto: SodiumAndroidCrypto by lazy { SodiumAndroidCrypto() }
    val locationProvider: AndroidLocationProvider by lazy { AndroidLocationProvider(this) }

    val identity: DeviceIdentity by lazy {
        DeviceIdentity(crypto, KeystoreSeedStore(this))
    }

    val meshRuntime: MeshRuntime by lazy {
        MeshRuntime(
            db = database,
            crypto = crypto,
            identityKeys = identity.keypair,
            keyring = PinnedServerKeys.keyring(),
            clock = object : Clock {
                override fun now(): Long = System.currentTimeMillis() / 1000L
            },
            random = SecureRandom().asKotlinRandom(),
            locationProvider = locationProvider,
        )
    }

    private val appScope = CoroutineScope(Dispatchers.Default + SupervisorJob())

    val uplinkCoordinator: UplinkCoordinator by lazy {
        UplinkCoordinator(
            runtime = meshRuntime,
            client = UplinkClient(),
            configProvider = {
                val p = prefsStore.state.value
                UplinkConfig(url = p.intakeUrl, anonKey = p.intakeApiKey)
            },
            hasValidatedInternet = { UplinkCoordinator.isInternetValidated(this) },
            scope = appScope,
        )
    }

    private val _relayStatus = MutableStateFlow(RelayStatus())
    val relayStatus: StateFlow<RelayStatus> = _relayStatus.asStateFlow()

    override fun onCreate() {
        super.onCreate()
        runCatching { AutoRelayScheduler.ensureScheduled(this) }
        if (prefsStore.state.value.intakeUrl.isNotBlank()) {
            uplinkCoordinator.start(this)
        }
    }

    fun updateRelayStatus(transform: (RelayStatus) -> RelayStatus) {
        _relayStatus.update(transform)
    }
}
