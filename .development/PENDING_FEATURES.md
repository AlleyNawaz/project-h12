# Pending Features (Priority Queue)

1. **M0 GIS Pipeline (`M06`, `M07`, `M08`):** Convert OSM XML (`tools/gis/raw/osm_h12_central.xml`) to UTM 43N -> local meters, filter private/security features, generate world tiles & road/walkway graph in `packages/content/src/world/`.
2. **M0 Monorepo & CI (`M01`, `M78`, `M79`):** Configure `pnpm-workspace.yaml`, strict TypeScript configs, ESLint, Vitest, Next.js 16 `apps/web`, workspace packages, and `.github/workflows/ci.yml`.
3. **M1 Core Engine & Physics (`M02`, `M03`, `M04`, `M20`, `M21`, `M22`, `M30`, `M31`, `M33`, `M34`):** WebGPURenderer + WebGL 2 fallback, 60 Hz fixed step, ECS, Rapier WASM physics, character controller, spring/1st-person/chase cameras, input remapping.
4. **M2 H-12 District & Visuals (`M09..M11`, `M13`, `M14`, `M17`, `M24..M28`, `M59`):** PBR materials, iconic H-12 buildings, curbed roads, instanced trees, water pond, Margalla Hills silhouette, LODs, minimap.
5. **M3 Vehicles, NPCs, Traffic & Audio (`M36..M46`, `M65..M67`):** Physics vehicles, pedestrian walkers, campus road traffic, procedural spatial audio.
6. **M4 Gameplay, Weather, Save/Load & HUD (`M23`, `M35`, `M47..M63`, `M68..M70`):** Quests/missions, dialogue, economy, inventory, weather/day-night, character customization, photo mode, IndexedDB persistence.
7. **M5 Website, QA & Release (`M71..M77`, `M81..M89`, `M99..M100`):** Editorial website, Playwright verification, measured performance report.
