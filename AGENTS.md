# AGENTS.md — PROJECT H-12: REBUILT Operating Guide

Read this file and `docs/rebuild/task-ledger.json` first when resuming work or starting an isolated worktree task.

## Persistent State Locations
- `docs/rebuild/task-ledger.json`: Wave-ordered machine-readable task ledger with branches, dependencies, and status.
- `docs/rebuild/{BASELINE,ARCHITECTURE,DEPENDENCIES,ART_BIBLE,ASSET_REGISTRY,TEST_MATRIX,PERFORMANCE,KNOWN_BUGS,RELEASE_GATES}.md`: Rebuild specs and acceptance gates.
- `assets-manifests/assets-cc0.json`: Verified CC0-1.0 PBR textures, HDRI skies, and GLB models in `apps/web/public/assets/`.
- `docs/requirements-index.json`: 100-module traceability index.

## Architectural & Multi-Agent Rules
1. Keep `packages/gameplay` pure TypeScript with zero Three.js or DOM imports so Vitest runs deterministically in Node.
2. Simulation runs at fixed `60 Hz` (`FixedStepClock`, clamped catch-up) with Rapier3D WASM physics.
3. World coordinates are local metric meters shifted from EPSG:32643 (`+X` East, `+Y` Up, `+Z` South).
4. **Asset Quality Floor:** Every character uses rigged CC0 GLB meshes (`AnimationMixer`); trees use branching CC0 GLB foliage; vehicles use sculpted CC0 GLB rigs; terrain/roads/buildings use real 1K Poly Haven CC0 PBR maps + HDRI IBL lighting. Never ship primitive capsules, cone trees, or untextured boxes.
5. **Action District Isolation:** Keep the H-12 campus core peaceful. All non-lethal arcade sparring, stunt jumps, and pursuit challenges execute strictly inside the spatially isolated fictional **South Ring Quarry Arena** (`X: [-390..-250], Z: [350..470]`).
6. **Exclusive File Ownership:** Workers edit ONLY their assigned `writablePaths` inside isolated Git worktrees, commit with Conventional Commits, push their branch, and never touch shared lockfiles, entrypoints, or unrelated work.
7. Verify every change with `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and real-browser QA before integrating into `main`.
