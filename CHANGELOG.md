# Changelog

All notable changes to PROJECT H-12 are documented in this file using Conventional Commits.

## [0.1.0] - 2026-12-13

### Added
- **Geospatial Pipeline (`tools/gis/`):** Offline Python pipeline ingesting public Sector H-12 OpenStreetMap v0.6 geometry, projecting WGS84 to EPSG:32643 (UTM 43N) and local metric coordinates, stripping 32 private/residential/security ways, and outputting deterministic world data (`62` buildings, `115` roads, `150` footways, `566` native trees, `65` spatial tiles).
- **Monorepo & CI:** Strict TypeScript pnpm workspace (`@h12/content`, `@h12/gameplay`, `@h12/engine`, `@h12/ui`, `@h12/web`), Vitest suite, ESLint 10 flat config, and `.github/workflows/ci.yml`.
- **3D Engine & Physics (`@h12/engine`):** Three.js 0.187 `WebGPURenderer` with WebGL 2 fallback, seeded procedural PBR texture atlas (albedo, Sobel normal, roughness, emissive night windows, animated water normals), Rapier3D 0.21 WASM 60 Hz physics, kinematic character controller, 4 original raycast-suspension vehicles, Story NPCs, footpath pedestrians, road traffic, Islamabad weather/day-night cycle, and procedural Web Audio soundscape.
- **Gameplay & UI (`@h12/gameplay`, `@h12/ui`):** 5 playable Story & Side missions, NPC dialogue, Campus Credits economy, 4 unlockable outfits, live vector minimap & interactive fast-travel campus map (`© OSM`), Photo Mode PNG capture, F3 performance telemetry, and checksum-verified IndexedDB save/load with JSON export/import.
- **Editorial Website (`@h12/web`):** Commercial Next.js 16 website (`/`, `/play`, `/controls`, `/system-requirements`, `/credits`, `/privacy`, `/changelog`, `/docs`) with live WebGPU 3D Golden Hour hero camera.

### Fixed
- Fixed Tailwind CSS v4 `@source` resolution for `@h12/ui` components so the in-game HUD and modals overlay cleanly over the full-viewport canvas.
- Eliminated floating rooftop arrays on C-shaped courtyard buildings using point-in-polygon roof containment checks.
- Merged 115 campus roads and 150 footways into 3 static BufferGeometries to optimize draw calls.
- Added `apps/web/src/app/icon.svg` to eliminate 404 favicon console errors.
