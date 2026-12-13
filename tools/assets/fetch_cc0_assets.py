#!/usr/bin/env python3
"""Reproducible downloader and SHA-256 provenance registry for verified CC0-1.0 assets.

Sources (all verified CC0 1.0 Universal Public Domain):
1. Poly Haven Public API (https://polyhaven.com/license) — 1K PBR textures & 1K HDRI skies
2. Quaternius Ultimate Packs via trebeljahr/quaternius-showcase (LICENSES.md -> CC0-1.0)
3. Kenney 3D Car Kit & City Roads Kit via shorepine/kenney (CC0-1.0)
"""

from __future__ import annotations

import hashlib
import json
import struct
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path

USER_AGENT = "ProjectH12-AssetPipeline/0.2 (https://github.com/AlleyNawaz/project-h12)"
TODAY = date.today().isoformat()

POLYHAVEN_TEXTURES = [
    ("asphalt_02", "Weathered road asphalt aggregate"),
    ("concrete_pavers_02", "Architectural travertine plaza pavers"),
    ("brushed_concrete_04", "Modern academic building concrete"),
    ("brick_wall_005", "Warm terracotta campus masonry brick"),
    ("grass_ground", "Campus lawn turf ground"),
    ("bark_brown_01", "Natural tree trunk bark"),
]

POLYHAVEN_HDRIS = [
    ("kloofendal_43d_clear_puresky", "Crisp Islamabad midday sky + IBL"),
    ("belfast_sunset_puresky", "Warm Islamabad golden hour sunset sky + IBL"),
    ("kloofendal_overcast_puresky", "Monsoon overcast sky + wet road IBL"),
    ("clarens_night_01", "Clear night sky + natural ambient moonlight IBL"),
]

QUATERNIUS_BASE = "https://raw.githubusercontent.com/trebeljahr/quaternius-showcase/main/public/glb"
QUATERNIUS_MODELS = [
    # Rigged animated adult characters (CC0-1.0)
    ("models/characters/man_casual.glb", f"{QUATERNIUS_BASE}/modular_men/Casual.glb", "Quaternius Ultimate Modular Men — Casual"),
    ("models/characters/man_casual2.glb", f"{QUATERNIUS_BASE}/modular_men/Casual2.glb", "Quaternius Ultimate Modular Men — Casual 2"),
    ("models/characters/man_suit.glb", f"{QUATERNIUS_BASE}/modular_men/Suit.glb", "Quaternius Ultimate Modular Men — Suit"),
    ("models/characters/man_adventurer.glb", f"{QUATERNIUS_BASE}/modular_men/Adventurer.glb", "Quaternius Ultimate Modular Men — Adventurer"),
    ("models/characters/man_worker.glb", f"{QUATERNIUS_BASE}/modular_men/Worker.glb", "Quaternius Ultimate Modular Men — Worker"),
    ("models/characters/man_punk.glb", f"{QUATERNIUS_BASE}/modular_men/Punk.glb", "Quaternius Ultimate Modular Men — Action Rival"),
    ("models/characters/woman_casual.glb", f"{QUATERNIUS_BASE}/modular_women/Casual.glb", "Quaternius Ultimate Modular Women — Casual"),
    ("models/characters/woman_formal.glb", f"{QUATERNIUS_BASE}/modular_women/Formal.glb", "Quaternius Ultimate Modular Women — Formal"),
    ("models/characters/woman_suit.glb", f"{QUATERNIUS_BASE}/modular_women/Suit.glb", "Quaternius Ultimate Modular Women — Suit"),
    ("models/characters/woman_adventurer.glb", f"{QUATERNIUS_BASE}/modular_women/Adventurer.glb", "Quaternius Ultimate Modular Women — Adventurer"),
    # Realistic branching organic trees & foliage (CC0-1.0)
    ("models/nature/common_tree_1.glb", f"{QUATERNIUS_BASE}/nature_pack/CommonTree_1.glb", "Quaternius Nature — Broadleaf Shade Tree 1"),
    ("models/nature/common_tree_2.glb", f"{QUATERNIUS_BASE}/nature_pack/CommonTree_2.glb", "Quaternius Nature — Broadleaf Shade Tree 2"),
    ("models/nature/common_tree_3.glb", f"{QUATERNIUS_BASE}/nature_pack/CommonTree_3.glb", "Quaternius Nature — Broadleaf Shade Tree 3"),
    ("models/nature/birch_tree_1.glb", f"{QUATERNIUS_BASE}/nature_pack/BirchTree_1.glb", "Quaternius Nature — Slender Eucalyptus-like Tree"),
    ("models/nature/birch_tree_autumn_1.glb", f"{QUATERNIUS_BASE}/nature_pack/BirchTree_Autumn_1.glb", "Quaternius Nature — Golden Amaltas Flowering Tree"),
    ("models/nature/pine_tree_1.glb", f"{QUATERNIUS_BASE}/nature_pack/PineTree_1.glb", "Quaternius Nature — Chir Pine Tree 1"),
    ("models/nature/pine_tree_2.glb", f"{QUATERNIUS_BASE}/nature_pack/PineTree_2.glb", "Quaternius Nature — Chir Pine Tree 2"),
    ("models/nature/bush_1.glb", f"{QUATERNIUS_BASE}/nature_pack/Bush_1.glb", "Quaternius Nature — Ornamental Campus Shrub 1"),
    ("models/nature/bush_2.glb", f"{QUATERNIUS_BASE}/nature_pack/Bush_2.glb", "Quaternius Nature — Ornamental Campus Shrub 2"),
    # Plaza architectural showcase shopfronts & street signage (CC0-1.0)
    ("models/architecture/shop_balcony.glb", f"{QUATERNIUS_BASE}/buildings_pack_3/2Story_Balcony_Mat.glb", "Quaternius Buildings — 2-Story Balcony Shopfront"),
    ("models/architecture/shop_columns.glb", f"{QUATERNIUS_BASE}/buildings_pack_3/2Story_Columns_Mat.glb", "Quaternius Buildings — 2-Story Colonnade Facade"),
    ("models/architecture/cafe_sign.glb", f"{QUATERNIUS_BASE}/buildings_pack_3/1Story_Sign_Mat.glb", "Quaternius Buildings — 1-Story Cafe Pavilion"),
    ("models/props/sign_stop.glb", f"{QUATERNIUS_BASE}/street_pack/Sign_Stop.glb", "Quaternius Street — Stop Sign"),
    ("models/props/sign_noparking.glb", f"{QUATERNIUS_BASE}/street_pack/Sign_NoParking.glb", "Quaternius Street — No Parking Sign"),
    ("models/props/bench_1.glb", f"{QUATERNIUS_BASE}/medieval_village_pack/Bench_1.glb", "Quaternius — Timber Park Bench"),
]

