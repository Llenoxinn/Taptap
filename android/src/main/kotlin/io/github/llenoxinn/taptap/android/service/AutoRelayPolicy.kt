package io.github.llenoxinn.taptap.android.service

enum class AutoRelayAction {
    NONE,
    START_RELAY,
}

data class AutoRelayDecision(
    val updatedSignalLostSinceSec: Long?,
    val action: AutoRelayAction,
)

object AutoRelayPolicy {
    const val SIGNAL_LOSS_THRESHOLD_SEC: Long = 15L * 60L

    fun evaluate(
        hasValidatedInternet: Boolean,
        relayRunning: Boolean,
        signalLostSinceSec: Long?,
        nowSec: Long,
    ): AutoRelayDecision {
        if (hasValidatedInternet) {
            return AutoRelayDecision(
                updatedSignalLostSinceSec = null,
                action = AutoRelayAction.NONE,
            )
        }
        if (signalLostSinceSec == null || nowSec < signalLostSinceSec) {
            return AutoRelayDecision(
                updatedSignalLostSinceSec = nowSec,
                action = AutoRelayAction.NONE,
            )
        }
        val elapsedSec = nowSec - signalLostSinceSec
        val action = if (!relayRunning && elapsedSec >= SIGNAL_LOSS_THRESHOLD_SEC) {
            AutoRelayAction.START_RELAY
        } else {
            AutoRelayAction.NONE
        }
        return AutoRelayDecision(
            updatedSignalLostSinceSec = signalLostSinceSec,
            action = action,
        )
    }
}
