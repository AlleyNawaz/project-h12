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
  | "ride_bicycle"
  | "sit_shuttle"
  | "sit_bench"
  | "phone_glance"
  | "converse"
  | "carry_sketchbook";

export type CharacterMountedPoseKind = RiderSeatPoseKind | "ride_bicycle" | "sit_shuttle";
export type CharacterCameraViewKind = RiderCameraViewKind | "shuttle_passenger";

export interface CharacterMountedSeatTargets
  extends Omit<MountedSeatTargets, "pose" | "cameraView"> {
  readonly pose: CharacterMountedPoseKind;
  readonly cameraView: CharacterCameraViewKind;
  readonly wheelSpeedMs?: number;
}

export type CampusRoleStyle =
  | "student"
  | "lecturer"
  | "professor"
  | "nurse"
  | "coach"
  | "shuttle_driver"
  | "cafeteria_staff"
  | "admin_staff";

export interface BodyProportions {
  readonly heightScale: number;
  readonly shoulderScale: number;
}

export const BODY_HEIGHT_SCALE_MIN = 0.93;
export const BODY_HEIGHT_SCALE_MAX = 1.08;
export const BODY_SHOULDER_SCALE_MIN = 0.94;
export const BODY_SHOULDER_SCALE_MAX = 1.08;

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

export type RigLoadState = "unloaded" | "loading" | "ready" | "failed";

export type RigLoadErrorKind =
  | "network"
  | "http_status"
  | "html_fallback"
  | "invalid_glb_header"
  | "decode"
  | "invalid_rig"
  | "disposed"
  | "unknown";

export interface RigLoadTelemetry {
  readonly state: RigLoadState;
  readonly modelUrl: string;
  readonly mountedModelUrl: string | null;
  readonly generation: number;
  readonly attempts: number;
  readonly startedAtMs: number | null;
  readonly finishedAtMs: number | null;
  readonly errorKind: RigLoadErrorKind | null;
  readonly errorMessage: string | null;
}

export interface RigRenderabilityReport {
  readonly rigReady: boolean;
  readonly loadState: RigLoadState;
  readonly modelUrl: string;
  readonly meshCount: number;
  readonly skinnedMeshCount: number;
  readonly visibleMeshCount: number;
  readonly visibleSkinnedMeshCount: number;
  readonly boneCount: number;
  readonly visibleAncestry: boolean;
  readonly hasFiniteWorldBounds: boolean;
  readonly nonZeroScale: boolean;
  readonly worldBoundsMin: [number, number, number] | null;
  readonly worldBoundsMax: [number, number, number] | null;
  readonly failureReason: string | null;
}

export interface CharacterGazeOffset {
  readonly yawRad?: number;
  readonly pitchRad?: number;
}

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

interface LoadedTemplateEntry {
  readonly scene: THREE.Group;
  readonly attempts: number;
}

interface TemplateCacheSlot {
  readonly url: string;
  readonly promise: Promise<LoadedTemplateEntry>;
  readonly abortController: AbortController;
  settled: boolean;
  refCount: number;
}

class RigLoadError extends Error {
  public readonly kind: RigLoadErrorKind;
  public readonly attempts: number;
  public readonly statusCode?: number;

  public constructor(
    kind: RigLoadErrorKind,
    message: string,
    attempts = 1,
    statusCode?: number
  ) {
    super(message);
    this.name = "RigLoadError";
    this.kind = kind;
    this.attempts = attempts;
    this.statusCode = statusCode;
  }
}

const GLB_MAGIC_0 = 0x67; // 'g'
const GLB_MAGIC_1 = 0x6c; // 'l'
const GLB_MAGIC_2 = 0x54; // 'T'
const GLB_MAGIC_3 = 0x46; // 'F'
const GLB_MIN_BYTE_LENGTH = 20;
const MAX_TRANSIENT_FETCH_RETRIES = 2;
const FETCH_RETRY_BASE_DELAY_MS = 25;
const DEFAULT_FETCH_TIMEOUT_MS = 10_000;
const BOUNDS_REFRESH_INTERVAL_S = 3.5;
const STATIONARY_SPEED_THRESHOLD_MS = 0.14;
const GOLDEN_ANGLE_RAD = 2.399963229728653;
const TAU = Math.PI * 2;

const sharedLoader = new GLTFLoader();
const templateCache = new Map<string, TemplateCacheSlot>();
let customTemplateLoader: CharacterTemplateLoader | null = null;
let characterFetchTimeoutMs = DEFAULT_FETCH_TIMEOUT_MS;
let nextCharacterInstanceSeq = 0;

function delayMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function hashStringDeterministic(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function looksLikeHtmlPayload(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 160);
  let start = 0;
  if (sampleLen >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  let text = "";
  for (let i = start; i < sampleLen; i++) {
    text += String.fromCharCode(bytes[i]!);
  }
  const trimmed = text.trimStart().toLowerCase();
  return (
    trimmed.startsWith("<!doctype html") ||
    trimmed.startsWith("<!doctype") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<head") ||
    trimmed.startsWith("<body") ||
    trimmed.startsWith("<!--") ||
    trimmed.startsWith("<script") ||
    trimmed.startsWith("<title")
  );
}

function assertValidGlbBuffer(arrayBuffer: ArrayBuffer, modelUrl = "<buffer>", attempts = 1): void {
  const bytes = new Uint8Array(arrayBuffer);
  if (looksLikeHtmlPayload(bytes)) {
    throw new RigLoadError(
      "html_fallback",
      `HTML payload returned instead of binary GLB for "${modelUrl}"`,
      attempts
    );
  }
  if (bytes.byteLength < GLB_MIN_BYTE_LENGTH) {
    throw new RigLoadError(
      "invalid_glb_header",
      `GLB buffer for "${modelUrl}" is too short (${bytes.byteLength} bytes; expected >= ${GLB_MIN_BYTE_LENGTH})`,
      attempts
    );
  }
  if (
    bytes[0] !== GLB_MAGIC_0 ||
    bytes[1] !== GLB_MAGIC_1 ||
    bytes[2] !== GLB_MAGIC_2 ||
    bytes[3] !== GLB_MAGIC_3
  ) {
    throw new RigLoadError(
      "invalid_glb_header",
      `Invalid GLB magic header for "${modelUrl}" (expected "glTF", got 0x${bytes[0]!.toString(16).padStart(2, "0")}${bytes[1]!.toString(16).padStart(2, "0")}${bytes[2]!.toString(16).padStart(2, "0")}${bytes[3]!.toString(16).padStart(2, "0")})`,
      attempts
    );
  }
}

function classifyLoadError(error: unknown): {
  kind: RigLoadErrorKind;
  message: string;
  attempts: number;
} {
  if (error instanceof RigLoadError) {
    return {
      kind: error.kind,
      message: error.message,
      attempts: error.attempts,
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  const lower = message.toLowerCase();
  let kind: RigLoadErrorKind = "unknown";
  if (lower.includes("html") || lower.includes("<!doctype")) {
    kind = "html_fallback";
  } else if (lower.includes("glb") && (lower.includes("header") || lower.includes("magic") || lower.includes("short"))) {
    kind = "invalid_glb_header";
  } else if (lower.includes("invalid rig") || lower.includes("skinweight") || lower.includes("bounding box")) {
    kind = "invalid_rig";
  } else if (lower.includes("http ") || lower.includes("status 4") || lower.includes("status 5")) {
    kind = "http_status";
  } else if (
    lower.includes("network") ||
    lower.includes("failed to fetch") ||
    lower.includes("econn") ||
    lower.includes("etimedout") ||
    lower.includes("enotfound")
  ) {
    kind = "network";
  } else if (lower.includes("decode") || lower.includes("parse") || lower.includes("gltf") || lower.includes("json")) {
    kind = "decode";
  }
  return { kind, message, attempts: 1 };
}

/**
 * Installs a custom async GLB template loader (primarily for Node/Vitest real-GLB testing).
 * Passing `null` restores the default Three.js `GLTFLoader`.
 */
export function setCharacterTemplateLoader(loader: CharacterTemplateLoader | null): void {
  customTemplateLoader = loader;
  clearCharacterTemplateCache();
}

export function setCharacterFetchTimeoutForTests(timeoutMs: number | null): void {
  characterFetchTimeoutMs =
    timeoutMs !== null && Number.isFinite(timeoutMs) && timeoutMs > 0
      ? timeoutMs
      : DEFAULT_FETCH_TIMEOUT_MS;
}

export function evictCharacterTemplateCache(modelUrl: string): void {
  const existing = templateCache.get(modelUrl);
  if (!existing) return;
  if (!existing.settled) {
    existing.abortController.abort();
  }
  templateCache.delete(modelUrl);
}

export function clearCharacterTemplateCache(): void {
  for (const slot of templateCache.values()) {
    if (!slot.settled) {
      slot.abortController.abort();
    }
  }
  templateCache.clear();
}

/**
 * Parses an in-memory `.glb` ArrayBuffer using the engine's shared `GLTFLoader` instance.
 */
export function parseCharacterGlbBuffer(arrayBuffer: ArrayBuffer): Promise<THREE.Group> {
  try {
    assertValidGlbBuffer(arrayBuffer);
  } catch (err) {
    return Promise.reject(err);
  }
  return new Promise<THREE.Group>((resolve, reject) => {
    sharedLoader.parse(
      arrayBuffer,
      "",
      (gltf) => resolve(gltf.scene),
      (err) =>
        reject(
          new RigLoadError(
            "decode",
            `GLB decode error: ${err instanceof Error ? err.message : String(err)}`
          )
        )
    );
  });
}

// Desired relaxed downward arm directions in character rest space (+X left, +Y up, +Z forward)
const RELAXED_ARM_DIR_L = new THREE.Vector3(0.12, -0.99, 0.04).normalize();
const RELAXED_ARM_DIR_R = new THREE.Vector3(-0.12, -0.99, 0.04).normalize();
const IDENTITY_QUAT = new THREE.Quaternion();

// Calibrated pelvis elevation above seatAnchor saddle leather surface so pelvis/thigh underside rests cleanly on saddle
const SEAT_HIPS_TARGET_Y_M = 0.06;
const SKINNED_BOUNDS_MARGIN_M = 0.28;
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
const BICYCLE_ELBOW_POLE_LOCAL_L = new THREE.Vector3(0.48, -0.76, -0.44).normalize();
const BICYCLE_ELBOW_POLE_LOCAL_R = new THREE.Vector3(-0.48, -0.76, -0.44).normalize();
const PASSENGER_ELBOW_POLE_LOCAL_L = new THREE.Vector3(0.32, -0.84, -0.44).normalize();
const PASSENGER_ELBOW_POLE_LOCAL_R = new THREE.Vector3(-0.32, -0.84, -0.44).normalize();
const MOTO_KNEE_POLE_LOCAL_L = new THREE.Vector3(0.36, 0.26, 0.9).normalize();
const MOTO_KNEE_POLE_LOCAL_R = new THREE.Vector3(-0.36, 0.26, 0.9).normalize();
const DRIVER_KNEE_POLE_LOCAL_L = new THREE.Vector3(0.18, 0.35, 0.92).normalize();
const DRIVER_KNEE_POLE_LOCAL_R = new THREE.Vector3(-0.18, 0.35, 0.92).normalize();
const BICYCLE_KNEE_POLE_LOCAL_L = new THREE.Vector3(0.14, 0.32, 0.94).normalize();
const BICYCLE_KNEE_POLE_LOCAL_R = new THREE.Vector3(-0.14, 0.32, 0.94).normalize();
const BICYCLE_CRANK_RADIUS_M = 0.11;

const ANATOMICAL_NON_GARMENT_REGEX =
  /(?:skin|hair|eyebrow|moustache|mustache|beard|(?<![a-z])(?:eye|eyes)(?![a-z])|earring|gold|metal|buckle)/i;
const HEAD_CAP_MATERIAL_REGEX = /(?:worker_yellow|cap|hat|visor|helmet)/i;
const GARMENT_ACCENT_MATERIAL_REGEX = /(?:tie|vest|worker_vest|backpack|trim|stripe|apron)/i;

interface CampusRolePalette {
  readonly top: string;
  readonly shirt: string;
  readonly bottom: string;
  readonly accent: string;
  readonly footwear: string;
  readonly blend: number;
}

const CAMPUS_ROLE_PALETTES: Record<CampusRoleStyle, CampusRolePalette> = {
  student: {
    top: "#465a70",
    shirt: "#dde1e4",
    bottom: "#3b434e",
    accent: "#b8894a",
    footwear: "#36383c",
    blend: 0.45,
  },
  lecturer: {
    top: "#2d3c52",
    shirt: "#e7e4dc",
    bottom: "#3a3f47",
    accent: "#4f6680",
    footwear: "#3f3128",
    blend: 0.88,
  },
  professor: {
    top: "#3e4146",
    shirt: "#e9e3d5",
    bottom: "#343538",
    accent: "#6d3b47",
    footwear: "#3a2d24",
    blend: 0.88,
  },
  nurse: {
    top: "#e8efee",
    shirt: "#eef4f3",
    bottom: "#2f6f73",
    accent: "#3b868a",
    footwear: "#cfd6d8",
    blend: 0.92,
  },
  coach: {
    top: "#2f455c",
    shirt: "#cfd5db",
    bottom: "#2b313a",
    accent: "#c46b3b",
    footwear: "#353b42",
    blend: 0.88,
  },
  shuttle_driver: {
    top: "#c7d2d9",
    shirt: "#d9e1e6",
    bottom: "#32383e",
    accent: "#267355",
    footwear: "#26292d",
    blend: 0.9,
  },
  cafeteria_staff: {
    top: "#e5e0d5",
    shirt: "#ece8df",
    bottom: "#35393e",
    accent: "#4d5c4e",
    footwear: "#292c30",
    blend: 0.9,
  },
  admin_staff: {
    top: "#374752",
    shirt: "#dde4ea",
    bottom: "#3b3f45",
    accent: "#526475",
    footwear: "#2f2c2a",
    blend: 0.88,
  },
};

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

function isMountedState(state: CharacterActionState): state is CharacterMountedPoseKind {
  return (
    state === "ride_motorcycle" ||
    state === "seated_driver" ||
    state === "ride_bicycle" ||
    state === "sit_shuttle"
  );
}

function hasNonZeroWorldScale(obj: THREE.Object3D): boolean {
  const te = obj.matrixWorld.elements;
  const sx = Math.hypot(te[0]!, te[1]!, te[2]!);
  const sy = Math.hypot(te[4]!, te[5]!, te[6]!);
  const sz = Math.hypot(te[8]!, te[9]!, te[10]!);
  return (
    Number.isFinite(sx) &&
    Number.isFinite(sy) &&
    Number.isFinite(sz) &&
    sx > 1e-5 &&
    sy > 1e-5 &&
    sz > 1e-5
  );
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
      const maxBoneIdx = Math.max(0, bones.length - 1);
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
        const invalidWeight =
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          !Number.isFinite(z) ||
          !Number.isFinite(w) ||
          x < 0 ||
          y < 0 ||
          z < 0 ||
          w < 0 ||
          !Number.isFinite(sum) ||
          sum < 1e-4;
        if (invalidWeight) {
          siAttr.setXYZW(i, hipsIdx, 0, 0, 0);
          swAttr.setXYZW(i, 1, 0, 0, 0);
          repaired = true;
        } else if (bones.length > 0) {
          const ix = siAttr.getX(i);
          const iy = siAttr.getY(i);
          const iz = siAttr.getZ(i);
          const iw = siAttr.getW(i);
          if (
            !Number.isFinite(ix) ||
            ix < 0 ||
            ix > maxBoneIdx ||
            !Number.isFinite(iy) ||
            iy < 0 ||
            iy > maxBoneIdx ||
            !Number.isFinite(iz) ||
            iz < 0 ||
            iz > maxBoneIdx ||
            !Number.isFinite(iw) ||
            iw < 0 ||
            iw > maxBoneIdx
          ) {
            siAttr.setXYZW(
              i,
              Number.isFinite(ix) ? clamp(Math.round(ix), 0, maxBoneIdx) : hipsIdx,
              Number.isFinite(iy) ? clamp(Math.round(iy), 0, maxBoneIdx) : 0,
              Number.isFinite(iz) ? clamp(Math.round(iz), 0, maxBoneIdx) : 0,
              Number.isFinite(iw) ? clamp(Math.round(iw), 0, maxBoneIdx) : 0
            );
            repaired = true;
          }
        }
      }

      if (repaired) {
        siAttr.needsUpdate = true;
        swAttr.needsUpdate = true;
      }
    }

    if (!obj.geometry.getAttribute("normal")) {
      obj.geometry.computeVertexNormals();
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

function isBoundSkinnedMeshWithValidSkeleton(mesh: THREE.SkinnedMesh): boolean {
  const posAttr = mesh.geometry?.getAttribute("position");
  const swAttr = mesh.geometry?.getAttribute("skinWeight");
  const siAttr = mesh.geometry?.getAttribute("skinIndex");
  if (!posAttr || posAttr.count === 0) return false;
  if (!swAttr || !siAttr || swAttr.count !== posAttr.count || siAttr.count !== posAttr.count) {
    return false;
  }
  const skeleton = mesh.skeleton;
  if (!skeleton || !Array.isArray(skeleton.bones) || skeleton.bones.length < 4) {
    return false;
  }
  if (!Array.isArray(skeleton.boneInverses) || skeleton.boneInverses.length !== skeleton.bones.length) {
    return false;
  }
  for (let i = 0; i < skeleton.bones.length; i += 1) {
    if (!(skeleton.bones[i] instanceof THREE.Bone)) {
      return false;
    }
  }
  if (!mesh.bindMatrix || !mesh.bindMatrixInverse) return false;
  const bm = mesh.bindMatrix.elements;
  const bmi = mesh.bindMatrixInverse.elements;
  for (let i = 0; i < 16; i += 1) {
    if (!Number.isFinite(bm[i]) || !Number.isFinite(bmi[i])) return false;
  }
  return true;
}

/**
 * Validates a decoded character template before caching/mounting (`GPU-01`):
 * requires >= 1 bound SkinnedMesh with valid skeleton/bone bindings, finite non-empty
 * bounding box (`height > 0.1`), and valid repaired skinWeights on every SkinnedMesh.
 */
function validateCharacterTemplate(template: THREE.Group, modelUrl: string, attempts: number): void {
  let meshCount = 0;
  let skinnedMeshCount = 0;
  let invalidSkinWeightCount = 0;
  let missingSkinAttrCount = 0;
  let invalidSkeletonCount = 0;
  const boundBoneSet = new Set<THREE.Bone>();

  template.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
    }
    if (obj instanceof THREE.SkinnedMesh) {
      skinnedMeshCount += 1;
      const skeleton = obj.skeleton;
      const skeletonBones = skeleton?.bones ?? [];
      const hasValidInverses =
        Boolean(skeleton) &&
        Array.isArray(skeleton.boneInverses) &&
        skeleton.boneInverses.length === skeletonBones.length;
      const allRealBones =
        skeletonBones.length >= 4 &&
        skeletonBones.every((b) => b instanceof THREE.Bone);
      if (!allRealBones || !hasValidInverses) {
        invalidSkeletonCount += 1;
      } else {
        for (const b of skeletonBones) {
          boundBoneSet.add(b);
        }
      }
      const posAttr = obj.geometry.getAttribute("position");
      const swAttr = obj.geometry.getAttribute("skinWeight");
      const siAttr = obj.geometry.getAttribute("skinIndex");
      if (
        !posAttr ||
        !swAttr ||
        !siAttr ||
        posAttr.count === 0 ||
        swAttr.count !== posAttr.count ||
        siAttr.count !== posAttr.count
      ) {
        missingSkinAttrCount += 1;
      } else {
        for (let i = 0; i < swAttr.count; i++) {
          const x = swAttr.getX(i);
          const y = swAttr.getY(i);
          const z = swAttr.getZ(i);
          const w = swAttr.getW(i);
          const sum = x + y + z + w;
          if (!Number.isFinite(sum) || sum < 1e-4) {
            invalidSkinWeightCount += 1;
            break;
          }
        }
      }
    }
  });

  if (meshCount < 1 || skinnedMeshCount < 1) {
    throw new RigLoadError(
      "invalid_rig",
      `Invalid rig "${modelUrl}": decoded scene contains ${meshCount} meshes and ${skinnedMeshCount} SkinnedMeshes (requires >= 1 SkinnedMesh)`,
      attempts
    );
  }

  if (invalidSkeletonCount > 0 || missingSkinAttrCount > 0 || boundBoneSet.size < 6) {
    throw new RigLoadError(
      "invalid_rig",
      `Invalid rig "${modelUrl}": missing valid bound skeleton/skinning attributes (boundBones=${boundBoneSet.size}, badSkeletons=${invalidSkeletonCount}, missingSkinAttrs=${missingSkinAttrCount})`,
      attempts
    );
  }

  const allBoundBones = [...boundBoneSet];
  const hasBoneAlias = (key: RigBoneKey): boolean => {
    const aliases = BONE_ALIASES[key];
    return allBoundBones.some((b) => {
      const norm = normalizeBoneName(b.name);
      return aliases.some((alias) => norm === alias);
    });
  };

  const hasHips = hasBoneAlias("hips");
  const hasSpineOrHead =
    hasBoneAlias("torso") || hasBoneAlias("chest") || hasBoneAlias("abdomen") || hasBoneAlias("head");
  const hasArm = hasBoneAlias("upperArmL") || hasBoneAlias("upperArmR");
  const hasLeg = hasBoneAlias("upperLegL") || hasBoneAlias("upperLegR");
  if (!hasHips || !hasSpineOrHead || !hasArm || !hasLeg) {
    throw new RigLoadError(
      "invalid_rig",
      `Invalid rig "${modelUrl}": missing core humanoid bone bindings on bound SkinnedMesh skeleton (hips=${hasHips}, upperBody=${hasSpineOrHead}, arms=${hasArm}, legs=${hasLeg})`,
      attempts
    );
  }

  if (invalidSkinWeightCount > 0) {
    throw new RigLoadError(
      "invalid_rig",
      `Invalid rig "${modelUrl}": SkinnedMesh retains invalid skinWeight values after repair`,
      attempts
    );
  }

  template.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(template);
  const height = box.max.y - box.min.y;
  const finiteBounds =
    !box.isEmpty() &&
    Number.isFinite(box.min.x) &&
    Number.isFinite(box.min.y) &&
    Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) &&
    Number.isFinite(box.max.y) &&
    Number.isFinite(box.max.z);

  if (!finiteBounds || !Number.isFinite(height) || height <= 0.1) {
    throw new RigLoadError(
      "invalid_rig",
      `Invalid rig "${modelUrl}": bounding box is empty, non-finite, or height <= 0.1m (height=${height})`,
      attempts
    );
  }
}

