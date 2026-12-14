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
        self.assertTrue(is_private_or_sensitive({"building": "residential", "name": "Ayesha Hostel", "tourism": "hostel"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Khadija Hostel"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Rumi II", "tourism": "hostel"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "tourism": "hostel"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Maryam Mess"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Rector House"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Gate 15"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Gate 16"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Security Gate 4"}))
        self.assertTrue(is_private_or_sensitive({"building": "yes", "name": "Central Ac Chiller"}))
        self.assertTrue(is_private_or_sensitive({"barrier": "gate"}))
        self.assertTrue(is_private_or_sensitive({"landuse": "residential"}))
        self.assertFalse(is_private_or_sensitive({"building": "university", "name": "SADA"}))
        self.assertFalse(is_private_or_sensitive({"building": "university", "name": "NUST Main Office"}))
        self.assertFalse(is_private_or_sensitive({"highway": "unclassified", "name": "Indus Loop"}))

    def test_world_generation_deterministic_and_sanitized(self) -> None:
        osm_path = Path(__file__).resolve().parent / "raw" / "osm_h12_central.xml"
        if not osm_path.exists():
            self.skipTest("Raw OSM extract not present locally")
        w1 = build_world_from_osm(osm_path)
        w2 = build_world_from_osm(osm_path)
        self.assertEqual(w1["contentHash"], w2["contentHash"])
        self.assertEqual(w1["worldVersion"], "h12-central-v1")
        self.assertEqual(w1["spawnPoint"], [224.43, 0.0, 311.2])
        self.assertGreater(w1["stats"]["buildings"], 60)
        self.assertGreater(w1["stats"]["roads"], 100)
        self.assertGreater(w1["stats"]["filteredPrivateWays"], 0)

        # Ensure zero sensitive/hostel terms or old fictionalized landmark names leaked
        forbidden_private = (
            "hostel",
            "dorm",
            "mess",
            "security",
            "guard",
            "fatima",
            "zainab",
            "ayesha",
            "khadija",
            "rumi",
            "chiller",
            "rector",
            "apartment",
        )
        forbidden_fictional = (
            "knowledge commons",
            "margalla grand auditorium",
            "computing & circuits",
            "sector h-12 civic hall",
        )
        for b in w1["buildings"]:
            lowered = b["name"].lower()
            for forbidden in forbidden_private + forbidden_fictional:
                self.assertNotIn(forbidden, lowered, f"Forbidden term {forbidden!r} in building {b['id']}")
            self.assertGreaterEqual(len(b["footprint"]), 3)
            self.assertFalse(math.isnan(b["height"]))

        for lm in w1["landmarks"]:
            lowered = lm["name"].lower()
            for forbidden in forbidden_private + forbidden_fictional:
                self.assertNotIn(forbidden, lowered, f"Forbidden term {forbidden!r} in landmark {lm['id']}")

    def test_verified_nust_landmarks_multipolygons_sns_and_authored_placements(self) -> None:
        osm_path = Path(__file__).resolve().parent / "raw" / "osm_h12_central.xml"
        if not osm_path.exists():
            self.skipTest("Raw OSM extract not present locally")
        w = build_world_from_osm(osm_path)
        buildings_by_id = {b["id"]: b for b in w["buildings"]}
        pitches_by_id = {p["id"]: p for p in w["sportsPitches"]}
        landmarks_by_acronym = {lm.get("acronym"): lm for lm in w["landmarks"]}

        # SNS way 1359812880 must be emitted as an academic building and NOT as a sports pitch
        self.assertIn("bld_1359812880", buildings_by_id)
        self.assertNotIn("pitch_1359812880", pitches_by_id)
        self.assertEqual(buildings_by_id["bld_1359812880"]["acronym"], "SNS")

        # NBS (relation 16441514) and SCEE IESE (relation 16441515) multipolygons included; hostels excluded
        self.assertIn("bld_rel_16441514", buildings_by_id)
        self.assertEqual(buildings_by_id["bld_rel_16441514"]["acronym"], "NBS")
        self.assertIn("bld_rel_16441515", buildings_by_id)
        self.assertEqual(buildings_by_id["bld_rel_16441515"]["acronym"], "IESE")
        self.assertNotIn("bld_rel_16442296", buildings_by_id)  # Ayesha Hostel
        self.assertNotIn("bld_rel_16449233", buildings_by_id)  # Fatima II Hostel
        self.assertNotIn("bld_rel_16442297", buildings_by_id)  # Unnamed hostel-zone multipolygon

        # Authored placements carry authored_game_placement & verified_public_reference
        for authored_id, acronym in (
            ("bld_authored_smme", "SMME"),
            ("bld_authored_medical_centre", "NMC"),
        ):
            self.assertIn(authored_id, buildings_by_id)
            bld = buildings_by_id[authored_id]
            self.assertEqual(bld["acronym"], acronym)
            self.assertEqual(bld["authoringStatus"], "authored_game_placement")
            self.assertEqual(bld["confidence"], "verified_public_reference")

        # All core verified official acronyms present in world landmarks
        required_acronyms = {
            "CL",
            "JA",
            "SEECS",
            "SNS",
            "SCEE",
            "IESE",
            "IGIS",
            "NBS",
            "SMME",
            "SCME",
            "SADA",
            "S3H",
            "ASAB",
            "NSHS",
            "C1",
            "C2",
            "CLC",
            "SPX",
            "NMC",
            "NMO",
        }
        self.assertTrue(required_acronyms.issubset(set(landmarks_by_acronym.keys())))


if __name__ == "__main__":
    unittest.main()
