import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "../packages/engine/node_modules/three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getH12World, sampleTerrainHeight } from "@h12/content";
import {
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
} from "../packages/engine/src/entities/RiggedCharacter";
import { NpcAndTrafficSystem } from "../packages/engine/src/entities/NpcAndTrafficSystem";
import { inspectObjectRenderability } from "../packages/engine/src/entities/population/PopulationDirector";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../apps/web/public");

async function loadRealGlbFromDisk(modelUrl: string): Promise<THREE.Group> {
  const relPath = modelUrl.replace(/^\/+/, "");
  const fullPath = path.join(PUBLIC_ROOT, relPath);
  const fileBuffer = await fs.readFile(fullPath);
  const arrayBuffer = fileBuffer.buffer.slice(
    fileBuffer.byteOffset,
    fileBuffer.byteOffset + fileBuffer.byteLength
  );
  return parseCharacterGlbBuffer(arrayBuffer);
}

/**
 * Constructs the default third-person opening camera matching `CameraController`
 * (`yaw = 0.25`, `pitch = 0.22`, `dist = 4.8`, `fov = 62`, `aspect = 16/9`) at spawn `[224.43, y, 311.2]`.
 */
function createDefaultOpeningCamera(
  spawnPoint: readonly [number, number, number],
  yawOffsetRad = 0
): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.15, 2200);
  const sx = spawnPoint[0];
  const sz = spawnPoint[2];
  const sy = sampleTerrainHeight(sx, sz);

  const yaw = 0.25 + yawOffsetRad;
  const pitch = 0.22;
  const dist = 4.8;
  const pivot = new THREE.Vector3(sx, sy + 1.55, sz);
  const offset = new THREE.Vector3(
    Math.sin(yaw) * Math.cos(pitch) * dist,
    Math.sin(pitch) * dist,
    Math.cos(yaw) * Math.cos(pitch) * dist
  );

  camera.position.copy(pivot).add(offset);
  camera.lookAt(pivot);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return camera;
}

