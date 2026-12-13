import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "../packages/engine/node_modules/three";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CHARACTER_MODEL_URLS,
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
  type CharacterModelKey,
} from "../packages/engine/src/entities/RiggedCharacter";
import { PlayerAvatar } from "../packages/engine/src/entities/PlayerAvatar";
import type {
  MountedSeatTargets,
  RiderCameraViewKind,
} from "../packages/engine/src/entities/rider/RiderSeatContract";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../apps/web/public");
const TEST_RIG_KEYS: readonly CharacterModelKey[] = [
  "man_casual",
  "man_adventurer",
  "man_worker",
  "man_suit",
  "woman_casual",
];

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

interface MockMotorcycleRig {
  readonly vehicleGroup: THREE.Group;
  readonly motoRoot: THREE.Group;
  readonly leanGroup: THREE.Group;
  readonly frontSteerPivot: THREE.Group;
  readonly seatAnchor: THREE.Object3D;
  readonly leftGripTarget: THREE.Object3D;
  readonly rightGripTarget: THREE.Object3D;
  readonly leftFootpegTarget: THREE.Object3D;
  readonly rightFootpegTarget: THREE.Object3D;
  buildTargets: (opts?: {
    steerAngleRad?: number;
    leanRad?: number;
    speedMs?: number;
    braking?: boolean;
    throttle?: number;
    cameraView?: RiderCameraViewKind;
    openCabin?: boolean;
    torsoForwardLeanRad?: number;
  }) => MountedSeatTargets;
}

/**
 * Builds a mock Margalla Touring Motorcycle matching exact `VehicleFactory.ts` coordinates:
 * - Wheelbase = 1.44 m (`halfWB = 0.72 m`), forward along vehicle `-Z`
 * - `frontSteerPivot` at `(0, 0, -0.72)` inside `leanGroup`
 * - Handlebar grips at `(±0.315, 0.945, 0.285)` inside `frontSteerPivot` (left = -X, right = +X)
 * - Footpegs at `(±0.21, 0.28, 0.14)` inside `leanGroup`
 * - `seatAnchor` at `(0, 0.76, 0.14)` on the front rider saddle scoop, rotated `Math.PI` around Y
 *   so rider local `+Z` faces forward along motorcycle `-Z`.
 */
