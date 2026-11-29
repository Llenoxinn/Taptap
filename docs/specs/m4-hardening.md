# M4 — Hardening Spec

_Milestone reference: [PLAN.md](../../PLAN.md) §4 (M4), [ARCHITECTURE.md](../../ARCHITECTURE.md) §3.5, [DESIGN.md](../../DESIGN.md) §3.5–§4._

## Goal

Make Taptap's relay mode survive real-world blackouts and budget-phone battery savers without user babysitting:
1. Automatically start relaying 15–30 minutes after validated internet is lost (`WorkManager` periodic job), falling back to a tappable notification if Android 12+ blocks background foreground-service start.
2. Provide an in-app and documented OEM battery-saver exemption guide (Xiaomi, Oppo/Realme, Vivo, Infinix/Tecno, Samsung, stock Android) in English, Filipino, and Cebuano.
3. Provide a repeatable 8-hour soak-test and battery-measurement checklist for entry-level phones.

## Checkable expected behaviors

- [x] When validated internet is present, the auto-relay policy clears any recorded signal-loss timestamp and does not start relaying.
- [x] When validated internet is absent for `< 15 min` (`< 900 s`), the policy records/keeps the first-lost timestamp and does not start relaying.
- [x] When validated internet is absent for `≥ 15 min` (`≥ 900 s`) and relaying is off, the policy triggers `START_RELAY`.
- [x] When relaying is already running, the policy returns `NONE` (no duplicate start or notification).
- [x] When the system clock moves backwards (`nowSec < signalLostSinceSec`), the policy resets the timestamp to `nowSec` and does not falsely trigger.
- [x] `AutoRelayWorker` (`WorkManager`, 15 min periodic) persists `signalLostSinceSec`, starts `RelayService` + posts `relay_auto_on` when triggered, and posts `relay_auto_failed` if `ForegroundServiceStartNotAllowedException` (or `SecurityException`) is thrown.
- [x] Once turned on (manual or auto), relaying stays on until the user turns it off.
- [x] In-app OEM battery-saver guide is reachable from Settings, with all user-facing strings in `en`, `fil`, and `ceb`.
- [ ] `docs/oem-battery-guide.md` documents per-brand steps and the 8-hour soak-test battery measurement checklist.

## Out of scope

- Wake-on-SOS when Disaster Mode is off (`PLAN.md` R10).
- Changing mesh wire format, crypto, or Supabase `/intake`.
- Automatic `ACK` or relaxing any P1–P8 rule.

## Tasks

- [x] 1. TDD `AutoRelayPolicy` (pure Kotlin state machine + unit tests).
- [x] 2. Add `androidx.work:work-runtime-ktx` + `work-testing` (Apache-2.0) and implement `AutoRelayWorker` + `AutoRelayScheduler` + `relay_auto_on`/`relay_auto_failed` notifications + Robolectric tests.
- [x] 3. Wire `AutoRelayScheduler` in `TaptapApp.onCreate()` and persist `signalLostSinceSec` in `PrefsStore`.
- [x] 4. Add in-app OEM battery-saver guide screen (`BatteryGuideScreen.kt`) with `en`, `fil`, `ceb` strings + translation test.
- [ ] 5. Write `docs/oem-battery-guide.md` (OEM steps + 8 h soak-test checklist).
- [ ] 6. Run full test suites (`gradlew.bat test`, `vitest`, `deno test`) and W5 fresh-eyes review.
