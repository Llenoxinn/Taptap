package io.github.llenoxinn.taptap.android.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.llenoxinn.taptap.android.R
import io.github.llenoxinn.taptap.android.RelayStatus
import io.github.llenoxinn.taptap.android.db.EnvelopeEntity
import io.github.llenoxinn.taptap.android.db.OutboxEntity

@Composable
fun HomeScreen(
    relayStatus: RelayStatus,
    carriedEnvelopes: List<EnvelopeEntity>,
    latestOutbox: OutboxEntity?,
    ownOutboxIds: Set<String>,
    onStartSos: () -> Unit,
    onStartImSafe: () -> Unit,
    onToggleRelay: (Boolean) -> Unit,
    onOpenStatus: (String) -> Unit,
    onOpenSettings: () -> Unit,
) {
    val colors = LocalTaptapColors.current
    var showStoreSheet by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.bg)
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        // Header: app wordmark, live relay badge, vector settings icon
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = stringResource(R.string.app_name),
                    color = colors.text,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.ExtraBold,
                    letterSpacing = (-0.015).em,
                    modifier = Modifier.semantics { heading() },
                )
                Row(
                    modifier = Modifier
                        .background(colors.surface, RoundedCornerShape(999.dp))
                        .border(
                            width = 1.dp,
                            color = if (relayStatus.running) colors.glow.copy(alpha = 0.5f) else colors.border,
                            shape = RoundedCornerShape(999.dp),
                        )
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    val dotColor = if (relayStatus.running) colors.glow else colors.textMuted
                    Canvas(modifier = Modifier.size(9.dp)) { drawCircle(color = dotColor) }
                    Text(
                        text = stringResource(
                            if (relayStatus.running) R.string.home_relay_on_badge else R.string.home_relay_off_badge,
                        ),
                        color = if (relayStatus.running) colors.glow else colors.textMuted,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
            val settingsDesc = stringResource(R.string.cd_settings)
            IconButton(
                onClick = onOpenSettings,
                modifier = Modifier.size(48.dp).semantics { contentDescription = settingsDesc },
            ) {
                SettingsGearIcon(tint = colors.text)
            }
        }

        // Hero SOS Stage: ambient radial halo, 192dp tactile SOS button, clear helper, "I'm safe" pill
        Column(
            modifier = Modifier.fillMaxWidth().padding(vertical = 18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            val sosInteraction = remember { MutableInteractionSource() }
            val sosPressed by sosInteraction.collectIsPressedAsState()
            val sosScale by animateFloatAsState(
                targetValue = if (sosPressed) 0.96f else 1f,
                animationSpec = tween(durationMillis = 150),
                label = "sosPressScale",
            )
            Box(
                modifier = Modifier
                    .size(236.dp)
                    .background(
                        brush = Brush.radialGradient(
                            colors = listOf(
                                colors.critical.copy(alpha = if (colors.isDark) 0.24f else 0.14f),
                                Color.Transparent,
                            ),
                        ),
                        shape = CircleShape,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    modifier = Modifier
                        .size(192.dp)
                        .graphicsLayer {
                            scaleX = sosScale
                            scaleY = sosScale
                        }
                        .clip(CircleShape)
                        .background(colors.critical)
                        .border(5.dp, Color.White.copy(alpha = 0.22f), CircleShape)
                        .semantics { traversalIndex = -1f }
                        .clickable(
                            interactionSource = sosInteraction,
                            indication = null,
                            role = Role.Button,
                            onClick = onStartSos,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = stringResource(R.string.sos_button),
                        color = Color.White,
                        fontSize = 40.sp,
                        fontWeight = FontWeight.ExtraBold,
                        letterSpacing = 0.05.em,
                    )
                }
            }

            Text(
                text = stringResource(R.string.home_sos_hint),
                color = colors.textMuted,
                fontSize = 15.sp,
                lineHeight = 21.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 12.dp),
            )

            OutlinedButton(
                onClick = onStartImSafe,
                modifier = Modifier.heightIn(min = 52.dp),
                shape = RoundedCornerShape(999.dp),
                border = BorderStroke(1.5.dp, colors.info.copy(alpha = 0.65f)),
            ) {
                CheckShieldIcon(tint = colors.info)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = stringResource(R.string.home_im_safe),
                    color = colors.info,
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }

        // Unified Relay Control Deck + Permanent Test Banner
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(colors.surface)
                    .border(1.dp, colors.border, RoundedCornerShape(18.dp)),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(
                            text = stringResource(R.string.home_disaster_mode),
                            color = colors.text,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = if (relayStatus.lowBattery) {
                                stringResource(R.string.relay_low_battery)
                            } else {
                                stringResource(R.string.home_disaster_mode_hint)
                            },
                            color = if (relayStatus.lowBattery) colors.urgent else colors.textMuted,
                            fontSize = 14.sp,
                            lineHeight = 20.sp,
                        )
                    }
                    Switch(
                        checked = relayStatus.running,
                        onCheckedChange = onToggleRelay,
                        modifier = Modifier.heightIn(min = 48.dp),
                    )
                }

                HorizontalDivider(color = colors.border, thickness = 1.dp)

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable(role = Role.Button) { showStoreSheet = true }
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = pluralStringResource(
                                R.plurals.carrying_messages,
                                carriedEnvelopes.size,
                                carriedEnvelopes.size,
                            ),
                            color = colors.text,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                            style = TextStyle(fontFeatureSettings = "tnum"),
                        )
                        Text(
                            text = stringResource(R.string.home_tap_to_inspect),
                            color = colors.glow,
                            fontSize = 14.sp,
                        )
                    }
                    ChevronRightIcon(tint = colors.textMuted)
                }

                if (latestOutbox != null) {
                    HorizontalDivider(color = colors.border, thickness = 1.dp)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable(role = Role.Button) { onOpenStatus(latestOutbox.msgIdHex) }
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = stringResource(R.string.home_view_last_sos),
                            color = colors.text,
                            fontSize = 16.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        ChevronRightIcon(tint = colors.glow)
                    }
                }
            }

            TestWarningBanner(R.string.home_test_banner)
        }
    }

    if (showStoreSheet) {
        CarriedStoreSheet(
            envelopes = carriedEnvelopes,
            ownOutboxIds = ownOutboxIds,
            onDismiss = { showStoreSheet = false },
        )
    }
}
