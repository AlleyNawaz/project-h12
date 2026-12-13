import * as THREE from "three";

export type ActorVisibilityReason =
  | "visible_in_frustum"
  | "offscreen_outside_frustum"
  | "hidden_by_schedule"
  | "budget_disabled"
  | "ancestor_hidden"
  | "unloaded_pending"
  | "load_failed"
  | "zero_meshes_or_invalid_bounds"
  | "occluded_distance";

export type PopulationActorKind =
  | "story_npc"
  | "scheduled_student"
  | "ambient_pedestrian";

export type PopulationLodTier = "near" | "mid" | "far";

export const ALL_ACTOR_VISIBILITY_REASONS: readonly ActorVisibilityReason[] = [
  "visible_in_frustum",
  "offscreen_outside_frustum",
  "hidden_by_schedule",
  "budget_disabled",
  "ancestor_hidden",
  "unloaded_pending",
  "load_failed",
  "zero_meshes_or_invalid_bounds",
  "occluded_distance",
];

export const DEFAULT_FOCAL_RADIUS_M = 65;
export const DEFAULT_CORRIDOR_RADIUS_M = 200;
export const DEFAULT_LOD_NEAR_M = 65;
export const DEFAULT_LOD_FAR_M = 95;
export const DEFAULT_LOD_HYSTERESIS_M = 6;
export const DEFAULT_MAX_RENDER_DISTANCE_M = 260;

/**
 * Opening arrival plaza & Scholar Avenue sightline bounds right ahead of default spawn `[224.43, 311.2]`.
 */
export const FOCAL_PLAZA_SIGHTLINE_BOUNDS = {
  minX: 204,
  maxX: 242,
  minZ: 272,
  maxZ: 314,
} as const;

export interface ActorPipelineRecord {
  actorId: string;
  kind: PopulationActorKind;
  modelUrl: string;
  position: [number, number, number];
  distanceToPlayerM: number;
  configured: boolean;
  instantiated: boolean;
  modelRequested: boolean;
  decoded: boolean;
  rigValid: boolean;
  sceneAttached: boolean;
  ancestorVisible: boolean;
  scheduleVisible: boolean;
  budgetEnabled: boolean;
  nearby60m: boolean;
  inCameraFrustum: boolean;
  renderedCandidate: boolean;
  meshCount: number;
  visibleMeshCount: number;
  entranceFadeAlpha: number;
  activity: string;
  lodTier: PopulationLodTier;
  reason: ActorVisibilityReason;
  errorMessage: string | null;
}

export interface CameraPipelineSnapshot {
  position: [number, number, number];
  forward: [number, number, number];
  fov: number;
}

export interface PopulationPipelineReport {
  configured: number;
  instantiated: number;
  modelRequested: number;
  decoded: number;
  rigValid: number;
  sceneAttached: number;
  scheduleVisible: number;
  budgetEnabled: number;
  nearby60m: number;
  inCameraFrustum: number;
  renderedCandidates: number;
  loadedNearby60m: number;
  loadedStoryNpcs: number;
  failedCount: number;
  pendingCount: number;
  distinctNearbyActivities: number;
  reasonBreakdown: Record<ActorVisibilityReason, number>;
  cameraSnapshot: CameraPipelineSnapshot | null;
  timeOfDayHours: number;
  presetFloorMet: boolean;
  actors: readonly ActorPipelineRecord[];
}

export interface FocalReadinessResult {
  ok: boolean;
  storyReady: number;
  storyFailed: number;
  pedestriansReady: number;
  pedestriansFailed: number;
  timedOut: boolean;
  failedUrls: string[];
  errors: string[];
}

export interface ObjectRenderabilityInspection {
  sceneAttached: boolean;
  ancestorVisible: boolean;
  hasValidScale: boolean;
  meshCount: number;
  skinnedMeshCount: number;
  visibleMeshCount: number;
  visibleSkinnedMeshCount: number;
  hasFiniteBounds: boolean;
  worldBoxHeightM: number;
  rigValid: boolean;
  inCameraFrustum: boolean;
  renderedCandidate: boolean;
  reason: ActorVisibilityReason;
}

