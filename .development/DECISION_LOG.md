# Decision Log

Mirrors [docs/DECISIONS.md](../docs/DECISIONS.md).

- **2026-12-13 (ADR-001):** Dual-path `WebGPURenderer` (primary) + `WebGLRenderer` (WebGL 2 fallback) on `three@0.187.0`.
- **2026-12-13 (ADR-002):** `@dimforge/rapier3d-compat@0.21.0` WASM physics at fixed 60 Hz simulation step.
- **2026-12-13 (ADR-003):** Exact WGS84 -> UTM 43N (`EPSG:32643`) -> local meters (`X` East, `Y` Up, `Z` South) shifted from `(313650 E, 3724720 N)`.
- **2026-12-13 (ADR-004):** Strict offline privacy filtering of OSM H-12 features + fictionalized naming, interiors, and peaceful campus design.
- **2026-12-13 (ADR-005):** High-resolution procedural PBR texture maps + articulated modular buildings/vehicles/instanced foliage to guarantee zero flat cubes and small transfer payloads.
- **2026-12-13 (ADR-006):** Strict TypeScript pnpm monorepo (`apps/web`, `packages/content`, `packages/engine`, `packages/gameplay`, `packages/ui`) with zero-DOM pure simulation packages.
