# AGENTS.md — PROJECT H-12 Engineering Operating Guide

Read this file first when resuming work in a fresh session.

## Persistent State Locations
- `.development/CURRENT_STATE.md`: Active milestone, last verified commit, and current status.
- `.development/NEXT_TASK.md`: Immediate next task and acceptance criteria.
- `docs/requirements-index.json`: Traceability index across all 100 specification modules (1,000 features).
- `docs/DECISIONS.md` and `.development/DECISION_LOG.md`: Architecture and dependency decisions.
- `docs/SOURCES.md` and `assets-manifests/sources.json`: Provenance and licensing registry.

## Architectural Rules
1. Keep `packages/engine` renderer/physics adapters cleanly separated from `packages/gameplay` state machines so unit tests run deterministically without a browser.
2. Simulation runs on a 60 Hz fixed step (`dt = 1/60`, capped catch-up) with interpolated rendering transforms.
3. World coordinates are local metric meters: `X` east, `Y` up, `Z` south, shifted from EPSG:32643 origin `(313650 E, 3724720 N)` (approx. `33.6450° N, 72.9905° E`) so Float32 precision stays sub-millimeter across the district.
4. For UI, web pages, and user-facing copy: preserve the editorial charcoal, warm off-white, muted olive, and warm amber palette; avoid em dashes in UI copy; ensure WCAG AA contrast, keyboard accessibility, and real interactive behavior for every visible control.
5. Never commit unverified claims, fake metrics, dead controls, or raw multi-megabyte external dumps.
6. Verify every milestone with `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and browser QA before pushing to `main`.
