import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THREE } from "../packages/engine/src/entities/VehicleFactory";
import {
  AssetLoadError,
  clearAssetCaches,
  evictGlbCacheEntry,
  getAssetLoadRecords,
  getAssetLoadSummary,
  loadGlbTemplate,
  setGlbFetchForTests,
  setGlbParserForTests,
  setGlbRetryDelaysForTests,
  validateGlbBuffer,
  type GlbFetchResponseLike,
} from "../packages/engine/src/assets/AssetLoader";
import {
  createUnifiedRenderer,
  detectGpuCapabilities,
} from "../packages/engine/src/renderer/RendererFactory";
import { GRAPHICS_PRESETS } from "@h12/content";

function makeValidGlbBuffer(totalBytes = 64): ArrayBuffer {
  const size = Math.max(20, totalBytes);
  const buffer = new ArrayBuffer(size);
  const view = new DataView(buffer);
  // Magic ASCII "glTF" (0x67, 0x6C, 0x54, 0x46)
  view.setUint8(0, 0x67);
  view.setUint8(1, 0x6c);
  view.setUint8(2, 0x54);
  view.setUint8(3, 0x46);
  // glTF binary version 2
  view.setUint32(4, 2, true);
  // Total length
  view.setUint32(8, size, true);
  return buffer;
}

function makeTextBuffer(text: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(text);
  const buffer = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(buffer).set(encoded);
  return buffer;
}

function makeFetchResponse(options: {
  ok?: boolean;
  status?: number;
  statusText?: string;
  contentType?: string | null;
  buffer?: ArrayBuffer;
}): GlbFetchResponseLike {
  const status = options.status ?? 200;
  const ok = options.ok ?? (status >= 200 && status < 300);
  const contentType = options.contentType === undefined ? "model/gltf-binary" : options.contentType;
  const payload = options.buffer ?? makeValidGlbBuffer();
  return {
    ok,
    status,
    statusText: options.statusText,
    headers: {
      get(name: string): string | null {
        if (name.toLowerCase() === "content-type") {
          return contentType;
        }
        return null;
      },
    },
    arrayBuffer: async () => payload,
  };
}

function makeValidScene(name = "ValidTestMesh"): THREE.Group {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 2, 1),
    new THREE.MeshStandardMaterial({ color: 0xcccccc })
  );
  mesh.name = name;
  group.add(mesh);
  return group;
}

