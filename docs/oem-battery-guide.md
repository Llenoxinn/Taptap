# OEM Battery-Saver Guide & 8-Hour Soak Test (M4)

_Addresses [PLAN.md](../PLAN.md) Risk R2 and Milestone M4 (`< 5%/hr` battery cost, 8-hour survival on an entry-level phone)._

## 1. Why Android phones kill Taptap's relay

Android 12+ and vendor skins (MIUI/HyperOS, ColorOS, Funtouch OS, XOS/HiOS, One UI) aggressively kill foreground services and defer `WorkManager` jobs when the screen is off.

Taptap uses:
- A `connectedDevice` foreground service (`RelayService`) with a 20 s on / 40 s off duty cycle (and 10 s on / 110 s off below 20% battery).
- A 15-minute `WorkManager` periodic job (`AutoRelayWorker`) to turn on relaying automatically 15–30 minutes after validated internet is lost.

Without battery-optimisation exemption, Android 12+ throws `ForegroundServiceStartNotAllowedException` from the background and Taptap falls back to the tappable `"No signal — tap to turn on relaying"` notification.

---

## 2. Per-Brand Exemption Steps

The same steps are available offline inside the app under **Settings → Battery optimisation** (English, Filipino, Cebuano).

### Xiaomi / Redmi / POCO (MIUI / HyperOS)
1. **Settings → Apps → Manage apps → Taptap**
2. Enable **Autostart** (or **Background autostart**).
3. **Battery saver → No restrictions**.
4. Open **Recents**, long-press the Taptap card, and tap the **Lock** icon.

### Oppo / Realme (ColorOS / Realme UI)
1. **Settings → Battery → More settings → Optimize battery use → Taptap → Don't optimize**.
2. **Settings → Apps → App management → Taptap → Battery usage** → turn on **Allow background activity** and **Allow auto-launch**.
3. Lock Taptap in **Recents** (swipe down or tap the menu icon on the card).

### Vivo (Funtouch OS)
1. **Settings → Battery → Background power consumption management → Taptap → Don't restrict** (or **High background power consumption**).
2. **iManager → App manager → Autostart → enable Taptap**.

### Infinix / Tecno (XOS / HiOS)
1. **Phone Master → Toolbox → Auto-start management → enable Taptap**.
2. **Settings → Battery → Battery optimization → Taptap → Don't optimize**.

### Samsung (One UI)
1. **Settings → Apps → Taptap → Battery → Unrestricted**.
2. **Settings → Battery → Background usage limits → Never auto sleeping apps → add Taptap**.

### Stock / Other Android
1. **Settings → Apps → Taptap → App battery usage → Unrestricted** (or **Not optimized**).

---

## 3. Repeatable 8-Hour Soak Test & Battery Measurement Checklist

Run this on at least **two brands**, including **one entry-level/budget phone** (2–4 GB RAM).

### Setup
- [ ] Install latest debug/release APK (`adb install -r android/build/outputs/apk/debug/android-debug.apk`).
- [ ] Complete onboarding and apply the brand's exemption steps above.
- [ ] Charge phone to **≥ 90%**, unplug charger, turn screen brightness to normal, close other heavy apps.
- [ ] Enable Airplane Mode, then turn **Bluetooth ON** (and Wi-Fi ON with no internet / unconnected, or off for BT-only test).
- [ ] Reset battery stats via ADB (optional, for exact `dumpsys batterystats`):
  ```bash
  adb shell dumpsys batterystats --reset
  ```
- [ ] Turn **Disaster Mode ON** (or leave it OFF to verify auto-relay triggers within 15–30 min of signal loss).
- [ ] Record start time and start battery %: `Start: ____ (___%)`.

### During the 8-hour window
- [ ] Leave screen locked on a desk / in a pocket (normal standby).
- [ ] At hour 2, 4, 6, 8: wake screen briefly to confirm the persistent `"Taptap is relaying"` notification is still present without manual restart.
- [ ] If testing with a second phone, send 1 Test SOS at hour 4 and verify it relays to the soak-test phone.
- [ ] If battery drops below 20%, verify the notification updates to `"Low battery: passing Critical messages only."`

### Pass Criteria (`PLAN.md` §4 M4 & §5.1)
- [ ] **Survival:** `RelayService` stayed alive for the full **8 hours** without being killed by the OS.
- [ ] **Battery drain:** `(start% - end%) / 8 hours` is **≤ 5% per hour** on the entry-level phone.
- [ ] **Auto-relay (separate 35-min run):** With Disaster Mode OFF and Airplane Mode ON, `AutoRelayWorker` either starts relaying (`relay_auto_on`) or posts `relay_auto_failed` within **15–30 minutes**.
- [ ] Record results in `docs/devlog.md` (phone model, Android version, start/end %, %/hr, survived yes/no).
