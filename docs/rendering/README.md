# Rendering Pipeline Specification

- **Primary Backend:** `three@0.187.0` `WebGPURenderer` (`three/webgpu`) with `await renderer.init()`.
- **Fallback Backend:** `WebGLRenderer` (WebGL 2, ACES Filmic tone mapping, PCFShadowMap, sRGB output color space).
- **Materials:** Procedural PBR atlas (512–1024 px mipmapped textures with anisotropy): sRGB baseColor, linear normal, linear roughness, linear AO. Wetness factor modulates road roughness during Monsoon Rain.
- **Lighting & Atmosphere:** Procedural physical sun trajectory driven by simulated time-of-day (00:00–24:00), hemisphere ambient fill, exponential atmospheric haze tuned to Islamabad climate (crisp daylight, warm golden hour, winter smog/haze, overcast monsoon, night with warm amber sodium/LED street lamps and vehicle headlights).
- **Optimization:** GPU `InstancedMesh` for trees, hedges, street lamps, benches, and bollards; chunked tile visibility + LOD switching; frustum culling; six quality presets (`Low`, `Medium`, `High`, `Ultra`, `Cinematic`, `Custom`).
