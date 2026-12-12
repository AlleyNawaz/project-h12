# Performance Report

No runtime measurements have been captured yet. All metrics recorded below after M1–M5 will come directly from real browser instrumentation (`p50/p95/p99` frame times, draw calls, triangle counts, JS heap, asset payload bytes) on documented hardware (`Apple M1, 8 GB RAM, macOS 27.2.1`).

## Target Budgets (Provisional)
- Initial `/play` payload: <= 30 MB compressed (target < 5 MB with procedural PBR + JSON world tiles).
- Visible scene medium tier: <= 350 draw calls, <= 1,000,000 triangles.
- Frame time target (High, 1080p): <= 16.7 ms median (~60 FPS), <= 25 ms p95 on Apple M1 Metal.
