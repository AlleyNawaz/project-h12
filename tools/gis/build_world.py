#!/usr/bin/env python3
"""Offline GIS pipeline for PROJECT H-12.

Reads public OpenStreetMap v0.6 XML extract for central Sector H-12, applies
strict privacy and safety filters, transforms WGS84 -> EPSG:32643 -> local metric
meters, computes deterministic 128 m spatial tiles, and emits validated JSON
world geometry + manifest for packages/content/src/world/.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from projection import (  # noqa: E402
    ORIGIN_EASTING,
    ORIGIN_ELEVATION_M,
    ORIGIN_LAT,
    ORIGIN_LON,
    ORIGIN_NORTHING,
    wgs84_to_local,
)

TILE_SIZE_M = 128.0
WORLD_HALF_EXTENT_M = 520.0

# Privacy & safety blocklist: private residences, hostels, security posts, barriers, utilities
BLOCKED_BUILDING_TYPES = {
    "apartments",
    "house",
    "residential",
    "dormitory",
    "barracks",
    "bunker",
    "hut",
    "shed",
    "garage",
    "garages",
    "guardhouse",
    "kiosk",
}

BLOCKED_NAME_PATTERNS = [
    re.compile(p, re.IGNORECASE)
    for p in [
        r"\bhostel\b",
        r"\bdorm\b",
        r"\bmess\b",
        r"\bsecurity\b",
        r"\bguard\b",
        r"\bgate\b",
        r"\bcheckpoint\b",
        r"\bchiller\b",
        r"\bsubstation\b",
        r"\bgenerator\b",
        r"\bresiden",
        r"\bapartment",
        r"\bquarter",
        r"\bfatima\b",
        r"\bzainab\b",
        r"\bayesha\b",
        r"\bkhadija\b",
        r"\brumi\b",
        r"\bghazali\b",
        r"\brazi\b",
        r"\battar\b",
        r"\bhajveri\b",
        r"\bberuni\b",
        r"\bzakariya\b",
        r"\brahmat\b",
        r"\b Johar\b",
        r"\bjohar\b",
        r"\bamna\b",
        r"\bliap\b",
    ]
]

# Fictionalized landmark identity map for publicly visible academic & civic exteriors
FICTIONAL_LANDMARKS: list[tuple[re.Pattern[str], str, str, float, str]] = [
    (re.compile(r"central library cafe", re.I), "Commons Courtyard Cafe", "plaza-cafe", 5.5, "cafe"),
    (re.compile(r"central library", re.I), "H-12 Knowledge Commons", "glass-pavilion", 14.5, "library"),
    (re.compile(r"seecs ug", re.I), "Computing & Circuits Hall (West)", "brick-academic", 15.0, "engineering"),
    (re.compile(r"seecs pg", re.I), "Computing & Circuits Hall (North)", "brick-academic", 14.0, "engineering"),
    (re.compile(r"seecs faculty", re.I), "Systems Research Wing", "concrete-modern", 13.5, "engineering"),
    (re.compile(r"sada", re.I), "Design & Architecture Atelier", "atelier-cantilever", 13.0, "arts"),
    (re.compile(r"concordia.?1", re.I), "Concordia Commons East", "plaza-cafe", 9.0, "hub"),
    (re.compile(r"concordia.?2|c2", re.I), "Concordia Pavilion West", "plaza-cafe", 8.5, "hub"),
    (re.compile(r"main office", re.I), "Sector H-12 Civic Hall", "civic-colonnade", 17.0, "admin"),
    (re.compile(r"auditorium", re.I), "Margalla Grand Auditorium", "auditorium", 16.0, "auditorium"),
    (re.compile(r"s3h", re.I), "Humanities & Policy Hall", "concrete-modern", 14.0, "academic"),
    (re.compile(r"rimms", re.I), "Microsystems Innovation Lab", "glass-pavilion", 12.5, "research"),
    (re.compile(r"asab", re.I), "Biosciences Pavilion", "concrete-modern", 13.0, "research"),
    (re.compile(r"nice", re.I), "Civil & Geo-Engineering Hall", "brick-academic", 14.0, "engineering"),
    (re.compile(r"iaec", re.I), "Applied Sciences Annex", "concrete-modern", 12.0, "academic"),
    (re.compile(r"chemical|scme", re.I), "Materials & Process Engineering", "brick-academic", 14.5, "engineering"),
    (re.compile(r"nbs|business", re.I), "Venture & Management School", "glass-pavilion", 14.5, "academic"),
    (re.compile(r"smme", re.I), "Robotics & Mechanics Hall", "brick-academic", 14.0, "engineering"),
    (re.compile(r"igis", re.I), "Earth Observation Institute", "concrete-modern", 12.0, "research"),
    (re.compile(r"gym|sport", re.I), "Campus Athletics Pavilion", "concrete-modern", 10.5, "sports"),
    (re.compile(r"masjid|mosque", re.I), "Tranquility Courtyard Pavilion", "courtyard-stone", 11.5, "civic"),
]


def is_private_or_sensitive(tags: dict[str, str]) -> bool:
    if "barrier" in tags or "security" in tags or "surveillance" in tags or "military" in tags:
        return True
    if tags.get("access") in {"private", "no"}:
        return True
    if tags.get("building") in BLOCKED_BUILDING_TYPES:
        return True
    if tags.get("landuse") == "residential":
        return True
    name = tags.get("name", "")
    for pat in BLOCKED_NAME_PATTERNS:
        if pat.search(name):
            return True
    return False


def polygon_signed_area(pts: list[tuple[float, float]]) -> float:
    area = 0.0
    n = len(pts)
    for i in range(n):
        x1, z1 = pts[i]
        x2, z2 = pts[(i + 1) % n]
        area += x1 * z2 - x2 * z1
    return 0.5 * area


def clean_polyline(pts: list[tuple[float, float]], min_step: float = 0.8) -> list[tuple[float, float]]:
    if not pts:
        return []
    out = [pts[0]]
    for p in pts[1:]:
        dx = p[0] - out[-1][0]
        dz = p[1] - out[-1][1]
        if dx * dx + dz * dz >= min_step * min_step:
            out.append(p)
    return out


def simplify_rdp(pts: list[tuple[float, float]], eps: float) -> list[tuple[float, float]]:
    if len(pts) <= 2:
        return pts
    ax, az = pts[0]
    bx, bz = pts[-1]
    abx, abz = bx - ax, bz - az
    ab_len_sq = abx * abx + abz * abz
    max_dist = -1.0
    max_idx = 0
    for i in range(1, len(pts) - 1):
        px, pz = pts[i]
        if ab_len_sq <= 1e-9:
            dist = math.hypot(px - ax, pz - az)
        else:
            t = max(0.0, min(1.0, ((px - ax) * abx + (pz - az) * abz) / ab_len_sq))
            cx, cz = ax + t * abx, az + t * abz
            dist = math.hypot(px - cx, pz - cz)
        if dist > max_dist:
            max_dist = dist
            max_idx = i
    if max_dist > eps:
        left = simplify_rdp(pts[: max_idx + 1], eps)
        right = simplify_rdp(pts[max_idx:], eps)
        return left[:-1] + right
    return [pts[0], pts[-1]]


def polygon_centroid(pts: list[tuple[float, float]]) -> tuple[float, float]:
    n = len(pts)
    if n == 0:
        return 0.0, 0.0
    return (
        round(sum(p[0] for p in pts) / n, 3),
        round(sum(p[1] for p in pts) / n, 3),
    )


def polygon_bbox(pts: list[tuple[float, float]]) -> dict[str, float]:
    xs = [p[0] for p in pts]
    zs = [p[1] for p in pts]
    return {
        "minX": round(min(xs), 3),
        "maxX": round(max(xs), 3),
        "minZ": round(min(zs), 3),
        "maxZ": round(max(zs), 3),
    }


def deterministic_seed_val(key: str) -> float:
    digest = hashlib.sha256(key.encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") / 0xFFFFFFFF


def classify_building(way_id: str, tags: dict[str, str], area_m2: float) -> tuple[str, str, float, str, str]:
    osm_name = tags.get("name", "")
    for pat, label, style, height, district_role in FICTIONAL_LANDMARKS:
        if pat.search(osm_name):
            return label, style, height, district_role, "licensed_map_feature"

    # Unnamed public campus structure: infer plausible style and height deterministically
    r = deterministic_seed_val(f"bld:{way_id}")
    if tags.get("building") in {"university", "school"} or area_m2 > 900:
        styles = ["concrete-modern", "brick-academic", "glass-pavilion"]
        style = styles[int(r * len(styles)) % len(styles)]
        height = round(10.5 + (r * 5.0), 1)
        return f"Academic Wing {way_id[-3:]}", style, height, "academic", "inferred_geometry"
    if area_m2 > 300:
        return f"Campus Pavilion {way_id[-3:]}", "concrete-modern", round(7.5 + r * 3.5, 1), "pavilion", "inferred_geometry"
    return f"Student Kiosk {way_id[-3:]}", "plaza-cafe", round(4.5 + r * 2.0, 1), "kiosk", "inferred_geometry"


def tile_id_for(x: float, z: float) -> str:
    tx = math.floor(x / TILE_SIZE_M)
    tz = math.floor(z / TILE_SIZE_M)
    return f"tile_{tx}_{tz}"


def point_in_bbox(x: float, z: float, bbox: dict[str, float], pad: float = 0.0) -> bool:
    return (
        bbox["minX"] - pad <= x <= bbox["maxX"] + pad
        and bbox["minZ"] - pad <= z <= bbox["maxZ"] + pad
    )


def dist_point_to_segment(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> float:
    abx, abz = bx - ax, bz - az
    ab_len_sq = abx * abx + abz * abz
    if ab_len_sq <= 1e-9:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * abx + (pz - az) * abz) / ab_len_sq))
    return math.hypot(px - (ax + t * abx), pz - (az + t * abz))


def build_world_from_osm(osm_path: Path) -> dict:
    raw_bytes = osm_path.read_bytes()
    osm_sha256 = hashlib.sha256(raw_bytes).hexdigest()

    root = ET.fromstring(raw_bytes)
    nodes: dict[str, tuple[float, float]] = {}
    for el in root:
        if el.tag == "node":
            lat = float(el.attrib["lat"])
            lon = float(el.attrib["lon"])
            nodes[el.attrib["id"]] = wgs84_to_local(lat, lon)

    roads: list[dict] = []
    footways: list[dict] = []
    buildings: list[dict] = []
    green_zones: list[dict] = []
    sports_pitches: list[dict] = []
    water_bodies: list[dict] = []
    filtered_private_count = 0

    for el in root:
        if el.tag != "way":
            continue
        way_id = el.attrib["id"]
        nd_refs = [c.attrib["ref"] for c in el if c.tag == "nd"]
        tags = {c.attrib["k"]: c.attrib["v"] for c in el if c.tag == "tag"}

        if is_private_or_sensitive(tags):
            filtered_private_count += 1
            continue

        pts = [nodes[r] for r in nd_refs if r in nodes]
        if len(pts) < 2:
            continue

        # Clip to playable district extent
        cx, cz = polygon_centroid(pts)
        if abs(cx) > WORLD_HALF_EXTENT_M or abs(cz) > WORLD_HALF_EXTENT_M:
            continue

        # 1. Roads & Footways
        hw = tags.get("highway")
        if hw in {"unclassified", "tertiary", "secondary", "service", "residential", "track"}:
            cleaned = simplify_rdp(clean_polyline(pts, 1.5), 0.75)
            if len(cleaned) >= 2:
                width = 8.4 if hw in {"unclassified", "tertiary", "secondary"} else 6.2
                name = tags.get("name", "")
                if any(p.search(name) for p in BLOCKED_NAME_PATTERNS):
                    name = "Campus Service Drive"
                elif not name:
                    name = "Campus Avenue" if width > 7.5 else "Campus Connector"
                roads.append(
                    {
                        "id": f"road_{way_id}",
                        "name": name,
                        "highway": hw,
                        "width": width,
                        "points": [[p[0], p[1]] for p in cleaned],
                        "bbox": polygon_bbox(cleaned),
                        "confidence": "licensed_map_feature",
                    }
                )
            continue

        if hw in {"footway", "path", "pedestrian", "cycleway"}:
            cleaned = simplify_rdp(clean_polyline(pts, 1.2), 0.6)
            if len(cleaned) >= 2:
                footways.append(
                    {
                        "id": f"walk_{way_id}",
                        "width": 2.6,
                        "points": [[p[0], p[1]] for p in cleaned],
                        "bbox": polygon_bbox(cleaned),
                        "confidence": "licensed_map_feature",
                    }
                )
            continue

        is_closed = len(nd_refs) >= 4 and nd_refs[0] == nd_refs[-1]
        if not is_closed:
            continue

        ring = clean_polyline(pts[:-1], 0.9)
        if len(ring) < 3:
            continue
        area = polygon_signed_area(ring)
        if abs(area) < 16.0:
            continue
        # Ensure consistent counter-clockwise winding in (x, z)
        if area < 0:
            ring = list(reversed(ring))
            area = -area

        # Simplify high-vertex OSM outlines slightly for crisp architectural extrusion
        if len(ring) > 12:
            ring = simplify_rdp(ring + [ring[0]], 0.85)[:-1]
            if len(ring) < 3:
                continue

        # 2. Public exterior buildings
        if "building" in tags:
            if area < 35.0:
                continue
            label, style, height, role, confidence = classify_building(way_id, tags, area)
            floors = max(1, round(height / 3.6))
            buildings.append(
                {
                    "id": f"bld_{way_id}",
                    "name": label,
                    "style": style,
                    "role": role,
                    "height": height,
                    "floors": floors,
                    "areaM2": round(area, 1),
                    "centroid": [polygon_centroid(ring)[0], polygon_centroid(ring)[1]],
                    "footprint": [[p[0], p[1]] for p in ring],
                    "bbox": polygon_bbox(ring),
                    "confidence": confidence,
                }
            )
            continue

        # 3. Water bodies
        if tags.get("natural") == "water" or tags.get("waterway") == "pond":
            water_bodies.append(
                {
                    "id": f"water_{way_id}",
                    "name": "Campus Reflection Pond",
                    "centroid": list(polygon_centroid(ring)),
                    "polygon": [[p[0], p[1]] for p in ring],
                    "bbox": polygon_bbox(ring),
                    "confidence": "licensed_map_feature",
                }
            )
            continue

        # 4. Sports pitches
        if tags.get("leisure") == "pitch":
            sport = tags.get("sport", "multipurpose")
            sports_pitches.append(
                {
                    "id": f"pitch_{way_id}",
                    "sport": sport,
                    "centroid": list(polygon_centroid(ring)),
                    "polygon": [[p[0], p[1]] for p in ring],
                    "bbox": polygon_bbox(ring),
                    "confidence": "licensed_map_feature",
                }
            )
            continue

        # 5. Parks, lawns, forests, meadows
        if (
            tags.get("leisure") in {"park", "garden", "playground"}
            or tags.get("natural") in {"grassland", "wood", "scrub"}
            or tags.get("landuse") in {"grass", "forest", "meadow", "orchard"}
        ):
            kind = tags.get("natural") or tags.get("landuse") or tags.get("leisure") or "park"
            green_zones.append(
                {
                    "id": f"green_{way_id}",
                    "kind": kind,
                    "centroid": list(polygon_centroid(ring)),
                    "polygon": [[p[0], p[1]] for p in ring],
                    "bbox": polygon_bbox(ring),
                    "confidence": "licensed_map_feature",
                }
            )

    # Sort deterministically by ID
    roads.sort(key=lambda r: r["id"])
    footways.sort(key=lambda w: w["id"])
    buildings.sort(key=lambda b: b["id"])
    green_zones.sort(key=lambda g: g["id"])
    sports_pitches.sort(key=lambda p: p["id"])
    water_bodies.sort(key=lambda w: w["id"])

    # Pick key recognizable landmarks for gameplay spawn, quests, and minimap markers
    landmarks: list[dict] = []
    seen_roles: set[str] = set()
    preferred_names = [
        "Sector H-12 Civic Hall",
        "H-12 Knowledge Commons",
        "Computing & Circuits Hall (West)",
        "Concordia Commons East",
        "Concordia Pavilion West",
        "Design & Architecture Atelier",
        "Margalla Grand Auditorium",
        "Humanities & Policy Hall",
        "Materials & Process Engineering",
        "Campus Athletics Pavilion",
    ]
    by_name = {b["name"]: b for b in buildings}
    for pname in preferred_names:
        b = by_name.get(pname)
        if b:
            landmarks.append(
                {
                    "id": f"lm_{b['id']}",
                    "buildingId": b["id"],
                    "name": b["name"],
                    "role": b["role"],
                    "position": [b["centroid"][0], 0.0, b["centroid"][1]],
                    "confidence": b["confidence"],
                }
            )
            seen_roles.add(b["role"])

    # Determine safe player spawn plaza near Knowledge Commons / Civic Hall on a road/plaza clear of buildings
    spawn_x, spawn_z = 0.0, 0.0
    if "H-12 Knowledge Commons" in by_name:
        kc = by_name["H-12 Knowledge Commons"]
        spawn_x = round(kc["bbox"]["maxX"] + 16.0, 2)
        spawn_z = round(kc["centroid"][1], 2)
    elif buildings:
        b0 = buildings[0]
        spawn_x = round(b0["bbox"]["maxX"] + 14.0, 2)
        spawn_z = round(b0["centroid"][1], 2)

    # Ensure spawn point does not overlap any building footprint
    def is_clear_of_buildings(x: float, z: float, margin: float = 5.0) -> bool:
        return all(not point_in_bbox(x, z, b["bbox"], margin) for b in buildings)

    if not is_clear_of_buildings(spawn_x, spawn_z, 5.0):
        for r_ring in range(10, 120, 6):
            found = False
            for deg in range(0, 360, 20):
                tx = round(spawn_x + r_ring * math.cos(math.radians(deg)), 2)
                tz = round(spawn_z + r_ring * math.sin(math.radians(deg)), 2)
                if is_clear_of_buildings(tx, tz, 6.0):
                    spawn_x, spawn_z = tx, tz
                    found = True
                    break
            if found:
                break

    # Generate deterministic vegetation (trees & shrubs) along avenues and green zones,
    # keeping buildings, roads, pitches, and water clear!
    trees: list[dict] = []
    tree_species = ["chir_pine", "eucalyptus", "amaltas", "kachnar", "olive_shade"]

    def near_any_road(x: float, z: float, clearance: float) -> bool:
        for road in roads:
            if not point_in_bbox(x, z, road["bbox"], clearance + road["width"]):
                continue
            pts = road["points"]
            for i in range(len(pts) - 1):
                if (
                    dist_point_to_segment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
                    < road["width"] * 0.5 + clearance
                ):
                    return True
        return False

    def in_any_pitch_or_water(x: float, z: float) -> bool:
        for p in sports_pitches:
            if point_in_bbox(x, z, p["bbox"], 3.0):
                return True
        for w in water_bodies:
            if point_in_bbox(x, z, w["bbox"], 4.0):
                return True
        return False

    # Place avenue shade trees along major campus roads + scattered Potohar urban forest trees
    grid_step = 26.0
    t_idx = 0
    gx = -WORLD_HALF_EXTENT_M + 30.0
    while gx <= WORLD_HALF_EXTENT_M - 30.0:
        gz = -WORLD_HALF_EXTENT_M + 30.0
        while gz <= WORLD_HALF_EXTENT_M - 30.0:
            s1 = deterministic_seed_val(f"tree_x:{gx}:{gz}")
            s2 = deterministic_seed_val(f"tree_z:{gx}:{gz}")
            s3 = deterministic_seed_val(f"tree_k:{gx}:{gz}")
            px = round(gx + (s1 - 0.5) * 18.0, 2)
            pz = round(gz + (s2 - 0.5) * 18.0, 2)
            if (
                s3 > 0.36
                and math.hypot(px - spawn_x, pz - spawn_z) > 12.0
                and is_clear_of_buildings(px, pz, 5.5)
                and not near_any_road(px, pz, 2.8)
                and not in_any_pitch_or_water(px, pz)
            ):
                sp_idx = int(deterministic_seed_val(f"sp:{gx}:{gz}") * len(tree_species)) % len(
                    tree_species
                )
                scale = round(0.82 + deterministic_seed_val(f"sc:{gx}:{gz}") * 0.58, 2)
                rot = round(deterministic_seed_val(f"rot:{gx}:{gz}") * math.tau, 3)
                trees.append(
                    {
                        "id": f"tree_{t_idx:04d}",
                        "species": tree_species[sp_idx],
                        "x": px,
                        "z": pz,
                        "scale": scale,
                        "rotationY": rot,
                    }
                )
                t_idx += 1
            gz += grid_step
        gx += grid_step

    # Build 128 m spatial tile index
    tiles_map: dict[str, dict] = {}

    def ensure_tile(x: float, z: float) -> dict:
        tx = math.floor(x / TILE_SIZE_M)
        tz = math.floor(z / TILE_SIZE_M)
        tid = f"tile_{tx}_{tz}"
        if tid not in tiles_map:
            tiles_map[tid] = {
                "tileId": tid,
                "gridX": tx,
                "gridZ": tz,
                "boundsLocalMeters": {
                    "minX": tx * TILE_SIZE_M,
                    "maxX": (tx + 1) * TILE_SIZE_M,
                    "minZ": tz * TILE_SIZE_M,
                    "maxZ": (tz + 1) * TILE_SIZE_M,
                },
                "buildingIds": [],
                "roadIds": [],
                "treeCount": 0,
            }
        return tiles_map[tid]

    for b in buildings:
        ensure_tile(b["centroid"][0], b["centroid"][1])["buildingIds"].append(b["id"])
    for r in roads:
        mid = r["points"][len(r["points"]) // 2]
        ensure_tile(mid[0], mid[1])["roadIds"].append(r["id"])
    for tr in trees:
        ensure_tile(tr["x"], tr["z"])["treeCount"] += 1

    tiles = sorted(tiles_map.values(), key=lambda t: (t["gridX"], t["gridZ"]))

    world_data = {
        "schemaVersion": "1.0.0",
        "worldVersion": "h12-central-v1",
        "attribution": "© OpenStreetMap contributors (ODbL 1.0)",
        "sourceRef": "SRC-OSM-H12",
        "sourceOsmSha256": osm_sha256,
        "coordinateSystem": {
            "sourceCrs": "EPSG:4326",
            "projectedCrs": "EPSG:32643",
            "originLat": ORIGIN_LAT,
            "originLon": ORIGIN_LON,
            "originEastingM": round(ORIGIN_EASTING, 3),
            "originNorthingM": round(ORIGIN_NORTHING, 3),
            "originElevationM": ORIGIN_ELEVATION_M,
            "axes": "+X East, +Y Up, +Z South (-Z North toward Margalla Hills)",
        },
        "boundsLocalMeters": {
            "minX": -WORLD_HALF_EXTENT_M,
            "maxX": WORLD_HALF_EXTENT_M,
            "minZ": -WORLD_HALF_EXTENT_M,
            "maxZ": WORLD_HALF_EXTENT_M,
        },
        "spawnPoint": [spawn_x, 0.0, spawn_z],
        "stats": {
            "buildings": len(buildings),
            "roads": len(roads),
            "footways": len(footways),
            "greenZones": len(green_zones),
            "sportsPitches": len(sports_pitches),
            "waterBodies": len(water_bodies),
            "trees": len(trees),
            "tiles": len(tiles),
            "filteredPrivateWays": filtered_private_count,
        },
        "landmarks": landmarks,
        "buildings": buildings,
        "roads": roads,
        "footways": footways,
        "greenZones": green_zones,
        "sportsPitches": sports_pitches,
        "waterBodies": water_bodies,
        "trees": trees,
        "tiles": tiles,
    }

    canonical = json.dumps(world_data, sort_keys=True, separators=(",", ":")).encode("utf-8")
    world_data["contentHash"] = hashlib.sha256(canonical).hexdigest()
    return world_data


def main() -> int:
    repo_root = Path(__file__).resolve().parents[2]
    osm_path = repo_root / "tools" / "gis" / "raw" / "osm_h12_central.xml"
    if not osm_path.exists():
        print(f"Missing OSM extract at {osm_path}. Run tools/gis/fetch_osm.py first.", file=sys.stderr)
        return 1

    world = build_world_from_osm(osm_path)
    out_dir = repo_root / "packages" / "content" / "src" / "world"
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / "h12-world.json"
    out_path.write_text(json.dumps(world, indent=2) + "\n", encoding="utf-8")

    manifest_path = repo_root / "assets-manifests" / "world-tiles.json"
    manifest = {
        "schemaVersion": "1.0.0",
        "worldVersion": world["worldVersion"],
        "tileSizeMeters": TILE_SIZE_M,
        "contentHash": world["contentHash"],
        "sourceRef": world["sourceRef"],
        "attribution": world["attribution"],
        "stats": world["stats"],
        "tiles": world["tiles"],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(f"Generated {out_path} ({out_path.stat().st_size / 1024:.1f} KiB)")
    print(f"Stats: {json.dumps(world['stats'])}")
    print(f"Landmarks ({len(world['landmarks'])}): {[l['name'] for l in world['landmarks']]}")
    print(f"Spawn point: {world['spawnPoint']}")
    print(f"Content hash: {world['contentHash']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