export interface BudgetCandidate {
  readonly index: number;
  readonly actorId: string;
  readonly isScheduled: boolean;
  readonly isLoaded: boolean;
  readonly scheduleVisible: boolean;
  readonly distanceToPlayerM: number;
  readonly inFocalSightline: boolean;
  readonly inCorridor200m: boolean;
  readonly previouslyEnabled: boolean;
}

export interface BudgetSelectionOptions {
  readonly maxActiveCount: number;
  readonly protectedActorId?: string | null;
  readonly focalRadiusM?: number;
  readonly hysteresisMarginM?: number;
}

export interface BudgetSelectionResult {
  readonly selectedIndices: ReadonlySet<number>;
  readonly orderedIndices: readonly number[];
  readonly focalFloorTarget: number;
  readonly focalSelectedCount: number;
  readonly focalFloorMet: boolean;
}

export interface ClassifyActorReasonInput {
  readonly decoded: boolean;
  readonly rigValid: boolean;
  readonly sceneAttached: boolean;
  readonly ancestorVisible: boolean;
  readonly scheduleVisible: boolean;
  readonly budgetEnabled: boolean;
  readonly meshCount: number;
  readonly visibleMeshCount: number;
  readonly visibleSkinnedMeshCount?: number;
  readonly hasFiniteBounds: boolean;
  readonly inCameraFrustum: boolean;
  readonly hasCamera: boolean;
  readonly distanceToPlayerM: number;
  readonly errorMessage: string | null;
  readonly maxRenderDistanceM?: number;
}

const MIN_HUMANOID_HEIGHT_M = 0.2;
const MAX_HUMANOID_HEIGHT_M = 3.5;
const MIN_VALID_WORLD_SCALE = 1e-4;

function extractMatrixWorldScaleValid(matrixWorld: THREE.Matrix4): boolean {
  const e = matrixWorld.elements;
  const sx = Math.hypot(e[0] ?? 0, e[1] ?? 0, e[2] ?? 0);
  const sy = Math.hypot(e[4] ?? 0, e[5] ?? 0, e[6] ?? 0);
  const sz = Math.hypot(e[8] ?? 0, e[9] ?? 0, e[10] ?? 0);
  return (
    Number.isFinite(sx) &&
    Number.isFinite(sy) &&
    Number.isFinite(sz) &&
    sx > MIN_VALID_WORLD_SCALE &&
    sy > MIN_VALID_WORLD_SCALE &&
    sz > MIN_VALID_WORLD_SCALE
  );
}
const scratchBox = new THREE.Box3();
const scratchMeshBox = new THREE.Box3();
const scratchTightBox = new THREE.Box3();
const scratchVertex = new THREE.Vector3();
const scratchProjScreenMatrix = new THREE.Matrix4();
const scratchFrustum = new THREE.Frustum();
const scratchCamPos = new THREE.Vector3();
const scratchCamDir = new THREE.Vector3();

