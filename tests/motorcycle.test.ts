import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_NAMED_CAMPUS_NPCS,
  CAMPUS_BICYCLE_SPEC,
  COMMUTER_MOTORCYCLE_SPEC,
  ELECTRIC_SHUTTLE_SPEC,
  FACULTY_AND_STAFF_NPCS,
  getH12World,
  sampleTerrainHeight,
  VEHICLE_FIXTURE_SPECS,
  VEHICLE_SPECS,
  type AnyVehicleSpec,
  type H12WorldData,
  type VehicleSpec,
} from "@h12/content";
import {
  ACTION_ARENA_CENTER,
  ACTION_ARENA_ENTRY,
  CampusShuttleSystem,
  FixedStepClock,
} from "@h12/gameplay";
import { PhysicsWorld } from "../packages/engine/src/physics/PhysicsWorld";
import {
  DEFAULT_TELEMETRY_RING_CAPACITY,
  SuspectedFreezeDetector,
  VehicleTelemetryRing,
  type VehicleTelemetrySample,
} from "../packages/engine/src/physics/VehicleTelemetry";
import { NpcAndTrafficSystem } from "../packages/engine/src/entities/NpcAndTrafficSystem";
import {
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
} from "../packages/engine/src/entities/RiggedCharacter";
import { ShuttleVisualSystem } from "../packages/engine/src/entities/ShuttleVisualSystem";
import { THREE } from "../packages/engine/src/entities/VehicleFactory";

const FIXED_DT = 1 / 60;

/** Computes the Y component of local +Y rotated by unit quaternion (x, y, z, w). */
function quatUpY(q: { x: number; y: number; z: number; w: number }): number {
  return 1 - 2 * (q.x * q.x + q.z * q.z);
}

/** Computes yaw (rad around +Y) of local -Z forward vector rotated by unit quaternion. */
function quatForwardYaw(q: { x: number; y: number; z: number; w: number }): number {
  const fx = -2 * (q.x * q.z + q.w * q.y);
  const fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
  return Math.atan2(fx, fz);
}

function getScooterSpec(overrides?: Partial<VehicleSpec>): VehicleSpec {
  const base = VEHICLE_SPECS.find((v) => v.id === "h12-scooter");
  if (!base) {
    throw new Error("h12-scooter spec missing from VEHICLE_SPECS");
  }
  return {
    ...base,
    ...overrides,
  };
}

function makeClearWorldData(): H12WorldData {
  const base = getH12World();
  return {
    ...base,
    buildings: [],
    spawnPoint: [0, 0, 0],
  };
}

/**
 * Spawns a clean flat testing pad elevated above the terrain heightfield so curb heights,
 * ramp angles, straight-line drift, and braking distances can be measured with exact level geometry.
 */
async function createFlatPadVehicleWorld<T extends AnyVehicleSpec>(
  baseSpec: T,
  startX = 0,
  startZ = 0,
  yawRad = 0
): Promise<{ physics: PhysicsWorld; deckY: number; spec: T }> {
  const worldData = makeClearWorldData();
  const spec: T = {
    ...baseSpec,
    spawnPosition: [startX, 0, startZ],
    spawnYawRad: yawRad,
  };
  const physics = await PhysicsWorld.create(worldData, [spec]);
  const deckY = sampleTerrainHeight(startX, startZ) + 6.0;
  // Wide flat tarmac deck (280m x 280m, top surface exactly at y = deckY)
  physics.addStaticBoxObstacle(startX, deckY - 0.5, startZ, 140, 0.5, 140, 0, 0, "ramp");

  const eqComp = Math.min(0.95, 9.81 / (1.12 * spec.suspensionStiffness));
  const restHeight = spec.heightM * 0.25 + (1 - eqComp) * spec.suspensionRestM + spec.wheelRadiusM + 0.14;
  physics.resetVehicleControlState(spec.id, {
    x: startX,
    y: deckY + restHeight,
    z: startZ,
    yawRad,
  });

  // Settle cleanly for 20 ticks on the flat pad (parked / on-foot default)
  for (let i = 0; i < 20; i++) {
    physics.stepVehicles(FIXED_DT, null, 0, 0, false);
    physics.stepSimulation(FIXED_DT);
  }
  physics.resetVehicleControlState(spec.id, {
    x: startX,
    y: physics.getVehicleState(spec.id)!.position.y,
    z: startZ,
    yawRad,
  });
  return { physics, deckY, spec };
}

async function createFlatPadMotorcycleWorld(
  startX = 0,
  startZ = 0,
  yawRad = 0
): Promise<{ physics: PhysicsWorld; deckY: number; spec: VehicleSpec }> {
  return createFlatPadVehicleWorld(getScooterSpec(), startX, startZ, yawRad);
}

function makeSample(overrides: Partial<VehicleTelemetrySample> = {}): VehicleTelemetrySample {
  return {
    tick: 1,
    simTimeSec: FIXED_DT,
    vehicleId: "h12-scooter",
    throttle: 0,
    steer: 0,
    handbrake: false,
    position: [0, 1, 0],
    quaternion: [0, 0, 0, 1],
    linvel: [0, 0, 0],
    angvel: [0, 0, 0],
    forwardSpeedMs: 0,
    sleeping: false,
    groundedWheels: 2,
    wheelContactFraction: 1,
    wheelCompressions: [0.36, 0.36, 0.36, 0.36],
    chassisContactCount: 0,
    chassisContactNormalY: 0,
    driveForce: 0,
    braking: false,
    terrainFallbackCount: 0,
    floorGuardCount: 0,
    boundaryCorrectionCount: 0,
    ...overrides,
  };
}

describe("VehicleTelemetryRing & SuspectedFreezeDetector (A01, A02, PH-03)", () => {
  it("retains bounded 20-second (1200-tick) circular history with valid JSON export and clear", () => {
    const ring = new VehicleTelemetryRing();
    expect(ring.capacity).toBe(DEFAULT_TELEMETRY_RING_CAPACITY);
    expect(ring.capacity).toBe(1200);

    for (let tick = 1; tick <= 1500; tick++) {
      ring.push(
        makeSample({
          tick,
          simTimeSec: tick * FIXED_DT,
          position: [0, 1, -tick * 0.1],
        })
      );
    }

    const samples = ring.getSamples();
    expect(samples).toHaveLength(1200);
    expect(samples[0]?.tick).toBe(301);
    expect(samples[samples.length - 1]?.tick).toBe(1500);
    expect(ring.getLatest()?.tick).toBe(1500);

    const parsed = JSON.parse(ring.exportJson()) as VehicleTelemetrySample[];
    expect(parsed).toHaveLength(1200);
    expect(parsed[0]?.tick).toBe(301);
    expect(parsed[1199]?.tick).toBe(1500);

    ring.clear();
    expect(ring.getCount()).toBe(0);
    expect(ring.getSamples()).toHaveLength(0);
    expect(ring.getLatest()).toBeNull();
  });

  it("flags suspected_freeze ONLY on clear grounded pad after >2.0s throttle without false positives", () => {
    // 1. Injected freeze on clear pad -> suspected_freeze after > 2.0s
    const clearDetector = new SuspectedFreezeDetector();
    for (let tick = 1; tick <= 120; tick++) {
      const status = clearDetector.evaluate(
        makeSample({
          tick,
          simTimeSec: tick * FIXED_DT,
          throttle: 1.0,
          groundedWheels: 2,
          chassisContactCount: 0,
          braking: false,
          handbrake: false,
        }),
        FIXED_DT,
        false
      );
      expect(status.suspectedFreeze).toBe(false);
    }
    const frozenStatus = clearDetector.evaluate(
      makeSample({
        tick: 122,
        simTimeSec: 122 * FIXED_DT,
        throttle: 1.0,
        groundedWheels: 2,
        chassisContactCount: 0,
      }),
      FIXED_DT,
      false
    );
    expect(frozenStatus.suspectedFreeze).toBe(true);
    expect(frozenStatus.classification).toBe("suspected_freeze");
    expect(frozenStatus.sustainedThrottleSec).toBeGreaterThan(2.0);
    expect(frozenStatus.displacementM).toBeLessThan(0.2);
    expect(frozenStatus.speedMs).toBeLessThan(0.1);

    // 2. Braking -> "braking", never suspected_freeze
    const brakingDetector = new SuspectedFreezeDetector();
    let lastStatus = brakingDetector.getStatus();
    for (let tick = 1; tick <= 180; tick++) {
      lastStatus = brakingDetector.evaluate(
        makeSample({ tick, simTimeSec: tick * FIXED_DT, throttle: 1.0, braking: true }),
        FIXED_DT,
        false
      );
    }
    expect(lastStatus.suspectedFreeze).toBe(false);
    expect(lastStatus.classification).toBe("braking");

    // 3. Handbrake -> "braking", never suspected_freeze
    const hbDetector = new SuspectedFreezeDetector();
    for (let tick = 1; tick <= 180; tick++) {
      lastStatus = hbDetector.evaluate(
        makeSample({ tick, simTimeSec: tick * FIXED_DT, throttle: 1.0, handbrake: true }),
        FIXED_DT,
        false
      );
    }
    expect(lastStatus.suspectedFreeze).toBe(false);
    expect(lastStatus.classification).toBe("braking");

    // 4. Paused -> "paused", never suspected_freeze
    const pausedDetector = new SuspectedFreezeDetector();
    for (let tick = 1; tick <= 180; tick++) {
      lastStatus = pausedDetector.evaluate(
        makeSample({ tick, simTimeSec: tick * FIXED_DT, throttle: 1.0 }),
        FIXED_DT,
        true
      );
    }
    expect(lastStatus.suspectedFreeze).toBe(false);
    expect(lastStatus.classification).toBe("paused");

    // 5. Wall obstruction -> "obstructed", never suspected_freeze
    const wallDetector = new SuspectedFreezeDetector();
    for (let tick = 1; tick <= 180; tick++) {
      lastStatus = wallDetector.evaluate(
        makeSample({
          tick,
          simTimeSec: tick * FIXED_DT,
          throttle: 1.0,
          chassisContactCount: 1,
          chassisContactNormalY: 0,
        }),
        FIXED_DT,
        false
      );
    }
    expect(lastStatus.suspectedFreeze).toBe(false);
    expect(lastStatus.classification).toBe("obstructed");

    // 6. Airborne -> "airborne", never suspected_freeze
    const airDetector = new SuspectedFreezeDetector();
    for (let tick = 1; tick <= 180; tick++) {
      lastStatus = airDetector.evaluate(
        makeSample({
          tick,
          simTimeSec: tick * FIXED_DT,
          throttle: 1.0,
          groundedWheels: 0,
          wheelContactFraction: 0,
        }),
        FIXED_DT,
        false
      );
    }
    expect(lastStatus.suspectedFreeze).toBe(false);
    expect(lastStatus.classification).toBe("airborne");
  });

  it("detects an injected stuck motorcycle body inside live PhysicsWorld on a clear pad", async () => {
    const { physics, spec } = await createFlatPadMotorcycleWorld();
    try {
      const veh = physics.getVehicleState(spec.id)!;
      // Inject a synthetic stuck condition by locking translations on a clear unobstructed pad
      veh.body.lockTranslations(true, true);

      for (let i = 0; i < 150; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }

      const telemetry = physics.getVehicleTelemetry(spec.id);
      expect(telemetry.freeze.suspectedFreeze).toBe(true);
      expect(telemetry.freeze.classification).toBe("suspected_freeze");
      expect(telemetry.ring.length).toBeGreaterThanOrEqual(150);
    } finally {
      physics.dispose();
    }
  });
});

