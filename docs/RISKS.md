# PROJECT H-12 Risk Register

| ID | Risk | Severity | Mitigation | Status |
| --- | --- | --- | --- | --- |
| RSK-01 | `overpass-api.de` blocked client queries from current network | Medium | Switched to OpenStreetMap v0.6 map API (`api.openstreetmap.org`) with respectful User-Agent and cached offline extract + deterministic pipeline output in `packages/content`. | Mitigated |
| RSK-02 | Host machine has 8 GB unified RAM (Apple M1) | Medium | Keep texture dimensions bounded (512–1024 px with mipmaps), use GPU instancing for trees/props, dispose all GPU buffers on unmount, avoid oversized Next.js parallel build workers. | Active |
| RSK-03 | WebGPU availability differs across browsers and headless Playwright | High | Implement dual-path renderer (`WebGPURenderer` when supported + verified `WebGLRenderer` fallback) and test both feature detection and actual rendering in Playwright. | Active |
| RSK-04 | TypeScript 7 (`tsgo`) vs TypeScript 5.x compatibility with Next.js 16 / ESLint | Medium | Verify exact compatibility before pinning `typescript` in `package.json`; use `typescript@5.8.x` if `7.x` causes plugin incompatibilities with Next.js/ESLint. | Monitoring |
| RSK-05 | Privacy or trademark misuse of real campus signage/restricted zones | High | Enforce strict offline OSM tag allowlist, fictionalize building names/signage, omit security posts and private dorm layouts, include clear unofficial disclaimer. | Active |
| RSK-06 | Physics tunneling or stuck player/vehicle recovery | Medium | Fixed 60 Hz timestep with clamped delta (`<= 0.05s`), swept character capsule collider, continuous collision detection on vehicles, and explicit safe-exit / respawn recovery (`R` key). | Active |
