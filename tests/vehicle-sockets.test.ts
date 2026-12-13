import { describe, expect, it } from "vitest";
import {
  COMMUTER_MOTORCYCLE_SPEC,
  validateVehicleSpec,
  VEHICLE_FIXTURE_SPECS,
  VEHICLE_SPECS,
  type VehicleSpec,
} from "@h12/content";
import {
  createVehicleVisualRig,
  syncVehicleRig,
  THREE,
} from "../packages/engine/src/entities/VehicleFactory";
import type { VehiclePhysicsState } from "../packages/engine/src/physics/PhysicsWorld";

function makeMockPhysicsState(
  spec: VehicleSpec,
  overrides: Partial<
    Pick<
      VehiclePhysicsState,
      | "position"
      | "quaternion"
      | "speedMs"
      | "steerAngle"
      | "wheelSpinRad"
      | "wheelCompressions"
      | "braking"
      | "throttle"
    >
  > = {}
): VehiclePhysicsState {
  return {
    spec,
    body: null as unknown as VehiclePhysicsState["body"],
    collider: null as unknown as VehiclePhysicsState["collider"],
    position: overrides.position ?? new THREE.Vector3(0, 1.0, 0),
    quaternion: overrides.quaternion ?? new THREE.Quaternion(),
    speedMs: overrides.speedMs ?? 0,
    steerAngle: overrides.steerAngle ?? 0,
    wheelSpinRad: overrides.wheelSpinRad ?? 0,
    wheelCompressions: overrides.wheelCompressions ?? [0.4, 0.4, 0.4, 0.4],
    braking: overrides.braking ?? false,
    throttle: overrides.throttle ?? 0,
  };
}

function getWorldDirectionOfLocalAxis(
  obj: THREE.Object3D,
  localAxis: THREE.Vector3
): THREE.Vector3 {
  return localAxis.clone().transformDirection(obj.matrixWorld).normalize();
}

