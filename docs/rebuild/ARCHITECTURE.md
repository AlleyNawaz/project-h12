# PROJECT H-12: REBUILT — Target Architecture

Retains the proven monorepo separation (`@h12/content`, `@h12/gameplay`, `@h12/engine`, `@h12/ui`, `@h12/web`) while upgrading the rendering, asset, character, world, living-city, and action-arena subsystems cleanly without discarding working simulation contracts.

## Key Architectural Upgrades
1. **Unified Content-Addressed CC0 Asset Pipeline (`packages/engine/src/assets/AssetLoader.ts`):**
   - Cached `GLTFLoader` + `SkeletonUtils.clone` for multi-instance rigged skinned characters (`Quaternius` CC0), sculpted vehicles (`Kenney` CC0), branching nature trees/bushes, architectural shopfronts, and street props.
   - Cached `RGBELoader` + `PMREMGenerator` for 4 real Poly Haven CC0 1K HDRI skies (Noon, Golden Hour, Monsoon Overcast, Clear Night) feeding `scene.environment` and `scene.background`.
   - Cached 1K Poly Haven PBR TextureLoader (`asphalt_02`, `concrete_pavers_02`, `brushed_concrete_04`, `brick_wall_005`, `grass_ground`, `bark_brown_01`) with correct sRGB vs linear color spaces, mipmaps, and anisotropy, plus procedural fallback safety.
2. **Authoritative Player Occupancy, Health, Stamina & Notification TTL (`packages/gameplay`):**
   - Explicit `PlayerOccupancyState` (`on_foot` | `driving`) synchronized across physics, camera, HUD, and notifications.
   - Timed notification queue (`expiresAtSimSec`) + category replacement (`vehicle` / `mission` / `combat` / `system`) preventing stale contradictory toasts forever.
   - `PlayerVitals` (`health: 0..100`, `stamina: 0..100`, sprint/dodge/melee drain, smooth regen, knockout recovery back to fictional arena entrance).
3. **Skeletal Rigged Character Animation (`packages/engine/src/entities/RiggedCharacter.ts`):**
   - Loads real CC0 `Quaternius` adult human GLBs (`man_casual`, `man_casual2`, `man_suit`, `man_adventurer`, `woman_casual`, `woman_formal`, `woman_suit`, `man_punk`) with real `THREE.AnimationMixer` crossfading between `Idle`, `Walk`, `Run`, `Jump`, `Wave`, `Punch`, and `Dodge/Hit`.
4. **Living Vertical Slice District (`Scholar Avenue` + `Indus Loop` + `Knowledge Commons Plaza`):**
   - Concentrated visible life: 14+ rigged adult pedestrians walking footpaths & conversing in plaza pockets, 8+ sculpted GLB civilian traffic cars cruising Scholar Avenue & Indus Loop with intersection spacing, crosswalk yielding, headlights, and deadlock recovery, plus 6 drivable sculpted GLB vehicles (Sedan, Sport Coupe, Sport Hatch, Luxury SUV, Campus EV Shuttle, Sculpted Commuter Motorcycle).
5. **Spatially Isolated Fictional Action District ("South Ring Quarry Arena"):**
   - Located cleanly off-campus at `X: [-390..-250], Z: [350..470]`, clearly marked with industrial steel fencing, floodlights, stunt ramps, and fictional signage (`SOUTH RING ARENA — FICTIONAL PROVING GROUNDS`).
   - Peaceful campus core prohibits combat; entering the fictional arena activates non-lethal arcade melee sparring against invented rival fighters (`Apex Crew`) and a timed stunt/pursuit ring challenge (`Street Runner Pursuit`).
