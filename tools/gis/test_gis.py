"""Unit tests for PROJECT H-12 offline GIS projection and privacy-filtered world builder."""

from __future__ import annotations

import math
import unittest
from pathlib import Path

from build_world import build_world_from_osm, is_private_or_sensitive
from projection import ORIGIN_LAT, ORIGIN_LON, local_to_wgs84, utm43n_to_wgs84, wgs84_to_local, wgs84_to_utm43n


class TestGisPipeline(unittest.TestCase):
    def test_utm43n_round_trip_submillimeter(self) -> None:
        samples = [
            (33.6448, 72.9905),
            (33.6405, 72.9850),
            (33.6495, 72.9960),
            (33.7294, 73.0931),  # Islamabad Margalla foothills
        ]
        for lat, lon in samples:
            e, n = wgs84_to_utm43n(lat, lon)
            lat2, lon2 = utm43n_to_wgs84(e, n)
            self.assertAlmostEqual(lat, lat2, places=7)
            self.assertAlmostEqual(lon, lon2, places=7)

    def test_local_axes_orientation(self) -> None:
        x0, z0 = wgs84_to_local(ORIGIN_LAT, ORIGIN_LON)
        self.assertAlmostEqual(x0, 0.0, places=3)
        self.assertAlmostEqual(z0, 0.0, places=3)

        # Moving East increases +X
        xe, _ = wgs84_to_local(ORIGIN_LAT, ORIGIN_LON + 0.001)
        self.assertGreater(xe, 80.0)
        self.assertLess(xe, 105.0)

        # Moving North decreases Z (so -Z points North toward Margalla Hills)
        _, zn = wgs84_to_local(ORIGIN_LAT + 0.001, ORIGIN_LON)
        self.assertLess(zn, -100.0)
        self.assertGreater(zn, -120.0)

        # Round-trip local -> WGS84
        lat_back, lon_back = local_to_wgs84(xe, zn)
        self.assertAlmostEqual(lat_back, ORIGIN_LAT + 0.001, places=4)
        self.assertAlmostEqual(lon_back, ORIGIN_LON + 0.001, places=4)

    def test_privacy_filter_blocks_sensitive_tags(self) -> None:
        self.assertTrue(is_private_or_sensitive({"building": "apartments", "name": "Fatima III"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Zainab Hostel"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Security Gate 4"}))
        self.assertTrue(is_private_or_sensitive({"barrier": "gate"}))
        self.assertTrue(is_private_or_sensitive({"landuse": "residential"}))
        self.assertFalse(is_private_or_sensitive({"building": "university", "name": "SADA"}))
        self.assertFalse(is_private_or_sensitive({"highway": "unclassified", "name": "Indus Loop"}))

    def test_world_generation_deterministic_and_sanitized(self) -> None:
        osm_path = Path(__file__).resolve().parent / "raw" / "osm_h12_central.xml"
        if not osm_path.exists():
            self.skipTest("Raw OSM extract not present locally")
        w1 = build_world_from_osm(osm_path)
        w2 = build_world_from_osm(osm_path)
        self.assertEqual(w1["contentHash"], w2["contentHash"])
        self.assertGreater(w1["stats"]["buildings"], 15)
        self.assertGreater(w1["stats"]["roads"], 20)
        self.assertGreater(w1["stats"]["filteredPrivateWays"], 0)

        # Ensure zero sensitive/hostel terms leaked into generated building names
        for b in w1["buildings"]:
            lowered = b["name"].lower()
            for forbidden in ("hostel", "dorm", "mess", "security", "guard", "fatima", "zainab", "rumi"):
                self.assertNotIn(forbidden, lowered)
            self.assertGreaterEqual(len(b["footprint"]), 3)
            self.assertFalse(math.isnan(b["height"]))


if __name__ == "__main__":
    unittest.main()
