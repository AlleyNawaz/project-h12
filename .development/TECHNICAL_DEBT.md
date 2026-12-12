# Technical Debt Register

| ID | Area | Description | Plan |
| --- | --- | --- | --- |
| TD-01 | Elevation DEM | Initial terrain uses procedural Potohar relief tuned to 500–530 m H-12 bounds rather than raw GeoTIFF Copernicus DEM ingestion (no `rasterio`/`gdal` installed in system Python). | Add optional GDAL/GeoTIFF elevation sampler hook in `tools/gis/build_world.py` once Copernicus tile is cached. |
| TD-02 | Character/Vehicle Meshes | Initial vertical slice uses articulated multi-part procedural PBR meshes for characters, vehicles, and architectural modules rather than externally authored `.glb` assets. | Keep glTF/GLB asset loader interface (`AssetManager`) ready so external CC0/original `.glb` upgrades drop in cleanly. |
