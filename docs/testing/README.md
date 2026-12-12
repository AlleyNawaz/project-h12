# Testing Strategy
- Unit & integration tests (Vitest): ECS, fixed clock, coordinate projection, mission FSM, save schema migration/checksum, economy/inventory, vehicle physics math, traffic/NPC navigation.
- Python GIS tests (`unittest`): WGS84 -> UTM 43N round-trip accuracy, privacy tag stripping, deterministic tile hashes.
- End-to-end browser QA (Playwright): Landing page routes, WCAG/keyboard checks, `/play` WebGL/WebGPU render boot, movement verification, vehicle entry, save/load, and console error gate.
