import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "../packages/engine/node_modules/three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BODY_HEIGHT_SCALE_MAX,
  BODY_HEIGHT_SCALE_MIN,
  BODY_SHOULDER_SCALE_MAX,
  BODY_SHOULDER_SCALE_MIN,
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterFetchTimeoutForTests,
  setCharacterTemplateLoader,
  type CampusRoleStyle,
  type CharacterActionState,
  type CharacterModelKey,
  type CharacterMountedSeatTargets,
} from "../packages/engine/src/entities/RiggedCharacter";
import { PlayerAvatar } from "../packages/engine/src/entities/PlayerAvatar";
import { inspectObjectRenderability } from "../packages/engine/src/entities/population/PopulationDirector";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../apps/web/public");

async function readRealGlbArrayBuffer(modelUrl: string): Promise<ArrayBuffer> {
  const relPath = modelUrl.replace(/^\/+/, "");
  const fullPath = path.join(PUBLIC_ROOT, relPath);
  const fileBuffer = await fs.readFile(fullPath);
  return fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  );
}

async function loadRealGlbFromDisk(modelUrl: string): Promise<THREE.Group> {
  const arrayBuffer = await readRealGlbArrayBuffer(modelUrl);
  return parseCharacterGlbBuffer(arrayBuffer);
}

function makeMockResponse(opts: {
  ok?: boolean;
  status?: number;
  contentType?: string;
  body?: ArrayBuffer | Uint8Array | string;
}): Response {
  const status = opts.status ?? (opts.ok === false ? 500 : 200);
  const ok = opts.ok ?? (status >= 200 && status < 300);
  const headers = new Headers();
  if (opts.contentType !== undefined) {
    headers.set("content-type", opts.contentType);
  }
  let buffer: ArrayBuffer;
  if (opts.body instanceof ArrayBuffer) {
    buffer = opts.body;
  } else if (opts.body instanceof Uint8Array) {
    buffer = opts.body.buffer.slice(
      opts.body.byteOffset,
      opts.body.byteOffset + opts.body.byteLength
    );
  } else {
    const encoded = new TextEncoder().encode(opts.body ?? "");
    buffer = encoded.buffer.slice(
      encoded.byteOffset,
      encoded.byteOffset + encoded.byteLength
    );
  }

  return {
    ok,
    status,
    headers,
    arrayBuffer: () => Promise.resolve(buffer),
  } as unknown as Response;
}

function findBone(root: THREE.Object3D, pattern: RegExp): THREE.Bone {
  let found: THREE.Bone | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Bone && pattern.test(obj.name)) {
      found = obj;
    }
  });
  if (!found) {
    throw new Error(`Expected bone matching ${pattern} in character rig`);
  }
  return found;
}

function assertAllBonesFinite(root: THREE.Object3D): number {
  let boneCount = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Bone) {
      boneCount += 1;
      const wp = obj.getWorldPosition(new THREE.Vector3());
      const wq = obj.getWorldQuaternion(new THREE.Quaternion());
      expect(Number.isFinite(wp.x)).toBe(true);
      expect(Number.isFinite(wp.y)).toBe(true);
      expect(Number.isFinite(wp.z)).toBe(true);
      expect(Number.isFinite(wq.x)).toBe(true);
      expect(Number.isFinite(wq.y)).toBe(true);
      expect(Number.isFinite(wq.z)).toBe(true);
      expect(Number.isFinite(wq.w)).toBe(true);
    }
  });
  return boneCount;
}

