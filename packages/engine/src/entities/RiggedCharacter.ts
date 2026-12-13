import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import type {
  MountedSeatTargets,
  RiderCameraViewKind,
  RiderDiagnosticSnapshot,
  RiderSeatPoseKind,
} from "./rider/RiderSeatContract";

export type {
  MountedSeatTargets,
  RiderCameraViewKind,
  RiderDiagnosticSnapshot,
  RiderSeatPoseKind,
};

export type CharacterActionState =
  | "idle"
  | "walk"
  | "run"
  | "jump"
  | "crouch"
  | "wave"
  | "punch"
  | "dodge"
  | "down"
  | "ride_motorcycle"
  | "seated_driver"
  | "sit_bench"
  | "phone_glance"
  | "converse"
  | "carry_sketchbook";

export type CharacterAccessoryKind =
  | "helmet"
  | "backpack"
  | "sketchbook"
  | "dupatta"
  | "waistcoat";

export const CHARACTER_MODEL_URLS = {
  man_casual: "/assets/models/characters/man_casual.glb",
  man_casual2: "/assets/models/characters/man_casual2.glb",
  man_suit: "/assets/models/characters/man_suit.glb",
  man_adventurer: "/assets/models/characters/man_adventurer.glb",
  man_worker: "/assets/models/characters/man_worker.glb",
  man_punk: "/assets/models/characters/man_punk.glb",
  woman_casual: "/assets/models/characters/woman_casual.glb",
  woman_formal: "/assets/models/characters/woman_formal.glb",
  woman_suit: "/assets/models/characters/woman_suit.glb",
  woman_adventurer: "/assets/models/characters/woman_adventurer.glb",
} as const;

export type CharacterModelKey = keyof typeof CHARACTER_MODEL_URLS;

export type CharacterTemplateLoader = (modelUrl: string) => Promise<THREE.Group>;

type RigBoneKey =
  | "hips"
  | "abdomen"
  | "torso"
  | "chest"
  | "neck"
  | "head"
  | "shoulderL"
  | "shoulderR"
  | "upperArmL"
  | "upperArmR"
  | "lowerArmL"
  | "lowerArmR"
  | "handL"
  | "handR"
  | "upperLegL"
  | "upperLegR"
  | "lowerLegL"
  | "lowerLegR"
  | "footL"
  | "footR";

const RIG_BONE_KEYS: readonly RigBoneKey[] = [
  "hips",
  "abdomen",
  "torso",
  "chest",
  "neck",
  "head",
  "shoulderL",
  "shoulderR",
  "upperArmL",
  "upperArmR",
  "lowerArmL",
  "lowerArmR",
  "handL",
  "handR",
  "upperLegL",
  "upperLegR",
  "lowerLegL",
  "lowerLegR",
  "footL",
  "footR",
];

const BONE_ALIASES: Record<RigBoneKey, readonly string[]> = {
  hips: ["hips", "pelvis", "mixamorig:hips"],
  abdomen: ["abdomen", "spine", "spine0", "spine1"],
  torso: ["torso", "spine1", "spine2"],
  chest: ["chest", "upperchest", "spine2", "spine3"],
  neck: ["neck"],
  head: ["head"],
  shoulderL: ["shoulderl", "leftshoulder", "claviclel"],
  shoulderR: ["shoulderr", "rightshoulder", "clavicler"],
  upperArmL: ["upperarml", "leftarm", "leftupperarm", "arml"],
  upperArmR: ["upperarmr", "rightarm", "rightupperarm", "armr"],
  lowerArmL: ["lowerarml", "leftforearm", "leftlowerarm", "forearml"],
  lowerArmR: ["lowerarmr", "rightforearm", "rightlowerarm", "forearmr"],
  handL: ["handl", "lefthand", "wristl"],
  handR: ["handr", "righthand", "wristr"],
  upperLegL: ["upperlegl", "leftupleg", "leftupperleg", "thighl"],
  upperLegR: ["upperlegr", "rightupleg", "rightupperleg", "thighr"],
  lowerLegL: ["lowerlegl", "leftleg", "leftlowerleg", "shinl", "calfl"],
  lowerLegR: ["lowerlegr", "rightleg", "rightlowerleg", "shinr", "calfr"],
  footL: ["footl", "leftfoot"],
  footR: ["footr", "rightfoot"],
};

interface BoneBinding {
  key: RigBoneKey;
  bone: THREE.Bone;
  restLocalQuat: THREE.Quaternion;
  restWorldQuat: THREE.Quaternion;
  restWorldQuatInv: THREE.Quaternion;
  restWorldScale: THREE.Vector3;
  currentDeltaChar: THREE.Quaternion;
  targetDeltaChar: THREE.Quaternion;
}

interface MountedAccessorySlot {
  readonly kind: CharacterAccessoryKind;
  readonly hostBone: THREE.Bone;
  readonly root: THREE.Group;
  readonly meshes: THREE.Mesh[];
  readonly geometries: THREE.BufferGeometry[];
  readonly materials: THREE.Material[];
}

const sharedLoader = new GLTFLoader();
const templateCache = new Map<string, Promise<THREE.Group>>();
let customTemplateLoader: CharacterTemplateLoader | null = null;

/**
 * Installs a custom async GLB template loader (primarily for Node/Vitest real-GLB testing).
 * Passing `null` restores the default Three.js `GLTFLoader`.
 */
export function setCharacterTemplateLoader(loader: CharacterTemplateLoader | null): void {
  customTemplateLoader = loader;
  templateCache.clear();
}

export function clearCharacterTemplateCache(): void {
  templateCache.clear();
}

/**
 * Parses an in-memory `.glb` ArrayBuffer using the engine's shared `GLTFLoader` instance.
 */
export function parseCharacterGlbBuffer(arrayBuffer: ArrayBuffer): Promise<THREE.Group> {
  return new Promise<THREE.Group>((resolve, reject) => {
    sharedLoader.parse(
      arrayBuffer,
      "",
      (gltf) => resolve(gltf.scene),
      (err) => reject(err instanceof Error ? err : new Error(String(err)))
    );
  });
}

// Desired relaxed downward arm directions in character rest space (+X left, +Y up, +Z forward)
const RELAXED_ARM_DIR_L = new THREE.Vector3(0.28, -0.958, 0.05).normalize();
const RELAXED_ARM_DIR_R = new THREE.Vector3(-0.28, -0.958, 0.05).normalize();
const IDENTITY_QUAT = new THREE.Quaternion();

// Calibrated pelvis elevation above seatAnchor saddle leather surface so pelvis/thigh underside rests cleanly on saddle
const SEAT_HIPS_TARGET_Y_M = 0.06;
const SKINNED_BOUNDS_MARGIN_M = 0.75;
const ARM_IK_MAX_REACH_RATIO = 0.985;
const LEG_IK_MAX_REACH_RATIO = 0.98;
const MAX_SADDLE_WEIGHT_SHIFT_M = 0.048;

// Word-safe head-only mesh/material matcher (avoids matching "Brown"/"LightBrown" clothing via "brow")
const HEAD_MESH_REGEX =
  /(?:head|hair|face|eyebrow|beard|moustache|mustache|helmet|(?<![a-z])(?:eye|eyes|hat|cap)(?![a-z]))/i;

// Anatomical pole hints in seated character local space (+X left, +Y up, +Z forward)
const ELBOW_POLE_LOCAL_L = new THREE.Vector3(0.55, -0.72, -0.42).normalize();
const ELBOW_POLE_LOCAL_R = new THREE.Vector3(-0.55, -0.72, -0.42).normalize();
const DRIVER_ELBOW_POLE_LOCAL_L = new THREE.Vector3(0.46, -0.78, -0.42).normalize();
const DRIVER_ELBOW_POLE_LOCAL_R = new THREE.Vector3(-0.46, -0.78, -0.42).normalize();
const MOTO_KNEE_POLE_LOCAL_L = new THREE.Vector3(0.36, 0.26, 0.9).normalize();
const MOTO_KNEE_POLE_LOCAL_R = new THREE.Vector3(-0.36, 0.26, 0.9).normalize();
const DRIVER_KNEE_POLE_LOCAL_L = new THREE.Vector3(0.18, 0.35, 0.92).normalize();
const DRIVER_KNEE_POLE_LOCAL_R = new THREE.Vector3(-0.18, 0.35, 0.92).normalize();

// Pre-allocated scratch math objects (zero per-frame heap allocations during update / IK)
const scratchEuler = new THREE.Euler(0, 0, 0, "YXZ");
const scratchQuatA = new THREE.Quaternion();
const scratchQuatB = new THREE.Quaternion();
const scratchQuatC = new THREE.Quaternion();
const scratchQuatHipsInv = new THREE.Quaternion();
const scratchQuatRootWorld = new THREE.Quaternion();
const scratchVecA = new THREE.Vector3();
const scratchVecB = new THREE.Vector3();
const scratchVecC = new THREE.Vector3();
const scratchVecD = new THREE.Vector3();
const scratchVecE = new THREE.Vector3();
const scratchVecF = new THREE.Vector3();
const scratchVecG = new THREE.Vector3();
const scratchVecH = new THREE.Vector3();
const scratchVecI = new THREE.Vector3();
const scratchVecJ = new THREE.Vector3();
const scratchLeftGripWorld = new THREE.Vector3();
const scratchRightGripWorld = new THREE.Vector3();
const scratchLeftFootWorld = new THREE.Vector3();
const scratchRightFootWorld = new THREE.Vector3();
const scratchLeftGripLocal = new THREE.Vector3();
const scratchRightGripLocal = new THREE.Vector3();
const scratchBoxA = new THREE.Box3();
const scratchBoxB = new THREE.Box3();

function normalizeBoneName(name: string): string {
  return name.toLowerCase().replace(/[._\-\s]/g, "");
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function isMountedState(state: CharacterActionState): state is RiderSeatPoseKind {
  return state === "ride_motorcycle" || state === "seated_driver";
}

function isHeadMesh(mesh: THREE.Mesh): boolean {
  if (HEAD_MESH_REGEX.test(mesh.name)) return true;
  if (Array.isArray(mesh.material)) {
    return mesh.material.some((m) => m !== null && HEAD_MESH_REGEX.test(m.name));
  }
  return mesh.material !== null && mesh.material !== undefined && HEAD_MESH_REGEX.test(mesh.material.name);
}

function expandSkinnedMeshBounds(mesh: THREE.SkinnedMesh, marginM: number): void {
  mesh.computeBoundingBox();
  if (mesh.boundingBox && !mesh.boundingBox.isEmpty()) {
    mesh.boundingBox.expandByScalar(marginM);
    if (!mesh.boundingSphere) {
      mesh.boundingSphere = new THREE.Sphere();
    }
    mesh.boundingBox.getBoundingSphere(mesh.boundingSphere);
  } else {
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere && Number.isFinite(mesh.boundingSphere.radius)) {
      mesh.boundingSphere.radius += marginM;
    }
  }
}

/**
 * Repairs any NaN or zero-sum skinWeight entries on SkinnedMesh geometries
 * (e.g. unweighted waist/belt vertices in Quaternius woman_adventurer.glb)
 * and ensures every SkinnedMesh geometry carries valid finite bounding boxes/spheres
 * expanded generously for seated and locomotion poses.
 */
function sanitizeTemplateSkinnedMeshes(template: THREE.Group): void {
  template.traverse((obj) => {
    if (!(obj instanceof THREE.SkinnedMesh)) return;
    const swAttr = obj.geometry.getAttribute("skinWeight");
    const siAttr = obj.geometry.getAttribute("skinIndex");
    if (swAttr && siAttr) {
      const bones = obj.skeleton?.bones ?? [];
      const hipsIdx = Math.max(
        0,
        bones.findIndex((b) => normalizeBoneName(b.name) === "hips")
      );

      let repaired = false;
      for (let i = 0; i < swAttr.count; i++) {
        const x = swAttr.getX(i);
        const y = swAttr.getY(i);
        const z = swAttr.getZ(i);
        const w = swAttr.getW(i);
        const sum = x + y + z + w;
        if (!Number.isFinite(sum) || sum < 1e-4) {
          siAttr.setXYZW(i, hipsIdx, 0, 0, 0);
          swAttr.setXYZW(i, 1, 0, 0, 0);
          repaired = true;
        }
      }

      if (repaired) {
        siAttr.needsUpdate = true;
        swAttr.needsUpdate = true;
      }
    }

    // Recompute valid finite geometry bounds expanded for seated & dynamic action poses
    obj.geometry.computeBoundingBox();
    if (obj.geometry.boundingBox && !obj.geometry.boundingBox.isEmpty()) {
      obj.geometry.boundingBox.expandByScalar(SKINNED_BOUNDS_MARGIN_M);
      if (!obj.geometry.boundingSphere) {
        obj.geometry.boundingSphere = new THREE.Sphere();
      }
      obj.geometry.boundingBox.getBoundingSphere(obj.geometry.boundingSphere);
    } else {
      obj.geometry.computeBoundingSphere();
    }
  });
}

function loadCharacterTemplate(modelUrl: string): Promise<THREE.Group> {
  const existing = templateCache.get(modelUrl);
  if (existing) return existing;

  const rawPromise = customTemplateLoader
    ? customTemplateLoader(modelUrl)
    : sharedLoader.loadAsync(modelUrl).then((gltf) => gltf.scene);

  const loadPromise = rawPromise
    .then((scene) => {
      sanitizeTemplateSkinnedMeshes(scene);
      return scene;
    })
    .catch((error: unknown) => {
      templateCache.delete(modelUrl);
      throw error;
    });

  templateCache.set(modelUrl, loadPromise);
  return loadPromise;
}

