package io.github.llenoxinn.taptap.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.llenoxinn.taptap.android.R
import io.github.llenoxinn.taptap.android.service.SoakBatterySummary
import java.util.Locale

@Composable
fun BatteryGuideScreen(
    soakSummary: SoakBatterySummary?,
    onClearSoakLog: () -> Unit,
    onBack: () -> Unit,
) {
    val colors = LocalTaptapColors.current
    val context = LocalContext.current
    var ignored by remember { mutableStateOf(PermissionsHelper.isIgnoringBatteryOptimizations(context)) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.bg)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(text = stringResource(R.string.action_back), color = colors.text, fontSize = 18.sp)
        }

        Text(
            text = stringResource(R.string.battery_guide_title),
            color = colors.text,
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = (-0.015).em,
            modifier = Modifier.semantics { heading() },
        )

        Text(
            text = stringResource(R.string.battery_guide_intro),
            color = colors.textMuted,
            fontSize = 16.sp,
        )

        Button(
            onClick = {
                PermissionsHelper.openBatteryExemption(context)
                ignored = PermissionsHelper.isIgnoringBatteryOptimizations(context)
            },
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = if (ignored) colors.surface else colors.glow,
                contentColor = if (ignored) colors.text else Color(0xFF0E1116),
            ),
        ) {
            Text(
                text = stringResource(
                    if (ignored) R.string.onboarding_battery_already else R.string.onboarding_battery_open,
                ),
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
            )
        }

        if (soakSummary != null) {
            val rateText = soakSummary.drainPctPerHour?.let {
                String.format(Locale.US, "%.1f%%/hr", it)
            } ?: "—"
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.surface, RoundedCornerShape(16.dp))
                    .border(1.dp, colors.border, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.soak_log_title),
                    color = colors.text,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(
                        R.string.soak_log_summary,
                        soakSummary.startPct,
                        soakSummary.latestPct,
                        soakSummary.elapsedMinutes,
                        rateText,
                    ),
                    color = colors.textMuted,
                    fontSize = 15.sp,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                )
                TextButton(onClick = onClearSoakLog, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(text = stringResource(R.string.soak_log_clear), color = colors.glow, fontSize = 15.sp)
                }
            }
        }

        val guides = listOf(
            R.string.battery_guide_xiaomi_title to R.string.battery_guide_xiaomi_steps,
            R.string.battery_guide_oppo_title to R.string.battery_guide_oppo_steps,
            R.string.battery_guide_vivo_title to R.string.battery_guide_vivo_steps,
            R.string.battery_guide_infinix_title to R.string.battery_guide_infinix_steps,
            R.string.battery_guide_samsung_title to R.string.battery_guide_samsung_steps,
            R.string.battery_guide_stock_title to R.string.battery_guide_stock_steps,
        )

        guides.forEach { (titleRes, stepsRes) ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(colors.surface, RoundedCornerShape(16.dp))
                    .border(1.dp, colors.border, RoundedCornerShape(16.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(titleRes),
                    color = colors.text,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = stringResource(stepsRes),
                    color = colors.textMuted,
                    fontSize = 15.sp,
                    lineHeight = 22.sp,
                )
            }
        }
    }
}
