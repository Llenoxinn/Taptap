# M5a — Scripted Field-Test Protocol & Scorecard

_Milestone reference: [PLAN.md](../PLAN.md) §4 (M5a) and §5.2 pass gate._

## 1. Purpose

Prove Taptap delivers SOS messages across 2–4 offline hops and returns responder-signed `ACK`s ("Help is coming.") on real phones, across **3 independent runs**, before recruiting 15–20 volunteers for M5b.

## 2. Equipment & Phone Roles (~6 phones)

Requirements: **≥ 2 brands**, **≥ 1 entry-level/budget phone** (2–4 GB RAM), all running the same APK build, with battery-saver exemptions applied per [oem-battery-guide.md](oem-battery-guide.md).

| Role | Count | Connectivity | Placement on ~1 km route |
|---|---|---|---|
| **Origin (Victim)** | 2 | Airplane Mode + Bluetooth ON + Wi-Fi ON (unconnected) | 0 m (start point) & 150 m |
| **Static Relay** | 2 | Airplane Mode + Bluetooth ON + Wi-Fi ON (unconnected) | 350 m & 650 m |
| **Mobile Carrier** | 1 | Airplane Mode + Bluetooth ON until reaching 1 km; then turns Mobile Data ON | Walks 0 m → 1 km → 0 m |
| **Gateway / Responder** | 1 + laptop | Online (Mobile Data / Wi-Fi) | At 1 km (uploads via `/intake`, acknowledges on dashboard) |

## 3. Pre-Run Checklist

- [ ] Deploy Supabase `/intake` and open Responder Dashboard (`TEST MODE` banner visible, `Show test reports` ON if using Test SOS or OFF if using standard field-test SOS).
- [ ] All phones have onboarding complete, Nearby + Location + Notifications granted, and `Settings → Server uplink` set to the test `/intake` URL.
- [ ] All phones reset their local battery log (**Settings → Battery optimisation → Reset log**) and record starting battery %.
- [ ] All phones turn **Disaster Mode ON** (except one optional auto-relay check).
- [ ] Synchronise wall-clock time across operators for latency logging.

## 4. Single-Run Procedure (repeat 3 times)

1. **T+00 min:** Origin phones each send 2 SOS messages (1 Critical, 1 Urgent) — time from app open to send must be **< 10 s** with no typing.
2. **T+02 min:** Confirm each Origin phone shows `"Saved on your phone"` (and NOT `"Delivered"` or `"Help is coming."` — P4).
3. **T+05 min:** Mobile Carrier walks past Origin → Static Relay 1 → Static Relay 2 → 1 km Gateway.
4. **T+15 min:** Mobile Carrier turns Mobile Data ON (or hands off to Gateway phone). Verify pins appear on the Responder Dashboard and record `received_at - created_at` latency.
5. **T+18 min:** Responder clicks **Acknowledge** on each SOS on the dashboard (wait > 5 s Undo grace window so signed `ACK`s are minted).
6. **T+20 min:** Mobile Carrier turns Mobile Data OFF and walks back along the route toward Origin phones.
7. **T+35 min:** Check Origin phones for `"Reached responders"` (`RECEIPT`) and `"Help is coming."` (`ACK`). Record battery % and local soak log `%/hr`.

## 5. Pass Gate Scorecard (`PLAN.md` §5.2 — all 5 must pass across 3 runs)

| Check | Target | Run 1 | Run 2 | Run 3 | Pass? |
|---|---|---|---|---|---|
| **Delivery rate** | ≥ 90% of SOS reach dashboard | ___ / ___ | ___ / ___ | ___ / ___ | [ ] |
| **Median latency** | ≤ 30 min (send → dashboard) | ___ min | ___ min | ___ min | [ ] |
| **ACK return rate** | ≥ 80% of acked SOS show `"Help is coming."` on sender | ___ / ___ | ___ / ___ | ___ / ___ | [ ] |
| **Battery (budget phone)** | ≤ 5% / hr while relaying | ___ %/hr | ___ %/hr | ___ %/hr | [ ] |
| **No false states (P4)** | **0** cases of `"Delivered"` / `"Help is coming."` without real signed reply | ___ | ___ | ___ | [ ] |
| **Time to send** | < 10 s from app open, no typing | ___ s | ___ s | ___ s | [ ] |

## 6. Post-Run Capture

Record results in `docs/devlog.md` (phone models, Android versions, APK version/commit, and any dropped hops or OEM kills). Only proceed to M5b once all 5 gates pass across 3 runs.
