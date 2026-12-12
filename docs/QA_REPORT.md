# PROJECT H-12 QA Report

All entries in this report are backed by actual executed commands and measured results. No unexecuted checks are marked passed.

## M0 Baseline Environment Audit (2026-12-13)
- **OS / CPU / GPU:** macOS 27.2.1 (26B131), Apple M1, 8 GB RAM, Metal 4, 2560x1600 Retina.
- **Node / pnpm / Python:** Node v26.13.1, pnpm 12.18.0, Python 3.15.2.
- **Browsers Available:** Brave Browser (`/Applications/Brave Browser.app`), Safari.
- **Requirements Extraction:** `python3 tools/spec/extract_requirements.py` -> exit code `0`, generated `docs/requirements-index.json` (100 modules, 1,000 features, 8,000 lenses).
- **OSM Extract Checksum:** `tools/gis/raw/osm_h12_central.xml` (1.1 MB, HTTP 200), SHA-256 `b4fb4f341cade99b1b34b38067ad347cd46a8e61a2b39dacf6e039cdd606e508`.

*Automated test suite, production build, and Playwright browser QA evidence will be appended here at each verified milestone.*
