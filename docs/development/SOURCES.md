# PROJECT H-12 — Authoritative Data, Public Reference & Asset Sources

- **Project:** PROJECT H-12 — Campus Realism & Stability Rebuild
- **Updated:** 2026-12-13 (Asia/Karachi)
- **Base Commit Audited:** `9d9d8784bd5bc0a674cc48a2246663fce33bfb29` (`feat/h12-campus-realism-rebuild`)
- **Related Manifests:** `assets-manifests/sources.json`, `assets-manifests/assets-cc0.json`, `assets-manifests/recovery-world.json`, `packages/content/src/world/landmarks.ts`, `packages/content/src/world/h12-world.json`
- **Traceability:** `M11`, `M12`, `M41`, `M42`, `M50`

Every external public campus reference, geographic dataset, rendering/physics reference, and CC0-1.0 asset source used in PROJECT H-12 is documented below. Zero unverified landmark names, zero scraped copyrighted institutional media, and zero private residential/security data are permitted in the repository.

---

## 1. Verified Official Public NUST Sector H-12 References (Reference-Only — Not Bundled)

The following official `*.nust.edu.pk` public pages are used strictly as factual reference sources for official school/building names, acronyms, campus facilities, international student presence, and architectural/climate context. **No copyrighted NUST logos, photographs, PDFs, or scraped assets are bundled in this repository.**

| Source ID | Official Public Domain / URL | Verification Scope | Usage & Boundary |
| --- | --- | --- | --- |
| `SRC-NUST-MAIN` | `https://nust.edu.pk/` (`https://nust.edu.pk/about-us/`, `https://nust.edu.pk/about-us/campuses/islamabad-campus/`, `https://nust.edu.pk/campus-life/`) | Official university identity, Islamabad Sector H-12 campus overview, Jinnah Auditorium, NUST Main Office, Sports Complex (`https://nust.edu.pk/campus-life/sports/`), Cafeterias / Concordia 1 & 2 (`https://nust.edu.pk/campus-life/campus-facilities/cafeterias/`), NUST Medical Centre (`https://nust.edu.pk/campus-life/campus-facilities/medical-centre/`). | Reference-only naming and facility role verification; enforced via Zod `*.nust.edu.pk` hostname guard in `packages/content/src/world/landmarks.ts`. |
| `SRC-NUST-LIBRARY` | `https://library.nust.edu.pk/` & `https://nust.edu.pk/campus-life/campus-facilities/central-library/` | Official NUST Central Library identity, study/research hub role along Scholars Avenue. | Reference-only for NUST Central Library (`lm_nust_central_library`, `CL`) and Central Library Research Study activity (`act_central_library_study`). |
| `SRC-NUST-ORIENTATION` | `https://orientation.nust.edu.pk/` | Official new-student orientation context, academic precinct grouping, and campus navigation conventions. | Reference-only for orientation mission flow, wayfinding totems, and student schedule context. |
| `SRC-NUST-NIO` | `https://nio.nust.edu.pk/` | NUST International Office public reference confirming international exchange student presence on H-12 campus. | Reference-only for diverse fictional adult Pakistani and international exchange student campus population (`M22`, `M25`). |
| `SRC-NUST-CAMPUSLIFE` | `https://campuslife.nust.edu.pk/` (`https://campuslife.nust.edu.pk/home-v2/`) | Public campus architecture, electric campus shuttle context, dining hubs, athletics, urban forest (Chir Pine, Eucalyptus, Amaltas, Kachnar, Olive), Potohar ~500–530 m ASL relief, and northern Margalla Hills skyline. | Reference-only environmental, architectural, and electric shuttle loop context (`M15`, `M16`, `M18`, `M27`). |
| `SRC-NUST-SCHOOLS` | Official school subdomains: `seecs.nust.edu.pk`, `sns.nust.edu.pk`, `scee.nust.edu.pk`, `igis.nust.edu.pk`, `nbs.nust.edu.pk`, `smme.nust.edu.pk`, `scme.nust.edu.pk`, `sada.nust.edu.pk`, `s3h.nust.edu.pk`, `asab.nust.edu.pk`, `nshs.nust.edu.pk` | Official school names, verified acronyms, and disciplinary domains for Sector H-12 academic landmarks. | Reference-only (`confidence: "verified_public_reference"`); zero interior floor plans or copyrighted media bundled. |