KENNEY_BASE = "https://raw.githubusercontent.com/shorepine/kenney/main/3d"
KENNEY_MODELS = [
    ("models/vehicles/sedan.glb", f"{KENNEY_BASE}/car/sedan.glb", "Kenney Car Kit — Touring Sedan"),
    ("models/vehicles/sedan_sports.glb", f"{KENNEY_BASE}/car/sedan-sports.glb", "Kenney Car Kit — Sport Sedan"),
    ("models/vehicles/hatchback_sports.glb", f"{KENNEY_BASE}/car/hatchback-sports.glb", "Kenney Car Kit — Sport Hatchback"),
    ("models/vehicles/suv_luxury.glb", f"{KENNEY_BASE}/car/suv-luxury.glb", "Kenney Car Kit — Luxury SUV"),
    ("models/vehicles/van.glb", f"{KENNEY_BASE}/car/van.glb", "Kenney Car Kit — Electric Campus Shuttle Van"),
    ("models/vehicles/taxi.glb", f"{KENNEY_BASE}/car/taxi.glb", "Kenney Car Kit — City Cab"),
    ("models/vehicles/delivery.glb", f"{KENNEY_BASE}/car/delivery.glb", "Kenney Car Kit — Campus Utility Delivery"),
    ("models/props/light_curved.glb", f"{KENNEY_BASE}/city-roads/light-curved.glb", "Kenney City Roads — Curved Street Lamp"),
    ("models/props/light_double.glb", f"{KENNEY_BASE}/city-roads/light-curved-double.glb", "Kenney City Roads — Double Boulevard Lamp"),
]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url: str, dest: Path) -> tuple[int, str]:
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=45) as resp:
        data = resp.read()
    dest.write_bytes(data)
    return len(data), hashlib.sha256(data).hexdigest()


def inspect_glb_metadata(path: Path) -> dict:
    """Parse GLB JSON chunk without external deps to report animation names & mesh counts."""
    raw = path.read_bytes()
    if len(raw) < 20 or raw[:4] != b"glTF":
        return {"valid": False}
    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    if chunk_type != 0x4E4F534A:  # JSON
        return {"valid": False}
    meta = json.loads(raw[20 : 20 + chunk_len].decode("utf-8"))
    anims = [a.get("name", f"anim_{i}") for i, a in enumerate(meta.get("animations", []))]
    meshes = len(meta.get("meshes", []))
    skins = len(meta.get("skins", []))
    nodes = [n.get("name", "") for n in meta.get("nodes", []) if n.get("name")]
    return {
        "valid": True,
        "meshes": meshes,
        "skins": skins,
        "animations": anims,
        "sampleNodes": nodes[:10],
    }


