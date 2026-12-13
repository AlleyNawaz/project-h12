# PROJECT H-12 NPC Visibility & Ordinary Startup Recovery — Status & Release Gates

- **Date:** 2026-12-13 (Asia/Karachi)
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Audited Base Commit:** `e4c933c148b0c0bb39d121407f7d61334e321e7a`
- **Merged & CI-Verified Commit (`origin/main`):** `cc5c3aef28925d2ac5812c9d0ed61053f04a6091` (CI Run [`49131460887`](https://github.com/AlleyNawaz/project-h12/actions/runs/49131460887) — `success`; code commit `375b86e5fae372d9205018315f23cc2f1e4c9173`, `buildSha: "375b86e5fae3"`)
- **Asset Manifest SHA-256 (`assets-manifests/assets-cc0.json`):** `4eedbfb83acff4ca0c51e2d6645c68239c8ea137970d107e5d2f50af310b6d86`
- **World Register SHA-256 (`assets-manifests/recovery-world.json`):** `e0d0c8cc0fbf909f680e089e11d1035861cd44c1568be6790b8a9ad6122a435d`
- **Verified Hardware / Runtime:** macOS 27.2.1 (`26B131`), Apple M1 (`arm64`), 8 GB RAM, Metal WebGPU (`apple metal-3`), Brave Browser `159.1.101.63`, Node `v26.13.1`, pnpm `12.18.0`

## Release Gate Status (Honest Distinction)

| Gate | Status | Evidence & Remaining Blockers |
| --- | --- | --- |
| **Gate 1 — Ordinary Startup & Visible NPC Recovery (`QA-01`, `BOOT-01..10`, `VIS-01..10`, `POP-01..10`)** | `MERGED` + `CI_VERIFIED` (`cc5c3ae`, Run `49131460887` `success`) | `tests/e2e/verify-normal-startup.mjs` PASS on production build of `375b86e5fae3` (`0` console/page/HTTP errors, NO `?h12qa=1`, NO clock override, `buildSha: "375b86e5fae3"`, `assetManifestHash: "4eedbfb83acff4ca"`): High `28` loaded within 60 m (`17` frustum, `inCameraFrustum === visible_in_frustum`, `2816 ms`), Medium `20` / `14`, Low 720p `12` / `10`, `Continue` `28` (`restoreDeltaM: 0m`), Bilal dialogue + `h12-scooter` mount/drive (`20.74m`, `saddleErrorM: 2.34e-11m`) + `HTML FALLBACK` rejection & `Retry Launch` recovery visually reviewed. `212/212` Vitest, `4/4` GIS, Independent Review `N15-Recheck-3` `APPROVE`. |
| **Gate 2 — Playable Foundations & No Regressions (`PLAY-01..08`, `GAME-01..08`, `UXR-01..08`)** | `MERGED` + `CI_VERIFIED` (`cc5c3ae`, Run `49131460887` `success`) | `verify-motorcycle-p0.mjs` PASS on `22520aa446b7` (`0.000m` IK both bikes, `92.4 km/h`, `70.73m`, focus recovery `2 -> 24 km/h`), `verify-p1-p2-overhaul.mjs` PASS on `22520aa446b7` (8 cast, 6 missions, food economy, rain shelter, 10/10 traffic), `verify-rebuild.mjs` PASS. Zero Three.js/DOM imports in `packages/gameplay`. |
| **Gate 3 — Commercial Photorealistic Character & World Art (`HUM-01..10`, `ART-02`, `QA-06`)** | `OPEN` (Provisional Fixtures Disclosed) | Bundled Quaternius/Kenney CC0 meshes (`PROVISIONAL_CC0_FIXTURE`), procedural bikes/accessories (`PROVISIONAL_PROCEDURAL_FIXTURE`), procedural IK (`provisional_procedural_ik`), and Roman Urdu drafts (`draft_pending_reviewer`) remain honestly tracked in `docs/corrective/ASSET_GAPS.md` and `assets-manifests/recovery-world.json` (`final_art_gate: "OPEN"`). No paid assets were purchased. |
| **Gate 4 — Extended 30-Min Soak & Multi-Browser Matrix (`PERF-06`, `PERF-07`, `T051`, `T052`)** | `NOT_RUN` | Bounded 5-min percentile ring and resource leak trend telemetry implemented & unit-tested (`tests/perf-budget.test.ts` 7/7); real-time 30-minute soak (`T051`) and Safari/Firefox/mobile matrix (`T052`) remain `NOT_RUN` and are never extrapolated from short runs. |
| **Generated Scenario Matrix (`24` families / `matrix/`)** | `NOT_RUN` | Generated parameterized design rows remain `NOT_RUN` unless executed by an adapter with recorded assertions (`QA-03`). |

## Independent Review (`N15`) Audit Log

- **Review #1 (`81d7f41`):** Cross-model Codex review returned `BLOCK` (`0` P0, `5` P1, `5` P2).
- **Re-Check #1 (`b520354`):** Cross-model Codex review verified `P2-01`, `P2-02`, and `P2-04` closed and returned `BLOCK` on 7 remaining edge cases (`P1-01..P1-05`, `P2-03`, `P2-05`).
- **Re-Check #2 (`9adb697` / code `22520aa446b7`):** Cross-model Codex review verified `P1-01`, `P1-02`, `P1-04`, `P1-05`, and `P2-03` closed and returned `BLOCK` on 2 remaining items: locked WHATWG `ReadableStream` `body.cancel()` unhandled rejection (`P1-03`) and stale T004 ride/saddle metrics in `EVIDENCE_INDEX.json` (`P2-05`).
- **Round-3 Remediation (`375b86e5fae3` + docs `431d9a97`):**
  - `P1-03`: Guarded `activeResponse?.body` with `!body.locked` and async `.catch(() => {})` on `Promise.resolve(body.cancel())`, verified by a native WHATWG `new Response(new ReadableStream({ start() {} }))` timeout & disposal test asserting zero `unhandledRejection` events (`tests/character-animation.test.ts`).
  - `P2-05`: Rebuilt production bundle at `375b86e5fae3`, re-ran `verify-normal-startup.mjs`, and synced exact `ordinary-startup-report.json` values (`buildSha: "375b86e5fae3"`, `bikeMoveDistM: 20.74m`, `saddleErrorM: 2.34e-11m`, `msToReady: 2816ms`) into `EVIDENCE_INDEX.json` and `STATUS.md`.
- **Re-Check #3 (`431d9a97`):** Cross-model Codex review (`gpt-6.3-astra`) verified `P1-03` and `P2-05` closed and returned **`APPROVE`** (clear to merge into `main`). Merged into `origin/main` at `cc5c3aef28925d2ac5812c9d0ed61053f04a6091` with GitHub Actions CI Run `49131460887` (`success`). All 11 temporary `fix/h12-recovery-*` remote branches pruned after merge.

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
| `N14+N16` | `lead` | `main` (merged from `fix/h12-recovery-integration`, pruned) | Merge `cc5c3aef28925d2ac5812c9d0ed61053f04a6091` (Code `375b86e5fae3`) | `MERGED` + `CI_VERIFIED` |
| `N15` | `independent-reviewer` | Independent cross-model review (`gpt-6.3-astra`) | Re-Check #3 on `431d9a97`: **`APPROVE`** | `APPROVED` |
