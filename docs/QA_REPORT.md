# PROJECT H-12 QA Report

All entries in this report are backed by actual executed commands and measured results.

## 1. Automated Verification Results — Post-Overhaul (2026-12-13)
- **TypeScript Strict Check (`pnpm typecheck`):** PASS across all 5 workspaces (`@h12/content`, `@h12/gameplay`, `@h12/engine`, `@h12/ui`, `@h12/web`).
- **ESLint Strict Check (`pnpm lint`):** PASS (`0` errors, `0` warnings).
- **Vitest Unit & Integration Suite (`pnpm test`):** PASS (`20/20` tests across 3 suites in `630 ms`):
  - `tests/gameplay.test.ts` (`8/8`): H-12 world schema, Potohar terrain elevation/normals, vehicle/mission/NPC catalogs, 60 Hz FixedStepClock clamping, ECS ordered systems, Islamabad atmosphere/weather/monsoon wetness, MissionManager progression/unlocks, SaveSystem Zod + FNV-1a checksum tamper rejection.
  - `tests/vitals-arena.test.ts` (`9/9`): Health/Stamina sprint drain & exhaustion recovery, peaceful campus damage rejection, BUG-01 TTL notification queue replacement & eviction, strict South Ring Quarry Arena spatial isolation, 3-rival sparring wave AI & completion, 5-checkpoint stunt pursuit & heat escalation.
  - `tests/physics-regression.test.ts` (`3/3`): Rapier3D column-major heightfield X/Z alignment (`< 0.15 m` across non-diagonal campus and South Ring Arena probes), Potohar Touring Sedan grounded driving (`> 4 m` horizontal travel, never dropping underground), and 60 consecutive grounded idle frames at South Ring Quarry Arena.
- **Python GIS Unit Suite (`pnpm test:gis`):** PASS (`4/4` tests in `0.234 s`: UTM 43N round-trip `< 1 mm`, local axis orientation, private/hostel/security tag stripping, deterministic SHA-256 hash).
- **Production Next.js 16.5.1 Build (`pnpm build`):** PASS (`11/11` static routes compiled and prerendered cleanly).

## 2. Playwright Real-Browser WebGPU Verification (`tests/e2e/verify-rebuild.mjs`)
Executed against `http://127.0.0.1:3000` in Brave Browser (Apple M1 Metal WebGPU, `1440 x 900`, `High` preset):
- **Console Errors:** `0`
- **HTTP >= 400 Errors:** `0`
- **Uncaught Page Errors:** `0`
- **Captured & Visually Inspected Gameplay Proof (`.qa-artifacts/rebuild-*.png`):**
  - `rebuild-landing.png`: Live real-time WebGPU 3D hero flying over the overhauled H-12 campus with branching CC0 trees and stone-plinth glazed academic blocks.
  - `rebuild-golden-hour.png`: `56 FPS` (`p50 17.9 ms`, `Calls 1,317`, `Heap 103.4 MB`) — rigged adult player avatar, parked sculpted Potohar Touring Sedan & Margalla Touring Motorcycle, moving sculpted red hatchback & yellow van, walking rigged pedestrians, branching trees, travertine pavers, stone plinths, curved lamps, and Health/Stamina + Minimap HUD.
  - `rebuild-noon.png`: `52 FPS` (`p50 19.2 ms`, `Calls 1,282`) — bright Poly Haven clear sky HDRI with live traffic passing Knowledge Commons Plaza.
  - `rebuild-night.png`: `47 FPS` (`p50 21.5 ms`, `Calls 1,067`) — deep Poly Haven night HDRI (`clarens_night_01.hdr`), glowing multi-floor academic windows, headlights/taillights, and campus street lighting.
  - `rebuild-monsoon.png`: `56 FPS` (`p50 18.0 ms`, `Calls 1,306`) — overcast Poly Haven HDRI, active diagonal rain streaks, darkened wet asphalt & stone pavers.
  - `rebuild-driving.png`: `46 FPS` (`p50 21.7 ms`, `Calls 1,267`) — Potohar Touring Sedan driving cleanly along the campus road toward the zebra crosswalk (`XYZ [220, 0.4, 301.9]`, `18 KM/H`) past waving Story NPC Tariq; exiting via `F` restores `On Foot (3rd Person)` with **zero** stale `"Vehicle Boarded"` toast (BUG-01 verified fixed).
  - `rebuild-arena-sparring.png`: `57 FPS` (`p50 17.4 ms`, `Calls 982`) — isolated fictional South Ring Quarry Arena (`XYZ [-318, 0.1, 358]`) with player standing cleanly grounded, 3 rigged sparring rivals (`Vex`, `Kael`, `Nadia-V`), floating HP bars, pulsing attack telegraph ring, stunt ramp, and live HP/Stamina/Score HUD.
  - `rebuild-arena-pursuit.png`: Sculpted `sedan_sports.glb` pursuit chaser active inside arena bounds with `HEAT 1/3`, `CHECKPOINTS 1/5`, and glowing amber checkpoint diamond on minimap.
  - `rebuild-map.png`: Interactive OpenStreetMap Sector H-12 map displaying all 10 campus landmarks alongside the spatially isolated amber-hatched **South Ring Arena** fast-travel zone.

## 3. Defects Discovered and Fixed Across Initial Build & Overhaul
1. Tailwind v4 `@source` resolution for `@h12/ui` HUD overlay classes -> **Fixed**.
2. Missing favicon 404 console errors -> **Fixed (`apps/web/src/app/icon.svg`)**.
3. Floating rooftop props over C-shaped Civic Hall courtyard -> **Fixed via point-in-polygon roof containment**.
4. **BUG-01** contradictory `"Vehicle Boarded"` toast while `"On Foot"` -> **Fixed via `NotificationQueue` TTL/category dedup + `PlayerVitals` occupancy + UI filter**.
5. **BUG-02..BUG-08** prototype capsules, cone trees, dark shadows, blurry terrain, empty streets, boxy cars, missing vitals/arena -> **Replaced end-to-end across Waves 0–4 with 56 verified CC0-1.0 GLB/PBR/HDRI assets and isolated South Ring Quarry Arena**.
6. **BUG-09** vehicle falling through terrain when driven (`Y = -77.9`) and player jump-arm flicker at South Ring Arena (`[-318, 358]`) -> **Fixed Rapier3D column-major heightfield X/Z transposition, disabled kinematic player collider while driving, added vehicle terrain floor guard & smooth ground snap; locked down with `tests/physics-regression.test.ts`**.
7. **BUG-10** cumulative lifetime WebGPU draw call counter (`395 -> 3,545`) -> **Fixed in `RendererFactory.ts` using per-frame `wgpu.info.render.drawCalls`**.
8. **BUG-11** Kenney external `Textures/colormap.png` 404/ImageBitmap errors -> **Bundled real CC0 512x512 colormaps and removed base64 URL modifier -> `0` console/HTTP errors**.
