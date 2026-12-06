package io.github.llenoxinn.taptap.android.ui

import android.text.format.DateFormat
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.llenoxinn.taptap.android.R
import io.github.llenoxinn.taptap.android.db.OutboxEntity
import io.github.llenoxinn.taptap.mesh.AckStatus
import io.github.llenoxinn.taptap.mesh.Priority
import java.util.Date

@Composable
fun StatusScreen(
    outbox: OutboxEntity?,
    onBack: () -> Unit,
) {
    val colors = LocalTaptapColors.current
    val context = LocalContext.current
    val fmt = DateFormat.getTimeFormat(context)
    fun formatTs(epochS: Long?): String? = epochS?.let { fmt.format(Date(it * 1000L)) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.bg)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(text = stringResource(R.string.action_back), color = colors.text, fontSize = 18.sp)
            }
            if (outbox?.isTest == true) {
                Text(
                    text = stringResource(R.string.sos_test_mode_tag),
                    color = colors.glow,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .background(colors.surface, RoundedCornerShape(999.dp))
                        .border(1.dp, colors.glow.copy(alpha = 0.5f), RoundedCornerShape(999.dp))
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }

        Text(
            text = stringResource(R.string.status_screen_title),
            color = colors.text,
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = (-0.015).em,
            modifier = Modifier.semantics { heading() },
        )

        if (outbox != null) {
            val priority = Priority.entries.getOrElse(outbox.priority) { Priority.CRITICAL }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                PriorityShapeIcon(priority, priorityColor(priority, colors))
                Text(
                    text = stringResource(R.string.status_id_label, outbox.msgIdHex.take(12)),
                    color = colors.textMuted,
                    fontSize = 15.sp,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                )
            }

            val passedReached = outbox.passedCount > 0
            // 3. Delivered — ONLY when verified server RECEIPT (or ACK) exists (Rule P4)
            val delivered = outbox.isDelivered
            // 4. Acknowledged — ONLY when verified server ACK exists (Rule P4)
            val acked = outbox.ackAt != null
            val ackTitle = when (outbox.ackStatus) {
                AckStatus.ACKNOWLEDGED.ordinal -> stringResource(R.string.status_ack)
                AckStatus.RESOLVED.ordinal -> stringResource(R.string.status_ack_resolved)
                AckStatus.FALSE.ordinal -> stringResource(R.string.status_ack_false)
                else -> stringResource(R.string.status_ack_waiting)
            }
            val ackColor = if (outbox.ackStatus == AckStatus.FALSE.ordinal) colors.urgent else colors.ok

            Column(modifier = Modifier.fillMaxWidth()) {
                TimelineStepRow(
                    reached = true,
                    nextReached = passedReached,
                    isLast = false,
                    accentColor = colors.glow,
                    title = stringResource(R.string.status_saved),
                    subtitle = stringResource(R.string.status_saved_detail),
                    timeText = formatTs(outbox.createdAt),
                )
                TimelineStepRow(
                    reached = passedReached,
                    nextReached = delivered,
                    isLast = false,
                    accentColor = colors.glow,
                    title = if (passedReached) {
                        pluralStringResource(R.plurals.status_passed_count, outbox.passedCount, outbox.passedCount)
                    } else {
                        stringResource(R.string.status_passed_title)
                    },
                    subtitle = if (passedReached) null else stringResource(R.string.status_passed_waiting),
                    timeText = formatTs(outbox.passedAt),
                )
                TimelineStepRow(
                    reached = delivered,
                    nextReached = acked,
                    isLast = false,
                    accentColor = colors.ok,
                    title = stringResource(R.string.status_delivered_title),
                    subtitle = stringResource(
                        if (delivered) R.string.status_delivered_detail else R.string.status_delivered_waiting,
                    ),
                    timeText = formatTs(outbox.receiptAt ?: outbox.ackAt),
                )
                TimelineStepRow(
                    reached = acked,
                    nextReached = false,
                    isLast = true,
                    accentColor = ackColor,
                    title = ackTitle,
                    subtitle = null,
                    timeText = formatTs(outbox.ackAt),
                )
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(colors.surface, RoundedCornerShape(16.dp))
                .border(1.dp, colors.border, RoundedCornerShape(16.dp))
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = stringResource(R.string.status_next_step_title),
                color = colors.glow,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
            )
            Text(
                text = stringResource(R.string.status_guidance),
                color = colors.text,
                fontSize = 16.sp,
                lineHeight = 23.sp,
            )
        }

        TestWarningBanner(R.string.not_monitored)
    }
}

@Composable
private fun TimelineStepRow(
    reached: Boolean,
    nextReached: Boolean,
    isLast: Boolean,
    accentColor: Color,
    title: String,
    subtitle: String?,
    timeText: String?,
) {
    val colors = LocalTaptapColors.current
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Vertical timeline rail + node dot
        Column(
            modifier = Modifier.width(22.dp).fillMaxHeight(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.height(18.dp))
            Canvas(modifier = Modifier.size(16.dp)) {
                if (reached) {
                    drawCircle(color = accentColor)
                } else {
                    drawCircle(color = colors.textMuted, style = Stroke(width = 2.dp.toPx()))
                }
            }
            if (!isLast) {
                Box(
                    modifier = Modifier
                        .width(2.5.dp)
                        .weight(1f)
                        .background(if (nextReached) accentColor else colors.border),
                )
            }
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .padding(bottom = if (isLast) 0.dp else 12.dp)
                .background(colors.surface, RoundedCornerShape(16.dp))
                .border(1.dp, if (reached) accentColor.copy(alpha = 0.45f) else colors.border, RoundedCornerShape(16.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = title,
                    color = if (reached) colors.text else colors.textMuted,
                    fontSize = 18.sp,
                    fontWeight = if (reached) FontWeight.Bold else FontWeight.Medium,
                    modifier = Modifier.weight(1f),
                )
                if (reached && timeText != null) {
                    Text(
                        text = timeText,
                        color = colors.textMuted,
                        fontSize = 14.sp,
                        style = TextStyle(fontFeatureSettings = "tnum"),
                        modifier = Modifier.padding(start = 8.dp),
                    )
                }
            }
            if (subtitle != null) {
                Text(
                    text = subtitle,
                    color = colors.textMuted,
                    fontSize = 14.sp,
                    lineHeight = 20.sp,
                )
            }
        }
    }
}
