# PROJECT H-12: REBUILT — Dependency & Wave Plan

```text
Wave 0 (Parent on main)
 ├── Repo & bug audit, rebuild docs, task ledger
 └── Download & SHA-256 verify CC0 asset pack (Poly Haven 1K PBR + HDRI, Quaternius GLBs, Kenney GLBs)
        │
        ▼
Wave 1 (Parallel Isolated Worktrees — Core Gameplay & Engine Upgrades)
 ├── W1-A [gameplay-vitals-state]: Health/Stamina, Notification TTL, Occupancy state, Fictional Action Arena state machine + Vitest regression tests
 ├── W1-B [engine-assets-pbr-hdri]: GLB AssetLoader, Poly Haven 1K PBR Texture loader, Poly Haven HDRI PMREM IBL AtmosphereSystem
 └── W1-C [engine-rigged-characters]: RiggedCharacter AnimationMixer crossfading (Idle/Walk/Run/Jump/Wave/Punch) + PlayerAvatar upgrade
        │
        ▼  (Parent reviews diffs, integrates sequentially to main, runs typecheck/test)
Wave 2 (Parallel Isolated Worktrees — World Visuals, Vehicles & Living Streets)
 ├── W2-A [world-architecture-foliage]: Branching CC0 GLB trees/bushes, detailed plaza shopfronts/benches/lamps/signs, raised curbs, crosswalks, high-detail terrain & facades
 ├── W2-B [vehicles-glb-motorcycle]: Sculpted Kenney GLB drivable vehicles (Sedan, Sport Coupe, Hatch, SUV, EV Shuttle) + realistic sculpted Commuter Motorcycle + wheel sync
 └── W2-C [living-pedestrians-traffic]: 14+ rigged animated adult pedestrians + 8+ sculpted GLB traffic vehicles concentrated along visible Scholar Avenue / Knowledge Commons / Indus Loop
        │
        ▼  (Parent reviews diffs, integrates sequentially to main, runs typecheck/test)
Wave 3 (Parallel Isolated Worktrees — Action Arena, HUD Overhaul & Audio)
 ├── W3-A [fictional-action-district]: Isolated South Ring Quarry Arena geometry, stunt ramps, sparring rivals, non-lethal arcade melee & pursuit challenge (strictly outside campus core)
 └── W3-B [ui-hud-overhaul]: Health/Stamina bars, clean non-overlapping HUD, TTL toasts, zone indicator (Campus Peaceful vs South Ring Arena), outfit switcher mapped to rigged human models, updated /play & docs
        │
        ▼  (Parent integrates, wires H12Engine, runs full build + multi-time-of-day Playwright visual QA)
Wave 4 (Parent Verification & Release Gate)
 └── Capture Noon / Golden Hour / Night / Monsoon Rain real gameplay screenshots, 60s play trace, FPS/p95/draw-calls/memory audit, update ledger & push main
```
