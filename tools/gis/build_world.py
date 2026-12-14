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
        r"\brector\b",
    ]
]

# Verified official public NUST H-12 landmark identity map (M12-T01..T04).
# Tuple fields:
#   (osm_name_regex, official_name, acronym, architectural_style, height_m, district_role, confidence, source_url)
VERIFIED_PUBLIC_LANDMARKS: list[tuple[re.Pattern[str], str, str, str, float, str, str, str]] = [
    (
        re.compile(r"central library cafe", re.I),
        "Central Library Cafe",
        "CLC",
        "plaza-cafe",
        5.5,
        "cafe",
        "verified_public_reference",
        "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    ),
    (
        re.compile(r"central library", re.I),
        "NUST Central Library",
        "CL",
        "glass-pavilion",
        14.5,
        "library",
        "verified_public_reference",
        "https://nust.edu.pk/campus-life/campus-facilities/central-library/",
    ),
    (
        re.compile(r"seecs ug", re.I),
        "SEECS — UG Block",
        "SEECS",
        "brick-academic",
        15.0,
        "engineering",
        "verified_public_reference",
        "https://seecs.nust.edu.pk/",
    ),
    (
        re.compile(r"seecs pg", re.I),
        "SEECS — PG Block",
        "SEECS",
        "brick-academic",
        14.0,
        "engineering",
        "verified_public_reference",
        "https://seecs.nust.edu.pk/",
    ),
    (
        re.compile(r"seecs faculty", re.I),
        "SEECS — Faculty Block",
        "SEECS",
        "concrete-modern",
        13.5,
        "engineering",
        "verified_public_reference",
        "https://seecs.nust.edu.pk/",
    ),
    (
        re.compile(r"\bsns\b|school of natural sciences", re.I),
        "School of Natural Sciences (SNS)",
        "SNS",
        "concrete-modern",
        18.0,
        "academic",
        "verified_public_reference",
        "https://sns.nust.edu.pk/",
    ),
    (
        re.compile(r"\bnice\b", re.I),
        "SCEE — NICE (Civil Engineering)",
        "SCEE",
        "brick-academic",
        14.0,
        "engineering",
        "verified_public_reference",
        "https://scee.nust.edu.pk/",
    ),
    (
        re.compile(r"\biese\b|environmental sciences and engineering", re.I),
        "SCEE — IESE (Environmental Engineering)",
        "IESE",
        "concrete-modern",
        14.0,
        "engineering",
        "verified_public_reference",
        "https://scee.nust.edu.pk/",
    ),
    (
        re.compile(r"\bigis\b|geographical information systems", re.I),
        "Institute of Geographical Information Systems (IGIS)",
        "IGIS",
        "concrete-modern",
        12.0,
        "research",
        "verified_public_reference",
        "https://igis.nust.edu.pk/",
    ),
    (
        re.compile(r"\bnbs\b|nust business school", re.I),
        "NUST Business School (NBS)",
        "NBS",
        "glass-pavilion",
        14.5,
        "academic",
        "verified_public_reference",
        "https://nbs.nust.edu.pk/",
    ),
    (
        re.compile(r"\bsmme\b|mechanical and manufacturing", re.I),
        "School of Mechanical and Manufacturing Engineering (SMME)",
        "SMME",
        "brick-academic",
        14.5,
        "engineering",
        "verified_public_reference",
        "https://smme.nust.edu.pk/",
    ),
    (
        re.compile(r"scme canteen", re.I),
        "SCME Canteen",
        "SCME",
        "plaza-cafe",
        6.0,
        "cafe",
        "licensed_map_feature",
        "https://scme.nust.edu.pk/",
    ),
    (
        re.compile(r"chemical|\bscme\b", re.I),
        "School of Chemical and Materials Engineering (SCME)",
        "SCME",
        "brick-academic",
        14.5,
        "engineering",
        "verified_public_reference",
        "https://scme.nust.edu.pk/",
    ),
    (
        re.compile(r"\bsada\b", re.I),
        "School of Art, Design and Architecture (SADA)",
        "SADA",
        "atelier-cantilever",
        13.5,
        "arts",
        "verified_public_reference",
        "https://sada.nust.edu.pk/",
    ),
    (
        re.compile(r"\bs3h\b", re.I),
        "School of Social Sciences and Humanities (S3H)",
        "S3H",
        "concrete-modern",
        14.0,
        "academic",
        "verified_public_reference",
        "https://s3h.nust.edu.pk/",
    ),
    (
        re.compile(r"asab greenhouse", re.I),
        "ASAB Research Greenhouse",
        "ASAB",
        "glass-pavilion",
        5.5,
        "research",
        "licensed_map_feature",
        "https://asab.nust.edu.pk/",
    ),
    (
        re.compile(r"\basab\b|applied biosciences", re.I),
        "Atta-ur-Rahman School of Applied Biosciences (ASAB)",
        "ASAB",
        "concrete-modern",
        13.5,
        "research",
        "verified_public_reference",
        "https://asab.nust.edu.pk/",
    ),
    (
        re.compile(r"\bnshs\b|school of health sciences", re.I),
        "NUST School of Health Sciences (NSHS)",
        "NSHS",
        "glass-pavilion",
        15.0,
        "health",
        "verified_public_reference",
        "https://nshs.nust.edu.pk/",
    ),
    (
        re.compile(r"concordia.?1", re.I),
        "Concordia 1",
        "C1",
        "plaza-cafe",
        9.0,
        "hub",
        "verified_public_reference",
        "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    ),
    (
        re.compile(r"concordia.?2|\bc2\b", re.I),
        "Concordia 2",
        "C2",
        "plaza-cafe",
        8.5,
        "hub",
        "verified_public_reference",
        "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    ),
    (
        re.compile(r"south edge|c-?3", re.I),
        "Concordia 3 (South Edge Cafe)",
        "C3",
        "plaza-cafe",
        7.5,
        "hub",
        "licensed_map_feature",
        "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    ),
    (
        re.compile(r"main office", re.I),
        "NUST Main Office",
        "NMO",
        "civic-colonnade",
        17.0,
        "admin",
        "verified_public_reference",
        "https://nust.edu.pk/about-us/",
    ),
    (
        re.compile(r"auditorium", re.I),
        "Jinnah Auditorium",
        "JA",
        "auditorium",
        16.0,
        "auditorium",
        "verified_public_reference",
        "https://nust.edu.pk/about-us/campuses/islamabad-campus/",
    ),
    (
        re.compile(r"old gym|gym|sport", re.I),
        "Sports Complex",
        "SPX",
        "concrete-modern",
        10.5,
        "sports",
        "verified_public_reference",
        "https://nust.edu.pk/campus-life/sports/",
    ),
    (
        re.compile(r"swimming pool area", re.I),
        "Sports Complex — Aquatics Annex",
        "SPX",
        "concrete-modern",
        8.5,
        "sports",
        "licensed_map_feature",
        "https://nust.edu.pk/campus-life/sports/",
    ),
    (
        re.compile(r"swimming pool", re.I),
        "Sports Complex — Swimming Pool",
        "SPX",
        "glass-pavilion",
        9.5,
        "sports",
        "verified_public_reference",
        "https://nust.edu.pk/campus-life/sports/",
    ),
    (
        re.compile(r"\brimms\b", re.I),
        "RIMMS",
        "RIMMS",
        "glass-pavilion",
        12.5,
        "research",
        "verified_public_reference",
        "https://rimms.nust.edu.pk/",
    ),
    (
        re.compile(r"\biaec\b", re.I),
        "IAEC Academic Block",
        "IAEC",
        "concrete-modern",
        12.0,
        "academic",
        "licensed_map_feature",
        "https://nust.edu.pk/",
    ),
    (
        re.compile(r"law school", re.I),
        "NUST Law School (NLS)",
        "NLS",
        "concrete-modern",
        13.5,
        "academic",
        "verified_public_reference",
        "https://nls.nust.edu.pk/",
    ),
    (
        re.compile(r"\bcips\b", re.I),
        "CIPS Academic Wing",
        "CIPS",
        "concrete-modern",
        13.0,
        "academic",
        "verified_public_reference",
        "https://cips.nust.edu.pk/",
    ),
    (
        re.compile(r"masjid|mosque", re.I),
        "Campus Masjid",
        "MASJID",
        "courtyard-stone",
        11.5,
        "civic",
        "licensed_map_feature",
        "https://nust.edu.pk/campus-life/",
    ),
]


def is_private_or_sensitive(tags: dict[str, str]) -> bool:
    if "barrier" in tags or "security" in tags or "surveillance" in tags or "military" in tags:
        return True
    if tags.get("access") in {"private", "no"}:
        return True
    if tags.get("tourism") == "hostel":
        return True
    if tags.get("building") in BLOCKED_BUILDING_TYPES:
        return True
    if tags.get("landuse") == "residential":
        return True
    for field in ("name", "official_name", "loc_name"):
        val = tags.get(field, "")
        if not val:
            continue
        for pat in BLOCKED_NAME_PATTERNS:
            if pat.search(val):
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


def classify_building(
    way_id: str, tags: dict[str, str], area_m2: float
) -> tuple[str, str | None, str, float, str, str, str | None]:
    osm_name = tags.get("name", "")
    for pat, label, acronym, style, height, district_role, confidence, source_url in VERIFIED_PUBLIC_LANDMARKS:
        if pat.search(osm_name):
            return label, acronym, style, height, district_role, confidence, source_url

    # Unnamed public campus structure: infer plausible style and height deterministically
    r = deterministic_seed_val(f"bld:{way_id}")
    if tags.get("building") in {"university", "school"} or area_m2 > 900:
        styles = ["concrete-modern", "brick-academic", "glass-pavilion"]
        style = styles[int(r * len(styles)) % len(styles)]
        height = round(10.5 + (r * 5.0), 1)
        return f"Academic Wing {way_id[-3:]}", None, style, height, "academic", "inferred_geometry", None
    if area_m2 > 300:
        return (
            f"Campus Pavilion {way_id[-3:]}",
            None,
            "concrete-modern",
            round(7.5 + r * 3.5, 1),
            "pavilion",
            "inferred_geometry",
            None,
        )
    return (
        f"Student Kiosk {way_id[-3:]}",
        None,
        "plaza-cafe",
        round(4.5 + r * 2.0, 1),
        "kiosk",
        "inferred_geometry",
        None,
    )


def simplify_ring_max_vertices(
    ring: list[tuple[float, float]], max_vertices: int = 22
) -> list[tuple[float, float]]:
    eps = 0.85
    cur = ring
    while len(cur) > max_vertices and eps < 10.0:
        cand = simplify_rdp(ring + [ring[0]], eps)[:-1]
        if len(cand) >= 3:
            cur = cand
        eps += 0.4
    return cur


def make_rect_footprint(cx: float, cz: float, width_m: float, depth_m: float) -> list[tuple[float, float]]:
    """Return a clean counter-clockwise rectangular footprint centered at (cx, cz)."""
    hw = width_m * 0.5
    hd = depth_m * 0.5
    pts = [
        (round(cx - hw, 3), round(cz - hd, 3)),
        (round(cx + hw, 3), round(cz - hd, 3)),
        (round(cx + hw, 3), round(cz + hd, 3)),
        (round(cx - hw, 3), round(cz + hd, 3)),
    ]
    if polygon_signed_area(pts) < 0:
        pts.reverse()
    return pts


def make_building_entry(
    bld_id: str,
    ring: list[tuple[float, float]],
    label: str,
    acronym: str | None,
    style: str,
    height: float,
    role: str,
    confidence: str,
    authoring_status: str,
    source_url: str | None = None,
) -> dict:
    area = abs(polygon_signed_area(ring))
    floors = max(1, round(height / 3.6))
    entry: dict = {
        "id": bld_id,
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
        "authoringStatus": authoring_status,
    }
    if acronym:
        entry["acronym"] = acronym
    if source_url:
        entry["sourceUrl"] = source_url
    return entry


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
    ways_by_id: dict[str, tuple[list[str], dict[str, str]]] = {}
    emitted_building_way_ids: set[str] = set()

    for el in root:
        if el.tag != "way":
            continue
        way_id = el.attrib["id"]
        nd_refs = [c.attrib["ref"] for c in el if c.tag == "nd"]
        tags = {c.attrib["k"]: c.attrib["v"] for c in el if c.tag == "tag"}
        ways_by_id[way_id] = (nd_refs, tags)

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
        # Note: OSM way 1359812880 ("SNS New Building") carries building:levels=5 but is mistagged leisure=pitch.
        is_sns_building = way_id == "1359812880" or (
            "building:levels" in tags
            and bool(re.search(r"\bsns\b|school of natural sciences", tags.get("name", ""), re.I))
        )
        if "building" in tags or is_sns_building:
            if area < 35.0:
                continue
            label, acronym, style, height, role, confidence, source_url = classify_building(way_id, tags, area)
            buildings.append(
                make_building_entry(
                    bld_id=f"bld_{way_id}",
                    ring=ring,
                    label=label,
                    acronym=acronym,
                    style=style,
                    height=height,
                    role=role,
                    confidence=confidence,
                    authoring_status="osm_inspired_footprint",
                    source_url=source_url,
                )
            )
            emitted_building_way_ids.add(way_id)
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

    # 6. Public academic building multipolygon relations (e.g., NBS relation 16441514, IESE/SCEE relation 16441515)
    for el in root:
        if el.tag != "relation":
            continue
        rel_id = el.attrib["id"]
        tags = {c.attrib["k"]: c.attrib["v"] for c in el if c.tag == "tag"}
        if tags.get("type") != "multipolygon" or "building" not in tags:
            continue
        if is_private_or_sensitive(tags):
            filtered_private_count += 1
            continue
        # Only ingest explicitly named public academic/institutional multipolygons (never unnamed residential blocks)
        if not tags.get("name"):
            continue
        outer_way_ref: str | None = None
        for member in el:
            if member.tag == "member" and member.attrib.get("type") == "way" and member.attrib.get("role") == "outer":
                outer_way_ref = member.attrib.get("ref")
                break
        if not outer_way_ref or outer_way_ref in emitted_building_way_ids or outer_way_ref not in ways_by_id:
            continue
        outer_nds, outer_tags = ways_by_id[outer_way_ref]
        if is_private_or_sensitive(outer_tags):
            filtered_private_count += 1
            continue
        if len(outer_nds) < 4 or outer_nds[0] != outer_nds[-1]:
            continue
        outer_pts = [nodes[r] for r in outer_nds[:-1] if r in nodes]
        ring = clean_polyline(outer_pts, 0.9)
        if len(ring) < 3:
            continue
        area = polygon_signed_area(ring)
        if abs(area) < 35.0:
            continue
        if area < 0:
            ring = list(reversed(ring))
            area = -area
        ring = simplify_ring_max_vertices(ring, max_vertices=22)
        cx, cz = polygon_centroid(ring)
        if abs(cx) > WORLD_HALF_EXTENT_M or abs(cz) > WORLD_HALF_EXTENT_M:
            continue
        label, acronym, style, height, role, confidence, source_url = classify_building(f"rel_{rel_id}", tags, area)
        buildings.append(
            make_building_entry(
                bld_id=f"bld_rel_{rel_id}",
                ring=ring,
                label=label,
                acronym=acronym,
                style=style,
                height=height,
                role=role,
                confidence=confidence,
                authoring_status="osm_inspired_footprint",
                source_url=source_url,
            )
        )
        emitted_building_way_ids.add(outer_way_ref)

    # 7. Authored campus-inspired public landmark placements when absent from the central [-520..520] OSM extract
    existing_acronyms = {b.get("acronym") for b in buildings}
    if "SMME" not in existing_acronyms:
        smme_ring = make_rect_footprint(325.0, -330.0, 44.0, 32.0)
        buildings.append(
            make_building_entry(
                bld_id="bld_authored_smme",
                ring=smme_ring,
                label="School of Mechanical and Manufacturing Engineering (SMME)",
                acronym="SMME",
                style="brick-academic",
                height=14.5,
                role="engineering",
                confidence="verified_public_reference",
                authoring_status="authored_game_placement",
                source_url="https://smme.nust.edu.pk/",
            )
        )
    if "NMC" not in existing_acronyms:
        med_ring = make_rect_footprint(245.0, 405.0, 36.0, 28.0)
        buildings.append(
            make_building_entry(
                bld_id="bld_authored_medical_centre",
                ring=med_ring,
                label="NUST Medical Centre",
                acronym="NMC",
                style="concrete-modern",
                height=9.5,
                role="health",
                confidence="verified_public_reference",
                authoring_status="authored_game_placement",
                source_url="https://nust.edu.pk/campus-life/campus-facilities/medical-centre/",
            )
        )

    # Sort deterministically by ID
    roads.sort(key=lambda r: r["id"])
    footways.sort(key=lambda w: w["id"])
    buildings.sort(key=lambda b: b["id"])
    green_zones.sort(key=lambda g: g["id"])
    sports_pitches.sort(key=lambda p: p["id"])
    water_bodies.sort(key=lambda w: w["id"])

    # Emit verified official public NUST H-12 landmarks for gameplay, map markers, and discovery
    landmarks: list[dict] = []
    verified_landmark_specs: list[tuple[str, str, str, str]] = [
        ("bld_209141896", "NUST Main Office", "Main Office", "NMO"),
        ("bld_1056118368", "NUST Central Library", "Central Library", "CL"),
        ("bld_209836876", "Jinnah Auditorium", "Jinnah Auditorium", "JA"),
        ("bld_661630148", "SEECS — School of Electrical Engineering and Computer Science", "SEECS", "SEECS"),
        ("bld_1359812880", "SNS — School of Natural Sciences", "SNS", "SNS"),
        ("bld_209189592", "SCEE — School of Civil and Environmental Engineering (NICE)", "SCEE (NICE)", "SCEE"),
        ("bld_rel_16441515", "SCEE — IESE (Environmental Sciences & Engineering)", "IESE", "IESE"),
        ("bld_1253900709", "IGIS — Institute of Geographical Information Systems", "IGIS", "IGIS"),
        ("bld_rel_16441514", "NBS — NUST Business School", "NBS", "NBS"),
        ("bld_authored_smme", "SMME — School of Mechanical and Manufacturing Engineering", "SMME", "SMME"),
        ("bld_1035942966", "SCME — School of Chemical and Materials Engineering", "SCME", "SCME"),
        ("bld_738027653", "SADA — School of Art, Design and Architecture", "SADA", "SADA"),
        ("bld_536942055", "S3H — School of Social Sciences and Humanities", "S3H", "S3H"),
        ("bld_208827279", "ASAB — Atta-ur-Rahman School of Applied Biosciences", "ASAB", "ASAB"),
        ("bld_1150520234", "NSHS — NUST School of Health Sciences", "NSHS", "NSHS"),
        ("bld_208966900", "Concordia 1", "Concordia 1", "C1"),
        ("bld_209650351", "Concordia 2", "Concordia 2", "C2"),
        ("bld_670473305", "Central Library Cafe", "Library Cafe", "CLC"),
        ("bld_209832837", "Sports Complex", "Sports Complex", "SPX"),
        ("bld_authored_medical_centre", "NUST Medical Centre", "Medical Centre", "NMC"),
    ]
    by_id = {b["id"]: b for b in buildings}
    by_name = {b["name"]: b for b in buildings}
    for bld_id, display_name, short_name, acronym in verified_landmark_specs:
        b = by_id.get(bld_id)
        if b:
            lm_entry: dict = {
                "id": f"lm_{b['id']}",
                "buildingId": b["id"],
                "name": display_name,
                "shortName": short_name,
                "acronym": acronym,
                "role": b["role"],
                "position": [b["centroid"][0], 0.0, b["centroid"][1]],
                "confidence": b["confidence"],
                "authoringStatus": b["authoringStatus"],
            }
            if b.get("sourceUrl"):
                lm_entry["sourceUrl"] = b["sourceUrl"]
            landmarks.append(lm_entry)

    # Determine safe player spawn plaza near NUST Central Library / Main Office on a road/plaza clear of buildings
    spawn_x, spawn_z = 0.0, 0.0
    if "NUST Central Library" in by_name:
        kc = by_name["NUST Central Library"]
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

    if "--no-manifest" not in sys.argv[1:]:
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
