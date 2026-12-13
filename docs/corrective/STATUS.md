# PROJECT H-12 Corrective Overhaul — Status & Live Agent Roster

- **Date:** 2026-12-13 (Asia/Karachi)
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Base Commit (`origin/main`):** `c3ac25cbcf920ff1d0b092f981d0a9116a81912b`
- **Active Integration Branch:** `feat/h12-corrective-p0-gate-a`
- **Hardware / Runtime Verified:** macOS 27.2.1 (Build `26B131`), Apple M1 (`arm64`), 8 GB RAM, Metal WebGPU, Brave Browser `159.1.101.63`, Node `v26.13.1`, pnpm `12.18.0`
- **Delegation Capabilities:** T3 Code MCP `delegate_task` (`isolation: "worktree"`, `appOwnedSubagents: true`), provider `antigravity` (`gemini-4-neon`, `thought_level: xhigh`).

## Release Gate Status
- **Gate A (P0 Motorcycle Repair & Visible Seated Rider):** `READY_FOR_MERGE_RECHECK` — All 6 Wave 1 branches `PUSH_VERIFIED`, integrated cleanly with 0 conflicts, independent reviewer #1 (`APPROVE_AFTER_FIXES`) completed, and all 6 High/Blocker + 4 Medium + 2 Low findings fixed and re-verified: `77/77` Vitest + `4/4` GIS + `5/5` typecheck + `0` lint + Next.js build (`11/11` routes) + `verify-motorcycle-p0.mjs` PASS (`Sad 0.000m`, `Wr 0.000m`, `Ft 0.000m`, `65.91 m`, `92.4 km/h`, `Guard 0`, `Freeze none`) + `verify-rebuild.mjs` PASS (`79–90 FPS` WebGPU, `0` console/HTTP/page errors). Remaining honest disclosures: seated rider animation uses labeled `provisional_procedural_ik` (subject to P1/P2 realistic character/clip review) and full 10-min/30-min wall-clock soak (`A24`) is `NOT_RUN`.
- **Gate B (P1 Believable Playable Slice & Realistic Adult Students):** `READY_AFTER_GATE_A_MERGE`
- **Gate C (P2 Complete Original Game Loop & 6 Mission Briefs):** `SPECIFIED`
- **Gate D (P3 Device Performance, Memory & Release Candidate):** `SPECIFIED`

## Specialist Roster (Wave 1 — P0 Gate A)
| Worker Role | Feature IDs | Branch | Isolation | Permitted Writable Paths | Status |
| --- | --- | --- | --- | --- | --- |
| `state-worker` | `H12-F01` | `fix/h12-f01-occupancy` | `worktree` | `packages/gameplay/src/occupancy/**`, `tests/occupancy.test.ts` | `PUSH_VERIFIED (8971a37)` |
| `vehicle-sockets-worker` | `H12-F02` (sockets) | `fix/h12-f02-seat-sockets` | `worktree` | `packages/content/src/vehicles/specs.ts`, `packages/engine/src/entities/VehicleFactory.ts`, `tests/vehicle-sockets.test.ts` | `PUSH_VERIFIED (a995225)` |
| `rider-worker` | `H12-F02`, `H12-F07` | `fix/h12-f02-visible-rider` | `worktree` | `packages/engine/src/entities/RiggedCharacter.ts`, `packages/engine/src/entities/PlayerAvatar.ts`, `packages/engine/src/entities/rider/**`, `tests/rider-contract.test.ts` | `PUSH_VERIFIED (ee44976)` |
| `physics-worker` | `H12-F03`, `H12-F04` | `fix/h12-f03-f04-motorcycle-physics` | `worktree` | `packages/engine/src/physics/PhysicsWorld.ts`, `packages/engine/src/physics/VehicleTelemetry.ts`, `tests/physics-regression.test.ts`, `tests/motorcycle.test.ts` | `PUSH_VERIFIED (c842357)` |
| `input-focus-worker` | `H12-F05` (input) | `fix/h12-f05-input-focus` | `worktree` | `packages/engine/src/input/InputManager.ts`, `tests/input-focus.test.ts` | `PUSH_VERIFIED (81225f2)` |
| `save-migration-worker` | `H12-F06` (save) | `fix/h12-f06-save-migration` | `worktree` | `packages/gameplay/src/save/SaveSystem.ts`, `tests/save-migration.test.ts` | `PUSH_VERIFIED (84a6fb1)` |
| `lead` | `H12-F05`, `H12-F06`, `H12-F08` | `feat/h12-corrective-p0-gate-a` | parent | `H12Engine.ts`, `CameraController.ts`, `GameHud.tsx`, `PlayExperience.tsx`, barrels, E2E, `docs/corrective/**` | `PUSH_VERIFIED (pending re-check)` |
| `gate-a-reviewer` | Independent Review #1 | `feat/h12-corrective-p0-gate-a` | read-only review | none (audit diff & evidence) | `COMPLETED (APPROVE_AFTER_FIXES; all 12 items fixed)` |