---

## 2. OpenStreetMap Attribution & Privacy-Filtering Contract

### `SRC-OSM-H12` — OpenStreetMap Sector H-12 Central Public Extract
- **Endpoint:** `https://api.openstreetmap.org/api/0.6/map?bbox=72.9850,33.6405,72.9960,33.6495`
- **Access Date:** `2026-12-13` (OSM API 0.6 live snapshot)
- **License:** Open Database License (`ODbL 1.0`) — `https://www.openstreetmap.org/copyright`
- **Mandatory Attribution:** `© OpenStreetMap contributors` (rendered in minimap, credits page, and world metadata `h12-world.json` -> `"© OpenStreetMap contributors (ODbL 1.0)"`)
- **Raw Local Path (gitignored):** `tools/gis/raw/osm_h12_central.xml`
- **Raw Extract SHA-256:** `b4fb4f341cade99b1b34b38067ad347cd46a8e61a2b39dacf6e039cdd606e508`
- **Generated World Content Hash (`packages/content/src/world/h12-world.json`):** `77eb0c75af157c31084317ce809c79aea522990fabe7e7ce41e16b9e3ba25947`
- **Coordinate System & Projection (`tools/gis/projection.py`):**
  - Source CRS: `EPSG:4326` (WGS84)
  - Projected CRS: `EPSG:32643` (UTM Zone 43N)
  - Local Metric Origin: `33.6448 N, 72.9905 E` -> `313643.333 m E, 3724584.294 m N`, base elevation `512.0 m` ASL
  - Axes: `+X` East, `+Y` Up, `+Z` South (`-Z` North toward Margalla Hills)
  - Playable Finite Bounds: `X: [-520..520] m`, `Z: [-520..520] m` (`12`-vertex convex chamfered campus polygon with `36 m` soft warning perimeter band)
  - Output Geometry Counts (`h12-world.json`): `20` verified landmarks, `66` public buildings, `115` roads, `150` footways, `25` green zones, `7` sports pitches, `1` water body, `547` trees, `65` deterministic `128 m` spatial tiles, **`35` private/sensitive ways stripped**.

### Privacy & Safety Filtering Contract (`tools/gis/build_world.py`)
1. **Strict Tag & Name Blocklist:** The offline GIS pipeline strips every OSM way matching `BLOCKED_BUILDING_TYPES` (`apartments`, `house`, `residential`, `dormitory`, `barracks`, `bunker`, `hut`, `shed`, `garage`, `garages`, `guardhouse`, `kiosk`) or `BLOCKED_NAME_PATTERNS` (`hostel`, `dorm`, `mess`, `security`, `guard`, `gate`, `checkpoint`, `chiller`, `substation`, `generator`, `residen*`, `apartment*`, `quarter*`, `rector`, and all named campus hostels including Fatima, Zainab, Ayesha, Khadija, Rumi, Ghazali, Razi, Attar, Hajveri, Beruni, Zakariya, Rahmat, Johar, Amna, and LIAP).
2. **Zero Sensitive Infrastructure or Interiors:** Zero student hostels, zero private residences, zero security gates/checkpoints/guards, zero utility substations, and zero interior floor plans are included anywhere in `h12-world.json`, `WorldBuilder.ts`, or `landmarks.ts`.
3. **Zero Real Identifiable People:** All `14` named campus NPCs (`8` story cast + `6` faculty/staff) and all `24` scheduled ambient students are 100% original fictional adult characters. No real faculty, staff, students, or living individuals are depicted.
4. **Peaceful Campus Core & Disconnected Fictional Arcade Isolation (`M34`):** The Sector H-12 campus core (`X: [-520..520], Z: [-520..520]`) is strictly `campus_peaceful` — combat, strikes, and pursuit are mechanically blocked at all times. All non-lethal arcade sparring, stunt ramps, and pursuit challenges execute exclusively inside the disconnected fictional `Margalla Proving Grounds - Fictional Arcade District` at `X: [4860..5040], Z: [4860..5040]` (> `4,400 m` away with zero shared road routes or geographic overlap).

