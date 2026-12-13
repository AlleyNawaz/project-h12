# PROJECT H-12 Corrective Overhaul: Honest Asset Register & Realism Gap Audit

*Traceability: `AR-03`, `AR-04`, `AR-16`, `AR-18`, `H12-F09`, `H12-F14`.*

*Source of truth audited: `assets-manifests/assets-cc0.json` (`schemaVersion 1.0.0`, `56` bundled CC0-1.0 files, `28.95 MiB` total, `0` manifest download failures) and runtime procedural rigs in `packages/engine/src/entities/{RiggedCharacter.ts,VehicleFactory.ts}`.*

## 1. Disclosure Policy & Status Taxonomy

No commercial assets were purchased for this build, and no low-poly CC0 fixture or procedural mesh is represented as final photorealistic production art. Every asset currently shipped in `apps/web/public/assets/` falls into one of four explicit statuses:

| Status Code | Meaning |
| --- | --- |
| `APPROVED_BASE_IBL` | Real high-dynamic-range equirectangular sky/IBL map suitable as a real-time PBR lighting baseline (may later be upgraded to 2K/4K or custom Islamabad sky captures). |
| `APPROVED_BASE_PBR` | Real photogrammetry 1K diffuse/normal/roughness map set suitable as a PBR material baseline (upgradeable to 2K KTX2/Basis Universal for desktop Ultra). |
| `PROVISIONAL_CC0_FIXTURE` | Verified CC0-1.0 low-poly stylized GLB retained strictly as a playable development fixture while maintaining full skeletal/socket/physics parity. **Must be replaced before final photorealistic signoff.** |
| `PROVISIONAL_PROCEDURAL_FIXTURE` | Runtime-generated Three.js geometry (composite motorcycles and bone-socketed wardrobe accessories) calibrated for accurate scale, PBR roughness, and bone attachment. **Must be replaced by authored GLB assets before final photorealistic signoff.** |

---

## 2. Verified Bundled CC0-1.0 Asset Register (`assets-manifests/assets-cc0.json`)

### 2.1 Rigged Adult Character GLBs (`10` files, `CC0-1.0`)

All 10 character models originate from **Quaternius Ultimate Modular Men / Ultimate Modular Women** (CC0-1.0 via `trebeljahr/quaternius-showcase`).

- **Common scale & pivot behavior:** `CharacterArmature` exports with a `100x` FBX-to-glTF world bone scale and T-pose arms (`~1.84 m to 1.97 m` raw height). `RiggedCharacter.ts` normalizes every rig to exact metric `targetHeightM` (default `1.78 m`), grounds feet at `y = 0`, centers `Z` on the `Hips` bone pivot (so built-in backpacks do not shift turn pivots), cancels the `100x` bone scale for child accessory sockets, and drops T-pose arms dynamically.
- **Embedded animations:** `0` glTF animation clips across all 10 files. All locomotion, campus social poses (`sit_bench`, `phone_glance`, `converse`, `carry_sketchbook`), and mounted poses (`ride_motorcycle`, `seated_driver`) are driven procedurally plus clamped 2-bone world-space IK (`provisional_procedural_ik`).
- **Known geometry/rig repair:** `woman_adventurer.glb` contains unweighted/zero-sum `skinWeight` vertices around the waist/belt; `sanitizeTemplateSkinnedMeshes()` repairs these to `Hips` weight `1.0` and expands `SkinnedMesh` bounding boxes/spheres by `0.75 m` so frustum culling stays finite.

