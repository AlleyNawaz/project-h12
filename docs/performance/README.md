# Performance Instrumentation Contract
- Real-time rolling ring buffer measuring frame time (`p50`, `p95`, `p99`), physics step ms, draw calls, triangle count, active tile count, and JS heap (when `performance.memory` is exposed).
- Quality tiers (`Low`, `Medium`, `High`, `Ultra`, `Cinematic`, `Custom`) adjust render scale, shadow resolution, view distance, vegetation instance density, and crowd density without affecting simulation fairness.
