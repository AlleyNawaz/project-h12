# PROJECT H-12 Corrective Overhaul — Architectural Decisions & Shared Contracts

## D-01: Authoritative Occupancy Reducer (`H12-F01`, `ST-01..ST-05`, `ST-10`, `ST-12`, `ST-13`)
- Pure TypeScript state machine in `packages/gameplay/src/occupancy/OccupancyStateMachine.ts` (zero Three.js or DOM imports).
- Phases: `"OnFoot" | "Entering" | "Seated" | "Exiting" | "Recovering"`.
- Every accepted transition increments monotonic `revision` and updates `transitionGeneration`.
- Stale async completions carrying an older `transitionGeneration` are rejected without mutating state.
- Atomic seat reservation tracks occupied `(vehicleId, seatId)` pairs; rapid/duplicate `REQUEST_ENTER` events are rejected with reason `"already_transitioning"` or `"seat_reserved"`.
- Every `Entering`/`Exiting`/`Recovering` transition has a `3.0 s` bounded timeout that cleanly rolls back to `"OnFoot"` with collision policy `"on_foot_default"`.

## D-02: Documented Save/Restore Occupancy Policy (`ST-13`, `UX-09`)
- Policy identifier: `"safe_on_foot_near_vehicle_v2"`.
- Save payloads persist `player.inVehicleId`, `player.seatId`, and `player.savedVehicleTransform` (when seated) alongside `player.occupancyRestorePolicy`.
- On load, the engine explicitly restores the player via the authoritative `Recovering -> OnFoot` path at a verified capsule-clear position beside the restored vehicle (or campus spawn if obstructed) and notifies the player clearly — never silently dropping `inVehicleId` while claiming seated continuity.

## D-03: Vehicle Seat Socket & Rider Attachment Contract (`H12-F02`, `RI-01..RI-16`)
- Character rest frame faces `+Z`; vehicle local frame faces `-Z`.
- Each `VehicleVisualRig` mounts a `seatSocket` object with live `THREE.Object3D` transforms:
  - `seatAnchor`: parented to `motorcycleLeanGroup` (motorcycles) or `group` (cars/shuttle), rotated `rotation.y = Math.PI` so `seatAnchor` local `+Z` aligns with vehicle forward `-Z`.
  - `leftGripTarget` / `rightGripTarget`: parented to `frontSteerPivot` on motorcycles so handlebar steering automatically drives rider wrist targets.
  - `leftFootpegTarget` / `rightFootpegTarget`: parented to `motorcycleLeanGroup` at exact footpeg world positions.
- Rider composition: `riderWorld = seatAnchor.matrixWorld` (single source of truth; vehicle motion is never applied twice).
- `PlayerAvatar` stays mounted in `scene` with world-matrix sync from `seatAnchor`, preserving `visible = true` in third-person, chase, orbit, and photo views. First-person selectively hides only head/hair meshes, never the body in third-person views.
- Procedural seated motorcycle pose + anatomically clamped 2-bone arm IK is marked explicitly as `provisional_procedural_ik` until human-reviewed authored/retargeted skeletal clips are approved (`RI-04`, `RI-16`).

## D-04: Motorcycle Contact, Brake-to-Reverse & Telemetry Contract (`H12-F03`, `H12-F04`)
- Two-wheel centerline raycast model for `motorcycle`/`scooter` classes (`[0, y, -halfWB]`, `[0, y, +halfWB]`), querying actual Rapier colliders (terrain heightfield, curbs, ramps, decks) while excluding own chassis and player capsule colliders, with instrumented analytical fallback.
- Post-physics snapshot publication: `PhysicsWorld.publishPostStepSnapshots()` runs strictly AFTER `stepSimulation(dt)` so visual rigs, camera, and HUD read current-tick transforms (`ST-07`, `PH-16`).
- Bounded 20-second (`1200`-tick) `VehicleTelemetryRing` and `SuspectedFreezeDetector` (`|throttle| > 0.4` for `> 2.0s`, clear/grounded, disp `< 0.2m`, speed `< 0.1 m/s`).
- Brake-to-reverse state machine: pressing reverse while moving forward (`> 0.4 m/s`) brakes cleanly to a stop without instant reverse; low-speed steering escape torque allows turning away when nose-contacting a solid obstacle (`PH-10`, `A12`).
- Added second commuter motorcycle (`h12-commuter-bike`, **Islamabad 125 Commuter Motorcycle**) to satisfy dual-bike test fixture requirements (`A09`, `12_TEST_STRATEGY.md`).
