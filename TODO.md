# PROJECT H-12 Active TODO

## Completed Vertical Slice (M0 – M5)
- [x] Inspect workspace, hardware, runtimes, and GitHub credentials.
- [x] Verify npm package versions and open-data licenses (ODbL 1.0, CC0, MIT/Apache-2.0).
- [x] Fetch public OSM H-12 central campus extract and build deterministic UTM 43N GIS pipeline.
- [x] Generate `docs/requirements-index.json` across 100 modules (1,000 features) and sync verified statuses.
- [x] Scaffold strict TypeScript pnpm monorepo, Vitest, ESLint, Next.js 16, and GitHub Actions CI.
- [x] Implement `@h12/engine` (WebGPURenderer + WebGL 2 fallback, PBR atlas, Rapier3D physics, H-12 world, 4 vehicles, NPCs, traffic, spatial audio).
- [x] Implement `@h12/gameplay` & `@h12/ui` (missions, dialogue, economy, wardrobe, weather/day-night, vector minimap, Photo Mode, IndexedDB saves).
- [x] Build commercial editorial Next.js website (`/`, `/play`, `/controls`, `/system-requirements`, `/credits`, `/privacy`, `/changelog`, `/docs`).
- [x] Verify with Vitest, Python GIS tests, production build, and Playwright real-browser WebGPU QA (0 console/page errors, 294 FPS).

## Next Expansion Backlog
- [ ] Merge per-tile static building roofs/parapets to drop draw calls below 160 (`TD-03`).
- [ ] Implement enterable fictional student interiors at Knowledge Commons & Concordia Cafe (`M12`).
- [ ] Implement Story Chapters 2 & 3 (`M50`, `M51`) and Campus Sports Minigames (`M54`).
- [ ] Add optional fictional Arcade Stunt District (`M58`) and Urdu/English localization (`M91`).