function cloneAndTuneMaterial(source: THREE.Material): THREE.Material {
  const mat = source.clone();
  if (mat instanceof THREE.MeshStandardMaterial) {
    const name = mat.name.toLowerCase();
    if (/skin/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.66);
      mat.metalness = Math.min(mat.metalness, 0.02);
    } else if (/hair|eyebrow|moustache|beard/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.72);
      mat.metalness = Math.min(mat.metalness, 0.04);
    } else if (/eye/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.58);
      mat.metalness = Math.min(mat.metalness, 0.06);
    } else if (/gold|earring|metal|buckle/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.58);
      mat.metalness = Math.min(mat.metalness, 0.32);
    } else {
      // Cloth, jackets, trousers, shoes, backpacks: matte natural fabric under HDRI IBL
      mat.roughness = Math.max(mat.roughness, 0.76);
      mat.metalness = Math.min(mat.metalness, 0.05);
    }
    mat.envMapIntensity = 0.85;
    mat.needsUpdate = true;
  }
  return mat;
}

/**
 * Sets `outQuat` to the shortest-arc unit-vector swing from `fromDir` to `toDir`,
 * falling back deterministically to `fallbackAxis` when the vectors are anti-parallel.
 */
function setSwingQuaternion(
  fromDir: THREE.Vector3,
  toDir: THREE.Vector3,
  fallbackAxis: THREE.Vector3,
  outQuat: THREE.Quaternion
): void {
  const dot = fromDir.dot(toDir);
  if (dot < -0.9995) {
    outQuat.setFromAxisAngle(fallbackAxis, Math.PI);
  } else {
    outQuat.setFromUnitVectors(fromDir, toDir);
  }
}

/**
 * Purely rotational world-space analytical 2-bone IK solver.
 * Never mutates bone positions or scales (guaranteeing zero bone length stretching)
 * and clamps reach to `[|L1 - L2| + 1e-3, (L1 + L2) * maxReachRatio]`.
 */
function solveTwoBoneIK(
  rootBone: THREE.Bone,
  midBone: THREE.Bone,
  endBone: THREE.Bone,
  targetWorld: THREE.Vector3,
  poleDirWorld: THREE.Vector3,
  maxReachRatio: number
): void {
  if (!rootBone.parent || !midBone.parent) return;
  rootBone.parent.updateMatrixWorld(true);
  rootBone.updateMatrixWorld(true);

  const posA = rootBone.getWorldPosition(scratchVecA);
  const posB = midBone.getWorldPosition(scratchVecB);
  const posC = endBone.getWorldPosition(scratchVecC);

  const len1 = posA.distanceTo(posB);
  const len2 = posB.distanceTo(posC);
  if (len1 < 1e-4 || len2 < 1e-4) return;

  const dirToTarget = scratchVecD.subVectors(targetWorld, posA);
  const rawDist = dirToTarget.length();
  if (rawDist < 1e-5) return;
  dirToTarget.divideScalar(rawDist);

  const minDist = Math.abs(len1 - len2) + 1e-3;
  const maxDist = (len1 + len2) * maxReachRatio;
  const clampedDist = clamp(rawDist, minDist, maxDist);

  const cosAlpha = clamp(
    (len1 * len1 + clampedDist * clampedDist - len2 * len2) / (2 * len1 * clampedDist),
    -1,
    1
  );
  const alpha = Math.acos(cosAlpha);

  // Project pole direction orthogonal to A -> target so elbow/knee always bends toward poleDirWorld
  const bendAxis = scratchVecE
    .copy(poleDirWorld)
    .addScaledVector(dirToTarget, -poleDirWorld.dot(dirToTarget));
  if (bendAxis.lengthSq() < 1e-6) {
    bendAxis.set(0, -1, 0).addScaledVector(dirToTarget, -dirToTarget.y);
    if (bendAxis.lengthSq() < 1e-6) {
      bendAxis.set(1, 0, 0).addScaledVector(dirToTarget, -dirToTarget.x);
    }
  }
  bendAxis.normalize();

  // Rotate rootBone so A -> B aligns with the analytical law-of-cosines upper-segment direction
  const u1Des = scratchVecF
    .copy(dirToTarget)
    .multiplyScalar(Math.cos(alpha))
    .addScaledVector(bendAxis, Math.sin(alpha))
    .normalize();
  const u1Cur = scratchVecG.subVectors(posB, posA).normalize();

  setSwingQuaternion(u1Cur, u1Des, bendAxis, scratchQuatA);
  const rootParentWorldQ = rootBone.parent.getWorldQuaternion(scratchQuatB);
  const rootWorldQ = rootBone.getWorldQuaternion(scratchQuatC);
  rootBone.quaternion
    .copy(rootParentWorldQ)
    .invert()
    .multiply(scratchQuatA)
    .multiply(rootWorldQ);
  rootBone.updateMatrixWorld(true);

  // Rotate midBone so B_new -> C_new aligns exactly with B_new -> clampedTarget
  const posBNew = midBone.getWorldPosition(scratchVecG);
  const posCNew = endBone.getWorldPosition(scratchVecH);
  const clampedTarget = scratchVecI.copy(posA).addScaledVector(dirToTarget, clampedDist);

  const u2Des = scratchVecJ.subVectors(clampedTarget, posBNew);
  if (u2Des.lengthSq() < 1e-8) return;
  u2Des.normalize();

  const u2Cur = scratchVecF.subVectors(posCNew, posBNew);
  if (u2Cur.lengthSq() < 1e-8) return;
  u2Cur.normalize();

  setSwingQuaternion(u2Cur, u2Des, bendAxis, scratchQuatA);
  const midParentWorldQ = midBone.parent.getWorldQuaternion(scratchQuatB);
  const midWorldQ = midBone.getWorldQuaternion(scratchQuatC);
  midBone.quaternion
    .copy(midParentWorldQ)
    .invert()
    .multiply(scratchQuatA)
    .multiply(midWorldQ);
  midBone.updateMatrixWorld(true);
}

/**
 * Gently aims a clavicle (`shoulderL`/`shoulderR`) toward the grip target by at most `maxAngleRad`
 * so the upper-arm socket protracts forward naturally without stretching any bone.
 */
function aimClavicleToward(
  clavicleBone: THREE.Bone,
  armBone: THREE.Bone,
  targetWorld: THREE.Vector3,
  maxAngleRad: number
): void {
  if (!clavicleBone.parent || maxAngleRad <= 1e-4) return;
  clavicleBone.parent.updateMatrixWorld(true);
  clavicleBone.updateMatrixWorld(true);

  const posA = clavicleBone.getWorldPosition(scratchVecA);
  const posB = armBone.getWorldPosition(scratchVecB);

  const curDir = scratchVecC.subVectors(posB, posA);
  if (curDir.lengthSq() < 1e-8) return;
  curDir.normalize();

  const tgtDir = scratchVecD.subVectors(targetWorld, posA);
  if (tgtDir.lengthSq() < 1e-8) return;
  tgtDir.normalize();

  const angle = Math.min(maxAngleRad, Math.acos(clamp(curDir.dot(tgtDir), -1, 1)));
  if (angle < 1e-4) return;

  const axis = scratchVecE.crossVectors(curDir, tgtDir);
  if (axis.lengthSq() < 1e-8) return;
  axis.normalize();

  scratchQuatA.setFromAxisAngle(axis, angle);
  const parentWorldQ = clavicleBone.parent.getWorldQuaternion(scratchQuatB);
  const boneWorldQ = clavicleBone.getWorldQuaternion(scratchQuatC);
  clavicleBone.quaternion
    .copy(parentWorldQ)
    .invert()
    .multiply(scratchQuatA)
    .multiply(boneWorldQ);
  clavicleBone.updateMatrixWorld(true);
}

/**
 * Rigged CC0 humanoid character powered by real SkinnedMesh GLBs, smooth character-space
 * procedural bone blending across all locomotion & action states, and anatomically clamped
 * 2-bone world-space IK for mounted motorcycle & seated vehicle poses.
 */
export class RiggedCharacter {
  public readonly root = new THREE.Group();

  private readonly targetHeightM: number;
  private currentModelUrl: string;
  private mountedModelUrl: string | null = null;
  private loadGeneration = 0;
  private loadingInFlight = false;
  private lastSwapError: string | null = null;
  private readyWaiters: Array<(ready: boolean) => void> = [];
  private disposed = false;

  private modelWrapper: THREE.Group | null = null;
  private instanceMaterials: THREE.Material[] = [];
  private allMeshes: THREE.Mesh[] = [];
  private headMeshSet = new Set<THREE.Mesh>();
  private firstPersonHeadHidden = false;
  private readonly restHeadScale = new THREE.Vector3(1, 1, 1);

  private readonly restQuaternions = new Map<string, THREE.Quaternion>();
  private readonly bindings = new Map<RigBoneKey, BoneBinding>();
  private desiredAccessories: CharacterAccessoryKind[] = [];
  private accessoryAccentHex = "#d99b43";
  private readonly mountedAccessories = new Map<CharacterAccessoryKind, MountedAccessorySlot>();
  private mountedAccessoriesDirty = false;

  // Arm rest-drop rotations computed dynamically from measured UpperArm -> LowerArm bone direction
  private readonly armDropCharL = new THREE.Quaternion();
  private readonly armDropCharR = new THREE.Quaternion();

  // Whole-body pelvis translation bone (uses Root when UpperLegs are siblings of Hips, e.g. woman_* rigs)
  private translationBone: THREE.Bone | null = null;
  private legsAttachedToHips = true;
  private restHipsHeightM = 0.9;
  private readonly restHipsPos = new THREE.Vector3(0, 0.9, 0);
  private restArmLenL = 0.4;
  private restArmLenR = 0.4;
  private restSpineLen = 0.46;
  private readonly translationRestLocalPos = new THREE.Vector3();
  private readonly translationParentWorldQuatInv = new THREE.Quaternion();
  private readonly translationParentWorldScale = new THREE.Vector3(1, 1, 1);
  private readonly hipsCurrentOffsetM = new THREE.Vector3();
  private readonly hipsTargetOffsetM = new THREE.Vector3();

  private activeState: CharacterActionState = "idle";
  private gaitPhase = 0;
  private idleTime = 0;
  private stateTime = 0;
  private smoothedSpeedMs = 0;
  private smoothedMountedDynPitch = 0;
  private dodgeDirection: 1 | -1 = 1;
  private lastMountedTargets: MountedSeatTargets | null = null;

  public constructor(modelUrl: string, targetHeightM = 1.78) {
    this.targetHeightM = clamp(targetHeightM, 1.0, 2.4);
    this.currentModelUrl = modelUrl;
    this.root.name = "RiggedCharacterRoot";
    this.beginLoad(modelUrl);
  }

  public isLoaded(): boolean {
    return this.modelWrapper !== null && !this.disposed;
  }

  public isReady(): boolean {
    return this.modelWrapper !== null && !this.disposed;
  }

  public getModelUrl(): string {
    return this.mountedModelUrl ?? this.currentModelUrl;
  }

  public getActionState(): CharacterActionState {
    return this.activeState;
  }

  public getSwapGeneration(): number {
    return this.loadGeneration;
  }

  public getLastSwapError(): string | null {
    return this.lastSwapError;
  }