function createMockMargallaMotorcycle(scene: THREE.Scene): MockMotorcycleRig {
  const vehicleGroup = new THREE.Group();
  vehicleGroup.name = "MockVehicle_h12-scooter";
  vehicleGroup.position.set(128.5, 14.2, -242.7);
  vehicleGroup.rotation.set(0.04, 1.15, 0, "YXZ");

  const motoRoot = new THREE.Group();
  motoRoot.name = "TouringMotorcycleRoot";
  motoRoot.position.y = -0.6136;
  vehicleGroup.add(motoRoot);

  const leanGroup = new THREE.Group();
  leanGroup.name = "MotorcycleLeanGroup";
  motoRoot.add(leanGroup);

  const frontSteerPivot = new THREE.Group();
  frontSteerPivot.name = "MotorcycleFrontSteerPivot";
  frontSteerPivot.position.set(0, 0, -0.72);
  leanGroup.add(frontSteerPivot);

  const leftGripTarget = new THREE.Object3D();
  leftGripTarget.name = "MotorcycleLeftGripTarget";
  leftGripTarget.position.set(-0.315, 0.945, 0.285);
  frontSteerPivot.add(leftGripTarget);

  const rightGripTarget = new THREE.Object3D();
  rightGripTarget.name = "MotorcycleRightGripTarget";
  rightGripTarget.position.set(0.315, 0.945, 0.285);
  frontSteerPivot.add(rightGripTarget);

  const leftFootpegTarget = new THREE.Object3D();
  leftFootpegTarget.name = "MotorcycleLeftFootpegTarget";
  leftFootpegTarget.position.set(-0.21, 0.28, 0.14);
  leanGroup.add(leftFootpegTarget);

  const rightFootpegTarget = new THREE.Object3D();
  rightFootpegTarget.name = "MotorcycleRightFootpegTarget";
  rightFootpegTarget.position.set(0.21, 0.28, 0.14);
  leanGroup.add(rightFootpegTarget);

  const seatAnchor = new THREE.Object3D();
  seatAnchor.name = "MotorcycleSeatAnchor";
  seatAnchor.position.set(0, 0.76, 0.14);
  seatAnchor.rotation.y = Math.PI;
  leanGroup.add(seatAnchor);

  scene.add(vehicleGroup);
  vehicleGroup.updateMatrixWorld(true);

  return {
    vehicleGroup,
    motoRoot,
    leanGroup,
    frontSteerPivot,
    seatAnchor,
    leftGripTarget,
    rightGripTarget,
    leftFootpegTarget,
    rightFootpegTarget,
    buildTargets(opts = {}): MountedSeatTargets {
      const steerAngleRad = opts.steerAngleRad ?? 0;
      const leanRad = opts.leanRad ?? 0;
      frontSteerPivot.rotation.y = steerAngleRad;
      leanGroup.rotation.z = leanRad;
      vehicleGroup.updateMatrixWorld(true);
      return {
        seatId: "h12-scooter:rider",
        pose: "ride_motorcycle",
        seatAnchor,
        leftGripTarget,
        rightGripTarget,
        leftFootpegTarget,
        rightFootpegTarget,
        steerAngleRad,
        speedMs: opts.speedMs ?? 12,
        braking: opts.braking ?? false,
        throttle: opts.throttle ?? 0.4,
        leanRad,
        torsoForwardLeanRad: opts.torsoForwardLeanRad,
        openCabin: opts.openCabin ?? true,
        cameraView: opts.cameraView ?? "vehicle_chase",
      };
    },
  };
}

function findBone(root: THREE.Object3D, name: string): THREE.Bone {
  let found: THREE.Bone | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Bone && obj.name === name) {
      found = obj;
    }
  });
  if (!found) {
    throw new Error(`Expected bone "${name}" in character rig`);
  }
  return found;
}

interface LimbSegmentLengths {
  upperArmL: number;
  lowerArmL: number;
  upperArmR: number;
  lowerArmR: number;
  upperLegL: number;
  lowerLegL: number;
  upperLegR: number;
  lowerLegR: number;
}

function measureLimbSegments(root: THREE.Object3D): LimbSegmentLengths {
  root.updateMatrixWorld(true);
  const pos = (name: string) => findBone(root, name).getWorldPosition(new THREE.Vector3());
  return {
    upperArmL: pos("UpperArmL").distanceTo(pos("LowerArmL")),
    lowerArmL: pos("LowerArmL").distanceTo(pos("HandL")),
    upperArmR: pos("UpperArmR").distanceTo(pos("LowerArmR")),
    lowerArmR: pos("LowerArmR").distanceTo(pos("HandR")),
    upperLegL: pos("UpperLegL").distanceTo(pos("LowerLegL")),
    lowerLegL: pos("LowerLegL").distanceTo(pos("FootL")),
    upperLegR: pos("UpperLegR").distanceTo(pos("LowerLegR")),
    lowerLegR: pos("LowerLegR").distanceTo(pos("FootR")),
  };
}