---

## 3. Verified 20-Landmark Catalog (`landmarks.ts` & `h12-world.json`)

Inspected directly from `packages/content/src/world/landmarks.ts` (`VERIFIED_CAMPUS_LANDMARKS`, 20 entries) and cross-verified with zero discrepancies against `packages/content/src/world/h12-world.json` (`landmarks`, 20 entries). All 20 entries pass Zod schema validation enforcing `confidence: "verified_public_reference"` and official `*.nust.edu.pk` URLs. `18` entries use `osm_inspired_footprint` and `2` entries (`SMME`, `NMC`) are explicitly labeled `authored_game_placement`.

| # | Acronym | `displayName` (`landmarks.ts`) | Landmark ID / Building ID | Category | Local Pos `[x, z]` (m) | `authoringStatus` | `confidence` | `sourceUrl` |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `CL` | NUST Central Library | `lm_nust_central_library` / `bld_1056118368` | `library` | `[178.701, 311.204]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/campus-life/campus-facilities/central-library/` |
| 2 | `JA` | Jinnah Auditorium | `lm_jinnah_auditorium` / `bld_209836876` | `auditorium` | `[255.283, 174.647]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/about-us/campuses/islamabad-campus/` |
| 3 | `SEECS` | School of Electrical Engineering and Computer Science | `lm_seecs` / `bld_661630148` | `school` | `[-24.862, 286.233]` | `osm_inspired_footprint` | `verified_public_reference` | `https://seecs.nust.edu.pk/` |
| 4 | `SNS` | School of Natural Sciences | `lm_sns` / `bld_1359812880` | `school` | `[355.983, -418.778]` | `osm_inspired_footprint` | `verified_public_reference` | `https://sns.nust.edu.pk/` |
| 5 | `SCEE` | School of Civil and Environmental Engineering | `lm_scee` / `bld_209189592` | `school` | `[-501.935, 452.984]` | `osm_inspired_footprint` | `verified_public_reference` | `https://scee.nust.edu.pk/` |
| 6 | `IESE` | Institute of Environmental Sciences and Engineering | `lm_scee_iese` / `bld_rel_16441515` | `school` | `[-59.486, -342.317]` | `osm_inspired_footprint` | `verified_public_reference` | `https://scee.nust.edu.pk/` |
| 7 | `IGIS` | Institute of Geographical Information Systems | `lm_igis` / `bld_1253900709` | `school` | `[-201.354, -21.521]` | `osm_inspired_footprint` | `verified_public_reference` | `https://igis.nust.edu.pk/` |
| 8 | `NBS` | NUST Business School | `lm_nbs` / `bld_rel_16441514` | `school` | `[72.458, 82.567]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nbs.nust.edu.pk/` |
| 9 | `SMME` | School of Mechanical and Manufacturing Engineering | `lm_smme` / `bld_authored_smme` | `school` | `[325, -330]` | `authored_game_placement` | `verified_public_reference` | `https://smme.nust.edu.pk/` |
| 10 | `SCME` | School of Chemical and Materials Engineering | `lm_scme` / `bld_1035942966` | `school` | `[243.747, -475.486]` | `osm_inspired_footprint` | `verified_public_reference` | `https://scme.nust.edu.pk/` |
| 11 | `SADA` | School of Art, Design and Architecture | `lm_sada` / `bld_738027653` | `school` | `[-153.457, -133.596]` | `osm_inspired_footprint` | `verified_public_reference` | `https://sada.nust.edu.pk/` |
| 12 | `S3H` | School of Social Sciences and Humanities | `lm_s3h` / `bld_536942055` | `school` | `[226.237, 52.861]` | `osm_inspired_footprint` | `verified_public_reference` | `https://s3h.nust.edu.pk/` |
| 13 | `ASAB` | Atta-ur-Rahman School of Applied Biosciences | `lm_asab` / `bld_208827279` | `school` | `[-241.096, -179.395]` | `osm_inspired_footprint` | `verified_public_reference` | `https://asab.nust.edu.pk/` |
| 14 | `NSHS` | NUST School of Health Sciences | `lm_nshs` / `bld_1150520234` | `school` | `[419.794, -371.544]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nshs.nust.edu.pk/` |
| 15 | `C1` | Concordia 1 | `lm_concordia_1` / `bld_208966900` | `dining` | `[-21.792, -189.028]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/campus-life/campus-facilities/cafeterias/` |
| 16 | `C2` | Concordia 2 | `lm_concordia_2` / `bld_209650351` | `dining` | `[-224.723, 196.518]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/campus-life/campus-facilities/cafeterias/` |
| 17 | `CLC` | Central Library Cafe | `lm_central_library_cafe` / `bld_670473305` | `dining` | `[110.773, 332.365]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/campus-life/campus-facilities/cafeterias/` |
| 18 | `SPX` | Sports Complex | `lm_sports_complex` / `bld_209832837` | `sports` | `[251.398, -8.917]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/campus-life/sports/` |
| 19 | `NMC` | NUST Medical Centre | `lm_nust_medical_centre` / `bld_authored_medical_centre` | `health` | `[245, 405]` | `authored_game_placement` | `verified_public_reference` | `https://nust.edu.pk/campus-life/campus-facilities/medical-centre/` |
| 20 | `NMO` | NUST Main Office | `lm_nust_main_office` / `bld_209141896` | `civic` | `[239.26, 251.831]` | `osm_inspired_footprint` | `verified_public_reference` | `https://nust.edu.pk/about-us/` |