describe("VehicleSpec validation & seat socket metadata (PH-07 / A65 / RI-02 / RI-03)", () => {
  it("validates all catalog specs and dual motorcycle fixtures cleanly", () => {
    expect(VEHICLE_SPECS.length).toBe(4);
    expect(VEHICLE_FIXTURE_SPECS.length).toBe(5);

    const touringMoto = VEHICLE_SPECS.find((v) => v.id === "h12-scooter");
    expect(touringMoto).toBeDefined();
    expect(touringMoto!.seatSocket.pelvisLocal).toEqual([0, 0.78, 0.22]);
    expect(touringMoto!.seatSocket.leftGripLocal).toEqual([-0.315, 0.945, 0.285]);
    expect(touringMoto!.seatSocket.rightGripLocal).toEqual([0.315, 0.945, 0.285]);
    expect(touringMoto!.seatSocket.leftFootpegLocal).toEqual([-0.21, 0.295, 0.14]);
    expect(touringMoto!.seatSocket.rightFootpegLocal).toEqual([0.21, 0.295, 0.14]);
    expect(touringMoto!.seatSocket.steerPivotLocal).toEqual([0, 0, -0.72]);
    expect(COMMUTER_MOTORCYCLE_SPEC.id).toBe("h12-commuter-bike");
    expect(COMMUTER_MOTORCYCLE_SPEC.vehicleClass).toBe("motorcycle");
    expect(COMMUTER_MOTORCYCLE_SPEC.seatSocket.steerPivotLocal).toEqual([0, 0, -0.66]);

    for (const spec of VEHICLE_FIXTURE_SPECS) {
      const parsed = validateVehicleSpec(spec);
      expect(parsed.id).toBe(spec.id);

      const ss = parsed.seatSocket;
      expect(ss.seatId).toBe("driver");
      expect(ss.riderForwardYawOffsetRad).toBeCloseTo(Math.PI, 6);
      expect(ss.visibleInThirdPerson).toBe(true);

      const allTuples = [
        ss.pelvisLocal,
        ss.leftGripLocal,
        ss.rightGripLocal,
        ss.leftFootpegLocal,
        ss.rightFootpegLocal,
        ss.steerPivotLocal,
        ...(ss.passengerSeatLocal ? [ss.passengerSeatLocal] : []),
      ];
      for (const tuple of allTuples) {
        expect(tuple.every((n) => Number.isFinite(n))).toBe(true);
      }

      if (parsed.vehicleClass === "motorcycle") {
        expect(ss.openCabin).toBe(true);
        expect(ss.riderPose).toBe("ride_motorcycle");
        expect(ss.leanFactor).toBeGreaterThan(0.5);
        expect(ss.pelvisLocal[0]).toBeCloseTo(0, 5);
        expect(ss.leftGripLocal[0]).toBeLessThan(0);
        expect(ss.rightGripLocal[0]).toBeGreaterThan(0);
        expect(ss.leftFootpegLocal[0]).toBeLessThan(0);
        expect(ss.rightFootpegLocal[0]).toBeGreaterThan(0);
      } else {
        expect(ss.openCabin).toBe(false);
        expect(ss.riderPose).toBe("seated_driver");
        // Pakistani right-hand-drive cabin placement (+X is vehicle right when facing -Z)
        expect(ss.pelvisLocal[0]).toBeGreaterThan(0.3);
        expect(ss.pelvisLocal[1]).toBeGreaterThanOrEqual(0.55);
        expect(ss.pelvisLocal[1]).toBeLessThanOrEqual(1.0);
        expect(ss.leftGripLocal[0]).toBeLessThan(ss.rightGripLocal[0]);
      }
    }
  });

  it("strictly rejects NaN, Infinity, zero, negative, and out-of-range physical properties", () => {
    const baseSpec = VEHICLE_SPECS[0]!;
    const numericFields = [
      "massKg",
      "lengthM",
      "widthM",
      "heightM",
      "wheelbaseM",
      "trackWidthM",
      "wheelRadiusM",
      "suspensionRestM",
      "suspensionStiffness",
      "suspensionDamping",
      "maxEngineForce",
      "maxBrakeForce",
      "maxSteerRad",
      "maxSpeedKmh",
      "lateralGrip",
    ] as const;

    const invalidNumbers = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -1];

    for (const field of numericFields) {
      for (const badVal of invalidNumbers) {
        const mutated = { ...baseSpec, [field]: badVal };
        expect(() => validateVehicleSpec(mutated)).toThrow();
      }
    }

    // Physical upper/lower sanity bounds
    expect(() => validateVehicleSpec({ ...baseSpec, massKg: 10 })).toThrow();
    expect(() => validateVehicleSpec({ ...baseSpec, massKg: 50000 })).toThrow();
    expect(() => validateVehicleSpec({ ...baseSpec, wheelRadiusM: 0.05 })).toThrow();
    expect(() => validateVehicleSpec({ ...baseSpec, wheelRadiusM: 2.0 })).toThrow();
    expect(() => validateVehicleSpec({ ...baseSpec, maxSteerRad: 1.5 })).toThrow();
    expect(() => validateVehicleSpec({ ...baseSpec, lengthM: 0.4 })).toThrow();

    // Non-finite seatSocket values must also fail validation
    expect(() =>
      validateVehicleSpec({
        ...baseSpec,
        seatSocket: {
          ...baseSpec.seatSocket,
          pelvisLocal: [0, Number.NaN, 0],
        },
      })
    ).toThrow();
    expect(() =>
      validateVehicleSpec({
        ...baseSpec,
        seatSocket: {
          ...baseSpec.seatSocket,
          riderForwardYawOffsetRad: Number.POSITIVE_INFINITY,
        },
      })
    ).toThrow();
  });
});

