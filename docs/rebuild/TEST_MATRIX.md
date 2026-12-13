# PROJECT H-12: REBUILT — Test Matrix & Performance Targets

## Automated Regression Gates
1. `pnpm test:gis`: Offline WGS84 -> UTM 43N accuracy + privacy filter (4/4).
2. `pnpm test` (Vitest): FixedStepClock, ECS, EnvironmentSimulation, MissionManager, SaveSystem checksums, **Notification TTL + Vehicle/On-Foot Occupancy sync**, **PlayerVitals Health/Stamina drain/regen/knockout**, **Fictional Action Arena boundary isolation (combat strictly blocked on campus core!)**.
3. `pnpm typecheck` & `pnpm lint` & `pnpm build`: Zero TypeScript, ESLint, or Next.js build errors.
4. `tests/e2e/verify-rebuild.mjs` (Playwright real Brave WebGPU browser):
   - 60-second / representative gameplay trace covering walking, sprinting (stamina drain), camera orbit, vehicle entry/exit (verifying zero contradictory HUD/toast!), nearby active pedestrians & traffic count, NPC dialogue, fast-travel to South Ring Action Arena & melee sparring strike, IndexedDB save/load.
   - Real engine PNG captures across **four lighting states**: Noon Daylight, Golden Hour, Clear Night, and Monsoon Rain, plus South Ring Action Arena!
   - Zero console errors, zero uncaught page errors, zero 404 asset loads.

## Performance Budgets (Provisional Targets)
- Reference Low (M1 integrated, 1280x720): >= 30 FPS (`p95 <= 33.3 ms`).
- Reference High (M1 / discrete 1080p): target 60 FPS (`p95 <= 16.7–25 ms`).
- Total initial CC0 asset directory transfer budget: `<= 60 MiB`.
