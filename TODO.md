# PROJECT H-12 Active TODO

- [x] Inspect workspace, hardware, runtimes, and GitHub credentials.
- [x] Verify npm package versions and open-data licenses.
- [x] Fetch public OSM H-12 central campus extract (ODbL 1.0).
- [ ] Generate `docs/requirements-index.json` from the 100-module master specification.
- [ ] Write initial `docs/*`, `.development/*`, and `assets-manifests/sources.json`, then push initial commit.
- [ ] Implement `tools/gis/` pipeline (WGS84 -> UTM 43N -> local metric meters, privacy filter, deterministic tiles).
- [ ] Scaffold pnpm TypeScript monorepo (`apps/web`, `packages/*`) and CI workflow.
- [ ] Implement `packages/engine` (lifecycle, ECS, WebGPU/WebGL2 renderer, PBR materials, Rapier physics, camera, input, audio).
- [ ] Build H-12 central playable district with procedural PBR architecture, roads, plazas, water, and layered instanced vegetation.
- [ ] Implement `packages/gameplay` (locomotion, vehicles, pedestrian NPCs, traffic, missions, weather, economy, inventory, IndexedDB save/load).
- [ ] Build `packages/ui` and `apps/web` commercial landing website, `/play` host, HUD, minimap, settings, and sub-routes.
- [ ] Execute Vitest unit/integration tests, production build, and Playwright browser verification with real performance metrics.