describe("VehicleFactory live 3D seat sockets, steering grips, and motorcycle banking (RI-02 / RI-07 / RI-14 / A64)", () => {
  it("aligns seatAnchor world +Z forward with vehicle world -Z forward across motorcycles and cars", () => {
    const touringSpec = VEHICLE_SPECS.find((v) => v.id === "h12-scooter")!;
    const sedanSpec = VEHICLE_SPECS.find((v) => v.id === "h12-sedan")!;
    const hatchSpec = VEHICLE_SPECS.find((v) => v.id === "h12-hatch")!;
    const shuttleSpec = VEHICLE_SPECS.find((v) => v.id === "h12-shuttle")!;

    const testSpecs = [
      touringSpec,
      COMMUTER_MOTORCYCLE_SPEC,
      sedanSpec,
      hatchSpec,
      shuttleSpec,
    ];

    const testOrientations = [
      new THREE.Quaternion(),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI * 0.37, 0)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, -2.15, -0.05)),
    ];

    const scene = new THREE.Scene();
    for (const spec of testSpecs) {
      const rig = createVehicleVisualRig(scene, spec);
      try {
        expect(rig.group).toBeInstanceOf(THREE.Group);
        expect(rig.seatSocket.ready).toBe(true);
        expect(rig.seatSocket.seatId).toBe("driver");

        for (const quat of testOrientations) {
          const phys = makeMockPhysicsState(spec, {
            position: new THREE.Vector3(120, 4.2, -85),
            quaternion: quat,
            speedMs: 0,
            steerAngle: 0,
          });
          syncVehicleRig(rig, phys, false, true);

          const vehicleForwardWorld = getWorldDirectionOfLocalAxis(
            rig.group,
            new THREE.Vector3(0, 0, -1)
          );
          const seatForwardWorld = getWorldDirectionOfLocalAxis(
            rig.seatSocket.seatAnchor,
            new THREE.Vector3(0, 0, 1)
          );

          expect(seatForwardWorld.dot(vehicleForwardWorld)).toBeGreaterThan(0.999);

          if (rig.seatSocket.passengerAnchor) {
            const passengerForwardWorld = getWorldDirectionOfLocalAxis(
              rig.seatSocket.passengerAnchor,
              new THREE.Vector3(0, 0, 1)
            );
            expect(passengerForwardWorld.dot(vehicleForwardWorld)).toBeGreaterThan(0.999);
          }
        }
      } finally {
        rig.dispose(scene);
        expect(rig.seatSocket.ready).toBe(false);
      }
    }
  });

  it("moves motorcycle handlebar grip targets asymmetrically around frontSteerPivot when steering", () => {
    const touringSpec = VEHICLE_SPECS.find((v) => v.id === "h12-scooter")!;
    const motorcycleSpecs = [touringSpec, COMMUTER_MOTORCYCLE_SPEC];

    const scene = new THREE.Scene();
    for (const spec of motorcycleSpecs) {
      const rig = createVehicleVisualRig(scene, spec);
      try {
        const straightPhys = makeMockPhysicsState(spec, {
          position: new THREE.Vector3(0, 1, 0),
          quaternion: new THREE.Quaternion(),
          speedMs: 0,
          steerAngle: 0,
        });
        syncVehicleRig(rig, straightPhys, false, true);

        const leftNeutral = new THREE.Vector3();
        const rightNeutral = new THREE.Vector3();
        rig.seatSocket.leftGripTarget.getWorldPosition(leftNeutral);
        rig.seatSocket.rightGripTarget.getWorldPosition(rightNeutral);
        const neutralSpan = leftNeutral.distanceTo(rightNeutral);
        expect(neutralSpan).toBeGreaterThan(0.5);

        // Steer left (+0.4 rad around +Y): left grip moves back (+Z), right grip moves forward (-Z)
        const steeredLeftPhys = makeMockPhysicsState(spec, {
          position: new THREE.Vector3(0, 1, 0),
          quaternion: new THREE.Quaternion(),
          speedMs: 0,
          steerAngle: 0.4,
        });
        syncVehicleRig(rig, steeredLeftPhys, false, true);

        const leftSteered = new THREE.Vector3();
        const rightSteered = new THREE.Vector3();
        rig.seatSocket.leftGripTarget.getWorldPosition(leftSteered);
        rig.seatSocket.rightGripTarget.getWorldPosition(rightSteered);

        expect(leftSteered.distanceTo(leftNeutral)).toBeGreaterThan(0.08);
        expect(rightSteered.distanceTo(rightNeutral)).toBeGreaterThan(0.08);
        expect(leftSteered.z).toBeGreaterThan(leftNeutral.z + 0.05);
        expect(rightSteered.z).toBeLessThan(rightNeutral.z - 0.05);
        // Rigid handlebar width remains invariant under steering rotation
        expect(leftSteered.distanceTo(rightSteered)).toBeCloseTo(neutralSpan, 4);
      } finally {
        rig.dispose(scene);
      }
    }
  });

  it("keeps driven standstill motorcycles upright while banking smoothly at speed and moving seatAnchor with leanGroup", () => {
    const touringSpec = VEHICLE_SPECS.find((v) => v.id === "h12-scooter")!;
    const scene = new THREE.Scene();
    const rig = createVehicleVisualRig(scene, touringSpec);

    try {
      const leanGroup = rig.group.getObjectByName("MotorcycleLeanGroup");
      expect(leanGroup).toBeDefined();
      expect(rig.seatSocket.seatAnchor.parent).toBe(leanGroup);

      // 1. Parked motorcycle (not driven, speed 0) settles gently onto kickstand lean (~0.075 rad)
      const parkedPhys = makeMockPhysicsState(touringSpec, { speedMs: 0, steerAngle: 0 });
      for (let i = 0; i < 45; i++) {
        syncVehicleRig(rig, parkedPhys, false, false);
      }
      expect(leanGroup!.rotation.z).toBeGreaterThan(0.06);

      // 2. Driven at standstill (even with full handlebar turn) converges strictly to upright (lean ≈ 0)
      const standstillDrivenPhys = makeMockPhysicsState(touringSpec, {
        speedMs: 0,
        steerAngle: 0.45,
      });
      for (let i = 0; i < 60; i++) {
        syncVehicleRig(rig, standstillDrivenPhys, false, true);
      }
      expect(Math.abs(leanGroup!.rotation.z)).toBeLessThan(0.002);

      const uprightSeatPos = new THREE.Vector3();
      rig.seatSocket.seatAnchor.getWorldPosition(uprightSeatPos);

      // 3. Turning at 12 m/s smoothly banks the motorcycle and moves seatAnchor laterally & vertically
      const turningPhys = makeMockPhysicsState(touringSpec, {
        speedMs: 12,
        steerAngle: 0.4,
      });
      for (let i = 0; i < 45; i++) {
        syncVehicleRig(rig, turningPhys, false, true);
      }
      expect(leanGroup!.rotation.z).toBeGreaterThan(0.15);

      const bankedSeatPos = new THREE.Vector3();
      rig.seatSocket.seatAnchor.getWorldPosition(bankedSeatPos);

      // Positive Z roll shifts +Y saddle laterally toward -X and drops Y slightly
      expect(bankedSeatPos.x).toBeLessThan(uprightSeatPos.x - 0.1);
      expect(bankedSeatPos.y).toBeLessThan(uprightSeatPos.y - 0.005);

      // Even while banked, seatAnchor forward (+Z) remains aligned with vehicle forward (-Z)
      const vehicleForwardWorld = getWorldDirectionOfLocalAxis(
        rig.group,
        new THREE.Vector3(0, 0, -1)
      );
      const seatForwardWorld = getWorldDirectionOfLocalAxis(
        rig.seatSocket.seatAnchor,
        new THREE.Vector3(0, 0, 1)
      );
      expect(seatForwardWorld.dot(vehicleForwardWorld)).toBeGreaterThan(0.999);
    } finally {
      rig.dispose(scene);
    }
  });
});