| Manifest ID | Relative Path | Source Pack & License | Size (KiB) | Measured Tris | Meshes / Skins / Bones | Scale & Pivot Notes | Status |
| --- | --- | --- | ---: | ---: | --- | --- | --- |
| `quat_man_casual` | `models/characters/man_casual.glb` | Quaternius Modular Men (`CC0-1.0`) | 766.9 | 6,206 | 10 / 10 / 49 | Raw `1.870 m`, `minY -0.004 m`; normalized to `1.78 m`; flat color slots | `PROVISIONAL_CC0_FIXTURE` |
| `quat_man_casual2` | `models/characters/man_casual2.glb` | Quaternius Modular Men (`CC0-1.0`) | 741.7 | 5,776 | 10 / 10 / 49 | Raw `1.858 m`, `minY -0.001 m`; hosts socketed charcoal `waistcoat` | `PROVISIONAL_CC0_FIXTURE` |
| `quat_man_suit` | `models/characters/man_suit.glb` | Quaternius Modular Men (`CC0-1.0`) | 837.6 | 6,634 | 10 / 10 / 49 | Raw `1.857 m`, `minY -0.001 m`; formal jacket/trouser base | `PROVISIONAL_CC0_FIXTURE` |
| `quat_man_adventurer` | `models/characters/man_adventurer.glb` | Quaternius Modular Men (`CC0-1.0`) | 1,242.7 | 10,198 | 15 / 15 / 49 | Raw `1.857 m`; includes native skinned `Backpack` mesh | `PROVISIONAL_CC0_FIXTURE` |
| `quat_man_worker` | `models/characters/man_worker.glb` | Quaternius Modular Men (`CC0-1.0`) | 657.7 | 5,240 | 13 / 13 / 49 | Raw `1.866 m`; field/workshop base rig | `PROVISIONAL_CC0_FIXTURE` |
| `quat_man_punk` | `models/characters/man_punk.glb` | Quaternius Modular Men (`CC0-1.0`) | 686.0 | 5,500 | 13 / 13 / 49 | Raw `1.970 m` (tall hair); restricted to South Ring Action Arena rivals | `PROVISIONAL_CC0_FIXTURE` |
| `quat_woman_casual` | `models/characters/woman_casual.glb` | Quaternius Modular Women (`CC0-1.0`) | 786.0 | 6,396 | 9 / 9 / 51 | Raw `1.852 m`; `UpperLeg` parented under `Root`; hosts `dupatta`/`sketchbook` | `PROVISIONAL_CC0_FIXTURE` |
| `quat_woman_formal` | `models/characters/woman_formal.glb` | Quaternius Modular Women (`CC0-1.0`) | 753.9 | 6,130 | 10 / 10 / 51 | Raw `1.842 m`; `UpperLeg` under `Root`; hosts blazer/dupatta preset | `PROVISIONAL_CC0_FIXTURE` |
| `quat_woman_suit` | `models/characters/woman_suit.glb` | Quaternius Modular Women (`CC0-1.0`) | 796.3 | 6,494 | 10 / 10 / 51 | Raw `1.845 m`; `UpperLeg` under `Root`; studio workwear base | `PROVISIONAL_CC0_FIXTURE` |
| `quat_woman_adventurer` | `models/characters/woman_adventurer.glb` | Quaternius Modular Women (`CC0-1.0`) | 873.4 | 6,796 | 16 / 16 / 51 | Zero-sum `skinWeight` repaired at load; futsal warmup jacket base | `PROVISIONAL_CC0_FIXTURE` |

### 2.2 Vehicle GLBs (`7` files, `CC0-1.0`) & Runtime Motorcycle Rigs (`2` specs)

All 7 bundled four-wheel vehicle GLBs originate from **Kenney Car Kit** (CC0-1.0 via `shorepine/kenney`).

- **Node hierarchy & wheel rigging:** Every Kenney GLB exposes discrete `body`, `wheel-front-left`, `wheel-front-right`, `wheel-back-left`, and `wheel-back-right` nodes (plus `door` on `delivery.glb` and `spoiler` on `sedan_sports.glb`). `VehicleFactory.ts` normalizes each model to metric `VehicleSpec` length, rotates front wheels via steering pivots, spins all 4 wheels from chassis velocity, and attaches live 3D `seatSocket` frames (`seatAnchor`, `leftGripTarget`, `rightGripTarget`, `leftFootpegTarget`, `rightFootpegTarget`, `passengerAnchor`).
- **Missing external texture workaround:** Every Kenney GLB references an unbundled external `Textures/colormap.png`. `VehicleFactory.ts` synthesizes and caches calibrated `8x4` sRGB albedo `DataTexture` maps plus linear packed ORM maps (clearcoat, roughness, metalness) aligned to Kenney's UV palette cells.
- **No bundled motorcycle GLB:** Both motorcycles (`h12-scooter` Margalla Touring Motorcycle and `h12-commuter-bike` Islamabad 125 Commuter Motorcycle) are built from procedural Three.js parts inside `VehicleFactory.ts` with articulated `motorcycleLeanGroup`, `frontSteerPivot`, spinning spoked wheels, and calibrated rider seat sockets.

