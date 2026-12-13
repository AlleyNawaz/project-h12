import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_PLAYABLE_VEHICLE_SPECS,
  CAMPUS_BICYCLE_SPEC,
  COMMUTER_MOTORCYCLE_SPEC,
  ELECTRIC_SHUTTLE_SPEC,
  SHUTTLE_PASSENGER_SEAT_SOCKETS,
  ShuttlePassengerSeatSocketSpecSchema,
  validateVehicleSpec,
  VEHICLE_FIXTURE_SPECS,
  VEHICLE_SPECS,
  VehicleClassSchema,
  type AnyVehicleSpec,
} from "@h12/content";
import { GLTFLoader } from "../packages/engine/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import {
  buildCampusBicycleMesh,
  buildElectricShuttleVisual,
  createVehicleVisualRig,
  PAKISTANI_STREET_CAR_COLORS,
  syncVehicleRig,
  THREE,
  upgradeGlbVehicleVisual,
} from "../packages/engine/src/entities/VehicleFactory";
import {
  CHARACTER_MODEL_URLS,
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
} from "../packages/engine/src/entities/RiggedCharacter";
import { PlayerAvatar } from "../packages/engine/src/entities/PlayerAvatar";
import type { VehiclePhysicsState } from "../packages/engine/src/physics/PhysicsWorld";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../apps/web/public");
const KENNEY_VEHICLE_GLBS = [
  "sedan.glb",
  "hatchback_sports.glb",
  "van.glb",
  "taxi.glb",
  "suv_luxury.glb",
  "delivery.glb",
  "sedan_sports.glb",
] as const;

async function parseGlbFromDisk(relPublicPath: string): Promise<THREE.Group> {
  const fullPath = path.join(PUBLIC_ROOT, relPublicPath.replace(/^\/+/, ""));
  const raw = await fs.readFile(fullPath);
  // Strip embedded image/texture entries so Three's GLTFLoader parses in headless Node
  // without browser `self.URL`, while keeping 100% of real mesh geometry, UVs, normals, and nodes.
  const jsonLen = raw.readUInt32LE(12);
  const gltfJson = JSON.parse(raw.subarray(20, 20 + jsonLen).toString("utf8")) as Record<
    string,
    unknown
  >;
  delete gltfJson.images;
  delete gltfJson.textures;
  if (Array.isArray(gltfJson.materials)) {
    for (const mat of gltfJson.materials) {
      if (mat && typeof mat === "object" && "pbrMetallicRoughness" in mat) {
        const pbr = (mat as Record<string, unknown>).pbrMetallicRoughness;
        if (pbr && typeof pbr === "object") {
          delete (pbr as Record<string, unknown>).baseColorTexture;
        }
      }
    }
  }
  const newJsonStr = JSON.stringify(gltfJson);
  const padLen = (4 - (Buffer.byteLength(newJsonStr, "utf8") % 4)) % 4;
  const newJsonBuf = Buffer.from(newJsonStr + " ".repeat(padLen), "utf8");
  const binChunk = raw.subarray(20 + jsonLen);
  const out = Buffer.alloc(12 + 8 + newJsonBuf.length + binChunk.length);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(newJsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  newJsonBuf.copy(out, 20);
  binChunk.copy(out, 20 + newJsonBuf.length);

  const arrayBuffer = out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(arrayBuffer, "", (res) => resolve(res), (err) => reject(err));
  });
  return gltf.scene;
}

