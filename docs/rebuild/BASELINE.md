# PROJECT H-12: REBUILT — Baseline Audit

- **Audit Date:** 2026-12-13
- **Repository:** `https://github.com/AlleyNawaz/project-h12.git`
- **Base Commit Audited:** `b7bec98` (`main` == `origin/main`)
- **Dirty Files Noted Before Overhaul:**
  - `M apps/web/next-env.d.ts` (Next.js 16 dev type path update)
  - `?? apps/web/AGENTS.md` (Next.js 16 auto-generated workspace notice; preserved and committed cleanly)
- **Active Run Command:** `pnpm dev` / `pnpm build && pnpm start` (`http://localhost:3000/play`)
- **Existing Stack Retained:** TypeScript 5.9.3 strict pnpm monorepo (`apps/web`, `packages/content`, `packages/gameplay`, `packages/engine`, `packages/ui`), Three.js 0.187.0 (`WebGPURenderer` + `WebGLRenderer`), Rapier3D 0.21.0 WASM (`60 Hz` fixed step), Next.js 16.5.1, React 19.3.1, Zod 4.6.7, Vitest 5.1.2, Playwright 1.66.0, offline WGS84->UTM43N OSM GIS pipeline (`tools/gis/`).

## Observed Baseline Visual & Gameplay Defects (Screenshot & Code Audit)
1. **Primitive Humanoid Shapes:** `PlayerAvatar.ts` and `NpcAndTrafficSystem.ts` used raw `CapsuleGeometry` + `SphereGeometry` limbs instead of skeletal rigged GLB adult human characters with `AnimationMixer` blending.
2. **Cone & Blob Trees:** `WorldBuilder.ts` rendered `ConeGeometry` and `IcosahedronGeometry` clusters instead of branching organic tree GLB models (`CommonTree`, `PineTree`, `BirchTree`, `Bush`).
3. **Dark Unbalanced Lighting & Missing IBL:** Scene relied on directional + hemisphere light without `PMREMGenerator` HDRI environment maps, leaving shadow sides dark and car/glass surfaces flat.
4. **Blurry / Low-Detail Ground & Repetitive Box Buildings:** Terrain and buildings lacked real photogrammetry 1K PBR texture maps (`asphalt_02`, `concrete_pavers_02`, `brick_wall_005`, `brushed_concrete_04`, `grass_ground`) and detailed ground-floor shopfronts, balconies, curbs, crosswalks, benches, and street signage.
5. **Boxy Vehicles & Missing Motorcycle/Scooter Fidelity:** `VehicleFactory.ts` built box-composite cars rather than sculpted GLB car meshes with proper wheel wells, grilles, windshields, lights, and wheel rigging.
6. **Empty Visible Streets Near Spawn:** Ambient pedestrians and traffic agents were thinly scattered across 1 km x 1 km instead of populating a dense, active vertical-slice plaza & two connected boulevards (Scholar Avenue + Indus Loop) right where the player spawns.
7. **Simultaneous Vehicle Notification / On-Foot HUD Bug (Root Cause Reproduced!):** In `H12Engine.ts`, `pushNotification()` appended to `this.notifications` with **no expiration TTL** and never cleared vehicle-status toasts upon exiting a vehicle, leaving `"Vehicle Boarded"` visible simultaneously with `"On Foot (3rd Person)"`.
8. **Missing Health/Stamina & Isolated Fictional Action District:** Player had no health/stamina simulation or separate off-campus fictional arcade sparring/stunt-pursuit arena.