def main() -> int:
    repo = Path(__file__).resolve().parents[2]
    assets_root = repo / "apps" / "web" / "public" / "assets"
    assets_root.mkdir(parents=True, exist_ok=True)

    jobs: list[dict] = []

    # 1. Resolve Poly Haven 1K PBR Texture URLs
    for tex_id, desc in POLYHAVEN_TEXTURES:
        info = fetch_json(f"https://api.polyhaven.com/files/{tex_id}")
        for map_key, suffix in [("Diffuse", "diff"), ("nor_gl", "nor_gl"), ("Rough", "rough")]:
            entry = info.get(map_key, {}).get("1k", {}).get("jpg")
            if entry and "url" in entry:
                jobs.append(
                    {
                        "id": f"ph_tex_{tex_id}_{suffix}",
                        "category": "texture",
                        "title": f"{desc} ({suffix})",
                        "relPath": f"textures/{tex_id}/{suffix}.jpg",
                        "url": entry["url"],
                        "author": "Poly Haven",
                        "license": "CC0-1.0",
                        "licenseUrl": "https://polyhaven.com/license",
                    }
                )

    # 2. Resolve Poly Haven 1K HDRI Sky URLs
    for hdri_id, desc in POLYHAVEN_HDRIS:
        info = fetch_json(f"https://api.polyhaven.com/files/{hdri_id}")
        entry = info.get("hdri", {}).get("1k", {}).get("hdr")
        if entry and "url" in entry:
            jobs.append(
                {
                    "id": f"ph_hdri_{hdri_id}",
                    "category": "hdri",
                    "title": desc,
                    "relPath": f"hdri/{hdri_id}.hdr",
                    "url": entry["url"],
                    "author": "Poly Haven",
                    "license": "CC0-1.0",
                    "licenseUrl": "https://polyhaven.com/license",
                }
            )

    # 3. Quaternius CC0 GLB Models
    for rel, url, desc in QUATERNIUS_MODELS:
        jobs.append(
            {
                "id": f"quat_{Path(rel).stem}",
                "category": "model",
                "title": desc,
                "relPath": rel,
                "url": url,
                "author": "Quaternius (via trebeljahr/quaternius-showcase)",
                "license": "CC0-1.0",
                "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
            }
        )

    # 4. Kenney CC0 GLB Models
    for rel, url, desc in KENNEY_MODELS:
        jobs.append(
            {
                "id": f"kenney_{Path(rel).stem}",
                "category": "model",
                "title": desc,
                "relPath": rel,
                "url": url,
                "author": "Kenney.nl (via shorepine/kenney)",
                "license": "CC0-1.0",
                "licenseUrl": "https://creativecommons.org/publicdomain/zero/1.0/",
            }
        )

    records: list[dict] = []
    failures: list[str] = []

    def run_job(job: dict) -> dict:
        dest = assets_root / job["relPath"]
        size_b, digest = download_file(job["url"], dest)
        rec = {
            **job,
            "publicUrl": f"/assets/{job['relPath']}",
            "bytes": size_b,
            "sha256": digest,
            "downloadedAt": TODAY,
        }
        if dest.suffix == ".glb":
            rec["glb"] = inspect_glb_metadata(dest)
        return rec

    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {pool.submit(run_job, j): j for j in jobs}
        for fut in as_completed(futs):
            j = futs[fut]
            try:
                rec = fut.result()
                records.append(rec)
            except Exception as exc:
                failures.append(f"{j['id']} ({j['url']}): {exc}")

    records.sort(key=lambda r: r["relPath"])
    total_bytes = sum(r["bytes"] for r in records)

    manifest = {
        "schemaVersion": "1.0.0",
        "updatedAt": TODAY,
        "licenseSummary": "All bundled assets verified CC0-1.0 Public Domain",
        "totalAssets": len(records),
        "totalBytes": total_bytes,
        "totalMiB": round(total_bytes / (1024 * 1024), 2),
        "failures": failures,
        "assets": records,
    }
    manifest_path = repo / "assets-manifests" / "assets-cc0.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(f"Downloaded {len(records)} CC0 assets ({manifest['totalMiB']} MiB total). Failures: {len(failures)}")
    if failures:
        for f in failures:
            print("  FAIL:", f, file=sys.stderr)

    # Print animation clip summary for rigged characters
    for r in records:
        if "characters/" in r["relPath"] and r.get("glb", {}).get("animations"):
            print(f"  CHAR {Path(r['relPath']).name}: {r['glb']['animations']}")
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
