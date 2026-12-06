# M3 — End-to-end (`supabase/` + Android uplink + `dashboard/`)

**Status:** built 2026-11-25; automated checks pass (86 tests across Deno, Vitest, JVM, and Android); pending live Supabase deploy & hardware end-to-end check.
**Reads first:** [AGENTS.md](../../AGENTS.md), [ARCHITECTURE.md](../../ARCHITECTURE.md) §2–§5, [DESIGN.md](../../DESIGN.md) §2, §5, [PLAN.md](../../PLAN.md) §4.

---

## 1. Goal in one paragraph

Connect the offline Nearby mesh to the responder dashboard end to end: any phone running Taptap that has validated internet uploads its carried SOS/UPDATE envelopes to the Supabase `/functions/v1/intake` Edge Function and brings back signed `RECEIPT` and `ACK` envelopes. The intake function verifies Ed25519 signatures, decrypts `crypto_box_seal` bodies, stores reports in PostGIS with RLS, and returns cached server-signed replies so ACKs flow back through the mesh to light up **"Help is coming."** on the origin phone.

## 2. Done when (acceptance checklist)

- [x] `supabase/migrations/20261125000000_m3_initial_schema.sql` defines `profiles` (hard-coded `pending` on sign-up), `senders`, `reports` (with PostGIS `location` trigger and responder update guard), `report_metrics` (no PII), `server_replies`, `pending_updates`, `intake_rate_log`, RLS policies, Realtime on `reports`, and nightly retention purge.
- [x] `deno test --allow-read supabase/functions/intake/intake_test.ts` passes against `mesh-core/src/test/resources/vectors/envelope-v1.txt` plus idempotency, UPDATE anti-spoofing, rate-limit, and 5-second undo-grace ACK tests.
- [x] Android `UplinkClient` + `UplinkCoordinator` upload `UplinkBatch` over validated networks and inject verified server `RECEIPT`/`ACK` envelopes into `MeshRuntime`, proven in `UplinkEndToEndTest`.
- [x] `dashboard/` (React + Vite + MapLibre GL + Supabase Auth/Realtime) displays permanent `TEST MODE` bar, pending-approval gate, priority-shaped pins, sorted queue (`Critical → Urgent → Info`, oldest first), `Show test reports` toggle (default off), one-click Acknowledge/Resolve/False with 5 s undo, and keyboard shortcuts (`j`/`k`/`a`).
- [x] `npm test` and `npm run build` inside `dashboard/`, `gradlew.bat test`, and `gradlew.bat :android:assembleDebug` all pass.
- [ ] Live Supabase deploy + end-to-end phone test (owner): offline Phone A → relay Phone B → Supabase → dashboard click Acknowledge → `"Help is coming."` shown on Phone A.

## 3. Scope boundaries (YAGNI)

- **In M3:** Supabase schema/RLS/retention, Deno `/intake` Edge Function, Android HTTP uplink + Settings URL configuration, React/MapLibre responder dashboard, automated tests across Deno/Android/Vitest.
- **Out (deferred to M4/M6):** 15-min `WorkManager` signal-loss auto-start, 8 h battery soak test and OEM battery-saver guides (M4); responder approval admin UI (owners promote `profiles.role` in Supabase console per `ARCHITECTURE.md` §5); production key rotation & Play-independent release signing (M6).
