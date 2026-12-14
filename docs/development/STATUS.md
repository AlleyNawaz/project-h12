# PROJECT H-12 — Development Status & Context-Reset Resume Handoff

- **Project:** PROJECT H-12 — Campus Realism & Stability Rebuild
- **Updated:** 2026-12-14 (Asia/Karachi)
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Traceability:** `M41`, `M44`, `M45`, `M46`, `M50`

Read `AGENTS.md` and this `docs/development/` suite (`STATUS.md`, `TASKS.json`, `BUGS.md`, `SOURCES.md`, `ASSETS.json`) first when resuming work after a context reset.

---

## 1. Exact Git & Artifact State

| Reference | Branch / Path | Verified SHA / Hash | Notes |
| --- | --- | --- | --- |
| Production Baseline | `origin/main` | `61889f480d2bd18bd39b8c1b8afda053436bc9cc` | Prior recovery merge `cc5c3aef28925d2ac5812c9d0ed61053f04a6091`, CI Run [`49131460887`](https://github.com/AlleyNawaz/project-h12/actions/runs/49131460887) (`success`). |
| Verified Code Head (Pre-Docs) | `feat/h12-campus-realism-rebuild` | `a109d439c76b716381abd6247093784d7ccb6e16` (`a109d439c76b`) | Wave 1 (8 branches) + Wave 2 (3 branches) + Lead integration + Review #1 (`0106b48`, `001eccd`) and Review #2 (`a109d43`) fixes. Exact build SHA baked into `.next` and independently embedded in all 5 Brave WebGPU E2E reports. |
| CC0 Asset Manifest | `assets-manifests/assets-cc0.json` | SHA-256 `de7d9a1159ee0008c17409d3afd53098aacf349dd450f599a3ddde19ae140618` (`de7d9a1159ee0008`) | `107` CC0-1.0 files (`49,114,930` bytes / `46.84 MiB`), `0` download failures, `0` disk SHA-256 mismatches (`+2` companion Kenney colormaps on disk). |
| World Geometry Dataset | `packages/content/src/world/h12-world.json` | `contentHash` `77eb0c75af157c31084317ce809c79aea522990fabe7e7ce41e16b9e3ba25947` | `20` verified NUST H-12 landmarks, `66` buildings, `115` roads, `150` footways, `65` tiles, `35` private OSM ways stripped. |
| Recovery World Register | `assets-manifests/recovery-world.json` | SHA-256 `e0d0c8cc0fbf909f680e089e11d1035861cd44c1568be6790b8a9ad6122a435d` | Preserved untouched (`final_art_gate: "OPEN"`). |

---

## 2. Verified Hardware, Stack & Test Suite Evidence (`a109d439c76b`)

| Component / Check | Verified Result |
| --- | --- |
| Operating System | macOS `27.2.1` (Build `26B131`) |
| CPU / Memory | Apple M1 (`arm64`), `8 GB` RAM |
| Graphics Backend | Metal WebGPU (`apple metal-3`) with WebGL2 fallback |
| Verified Browser | Brave Browser `159.1.101.63` (`1440x900` High & `1280x720` Low) |
| Node / Package Manager | Node `v26.13.1`, pnpm `12.18.0` |
| Core Stack | TypeScript `5.9.3`, Three.js `0.187.0`, Rapier3D `@dimforge/rapier3d-compat@0.21.0`, Next.js `16.5.1`, React `19.3.1`, Zod `4.6.7`, Tailwind CSS `4.3.5`, Vitest `5.1.2`, Playwright `1.66.0` |
| `pnpm typecheck` | PASS (`5/5` workspace packages, `0` errors) |
| `pnpm lint` | PASS (`eslint apps packages tests`, `0` errors, `0` warnings) |
| `pnpm test` | PASS (`26/26` Vitest suites, `282/282` tests in `4.01 s`, including `8/8` in `tests/review-fixes-regression.test.ts` with 600 s coupled shuttle/traffic sims on default & runtime networks and decorative shopfront clearance) |
| `pnpm test:gis` | PASS (`5/5` Python GIS unit tests in `0.221 s`) |
| `pnpm build` | PASS (`11/11` static pages; embedded `buildSha: "a109d439c76b"`, `assetManifestHash: "de7d9a1159ee0008"`) |

### Real-Browser Brave Metal WebGPU E2E Results (`a109d439c76b`, All 5 Reports Embed `buildSha: "a109d439c76b"`, `0` Console / `0` HTTP / `0` Page Errors Across Every Scenario)

| Suite | Status | Exact Verified Metrics |
| --- | --- | --- |
| `tests/e2e/verify-campus-realism.mjs` | **PASS** | `buildSha: "a109d439c76b"`, `assetManifestHash: "de7d9a1159ee0008"`, `nearestLandmark: "NUST Central Library"`, `30` nearby / `18` visible / `0` failed, `2` shuttles / `6` stops, `19` chunks ready, `24 FPS` / `1833` calls, `"NS"` ambiguity guard verified, SEECS route guidance (`[-24.862, 321.5]`, `278 m`), Green Line Loop A passenger ride (`12.4 m` from Central Library Stop + stop request + clean alight), Margalla Campus Bicycle ride (`10.7 m`, `10` visible meshes, `0` floor guards), Prof. Mehreen Fatima dialogue + Library Study activity (`+90 CR`), Disconnected Arcade `[4950, 0.6, 4888]` -> clean return `[224.4, -0.8, 311.2]`, `0/0/0` errors. |
| `tests/e2e/verify-normal-startup.mjs` | **PASS** | `buildSha: "a109d439c76b"`, `msToReady: 3333`, High t0 `1833` calls / `1,748,414` tris / `30` nearby / `18` visible / `8` activities; High t5 `26 FPS` (`p50 38.8 ms`, `p95 49.1 ms`, `1743` calls); Bilal dialogue opened; bike mounted & driven `24.29 m` (`saddleErrorM: 1.21e-10 m`); Continue `30` nearby (`26 FPS`); Medium `22/15` (`26 FPS`); Low 720p `14/11` (`28 FPS`, `p50 35.5 ms`, `p95 42.6 ms`, `1485` calls); HTML-as-GLB blocked & retry recovered `30`. Per-scenario error counters recorded `0/0/0` across `normalHigh`, `normalContinue`, `normalMedium`, `normalLow720p`, and post-retry `htmlFallbackAndRetry`. |
| `tests/e2e/verify-motorcycle-p0.mjs` | **PASS** | `buildSha: "a109d439c76b"`, `h12-scooter` + `h12-commuter-bike` verified (`moveDistM: 66.31 m`, `peakSpeedKmh: 92.3`, `saddleErrorM: 3.74e-11 m`, `floorGuardCount: 0`, `freezeClassification: "none"`), 404 model swap retention, focus blur/resume (`3 -> 25 km/h`), save restore `OnFoot`, `2` reentry cycles, `0/0/0` errors. |
| `tests/e2e/verify-p1-p2-overhaul.mjs` | **PASS** | `buildSha: "a109d439c76b"`, audio pause/resume (`speechVolume: 0.85`), daylight `17` visible / `7` activities, rain `16` sheltering, traffic `10/10` moving (`0` deadlocks), Concordia food stall (`145 -> 125 CR`), helmet rider check (`10/10` meshes), `0/0/0` errors. |
| `tests/e2e/verify-rebuild.mjs` | **PASS** | `buildSha: "a109d439c76b"`, Landing `/` live WebGPU hero + Golden Hour (`25 FPS`, `p50 40.6 ms`, `p95 51.8 ms`, `1851` calls, `1759.4k` tris), Noon (`25 FPS`, `1702` calls), Night (`25 FPS`, `1588` calls), Monsoon (`25 FPS`, `1762` calls), Sedan Driving (`24 FPS`, `1760` calls, `Y = 0.4`), Sprint locomotion, Disconnected Arcade Sparring (`28 FPS`, `p50 36.2 ms`, `p95 44.9 ms`, `613` calls, `244.6k` tris at `[4950, 0.6, 4888]`) & Stunt Pursuit, Interactive Map, `0/0/0` errors. |

---

## 3. Wave 1 & Wave 2 Delivery Status (All Specialist Branches Merged into `feat/h12-campus-realism-rebuild`)

| Wave | Specialist | Modules | Branch | Remote-Verified SHA | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `R1-Verified-Landmarks` | `M11`, `M12`, `M14` | `feat/h12-r1-verified-landmarks` | `8a398fbb52d80f61d59d0c17b45d8d0fe6dab851` | `PUSH_VERIFIED` |
| 1 | `R1-Shuttle-Sim` | `M05`, `M27`, `M28` | `feat/h12-r1-shuttle-sim` | `8950ff03681119080d9b6dac786ba934527259bd` | `PUSH_VERIFIED` |
| 1 | `R1-Activities-Isolation` | `M31`, `M34`, `M36` | `feat/h12-r1-activities-isolation` | `f9cd39528dedf6a9050711a37c9ee3cce9ae605b` | `PUSH_VERIFIED` |
| 1 | `R1-Input-Save-Remap` | `M04`, `M38`, `M40` | `feat/h12-r1-input-save-remap` | `f9f96bed74b8b34c3369e4ef81f52e74bd2fa7fc` | `PUSH_VERIFIED` |
| 1 | `R1-Vehicles-Shuttle-Bike` | `M26`, `M30` | `feat/h12-r1-vehicles-shuttle-bike` | `59f386cf1d0fd2b36f3eb4196d60f96c39d1f0aa` | `PUSH_VERIFIED` |
| 1 | `R1-Faculty-Staff-Missions` | `M22`, `M23`, `M25`, `M32` | `feat/h12-r1-faculty-staff-missions` | `8b38cba151064dd11f092515a97f8ed5e97c7162` | `PUSH_VERIFIED` |
| 1 | `R1-World-Art-Foliage` | `M11`, `M15`, `M16`, `M17`, `M18`, `M19` | `feat/h12-r1-world-art-foliage` | `b7399fb10d842b5a84c59710657300c7b5ade038` | `PUSH_VERIFIED` |
| 1 | `R1-Char-Camera-Audio` | `M09`, `M10`, `M21`, `M39` | `feat/h12-r1-char-camera-audio` | `e96d49989010cde19105489261aaf145203dedf6` | `PUSH_VERIFIED` |
| 2 | `R2-Development-Docs-Ledger` | `M41`, `M50` | `feat/h12-r2-dev-docs-ledger` | `59725abc1bc0ed7aae7102377216bf8b86a34400` | `PUSH_VERIFIED` |
| 2 | `R2-Map-HUD-Accessibility-UI` | `M13`, `M28`, `M31`, `M37`, `M38` | `feat/h12-r2-map-hud-ui` | `18fc10779a56b9041333bfd9595835d99e3deb60` | `PUSH_VERIFIED` |
| 2 | `R2-Physics-Shuttle-NPC-Systems` | `M05`, `M08`, `M24`, `M27`, `M29`, `M30` | `feat/h12-r2-physics-npc-systems` | `d017535165b97a0455f27f986634b1dd933a76fa` | `PUSH_VERIFIED` |
| 2 | `Lead-Integrator` (Integration + Review Fixes + E2E) | `M43`, `M44`, `M45`, `M46` | `feat/h12-campus-realism-rebuild` | `a109d439c76b716381abd6247093784d7ccb6e16` *(pre-docs code SHA)* | `PENDING_REVIEW` |

---

## 4. Release Gates `P0..P4` (Honest Status Distinction)

| Gate | Scope | Current Status | Verification Evidence & Remaining Blockers |
| --- | --- | --- | --- |
| **`P0` — Core Startup, Visible Rider & Physics Stability** | Motorcycle visible rider & IK, 2-wheel Rapier curbs/ramps/CCD, atomic occupancy, focus recovery, HTML-as-GLB readiness barrier, Golden Hour (`17.1`) opening sightline population (`M01..M07`, `M09`, `M20`). | `VERIFIED_ON_BRANCH` *(baseline merged on `main`)* | Re-verified on `a109d439c76b` via `282/282` Vitest + `verify-normal-startup.mjs` PASS + `verify-motorcycle-p0.mjs` PASS (`0/0/0` errors across every scenario). |
| **`P1` — Verified NUST H-12 Realism, Campus Life & Disconnected Arcade Isolation** | 20 unobstructed verified public NUST landmarks + `"NS"` ambiguity guard, finite `[-520..520]` boundary + `ChunkStreamer`, traffic- and shuttle-clear decorative shopfronts + 6 Poly Haven photogrammetry props + 10 PBR sets + 14 hero facades + botanical alpha-leaf trees + 6 collider-free shuttle stops/shelters + Margalla skyline, collider-free 1,643 m Electric Shuttle loop + passenger foot IK + obstacle-validated 600 s reciprocal shuttle/traffic avoidance + Campus Bicycle, 14 named adults, 4 unobstructed campus activities + complete modal isolation, synchronized remappable keybinding prompts/legacy resolution, reduced-motion-preserving bfcache hero preview, disconnected arcade `[4860..5040]` hard containment & manual recovery (`M10..M40`). | `VERIFIED_ON_BRANCH` *(awaiting Review #3 re-check & `main` merge)* | All Review #1 and Review #2 findings fixed and verified on `a109d439c76b` (`282/282` Vitest including `tests/review-fixes-regression.test.ts` `8/8`, `5/5` GIS, `5/5` real-browser Brave WebGPU E2E all embedding `a109d439c76b`). |
| **`P2` — Independent Cross-Model Re-Check Review, Merge to `main` & Remote CI** | Independent cross-model re-check (`codex` / `gpt-6.3-astra`), `--no-ff` merge to `origin/main`, temporary remote branch pruning, and green GitHub Actions CI on `main` (`M44`, `M46`). Interactive GPU frame-rate targets (`M45`: Low 720p `>= 30 FPS`, High 1080p `~60 FPS`) remain honestly `OPEN` (headless M1 Brave WebGPU measured Low 720p `28 FPS`, High `1440x900` `24–26 FPS`). | `PENDING_REVIEW` (`M45: OPEN`) | Review #1 (`bb94093`) and Review #2 (`46e8d14`) findings are all resolved on `a109d439c76b`. Dispatching independent Review #3 re-check next. |
| **`P3` — Commercial Photorealistic Human/Vehicle Art & Native Urdu Review** | Commissioned/licensed photorealistic adult Pakistani character rigs (`40k..60k` tris), skinned garments, mocap clips retiring `provisional_procedural_ik`, realistic Pakistani vehicle fleet GLBs with interiors, 2K KTX2 PBR compression, and native reviewer approval of `draft_pending_reviewer` Roman Urdu lines (`M41`, `M42`). | `OPEN` (`final_photorealistic_human_art_gate: "OPEN"`) | Zero commercial packs purchased without authorization. All provisional Quaternius/Kenney/procedural fixtures are transparently disclosed in `docs/development/ASSETS.json` and `docs/corrective/ASSET_GAPS.md`. |
| **`P4` — Extended Wall-Clock Soak, Multi-Browser Matrix & 4,000-Row Scenario Matrix** | Real-time 30-minute wall-clock soak (`T051`/`A24`), Safari WebKit + Firefox Gecko + mobile matrix (`T052`), and live adapter execution of the 4,000-row generated scenario matrix (`M47..M49`). | `NOT_RUN` | Never extrapolated from short Playwright runs or Vitest suites. Must be executed and recorded with live artifacts before closing `P4`. |

---

## 5. Exact Resume Instructions (After Any Context Reset)

1. Read `AGENTS.md` and `docs/development/{STATUS.md, TASKS.json, BUGS.md, SOURCES.md, ASSETS.json}`.
2. Never fabricate SHAs, SHA-256 hashes, test counts, FPS figures, or browser verification claims.
3. Keep `packages/gameplay` pure TypeScript (zero Three.js/DOM), keep `X: [-520..520], Z: [-520..520]` peaceful, and keep the disconnected fictional arcade strictly at `X: [4860..5040], Z: [4860..5040]`.
4. Pending next steps from `a109d439c76b`:
   - Push `feat/h12-campus-realism-rebuild` and dispatch independent cross-model Review #3 re-check (`codex` / `gpt-6.3-astra`).
   - Upon `APPROVE`, merge `--no-ff` into `main`, push `origin/main`, delete all temporary feature branches so only `refs/heads/main` remains on `origin`, verify green GitHub Actions CI on `main`, and record the final `main` merge SHA and CI Run URL here.
