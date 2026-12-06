package io.github.llenoxinn.taptap.android

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.github.llenoxinn.taptap.android.service.SoakBatteryLog
import io.github.llenoxinn.taptap.android.service.SoakBatterySummary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class SoakBatteryLogTest {

    @Test
    fun `calculates hourly battery drain and M4 pass threshold`() {
        val passing = SoakBatterySummary(
            startEpochSec = 0L,
            startPct = 95,
            latestEpochSec = 8L * 3600L,
            latestPct = 63, // 32% / 8h = 4.0%/hr
        )
        assertEquals(480L, passing.elapsedMinutes)
        assertEquals(32, passing.drainPct)
        assertEquals(4.0, passing.drainPctPerHour!!, 0.001)
        assertTrue(passing.meetsM4Target)

        val failing = SoakBatterySummary(
            startEpochSec = 0L,
            startPct = 95,
            latestEpochSec = 8L * 3600L,
            latestPct = 47, // 48% / 8h = 6.0%/hr
        )
        assertEquals(6.0, failing.drainPctPerHour!!, 0.001)
        assertFalse(failing.meetsM4Target)
    }

    @Test
    fun `returns null drain rate under 60 seconds and clamps charging to zero drain`() {
        val tooShort = SoakBatterySummary(0L, 90, 59L, 89)
        assertNull(tooShort.drainPctPerHour)
        assertFalse(tooShort.meetsM4Target)

        val charging = SoakBatterySummary(0L, 50, 3600L, 80)
        assertEquals(0, charging.drainPct)
        assertEquals(0.0, charging.drainPctPerHour!!, 0.001)
    }

    @Test
    fun `persists start and samples locally and clears cleanly`() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val log = SoakBatteryLog(context)
        log.clear()
        assertNull(log.currentSummary())

        log.recordStart(1_000L, 92)
        log.recordSample(4_600L, 89)
        val summary = log.currentSummary()!!
        assertEquals(92, summary.startPct)
        assertEquals(89, summary.latestPct)
        assertEquals(60L, summary.elapsedMinutes)
        assertEquals(3.0, summary.drainPctPerHour!!, 0.001)
        assertTrue(summary.meetsM4Target)

        log.clear()
        assertNull(log.currentSummary())
    }
}
