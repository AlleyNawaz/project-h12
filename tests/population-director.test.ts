import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "../packages/engine/node_modules/three";
import { afterEach, describe, expect, it } from "vitest";
import { getH12World, sampleTerrainHeight } from "@h12/content";
import {
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
} from "../packages/engine/src/entities/RiggedCharacter";
import {
  GUARANTEED_BOULEVARD_LOOP,
  NpcAndTrafficSystem,
} from "../packages/engine/src/entities/NpcAndTrafficSystem";
import {
  classifyPopulationLodTier,
  selectBudgetedIndices,
  type BudgetCandidate,
} from "../packages/engine/src/entities/population/PopulationDirector";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../apps/web/public");

// Arrival Potohar Touring Sedan parking box [X: 210..226, Z: 298..315]
const ARRIVAL_PARKING_BOX = {
  minX: 210,
  maxX: 226,
  minZ: 298,
  maxZ: 315,
} as const;

function isInsideArrivalParkingBox(x: number, z: number): boolean {
  return (
    x >= ARRIVAL_PARKING_BOX.minX &&
    x <= ARRIVAL_PARKING_BOX.maxX &&
    z >= ARRIVAL_PARKING_BOX.minZ &&
    z <= ARRIVAL_PARKING_BOX.maxZ
  );
}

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