function makeMockPhysicsState(
  spec: AnyVehicleSpec,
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
    spec: spec as VehiclePhysicsState["spec"],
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

function getWorldForward(obj: THREE.Object3D, localAxis: THREE.Vector3): THREE.Vector3 {
  return localAxis.clone().transformDirection(obj.matrixWorld).normalize();
}

describe("Vehicle Catalog Specs: Campus Bicycle, Electric Shuttle & Backwards Compatibility", () => {
  it("preserves VEHICLE_SPECS.length === 4, COMMUTER_MOTORCYCLE_SPEC, and exports ALL_PLAYABLE_VEHICLE_SPECS", () => {
    expect(VEHICLE_SPECS.length).toBe(4);
    expect(VEHICLE_FIXTURE_SPECS.length).toBe(5);
    expect(COMMUTER_MOTORCYCLE_SPEC.id).toBe("h12-commuter-bike");
    expect(COMMUTER_MOTORCYCLE_SPEC.vehicleClass).toBe("motorcycle");

    expect(ALL_PLAYABLE_VEHICLE_SPECS.length).toBe(6);
    expect(ALL_PLAYABLE_VEHICLE_SPECS.map((v) => v.id)).toEqual([
      "h12-sedan",
      "h12-hatch",
      "h12-shuttle",
      "h12-scooter",
      "h12-commuter-bike",
      "h12-bicycle",
    ]);

    expect(VehicleClassSchema.parse("bicycle")).toBe("bicycle");
    expect(VehicleClassSchema.parse("electric_shuttle")).toBe("electric_shuttle");
    expect(VehicleClassSchema.parse("sedan")).toBe("sedan");
    expect(VehicleClassSchema.parse("motorcycle")).toBe("motorcycle");
    expect(() => VehicleClassSchema.parse("spaceship")).toThrow();
  });

  it("validates CAMPUS_BICYCLE_SPEC properties, spawn at Central Library rack, and calibrated seatSocket", () => {
    const parsed = validateVehicleSpec(CAMPUS_BICYCLE_SPEC);
    expect(parsed.id).toBe("h12-bicycle");
    expect(parsed.name).toBe("Margalla Campus Bicycle");
    expect(parsed.vehicleClass).toBe("bicycle");
    expect(parsed.massKg).toBe(18);
    expect(parsed.maxSpeedMs).toBeCloseTo(9.2, 5);
    expect(parsed.maxSpeedKmh).toBeCloseTo(9.2 * 3.6, 2);
    expect(parsed.spawnPosition).toEqual([218.5, 0.0, 294.5]);

    const ss = parsed.seatSocket;
    expect(ss.seatId).toBe("driver");
    expect(ss.openCabin).toBe(true);
    expect(ss.visibleInThirdPerson).toBe(true);
    expect(ss.riderForwardYawOffsetRad).toBeCloseTo(Math.PI, 6);
    expect(ss.pelvisLocal[0]).toBeCloseTo(0, 5);
    expect(ss.leftGripLocal[0]).toBeLessThan(0);
    expect(ss.rightGripLocal[0]).toBeGreaterThan(0);
    expect(ss.leftGripLocal[0]).toBeCloseTo(-ss.rightGripLocal[0], 5);
    expect(ss.leftFootpegLocal[0]).toBeLessThan(0);
    expect(ss.rightFootpegLocal[0]).toBeGreaterThan(0);
    expect(ss.steerPivotLocal[2]).toBeLessThan(0);
  });

  it("validates ELECTRIC_SHUTTLE_SPEC and 6 distinct non-overlapping SHUTTLE_PASSENGER_SEAT_SOCKETS", () => {
    const parsed = validateVehicleSpec(ELECTRIC_SHUTTLE_SPEC);
    expect(parsed.id).toBe("h12-electric-shuttle");
    expect(parsed.name).toBe("NUST Electric Campus Shuttle");
    expect(parsed.vehicleClass).toBe("electric_shuttle");
    expect(parsed.massKg).toBe(1850);
    expect(parsed.maxSpeedMs).toBeCloseTo(11.5, 5);
    expect(parsed.lengthM).toBeCloseTo(4.9, 2);
    expect(parsed.widthM).toBeCloseTo(1.78, 2);
    expect(parsed.heightM).toBeCloseTo(2.18, 2);

    expect(SHUTTLE_PASSENGER_SEAT_SOCKETS).toHaveLength(6);
    expect(ELECTRIC_SHUTTLE_SPEC.passengerSeatSockets).toHaveLength(6);

    const seenIds = new Set<string>();
    const rowSidePairs = new Set<string>();
    for (const sock of SHUTTLE_PASSENGER_SEAT_SOCKETS) {
      const checked = ShuttlePassengerSeatSocketSpecSchema.parse(sock);
      expect(seenIds.has(checked.seatId)).toBe(false);
      seenIds.add(checked.seatId);

      const rsKey = `${checked.rowIndex}:${checked.side}`;
      expect(rowSidePairs.has(rsKey)).toBe(false);
      rowSidePairs.add(rsKey);

      // Inside open shuttle cabin bounds with foot targets on floor deck ahead of pelvis
      expect(Math.abs(checked.pelvisLocal[0])).toBeLessThan(0.75);
      expect(checked.pelvisLocal[1]).toBeGreaterThanOrEqual(0.65);
      expect(checked.pelvisLocal[1]).toBeLessThanOrEqual(1.0);
      expect(checked.leftFootLocal[1]).toBeGreaterThanOrEqual(0.35);
      expect(checked.leftFootLocal[2]).toBeLessThan(checked.pelvisLocal[2]);
      expect(checked.rightFootLocal[2]).toBeLessThan(checked.pelvisLocal[2]);
      expect(checked.riderForwardYawOffsetRad).toBeCloseTo(Math.PI, 6);
    }

    // All 7 seats (1 driver + 6 passengers) must be strictly non-overlapping (>= 0.70m apart)
    const allPelvisPoints = [
      ELECTRIC_SHUTTLE_SPEC.seatSocket.pelvisLocal,
      ...SHUTTLE_PASSENGER_SEAT_SOCKETS.map((s) => s.pelvisLocal),
    ];
    for (let i = 0; i < allPelvisPoints.length; i++) {
      for (let j = i + 1; j < allPelvisPoints.length; j++) {
        const a = allPelvisPoints[i]!;
        const b = allPelvisPoints[j]!;
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        expect(dist).toBeGreaterThanOrEqual(0.7);
      }
    }
  });

  it("strictly rejects non-finite numbers and out-of-range values on bicycle & shuttle specs", () => {
    for (const badPositive of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -5]) {
      expect(() => validateVehicleSpec({ ...CAMPUS_BICYCLE_SPEC, massKg: badPositive })).toThrow();
      expect(() => validateVehicleSpec({ ...CAMPUS_BICYCLE_SPEC, maxSpeedMs: badPositive })).toThrow();
      expect(() => validateVehicleSpec({ ...ELECTRIC_SHUTTLE_SPEC, maxSpeedMs: badPositive })).toThrow();
    }

    for (const nonFinite of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() =>
        validateVehicleSpec({
          ...CAMPUS_BICYCLE_SPEC,
          spawnPosition: [nonFinite, 0, 294.5],
        })
      ).toThrow();
      expect(() =>
        validateVehicleSpec({
          ...ELECTRIC_SHUTTLE_SPEC,
          seatSocket: {
            ...ELECTRIC_SHUTTLE_SPEC.seatSocket,
            pelvisLocal: [0.38, nonFinite, -1.0],
          },
        })
      ).toThrow();
      expect(() =>
        ShuttlePassengerSeatSocketSpecSchema.parse({
          ...SHUTTLE_PASSENGER_SEAT_SOCKETS[0]!,
          pelvisLocal: [0, nonFinite, 0],
        })
      ).toThrow();
    }

    // Mass lower/upper sanity bounds still reject 10kg and 50000kg
    expect(() => validateVehicleSpec({ ...CAMPUS_BICYCLE_SPEC, massKg: 10 })).toThrow();
    expect(() => validateVehicleSpec({ ...ELECTRIC_SHUTTLE_SPEC, massKg: 50000 })).toThrow();
  });
});