function isFiniteVec3(v: THREE.Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function isFiniteNonEmptyBox(box: THREE.Box3): boolean {
  return !box.isEmpty() && isFiniteVec3(box.min) && isFiniteVec3(box.max);
}

function isVisibleUpToRoot(node: THREE.Object3D, stopAt: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = node;
  while (cur !== null) {
    if (!cur.visible) return false;
    if (cur === stopAt) return true;
    cur = cur.parent;
  }
  return true;
}

/**
 * Computes tight world-space bounds directly from mesh vertices (including skinned vertex poses)
 * when a mesh's frustum-culling boundingBox has been padded beyond physical character dimensions.
 */
function expandTightMeshWorldBounds(mesh: THREE.Mesh, outBox: THREE.Box3): void {
  const posAttr = mesh.geometry?.getAttribute("position");
  if (!posAttr || posAttr.count === 0) return;

  // Sample up to ~256 vertices evenly to keep worst-case diagnostic scans fast while preserving exact bounds
  const stride = Math.max(1, Math.floor(posAttr.count / 256));
  const skinned = mesh instanceof THREE.SkinnedMesh ? mesh : null;

  for (let i = 0; i < posAttr.count; i += stride) {
    if (skinned) {
      skinned.getVertexPosition(i, scratchVertex);
    } else {
      scratchVertex.fromBufferAttribute(posAttr, i);
    }
    scratchVertex.applyMatrix4(mesh.matrixWorld);
    if (isFiniteVec3(scratchVertex)) {
      outBox.expandByPoint(scratchVertex);
    }
  }

  // Always include final vertex for deterministic endpoint coverage
  const lastIdx = posAttr.count - 1;
  if (lastIdx > 0 && lastIdx % stride !== 0) {
    if (skinned) {
      skinned.getVertexPosition(lastIdx, scratchVertex);
    } else {
      scratchVertex.fromBufferAttribute(posAttr, lastIdx);
    }
    scratchVertex.applyMatrix4(mesh.matrixWorld);
    if (isFiniteVec3(scratchVertex)) {
      outBox.expandByPoint(scratchVertex);
    }
  }
}

export function createEmptyReasonBreakdown(): Record<ActorVisibilityReason, number> {
  return {
    visible_in_frustum: 0,
    offscreen_outside_frustum: 0,
    hidden_by_schedule: 0,
    budget_disabled: 0,
    ancestor_hidden: 0,
    unloaded_pending: 0,
    load_failed: 0,
    zero_meshes_or_invalid_bounds: 0,
    occluded_distance: 0,
  };
}

export function buildCameraFrustum(camera: THREE.Camera): THREE.Frustum {
  camera.updateMatrixWorld(true);
  if (camera instanceof THREE.PerspectiveCamera || camera instanceof THREE.OrthographicCamera) {
    camera.updateProjectionMatrix();
  }
  scratchProjScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  return new THREE.Frustum().setFromProjectionMatrix(scratchProjScreenMatrix);
}

export function captureCameraSnapshot(camera: THREE.Camera): CameraPipelineSnapshot {
  camera.updateMatrixWorld(true);
  camera.getWorldPosition(scratchCamPos);
  camera.getWorldDirection(scratchCamDir);
  const fov = camera instanceof THREE.PerspectiveCamera ? camera.fov : 0;
  return {
    position: [scratchCamPos.x, scratchCamPos.y, scratchCamPos.z],
    forward: [scratchCamDir.x, scratchCamDir.y, scratchCamDir.z],
    fov,
  };
}

export function isPointInFocalPlazaSightline(x: number, z: number): boolean {
  return (
    x >= FOCAL_PLAZA_SIGHTLINE_BOUNDS.minX &&
    x <= FOCAL_PLAZA_SIGHTLINE_BOUNDS.maxX &&
    z >= FOCAL_PLAZA_SIGHTLINE_BOUNDS.minZ &&
    z <= FOCAL_PLAZA_SIGHTLINE_BOUNDS.maxZ
  );
}

/**
 * Returns the minimum focal near-field adult floor expected for a given pedestrian budget preset.
 * Low (4..11) -> >= 4, Medium (12..23) -> >= 8, High+ (24+) -> >= 12.
 */
export function getPresetFocalFloor(maxActiveCount: number): number {
  const safeBudget = Math.max(0, Math.floor(maxActiveCount));
  if (safeBudget >= 24) return 12;
  if (safeBudget >= 12) return Math.min(safeBudget, 8);
  if (safeBudget >= 4) return 4;
  return safeBudget;
}

/**
 * Classifies an actor's LOD tier with hysteresis so actors near tier boundaries do not flicker.
 */
export function classifyPopulationLodTier(
  distanceToPlayerM: number,
  previousTier?: PopulationLodTier
): PopulationLodTier {
  if (!Number.isFinite(distanceToPlayerM)) return "far";
  if (previousTier === "near") {
    if (distanceToPlayerM <= DEFAULT_LOD_NEAR_M + DEFAULT_LOD_HYSTERESIS_M) return "near";
    return distanceToPlayerM <= DEFAULT_LOD_FAR_M ? "mid" : "far";
  }
  if (previousTier === "far") {
    if (distanceToPlayerM >= DEFAULT_LOD_FAR_M - DEFAULT_LOD_HYSTERESIS_M) return "far";
    return distanceToPlayerM <= DEFAULT_LOD_NEAR_M ? "near" : "mid";
  }
  if (distanceToPlayerM <= DEFAULT_LOD_NEAR_M) return "near";
  if (distanceToPlayerM <= DEFAULT_LOD_FAR_M) return "mid";
  return "far";
}

/**
 * Verifies that a SkinnedMesh has valid vertex skinning attributes, a bound skeleton (>= 4 bones
 * with matching boneInverses), and finite bind matrices so unbound/synthetic SkinnedMesh shells
 * with cached bounding boxes cannot pass rig-validity or renderability checks.
 */
export function isValidBoundSkinnedMesh(mesh: THREE.SkinnedMesh): boolean {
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
  if (!mesh.bindMatrix || !mesh.bindMatrixInverse) {
    return false;
  }
  const bm = mesh.bindMatrix.elements;
  const bmi = mesh.bindMatrixInverse.elements;
  for (let i = 0; i < 16; i += 1) {
    if (!Number.isFinite(bm[i]) || !Number.isFinite(bmi[i])) {
      return false;
    }
  }

  let hasPositiveWeight = false;
  const checkCount = Math.min(swAttr.count, 32);
  for (let i = 0; i < checkCount; i += 1) {
    const sum = swAttr.getX(i) + swAttr.getY(i) + swAttr.getZ(i) + swAttr.getW(i);
    if (Number.isFinite(sum) && sum > 1e-4) {
      hasPositiveWeight = true;
      break;
    }
  }
  return hasPositiveWeight;
}

/**
 * Lightweight per-frame honesty check verifying that `root` reaches `sceneRoot` with visible
 * ancestry and at least one visible bound SkinnedMesh (not merely static accessory meshes).
 */
export function hasLoadedVisibleMeshHierarchy(
  root: THREE.Object3D,
  sceneRoot: THREE.Object3D
): boolean {
  let attached = false;
  let cur: THREE.Object3D | null = root;
  while (cur !== null) {
    if (!cur.visible) return false;
    if (cur === sceneRoot) {
      attached = true;
      break;
    }
    cur = cur.parent;
  }
  if (!attached) return false;

  const stack: THREE.Object3D[] = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (!node.visible) continue;
    if (node instanceof THREE.SkinnedMesh && isValidBoundSkinnedMesh(node)) {
      return true;
    }
    for (let i = 0; i < node.children.length; i += 1) {
      stack.push(node.children[i]!);
    }
  }
  return false;
}

