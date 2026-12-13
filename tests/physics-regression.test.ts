import { describe, expect, it } from "vitest";
import { getH12World, sampleTerrainHeight, VEHICLE_SPECS } from "@h12/content";
import { PhysicsWorld } from "../packages/engine/src/physics/PhysicsWorld";

describe("PhysicsWorld terrain heightfield & vehicle driving regression", () => {
  it("aligns Rapier heightfield X/Z axes with sampleTerrainHeight across non-diagonal campus and arena coordinates", async () => {
    const worldData = getH12World();
    const physics = await PhysicsWorld.create(worldData, VEHICLE_SPECS);
    try {
      physics.stepSimulation(1 / 60);

      const probeCoords: Array<[number, number]> = [
        [224.43, 311.2], // Knowledge Commons spawn
        [-318.0, 358.0], // South Ring Quarry Arena entry (far off X=Z diagonal)
        [358.0, -318.0], // Transposed mirror coordinate
        [-220.0, -180.0], // North-West campus slope
        [180.0, -260.0], // North-East hills edge
      ];

      for (const [x, z] of probeCoords) {
        const expectedY = sampleTerrainHeight(x, z);
        const ray = new physics.rapier.Ray({ x, y: expectedY + 40, z }, { x: 0, y: -1, z: 0 });
        const hit = physics.world.castRay(
          ray,
          80,
          true,
          undefined,
          undefined,
          undefined,
          undefined,
          (col) => col.shape.type === physics.rapier.ShapeType.HeightField
        );
        expect(hit).not.toBeNull();
        const hitY = expectedY + 40 - (hit?.timeOfImpact ?? 0);
        expect(Math.abs(hitY - expectedY)).toBeLessThan(0.15);
      }
    } finally {
      physics.dispose();
    }
  });

  it("drives Potohar Touring Sedan smoothly on top of campus road without falling through terrain", async () => {
    const worldData = getH12World();
    const physics = await PhysicsWorld.create(worldData, VEHICLE_SPECS);
    try {
      const startPos = physics.getVehicleState("h12-sedan")!.position.clone();
      for (let i = 0; i < 120; i++) {
        physics.stepVehicles(1 / 60, "h12-sedan", 1.0, 0.0, false);
        physics.stepSimulation(1 / 60);
      }
      const veh = physics.getVehicleState("h12-sedan")!;
      const groundY = sampleTerrainHeight(veh.position.x, veh.position.z);
      const horizontalTravel = Math.hypot(
        veh.position.x - startPos.x,
        veh.position.z - startPos.z
      );

      expect(veh.position.y).toBeGreaterThanOrEqual(groundY);
      expect(veh.position.y).toBeLessThan(groundY + 3.0);
      expect(horizontalTravel).toBeGreaterThan(4.0);
      expect(veh.speedMs).toBeGreaterThan(2.0);

      // Post-step snapshot invariant (ST-07, PH-16, A65): cached transform matches live Rapier body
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

      // Clean campus driving executes with zero floor guards and zero terrain fallbacks
      const tel = physics.getVehicleTelemetry("h12-sedan");
      expect(tel.floorGuardCount).toBe(0);
      expect(tel.boundaryCorrectionCount).toBe(0);
      expect(tel.terrainFallbackCount).toBe(0);
      expect(tel.freeze.suspectedFreeze).toBe(false);
    } finally {
      physics.dispose();
    }
  });

  it("keeps player cleanly grounded at South Ring Quarry Arena with zero jump-pose flicker", async () => {
    const worldData = getH12World();
    const physics = await PhysicsWorld.create(worldData, VEHICLE_SPECS);
    try {
      physics.teleportPlayer(-318, 358, 0);
      physics.stepSimulation(1 / 60);

      // Settle for a few frames after teleport, then verify 60 consecutive idle frames remain grounded
      for (let i = 0; i < 15; i++) {
        physics.stepPlayerOnFoot(1 / 60, 0, 0, Math.PI, false, false, false);
        physics.stepSimulation(1 / 60);
      }

      let ungroundedFrames = 0;
      for (let i = 0; i < 60; i++) {
        const out = physics.stepPlayerOnFoot(1 / 60, 0, 0, Math.PI, false, false, false);
        physics.stepSimulation(1 / 60);
        if (!out.grounded) ungroundedFrames += 1;
      }
      expect(ungroundedFrames).toBe(0);
    } finally {
      physics.dispose();
    }
  });
});