describe("AssetLoader GLB binary validation (VIS-04 / T005)", () => {
  it("accepts a valid binary GLB header with model/gltf-binary or octet-stream", () => {
    const valid = makeValidGlbBuffer(20);
    expect(() =>
      validateGlbBuffer(valid, "/assets/models/characters/man_casual.glb", "model/gltf-binary")
    ).not.toThrow();
    expect(() =>
      validateGlbBuffer(valid, "/assets/models/vehicles/sedan.glb", "application/octet-stream")
    ).not.toThrow();
    expect(() =>
      validateGlbBuffer(valid, "/assets/models/nature/tree.glb", null)
    ).not.toThrow();
  });

  it("detects HTTP 200 HTML-as-GLB fallback payloads (<!DOCTYPE html><html>...)", () => {
    const htmlPayload = makeTextBuffer("<!DOCTYPE html><html><body>404 Not Found</body></html>");
    try {
      validateGlbBuffer(htmlPayload, "/assets/models/missing.glb", "text/html; charset=utf-8");
      expect.unreachable("Expected html_fallback error");
    } catch (err) {
      expect(err).toBeInstanceOf(AssetLoadError);
      const assetErr = err as AssetLoadError;
      expect(assetErr.kind).toBe("html_fallback");
      expect(assetErr.url).toBe("/assets/models/missing.glb");
      expect(assetErr.contentType).toBe("text/html; charset=utf-8");
    }

    // Even with a missing or wrong binary content-type, HTML bytes with leading BOM/whitespace are detected
    const bomHtml = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      0x20,
      0x0a,
      ...new TextEncoder().encode("<html><head></head></html>"),
    ]);
    expect(() =>
      validateGlbBuffer(bomHtml.buffer, "/assets/models/spa-fallback.glb", "application/octet-stream")
    ).toThrowError(AssetLoadError);

    try {
      validateGlbBuffer(bomHtml.buffer, "/assets/models/spa-fallback.glb", null);
    } catch (err) {
      expect((err as AssetLoadError).kind).toBe("html_fallback");
    }
  });

  it("rejects truncated buffers (< 20 bytes) with invalid_glb_header", () => {
    const truncated = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    try {
      validateGlbBuffer(truncated.buffer, "/assets/models/truncated.glb", "model/gltf-binary");
      expect.unreachable("Expected invalid_glb_header error");
    } catch (err) {
      expect(err).toBeInstanceOf(AssetLoadError);
      expect((err as AssetLoadError).kind).toBe("invalid_glb_header");
    }
  });

  it("rejects non-GLB binary garbage and text/JSON responses with invalid_glb_header", () => {
    // PNG magic bytes (32 bytes)
    const pngGarbage = new Uint8Array(32);
    pngGarbage.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    try {
      validateGlbBuffer(pngGarbage.buffer, "/assets/models/corrupt.glb", "application/octet-stream");
      expect.unreachable("Expected invalid_glb_header error");
    } catch (err) {
      expect(err).toBeInstanceOf(AssetLoadError);
      expect((err as AssetLoadError).kind).toBe("invalid_glb_header");
    }

    const jsonError = makeTextBuffer('{"error":"asset not found"}');
    try {
      validateGlbBuffer(jsonError, "/assets/models/json-error.glb", "application/json");
      expect.unreachable("Expected invalid_glb_header error");
    } catch (err) {
      expect(err).toBeInstanceOf(AssetLoadError);
      expect((err as AssetLoadError).kind).toBe("invalid_glb_header");
    }

    const plainText = makeTextBuffer("Plain text error response body");
    try {
      validateGlbBuffer(plainText, "/assets/models/plain-error.glb", "text/plain");
      expect.unreachable("Expected invalid_glb_header error");
    } catch (err) {
      expect(err).toBeInstanceOf(AssetLoadError);
      expect((err as AssetLoadError).kind).toBe("invalid_glb_header");
    }
  });
});