describe("VehicleFactory Sculpted Campus Bicycle, Electric Shuttle & Upgraded GLB PBR", () => {
  it("builds sculpted Campus Bicycle with diamond frame, basket, brass bell, rack, kickstand, spinning wheels, and exact SeatSocket anchors", async () => {
    const bike = buildCampusBicycleMesh(CAMPUS_BICYCLE_SPEC);
    try {
      expect(bike.wheels).toHaveLength(2);
      expect(bike.frontWheelPivots).toHaveLength(1);
      expect(bike.group.getObjectByName("BicycleTopTube")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleDownTube")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleSeatTube")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleChainstay_L")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleSeatstay_R")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleFrontBasket")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleBell")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleRearRack")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleKickstand")).toBeDefined();
      expect(bike.group.getObjectByName("BicycleCrankset")).toBeDefined();

      // Grounded tires at y ≈ 0
      const box = new THREE.Box3().setFromObject(bike.group);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.03);
      expect(box.min.y).toBeLessThanOrEqual(0.03);

      // Anchor nodes match CAMPUS_BICYCLE_SPEC.seatSocket
      const ss = CAMPUS_BICYCLE_SPEC.seatSocket;
      expect(bike.seatAnchor.position.toArray()).toEqual([...ss.pelvisLocal]);
      expect(bike.leftGrip.position.toArray()).toEqual([...ss.leftGripLocal]);
      expect(bike.rightGrip.position.toArray()).toEqual([...ss.rightGripLocal]);
      expect(bike.leftFootPeg.position.toArray()).toEqual([...ss.leftFootpegLocal]);
      expect(bike.rightFootPeg.position.toArray()).toEqual([...ss.rightFootpegLocal]);

      // Create full playable rig via createVehicleVisualRig & verify real rigged rider IK calibration
      const scene = new THREE.Scene();
      const rig = createVehicleVisualRig(scene, CAMPUS_BICYCLE_SPEC);
      setCharacterTemplateLoader(async (url) => {
        const relPath = url.replace(/^\/+/, "");
        const fileBuffer = await fs.readFile(path.join(PUBLIC_ROOT, relPath));
        const arrayBuffer = fileBuffer.buffer.slice(
          fileBuffer.byteOffset,
          fileBuffer.byteOffset + fileBuffer.byteLength
        );
        return parseCharacterGlbBuffer(arrayBuffer);
      });
      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_casual, 1.78);
      try {
        expect(rig.wheels).toHaveLength(2);
        expect(rig.frontWheelPivots).toHaveLength(1);
        syncVehicleRig(
          rig,
          makeMockPhysicsState(CAMPUS_BICYCLE_SPEC, {
            speedMs: 6.5,
            steerAngle: 0.25,
            wheelSpinRad: 4.2,
          }),
          true,
          true
        );
        expect(rig.wheels[0]!.rotation.x).toBeCloseTo(-4.2, 5);
        expect(rig.frontWheelPivots[0]!.rotation.y).toBeCloseTo(0.25, 5);

        await avatar.waitForRigReady();
        const sock = rig.seatSocket;
        avatar.updateMounted(1 / 60, {
          seatId: sock.seatId,
          pose: sock.spec.riderPose,
          seatAnchor: sock.seatAnchor,
          leftGripTarget: sock.leftGripTarget,
          rightGripTarget: sock.rightGripTarget,
          leftFootpegTarget: sock.leftFootpegTarget,
          rightFootpegTarget: sock.rightFootpegTarget,
          steerAngleRad: 0.25,
          speedMs: 6.5,
          braking: false,
          throttle: 0.5,
          leanRad: sock.seatAnchor.parent?.rotation.z ?? 0,
          torsoForwardLeanRad: sock.spec.torsoForwardLeanRad,
          openCabin: sock.spec.openCabin,
          cameraView: "vehicle_chase",
        });
        const diag = avatar.getDiagnostics();
        expect(diag.mounted).toBe(true);
        expect(diag.saddleErrorM!).toBeLessThanOrEqual(0.06);
        expect(diag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diag.rightWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diag.leftFootErrorM!).toBeLessThanOrEqual(0.06);
        expect(diag.rightFootErrorM!).toBeLessThanOrEqual(0.06);
      } finally {
        avatar.dispose(scene);
        rig.dispose(scene);
        setCharacterTemplateLoader(null);
        clearCharacterTemplateCache();
      }
    } finally {
      bike.dispose();
    }
  });

  it("builds sculpted NUST Electric Campus Shuttle with ~4.9m x 1.78m x 2.18m body, solar roof, live LED signboard, 6 passenger seats & 4 articulated wheels", () => {
    const shuttle = buildElectricShuttleVisual("CENTRAL LIBRARY");
    try {
      const box = new THREE.Box3().setFromObject(shuttle.group);
      const size = new THREE.Vector3();
      box.getSize(size);

      expect(box.min.y).toBeGreaterThanOrEqual(-0.03);
      expect(box.min.y).toBeLessThanOrEqual(0.03);
      expect(size.z).toBeGreaterThanOrEqual(4.75);
      expect(size.z).toBeLessThanOrEqual(5.1);
      expect(size.x).toBeGreaterThanOrEqual(1.7);
      expect(size.x).toBeLessThanOrEqual(1.88);
      expect(size.y).toBeGreaterThanOrEqual(2.12);
      expect(size.y).toBeLessThanOrEqual(2.24);

      // Required visual subsystems
      expect(shuttle.group.getObjectByName("ShuttleWindshield")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleWindshieldWiper")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleRoofCanopy")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleSolarPanel_0")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleSolarPanel_2")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleLiveryLeft")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleLiveryRight")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleSideStep_L")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleSideStep_R")).toBeDefined();
      expect(shuttle.group.getObjectByName("ShuttleDestinationSignboard")).toBeDefined();
      expect(shuttle.group.getObjectByName("FrontLicensePlate")).toBeDefined();
      expect(shuttle.group.getObjectByName("RearLicensePlate")).toBeDefined();

      // Live LED signboard updates cleanly
      expect(shuttle.getLastDestinationSignText()).toEqual({
        stopName: "CENTRAL LIBRARY",
        openSeats: 6,
        statusText: "CAMPUS LOOP",
      });
      shuttle.updateDestinationSign("SEECS / IAEC", 3, "BOARDING");
      expect(shuttle.getLastDestinationSignText()).toEqual({
        stopName: "SEECS / IAEC",
        openSeats: 3,
        statusText: "BOARDING",
      });

      // Exact 1 driver + 6 passenger seat anchors aligned forward (-Z)
      expect(shuttle.passengerSeatAnchors).toHaveLength(6);
      const shuttleForward = getWorldForward(shuttle.group, new THREE.Vector3(0, 0, -1));
      const driverForward = getWorldForward(shuttle.driverSeatAnchor, new THREE.Vector3(0, 0, 1));
      expect(driverForward.dot(shuttleForward)).toBeGreaterThan(0.999);

      for (let i = 0; i < 6; i++) {
        const anchor = shuttle.passengerSeatAnchors[i]!;
        const specSeat = SHUTTLE_PASSENGER_SEAT_SOCKETS[i]!;
        expect(anchor.position.toArray()).toEqual([...specSeat.pelvisLocal]);
        const seatFwd = getWorldForward(anchor, new THREE.Vector3(0, 0, 1));
        expect(seatFwd.dot(shuttleForward)).toBeGreaterThan(0.999);
      }

      // 4 articulated alloy wheels + 2 steerable front pivots
      expect(shuttle.wheels).toHaveLength(4);
      expect(shuttle.frontWheelPivots).toHaveLength(2);
      shuttle.setWheelMotion(3.5, 0.22);
      for (const w of shuttle.wheels) {
        expect(w.rotation.x).toBeCloseTo(-3.5, 5);
      }
      for (const p of shuttle.frontWheelPivots) {
        expect(p.rotation.y).toBeCloseTo(0.22, 5);
      }

      // Also works cleanly via createVehicleVisualRig(scene, ELECTRIC_SHUTTLE_SPEC)
      const scene = new THREE.Scene();
      const rig = createVehicleVisualRig(scene, ELECTRIC_SHUTTLE_SPEC);
      try {
        expect(rig.wheels).toHaveLength(4);
        expect(rig.frontWheelPivots).toHaveLength(2);
        expect(rig.seatSocket.ready).toBe(true);
      } finally {
        rig.dispose(scene);
        expect(rig.seatSocket.ready).toBe(false);
      }
    } finally {
      shuttle.dispose();
    }
  });

  it("upgrades all 7 Kenney GLB vehicles with clearcoat automotive PBR, reflective glass, rubber tires, aluminum rims, smooth normals, lamp housings & ICT - H12 plates", async () => {
    expect(Object.keys(PAKISTANI_STREET_CAR_COLORS).length).toBeGreaterThanOrEqual(5);

    for (const fileName of KENNEY_VEHICLE_GLBS) {
      const glb = await parseGlbFromDisk(`/assets/models/vehicles/${fileName}`);
      const upgraded = upgradeGlbVehicleVisual(glb, { modelUrl: `/assets/models/vehicles/${fileName}` });
      try {
        expect(upgraded.holder.getObjectByName("FrontLicensePlate")).toBeDefined();
        expect(upgraded.holder.getObjectByName("RearLicensePlate")).toBeDefined();
        expect(upgraded.holder.getObjectByName("HeadlightLensOverlay")).toBeDefined();
        expect(upgraded.holder.getObjectByName("BrakeLightLensOverlay")).toBeDefined();
        expect(upgraded.holder.getObjectByName("BrakeLampHousing_L")).toBeDefined();
        expect(upgraded.holder.getObjectByName("BrakeLampHousing_R")).toBeDefined();

        let sawPaintMat = false;
        let sawGlassMat = false;
        let sawTireMat = false;
        let sawRimMat = false;

        upgraded.holder.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat instanceof THREE.MeshPhysicalMaterial && mat.name === "AutoBodyPaint") {
              sawPaintMat = true;
              expect(mat.clearcoat).toBeCloseTo(0.92, 4);
              expect(mat.clearcoatRoughness).toBeCloseTo(0.1, 4);
              expect(mat.metalness).toBeCloseTo(0.42, 4);
              expect(mat.roughness).toBeCloseTo(0.24, 4);
            }
            if (mat instanceof THREE.MeshPhysicalMaterial && mat.name === "AutoReflectiveGlass") {
              sawGlassMat = true;
              expect(mat.color.getHex()).toBe(0x16222c);
              expect(mat.roughness).toBeCloseTo(0.06, 4);
              expect(mat.metalness).toBeCloseTo(0.2, 4);
              expect(mat.clearcoat).toBeCloseTo(1.0, 4);
              expect(mat.envMapIntensity).toBeCloseTo(1.6, 4);
            }
            if (mat instanceof THREE.MeshStandardMaterial && mat.name === "AutoVulcanizedTire") {
              sawTireMat = true;
              expect(mat.roughness).toBeCloseTo(0.88, 4);
              expect(mat.metalness).toBeCloseTo(0.04, 4);
            }
            if (mat instanceof THREE.MeshStandardMaterial && mat.name === "AutoBrushedAluminumRim") {
              sawRimMat = true;
              expect(mat.metalness).toBeCloseTo(0.85, 4);
              expect(mat.roughness).toBeCloseTo(0.25, 4);
            }
          }

          // Verify smoothed normals are strictly finite & unit length on upgraded GLB meshes
          if (obj.name === "body" || obj.name.toLowerCase().includes("wheel")) {
            const normAttr = obj.geometry.getAttribute("normal");
            expect(normAttr).toBeDefined();
            for (let i = 0; i < normAttr!.count; i++) {
              const nx = normAttr!.getX(i);
              const ny = normAttr!.getY(i);
              const nz = normAttr!.getZ(i);
              const len = Math.hypot(nx, ny, nz);
              expect(Number.isFinite(len)).toBe(true);
              expect(len).toBeCloseTo(1.0, 3);
            }
          }
        });

        expect(sawPaintMat).toBe(true);
        expect(sawGlassMat).toBe(true);
        expect(sawTireMat).toBe(true);
        expect(sawRimMat).toBe(true);
      } finally {
        upgraded.dispose();
      }
    }
  });
});
