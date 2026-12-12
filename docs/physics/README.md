# Physics Architecture

- **Engine:** `@dimforge/rapier3d-compat@0.21.0` WASM running at a fixed `60 Hz` tick (`dt = 1/60`, max accumulator clamp `0.05 s`).
- **World Colliders:** Static heightfield/ground collider + static cuboid/convex hull colliders derived deterministically from building footprints, curbs, plaza walls, and props.
- **Character Controller:** Kinematic capsule (`height = 1.75 m`, `radius = 0.35 m`) with `KinematicCharacterController`, autostep (`0.38 m`), max slope climb (`45 deg`), ground snap, gravity, sprint/crouch/jump, and anti-stuck respawn recovery.
- **Vehicle Physics:** Dynamic rigid bodies with 4-point raycast spring-damper suspension, Pacejka-inspired lateral/longitudinal traction forces, steering Ackermann curve, reverse gear, handbrake drift damping, and upright recovery.