/**
 * Independently walks a Three.js actor root to verify scene attachment, ancestor visibility,
 * non-zero finite world scale, Mesh/SkinnedMesh count, finite non-empty humanoid world Box3 bounds
 * (`0.2 m < height < 3.5 m`), and camera frustum intersection when a camera/frustum is provided.
 *
 * An empty `THREE.Group` with `visible = true` strictly returns `rigValid: false, renderedCandidate: false,
 * reason: "zero_meshes_or_invalid_bounds"`.
 */
export function inspectObjectRenderability(
  root: THREE.Object3D,
  sceneRoot: THREE.Object3D,
  cameraOrFrustum?: THREE.Camera | THREE.Frustum
): ObjectRenderabilityInspection {
  let sceneAttached = false;
  let ancestorVisible = true;

  let cur: THREE.Object3D | null = root;
  while (cur !== null) {
    if (!cur.visible) {
      ancestorVisible = false;
    }
    if (cur === sceneRoot) {
      sceneAttached = true;
      break;
    }
    cur = cur.parent;
  }

  // Ensure ancestor chain and descendant transforms are current before reading world scale & bounds
  root.updateWorldMatrix(true, true);

  const hasValidScale = extractMatrixWorldScaleValid(root.matrixWorld);

  let meshCount = 0;
  let skinnedMeshCount = 0;
  let visibleMeshCount = 0;
  let visibleSkinnedMeshCount = 0;
  let anySkinnedMeshHasValidScale = false;

  scratchBox.makeEmpty();
  const skinnedMeshesForTightFallback: THREE.SkinnedMesh[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const posAttr = obj.geometry?.getAttribute("position");
    if (!posAttr || posAttr.count === 0) return;

    meshCount += 1;
    const locallyVisible = isVisibleUpToRoot(obj, root);
    const meshIsVisible = ancestorVisible && locallyVisible;
    if (meshIsVisible) {
      visibleMeshCount += 1;
    }

    if (!(obj instanceof THREE.SkinnedMesh)) {
      return;
    }
    if (!isValidBoundSkinnedMesh(obj)) {
      return;
    }

    skinnedMeshCount += 1;
    if (meshIsVisible) {
      visibleSkinnedMeshCount += 1;
    }

    const meshScaleOk = extractMatrixWorldScaleValid(obj.matrixWorld);
    if (!meshScaleOk) return;
    anySkinnedMeshHasValidScale = true;

    skinnedMeshesForTightFallback.push(obj);

    if (obj.boundingBox && isFiniteNonEmptyBox(obj.boundingBox)) {
      scratchMeshBox.copy(obj.boundingBox).applyMatrix4(obj.matrixWorld);
      if (isFiniteNonEmptyBox(scratchMeshBox)) {
        scratchBox.union(scratchMeshBox);
      }
    } else {
      obj.computeBoundingBox();
      if (obj.boundingBox && isFiniteNonEmptyBox(obj.boundingBox)) {
        scratchMeshBox.copy(obj.boundingBox).applyMatrix4(obj.matrixWorld);
        if (isFiniteNonEmptyBox(scratchMeshBox)) {
          scratchBox.union(scratchMeshBox);
        }
      }
    }
  });

  let worldBoxHeightM = isFiniteNonEmptyBox(scratchBox) ? scratchBox.max.y - scratchBox.min.y : 0;

  // If padded SkinnedMesh frustum-culling bounds exceed MAX_HUMANOID_HEIGHT_M (or appear empty),
  // compute tight bound-SkinnedMesh vertex world bounds to measure true physical character height.
  if (
    skinnedMeshesForTightFallback.length > 0 &&
    (!isFiniteNonEmptyBox(scratchBox) || worldBoxHeightM >= MAX_HUMANOID_HEIGHT_M)
  ) {
    scratchTightBox.makeEmpty();
    for (let i = 0; i < skinnedMeshesForTightFallback.length; i += 1) {
      expandTightMeshWorldBounds(skinnedMeshesForTightFallback[i]!, scratchTightBox);
    }
    if (isFiniteNonEmptyBox(scratchTightBox)) {
      scratchBox.copy(scratchTightBox);
      worldBoxHeightM = scratchBox.max.y - scratchBox.min.y;
    }
  }

  const effectiveValidScale = hasValidScale && skinnedMeshCount > 0 && anySkinnedMeshHasValidScale;
  const hasFiniteBounds =
    effectiveValidScale &&
    skinnedMeshCount > 0 &&
    isFiniteNonEmptyBox(scratchBox) &&
    Number.isFinite(worldBoxHeightM) &&
    worldBoxHeightM > MIN_HUMANOID_HEIGHT_M &&
    worldBoxHeightM < MAX_HUMANOID_HEIGHT_M;

  const rigValid =
    effectiveValidScale &&
    meshCount > 0 &&
    skinnedMeshCount > 0 &&
    hasFiniteBounds;

  let inCameraFrustum = false;
  if (cameraOrFrustum && hasFiniteBounds) {
    if (cameraOrFrustum instanceof THREE.Frustum) {
      inCameraFrustum = cameraOrFrustum.intersectsBox(scratchBox);
    } else {
      cameraOrFrustum.updateMatrixWorld(true);
      if (
        cameraOrFrustum instanceof THREE.PerspectiveCamera ||
        cameraOrFrustum instanceof THREE.OrthographicCamera
      ) {
        cameraOrFrustum.updateProjectionMatrix();
      }
      scratchProjScreenMatrix.multiplyMatrices(
        cameraOrFrustum.projectionMatrix,
        cameraOrFrustum.matrixWorldInverse
      );
      scratchFrustum.setFromProjectionMatrix(scratchProjScreenMatrix);
      inCameraFrustum = scratchFrustum.intersectsBox(scratchBox);
    }
  }

  const renderedCandidate =
    rigValid &&
    sceneAttached &&
    ancestorVisible &&
    hasFiniteBounds &&
    skinnedMeshCount > 0 &&
    visibleSkinnedMeshCount > 0;

  let reason: ActorVisibilityReason;
  if (!sceneAttached || !rigValid || meshCount === 0 || !hasFiniteBounds) {
    reason = "zero_meshes_or_invalid_bounds";
  } else if (!ancestorVisible || visibleSkinnedMeshCount === 0) {
    reason = "ancestor_hidden";
  } else if (cameraOrFrustum) {
    reason = inCameraFrustum ? "visible_in_frustum" : "offscreen_outside_frustum";
  } else {
    reason = "offscreen_outside_frustum";
  }

  return {
    sceneAttached,
    ancestorVisible,
    hasValidScale: effectiveValidScale,
    meshCount,
    skinnedMeshCount,
    visibleMeshCount,
    visibleSkinnedMeshCount,
    hasFiniteBounds,
    worldBoxHeightM,
    rigValid,
    inCameraFrustum,
    renderedCandidate,
    reason,
  };
}