describe("AssetLoader validated fetch, retry, eviction, telemetry & cancellation (VIS-02 / GPU-01..04 / T033..T035)", () => {
  beforeEach(() => {
    clearAssetCaches();
    setGlbRetryDelaysForTests([1, 2]);
    setGlbParserForTests(async () => ({
      scene: makeValidScene(),
      animations: [],
    }));
  });

  afterEach(() => {
    clearAssetCaches();
    setGlbFetchForTests(null);
    setGlbParserForTests(null);
    setGlbRetryDelaysForTests(null);
  });

  it("retries transient network errors and succeeds with accurate attempt count", async () => {
    let calls = 0;
    setGlbFetchForTests(async () => {
      calls += 1;
      if (calls === 1) {
        throw new TypeError("Failed to fetch (transient reset)");
      }
      return makeFetchResponse({ buffer: makeValidGlbBuffer(128) });
    });

    const group = await loadGlbTemplate("/assets/models/characters/man_casual.glb");
    expect(group).toBeInstanceOf(THREE.Group);
    expect(calls).toBe(2);

    const records = getAssetLoadRecords();
    expect(records).toHaveLength(1);
    const rec = records[0]!;
    expect(rec.url).toBe("/assets/models/characters/man_casual.glb");
    expect(rec.status).toBe("ready");
    expect(rec.attempts).toBe(2);
    expect(rec.byteLength).toBe(128);
    expect(rec.contentType).toBe("model/gltf-binary");
    expect(rec.errorKind).toBeNull();
    expect(rec.errorMessage).toBeNull();
    expect(rec.finishedAtMs).not.toBeNull();
  });

  it("retries transient 5xx responses and succeeds", async () => {
    let calls = 0;
    setGlbFetchForTests(async () => {
      calls += 1;
      if (calls < 3) {
        return makeFetchResponse({
          ok: false,
          status: 503,
          statusText: "Service Unavailable",
          contentType: "text/plain",
        });
      }
      return makeFetchResponse({ buffer: makeValidGlbBuffer(96) });
    });

    const group = await loadGlbTemplate("/assets/models/vehicles/scooter.glb");
    expect(group).toBeInstanceOf(THREE.Group);
    expect(calls).toBe(3);

    const summary = getAssetLoadSummary();
    expect(summary.total).toBe(1);
    expect(summary.ready).toBe(1);
    expect(summary.failed).toBe(0);
    expect(summary.loading).toBe(0);
    expect(summary.failedRecords).toHaveLength(0);
  });

  it("does NOT retry permanent HTTP 404 and throws AssetLoadError('http_status')", async () => {
    let calls = 0;
    setGlbFetchForTests(async () => {
      calls += 1;
      return makeFetchResponse({
        ok: false,
        status: 404,
        statusText: "Not Found",
        contentType: "text/html",
      });
    });

    await expect(loadGlbTemplate("/assets/models/missing_404.glb")).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AssetLoadError &&
        err.kind === "http_status" &&
        err.status === 404 &&
        err.url === "/assets/models/missing_404.glb"
    );

    expect(calls).toBe(1);
    const summary = getAssetLoadSummary();
    expect(summary.failed).toBe(1);
    expect(summary.failedRecords[0]?.errorKind).toBe("http_status");
    expect(summary.failedRecords[0]?.attempts).toBe(1);
  });

  it("does NOT retry HTML-as-GLB fallback and throws AssetLoadError('html_fallback')", async () => {
    let calls = 0;
    setGlbFetchForTests(async () => {
      calls += 1;
      return makeFetchResponse({
        ok: true,
        status: 200,
        contentType: "text/html; charset=utf-8",
        buffer: makeTextBuffer("<!DOCTYPE html><html><title>SPA</title></html>"),
      });
    });

    await expect(loadGlbTemplate("/assets/models/html_fallback.glb")).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "html_fallback"
    );

    expect(calls).toBe(1);
    const summary = getAssetLoadSummary();
    expect(summary.failed).toBe(1);
    expect(summary.failedRecords[0]?.errorKind).toBe("html_fallback");
  });

  it("rejects parsed scenes without meshes, with zero size, or with non-finite bounds (GPU-01)", async () => {
    setGlbFetchForTests(async () => makeFetchResponse({}));

    // 1. Empty scene (0 meshes)
    setGlbParserForTests(async () => ({ scene: new THREE.Group(), animations: [] }));
    await expect(loadGlbTemplate("/assets/models/empty_scene.glb")).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "invalid_asset"
    );

    // 2. Zero-size collapsed mesh
    setGlbParserForTests(async () => {
      const group = new THREE.Group();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
      group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
      return { scene: group, animations: [] };
    });
    await expect(loadGlbTemplate("/assets/models/zero_size.glb")).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "invalid_asset"
    );

    // 3. Non-finite (NaN) vertex coordinates
    setGlbParserForTests(async () => {
      const group = new THREE.Group();
      const geo = new THREE.BufferGeometry();
      geo.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([Number.NaN, 0, 0, 1, 1, 1, 0, 1, 0], 3)
      );
      group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()));
      return { scene: group, animations: [] };
    });
    await expect(loadGlbTemplate("/assets/models/nan_bounds.glb")).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "invalid_asset"
    );
  });

  it("supports evictGlbCacheEntry retry recovery without wiping other valid cached entries", async () => {
    const fetchCounts = new Map<string, number>();
    let retryShouldSucceed = false;

    setGlbFetchForTests(async (url) => {
      fetchCounts.set(url, (fetchCounts.get(url) ?? 0) + 1);
      if (url === "/assets/models/retry.glb" && !retryShouldSucceed) {
        return makeFetchResponse({ ok: false, status: 404, statusText: "Not Found" });
      }
      return makeFetchResponse({ buffer: makeValidGlbBuffer(80) });
    });

    // Load a healthy sibling asset first
    const keepFirst = await loadGlbTemplate("/assets/models/keep.glb");
    expect(fetchCounts.get("/assets/models/keep.glb")).toBe(1);

    // Fail the target asset
    await expect(loadGlbTemplate("/assets/models/retry.glb")).rejects.toBeInstanceOf(AssetLoadError);
    expect(getAssetLoadSummary()).toMatchObject({ total: 2, ready: 1, failed: 1, loading: 0 });

    // Evict ONLY the failed asset and allow it to succeed on explicit user retry
    retryShouldSucceed = true;
    evictGlbCacheEntry("/assets/models/retry.glb");
    expect(getAssetLoadSummary()).toMatchObject({ total: 1, ready: 1, failed: 0, loading: 0 });

    const recovered = await loadGlbTemplate("/assets/models/retry.glb");
    expect(recovered).toBeInstanceOf(THREE.Group);

    // Verify sibling entry remained cached (no second fetch, exact same instance)
    const keepSecond = await loadGlbTemplate("/assets/models/keep.glb");
    expect(keepSecond).toBe(keepFirst);
    expect(fetchCounts.get("/assets/models/keep.glb")).toBe(1);
    expect(fetchCounts.get("/assets/models/retry.glb")).toBe(2);

    expect(getAssetLoadSummary()).toMatchObject({
      total: 2,
      ready: 2,
      failed: 0,
      loading: 0,
    });
  });

  it("cancels in-flight loads on clearAssetCaches() and never mounts or caches stale responses", async () => {
    let resolveFetch!: (res: GlbFetchResponseLike) => void;
    setGlbFetchForTests(
      () =>
        new Promise<GlbFetchResponseLike>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const inflight = loadGlbTemplate("/assets/models/slow_asset.glb");

    // While in flight, summary reports loading: 1
    expect(getAssetLoadSummary()).toMatchObject({
      total: 1,
      loading: 1,
      ready: 0,
      failed: 0,
    });

    // Reset caches mid-flight -> bumps cacheGeneration and clears records
    clearAssetCaches();
    expect(getAssetLoadRecords()).toHaveLength(0);
    expect(getAssetLoadSummary()).toMatchObject({
      total: 0,
      loading: 0,
      ready: 0,
      failed: 0,
    });

    // Resolve the stale fetch after clearAssetCaches()
    resolveFetch(makeFetchResponse({ buffer: makeValidGlbBuffer(64) }));

    await expect(inflight).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "cancelled"
    );

    // Stale response must NOT pollute cleared records or cache
    expect(getAssetLoadRecords()).toHaveLength(0);
    expect(getAssetLoadSummary().total).toBe(0);
  });

  it("aborts retry backoff immediately on clearAssetCaches() with AssetLoadError('cancelled')", async () => {
    setGlbRetryDelaysForTests([5000, 5000]);
    let calls = 0;
    setGlbFetchForTests(async () => {
      calls += 1;
      throw new TypeError("Transient disconnect");
    });

    const pending = loadGlbTemplate("/assets/models/backoff_cancel.glb");
    // Wait a microtask/tick for the first fetch failure to enter retry backoff
    await new Promise((r) => setTimeout(r, 15));
    expect(calls).toBe(1);

    const startMs = Date.now();
    clearAssetCaches();

    await expect(pending).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "cancelled"
    );
    // Must cancel immediately rather than waiting 5000ms
    expect(Date.now() - startMs).toBeLessThan(500);
    expect(calls).toBe(1);
    expect(getAssetLoadRecords()).toHaveLength(0);
  });

  it("exhausts retries on persistent network errors, does not retry decode errors, and deduplicates concurrent loads", async () => {
    let failCalls = 0;
    setGlbFetchForTests(async (url) => {
      if (url.includes("offline")) {
        failCalls += 1;
        throw new Error("ECONNRESET");
      }
      return makeFetchResponse({ buffer: makeValidGlbBuffer(64) });
    });

    // Persistent network failure: 1 initial + 2 retries = 3 attempts
    await expect(loadGlbTemplate("/assets/models/offline.glb")).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "network"
    );
    expect(failCalls).toBe(3);
    expect(getAssetLoadSummary().failedRecords[0]?.attempts).toBe(3);

    // Concurrent calls for the same URL share one fetch
    let sharedCalls = 0;
    setGlbFetchForTests(async () => {
      sharedCalls += 1;
      return makeFetchResponse({ buffer: makeValidGlbBuffer(72) });
    });
    const [g1, g2] = await Promise.all([
      loadGlbTemplate("/assets/models/shared.glb"),
      loadGlbTemplate("/assets/models/shared.glb"),
    ]);
    expect(g1).toBe(g2);
    expect(sharedCalls).toBe(1);

    // Parser decode failure does NOT retry
    let decodeFetchCalls = 0;
    setGlbFetchForTests(async () => {
      decodeFetchCalls += 1;
      return makeFetchResponse({ buffer: makeValidGlbBuffer(64) });
    });
    setGlbParserForTests(async () => {
      throw new Error("Malformed JSON chunk");
    });
    await expect(loadGlbTemplate("/assets/models/bad_decode.glb")).rejects.toSatisfy(
      (err: unknown) => err instanceof AssetLoadError && err.kind === "decode"
    );
    expect(decodeFetchCalls).toBe(1);
  });

  it("reports accurate mixed counts and failure records in getAssetLoadSummary()", async () => {
    let resolvePending!: (res: GlbFetchResponseLike) => void;

    setGlbFetchForTests(async (url) => {
      if (url.includes("ready")) {
        return makeFetchResponse({ buffer: makeValidGlbBuffer(100) });
      }
      if (url.includes("missing")) {
        return makeFetchResponse({ ok: false, status: 404, statusText: "Not Found" });
      }
      if (url.includes("html")) {
        return makeFetchResponse({
          ok: true,
          status: 200,
          contentType: "text/html",
          buffer: makeTextBuffer("<!DOCTYPE html><html></html>"),
        });
      }
      return new Promise<GlbFetchResponseLike>((resolve) => {
        resolvePending = resolve;
      });
    });

    await loadGlbTemplate("/assets/models/ready_a.glb");
    await loadGlbTemplate("/assets/models/ready_b.glb");
    await expect(loadGlbTemplate("/assets/models/missing.glb")).rejects.toBeInstanceOf(AssetLoadError);
    await expect(loadGlbTemplate("/assets/models/html.glb")).rejects.toBeInstanceOf(AssetLoadError);
    const pendingPromise = loadGlbTemplate("/assets/models/pending.glb");

    const summary = getAssetLoadSummary();
    expect(summary.total).toBe(5);
    expect(summary.ready).toBe(2);
    expect(summary.failed).toBe(2);
    expect(summary.loading).toBe(1);
    expect(summary.failedRecords).toHaveLength(2);
    expect(summary.failedRecords.map((r) => r.errorKind).sort()).toEqual([
      "html_fallback",
      "http_status",
    ]);

    // Finish pending cleanly
    resolvePending(makeFetchResponse({ buffer: makeValidGlbBuffer(64) }));
    await pendingPromise;

    const finalSummary = getAssetLoadSummary();
    expect(finalSummary.total).toBe(5);
    expect(finalSummary.ready).toBe(3);
    expect(finalSummary.failed).toBe(2);
    expect(finalSummary.loading).toBe(0);
  });
});

