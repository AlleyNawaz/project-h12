#!/usr/bin/env python3
"""Parse the 100-module PROJECT H-12 master specification into docs/requirements-index.json
and .development/REQUIREMENTS_MATRIX.md deterministically."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

DEFAULT_SPEC = Path(
    "/Users/alinawaz/.t3/userdata/attachments/"
    "bd2d44e7-ab21-4b03-8cf9-8519e5ac583d-c8a8283a-94e4-4238-bda9-34262067ddca-md.md"
)

MODULE_MILESTONE_MAP: dict[str, tuple[str, list[str]]] = {
    **{f"M{i:02d}": ("M0", []) for i in [1, 5, 6, 7, 78, 79, 96, 98]},
    **{f"M{i:02d}": ("M1", ["M01"]) for i in [2, 3, 4, 20, 21, 22, 30, 31, 33, 34, 72, 95]},
    **{f"M{i:02d}": ("M2", ["M07", "M20", "M30"]) for i in [8, 9, 10, 11, 13, 14, 15, 17, 18, 19, 24, 25, 26, 27, 28, 29, 59, 97]},
    **{f"M{i:02d}": ("M3", ["M08", "M30", "M31"]) for i in [32, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 65, 66, 67]},
    **{f"M{i:02d}": ("M4", ["M36", "M37", "M42"]) for i in [12, 23, 35, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 60, 61, 62, 63, 64, 68, 69, 70]},
    **{f"M{i:02d}": ("M5", ["M48", "M60", "M68"]) for i in [16, 71, 73, 74, 75, 76, 77, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 99, 100]},
}


def parse_spec(spec_path: Path) -> tuple[list[dict], list[dict]]:
    modules: list[dict] = []
    features: list[dict] = []
    current_module: dict | None = None
    feature_lenses: dict[str, list[str]] = {}
    feature_meta: dict[str, dict] = {}

    with spec_path.open("r", encoding="utf-8") as fh:
        for line_no, raw_line in enumerate(fh, start=1):
            line = raw_line.strip()
            mod_match = re.match(r"^## Module (\d+) — (.+)$", line)
            if mod_match:
                num = int(mod_match.group(1))
                mod_id = f"M{num:02d}"
                milestone, deps = MODULE_MILESTONE_MAP.get(mod_id, ("M5", ["M01"]))
                current_module = {
                    "moduleId": mod_id,
                    "title": mod_match.group(2).strip(),
                    "category": "",
                    "milestone": milestone,
                    "dependencies": deps,
                    "specLine": line_no,
                    "status": "planned",
                    "featureCount": 0,
                }
                modules.append(current_module)
                continue

            if current_module is not None:
                if line.startswith("- Category: "):
                    current_module["category"] = line.removeprefix("- Category: ").rstrip(".")
                elif line.startswith("### M"):
                    feat_match = re.match(r"^### (M\d+)-(F\d+)-([A-Z]+) \| (.+)$", line)
                    if feat_match:
                        m_id, f_id, lens, desc = feat_match.groups()
                        key = f"{m_id}-{f_id}"
                        feature_lenses.setdefault(key, []).append(lens)
                        if key not in feature_meta:
                            parts = [p.strip() for p in desc.split("/")]
                            feature_name = parts[1] if len(parts) >= 2 else desc
                            milestone, deps = MODULE_MILESTONE_MAP.get(m_id, ("M5", ["M01"]))
                            feature_meta[key] = {
                                "moduleId": m_id,
                                "featureId": key,
                                "name": feature_name,
                                "milestone": milestone,
                                "status": "planned",
                                "dependencies": deps,
                                "lenses": [],
                                "implementationPaths": [],
                                "acceptanceEvidence": [],
                                "blockedReason": None,
                            }
                            current_module["featureCount"] += 1

    for key in sorted(feature_meta.keys()):
        entry = feature_meta[key]
        entry["lenses"] = sorted(feature_lenses[key])
        features.append(entry)

    return modules, features


def main() -> int:
    spec_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_SPEC
    if not spec_path.exists():
        print(f"Specification file not found: {spec_path}", file=sys.stderr)
        return 1

    repo_root = Path(__file__).resolve().parents[2]
    modules, features = parse_spec(spec_path)

    index_payload = {
        "schemaVersion": "1.0.0",
        "project": "PROJECT H-12",
        "sourceSpecName": "NUST_H12_100000_Line_Master_Prompt.md",
        "summary": {
            "totalModules": len(modules),
            "totalFeatures": len(features),
            "totalVerificationLenses": sum(len(f["lenses"]) for f in features),
            "statusCounts": {
                "planned": len(features),
                "in-progress": 0,
                "implemented": 0,
                "verified": 0,
                "blocked": 0,
                "deferred": 0,
            },
        },
        "modules": modules,
        "features": features,
    }

    out_json = repo_root / "docs" / "requirements-index.json"
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(index_payload, indent=2) + "\n", encoding="utf-8")

    matrix_lines = [
        "# PROJECT H-12 Requirements Matrix",
        "",
        f"Extracted deterministically from the 100-module master specification (`{len(modules)}` modules, `{len(features)}` features, `{index_payload['summary']['totalVerificationLenses']}` lens cases).",
        "",
        "| Module | Title | Category | Target Milestone | Features | Status |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for mod in modules:
        matrix_lines.append(
            f"| {mod['moduleId']} | {mod['title']} | {mod['category']} | {mod['milestone']} | {mod['featureCount']} | {mod['status']} |"
        )
    matrix_lines.append("")

    out_md = repo_root / ".development" / "REQUIREMENTS_MATRIX.md"
    out_md.parent.mkdir(parents=True, exist_ok=True)
    out_md.write_text("\n".join(matrix_lines), encoding="utf-8")

    print(f"Wrote {out_json} ({len(modules)} modules, {len(features)} features)")
    print(f"Wrote {out_md}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