/**
 * Classifies a complete 12-stage actor pipeline record into a single authoritative visibility reason.
 */
export function classifyActorReason(input: ClassifyActorReasonInput): ActorVisibilityReason {
  if (!input.decoded) {
    return input.errorMessage !== null ? "load_failed" : "unloaded_pending";
  }
  if (!input.sceneAttached || !input.rigValid || input.meshCount === 0 || !input.hasFiniteBounds) {
    return "zero_meshes_or_invalid_bounds";
  }
  if (!input.budgetEnabled) {
    return "budget_disabled";
  }
  if (!input.scheduleVisible) {
    return "hidden_by_schedule";
  }
  if (
    !input.ancestorVisible ||
    input.visibleMeshCount === 0 ||
    (input.visibleSkinnedMeshCount !== undefined && input.visibleSkinnedMeshCount === 0)
  ) {
    return "ancestor_hidden";
  }
  const maxRenderDistanceM = input.maxRenderDistanceM ?? DEFAULT_MAX_RENDER_DISTANCE_M;
  if (input.distanceToPlayerM > maxRenderDistanceM) {
    return "occluded_distance";
  }
  if (input.hasCamera && input.inCameraFrustum) {
    return "visible_in_frustum";
  }
  return "offscreen_outside_frustum";
}