describe("Population Director, Preset Budget Prioritization & Driveway Clearance (T009, T010, T011)", () => {
  afterEach(() => {
    setCharacterTemplateLoader(null);
    clearCharacterTemplateCache();
  });

  it("prioritizes closest focal sightline adults across Low (8), Medium (16), and High (24) presets and protects conversation actors on downshift (T010)", () => {
    const candidates: BudgetCandidate[] = [];
    // Slots 0..5: far sports lawn students (315 m away) — would have stolen Low/Medium budget under naive index slicing
    for (let i = 0; i < 6; i++) {
      candidates.push({
        index: i,
        actorId: `ped:stu_far_${i}`,
        isScheduled: true,
        isLoaded: true,
        scheduleVisible: true,
        distanceToPlayerM: 310 + i * 2,
        inFocalSightline: false,
        inCorridor200m: false,
        previouslyEnabled: false,
      });
    }
    // Slots 6..19: focal sightline & near plaza adults (6..45 m away)
    for (let i = 6; i < 20; i++) {
      const dist = 6 + (i - 6) * 3;
      candidates.push({
        index: i,
        actorId: `ped:stu_focal_${i}`,
        isScheduled: i < 16,
        isLoaded: true,
        scheduleVisible: true,
        distanceToPlayerM: dist,
        inFocalSightline: dist <= 30,
        inCorridor200m: true,
        previouslyEnabled: false,
      });
    }
    // Slots 20..27: mid-corridor Scholar Avenue walkers (80..170 m away)
    for (let i = 20; i < 28; i++) {
      candidates.push({
        index: i,
        actorId: `ped:corridor_${i}`,
        isScheduled: false,
        isLoaded: true,
        scheduleVisible: true,
        distanceToPlayerM: 80 + (i - 20) * 12,
        inFocalSightline: false,
        inCorridor200m: true,
        previouslyEnabled: false,
      });
    }

    // Low (8): selects closest 8 focal adults (>= 4 floor), zero far slots
    const low = selectBudgetedIndices(candidates, { maxActiveCount: 8 });
    expect(low.selectedIndices.size).toBe(8);
    expect(low.focalFloorMet).toBe(true);
    expect(low.focalSelectedCount).toBe(8);
    for (let farIdx = 0; farIdx < 6; farIdx++) {
      expect(low.selectedIndices.has(farIdx)).toBe(false);
    }

    // Medium (16): selects all 14 focal adults (>= 8 floor) + 2 closest corridor walkers
    const med = selectBudgetedIndices(candidates, { maxActiveCount: 16 });
    expect(med.selectedIndices.size).toBe(16);
    expect(med.focalFloorMet).toBe(true);
    expect(med.focalSelectedCount).toBeGreaterThanOrEqual(8);
    expect(med.selectedIndices.has(20)).toBe(true);
    expect(med.selectedIndices.has(21)).toBe(true);

    // High (24): selects all 14 focal (>= 12 floor) + 8 corridor + 2 far
    const high = selectBudgetedIndices(candidates, { maxActiveCount: 24 });
    expect(high.selectedIndices.size).toBe(24);
    expect(high.focalFloorMet).toBe(true);
    expect(high.focalSelectedCount).toBeGreaterThanOrEqual(12);

    // Protected conversation actor survives High -> Low downshift even if far away (`POP-05`)
    const protectedId = "ped:stu_far_3";
    const downshifted = selectBudgetedIndices(candidates, {
      maxActiveCount: 8,
      protectedActorId: protectedId,
    });
    expect(downshifted.selectedIndices.size).toBe(8);
    expect(downshifted.selectedIndices.has(3)).toBe(true);
    expect(downshifted.orderedIndices[0]).toBe(3);
    expect(downshifted.focalSelectedCount).toBeGreaterThanOrEqual(4);
  });

  it("enforces LOD tier hysteresis so boundary pedestrians do not flicker (PERF-04)", () => {
    expect(classifyPopulationLodTier(60)).toBe("near");
    expect(classifyPopulationLodTier(68, "near")).toBe("near"); // inside 6 m hysteresis band
    expect(classifyPopulationLodTier(72, "near")).toBe("mid");
    expect(classifyPopulationLodTier(98, "mid")).toBe("far");
    expect(classifyPopulationLodTier(91, "far")).toBe("far"); // inside 6 m hysteresis band
    expect(classifyPopulationLodTier(88, "far")).toBe("mid");
  });

  it("preserves a protected conversation actor during live High -> Low preset downshift on NpcAndTrafficSystem (POP-05, T010)", async () => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);

    const worldData = getH12World();
    const scene = new THREE.Scene();
    const spawnPos = new THREE.Vector3(
      worldData.spawnPoint[0],
      sampleTerrainHeight(worldData.spawnPoint[0], worldData.spawnPoint[2]),
      worldData.spawnPoint[2]
    );

    const system = new NpcAndTrafficSystem(scene, worldData, 24, 0);
    try {
      const readiness = await system.waitForFocalPopulationReady({
        minStoryNpcs: 4,
        minPedestrians: 12,
        timeoutMs: 10000,
      });
      expect(readiness.ok).toBe(true);

      system.update(1 / 60, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      const highReport = system.getPopulationPipelineReport(undefined, spawnPos);
      expect(highReport.presetFloorMet).toBe(true);
      expect(highReport.loadedNearby60m).toBeGreaterThanOrEqual(12);

      // Protect a distant scheduled student (stu_15 at sports_lawn ~315 m away) and downshift High (24) -> Low (8)
      system.setProtectedConversationActor("ped:stu_15");
      system.setCounts(8, 0);
      system.update(1 / 60, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });

      const lowReport = system.getPopulationPipelineReport(undefined, spawnPos);
      const protectedRecord = lowReport.actors.find((a) => a.actorId === "ped:stu_15");
      expect(protectedRecord).toBeDefined();
      expect(protectedRecord!.budgetEnabled).toBe(true);
      expect(protectedRecord!.renderedCandidate).toBe(true);

      // Low preset still enforces >= 4 focal near-field pedestrians
      const focalRenderedPeds = lowReport.actors.filter(
        (a) => a.kind !== "story_npc" && a.renderedCandidate && a.distanceToPlayerM <= 65
      );
      expect(focalRenderedPeds.length).toBeGreaterThanOrEqual(4);
      expect(lowReport.presetFloorMet).toBe(true);
    } finally {
      system.dispose(scene);
    }
  }, 30_000);

  it("starts at 17.1 Golden Hour with >= 4 distinct activities, entranceFadeAlpha === 1 for focal adults, and zero frame-1 exodus (T009, T011)", async () => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);

    const worldData = getH12World();
    const scene = new THREE.Scene();
    const spawnPos = new THREE.Vector3(
      worldData.spawnPoint[0],
      sampleTerrainHeight(worldData.spawnPoint[0], worldData.spawnPoint[2]),
      worldData.spawnPoint[2]
    );

    const system = new NpcAndTrafficSystem(scene, worldData, 24, 0);
    try {
      const readiness = await system.waitForFocalPopulationReady({
        minStoryNpcs: 4,
        minPedestrians: 12,
        timeoutMs: 10000,
      });
      expect(readiness.ok).toBe(true);

      // Step 30 seconds at 17.1 Golden Hour (300 steps at 0.1 s)
      for (let i = 0; i < 300; i++) {
        system.update(0.1, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      }

      const report = system.getPopulationPipelineReport(undefined, spawnPos);
      expect(report.timeOfDayHours).toBeCloseTo(17.1, 2);
      expect(report.distinctNearbyActivities).toBeGreaterThanOrEqual(4);
      expect(report.loadedNearby60m).toBeGreaterThanOrEqual(12);
      expect(report.presetFloorMet).toBe(true);

      const focalAdults = report.actors.filter(
        (a) => a.renderedCandidate && a.distanceToPlayerM <= 65
      );
      expect(focalAdults.length).toBeGreaterThanOrEqual(12);
      for (const adult of focalAdults) {
        expect(adult.entranceFadeAlpha).toBe(1);
      }
    } finally {
      system.dispose(scene);
    }
  }, 30_000);

  it("keeps every GUARANTEED_BOULEVARD_LOOP waypoint, segment, and live simulated traffic vehicle outside the arrival sedan parking box (GAME-01, T011)", () => {
    expect(GUARANTEED_BOULEVARD_LOOP.length).toBeGreaterThanOrEqual(20);

    // 1. Check every waypoint and densely interpolated closed-loop segment of GUARANTEED_BOULEVARD_LOOP
    for (let i = 0; i < GUARANTEED_BOULEVARD_LOOP.length; i++) {
      const a = GUARANTEED_BOULEVARD_LOOP[i]!;
      const b = GUARANTEED_BOULEVARD_LOOP[(i + 1) % GUARANTEED_BOULEVARD_LOOP.length]!;
      expect(isInsideArrivalParkingBox(a[0], a[1])).toBe(false);

      const steps = 20;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const x = a[0] + (b[0] - a[0]) * t;
        const z = a[1] + (b[1] - a[1]) * t;
        expect(
          isInsideArrivalParkingBox(x, z),
          `Boulevard segment ${i} (${a[0]},${a[1]})->(${b[0]},${b[1]}) entered arrival parking box at (${x.toFixed(1)}, ${z.toFixed(1)})`
        ).toBe(false);
      }
    }

    // 2. Step live NpcAndTrafficSystem traffic for 60 seconds and verify zero cars encroach on arrival bay
    const worldData = getH12World();
    const scene = new THREE.Scene();
    const spawnPos = new THREE.Vector3(
      worldData.spawnPoint[0],
      sampleTerrainHeight(worldData.spawnPoint[0], worldData.spawnPoint[2]),
      worldData.spawnPoint[2]
    );

    const system = new NpcAndTrafficSystem(scene, worldData, 8, 12);
    try {
      for (let step = 0; step < 600; step++) {
        system.update(0.1, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
        const positions = system.getTrafficPositions();
        for (const [tx, tz] of positions) {
          expect(
            isInsideArrivalParkingBox(tx, tz),
            `Traffic vehicle encroached on arrival parking box at step ${step}: (${tx.toFixed(1)}, ${tz.toFixed(1)})`
          ).toBe(false);
        }
      }
    } finally {
      system.dispose(scene);
    }
  });
});
