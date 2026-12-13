# Performance Report

All metrics below were directly measured on **2026-12-13** during automated Playwright execution (`node tests/e2e/verify-rebuild.mjs`) against the production Next.js 16.5.1 build (`pnpm build` + `pnpm start`).

## Test Hardware & Browser Environment
- **OS:** macOS 27.2.1 (Build 26B131)
- **CPU / GPU:** Apple M1 (8 GB Unified RAM, Metal 4)
- **Browser:** Brave Browser (Chromium-based, WebGPU enabled via Metal)
- **Viewport:** `1440 x 900` (`High` preset, `renderScale = 1.0`, `shadowMapSize = 2048`, `drawDistance = 760 m`, `vegetationDensity = 0.62`, `pedestrianCount = 24`, `trafficCount = 9`)

## Measured Runtime Telemetry (`/play` — Post-Overhaul CC0 GLB/PBR/HDRI)
| Scenario | Backend | Median FPS | p50 Frame | p95 Frame | Physics Step | Per-Frame Draw Calls | Triangles | Active Tiles | JS Heap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Golden Hour Spawn (Knowledge Commons Plaza) | WebGPU | 56 FPS | 17.9 ms | 30.6 ms | 0.3 ms | 1,317 | 1,997.3k | 37 / 65 | 103.4 MB |
| Noon Daylight (Clear PureSky HDRI) | WebGPU | 52 FPS | 19.2 ms | 30.2 ms | 0.2 ms | 1,282 | 1,996.2k | 37 / 65 | 144.1 MB |
| Clear Night (Night HDRI + Lamps + Windows) | WebGPU | 47 FPS | 21.5 ms | 30.2 ms | 0.2 ms | 1,067 | 1,862.5k | 37 / 65 | 138.7 MB |
| Monsoon Rain (Overcast HDRI + Wet PBR + Rain) | WebGPU | 56 FPS | 18.0 ms | 26.3 ms | 0.3 ms | 1,306 | 1,997.3k | 37 / 65 | 184.4 MB |
| Driving Potohar Touring Sedan (`XYZ [220, 0.4, 301.9]`) | WebGPU | 46 FPS | 21.7 ms | 26.1 ms | 0.3 ms | 1,267 | 1,982.5k | 37 / 65 | 193.2 MB |
| South Ring Quarry Arena (Sparring + 3 Rigged Rivals) | WebGPU | 57 FPS | 17.4 ms | 29.9 ms | 0.7 ms | 982 | 1,955.9k | 32 / 65 | 128.4 MB |

## Asset & World Footprint
- `packages/content/src/world/h12-world.json`: `376.9 KiB` uncompressed (real OpenStreetMap Sector H-12 geometry).
- `apps/web/public/assets/`: `28.95 MiB` total across 56 verified CC0-1.0 files (Poly Haven 1K PBR sets, 4 Poly Haven 1K HDRIs, 10 Quaternius rigged adult human GLBs, Quaternius branching trees/shrubs/shopfronts/props, Kenney sculpted vehicle & street-lamp GLBs + colormaps).
- Future optimization (`TD-03`): add distance LOD / merged meshes for distant pedestrians and per-tile buildings to bring WebGPU per-frame draw calls below `450` and push High-preset frame rates above `60 FPS` on Apple M1.