function isProtectedCandidate(actorId: string, protectedActorId: string | null | undefined): boolean {
  if (!protectedActorId) return false;
  if (actorId === protectedActorId) return true;
  if (actorId === `ped:${protectedActorId}`) return true;
  if (actorId === `story:${protectedActorId}`) return true;
  return false;
}

/**
 * Selects which pedestrian pool slots are budget-enabled by prioritizing:
 * 1. Protected active conversation/focal actor (`POP-05`),
 * 2. Closest loaded focal plaza/sightline actors within `focalRadiusM` (default 65 m),
 *    enforcing Low >= 4, Medium >= 8, High >= 12 focal floors when budget allows (`POP-02`, `POP-03`, `PERF-08`),
 * 3. Continuous route coverage along the active 200 m player corridor (`POP-04`),
 * 4. Distant background slots with boundary hysteresis so actors do not flicker.
 */
export function selectBudgetedIndices(
  candidates: readonly BudgetCandidate[],
  options: BudgetSelectionOptions
): BudgetSelectionResult {
  const maxActiveCount = Math.max(0, Math.min(candidates.length, Math.floor(options.maxActiveCount)));
  const focalRadiusM = options.focalRadiusM ?? DEFAULT_FOCAL_RADIUS_M;
  const hysteresisMarginM = options.hysteresisMarginM ?? DEFAULT_LOD_HYSTERESIS_M;
  const protectedActorId = options.protectedActorId ?? null;
  const focalFloorTarget = getPresetFocalFloor(maxActiveCount);

  if (maxActiveCount === 0 || candidates.length === 0) {
    return {
      selectedIndices: new Set<number>(),
      orderedIndices: [],
      focalFloorTarget,
      focalSelectedCount: 0,
      focalFloorMet: focalFloorTarget === 0,
    };
  }

  interface ScoredCandidate {
    readonly candidate: BudgetCandidate;
    readonly tier: number;
    readonly effectiveDist: number;
    readonly isFocal: boolean;
  }

  const scored: ScoredCandidate[] = candidates.map((c) => {
    const protectedMatch = isProtectedCandidate(c.actorId, protectedActorId);
    const effectiveFocalLimit = c.previouslyEnabled
      ? focalRadiusM + hysteresisMarginM
      : focalRadiusM;
    const isFocal = c.distanceToPlayerM <= effectiveFocalLimit;
    const effectiveDist = Math.max(
      0,
      c.distanceToPlayerM - (c.previouslyEnabled ? hysteresisMarginM : 0)
    );

    let tier: number;
    if (protectedMatch) {
      tier = 0;
    } else if (c.scheduleVisible && isFocal) {
      // Sightline plaza actors inside [204..242, 272..314] or very close (< 35m) lead Tier 1
      tier = c.inFocalSightline ? 1 : 2;
    } else if (c.scheduleVisible && c.inCorridor200m) {
      tier = 3;
    } else if (c.scheduleVisible) {
      tier = 4;
    } else {
      tier = 5;
    }

    return {
      candidate: c,
      tier,
      effectiveDist,
      isFocal: c.distanceToPlayerM <= focalRadiusM,
    };
  });

  scored.sort((a, b) => {
    // Tier 0 (protected conversation actor) always wins regardless of load state or distance
    if (a.tier === 0 || b.tier === 0) {
      if (a.tier !== b.tier) return a.tier - b.tier;
    }

    // Prefer loaded rigs over failed/pending rigs within visible tiers so failed slots never steal budget
    if (a.tier <= 4 && b.tier <= 4 && a.candidate.isLoaded !== b.candidate.isLoaded) {
      return a.candidate.isLoaded ? -1 : 1;
    }

    // Primary priority tier (focal sightline -> focal 65m -> corridor 200m -> distant -> hidden)
    if (a.tier !== b.tier) return a.tier - b.tier;

    // Within the same tier, prefer closer actors (with hysteresis margin)
    if (Math.abs(a.effectiveDist - b.effectiveDist) > 1e-4) {
      return a.effectiveDist - b.effectiveDist;
    }

    // Stable deterministic tie-breaker by slot index
    return a.candidate.index - b.candidate.index;
  });

  const selectedIndices = new Set<number>();
  const orderedIndices: number[] = [];
  let focalSelectedCount = 0;

  for (let i = 0; i < maxActiveCount; i += 1) {
    const entry = scored[i]!;
    selectedIndices.add(entry.candidate.index);
    orderedIndices.push(entry.candidate.index);
    if (entry.isFocal && entry.candidate.scheduleVisible) {
      focalSelectedCount += 1;
    }
  }

  return {
    selectedIndices,
    orderedIndices,
    focalFloorTarget,
    focalSelectedCount,
    focalFloorMet: focalSelectedCount >= focalFloorTarget,
  };
}