describe("Motorcycle Physics & Diagnostics (A08..A15, A19, A65, PH-04..PH-17)", () => {
  it("A09: accelerates >= 30 km/h within 8s, tracks < 1.0m drift over 50m with 2-wheel contact & zero guards", async () => {
    const { physics, spec } = await createFlatPadMotorcycleWorld(0, 50, 0);
    try {
      const startPos = physics.getVehicleState(spec.id)!.position.clone();
      let reached30KmhSec: number | null = null;
      let lateralDriftAt50m: number | null = null;

      for (let i = 1; i <= 480; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        const veh = physics.getVehicleState(spec.id)!;
        const speedKmh = veh.speedMs * 3.6;

        if (reached30KmhSec === null && speedKmh >= 30) {
          reached30KmhSec = i * FIXED_DT;
        }
        const forwardDist = startPos.z - veh.position.z;
        if (lateralDriftAt50m === null && forwardDist >= 50) {
          lateralDriftAt50m = Math.abs(veh.position.x - startPos.x);
          break;
        }
      }

      const veh = physics.getVehicleState(spec.id)!;
      const telemetry = physics.getVehicleTelemetry(spec.id);
      const latest = telemetry.ring[telemetry.ring.length - 1]!;

      expect(reached30KmhSec).not.toBeNull();
      expect(reached30KmhSec!).toBeLessThanOrEqual(8.0);
      expect(lateralDriftAt50m).not.toBeNull();
      expect(lateralDriftAt50m!).toBeLessThan(1.0);

      // 2-wheel centerline contact model invariants
      expect(latest.groundedWheels).toBe(2);
      expect(latest.wheelContactFraction).toBe(1);
      expect(veh.wheelCompressions[0]).toBeCloseTo(veh.wheelCompressions[1], 6);
      expect(veh.wheelCompressions[2]).toBeCloseTo(veh.wheelCompressions[3], 6);

      // Zero fallback / guard triggers on clean flat pad
      expect(telemetry.floorGuardCount).toBe(0);
      expect(telemetry.boundaryCorrectionCount).toBe(0);
      expect(telemetry.terrainFallbackCount).toBe(0);
      expect(telemetry.freeze.suspectedFreeze).toBe(false);
    } finally {
      physics.dispose();
    }
  });

  it("A10 & PH-10: brakes cleanly from 30 km/h within <= 15m (6-13m) and never snaps into reverse from 90 km/h", async () => {
    const { physics, spec } = await createFlatPadMotorcycleWorld(0, 60, 0);
    try {
      // 1. Accelerate to 30 km/h (8.333 m/s)
      const targetSpeedMs = 30 / 3.6;
      for (let i = 0; i < 300; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        if (physics.getVehicleState(spec.id)!.speedMs >= targetSpeedMs) {
          break;
        }
      }

      const brakeStartVeh = physics.getVehicleState(spec.id)!;
      expect(brakeStartVeh.speedMs).toBeGreaterThanOrEqual(targetSpeedMs);
      const brakeStartZ = brakeStartVeh.position.z;

      // Apply reverse/brake input until speed drops to <= 0.15 m/s
      let stopDistanceM = 0;
      let sawInstantReverse = false;
      let brakingActiveTicks = 0;
      for (let i = 0; i < 300; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        const veh = physics.getVehicleState(spec.id)!;
        if (veh.braking) brakingActiveTicks += 1;
        if (veh.speedMs < -0.1) {
          sawInstantReverse = true;
        }
        if (veh.speedMs <= 0.15) {
          stopDistanceM = brakeStartZ - veh.position.z;
          break;
        }
      }

      expect(sawInstantReverse).toBe(false);
      expect(brakingActiveTicks).toBeGreaterThan(20);
      expect(stopDistanceM).toBeGreaterThanOrEqual(6.0);
      expect(stopDistanceM).toBeLessThanOrEqual(13.0);
      expect(stopDistanceM).toBeLessThanOrEqual(15.0);

      // Continuing to hold reverse past brake-hold delay cleanly engages controlled reverse
      for (let i = 0; i < 120; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      const reverseSpeedMs = physics.getVehicleState(spec.id)!.speedMs;
      const maxReverseMs = (spec.maxSpeedKmh / 3.6) * 0.38;
      expect(reverseSpeedMs).toBeLessThan(-2.0);
      expect(Math.abs(reverseSpeedMs)).toBeLessThanOrEqual(maxReverseMs + 0.8);

      // Release-and-repress reverse from standstill immediately engages reverse without stalling
      for (let i = 0; i < 90; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 0, 0, true);
        physics.stepSimulation(FIXED_DT);
        if (Math.abs(physics.getVehicleState(spec.id)!.speedMs) < 0.05) break;
      }
      physics.stepVehicles(FIXED_DT, spec.id, 0, 0, false);
      physics.stepSimulation(FIXED_DT);
      for (let i = 0; i < 15; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      expect(physics.getVehicleState(spec.id)!.speedMs).toBeLessThan(-0.8);
      expect(physics.getVehicleState(spec.id)!.braking).toBe(false);

      // 2. Baseline defect #2 verification: braking from ~90 km/h never snaps to -35 km/h within 3s
      physics.resetVehicleControlState(spec.id, {
        x: 0,
        y: physics.getVehicleState(spec.id)!.position.y,
        z: 100,
        yawRad: 0,
      });
      const veh = physics.getVehicleState(spec.id)!;
      veh.body.setLinvel({ x: 0, y: 0, z: -25.0 }, true); // 90 km/h forward (-Z)
      physics.publishPostStepSnapshots(FIXED_DT);

      let minSpeedDuring3s = Infinity;
      for (let i = 0; i < 180; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        minSpeedDuring3s = Math.min(minSpeedDuring3s, physics.getVehicleState(spec.id)!.speedMs);
      }
      expect(minSpeedDuring3s).toBeGreaterThanOrEqual(-0.05);
      expect(physics.getVehicleState(spec.id)!.speedMs).toBeLessThan(15.0);
    } finally {
      physics.dispose();
    }
  });

  it("A11: produces identical deterministic trajectories across 20, 30, 60, and 120 FPS via FixedStepClock", async () => {
    const presentationRates = [20, 30, 60, 120] as const;
    const targetTicks = 300; // 5.0 seconds simulated time
    const finalPositions: Array<{ x: number; y: number; z: number }> = [];

    for (const fps of presentationRates) {
      const { physics, spec } = await createFlatPadMotorcycleWorld(0, 60, 0);
      try {
        const clock = new FixedStepClock(60, 0.05, 4);
        const frameDt = 1 / fps;

        let guardFrames = 0;
        while (clock.getTickCount() < targetTicks && guardFrames < 5000) {
          guardFrames += 1;
          clock.advance(frameDt, (dt, tick) => {
            if (tick > targetTicks) return;
            const throttle = tick <= 160 ? 1.0 : tick <= 220 ? -1.0 : 0.7;
            const steer = tick >= 60 && tick < 130 ? 0.55 : tick >= 130 && tick < 180 ? -0.45 : 0;
            physics.stepVehicles(dt, spec.id, throttle, steer, false);
            physics.stepSimulation(dt);
          });
        }

        expect(clock.getTickCount()).toBeGreaterThanOrEqual(targetTicks);
        const p = physics.getVehicleState(spec.id)!.position;
        finalPositions.push({ x: p.x, y: p.y, z: p.z });
      } finally {
        physics.dispose();
      }
    }

    const ref = finalPositions[0]!;
    for (let i = 1; i < finalPositions.length; i++) {
      const pos = finalPositions[i]!;
      expect(Math.hypot(pos.x - ref.x, pos.y - ref.y, pos.z - ref.z)).toBeLessThan(0.01);
    }
  });

  it("A12 & Baseline Defect #1: stops cleanly at wall, classifies obstructed, pivots with steer+throttle, and reverses out cleanly", async () => {
    const { physics, deckY, spec } = await createFlatPadMotorcycleWorld(0, 10, 0);
    try {
      // Place a solid wall directly in front of the motorcycle at z = 0 (3m tall, 12m wide)
      physics.addStaticBoxObstacle(0, deckY + 1.5, 0, 6.0, 1.5, 0.5, 0, 0, "wall");

      // Drive straight into the wall for 3.5 seconds
      let maxContactCount = 0;
      for (let i = 0; i < 210; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        const tel = physics.getVehicleTelemetry(spec.id);
        const last = tel.ring[tel.ring.length - 1]!;
        maxContactCount = Math.max(maxContactCount, last.chassisContactCount);
      }

      const atWall = physics.getVehicleState(spec.id)!;
      const wallTel = physics.getVehicleTelemetry(spec.id);
      expect(Number.isFinite(atWall.position.x)).toBe(true);
      expect(Number.isFinite(atWall.position.z)).toBe(true);
      expect(Number.isFinite(atWall.speedMs)).toBe(true);
      // Did not tunnel past the wall at z = 0
      expect(atWall.position.z).toBeGreaterThan(0.5);
      expect(maxContactCount).toBeGreaterThan(0);
      expect(wallTel.freeze.suspectedFreeze).toBe(false);
      expect(wallTel.freeze.classification).toBe("obstructed");

      // Baseline Defect #1 check: steering right with forward throttle pivots off wall (no dead yaw lock)
      const yawBeforePivot = quatForwardYaw(atWall.quaternion);
      let maxYawSpeedDuringPivot = 0;
      for (let i = 0; i < 90; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 1.0, false);
        physics.stepSimulation(FIXED_DT);
        maxYawSpeedDuringPivot = Math.max(
          maxYawSpeedDuringPivot,
          Math.abs(atWall.body.angvel().y)
        );
      }
      const yawAfterPivot = quatForwardYaw(atWall.quaternion);
      const yawDelta = Math.abs(
        Math.atan2(Math.sin(yawAfterPivot - yawBeforePivot), Math.cos(yawAfterPivot - yawBeforePivot))
      );
      expect(maxYawSpeedDuringPivot).toBeGreaterThan(0.15);
      expect(yawDelta).toBeGreaterThan(0.2);

      // Re-align nose into wall, then escape via reverse + steer and verify clean getaway
      physics.resetVehicleControlState(spec.id, { x: 0, y: atWall.position.y, z: 2.2, yawRad: 0 });
      for (let i = 0; i < 45; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      const stuckPos = physics.getVehicleState(spec.id)!.position.clone();
      for (let i = 0; i < 120; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, -1.0, -0.7, false);
        physics.stepSimulation(FIXED_DT);
      }
      const escapedPos = physics.getVehicleState(spec.id)!.position.clone();
      expect(escapedPos.z - stuckPos.z).toBeGreaterThan(3.0);
      expect(physics.getVehicleTelemetry(spec.id).freeze.suspectedFreeze).toBe(false);
    } finally {
      physics.dispose();
    }
  });

  it("A19: high-speed glancing impact against 0.18m thin pole at 60 km/h does not tunnel (CCD active)", async () => {
    const { physics, deckY, spec } = await createFlatPadMotorcycleWorld(0, 12, 0);
    try {
      const veh = physics.getVehicleState(spec.id)!;
      expect(veh.body.isCcdEnabled()).toBe(true);

      // Thin pole: 0.18m wide (halfX = 0.09, halfZ = 0.09), 3m tall, placed slightly off-center for glancing impact
      const poleX = 0.14;
      const poleZ = 0;
      physics.addStaticBoxObstacle(poleX, deckY + 1.5, poleZ, 0.09, 1.5, 0.09, 0, 0, "pole");

      // Launch directly toward pole at 60 km/h (16.67 m/s)
      veh.body.setLinvel({ x: 0, y: 0, z: -16.67 }, true);
      physics.publishPostStepSnapshots(FIXED_DT);

      let minSpeedAfterImpact = 16.67;
      let maxLateralDeflection = 0;
      let sawPoleContact = false;

      for (let i = 0; i < 90; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 0.4, 0, false);
        physics.stepSimulation(FIXED_DT);
        const cur = physics.getVehicleState(spec.id)!;
        expect(Number.isFinite(cur.position.x)).toBe(true);
        expect(Number.isFinite(cur.position.y)).toBe(true);
        expect(Number.isFinite(cur.position.z)).toBe(true);
        expect(Number.isFinite(cur.speedMs)).toBe(true);

        minSpeedAfterImpact = Math.min(minSpeedAfterImpact, cur.speedMs);
        maxLateralDeflection = Math.max(maxLateralDeflection, Math.abs(cur.position.x));
        const tel = physics.getVehicleTelemetry(spec.id);
        const latest = tel.ring[tel.ring.length - 1]!;
        if (latest.chassisContactCount > 0) sawPoleContact = true;
      }

      // CCD prevented clean tunneling through the 0.18m pole (either slowed sharply or deflected laterally on contact)
      expect(sawPoleContact || minSpeedAfterImpact < 12.0 || maxLateralDeflection > 0.35).toBe(true);
      expect(minSpeedAfterImpact < 14.0 || maxLateralDeflection > 0.25).toBe(true);
    } finally {
      physics.dispose();
    }
  });

  it("A13: handles 0.05m, 0.10m, and 0.15m curb fixtures predictably with zero tunneling or permanent jam", async () => {
    for (const curbHeightM of [0.05, 0.1, 0.15]) {
      const { physics, deckY, spec } = await createFlatPadMotorcycleWorld(0, 14, 0);
      try {
        // Curb terrace starting at z = 4 going to z = -12
        physics.addStaticBoxObstacle(
          0,
          deckY + curbHeightM * 0.5,
          -4,
          6.0,
          curbHeightM * 0.5,
          8.0,
          0,
          0,
          "curb"
        );

        let minUpY = 1;
        for (let i = 0; i < 240; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0.85, 0, false);
          physics.stepSimulation(FIXED_DT);
          const cur = physics.getVehicleState(spec.id)!;
          minUpY = Math.min(minUpY, quatUpY(cur.quaternion));
          expect(Number.isFinite(cur.position.y)).toBe(true);
          expect(cur.position.y).toBeGreaterThan(deckY);
        }

        const endVeh = physics.getVehicleState(spec.id)!;
        const tel = physics.getVehicleTelemetry(spec.id);

        // Cleared the curb edge onto the raised curb terrace without tunneling or jamming
        expect(endVeh.position.z).toBeLessThan(0);
        expect(minUpY).toBeGreaterThan(0.75);
        expect(tel.floorGuardCount).toBe(0);
        expect(tel.terrainFallbackCount).toBe(0);
        expect(tel.freeze.suspectedFreeze).toBe(false);
      } finally {
        physics.dispose();
      }
    }
  });

  it("A14: climbs 5, 10, and 15 degree ramps with real Rapier wheel support, stops on slope, restarts, and descends cleanly", async () => {
    for (const slopeDeg of [5, 10, 15]) {
      const { physics, deckY, spec } = await createFlatPadMotorcycleWorld(0, 18, 0);
      try {
        const theta = (slopeDeg * Math.PI) / 180;
        const rampHalfLen = 28; // 56m ramp so climb, stop, restart, and descent all remain on the sloped deck
        const rampHalfThick = 0.25;
        // Position ramp so entry toe top surface meets deckY seamlessly at z = 6
        const entryZ = 6;
        const centerZ = entryZ - rampHalfLen * Math.cos(theta) - rampHalfThick * Math.sin(theta);
        const centerY = deckY + rampHalfLen * Math.sin(theta) - rampHalfThick * Math.cos(theta);

        physics.addStaticBoxObstacle(
          0,
          centerY,
          centerZ,
          5.0,
          rampHalfThick,
          rampHalfLen,
          0,
          theta,
          "ramp"
        );

        const startY = physics.getVehicleState(spec.id)!.position.y;

        // 1. Climb onto the ramp at controlled speed
        for (let i = 0; i < 160; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0.55, 0, false);
          physics.stepSimulation(FIXED_DT);
          const cur = physics.getVehicleState(spec.id)!;
          if (cur.position.z < entryZ - 8) break;
        }
        const climbedPos = physics.getVehicleState(spec.id)!.position.clone();
        const expectedMinRise = 4.0 * Math.tan(theta);
        expect(climbedPos.y - startY).toBeGreaterThan(expectedMinRise);

        // 2. Brake & hold to a complete stop ON the ramp
        for (let i = 0; i < 150; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0, 0, true);
          physics.stepSimulation(FIXED_DT);
        }
        const stoppedPos = physics.getVehicleState(spec.id)!.position.clone();
        const stoppedSpeed = physics.getVehicleState(spec.id)!.speedMs;
        expect(Math.abs(stoppedSpeed)).toBeLessThan(0.25);

        // Verify zero rollback while holding handbrake for another 1s
        for (let i = 0; i < 60; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0, 0, true);
          physics.stepSimulation(FIXED_DT);
        }
        const heldPos = physics.getVehicleState(spec.id)!.position.clone();
        expect(heldPos.distanceTo(stoppedPos)).toBeLessThan(0.2);

        // 3. Restart uphill from standstill on the slope
        for (let i = 0; i < 80; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0.9, 0, false);
          physics.stepSimulation(FIXED_DT);
        }
        const restartedPos = physics.getVehicleState(spec.id)!.position.clone();
        expect(restartedPos.y).toBeGreaterThan(heldPos.y + 4.0 * Math.tan(theta));
        expect(restartedPos.z).toBeLessThan(heldPos.z - 4.0);

        // 4. Brake to stop at upper slope, then execute controlled reverse descent down the ramp
        for (let i = 0; i < 150; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0, 0, true);
          physics.stepSimulation(FIXED_DT);
          if (Math.abs(physics.getVehicleState(spec.id)!.speedMs) < 0.15) break;
        }
        const descentStartPos = physics.getVehicleState(spec.id)!.position.clone();
        for (let i = 0; i < 180; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, -0.7, 0, false);
          physics.stepSimulation(FIXED_DT);
          if (physics.getVehicleState(spec.id)!.position.z > heldPos.z + 2.0) break;
        }
        const descendedVeh = physics.getVehicleState(spec.id)!;
        const upY = quatUpY(descendedVeh.quaternion);
        const tel = physics.getVehicleTelemetry(spec.id);

        expect(descendedVeh.position.z).toBeGreaterThan(descentStartPos.z + 4.0);
        expect(descendedVeh.position.y).toBeLessThan(descentStartPos.y - 3.0 * Math.tan(theta));
        expect(upY).toBeGreaterThan(0.75);
        expect(tel.terrainFallbackCount).toBe(0);
        expect(tel.floorGuardCount).toBe(0);
        expect(tel.freeze.suspectedFreeze).toBe(false);
      } finally {
        physics.dispose();
      }
    }
  });

  it("Baseline Defect #1 (H-12 campus buildings): h12-scooter escapes contact with campus & South Ring Arena buildings without nose-lock", async () => {
    const worldData = getH12World();
    const physics = await PhysicsWorld.create(worldData, VEHICLE_SPECS);
    try {
      const targetBuildingIds = ["bld_1256889785", "bld_1152605115"] as const;
      const spec = getScooterSpec();
      const eqComp = Math.min(0.95, 9.81 / (1.12 * spec.suspensionStiffness));
      const restHeight =
        spec.heightM * 0.25 + (1 - eqComp) * spec.suspensionRestM + spec.wheelRadiusM + 0.14;

      for (const bId of targetBuildingIds) {
        const b = worldData.buildings.find((entry) => entry.id === bId);
        if (!b) continue;

        // Place motorcycle 4m south of the building's south edge facing north (-Z) straight into it
        const approachX = b.centroid[0];
        const approachZ = b.bbox.maxZ + 4.0;
        const groundY = sampleTerrainHeight(approachX, approachZ);
        physics.resetVehicleControlState("h12-scooter", {
          x: approachX,
          y: groundY + restHeight,
          z: approachZ,
          yawRad: 0,
        });

        // Drive nose-first into the building wall
        for (let i = 0; i < 120; i++) {
          physics.stepVehicles(FIXED_DT, "h12-scooter", 1.0, 0, false);
          physics.stepSimulation(FIXED_DT);
        }

        const veh = physics.getVehicleState("h12-scooter")!;
        const startYaw = quatForwardYaw(veh.quaternion);
        const startPos = veh.position.clone();
        let maxAngVelY = 0;

        // Steer right with forward throttle for 2.5s — must pivot and disengage instead of locking dead
        for (let i = 0; i < 150; i++) {
          physics.stepVehicles(FIXED_DT, "h12-scooter", 1.0, 1.0, false);
          physics.stepSimulation(FIXED_DT);
          maxAngVelY = Math.max(maxAngVelY, Math.abs(veh.body.angvel().y));
        }

        const endYaw = quatForwardYaw(veh.quaternion);
        const yawChange = Math.abs(
          Math.atan2(Math.sin(endYaw - startYaw), Math.cos(endYaw - startYaw))
        );
        const displacement = veh.position.distanceTo(startPos);

        expect(maxAngVelY).toBeGreaterThan(0.12);
        expect(yawChange).toBeGreaterThan(0.2);
        expect(displacement).toBeGreaterThan(0.25);
        expect(physics.getVehicleTelemetry("h12-scooter").freeze.suspectedFreeze).toBe(false);
      }
    } finally {
      physics.dispose();
    }
  });

  it("A65 & ST-07: post-step snapshots match live Rapier body transforms to < 1e-5m with zero 1-tick lag", async () => {
    const { physics, spec } = await createFlatPadMotorcycleWorld(0, 30, 0);
    try {
      for (let i = 0; i < 90; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0.25, false);
        physics.stepSimulation(FIXED_DT);

        const veh = physics.getVehicleState(spec.id)!;
        const liveT = veh.body.translation();
        const liveR = veh.body.rotation();

        const posErr = Math.hypot(
          veh.position.x - liveT.x,
          veh.position.y - liveT.y,
          veh.position.z - liveT.z
        );
        const quatErr = Math.hypot(
          veh.quaternion.x - liveR.x,
          veh.quaternion.y - liveR.y,
          veh.quaternion.z - liveR.z,
          veh.quaternion.w - liveR.w
        );
        expect(posErr).toBeLessThan(1e-5);
        expect(quatErr).toBeLessThan(1e-5);
      }

      // Calling publishPostStepSnapshots again on the same tick is idempotent (no duplicate telemetry push)
      const countBefore = physics.getVehicleTelemetry(spec.id).ring.length;
      physics.publishPostStepSnapshots(FIXED_DT);
      const countAfter = physics.getVehicleTelemetry(spec.id).ring.length;
      expect(countAfter).toBe(countBefore);
    } finally {
      physics.dispose();
    }
  });

  it("PH-09 & PH-17 & driving collision policy: parked vehicles sleep, wake on input, reset cleanly, and enforce player collider policy", async () => {
    const { physics, spec } = await createFlatPadMotorcycleWorld(0, 0, 0);
    try {
      // Explicit player collision policy control
      expect(physics.isPlayerColliderEnabled()).toBe(true);
      physics.setPlayerDrivingCollisionPolicy("mounted_ignore_own_vehicle");
      expect(physics.isPlayerColliderEnabled()).toBe(false);
      physics.setPlayerDrivingCollisionPolicy("recovering_suspended");
      expect(physics.isPlayerColliderEnabled()).toBe(false);
      physics.setPlayerDrivingCollisionPolicy("on_foot_default");
      expect(physics.isPlayerColliderEnabled()).toBe(true);

      // Parked vehicle settles and goes to sleep
      for (let i = 0; i < 120; i++) {
        physics.stepVehicles(FIXED_DT, null, 0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      const veh = physics.getVehicleState(spec.id)!;
      expect(veh.body.isSleeping()).toBe(true);

      // Driver throttle input wakes the vehicle immediately and accelerates cleanly
      for (let i = 0; i < 45; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      expect(veh.body.isSleeping()).toBe(false);
      expect(veh.speedMs).toBeGreaterThan(2.0);

      // resetVehicleControlState clears velocities/control state and wakes body cleanly
      physics.resetVehicleControlState(spec.id, {
        x: 5,
        y: veh.position.y,
        z: 5,
        yawRad: Math.PI * 0.5,
      });
      const lv = veh.body.linvel();
      const av = veh.body.angvel();
      expect(Math.hypot(lv.x, lv.y, lv.z)).toBe(0);
      expect(Math.hypot(av.x, av.y, av.z)).toBe(0);
      expect(veh.speedMs).toBe(0);
      expect(veh.steerAngle).toBe(0);
      expect(veh.braking).toBe(false);
      expect(veh.position.x).toBeCloseTo(5, 4);
      expect(veh.position.z).toBeCloseTo(5, 4);
      expect(veh.body.isSleeping()).toBe(false);
    } finally {
      physics.dispose();
    }
  });

  it("A08 & ST-11: findSafeExitPosition picks clear side beside walls, rejects thin-wall jump, and fails when boxed in", async () => {
    const { physics, deckY, spec } = await createFlatPadMotorcycleWorld(0, 0, 0);
    try {
      const veh = physics.getVehicleState(spec.id)!;
      const minClearance = spec.widthM * 0.5 + 0.55;

      // 1. Open pad -> chooses "left" with sufficient chassis clearance
      const openExit = physics.findSafeExitPosition(spec.id);
      expect(openExit.ok).toBe(true);
      if (openExit.ok) {
        expect(openExit.side).toBe("left");
        expect(Math.hypot(openExit.position.x - veh.position.x, openExit.position.z - veh.position.z)).toBeGreaterThanOrEqual(
          minClearance
        );
        expect(Math.abs(openExit.position.y - deckY)).toBeLessThan(0.25);
      }

      // 2. Place a thin wall on the left (-X) at x = -0.65 -> must NOT jump through wall; selects "right"
      physics.addStaticBoxObstacle(-0.65, deckY + 1.5, 0, 0.12, 1.5, 4.0, 0, 0, "wall");
      const rightExit = physics.findSafeExitPosition(spec.id);
      expect(rightExit.ok).toBe(true);
      if (rightExit.ok) {
        expect(rightExit.side).toBe("right");
        expect(rightExit.position.x).toBeGreaterThan(veh.position.x + minClearance * 0.9);
      }

      // 3. Box in right (+X) and rear (+Z) tightly as well -> all 5 candidates obstructed
      physics.addStaticBoxObstacle(0.65, deckY + 1.5, 0, 0.12, 1.5, 4.0, 0, 0, "wall");
      physics.addStaticBoxObstacle(0, deckY + 1.5, 1.35, 3.0, 1.5, 0.15, 0, 0, "wall");
      const boxedExit = physics.findSafeExitPosition(spec.id);
      expect(boxedExit.ok).toBe(false);
      if (!boxedExit.ok) {
        expect(boxedExit.reason).toBe("all_exit_candidates_obstructed");
      }
    } finally {
      physics.dispose();
    }
  });

  it("PH-11: high-speed full-lock cornering remains critically damped without roll oscillation or tip-over", async () => {
    const { physics, spec } = await createFlatPadMotorcycleWorld(0, 60, 0);
    try {
      // Accelerate to ~75 km/h
      for (let i = 0; i < 150; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      expect(physics.getVehicleState(spec.id)!.speedMs * 3.6).toBeGreaterThan(60);

      // Slalom full-lock right then full-lock left at high speed
      let minUpY = 1;
      let maxRollRate = 0;
      for (let i = 0; i < 180; i++) {
        const steer = i < 90 ? 1.0 : -1.0;
        physics.stepVehicles(FIXED_DT, spec.id, 0.85, steer, false);
        physics.stepSimulation(FIXED_DT);
        const cur = physics.getVehicleState(spec.id)!;
        minUpY = Math.min(minUpY, quatUpY(cur.quaternion));
        const av = cur.body.angvel();
        maxRollRate = Math.max(maxRollRate, Math.hypot(av.x, av.z));
      }

      expect(minUpY).toBeGreaterThan(0.88);
      expect(maxRollRate).toBeLessThan(2.5);
      expect(physics.getVehicleTelemetry(spec.id).floorGuardCount).toBe(0);
    } finally {
      physics.dispose();
    }
  });

  it("PLAY-01 & PLAY-06 (T037): validates spawn/recovery clearance against H-12 building colliders and parked vehicles", async () => {
    const worldData = getH12World();
    const physics = await PhysicsWorld.create(worldData, VEHICLE_FIXTURE_SPECS);
    try {
      const [sx, , sz] = worldData.spawnPoint;
      expect(physics.isSpawnPositionClear(sx, sz)).toBe(true);
      const directSpawn = physics.validateSafeOnFootPosition(sx, sz);
      expect(directSpawn.ok).toBe(true);
      expect(directSpawn.adjusted).toBe(false);

      // Inside a real campus building collider -> rejected & relocated to clear walkable ground
      const bld = worldData.buildings.find(
        (b) => b.bbox.maxX - b.bbox.minX >= 6 && b.bbox.maxZ - b.bbox.minZ >= 6
      );
      expect(bld).toBeDefined();
      const [bx, bz] = bld!.centroid;
      expect(physics.isSpawnPositionClear(bx, bz)).toBe(false);
      const recoveredFromBuilding = physics.validateSafeOnFootPosition(bx, bz, 30);
      expect(recoveredFromBuilding.ok).toBe(true);
      expect(recoveredFromBuilding.adjusted).toBe(true);
      expect(
        physics.isSpawnPositionClear(
          recoveredFromBuilding.position.x,
          recoveredFromBuilding.position.z
        )
      ).toBe(true);

      // Inside parked vehicle chassis (both motorcycles & sedan) -> rejected & relocated safely
      for (const vehicleId of ["h12-scooter", "h12-commuter-bike", "h12-sedan"] as const) {
        const veh = physics.getVehicleState(vehicleId)!;
        expect(physics.isSpawnPositionClear(veh.position.x, veh.position.z)).toBe(false);
        const recoveredFromVehicle = physics.validateSafeOnFootPosition(
          veh.position.x,
          veh.position.z,
          12
        );
        expect(recoveredFromVehicle.ok).toBe(true);
        expect(recoveredFromVehicle.adjusted).toBe(true);
        expect(
          physics.isSpawnPositionClear(
            recoveredFromVehicle.position.x,
            recoveredFromVehicle.position.z
          )
        ).toBe(true);
      }
    } finally {
      physics.dispose();
    }
  });

  it("PLAY-05 (T038): bounds extreme contact impulses and sanitizes synthetic velocity/NaN spikes on both motorcycles", async () => {
    const bikeSpecs = [getScooterSpec(), COMMUTER_MOTORCYCLE_SPEC] as const;

    for (const bikeSpec of bikeSpecs) {
      const { physics, deckY, spec } = await createFlatPadVehicleWorld(bikeSpec, 0, 14, 0);
      try {
        // Place a solid parked-obstacle wall + sharp 0.12m curb in path
        physics.addStaticBoxObstacle(0, deckY + 0.06, 6, 4.0, 0.06, 0.35, 0, 0, "curb");
        physics.addStaticBoxObstacle(0.18, deckY + 1.0, 0, 1.2, 1.0, 0.6, 0, 0, "wall");

        const veh = physics.getVehicleState(spec.id)!;
        // High-speed oblique collision into curb + obstacle
        veh.body.setLinvel({ x: 0, y: 0, z: -22.0 }, true);
        physics.publishPostStepSnapshots(FIXED_DT);

        let maxUpSpeed = -Infinity;
        let minDownSpeed = Infinity;
        let maxAngSpeed = 0;
        let maxHorizSpeed = 0;

        for (let i = 0; i < 120; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0.6, 0.2, false);
          physics.stepSimulation(FIXED_DT);
          const cur = physics.getVehicleState(spec.id)!;
          const lv = cur.body.linvel();
          const av = cur.body.angvel();

          expect(Number.isFinite(cur.position.x)).toBe(true);
          expect(Number.isFinite(cur.position.y)).toBe(true);
          expect(Number.isFinite(cur.position.z)).toBe(true);
          expect(Number.isFinite(cur.speedMs)).toBe(true);
          expect(cur.position.y).toBeGreaterThan(deckY - 0.5);

          maxUpSpeed = Math.max(maxUpSpeed, lv.y);
          minDownSpeed = Math.min(minDownSpeed, lv.y);
          maxHorizSpeed = Math.max(maxHorizSpeed, Math.hypot(lv.x, lv.z));
          maxAngSpeed = Math.max(maxAngSpeed, Math.hypot(av.x, av.y, av.z));
        }

        expect(maxUpSpeed).toBeLessThanOrEqual(11.55);
        expect(minDownSpeed).toBeGreaterThanOrEqual(-22.05);
        expect(maxHorizSpeed).toBeLessThanOrEqual(40.0);
        expect(maxAngSpeed).toBeLessThanOrEqual(6.55);

        // Synthetic extreme linear + angular impulse spike must be bounded on the very next step
        veh.body.setLinvel({ x: 80, y: 45, z: -90 }, true);
        veh.body.setAngvel({ x: 35, y: 25, z: -30 }, true);
        physics.stepSimulation(FIXED_DT);

        const postSpikeLv = veh.body.linvel();
        const postSpikeAv = veh.body.angvel();
        expect(Math.hypot(postSpikeLv.x, postSpikeLv.z)).toBeLessThanOrEqual(
          Math.max((spec.maxSpeedKmh / 3.6) * 1.45, 36.0) + 0.05
        );
        expect(postSpikeLv.y).toBeLessThanOrEqual(11.55);
        expect(Math.hypot(postSpikeAv.x, postSpikeAv.y, postSpikeAv.z)).toBeLessThanOrEqual(6.55);
        expect(physics.getVehicleTelemetry(spec.id).contactImpulseClampCount).toBeGreaterThan(0);

        // Synthetic NaN velocity injection recovers cleanly to finite safe state
        veh.body.setLinvel({ x: Number.NaN, y: Number.POSITIVE_INFINITY, z: 0 }, true);
        physics.stepSimulation(FIXED_DT);
        const recovered = physics.getVehicleState(spec.id)!;
        const recLv = recovered.body.linvel();
        expect(Number.isFinite(recovered.position.x)).toBe(true);
        expect(Number.isFinite(recovered.position.y)).toBe(true);
        expect(Number.isFinite(recovered.position.z)).toBe(true);
        expect(Number.isFinite(recLv.x)).toBe(true);
        expect(Number.isFinite(recLv.y)).toBe(true);
        expect(Number.isFinite(recLv.z)).toBe(true);
      } finally {
        physics.dispose();
      }
    }
  });

  it("PLAY-03 & PLAY-07 (T037, T038): dual motorcycles (h12-scooter + h12-commuter-bike) pass acceleration, turning, braking, reverse, curb clearance, and 60 Hz snapshot parity", async () => {
    const bikeSpecs = [getScooterSpec(), COMMUTER_MOTORCYCLE_SPEC] as const;

    for (const bikeSpec of bikeSpecs) {
      // 1. Sustained acceleration, turning, braking, reverse, and 60 Hz post-step snapshot parity
      const { physics, spec } = await createFlatPadVehicleWorld(bikeSpec, 0, 60, 0);
      try {
        // Accelerate to >= 30 km/h within 8s
        let reached30KmhSec: number | null = null;
        for (let i = 1; i <= 480; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
          physics.stepSimulation(FIXED_DT);
          const veh = physics.getVehicleState(spec.id)!;
          const liveT = veh.body.translation();
          const liveR = veh.body.rotation();
          expect(
            Math.hypot(veh.position.x - liveT.x, veh.position.y - liveT.y, veh.position.z - liveT.z)
          ).toBeLessThan(1e-5);
          expect(
            Math.hypot(
              veh.quaternion.x - liveR.x,
              veh.quaternion.y - liveR.y,
              veh.quaternion.z - liveR.z,
              veh.quaternion.w - liveR.w
            )
          ).toBeLessThan(1e-5);

          if (reached30KmhSec === null && veh.speedMs * 3.6 >= 30) {
            reached30KmhSec = i * FIXED_DT;
            break;
          }
        }
        expect(reached30KmhSec).not.toBeNull();
        expect(reached30KmhSec!).toBeLessThanOrEqual(8.0);

        // Sustained right turn followed by left turn remains upright and responsive
        const yawBeforeTurn = quatForwardYaw(physics.getVehicleState(spec.id)!.quaternion);
        for (let i = 0; i < 60; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 0.7, 0.85, false);
          physics.stepSimulation(FIXED_DT);
          expect(quatUpY(physics.getVehicleState(spec.id)!.quaternion)).toBeGreaterThan(0.85);
        }
        const yawAfterRightTurn = quatForwardYaw(physics.getVehicleState(spec.id)!.quaternion);
        const turnDelta = Math.abs(
          Math.atan2(
            Math.sin(yawAfterRightTurn - yawBeforeTurn),
            Math.cos(yawAfterRightTurn - yawBeforeTurn)
          )
        );
        expect(turnDelta).toBeGreaterThan(0.25);

        // Brake cleanly from >= 30 km/h to standstill without instant reverse snap
        physics.resetVehicleControlState(spec.id, {
          x: 0,
          y: physics.getVehicleState(spec.id)!.position.y,
          z: 60,
          yawRad: 0,
        });
        for (let i = 0; i < 300; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
          physics.stepSimulation(FIXED_DT);
          if (physics.getVehicleState(spec.id)!.speedMs >= 30 / 3.6) break;
        }
        const brakeStartZ = physics.getVehicleState(spec.id)!.position.z;
        let stopDistanceM = 0;
        let sawInstantReverse = false;
        for (let i = 0; i < 300; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
          physics.stepSimulation(FIXED_DT);
          const cur = physics.getVehicleState(spec.id)!;
          if (cur.speedMs < -0.1) sawInstantReverse = true;
          if (cur.speedMs <= 0.15) {
            stopDistanceM = brakeStartZ - cur.position.z;
            break;
          }
        }
        expect(sawInstantReverse).toBe(false);
        expect(stopDistanceM).toBeGreaterThan(3.0);
        expect(stopDistanceM).toBeLessThanOrEqual(15.0);

        // Controlled reverse after stop
        for (let i = 0; i < 100; i++) {
          physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
          physics.stepSimulation(FIXED_DT);
        }
        expect(physics.getVehicleState(spec.id)!.speedMs).toBeLessThan(-1.5);

        const tel = physics.getVehicleTelemetry(spec.id);
        expect(tel.ring[tel.ring.length - 1]!.groundedWheels).toBe(2);
        expect(tel.floorGuardCount).toBe(0);
        expect(tel.boundaryCorrectionCount).toBe(0);
        expect(tel.terrainFallbackCount).toBe(0);
        expect(tel.freeze.suspectedFreeze).toBe(false);
      } finally {
        physics.dispose();
      }

      // 2. Curb clearance (0.05m & 0.10m) on each motorcycle without tunneling or tip-over
      for (const curbHeightM of [0.05, 0.1]) {
        const { physics: curbPhys, deckY, spec: curbSpec } = await createFlatPadVehicleWorld(
          bikeSpec,
          0,
          14,
          0
        );
        try {
          curbPhys.addStaticBoxObstacle(
            0,
            deckY + curbHeightM * 0.5,
            -4,
            6.0,
            curbHeightM * 0.5,
            8.0,
            0,
            0,
            "curb"
          );

          let minUpY = 1;
          for (let i = 0; i < 240; i++) {
            curbPhys.stepVehicles(FIXED_DT, curbSpec.id, 0.85, 0, false);
            curbPhys.stepSimulation(FIXED_DT);
            const cur = curbPhys.getVehicleState(curbSpec.id)!;
            minUpY = Math.min(minUpY, quatUpY(cur.quaternion));
            expect(cur.position.y).toBeGreaterThan(deckY);
          }

          const endVeh = curbPhys.getVehicleState(curbSpec.id)!;
          const curbTel = curbPhys.getVehicleTelemetry(curbSpec.id);
          expect(endVeh.position.z).toBeLessThan(0);
          expect(minUpY).toBeGreaterThan(0.75);
          expect(curbTel.floorGuardCount).toBe(0);
          expect(curbTel.terrainFallbackCount).toBe(0);
          expect(curbTel.freeze.suspectedFreeze).toBe(false);
        } finally {
          curbPhys.dispose();
        }
      }
    }
  });
});

