# Performance Report

All metrics below were directly measured on **2026-12-13** during automated Playwright execution against the production Next.js 16 build (`pnpm build` + `pnpm start`).

## Test Hardware & Browser Environment
- **OS:** macOS 27.2.1 (Build 26B131)
- **CPU / GPU:** Apple M1 (8 GB Unified RAM, Metal 4)
- **Browser:** Brave Browser (Chromium-based, WebGPU enabled via Metal)
- **Viewport:** `1440 x 900` (`High` preset, `renderScale = 1.0`, `shadowMapSize = 2048`, `drawDistance = 760 m`)

## Measured Runtime Telemetry (`/play`)
| Scenario | Backend | Median FPS | p50 Frame | p95 Frame | Physics Step | Draw Calls | Triangles | Active Tiles | JS Heap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Golden Hour Spawn (Knowledge Commons Plaza) | WebGPU | 294 FPS | 3.4 ms | 7.1 ms | 0.3 ms | 380 | 432.8k | 37 / 65 | 108.0 MB |
| Monsoon Rain (Wet Asphalt + Rain Particles + Emissive Windows) | WebGPU | 278 FPS | 3.6 ms | 8.3 ms | 0.3 ms | 1,030* | 431.9k | 37 / 65 | 124.7 MB |

*Note on Monsoon Rain draw calls:* WebGPU renders additional light-cluster/shadow passes when the 4 dynamic pooled street lamps activate alongside the directional light; frame times remain `3.6 ms` p50 / `8.3 ms` p95 (`278 FPS`). Future optimization (`TD-03`): merge per-tile building roofs/parapets to drop baseline draw calls from 380 below 160.

## Compiled World Payload
- `packages/content/src/world/h12-world.json`: `376.9 KiB` uncompressed (procedural PBR textures generated at runtime on client; zero multi-megabyte image bundles).
