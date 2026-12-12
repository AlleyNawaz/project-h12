# Next Task

**Task:** Implement `tools/gis/fetch_osm.py` and `tools/gis/build_world.py` to parse `tools/gis/raw/osm_h12_central.xml`, project coordinates from WGS84 to EPSG:32643 (UTM 43N) and local metric meters, filter out private/restricted/security tags, construct a clean connected road & pedestrian graph plus building footprints, plazas, green zones, water bodies, and spatial tiles, and output deterministic validated JSON + manifest into `packages/content/src/world/`.

**Acceptance Criteria:**
- Pure Python 3 stdlib implementation (zero broken native binary deps on Python 3.15).
- Verified coordinate round-trip accuracy (< 0.05 m error against UTM 43N Transverse Mercator formulas).
- Strict privacy filter verified by unit tests (no security/barrier/private dorm entries emitted).
- Deterministic SHA-256 content hash across repeated runs.
