# Engine and Monorepo Architecture

```text
apps/web/                 Next.js 16 editorial website + client-only /play host
packages/content/         Deterministic GIS world tiles, missions, vehicles, NPCs, dialogues
packages/engine/          Lifecycle, 60 Hz clock, ECS, WebGPU/WebGL2 renderer, PBR materials,
                          sky/weather, Rapier WASM physics, camera, input, spatial audio
packages/gameplay/        Locomotion, vehicle controller, pedestrian/traffic AI, quest FSM,
                          economy, inventory, customization, IndexedDB save/load
packages/ui/              HUD, minimap, settings, pause menu, photo mode, dev telemetry
tools/gis/                Offline OSM ingestion, WGS84->UTM43N projection, tile generator
tools/spec/               Master spec parser -> docs/requirements-index.json
```

## Module Dependency Rules
- `packages/content` depends only on `zod` (schemas + validated static data).
- `packages/gameplay` depends on `packages/content` (zero Three.js or DOM imports for deterministic Node testing).
- `packages/engine` depends on `packages/content`, `packages/gameplay`, `three`, `@dimforge/rapier3d-compat`.
- `packages/ui` depends on `packages/content`, `packages/gameplay`, `react`.
- `apps/web` mounts `packages/engine` dynamically on the client (`ssr: false`) via `/play` and provides the editorial landing site.