### Explicit Ambiguity & Unverified-Label Rules (`M12-T03`)
Implemented deterministically in `resolveLandmarkQuery()` and `findNearestVerifiedLandmark()` (`packages/content/src/world/landmarks.ts`, verified by `tests/landmarks-map.test.ts`):
- **`"NS"` Ambiguity Rule:** Querying `"NS"` (case-insensitive) **never guesses** a single school. It explicitly returns `status: "ambiguous"`, `candidates: ["SNS", "NSHS", "NBS"]`, `fallbackLabel: "Unverified location"`, and reason: `'Ambiguous query "NS" matches multiple official NUST schools (SNS, NSHS, NBS). Specify an exact school acronym instead of guessing.'`
- **`"Concordia"` Ambiguity Rule:** Querying `"Concordia"` returns `status: "ambiguous"` with `candidates: ["C1", "C2"]` and `fallbackLabel: "Unverified location"` rather than silently choosing one dining hall.
- **Unmatched / Out-of-Radius Rule:** Any unmatched query or coordinate outside `maxRadiusM` (`120 m` default) or with non-finite coordinates returns `UNVERIFIED_LOCATION_LABEL = "Unverified location"` rather than inventing a campus place name.

---

## 4. CC0-1.0 Open-License 3D, PBR & HDRI Asset Sources

Full file-by-file SHA-256 provenance is recorded in `docs/development/ASSETS.json` (generated directly from `assets-manifests/assets-cc0.json`, `107` manifest files, `49,114,930` bytes / `46.84 MiB`, `0` SHA-256 disk mismatches).