describe("Mounted Rider & Character Animation Contract (real Quaternius GLBs)", () => {
  beforeEach(() => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);
  });

  afterEach(() => {
    setCharacterTemplateLoader(null);
    clearCharacterTemplateCache();
  });

  it("calibrates saddle, grips (straight and ±0.45 rad steer), footpegs, and zero bone stretch across all 5 real adult rigs", async () => {
    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);
    const metricsSummary: Record<
      string,
      {
        straight: {
          saddleErrorM: number;
          leftWristErrorM: number;
          rightWristErrorM: number;
          leftFootErrorM: number;
          rightFootErrorM: number;
        };
        steerPos045: {
          saddleErrorM: number;
          leftWristErrorM: number;
          rightWristErrorM: number;
          leftFootErrorM: number;
          rightFootErrorM: number;
        };
        steerNeg045: {
          saddleErrorM: number;
          leftWristErrorM: number;
          rightWristErrorM: number;
          leftFootErrorM: number;
          rightFootErrorM: number;
        };
      }
    > = {};

    for (const rigKey of TEST_RIG_KEYS) {
      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS[rigKey], 1.78);
      try {
        const ready = await avatar.waitForRigReady();
        expect(ready).toBe(true);
        expect(avatar.isRigReady()).toBe(true);

        const restSegments = measureLimbSegments(avatar.group);

        // 1. Straight ahead riding posture
        const straightTargets = bike.buildTargets({
          steerAngleRad: 0,
          leanRad: 0,
          speedMs: 14,
          cameraView: "vehicle_chase",
        });
        avatar.updateMounted(1 / 60, straightTargets);
        const diagStraight = avatar.getDiagnostics();

        expect(diagStraight.mounted).toBe(true);
        expect(diagStraight.rigReady).toBe(true);
        expect(diagStraight.poseStatus).toBe("provisional_procedural_ik");
        expect(diagStraight.activeState).toBe("ride_motorcycle");
        expect(diagStraight.visibleAncestry).toBe(true);
        expect(diagStraight.meshCount).toBeGreaterThan(0);
        expect(diagStraight.visibleMeshCount).toBe(diagStraight.meshCount);
        expect(diagStraight.worldBoundsMin).not.toBeNull();
        expect(diagStraight.worldBoundsMax).not.toBeNull();
        expect(diagStraight.saddleErrorM).not.toBeNull();
        expect(diagStraight.leftWristErrorM).not.toBeNull();
        expect(diagStraight.rightWristErrorM).not.toBeNull();
        expect(diagStraight.leftFootErrorM).not.toBeNull();
        expect(diagStraight.rightFootErrorM).not.toBeNull();

        expect(diagStraight.saddleErrorM!).toBeLessThanOrEqual(0.06);
        expect(diagStraight.leftWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diagStraight.rightWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diagStraight.leftFootErrorM!).toBeLessThanOrEqual(0.06);
        expect(diagStraight.rightFootErrorM!).toBeLessThanOrEqual(0.06);

        // Verify valid finite SkinnedMesh bounding spheres & boxes (RI-11)
        avatar.group.traverse((obj) => {
          if (obj instanceof THREE.SkinnedMesh) {
            expect(obj.boundingBox).not.toBeNull();
            expect(obj.boundingBox!.isEmpty()).toBe(false);
            expect(obj.boundingSphere).not.toBeNull();
            expect(Number.isFinite(obj.boundingSphere!.radius)).toBe(true);
            expect(obj.boundingSphere!.radius).toBeGreaterThan(0.1);
          }
        });

        // 2. Full-lock left & right steering (±0.45 rad) with realistic banking lean
        const steeredBySign: Record<
          "pos" | "neg",
          {
            saddleErrorM: number;
            leftWristErrorM: number;
            rightWristErrorM: number;
            leftFootErrorM: number;
            rightFootErrorM: number;
          }
        > = {
          pos: { saddleErrorM: 0, leftWristErrorM: 0, rightWristErrorM: 0, leftFootErrorM: 0, rightFootErrorM: 0 },
          neg: { saddleErrorM: 0, leftWristErrorM: 0, rightWristErrorM: 0, leftFootErrorM: 0, rightFootErrorM: 0 },
        };

        for (const steer of [0.45, -0.45] as const) {
          const steeredTargets = bike.buildTargets({
            steerAngleRad: steer,
            leanRad: steer * 0.5,
            speedMs: 11,
            braking: steer > 0,
            throttle: steer > 0 ? 0 : 0.6,
            cameraView: "third_person",
          });
          avatar.updateMounted(1 / 60, steeredTargets);
          const diagSteered = avatar.getDiagnostics();

          expect(diagSteered.visibleAncestry).toBe(true);
          expect(diagSteered.visibleMeshCount).toBe(diagSteered.meshCount);
          expect(diagSteered.saddleErrorM!).toBeLessThanOrEqual(0.06);
          expect(diagSteered.leftWristErrorM!).toBeLessThanOrEqual(0.05);
          expect(diagSteered.rightWristErrorM!).toBeLessThanOrEqual(0.05);
          expect(diagSteered.leftFootErrorM!).toBeLessThanOrEqual(0.06);
          expect(diagSteered.rightFootErrorM!).toBeLessThanOrEqual(0.06);

          const bucket = steer > 0 ? steeredBySign.pos : steeredBySign.neg;
          bucket.saddleErrorM = Number(diagSteered.saddleErrorM!.toFixed(4));
          bucket.leftWristErrorM = Number(diagSteered.leftWristErrorM!.toFixed(4));
          bucket.rightWristErrorM = Number(diagSteered.rightWristErrorM!.toFixed(4));
          bucket.leftFootErrorM = Number(diagSteered.leftFootErrorM!.toFixed(4));
          bucket.rightFootErrorM = Number(diagSteered.rightFootErrorM!.toFixed(4));

          // Zero bone length stretching (all 8 limb segment lengths invariant within 1e-4 m)
          const posedSegments = measureLimbSegments(avatar.group);
          for (const segKey of Object.keys(restSegments) as Array<keyof LimbSegmentLengths>) {
            expect(Math.abs(posedSegments[segKey] - restSegments[segKey])).toBeLessThan(1e-4);
          }

          // Elbows must remain below shoulders and bend naturally outward/downward/backward (never inverted upward)
          const invSeat = new THREE.Matrix4().copy(bike.seatAnchor.matrixWorld).invert();
          const toSeat = (name: string) =>
            findBone(avatar.group, name).getWorldPosition(new THREE.Vector3()).applyMatrix4(invSeat);
          const shL = toSeat("UpperArmL");
          const elL = toSeat("LowerArmL");
          const haL = toSeat("HandL");
          const shR = toSeat("UpperArmR");
          const elR = toSeat("LowerArmR");
          const haR = toSeat("HandR");
          expect(elL.y).toBeLessThan(shL.y + 0.02);
          expect(elR.y).toBeLessThan(shR.y + 0.02);
          // Elbow bend offset from shoulder->hand line must have positive alignment with outward/downward/backward pole
          const checkPole = (
            sh: THREE.Vector3,
            el: THREE.Vector3,
            ha: THREE.Vector3,
            pole: THREE.Vector3
          ) => {
            const line = ha.clone().sub(sh).normalize();
            const rel = el.clone().sub(sh);
            const perp = rel.addScaledVector(line, -rel.dot(line));
            if (perp.length() > 0.01) {
              expect(perp.dot(pole)).toBeGreaterThan(0);
            }
          };
          checkPole(shL, elL, haL, new THREE.Vector3(0.55, -0.72, -0.42).normalize());
          checkPole(shR, elR, haR, new THREE.Vector3(-0.55, -0.72, -0.42).normalize());
        }

        metricsSummary[rigKey] = {
          straight: {
            saddleErrorM: Number(diagStraight.saddleErrorM!.toFixed(4)),
            leftWristErrorM: Number(diagStraight.leftWristErrorM!.toFixed(4)),
            rightWristErrorM: Number(diagStraight.rightWristErrorM!.toFixed(4)),
            leftFootErrorM: Number(diagStraight.leftFootErrorM!.toFixed(4)),
            rightFootErrorM: Number(diagStraight.rightFootErrorM!.toFixed(4)),
          },
          steerPos045: steeredBySign.pos,
          steerNeg045: steeredBySign.neg,
        };
      } finally {
        avatar.dispose(scene);
      }
    }

    if (process.env.PRINT_RIDER_METRICS === "1") {
      console.info("RIDER_METRICS_JSON=" + JSON.stringify(metricsSummary));
    }

    // Ensure all 5 rigs were measured cleanly
    expect(Object.keys(metricsSummary)).toHaveLength(5);
  });

  it("preserves exact seatAnchor world-transform composition and height invariance across 1.65m..1.88m (RI-03, RI-09)", async () => {
    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);

    for (const heightM of [1.65, 1.78, 1.88]) {
      const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_casual, heightM);
      try {
        await avatar.waitForRigReady();
        const targets = bike.buildTargets({
          steerAngleRad: 0.2,
          leanRad: -0.22,
          speedMs: 16,
          cameraView: "photo_orbit",
        });
        avatar.updateMounted(1 / 60, targets);

        // Exact world transform composition: riderWorld === seatAnchor.matrixWorld with unit scale
        const expectedPos = bike.seatAnchor.getWorldPosition(new THREE.Vector3());
        const expectedQuat = bike.seatAnchor.getWorldQuaternion(new THREE.Quaternion());
        expect(avatar.group.position.distanceTo(expectedPos)).toBeLessThan(1e-5);
        expect(avatar.group.quaternion.angleTo(expectedQuat)).toBeLessThan(1e-5);
        expect(avatar.group.scale.distanceTo(new THREE.Vector3(1, 1, 1))).toBeLessThan(1e-6);

        const diag = avatar.getDiagnostics();
        expect(diag.saddleErrorM!).toBeLessThanOrEqual(0.06);
        expect(diag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diag.rightWristErrorM!).toBeLessThanOrEqual(0.05);
        expect(diag.leftFootErrorM!).toBeLessThanOrEqual(0.06);
        expect(diag.rightFootErrorM!).toBeLessThanOrEqual(0.06);
      } finally {
        avatar.dispose(scene);
      }
    }
  });

  it("hides only head in first-person open-cabin view and restores full head visibility across all other views (RI-10)", async () => {
    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);
    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_adventurer, 1.78);

    try {
      await avatar.waitForRigReady();

      // First-person open-cabin motorcycle: body & arms stay visible, head hidden & head bone scaled to 0.001
      avatar.updateMounted(
        1 / 60,
        bike.buildTargets({ cameraView: "first_person", openCabin: true })
      );
      const fpOpenDiag = avatar.getDiagnostics();
      const headBone = findBone(avatar.group, "Head");

      expect(avatar.group.visible).toBe(true);
      expect(fpOpenDiag.visibleAncestry).toBe(true);
      expect(fpOpenDiag.visibleMeshCount).toBeGreaterThan(0);
      expect(fpOpenDiag.visibleMeshCount).toBeLessThan(fpOpenDiag.meshCount);
      expect(headBone.scale.x).toBeCloseTo(0.001, 5);
      expect(headBone.scale.y).toBeCloseTo(0.001, 5);
      expect(headBone.scale.z).toBeCloseTo(0.001, 5);

      // Verify clothing/legs/backpack (mat=Brown) were NOT falsely hidden by head matcher
      let legsVisible = false;
      avatar.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.name.includes("Legs")) {
          legsVisible = legsVisible || obj.visible;
        }
      });
      expect(legsVisible).toBe(true);

      // First-person closed cabin: avatar hidden cleanly
      avatar.updateMounted(
        1 / 60,
        bike.buildTargets({ cameraView: "first_person", openCabin: false })
      );
      expect(avatar.group.visible).toBe(false);
      expect(avatar.getDiagnostics().visibleAncestry).toBe(false);

      // All exterior camera views ALWAYS restore full head scale and 100% mesh visibility
      for (const view of ["third_person", "vehicle_chase", "photo_orbit"] as const) {
        avatar.updateMounted(1 / 60, bike.buildTargets({ cameraView: view, openCabin: true }));
        const extDiag = avatar.getDiagnostics();
        expect(avatar.group.visible).toBe(true);
        expect(extDiag.visibleAncestry).toBe(true);
        expect(extDiag.visibleMeshCount).toBe(extDiag.meshCount);
        expect(headBone.scale.x).toBeCloseTo(1, 5);
        expect(headBone.scale.y).toBeCloseTo(1, 5);
        expect(headBone.scale.z).toBeCloseTo(1, 5);
      }
    } finally {
      avatar.dispose(scene);
    }
  });

  it("transitions cleanly from banked ride_motorcycle to upright idle on foot with zero tilt or T-pose (RI-08)", async () => {
    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);
    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.woman_casual, 1.78);

    try {
      await avatar.waitForRigReady();

      // Ride banked hard in first-person
      avatar.updateMounted(
        1 / 60,
        bike.buildTargets({
          steerAngleRad: 0.4,
          leanRad: 0.28,
          cameraView: "first_person",
          openCabin: true,
        })
      );
      expect(avatar.getDiagnostics().mounted).toBe(true);

      // Immediately dismount onto ground
      const dismountPos = new THREE.Vector3(224.0, 2.5, 310.0);
      avatar.update(1 / 60, dismountPos, 0.72, 0, false, true, true);
      const onFootDiag = avatar.getDiagnostics();

      expect(onFootDiag.mounted).toBe(false);
      expect(onFootDiag.poseStatus).toBe("locomotion");
      expect(onFootDiag.activeState).toBe("idle");
      expect(onFootDiag.saddleErrorM).toBeNull();
      expect(onFootDiag.leftWristErrorM).toBeNull();
      expect(onFootDiag.visibleAncestry).toBe(true);
      expect(onFootDiag.visibleMeshCount).toBe(onFootDiag.meshCount);

      // Zero residual banking roll or pitch on avatar root
      expect(Math.abs(avatar.group.rotation.x)).toBeLessThan(1e-6);
      expect(Math.abs(avatar.group.rotation.z)).toBeLessThan(1e-6);
      expect(avatar.group.rotation.y).toBeCloseTo(0.72, 5);

      // Standing upright (hips > 0.75m above ground, feet grounded, relaxed arms NOT in T-pose)
      avatar.group.updateMatrixWorld(true);
      const hipsY = findBone(avatar.group, "Hips").getWorldPosition(new THREE.Vector3()).y - dismountPos.y;
      const footLY = findBone(avatar.group, "FootL").getWorldPosition(new THREE.Vector3()).y - dismountPos.y;
      expect(hipsY).toBeGreaterThan(0.75);
      expect(footLY).toBeGreaterThanOrEqual(-0.05);
      expect(footLY).toBeLessThan(0.15);

      const upperArmL = findBone(avatar.group, "UpperArmL").getWorldPosition(new THREE.Vector3());
      const lowerArmL = findBone(avatar.group, "LowerArmL").getWorldPosition(new THREE.Vector3());
      const armDirL = lowerArmL.sub(upperArmL).normalize();
      expect(armDirL.y).toBeLessThan(-0.75);

      // Head restored cleanly from first-person culling
      const headBone = findBone(avatar.group, "Head");
      expect(headBone.scale.y).toBeCloseTo(1, 5);
    } finally {
      avatar.dispose(scene);
    }
  });

  it("retains the active ready rig and records lastSwapError when swapModel fails while seated (A06, RI-12)", async () => {
    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);
    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_casual, 1.78);

    try {
      await avatar.waitForRigReady();
      const targets = bike.buildTargets({ steerAngleRad: 0.25, cameraView: "vehicle_chase" });
      avatar.updateMounted(1 / 60, targets);
      const beforeDiag = avatar.getDiagnostics();
      expect(beforeDiag.rigReady).toBe(true);
      expect(beforeDiag.lastSwapError).toBeNull();

      // Trigger failing swap while mounted
      avatar.swapModel("/nonexistent.glb");
      const readyAfterFail = await avatar.waitForRigReady();
      expect(readyAfterFail).toBe(true);

      avatar.updateMounted(1 / 60, targets);
      const afterFailDiag = avatar.getDiagnostics();
      expect(afterFailDiag.rigReady).toBe(true);
      expect(afterFailDiag.modelUrl).toBe(CHARACTER_MODEL_URLS.man_casual);
      expect(afterFailDiag.visibleAncestry).toBe(true);
      expect(afterFailDiag.visibleMeshCount).toBe(beforeDiag.visibleMeshCount);
      expect(afterFailDiag.swapGeneration).toBeGreaterThan(beforeDiag.swapGeneration);
      expect(afterFailDiag.lastSwapError).not.toBeNull();
      expect(afterFailDiag.saddleErrorM!).toBeLessThanOrEqual(0.06);
      expect(afterFailDiag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(afterFailDiag.rightWristErrorM!).toBeLessThanOrEqual(0.05);

      // Successful outfit swap while mounted clears lastSwapError and immediately snaps onto seat IK
      avatar.applyOutfit("outfit_woman_casual");
      const readyAfterSwap = await avatar.waitForRigReady();
      expect(readyAfterSwap).toBe(true);

      const afterSwapDiag = avatar.getDiagnostics();
      expect(afterSwapDiag.rigReady).toBe(true);
      expect(afterSwapDiag.modelUrl).toBe(CHARACTER_MODEL_URLS.woman_casual);
      expect(afterSwapDiag.lastSwapError).toBeNull();
      expect(afterSwapDiag.visibleAncestry).toBe(true);
      expect(afterSwapDiag.saddleErrorM!).toBeLessThanOrEqual(0.06);
      expect(afterSwapDiag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(afterSwapDiag.rightWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(afterSwapDiag.leftFootErrorM!).toBeLessThanOrEqual(0.06);
      expect(afterSwapDiag.rightFootErrorM!).toBeLessThanOrEqual(0.06);
    } finally {
      avatar.dispose(scene);
    }
  });

  it("keeps the previous rig visible while an async swap is in flight and rejects stale out-of-order loads (RI-12)", async () => {
    let resolveSlow: ((scene: THREE.Group) => void) | null = null;
    const slowTemplate = await loadRealGlbFromDisk(CHARACTER_MODEL_URLS.man_worker);
    const fastTemplate = await loadRealGlbFromDisk(CHARACTER_MODEL_URLS.man_suit);

    setCharacterTemplateLoader((url) => {
      if (url === CHARACTER_MODEL_URLS.man_worker) {
        return new Promise<THREE.Group>((resolve) => {
          resolveSlow = resolve;
        });
      }
      if (url === CHARACTER_MODEL_URLS.man_suit) {
        return Promise.resolve(fastTemplate);
      }
      return loadRealGlbFromDisk(url);
    });

    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);
    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_casual, 1.78);

    try {
      await avatar.waitForRigReady();
      const targets = bike.buildTargets({ steerAngleRad: 0.1, cameraView: "vehicle_chase" });
      avatar.updateMounted(1 / 60, targets);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.man_casual);

      // Start slow swap -> previous ready rig must remain mounted & visible while in flight
      avatar.swapModel(CHARACTER_MODEL_URLS.man_worker);
      expect(avatar.isRigReady()).toBe(true);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.man_casual);
      expect(avatar.getDiagnostics().visibleMeshCount).toBeGreaterThan(0);

      // Supersede with fast swap -> fast swap completes first
      avatar.swapModel(CHARACTER_MODEL_URLS.man_suit);
      expect(await avatar.waitForRigReady()).toBe(true);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.man_suit);

      // Now stale slow swap resolves -> must be ignored cleanly via generation check
      resolveSlow?.(slowTemplate);
      await Promise.resolve();
      await Promise.resolve();
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.man_suit);
      expect(avatar.getDiagnostics().rigReady).toBe(true);
      expect(avatar.getDiagnostics().lastSwapError).toBeNull();
    } finally {
      avatar.dispose(scene);
    }
  });

  it("repairs NaN/zero-sum skinWeights on woman_adventurer.glb and produces finite posed bounds (RI-11)", async () => {
    const scene = new THREE.Scene();
    const bike = createMockMargallaMotorcycle(scene);
    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.woman_adventurer, 1.78);

    try {
      expect(await avatar.waitForRigReady()).toBe(true);
      avatar.updateMounted(1 / 60, bike.buildTargets({ steerAngleRad: 0.25, leanRad: 0.14 }));
      const diag = avatar.getDiagnostics();

      expect(diag.rigReady).toBe(true);
      expect(diag.visibleAncestry).toBe(true);
      expect(diag.worldBoundsMin).not.toBeNull();
      expect(diag.worldBoundsMax).not.toBeNull();
      for (const v of [...diag.worldBoundsMin!, ...diag.worldBoundsMax!]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      expect(diag.saddleErrorM!).toBeLessThanOrEqual(0.06);
      expect(diag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(diag.rightWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(diag.leftFootErrorM!).toBeLessThanOrEqual(0.06);
      expect(diag.rightFootErrorM!).toBeLessThanOrEqual(0.06);
    } finally {
      avatar.dispose(scene);
    }
  });

  it("supports seated_driver pose for enclosed vehicles with accurate wheel/pedal IK", async () => {
    const scene = new THREE.Scene();
    const carGroup = new THREE.Group();
    carGroup.position.set(42, 0.8, 115);
    carGroup.rotation.y = -0.6;

    const seatAnchor = new THREE.Object3D();
    seatAnchor.position.set(-0.36, 0.52, 0.12);
    seatAnchor.rotation.y = Math.PI;
    carGroup.add(seatAnchor);

    const leftWheelGrip = new THREE.Object3D();
    leftWheelGrip.position.set(-0.52, 0.92, -0.32);
    carGroup.add(leftWheelGrip);

    const rightWheelGrip = new THREE.Object3D();
    rightWheelGrip.position.set(-0.2, 0.92, -0.32);
    carGroup.add(rightWheelGrip);

    const leftPedal = new THREE.Object3D();
    leftPedal.position.set(-0.48, 0.16, -0.44);
    carGroup.add(leftPedal);

    const rightPedal = new THREE.Object3D();
    rightPedal.position.set(-0.24, 0.16, -0.44);
    carGroup.add(rightPedal);

    scene.add(carGroup);
    carGroup.updateMatrixWorld(true);

    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_suit, 1.78);
    try {
      await avatar.waitForRigReady();
      const targets: MountedSeatTargets = {
        seatId: "h12-sedan:driver",
        pose: "seated_driver",
        seatAnchor,
        leftGripTarget: leftWheelGrip,
        rightGripTarget: rightWheelGrip,
        leftFootpegTarget: leftPedal,
        rightFootpegTarget: rightPedal,
        steerAngleRad: 0.15,
        speedMs: 18,
        braking: false,
        throttle: 0.5,
        leanRad: 0,
        openCabin: false,
        cameraView: "vehicle_chase",
      };
      avatar.updateMounted(1 / 60, targets);
      const diag = avatar.getDiagnostics();

      expect(diag.mounted).toBe(true);
      expect(diag.activeState).toBe("seated_driver");
      expect(diag.visibleAncestry).toBe(true);
      expect(diag.saddleErrorM!).toBeLessThanOrEqual(0.06);
      expect(diag.leftWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(diag.rightWristErrorM!).toBeLessThanOrEqual(0.05);
      expect(diag.leftFootErrorM!).toBeLessThanOrEqual(0.06);
      expect(diag.rightFootErrorM!).toBeLessThanOrEqual(0.06);
    } finally {
      avatar.dispose(scene);
    }
  });
});