describe("Campus Bicycle Physics, Disconnected Arcade Floor & ShuttleVisualSystem (M07, M08, M27, M28, M34)", () => {
  it("M07 & M08: CAMPUS_BICYCLE_SPEC spawns, accelerates cleanly, steers smoothly, brakes to zero, and has zero floor guards", async () => {
    const { physics, spec } = await createFlatPadVehicleWorld(CAMPUS_BICYCLE_SPEC, 0, 50, 0);
    try {
      const initialVeh = physics.getVehicleState(spec.id);
      expect(initialVeh).toBeDefined();
      expect(initialVeh!.spec.vehicleClass).toBe("bicycle");

      // 1. Agile low-mass pedaling acceleration without flipping or stalling
      let reached20KmhSec: number | null = null;
      let maxSpeedMs = 0;
      let minUpY = 1;

      for (let i = 1; i <= 240; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        const veh = physics.getVehicleState(spec.id)!;
        maxSpeedMs = Math.max(maxSpeedMs, veh.speedMs);
        minUpY = Math.min(minUpY, quatUpY(veh.quaternion));
        if (reached20KmhSec === null && veh.speedMs * 3.6 >= 20) {
          reached20KmhSec = i * FIXED_DT;
        }
      }

      expect(reached20KmhSec).not.toBeNull();
      expect(reached20KmhSec!).toBeLessThanOrEqual(4.0);
      expect(maxSpeedMs).toBeGreaterThanOrEqual(6.5);
      expect(maxSpeedMs).toBeLessThanOrEqual(CAMPUS_BICYCLE_SPEC.maxSpeedMs + 1.0);
      expect(minUpY).toBeGreaterThan(0.88);

      // Verify 2-wheel centerline contact model invariants
      const accelVeh = physics.getVehicleState(spec.id)!;
      const accelTel = physics.getVehicleTelemetry(spec.id);
      const accelLatest = accelTel.ring[accelTel.ring.length - 1]!;
      expect(accelLatest.groundedWheels).toBe(2);
      expect(accelLatest.wheelContactFraction).toBe(1);
      expect(accelVeh.wheelCompressions[0]).toBeCloseTo(accelVeh.wheelCompressions[1], 6);
      expect(accelVeh.wheelCompressions[2]).toBeCloseTo(accelVeh.wheelCompressions[3], 6);

      // 2. Smooth right then left steering stays upright without wobbling or tipping
      const yawBeforeRight = quatForwardYaw(accelVeh.quaternion);
      for (let i = 0; i < 50; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 0.7, 0.85, false);
        physics.stepSimulation(FIXED_DT);
        minUpY = Math.min(minUpY, quatUpY(physics.getVehicleState(spec.id)!.quaternion));
      }
      const yawAfterRight = quatForwardYaw(physics.getVehicleState(spec.id)!.quaternion);
      const rightTurnDelta = Math.abs(
        Math.atan2(
          Math.sin(yawAfterRight - yawBeforeRight),
          Math.cos(yawAfterRight - yawBeforeRight)
        )
      );
      expect(rightTurnDelta).toBeGreaterThan(0.3);

      for (let i = 0; i < 50; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, 0.7, -0.85, false);
        physics.stepSimulation(FIXED_DT);
        minUpY = Math.min(minUpY, quatUpY(physics.getVehicleState(spec.id)!.quaternion));
      }
      expect(minUpY).toBeGreaterThan(0.86);

      // 3. Gentle brake curve brings bicycle smoothly to zero without instant reverse snap
      let sawBraking = false;
      let sawInstantReverse = false;
      let stopped = false;
      for (let i = 0; i < 240; i++) {
        physics.stepVehicles(FIXED_DT, spec.id, -1.0, 0, false);
        physics.stepSimulation(FIXED_DT);
        const veh = physics.getVehicleState(spec.id)!;
        if (veh.braking) sawBraking = true;
        if (veh.speedMs < -0.1) sawInstantReverse = true;
        if (veh.speedMs <= 0.12) {
          stopped = true;
          break;
        }
      }
      expect(sawBraking).toBe(true);
      expect(sawInstantReverse).toBe(false);
      expect(stopped).toBe(true);

      const finalTel = physics.getVehicleTelemetry(spec.id);
      expect(finalTel.floorGuardCount).toBe(0);
      expect(finalTel.terrainFallbackCount).toBe(0);
      expect(finalTel.boundaryCorrectionCount).toBe(0);
      expect(finalTel.freeze.suspectedFreeze).toBe(false);
    } finally {
      physics.dispose();
    }
  });

  it("M34-T01: PhysicsWorld registers disconnected Fictional Arcade [4840..5060] floor collider with seamless raycastGround, on-foot & vehicle support", async () => {
    const worldData = getH12World();
    const specs: readonly AnyVehicleSpec[] = [
      ...VEHICLE_FIXTURE_SPECS,
      CAMPUS_BICYCLE_SPEC,
      ELECTRIC_SHUTTLE_SPEC,
    ];
    const physics = await PhysicsWorld.create(worldData, specs);
    try {
      // Both bicycle and electric_shuttle specs spawned cleanly via AnyVehicleSpec[]
      expect(physics.getVehicleState(CAMPUS_BICYCLE_SPEC.id)).toBeDefined();
      expect(physics.getVehicleState(ELECTRIC_SHUTTLE_SPEC.id)).toBeDefined();

      // 1. Campus raycastGround hits heightfield matching sampleTerrainHeight
      const campusHit = physics.raycastGround(224.43, 311.2);
      expect(campusHit.hit).toBe(true);
      expect(Math.abs(campusHit.y - sampleTerrainHeight(224.43, 311.2))).toBeLessThan(0.15);
      expect(campusHit.normal.y).toBeGreaterThan(0.85);

      // 2. Disconnected arcade raycastGround hits static floor box across [4840..5060]
      const expectedArcadeY = sampleTerrainHeight(ACTION_ARENA_CENTER[0], ACTION_ARENA_CENTER[2]);
      expect(physics.getArcadeFloorY()).toBeCloseTo(expectedArcadeY, 5);

      const arcadeProbeCoords: ReadonlyArray<readonly [number, number]> = [
        [ACTION_ARENA_CENTER[0], ACTION_ARENA_CENTER[2]],
        [ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2]],
        [4850, 4850],
        [5050, 5050],
      ];
      for (const [ax, az] of arcadeProbeCoords) {
        const hit = physics.raycastGround(ax, az);
        expect(hit.hit).toBe(true);
        expect(Math.abs(hit.y - expectedArcadeY)).toBeLessThan(0.05);
        expect(hit.normal.y).toBeGreaterThan(0.99);
      }

      // 3. Player teleported into disconnected arcade stays grounded & inside [4840..5060] when walking
      const safeArcade = physics.validateSafeOnFootPosition(
        ACTION_ARENA_ENTRY[0],
        ACTION_ARENA_ENTRY[2]
      );
      expect(safeArcade.ok).toBe(true);
      expect(Math.abs(safeArcade.position.y - expectedArcadeY)).toBeLessThan(0.1);

      physics.teleportPlayer(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2], 0);
      physics.stepVehicles(FIXED_DT, null, 0, 0, false);
      physics.stepSimulation(FIXED_DT);
      // Settle player capsule onto the static arcade floor box after teleport (stepping parked vehicles like H12Engine)
      for (let i = 0; i < 15; i++) {
        physics.stepPlayerOnFoot(FIXED_DT, 0, 0, Math.PI, false, false, false);
        physics.stepVehicles(FIXED_DT, null, 0, 0, false);
        physics.stepSimulation(FIXED_DT);
      }
      for (let i = 0; i < 45; i++) {
        const out = physics.stepPlayerOnFoot(FIXED_DT, 1, 0, Math.PI, false, false, false);
        physics.stepVehicles(FIXED_DT, null, 0, 0, false);
        physics.stepSimulation(FIXED_DT);
        expect(out.grounded).toBe(true);
        expect(out.position.x).toBeGreaterThanOrEqual(4844);
        expect(out.position.x).toBeLessThanOrEqual(5056);
        expect(out.position.z).toBeGreaterThanOrEqual(4844);
        expect(out.position.z).toBeLessThanOrEqual(5056);
        expect(Math.abs(out.position.y - expectedArcadeY)).toBeLessThan(0.35);
      }

      // 4. Driving a vehicle inside the disconnected arcade runs on static floor collider with zero guards
      const bikeSpec = CAMPUS_BICYCLE_SPEC;
      const eqComp = Math.min(0.95, 9.81 / (1.12 * bikeSpec.suspensionStiffness));
      const restHeight =
        bikeSpec.heightM * 0.25 +
        (1 - eqComp) * bikeSpec.suspensionRestM +
        bikeSpec.wheelRadiusM +
        0.14;
      physics.resetVehicleControlState(bikeSpec.id, {
        x: ACTION_ARENA_CENTER[0],
        y: expectedArcadeY + restHeight,
        z: ACTION_ARENA_CENTER[2],
        yawRad: 0,
      });

      for (let i = 0; i < 90; i++) {
        physics.stepVehicles(FIXED_DT, bikeSpec.id, 1.0, 0.1, false);
        physics.stepSimulation(FIXED_DT);
      }
      const arcadeBike = physics.getVehicleState(bikeSpec.id)!;
      const arcadeTel = physics.getVehicleTelemetry(bikeSpec.id);
      expect(arcadeBike.position.x).toBeGreaterThanOrEqual(4845);
      expect(arcadeBike.position.z).toBeGreaterThanOrEqual(4845);
      expect(arcadeBike.speedMs).toBeGreaterThan(3.0);
      expect(arcadeTel.floorGuardCount).toBe(0);
      expect(arcadeTel.terrainFallbackCount).toBe(0);
      expect(arcadeTel.boundaryCorrectionCount).toBe(0);

      const exitRes = physics.findSafeExitPosition(bikeSpec.id);
      expect(exitRes.ok).toBe(true);
      if (exitRes.ok) {
        expect(Math.abs(exitRes.position.y - expectedArcadeY)).toBeLessThan(0.25);
      }
    } finally {
      physics.dispose();
    }
  });

  it("M27 & M28: ShuttleVisualSystem syncs shuttles, wheels, live LED signboard, passenger pool, player seat transform & obstacles", () => {
    const scene = new THREE.Scene();
    const shuttleSim = new CampusShuttleSystem();
    const visuals = new ShuttleVisualSystem(scene);

    try {
      const snap1 = shuttleSim.step(1 / 60, { timeOfDayHours: 17.1 });
      visuals.sync(snap1.shuttles, 1 / 60);

      expect(visuals.getShuttleIds()).toEqual(["shuttle_green_1", "shuttle_green_2"]);
      const obstacles = visuals.getShuttleObstacles();
      expect(obstacles).toHaveLength(2);
      expect(obstacles[0]!.radiusM).toBeGreaterThan(1.5);

      const firstShuttle = snap1.shuttles[0]!;
      const shuttleVisual = visuals.getShuttleVisual(firstShuttle.id)!;
      expect(shuttleVisual).toBeTruthy();

      // Grounded near sampleTerrainHeight
      const expectedY = sampleTerrainHeight(firstShuttle.position[0], firstShuttle.position[1]);
      expect(Math.abs(shuttleVisual.group.position.y - expectedY)).toBeLessThan(0.4);

      // Advance simulation & verify wheel rotation + player seat transform alignment
      const wheelRotBefore = shuttleVisual.wheels[0]!.rotation.x;
      const snap2 = shuttleSim.step(0.5, { timeOfDayHours: 17.1 });
      visuals.sync(snap2.shuttles, 0.5);
      expect(shuttleVisual.wheels[0]!.rotation.x).not.toBeCloseTo(wheelRotBefore, 3);

      // LED signboard reflects shuttle next stop & available seats
      const signState = shuttleVisual.getLastDestinationSignText();
      expect(signState.openSeats).toBe(snap2.shuttles[0]!.availableSeats);
      expect(signState.stopName.length).toBeGreaterThan(0);

      // Player seat transform returns exact world position, quaternion & forward yaw aligned with shuttle
      const seatTransform = visuals.getPlayerSeatTransform("shuttle_green_1", 2);
      expect(seatTransform).not.toBeNull();
      expect(Number.isFinite(seatTransform!.position.x)).toBe(true);
      expect(Number.isFinite(seatTransform!.position.y)).toBe(true);
      expect(Number.isFinite(seatTransform!.position.z)).toBe(true);
      expect(seatTransform!.position.y).toBeGreaterThan(expectedY + 0.5);
      expect(Number.isFinite(seatTransform!.yawRad)).toBe(true);
      expect(visuals.getPlayerSeatTransform("shuttle_green_1", 99)).toBeNull();
      expect(visuals.getPlayerSeatTransform("missing_shuttle", 0)).toBeNull();

      // Player occupied seat hides NPC avatar while keeping other occupied NPC seats visible
      const mockPlayerBoardedShuttle = {
        ...snap2.shuttles[0]!,
        seats: ["npc_a", "player", null, "npc_b", null, null] as readonly (string | null)[],
        playerBoarded: true,
        playerSeatIndex: 1,
        availableSeats: 3,
      };
      visuals.sync([mockPlayerBoardedShuttle, snap2.shuttles[1]!], 1 / 60);
      expect(shuttleVisual.passengerSeatAnchors[0]!.children[0]!.visible).toBe(true);
      expect(shuttleVisual.passengerSeatAnchors[1]!.children[0]!.visible).toBe(false);
      expect(shuttleVisual.passengerSeatAnchors[2]!.children[0]!.visible).toBe(false);
      expect(shuttleVisual.passengerSeatAnchors[3]!.children[0]!.visible).toBe(true);
      expect(shuttleVisual.getLastDestinationSignText().openSeats).toBe(3);
    } finally {
      visuals.dispose(scene);
    }

    expect(visuals.getShuttleObstacles()).toEqual([]);
    expect(scene.getObjectByName("H12_ElectricShuttles")).toBeUndefined();
  });

  it("M22 & M23: NpcAndTrafficSystem spawns all 14 named campus NPCs (8 story + 6 faculty/staff), keeps npc_faraz in arcade, and applies varied student body proportions", async () => {
    const publicRoot = path.resolve(import.meta.dirname, "../apps/web/public");
    setCharacterTemplateLoader(async (modelUrl: string) => {
      const relPath = modelUrl.replace(/^\/+/, "");
      const fileBuffer = await fs.readFile(path.join(publicRoot, relPath));
      const arrayBuffer = fileBuffer.buffer.slice(
        fileBuffer.byteOffset,
        fileBuffer.byteOffset + fileBuffer.byteLength
      );
      return parseCharacterGlbBuffer(arrayBuffer);
    });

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
        minPedestrians: 8,
        timeoutMs: 10_000,
      });
      expect(readiness.ok).toBe(true);
      expect(readiness.storyReady).toBe(4);
      expect(readiness.storyFailed).toBe(0);

      system.update(FIXED_DT, spawnPos, 0.85, { timeOfDayHours: 17.1, rainIntensity: 0 });
      const report = system.getPopulationPipelineReport(undefined, spawnPos);
      expect(report.loadedStoryNpcs).toBe(ALL_NAMED_CAMPUS_NPCS.length);
      expect(report.loadedStoryNpcs).toBe(14);

      // Every one of the 6 faculty/staff NPCs is mounted in the scene
      for (const staff of FACULTY_AND_STAFF_NPCS) {
        const grp = scene.getObjectByName(`StoryNpc_${staff.id}`);
        expect(grp).toBeDefined();
      }

      // Faraz remains inside the disconnected arcade district [4950, _, 4892]
      const farazGroup = scene.getObjectByName("StoryNpc_npc_faraz");
      expect(farazGroup).toBeDefined();
      expect(farazGroup!.position.x).toBeCloseTo(4950, 1);
      expect(farazGroup!.position.z).toBeCloseTo(4892, 1);

      // Scheduled students exhibit authentic height & shoulder proportion variation
      const heightScales = new Set<string>();
      const shoulderScales = new Set<string>();
      scene.traverse((obj) => {
        if (!obj.name.startsWith("Pedestrian_stu_")) return;
        const charRoot = obj.getObjectByName("RiggedCharacterRoot");
        const wrapper = charRoot?.children[0];
        if (!wrapper) return;
        heightScales.add(wrapper.scale.y.toFixed(3));
        shoulderScales.add(wrapper.scale.x.toFixed(3));
      });
      expect(heightScales.size).toBeGreaterThanOrEqual(6);
      expect(shoulderScales.size).toBeGreaterThanOrEqual(6);
    } finally {
      system.dispose(scene);
      setCharacterTemplateLoader(null);
      clearCharacterTemplateCache();
    }
  }, 30_000);
});