| Provider | License & URL | Bundled Scope | Provenance Classification |
| --- | --- | --- | --- |
| **Poly Haven** | `CC0-1.0` Public Domain (`https://polyhaven.com/license`) | **73 manifest files:** `4` 1K equirectangular HDRIs (`kloofendal_43d_clear_puresky`, `belfast_sunset_puresky`, `kloofendal_overcast_puresky`, `clarens_night_01`), `30` 1K PBR surface maps across `10` sets (`asphalt_02`, `bark_brown_01`, `brick_wall_005`, `brushed_concrete_04`, `concrete_pavers_02`, `grass_ground`, `beige_wall_001`, `concrete_wall_006`, `red_brick_03`, `sandstone_blocks_05`), and `6` 1K photogrammetry glTF street props (`CoffeeCart_01`, `outdoor_table_chair_set_01`, `painted_wooden_bench`, `planter_box_01`, `standing_chalkboard_01`, `street_lamp_01`) plus their `33` `.bin` and 1K texture resources. | `VERIFIED_CC0_PHOTOGRAMMETRY` |
| **Quaternius** *(via `trebeljahr/quaternius-showcase`)* | `CC0-1.0` Public Domain (`https://quaternius.com/` / `https://creativecommons.org/publicdomain/zero/1.0/`) | **25 manifest GLBs:** `10` rigged adult humanoids (Ultimate Modular Men/Women), `9` Nature Pack foliage fixtures, `3` Buildings 3 shopfronts, `3` street/medieval props (`bench_1`, `sign_noparking`, `sign_stop`). | `PROVISIONAL_CC0_FIXTURE` (disclosed temporary fixtures; `final_photorealistic_human_art_gate: "OPEN"`) |
| **Kenney** *(via `shorepine/kenney`)* | `CC0-1.0` Public Domain (`https://kenney.nl/assets` / `https://creativecommons.org/publicdomain/zero/1.0/`) | **9 manifest GLBs + 2 companion colormaps:** `7` Car Kit vehicle GLBs (`sedan`, `hatchback_sports`, `van`, `sedan_sports`, `suv_luxury`, `taxi`, `delivery`), `2` City Roads street lamp GLBs (`light_curved`, `light_double`), plus `2` companion `Textures/colormap.png` files bundled under `apps/web/public/assets/models/{vehicles,props}/Textures/`. | `PROVISIONAL_CC0_FIXTURE` (disclosed temporary fixtures pending realistic Pakistani vehicle fleet replacement) |

---

## 5. Technical Engine, Physics & Toolchain References

| Package / Reference | Exact Version | License | Authoritative Reference URL | Role in PROJECT H-12 |
| --- | --- | --- | --- | --- |
| **Three.js** (`three`) | `0.187.0` | MIT | `https://threejs.org/` & `https://threejs.org/docs/` | Dual-backend `WebGPURenderer` (Metal/DX12/Vulkan) with automatic `WebGLRenderer` (WebGL2) fallback, `PMREMGenerator` HDRI IBL, `GLTFLoader`, `InstancedMesh`, and `SkinnedMesh` character rendering. |
| **Rapier3D** (`@dimforge/rapier3d-compat`) | `0.21.0` | Apache-2.0 | `https://rapier.rs/docs/` | Deterministic `60 Hz` WASM rigid-body, heightfield, convex collider, capsule locomotion, and 2-wheel/4-wheel raycast vehicle physics. |
| **Next.js** (`next`) | `16.5.1` | MIT | `https://nextjs.org/docs` | App Router web shell (`apps/web`), client-only `/play` experience host, static companion routes, and Turbopack production bundling. |
| **React** (`react` / `react-dom`) | `19.3.1` | MIT | `https://react.dev/` | Keyboard-first accessible HUD, minimap, dialogue, cafeteria, and pause/settings UI (`packages/ui`, `apps/web`). |
| **Zod** (`zod`) | `4.6.7` | MIT | `https://zod.dev/` | Runtime schema validation for verified landmarks, vehicle specs, NPC rosters, settings presets, and IndexedDB save migration/tamper checks. |
| **Tailwind CSS** (`tailwindcss`) | `4.3.5` | MIT | `https://tailwindcss.com/docs` | UI design tokens and high-contrast accessible HUD styling. |
| **Vitest** (`vitest`) | `5.1.2` | MIT | `https://vitest.dev/` | Deterministic Node unit/integration test runner (`25` test files, `265` tests on `9d9d8784`). |
| **Playwright** (`playwright`) | `1.66.0` | Apache-2.0 | `https://playwright.dev/` | Real-browser WebGPU end-to-end verification and visual screenshot QA (`tests/e2e/verify-*.mjs`). |