async function fetchGlbArrayBufferWithBoundedTimeout(
  modelUrl: string,
  outerSignal: AbortSignal,
  timeoutMs: number,
  attempt: number
): Promise<ArrayBuffer> {
  if (outerSignal.aborted) {
    throw new RigLoadError("disposed", `Character fetch cancelled for "${modelUrl}"`, attempt);
  }
  const attemptController = new AbortController();
  let timedOut = false;
  let activeResponse: Response | null = null;

  let rejectOnAbort: ((err: Error) => void) | null = null;
  const abortPromise = new Promise<never>((_, reject) => {
    rejectOnAbort = reject;
  });

  const triggerAbort = () => {
    if (!attemptController.signal.aborted) {
      attemptController.abort();
    }
    try {
      const body = activeResponse?.body;
      if (body && !body.locked && typeof body.cancel === "function") {
        void Promise.resolve(body.cancel()).catch(() => {
          // Ignore async stream cancellation errors on locked or closed responses
        });
      }
    } catch {
      // Ignore synchronous stream cancel errors on synthetic or locked responses
    }
    if (outerSignal.aborted) {
      rejectOnAbort?.(
        new RigLoadError("disposed", `Character fetch cancelled for "${modelUrl}"`, attempt)
      );
    } else if (timedOut) {
      rejectOnAbort?.(
        new RigLoadError("network", `Timed out after ${timeoutMs}ms fetching "${modelUrl}"`, attempt)
      );
    }
  };

  const onOuterAbort = () => triggerAbort();
  outerSignal.addEventListener("abort", onOuterAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    triggerAbort();
  }, timeoutMs);

  try {
    const response = await Promise.race([
      globalThis.fetch(modelUrl, { signal: attemptController.signal }),
      abortPromise,
    ]);
    activeResponse = response;

    if (!response.ok) {
      throw new RigLoadError(
        "http_status",
        `HTTP ${response.status} fetching "${modelUrl}"`,
        attempt,
        response.status
      );
    }

    const rawContentType = response.headers?.get?.("content-type") ?? "";
    const contentType = rawContentType.toLowerCase();
    if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
      throw new RigLoadError(
        "html_fallback",
        `Received HTML fallback (content-type: "${rawContentType}") instead of binary GLB for "${modelUrl}"`,
        attempt
      );
    }
    if (contentType.includes("application/json")) {
      throw new RigLoadError(
        "invalid_glb_header",
        `Received JSON response (content-type: "${rawContentType}") instead of binary GLB for "${modelUrl}"`,
        attempt
      );
    }

    return await Promise.race([response.arrayBuffer(), abortPromise]);
  } catch (err) {
    if (err instanceof RigLoadError) {
      throw err;
    }
    if (outerSignal.aborted) {
      throw new RigLoadError("disposed", `Character fetch cancelled for "${modelUrl}"`, attempt);
    }
    if (timedOut) {
      throw new RigLoadError(
        "network",
        `Timed out after ${timeoutMs}ms fetching "${modelUrl}"`,
        attempt
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    outerSignal.removeEventListener("abort", onOuterAbort);
  }
}

async function fetchCharacterGlbWithRetry(
  modelUrl: string,
  signal: AbortSignal
): Promise<LoadedTemplateEntry> {
  const maxAttempts = 1 + MAX_TRANSIENT_FETCH_RETRIES;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal.aborted) {
      throw new RigLoadError("disposed", `Character fetch cancelled for "${modelUrl}"`, attempt);
    }
    let arrayBuffer: ArrayBuffer;
    try {
      arrayBuffer = await fetchGlbArrayBufferWithBoundedTimeout(
        modelUrl,
        signal,
        characterFetchTimeoutMs,
        attempt
      );
    } catch (err) {
      if (err instanceof RigLoadError) {
        if (err.kind === "disposed" || err.kind === "html_fallback" || err.kind === "invalid_glb_header") {
          throw err;
        }
        if (err.kind === "http_status") {
          const status = err.statusCode ?? 0;
          const isTransient = status >= 500 || status === 408 || status === 429;
          if (isTransient && attempt < maxAttempts && !signal.aborted) {
            await delayMs(FETCH_RETRY_BASE_DELAY_MS * attempt, signal);
            continue;
          }
          throw err;
        }
      }
      if (attempt < maxAttempts && !signal.aborted) {
        await delayMs(FETCH_RETRY_BASE_DELAY_MS * attempt, signal);
        continue;
      }
      if (err instanceof RigLoadError) {
        throw err;
      }
      throw new RigLoadError(
        "network",
        `Network error fetching "${modelUrl}" after ${attempt} attempts: ${err instanceof Error ? err.message : String(err)}`,
        attempt
      );
    }

    assertValidGlbBuffer(arrayBuffer, modelUrl, attempt);

    try {
      const scene = await parseCharacterGlbBuffer(arrayBuffer);
      return { scene, attempts: attempt };
    } catch (err) {
      if (err instanceof RigLoadError) {
        throw new RigLoadError(err.kind, err.message, attempt, err.statusCode);
      }
      throw new RigLoadError(
        "decode",
        `Failed decoding GLB "${modelUrl}": ${err instanceof Error ? err.message : String(err)}`,
        attempt
      );
    }
  }

  throw new RigLoadError("unknown", `Exhausted retries fetching "${modelUrl}"`, maxAttempts);
}

function acquireCharacterTemplateSlot(modelUrl: string): TemplateCacheSlot {
  const existing = templateCache.get(modelUrl);
  if (existing) {
    existing.refCount += 1;
    return existing;
  }

  const abortController = new AbortController();
  let rawPromise: Promise<LoadedTemplateEntry>;
  if (customTemplateLoader) {
    rawPromise = customTemplateLoader(modelUrl).then((scene) => ({ scene, attempts: 1 }));
  } else if (typeof globalThis.fetch === "function") {
    rawPromise = fetchCharacterGlbWithRetry(modelUrl, abortController.signal);
  } else {
    rawPromise = sharedLoader.loadAsync(modelUrl).then((gltf) => ({
      scene: gltf.scene,
      attempts: 1,
    }));
  }

  const slot: TemplateCacheSlot = {
    url: modelUrl,
    promise: Promise.resolve({ scene: new THREE.Group(), attempts: 0 }),
    abortController,
    settled: false,
    refCount: 1,
  };

  const loadPromise = rawPromise
    .then((entry) => {
      sanitizeTemplateSkinnedMeshes(entry.scene);
      validateCharacterTemplate(entry.scene, modelUrl, entry.attempts);
      slot.settled = true;
      return entry;
    })
    .catch((error: unknown) => {
      slot.settled = true;
      if (templateCache.get(modelUrl) === slot) {
        templateCache.delete(modelUrl);
      }
      throw error;
    });

  (slot as { promise: Promise<LoadedTemplateEntry> }).promise = loadPromise;
  templateCache.set(modelUrl, slot);
  return slot;
}

function releaseCharacterTemplateSlot(slot: TemplateCacheSlot | null): void {
  if (!slot) return;
  slot.refCount = Math.max(0, slot.refCount - 1);
  if (slot.refCount === 0 && !slot.settled && templateCache.get(slot.url) === slot) {
    slot.abortController.abort();
    templateCache.delete(slot.url);
  }
}

interface CharacterMicroTextureSet {
  readonly fabricRoughnessMap: THREE.Texture;
  readonly fabricBumpMap: THREE.Texture;
  readonly skinRoughnessMap: THREE.Texture;
  readonly skinBumpMap: THREE.Texture;
}

let cachedMicroTextures: CharacterMicroTextureSet | null = null;

function createDeterministicPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildGrayscaleMicroTexture(
  size: number,
  repeat: number,
  sampleValue: (x: number, y: number, rand: () => number) => number,
  seed: number
): THREE.Texture {
  const rand = createDeterministicPrng(seed);
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = clamp(Math.round(sampleValue(x, y, rand)), 0, 255);
      const idx = (y * size + x) * 4;
      pixels[idx] = v;
      pixels[idx + 1] = v;
      pixels[idx + 2] = v;
      pixels[idx + 3] = 255;
    }
  }

  let texture: THREE.Texture | null = null;
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        const imgData = ctx.createImageData(size, size);
        imgData.data.set(pixels);
        ctx.putImageData(imgData, 0, 0);
        texture = new THREE.CanvasTexture(canvas);
      }
    } catch {
      texture = null;
    }
  }

  if (!texture) {
    texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  }

  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function getCharacterMicroTextures(): CharacterMicroTextureSet {
  if (cachedMicroTextures) return cachedMicroTextures;

  const size = 64;
  // Woven cotton/twill micro-roughness (high matte range ~0.82..0.96 with fine warp/weft modulation)
  const fabricRoughnessMap = buildGrayscaleMicroTexture(
    size,
    6,
    (x, y, rand) => {
      const twill = ((x + y) % 4 < 2 ? 1 : -1) * 7;
      const warp = Math.sin((x / size) * TAU * 16) * 5;
      const weft = Math.cos((y / size) * TAU * 16) * 5;
      return 226 + twill + warp + weft + (rand() - 0.5) * 14;
    },
    0x4812f001
  );

  // Subtle woven cloth bump relief so jackets/shirts catch Golden Hour raking light organically
  const fabricBumpMap = buildGrayscaleMicroTexture(
    size,
    6,
    (x, y, rand) => {
      const basket = (((x >> 1) + (y >> 1)) & 1) === 0 ? 12 : -12;
      const threadX = Math.sin((x / size) * TAU * 16) * 14;
      const threadY = Math.sin((y / size) * TAU * 16) * 14;
      return 128 + basket + threadX * 0.65 + threadY * 0.65 + (rand() - 0.5) * 18;
    },
    0x4812f002
  );

  // Organic matte skin micro-roughness (prevents plastic specular sheen under HDRI IBL)
  const skinRoughnessMap = buildGrayscaleMicroTexture(
    size,
    4,
    (x, y, rand) => {
      const macro =
        Math.sin((x / size) * TAU * 3 + Math.cos((y / size) * TAU * 2)) * 9 +
        Math.cos((y / size) * TAU * 4 - (x / size) * TAU * 2) * 7;
      return 198 + macro + (rand() - 0.5) * 16;
    },
    0x48125a01
  );

  // Subtle organic skin micro-pore relief
  const skinBumpMap = buildGrayscaleMicroTexture(
    size,
    4,
    (x, y, rand) => {
      const grain =
        Math.sin((x / size) * TAU * 7) * Math.cos((y / size) * TAU * 7) * 10 +
        (rand() - 0.5) * 16;
      return 128 + grain;
    },
    0x48125a02
  );

  cachedMicroTextures = {
    fabricRoughnessMap,
    fabricBumpMap,
    skinRoughnessMap,
    skinBumpMap,
  };
  return cachedMicroTextures;
}

