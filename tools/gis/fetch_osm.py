#!/usr/bin/env python3
"""Reproducible downloader for public OpenStreetMap v0.6 H-12 bounding box extract."""

from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path

BBOX = "72.9850,33.6405,72.9960,33.6495"
OSM_URL = f"https://api.openstreetmap.org/api/0.6/map?bbox={BBOX}"
USER_AGENT = "ProjectH12-GIS-Pipeline/0.1 (https://github.com/AlleyNawaz/project-h12)"


def main() -> int:
    out_path = Path(__file__).resolve().parent / "raw" / "osm_h12_central.xml"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(OSM_URL, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = resp.read()
    out_path.write_bytes(data)
    digest = hashlib.sha256(data).hexdigest()
    print(f"Saved {out_path} ({len(data)} bytes) SHA-256: {digest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
