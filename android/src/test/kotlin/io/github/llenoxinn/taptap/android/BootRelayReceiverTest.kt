package io.github.llenoxinn.taptap.android

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import io.github.llenoxinn.taptap.android.mesh.PrefsStore
import io.github.llenoxinn.taptap.android.service.AutoRelayRunner
import io.github.llenoxinn.taptap.android.service.BootRelayHandler
import io.github.llenoxinn.taptap.android.service.BootRestoreOutcome
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class BootRelayReceiverTest {

    @Test
    fun `ignores non-boot broadcast actions`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context).apply { setRelayDesired(true) }
        var scheduled = false
        var started = false

        val outcome = BootRelayHandler.handleBoot(
            context = context,
            action = Intent.ACTION_AIRPLANE_MODE_CHANGED,
            prefsStore = prefs,
            hasNearbyPermission = { true },
            scheduleAutoRelay = { scheduled = true },
            startRelay = { started = true },
        )

        assertEquals(BootRestoreOutcome.IGNORED_ACTION, outcome)
        assertFalse(scheduled)
        assertFalse(started)
    }

    @Test
    fun `boot reschedules auto-relay but does not start when relayDesired is false`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context).apply { setRelayDesired(false) }
        var scheduled = false
        var started = false

        val outcome = BootRelayHandler.handleBoot(
            context = context,
            action = Intent.ACTION_BOOT_COMPLETED,
            prefsStore = prefs,
            hasNearbyPermission = { true },
            scheduleAutoRelay = { scheduled = true },
            startRelay = { started = true },
        )

        assertEquals(BootRestoreOutcome.NOT_DESIRED, outcome)
        assertTrue(scheduled)
        assertFalse(started)
    }

    @Test
    fun `boot restores relay service when relayDesired is true`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context).apply { setRelayDesired(true) }
        var scheduled = false
        var started = false

        val outcome = BootRelayHandler.handleBoot(
            context = context,
            action = Intent.ACTION_BOOT_COMPLETED,
            prefsStore = prefs,
            hasNearbyPermission = { true },
            scheduleAutoRelay = { scheduled = true },
            startRelay = { started = true },
        )

        assertEquals(BootRestoreOutcome.RESTORED, outcome)
        assertTrue(scheduled)
        assertTrue(started)
    }

    @Test
    fun `boot posts relay_auto_failed when OS blocks foreground start`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context).apply { setRelayDesired(true) }

        val outcome = BootRelayHandler.handleBoot(
            context = context,
            action = Intent.ACTION_BOOT_COMPLETED,
            prefsStore = prefs,
            hasNearbyPermission = { true },
            scheduleAutoRelay = {},
            startRelay = { throw SecurityException("connectedDevice FGS blocked at boot") },
        )

        assertEquals(BootRestoreOutcome.START_BLOCKED, outcome)
        val nm = shadowOf(context.getSystemService(NotificationManager::class.java))
        val notif = nm.getNotification(AutoRelayRunner.NOTIF_ID)
        assertEquals(
            context.getString(R.string.relay_auto_failed),
            notif.extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        )
    }
}
