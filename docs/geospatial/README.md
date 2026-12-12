# Geospatial Coordinate Contract

- **Source CRS:** WGS84 (`EPSG:4326`) from OpenStreetMap v0.6 API (`© OpenStreetMap contributors`, ODbL 1.0).
- **Projected Metric CRS:** UTM Zone 43N (`EPSG:32643`, central meridian `75° E`, scale factor `0.9996`, false easting `500,000 m`).
- **Local World Origin:** `E0 = 313,650.0 m`, `N0 = 3,724,720.0 m` (central Sector H-12, approx. `33.6450° N, 72.9905° E`).
- **Game Axes (Right-Handed Three.js):**
  - `+X` = East (`easting - E0` in meters)
  - `+Y` = Up (`elevation - 512.0` in meters)
  - `+Z` = South (`-(northing - N0)` in meters, so `-Z` points North toward the Margalla Hills)
- **Privacy Filter:** Only public exterior roads, footpaths, parks, sports fields, water features, and generalized academic building footprints are ingested. Security posts, gates, surveillance nodes, and private residences/interiors are stripped offline.
- **Confidence Classes:** `verified_public_reference`, `licensed_map_feature`, `inferred_geometry`, `fictional_design`.
