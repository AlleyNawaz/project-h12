# PROJECT H-12 Delivery Roadmap

See root [ROADMAP.md](../ROADMAP.md) for milestone summaries. This document tracks concrete exit gates per milestone.

## M0 Exit Criteria
- Git repository connected to `origin/main` with Continuous GitHub workflow established.
- `docs/requirements-index.json`, `docs/SOURCES.md`, `docs/DECISIONS.md`, `docs/RISKS.md`, `docs/QA_REPORT.md`, and `.development/*` populated.
- Offline GIS pipeline (`tools/gis/`) produces deterministic local-metric H-12 district world data with privacy filtering, UTM 43N projection, and confidence classes.
- Monorepo compiles cleanly (`pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`) and GitHub Actions CI workflow is configured.

## M1 Exit Criteria
- `packages/engine` boots Three.js WebGPURenderer (with WebGL 2 fallback), 60 Hz fixed-step loop, ECS, and Rapier WASM physics.
- Playable third-person/first-person character moves smoothly on terrain with slopes, stairs, jump, sprint, crouch, obstacle-avoiding camera, and recovery.
- Real browser session verifies movement, zero runtime exceptions, and clean disposal on restart.

## M2 Exit Criteria
- Central H-12 inspired campus district playable with Scholars Avenue, Indus Loop, Knowledge Commons, Engineering Pavilion, Concordia Hub, SADA Studio, Sports Ground, Lake, and Margalla Hills backdrop.
- Procedural high-resolution PBR material library (albedo, normal, roughness, AO maps), instanced layered vegetation, LODs, world tiling, and live vector minimap.

## M3 Exit Criteria
- Four original physics-backed drivable vehicles (Touring Sedan, EV Shuttle, Metro Hatchback, Cruiser Scooter) with wheel suspension, enter/exit, headlights, and camera transitions.
- Campus pedestrian NPCs with walkways, avoidance, and schedules; road-network traffic with roundabout yield and deadlock recovery.
- Spatial procedural Web Audio engine (surface footsteps, Islamabad ambience, engine layers).

## M4 Exit Criteria
- Data-driven quest framework with Tutorial Quest, Chapter 1 missions, and repeatable side activities (Photography, Time Trial, Orienteering, Delivery).
- Dynamic day-night cycle and Islamabad weather (Clear, Golden Hour, Winter Haze, Monsoon Rain with wet specular roads).
- Economy, inventory, character appearance customization, photo mode, and IndexedDB save/load with schema validation and export/import.

## M5 Exit Criteria
- Commercial editorial Next.js website (`/`, `/play`, `/controls`, `/system-requirements`, `/credits`, `/privacy`, `/changelog`, `/docs`) passing Anti-Slop craftsmanship and WCAG AA checks.
- Automated Vitest + Playwright verification across routes and live WebGL/WebGPU gameplay with recorded frame-time and resource measurements.
