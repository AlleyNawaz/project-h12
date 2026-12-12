# PROJECT H-12 Data, Asset, and Technical Sources

Every external geographic dataset, reference, and library used in PROJECT H-12 is tracked below and mirrored in `assets-manifests/sources.json`.

## 1. Geographic Data Sources

### SRC-OSM-H12 — OpenStreetMap Sector H-12 Public Extract
- **URL:** `https://api.openstreetmap.org/api/0.6/map?bbox=72.9850,33.6405,72.9960,33.6495`
- **Access Date:** 2026-12-13
- **License:** Open Database License (ODbL 1.0) — `https://www.openstreetmap.org/copyright`
- **Mandatory Attribution:** `© OpenStreetMap contributors`
- **Local Raw Path (gitignored):** `tools/gis/raw/osm_h12_central.xml`
- **SHA-256:** `b4fb4f341cade99b1b34b38067ad347cd46a8e61a2b39dacf6e039cdd606e508`
- **Permitted Use:** Derivative game geometry and rendered vector minimap with ODbL attribution; processed offline through `tools/gis/build_world.py`.
- **Accuracy & Privacy Notes:** Filtered to public exterior roads, footpaths, green spaces, water bodies, sports pitches, and generalized academic building outlines. Private residences, security gates/barriers, and interior floor plans are excluded. Building heights and architectural details are procedurally inferred/fictionalized (confidence class `inferred_geometry` / `fictional_design`).

## 2. Visual & Environmental References (Reference-Only — Not Bundled)

### SRC-REF-NUST-PUBLIC — Public Campus Architecture & Climate Research
- **URLs:** `https://campuslife.nust.edu.pk/home-v2/`, `https://orientation.nust.edu.pk/` (summarized via public search references on 2026-12-13)
- **Status:** Reference-only (no images, logos, or copyrighted files bundled).
- **Extracted Environmental Facts:** Elevation ~500–530 m ASL; Margalla Hills northern skyline (~1,200–1,600 m peaks); contemporary concrete, off-white plaster, exposed brick, tinted glass curtain walls, solar roof arrays; urban forest with Chir Pine, Eucalyptus, Citrus, Olive, Amaltas, and Kachnar flora; humid subtropical climate with golden-hour light, winter haze, and monsoon rain.

## 3. Open-License Asset & Elevation Evaluations

- **Poly Haven (`https://polyhaven.com/license`):** CC0 1.0 Public Domain Dedication (verified 2026-12-13). Available for future HDRI/texture expansion without legal attribution constraints.
- **Copernicus DEM GLO-30 (`https://registry.opendata.aws/copernicus-dem/`):** Copernicus Open License (mandatory DLR/Airbus/ESA notice if bundled). Currently using procedural Potohar terrain relief tuned to Islamabad H-12's 500–530 m gently undulating elevation profile (`inferred_geometry`) plus northern Margalla ridge silhouette (`fictional_design`).

## 4. Core Software Dependencies
- `three@0.187.0` (MIT)
- `@dimforge/rapier3d-compat@0.21.0` (Apache-2.0)
- `next@16.5.1` (MIT)
- `react@19.3.1` / `react-dom@19.3.1` (MIT)
- `zod@4.6.7` (MIT)
- `tailwindcss@4.3.5` (MIT)
- `vitest@5.1.2` (MIT)
- `playwright@1.66.0` (Apache-2.0)
