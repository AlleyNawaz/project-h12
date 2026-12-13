import type { RenderBackendName } from "../renderer/RendererFactory";

export const DEFAULT_LIVE_WINDOW_SIZE = 180;
export const DEFAULT_SESSION_WINDOW_SIZE = 18_000;
export const DEFAULT_WARMUP_FRAMES = 120;
export const DEFAULT_RESOURCE_HISTORY_SIZE = 600;
export const MEDIUM_TARGET_P95_MS = 33.3;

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

export interface RenderResourceStats {
  geometries: number;
  textures: number;
  drawCalls: number;
  triangles: number;
}

export interface ResourceSnapshot extends RenderResourceStats {
  jsHeapMb: number | null;
  elapsedSec: number;
}

export interface ResourceTrend {
  initialGeometries: number;
  latestGeometries: number;
  deltaGeometries: number;
  initialTextures: number;
  latestTextures: number;
  deltaTextures: number;
  initialHeapMb: number | null;
  latestHeapMb: number | null;
  deltaHeapMb: number | null;
  sampleCount: number;
}

export interface PerformanceSessionMetadata {
  preset?: string;
  backend?: string;
  adapterInfo?: string;
  resolution?: string;
  dpr?: number;
  buildSha?: string;
}

export interface PerformanceSessionReport {
  recordedAtIso: string;
  elapsedSec: number;
  totalFrames: number;
  warmupFramesDiscarded: number;
  evaluatedFrames: number;
  fps: number;
  frameMsP50: number;
  frameMsP95: number;
  frameMsP99: number;
  frameMsMax: number;
  physicsMsAvg: number;
  meetsMediumTarget33ms: boolean;
  resourceTrend: ResourceTrend;
  metadata: PerformanceSessionMetadata;
}

export interface PerformanceMonitorOptions {
  /** Bounded ring capacity for long-window session frame-time telemetry (default: 18_000 = 5 min @ 60 fps). */
  sessionWindowSize?: number;
  /** Number of initial frames discarded as warmup before evaluating session percentiles (default: 120). */
  warmupFrames?: number;
  /** Bounded ring capacity for periodic resource snapshots (default: 600). */
  resourceHistorySize?: number;
  /** Optional monotonic clock in ms for deterministic elapsedSec measurement. */
  nowMs?: () => number;
}

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number };
}

function defaultNowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function readJsHeapMb(): number | null {
  const perfMem =
    typeof performance !== "undefined" ? (performance as PerformanceWithMemory).memory : undefined;
  return perfMem ? Math.round((perfMem.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentileNearestRank(sorted: Float64Array | Float32Array, percentile: number): number {
  const count = sorted.length;
  if (count === 0) return 0;
  const idx = Math.min(count - 1, Math.max(0, Math.ceil(count * percentile) - 1));
  return sorted[idx] ?? 0;
}

export class PerformanceMonitor {
  private readonly samples: Float32Array;
  private cursor = 0;
  private filled = 0;
  private lastPhysicsMs = 0;

  private readonly sessionFrameSamples: Float64Array;
  private readonly sessionPhysicsSamples: Float64Array;
  private readonly warmupFrames: number;
  private sessionCursor = 0;
  private sessionFilled = 0;
  private totalFrames = 0;
  private warmupFramesDiscarded = 0;

  private readonly resourceRing: Array<ResourceSnapshot | undefined>;
  private resourceCursor = 0;
  private resourceFilled = 0;
  private resourceTotalCount = 0;
  private firstResourceSample: ResourceSnapshot | null = null;
  private latestResourceSample: ResourceSnapshot | null = null;

  private readonly nowMs: () => number;
  private sessionStartMs: number;

  constructor(
    windowSize = DEFAULT_LIVE_WINDOW_SIZE,
    options: PerformanceMonitorOptions = {}
  ) {
    const liveCapacity = Math.max(1, Math.floor(windowSize));
    const sessionCapacity = Math.max(
      1,
      Math.floor(options.sessionWindowSize ?? DEFAULT_SESSION_WINDOW_SIZE)
    );
    const resourceCapacity = Math.max(
      1,
      Math.floor(options.resourceHistorySize ?? DEFAULT_RESOURCE_HISTORY_SIZE)
    );

    this.samples = new Float32Array(liveCapacity);
    this.sessionFrameSamples = new Float64Array(sessionCapacity);
    this.sessionPhysicsSamples = new Float64Array(sessionCapacity);
    this.warmupFrames = Math.max(0, Math.floor(options.warmupFrames ?? DEFAULT_WARMUP_FRAMES));
    this.resourceRing = new Array<ResourceSnapshot | undefined>(resourceCapacity);
    this.nowMs = options.nowMs ?? defaultNowMs;
    this.sessionStartMs = this.nowMs();
  }

  public recordFrame(frameMs: number, physicsMs: number): void {
    const safeFrameMs = Number.isFinite(frameMs) && frameMs >= 0 ? frameMs : 0;
    const safePhysicsMs = Number.isFinite(physicsMs) && physicsMs >= 0 ? physicsMs : 0;

    this.samples[this.cursor] = safeFrameMs;
    this.cursor = (this.cursor + 1) % this.samples.length;
    if (this.filled < this.samples.length) this.filled += 1;
    this.lastPhysicsMs = safePhysicsMs;

    this.totalFrames += 1;
    if (this.totalFrames <= this.warmupFrames) {
      this.warmupFramesDiscarded += 1;
      return;
    }

    this.sessionFrameSamples[this.sessionCursor] = safeFrameMs;
    this.sessionPhysicsSamples[this.sessionCursor] = safePhysicsMs;
    this.sessionCursor = (this.sessionCursor + 1) % this.sessionFrameSamples.length;
    if (this.sessionFilled < this.sessionFrameSamples.length) {
      this.sessionFilled += 1;
    }
  }

  public recordResourceSample(
    stats: RenderResourceStats,
    jsHeapMb?: number | null
  ): void {
    const resolvedHeapMb =
      jsHeapMb === undefined
        ? readJsHeapMb()
        : jsHeapMb !== null && Number.isFinite(jsHeapMb)
          ? round2(jsHeapMb)
          : null;

    const sample: ResourceSnapshot = {
      geometries: Number.isFinite(stats.geometries) ? Math.max(0, Math.round(stats.geometries)) : 0,
      textures: Number.isFinite(stats.textures) ? Math.max(0, Math.round(stats.textures)) : 0,
      drawCalls: Number.isFinite(stats.drawCalls) ? Math.max(0, Math.round(stats.drawCalls)) : 0,
      triangles: Number.isFinite(stats.triangles) ? Math.max(0, Math.round(stats.triangles)) : 0,
      jsHeapMb: resolvedHeapMb,
      elapsedSec: round2(Math.max(0, (this.nowMs() - this.sessionStartMs) / 1000)),
    };

    if (this.firstResourceSample === null) {
      this.firstResourceSample = sample;
    }
    this.latestResourceSample = sample;
    this.resourceRing[this.resourceCursor] = sample;
    this.resourceCursor = (this.resourceCursor + 1) % this.resourceRing.length;
    if (this.resourceFilled < this.resourceRing.length) {
      this.resourceFilled += 1;
    }
    this.resourceTotalCount += 1;
  }

  public reset(): void {
    this.samples.fill(0);
    this.cursor = 0;
    this.filled = 0;
    this.lastPhysicsMs = 0;

    this.sessionFrameSamples.fill(0);
    this.sessionPhysicsSamples.fill(0);
    this.sessionCursor = 0;
    this.sessionFilled = 0;
    this.totalFrames = 0;
    this.warmupFramesDiscarded = 0;

    this.resourceRing.fill(undefined);
    this.resourceCursor = 0;
    this.resourceFilled = 0;
    this.resourceTotalCount = 0;
    this.firstResourceSample = null;
    this.latestResourceSample = null;

    this.sessionStartMs = this.nowMs();
  }

  public getSessionCapacity(): number {
    return this.sessionFrameSamples.length;
  }

  public getSessionSampleCount(): number {
    return this.sessionFilled;
  }

  public getWarmupFrames(): number {
    return this.warmupFrames;
  }

  public getResourceCapacity(): number {
    return this.resourceRing.length;
  }

  public getResourceSamples(): ResourceSnapshot[] {
    if (this.resourceFilled === 0) return [];
    const result: ResourceSnapshot[] = [];
    const capacity = this.resourceRing.length;
    const start = this.resourceFilled < capacity ? 0 : this.resourceCursor;
    for (let i = 0; i < this.resourceFilled; i += 1) {
      const entry = this.resourceRing[(start + i) % capacity];
      if (entry !== undefined) {
        result.push({ ...entry });
      }
    }
    return result;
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
      const sorted = this.samples.slice(0, count).sort();
      p50 = percentileNearestRank(sorted, 0.5);
      p95 = percentileNearestRank(sorted, 0.95);
      p99 = percentileNearestRank(sorted, 0.99);
    }

    const jsHeapMb = readJsHeapMb();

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

  public getSessionReport(meta?: PerformanceSessionMetadata): PerformanceSessionReport {
    const evaluatedFrames = this.sessionFilled;
    let frameMsP50 = 0;
    let frameMsP95 = 0;
    let frameMsP99 = 0;
    let frameMsMax = 0;
    let physicsMsAvg = 0;
    let fps = 0;

    if (evaluatedFrames > 0) {
      const sortedFrames = this.sessionFrameSamples.slice(0, evaluatedFrames).sort();
      const rawP50 = percentileNearestRank(sortedFrames, 0.5);
      const rawP95 = percentileNearestRank(sortedFrames, 0.95);
      const rawP99 = percentileNearestRank(sortedFrames, 0.99);
      const rawMax = sortedFrames[evaluatedFrames - 1] ?? 0;

      frameMsP50 = round2(rawP50);
      frameMsP95 = round2(rawP95);
      frameMsP99 = round2(rawP99);
      frameMsMax = round2(rawMax);
      fps = rawP50 > 0.1 ? Math.round(1000 / rawP50) : 0;

      let physSum = 0;
      for (let i = 0; i < evaluatedFrames; i += 1) {
        physSum += this.sessionPhysicsSamples[i] ?? 0;
      }
      physicsMsAvg = round2(physSum / evaluatedFrames);
    }

    const first = this.firstResourceSample;
    const latest = this.latestResourceSample;
    const initialHeapMb = first ? first.jsHeapMb : null;
    const latestHeapMb = latest ? latest.jsHeapMb : null;
    const deltaHeapMb =
      initialHeapMb !== null && latestHeapMb !== null ? round2(latestHeapMb - initialHeapMb) : null;

    const resourceTrend: ResourceTrend = {
      initialGeometries: first ? first.geometries : 0,
      latestGeometries: latest ? latest.geometries : 0,
      deltaGeometries: first && latest ? latest.geometries - first.geometries : 0,
      initialTextures: first ? first.textures : 0,
      latestTextures: latest ? latest.textures : 0,
      deltaTextures: first && latest ? latest.textures - first.textures : 0,
      initialHeapMb,
      latestHeapMb,
      deltaHeapMb,
      sampleCount: this.resourceTotalCount,
    };

    const metadata: PerformanceSessionMetadata = {};
    if (meta?.preset !== undefined) metadata.preset = meta.preset;
    if (meta?.backend !== undefined) metadata.backend = meta.backend;
    if (meta?.adapterInfo !== undefined) metadata.adapterInfo = meta.adapterInfo;
    if (meta?.resolution !== undefined) metadata.resolution = meta.resolution;
    if (meta?.dpr !== undefined) metadata.dpr = meta.dpr;
    if (meta?.buildSha !== undefined) metadata.buildSha = meta.buildSha;

    return {
      recordedAtIso: new Date().toISOString(),
      elapsedSec: round2(Math.max(0, (this.nowMs() - this.sessionStartMs) / 1000)),
      totalFrames: this.totalFrames,
      warmupFramesDiscarded: this.warmupFramesDiscarded,
      evaluatedFrames,
      fps,
      frameMsP50,
      frameMsP95,
      frameMsP99,
      frameMsMax,
      physicsMsAvg,
      meetsMediumTarget33ms: evaluatedFrames > 0 && frameMsP95 <= MEDIUM_TARGET_P95_MS,
      resourceTrend,
      metadata,
    };
  }
}
