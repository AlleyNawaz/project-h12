# PROJECT H-12 Corrective Overhaul — Status & Live Agent Roster

- **Date:** 2026-12-13 (Asia/Karachi)
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Original Base Commit (`origin/main`):** `c3ac25cbcf920ff1d0b092f981d0a9116a81912b`
- **Gate A Merged Commit (`origin/main`):** `a76cec9b025c61e06e2c870e1bdcb352911ad94b` (`MERGED`, verified via `git ls-remote`)
- **Hardware / Runtime Verified:** macOS 27.2.1 (Build `26B131`), Apple M1 (`arm64`), 8 GB RAM, Metal WebGPU, Brave Browser `159.1.101.63`, Node `v26.13.1`, pnpm `12.18.0`
- **Delegation Capabilities:** T3 Code MCP `delegate_task` (`isolation: "worktree"`, `appOwnedSubagents: true`), provider `antigravity` (`gemini-4-neon`).

## Release Gate Status
- **Gate A (P0 Motorcycle Repair & Visible Seated Rider — `H12-F01..H12-F08`):** `MERGED` (`a76cec9b025c61e06e2c870e1bdcb352911ad94b`) — Independent Re-Check Review verdict `APPROVE`; `77/77` Vitest + `4/4` GIS + `5/5` typecheck + `0` lint + Next.js build (`11/11` routes) + `verify-motorcycle-p0.mjs` PASS (`Sad 0.000m`, `Wr 0.000m`, `Ft 0.000m`, `65.91 m`, `92.4 km/h`, `Guard 0`, `Freeze none`) + `verify-rebuild.mjs` PASS (`79–90 FPS` WebGPU, `0` console/HTTP/page errors). Honest disclosures preserved: seated rider animation uses labeled `provisional_procedural_ik`, and real-time 10-min/30-min wall-clock soak (`A24`) remains `NOT_RUN`.
- **Gate B (P1 Believable Playable Slice & Realistic Adult Students — `H12-F09..H12-F14`):** `IN_PROGRESS` (Wave 2 specialists launched)
- **Gate C (P2 Complete Original Game Loop & 6 Mission Briefs — `H12-F15..H12-F22`):** `IN_PROGRESS` (Wave 2 specialists launched)
- **Gate D (P3 Device Performance, Memory & Release Candidate — `H12-F23..H12-F24`):** `SPECIFIED`

## Specialist Roster — Wave 1 (P0 Gate A — Complete & Merged)
| Worker Role | Feature IDs | Branch | Status |
| --- | --- | --- | --- |
| `state-worker` | `H12-F01` | `fix/h12-f01-occupancy` (`8971a37`) | `MERGED (a76cec9)` |
| `vehicle-sockets-worker` | `H12-F02` (sockets) | `fix/h12-f02-seat-sockets` (`a995225`) | `MERGED (a76cec9)` |
| `rider-worker` | `H12-F02`, `H12-F07` | `fix/h12-f02-visible-rider` (`ee44976`) | `MERGED (a76cec9)` |
| `physics-worker` | `H12-F03`, `H12-F04` | `fix/h12-f03-f04-motorcycle-physics` (`c842357`) | `MERGED (a76cec9)` |
| `input-focus-worker` | `H12-F05` (input) | `fix/h12-f05-input-focus` (`81225f2`) | `MERGED (a76cec9)` |
| `save-migration-worker` | `H12-F06` (save) | `fix/h12-f06-save-migration` (`84a6fb1`) | `MERGED (a76cec9)` |
| `lead` | `H12-F05`, `H12-F06`, `H12-F08` | `feat/h12-corrective-p0-gate-a` (`b806be5`) | `MERGED (a76cec9)` |
| `gate-a-reviewer` | Independent Review #1 & Re-Check #2 | `feat/h12-corrective-p0-gate-a` | `APPROVED` |

## Specialist Roster — Wave 2 (P1 + P2 — Active Parallel Worktrees)
| Worker Role | Feature IDs | Branch | Isolation | Exclusive Writable Paths | Status |
| --- | --- | --- | --- | --- | --- |
| `w2-cast-missions` | `H12-F12`, `H12-F18`, `H12-F19` | `feat/h12-w2-cast-missions` | `worktree` | `packages/content/src/npcs/roster.ts`, `packages/content/src/missions/catalog.ts`, `packages/gameplay/src/missions/MissionManager.ts`, `tests/missions-cast.test.ts` | `LAUNCHING` |
| `w2-student-schedules` | `H12-F11`, `H12-F15`, `H12-F17` | `feat/h12-w2-student-schedules` | `worktree` | `packages/gameplay/src/campus/**`, `tests/npc-schedules.test.ts` | `LAUNCHING` |
| `w2-traffic-sim` | `H12-F16` | `feat/h12-w2-traffic-sim` | `worktree` | `packages/gameplay/src/traffic/**`, `tests/traffic-sim.test.ts` | `LAUNCHING` |
| `w2-wardrobe-poses` | `H12-F09`, `H12-F10`, `H12-F14` | `feat/h12-w2-wardrobe-poses` | `worktree` | `packages/content/src/settings/presets.ts`, `packages/engine/src/entities/RiggedCharacter.ts`, `packages/engine/src/entities/PlayerAvatar.ts`, `tests/character-wardrobe.test.ts`, `docs/corrective/ASSET_GAPS.md` | `LAUNCHING` |
| `w2-audio-ui-ux` | `H12-F21`, `H12-F22` | `feat/h12-w2-audio-ui-ux` | `worktree` | `packages/engine/src/audio/SpatialAudioEngine.ts`, `packages/ui/src/GameHud.tsx`, `packages/ui/src/PauseDrawer.tsx`, `tests/audio-hud-ux.test.ts` | `LAUNCHING` |
| `lead` | `H12-F13`, `H12-F20`, Integration | `feat/h12-corrective-p1-p2` | parent | `H12Engine.ts`, `NpcAndTrafficSystem.ts`, `WorldBuilder.ts`, `SaveSystem.ts`, barrels, `apps/web/**`, E2E, `docs/corrective/**` | `STANDBY` |
