package io.github.llenoxinn.taptap.android.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.llenoxinn.taptap.android.R
import io.github.llenoxinn.taptap.android.mesh.PrefsStore
import io.github.llenoxinn.taptap.android.ui.PermissionsHelper

enum class BootRestoreOutcome {
    IGNORED_ACTION,
    NOT_DESIRED,
    RESTORED,
    START_BLOCKED,
}

object BootRelayHandler {
    fun handleBoot(
        context: Context,
        action: String?,
        prefsStore: PrefsStore,
        hasNearbyPermission: () -> Boolean,
        scheduleAutoRelay: () -> Unit,
        startRelay: () -> Unit,
    ): BootRestoreOutcome {
        if (action != Intent.ACTION_BOOT_COMPLETED) {
            return BootRestoreOutcome.IGNORED_ACTION
        }
        runCatching { scheduleAutoRelay() }
        if (!prefsStore.state.value.relayDesired) {
            return BootRestoreOutcome.NOT_DESIRED
        }
        if (!hasNearbyPermission()) {
            AutoRelayRunner.postNotification(context, R.string.relay_auto_failed)
            return BootRestoreOutcome.START_BLOCKED
        }
        return try {
            startRelay()
            BootRestoreOutcome.RESTORED
        } catch (_: Exception) {
            AutoRelayRunner.postNotification(context, R.string.relay_auto_failed)
            BootRestoreOutcome.START_BLOCKED
        }
    }
}

class BootRelayReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        BootRelayHandler.handleBoot(
            context = context,
            action = intent?.action,
            prefsStore = PrefsStore(context),
            hasNearbyPermission = { PermissionsHelper.hasNearby(context) },
            scheduleAutoRelay = { AutoRelayScheduler.ensureScheduled(context) },
            startRelay = { RelayService.start(context) },
        )
    }
}
