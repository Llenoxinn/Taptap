package io.github.llenoxinn.taptap.android

import io.github.llenoxinn.taptap.android.service.AutoRelayAction
import io.github.llenoxinn.taptap.android.service.AutoRelayPolicy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AutoRelayPolicyTest {

    @Test
    fun `online phone clears signal-lost timestamp and does not start relay`() {
        // Arrange
        val signalLostSinceSec = 1_000L
        val nowSec = 2_500L

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = true,
            relayRunning = false,
            signalLostSinceSec = signalLostSinceSec,
            nowSec = nowSec,
        )

        // Assert
        assertNull(decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.NONE, decision.action)
    }

    @Test
    fun `first offline tick records signal-lost timestamp and does not start relay`() {
        // Arrange
        val nowSec = 2_000L

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = false,
            relayRunning = false,
            signalLostSinceSec = null,
            nowSec = nowSec,
        )

        // Assert
        assertEquals(2_000L, decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.NONE, decision.action)
    }

    @Test
    fun `offline just below 15 minutes keeps timestamp and does not start relay`() {
        // Arrange
        val lostSince = 1_000L
        val nowSec = lostSince + AutoRelayPolicy.SIGNAL_LOSS_THRESHOLD_SEC - 1L // 899s

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = false,
            relayRunning = false,
            signalLostSinceSec = lostSince,
            nowSec = nowSec,
        )

        // Assert
        assertEquals(lostSince, decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.NONE, decision.action)
    }

    @Test
    fun `offline at exactly 15 minutes starts relay`() {
        // Arrange
        val lostSince = 1_000L
        val nowSec = lostSince + AutoRelayPolicy.SIGNAL_LOSS_THRESHOLD_SEC // 900s

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = false,
            relayRunning = false,
            signalLostSinceSec = lostSince,
            nowSec = nowSec,
        )

        // Assert
        assertEquals(lostSince, decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.START_RELAY, decision.action)
    }

    @Test
    fun `offline above 15 minutes starts relay`() {
        // Arrange
        val lostSince = 1_000L
        val nowSec = lostSince + 1_800L // 30m

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = false,
            relayRunning = false,
            signalLostSinceSec = lostSince,
            nowSec = nowSec,
        )

        // Assert
        assertEquals(lostSince, decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.START_RELAY, decision.action)
    }

    @Test
    fun `offline past threshold while relay already running does not restart`() {
        // Arrange
        val lostSince = 1_000L
        val nowSec = lostSince + 1_800L

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = false,
            relayRunning = true,
            signalLostSinceSec = lostSince,
            nowSec = nowSec,
        )

        // Assert
        assertEquals(lostSince, decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.NONE, decision.action)
    }

    @Test
    fun `backwards clock skew resets signal-lost timestamp and does not trigger`() {
        // Arrange
        val lostSince = 5_000L
        val nowSec = 4_000L

        // Act
        val decision = AutoRelayPolicy.evaluate(
            hasValidatedInternet = false,
            relayRunning = false,
            signalLostSinceSec = lostSince,
            nowSec = nowSec,
        )

        // Assert
        assertEquals(nowSec, decision.updatedSignalLostSinceSec)
        assertEquals(AutoRelayAction.NONE, decision.action)
    }
}
