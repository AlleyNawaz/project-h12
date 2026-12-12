# PROJECT H-12 QA Report

All entries in this report are backed by actual executed commands and measured results.

## 1. Automated Verification Results (2026-12-13)
- **TypeScript Strict Check (`pnpm typecheck`):** PASS across all 5 workspaces (`@h12/content`, `@h12/gameplay`, `@h12/engine`, `@h12/ui`, `@h12/web`).
- **ESLint Strict Check (`pnpm lint`):** PASS (0 errors, 0 warnings).
- **Vitest Unit & Integration Suite (`pnpm test`):** PASS (8/8 tests in 16 ms: H-12 world schema, Potohar terrain elevation/normals, vehicle/mission/NPC catalogs, 60 Hz FixedStepClock clamping, ECS ordered systems, Islamabad atmosphere/weather/monsoon wetness, MissionManager progression/unlocks, SaveSystem Zod + FNV-1a checksum tamper rejection).
- **Python GIS Unit Suite (`pnpm test:gis`):** PASS (4/4 tests in 0.145 s: UTM 43N round-trip < 1 mm, local axis orientation, private/hostel/security tag stripping, deterministic SHA-256 hash).
- **Production Next.js 16 Build (`pnpm build`):** PASS (compiled in 1.05 s, 11/11 static routes generated with zero SSR errors).

## 2. Playwright Real-Browser Verification (`tests/e2e/verify-browser.mjs`)
Executed against `http://127.0.0.1:3000` in Brave Browser (Apple M1 Metal WebGPU):
- **Console Errors:** `0`
- **Uncaught Page Errors:** `0`
- **Click-Through & Gameplay Evidence:**
  - Landing `/` renders live WebGPU 3D golden-hour Sector H-12 hero (`Live Engine: WebGPU`).
  - `Pause Camera` -> toggles cleanly to `Resume Camera`.
  - `DistrictExplorer` tabs (`Vehicles (4)`, `Missions (5)`, `Landmarks (10)`) switch DOM panels cleanly.
  - All companion routes (`/controls`, `/system-requirements`, `/credits`, `/privacy`, `/changelog`, `/docs`) return HTTP 200 with unique `<h1>` headings.
  - Mobile viewport (`390 x 844`): `0 px` horizontal overflow; mobile `Menu` button opens/closes navigation cleanly.
  - `/play` -> `New Exploration` initializes WebGPU + Rapier3D physics + H-12 world + overlaid HUD (`294 FPS`, `p50 3.4 ms`, `p95 7.1 ms`, `Physics 0.3 ms`).
  - Locomotion (`W` + `Shift` for 1.5 s): verified smooth movement from `XYZ [224.4, -0.7, 311.2]` to `XYZ [222.3, 0.1, 300.2]`.
  - Campus Map (`M`): opens full interactive vector map (`© OSM`) and closes cleanly.
  - Photo Mode (`P`): captures real PNG screenshot preview and returns to play cleanly.
  - Pause Menu (`Esc`): saves to local IndexedDB (`Progress stored locally in IndexedDB.`), switches weather to `Monsoon Rain`, and renders wet specular asphalt + glowing building windows + rain particles (`278 FPS`).

## 3. Defects Discovered and Fixed During QA
1. Missing `@source "../../../../packages/ui/src"` in Tailwind v4 `globals.css` caused HUD overlay classes to fall below the viewport -> **Fixed & verified in screenshot inspection**.
2. Two HTTP 404 console errors for missing favicon -> **Fixed by adding `apps/web/src/app/icon.svg` (0 console errors)**.
3. Rooftop solar/HVAC props placed at U-shaped courtyard building centroid floated over Civic Hall courtyard -> **Fixed with point-in-polygon roof containment check & verified in screenshot**.
4. Arrival plaza stone planter overlapped sedan spawn -> **Repositioned clear of parked Potohar Touring Sedan**.
5. Individual road/footway meshes caused unnecessary draw calls -> **Merged 115 roads and 150 footways into 3 static BufferGeometries**.
