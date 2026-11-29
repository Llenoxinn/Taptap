package io.github.llenoxinn.taptap.android.service

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import io.github.llenoxinn.taptap.android.MainActivity
import io.github.llenoxinn.taptap.android.R
import io.github.llenoxinn.taptap.android.TaptapApp
import io.github.llenoxinn.taptap.android.mesh.PrefsStore
import io.github.llenoxinn.taptap.android.ui.PermissionsHelper
import io.github.llenoxinn.taptap.android.uplink.UplinkCoordinator
import java.util.concurrent.TimeUnit

enum class AutoRelayOutcome {
    NO_ACTION,
    STARTED_RELAY,
    START_BLOCKED,
}

object AutoRelayRunner {
    private const val CHANNEL_ID = "taptap_auto_relay"
    const val NOTIF_ID = 1002

    fun run(
        context: Context,
        prefsStore: PrefsStore,
        hasValidatedInternet: () -> Boolean,
        isRelayRunning: () -> Boolean,
        hasNearbyPermission: () -> Boolean,
        nowSec: () -> Long,
        startRelay: () -> Unit,
    ): AutoRelayOutcome {
        val currentLostSince = prefsStore.state.value.signalLostSinceSec
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = hasValidatedInternet(),
            relayRunning = isRelayRunning(),
            signalLostSinceSec = currentLostSince,
            nowSec = nowSec(),
        )
        if (decision.updatedSignalLostSinceSec != currentLostSince) {
            prefsStore.setSignalLostSinceSec(decision.updatedSignalLostSinceSec)
        }
        if (decision.action != AutoRelayAction.START_RELAY) {
            return AutoRelayOutcome.NO_ACTION
        }
        if (!hasNearbyPermission()) {
            postNotification(context, R.string.relay_auto_failed)
            return AutoRelayOutcome.START_BLOCKED
        }
        return try {
            startRelay()
            prefsStore.setRelayDesired(true)
            postNotification(context, R.string.relay_auto_on)
            AutoRelayOutcome.STARTED_RELAY
        } catch (_: Exception) {
            // Covers ForegroundServiceStartNotAllowedException (API 31+), SecurityException, IllegalStateException.
            postNotification(context, R.string.relay_auto_failed)
            AutoRelayOutcome.START_BLOCKED
        }
    }

    internal fun postNotification(context: Context, textRes: Int) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.relay_channel_name),
            NotificationManager.IMPORTANCE_DEFAULT,
        )
        nm.createNotificationChannel(channel)

        val openAppIntent = PendingIntent.getActivity(
            context,
            NOTIF_ID,
            Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_firefly)
            .setContentTitle(context.getString(R.string.app_name))
            .setContentText(context.getString(textRes))
            .setContentIntent(openAppIntent)
            .setAutoCancel(true)
            .build()
        nm.notify(NOTIF_ID, notification)
    }
}

class AutoRelayWorker(
    appContext: Context,
    params: WorkerParameters,
) : Worker(appContext, params) {
    override fun doWork(): Result {
        val app = applicationContext as? TaptapApp ?: return Result.success()
        AutoRelayRunner.run(
            context = applicationContext,
            prefsStore = app.prefsStore,
            hasValidatedInternet = { UplinkCoordinator.isInternetValidated(applicationContext) },
            isRelayRunning = { app.relayStatus.value.running },
            hasNearbyPermission = { PermissionsHelper.hasNearby(applicationContext) },
            nowSec = { System.currentTimeMillis() / 1000L },
            startRelay = { RelayService.start(applicationContext) },
        )
        return Result.success()
    }
}

object AutoRelayScheduler {
    const val WORK_NAME = "taptap_auto_relay"

    fun ensureScheduled(context: Context) {
        val request = PeriodicWorkRequestBuilder<AutoRelayWorker>(15, TimeUnit.MINUTES)
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            request,
        )
    }
}
