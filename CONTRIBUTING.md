# Contributing to PROJECT H-12

## Workflow

1. Inspect `.development/CURRENT_STATE.md` and `docs/requirements-index.json` before picking up a task.
2. Make focused, self-contained changes aligned with module boundaries (`apps/web`, `packages/engine`, `packages/gameplay`, `packages/ui`, `packages/content`, `tools/*`).
3. Run validation before every commit:
   ```bash
   pnpm typecheck
   pnpm lint
   pnpm test
   pnpm build
   ```
4. Follow [Conventional Commits](https://www.conventionalcommits.org/):
   - `feat(scope): ...`
   - `fix(scope): ...`
   - `perf(scope): ...`
   - `refactor(scope): ...`
   - `test(scope): ...`
   - `docs(scope): ...`
   - `chore(scope): ...`
   - `ci(scope): ...`

## Standards

- Strict TypeScript everywhere; avoid `any` in public module boundaries.
- Gameplay and simulation modules must remain decoupled from Three.js scene objects and browser DOM globals so deterministic tests run cleanly in Node.
- Never bundle unlicensed assets or private/restricted campus details. Every external dataset or asset must be logged in `assets-manifests/sources.json` and `docs/SOURCES.md`.
- Never fabricate test results, frame rates, or placeholder features presented as complete.
