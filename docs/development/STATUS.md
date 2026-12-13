# PROJECT H-12 — Development Status & Context-Reset Resume Handoff

- **Project:** PROJECT H-12 — Campus Realism & Stability Rebuild
- **Updated:** 2026-12-13 (Asia/Karachi)
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Traceability:** `M41`, `M50`

Read `AGENTS.md` and this `docs/development/` suite (`STATUS.md`, `TASKS.json`, `BUGS.md`, `SOURCES.md`, `ASSETS.json`) first when resuming work after a context reset.

---

## 1. Exact Git & Artifact State

| Reference | Branch / Path | Verified SHA / Hash | Notes |
| --- | --- | --- | --- |
| Production Baseline | `origin/main` | `61889f480d2bd18bd39b8c1b8afda053436bc9cc` | Prior recovery merge `cc5c3aef28925d2ac5812c9d0ed61053f04a6091`, CI Run [`49131460887`](https://github.com/AlleyNawaz/project-h12/actions/runs/49131460887) (`success`). |
| Wave 1 Integrated Head | `origin/feat/h12-campus-realism-rebuild` | `9d9d8784bd5bc0a674cc48a2246663fce33bfb29` | All 8 Wave 1 specialist branches merged, barrel exports & disconnected arcade coordinates wired (`25/25` Vitest files, `265/265` tests PASS). |
| Wave 2 Docs Branch | `feat/h12-r2-dev-docs-ledger` | Base `9d9d8784bd5bc0a674cc48a2246663fce33bfb29` | Exclusive owner of `docs/development/{SOURCES.md,ASSETS.json,BUGS.md,TASKS.json,STATUS.md}`. |
| CC0 Asset Manifest | `assets-manifests/assets-cc0.json` | SHA-256 `de7d9a1159ee0008c17409d3afd53098aacf349dd450f599a3ddde19ae140618` | `107` CC0-1.0 files (`49,114,930` bytes / `46.84 MiB`), `0` download failures, `0` disk SHA-256 mismatches (`+2` companion Kenney colormaps on disk). |
| World Geometry Dataset | `packages/content/src/world/h12-world.json` | `contentHash` `77eb0c75af157c31084317ce809c79aea522990fabe7e7ce41e16b9e3ba25947` | `20` verified NUST H-12 landmarks, `66` buildings, `115` roads, `150` footways, `65` tiles, `35` private OSM ways stripped. |
| Recovery World Register | `assets-manifests/recovery-world.json` | SHA-256 `e0d0c8cc0fbf909f680e089e11d1035861cd44c1568be6790b8a9ad6122a435d` | Preserved untouched (`final_art_gate: "OPEN"`). |

---

## 2. Verified Hardware & Runtime Baseline

| Component | Verified Value |
| --- | --- |
| Operating System | macOS `27.2.1` (Build `26B131`) |
| CPU / Memory | Apple M1 (`arm64`), `8 GB` RAM |
| Graphics Backend | Metal WebGPU (`apple metal-3`) with WebGL2 fallback |
| Verified Browser | Brave Browser `159.1.101.63` (`1440x900` High & `1280x720` Low) |
| Node / Package Manager | Node `v26.13.1`, pnpm `12.18.0` |
| Core Stack | TypeScript `5.9.3`, Three.js `0.187.0`, Rapier3D `@dimforge/rapier3d-compat@0.21.0`, Next.js `16.5.1`, React `19.3.1`, Zod `4.6.7`, Tailwind CSS `4.3.5`, Vitest `5.1.2`, Playwright `1.66.0` |
| Current Unit / GIS Checks (`9d9d8784`) | `pnpm test`: `25/25` test files (`265/265` tests PASS); `pnpm test:gis`: `3` pass / `2` skipped in worktree without local gitignored `tools/gis/raw/osm_h12_central.xml` (`5/5` when raw OSM extract is present locally). |

---

## 3. Wave 1 Delivery Status (`PUSH_VERIFIED` & Integrated into `9d9d8784`)

| Specialist | Modules | Branch | Remote-Verified SHA | Status |
| --- | --- | --- | --- | --- |
| `R1-Verified-Landmarks` | `M11`, `M12`, `M14` | `feat/h12-r1-verified-landmarks` | `8a398fbb52d80f61d59d0c17b45d8d0fe6dab851` (`8a398fbb`) | `PUSH_VERIFIED` |
| `R1-Shuttle-Sim` | `M05`, `M27`, `M28` | `feat/h12-r1-shuttle-sim` | `8950ff03681119080d9b6dac786ba934527259bd` (`8950ff03`) | `PUSH_VERIFIED` |
| `R1-Activities-Isolation` | `M31`, `M34`, `M36` | `feat/h12-r1-activities-isolation` | `f9cd39528dedf6a9050711a37c9ee3cce9ae605b` (`f9cd3952`) | `PUSH_VERIFIED` |
| `R1-Input-Save-Remap` | `M04`, `M38`, `M40` | `feat/h12-r1-input-save-remap` | `f9f96bed74b8b34c3369e4ef81f52e74bd2fa7fc` (`f9f96bed`) | `PUSH_VERIFIED` |
| `R1-Vehicles-Shuttle-Bike` | `M26`, `M30` | `feat/h12-r1-vehicles-shuttle-bike` | `59f386cf1d0fd2b36f3eb4196d60f96c39d1f0aa` (`59f386cf`) | `PUSH_VERIFIED` |
| `R1-Faculty-Staff-Missions` | `M22`, `M23`, `M25`, `M32` | `feat/h12-r1-faculty-staff-missions` | `8b38cba151064dd11f092515a97f8ed5e97c7162` (`8b38cba1`) | `PUSH_VERIFIED` |
| `R1-World-Art-Foliage` | `M11`, `M15`, `M16`, `M17`, `M18`, `M19` | `feat/h12-r1-world-art-foliage` | `b7399fb10d842b5a84c59710657300c7b5ade038` (`b7399fb1`) | `PUSH_VERIFIED` |
| `R1-Char-Camera-Audio` | `M09`, `M10`, `M21`, `M39` | `feat/h12-r1-char-camera-audio` | `e96d49989010cde19105489261aaf145203dedf6` (`e96d4998`) | `PUSH_VERIFIED` |
| `Lead-Integrator` (Wave 1) | `M32`, `M34`, `M35`, `M43` | `feat/h12-campus-realism-rebuild` | `9d9d8784bd5bc0a674cc48a2246663fce33bfb29` (`9d9d8784`) | `PUSH_VERIFIED` |

---

## 4. Wave 2 Delivery Status (Active From `9d9d8784`)

| Specialist | Modules | Branch | Owned Writable Scope | Status |
| --- | --- | --- | --- | --- |
| `R2-Development-Docs-Ledger` | `M41`, `M50` | `feat/h12-r2-dev-docs-ledger` | `docs/development/{SOURCES.md,ASSETS.json,BUGS.md,TASKS.json,STATUS.md}` | `IN_PROGRESS` *(ready to commit & push)* |
| `R2-Physics-Shuttle-NPC-Systems` | `M05`, `M08`, `M24`, `M27`, `M29`, `M30` | `feat/h12-r2-physics-npc-systems` | `packages/engine/src/physics/PhysicsWorld.ts`, `packages/engine/src/entities/NpcAndTrafficSystem.ts` | `IN_PROGRESS` |
| `R2-Map-HUD-Accessibility-UI` | `M13`, `M28`, `M31`, `M37`, `M38` | `t3/map-hud-accessibility-ui` | `packages/ui/src/{Minimap.tsx,GameHud.tsx,PauseDrawer.tsx}` | `IN_PROGRESS` |
| `Lead-Integrator` (Wave 2) | `M44`, `M45`, `M46` | `feat/h12-campus-realism-rebuild` | `packages/engine/src/H12Engine.ts`, `apps/web/**`, `tests/e2e/**` | `OPEN` |

---

## 5. Release Gates `P0..P4` (Honest Status Distinction)

| Gate | Scope | Current Status | Verification Evidence & Remaining Blockers |
| --- | --- | --- | --- |
| **`P0` — Core Startup, Visible Rider & Physics Stability** | Motorcycle visible rider & IK, 2-wheel Rapier curbs/ramps/CCD, atomic occupancy, focus recovery, HTML-as-GLB readiness barrier, Golden Hour (`17.1`) opening sightline population (`M01..M07`, `M09`, `M20`). | `MERGED_ON_MAIN` *(Wave 1 unit parity verified on `9d9d8784`)* | Merged & CI-verified on `origin/main` (`a76cec9` CI `49102692920`; `cc5c3ae` CI `49131460887`); `265/265` Vitest passing on `9d9d8784`. Requires post-Wave-2 real-browser regression re-run before merging `feat/h12-campus-realism-rebuild` to `main`. |
| **`P1` — Verified NUST H-12 Realism, Campus Life & Disconnected Arcade Isolation** | 20 verified public NUST landmarks + `"NS"` ambiguity guard, finite `[-520..520]` boundary + `ChunkStreamer`, 6 Poly Haven photogrammetry props + 10 PBR sets + 14 hero facades + botanical alpha-leaf trees + 6 shuttle shelters + Margalla skyline, Electric Shuttle sim/rig + Campus Bicycle, 14 named adults (8 cast + 6 faculty/staff), 4 campus activities, persistent remapping/accessibility save fields, disconnected arcade district `[4860..5040]` (`M10..M40`). | `WAVE_1_INTEGRATED` *(Wave 2 Engine/UI wiring `IN_PROGRESS`)* | All 8 Wave 1 branches remote-verified and merged at `9d9d8784`. Waiting on Wave 2 runtime wiring (`PhysicsWorld`, `NpcAndTrafficSystem`, `Minimap`, `GameHud`, `PauseDrawer`, `H12Engine`). |
| **`P2` — Wave 2 Integration, Full WebGPU Playwright QA & Independent Review** | Wave 2 branch merges, `H12Engine` orchestration, `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, real-browser Brave WebGPU Playwright suites (`0` console/HTTP/page errors), cross-model review `APPROVE`, and green GitHub Actions CI (`M44..M46`). | `OPEN` | Starts once `R2-Development-Docs-Ledger`, `R2-Physics-Shuttle-NPC-Systems`, and `R2-Map-HUD-Accessibility-UI` are pushed and verified. |
| **`P3` — Commercial Photorealistic Human/Vehicle Art & Native Urdu Review** | Commissioned/licensed photorealistic adult Pakistani character rigs (`40k..60k` tris), skinned garments, mocap clips retiring `provisional_procedural_ik`, realistic Pakistani vehicle fleet GLBs with interiors, 2K KTX2 PBR compression, and native reviewer approval of `draft_pending_reviewer` Roman Urdu lines (`M41`, `M42`). | `OPEN` (`final_photorealistic_human_art_gate: "OPEN"`) | Zero commercial packs purchased without authorization. All provisional Quaternius/Kenney/procedural fixtures are transparently disclosed in `docs/development/ASSETS.json` and `docs/corrective/ASSET_GAPS.md`. |
| **`P4` — Extended Wall-Clock Soak, Multi-Browser Matrix & 4,000-Row Scenario Matrix** | Real-time 30-minute wall-clock soak (`T051`/`A24`), Safari WebKit + Firefox Gecko + mobile matrix (`T052`), and live adapter execution of the 4,000-row generated scenario matrix (`M47..M49`). | `NOT_RUN` | Never extrapolated from short Playwright runs or Vitest suites. Must be executed and recorded with live artifacts before closing `P4`. |

---

## 6. Exact Resume Instructions (After Any Context Reset)

1. **Read Persistent Ground Truth First:**
   - Read `AGENTS.md`, `docs/development/STATUS.md`, `docs/development/TASKS.json`, `docs/development/BUGS.md`, `docs/development/SOURCES.md`, and `docs/development/ASSETS.json`.
   - Never fabricate commit SHAs, SHA-256 hashes, test counts, or browser verification claims.
2. **Verify Active Git & Remote State:**
   ```bash
   git fetch origin
   git status
   git log -n 10 --oneline
   git ls-remote --heads origin | grep -E "feat/h12-(campus-realism|r1-|r2-)|refs/heads/main"
   ```
3. **Preserve Non-Negotiable Architectural Invariants:**
   - Keep `packages/gameplay` pure TypeScript with **zero** Three.js or DOM imports so Vitest stays deterministic in Node.
   - Keep fixed `60 Hz` Rapier3D simulation (`FixedStepClock`) and metric EPSG:32643-shifted coordinates (`+X` East, `+Y` Up, `+Z` South).
   - Preserve the peaceful H-12 campus core (`X: [-520..520], Z: [-520..520]`) and keep the disconnected fictional arcade district strictly at `X: [4860..5040], Z: [4860..5040]`.
   - Enforce official `*.nust.edu.pk` verification and the `"NS"` ambiguity refusal (`SNS`, `NSHS`, `NBS`) with zero hostels, private residences, security gates, or real identifiable people.
   - Respect exclusive `writablePaths` per worktree specialist branch; do not touch `docs/corrective/**` historical records or shared lockfiles outside authorized integration steps.
4. **Run Full Verification Before Integrating Wave 2 into `feat/h12-campus-realism-rebuild` / `main`:**
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm test:gis
   pnpm build
   # Real-browser WebGPU QA against production build (`pnpm start`):
   node tests/e2e/verify-normal-startup.mjs
   node tests/e2e/verify-motorcycle-p0.mjs
   node tests/e2e/verify-p1-p2-overhaul.mjs
   node tests/e2e/verify-rebuild.mjs
   ```
5. **Update Persistent Ledgers on Every Milestone:**
   - Update `docs/development/TASKS.json`, `docs/development/STATUS.md`, and `docs/development/BUGS.md` with exact remote-verified SHAs and CI Run IDs whenever Wave 2 branches merge, Playwright suites pass on the integrated build, or `P2..P4` gates advance.
