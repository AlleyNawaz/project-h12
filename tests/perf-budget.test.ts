import { describe, expect, it } from "vitest";
import {
  DEFAULT_RESOURCE_HISTORY_SIZE,
  DEFAULT_SESSION_WINDOW_SIZE,
  DEFAULT_WARMUP_FRAMES,
  MEDIUM_TARGET_P95_MS,
  PerformanceMonitor,
} from "../packages/engine/src/perf/PerformanceMonitor";

describe("PerformanceMonitor long-window telemetry, budgets & leak trend (PERF-01, PERF-02, PERF-06, PERF-08)", () => {
  it("preserves live getSnapshot contract and bounded short-window behavior", () => {
    const monitor = new PerformanceMonitor(180);
    for (let i = 0; i < 60; i += 1) {
      monitor.recordFrame(16.67, 0.45);
    }

    const snap = monitor.getSnapshot(
      "webgpu",
      "Apple M1",
      { drawCalls: 410, triangles: 512_000, geometries: 240, textures: 64 },
      37
    );

    expect(snap.backend).toBe("webgpu");
    expect(snap.adapterInfo).toBe("Apple M1");
    expect(snap.fps).toBe(60);
    expect(snap.frameMsP50).toBe(16.7);
    expect(snap.frameMsP95).toBe(16.7);
    expect(snap.frameMsP99).toBe(16.7);
    expect(snap.physicsMs).toBe(0.45);
    expect(snap.drawCalls).toBe(410);
    expect(snap.triangles).toBe(512_000);
    expect(snap.geometries).toBe(240);
    expect(snap.textures).toBe(64);
    expect(snap.activeTiles).toBe(37);
    expect(snap.jsHeapMb === null || typeof snap.jsHeapMb === "number").toBe(true);
  });

  it("bounds the 5-minute session ring buffer to 18,000 samples over 25,000 simulated frames and evicts stale spikes", () => {
    let clockMs = 1_000;
    const monitor = new PerformanceMonitor(180, { nowMs: () => clockMs });

    expect(monitor.getSessionCapacity()).toBe(DEFAULT_SESSION_WINDOW_SIZE);
    expect(monitor.getWarmupFrames()).toBe(DEFAULT_WARMUP_FRAMES);

    // 120 warmup frames with heavy compile spikes (must be discarded)
    for (let i = 0; i < DEFAULT_WARMUP_FRAMES; i += 1) {
      clockMs += 16.67;
      monitor.recordFrame(180.0, 4.0);
    }

    // 6,880 early post-warmup frames with 95ms spikes (will be overwritten once 18,000 newer frames arrive)
    const earlyPostWarmup = 25_000 - DEFAULT_WARMUP_FRAMES - DEFAULT_SESSION_WINDOW_SIZE;
    for (let i = 0; i < earlyPostWarmup; i += 1) {
      clockMs += 16.67;
      monitor.recordFrame(95.0, 3.0);
    }

    // 18,000 steady 60 fps frames that completely replace the early post-warmup window
    for (let i = 0; i < DEFAULT_SESSION_WINDOW_SIZE; i += 1) {
      clockMs += 16.67;
      monitor.recordFrame(16.67, 0.5);
    }

    const report = monitor.getSessionReport();
    expect(report.totalFrames).toBe(25_000);
    expect(report.warmupFramesDiscarded).toBe(DEFAULT_WARMUP_FRAMES);
    expect(report.evaluatedFrames).toBe(DEFAULT_SESSION_WINDOW_SIZE);
    expect(monitor.getSessionSampleCount()).toBe(DEFAULT_SESSION_WINDOW_SIZE);
    expect(report.frameMsP50).toBe(16.67);
    expect(report.frameMsP95).toBe(16.67);
    expect(report.frameMsP99).toBe(16.67);
    expect(report.frameMsMax).toBe(16.67);
    expect(report.physicsMsAvg).toBe(0.5);
    expect(report.fps).toBe(60);
    expect(report.meetsMediumTarget33ms).toBe(true);
    expect(report.elapsedSec).toBeCloseTo((25_000 * 16.67) / 1000, 1);
  });

  it("discards warmup frames and computes exact p50, p95, p99, max, and physicsMsAvg on synthetic distributions", () => {
    const monitor = new PerformanceMonitor(180, { warmupFrames: 120, sessionWindowSize: 1_000 });

    // Only warmup frames recorded so far: evaluatedFrames must be 0 and target must NOT pass
    for (let i = 0; i < 120; i += 1) {
      monitor.recordFrame(240.0, 12.5);
    }
    const warmupOnlyReport = monitor.getSessionReport();
    expect(warmupOnlyReport.totalFrames).toBe(120);
    expect(warmupOnlyReport.warmupFramesDiscarded).toBe(120);
    expect(warmupOnlyReport.evaluatedFrames).toBe(0);
    expect(warmupOnlyReport.meetsMediumTarget33ms).toBe(false);

    // Feed known distribution [1..100] in scrambled order (deterministic permutation)
    const values = Array.from({ length: 100 }, (_, idx) => idx + 1);
    const scrambled = values.map((_, idx) => values[(idx * 37) % 100] ?? 0);
    for (let i = 0; i < scrambled.length; i += 1) {
      const frameMs = scrambled[i] ?? 0;
      const physicsMs = i % 2 === 0 ? 0.4 : 0.8;
      monitor.recordFrame(frameMs, physicsMs);
    }

    const report = monitor.getSessionReport();
    expect(report.totalFrames).toBe(220);
    expect(report.warmupFramesDiscarded).toBe(120);
    expect(report.evaluatedFrames).toBe(100);
    expect(report.frameMsP50).toBe(50);
    expect(report.frameMsP95).toBe(95);
    expect(report.frameMsP99).toBe(99);
    expect(report.frameMsMax).toBe(100);
    expect(report.physicsMsAvg).toBe(0.6);
    expect(report.fps).toBe(20);
    expect(report.meetsMediumTarget33ms).toBe(false);
  });

  it("evaluates meetsMediumTarget33ms accurately at <= 33.3 ms pass vs > 33.3 ms fail", () => {
    // Passing case: 95 frames at 33.3 ms (exact budget boundary), 5 frames at 55 ms -> p95 = 33.3 ms
    const passMonitor = new PerformanceMonitor(180, { warmupFrames: 10 });
    for (let i = 0; i < 10; i += 1) passMonitor.recordFrame(120, 2.0);
    for (let i = 0; i < 95; i += 1) passMonitor.recordFrame(MEDIUM_TARGET_P95_MS, 0.5);
    for (let i = 0; i < 5; i += 1) passMonitor.recordFrame(55.0, 0.5);

    const passReport = passMonitor.getSessionReport();
    expect(passReport.evaluatedFrames).toBe(100);
    expect(passReport.frameMsP95).toBe(33.3);
    expect(passReport.frameMsP99).toBe(55);
    expect(passReport.meetsMediumTarget33ms).toBe(true);

    // Failing case 1: 95 frames at 33.31 ms (just over budget) -> p95 = 33.31 ms
    const narrowFailMonitor = new PerformanceMonitor(180, { warmupFrames: 0 });
    for (let i = 0; i < 95; i += 1) narrowFailMonitor.recordFrame(33.31, 0.5);
    for (let i = 0; i < 5; i += 1) narrowFailMonitor.recordFrame(42.0, 0.5);

    const narrowFailReport = narrowFailMonitor.getSessionReport();
    expect(narrowFailReport.frameMsP95).toBe(33.31);
    expect(narrowFailReport.meetsMediumTarget33ms).toBe(false);

    // Failing case 2: 94 fast frames + 6 slow frames -> p95 lands on 40.0 ms
    const tailFailMonitor = new PerformanceMonitor(180, { warmupFrames: 0 });
    for (let i = 0; i < 94; i += 1) tailFailMonitor.recordFrame(16.67, 0.3);
    for (let i = 0; i < 6; i += 1) tailFailMonitor.recordFrame(40.0, 0.3);

    const tailFailReport = tailFailMonitor.getSessionReport();
    expect(tailFailReport.frameMsP50).toBe(16.67);
    expect(tailFailReport.frameMsP95).toBe(40);
    expect(tailFailReport.meetsMediumTarget33ms).toBe(false);
  });

  it("distinguishes a flat warm capped cache from a sustained geometry/texture/heap leak in resourceTrend", () => {
    let clockMs = 0;
    const stableMonitor = new PerformanceMonitor(180, { nowMs: () => clockMs });

    // Simulate 5 minutes of periodic 5-second snapshots with a flat capped cache
    for (let step = 0; step <= 60; step += 1) {
      clockMs = step * 5_000;
      stableMonitor.recordResourceSample(
        { geometries: 412, textures: 96, drawCalls: 420, triangles: 640_000 },
        142.5
      );
    }

    const stableReport = stableMonitor.getSessionReport();
    expect(stableReport.resourceTrend).toEqual({
      initialGeometries: 412,
      latestGeometries: 412,
      deltaGeometries: 0,
      initialTextures: 96,
      latestTextures: 96,
      deltaTextures: 0,
      initialHeapMb: 142.5,
      latestHeapMb: 142.5,
      deltaHeapMb: 0,
      sampleCount: 61,
    });
    expect(stableReport.elapsedSec).toBe(300);

    // Simulate a sustained resource & heap leak over the same 5-minute window
    clockMs = 0;
    const leakyMonitor = new PerformanceMonitor(180, { nowMs: () => clockMs });
    for (let step = 0; step <= 60; step += 1) {
      clockMs = step * 5_000;
      leakyMonitor.recordResourceSample(
        {
          geometries: 412 + step * 4,
          textures: 96 + step * 2,
          drawCalls: 420 + step * 3,
          triangles: 640_000 + step * 1_500,
        },
        142.5 + step * 2.5
      );
    }

    const leakyReport = leakyMonitor.getSessionReport();
    expect(leakyReport.resourceTrend.initialGeometries).toBe(412);
    expect(leakyReport.resourceTrend.latestGeometries).toBe(652);
    expect(leakyReport.resourceTrend.deltaGeometries).toBe(240);
    expect(leakyReport.resourceTrend.initialTextures).toBe(96);
    expect(leakyReport.resourceTrend.latestTextures).toBe(216);
    expect(leakyReport.resourceTrend.deltaTextures).toBe(120);
    expect(leakyReport.resourceTrend.initialHeapMb).toBe(142.5);
    expect(leakyReport.resourceTrend.latestHeapMb).toBe(292.5);
    expect(leakyReport.resourceTrend.deltaHeapMb).toBe(150);
    expect(leakyReport.resourceTrend.sampleCount).toBe(61);
  });

  it("caps retained resource snapshot history while preserving initial baseline and handles null heap telemetry", () => {
    let clockMs = 0;
    const monitor = new PerformanceMonitor(180, {
      resourceHistorySize: 10,
      nowMs: () => clockMs,
    });
    expect(monitor.getResourceCapacity()).toBe(10);

    for (let i = 0; i < 25; i += 1) {
      clockMs = i * 1_000;
      monitor.recordResourceSample(
        { geometries: 100 + i, textures: 50, drawCalls: 300, triangles: 200_000 },
        null
      );
    }

    const history = monitor.getResourceSamples();
    expect(history).toHaveLength(10);
    expect(history[0]?.geometries).toBe(115);
    expect(history[9]?.geometries).toBe(124);
    expect(history[9]?.elapsedSec).toBe(24);

    const report = monitor.getSessionReport();
    expect(report.resourceTrend.initialGeometries).toBe(100);
    expect(report.resourceTrend.latestGeometries).toBe(124);
    expect(report.resourceTrend.deltaGeometries).toBe(24);
    expect(report.resourceTrend.initialHeapMb).toBeNull();
    expect(report.resourceTrend.latestHeapMb).toBeNull();
    expect(report.resourceTrend.deltaHeapMb).toBeNull();
    expect(report.resourceTrend.sampleCount).toBe(25);

    const defaultCapMonitor = new PerformanceMonitor();
    expect(defaultCapMonitor.getResourceCapacity()).toBe(DEFAULT_RESOURCE_HISTORY_SIZE);
  });

  it("keeps metadata honest (never fabricating untested hardware) and cleanly clears all state on reset()", () => {
    let clockMs = 5_000;
    const monitor = new PerformanceMonitor(180, { warmupFrames: 2, nowMs: () => clockMs });

    for (let i = 0; i < 10; i += 1) {
      clockMs += 16.67;
      monitor.recordFrame(16.67, 0.4);
    }
    monitor.recordResourceSample(
      { geometries: 300, textures: 70, drawCalls: 350, triangles: 400_000 },
      128.0
    );

    const omittedMetaReport = monitor.getSessionReport();
    expect(omittedMetaReport.metadata).toEqual({});
    expect(Number.isNaN(Date.parse(omittedMetaReport.recordedAtIso))).toBe(false);

    const explicitMetaReport = monitor.getSessionReport({
      preset: "medium",
      backend: "webgpu",
      adapterInfo: "Apple M1",
      resolution: "1280x720",
      dpr: 1,
      buildSha: "e4c933c",
    });
    expect(explicitMetaReport.metadata).toEqual({
      preset: "medium",
      backend: "webgpu",
      adapterInfo: "Apple M1",
      resolution: "1280x720",
      dpr: 1,
      buildSha: "e4c933c",
    });

    clockMs = 10_000;
    monitor.reset();

    const afterReset = monitor.getSessionReport();
    expect(afterReset.totalFrames).toBe(0);
    expect(afterReset.warmupFramesDiscarded).toBe(0);
    expect(afterReset.evaluatedFrames).toBe(0);
    expect(afterReset.frameMsP50).toBe(0);
    expect(afterReset.frameMsP95).toBe(0);
    expect(afterReset.frameMsP99).toBe(0);
    expect(afterReset.frameMsMax).toBe(0);
    expect(afterReset.physicsMsAvg).toBe(0);
    expect(afterReset.meetsMediumTarget33ms).toBe(false);
    expect(afterReset.elapsedSec).toBe(0);
    expect(afterReset.resourceTrend).toEqual({
      initialGeometries: 0,
      latestGeometries: 0,
      deltaGeometries: 0,
      initialTextures: 0,
      latestTextures: 0,
      deltaTextures: 0,
      initialHeapMb: null,
      latestHeapMb: null,
      deltaHeapMb: null,
      sampleCount: 0,
    });
    expect(monitor.getResourceSamples()).toEqual([]);
  });
});