function cloneAndTuneMaterial(source: THREE.Material): THREE.Material {
  const mat = source.clone();
  if (mat instanceof THREE.MeshStandardMaterial) {
    const micro = getCharacterMicroTextures();
    const name = mat.name.toLowerCase();
    // Eliminate faceted low-poly plastic look via smooth shading + cached PBR micro-detail maps
    mat.flatShading = false;
    if (/skin/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.72);
      mat.metalness = Math.min(mat.metalness, 0.01);
      if (!mat.roughnessMap) {
        mat.roughnessMap = micro.skinRoughnessMap;
      }
      if (!mat.bumpMap && !mat.normalMap) {
        mat.bumpMap = micro.skinBumpMap;
        mat.bumpScale = 0.003;
      }
      mat.envMapIntensity = 0.78;
    } else if (/hair|eyebrow|moustache|mustache|beard/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.76);
      mat.metalness = Math.min(mat.metalness, 0.03);
      if (!mat.bumpMap && !mat.normalMap) {
        mat.bumpMap = micro.fabricBumpMap;
        mat.bumpScale = 0.004;
      }
      mat.envMapIntensity = 0.72;
    } else if (/(?<![a-z])(?:eye|eyes)(?![a-z])/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.44);
      mat.metalness = Math.min(mat.metalness, 0.06);
      mat.envMapIntensity = 0.9;
    } else if (/gold|earring|metal|buckle/.test(name)) {
      mat.roughness = Math.max(mat.roughness, 0.54);
      mat.metalness = Math.min(mat.metalness, 0.34);
      mat.envMapIntensity = 0.92;
    } else {
      // Cloth, jackets, trousers, shoes, backpacks: matte woven natural fabric under Golden Hour & HDRI IBL
      mat.roughness = Math.max(mat.roughness, 0.82);
      mat.metalness = Math.min(mat.metalness, 0.04);
      if (!mat.roughnessMap) {
        mat.roughnessMap = micro.fabricRoughnessMap;
      }
      if (!mat.bumpMap && !mat.normalMap) {
        mat.bumpMap = micro.fabricBumpMap;
        mat.bumpScale = 0.008;
      }
      mat.envMapIntensity = 0.82;
    }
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
  private readonly instanceSeq: number;
  private readonly phaseOffsetRad: number;
  private readonly cadenceScale: number;
  private currentModelUrl: string;
  private mountedModelUrl: string | null = null;
  private loadState: RigLoadState = "unloaded";
  private loadGeneration = 0;
  private loadAttempts = 0;
  private loadStartedAtMs: number | null = null;
  private loadFinishedAtMs: number | null = null;
  private lastLoadErrorKind: RigLoadErrorKind | null = null;
  private loadingInFlight = false;
  private activeTemplateSlot: TemplateCacheSlot | null = null;
  private lastSwapError: string | null = null;
  private readyWaiters: Array<(ready: boolean) => void> = [];
  private disposed = false;

  private modelWrapper: THREE.Group | null = null;
  private instanceMaterials: THREE.Material[] = [];
  private readonly baseMaterialColors = new Map<THREE.Material, THREE.Color>();
  private allMeshes: THREE.Mesh[] = [];
  private totalBoneCount = 0;
  private headMeshSet = new Set<THREE.Mesh>();
  private firstPersonHeadHidden = false;
  private readonly restHeadScale = new THREE.Vector3(1, 1, 1);

  private bodyHeightScale = 1.0;
  private bodyShoulderScale = 1.0;
  private campusRole: CampusRoleStyle | null = null;
  private shadowCastingEnabled = true;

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
  private readonly baseRestHipsPos = new THREE.Vector3(0, 0.9, 0);
  private readonly restHipsPos = new THREE.Vector3(0, 0.9, 0);
  private baseRestArmLenL = 0.4;
  private baseRestArmLenR = 0.4;
  private baseRestSpineLen = 0.46;
  private restArmLenL = 0.4;
  private restArmLenR = 0.4;
  private restSpineLen = 0.46;
  private readonly translationRestLocalPos = new THREE.Vector3();
  private readonly translationParentWorldQuatInv = new THREE.Quaternion();
  private readonly baseTranslationParentWorldScale = new THREE.Vector3(1, 1, 1);
  private readonly translationParentWorldScale = new THREE.Vector3(1, 1, 1);
  private readonly hipsCurrentOffsetM = new THREE.Vector3();
  private readonly hipsTargetOffsetM = new THREE.Vector3();

  private activeState: CharacterActionState = "idle";
  private gaitPhase = 0;
  private idleTime = 0;
  private stateTime = 0;
  private boundsRefreshAccumS = 0;
  private smoothedSpeedMs = 0;
  private smoothedMountedDynPitch = 0;
  private smoothedGazeYawRad = 0;
  private smoothedGazePitchRad = 0;
  private dodgeDirection: 1 | -1 = 1;
  private lastMountedTargets: CharacterMountedSeatTargets | null = null;

  public constructor(modelUrl: string, targetHeightM = 1.78) {
    this.targetHeightM = clamp(targetHeightM, 1.0, 2.4);
    this.instanceSeq = ++nextCharacterInstanceSeq;
    // Stagger periodic skinned-mesh bounds refresh across characters to prevent lockstep CPU spikes
    this.boundsRefreshAccumS = (this.instanceSeq * 0.37) % BOUNDS_REFRESH_INTERVAL_S;
    const urlHash = hashStringDeterministic(modelUrl);
    this.phaseOffsetRad =
      ((this.instanceSeq * GOLDEN_ANGLE_RAD + (urlHash % 997) * 0.017) % TAU + TAU) % TAU;
    this.cadenceScale = 0.92 + ((this.instanceSeq * 0.61803398875) % 1) * 0.16;
    this.currentModelUrl = modelUrl;
    this.root.name = "RiggedCharacterRoot";
    this.beginLoad(modelUrl, false);
  }

  public isLoaded(): boolean {
    return this.modelWrapper !== null && !this.disposed;
  }

  public isReady(): boolean {
    return this.modelWrapper !== null && !this.disposed;
  }

  public getLoadState(): RigLoadState {
    return this.loadState;
  }

  public getLoadTelemetry(): RigLoadTelemetry {
    return {
      state: this.loadState,
      modelUrl: this.currentModelUrl,
      mountedModelUrl: this.mountedModelUrl,
      generation: this.loadGeneration,
      attempts: this.loadAttempts,
      startedAtMs: this.loadStartedAtMs,
      finishedAtMs: this.loadFinishedAtMs,
      errorKind: this.lastLoadErrorKind,
      errorMessage: this.lastSwapError,
    };
  }

  public getPhaseOffsetRad(): number {
    return this.phaseOffsetRad;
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

  /**
   * Clears any failed template cache entry for `currentModelUrl` (unless `skipCacheEvict`
   * is passed for coordinated batch retries) and restarts rig loading cleanly.
   */
  public retryLoad(options?: { skipCacheEvict?: boolean }): Promise<boolean> {
    if (this.disposed) return Promise.resolve(false);
    if (!options?.skipCacheEvict) {
      evictCharacterTemplateCache(this.currentModelUrl);
    }
    this.beginLoad(this.currentModelUrl, true);
    return this.waitForReady();
  }

  /**
   * Strict renderability audit verifying load readiness, mesh/bone counts, ancestor visibility,
   * non-zero world scale, and finite non-degenerate world bounds (`VIS-03`, `VIS-04`, `VIS-08`).
   */
  public getRenderabilityReport(): RigRenderabilityReport {
    this.root.updateWorldMatrix(true, true);

    const rigReady = this.isReady();
    const visibleAncestry = this.computeVisibleAncestry();

    const rootScaleValid = hasNonZeroWorldScale(this.root);
    const wrapperScaleValid = this.modelWrapper ? hasNonZeroWorldScale(this.modelWrapper) : true;
    const nonZeroScale = rootScaleValid && wrapperScaleValid;

    let meshCount = 0;
    let skinnedMeshCount = 0;
    let visibleMeshCount = 0;
    let visibleSkinnedMeshCount = 0;
    const liveBoundBones = new Set<THREE.Bone>();
    let worldBoundsMin: [number, number, number] | null = null;
    let worldBoundsMax: [number, number, number] | null = null;
    let hasFiniteWorldBounds = false;

    if (rigReady) {
      scratchBoxA.makeEmpty();
      this.root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const posAttr = obj.geometry?.getAttribute("position");
        if (!posAttr || posAttr.count === 0) return;

        meshCount += 1;
        let locallyVisible = true;
        let cur: THREE.Object3D | null = obj;
        while (cur && cur !== this.root) {
          if (!cur.visible) {
            locallyVisible = false;
            break;
          }
          cur = cur.parent;
        }
        const meshVis = visibleAncestry && locallyVisible;
        if (meshVis) {
          visibleMeshCount += 1;
        }

        if (obj instanceof THREE.SkinnedMesh && isBoundSkinnedMeshWithValidSkeleton(obj)) {
          skinnedMeshCount += 1;
          for (const b of obj.skeleton.bones) {
            liveBoundBones.add(b);
          }
          if (meshVis) {
            visibleSkinnedMeshCount += 1;
          }
          if (locallyVisible && nonZeroScale) {
            obj.computeBoundingBox();
            if (obj.boundingBox && !obj.boundingBox.isEmpty()) {
              scratchBoxB.copy(obj.boundingBox).applyMatrix4(obj.matrixWorld);
              scratchBoxA.union(scratchBoxB);
            }
            expandSkinnedMeshBounds(obj, SKINNED_BOUNDS_MARGIN_M);
          }
        }
      });

      if (
        nonZeroScale &&
        skinnedMeshCount > 0 &&
        !scratchBoxA.isEmpty() &&
        Number.isFinite(scratchBoxA.min.x) &&
        Number.isFinite(scratchBoxA.min.y) &&
        Number.isFinite(scratchBoxA.min.z) &&
        Number.isFinite(scratchBoxA.max.x) &&
        Number.isFinite(scratchBoxA.max.y) &&
        Number.isFinite(scratchBoxA.max.z)
      ) {
        scratchBoxA.getSize(scratchVecC);
        if (
          Number.isFinite(scratchVecC.x) &&
          Number.isFinite(scratchVecC.y) &&
          Number.isFinite(scratchVecC.z) &&
          scratchVecC.lengthSq() > 1e-6
        ) {
          hasFiniteWorldBounds = true;
          worldBoundsMin = [scratchBoxA.min.x, scratchBoxA.min.y, scratchBoxA.min.z];
          worldBoundsMax = [scratchBoxA.max.x, scratchBoxA.max.y, scratchBoxA.max.z];
        }
      }
    }

    let failureReason: string | null = null;
    if (this.disposed) {
      failureReason = "disposed";
    } else if (this.loadState === "failed") {
      failureReason = this.lastLoadErrorKind ? `load_failed:${this.lastLoadErrorKind}` : "load_failed";
    } else if (this.loadState === "loading" && !rigReady) {
      failureReason = "loading";
    } else if (!rigReady) {
      failureReason = "unloaded";
    } else if (meshCount === 0 || skinnedMeshCount === 0) {
      failureReason = meshCount === 0 ? "no_meshes" : "no_skinned_meshes";
    } else if (!visibleAncestry) {
      failureReason = "hidden_ancestor";
    } else if (!nonZeroScale) {
      failureReason = "zero_scale";
    } else if (visibleSkinnedMeshCount === 0) {
      failureReason = "no_visible_skinned_meshes";
    } else if (visibleMeshCount === 0) {
      failureReason = "no_visible_meshes";
    } else if (!hasFiniteWorldBounds) {
      failureReason = "invalid_world_bounds";
    }

    return {
      rigReady,
      loadState: this.loadState,
      modelUrl: this.getModelUrl(),
      meshCount,
      skinnedMeshCount,
      visibleMeshCount,
      visibleSkinnedMeshCount,
      boneCount: liveBoundBones.size,
      visibleAncestry,
      hasFiniteWorldBounds,
      nonZeroScale,
      worldBoundsMin,
      worldBoundsMax,
      failureReason,
    };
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
    const isSameUrl = newModelUrl === this.currentModelUrl;
    this.currentModelUrl = newModelUrl;
    this.beginLoad(newModelUrl, isSameUrl);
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
   * Toggles shadow-map casting across all mounted body and accessory meshes.
   * Disabling shadows for distant LOD pedestrians and canopy-sheltered shuttle occupants
   * cuts redundant skinned-mesh shadow draw calls on Apple Silicon WebGPU without affecting visuals.
   */
  public setCastShadow(enabled: boolean): void {
    if (this.shadowCastingEnabled === enabled) return;
    this.shadowCastingEnabled = enabled;
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = enabled;
      }
    });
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
   * Applies subtle non-uniform anatomical proportion variety (height & shoulder/build breadth)
   * clamped strictly to `[0.93..1.08]` and `[0.94..1.08]` so feet stay grounded at `y = 0`
   * and SkinnedMesh bounding boxes remain valid across all poses.
   */
  public setBodyProportions(heightScale: number, shoulderScale: number): void {
    if (this.disposed) return;
    const safeHeight = Number.isFinite(heightScale) ? heightScale : 1.0;
    const safeShoulder = Number.isFinite(shoulderScale) ? shoulderScale : 1.0;
    this.bodyHeightScale = clamp(safeHeight, BODY_HEIGHT_SCALE_MIN, BODY_HEIGHT_SCALE_MAX);
    this.bodyShoulderScale = clamp(safeShoulder, BODY_SHOULDER_SCALE_MIN, BODY_SHOULDER_SCALE_MAX);
    if (this.modelWrapper) {
      this.applyBodyProportions();
      this.refreshSkinnedMeshBounds();
    }
  }

  public getBodyProportions(): BodyProportions {
    return {
      heightScale: this.bodyHeightScale,
      shoulderScale: this.bodyShoulderScale,
    };
  }

  /**
   * Tastefully tints character attire for campus staff, faculty, and student roles while
   * strictly preserving natural skin, hair, eye, and metallic hardware materials.
   */
  public applyCampusRoleStyling(role: CampusRoleStyle): void {
    if (this.disposed) return;
    this.campusRole = role;
    if (this.modelWrapper) {
      this.applyActiveCampusRoleStyling();
    }
  }

  public getCampusRole(): CampusRoleStyle | null {
    return this.campusRole;
  }

  /**
   * Advances on-foot procedural skeletal animation with smooth damped blending across
   * idle, walk, run, jump, crouch, wave, punch, dodge, social, cycling, shuttle, and knocked-down states.
   */
  public update(
    dt: number,
    speedMs: number,
    grounded: boolean,
    crouching: boolean,
    actionOverride?: CharacterActionState | null,
    gazeOffset?: CharacterGazeOffset | null
  ): void {
    if (this.disposed) return;
    const clampedDt = clamp(dt, 0, 0.1);
    const safeSpeed = Number.isFinite(speedMs) ? Math.max(0, speedMs) : 0;
    const effectiveTargetSpeed = safeSpeed < STATIONARY_SPEED_THRESHOLD_MS ? 0 : safeSpeed;

    const wasMountedViaTargets = this.lastMountedTargets !== null && isMountedState(this.activeState);
    const exitingMounted =
      wasMountedViaTargets ||
      (isMountedState(this.activeState) && actionOverride !== this.activeState);
    this.lastMountedTargets = null;

    if (exitingMounted) {
      // Clear vehicle speed & gait phase immediately so vehicle velocity never bleeds into on-foot walk/run (RI-08)
      this.smoothedSpeedMs = effectiveTargetSpeed;
      this.gaitPhase = 0;
    } else {
      // Smooth locomotion speed with crisp deceleration so legs settle cleanly when stopping (ANM-02)
      const accelRate = effectiveTargetSpeed < this.smoothedSpeedMs ? 16 : 12;
      const speedBlend = clampedDt > 0 ? 1 - Math.exp(-accelRate * clampedDt) : 1;
      this.smoothedSpeedMs += (effectiveTargetSpeed - this.smoothedSpeedMs) * speedBlend;
      if (effectiveTargetSpeed === 0 && this.smoothedSpeedMs < 0.02) {
        this.smoothedSpeedMs = 0;
      }
    }

    // Smooth optional head/neck gaze glance offset without rotating whole body (ANM-06, ANM-07)
    const targetGazeYaw =
      gazeOffset?.yawRad !== undefined && Number.isFinite(gazeOffset.yawRad)
        ? clamp(gazeOffset.yawRad, -0.95, 0.95)
        : 0;
    const targetGazePitch =
      gazeOffset?.pitchRad !== undefined && Number.isFinite(gazeOffset.pitchRad)
        ? clamp(gazeOffset.pitchRad, -0.45, 0.45)
        : 0;
    const gazeBlend = clampedDt > 0 ? 1 - Math.exp(-8 * clampedDt) : 1;
    this.smoothedGazeYawRad += (targetGazeYaw - this.smoothedGazeYawRad) * gazeBlend;
    this.smoothedGazePitchRad += (targetGazePitch - this.smoothedGazePitchRad) * gazeBlend;

    const resolvedState = this.resolveState(
      this.smoothedSpeedMs,
      grounded,
      crouching,
      actionOverride
    );
    const stateChanged = resolvedState !== this.activeState;
    if (stateChanged) {
      this.activeState = resolvedState;
      this.stateTime = 0;
    }

    this.idleTime += clampedDt;
    this.stateTime += clampedDt;

    // Stride or bicycle crank frequency matched directly to ground speed; strictly frozen when speedMs < 0.14 (ANM-02)
    if (resolvedState === "ride_bicycle") {
      if (safeSpeed >= STATIONARY_SPEED_THRESHOLD_MS && this.smoothedSpeedMs >= STATIONARY_SPEED_THRESHOLD_MS) {
        const crankFreq = clamp(this.smoothedSpeedMs * 1.75, 1.4, 11.5);
        this.gaitPhase = (this.gaitPhase + clampedDt * crankFreq) % TAU;
      }
    } else if (
      safeSpeed >= STATIONARY_SPEED_THRESHOLD_MS &&
      this.smoothedSpeedMs >= STATIONARY_SPEED_THRESHOLD_MS &&
      grounded &&
      resolvedState !== "idle" &&
      resolvedState !== "down" &&
      resolvedState !== "sit_bench" &&
      resolvedState !== "converse" &&
      resolvedState !== "wave" &&
      !isMountedState(resolvedState)
    ) {
      const freq = this.smoothedSpeedMs * 2.15;
      this.gaitPhase = (this.gaitPhase + clampedDt * freq) % TAU;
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
    if (this.firstPersonHeadHidden) {
      this.applyFirstPersonHeadVisibility();
    }

    this.boundsRefreshAccumS += clampedDt;
    if (stateChanged || exitingMounted || this.boundsRefreshAccumS >= BOUNDS_REFRESH_INTERVAL_S) {
      this.boundsRefreshAccumS = 0;
      this.refreshSkinnedMeshBounds();
    }
  }

  /**
   * Drives calibrated seated motorcycle, bicycle, shuttle passenger & vehicle driver poses with
   * adaptive upper-body ergonomics, counter-pitched road gaze, live bicycle crank pedaling, and
   * anatomically clamped 2-bone world-space arm & leg IK (`RI-04`..`RI-09`, `M23`).
   */
  public updateMounted(dt: number, targets: CharacterMountedSeatTargets): void {
    if (this.disposed) return;
    const clampedDt = clamp(dt, 0, 0.1);
    const safeSpeed = Number.isFinite(targets.speedMs) ? Math.abs(targets.speedMs) : 0;

    this.lastMountedTargets = targets;
    const poseChanged = this.activeState !== targets.pose;
    if (poseChanged) {
      this.activeState = targets.pose;
      this.stateTime = 0;
    }

    // Smooth vehicle speed & dynamic pitch; advance live crank cadence only for ride_bicycle
    const speedBlend = 1 - Math.exp(-10 * clampedDt);
    this.smoothedSpeedMs += (safeSpeed - this.smoothedSpeedMs) * speedBlend;
    this.idleTime += clampedDt;
    this.stateTime += clampedDt;

    if (targets.pose === "ride_bicycle") {
      const wheelSpeed =
        targets.wheelSpeedMs !== undefined && Number.isFinite(targets.wheelSpeedMs)
          ? Math.abs(targets.wheelSpeedMs)
          : safeSpeed;
      if (wheelSpeed >= STATIONARY_SPEED_THRESHOLD_MS) {
        const crankFreq = clamp(wheelSpeed * 1.75, 1.4, 11.5);
        this.gaitPhase = (this.gaitPhase + clampedDt * crankFreq) % TAU;
      }
    }

    const rawDynPitch =
      targets.pose === "sit_shuttle"
        ? (targets.braking && safeSpeed > 0.35 ? 0.03 : 0) - clamp(targets.throttle, 0, 1) * 0.015
        : (targets.braking && safeSpeed > 0.35 ? 0.08 : 0) -
          clamp(targets.throttle, 0, 1) *
            (targets.pose === "ride_motorcycle" ? 0.06 : targets.pose === "ride_bicycle" ? 0.04 : 0.03);
    const dynBlend = clampedDt > 0 ? 1 - Math.exp(-10 * clampedDt) : 1;
    this.smoothedMountedDynPitch += (rawDynPitch - this.smoothedMountedDynPitch) * dynBlend;

    if (!this.modelWrapper) return;

    this.applyMountedPoseWithIK(targets);
    this.boundsRefreshAccumS += clampedDt;
    if (poseChanged || this.boundsRefreshAccumS >= BOUNDS_REFRESH_INTERVAL_S) {
      this.boundsRefreshAccumS = 0;
      this.refreshSkinnedMeshBounds();
    }
  }

  /**
   * Measures exact world-space Euclidean errors (`saddleErrorM`, `leftWristErrorM`, `rightWristErrorM`,
   * `leftFootErrorM`, `rightFootErrorM`), visibility ancestry, mesh counts, and posed world bounds.
   */
  public measureMountedDiagnostics(
    targets: CharacterMountedSeatTargets | null
  ): RiderDiagnosticSnapshot {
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
            if (mounted || !mesh.boundingBox || mesh.boundingBox.isEmpty()) {
              mesh.computeBoundingBox();
            }
            if (mesh.boundingBox && !mesh.boundingBox.isEmpty()) {
              scratchBoxB.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld);
              scratchBoxA.union(scratchBoxB);
              if (mounted) {
                mesh.boundingBox.expandByScalar(SKINNED_BOUNDS_MARGIN_M);
                if (!mesh.boundingSphere) {
                  mesh.boundingSphere = new THREE.Sphere();
                }
                mesh.boundingBox.getBoundingSphere(mesh.boundingSphere);
              }
            }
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
    const wasInFlight = this.loadingInFlight;
    this.loadGeneration += 1;
    this.loadingInFlight = false;
    releaseCharacterTemplateSlot(this.activeTemplateSlot);
    this.activeTemplateSlot = null;
    this.loadState = "unloaded";
    this.mountedModelUrl = null;
    if (wasInFlight) {
      this.lastLoadErrorKind = "disposed";
      this.lastSwapError = "Character disposed before rig load completed";
      this.loadFinishedAtMs = Date.now();
    }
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
    for (const mesh of this.headMeshSet) {
      mesh.visible = !this.firstPersonHeadHidden;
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
    if (speedMs >= STATIONARY_SPEED_THRESHOLD_MS) return "walk";
    return "idle";
  }

  private refreshSkinnedMeshBounds(): void {
    if (!this.modelWrapper) return;
    this.root.updateMatrixWorld(true);
    for (const mesh of this.allMeshes) {
      if (mesh instanceof THREE.SkinnedMesh) {
        expandSkinnedMeshBounds(mesh, SKINNED_BOUNDS_MARGIN_M);
      }
    }
  }

  private beginLoad(modelUrl: string, accumulateAttempts: boolean): void {
    const generation = ++this.loadGeneration;
    const baseAttempts = accumulateAttempts ? this.loadAttempts : 0;
    releaseCharacterTemplateSlot(this.activeTemplateSlot);
    this.activeTemplateSlot = null;

    this.loadingInFlight = true;
    this.loadStartedAtMs = Date.now();
    this.loadFinishedAtMs = null;
    this.loadAttempts = baseAttempts + 1;
    if (this.modelWrapper === null) {
      this.loadState = "loading";
    }

    const slot = acquireCharacterTemplateSlot(modelUrl);
    this.activeTemplateSlot = slot;

    slot.promise
      .then((entry) => {
        if (this.activeTemplateSlot === slot) {
          releaseCharacterTemplateSlot(slot);
          this.activeTemplateSlot = null;
        }
        if (this.disposed || generation !== this.loadGeneration) return;
        this.mountTemplate(entry.scene);
        this.mountedModelUrl = modelUrl;
        this.currentModelUrl = modelUrl;
        this.loadState = "ready";
        this.loadAttempts = baseAttempts + entry.attempts;
        this.loadFinishedAtMs = Date.now();
        this.lastLoadErrorKind = null;
        this.lastSwapError = null;
        this.loadingInFlight = false;
        this.resolveReadyWaiters(true);
      })
      .catch((error: unknown) => {
        if (this.activeTemplateSlot === slot) {
          releaseCharacterTemplateSlot(slot);
          this.activeTemplateSlot = null;
        }
        if (this.disposed || generation !== this.loadGeneration) return;
        const classified = classifyLoadError(error);
        this.loadAttempts = baseAttempts + classified.attempts;
        this.loadFinishedAtMs = Date.now();
        this.lastLoadErrorKind = classified.kind;
        this.lastSwapError = classified.message;
        if (this.modelWrapper !== null && this.mountedModelUrl !== null) {
          this.currentModelUrl = this.mountedModelUrl;
          this.loadState = "ready";
        } else {
          this.loadState = "failed";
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
    this.baseMaterialColors.clear();
    this.allMeshes = [];
    this.totalBoneCount = 0;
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
        obj.castShadow = this.shadowCastingEnabled;
        obj.receiveShadow = true;
        if (obj instanceof THREE.SkinnedMesh) {
          obj.frustumCulled = false;
        }
        if (Array.isArray(obj.material)) {
          const clonedArr = obj.material.map((m) => {
            const tuned = cloneAndTuneMaterial(m);
            newMaterials.push(tuned);
            if (tuned instanceof THREE.MeshStandardMaterial) {
              this.baseMaterialColors.set(tuned, tuned.color.clone());
            }
            return tuned;
          });
          obj.material = clonedArr;
        } else if (obj.material) {
          const tuned = cloneAndTuneMaterial(obj.material);
          newMaterials.push(tuned);
          if (tuned instanceof THREE.MeshStandardMaterial) {
            this.baseMaterialColors.set(tuned, tuned.color.clone());
          }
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
      this.baseRestHipsPos.set(
        Number.isFinite(scratchVecA.x) ? scratchVecA.x : 0,
        Number.isFinite(scratchVecA.y) && scratchVecA.y > 0.3 ? scratchVecA.y : 0.9,
        Number.isFinite(scratchVecA.z) ? scratchVecA.z : 0
      );
      this.restHipsPos.copy(this.baseRestHipsPos);
      this.restHipsHeightM = this.restHipsPos.y;
    } else {
      this.baseRestHipsPos.set(0, 0.9, 0);
      this.restHipsPos.copy(this.baseRestHipsPos);
      this.restHipsHeightM = 0.9;
    }

    // Cache actual metric arm & spine lengths for adaptive mounted reach solving
    this.baseRestArmLenL = this.measureChainLength("upperArmL", "lowerArmL", "handL", 0.4);
    this.baseRestArmLenR = this.measureChainLength("upperArmR", "lowerArmR", "handR", 0.4);
    this.restArmLenL = this.baseRestArmLenL;
    this.restArmLenR = this.baseRestArmLenR;
    const chestBone = this.bindings.get("chest")?.bone;
    if (hipsBinding && chestBone) {
      hipsBinding.bone.getWorldPosition(scratchVecA);
      chestBone.getWorldPosition(scratchVecB);
      const sl = scratchVecA.distanceTo(scratchVecB);
      this.baseRestSpineLen = Number.isFinite(sl) && sl > 0.15 ? sl : 0.46;
    } else {
      this.baseRestSpineLen = 0.46;
    }
    this.restSpineLen = this.baseRestSpineLen;

    if (this.translationBone) {
      this.translationRestLocalPos.copy(this.translationBone.position);
      const transParent = this.translationBone.parent;
      if (transParent) {
        transParent.getWorldQuaternion(this.translationParentWorldQuatInv).invert();
        transParent.getWorldScale(this.baseTranslationParentWorldScale);
        if (Math.abs(this.baseTranslationParentWorldScale.x) < 1e-5)
          this.baseTranslationParentWorldScale.x = 1;
        if (Math.abs(this.baseTranslationParentWorldScale.y) < 1e-5)
          this.baseTranslationParentWorldScale.y = 1;
        if (Math.abs(this.baseTranslationParentWorldScale.z) < 1e-5)
          this.baseTranslationParentWorldScale.z = 1;
      } else {
        this.translationParentWorldQuatInv.identity();
        this.baseTranslationParentWorldScale.set(1, 1, 1);
      }
      this.translationParentWorldScale.copy(this.baseTranslationParentWorldScale);
    }

    // Compute relaxed arm-drop rotations directly from measured UpperArm -> LowerArm bone directions
    this.computeArmDropQuaternions();

    this.instanceMaterials = newMaterials;
    this.allMeshes = allMeshes;
    this.totalBoneCount = allBones.length;
    this.headMeshSet = headMeshSet;
    this.modelWrapper = wrapper;
    this.hipsCurrentOffsetM.set(0, 0, 0);
    this.hipsTargetOffsetM.set(0, 0, 0);

    this.root.add(wrapper);

    // Apply any configured anatomical body proportions & campus staff/faculty styling before initial pose snap
    this.applyBodyProportions();
    this.applyActiveCampusRoleStyling();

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

    // Refresh SkinnedMesh bounds after initial pose snap so frustum bounds reflect live pose (GPU-03, VIS-08)
    this.refreshSkinnedMeshBounds();
  }

  private applyBodyProportions(): void {
    if (!this.modelWrapper) return;
    const sy = this.bodyHeightScale;
    const sx = this.bodyShoulderScale;
    const sz = 1 + (this.bodyShoulderScale - 1) * 0.55;

    // Model feet sit at wrapper local y = 0, so scaling wrapper keeps feet strictly grounded at y = 0
    this.modelWrapper.scale.set(sx, sy, sz);
    this.restHipsPos.set(
      this.baseRestHipsPos.x * sx,
      this.baseRestHipsPos.y * sy,
      this.baseRestHipsPos.z * sz
    );
    this.restHipsHeightM = this.restHipsPos.y;
    this.translationParentWorldScale.set(
      this.baseTranslationParentWorldScale.x * sx,
      this.baseTranslationParentWorldScale.y * sy,
      this.baseTranslationParentWorldScale.z * sz
    );
    const armScale = (sy + sx) * 0.5;
    this.restArmLenL = this.baseRestArmLenL * armScale;
    this.restArmLenR = this.baseRestArmLenR * armScale;
    this.restSpineLen = this.baseRestSpineLen * sy;

    if (this.translationBone) {
      scratchVecA
        .copy(this.hipsCurrentOffsetM)
        .applyQuaternion(this.translationParentWorldQuatInv)
        .divide(this.translationParentWorldScale);
      this.translationBone.position.copy(this.translationRestLocalPos).add(scratchVecA);
    }
    this.root.updateMatrixWorld(true);
  }

  private applyActiveCampusRoleStyling(): void {
    if (!this.modelWrapper || this.campusRole === null) return;
    const palette = CAMPUS_ROLE_PALETTES[this.campusRole];
    const topColor = new THREE.Color(palette.top);
    const shirtColor = new THREE.Color(palette.shirt);
    const bottomColor = new THREE.Color(palette.bottom);
    const accentColor = new THREE.Color(palette.accent);
    const footwearColor = new THREE.Color(palette.footwear);

    // Detect whether body meshes include a distinct non-white outer garment alongside a white inner shirt
    let hasPrimaryNonWhiteBodyGarment = false;
    for (const mesh of this.allMeshes) {
      if (this.headMeshSet.has(mesh)) continue;
      if (!/body/i.test(mesh.name)) continue;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        const mName = m.name.toLowerCase();
        if (
          ANATOMICAL_NON_GARMENT_REGEX.test(mName) ||
          GARMENT_ACCENT_MATERIAL_REGEX.test(mName) ||
          mName === "white"
        ) {
          continue;
        }
        hasPrimaryNonWhiteBodyGarment = true;
      }
    }

    const tintMaterial = (mat: THREE.MeshStandardMaterial, target: THREE.Color, blend: number): void => {
      const base = this.baseMaterialColors.get(mat) ?? mat.color;
      mat.color.copy(base).lerp(target, blend);
      mat.roughness = Math.max(mat.roughness, 0.78);
      mat.metalness = Math.min(mat.metalness, 0.04);
      mat.needsUpdate = true;
    };

    for (const mesh of this.allMeshes) {
      const meshLower = mesh.name.toLowerCase();
      const headMesh = this.headMeshSet.has(mesh);
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

      for (const m of mats) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        const matLower = m.name.toLowerCase();

        // Never tint skin, hair, eyes, eyebrows, facial hair, or jewelry/metal hardware
        if (ANATOMICAL_NON_GARMENT_REGEX.test(matLower)) continue;

        if (headMesh) {
          // On head meshes only tint headgear/caps (e.g. shuttle operator cap), never face/hair
          if (HEAD_CAP_MATERIAL_REGEX.test(matLower)) {
            tintMaterial(m, accentColor, palette.blend);
          }
          continue;
        }

        if (/feet|shoe|boot/i.test(meshLower)) {
          tintMaterial(m, footwearColor, Math.min(0.85, palette.blend));
        } else if (/backpack/i.test(meshLower) || GARMENT_ACCENT_MATERIAL_REGEX.test(matLower)) {
          tintMaterial(m, accentColor, palette.blend);
        } else if (/legs|pant|trouser/i.test(meshLower)) {
          tintMaterial(m, bottomColor, palette.blend);
        } else if (/body|torso|jacket|shirt|suit/i.test(meshLower)) {
          if (matLower === "white" && hasPrimaryNonWhiteBodyGarment) {
            tintMaterial(m, shirtColor, palette.blend);
          } else if (matLower === "worker_yellow" && this.campusRole === "shuttle_driver") {
            tintMaterial(m, accentColor, palette.blend);
          } else {
            tintMaterial(m, topColor, palette.blend);
          }
        } else {
          tintMaterial(m, topColor, palette.blend * 0.75);
        }
      }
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
        mesh.castShadow = this.shadowCastingEnabled;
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
        // Drop T-pose or A-pose outward arms cleanly to natural hanging posture beside hips
        if (scratchVecB.y > -0.96) {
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
        if (scratchVecB.y > -0.96) {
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
    // Natural relaxed shoulder slope & hanging arms with soft ~0.16 rad elbow bend as baseline
    this.setEulerDelta("shoulderL", 0, 0, -0.04);
    this.setEulerDelta("shoulderR", 0, 0, 0.04);
    this.setArmPose("L", 0, 0, 0);
    this.setArmPose("R", 0, 0, 0);
    this.setElbowFlex("L", 0.16);
    this.setElbowFlex("R", 0.16);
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
      case "ride_bicycle":
        this.composeRideBicyclePose(speedMs);
        break;
      case "sit_shuttle":
        this.composeSitShuttlePose();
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

    // Apply optional additive neck/head gaze glance offset without rotating whole body (ANM-06, ANM-07)
    if (
      state !== "down" &&
      !isMountedState(state) &&
      (Math.abs(this.smoothedGazeYawRad) > 1e-5 || Math.abs(this.smoothedGazePitchRad) > 1e-5)
    ) {
      const neckBinding = this.bindings.get("neck");
      if (neckBinding) {
        scratchEuler.set(
          this.smoothedGazePitchRad * 0.35,
          this.smoothedGazeYawRad * 0.35,
          0,
          "YXZ"
        );
        scratchQuatA.setFromEuler(scratchEuler);
        neckBinding.targetDeltaChar.premultiply(scratchQuatA);
      }
      const headBinding = this.bindings.get("head");
      if (headBinding) {
        scratchEuler.set(
          this.smoothedGazePitchRad * 0.65,
          this.smoothedGazeYawRad * 0.65,
          0,
          "YXZ"
        );
        scratchQuatA.setFromEuler(scratchEuler);
        headBinding.targetDeltaChar.premultiply(scratchQuatA);
      }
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
  private applyMountedPoseWithIK(targets: CharacterMountedSeatTargets): void {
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
    const isBicycle = targets.pose === "ride_bicycle";
    const isShuttle = targets.pose === "sit_shuttle";
    const defaultLean = isMoto ? 0.24 : isBicycle ? 0.28 : isShuttle ? 0.04 : 0.08;
    const requestedLean =
      targets.torsoForwardLeanRad !== undefined && Number.isFinite(targets.torsoForwardLeanRad)
        ? targets.torsoForwardLeanRad
        : defaultLean;

    const speedWeight = clamp(this.smoothedSpeedMs / 10, 0.15, 1.0);
    const steerClamped = clamp(targets.steerAngleRad, -0.85, 0.85);
    const leanClamped = clamp(targets.leanRad, -0.5, 0.5);

    const bikeWheelSpeed =
      targets.wheelSpeedMs !== undefined && Number.isFinite(targets.wheelSpeedMs)
        ? Math.abs(targets.wheelSpeedMs)
        : this.smoothedSpeedMs;
    const bicyclePedalAmp =
      isBicycle && bikeWheelSpeed >= STATIONARY_SPEED_THRESHOLD_MS
        ? clamp(bikeWheelSpeed / 1.5, 0.3, 1.0)
        : 0;

    let pitch = isShuttle
      ? clamp(requestedLean + this.smoothedMountedDynPitch, -0.04, 0.16)
      : clamp(requestedLean + this.smoothedMountedDynPitch, 0.04, 1.15);
    let yaw = isShuttle
      ? clamp(steerClamped * 0.05, -0.08, 0.08)
      : clamp(steerClamped * (isMoto ? 0.2 : isBicycle ? 0.16 : 0.1) * speedWeight, -0.22, 0.22);
    let roll = isMoto
      ? clamp(-leanClamped * 0.18, -0.14, 0.14)
      : isBicycle
        ? clamp(-leanClamped * 0.14 + Math.sin(this.gaitPhase) * 0.032 * bicyclePedalAmp, -0.14, 0.14)
        : isShuttle
          ? clamp(Math.sin(this.idleTime * this.cadenceScale + this.phaseOffsetRad) * 0.014, -0.04, 0.04)
          : 0;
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

    // Fast bounded iterative ergonomic reach solver for handlebars/steering wheel (skipped for relaxed shuttle passengers)
    if (!isShuttle && upperArmLBone && upperArmRBone) {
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

    // Apply final upper-body frame + counter-pitched road-level head & neck gaze (or gentle sightseeing turns on shuttle)
    applyUpperBody();

    if (isShuttle) {
      const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
      const glanceYaw =
        Math.sin(t * 0.42) * 0.24 +
        Math.sin(t * 0.19 + 0.8) * 0.1 +
        clamp(steerClamped * 0.15, -0.15, 0.15);
      const glancePitch = Math.sin(t * 0.55) * 0.04;
      this.applyEulerDeltaImmediate("neck", -pitch * 0.35 + glancePitch * 0.35, glanceYaw * 0.38, -roll * 0.3);
      this.applyEulerDeltaImmediate(
        "head",
        -pitch * 0.4 + glancePitch * 0.65,
        glanceYaw * 0.62,
        Math.sin(t * 0.31) * 0.025
      );
    } else {
      const neckPitch = -clamp(pitch * 0.44, -0.25, 0.48);
      const headPitch = -clamp(pitch * 0.48, -0.25, 0.54);
      const lookYaw = clamp(steerClamped * 0.32 - yaw * 0.5, -0.42, 0.42);
      this.applyEulerDeltaImmediate("neck", neckPitch, lookYaw * 0.4, -roll * 0.25);
      this.applyEulerDeltaImmediate("head", headPitch, lookYaw * 0.6, -roll * 0.5);
    }

    // Seed arms and legs in clean anatomical seated quadrants prior to analytical 2-bone IK
    if (isShuttle) {
      const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
      const breath = Math.sin(t * 1.6);
      this.setArmPose("L", -0.46 + breath * 0.012, 0.14, 0.05);
      this.setArmPose("R", -0.56 - breath * 0.012, -0.1, 0.08);
      this.setElbowFlex("L", 0.94 + breath * 0.015);
      this.setElbowFlex("R", 0.86 - breath * 0.015);
    } else if (isBicycle) {
      this.setArmPose("L", -0.94, -0.06, 0.16);
      this.setArmPose("R", -0.94, 0.06, 0.16);
      this.setElbowFlex("L", 0.36);
      this.setElbowFlex("R", 0.36);
    } else {
      this.setArmPose("L", -1.05, -0.06, 0.16);
      this.setArmPose("R", -1.05, 0.06, 0.16);
      this.setElbowFlex("L", 0.45);
      this.setElbowFlex("R", 0.45);
    }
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
    } else if (isShuttle) {
      // Relaxed 90-degree seated shuttle bench knee bend
      this.setEulerDelta("upperLegL", -1.52, 0.05, 0.04);
      this.setEulerDelta("upperLegR", -1.52, -0.05, -0.04);
      this.setKneeFlex("L", 1.55);
      this.setKneeFlex("R", 1.55);
    } else if (isBicycle) {
      const pL = this.gaitPhase;
      const pR = this.gaitPhase + Math.PI;
      this.setEulerDelta("upperLegL", -0.88 - Math.sin(pL) * 0.38 * bicyclePedalAmp, 0.04, 0.05);
      this.setEulerDelta("upperLegR", -0.88 - Math.sin(pR) * 0.38 * bicyclePedalAmp, -0.04, -0.05);
      this.setKneeFlex("L", 0.96 + Math.sin(pL + 0.35) * 0.52 * bicyclePedalAmp);
      this.setKneeFlex("R", 0.96 + Math.sin(pR + 0.35) * 0.52 * bicyclePedalAmp);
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

    // 1. Anatomically clamped 2-bone analytical arm IK targeting live handlebar / wheel / reachable rail grips
    const elbowPoleLocalL = isMoto
      ? ELBOW_POLE_LOCAL_L
      : isBicycle
        ? BICYCLE_ELBOW_POLE_LOCAL_L
        : isShuttle
          ? PASSENGER_ELBOW_POLE_LOCAL_L
          : DRIVER_ELBOW_POLE_LOCAL_L;
    const elbowPoleLocalR = isMoto
      ? ELBOW_POLE_LOCAL_R
      : isBicycle
        ? BICYCLE_ELBOW_POLE_LOCAL_R
        : isShuttle
          ? PASSENGER_ELBOW_POLE_LOCAL_R
          : DRIVER_ELBOW_POLE_LOCAL_R;
    if (upperArmLBone && lowerArmLBone && handLBone) {
      let shouldSolveLeftArm = true;
      if (isShuttle) {
        upperArmLBone.getWorldPosition(scratchVecA);
        shouldSolveLeftArm = scratchVecA.distanceTo(scratchLeftGripWorld) <= this.restArmLenL * 1.08;
      }
      if (shouldSolveLeftArm) {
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
    }
    if (upperArmRBone && lowerArmRBone && handRBone) {
      let shouldSolveRightArm = true;
      if (isShuttle) {
        upperArmRBone.getWorldPosition(scratchVecA);
        shouldSolveRightArm = scratchVecA.distanceTo(scratchRightGripWorld) <= this.restArmLenR * 1.08;
      }
      if (shouldSolveRightArm) {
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
    }

    // 2. Anatomically clamped 2-bone analytical leg IK targeting footpegs, live cycling crank pedals, or shuttle floor
    const upperLegLBone = this.bindings.get("upperLegL")?.bone ?? null;
    const lowerLegLBone = this.bindings.get("lowerLegL")?.bone ?? null;
    const footLBone = this.bindings.get("footL")?.bone ?? null;
    const upperLegRBone = this.bindings.get("upperLegR")?.bone ?? null;
    const lowerLegRBone = this.bindings.get("lowerLegR")?.bone ?? null;
    const footRBone = this.bindings.get("footR")?.bone ?? null;

    if (isBicycle && bicyclePedalAmp > 0) {
      // Live 180-deg opposed circular crank pedal orbit around pedal targets in rider sagittal plane
      const crankY = Math.sin(this.gaitPhase) * BICYCLE_CRANK_RADIUS_M * bicyclePedalAmp;
      const crankZ = Math.cos(this.gaitPhase) * BICYCLE_CRANK_RADIUS_M * bicyclePedalAmp;
      scratchVecI.set(0, crankY, crankZ).applyQuaternion(scratchQuatRootWorld);
      scratchLeftFootWorld.add(scratchVecI);
      scratchRightFootWorld.sub(scratchVecI);
    }

    const kneePoleLocalL = isMoto
      ? MOTO_KNEE_POLE_LOCAL_L
      : isBicycle
        ? BICYCLE_KNEE_POLE_LOCAL_L
        : DRIVER_KNEE_POLE_LOCAL_L;
    const kneePoleLocalR = isMoto
      ? MOTO_KNEE_POLE_LOCAL_R
      : isBicycle
        ? BICYCLE_KNEE_POLE_LOCAL_R
        : DRIVER_KNEE_POLE_LOCAL_R;
    if (upperLegLBone && lowerLegLBone && footLBone) {
      let shouldSolveLeftLeg = true;
      if (isShuttle) {
        upperLegLBone.getWorldPosition(scratchVecA);
        lowerLegLBone.getWorldPosition(scratchVecB);
        footLBone.getWorldPosition(scratchVecC);
        const legReach = scratchVecA.distanceTo(scratchVecB) + scratchVecB.distanceTo(scratchVecC);
        shouldSolveLeftLeg = scratchVecA.distanceTo(scratchLeftFootWorld) <= legReach * 1.15;
      }
      if (shouldSolveLeftLeg) {
        const poleLWorld = scratchVecH.copy(kneePoleLocalL).applyQuaternion(scratchQuatRootWorld);
        solveTwoBoneIK(
          upperLegLBone,
          lowerLegLBone,
          footLBone,
          scratchLeftFootWorld,
          poleLWorld,
          LEG_IK_MAX_REACH_RATIO
        );
      }
      const footLPitch = isBicycle
        ? 0.06 - Math.cos(this.gaitPhase) * 0.14 * bicyclePedalAmp
        : isShuttle
          ? 0.02
          : 0.1;
      this.applyWorldSpaceCharOrientation("footL", scratchQuatRootWorld, footLPitch, 0.06, 0);
    }
    if (upperLegRBone && lowerLegRBone && footRBone) {
      let shouldSolveRightLeg = true;
      if (isShuttle) {
        upperLegRBone.getWorldPosition(scratchVecA);
        lowerLegRBone.getWorldPosition(scratchVecB);
        footRBone.getWorldPosition(scratchVecC);
        const legReach = scratchVecA.distanceTo(scratchVecB) + scratchVecB.distanceTo(scratchVecC);
        shouldSolveRightLeg = scratchVecA.distanceTo(scratchRightFootWorld) <= legReach * 1.15;
      }
      if (shouldSolveRightLeg) {
        const poleRWorld = scratchVecH.copy(kneePoleLocalR).applyQuaternion(scratchQuatRootWorld);
        solveTwoBoneIK(
          upperLegRBone,
          lowerLegRBone,
          footRBone,
          scratchRightFootWorld,
          poleRWorld,
          LEG_IK_MAX_REACH_RATIO
        );
      }
      const footRPitch = isBicycle
        ? 0.06 + Math.cos(this.gaitPhase) * 0.14 * bicyclePedalAmp
        : isShuttle
          ? 0.02
          : 0.1;
      this.applyWorldSpaceCharOrientation("footR", scratchQuatRootWorld, footRPitch, -0.06, 0);
    }

    if (this.firstPersonHeadHidden) {
      this.applyFirstPersonHeadVisibility();
    }
    this.root.updateMatrixWorld(true);
  }

  private composeRideBicyclePose(speedMs: number): void {
    const phase = this.gaitPhase;
    const pedalAmp =
      speedMs >= STATIONARY_SPEED_THRESHOLD_MS ? clamp(speedMs / 1.5, 0.35, 1.0) : 0;
    const sway = Math.sin(phase) * 0.032 * pedalAmp;
    const cadenceBounce = Math.cos(phase * 2) * 0.008 * pedalAmp;

    this.hipsTargetOffsetM.set(
      -this.restHipsPos.x,
      SEAT_HIPS_TARGET_Y_M - this.restHipsPos.y + cadenceBounce,
      -this.restHipsPos.z
    );

    // Upright athletic commuter cycling torso lean
    const torsoPitch = 0.28;
    this.setEulerDelta("hips", torsoPitch * 0.48, sway * 0.3, sway * 0.4);
    this.setEulerDelta("abdomen", torsoPitch * 0.24, -sway * 0.25, -sway * 0.3);
    this.setEulerDelta("torso", torsoPitch * 0.18, -sway * 0.2, -sway * 0.2);
    this.setEulerDelta("chest", torsoPitch * 0.1, 0, 0);
    this.setEulerDelta("neck", -torsoPitch * 0.44, 0, -sway * 0.2);
    this.setEulerDelta("head", -torsoPitch * 0.5, 0, -sway * 0.3);

    // Live opposing 180-deg crank pedaling leg cycle driven by gaitPhase
    const pL = phase;
    const pR = phase + Math.PI;
    this.setEulerDelta("upperLegL", -0.88 - Math.sin(pL) * 0.4 * pedalAmp, 0.04, 0.05);
    this.setEulerDelta("upperLegR", -0.88 - Math.sin(pR) * 0.4 * pedalAmp, -0.04, -0.05);
    this.setKneeFlex("L", 0.96 + Math.sin(pL + 0.35) * 0.54 * pedalAmp);
    this.setKneeFlex("R", 0.96 + Math.sin(pR + 0.35) * 0.54 * pedalAmp);
    this.setEulerDelta("footL", 0.06 - Math.cos(pL) * 0.18 * pedalAmp, 0.04, 0);
    this.setEulerDelta("footR", 0.06 - Math.cos(pR) * 0.18 * pedalAmp, -0.04, 0);

    // Hands reaching forward cleanly onto swept bicycle handlebars
    this.setArmPose("L", -0.92, -0.06, 0.16);
    this.setArmPose("R", -0.92, 0.06, 0.16);
    this.setElbowFlex("L", 0.36);
    this.setElbowFlex("R", 0.36);
    this.setEulerDelta("handL", 0.08, 0, 0);
    this.setEulerDelta("handR", 0.08, 0, 0);
  }

  private composeSitShuttlePose(): void {
    const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
    const breath = Math.sin(t * 1.6);
    const rideSway = Math.sin(t * 0.85) * 0.015;
    const glanceYaw = Math.sin(t * 0.42) * 0.24 + Math.sin(t * 0.19 + 0.8) * 0.1;
    const glancePitch = Math.sin(t * 0.55) * 0.04;

    this.hipsTargetOffsetM.set(
      -this.restHipsPos.x,
      SEAT_HIPS_TARGET_Y_M - this.restHipsPos.y,
      -this.restHipsPos.z
    );

    // Upright relaxed passenger posture on shuttle bench
    this.setEulerDelta("hips", -0.02, 0, rideSway * 0.4);
    this.setEulerDelta("abdomen", 0.025 + breath * 0.01, rideSway * 0.3, rideSway * 0.35);
    this.setEulerDelta("torso", 0.03 + breath * 0.012, -rideSway * 0.2, -rideSway * 0.2);
    this.setEulerDelta("chest", 0.015 + breath * 0.014, 0, 0);

    // Gentle campus sightseeing glance turns while riding
    this.setEulerDelta("neck", -0.02 + glancePitch * 0.35, glanceYaw * 0.38, -rideSway * 0.4);
    this.setEulerDelta(
      "head",
      glancePitch * 0.65,
      glanceYaw * 0.62,
      Math.sin(t * 0.31) * 0.026
    );

    // Knees bent cleanly ~90 degrees with planted feet on shuttle floor
    this.setEulerDelta("upperLegL", -1.52, 0.05, 0.04);
    this.setEulerDelta("upperLegR", -1.52, -0.05, -0.04);
    this.setKneeFlex("L", 1.55);
    this.setKneeFlex("R", 1.55);
    this.setEulerDelta("footL", 0.02, 0.03, 0);
    this.setEulerDelta("footR", 0.02, -0.03, 0);

    // Hands resting comfortably on lap / grab rail
    this.setArmPose("L", -0.46 + breath * 0.012, 0.14, 0.05);
    this.setArmPose("R", -0.56 - breath * 0.012, -0.1, 0.08);
    this.setElbowFlex("L", 0.94 + breath * 0.015);
    this.setElbowFlex("R", 0.86 - breath * 0.015);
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
    // Deterministic per-instance phase & cadence offset prevents crowds from breathing in lockstep (ANM-06)
    const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
    const breath = Math.sin(t * 1.75);
    const weightShift = Math.sin(t * 0.58);
    const headGlanceY = Math.sin(t * 0.48) * 0.11 + Math.sin(t * 0.21 + 1.1) * 0.05;
    const headGlanceX = Math.sin(t * 0.78) * 0.025;

    this.hipsTargetOffsetM.set(
      weightShift * 0.015,
      breath * 0.0045 - Math.abs(weightShift) * 0.003,
      0
    );
    this.setEulerDelta("hips", 0.005, weightShift * 0.022, weightShift * 0.016);
    this.setEulerDelta("abdomen", breath * 0.01, -weightShift * 0.016, -weightShift * 0.011);
    this.setEulerDelta("torso", breath * 0.015, -weightShift * 0.006, -weightShift * 0.005);
    this.setEulerDelta("chest", breath * 0.02, 0, 0);
    this.setEulerDelta("shoulderL", 0, 0, -0.04 + breath * 0.012);
    this.setEulerDelta("shoulderR", 0, 0, 0.04 - breath * 0.012);
    this.setEulerDelta("neck", -breath * 0.009, headGlanceY * 0.35, 0);
    this.setEulerDelta("head", headGlanceX, headGlanceY * 0.65, Math.sin(t * 0.38) * 0.022);

    // Relaxed natural arms hanging beside hips with soft ~0.16 rad elbow bend
    this.setArmPose("L", breath * 0.018 + weightShift * 0.012, 0.02, 0.008 + breath * 0.008);
    this.setArmPose("R", -breath * 0.016 - weightShift * 0.012, -0.02, 0.008 + breath * 0.008);
    this.setElbowFlex("L", 0.16 + breath * 0.018);
    this.setElbowFlex("R", 0.16 - breath * 0.014);

    // Grounded natural standing stance with subtle weight-shift knee softness (no leg cycling)
    this.setEulerDelta("upperLegL", 0.015, 0.025, 0.018);
    this.setEulerDelta("upperLegR", -0.015, -0.025, -0.018);
    this.setKneeFlex("L", 0.035 + Math.max(0, weightShift) * 0.022);
    this.setKneeFlex("R", 0.035 + Math.max(0, -weightShift) * 0.022);
  }

  private composeLocomotionPose(speedMs: number): void {
    const phase = this.gaitPhase;
    const s = Math.sin(phase);
    const runBlend = clamp((speedMs - 4.2) / 3.4, 0, 1);
    // Smooth amplitude ramp from 0 at stationary threshold (0.14 m/s) up to full walk/run stride (ANM-02)
    const moveAmp = clamp((speedMs - STATIONARY_SPEED_THRESHOLD_MS) / 2.9, 0, 1);

    // Inverted-pendulum hip bounce (peaks at mid-stance, dips at heel-strike) + subtle pelvis twist
    const bounceAmp = lerp(0.025 * moveAmp, 0.064, runBlend);
    const baseDrop = lerp(0.011 * moveAmp, 0.044, runBlend);
    this.hipsTargetOffsetM.set(
      s * lerp(0.013 * moveAmp, 0.022, runBlend),
      Math.cos(phase * 2) * bounceAmp - baseDrop,
      0
    );

    const hipsYaw = -s * lerp(0.075 * moveAmp, 0.14, runBlend);
    const hipsRoll = s * lerp(0.026 * moveAmp, 0.048, runBlend);
    this.setEulerDelta("hips", lerp(0.018 * moveAmp, 0.06, runBlend), hipsYaw, hipsRoll);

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
    const thighAmp = lerp(0.54 * moveAmp, 0.92, runBlend);
    this.setEulerDelta("upperLegL", -s * thighAmp, 0, 0);
    this.setEulerDelta("upperLegR", s * thighAmp, 0, 0);

    // Realistic knee flexion ONLY during recovery/swing phase (always bends backward >= 0)
    const swingRecoveryL = Math.max(0, Math.cos(phase + 0.35));
    const swingRecoveryR = Math.max(0, -Math.cos(phase + 0.35));
    const kneePeak = lerp(0.84 * moveAmp, 1.48, runBlend);
    const stanceSoftL = 0.04 + Math.max(0, -s) * 0.08 * moveAmp;
    const stanceSoftR = 0.04 + Math.max(0, s) * 0.08 * moveAmp;
    this.setKneeFlex("L", stanceSoftL + swingRecoveryL * kneePeak);
    this.setKneeFlex("R", stanceSoftR + swingRecoveryR * kneePeak);

    // Ankle dorsiflexion on heel-strike & push-off plantarflexion
    const ankleAmp = lerp(0.18 * moveAmp, 0.28, runBlend);
    this.setEulerDelta("footL", -s * ankleAmp + swingRecoveryL * 0.14 * moveAmp, 0, 0);
    this.setEulerDelta("footR", s * ankleAmp + swingRecoveryR * 0.14 * moveAmp, 0, 0);

    // Opposing arm counter-swing hanging naturally beside torso with relaxed elbow bend
    const armAmp = lerp(0.46 * moveAmp, 0.94, runBlend);
    const armOutward = lerp(0.016, 0.06, runBlend);
    const forwardBias = runBlend * 0.12;
    this.setArmPose("L", s * armAmp - forwardBias, 0, armOutward);
    this.setArmPose("R", -s * armAmp - forwardBias, 0, armOutward);

    const baseElbow = lerp(0.16 + 0.2 * moveAmp, 1.18, runBlend);
    const elbowDyn = lerp(0.2 * moveAmp, 0.34, runBlend);
    this.setElbowFlex(
      "L",
      baseElbow + Math.max(0, -s) * elbowDyn - Math.max(0, s) * 0.08 * moveAmp
    );
    this.setElbowFlex(
      "R",
      baseElbow + Math.max(0, s) * elbowDyn - Math.max(0, -s) * 0.08 * moveAmp
    );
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
    const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
    const breath = Math.sin(t * 1.65);
    const sway = Math.sin(t * 0.48);
    const glanceY = Math.sin(t * 0.4) * 0.16;

    // Grounded pelvis drop at courtyard bench height (~0.47 m) with anchored root so feet never slide
    const benchDropY = -(this.restHipsHeightM - 0.47);
    this.hipsTargetOffsetM.set(0, benchDropY, -0.05);
    this.setEulerDelta("hips", -0.03, 0, 0);
    this.setEulerDelta("abdomen", 0.04 + breath * 0.01, sway * 0.02, sway * 0.012);
    this.setEulerDelta("torso", 0.055 + breath * 0.014, -sway * 0.01, -sway * 0.008);
    this.setEulerDelta("chest", 0.03 + breath * 0.018, 0, 0);
    this.setEulerDelta("neck", -0.035, glanceY * 0.42, 0);
    this.setEulerDelta(
      "head",
      -0.035 + Math.sin(t * 0.72) * 0.02,
      glanceY * 0.58,
      Math.sin(t * 0.32) * 0.025
    );

    // Relaxed seated knee/ankle alignment with level planted feet (zero sliding)
    this.setEulerDelta("upperLegL", -1.48, 0.07, 0.05);
    this.setEulerDelta("upperLegR", -1.48, -0.07, -0.05);
    this.setKneeFlex("L", 1.5);
    this.setKneeFlex("R", 1.5);
    this.setEulerDelta("footL", 0.02, 0.04, 0);
    this.setEulerDelta("footR", 0.02, -0.04, 0);

    // Relaxed forearms resting naturally above lap/thighs
    this.setArmPose("L", -0.44 + breath * 0.012, 0.12, 0.04);
    this.setArmPose("R", -0.42 - breath * 0.012, -0.12, 0.04);
    this.setElbowFlex("L", 0.9 + breath * 0.018);
    this.setElbowFlex("R", 0.86 - breath * 0.018);
  }

  private composePhoneGlancePose(speedMs: number): void {
    const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
    if (speedMs >= STATIONARY_SPEED_THRESHOLD_MS) {
      this.composeLocomotionPose(Math.min(speedMs, 3.2));
    } else {
      this.composeIdlePose();
    }

    // Gentle downward tilt toward phone held comfortably near chest
    this.setEulerDelta("neck", 0.18 + Math.sin(t * 0.95) * 0.018, -0.07, -0.025);
    this.setEulerDelta(
      "head",
      0.26 + Math.sin(t * 0.8) * 0.022,
      -0.12 + Math.sin(t * 0.52) * 0.03,
      -0.04
    );

    // Right forearm held comfortably near chest/sternum without outward elbow splay
    this.setEulerDelta("shoulderR", 0, 0.04, 0.02);
    this.setArmPose("R", -0.58 + Math.sin(t * 1.1) * 0.015, -0.24, 0.06);
    this.setElbowFlex("R", 1.68 + Math.sin(t * 1.3) * 0.025);
    this.setEulerDelta("handR", -0.16, 0.12, 0.06);
  }

  private composeConversePose(): void {
    const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
    const breath = Math.sin(t * 1.7);
    const weight = Math.sin(t * 0.52);

    // Periodic listening nod clusters + natural gaze micro-turns instead of metronomic waving
    const nodEnvelope = Math.max(0, Math.sin(t * 0.72 + 1.2));
    const nod = Math.sin(t * 3.2) * 0.055 * nodEnvelope;
    const gazeYaw = 0.04 + Math.sin(t * 0.55) * 0.07 + Math.sin(t * 0.23) * 0.035;
    const gazeRoll = Math.sin(t * 0.42) * 0.035;

    // Restrained single-hand emphasis cadence (right hand gestures calmly while left stays mostly relaxed)
    const gestureR = Math.pow(Math.max(0, Math.sin(t * 1.45)), 1.6);
    const leftRestShift = Math.max(0, Math.sin(t * 0.68 + 2.4)) * 0.16;

    this.hipsTargetOffsetM.set(weight * 0.016, breath * 0.004, 0);
    this.setEulerDelta("hips", 0.008, 0.08 + weight * 0.035, weight * 0.018);
    this.setEulerDelta("abdomen", 0.016 + breath * 0.008, -0.03 + weight * 0.018, -weight * 0.012);
    this.setEulerDelta("torso", 0.02 + breath * 0.01, -0.03 + gestureR * 0.025, 0);
    this.setEulerDelta("chest", 0.016 + breath * 0.012, -0.02 + gestureR * 0.02, 0);
    this.setEulerDelta("neck", nod * 0.42, gazeYaw * 0.4, 0);
    this.setEulerDelta("head", nod * 0.68 - 0.015, gazeYaw * 0.6, gazeRoll);

    // Relaxed standing conversational stance
    this.setEulerDelta("upperLegL", -0.03, 0.05, 0.025);
    this.setEulerDelta("upperLegR", 0.04, -0.06, -0.025);
    this.setKneeFlex("L", 0.06);
    this.setKneeFlex("R", 0.045);

    // Left arm stays mostly relaxed/poised; right hand provides restrained single-hand cadence at waist/chest level
    this.setArmPose("L", -0.14 - leftRestShift * 0.18, 0.08, 0.03 + leftRestShift * 0.03);
    this.setElbowFlex("L", 0.42 + leftRestShift * 0.24);
    this.setArmPose("R", -0.36 - gestureR * 0.18, -0.14, 0.05 + gestureR * 0.045);
    this.setElbowFlex("R", 1.08 + gestureR * 0.22);
  }

  private composeCarrySketchbookPose(speedMs: number): void {
    const t = this.idleTime * this.cadenceScale + this.phaseOffsetRad;
    if (speedMs >= STATIONARY_SPEED_THRESHOLD_MS) {
      this.composeLocomotionPose(Math.min(speedMs, 3.8));
    } else {
      this.composeIdlePose();
    }

    // Left forearm tucked snugly cradling architecture sketchbook folio at hip/rib height
    this.setEulerDelta("shoulderL", 0, -0.04, -0.04);
    this.setArmPose("L", -0.24 + Math.sin(t * 1.5) * 0.015, 0.14, 0.05);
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
