# PROJECT H-12: REBUILT — Performance Log

## Hardware & Test Environment
- **Host:** macOS 27.2.1 (Apple M1, 8 GB Unified Memory, Metal 4)
- **Browser:** Brave Browser (Chromium-based, WebGPU enabled via Metal)
- **Viewport:** `1440 x 900` (`High` preset, `renderScale = 1.0`, `shadowMapSize = 2048`, `drawDistance = 760 m`, `vegetationDensity = 0.62`, `pedestrianCount = 24`, `trafficCount = 9`)
- **Verification Harness:** `node tests/e2e/verify-rebuild.mjs` against production `next start` (`pnpm build`)

## Pre-Overhaul Baseline (`b7bec98`)
- Golden Hour Spawn: `294 FPS`, `p50 3.4 ms`, `p95 7.1 ms`, `Physics 0.3 ms`, `380 calls`, `432.8k tris`, `108 MB heap`.
- Monsoon Rain: `278 FPS`, `p50 3.6 ms`, `p95 8.3 ms`, `Physics 0.3 ms`, `1,030 calls`, `431.9k tris`, `124.7 MB heap`.
- Visual quality gate: **FAILED** (primitive capsule humans, cone/blob trees, dark shadows, empty visible streets, boxy vehicles, BUG-01 stale notification).

## Post-Overhaul Measured Results (`W4-INTEGRATE-QA`, 2026-12-13)
All 6 scenarios rendered with **1K Poly Haven PBR textures**, **1K Poly Haven HDRI IBL skies**, **33 rigged CC0 `SkinnedMesh` characters** (player + 5 Story NPCs + 24 pedestrians + 3 arena rivals), **566 GPU-instanced CC0 branching trees + 46 shrubs**, **14 sculpted vehicles + Touring Motorcycle**, and **Rapier3D 60 Hz WASM physics**:

| Scenario | Backend | Median FPS | p50 Frame | p95 Frame | Physics Step | Per-Frame Draw Calls* | Triangles | Active Tiles | JS Heap | Errors |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Golden Hour Spawn (Knowledge Commons Plaza) | WebGPU | **56 FPS** | 17.9 ms | 30.6 ms | 0.3 ms | 1,317 | 1,997.3k | 37 / 65 | 103.4 MB | 0 |
| Noon Daylight (Clear PureSky HDRI) | WebGPU | **52 FPS** | 19.2 ms | 30.2 ms | 0.2 ms | 1,282 | 1,996.2k | 37 / 65 | 144.1 MB | 0 |
| Clear Night (Night HDRI + Lamps + Windows) | WebGPU | **47 FPS** | 21.5 ms | 30.2 ms | 0.2 ms | 1,067 | 1,862.5k | 37 / 65 | 138.7 MB | 0 |
| Monsoon Rain (Overcast HDRI + Wet PBR + Rain) | WebGPU | **56 FPS** | 18.0 ms | 26.3 ms | 0.3 ms | 1,306 | 1,997.3k | 37 / 65 | 184.4 MB | 0 |
| Driving Potohar Touring Sedan (`XYZ [220, 0.4, 301.9]`) | WebGPU | **46 FPS** | 21.7 ms | 26.1 ms | 0.3 ms | 1,267 | 1,982.5k | 37 / 65 | 193.2 MB | 0 |
| South Ring Quarry Arena (Sparring + 3 Rigged Rivals) | WebGPU | **57 FPS** | 17.4 ms | 29.9 ms | 0.7 ms | 982 | 1,955.9k | 32 / 65 | 128.4 MB | 0 |

*\*Note on Draw Calls:* Three.js 0.187 `WebGPURenderer` `info.render.drawCalls` counts both the directional shadow pass and main camera pass across all individual `SkinnedMesh` character submeshes (~33 characters x 6–8 meshes x 2 passes) and sculpted GLB vehicles. Next optimization target (`TD-03`): merge per-character static accessories / add distance LOD culling for distant pedestrians & buildings to pull per-frame draw calls below 450 and push High-preset WebGPU FPS back above 60 FPS on Apple M1.
