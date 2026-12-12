# PROJECT H-12

**One Campus. An Entire World.**

PROJECT H-12 is an unofficial, original browser-native 3D open-world exploration game inspired by the contemporary architecture, tree-lined avenues, plazas, and Margalla Hills backdrop of Sector H-12 in Islamabad, Pakistan.

> Disclaimer: PROJECT H-12 is an independent, fictional creative project. It is not affiliated with, sponsored by, or endorsed by NUST or Rockstar Games. All characters, missions, interiors, and institutions inside the game are fictionalized.

## Architecture Overview

PROJECT H-12 is structured as a strict TypeScript monorepo:

- `apps/web`: Next.js application serving the editorial landing website, documentation routes, and client-only `/play` game host.
- `packages/engine`: Core simulation loop (60 Hz fixed step), lightweight ECS, Three.js WebGPURenderer (with WebGL 2 fallback), Rapier WASM 3D physics adapter, PBR procedural material library, atmospheric sky/weather/day-night system, spatial Web Audio synthesizer, world streaming, and camera/input controllers.
- `packages/gameplay`: Character locomotion, physics-backed vehicles, campus pedestrian NPCs, traffic simulation, data-driven quests/missions, dialogue, economy, inventory, and IndexedDB save/load persistence.
- `packages/content`: Deterministic H-12 district geographic data (generated offline via `tools/gis`), mission definitions, vehicle specifications, NPC routines, and world manifests.
- `packages/ui`: Shared HUD, minimap, pause/settings menus, photo mode, accessibility controls, and developer performance overlay.
- `tools/gis`: Offline Python pipeline transforming OpenStreetMap public exterior data from WGS84 into local metric coordinates (EPSG:32643 / UTM 43N, shifted to local origin) with privacy filtering and tile manifests.
- `tools/spec`: Requirements traceability extractor for the 100-module master backlog (`docs/requirements-index.json`).

## Getting Started

Prerequisites: Node.js 22+, pnpm 10+, Python 3.11+ (for offline GIS pipeline regeneration).

```bash
pnpm install
pnpm dev
```

Open `http://localhost:3000` for the landing page or `http://localhost:3000/play` to launch the playable world.

### Verification Commands

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Controls (Default)

| Action | Key |
| --- | --- |
| Move / Steer | `W A S D` / Arrow Keys |
| Look | Mouse (click viewport to lock) |
| Sprint / Boost | `Shift` |
| Jump / Handbrake | `Space` |
| Crouch | `C` |
| Interact / Talk | `E` |
| Enter / Exit Vehicle | `F` |
| Switch Camera (3rd / 1st / Chase) | `V` |
| Toggle World Map | `M` |
| Photo Mode | `P` |
| Developer Telemetry | `F3` |
| Pause Menu | `Esc` |

## Licensing and Attribution

- Source code: MIT License ([LICENSE](LICENSE)).
- Public map geometry inspiration: © OpenStreetMap contributors, licensed under [ODbL 1.0](https://www.openstreetmap.org/copyright).
- See [docs/SOURCES.md](docs/SOURCES.md) and [assets-manifests/sources.json](assets-manifests/sources.json) for full provenance and attribution records.
