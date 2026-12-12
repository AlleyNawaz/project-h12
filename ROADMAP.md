# PROJECT H-12 Roadmap

Development proceeds through verified, playable milestones rather than deferring integration to the end.

## M0: Repository, Research, GIS Pipeline, and Architecture Baseline
- Workspace initialization, Git remote linkage (`AlleyNawaz/project-h12`), persistent docs, and 100-module requirements index (`docs/requirements-index.json`).
- Real-world research on Sector H-12 Islamabad public layout, climate, flora, and legal licensing (OSM ODbL, Poly Haven CC0, Copernicus DEM).
- Offline Python GIS ingestion pipeline transforming public OSM features into EPSG:32643 metric coordinates with local origin offset and privacy filtering.
- Strict TypeScript monorepo (`pnpm`), Vitest, ESLint, Next.js 16, Three.js 0.187, Rapier3D 0.21, and GitHub Actions CI.

## M1: Core Engine, Physics, Locomotion, and Playable Loop
- Engine lifecycle (`init`, `start`, `pause`, `resume`, `resize`, `dispose`) with 60 Hz fixed-step simulation and render interpolation.
- WebGPURenderer with automatic WebGL 2 fallback and GPU capability detection.
- Rapier WASM physics world, terrain collider, player capsule controller (acceleration, sprint, jump, crouch, slopes, steps, recovery).
- Third-person spring-follow camera with obstacle raycast collision, first-person view, and vehicle chase camera.
- Input abstraction with keyboard remapping and focus-loss safety.

## M2: H-12 Inspired Playable Central District
- Recognizable exterior H-12 academic district derived from filtered OSM road/building layout: Central Boulevard (Scholars Avenue), Indus Loop roundabout, Knowledge Commons (Central Library), Engineering Pavilion (SEECS), Concordia Student Hub, SADA Creative Studio, Sports Ground, and Retention Pond.
- Procedural high-resolution PBR material suite (concrete, brick, warm stone, tinted curtain-wall glass, weathered asphalt, road markings, travertine plaza pavers, grass, water normal maps).
- Layered instanced vegetation (Chir Pine, Eucalyptus, Kachnar, Amaltas, ornamental hedges) and northern Margalla Hills silhouette.
- World chunk tiling, LOD tiers, frustum culling, and live vector minimap with OSM attribution.

## M3: Vehicles, Pedestrians, Traffic, and Spatial Audio
- Physics-backed original vehicles (H-12 Touring Sedan, Campus EV Shuttle, Metro Hatchback, Cruiser Scooter) with wheel suspension, steering, braking, handbrake, and safe enter/exit transitions.
- Pedestrian NPC simulation along campus footpaths with local avoidance, daily schedules, and greetings.
- Campus road-graph traffic with lane following, roundabout yielding, crosswalk stops, and deadlock recovery.
- Procedural Web Audio spatial soundscape: surface-aware footsteps, Islamabad wind/bird ambience, engine RPM layers, and user volume/mute controls.

## M4: Missions, Weather, Economy, Save/Load, and Full Interface
- Data-driven quest framework with Tutorial Quest ("Orientation Walk"), Story Chapter 1 missions, and repeatable side activities (Campus Photography, Indus Loop Time Trial, Orienteering Checkpoints, Startup Pitch Delivery).
- Dynamic day-night lighting cycle (Dawn, Daylight, Golden Hour, Dusk, Night with street lamps and vehicle headlights) and weather modes (Clear, Islamabad Winter Haze, Monsoon Rain with wet asphalt roughness modulation and rain particles).
- Character outfit customization, fictional Campus Credits economy, inventory, and photo mode.
- IndexedDB persistence with schema versioning, checksum verification, and JSON export/import.

## M5: Commercial Website, Verification, Profiling, and Release Candidate
- Editorial Next.js website (`/`, `/play`, `/controls`, `/system-requirements`, `/credits`, `/privacy`, `/changelog`, `/docs`) with live in-engine hero showcase.
- Comprehensive unit tests, integration tests, and Playwright real-browser end-to-end verification.
- Measured frame-time profiling (p50/p95/p99), draw-call audit, memory soak check, and documented release handoff.