describe("RendererFactory capabilities & device/context-loss hooks (GPU-05 / GPU-06)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reports honest unavailable capabilities in headless Node without throwing", async () => {
    const caps = await detectGpuCapabilities();
    expect(caps.webgpuSupported).toBe(false);
    expect(caps.webgl2Supported).toBe(false);
    expect(caps.adapterInfo).toBe("Unknown GPU");
  });

  it("detects WebGPU adapter description and WebGL2 probe cleanly when globals exist", async () => {
    vi.stubGlobal("navigator", {
      gpu: {
        requestAdapter: async () => ({
          info: { description: "Apple M3 Pro (WebGPU)" },
        }),
      },
    });
    vi.stubGlobal("document", {
      createElement: () => ({
        getContext: (kind: string) => (kind === "webgl2" ? { getExtension: () => null } : null),
      }),
    });

    const caps = await detectGpuCapabilities();
    expect(caps.webgpuSupported).toBe(true);
    expect(caps.webgl2Supported).toBe(true);
    expect(caps.adapterInfo).toBe("Apple M3 Pro (WebGPU)");
  });

  it("throws an actionable error when neither WebGPU nor WebGL 2 is available", async () => {
    const fakeCanvas = {} as HTMLCanvasElement;
    await expect(
      createUnifiedRenderer(fakeCanvas, GRAPHICS_PRESETS.medium, 1280, 720)
    ).rejects.toThrow(/Neither WebGPU nor WebGL 2 is available/i);
  });
});
