# Architecture and Technical Decisions

## ADR-001: Rendering Backend (Three.js 0.187.0 WebGPU-First with WebGL 2 Fallback)
- **Decision:** Use `three@0.187.0` with `WebGPURenderer` when `navigator.gpu` exposes a working WebGPU adapter, falling back cleanly to `WebGLRenderer` (WebGL 2, ACES Filmic tone mapping, PCFShadowMap) when WebGPU is unavailable or denied.
- **Rationale:** WebGPU unlocks modern GPU scheduling on Apple Silicon Metal / Windows D3D12 while WebGL 2 guarantees broad compatibility including headless QA browsers and older integrated GPUs. Keeping standard PBR materials (`MeshStandardMaterial` / `MeshPhysicalMaterial`) ensures 100% parity across both backends without broken WebGL-only shader hacks.

## ADR-002: Physics Engine (`@dimforge/rapier3d-compat@0.21.0`)
- **Decision:** Use Rapier3D WASM via the `-compat` build initialized asynchronously on the client.
- **Rationale:** Provides deterministic 60 Hz rigid-body simulation, kinematic character controller (`KinematicCharacterController` with autostep and slope clamping), raycast vehicle suspension, and trimesh/heightfield/cuboid world colliders without fragile Next.js `.wasm` asset-path hacks.

## ADR-003: Coordinate System and Geospatial Projection
- **Decision:** Convert WGS84 `(lat, lon)` offline in Python to UTM Zone 43N (`EPSG:32643`) using the exact Transverse Mercator equations (WGS84 ellipsoid), then subtract a fixed local origin `(E0 = 313650.0 m, N0 = 3724720.0 m)` corresponding to central Sector H-12 (`~33.6450° N, 72.9905° E`). Map game axes as `X = easting - E0` (East), `Y = elevation_meters - 512.0` (Up), `Z = -(northing - N0)` (South, matching Three.js right-handed +X East, +Y Up, -Z North).
- **Rationale:** Eliminates Float32 jitter in GPU vertex buffers and keeps all world dimensions 1:1 metric meters.

## ADR-004: Privacy-First Campus Representation
- **Decision:** Filter OSM data offline to retain only public exterior roads, footpaths, green spaces, water bodies, sports grounds, and generalized public academic building footprints. Exclude security posts, gates/barriers, surveillance nodes, private residences, and interior dorm floor plans. All building names, characters, and story beats are fictionalized.
- **Rationale:** Respects campus privacy, safety, and trademark boundaries while preserving recognizable Sector H-12 spatial scale and atmosphere.

## ADR-005: Procedural PBR Material Atlas Over Untextured Primitives
- **Decision:** Generate deterministic high-resolution (512x512–1024x1024) canvas PBR texture sets (albedo in sRGB, tangent-space normal, roughness, and ambient occlusion in linear space) with mipmaps and anisotropic filtering at startup, paired with instanced vegetation and detailed modular architectural geometry (cornices, recessed window bays, mullions, parapets, shaded colonnades, solar roof arrays, curbed sidewalks, asphalt lane markings).
- **Rationale:** Guarantees zero untextured placeholder cubes, zero unlicensed texture scrapes, sub-5 MB initial download budget, and authentic Islamabad concrete/brick/stone/foliage visual fidelity immediately from M1/M2 onward.

## ADR-006: TypeScript Strict Monorepo & Decoupled Simulation
- **Decision:** Use `pnpm` workspaces with `apps/web` (Next.js 16) and workspace packages (`@h12/content`, `@h12/engine`, `@h12/gameplay`, `@h12/ui`). Keep pure gameplay, GIS projection, mission state machine, economy, save validation, and ECS completely free of DOM/WebGL imports so Vitest runs fast deterministic suites in Node.