describe("RiggedCharacter Load State Machine, Renderability & Natural Animation (N05)", () => {
  beforeEach(() => {
    clearCharacterTemplateCache();
    setCharacterTemplateLoader(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setCharacterTemplateLoader(null);
    clearCharacterTemplateCache();
  });

  describe("T005: Rig load state machine, HTML-as-GLB guard, retry & validation", () => {
    it("loads real GLB cleanly via fetch, validates rig, and reports ready telemetry", async () => {
      const realGlb = await readRealGlbArrayBuffer(CHARACTER_MODEL_URLS.man_casual);
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: realGlb,
          })
        );

      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      try {
        expect(char.getLoadState()).toBe("loading");
        expect(await char.waitForReady()).toBe(true);

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(char.isReady()).toBe(true);
        expect(char.getLoadState()).toBe("ready");

        const telemetry = char.getLoadTelemetry();
        expect(telemetry.state).toBe("ready");
        expect(telemetry.modelUrl).toBe(CHARACTER_MODEL_URLS.man_casual);
        expect(telemetry.mountedModelUrl).toBe(CHARACTER_MODEL_URLS.man_casual);
        expect(telemetry.generation).toBe(1);
        expect(telemetry.attempts).toBe(1);
        expect(telemetry.startedAtMs).not.toBeNull();
        expect(telemetry.finishedAtMs).not.toBeNull();
        expect(telemetry.finishedAtMs!).toBeGreaterThanOrEqual(telemetry.startedAtMs!);
        expect(telemetry.errorKind).toBeNull();
        expect(telemetry.errorMessage).toBeNull();
      } finally {
        char.dispose();
      }
    });

    it("fails fast on HTTP 404 without retrying and recovers cleanly via retryLoad()", async () => {
      const realGlb = await readRealGlbArrayBuffer(CHARACTER_MODEL_URLS.man_casual);
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          makeMockResponse({
            ok: false,
            status: 404,
            contentType: "text/plain",
            body: "Not Found",
          })
        )
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: realGlb,
          })
        );

      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      try {
        expect(await char.waitForReady()).toBe(false);
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(char.isReady()).toBe(false);
        expect(char.getLoadState()).toBe("failed");

        const failTelemetry = char.getLoadTelemetry();
        expect(failTelemetry.state).toBe("failed");
        expect(failTelemetry.mountedModelUrl).toBeNull();
        expect(failTelemetry.attempts).toBe(1);
        expect(failTelemetry.errorKind).toBe("http_status");
        expect(failTelemetry.errorMessage).toContain("404");

        // Now recover via retryLoad()
        const recovered = await char.retryLoad();
        expect(recovered).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(2);
        expect(char.isReady()).toBe(true);
        expect(char.getLoadState()).toBe("ready");

        const recoveredTelemetry = char.getLoadTelemetry();
        expect(recoveredTelemetry.state).toBe("ready");
        expect(recoveredTelemetry.mountedModelUrl).toBe(CHARACTER_MODEL_URLS.man_casual);
        expect(recoveredTelemetry.generation).toBe(2);
        expect(recoveredTelemetry.attempts).toBe(2);
        expect(recoveredTelemetry.errorKind).toBeNull();
        expect(recoveredTelemetry.errorMessage).toBeNull();
      } finally {
        char.dispose();
      }
    });

    it("rejects HTML-as-GLB (both text/html header and mislabeled octet-stream <!DOCTYPE html>) with html_fallback", async () => {
      const htmlDoc = "<!DOCTYPE html><html><head><title>SPA Fallback</title></head><body>App</body></html>";
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "text/html; charset=utf-8",
            body: htmlDoc,
          })
        )
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "application/octet-stream",
            body: htmlDoc,
          })
        );

      const charA = new RiggedCharacter("/assets/models/characters/html_header_test.glb", 1.78);
      const charB = new RiggedCharacter("/assets/models/characters/html_body_test.glb", 1.78);
      try {
        expect(await charA.waitForReady()).toBe(false);
        expect(charA.getLoadState()).toBe("failed");
        expect(charA.getLoadTelemetry().errorKind).toBe("html_fallback");

        expect(await charB.waitForReady()).toBe(false);
        expect(charB.getLoadState()).toBe("failed");
        expect(charB.getLoadTelemetry().errorKind).toBe("html_fallback");

        // Deterministic SPA fallback must NOT waste transient retries
        expect(fetchSpy).toHaveBeenCalledTimes(2);
      } finally {
        charA.dispose();
        charB.dispose();
      }
    });

    it("rejects invalid binary garbage, truncated buffers, and JSON responses with invalid_glb_header", async () => {
      const garbageBytes = new Uint8Array(64).fill(0xab);
      const shortBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00]); // valid magic but < 20 bytes

      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "application/octet-stream",
            body: garbageBytes,
          })
        )
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: shortBytes,
          })
        )
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ error: "not a glb" }),
          })
        );

      const cGarbage = new RiggedCharacter("/assets/models/characters/garbage.glb");
      const cShort = new RiggedCharacter("/assets/models/characters/short.glb");
      const cJson = new RiggedCharacter("/assets/models/characters/json.glb");

      try {
        expect(await cGarbage.waitForReady()).toBe(false);
        expect(cGarbage.getLoadState()).toBe("failed");
        expect(cGarbage.getLoadTelemetry().errorKind).toBe("invalid_glb_header");

        expect(await cShort.waitForReady()).toBe(false);
        expect(cShort.getLoadState()).toBe("failed");
        expect(cShort.getLoadTelemetry().errorKind).toBe("invalid_glb_header");

        expect(await cJson.waitForReady()).toBe(false);
        expect(cJson.getLoadState()).toBe("failed");
        expect(cJson.getLoadTelemetry().errorKind).toBe("invalid_glb_header");
      } finally {
        cGarbage.dispose();
        cShort.dispose();
        cJson.dispose();
      }
    });

    it("retries transient 5xx / network errors up to 2 times and succeeds when the 3rd attempt returns valid GLB", async () => {
      const realGlb = await readRealGlbArrayBuffer(CHARACTER_MODEL_URLS.woman_casual);
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValueOnce(new TypeError("Failed to fetch"))
        .mockResolvedValueOnce(
          makeMockResponse({
            ok: false,
            status: 503,
            contentType: "text/plain",
            body: "Service Unavailable",
          })
        )
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: realGlb,
          })
        );

      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.woman_casual, 1.72);
      try {
        expect(await char.waitForReady()).toBe(true);
        expect(fetchSpy).toHaveBeenCalledTimes(3);
        expect(char.getLoadState()).toBe("ready");
        expect(char.getLoadTelemetry().attempts).toBe(3);
        expect(char.getLoadTelemetry().errorKind).toBeNull();
      } finally {
        char.dispose();
      }
    });

    it("rejects decoded rigs with 0 meshes or degenerate height <= 0.1m as invalid_rig (GPU-01)", async () => {
      setCharacterTemplateLoader((url) => {
        if (url.includes("empty")) {
          return Promise.resolve(new THREE.Group());
        }
        const tinyGroup = new THREE.Group();
        tinyGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02)));
        return Promise.resolve(tinyGroup);
      });

      const emptyChar = new RiggedCharacter("/synthetic/empty.glb");
      const tinyChar = new RiggedCharacter("/synthetic/tiny.glb");
      try {
        expect(await emptyChar.waitForReady()).toBe(false);
        expect(emptyChar.getLoadState()).toBe("failed");
        expect(emptyChar.getLoadTelemetry().errorKind).toBe("invalid_rig");

        expect(await tinyChar.waitForReady()).toBe(false);
        expect(tinyChar.getLoadState()).toBe("failed");
        expect(tinyChar.getLoadTelemetry().errorKind).toBe("invalid_rig");
      } finally {
        emptyChar.dispose();
        tinyChar.dispose();
      }
    });

    it("records disposed error kind when disposed mid-load and preserves shared template geometries (GPU-07)", async () => {
      let resolvePending: ((group: THREE.Group) => void) | null = null;
      setCharacterTemplateLoader((url) => {
        if (url.includes("pending")) {
          return new Promise<THREE.Group>((resolve) => {
            resolvePending = resolve;
          });
        }
        return loadRealGlbFromDisk(url);
      });

      const pendingChar = new RiggedCharacter("/synthetic/pending.glb");
      const readyPromise = pendingChar.waitForReady();
      pendingChar.dispose();
      expect(await readyPromise).toBe(false);
      expect(pendingChar.getLoadState()).toBe("unloaded");
      expect(pendingChar.getLoadTelemetry().errorKind).toBe("disposed");
      resolvePending?.(new THREE.Group());

      // Verify GPU-07: disposing one actor does NOT dispose shared template BufferGeometries
      const scene = new THREE.Scene();
      const actorA = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      const actorB = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(actorA.root, actorB.root);

      try {
        expect(await actorA.waitForReady()).toBe(true);
        expect(await actorB.waitForReady()).toBe(true);

        let sharedGeoDisposedCount = 0;
        const sharedGeos = new Set<THREE.BufferGeometry>();
        actorB.root.traverse((obj) => {
          if (obj instanceof THREE.Mesh && !sharedGeos.has(obj.geometry)) {
            sharedGeos.add(obj.geometry);
            obj.geometry.addEventListener("dispose", () => {
              sharedGeoDisposedCount += 1;
            });
          }
        });
        expect(sharedGeos.size).toBeGreaterThan(0);

        actorA.dispose();
        expect(sharedGeoDisposedCount).toBe(0);

        // actorB remains completely renderable with intact finite bounds
        actorB.update(1 / 60, 0, true, false, "idle");
        const reportB = actorB.getRenderabilityReport();
        expect(reportB.rigReady).toBe(true);
        expect(reportB.failureReason).toBeNull();
        expect(reportB.hasFiniteWorldBounds).toBe(true);
      } finally {
        actorA.dispose();
        actorB.dispose();
      }
    });
  });

  describe("T006: RigRenderabilityReport strict audit", () => {
    it("distinguishes valid rig, hidden ancestor, zero scale, loading, and failed rigs", async () => {
      // 1. Failed rig
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        makeMockResponse({
          status: 200,
          contentType: "text/html",
          body: "<!DOCTYPE html><html></html>",
        })
      );
      const failedChar = new RiggedCharacter("/assets/models/characters/missing_html.glb");
      try {
        expect(await failedChar.waitForReady()).toBe(false);
        const failReport = failedChar.getRenderabilityReport();
        expect(failReport.rigReady).toBe(false);
        expect(failReport.loadState).toBe("failed");
        expect(failReport.meshCount).toBe(0);
        expect(failReport.hasFiniteWorldBounds).toBe(false);
        expect(failReport.failureReason).toBe("load_failed:html_fallback");
      } finally {
        failedChar.dispose();
      }

      // 2. Loading/unloaded rig before resolve
      let resolveDeferred: ((group: THREE.Group) => void) | null = null;
      const realTemplate = await loadRealGlbFromDisk(CHARACTER_MODEL_URLS.man_casual);
      setCharacterTemplateLoader(
        () =>
          new Promise<THREE.Group>((resolve) => {
            resolveDeferred = resolve;
          })
      );

      const scene = new THREE.Scene();
      const parentGroup = new THREE.Group();
      scene.add(parentGroup);

      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      parentGroup.add(char.root);

      try {
        const loadingReport = char.getRenderabilityReport();
        expect(loadingReport.rigReady).toBe(false);
        expect(loadingReport.loadState).toBe("loading");
        expect(loadingReport.failureReason).toBe("loading");

        // Resolve into valid rendered rig
        resolveDeferred?.(realTemplate);
        expect(await char.waitForReady()).toBe(true);
        char.update(1 / 60, 0, true, false, "idle");

        const validReport = char.getRenderabilityReport();
        expect(validReport.rigReady).toBe(true);
        expect(validReport.loadState).toBe("ready");
        expect(validReport.meshCount).toBeGreaterThan(0);
        expect(validReport.skinnedMeshCount).toBeGreaterThan(0);
        expect(validReport.visibleMeshCount).toBe(validReport.meshCount);
        expect(validReport.boneCount).toBeGreaterThan(30);
        expect(validReport.visibleAncestry).toBe(true);
        expect(validReport.nonZeroScale).toBe(true);
        expect(validReport.hasFiniteWorldBounds).toBe(true);
        expect(validReport.worldBoundsMin).not.toBeNull();
        expect(validReport.worldBoundsMax).not.toBeNull();
        expect(validReport.worldBoundsMax![1] - validReport.worldBoundsMin![1]).toBeGreaterThan(1.2);
        expect(validReport.failureReason).toBeNull();

        // 3. Hidden ancestor (`parent.visible = false`)
        parentGroup.visible = false;
        const hiddenReport = char.getRenderabilityReport();
        expect(hiddenReport.rigReady).toBe(true);
        expect(hiddenReport.visibleAncestry).toBe(false);
        expect(hiddenReport.visibleMeshCount).toBe(0);
        expect(hiddenReport.failureReason).toBe("hidden_ancestor");
        parentGroup.visible = true;

        // 4. Zero scale (`root.scale.set(0, 0, 0)`)
        char.root.scale.set(0, 0, 0);
        const zeroScaleReport = char.getRenderabilityReport();
        expect(zeroScaleReport.rigReady).toBe(true);
        expect(zeroScaleReport.nonZeroScale).toBe(false);
        expect(zeroScaleReport.hasFiniteWorldBounds).toBe(false);
        expect(zeroScaleReport.worldBoundsMin).toBeNull();
        expect(zeroScaleReport.worldBoundsMax).toBeNull();
        expect(zeroScaleReport.failureReason).toBe("zero_scale");

        // Restore scale -> valid again
        char.root.scale.set(1, 1, 1);
        expect(char.getRenderabilityReport().failureReason).toBeNull();
      } finally {
        char.dispose();
        const disposedReport = char.getRenderabilityReport();
        expect(disposedReport.rigReady).toBe(false);
        expect(disposedReport.loadState).toBe("unloaded");
        expect(disposedReport.failureReason).toBe("disposed");
      }
    });
  });

  describe("T017 / T019: Natural relaxed posture, stride quiescence, phase offset, gaze & swap retention", () => {
    beforeEach(() => {
      setCharacterTemplateLoader(loadRealGlbFromDisk);
    });

    it("drops idle arms naturally beside hips (not a 35-deg A-pose) with soft relaxed elbow bend across male & female rigs", async () => {
      const rigs: readonly CharacterModelKey[] = [
        "man_casual",
        "man_suit",
        "woman_casual",
        "woman_adventurer",
      ];

      for (const rigKey of rigs) {
        const scene = new THREE.Scene();
        const char = new RiggedCharacter(CHARACTER_MODEL_URLS[rigKey], 1.78);
        scene.add(char.root);
        try {
          expect(await char.waitForReady()).toBe(true);
          for (let i = 0; i < 30; i++) {
            char.update(1 / 60, 0, true, false, "idle");
          }
          char.root.updateMatrixWorld(true);

          const uaL = findBone(char.root, /^UpperArm\.?L$/i).getWorldPosition(new THREE.Vector3());
          const laL = findBone(char.root, /^LowerArm\.?L$/i).getWorldPosition(new THREE.Vector3());
          const haL = findBone(char.root, /^Hand\.?L$/i).getWorldPosition(new THREE.Vector3());
          const uaR = findBone(char.root, /^UpperArm\.?R$/i).getWorldPosition(new THREE.Vector3());
          const laR = findBone(char.root, /^LowerArm\.?R$/i).getWorldPosition(new THREE.Vector3());

          const upperDirL = laL.clone().sub(uaL).normalize();
          const upperDirR = laR.clone().sub(uaR).normalize();
          const lowerDirL = haL.clone().sub(laL).normalize();

          // Natural relaxed arm hang: close to vertical (-Y), far tighter than 35° A-pose splay (cos 35° = 0.819)
          expect(upperDirL.y).toBeLessThan(-0.94);
          expect(upperDirR.y).toBeLessThan(-0.94);
          expect(Math.abs(upperDirL.x)).toBeLessThan(0.28);
          expect(Math.abs(upperDirR.x)).toBeLessThan(0.28);

          // Subtle relaxed elbow bend (~0.16 rad) pointing forearm slightly forward (+Z)
          const elbowBendRad = Math.acos(THREE.MathUtils.clamp(upperDirL.dot(lowerDirL), -1, 1));
          expect(elbowBendRad).toBeGreaterThan(0.06);
          expect(elbowBendRad).toBeLessThan(0.45);
        } finally {
          char.dispose();
        }
      }
    });

    it("keeps legs strictly quiescent when stationary (speedMs < 0.14), drives smooth walk stride, and decelerates cleanly to rest", async () => {
      const scene = new THREE.Scene();
      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(char.root);

      try {
        expect(await char.waitForReady()).toBe(true);

        // Settle in stationary sub-threshold jitter (0.10 m/s < 0.14)
        for (let i = 0; i < 45; i++) {
          char.update(1 / 60, 0.1, true, false);
        }
        expect(char.getActionState()).toBe("idle");

        const sampleFootZ = (): number => {
          char.root.updateMatrixWorld(true);
          return findBone(char.root, /^Foot\.?L$/i).getWorldPosition(new THREE.Vector3()).z;
        };

        let minStationaryZ = Infinity;
        let maxStationaryZ = -Infinity;
        for (let i = 0; i < 60; i++) {
          char.update(1 / 60, 0.1, true, false);
          expect(char.getActionState()).toBe("idle");
          const z = sampleFootZ();
          minStationaryZ = Math.min(minStationaryZ, z);
          maxStationaryZ = Math.max(maxStationaryZ, z);
        }
        // Zero leg cycling while stationary (< 2 cm total drift over 1 full second)
        expect(maxStationaryZ - minStationaryZ).toBeLessThan(0.02);

        // Accelerate to walk (1.8 m/s) -> clear oscillating stride
        let minWalkZ = Infinity;
        let maxWalkZ = -Infinity;
        for (let i = 0; i < 90; i++) {
          char.update(1 / 60, 1.8, true, false);
          const z = sampleFootZ();
          minWalkZ = Math.min(minWalkZ, z);
          maxWalkZ = Math.max(maxWalkZ, z);
        }
        expect(char.getActionState()).toBe("walk");
        expect(maxWalkZ - minWalkZ).toBeGreaterThan(0.18);

        // Decelerate to 0 m/s -> settles smoothly back into idle quiescence
        for (let i = 0; i < 60; i++) {
          char.update(1 / 60, 0, true, false);
        }
        expect(char.getActionState()).toBe("idle");

        let minAfterStopZ = Infinity;
        let maxAfterStopZ = -Infinity;
        for (let i = 0; i < 45; i++) {
          char.update(1 / 60, 0, true, false);
          const z = sampleFootZ();
          minAfterStopZ = Math.min(minAfterStopZ, z);
          maxAfterStopZ = Math.max(maxAfterStopZ, z);
        }
        expect(maxAfterStopZ - minAfterStopZ).toBeLessThan(0.015);
      } finally {
        char.dispose();
      }
    });

    it("assigns distinct deterministic phase offsets across RiggedCharacter instances so crowds never move in lockstep", async () => {
      const scene = new THREE.Scene();
      const charA = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      const charB = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(charA.root, charB.root);

      try {
        expect(await charA.waitForReady()).toBe(true);
        expect(await charB.waitForReady()).toBe(true);

        expect(Math.abs(charA.getPhaseOffsetRad() - charB.getPhaseOffsetRad())).toBeGreaterThan(0.5);

        // Step both identically for 1 second
        for (let i = 0; i < 60; i++) {
          charA.update(1 / 60, 0, true, false, "idle");
          charB.update(1 / 60, 0, true, false, "idle");
        }
        charA.root.updateMatrixWorld(true);
        charB.root.updateMatrixWorld(true);

        const headQA = findBone(charA.root, /^Head$/i).quaternion.clone();
        const headQB = findBone(charB.root, /^Head$/i).quaternion.clone();
        const chestQA = findBone(charA.root, /^Chest$/i).quaternion.clone();
        const chestQB = findBone(charB.root, /^Chest$/i).quaternion.clone();

        const angleDiff = headQA.angleTo(headQB) + chestQA.angleTo(chestQB);
        expect(angleDiff).toBeGreaterThan(0.01);
      } finally {
        charA.dispose();
        charB.dispose();
      }
    });

    it("supports optional gazeOffset on update() to turn head/neck without rotating hips or root", async () => {
      const scene = new THREE.Scene();
      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.woman_casual, 1.72);
      scene.add(char.root);

      try {
        expect(await char.waitForReady()).toBe(true);

        // Establish neutral head orientation
        for (let i = 0; i < 30; i++) {
          char.update(1 / 60, 0, true, false, "idle");
        }
        char.root.updateMatrixWorld(true);
        const neutralHeadQ = findBone(char.root, /^Head$/i).getWorldQuaternion(new THREE.Quaternion());
        const neutralRootY = char.root.rotation.y;

        // Apply gazeOffset glance (+0.55 rad yaw, -0.18 rad pitch)
        for (let i = 0; i < 45; i++) {
          char.update(1 / 60, 0, true, false, "idle", { yawRad: 0.55, pitchRad: -0.18 });
        }
        char.root.updateMatrixWorld(true);
        const glancedHeadQ = findBone(char.root, /^Head$/i).getWorldQuaternion(new THREE.Quaternion());

        // Head/neck rotated substantially while root yaw stayed completely fixed
        expect(neutralHeadQ.angleTo(glancedHeadQ)).toBeGreaterThan(0.25);
        expect(char.root.rotation.y).toBe(neutralRootY);
      } finally {
        char.dispose();
      }
    });

    it("drives refined converse, sit_bench (zero foot sliding), and phone_glance with finite transforms & expanded SkinnedMesh bounds", async () => {
      const scene = new THREE.Scene();
      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.woman_casual, 1.72);
      scene.add(char.root);

      try {
        expect(await char.waitForReady()).toBe(true);

        const states: readonly CharacterActionState[] = ["converse", "sit_bench", "phone_glance"];
        for (const pose of states) {
          for (let i = 0; i < 45; i++) {
            char.update(1 / 60, 0, true, false, pose);
          }
          char.root.updateMatrixWorld(true);
          expect(char.getActionState()).toBe(pose);
          expect(assertAllBonesFinite(char.root)).toBeGreaterThan(30);

          const report = char.getRenderabilityReport();
          expect(report.rigReady).toBe(true);
          expect(report.hasFiniteWorldBounds).toBe(true);
          expect(report.failureReason).toBeNull();

          if (pose === "sit_bench") {
            // Verify zero foot sliding across an additional 45 frames while seated
            const footLStart = findBone(char.root, /^Foot\.?L$/i).getWorldPosition(new THREE.Vector3());
            const footRStart = findBone(char.root, /^Foot\.?R$/i).getWorldPosition(new THREE.Vector3());
            let maxFootDrift = 0;
            for (let i = 0; i < 45; i++) {
              char.update(1 / 60, 0, true, false, "sit_bench");
              char.root.updateMatrixWorld(true);
              const dL = findBone(char.root, /^Foot\.?L$/i)
                .getWorldPosition(new THREE.Vector3())
                .distanceTo(footLStart);
              const dR = findBone(char.root, /^Foot\.?R$/i)
                .getWorldPosition(new THREE.Vector3())
                .distanceTo(footRStart);
              maxFootDrift = Math.max(maxFootDrift, dL, dR);
            }
            expect(maxFootDrift).toBeLessThan(0.002);
          }

          if (pose === "phone_glance") {
            const hipsPos = findBone(char.root, /^Hips$/i).getWorldPosition(new THREE.Vector3());
            const handRPos = findBone(char.root, /^Hand\.?R$/i).getWorldPosition(new THREE.Vector3());
            expect(handRPos.y).toBeGreaterThan(hipsPos.y + 0.12);
          }
        }
      } finally {
        char.dispose();
      }
    });

    it("keeps existing ready rig mounted and renderable when swapModel fails, while recording telemetry error", async () => {
      const realGlb = await readRealGlbArrayBuffer(CHARACTER_MODEL_URLS.man_casual);
      setCharacterTemplateLoader(null);
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: realGlb,
          })
        )
        .mockResolvedValueOnce(
          makeMockResponse({
            status: 200,
            contentType: "text/html",
            body: "<!DOCTYPE html><html><body>404 Fallback</body></html>",
          })
        );

      const scene = new THREE.Scene();
      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(char.root);

      try {
        expect(await char.waitForReady()).toBe(true);
        const beforeReport = char.getRenderabilityReport();
        expect(beforeReport.rigReady).toBe(true);
        expect(beforeReport.failureReason).toBeNull();

        // Trigger failing swapModel (returns HTML fallback)
        char.swapModel("/assets/models/characters/broken_swap.glb");
        expect(await char.waitForReady()).toBe(true);

        // Existing ready rig MUST stay mounted, ready, and renderable!
        expect(char.isReady()).toBe(true);
        expect(char.getLoadState()).toBe("ready");
        expect(char.getModelUrl()).toBe(CHARACTER_MODEL_URLS.man_casual);
        expect(char.getLastSwapError()).not.toBeNull();

        const telemetry = char.getLoadTelemetry();
        expect(telemetry.state).toBe("ready");
        expect(telemetry.mountedModelUrl).toBe(CHARACTER_MODEL_URLS.man_casual);
        expect(telemetry.errorKind).toBe("html_fallback");
        expect(telemetry.errorMessage).not.toBeNull();

        const afterReport = char.getRenderabilityReport();
        expect(afterReport.rigReady).toBe(true);
        expect(afterReport.meshCount).toBe(beforeReport.meshCount);
        expect(afterReport.visibleMeshCount).toBe(beforeReport.visibleMeshCount);
        expect(afterReport.hasFiniteWorldBounds).toBe(true);
        expect(afterReport.failureReason).toBeNull();
      } finally {
        char.dispose();
      }
    });

    it("P1-01: rejects unrigged static human-sized Mesh GLB with zero SkinnedMeshes/bones as invalid_rig", async () => {
      setCharacterTemplateLoader(async () => {
        const unriggedGroup = new THREE.Group();
        const staticMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.5, 1.8, 0.35),
          new THREE.MeshStandardMaterial()
        );
        staticMesh.position.y = 0.9;
        unriggedGroup.add(staticMesh);
        return unriggedGroup;
      });

      const scene = new THREE.Scene();
      const char = new RiggedCharacter("/assets/models/characters/unrigged_box.glb", 1.78);
      scene.add(char.root);

      try {
        expect(await char.waitForReady()).toBe(false);
        expect(char.isReady()).toBe(false);
        expect(char.getLoadState()).toBe("failed");
        expect(char.getLoadTelemetry().errorKind).toBe("invalid_rig");
        const report = char.getRenderabilityReport();
        expect(report.rigReady).toBe(false);
        expect(report.skinnedMeshCount).toBe(0);
        expect(report.failureReason).toBe("load_failed:invalid_rig");
      } finally {
        char.dispose();
      }
    });

    it("P1-03: aborts and evicts stalled character requests on dispose/timeout so Retry Launch performs a fresh load", async () => {
      const realGlb = await readRealGlbArrayBuffer(CHARACTER_MODEL_URLS.man_casual);
      setCharacterTemplateLoader(null);
      setCharacterFetchTimeoutForTests(80);

      let fetchCalls = 0;
      vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
        fetchCalls += 1;
        if (fetchCalls === 1) {
          // Simulate a stalled network request that never resolves unless aborted
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new Error("AbortError: stalled request cancelled"));
            });
          });
        }
        return Promise.resolve(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: realGlb,
          })
        );
      });

      const char1 = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      // Dispose mid-flight before the stalled request settles (simulating timeout / Retry Launch teardown)
      await new Promise((r) => setTimeout(r, 15));
      char1.dispose();
      expect(fetchCalls).toBe(1);

      const scene = new THREE.Scene();
      const char2 = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(char2.root);
      try {
        expect(await char2.waitForReady()).toBe(true);
        expect(fetchCalls).toBe(2);
        expect(char2.getRenderabilityReport().rigReady).toBe(true);
        expect(char2.getRenderabilityReport().skinnedMeshCount).toBeGreaterThan(0);
      } finally {
        char2.dispose();
        setCharacterFetchTimeoutForTests(null);
      }
    });

    it("P1-01 (strict): rejects decoy unrelated humanoid bones and unbound SkinnedMesh shells with cached bounds", async () => {
      // A: Non-humanoid SkinnedMesh skeleton + detached decoy humanoid bones must be rejected
      setCharacterTemplateLoader(async () => {
        const fakeGroup = new THREE.Group();
        const geo = new THREE.BoxGeometry(0.5, 1.8, 0.35);
        const count = geo.getAttribute("position").count;
        const sw = new Float32Array(count * 4);
        const si = new Uint16Array(count * 4);
        for (let i = 0; i < count; i++) {
          sw[i * 4] = 1;
        }
        geo.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
        geo.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));

        const dummyBones = Array.from({ length: 6 }, (_, idx) => {
          const b = new THREE.Bone();
          b.name = `PropJoint_${idx}`;
          return b;
        });
        const skeleton = new THREE.Skeleton(dummyBones);
        const skinned = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
        skinned.position.y = 0.9;
        skinned.add(dummyBones[0]!);
        skinned.bind(skeleton);
        fakeGroup.add(skinned);

        // Add unrelated decoy bones with humanoid names NOT bound to skinned.skeleton
        for (const decoyName of ["Hips", "Spine", "UpperArmL", "UpperLegL", "Head", "Chest"]) {
          const decoy = new THREE.Bone();
          decoy.name = decoyName;
          fakeGroup.add(decoy);
        }
        return fakeGroup;
      });

      const scene = new THREE.Scene();
      const char = new RiggedCharacter("/assets/models/characters/decoy_bones.glb", 1.78);
      scene.add(char.root);
      try {
        expect(await char.waitForReady()).toBe(false);
        expect(char.getLoadState()).toBe("failed");
        expect(char.getLoadTelemetry().errorKind).toBe("invalid_rig");
      } finally {
        char.dispose();
      }

      // B: Unbound SkinnedMesh with pre-populated cached boundingBox must fail inspectObjectRenderability
      const unboundGroup = new THREE.Group();
      const unboundGeo = new THREE.BoxGeometry(0.5, 1.8, 0.35);
      const unboundMesh = new THREE.SkinnedMesh(unboundGeo, new THREE.MeshStandardMaterial());
      unboundMesh.boundingBox = new THREE.Box3(
        new THREE.Vector3(-0.3, 0, -0.2),
        new THREE.Vector3(0.3, 1.8, 0.2)
      );
      unboundGroup.add(unboundMesh);
      scene.add(unboundGroup);
      const inspection = inspectObjectRenderability(unboundGroup, scene);
      expect(inspection.skinnedMeshCount).toBe(0);
      expect(inspection.visibleSkinnedMeshCount).toBe(0);
      expect(inspection.rigValid).toBe(false);
      expect(inspection.renderedCandidate).toBe(false);
    });

    it("P1-02 (live root): clearing player root immediately reports 0 live meshes and failureReason no_meshes", async () => {
      const scene = new THREE.Scene();
      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(char.root);
      try {
        expect(await char.waitForReady()).toBe(true);
        const before = char.getRenderabilityReport();
        expect(before.skinnedMeshCount).toBeGreaterThan(0);
        expect(before.visibleSkinnedMeshCount).toBeGreaterThan(0);
        expect(before.failureReason).toBeNull();

        char.root.clear();
        const after = char.getRenderabilityReport();
        expect(after.meshCount).toBe(0);
        expect(after.skinnedMeshCount).toBe(0);
        expect(after.visibleMeshCount).toBe(0);
        expect(after.visibleSkinnedMeshCount).toBe(0);
        expect(after.hasFiniteWorldBounds).toBe(false);
        expect(after.failureReason).toBe("no_meshes");
      } finally {
        char.dispose();
      }
    });

    it("P1-03 (body stall): aborts and times out native locked ReadableStream body without unhandled rejections on timeout or disposal", async () => {
      const realGlb = await readRealGlbArrayBuffer(CHARACTER_MODEL_URLS.man_casual);
      setCharacterTemplateLoader(null);
      setCharacterFetchTimeoutForTests(45);

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      process.on("unhandledRejection", onUnhandledRejection);

      let fetchCalls = 0;
      vi.spyOn(globalThis, "fetch").mockImplementation(() => {
        fetchCalls += 1;
        if (fetchCalls <= 4) {
          // Real WHATWG Response with a hung ReadableStream: response.arrayBuffer() natively locks response.body!
          const hungStream = new ReadableStream<Uint8Array>({
            start() {
              // Never enqueues or closes
            },
          });
          return Promise.resolve(
            new Response(hungStream, {
              status: 200,
              headers: { "content-type": "model/gltf-binary" },
            })
          );
        }
        return Promise.resolve(
          makeMockResponse({
            status: 200,
            contentType: "model/gltf-binary",
            body: realGlb,
          })
        );
      });

      try {
        // 1. Timeout aborts hung native locked ReadableStream across all 3 attempts with 0 unhandled rejections
        const charTimeout = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
        try {
          expect(await charTimeout.waitForReady()).toBe(false);
          expect(charTimeout.getLoadState()).toBe("failed");
          expect(charTimeout.getLoadTelemetry().errorKind).toBe("network");
        } finally {
          charTimeout.dispose();
        }

        // 2. Mid-body disposal aborts hung native locked ReadableStream with 0 unhandled rejections
        const charDispose = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
        await new Promise((r) => setTimeout(r, 15));
        charDispose.dispose();
        await new Promise((r) => setTimeout(r, 30));

        // 3. Subsequent load recovers cleanly once body delivers valid GLB
        const charRecovered = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
        try {
          expect(await charRecovered.waitForReady()).toBe(true);
          expect(charRecovered.getRenderabilityReport().visibleSkinnedMeshCount).toBeGreaterThan(0);
        } finally {
          charRecovered.dispose();
        }

        await new Promise((r) => setTimeout(r, 20));
        expect(unhandledRejections).toEqual([]);
      } finally {
        process.off("unhandledRejection", onUnhandledRejection);
        setCharacterFetchTimeoutForTests(null);
      }
    });
  });

  describe("M21-M23: Smooth PBR shading, body proportions, campus role styling & bicycle/shuttle poses", () => {
    beforeEach(() => {
      setCharacterTemplateLoader(loadRealGlbFromDisk);
    });

    it("applies smooth shading and module-cached woven fabric / skin micro-detail PBR textures across SkinnedMeshes", async () => {
      const scene = new THREE.Scene();
      const charA = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      const charB = new RiggedCharacter(CHARACTER_MODEL_URLS.woman_casual, 1.72);
      scene.add(charA.root, charB.root);

      try {
        expect(await charA.waitForReady()).toBe(true);
        expect(await charB.waitForReady()).toBe(true);

        const inspectMaterials = (root: THREE.Object3D) => {
          let clothMat: THREE.MeshStandardMaterial | null = null;
          let skinMat: THREE.MeshStandardMaterial | null = null;
          let totalStdMats = 0;

          root.traverse((obj) => {
            if (!(obj instanceof THREE.SkinnedMesh)) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
              totalStdMats += 1;
              expect(mat.flatShading).toBe(false);
              if (/skin/i.test(mat.name) && !skinMat) {
                skinMat = mat;
              } else if (!/skin|hair|eye|eyebrow|gold/i.test(mat.name) && !clothMat) {
                clothMat = mat;
              }
            }
          });
          return { clothMat, skinMat, totalStdMats };
        };

        const matsA = inspectMaterials(charA.root);
        const matsB = inspectMaterials(charB.root);

        expect(matsA.totalStdMats).toBeGreaterThan(2);
        expect(matsA.clothMat).not.toBeNull();
        expect(matsA.skinMat).not.toBeNull();
        expect(matsB.clothMat).not.toBeNull();
        expect(matsB.skinMat).not.toBeNull();

        // Both cloth and skin carry cached procedural roughness + bump micro-textures even in Node/Vitest
        expect(matsA.clothMat!.roughnessMap).not.toBeNull();
        expect(matsA.clothMat!.bumpMap).not.toBeNull();
        expect(matsA.clothMat!.roughness).toBeGreaterThanOrEqual(0.8);
        expect(matsA.skinMat!.roughnessMap).not.toBeNull();
        expect(matsA.skinMat!.bumpMap).not.toBeNull();
        expect(matsA.skinMat!.roughness).toBeGreaterThanOrEqual(0.7);

        // Textures are cached once at module level and shared cleanly across independent character instances
        expect(matsA.clothMat!.roughnessMap).toBe(matsB.clothMat!.roughnessMap);
        expect(matsA.clothMat!.bumpMap).toBe(matsB.clothMat!.bumpMap);
        expect(matsA.skinMat!.roughnessMap).toBe(matsB.skinMat!.roughnessMap);
        expect(matsA.skinMat!.bumpMap).toBe(matsB.skinMat!.bumpMap);
      } finally {
        charA.dispose();
        charB.dispose();
      }
    });

    it("clamps setBodyProportions safely to [0.93..1.08] x [0.94..1.08], keeps feet grounded at y=0, and delegates via PlayerAvatar", async () => {
      const scene = new THREE.Scene();
      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_casual, 1.78);

      try {
        // Test pre-load clamping and NaN/Infinity safety
        avatar.setBodyProportions(0.5, 2.5);
        expect(avatar.getBodyProportions()).toEqual({
          heightScale: BODY_HEIGHT_SCALE_MIN,
          shoulderScale: BODY_SHOULDER_SCALE_MAX,
        });

        expect(await avatar.waitForRigReady()).toBe(true);
        avatar.update(1 / 60, new THREE.Vector3(0, 0, 0), 0, 0, false, true, true);
        const shortReport = avatar.getRenderabilityReport();
        expect(shortReport.failureReason).toBeNull();
        expect(shortReport.hasFiniteWorldBounds).toBe(true);
        const shortHeight = shortReport.worldBoundsMax![1] - shortReport.worldBoundsMin![1];
        expect(Math.abs(shortReport.worldBoundsMin![1])).toBeLessThan(0.08);

        // Clamp upper height + lower shoulder
        avatar.setBodyProportions(1.9, 0.4);
        expect(avatar.getBodyProportions()).toEqual({
          heightScale: BODY_HEIGHT_SCALE_MAX,
          shoulderScale: BODY_SHOULDER_SCALE_MIN,
        });
        avatar.update(1 / 60, new THREE.Vector3(0, 0, 0), 0, 0, false, true, true);
        const tallReport = avatar.getRenderabilityReport();
        expect(tallReport.failureReason).toBeNull();
        expect(tallReport.hasFiniteWorldBounds).toBe(true);
        const tallHeight = tallReport.worldBoundsMax![1] - tallReport.worldBoundsMin![1];
        expect(Math.abs(tallReport.worldBoundsMin![1])).toBeLessThan(0.08);
        expect(tallHeight).toBeGreaterThan(shortHeight + 0.15);

        // Non-finite inputs safely revert to neutral 1.0 proportions
        avatar.setBodyProportions(Number.NaN, Number.POSITIVE_INFINITY);
        expect(avatar.getBodyProportions()).toEqual({ heightScale: 1.0, shoulderScale: 1.0 });
      } finally {
        avatar.dispose(scene);
      }
    });

    it("applies tasteful campus role wardrobe styling across all 8 roles without tinting skin/hair/eyes", async () => {
      const allRoles: readonly CampusRoleStyle[] = [
        "student",
        "lecturer",
        "professor",
        "nurse",
        "coach",
        "shuttle_driver",
        "cafeteria_staff",
        "admin_staff",
      ];

      const scene = new THREE.Scene();
      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_suit, 1.78);

      try {
        expect(await avatar.waitForRigReady()).toBe(true);

        const findMaterial = (root: THREE.Object3D, meshPattern: RegExp, matPattern: RegExp) => {
          let found: THREE.MeshStandardMaterial | null = null;
          root.traverse((obj) => {
            if (found || !(obj instanceof THREE.Mesh) || !meshPattern.test(obj.name)) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial && matPattern.test(m.name)) {
                found = m;
                return;
              }
            }
          });
          return found;
        };

        const skinBefore = findMaterial(avatar.group, /Head/i, /^Skin$/i)!.color.clone();
        const hairBefore = findMaterial(avatar.group, /Head/i, /^Hair$/i)!.color.clone();
        const eyeBefore = findMaterial(avatar.group, /Head/i, /^Eye$/i)!.color.clone();

        const roleTopColors = new Map<CampusRoleStyle, THREE.Color>();
        for (const role of allRoles) {
          avatar.applyCampusRoleStyling(role);
          expect(avatar.getCampusRole()).toBe(role);

          // Skin, hair, and eye materials must stay completely untouched
          expect(findMaterial(avatar.group, /Head/i, /^Skin$/i)!.color.equals(skinBefore)).toBe(true);
          expect(findMaterial(avatar.group, /Head/i, /^Hair$/i)!.color.equals(hairBefore)).toBe(true);
          expect(findMaterial(avatar.group, /Head/i, /^Eye$/i)!.color.equals(eyeBefore)).toBe(true);

          const bodySuit = findMaterial(avatar.group, /Body/i, /^Suit$/i)!;
          expect(bodySuit.roughness).toBeGreaterThanOrEqual(0.76);
          expect(bodySuit.metalness).toBeLessThanOrEqual(0.05);
          roleTopColors.set(role, bodySuit.color.clone());
        }

        // Nurse top should be crisp clinical light tone; lecturer blazer darker tailored navy
        const nurseHsl = { h: 0, s: 0, l: 0 };
        const lecturerHsl = { h: 0, s: 0, l: 0 };
        roleTopColors.get("nurse")!.getHSL(nurseHsl, THREE.SRGBColorSpace);
        roleTopColors.get("lecturer")!.getHSL(lecturerHsl, THREE.SRGBColorSpace);
        expect(nurseHsl.l).toBeGreaterThan(0.75);
        expect(lecturerHsl.l).toBeLessThan(0.45);

        // Re-applying nurse after cycling other roles yields identical RGB (zero color compounding)
        avatar.applyCampusRoleStyling("nurse");
        const nurseRepeat = findMaterial(avatar.group, /Body/i, /^Suit$/i)!.color.clone();
        expect(nurseRepeat.r).toBeCloseTo(roleTopColors.get("nurse")!.r, 5);
        expect(nurseRepeat.g).toBeCloseTo(roleTopColors.get("nurse")!.g, 5);
        expect(nurseRepeat.b).toBeCloseTo(roleTopColors.get("nurse")!.b, 5);

        // Shuttle operator styling persists cleanly across swapModel onto worker rig (emerald vest/cap accent)
        avatar.applyCampusRoleStyling("shuttle_driver");
        avatar.swapModel(CHARACTER_MODEL_URLS.man_worker);
        expect(await avatar.waitForRigReady()).toBe(true);
        const vestMat = findMaterial(avatar.group, /Body/i, /Worker_Vest/i)!;
        expect(vestMat.color.g).toBeGreaterThan(vestMat.color.r);
      } finally {
        avatar.dispose(scene);
      }
    });

    it("drives ride_bicycle with live pedaling leg cycle (standalone + mounted IK) and hands on swept handlebars", async () => {
      const scene = new THREE.Scene();
      const char = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
      scene.add(char.root);

      try {
        expect(await char.waitForReady()).toBe(true);

        // 1. Standalone ride_bicycle: speedMs = 5.5 drives active live opposing crank pedaling
        let minFootLY = Infinity;
        let maxFootLY = -Infinity;
        let maxAntiPhaseDiff = 0;
        for (let i = 0; i < 90; i++) {
          char.update(1 / 60, 5.5, true, false, "ride_bicycle");
          char.root.updateMatrixWorld(true);
          const fLY = findBone(char.root, /^Foot\.?L$/i).getWorldPosition(new THREE.Vector3()).y;
          const fRY = findBone(char.root, /^Foot\.?R$/i).getWorldPosition(new THREE.Vector3()).y;
          minFootLY = Math.min(minFootLY, fLY);
          maxFootLY = Math.max(maxFootLY, fLY);
          maxAntiPhaseDiff = Math.max(maxAntiPhaseDiff, Math.abs(fLY - fRY));
        }
        expect(char.getActionState()).toBe("ride_bicycle");
        expect(assertAllBonesFinite(char.root)).toBeGreaterThan(30);
        expect(maxFootLY - minFootLY).toBeGreaterThan(0.1);
        expect(maxAntiPhaseDiff).toBeGreaterThan(0.1);
        expect(char.getRenderabilityReport().failureReason).toBeNull();
      } finally {
        char.dispose();
      }

      // 2. Mounted ride_bicycle IK on a commuter bicycle rig
      const bikeGroup = new THREE.Group();
      bikeGroup.position.set(18, 0.2, -30);
      const seatAnchor = new THREE.Object3D();
      seatAnchor.position.set(0, 0.88, 0.16);
      seatAnchor.rotation.y = Math.PI;
      bikeGroup.add(seatAnchor);

      const leftGrip = new THREE.Object3D();
      leftGrip.position.set(-0.29, 1.04, -0.36);
      bikeGroup.add(leftGrip);
      const rightGrip = new THREE.Object3D();
      rightGrip.position.set(0.29, 1.04, -0.36);
      bikeGroup.add(rightGrip);

      const leftPedal = new THREE.Object3D();
      leftPedal.position.set(-0.15, 0.34, 0.02);
      bikeGroup.add(leftPedal);
      const rightPedal = new THREE.Object3D();
      rightPedal.position.set(0.15, 0.34, 0.02);
      bikeGroup.add(rightPedal);

      scene.add(bikeGroup);
      bikeGroup.updateMatrixWorld(true);

      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.woman_casual, 1.72);
      try {
        expect(await avatar.waitForRigReady()).toBe(true);

        const baseTargets: CharacterMountedSeatTargets = {
          seatId: "h12-bicycle:rider",
          pose: "ride_bicycle",
          seatAnchor,
          leftGripTarget: leftGrip,
          rightGripTarget: rightGrip,
          leftFootpegTarget: leftPedal,
          rightFootpegTarget: rightPedal,
          steerAngleRad: 0.08,
          speedMs: 5.2,
          wheelSpeedMs: 5.2,
          braking: false,
          throttle: 0.65,
          leanRad: 0.04,
          openCabin: true,
          cameraView: "vehicle_chase",
        };

        let minMountedFootY = Infinity;
        let maxMountedFootY = -Infinity;
        for (let i = 0; i < 75; i++) {
          avatar.updateMounted(1 / 60, baseTargets);
          const fLY = findBone(avatar.group, /^Foot\.?L$/i).getWorldPosition(new THREE.Vector3()).y;
          minMountedFootY = Math.min(minMountedFootY, fLY);
          maxMountedFootY = Math.max(maxMountedFootY, fLY);
        }

        const diag = avatar.getDiagnostics();
        expect(diag.mounted).toBe(true);
        expect(diag.activeState).toBe("ride_bicycle");
        expect(diag.saddleErrorM!).toBeLessThanOrEqual(0.06);
        expect(diag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diag.rightWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(maxMountedFootY - minMountedFootY).toBeGreaterThan(0.14);
      } finally {
        avatar.dispose(scene);
      }
    });

    it("drives sit_shuttle with relaxed 90-deg seated passenger posture, gentle glance turns, and no forced helmet", async () => {
      const scene = new THREE.Scene();
      const shuttle = new THREE.Group();
      shuttle.position.set(45, 0.4, 80);

      const seatAnchor = new THREE.Object3D();
      seatAnchor.position.set(0.42, 0.72, 0.25);
      seatAnchor.rotation.y = Math.PI;
      shuttle.add(seatAnchor);

      const leftLap = new THREE.Object3D();
      leftLap.position.set(0.24, 0.84, -0.02);
      shuttle.add(leftLap);
      const rightRail = new THREE.Object3D();
      rightRail.position.set(0.62, 0.94, -0.08);
      shuttle.add(rightRail);

      const leftFloor = new THREE.Object3D();
      leftFloor.position.set(0.3, 0.22, -0.22);
      shuttle.add(leftFloor);
      const rightFloor = new THREE.Object3D();
      rightFloor.position.set(0.54, 0.22, -0.22);
      shuttle.add(rightFloor);

      scene.add(shuttle);
      shuttle.updateMatrixWorld(true);

      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.woman_formal, 1.72);
      try {
        expect(await avatar.waitForRigReady()).toBe(true);

        const shuttleTargets: CharacterMountedSeatTargets = {
          seatId: "h12-shuttle:passenger-1",
          pose: "sit_shuttle",
          seatAnchor,
          leftGripTarget: leftLap,
          rightGripTarget: rightRail,
          leftFootpegTarget: leftFloor,
          rightFootpegTarget: rightFloor,
          steerAngleRad: 0.05,
          speedMs: 8.5,
          braking: false,
          throttle: 0.4,
          leanRad: 0,
          openCabin: true,
          cameraView: "shuttle_passenger",
        };

        avatar.updateMounted(1 / 60, shuttleTargets);
        const headQStart = findBone(avatar.group, /^Head$/i).quaternion.clone();

        // Advance 2.0 seconds of riding so gentle sightseeing glance turns evolve
        let maxHeadAngle = 0;
        for (let i = 0; i < 120; i++) {
          avatar.updateMounted(1 / 60, shuttleTargets);
          const q = findBone(avatar.group, /^Head$/i).quaternion;
          maxHeadAngle = Math.max(maxHeadAngle, headQStart.angleTo(q));
        }

        const diag = avatar.getDiagnostics();
        expect(diag.mounted).toBe(true);
        expect(diag.activeState).toBe("sit_shuttle");
        expect(diag.visibleAncestry).toBe(true);
        expect(diag.saddleErrorM!).toBeLessThanOrEqual(0.06);
        expect(maxHeadAngle).toBeGreaterThan(0.06);
        // Open-canopy shuttle passenger should NOT have a motorcycle helmet auto-equipped
        expect(avatar.getActiveAccessories()).not.toContain("helmet");

        // Verify standalone evaluateTargetPose("sit_shuttle") + clean dismount back to idle
        avatar.update(1 / 60, new THREE.Vector3(48, 0, 82), 0.3, 0, false, true, true);
        expect(avatar.getDiagnostics().mounted).toBe(false);
        expect(avatar.getDiagnostics().activeState).toBe("idle");
      } finally {
        avatar.dispose(scene);
      }
    });
  });
});
