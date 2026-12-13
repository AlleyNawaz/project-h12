# Changelog

All notable changes to PROJECT H-12 are documented in this file using Conventional Commits.

## [0.2.0] - 2026-12-13 — PROJECT H-12: REBUILT Overhaul

### Added
- **Verified CC0-1.0 Asset Suite (`assets-manifests/assets-cc0.json`, `tools/assets/fetch_cc0_assets.py`):** Integrated 56 verified CC0-1.0 assets (`28.95 MiB`) including Poly Haven 1K PBR textures (`asphalt_02`, `concrete_pavers_02`, `brushed_concrete_04`, `brick_wall_005`, `grass_ground`, `bark_brown_01`), 4 Poly Haven 1K HDRI skies (`kloofendal_43d_clear_puresky`, `belfast_sunset_puresky`, `kloofendal_overcast_puresky`, `clarens_night_01`), 10 Quaternius rigged `SkinnedMesh` adult humans, Quaternius branching trees/bushes/shopfronts/benches/signs, and Kenney sculpted vehicles & curved street lamps.
- **PBR & HDRI IBL Lighting (`AssetLoader.ts`, `ProceduralPBR.ts`, `AtmosphereSystem.ts`):** Added cached GLB/PBR/HDR loader with metric `Box3` normalization, real 1K Poly Haven PBR upgrades over instant procedural fallbacks, HDRI `scene.environment` / `scene.background` IBL across Noon, Golden Hour, Monsoon Rain, and Clear Night, plus cool opposite fill lighting and diagonal rain streaks.
- **Rigged Characters & Living Campus Streets (`RiggedCharacter.ts`, `PlayerAvatar.ts`, `NpcAndTrafficSystem.ts`):** Replaced all primitive humanoid and vehicle geometry with rigged adult CC0 skeletons (smooth 9-state skeletal blending + `skinWeight` sanitizer), 5 waving Story NPCs, 24 active walking adult pedestrians concentrated along Knowledge Commons Plaza & Scholar Avenue, and 9 sculpted CC0 traffic cars with wheel spin, lane offset, braking, and player yielding.
- **Detailed Architecture, Foliage & Sculpted Vehicles (`WorldBuilder.ts`, `VehicleFactory.ts`):** Replaced cone/blob trees with 566 GPU-instanced CC0 branching trees and 46 shrubs; added stone base plinths, overhanging eaves, landmark awnings, 3 plaza shopfronts, batched curbs, 14 zebra crosswalks, instanced curved lamps, 14 benches, street signs, Kenney CC0 GLB cars with steering/spinning wheels + PBR clearcoat, and a multi-part sculpted Margalla Touring Motorcycle.
- **Player Vitals & Isolated Fictional Action District (`PlayerVitals.ts`, `NotificationQueue.ts`, `ActionArenaState.ts`, `ActionArenaSystem.ts`, `@h12/ui`):** Added Health & Stamina vitals, HUD bars, peaceful vs fictional zone badges, 6 rigged wardrobe outfits, 5 one-click atmosphere presets, and the spatially isolated **South Ring Quarry Arena** (`X: [-390..-250], Z: [350..470]`) featuring 3 rigged sparring rivals with HP bars & telegraph rings, 3 stunt jump ramps, and a 5-checkpoint stunt pursuit with sculpted chaser car while strictly keeping the H-12 campus core peaceful.
- **Regression Verification (`tests/vitals-arena.test.ts`, `tests/physics-regression.test.ts`, `tests/e2e/verify-rebuild.mjs`):** Expanded automated test suite to 20 Vitest tests + 4 Python GIS tests + multi-time-of-day WebGPU Playwright verification.

### Fixed
- **BUG-01:** Fixed simultaneous `"Vehicle Boarded"` toast and `"On Foot"` HUD state via `NotificationQueue` TTL eviction, category deduplication, atomic occupancy state, and UI guard.
- **BUG-09:** Fixed Rapier3D column-major terrain heightfield X/Z axis transposition (`PhysicsWorld.ts`), disabled kinematic player capsule collider while seated inside a driven vehicle so cars never fall through the road, added vehicle floor guards, and fixed ground-snap hysteresis at South Ring Quarry Arena.
- **BUG-10:** Fixed F3 WebGPU draw call counter (`RendererFactory.ts`) to report per-frame `wgpu.info.render.drawCalls` rather than cumulative app-lifetime render calls.
- **BUG-11:** Bundled real CC0 512x512 Kenney `Textures/colormap.png` files and removed base64 loader override to eliminate all console/HTTP asset errors (`0` errors across all verified views).

## [0.1.0] - 2026-12-13

### Added
- **Geospatial Pipeline (`tools/gis/`):** Offline Python pipeline ingesting public Sector H-12 OpenStreetMap v0.6 geometry, projecting WGS84 to EPSG:32643 (UTM 43N) and local metric coordinates, stripping 32 private/residential/security ways, and outputting deterministic world data (`62` buildings, `115` roads, `150` footways, `566` native trees, `65` spatial tiles).
- **Monorepo & CI:** Strict TypeScript pnpm workspace (`@h12/content`, `@h12/gameplay`, `@h12/engine`, `@h12/ui`, `@h12/web`), Vitest suite, ESLint 10 flat config, and `.github/workflows/ci.yml`.
- **3D Engine & Physics (`@h12/engine`):** Three.js 0.187 `WebGPURenderer` with WebGL 2 fallback, Rapier3D 0.21 WASM 60 Hz physics, kinematic character controller, 4 original raycast-suspension vehicles, spatial Web Audio soundscape.
- **Gameplay & UI (`@h12/gameplay`, `@h12/ui`):** 5 playable Story & Side missions, NPC dialogue, Campus Credits economy, live vector minimap & interactive fast-travel campus map (`© OSM`), Photo Mode PNG capture, F3 performance telemetry, and checksum-verified IndexedDB save/load with JSON export/import.
- **Editorial Website (`@h12/web`):** Commercial Next.js 16 website (`/`, `/play`, `/controls`, `/system-requirements`, `/credits`, `/privacy`, `/changelog`, `/docs`) with live WebGPU 3D Golden Hour hero camera.