| Manifest / Spec ID | Relative Path | Source Pack & License | Size (KiB) | Measured Tris | Node Hierarchy | Fleet Mapping & Pivot Notes | Status |
| --- | --- | --- | ---: | ---: | --- | --- | --- |
| `kenney_sedan` | `models/vehicles/sedan.glb` | Kenney Car Kit (`CC0-1.0`) | 168.2 | 2,032 | `body`, 4 wheels | `h12-sedan` (`4.58 m`); opaque glass, no cabin interior | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_hatchback_sports` | `models/vehicles/hatchback_sports.glb` | Kenney Car Kit (`CC0-1.0`) | 193.2 | 2,088 | `body`, 4 wheels | `h12-hatch` (`4.08 m`); toy proportions, opaque glass | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_van` | `models/vehicles/van.glb` | Kenney Car Kit (`CC0-1.0`) | 171.5 | 2,082 | `body`, 4 wheels | `h12-shuttle` (`5.65 m`); scaled up for campus shuttle silhouette | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_sedan_sports` | `models/vehicles/sedan_sports.glb` | Kenney Car Kit (`CC0-1.0`) | 173.5 | 2,088 | `body`, `spoiler`, 4 wheels | `h12-sedan-sports` (`4.48 m`); ambient traffic & showcase | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_suv_luxury` | `models/vehicles/suv_luxury.glb` | Kenney Car Kit (`CC0-1.0`) | 171.8 | 2,086 | `body`, 4 wheels | `h12-suv-luxury` (`4.82 m`); ambient traffic SUV | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_taxi` | `models/vehicles/taxi.glb` | Kenney Car Kit (`CC0-1.0`) | 171.5 | 2,072 | `body`, 4 wheels | `h12-taxi` (`4.46 m`); ambient Islamabad cab fixture | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_delivery` | `models/vehicles/delivery.glb` | Kenney Car Kit (`CC0-1.0`) | 234.6 | 2,476 | `body`, `door`, 4 wheels | `h12-delivery` (`5.15 m`); campus logistics van | `PROVISIONAL_CC0_FIXTURE` |
| `h12-scooter` (runtime) | Procedural (`VehicleFactory.ts`) | In-repo Three.js geometry | N/A | ~3,400 est. | `leanGroup`, `frontSteerPivot`, 2 wheels, `seatSocket` | Margalla Touring Motorcycle (`2.18 m`, `wheelbase 1.44 m`) | `PROVISIONAL_PROCEDURAL_FIXTURE` |
| `h12-commuter-bike` (runtime) | Procedural (`VehicleFactory.ts`) | In-repo Three.js geometry | N/A | ~3,200 est. | `leanGroup`, `frontSteerPivot`, 2 wheels, `seatSocket` | Islamabad 125 Commuter Motorcycle (`2.02 m`, `wheelbase 1.32 m`) | `PROVISIONAL_PROCEDURAL_FIXTURE` |

### 2.3 Nature & Foliage GLBs (`9` files, `CC0-1.0`)

All 9 foliage assets originate from **Quaternius Nature Pack** (CC0-1.0 via `trebeljahr/quaternius-showcase`). All are single-LOD faceted low-poly meshes scaled up in `WorldBuilder.ts` to substitute for Sector H-12 / Margalla species.

