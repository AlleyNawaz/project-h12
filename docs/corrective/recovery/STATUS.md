# PROJECT H-12 NPC Visibility & Ordinary Startup Recovery — Status & Release Gates

- **Date:** 2026-12-13 (Asia/Karachi)
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Audited Base Commit:** `e4c933c148b0c0bb39d121407f7d61334e321e7a`
- **Integration Branch:** `fix/h12-recovery-integration` (Verified code commit `22520aa446b7d3f08bf1aecb15f091537981da4c`; `buildSha: "22520aa446b7"`)
- **Asset Manifest SHA-256 (`assets-manifests/assets-cc0.json`):** `4eedbfb83acff4ca0c51e2d6645c68239c8ea137970d107e5d2f50af310b6d86`
- **World Register SHA-256 (`assets-manifests/recovery-world.json`):** `e0d0c8cc0fbf909f680e089e11d1035861cd44c1568be6790b8a9ad6122a435d`
- **Verified Hardware / Runtime:** macOS 27.2.1 (`26B131`), Apple M1 (`arm64`), 8 GB RAM, Metal WebGPU (`apple metal-3`), Brave Browser `159.1.101.63`, Node `v26.13.1`, pnpm `12.18.0`

## Release Gate Status (Honest Distinction)

| Gate | Status | Evidence & Remaining Blockers |
| --- | --- | --- |
| **Gate 1 — Ordinary Startup & Visible NPC Recovery (`QA-01`, `BOOT-01..10`, `VIS-01..10`, `POP-01..10`)** | `LOCALLY_VERIFIED` (Pending Independent Re-Check #2, Merge & Remote CI) | `tests/e2e/verify-normal-startup.mjs` PASS on production build of `22520aa446b7` (`0` console/page/HTTP errors, NO `?h12qa=1`, NO clock override, `buildSha: "22520aa446b7"`, `assetManifestHash: "4eedbfb83acff4ca"`): High `28` loaded within 60 m (`17` frustum, `inCameraFrustum === visible_in_frustum`), Medium `20` / `14`, Low 720p `12` / `10`, `Continue` `28` (`restoreDeltaM: 0m`), Bilal dialogue + `h12-scooter` mount/drive + `HTML FALLBACK` rejection & `Retry Launch` recovery visually reviewed. `212/212` Vitest, `4/4` GIS. |
| **Gate 2 — Playable Foundations & No Regressions (`PLAY-01..08`, `GAME-01..08`, `UXR-01..08`)** | `LOCALLY_VERIFIED` | `verify-motorcycle-p0.mjs` PASS on `22520aa446b7` (`0.000m` IK both bikes, `92.4 km/h`, `70.73m`, focus recovery `2 -> 24 km/h`), `verify-p1-p2-overhaul.mjs` PASS on `22520aa446b7` (8 cast, 6 missions, food economy, rain shelter, 10/10 traffic), `verify-rebuild.mjs` PASS. Zero Three.js/DOM imports in `packages/gameplay`. |
| **Gate 3 — Commercial Photorealistic Character & World Art (`HUM-01..10`, `ART-02`, `QA-06`)** | `OPEN` (Provisional Fixtures Disclosed) | Bundled Quaternius/Kenney CC0 meshes (`PROVISIONAL_CC0_FIXTURE`), procedural bikes/accessories (`PROVISIONAL_PROCEDURAL_FIXTURE`), procedural IK (`provisional_procedural_ik`), and Roman Urdu drafts (`draft_pending_reviewer`) remain honestly tracked in `docs/corrective/ASSET_GAPS.md` and `assets-manifests/recovery-world.json` (`final_art_gate: "OPEN"`). No paid assets were purchased. |
| **Gate 4 — Extended 30-Min Soak & Multi-Browser Matrix (`PERF-06`, `PERF-07`, `T051`, `T052`)** | `NOT_RUN` | Bounded 5-min percentile ring and resource leak trend telemetry implemented & unit-tested (`tests/perf-budget.test.ts` 7/7); real-time 30-minute soak (`T051`) and Safari/Firefox/mobile matrix (`T052`) remain `NOT_RUN` and are never extrapolated from short runs. |
| **Generated Scenario Matrix (`24` families / `matrix/`)** | `NOT_RUN` | Generated parameterized design rows remain `NOT_RUN` unless executed by an adapter with recorded assertions (`QA-03`). |

## Independent Review (`N15`) Audit Log

- **Review #1 (`81d7f41`):** Cross-model Codex review returned `BLOCK` (`0` P0, `5` P1, `5` P2).
- **Re-Check #1 (`b520354`):** Cross-model Codex review verified `P2-01`, `P2-02`, and `P2-04` closed and returned `BLOCK` on 7 remaining edge cases (`P1-01..P1-05`, `P2-03`, `P2-05`).
- **Round-2 Remediation (`22520aa446b7` — locally verified, pending independent Re-Check #2 signoff):**
  - `P1-01`: `validateCharacterTemplate` collects bones strictly from bound `SkinnedMesh.skeleton.bones` with exact normalized alias matching; `PopulationDirector` validates bound `SkinnedMesh` skeletons, `boneInverses`, `skinWeight`/`skinIndex`, and finite bind matrices rather than accepting unbound shells with cached bounds.
  - `P1-02`: `waitForFocalPopulationReady` requires `isActorVisuallyRenderable` (`renderedCandidate === true`); `RiggedCharacter.getRenderabilityReport()` traverses live `this.root` descendants (no stale cached `allMeshes` counts) and reports `visibleSkinnedMeshCount`; `applyFirstPersonHeadVisibility()` no longer resets non-head mesh visibility every frame.
  - `P1-03`: Single bounded timeout + `AbortController` + abort-race wraps both `fetch()` and `response.arrayBuffer()` (cancelling hung streams cleanly on timeout or dispose).
  - `P1-04`: `clearLaunchTimeout()` after `Promise.race` is guarded by `launchGenerationRef.current === generation` so stale late resolutions never clear a newer retry's watchdog.
  - `P1-05`: `inspectObjectRenderability` and `hasLoadedVisibleMeshHierarchy` require `visibleSkinnedMeshCount > 0` (excluding static accessories from body renderability), keeping hidden-skinned-mesh Story NPCs non-interactive with foot rings hidden.
  - `P2-03`: `hasSaveSlot` checks `result !== undefined` (discovering empty-string and non-string corrupt records) and `loadFromSlot` rejects corrupt non-string values cleanly for categorized recovery.
  - `P2-05`: Production build and ordinary-startup E2E re-executed directly on code commit `22520aa446b7`, recording matching `buildSha: "22520aa446b7"` and `assetManifestHash: "4eedbfb83acff4ca"` in `.qa-artifacts/recovery/ordinary-startup-report.json`.

## Specialist Delivery Roster (10 Disjoint Worktrees from `e4c933c`)

| Ticket | Specialist Role | Branch | Pushed & Remote-Verified SHA | Status |
| --- | --- | --- | --- | --- |
| `N01+N12` | `startup-ux-worker` | `fix/h12-recovery-n01-n12` | `29503b6433af4055b6d119b9c88b7010c8dedbcb` | `PUSH_VERIFIED` + Integrated |
| `N02+N03` | `npc-visibility-population-worker` | `fix/h12-recovery-n02-n03` | `f622e8594216d1bbac5be6e947073597455da8e9` | `PUSH_VERIFIED` + Integrated |
| `N05` | `rig-animation-worker` | `fix/h12-recovery-n05` | `59caccda5bb0ca3e22d003cedfee197df03bd39a` | `PUSH_VERIFIED` + Integrated |
| `N06` | `schedule-social-worker` | `fix/h12-recovery-n06` | `b94d1455970037a71158e06037c33e4ace3d558b` | `PUSH_VERIFIED` + Integrated |
| `N07+Save` | `save-settings-cast-worker` | `fix/h12-recovery-n07-save` | `aa19432d3c3d760b3792b8ccbdd63ac046e80ea6` | `PUSH_VERIFIED` + Integrated |
| `N08` | `world-slice-worker` | `fix/h12-recovery-n08` | `af02625e3cac0cd9052c61a10359165aff8d369a` | `PUSH_VERIFIED` + Integrated |
| `N09` | `renderer-asset-worker` | `fix/h12-recovery-n09` | `094ae431b9f47e4db1b4dc7fd60e63491a7bd008` | `PUSH_VERIFIED` + Integrated |
| `N10` | `vehicle-input-worker` | `fix/h12-recovery-n10` | `07ed9d10d60f3396d9516da7f5c33ebbcff8e1fe` | `PUSH_VERIFIED` + Integrated |
| `N11` | `gameplay-loop-worker` | `fix/h12-recovery-n11` | `be0d01aefc0df0d38c7166264986b49c38396bb7` | `PUSH_VERIFIED` + Integrated |
| `N13` | `performance-worker` | `fix/h12-recovery-n13` | `d340390aae56e35f218c61293e44ba2468f7f70d` | `PUSH_VERIFIED` + Integrated |
| `N14+N16` | `lead` | `fix/h12-recovery-integration` | Code `22520aa446b7d3f08bf1aecb15f091537981da4c` + docs commit | `LOCALLY_VERIFIED` |
| `N15` | `independent-reviewer` | Independent cross-model review (`gpt-6.3-astra`) | Review #1 (`81d7f41`) & Re-Check #1 (`b520354`) logged; Re-Check #2 pending | `IN_PROGRESS` |
