# Deployment Architecture
- Static & SSR routes built with `next build` (`apps/web`).
- Game routes load client-only bundles dynamically so SSR never invokes WebGPU/WebGL/WASM APIs.
- Compatible with HTTPS hosting (Vercel, Cloudflare Pages, or Docker Node server) with strict CSP headers and immutable asset caching.
