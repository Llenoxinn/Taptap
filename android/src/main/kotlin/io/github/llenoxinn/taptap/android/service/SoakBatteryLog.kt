package io.github.llenoxinn.taptap.android.service

import android.content.Context
import android.content.SharedPreferences

data class SoakBatterySummary(
    val startEpochSec: Long,
    val startPct: Int,
    val latestEpochSec: Long,
    val latestPct: Int,
) {
    val elapsedSec: Long get() = (latestEpochSec - startEpochSec).coerceAtLeast(0L)
    val elapsedMinutes: Long get() = elapsedSec / 60L
    val drainPct: Int get() = (startPct - latestPct).coerceAtLeast(0)

    val drainPctPerHour: Double?
        get() {
            if (elapsedSec < 60L) return null
            return drainPct.toDouble() / (elapsedSec.toDouble() / 3600.0)
        }

    val meetsM4Target: Boolean
        get() = drainPctPerHour?.let { it <= M4_MAX_DRAIN_PCT_PER_HOUR } ?: false

    companion object {
        const val M4_MAX_DRAIN_PCT_PER_HOUR: Double = 5.0
    }
}

/**
 * Local-only battery drain log for M4/M5a soak tests (PLAN.md §5.1).
 * Never uploaded or shared over the mesh (AGENTS.md P7).
 */
class SoakBatteryLog(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun recordStart(epochSec: Long, batteryPct: Int) {
        if (batteryPct !in 0..100) return
        prefs.edit()
            .putLong(KEY_START_SEC, epochSec)
            .putInt(KEY_START_PCT, batteryPct)
            .putLong(KEY_LATEST_SEC, epochSec)
            .putInt(KEY_LATEST_PCT, batteryPct)
            .apply()
    }

    fun recordSample(epochSec: Long, batteryPct: Int) {
        if (batteryPct !in 0..100) return
        if (!prefs.contains(KEY_START_SEC)) {
            recordStart(epochSec, batteryPct)
            return
        }
        prefs.edit()
            .putLong(KEY_LATEST_SEC, epochSec)
            .putInt(KEY_LATEST_PCT, batteryPct)
            .apply()
    }

    fun currentSummary(): SoakBatterySummary? {
        if (!prefs.contains(KEY_START_SEC)) return null
        return SoakBatterySummary(
            startEpochSec = prefs.getLong(KEY_START_SEC, 0L),
            startPct = prefs.getInt(KEY_START_PCT, 0),
            latestEpochSec = prefs.getLong(KEY_LATEST_SEC, 0L),
            latestPct = prefs.getInt(KEY_LATEST_PCT, 0),
        )
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val PREFS_NAME = "taptap_soak_log"
        const val KEY_START_SEC = "start_sec"
        const val KEY_START_PCT = "start_pct"
        const val KEY_LATEST_SEC = "latest_sec"
        const val KEY_LATEST_PCT = "latest_pct"
    }
}
