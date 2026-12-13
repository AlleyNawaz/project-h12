# PROJECT H-12: REBUILT — Known Bugs & Root Causes

| ID | Symptom | Root Cause | Fix Target | Status |
| --- | --- | --- | --- | --- |
| BUG-01 | Simultaneous `"Vehicle Boarded"` toast and `"On Foot (3rd Person)"` HUD | `H12Engine.pushNotification()` stored notifications forever without TTL and never replaced/cleared vehicle status notifications upon exit. | W1-A (`NotificationQueue` with TTL & category dedup + explicit `PlayerOccupancyState`) | in-progress |
| BUG-02 | Primitive capsule/sphere humanoids | `PlayerAvatar.ts` and `NpcAndTrafficSystem.ts` assembled geometric primitives instead of loading rigged GLB skeletons. | W1-C & W2-C (Quaternius CC0 rigged human GLBs + `AnimationMixer`) | in-progress |
| BUG-03 | Cone and blob trees | `WorldBuilder.ts` instanced `ConeGeometry` and `IcosahedronGeometry` instead of branching tree meshes. | W2-A (Quaternius Nature Pack CC0 GLB branching trees & bushes) | in-progress |
| BUG-04 | Harsh dark shadows & flat car paint | Scene lacked `PMREMGenerator` HDRI `scene.environment` IBL. | W1-B (Poly Haven 1K HDRI IBL for Noon, Golden Hour, Monsoon, Night) | in-progress |
| BUG-05 | Blurry/stretched ground & boxy buildings | Low-res procedural 256px canvas noise stretched over 1360m terrain + bare extruded boxes without plaza shopfronts/curbs/crosswalks. | W1-B & W2-A (Poly Haven 1K PBR textures + architectural shopfronts, curbs, crosswalks, benches, signs) | in-progress |
| BUG-06 | Empty visible streets near spawn | Pedestrians and traffic spread too thinly over 1 km^2 instead of prioritizing active campus spine. | W2-C (Dense vertical slice around Knowledge Commons, Scholar Avenue & Indus Loop) | in-progress |
| BUG-07 | Boxy vehicles | `VehicleFactory.ts` built box-composite cars instead of loading sculpted GLB vehicle meshes. | W2-B (Kenney Car Kit CC0 GLB vehicles + sculpted motorcycle) | in-progress |
| BUG-08 | Missing health/stamina & fictional action gameplay | Gameplay loop had exploration/missions only, no vitals or isolated off-campus arcade action zone. | W1-A, W3-A, W3-B (Vitals + isolated South Ring Quarry Arena) | in-progress |