  /**
   * Resolves once the active model load generation settles (success or failure),
   * returning whether a valid rigged character is currently mounted and ready.
   */
  public waitForReady(): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    if (!this.loadingInFlight) return Promise.resolve(this.isReady());
    return new Promise<boolean>((resolve) => {
      this.readyWaiters.push(resolve);
    });
  }

  public resetActionTimer(): void {
    this.stateTime = 0;
    this.dodgeDirection = this.dodgeDirection === 1 ? -1 : 1;
  }

  /**
   * Safely swaps the character GLB without destroying the currently mounted rig while
   * loading or if the new URL fails to load (`RI-12`, `A06`).
   */
  public swapModel(newModelUrl: string): void {
    if (this.disposed) return;
    if (
      newModelUrl === this.currentModelUrl &&
      this.modelWrapper !== null &&
      !this.loadingInFlight &&
      this.lastSwapError === null
    ) {
      return;
    }
    this.currentModelUrl = newModelUrl;
    this.beginLoad(newModelUrl);
  }

  /**
   * In first-person view, hides ONLY head/hair/face/hat/eyebrow/eye/helmet meshes and collapses
   * the `head` bone to `0.001` so torso/arms/hands/legs/shadows remain cleanly visible (`RI-10`).
   * Always restores full head scale (`1, 1, 1`) and mesh visibility when `hidden === false`.
   */
  public setFirstPersonHeadHidden(hidden: boolean): void {
    this.firstPersonHeadHidden = hidden;
    this.applyFirstPersonHeadVisibility();
  }

  /**
   * Mounts calibrated bone-socketed 3D wardrobe and commuter accessories onto real skeleton bones
   * (`Head`, `Chest`/`Torso`, `HandL`/`LowerArmL`). Disposes replaced geometries and materials cleanly.
   */
  public setAccessories(active: ReadonlyArray<CharacterAccessoryKind>, accentHex?: string): void {
    if (this.disposed) return;

    const deduped: CharacterAccessoryKind[] = [];
    for (const kind of active) {
      if (!deduped.includes(kind)) {
        deduped.push(kind);
      }
    }

    const nextAccent =
      accentHex !== undefined && accentHex.trim().length > 0
        ? accentHex.trim()
        : this.accessoryAccentHex;

    const sameList =
      deduped.length === this.desiredAccessories.length &&
      deduped.every((k, i) => k === this.desiredAccessories[i]);
    const sameAccent = nextAccent.toLowerCase() === this.accessoryAccentHex.toLowerCase();

    if (sameList && sameAccent && !this.mountedAccessoriesDirty) {
      return;
    }

    this.desiredAccessories = deduped;
    this.accessoryAccentHex = nextAccent;

    if (this.modelWrapper) {
      this.rebuildAccessories();
      this.applyFirstPersonHeadVisibility();
    } else {
      this.mountedAccessoriesDirty = true;
    }
  }

  public getActiveAccessories(): CharacterAccessoryKind[] {
    if (this.disposed) return [];
    return [...this.desiredAccessories];
  }

  /**
   * Advances on-foot procedural skeletal animation with smooth damped blending across
   * idle, walk, run, jump, crouch, wave, punch, dodge, and knocked-down states.
   */
  public update(
    dt: number,
    speedMs: number,
    grounded: boolean,
    crouching: boolean,
    actionOverride?: CharacterActionState | null
  ): void {
    if (this.disposed) return;
    const clampedDt = clamp(dt, 0, 0.1);
    const safeSpeed = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;

    const exitingMounted = isMountedState(this.activeState);
    this.lastMountedTargets = null;

    if (exitingMounted) {
      // Clear vehicle speed & gait phase immediately so vehicle velocity never bleeds into on-foot walk/run (RI-08)
      this.smoothedSpeedMs = safeSpeed;
      this.gaitPhase = 0;
    } else {
      // Smooth locomotion speed for fluid acceleration/deceleration transitions
      const speedBlend = 1 - Math.exp(-12 * clampedDt);
      this.smoothedSpeedMs += (safeSpeed - this.smoothedSpeedMs) * speedBlend;
    }

    const resolvedState = this.resolveState(
      this.smoothedSpeedMs,
      grounded,
      crouching,
      actionOverride
    );
    if (resolvedState !== this.activeState) {
      this.activeState = resolvedState;
      this.stateTime = 0;
    }

    this.idleTime += clampedDt;
    this.stateTime += clampedDt;

    // Stride frequency matched directly to ground speed (freq = speedMs * 2.15)
    if (
      safeSpeed > 0.12 &&
      grounded &&
      resolvedState !== "down" &&
      resolvedState !== "sit_bench" &&
      !isMountedState(resolvedState)
    ) {
      const freq = safeSpeed * 2.15;
      this.gaitPhase = (this.gaitPhase + clampedDt * freq) % (Math.PI * 2);
    }

    if (!this.modelWrapper) return;

    this.evaluateTargetPose(resolvedState, this.smoothedSpeedMs, crouching);

    // Snap cleanly on dismount transition so zero sunk-hips or residual tilt frame ever renders (RI-08)
    const blendRate =
      resolvedState === "punch" || resolvedState === "dodge"
        ? 22
        : resolvedState === "jump"
          ? 16
          : 13;
    const alpha =
      exitingMounted && !isMountedState(resolvedState)
        ? 1.0
        : clampedDt > 0
          ? 1 - Math.exp(-blendRate * clampedDt)
          : 1;
    this.applyBlendedPose(alpha);
    this.applyFirstPersonHeadVisibility();
  }

  /**
   * Drives calibrated seated motorcycle & vehicle driver poses with suppressed locomotion gait,
   * adaptive upper-body ergonomics, counter-pitched road gaze, and anatomically clamped 2-bone
   * world-space arm & leg IK (`RI-04`..`RI-09`).
   */
  public updateMounted(dt: number, targets: MountedSeatTargets): void {
    if (this.disposed) return;
    const clampedDt = clamp(dt, 0, 0.1);
    const safeSpeed = Number.isFinite(targets.speedMs) ? Math.abs(targets.speedMs) : 0;

    this.lastMountedTargets = targets;
    if (this.activeState !== targets.pose) {
      this.activeState = targets.pose;
      this.stateTime = 0;
    }

    // Suppress locomotion gait cycling while mounted; keep subtle time & dynamic pitch smoothing
    const speedBlend = 1 - Math.exp(-10 * clampedDt);
    this.smoothedSpeedMs += (safeSpeed - this.smoothedSpeedMs) * speedBlend;
    this.idleTime += clampedDt;
    this.stateTime += clampedDt;

    const rawDynPitch =
      (targets.braking && safeSpeed > 0.35 ? 0.08 : 0) -
      clamp(targets.throttle, 0, 1) * (targets.pose === "ride_motorcycle" ? 0.06 : 0.03);
    const dynBlend = clampedDt > 0 ? 1 - Math.exp(-10 * clampedDt) : 1;
    this.smoothedMountedDynPitch += (rawDynPitch - this.smoothedMountedDynPitch) * dynBlend;

    if (!this.modelWrapper) return;

    this.applyMountedPoseWithIK(targets);
  }

  /**
   * Measures exact world-space Euclidean errors (`saddleErrorM`, `leftWristErrorM`, `rightWristErrorM`,
   * `leftFootErrorM`, `rightFootErrorM`), visibility ancestry, mesh counts, and posed world bounds.
   */
  public measureMountedDiagnostics(targets: MountedSeatTargets | null): RiderDiagnosticSnapshot {
    const rigReady = this.isReady();
    const mounted = targets !== null && isMountedState(this.activeState);
    const visibleAncestry = this.computeVisibleAncestry();

    let meshCount = 0;
    let visibleMeshCount = 0;
    let worldBoundsMin: [number, number, number] | null = null;
    let worldBoundsMax: [number, number, number] | null = null;

    if (rigReady && this.modelWrapper) {
      this.root.updateMatrixWorld(true);
      scratchBoxA.makeEmpty();

      for (const mesh of this.allMeshes) {
        meshCount += 1;
        const meshVis = visibleAncestry && this.isMeshVisibleInWrapper(mesh);
        if (meshVis) {
          visibleMeshCount += 1;
        }
        if (meshVis) {
          if (mesh instanceof THREE.SkinnedMesh) {
            mesh.computeBoundingBox();
            if (mesh.boundingBox && !mesh.boundingBox.isEmpty()) {
              scratchBoxB.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld);
              scratchBoxA.union(scratchBoxB);
            }
            expandSkinnedMeshBounds(mesh, SKINNED_BOUNDS_MARGIN_M);
          } else {
            mesh.geometry.computeBoundingBox();
            if (mesh.geometry.boundingBox && !mesh.geometry.boundingBox.isEmpty()) {
              scratchBoxB.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
              scratchBoxA.union(scratchBoxB);
            }
          }
        }
      }

      if (
        !scratchBoxA.isEmpty() &&
        Number.isFinite(scratchBoxA.min.x) &&
        Number.isFinite(scratchBoxA.min.y) &&
        Number.isFinite(scratchBoxA.min.z) &&
        Number.isFinite(scratchBoxA.max.x) &&
        Number.isFinite(scratchBoxA.max.y) &&
        Number.isFinite(scratchBoxA.max.z)
      ) {
        worldBoundsMin = [scratchBoxA.min.x, scratchBoxA.min.y, scratchBoxA.min.z];
        worldBoundsMax = [scratchBoxA.max.x, scratchBoxA.max.y, scratchBoxA.max.z];
      }
    }

    let saddleErrorM: number | null = null;
    let leftWristErrorM: number | null = null;
    let rightWristErrorM: number | null = null;
    let leftFootErrorM: number | null = null;
    let rightFootErrorM: number | null = null;

    if (targets !== null && rigReady && this.modelWrapper) {
      targets.seatAnchor.updateWorldMatrix(true, false);
      targets.leftGripTarget.updateWorldMatrix(true, false);
      targets.rightGripTarget.updateWorldMatrix(true, false);
      targets.leftFootpegTarget.updateWorldMatrix(true, false);
      targets.rightFootpegTarget.updateWorldMatrix(true, false);
      this.root.updateMatrixWorld(true);

      const hipsBone = this.bindings.get("hips")?.bone;
      if (hipsBone) {
        const expectedPelvisWorld = scratchVecA
          .set(0, SEAT_HIPS_TARGET_Y_M, 0)
          .applyMatrix4(targets.seatAnchor.matrixWorld);
        hipsBone.getWorldPosition(scratchVecB);
        saddleErrorM = scratchVecB.distanceTo(expectedPelvisWorld);
      }

      const handLBone = this.bindings.get("handL")?.bone;
      if (handLBone) {
        targets.leftGripTarget.getWorldPosition(scratchVecA);
        handLBone.getWorldPosition(scratchVecB);
        leftWristErrorM = scratchVecB.distanceTo(scratchVecA);
      }

      const handRBone = this.bindings.get("handR")?.bone;
      if (handRBone) {
        targets.rightGripTarget.getWorldPosition(scratchVecA);
        handRBone.getWorldPosition(scratchVecB);
        rightWristErrorM = scratchVecB.distanceTo(scratchVecA);
      }

      const footLBone = this.bindings.get("footL")?.bone;
      if (footLBone) {
        targets.leftFootpegTarget.getWorldPosition(scratchVecA);
        footLBone.getWorldPosition(scratchVecB);
        leftFootErrorM = scratchVecB.distanceTo(scratchVecA);
      }

      const footRBone = this.bindings.get("footR")?.bone;
      if (footRBone) {
        targets.rightFootpegTarget.getWorldPosition(scratchVecA);
        footRBone.getWorldPosition(scratchVecB);
        rightFootErrorM = scratchVecB.distanceTo(scratchVecA);
      }
    }

    return {
      mounted,
      rigReady,
      poseStatus: mounted ? "provisional_procedural_ik" : "locomotion",
      activeState: this.activeState,
      modelUrl: this.getModelUrl(),
      meshCount,
      visibleMeshCount,
      visibleAncestry,
      worldBoundsMin,
      worldBoundsMax,
      saddleErrorM,
      leftWristErrorM,
      rightWristErrorM,
      leftFootErrorM,
      rightFootErrorM,
      swapGeneration: this.loadGeneration,
      lastSwapError: this.lastSwapError,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadGeneration += 1;
    this.loadingInFlight = false;
    this.lastMountedTargets = null;
    this.desiredAccessories = [];
    this.mountedAccessoriesDirty = false;
    this.resolveReadyWaiters(false);
    this.clearMountedModel();
  }

  private resolveReadyWaiters(ready: boolean): void {
    if (this.readyWaiters.length === 0) return;
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    for (const resolve of waiters) {
      resolve(ready);
    }
  }

  private computeVisibleAncestry(): boolean {
    let cur: THREE.Object3D | null = this.modelWrapper ?? this.root;
    while (cur !== null) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  }

  private isMeshVisibleInWrapper(mesh: THREE.Mesh): boolean {
    let cur: THREE.Object3D | null = mesh;
    while (cur !== null && cur !== this.modelWrapper) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return this.modelWrapper !== null && this.modelWrapper.visible;
  }

  private applyFirstPersonHeadVisibility(): void {
    if (!this.modelWrapper) return;
    for (const mesh of this.allMeshes) {
      mesh.visible = this.headMeshSet.has(mesh) ? !this.firstPersonHeadHidden : true;
    }

    const helmetSlot = this.mountedAccessories.get("helmet");
    if (helmetSlot) {
      helmetSlot.root.visible = !this.firstPersonHeadHidden;
      for (const mesh of helmetSlot.meshes) {
        mesh.visible = !this.firstPersonHeadHidden;
      }
    }

    const headBinding = this.bindings.get("head");
    if (headBinding) {
      if (this.firstPersonHeadHidden) {
        headBinding.bone.scale.set(0.001, 0.001, 0.001);
      } else {
        headBinding.bone.scale.copy(this.restHeadScale);
      }
    }
  }

  private resolveState(
    speedMs: number,
    grounded: boolean,
    crouching: boolean,
    actionOverride?: CharacterActionState | null
  ): CharacterActionState {
    if (actionOverride) return actionOverride;
    if (!grounded) return "jump";
    if (crouching) return "crouch";
    if (speedMs >= 5.2) return "run";
    if (speedMs > 0.22) return "walk";
    return "idle";
  }

  private beginLoad(modelUrl: string): void {
    const generation = ++this.loadGeneration;
    this.loadingInFlight = true;
    loadCharacterTemplate(modelUrl)
      .then((template) => {
        if (this.disposed || generation !== this.loadGeneration) return;
        this.mountTemplate(template);
        this.mountedModelUrl = modelUrl;
        this.currentModelUrl = modelUrl;
        this.lastSwapError = null;
        this.loadingInFlight = false;
        this.resolveReadyWaiters(true);
      })
      .catch((error: unknown) => {
        if (this.disposed || generation !== this.loadGeneration) return;
        this.lastSwapError = error instanceof Error ? error.message : String(error);
        if (this.mountedModelUrl !== null) {
          this.currentModelUrl = this.mountedModelUrl;
        }
        this.loadingInFlight = false;
        console.warn(`[RiggedCharacter] Failed to load "${modelUrl}":`, error);
        this.resolveReadyWaiters(this.isReady());
      });
  }

  private clearAccessories(): void {
    for (const slot of this.mountedAccessories.values()) {
      slot.hostBone.remove(slot.root);
      for (const geo of slot.geometries) {
        geo.dispose();
      }
      for (const mat of slot.materials) {
        mat.dispose();
      }
    }
    this.mountedAccessories.clear();
  }

  private clearMountedModel(): void {
    this.clearAccessories();
    if (this.modelWrapper) {
      this.root.remove(this.modelWrapper);
      this.modelWrapper = null;
    }
    // Dispose per-instance SkinnedMesh GPU boneTextures and cloned materials; shared geometries/textures remain cached
    for (const mesh of this.allMeshes) {
      if (mesh instanceof THREE.SkinnedMesh) {
        mesh.skeleton?.dispose();
      }
    }
    for (const mat of this.instanceMaterials) {
      mat.dispose();
    }
    this.instanceMaterials = [];
    this.allMeshes = [];
    this.headMeshSet.clear();
    this.bindings.clear();
    this.restQuaternions.clear();
    this.translationBone = null;
  }

  /**
   * Clones the cached template via SkeletonUtils.clone, normalizes exact metric height & grounding
   * on an isolated wrapper before attaching to `this.root`, caches rest quaternions, computes
   * natural relaxed arm-drop quaternions from actual bone vectors, and immediately snaps into the
   * active pose (including mounted 2-bone IK if mounted) so zero T-pose frame ever renders.
   */
  private mountTemplate(template: THREE.Group): void {
    this.clearMountedModel();

    const clone = SkeletonUtils.clone(template);
    const wrapper = new THREE.Group();
    wrapper.name = "RiggedCharacterNormalized";
    wrapper.add(clone);

    const newMaterials: THREE.Material[] = [];
    const allBones: THREE.Bone[] = [];
    const allMeshes: THREE.Mesh[] = [];
    const headMeshSet = new Set<THREE.Mesh>();

    clone.traverse((obj) => {
      if (obj instanceof THREE.Bone) {
        allBones.push(obj);
      }
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj instanceof THREE.SkinnedMesh) {
          obj.frustumCulled = false;
        }
        if (Array.isArray(obj.material)) {
          const clonedArr = obj.material.map((m) => {
            const tuned = cloneAndTuneMaterial(m);
            newMaterials.push(tuned);
            return tuned;
          });
          obj.material = clonedArr;
        } else if (obj.material) {
          const tuned = cloneAndTuneMaterial(obj.material);
          newMaterials.push(tuned);
          obj.material = tuned;
        }
        allMeshes.push(obj);
        if (isHeadMesh(obj)) {
          headMeshSet.add(obj);
        }
      }
    });

    // Normalize exact character height (targetHeightM) and ground feet at y = 0 in isolated rest space
    wrapper.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(clone);
    const rawHeight = rawBox.max.y - rawBox.min.y;
    const scaleFactor =
      Number.isFinite(rawHeight) && rawHeight > 0.05 ? this.targetHeightM / rawHeight : 1.0;

    clone.scale.multiplyScalar(scaleFactor);
    wrapper.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(clone);
    if (Number.isFinite(scaledBox.min.y)) {
      clone.position.y -= scaledBox.min.y;
    }
    if (Number.isFinite(scaledBox.min.x) && Number.isFinite(scaledBox.max.x)) {
      clone.position.x -= (scaledBox.min.x + scaledBox.max.x) * 0.5;
    }

    // Center Z on the pelvis/hips pivot so backpacks do not offset rotation center
    const hipsBone = this.findBoneByKey(allBones, "hips");
    wrapper.updateMatrixWorld(true);
    if (hipsBone) {
      hipsBone.getWorldPosition(scratchVecA);
      if (Number.isFinite(scratchVecA.z)) {
        clone.position.z -= scratchVecA.z;
      }
    } else if (Number.isFinite(scaledBox.min.z) && Number.isFinite(scaledBox.max.z)) {
      clone.position.z -= (scaledBox.min.z + scaledBox.max.z) * 0.5;
    }

    wrapper.updateMatrixWorld(true);

    // Compute valid finite SkinnedMesh bounds expanded generously for seated & locomotion poses (RI-11)
    for (const mesh of allMeshes) {
      if (mesh instanceof THREE.SkinnedMesh) {
        expandSkinnedMeshBounds(mesh, SKINNED_BOUNDS_MARGIN_M);
      }
    }

    // Cache rest quaternions for every skeleton bone
    for (const bone of allBones) {
      this.restQuaternions.set(normalizeBoneName(bone.name), bone.quaternion.clone());
    }

    // Bind standardized humanoid rig bones with rest world frames (measured in isolated upright character space)
    for (const key of RIG_BONE_KEYS) {
      const bone = this.findBoneByKey(allBones, key);
      if (!bone) continue;
      const restLocalQuat = bone.quaternion.clone();
      const restWorldQuat = new THREE.Quaternion();
      bone.getWorldQuaternion(restWorldQuat);
      const restWorldQuatInv = restWorldQuat.clone().invert();
      const restWorldScale = new THREE.Vector3(1, 1, 1);
      bone.getWorldScale(restWorldScale);

      this.restQuaternions.set(key, restLocalQuat.clone());
      this.bindings.set(key, {
        key,
        bone,
        restLocalQuat,
        restWorldQuat,
        restWorldQuatInv,
        restWorldScale,
        currentDeltaChar: new THREE.Quaternion(),
        targetDeltaChar: new THREE.Quaternion(),
      });
    }

    const headBinding = this.bindings.get("head");
    if (headBinding) {
      this.restHeadScale.copy(headBinding.bone.scale);
    } else {
      this.restHeadScale.set(1, 1, 1);
    }

    // Detect whether UpperLeg bones are parented under Hips (man_*) or sibling Root (woman_*)
    const hipsBinding = this.bindings.get("hips");
    const upperLegL = this.bindings.get("upperLegL")?.bone ?? null;
    const upperLegR = this.bindings.get("upperLegR")?.bone ?? null;
    this.legsAttachedToHips =
      hipsBinding !== undefined &&
      ((upperLegL !== null && upperLegL.parent === hipsBinding.bone) ||
        (upperLegR !== null && upperLegR.parent === hipsBinding.bone));

    // Use the common ancestor bone (Root when legs are siblings of Hips; Hips/Root otherwise)
    // so vertical bounce, crouch, seated saddle calibration, and knockdown move torso and legs as one!
    const rootBone = allBones.find((b) => normalizeBoneName(b.name) === "root") ?? null;
    this.translationBone = rootBone ?? hipsBinding?.bone ?? null;

    if (hipsBinding) {
      hipsBinding.bone.getWorldPosition(scratchVecA);
      this.restHipsPos.set(
        Number.isFinite(scratchVecA.x) ? scratchVecA.x : 0,
        Number.isFinite(scratchVecA.y) && scratchVecA.y > 0.3 ? scratchVecA.y : 0.9,
        Number.isFinite(scratchVecA.z) ? scratchVecA.z : 0
      );
      this.restHipsHeightM = this.restHipsPos.y;
    } else {
      this.restHipsPos.set(0, 0.9, 0);
      this.restHipsHeightM = 0.9;
    }

    // Cache actual metric arm & spine lengths for adaptive mounted reach solving
    this.restArmLenL = this.measureChainLength("upperArmL", "lowerArmL", "handL", 0.4);
    this.restArmLenR = this.measureChainLength("upperArmR", "lowerArmR", "handR", 0.4);
    const chestBone = this.bindings.get("chest")?.bone;
    if (hipsBinding && chestBone) {
      hipsBinding.bone.getWorldPosition(scratchVecA);
      chestBone.getWorldPosition(scratchVecB);
      const sl = scratchVecA.distanceTo(scratchVecB);
      this.restSpineLen = Number.isFinite(sl) && sl > 0.15 ? sl : 0.46;
    } else {
      this.restSpineLen = 0.46;
    }

    if (this.translationBone) {
      this.translationRestLocalPos.copy(this.translationBone.position);
      const transParent = this.translationBone.parent;
      if (transParent) {
        transParent.getWorldQuaternion(this.translationParentWorldQuatInv).invert();
        transParent.getWorldScale(this.translationParentWorldScale);
        if (Math.abs(this.translationParentWorldScale.x) < 1e-5)
          this.translationParentWorldScale.x = 1;
        if (Math.abs(this.translationParentWorldScale.y) < 1e-5)
          this.translationParentWorldScale.y = 1;
        if (Math.abs(this.translationParentWorldScale.z) < 1e-5)
          this.translationParentWorldScale.z = 1;
      } else {
        this.translationParentWorldQuatInv.identity();
        this.translationParentWorldScale.set(1, 1, 1);
      }
    }

    // Compute relaxed arm-drop rotations directly from measured UpperArm -> LowerArm bone directions
    this.computeArmDropQuaternions();

    this.instanceMaterials = newMaterials;
    this.allMeshes = allMeshes;
    this.headMeshSet = headMeshSet;
    this.modelWrapper = wrapper;
    this.hipsCurrentOffsetM.set(0, 0, 0);
    this.hipsTargetOffsetM.set(0, 0, 0);

    this.root.add(wrapper);

    // Mount active bone-socketed wardrobe & commuter accessories before initial pose snap
    this.rebuildAccessories();

    // Immediately snap to the active pose (mounted IK or relaxed on-foot) so zero T-pose frame ever renders
    if (this.lastMountedTargets !== null && isMountedState(this.activeState)) {
      this.applyMountedPoseWithIK(this.lastMountedTargets);
    } else {
      this.evaluateTargetPose(this.activeState, this.smoothedSpeedMs, this.activeState === "crouch");
      this.applyBlendedPose(1.0);
      this.applyFirstPersonHeadVisibility();
    }
  }

  private resolveAccessoryHostBinding(kind: CharacterAccessoryKind): BoneBinding | null {
    switch (kind) {
      case "helmet":
        return this.bindings.get("head") ?? this.bindings.get("neck") ?? null;
      case "backpack":
      case "waistcoat":
      case "dupatta":
        return (
          this.bindings.get("chest") ??
          this.bindings.get("torso") ??
          this.bindings.get("abdomen") ??
          null
        );
      case "sketchbook":
        return this.bindings.get("handL") ?? this.bindings.get("lowerArmL") ?? null;
    }
  }

  private parseSafeAccentColor(hex: string): THREE.Color {
    try {
      return new THREE.Color(hex);
    } catch {
      return new THREE.Color("#d99b43");
    }
  }

  private rebuildAccessories(): void {
    this.clearAccessories();
    this.mountedAccessoriesDirty = false;
    if (!this.modelWrapper || this.desiredAccessories.length === 0) return;

    const accentColor = this.parseSafeAccentColor(this.accessoryAccentHex);
    const heightRatio = this.targetHeightM / 1.78;

    for (const kind of this.desiredAccessories) {
      const binding = this.resolveAccessoryHostBinding(kind);
      if (!binding) continue;

      const socket = new THREE.Group();
      socket.name = `AccessorySocket_${kind}`;
      socket.quaternion.copy(binding.restWorldQuatInv);

      const sx =
        Math.abs(binding.restWorldScale.x) > 1e-4 ? heightRatio / binding.restWorldScale.x : 1;
      const sy =
        Math.abs(binding.restWorldScale.y) > 1e-4 ? heightRatio / binding.restWorldScale.y : 1;
      const sz =
        Math.abs(binding.restWorldScale.z) > 1e-4 ? heightRatio / binding.restWorldScale.z : 1;
      socket.scale.set(sx, sy, sz);

      const meshes: THREE.Mesh[] = [];
      const geometries: THREE.BufferGeometry[] = [];
      const materials: THREE.Material[] = [];

      const addPart = (
        partName: string,
        geometry: THREE.BufferGeometry,
        material: THREE.Material,
        position: [number, number, number],
        rotation?: [number, number, number],
        scale?: [number, number, number]
      ): THREE.Mesh => {
        geometries.push(geometry);
        if (!materials.includes(material)) {
          materials.push(material);
        }
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = `Accessory_${kind}_${partName}`;
        mesh.position.set(position[0], position[1], position[2]);
        if (rotation) {
          mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
        }
        if (scale) {
          mesh.scale.set(scale[0], scale[1], scale[2]);
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        socket.add(mesh);
        meshes.push(mesh);
        return mesh;
      };

      switch (kind) {
        case "helmet": {
          const shellMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_HelmetShell",
            color: new THREE.Color("#282d33"),
            roughness: 0.42,
            metalness: 0.08,
            envMapIntensity: 0.85,
          });
          const trimMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_HelmetTrim",
            color: new THREE.Color("#1d2024"),
            roughness: 0.82,
            metalness: 0.0,
            envMapIntensity: 0.7,
          });
          const stripeMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_HelmetAccent",
            color: accentColor.clone().multiplyScalar(0.85),
            roughness: 0.46,
            metalness: 0.06,
            envMapIntensity: 0.8,
          });
          const visorMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_HelmetVisor",
            color: new THREE.Color("#14191f"),
            roughness: 0.16,
            metalness: 0.12,
            transparent: true,
            opacity: 0.86,
            side: THREE.DoubleSide,
            envMapIntensity: 1.0,
          });

          addPart(
            "shell_dome",
            new THREE.SphereGeometry(0.134, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
            shellMat,
            [0, 0.132, -0.005],
            undefined,
            [0.98, 1.03, 1.12]
          );
          addPart(
            "cheek_wrap",
            new THREE.CylinderGeometry(0.128, 0.122, 0.068, 20, 1, true, Math.PI * 0.28, Math.PI * 1.44),
            trimMat,
            [0, 0.086, -0.01],
            undefined,
            [1.0, 1.0, 1.08]
          );
          addPart(
            "brow_peak",
            new THREE.BoxGeometry(0.145, 0.016, 0.044),
            trimMat,
            [0, 0.15, 0.12],
            [0.14, 0, 0]
          );
          addPart(
            "visor",
            new THREE.CylinderGeometry(0.136, 0.136, 0.066, 16, 1, true, -Math.PI * 0.34, Math.PI * 0.68),
            visorMat,
            [0, 0.106, 0.014]
          );
          addPart(
            "crown_stripe",
            new THREE.BoxGeometry(0.022, 0.012, 0.215),
            stripeMat,
            [0, 0.258, -0.01]
          );
          break;
        }
        case "backpack": {
          const canvasMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_BackpackCanvas",
            color: new THREE.Color("#3b4147"),
            roughness: 0.86,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });
          const flapMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_BackpackFlap",
            color: new THREE.Color("#2e3338").lerp(accentColor, 0.22),
            roughness: 0.84,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });
          const strapMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_BackpackStrap",
            color: new THREE.Color("#25282c"),
            roughness: 0.84,
            metalness: 0.0,
            envMapIntensity: 0.7,
          });

          addPart("body", new THREE.BoxGeometry(0.245, 0.32, 0.12), canvasMat, [0, -0.075, -0.152]);
          addPart(
            "top_flap",
            new THREE.BoxGeometry(0.24, 0.056, 0.128),
            flapMat,
            [0, 0.095, -0.148],
            [0.14, 0, 0]
          );
          addPart("pocket", new THREE.BoxGeometry(0.185, 0.135, 0.036), flapMat, [0, -0.14, -0.222]);
          addPart("strap_top_l", new THREE.BoxGeometry(0.036, 0.018, 0.205), strapMat, [0.1, 0.104, -0.008]);
          addPart("strap_top_r", new THREE.BoxGeometry(0.036, 0.018, 0.205), strapMat, [-0.1, 0.104, -0.008]);
          addPart("strap_front_l", new THREE.BoxGeometry(0.034, 0.23, 0.016), strapMat, [0.1, -0.012, 0.09]);
          addPart("strap_front_r", new THREE.BoxGeometry(0.034, 0.23, 0.016), strapMat, [-0.1, -0.012, 0.09]);
          break;
        }
        case "waistcoat": {
          const woolMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_WaistcoatWool",
            color: new THREE.Color("#33373d"),
            roughness: 0.85,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });
          const backWoolMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_WaistcoatBack",
            color: new THREE.Color("#2c3035"),
            roughness: 0.86,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });
          const trimMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_WaistcoatPlacket",
            color: accentColor.clone().multiplyScalar(0.75),
            roughness: 0.8,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });

          addPart("front_l", new THREE.BoxGeometry(0.114, 0.35, 0.022), woolMat, [0.066, -0.095, 0.106]);
          addPart("front_r", new THREE.BoxGeometry(0.114, 0.35, 0.022), woolMat, [-0.066, -0.095, 0.106]);
          addPart("back_panel", new THREE.BoxGeometry(0.24, 0.35, 0.022), backWoolMat, [0, -0.095, -0.096]);
          addPart("side_l", new THREE.BoxGeometry(0.02, 0.25, 0.19), backWoolMat, [0.124, -0.145, 0.005]);
          addPart("side_r", new THREE.BoxGeometry(0.02, 0.25, 0.19), backWoolMat, [-0.124, -0.145, 0.005]);
          addPart(
            "collar",
            new THREE.CylinderGeometry(0.086, 0.093, 0.042, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56),
            woolMat,
            [0, 0.102, 0.002]
          );
          addPart("placket_trim", new THREE.BoxGeometry(0.016, 0.23, 0.008), trimMat, [0, -0.122, 0.12]);
          break;
        }
        case "dupatta": {
          const lawnMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_DupattaCloth",
            color: accentColor.clone().lerp(new THREE.Color("#e4dccb"), 0.28),
            roughness: 0.88,
            metalness: 0.0,
            side: THREE.DoubleSide,
            envMapIntensity: 0.72,
          });
          const borderMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_DupattaBorder",
            color: accentColor.clone().multiplyScalar(0.68),
            roughness: 0.84,
            metalness: 0.0,
            side: THREE.DoubleSide,
            envMapIntensity: 0.72,
          });

          addPart(
            "shoulder_l",
            new THREE.BoxGeometry(0.08, 0.022, 0.205),
            lawnMat,
            [0.112, 0.106, -0.004],
            [0.06, 0, -0.15]
          );
          addPart(
            "shoulder_r",
            new THREE.BoxGeometry(0.08, 0.022, 0.205),
            lawnMat,
            [-0.112, 0.106, -0.004],
            [0.06, 0, 0.15]
          );
          addPart(
            "chest_drape",
            new THREE.TorusGeometry(0.11, 0.02, 8, 18, Math.PI),
            lawnMat,
            [0, 0.056, 0.104],
            [0.36, 0, Math.PI]
          );
          addPart(
            "pallu_back_l",
            new THREE.BoxGeometry(0.088, 0.42, 0.014),
            lawnMat,
            [0.106, -0.11, -0.102],
            [0.08, 0, -0.04]
          );
          addPart(
            "front_drop_r",
            new THREE.BoxGeometry(0.08, 0.34, 0.014),
            lawnMat,
            [-0.1, -0.08, 0.106],
            [-0.06, 0.06, 0.04]
          );
          addPart(
            "pallu_border",
            new THREE.BoxGeometry(0.09, 0.032, 0.018),
            borderMat,
            [0.106, -0.305, -0.118],
            [0.08, 0, -0.04]
          );
          break;
        }
        case "sketchbook": {
          const coverMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_SketchbookCover",
            color: new THREE.Color("#2e3136"),
            roughness: 0.86,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });
          const paperMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_SketchbookPaper",
            color: new THREE.Color("#e6dfd1"),
            roughness: 0.9,
            metalness: 0.0,
            envMapIntensity: 0.7,
          });
          const bandMat = new THREE.MeshStandardMaterial({
            name: "AccessoryMat_SketchbookBand",
            color: accentColor.clone().multiplyScalar(0.85),
            roughness: 0.82,
            metalness: 0.0,
            envMapIntensity: 0.72,
          });

          addPart("cover_top", new THREE.BoxGeometry(0.255, 0.005, 0.195), coverMat, [-0.04, -0.025, 0.018]);
          addPart("cover_bottom", new THREE.BoxGeometry(0.255, 0.005, 0.195), coverMat, [-0.04, -0.045, 0.018]);
          addPart("paper_block", new THREE.BoxGeometry(0.246, 0.016, 0.188), paperMat, [-0.04, -0.035, 0.018]);
          addPart("cloth_spine", new THREE.BoxGeometry(0.258, 0.026, 0.016), coverMat, [-0.04, -0.035, -0.078]);
          addPart("elastic_band", new THREE.BoxGeometry(0.018, 0.028, 0.2), bandMat, [0.045, -0.035, 0.018]);
          break;
        }
      }

      binding.bone.add(socket);
      this.mountedAccessories.set(kind, {
        kind,
        hostBone: binding.bone,
        root: socket,
        meshes,
        geometries,
        materials,
      });
    }
  }

  private measureChainLength(
    rootKey: RigBoneKey,
    midKey: RigBoneKey,
    endKey: RigBoneKey,
    fallback: number
  ): number {
    const a = this.bindings.get(rootKey)?.bone;
    const b = this.bindings.get(midKey)?.bone;
    const c = this.bindings.get(endKey)?.bone;
    if (!a || !b || !c) return fallback;
    a.getWorldPosition(scratchVecA);
    b.getWorldPosition(scratchVecB);
    c.getWorldPosition(scratchVecC);
    const total = scratchVecA.distanceTo(scratchVecB) + scratchVecB.distanceTo(scratchVecC);
    return Number.isFinite(total) && total > 0.1 ? total : fallback;
  }

  private findBoneByKey(bones: readonly THREE.Bone[], key: RigBoneKey): THREE.Bone | null {
    const aliases = BONE_ALIASES[key];
    for (const alias of aliases) {
      const match = bones.find((b) => normalizeBoneName(b.name) === alias);
      if (match) return match;
    }
    return null;
  }

  private computeArmDropQuaternions(): void {
    this.armDropCharL.identity();
    this.armDropCharR.identity();

    const uaL = this.bindings.get("upperArmL")?.bone;
    const laL = this.bindings.get("lowerArmL")?.bone;
    if (uaL && laL) {
      uaL.getWorldPosition(scratchVecA);
      laL.getWorldPosition(scratchVecB);
      scratchVecB.sub(scratchVecA);
      if (scratchVecB.lengthSq() > 1e-6) {
        scratchVecB.normalize();
        // If exported in T-pose / A-pose (arm pointing outward instead of downward), drop naturally beside hip
        if (scratchVecB.y > -0.75) {
          this.armDropCharL.setFromUnitVectors(scratchVecB, RELAXED_ARM_DIR_L);
        }
      }
    }

    const uaR = this.bindings.get("upperArmR")?.bone;
    const laR = this.bindings.get("lowerArmR")?.bone;
    if (uaR && laR) {
      uaR.getWorldPosition(scratchVecA);
      laR.getWorldPosition(scratchVecB);
      scratchVecB.sub(scratchVecA);
      if (scratchVecB.lengthSq() > 1e-6) {
        scratchVecB.normalize();
        if (scratchVecB.y > -0.75) {
          this.armDropCharR.setFromUnitVectors(scratchVecB, RELAXED_ARM_DIR_R);
        }
      }
    }
  }

  private resetAllTargets(): void {
    this.hipsTargetOffsetM.set(0, 0, 0);
    for (const binding of this.bindings.values()) {
      binding.targetDeltaChar.copy(IDENTITY_QUAT);
    }
    // Natural relaxed shoulder slope & hanging arms as baseline
    this.setEulerDelta("shoulderL", 0, 0, -0.06);
    this.setEulerDelta("shoulderR", 0, 0, 0.06);
    this.setArmPose("L", 0, 0, 0);
    this.setArmPose("R", 0, 0, 0);
    this.setElbowFlex("L", 0.14);
    this.setElbowFlex("R", 0.14);
  }

  private setEulerDelta(key: RigBoneKey, rx: number, ry: number, rz: number): void {
    const binding = this.bindings.get(key);
    if (!binding) return;
    scratchEuler.set(rx, ry, rz, "YXZ");
    binding.targetDeltaChar.setFromEuler(scratchEuler);
  }

  /**
   * Immediately writes a character-space Euler delta to a single bound bone.
   */
  private applyEulerDeltaImmediate(key: RigBoneKey, rx: number, ry: number, rz: number): void {
    const binding = this.bindings.get(key);
    if (!binding) return;
    scratchEuler.set(rx, ry, rz, "YXZ");
    binding.targetDeltaChar.setFromEuler(scratchEuler);
    binding.currentDeltaChar.copy(binding.targetDeltaChar);
    scratchQuatA
      .copy(binding.restWorldQuatInv)
      .multiply(binding.currentDeltaChar)
      .multiply(binding.restWorldQuat);
    binding.bone.quaternion.copy(binding.restLocalQuat).multiply(scratchQuatA);
  }

  /**
   * Orients a bound bone to a desired character-space delta relative to `this.root` world frame,
   * independent of any accumulated parent rotations (ideal for leveling feet on pegs or stabilizing hands).
   */
  private applyWorldSpaceCharOrientation(
    key: RigBoneKey,
    rootWorldQuat: THREE.Quaternion,
    rx: number,
    ry: number,
    rz: number
  ): void {
    const binding = this.bindings.get(key);
    if (!binding || !binding.bone.parent) return;
    binding.bone.parent.updateMatrixWorld(true);
    scratchEuler.set(rx, ry, rz, "YXZ");
    scratchQuatA.setFromEuler(scratchEuler);
    // desiredWorldQ = rootWorldQuat * charDelta * restWorldQuat
    const desiredWorldQ = scratchQuatB
      .copy(rootWorldQuat)
      .multiply(scratchQuatA)
      .multiply(binding.restWorldQuat);
    const parentWorldQ = binding.bone.parent.getWorldQuaternion(scratchQuatC);
    binding.bone.quaternion.copy(parentWorldQ).invert().multiply(desiredWorldQ);
    binding.bone.updateMatrixWorld(true);
  }

  private applyTranslationOffsetImmediate(ox: number, oy: number, oz: number): void {
    this.hipsTargetOffsetM.set(ox, oy, oz);
    this.hipsCurrentOffsetM.set(ox, oy, oz);
    if (!this.translationBone) return;
    scratchVecA
      .set(ox, oy, oz)
      .applyQuaternion(this.translationParentWorldQuatInv)
      .divide(this.translationParentWorldScale);
    this.translationBone.position.copy(this.translationRestLocalPos).add(scratchVecA);
  }

  /**
   * Orients an upper arm starting from its relaxed downward hanging posture.
   * pitchX < 0 swings forward (+Z), pitchX > 0 swings backward (-Z);
   * outwardZ > 0 raises the arm laterally away from the torso on either side.
   */
  private setArmPose(side: "L" | "R", pitchX: number, yawY: number, outwardZ: number): void {
    const key: RigBoneKey = side === "L" ? "upperArmL" : "upperArmR";
    const binding = this.bindings.get(key);
    if (!binding) return;
    const dropQuat = side === "L" ? this.armDropCharL : this.armDropCharR;
    const signedRoll = side === "L" ? outwardZ : -outwardZ;
    scratchEuler.set(pitchX, yawY, signedRoll, "YXZ");
    scratchQuatA.setFromEuler(scratchEuler);
    binding.targetDeltaChar.copy(scratchQuatA).multiply(dropQuat);
  }

  /**
   * Anatomical elbow flexion in rest frame (always bends forearm forward/inward, never backward).
   */
  private setElbowFlex(side: "L" | "R", bendRad: number): void {
    const key: RigBoneKey = side === "L" ? "lowerArmL" : "lowerArmR";
    const binding = this.bindings.get(key);
    if (!binding) return;
    const clampedBend = clamp(bendRad, 0, 2.35);
    const signedY = side === "L" ? -clampedBend : clampedBend;
    scratchEuler.set(0, signedY, 0, "YXZ");
    binding.targetDeltaChar.setFromEuler(scratchEuler);
  }

  /**
   * Anatomical knee flexion in character rest frame (always bends lower leg backward, never forward).
   */
  private setKneeFlex(side: "L" | "R", bendRad: number): void {
    const key: RigBoneKey = side === "L" ? "lowerLegL" : "lowerLegR";
    const clampedBend = clamp(bendRad, 0, 2.25);
    this.setEulerDelta(key, clampedBend, 0, 0);
  }

  private evaluateTargetPose(
    state: CharacterActionState,
    speedMs: number,
    crouching: boolean
  ): void {
    this.resetAllTargets();

    switch (state) {
      case "idle":
        this.composeIdlePose();
        break;
      case "walk":
      case "run":
        this.composeLocomotionPose(speedMs);
        break;
      case "jump":
        this.composeJumpPose();
        break;
      case "crouch":
        this.composeCrouchPose(crouching ? speedMs : 0);
        break;
      case "wave":
        this.composeWavePose();
        break;
      case "punch":
        this.composePunchPose();
        break;
      case "dodge":
        this.composeDodgePose();
        break;
      case "down":
        this.composeDownPose();
        break;
      case "ride_motorcycle":
        this.composeSeatedBasePose("ride_motorcycle", 0.24, 0, 0);
        break;
      case "seated_driver":
        this.composeSeatedBasePose("seated_driver", 0.08, 0, 0);
        break;
      case "sit_bench":
        this.composeSitBenchPose();
        break;
      case "phone_glance":
        this.composePhoneGlancePose(speedMs);
        break;
      case "converse":
        this.composeConversePose();
        break;
      case "carry_sketchbook":
        this.composeCarrySketchbookPose(speedMs);
        break;
    }

    // Keep upper-leg poses strictly uniform in upright character space on both man_* (UpperLeg under Hips)
    // and woman_* (UpperLeg under Root) rigs by compensating Hips rotation when legs are parented to Hips.
    if (this.legsAttachedToHips) {
      const hipsBinding = this.bindings.get("hips");
      if (hipsBinding) {
        scratchQuatHipsInv.copy(hipsBinding.targetDeltaChar).invert();
        const ulL = this.bindings.get("upperLegL");
        if (ulL) ulL.targetDeltaChar.premultiply(scratchQuatHipsInv);
        const ulR = this.bindings.get("upperLegR");
        if (ulR) ulR.targetDeltaChar.premultiply(scratchQuatHipsInv);
      }
    }
  }

  /**
   * Composes the calibrated seated base pose (hips at y = 0.06m above seatAnchor, straddled thighs,
   * forward-pitched torso, and level road-facing head) prior to world-space 2-bone arm & leg IK.
   */
  private composeSeatedBasePose(
    pose: RiderSeatPoseKind,
    torsoPitchRad: number,
    torsoYawRad: number,
    torsoRollRad: number
  ): void {
    const isMoto = pose === "ride_motorcycle";
    this.hipsTargetOffsetM.set(
      -this.restHipsPos.x,
      SEAT_HIPS_TARGET_Y_M - this.restHipsPos.y,
      -this.restHipsPos.z
    );

    this.setEulerDelta("hips", torsoPitchRad * 0.5, torsoYawRad * 0.25, torsoRollRad * 0.35);
    this.setEulerDelta("abdomen", torsoPitchRad * 0.22, torsoYawRad * 0.25, torsoRollRad * 0.25);
    this.setEulerDelta("torso", torsoPitchRad * 0.18, torsoYawRad * 0.25, torsoRollRad * 0.25);
    this.setEulerDelta("chest", torsoPitchRad * 0.1, torsoYawRad * 0.25, torsoRollRad * 0.15);

    const neckPitch = -clamp(torsoPitchRad * 0.44, -0.25, 0.48);
    const headPitch = -clamp(torsoPitchRad * 0.48, -0.25, 0.54);
    this.setEulerDelta("neck", neckPitch, -torsoYawRad * 0.35, -torsoRollRad * 0.25);
    this.setEulerDelta("head", headPitch, -torsoYawRad * 0.45, -torsoRollRad * 0.45);

    if (isMoto) {
      // Straddle fuel tank naturally: abducted outward (+Z on L, -Z on R), thighs flexed forward/down
      this.setEulerDelta("upperLegL", -0.82, 0.14, 0.2);
      this.setEulerDelta("upperLegR", -0.82, -0.14, -0.2);
      this.setKneeFlex("L", 1.24);
      this.setKneeFlex("R", 1.24);
      this.setEulerDelta("footL", 0.12, 0.05, 0);
      this.setEulerDelta("footR", 0.12, -0.05, 0);

      // Arms reaching forward toward handlebars with elbows bent cleanly downward/outward
      this.setArmPose("L", -1.05, -0.08, 0.18);
      this.setArmPose("R", -1.05, 0.08, 0.18);
      this.setElbowFlex("L", 0.45);
      this.setElbowFlex("R", 0.45);
    } else {
      // Enclosed vehicle driver seat: knees closer together, upright reach toward steering wheel
      this.setEulerDelta("upperLegL", -1.35, 0.05, 0.08);
      this.setEulerDelta("upperLegR", -1.35, -0.05, -0.08);
      this.setKneeFlex("L", 1.28);
      this.setKneeFlex("R", 1.28);
      this.setEulerDelta("footL", 0.08, 0, 0);
      this.setEulerDelta("footR", 0.08, 0, 0);

      this.setArmPose("L", -0.96, 0.1, 0.14);
      this.setArmPose("R", -0.96, -0.1, 0.14);
      this.setElbowFlex("L", 0.65);
      this.setElbowFlex("R", 0.65);
    }
  }

  /**
   * Executes the complete mounted rider pose pipeline:
   * 1. Calibrates pelvis to `y = 0.06 m` above `seatAnchor` across all character heights.
   * 2. Computes base dynamic torso pitch (braking/accel) and speed-weighted steer alignment.
   * 3. Adaptively increases torso tuck, upper-body turn, clavicle protraction, and bounded micro
   *    saddle weight-shift ONLY when handlebar grips exceed comfortable arm reach (`0.94 * armLen`).
   * 4. Counter-pitches neck & head so rider gaze stays level down the road ahead.
   * 5. Runs pure rotational world-space 2-bone analytical IK for both arms and both legs (zero stretch).
   * 6. Levels boots on footpegs and preserves first-person head culling state.
   */
  private applyMountedPoseWithIK(targets: MountedSeatTargets): void {
    targets.seatAnchor.updateWorldMatrix(true, false);
    targets.leftGripTarget.updateWorldMatrix(true, false);
    targets.rightGripTarget.updateWorldMatrix(true, false);
    targets.leftFootpegTarget.updateWorldMatrix(true, false);
    targets.rightFootpegTarget.updateWorldMatrix(true, false);
    this.root.updateMatrixWorld(true);

    targets.leftGripTarget.getWorldPosition(scratchLeftGripWorld);
    targets.rightGripTarget.getWorldPosition(scratchRightGripWorld);
    targets.leftFootpegTarget.getWorldPosition(scratchLeftFootWorld);
    targets.rightFootpegTarget.getWorldPosition(scratchRightFootWorld);

    scratchLeftGripLocal.copy(scratchLeftGripWorld);
    this.root.worldToLocal(scratchLeftGripLocal);
    scratchRightGripLocal.copy(scratchRightGripWorld);
    this.root.worldToLocal(scratchRightGripLocal);

    const isMoto = targets.pose === "ride_motorcycle";
    const defaultLean = isMoto ? 0.24 : 0.08;
    const requestedLean =
      targets.torsoForwardLeanRad !== undefined && Number.isFinite(targets.torsoForwardLeanRad)
        ? targets.torsoForwardLeanRad
        : defaultLean;

    const speedWeight = clamp(this.smoothedSpeedMs / 10, 0.15, 1.0);
    const steerClamped = clamp(targets.steerAngleRad, -0.85, 0.85);
    const leanClamped = clamp(targets.leanRad, -0.5, 0.5);

    let pitch = clamp(requestedLean + this.smoothedMountedDynPitch, 0.04, 1.15);
    let yaw = clamp(steerClamped * (isMoto ? 0.2 : 0.1) * speedWeight, -0.22, 0.22);
    let roll = isMoto ? clamp(-leanClamped * 0.18, -0.14, 0.14) : 0;
    let hipsShiftX = 0;
    let hipsShiftZ = 0;
    let clavLFrac = 0;
    let clavRFrac = 0;

    const baseHipsOffX = -this.restHipsPos.x;
    const baseHipsOffY = SEAT_HIPS_TARGET_Y_M - this.restHipsPos.y;
    const baseHipsOffZ = -this.restHipsPos.z;

    const shoulderLBone = this.bindings.get("shoulderL")?.bone ?? null;
    const shoulderRBone = this.bindings.get("shoulderR")?.bone ?? null;
    const upperArmLBone = this.bindings.get("upperArmL")?.bone ?? null;
    const upperArmRBone = this.bindings.get("upperArmR")?.bone ?? null;
    const lowerArmLBone = this.bindings.get("lowerArmL")?.bone ?? null;
    const lowerArmRBone = this.bindings.get("lowerArmR")?.bone ?? null;
    const handLBone = this.bindings.get("handL")?.bone ?? null;
    const handRBone = this.bindings.get("handR")?.bone ?? null;

    const comfortReachL = this.restArmLenL * 0.94;
    const comfortReachR = this.restArmLenR * 0.94;

    const applyUpperBody = (): void => {
      this.applyTranslationOffsetImmediate(
        baseHipsOffX + hipsShiftX,
        baseHipsOffY,
        baseHipsOffZ + hipsShiftZ
      );
      this.applyEulerDeltaImmediate("hips", pitch * 0.5, yaw * 0.25, roll * 0.35);
      this.applyEulerDeltaImmediate("abdomen", pitch * 0.22, yaw * 0.25, roll * 0.25);
      this.applyEulerDeltaImmediate("torso", pitch * 0.18, yaw * 0.25, roll * 0.25);
      this.applyEulerDeltaImmediate("chest", pitch * 0.1, yaw * 0.25, roll * 0.15);
      this.applyEulerDeltaImmediate("shoulderL", 0, 0, -0.06);
      this.applyEulerDeltaImmediate("shoulderR", 0, 0, 0.06);

      this.root.updateMatrixWorld(true);
      if (clavLFrac > 1e-4 && shoulderLBone && upperArmLBone) {
        aimClavicleToward(shoulderLBone, upperArmLBone, scratchLeftGripWorld, clavLFrac * 0.65);
      }
      if (clavRFrac > 1e-4 && shoulderRBone && upperArmRBone) {
        aimClavicleToward(shoulderRBone, upperArmRBone, scratchRightGripWorld, clavRFrac * 0.65);
      }
    };

    // Fast bounded iterative ergonomic reach solver (exits immediately on iter 0 when within comfort reach)
    if (upperArmLBone && upperArmRBone) {
      const spineLever = Math.max(0.32, this.restSpineLen * 0.9);
      for (let iter = 0; iter < 6; iter++) {
        applyUpperBody();
        upperArmLBone.getWorldPosition(scratchVecA);
        upperArmRBone.getWorldPosition(scratchVecB);

        const defL = scratchVecA.distanceTo(scratchLeftGripWorld) - comfortReachL;
        const defR = scratchVecB.distanceTo(scratchRightGripWorld) - comfortReachR;
        const maxDef = Math.max(defL, defR);
        if (maxDef <= 0) break;

        pitch = clamp(pitch + clamp(maxDef / spineLever, 0, 0.35), 0.04, 1.15);
        const asym = defR - defL;
        yaw = clamp(yaw + asym * 1.1, -0.35, 0.35);
        roll = clamp(roll + asym * 0.9, -0.25, 0.25);

        if (defL > 0) clavLFrac = Math.min(1, clavLFrac + defL * 5);
        if (defR > 0) clavRFrac = Math.min(1, clavRFrac + defR * 5);

        // Micro saddle weight-shift into tight turns ONLY if full tuck still needs a few cm
        if (pitch > 0.95 && maxDef > 0.01) {
          const farLocal = defR > defL ? scratchRightGripLocal : scratchLeftGripLocal;
          const dirX = Math.sign(farLocal.x) * Math.min(0.025, Math.abs(asym) * 0.25);
          hipsShiftZ = clamp(hipsShiftZ + Math.min(0.025, maxDef * 0.5), 0, 0.042);
          hipsShiftX = clamp(hipsShiftX + dirX, -0.025, 0.025);
          const shiftLen = Math.hypot(hipsShiftX, hipsShiftZ);
          if (shiftLen > MAX_SADDLE_WEIGHT_SHIFT_M) {
            const scale = MAX_SADDLE_WEIGHT_SHIFT_M / shiftLen;
            hipsShiftX *= scale;
            hipsShiftZ *= scale;
          }
        }
      }
    }

    // Apply final upper-body frame + counter-pitched road-level head & neck gaze (RI-07)
    applyUpperBody();

    const neckPitch = -clamp(pitch * 0.44, -0.25, 0.48);
    const headPitch = -clamp(pitch * 0.48, -0.25, 0.54);
    const lookYaw = clamp(steerClamped * 0.32 - yaw * 0.5, -0.42, 0.42);
    this.applyEulerDeltaImmediate("neck", neckPitch, lookYaw * 0.4, -roll * 0.25);
    this.applyEulerDeltaImmediate("head", headPitch, lookYaw * 0.6, -roll * 0.5);

    // Seed arms and legs in clean anatomical seated quadrants prior to analytical 2-bone IK
    this.setArmPose("L", -1.05, -0.06, 0.16);
    this.setArmPose("R", -1.05, 0.06, 0.16);
    this.setElbowFlex("L", 0.45);
    this.setElbowFlex("R", 0.45);
    this.applyBindingImmediate("upperArmL");
    this.applyBindingImmediate("upperArmR");
    this.applyBindingImmediate("lowerArmL");
    this.applyBindingImmediate("lowerArmR");
    this.applyEulerDeltaImmediate("handL", 0, 0, 0);
    this.applyEulerDeltaImmediate("handR", 0, 0, 0);

    if (isMoto) {
      this.setEulerDelta("upperLegL", -0.82, 0.14, 0.2);
      this.setEulerDelta("upperLegR", -0.82, -0.14, -0.2);
      this.setKneeFlex("L", 1.24);
      this.setKneeFlex("R", 1.24);
    } else {
      this.setEulerDelta("upperLegL", -1.35, 0.05, 0.08);
      this.setEulerDelta("upperLegR", -1.35, -0.05, -0.08);
      this.setKneeFlex("L", 1.28);
      this.setKneeFlex("R", 1.28);
    }
    if (this.legsAttachedToHips) {
      const hipsBinding = this.bindings.get("hips");
      if (hipsBinding) {
        scratchQuatHipsInv.copy(hipsBinding.currentDeltaChar).invert();
        const ulL = this.bindings.get("upperLegL");
        if (ulL) ulL.targetDeltaChar.premultiply(scratchQuatHipsInv);
        const ulR = this.bindings.get("upperLegR");
        if (ulR) ulR.targetDeltaChar.premultiply(scratchQuatHipsInv);
      }
    }
    this.applyBindingImmediate("upperLegL");
    this.applyBindingImmediate("upperLegR");
    this.applyBindingImmediate("lowerLegL");
    this.applyBindingImmediate("lowerLegR");
    this.applyEulerDeltaImmediate("footL", 0, 0, 0);
    this.applyEulerDeltaImmediate("footR", 0, 0, 0);

    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(scratchQuatRootWorld);

    // 1. Anatomically clamped 2-bone analytical arm IK targeting live left & right handlebar grips
    const elbowPoleLocalL = isMoto ? ELBOW_POLE_LOCAL_L : DRIVER_ELBOW_POLE_LOCAL_L;
    const elbowPoleLocalR = isMoto ? ELBOW_POLE_LOCAL_R : DRIVER_ELBOW_POLE_LOCAL_R;
    if (upperArmLBone && lowerArmLBone && handLBone) {
      const poleLWorld = scratchVecH.copy(elbowPoleLocalL).applyQuaternion(scratchQuatRootWorld);
      solveTwoBoneIK(
        upperArmLBone,
        lowerArmLBone,
        handLBone,
        scratchLeftGripWorld,
        poleLWorld,
        ARM_IK_MAX_REACH_RATIO
      );
    }
    if (upperArmRBone && lowerArmRBone && handRBone) {
      const poleRWorld = scratchVecH.copy(elbowPoleLocalR).applyQuaternion(scratchQuatRootWorld);
      solveTwoBoneIK(
        upperArmRBone,
        lowerArmRBone,
        handRBone,
        scratchRightGripWorld,
        poleRWorld,
        ARM_IK_MAX_REACH_RATIO
      );
    }

    // 2. Anatomically clamped 2-bone analytical leg IK targeting left & right footpegs / pedals
    const upperLegLBone = this.bindings.get("upperLegL")?.bone ?? null;
    const lowerLegLBone = this.bindings.get("lowerLegL")?.bone ?? null;
    const footLBone = this.bindings.get("footL")?.bone ?? null;
    const upperLegRBone = this.bindings.get("upperLegR")?.bone ?? null;
    const lowerLegRBone = this.bindings.get("lowerLegR")?.bone ?? null;
    const footRBone = this.bindings.get("footR")?.bone ?? null;

    const kneePoleLocalL = isMoto ? MOTO_KNEE_POLE_LOCAL_L : DRIVER_KNEE_POLE_LOCAL_L;
    const kneePoleLocalR = isMoto ? MOTO_KNEE_POLE_LOCAL_R : DRIVER_KNEE_POLE_LOCAL_R;
    if (upperLegLBone && lowerLegLBone && footLBone) {
      const poleLWorld = scratchVecH.copy(kneePoleLocalL).applyQuaternion(scratchQuatRootWorld);
      solveTwoBoneIK(
        upperLegLBone,
        lowerLegLBone,
        footLBone,
        scratchLeftFootWorld,
        poleLWorld,
        LEG_IK_MAX_REACH_RATIO
      );
      this.applyWorldSpaceCharOrientation("footL", scratchQuatRootWorld, 0.1, 0.06, 0);
    }
    if (upperLegRBone && lowerLegRBone && footRBone) {
      const poleRWorld = scratchVecH.copy(kneePoleLocalR).applyQuaternion(scratchQuatRootWorld);
      solveTwoBoneIK(
        upperLegRBone,
        lowerLegRBone,
        footRBone,
        scratchRightFootWorld,
        poleRWorld,
        LEG_IK_MAX_REACH_RATIO
      );
      this.applyWorldSpaceCharOrientation("footR", scratchQuatRootWorld, 0.1, -0.06, 0);
    }

    this.applyFirstPersonHeadVisibility();
    this.root.updateMatrixWorld(true);
  }

  private applyBindingImmediate(key: RigBoneKey): void {
    const binding = this.bindings.get(key);
    if (!binding) return;
    binding.currentDeltaChar.copy(binding.targetDeltaChar);
    scratchQuatA
      .copy(binding.restWorldQuatInv)
      .multiply(binding.currentDeltaChar)
      .multiply(binding.restWorldQuat);
    binding.bone.quaternion.copy(binding.restLocalQuat).multiply(scratchQuatA);
  }

  private composeIdlePose(): void {
    const t = this.idleTime;
    const breath = Math.sin(t * 1.9);
    const sway = Math.sin(t * 0.7);
    const headGlanceY = Math.sin(t * 0.55) * 0.13 + Math.sin(t * 0.23) * 0.06;
    const headGlanceX = Math.sin(t * 0.9) * 0.03;

    this.hipsTargetOffsetM.set(sway * 0.012, breath * 0.005, 0);
    this.setEulerDelta("hips", 0, sway * 0.02, sway * 0.015);
    this.setEulerDelta("abdomen", breath * 0.01, -sway * 0.015, -sway * 0.01);
    this.setEulerDelta("torso", breath * 0.014, 0, 0);
    this.setEulerDelta("chest", breath * 0.022, 0, 0);
    this.setEulerDelta("neck", -breath * 0.01, headGlanceY * 0.35, 0);
    this.setEulerDelta("head", headGlanceX, headGlanceY * 0.65, Math.sin(t * 0.42) * 0.025);

    this.setArmPose("L", breath * 0.02, 0, 0.02 + breath * 0.015);
    this.setArmPose("R", -breath * 0.02, 0, 0.02 + breath * 0.015);
    this.setElbowFlex("L", 0.15 + breath * 0.02);
    this.setElbowFlex("R", 0.15 + breath * 0.02);

    this.setEulerDelta("upperLegL", 0.02, 0.03, 0.02);
    this.setEulerDelta("upperLegR", -0.02, -0.03, -0.02);
    this.setKneeFlex("L", 0.04);
    this.setKneeFlex("R", 0.04);
  }

  private composeLocomotionPose(speedMs: number): void {
    const phase = this.gaitPhase;
    const s = Math.sin(phase);
    const runBlend = clamp((speedMs - 4.2) / 3.4, 0, 1);
    const moveAmp = clamp(speedMs / 3.8, 0.28, 1.0);

    // Inverted-pendulum hip bounce (peaks at mid-stance, dips at heel-strike) + subtle pelvis twist
    const bounceAmp = lerp(0.026 * moveAmp, 0.064, runBlend);
    const baseDrop = lerp(0.012 * moveAmp, 0.044, runBlend);
    this.hipsTargetOffsetM.set(
      s * lerp(0.014 * moveAmp, 0.022, runBlend),
      Math.cos(phase * 2) * bounceAmp - baseDrop,
      0
    );

    const hipsYaw = -s * lerp(0.075 * moveAmp, 0.14, runBlend);
    const hipsRoll = s * lerp(0.028 * moveAmp, 0.048, runBlend);
    this.setEulerDelta("hips", lerp(0.02, 0.06, runBlend), hipsYaw, hipsRoll);

    // Progressive forward torso lean while sprinting + counter-rotation against pelvis
    const forwardLean = lerp(0.045 * moveAmp, 0.26, runBlend);
    const counterYaw = s * lerp(0.1 * moveAmp, 0.19, runBlend);
    this.setEulerDelta("abdomen", forwardLean * 0.32, counterYaw * 0.35, -hipsRoll * 0.4);
    this.setEulerDelta("torso", forwardLean * 0.38, counterYaw * 0.4, -hipsRoll * 0.35);
    this.setEulerDelta("chest", forwardLean * 0.3, counterYaw * 0.25, 0);

    // Stabilize gaze horizontally even when leaning forward during sprint
    this.setEulerDelta("neck", -forwardLean * 0.42, -counterYaw * 0.35, 0);
    this.setEulerDelta("head", -forwardLean * 0.48, -counterYaw * 0.4, 0);

    // Opposing thigh swing (negative X rotates leg forward toward +Z)
    const thighAmp = lerp(0.52 * moveAmp, 0.92, runBlend);
    this.setEulerDelta("upperLegL", -s * thighAmp, 0, 0);
    this.setEulerDelta("upperLegR", s * thighAmp, 0, 0);

    // Realistic knee flexion ONLY during recovery/swing phase (always bends backward >= 0)
    const swingRecoveryL = Math.max(0, Math.cos(phase + 0.35));
    const swingRecoveryR = Math.max(0, -Math.cos(phase + 0.35));
    const kneePeak = lerp(0.84 * moveAmp, 1.48, runBlend);
    const stanceSoftL = 0.05 + Math.max(0, -s) * 0.08;
    const stanceSoftR = 0.05 + Math.max(0, s) * 0.08;
    this.setKneeFlex("L", stanceSoftL + swingRecoveryL * kneePeak);
    this.setKneeFlex("R", stanceSoftR + swingRecoveryR * kneePeak);

    // Ankle dorsiflexion on heel-strike & push-off plantarflexion
    const ankleAmp = lerp(0.18 * moveAmp, 0.28, runBlend);
    this.setEulerDelta("footL", -s * ankleAmp + swingRecoveryL * 0.14, 0, 0);
    this.setEulerDelta("footR", s * ankleAmp + swingRecoveryR * 0.14, 0, 0);

    // Opposing arm swing with natural elbow bend (deeper pump while sprinting)
    const armAmp = lerp(0.46 * moveAmp, 0.94, runBlend);
    const armOutward = lerp(0.05, 0.11, runBlend);
    const forwardBias = runBlend * 0.12;
    this.setArmPose("L", s * armAmp - forwardBias, 0, armOutward);
    this.setArmPose("R", -s * armAmp - forwardBias, 0, armOutward);

    const baseElbow = lerp(0.28 * moveAmp + 0.1, 1.24, runBlend);
    const elbowDyn = lerp(0.22 * moveAmp, 0.34, runBlend);
    this.setElbowFlex("L", baseElbow + Math.max(0, -s) * elbowDyn - Math.max(0, s) * 0.1);
    this.setElbowFlex("R", baseElbow + Math.max(0, s) * elbowDyn - Math.max(0, -s) * 0.1);
  }

  private composeJumpPose(): void {
    const hover = Math.sin(this.stateTime * 4.5) * 0.025;
    this.hipsTargetOffsetM.set(0, 0.04 + hover, 0);
    this.setEulerDelta("hips", 0.08, 0.04, 0);
    this.setEulerDelta("abdomen", 0.06, -0.02, 0);
    this.setEulerDelta("torso", 0.07, -0.02, 0);
    this.setEulerDelta("chest", 0.05, 0, 0);
    this.setEulerDelta("head", -0.12, 0, 0);

    // Dynamic asymmetric tucked legs
    this.setEulerDelta("upperLegL", -0.72, 0.05, 0.06);
    this.setKneeFlex("L", 1.22);
    this.setEulerDelta("footL", 0.26, 0, 0);

    this.setEulerDelta("upperLegR", -0.44, -0.05, -0.06);
    this.setKneeFlex("R", 0.92);
    this.setEulerDelta("footR", 0.2, 0, 0);

    // Raised balancing arms
    this.setEulerDelta("shoulderL", 0, 0, 0.12);
    this.setEulerDelta("shoulderR", 0, 0, -0.12);
    this.setArmPose("L", -0.58, 0.12, 0.56);
    this.setArmPose("R", -0.42, -0.12, 0.52);
    this.setElbowFlex("L", 0.84);
    this.setElbowFlex("R", 0.78);
  }

  private composeCrouchPose(speedMs: number): void {
    const moveFactor = clamp(speedMs / 2.2, 0, 1);
    const phase = this.gaitPhase;
    const s = Math.sin(phase) * moveFactor;

    // Lower hips (~26 cm) matched to bent knee geometry so feet stay cleanly grounded
    const stepBob =
      moveFactor > 0.05
        ? Math.cos(phase * 2) * 0.02 * moveFactor
        : Math.sin(this.idleTime * 2.1) * 0.008;
    this.hipsTargetOffsetM.set(0, -0.26 + stepBob, 0);
    this.setEulerDelta("hips", 0.12, -s * 0.08, s * 0.03);

    // Forward crouched spine lean with head leveled to look ahead
    this.setEulerDelta("abdomen", 0.16, s * 0.05, 0);
    this.setEulerDelta("torso", 0.18, s * 0.06, 0);
    this.setEulerDelta("chest", 0.14, 0, 0);
    this.setEulerDelta("neck", -0.2, 0, 0);
    this.setEulerDelta("head", -0.24, 0, 0);

    // Deep knee bend + optional stealth crouch-walk stride
    const swingL = Math.max(0, Math.cos(phase + 0.35)) * moveFactor;
    const swingR = Math.max(0, -Math.cos(phase + 0.35)) * moveFactor;
    this.setEulerDelta("upperLegL", -0.82 - s * 0.32, 0.06, 0.05);
    this.setEulerDelta("upperLegR", -0.82 + s * 0.32, -0.06, -0.05);
    this.setKneeFlex("L", 1.52 + swingL * 0.26);
    this.setKneeFlex("R", 1.52 + swingR * 0.26);
    this.setEulerDelta("footL", -0.7 - s * 0.12, 0, 0);
    this.setEulerDelta("footR", -0.7 + s * 0.12, 0, 0);

    // Tucked poised arms
    this.setArmPose("L", -0.34 + s * 0.28, 0.08, 0.14);
    this.setArmPose("R", -0.34 - s * 0.28, -0.08, 0.14);
    this.setElbowFlex("L", 0.78);
    this.setElbowFlex("R", 0.78);
  }

  private composeWavePose(): void {
    const t = this.stateTime;
    const waveOsc = Math.sin(t * 7.2);
    const breath = Math.sin(this.idleTime * 1.9);

    this.hipsTargetOffsetM.set(0.015, breath * 0.005, 0);
    this.setEulerDelta("hips", 0, 0.06, 0.02);
    this.setEulerDelta("abdomen", 0.01, -0.04, 0.025);
    this.setEulerDelta("torso", 0.02 + breath * 0.012, -0.06, 0.035);
    this.setEulerDelta("chest", breath * 0.018, -0.04, 0.03);
    this.setEulerDelta("head", Math.sin(t * 3.1) * 0.04, 0.05, -0.07);

    // Left arm stays relaxed at the side
    this.setArmPose("L", 0.04, 0, 0.03);
    this.setElbowFlex("L", 0.2);

    // Raise right shoulder & upper arm overhead/outward with external rotation (-X turns elbow hinge UP!)
    this.setEulerDelta("shoulderR", 0, 0, -0.22);
    const upperArmR = this.bindings.get("upperArmR");
    if (upperArmR) {
      scratchQuatA.setFromAxisAngle(scratchVecA.set(0, 1, 0), 0.24);
      scratchQuatB.setFromAxisAngle(scratchVecA.set(0, 0, 1), -0.58 + waveOsc * 0.1);
      scratchQuatA.multiply(scratchQuatB);
      scratchQuatB.setFromAxisAngle(scratchVecA.set(1, 0, 0), -1.48);
      upperArmR.targetDeltaChar.copy(scratchQuatA).multiply(scratchQuatB);
    }

    // Warm side-to-side overhead forearm wave
    this.setElbowFlex("R", 1.15 + waveOsc * 0.36);

    this.setKneeFlex("L", 0.04);
    this.setKneeFlex("R", 0.04);
  }

  private composePunchPose(): void {
    // 3-phase crisp non-lethal arcade sparring cross strike: windup -> snap extension -> recovery
    const progress = clamp(this.stateTime / 0.42, 0, 1);
    let extend = 0;
    let windup = 0;
    if (progress < 0.22) {
      windup = progress / 0.22;
    } else if (progress < 0.52) {
      const k = (progress - 0.22) / 0.3;
      extend = Math.sin(k * Math.PI * 0.5);
      windup = 1 - k;
    } else {
      const k = (progress - 0.52) / 0.48;
      extend = Math.cos(k * Math.PI * 0.5);
    }

    const twist = extend * 0.52 - windup * 0.28;
    const lunge = extend * 0.16;

    this.hipsTargetOffsetM.set(0, -0.05 - extend * 0.03, extend * 0.08);
    this.setEulerDelta("hips", 0.06, twist * 0.45, 0);
    this.setEulerDelta("abdomen", lunge * 0.4, twist * 0.3, 0);
    this.setEulerDelta("torso", lunge * 0.45, twist * 0.45, -extend * 0.06);
    this.setEulerDelta("chest", lunge * 0.3, twist * 0.35, 0);
    this.setEulerDelta("head", -lunge * 0.7, -twist * 0.75, 0);

    // Wide athletic sparring stance
    this.setEulerDelta("upperLegL", -0.3 - extend * 0.14, 0.12, 0.08);
    this.setKneeFlex("L", 0.4 + extend * 0.18);
    this.setEulerDelta("upperLegR", 0.24 + extend * 0.1, -0.12, -0.08);
    this.setKneeFlex("R", 0.32);

    // Left arm held tight in protective guard near chin
    this.setArmPose("L", -0.88 + extend * 0.16, 0.28, 0.22);
    this.setElbowFlex("L", 1.72);

    // Right arm drives straight forward on extension, retracts into guard on windup/recovery
    const rightPitch = lerp(-0.68 + windup * 0.38, -1.52, extend);
    const rightYaw = lerp(-0.18, 0.16, extend);
    const rightOutward = lerp(0.24, 0.1, extend);
    const rightElbow = lerp(1.55, 0.1, extend);
    this.setEulerDelta("shoulderR", 0, extend * 0.22 - windup * 0.12, 0);
    this.setArmPose("R", rightPitch, rightYaw, rightOutward);
    this.setElbowFlex("R", rightElbow);
  }

  private composeDodgePose(): void {
    const progress = clamp(this.stateTime / 0.45, 0, 1);
    const env = Math.sin(progress * Math.PI);
    const dir = this.dodgeDirection;

    // Lateral bob-and-weave slip with knees matched to hip drop so feet stay grounded
    this.hipsTargetOffsetM.set(dir * 0.22 * env, -0.16 * env - 0.03, -0.04 * env);
    this.setEulerDelta("hips", 0.1 * env, -dir * 0.18 * env, -dir * 0.1 * env);
    this.setEulerDelta("abdomen", 0.12 * env, dir * 0.1 * env, -dir * 0.14 * env);
    this.setEulerDelta("torso", 0.14 * env, dir * 0.12 * env, -dir * 0.16 * env);
    this.setEulerDelta("chest", 0.1 * env, 0, -dir * 0.1 * env);
    this.setEulerDelta("head", -0.18 * env, -dir * 0.12 * env, dir * 0.18 * env);

    this.setEulerDelta("upperLegL", -0.62 * env - 0.14, 0.08, 0.12 * env);
    this.setKneeFlex("L", 1.18 * env + 0.24);
    this.setEulerDelta("footL", -0.52 * env, 0, 0);

    this.setEulerDelta("upperLegR", -0.62 * env - 0.14, -0.08, -0.12 * env);
    this.setKneeFlex("R", 1.18 * env + 0.24);
    this.setEulerDelta("footR", -0.52 * env, 0, 0);

    // Compact defensive guard during slip
    this.setArmPose("L", -0.82 * env - 0.35, 0.25, 0.2);
    this.setArmPose("R", -0.82 * env - 0.35, -0.25, 0.2);
    this.setElbowFlex("L", 1.55);
    this.setElbowFlex("R", 1.55);
  }

  private composeDownPose(): void {
    // Non-lethal seated / reclined recovery pose for fictional Action Arena sparring
    const breath = Math.sin(this.idleTime * 2.4) * 0.03;
    const seatedDropY = -(this.restHipsHeightM - 0.16);
    this.hipsTargetOffsetM.set(0, seatedDropY, -0.1);
    this.setEulerDelta("hips", -0.96, 0.08, 0.04);
    this.setEulerDelta("abdomen", 0.24, -0.04, 0);
    this.setEulerDelta("torso", 0.28 + breath, -0.04, 0);
    this.setEulerDelta("chest", 0.22 + breath, 0, 0);
    this.setEulerDelta("neck", 0.16, 0, 0);
    this.setEulerDelta("head", 0.22, Math.sin(this.idleTime * 0.9) * 0.08, -0.06);

    // Seated legs with knees propped slightly up so heels rest cleanly on the ground (y >= 0.02 m)
    this.setEulerDelta("upperLegL", -1.96, 0.18, 0.16);
    this.setKneeFlex("L", 0.96);
    this.setEulerDelta("footL", 0.22, 0, 0);

    this.setEulerDelta("upperLegR", -1.82, -0.16, -0.16);
    this.setKneeFlex("R", 0.68);
    this.setEulerDelta("footR", 0.18, 0, 0);

    // Arms propping back / resting naturally
    this.setArmPose("L", 0.56, -0.15, 0.42);
    this.setArmPose("R", 0.48, 0.15, 0.38);
    this.setElbowFlex("L", 0.52);
    this.setElbowFlex("R", 0.68);
  }

  private composeSitBenchPose(): void {
    const t = this.idleTime;
    const breath = Math.sin(t * 1.7);
    const sway = Math.sin(t * 0.55);
    const glanceY = Math.sin(t * 0.45) * 0.2;

    // Lower pelvis to natural courtyard bench height (~0.48 m) with grounded feet
    const benchDropY = -(this.restHipsHeightM - 0.48);
    this.hipsTargetOffsetM.set(sway * 0.014, benchDropY + breath * 0.004, -0.05);
    this.setEulerDelta("hips", -0.04, sway * 0.03, sway * 0.015);
    this.setEulerDelta("abdomen", 0.05 + breath * 0.01, -sway * 0.02, -sway * 0.01);
    this.setEulerDelta("torso", 0.06 + breath * 0.014, 0, 0);
    this.setEulerDelta("chest", 0.03 + breath * 0.018, 0, 0);
    this.setEulerDelta("neck", -0.04, glanceY * 0.45, 0);
    this.setEulerDelta("head", -0.04 + Math.sin(t * 0.8) * 0.025, glanceY * 0.55, Math.sin(t * 0.35) * 0.03);

    // Bent seated knees (~85 deg thigh forward, ~85 deg shin back -> feet flat on pavement)
    this.setEulerDelta("upperLegL", -1.46, 0.09, 0.06);
    this.setEulerDelta("upperLegR", -1.46, -0.09, -0.06);
    this.setKneeFlex("L", 1.48);
    this.setKneeFlex("R", 1.48);
    this.setEulerDelta("footL", 0.02, 0.04, 0);
    this.setEulerDelta("footR", 0.02, -0.04, 0);

    // Relaxed forearms resting naturally above lap/thighs
    this.setArmPose("L", -0.46 + breath * 0.015, 0.14, 0.08);
    this.setArmPose("R", -0.44 - breath * 0.015, -0.14, 0.08);
    this.setElbowFlex("L", 0.92 + breath * 0.02);
    this.setElbowFlex("R", 0.88 - breath * 0.02);
  }

  private composePhoneGlancePose(speedMs: number): void {
    const t = this.idleTime;
    if (speedMs > 0.22) {
      this.composeLocomotionPose(Math.min(speedMs, 3.2));
    } else {
      this.composeIdlePose();
    }

    // Gentle downward gaze toward phone held in right hand
    this.setEulerDelta("neck", 0.2 + Math.sin(t * 1.1) * 0.02, -0.08, -0.03);
    this.setEulerDelta(
      "head",
      0.3 + Math.sin(t * 0.9) * 0.03,
      -0.14 + Math.sin(t * 0.6) * 0.04,
      -0.05
    );

    // Right forearm raised casually toward chest/eye sightline
    this.setEulerDelta("shoulderR", 0, 0.05, 0.03);
    this.setArmPose("R", -0.64 + Math.sin(t * 1.3) * 0.02, -0.22, 0.1);
    this.setElbowFlex("R", 1.72 + Math.sin(t * 1.6) * 0.03);
    this.setEulerDelta("handR", -0.18, 0.14, 0.08);
  }

  private composeConversePose(): void {
    const t = this.idleTime;
    const weight = Math.sin(t * 0.65);
    const gestureR = Math.max(0, Math.sin(t * 2.1));
    const gestureL = Math.max(0, Math.sin(t * 1.45 + 0.9));
    const nod = Math.sin(t * 2.4) * 0.05;

    this.hipsTargetOffsetM.set(weight * 0.02, Math.sin(t * 1.8) * 0.005, 0);
    this.setEulerDelta("hips", 0.01, 0.12 + weight * 0.04, weight * 0.02);
    this.setEulerDelta("abdomen", 0.02, -0.04 + weight * 0.02, -weight * 0.015);
    this.setEulerDelta("torso", 0.025, -0.05 + gestureR * 0.03, 0);
    this.setEulerDelta("chest", 0.02, -0.03 + gestureR * 0.025, 0);
    this.setEulerDelta("neck", nod * 0.4, 0.04 + Math.sin(t * 0.7) * 0.06, 0);
    this.setEulerDelta(
      "head",
      nod * 0.7 - 0.02,
      0.06 + Math.sin(t * 0.7) * 0.08,
      Math.sin(t * 0.55) * 0.04
    );

    // Relaxed standing conversational stance
    this.setEulerDelta("upperLegL", -0.04, 0.06, 0.03);
    this.setEulerDelta("upperLegR", 0.05, -0.08, -0.03);
    this.setKneeFlex("L", 0.07);
    this.setKneeFlex("R", 0.05);

    // Expressive alternating conversational hand gestures at chest/waist level
    this.setArmPose("L", -0.34 - gestureL * 0.22, 0.14, 0.14 + gestureL * 0.06);
    this.setElbowFlex("L", 0.95 + gestureL * 0.32);
    this.setArmPose("R", -0.42 - gestureR * 0.26, -0.16, 0.16 + gestureR * 0.07);
    this.setElbowFlex("R", 1.12 + gestureR * 0.34);
  }

  private composeCarrySketchbookPose(speedMs: number): void {
    const t = this.idleTime;
    if (speedMs > 0.22) {
      this.composeLocomotionPose(Math.min(speedMs, 3.8));
    } else {
      this.composeIdlePose();
    }

    // Left forearm tucked snugly cradling architecture sketchbook folio at hip/rib height
    this.setEulerDelta("shoulderL", 0, -0.04, -0.04);
    this.setArmPose("L", -0.24 + Math.sin(t * 1.5) * 0.015, 0.14, 0.08);
    this.setElbowFlex("L", 1.38 + Math.sin(t * 1.5) * 0.02);
    this.setEulerDelta("handL", 0.08, -0.12, -0.06);
  }

  private applyBlendedPose(alpha: number): void {
    const t = clamp(alpha, 0, 1);

    for (const binding of this.bindings.values()) {
      if (t >= 0.999) {
        binding.currentDeltaChar.copy(binding.targetDeltaChar);
      } else {
        binding.currentDeltaChar.slerp(binding.targetDeltaChar, t);
      }

      // Convert character-space delta rotation cleanly into bone-local quaternion:
      // Q_local = restLocalQuat * (restWorldQuatInv * currentDeltaChar * restWorldQuat)
      scratchQuatA
        .copy(binding.restWorldQuatInv)
        .multiply(binding.currentDeltaChar)
        .multiply(binding.restWorldQuat);
      binding.bone.quaternion.copy(binding.restLocalQuat).multiply(scratchQuatA);
    }

    if (this.translationBone) {
      if (t >= 0.999) {
        this.hipsCurrentOffsetM.copy(this.hipsTargetOffsetM);
      } else {
        this.hipsCurrentOffsetM.lerp(this.hipsTargetOffsetM, t);
      }

      scratchVecA
        .copy(this.hipsCurrentOffsetM)
        .applyQuaternion(this.translationParentWorldQuatInv)
        .divide(this.translationParentWorldScale);
      this.translationBone.position.copy(this.translationRestLocalPos).add(scratchVecA);
    }
  }
}
