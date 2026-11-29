package io.github.llenoxinn.taptap.android

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.WorkManagerTestInitHelper
import io.github.llenoxinn.taptap.android.mesh.PrefsStore
import io.github.llenoxinn.taptap.android.service.AutoRelayOutcome
import io.github.llenoxinn.taptap.android.service.AutoRelayRunner
import io.github.llenoxinn.taptap.android.service.AutoRelayScheduler
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

@RunWith(RobolectricTestRunner::class)
class AutoRelayWorkerTest {

    @Test
    fun `offline past 15 minutes starts relay, persists relayDesired and posts auto-on notification`() {
        // Arrange
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context)
        prefs.setSignalLostSinceSec(1_000L)
        prefs.setRelayDesired(false)
        var relayStarted = false

        // Act
        val outcome = AutoRelayRunner.run(
            context = context,
            prefsStore = prefs,
            hasValidatedInternet = { false },
            isRelayRunning = { false },
            hasNearbyPermission = { true },
            nowSec = { 1_900L },
            startRelay = { relayStarted = true },
        )

        // Assert
        assertEquals(AutoRelayOutcome.STARTED_RELAY, outcome)
        assertTrue(relayStarted)
        assertTrue(prefs.state.value.relayDesired)
        val nm = shadowOf(context.getSystemService(NotificationManager::class.java))
        val notif = nm.getNotification(AutoRelayRunner.NOTIF_ID)
        assertEquals(
            context.getString(R.string.relay_auto_on),
            notif.extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        )
    }

    @Test
    fun `blocked foreground start posts relay_auto_failed notification and keeps relayDesired false`() {
        // Arrange
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context)
        prefs.setSignalLostSinceSec(1_000L)
        prefs.setRelayDesired(false)

        // Act
        val outcome = AutoRelayRunner.run(
            context = context,
            prefsStore = prefs,
            hasValidatedInternet = { false },
            isRelayRunning = { false },
            hasNearbyPermission = { true },
            nowSec = { 2_000L },
            startRelay = { throw IllegalStateException("ForegroundServiceStartNotAllowed") },
        )

        // Assert
        assertEquals(AutoRelayOutcome.START_BLOCKED, outcome)
        assertFalse(prefs.state.value.relayDesired)
        val nm = shadowOf(context.getSystemService(NotificationManager::class.java))
        val notif = nm.getNotification(AutoRelayRunner.NOTIF_ID)
        assertEquals(
            context.getString(R.string.relay_auto_failed),
            notif.extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        )
    }

    @Test
    fun `online check clears persisted signalLostSinceSec and posts no notification`() {
        // Arrange
        val context = ApplicationProvider.getApplicationContext<Context>()
        val prefs = PrefsStore(context)
        prefs.setSignalLostSinceSec(1_000L)
        var relayStarted = false

        // Act
        val outcome = AutoRelayRunner.run(
            context = context,
            prefsStore = prefs,
            hasValidatedInternet = { true },
            isRelayRunning = { false },
            hasNearbyPermission = { true },
            nowSec = { 2_500L },
            startRelay = { relayStarted = true },
        )

        // Assert
        assertEquals(AutoRelayOutcome.NO_ACTION, outcome)
        assertFalse(relayStarted)
        assertNull(prefs.state.value.signalLostSinceSec)
    }

    @Test
    fun `scheduler enqueues unique periodic auto-relay work`() {
        // Arrange
        val context = ApplicationProvider.getApplicationContext<Context>()
        WorkManagerTestInitHelper.initializeTestWorkManager(context)

        // Act
        AutoRelayScheduler.ensureScheduled(context)
        AutoRelayScheduler.ensureScheduled(context)

        // Assert
        val infos = WorkManager.getInstance(context)
            .getWorkInfosForUniqueWork(AutoRelayScheduler.WORK_NAME)
            .get()
        assertEquals(1, infos.size)
        assertEquals(WorkInfo.State.ENQUEUED, infos.first().state)
    }
}