describe("NPC Visibility & 12-Stage Renderability Pipeline (T005, T006, T008, T009)", () => {
  afterEach(() => {
    setCharacterTemplateLoader(null);
    clearCharacterTemplateCache();
    vi.restoreAllMocks();
  });

  it("never counts an empty visible THREE.Group with zero meshes as a rendered candidate (T008)", () => {
    const scene = new THREE.Scene();
    const emptyGroup = new THREE.Group();
    emptyGroup.name = "EmptyFakeNpc";
    emptyGroup.visible = true;
    emptyGroup.position.set(220, 0, 300);
    scene.add(emptyGroup);

    const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.15, 500);
    camera.position.set(220, 2, 310);
    camera.lookAt(220, 1, 300);
    camera.updateMatrixWorld(true);

    const inspection = inspectObjectRenderability(emptyGroup, scene, camera);
    expect(inspection.sceneAttached).toBe(true);
    expect(inspection.ancestorVisible).toBe(true);
    expect(inspection.meshCount).toBe(0);
    expect(inspection.visibleMeshCount).toBe(0);
    expect(inspection.hasFiniteBounds).toBe(false);
    expect(inspection.rigValid).toBe(false);
    expect(inspection.inCameraFrustum).toBe(false);
    expect(inspection.renderedCandidate).toBe(false);
    expect(inspection.reason).toBe("zero_meshes_or_invalid_bounds");
  });

  it("accurately flags hidden ancestor, zero scale, detached node, and valid SkinnedMesh inside vs outside camera frustum (T006)", async () => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);

    const scene = new THREE.Scene();
    const parentGroup = new THREE.Group();
    parentGroup.position.set(0, 0, -10);
    scene.add(parentGroup);

    const character = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
    parentGroup.add(character.root);

    try {
      expect(await character.waitForReady()).toBe(true);
      character.update(1 / 60, 0, true, false, "idle");

      const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.15, 500);
      camera.position.set(0, 1.6, 0);
      camera.lookAt(0, 1.0, -10);
      camera.updateMatrixWorld(true);

      // 1. Valid attached SkinnedMesh inside camera frustum
      const inView = inspectObjectRenderability(character.root, scene, camera);
      expect(inView.sceneAttached).toBe(true);
      expect(inView.ancestorVisible).toBe(true);
      expect(inView.hasValidScale).toBe(true);
      expect(inView.meshCount).toBeGreaterThan(0);
      expect(inView.skinnedMeshCount).toBeGreaterThan(0);
      expect(inView.visibleMeshCount).toBeGreaterThan(0);
      expect(inView.hasFiniteBounds).toBe(true);
      expect(inView.worldBoxHeightM).toBeGreaterThan(0.2);
      expect(inView.worldBoxHeightM).toBeLessThan(3.5);
      expect(inView.rigValid).toBe(true);
      expect(inView.inCameraFrustum).toBe(true);
      expect(inView.renderedCandidate).toBe(true);
      expect(inView.reason).toBe("visible_in_frustum");

      // 2. Same valid SkinnedMesh rotated completely behind camera -> outside frustum
      camera.lookAt(0, 1.0, 20);
      camera.updateMatrixWorld(true);
      const offscreen = inspectObjectRenderability(character.root, scene, camera);
      expect(offscreen.rigValid).toBe(true);
      expect(offscreen.renderedCandidate).toBe(true);
      expect(offscreen.inCameraFrustum).toBe(false);
      expect(offscreen.reason).toBe("offscreen_outside_frustum");

      // Restore camera facing character
      camera.lookAt(0, 1.0, -10);
      camera.updateMatrixWorld(true);

      // 3. Hidden ancestor -> flagged as ancestor_hidden
      parentGroup.visible = false;
      const hidden = inspectObjectRenderability(character.root, scene, camera);
      expect(hidden.sceneAttached).toBe(true);
      expect(hidden.ancestorVisible).toBe(false);
      expect(hidden.visibleMeshCount).toBe(0);
      expect(hidden.renderedCandidate).toBe(false);
      expect(hidden.reason).toBe("ancestor_hidden");
      parentGroup.visible = true;

      // 4. Zero scale -> invalid bounds & rigValid false
      parentGroup.scale.set(0, 0, 0);
      const zeroScale = inspectObjectRenderability(character.root, scene, camera);
      expect(zeroScale.hasValidScale).toBe(false);
      expect(zeroScale.rigValid).toBe(false);
      expect(zeroScale.renderedCandidate).toBe(false);
      expect(zeroScale.reason).toBe("zero_meshes_or_invalid_bounds");
      parentGroup.scale.set(1, 1, 1);

      // 5. Detached from scene -> sceneAttached false & renderedCandidate false
      scene.remove(parentGroup);
      const detached = inspectObjectRenderability(character.root, scene, camera);
      expect(detached.sceneAttached).toBe(false);
      expect(detached.renderedCandidate).toBe(false);
      expect(detached.reason).toBe("zero_meshes_or_invalid_bounds");
    } finally {
      character.dispose();
    }
  });

  it("reports zero loaded/visible pedestrians, exact failedUrls, and ok=false when character GLBs fail, then recovers on retry (T005, T008)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const worldData = getH12World();
    const scene = new THREE.Scene();

    let shouldFail = true;
    setCharacterTemplateLoader(async (modelUrl) => {
      if (shouldFail) {
        throw new Error(`HTTP 404 Not Found: ${modelUrl}`);
      }
      return loadRealGlbFromDisk(modelUrl);
    });

    const system = new NpcAndTrafficSystem(scene, worldData, 16, 0);
    const spawnPos = new THREE.Vector3(
      worldData.spawnPoint[0],
      sampleTerrainHeight(worldData.spawnPoint[0], worldData.spawnPoint[2]),
      worldData.spawnPoint[2]
    );
    const defaultCamera = createDefaultOpeningCamera(worldData.spawnPoint);

    try {
      const readiness = await system.waitForFocalPopulationReady({
        minStoryNpcs: 4,
        minPedestrians: 4,
        timeoutMs: 3000,
      });

      expect(readiness.ok).toBe(false);
      expect(readiness.timedOut).toBe(false);
      expect(readiness.storyReady).toBe(0);
      expect(readiness.storyFailed).toBe(4);
      expect(readiness.pedestriansReady).toBe(0);
      expect(readiness.pedestriansFailed).toBeGreaterThanOrEqual(4);
      expect(readiness.failedUrls.length).toBeGreaterThan(0);
      expect(readiness.failedUrls).toContain(CHARACTER_MODEL_URLS.man_casual);
      expect(readiness.errors.some((e) => e.includes("HTTP 404"))).toBe(true);

      // Step simulation and verify NO fake visibility counts leak through any summary API
      system.update(1 / 60, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });

      const activeSummary = system.getActiveSummary(spawnPos);
      expect(activeSummary.loadedPedestrians).toBe(0);
      expect(activeSummary.loadedStoryNpcs).toBe(0);
      expect(activeSummary.visiblePedestrians).toBe(0);
      expect(activeSummary.nearbyPedestrians).toBe(0);
      expect(activeSummary.failedCharacters).toBeGreaterThan(0);

      const scheduleSummary = system.getCampusScheduleSummary(spawnPos);
      expect(scheduleSummary.visibleCount).toBe(0);
      expect(scheduleSummary.distinctActivities).toBe(0);

      const report = system.getPopulationPipelineReport(defaultCamera, spawnPos);
      expect(report.decoded).toBe(0);
      expect(report.rigValid).toBe(0);
      expect(report.renderedCandidates).toBe(0);
      expect(report.loadedNearby60m).toBe(0);
      expect(report.loadedStoryNpcs).toBe(0);
      expect(report.failedCount).toBe(report.configured);
      expect(report.reasonBreakdown.load_failed).toBe(report.configured);
      expect(report.presetFloorMet).toBe(false);

      // Now restore loader and verify retryFailedCharacters() recovers cleanly
      shouldFail = false;
      clearCharacterTemplateCache();
      const recovered = await system.retryFailedCharacters();
      expect(recovered.ok).toBe(true);
      expect(recovered.storyReady).toBe(4);
      expect(recovered.storyFailed).toBe(0);
      expect(recovered.pedestriansReady).toBeGreaterThanOrEqual(8);
      expect(recovered.failedUrls).toEqual([]);

      system.update(1 / 60, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      const recoveredReport = system.getPopulationPipelineReport(defaultCamera, spawnPos);
      expect(recoveredReport.failedCount).toBe(0);
      expect(recoveredReport.loadedNearby60m).toBeGreaterThanOrEqual(8);
      expect(recoveredReport.presetFloorMet).toBe(true);
    } finally {
      system.dispose(scene);
    }
  }, 30_000);

  it("loads real bundled CC0 GLBs cleanly with >= 8 nearby adults and >= 4 visible in initial camera sweep (T009)", async () => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);

    const worldData = getH12World();
    const spawnPos = new THREE.Vector3(
      worldData.spawnPoint[0],
      sampleTerrainHeight(worldData.spawnPoint[0], worldData.spawnPoint[2]),
      worldData.spawnPoint[2]
    );

    for (const presetPedCount of [16, 24]) {
      const scene = new THREE.Scene();
      const system = new NpcAndTrafficSystem(scene, worldData, presetPedCount, 0);

      try {
        const readiness = await system.waitForFocalPopulationReady({
          minStoryNpcs: 4,
          minPedestrians: 8,
          timeoutMs: 10000,
        });
        expect(readiness.ok).toBe(true);
        expect(readiness.storyReady).toBe(4);
        expect(readiness.storyFailed).toBe(0);
        expect(readiness.pedestriansReady).toBeGreaterThanOrEqual(8);
        expect(readiness.failedUrls).toEqual([]);

        system.update(1 / 60, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });

        const defaultCamera = createDefaultOpeningCamera(worldData.spawnPoint);
        const report = system.getPopulationPipelineReport(defaultCamera, spawnPos);

        expect(report.failedCount).toBe(0);
        expect(report.pendingCount).toBe(0);
        expect(report.loadedStoryNpcs).toBeGreaterThanOrEqual(4);
        expect(report.loadedNearby60m).toBeGreaterThanOrEqual(8);
        expect(report.renderedCandidates).toBeGreaterThanOrEqual(presetPedCount);
        expect(report.presetFloorMet).toBe(true);
        expect(report.cameraSnapshot).not.toBeNull();

        // Check default camera and gentle +/- 20 deg opening sweep
        const seenInSweep = new Set<string>();
        for (const yawOffset of [0, -0.35, 0.35]) {
          const cam = createDefaultOpeningCamera(worldData.spawnPoint, yawOffset);
          const sweepReport = system.getPopulationPipelineReport(cam, spawnPos);
          for (const actor of sweepReport.actors) {
            if (actor.inCameraFrustum && actor.renderedCandidate) {
              seenInSweep.add(actor.actorId);
            }
          }
        }
        expect(report.inCameraFrustum).toBeGreaterThanOrEqual(4);
        expect(report.inCameraFrustum).toBe(report.reasonBreakdown.visible_in_frustum);
        expect(seenInSweep.size).toBeGreaterThanOrEqual(4);

        const activeSummary = system.getActiveSummary(spawnPos);
        expect(activeSummary.visiblePedestrians).toBeGreaterThanOrEqual(8);
        expect(activeSummary.nearbyPedestrians).toBeGreaterThanOrEqual(8);
      } finally {
        system.dispose(scene);
      }
    }
  }, 30_000);

  it("P1-02: clearing mounted character roots drops getActiveSummary and focal readiness to non-ready (no false counts)", async () => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);

    const worldData = getH12World();
    const scene = new THREE.Scene();
    const spawnPos = new THREE.Vector3(
      worldData.spawnPoint[0],
      sampleTerrainHeight(worldData.spawnPoint[0], worldData.spawnPoint[2]),
      worldData.spawnPoint[2]
    );
    const system = new NpcAndTrafficSystem(scene, worldData, 16, 0);

    try {
      const initial = await system.waitForFocalPopulationReady({
        minStoryNpcs: 4,
        minPedestrians: 8,
        timeoutMs: 10000,
      });
      expect(initial.ok).toBe(true);

      // Strip all RiggedCharacterRoot children in memory to simulate collapsed/detached character meshes
      scene.traverse((obj) => {
        if (obj.name === "RiggedCharacterRoot") {
          obj.clear();
        }
      });

      const summary = system.getActiveSummary(spawnPos);
      expect(summary.loadedStoryNpcs).toBe(0);
      expect(summary.loadedPedestrians).toBe(0);
      expect(summary.visiblePedestrians).toBe(0);

      const postStripReadiness = await system.waitForFocalPopulationReady({
        minStoryNpcs: 2,
        minPedestrians: 4,
        timeoutMs: 1000,
      });
      expect(postStripReadiness.ok).toBe(false);
      expect(postStripReadiness.storyReady).toBe(0);
      expect(postStripReadiness.pedestriansReady).toBe(0);

      const report = system.getPopulationPipelineReport(undefined, spawnPos);
      expect(report.loadedNearby60m).toBe(0);
      expect(report.renderedCandidates).toBe(0);
    } finally {
      system.dispose(scene);
    }
  }, 30_000);

  it("P1-05 & P2-02: selectively failed Bilal is non-interactive with ring hidden, and retryFailedCharacters deduplicates shared GLB fetches", async () => {
    let blockBilalModel = true;
    const fetchCounts = new Map<string, number>();

    setCharacterTemplateLoader(async (url) => {
      fetchCounts.set(url, (fetchCounts.get(url) ?? 0) + 1);
      if (blockBilalModel && url === CHARACTER_MODEL_URLS.man_casual2) {
        throw new Error(`HTTP 404 fetching "${url}"`);
      }
      return loadRealGlbFromDisk(url);
    });

    const worldData = getH12World();
    const scene = new THREE.Scene();
    const bilalPos = new THREE.Vector3(221.5, sampleTerrainHeight(221.5, 297.0), 297.0);
    const system = new NpcAndTrafficSystem(scene, worldData, 16, 0);

    try {
      const readiness = await system.waitForFocalPopulationReady({
        minStoryNpcs: 2,
        minPedestrians: 4,
        timeoutMs: 10000,
      });
      // Critical opening mission NPC Bilal failed -> focal readiness MUST NOT report ok=true
      expect(readiness.ok).toBe(false);
      expect(readiness.failedUrls).toContain(CHARACTER_MODEL_URLS.man_casual2);

      // Update right beside Bilal -> foot ring must stay hidden and findNearestStoryNpc must return null
      system.update(1 / 60, bilalPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      expect(system.findNearestStoryNpc(bilalPos, 6.0)).toBeNull();

      const bilalGroup = scene.getObjectByName("StoryNpc_npc_bilal");
      const bilalRing = bilalGroup?.children.find((c) => c instanceof THREE.Mesh);
      expect(bilalRing?.visible).toBe(false);

      // Now unblock man_casual2.glb and call retryFailedCharacters() -> shared GLB MUST be fetched ONCE (not 5x!)
      blockBilalModel = false;
      const beforeRetryFetches = fetchCounts.get(CHARACTER_MODEL_URLS.man_casual2) ?? 0;
      const recovered = await system.retryFailedCharacters();
      const afterRetryFetches = fetchCounts.get(CHARACTER_MODEL_URLS.man_casual2) ?? 0;

      expect(recovered.ok).toBe(true);
      expect(afterRetryFetches - beforeRetryFetches).toBe(1);

      system.update(1 / 60, bilalPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      expect(system.findNearestStoryNpc(bilalPos, 6.0)?.id).toBe("npc_bilal");
      expect(bilalRing?.visible).toBe(true);
    } finally {
      system.dispose(scene);
    }
  }, 30_000);

  it("P1-02 & P1-05 (strict visibility): hiding character roots blocks focal readiness and hiding Bilal skinned meshes disables ring & interaction even with visible accessories", async () => {
    setCharacterTemplateLoader((url) => loadRealGlbFromDisk(url));
    const worldData = getH12World();
    const scene = new THREE.Scene();
    const system = new NpcAndTrafficSystem(scene, worldData, 24, 0);
    const bilalPos = new THREE.Vector3(221.5, sampleTerrainHeight(221.5, 297.0), 297.0);

    try {
      const initialReady = await system.waitForFocalPopulationReady({
        minStoryNpcs: 2,
        minPedestrians: 4,
        timeoutMs: 15_000,
      });
      expect(initialReady.ok).toBe(true);

      // 1. Hide all SkinnedMeshes on Bilal while keeping static accessory meshes visible (P1-05)
      const bilalGroup = scene.getObjectByName("StoryNpc_npc_bilal") as THREE.Group;
      expect(bilalGroup).toBeTruthy();
      const bilalRing = bilalGroup.children.find((c) => c instanceof THREE.Mesh);
      let hiddenSkinned = 0;
      let staticMeshes = 0;
      bilalGroup.traverse((obj) => {
        if (obj instanceof THREE.SkinnedMesh) {
          obj.visible = false;
          hiddenSkinned += 1;
        } else if (obj instanceof THREE.Mesh && obj !== bilalRing) {
          obj.visible = true;
          staticMeshes += 1;
        }
      });
      expect(hiddenSkinned).toBeGreaterThan(0);
      expect(staticMeshes).toBeGreaterThan(0);

      system.update(1 / 60, bilalPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      expect(bilalRing?.visible).toBe(false);
      expect(system.findNearestStoryNpc(bilalPos, 6)?.id).not.toBe("npc_bilal");

      // 2. Restore Bilal skinned meshes, then hide EVERY RiggedCharacterRoot (P1-02)
      bilalGroup.traverse((obj) => {
        if (obj instanceof THREE.SkinnedMesh) {
          obj.visible = true;
        }
      });
      let hiddenRoots = 0;
      scene.traverse((obj) => {
        if (obj.name === "RiggedCharacterRoot") {
          obj.visible = false;
          hiddenRoots += 1;
        }
      });
      expect(hiddenRoots).toBeGreaterThanOrEqual(8);

      const hiddenFocal = await system.waitForFocalPopulationReady({
        minStoryNpcs: 2,
        minPedestrians: 4,
        timeoutMs: 5_000,
      });
      expect(hiddenFocal.ok).toBe(false);
      expect(hiddenFocal.storyReady).toBe(0);
      expect(hiddenFocal.pedestriansReady).toBe(0);
      const hiddenReport = system.getPopulationPipelineReport(undefined, bilalPos);
      expect(hiddenReport.renderedCandidates).toBe(0);
    } finally {
      system.dispose(scene);
    }
  }, 30_000);
});