| Manifest ID | Relative Path | Source Pack & License | Size (KiB) | Measured Tris | Meshes | Raw Size (`X x Y x Z` m) & `minY` | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| `quat_birch_tree_1` | `models/nature/birch_tree_1.glb` | Quaternius Nature (`CC0-1.0`) | 95.9 | 1,704 | 4 | `1.70 x 3.57 x 2.48`, `minY -0.006` (Eucalyptus stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_birch_tree_autumn_1` | `models/nature/birch_tree_autumn_1.glb` | Quaternius Nature (`CC0-1.0`) | 95.9 | 1,704 | 4 | `1.70 x 3.57 x 2.48`, `minY -0.028` (Amaltas flowering stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_common_tree_1` | `models/nature/common_tree_1.glb` | Quaternius Nature (`CC0-1.0`) | 155.0 | 2,888 | 2 | `1.89 x 2.48 x 2.77`, `minY -0.042` (Broadleaf shade stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_common_tree_2` | `models/nature/common_tree_2.glb` | Quaternius Nature (`CC0-1.0`) | 158.3 | 2,950 | 2 | `1.66 x 3.12 x 2.54`, `minY -0.054` (Broadleaf shade stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_common_tree_3` | `models/nature/common_tree_3.glb` | Quaternius Nature (`CC0-1.0`) | 87.2 | 1,584 | 3 | `1.28 x 3.46 x 1.56`, `minY -0.072` (Courtyard tree stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_pine_tree_1` | `models/nature/pine_tree_1.glb` | Quaternius Nature (`CC0-1.0`) | 103.6 | 1,911 | 2 | `1.96 x 2.70 x 1.82`, `minY -0.013` (Chir Pine stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_pine_tree_2` | `models/nature/pine_tree_2.glb` | Quaternius Nature (`CC0-1.0`) | 91.5 | 1,681 | 2 | `1.80 x 3.57 x 1.96`, `minY -0.016` (Chir Pine stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_bush_1` | `models/nature/bush_1.glb` | Quaternius Nature (`CC0-1.0`) | 20.8 | 364 | 1 | `1.33 x 1.24 x 1.69`, `minY -0.036` (Campus shrub stand-in) | `PROVISIONAL_CC0_FIXTURE` |
| `quat_bush_2` | `models/nature/bush_2.glb` | Quaternius Nature (`CC0-1.0`) | 15.7 | 266 | 1 | `1.35 x 1.11 x 1.33`, `minY -0.082` (Campus shrub stand-in) | `PROVISIONAL_CC0_FIXTURE` |

### 2.4 Architecture & Street Prop GLBs (`8` files, `CC0-1.0`)

| Manifest ID | Relative Path | Source Pack & License | Size (KiB) | Measured Tris | Meshes | Scale & Pivot Notes | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| `quat_cafe_sign` | `models/architecture/cafe_sign.glb` | Quaternius Buildings 3 (`CC0-1.0`) | 171.9 | 2,426 | 9 | Raw `2.15 x 1.79 x 2.15 m`, `minY -0.015 m`; stylized 1-story kiosk | `PROVISIONAL_CC0_FIXTURE` |
| `quat_shop_balcony` | `models/architecture/shop_balcony.glb` | Quaternius Buildings 3 (`CC0-1.0`) | 278.1 | 4,210 | 9 | Raw `2.16 x 2.94 x 2.53 m`, `minY -0.003 m`; stylized 2-story shopfront | `PROVISIONAL_CC0_FIXTURE` |
| `quat_shop_columns` | `models/architecture/shop_columns.glb` | Quaternius Buildings 3 (`CC0-1.0`) | 240.8 | 3,620 | 9 | Raw `2.16 x 2.77 x 2.49 m`, `minY -0.011 m`; stylized colonnade | `PROVISIONAL_CC0_FIXTURE` |
| `quat_bench_1` | `models/props/bench_1.glb` | Quaternius Medieval Village (`CC0-1.0`) | 21.4 | 376 | 1 | Raw `0.67 x 0.32 x 0.24 m`, `minY -0.001 m`; scaled to `~1.8 m` timber bench | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_light_curved` | `models/props/light_curved.glb` | Kenney City Roads (`CC0-1.0`) | 9.3 | 92 | 1 | References external `Textures/colormap.png`; overridden with PBR metal | `PROVISIONAL_CC0_FIXTURE` |
| `kenney_light_double` | `models/props/light_double.glb` | Kenney City Roads (`CC0-1.0`) | 13.9 | 152 | 1 | References external `Textures/colormap.png`; boulevard twin-arm lamp | `PROVISIONAL_CC0_FIXTURE` |
| `quat_sign_noparking` | `models/props/sign_noparking.glb` | Quaternius Street Pack (`CC0-1.0`) | 17.5 | 244 | 1 | Generic street sign; needs Urdu/English H-12 wayfinding signs | `PROVISIONAL_CC0_FIXTURE` |
| `quat_sign_stop` | `models/props/sign_stop.glb` | Quaternius Street Pack (`CC0-1.0`) | 21.2 | 300 | 1 | Generic street sign; low-poly pole/plate | `PROVISIONAL_CC0_FIXTURE` |

### 2.5 Poly Haven 1K PBR Surface Textures (`18` JPG files = `6` material sets, `CC0-1.0`)

All surface maps originate from **Poly Haven** (`https://polyhaven.com/license`, CC0-1.0) at `1024x1024` (`diff` sRGB, `nor_gl` OpenGL linear normal, `rough` linear roughness).

| Material Set | Manifest IDs | Relative Directory | Combined Size (MiB) | Usage & Tiling Notes | Status |
| --- | --- | --- | ---: | --- | --- |
| `asphalt_02` | `ph_tex_asphalt_02_{diff,nor_gl,rough}` | `textures/asphalt_02/` | 2.40 | Campus avenues & South Ring roads; rain roughness modulation | `APPROVED_BASE_PBR` |
| `bark_brown_01` | `ph_tex_bark_brown_01_{diff,nor_gl,rough}` | `textures/bark_brown_01/` | 2.06 | Tree trunks & timber accents | `APPROVED_BASE_PBR` |
| `brick_wall_005` | `ph_tex_brick_wall_005_{diff,nor_gl,rough}` | `textures/brick_wall_005/` | 2.27 | Warm Islamabad terracotta campus masonry facades | `APPROVED_BASE_PBR` |
| `brushed_concrete_04` | `ph_tex_brushed_concrete_04_{diff,nor_gl,rough}` | `textures/brushed_concrete_04/` | 2.41 | Academic concrete slabs, curbs, and modernist louvers | `APPROVED_BASE_PBR` |
| `concrete_pavers_02` | `ph_tex_concrete_pavers_02_{diff,nor_gl,rough}` | `textures/concrete_pavers_02/` | 1.66 | Civic Hall travertine courtyard pavers & walkways | `APPROVED_BASE_PBR` |
| `grass_ground` | `ph_tex_grass_ground_{diff,nor_gl,rough}` | `textures/grass_ground/` | 2.40 | Concordia lawns, sports turf, and green belts | `APPROVED_BASE_PBR` |

### 2.6 Poly Haven 1K HDRI Sky & IBL Maps (`4` HDR files, `CC0-1.0`)

| Manifest ID | Relative Path | Source & License | Size (MiB) | Time / Weather Slot | Status |
| --- | --- | --- | ---: | --- | --- |
| `ph_hdri_kloofendal_43d_clear_puresky` | `hdri/kloofendal_43d_clear_puresky.hdr` | Poly Haven (`CC0-1.0`) | 1.13 | Crisp Islamabad midday clear sky + PMREM IBL | `APPROVED_BASE_IBL` |
| `ph_hdri_belfast_sunset_puresky` | `hdri/belfast_sunset_puresky.hdr` | Poly Haven (`CC0-1.0`) | 1.14 | Golden hour warm sunset sky + PMREM IBL | `APPROVED_BASE_IBL` |
| `ph_hdri_kloofendal_overcast_puresky` | `hdri/kloofendal_overcast_puresky.hdr` | Poly Haven (`CC0-1.0`) | 1.12 | Monsoon overcast diffuse sky + wet-road IBL | `APPROVED_BASE_IBL` |
| `ph_hdri_clarens_night_01` | `hdri/clarens_night_01.hdr` | Poly Haven (`CC0-1.0`) | 1.61 | Clear night sky + moonlight IBL | `APPROVED_BASE_IBL` |

### 2.7 Runtime Bone-Socketed Wardrobe & Commuter Accessories (`RiggedCharacter.ts`)

| Accessory Kind | Host Skeleton Bone | Material Calibration (`AR-05`) | Runtime Role | Status |
| --- | --- | --- | --- | --- |
| `helmet` | `Head` | Matte shell `roughness 0.42`, rubber trim `0.82`, smoked visor `0.16` | Auto-equipped on open-cabin motorcycles; hidden in first-person view | `PROVISIONAL_PROCEDURAL_FIXTURE` |
| `backpack` | `Chest` (fallback `Torso`) | Matte canvas/straps `roughness 0.84..0.86`, `metalness 0.0` | Everyday student pack with shoulder straps | `PROVISIONAL_PROCEDURAL_FIXTURE` |
| `waistcoat` | `Chest` (fallback `Torso`) | Matte wool-cotton `roughness 0.80..0.86`, `metalness 0.0` | Contemporary Pakistani Sadri/waistcoat silhouette overlay | `PROVISIONAL_PROCEDURAL_FIXTURE` |
| `dupatta` | `Chest` (fallback `Torso`) | Matte woven lawn `roughness 0.84..0.88`, `metalness 0.0`, double-sided | Draped shoulder dupatta with chest sweep and back pallu | `PROVISIONAL_PROCEDURAL_FIXTURE` |
| `sketchbook` | `HandL` (fallback `LowerArmL`) | Matte cover/paper `roughness 0.82..0.90`, `metalness 0.0` | Architecture studio sketchbook folio carried at hip/forearm | `PROVISIONAL_PROCEDURAL_FIXTURE` |

---

## 3. Production Realism Gap Table (`AR-03`, `AR-04`, `AR-16`, `AR-18`)

The table below states honestly what remains stylized/provisional today and specifies the exact commissioned or commercially licensed replacements required before claiming photorealistic release readiness.

| Domain | Current Bundled Fixture (Honest State) | Mitigations Implemented in Corrective Overhaul | Remaining Realism / Fidelity Gap | Required Asset Replacement for Final Signoff | Signoff Gate Status |
| --- | --- | --- | --- | --- | --- |
| **Adult Pakistani Characters & Wardrobe (`H12-F09`)** | 10 Quaternius low-poly humans (`5.2k to 10.2k` tris, faceted silhouettes, flat material color slots, no cloth normal/weave textures, generic Western base outfits). | Metric height normalization, matte PBR fabric tuning (`roughness >= 0.76`, `metalness <= 0.05`), 10 contemporary Pakistani student wardrobe presets, and bone-socketed `helmet`, `backpack`, `waistcoat`, `dupatta`, and `sketchbook` attachments. | Low-poly faceted heads/hands/bodies cannot pass close-up photorealism; `waistcoat` and `dupatta` are rigid bone-socket overlays rather than skinned/simulated cloth garments; no facial blendshapes or South Asian skin subsurface shading. | Commissioned/licensed `40k to 60k` tri adult Pakistani hero and modular student NPC rigs (diverse adult faces/ages/hairstyles, skin SSS + pore normals, ARKit facial blendshapes, authored skinned shalwar kameez, waistcoat, kurta, dupatta, jeans, hoodies, and 2K baked cloth PBR maps + LOD1/LOD2). | `OPEN_GAP` (Provisional CC0 fixture) |
| **Character Animation & Mounted Poses (`H12-F10`, `RI-04`, `RI-16`)** | Zero embedded glTF animation clips in character GLBs; all locomotion, campus social poses (`sit_bench`, `phone_glance`, `converse`, `carry_sketchbook`), and mounted driving poses are procedural + 2-bone analytical IK (`provisional_procedural_ik`). | Zero bone stretching, exact saddle/grip/footpeg world-space IK (`<= 0.05 m`), first-person head + helmet culling, clean dismount reset, and finite bone transforms across all 10 rigs. | Procedural cycles lack authentic weight transfer, finger wrap on grips/handlebars, shoulder-cloth follow-through, and natural foot-plant lock during turns and bench seating. | Human-reviewed motion-capture / artist-retargeted glTF animation library (`Idle`, `Walk`, `Run`, `SitBench`, `PhoneGlance`, `Converse`, `CarrySketchbook`, `MountBike`, `RideMotorcycle`, `SeatedDriver`, `Dismount`) with finger grip poses and additive IK lock layers. | `OPEN_GAP` (Provisional procedural IK) |
| **Pakistani Vehicle Fleet & Motorcycles (`H12-F14`)** | 7 Kenney Car Kit GLBs (`2.0k to 2.5k` tris, chunky toy proportions, opaque painted glass, missing external texture) + 2 procedural composite motorcycles (`h12-scooter`, `h12-commuter-bike`). | Runtime 8x4 albedo + ORM clearcoat/roughness/metalness textures, 4-wheel steer/spin hierarchy, live 3D seat/grip/footpeg sockets, 2-wheel motorcycle contact model, and commuter/touring dual-bike fixtures. | Toy silhouettes; zero cabin interiors (no seats, steering wheel, dashboard, mirrors); zero recessed wheel wells or brake calipers/suspension links; motorcycles have no authored fairing/engine/cable mesh detail; no opening doors or damage states. | Authored/licensed Pakistani urban fleet (`15k to 45k` tri LOD0 + LOD1/LOD2): 125cc and 70cc commuter motorcycles, contemporary Islamabad hatchbacks/sedans/SUVs, university electric shuttle bus, and delivery van with transparent tinted glass, modeled interiors, recessed wheel wells, working steering wheels, and PBR wear maps. | `OPEN_GAP` (Provisional CC0 & procedural fixtures) |
| **Islamabad Flora & Campus Foliage** | 9 Quaternius Nature low-poly meshes (`266 to 2,950` tris, faceted polygonal crowns, single LOD, generic temperate Birch/Common/Pine species). | Real Poly Haven bark PBR maps, instanced campus canopy variation, and non-cone branching geometry. | Faceted geometric crowns read as stylized at close range; missing botanical fidelity for Islamabad native/ornamental flora; no LOD transitions or GPU leaf wind flutter. | Species-accurate Islamabad tree & hedge library with 3-tier LODs (LOD0 alpha-tested branch cards, LOD1 simplified canopy, LOD2 billboard impostor): Amaltas (*Cassia fistula*), Chir Pine (*Pinus roxburghii*), Shisham (*Dalbergia sissoo*), Eucalyptus, and Bougainvillea courtyard hedges. | `OPEN_GAP` (Provisional CC0 fixture) |
| **Campus Architecture & Street Furniture** | 3 Quaternius stylized European shop/cafe GLBs (`2.4k to 4.2k` tris) + 5 low-poly props (`92 to 376` tris) alongside procedural travertine/terracotta campus volumes. | Real Poly Haven 1K travertine paver, terracotta brick, and brushed concrete PBR maps + HDRI IBL lighting. | Quaternius buildings/benches have medieval/stylized silhouettes rather than contemporary Sector H-12 Islamabad modernist architecture; street signs lack authentic Urdu/English campus typography. | Authored Sector H-12 modernist modular kit (travertine colonnades, sun-shading concrete louvers, glazed faculty lobbies, cafeteria courtyard canopies, concrete planters, Islamabad street lamps, and bilingual Urdu/English wayfinding totems). | `OPEN_GAP` (Provisional CC0 fixture) |
| **Surface PBR Compression & Detail Decals** | 18 Poly Haven 1K JPG textures (`13.2 MiB` uncompressed-in-GPU RGBA8 upload) + 4 Poly Haven 1K HDRIs. | Calibrated sRGB albedo, linear normal/roughness maps, metric UV tiling, and wet-road rain modulation. | Uncompressed 1K JPGs decode to large GPU textures and soften at close eye height; roads lack dedicated lane-paint, zebra-crossing, speed-bump, and puddle detail decals. | Migrate approved PBR materials to GPU-compressed `KTX2` (Basis Universal ETC1S/UASTC) at 2K for desktop High/Ultra + authored road-marking, drain-grate, and courtyard wear decal sheets. | `PARTIAL_BASE` (Baseline PBR approved; KTX2 + decals open) |

---

## 4. Signoff Verification Checklist

- [x] Every bundled asset in `assets-manifests/assets-cc0.json` (`56/56`) is verified `CC0-1.0` with SHA-256 checksums and zero license ambiguity.
- [x] All provisional Quaternius/Kenney/procedural fixtures are explicitly disclosed as temporary rather than final photorealistic art (`AR-04`, `AR-18`).
- [ ] Commissioned photorealistic adult Pakistani character rigs (`40k to 60k` tris) and authored cloth garments integrated.
- [ ] Human-reviewed motion-capture/retargeted animation clips approved to retire `provisional_procedural_ik` (`RI-04`, `RI-16`).
- [ ] Realistic Pakistani vehicle fleet GLBs (with interiors, recessed wheel wells, and authored motorcycle geometry) integrated.
- [ ] Multi-LOD native Islamabad flora and Sector H-12 architectural furniture kit integrated.
