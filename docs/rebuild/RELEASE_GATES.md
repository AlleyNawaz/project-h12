# PROJECT H-12: REBUILT — Release Gates

A vertical slice milestone passes ONLY when ALL gates are met with real evidence:
- [ ] **Visual Gate:** Real rigged GLB human characters (player, Story NPCs, 12+ walking pedestrians), branching GLB trees/bushes, sculpted GLB vehicles, real 1K Poly Haven PBR textures & HDRI IBL lighting verified in Noon, Golden Hour, Night, and Monsoon Rain PNG screenshots.
- [ ] **Living Street Gate:** At spawn on Knowledge Commons Plaza / Scholar Avenue, player visibly sees moving civilian cars, walking adult pedestrians, parked drivable vehicles, plaza benches, street lamps, and shopfront architecture.
- [ ] **State Integrity Gate:** Vehicle entry/exit cleanly updates occupancy state, camera, HUD, and TTL notifications with zero contradictory `"Vehicle Boarded"` + `"On Foot"` states (proven by Vitest + Playwright).
- [ ] **Action Isolation Gate:** Fictional South Ring Quarry Arena delivers health/stamina, non-lethal melee sparring, and stunt/pursuit challenge while strictly keeping the H-12 campus core peaceful (proven by unit test + live capture).
- [ ] **Technical Gate:** `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:gis`, `pnpm build`, and Playwright browser QA pass with `0` console errors, `0` page errors, `0` broken asset URLs, and verified GitHub commits pushed to `origin/main`.
