# PROJECT H-12 Corrective Overhaul — Architectural Decisions & Shared Contracts

## D-01: Authoritative Occupancy Reducer (`H12-F01`, `ST-01..ST-05`, `ST-10`, `ST-12`, `ST-13`)
- Pure TypeScript state machine in `packages/gameplay/src/occupancy/OccupancyStateMachine.ts` (zero Three.js or DOM imports).
- Phases: `"OnFoot" | "Entering" | "Seated" | "Exiting" | "Recovering"`.
- Monotonic `revision` and `transitionGeneration` reject stale async completions; atomic seat reservation blocks duplicate entries; `3.0 s` bounded timeout rolls back cleanly to `"OnFoot"`.

## D-02: Documented Save/Restore Occupancy Policy (`ST-13`, `UX-09`, `MI-13`)
- Policy identifier: `"safe_on_foot_near_vehicle_v2"`.
- Schema v2 saves persist `player.inVehicleId`, `player.seatId`, `player.savedVehiclePosition`, `player.savedVehicleYawRad`, plus optional v2 mission state (`rewardedMissionIds`, `relationships`, `worldFlags`, `savedPhotoObjectiveIds`, `lastCheckpointIndex`, `declinedMissionIds`, suspended/failed checkpoints).
- Legacy v1 mission IDs migrate via `LEGACY_MISSION_ID_ALIASES`; unknown IDs fail safely without softlocking. Atomic IndexedDB `${slotId}__backup` protects against interrupted writes.

## D-03: Vehicle Seat Socket & Rider Attachment Contract (`H12-F02`, `RI-01..RI-16`)
- Character rest frame faces `+Z`; vehicle local frame faces `-Z`. Live 3D `seatSocket` nodes (`seatAnchor`, `leftGripTarget`, `rightGripTarget`, `leftFootpegTarget`, `rightFootpegTarget`) drive clamped rotational 2-bone IK (`~0.000 m` idle error).
- Open-cabin motorcycles automatically equip a bone-socketed matte commuter helmet on mount and remove it cleanly on dismount; first-person head culling hides both head meshes and helmet.
- Seated animation remains explicitly labeled `provisional_procedural_ik` until human-reviewed authored/retargeted clips are integrated (`RI-04`, `RI-16`).

## D-04: Motorcycle Contact, Brake-to-Reverse & Telemetry Contract (`H12-F03`, `H12-F04`)
- Two-wheel centerline Rapier raycast contact over heightfield, solid convex-hull stunt ramp wedges, and curbs; brake-to-reverse stop gate; low-speed obstacle-escape steering; CCD (`setCcdEnabled(true)`); post-step snapshot publication (`ST-07`, `PH-16`); 20-second `VehicleTelemetryRing` and `SuspectedFreezeDetector`; dual motorcycle fixtures (`h12-scooter` + `h12-commuter-bike`).

## D-05: Eight-Character Fictional Cast & Six Original Missions (`H12-F12`, `H12-F18`, `H12-F19`)
- All 8 adult fictional characters (`npc_tariq`, `npc_bilal`, `npc_amina`, `npc_hira`, `npc_sana`, `npc_faraz`, `npc_zoya`, `npc_naveed`) live in `packages/content/src/npcs/roster.ts` with branching `dialogueNodes`, relationship deltas, and honest `languageReviewStatus: "draft_pending_reviewer"` tags for Roman Urdu drafts (`NP-11`).
- All 6 original mission briefs (`m01_first_ride` through `m06_evening_showcase`) run in pure-TS `MissionManager` with swept 2D checkpoint crossing (`MI-04`), camera-facing photo validation (`M03`), checkpoint fail/retry/suspend/abandon, skippable `M06` presentation, strictly idempotent once-only rewards (`rewardedMissionIds`, `A51`), and persistent world-consequence props (`WorldBuilder.setWorldConsequenceFlags`).

## D-06: Pure-TS Campus Daily Schedules, Food Economy & District Policy (`H12-F11`, `H12-F15`, `H12-F17`)
- `CampusScheduleSystem` drives 24 stable adult students (`stu_01..stu_24`, `peacefulOnly: true`) across 6 simulation-time windows, 7 spine anchors, exclusive 6-seat cafeteria reservations aligned to the Chai & Courtyard Canteen pergola stools, smooth rain-shelter transitions, personal spacing/greeting cooldown, and 10-second stuck replanning.
- `FoodStallEconomy` anchors Naveed Ansari's Chai & Courtyard Canteen and Mehr Bazaar Chai Cart with transparent Campus Credits pricing and stamina recovery (`WO-04`).
- `DistrictPolicy` strictly separates peaceful `h12_campus_core`, `mehr_bazaar`, and `darya_works` from opt-in `south_ring_quarry`, provides explicit bounded weather grip modifiers (`WO-12`), and guards unloaded route segments (`DistrictStreamingGuard`, `WO-11`).

## D-07: Left-Hand Lane-Graph Traffic Simulation (`H12-F16`)
- Pure-TS `TrafficSimulation` (`packages/gameplay/src/traffic/`) implements Pakistani left-hand lanes, stop lines, pedestrian crossing yield, junction reservations + blocked-exit checks, FIFO queue draining, explainable deadlock recovery (`deadlockLog`), parking bay phases (`approach -> align -> stop -> parked -> departure`), occupancy protection, and `getDiagnostics()` telemetry wired live into `NpcAndTrafficSystem`.

## D-08: Honest Asset Provenance & Realism Gap Governance (`H12-F09`, `H12-F14`, `AR-03`, `AR-04`, `AR-18`)
- All 56 bundled CC0-1.0 files and runtime procedural fixtures are audited in `docs/corrective/ASSET_GAPS.md`. Stylized Quaternius/Kenney CC0 GLBs and procedural rigs are explicitly disclosed as `PROVISIONAL_CC0_FIXTURE` / `PROVISIONAL_PROCEDURAL_FIXTURE` pending commissioned realistic replacements — never misrepresented as final photorealistic signoff.
