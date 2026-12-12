import type { RenderBackendName } from "../renderer/RendererFactory";

export interface PerformanceSnapshot {
  backend: RenderBackendName;
  adapterInfo: string;
  fps: number;
  frameMsP50: number;
  frameMsP95: number;
  frameMsP99: number;
  physicsMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  activeTiles: number;
  jsHeapMb: number | null;
}

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

export class PerformanceMonitor {
  private readonly samples: Float32Array;
  private cursor = 0;
  private filled = 0;
  private lastPhysicsMs = 0;

  constructor(windowSize = 180) {
    this.samples = new Float32Array(windowSize);
  }

  public recordFrame(frameMs: number, physicsMs: number): void {
    this.samples[this.cursor] = frameMs;
    this.cursor = (this.cursor + 1) % this.samples.length;
    if (this.filled < this.samples.length) this.filled += 1;
    this.lastPhysicsMs = physicsMs;
  }

  public getSnapshot(
    backend: RenderBackendName,
    adapterInfo: string,
    renderStats: { drawCalls: number; triangles: number; geometries: number; textures: number },
    activeTiles: number
  ): PerformanceSnapshot {
    const count = this.filled;
    let p50 = 16.7;
    let p95 = 16.7;
    let p99 = 16.7;

    if (count > 0) {
      const sorted = Array.from(this.samples.subarray(0, count)).sort((a, b) => a - b);
      p50 = sorted[Math.floor(count * 0.5)] ?? 16.7;
      p95 = sorted[Math.min(count - 1, Math.floor(count * 0.95))] ?? p50;
      p99 = sorted[Math.min(count - 1, Math.floor(count * 0.99))] ?? p95;
    }

    const perfMem =
      typeof performance !== "undefined" ? (performance as PerformanceWithMemory).memory : undefined;
    const jsHeapMb = perfMem ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;

    return {
      backend,
      adapterInfo,
      fps: p50 > 0.1 ? Math.round(1000 / p50) : 60,
      frameMsP50: Math.round(p50 * 10) / 10,
      frameMsP95: Math.round(p95 * 10) / 10,
      frameMsP99: Math.round(p99 * 10) / 10,
      physicsMs: Math.round(this.lastPhysicsMs * 100) / 100,
      drawCalls: renderStats.drawCalls,
      triangles: renderStats.triangles,
      geometries: renderStats.geometries,
      textures: renderStats.textures,
      activeTiles,
      jsHeapMb,
    };
  }
}
