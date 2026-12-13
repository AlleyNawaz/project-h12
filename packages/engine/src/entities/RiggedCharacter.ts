import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export type CharacterActionState =
  | "idle"
  | "walk"
  | "run"
  | "jump"
  | "crouch"
  | "wave"
  | "punch"
  | "dodge"
  | "down";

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
  currentDeltaChar: THREE.Quaternion;
  targetDeltaChar: THREE.Quaternion;
}

const sharedLoader = new GLTFLoader();
const templateCache = new Map<string, Promise<THREE.Group>>();

// Desired relaxed downward arm directions in character rest space (+X left, +Y up, +Z forward)
const RELAXED_ARM_DIR_L = new THREE.Vector3(0.28, -0.958, 0.05).normalize();
const RELAXED_ARM_DIR_R = new THREE.Vector3(-0.28, -0.958, 0.05).normalize();
const IDENTITY_QUAT = new THREE.Quaternion();

// Pre-allocated scratch math objects (zero per-frame heap allocations during update)
const scratchEuler = new THREE.Euler(0, 0, 0, "YXZ");
const scratchQuatA = new THREE.Quaternion();
const scratchQuatB = new THREE.Quaternion();
const scratchQuatHipsInv = new THREE.Quaternion();
const scratchVecA = new THREE.Vector3();
const scratchVecB = new THREE.Vector3();

function normalizeBoneName(name: string): string {
  return name.toLowerCase().replace(/[._\-\s]/g, "");
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Repairs any NaN or zero-sum skinWeight entries on SkinnedMesh geometries
 * (e.g. unweighted waist/belt vertices in Quaternius woman_adventurer.glb)
 * so Box3 bounds and GPU skinning remain valid across all 10 character GLBs.
 */
function sanitizeTemplateSkinnedMeshes(template: THREE.Group): void {
  template.traverse((obj) => {
    if (!(obj instanceof THREE.SkinnedMesh)) return;
    const swAttr = obj.geometry.getAttribute("skinWeight");
    const siAttr = obj.geometry.getAttribute("skinIndex");
    if (!swAttr || !siAttr) return;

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
      obj.geometry.computeBoundingBox();
      obj.geometry.computeBoundingSphere();
    }
  });
}

function loadCharacterTemplate(modelUrl: string): Promise<THREE.Group> {
  const existing = templateCache.get(modelUrl);
  if (existing) return existing;

  const loadPromise = sharedLoader
    .loadAsync(modelUrl)
    .then((gltf) => {
      sanitizeTemplateSkinnedMeshes(gltf.scene);
      return gltf.scene;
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
 * Rigged CC0 humanoid character powered by real SkinnedMesh GLBs and
 * smooth character-space procedural bone blending across all locomotion & action states.
 */
export class RiggedCharacter {
  public readonly root = new THREE.Group();

  private readonly targetHeightM: number;
  private currentModelUrl: string;
  private loadGeneration = 0;
  private disposed = false;

  private modelWrapper: THREE.Group | null = null;
  private instanceMaterials: THREE.Material[] = [];

  private readonly restQuaternions = new Map<string, THREE.Quaternion>();
  private readonly bindings = new Map<RigBoneKey, BoneBinding>();

  // Arm rest-drop rotations computed dynamically from measured UpperArm -> LowerArm bone direction
  private readonly armDropCharL = new THREE.Quaternion();
  private readonly armDropCharR = new THREE.Quaternion();

  // Whole-body pelvis translation bone (uses Root when UpperLegs are siblings of Hips, e.g. woman_* rigs)
  private translationBone: THREE.Bone | null = null;
  private legsAttachedToHips = true;
  private restHipsHeightM = 0.9;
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
  private dodgeDirection: 1 | -1 = 1;

  public constructor(modelUrl: string, targetHeightM = 1.78) {
    this.targetHeightM = clamp(targetHeightM, 1.0, 2.4);
    this.currentModelUrl = modelUrl;
    this.root.name = "RiggedCharacterRoot";
    this.beginLoad(modelUrl);
  }

  public isLoaded(): boolean {
    return this.modelWrapper !== null;
  }

  public getModelUrl(): string {
    return this.currentModelUrl;
  }

  public getActionState(): CharacterActionState {
    return this.activeState;
  }

  public resetActionTimer(): void {
    this.stateTime = 0;
    this.dodgeDirection = this.dodgeDirection === 1 ? -1 : 1;
  }

  public swapModel(newModelUrl: string): void {
    if (this.disposed) return;
    if (newModelUrl === this.currentModelUrl && this.modelWrapper !== null) return;
    this.currentModelUrl = newModelUrl;
    this.beginLoad(newModelUrl);
  }

  /**
   * Advances procedural skeletal animation with smooth damped blending across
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

    // Smooth locomotion speed for fluid acceleration/deceleration transitions
    const speedBlend = 1 - Math.exp(-12 * clampedDt);
    this.smoothedSpeedMs += (safeSpeed - this.smoothedSpeedMs) * speedBlend;

    const resolvedState = this.resolveState(this.smoothedSpeedMs, grounded, crouching, actionOverride);
    if (resolvedState !== this.activeState) {
      this.activeState = resolvedState;
      this.stateTime = 0;
    }

    this.idleTime += clampedDt;
    this.stateTime += clampedDt;

    // Stride frequency matched directly to ground speed (freq = speedMs * 2.15)
    if (safeSpeed > 0.12 && grounded && resolvedState !== "down") {
      const freq = safeSpeed * 2.15;
      this.gaitPhase = (this.gaitPhase + clampedDt * freq) % (Math.PI * 2);
    }

    if (!this.modelWrapper) return;

    this.evaluateTargetPose(resolvedState, this.smoothedSpeedMs, crouching);

    // Faster slerp responsiveness for crisp combat strikes & jumps; silky damping for locomotion/idle
    const blendRate =
      resolvedState === "punch" || resolvedState === "dodge"
        ? 22
        : resolvedState === "jump"
          ? 16
          : 13;
    const alpha = clampedDt > 0 ? 1 - Math.exp(-blendRate * clampedDt) : 1;
    this.applyBlendedPose(alpha);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadGeneration += 1;
    this.clearMountedModel();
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
    loadCharacterTemplate(modelUrl)
      .then((template) => {
        if (this.disposed || generation !== this.loadGeneration) return;
        this.mountTemplate(template);
      })
      .catch((error: unknown) => {
        if (this.disposed || generation !== this.loadGeneration) return;
        console.warn(`[RiggedCharacter] Failed to load "${modelUrl}":`, error);
      });
  }

  private clearMountedModel(): void {
    if (this.modelWrapper) {
      this.root.remove(this.modelWrapper);
      this.modelWrapper = null;
    }
    // Dispose ONLY per-instance cloned materials; geometries & textures remain owned by the shared template cache
    for (const mat of this.instanceMaterials) {
      mat.dispose();
    }
    this.instanceMaterials = [];
    this.bindings.clear();
    this.restQuaternions.clear();
    this.translationBone = null;
  }

  /**
   * Clones the cached template via SkeletonUtils.clone, normalizes exact metric height & grounding
   * on an isolated wrapper before attaching to `this.root`, caches rest quaternions, and computes
   * natural relaxed arm-drop quaternions from actual bone vectors so characters never show T-pose.
   */
  private mountTemplate(template: THREE.Group): void {
    this.clearMountedModel();

    const clone = SkeletonUtils.clone(template);
    const wrapper = new THREE.Group();
    wrapper.name = "RiggedCharacterNormalized";
    wrapper.add(clone);

    const newMaterials: THREE.Material[] = [];
    const allBones: THREE.Bone[] = [];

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

      this.restQuaternions.set(key, restLocalQuat.clone());
      this.bindings.set(key, {
        key,
        bone,
        restLocalQuat,
        restWorldQuat,
        restWorldQuatInv,
        currentDeltaChar: new THREE.Quaternion(),
        targetDeltaChar: new THREE.Quaternion(),
      });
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
    // so vertical bounce, crouch, dodge, and knockdown move torso and legs cleanly as one pelvis!
    const rootBone = allBones.find((b) => normalizeBoneName(b.name) === "root") ?? null;
    this.translationBone = rootBone ?? hipsBinding?.bone ?? null;

    if (hipsBinding) {
      hipsBinding.bone.getWorldPosition(scratchVecA);
      this.restHipsHeightM =
        Number.isFinite(scratchVecA.y) && scratchVecA.y > 0.3 ? scratchVecA.y : 0.9;
    } else {
      this.restHipsHeightM = 0.9;
    }

    if (this.translationBone) {
      this.translationRestLocalPos.copy(this.translationBone.position);
      const transParent = this.translationBone.parent;
      if (transParent) {
        transParent.getWorldQuaternion(this.translationParentWorldQuatInv).invert();
        transParent.getWorldScale(this.translationParentWorldScale);
        if (Math.abs(this.translationParentWorldScale.x) < 1e-5) this.translationParentWorldScale.x = 1;
        if (Math.abs(this.translationParentWorldScale.y) < 1e-5) this.translationParentWorldScale.y = 1;
        if (Math.abs(this.translationParentWorldScale.z) < 1e-5) this.translationParentWorldScale.z = 1;
      } else {
        this.translationParentWorldQuatInv.identity();
        this.translationParentWorldScale.set(1, 1, 1);
      }
    }

    // Compute relaxed arm-drop rotations directly from measured UpperArm -> LowerArm bone directions
    this.computeArmDropQuaternions();

    this.instanceMaterials = newMaterials;
    this.modelWrapper = wrapper;
    this.hipsCurrentOffsetM.set(0, 0, 0);
    this.hipsTargetOffsetM.set(0, 0, 0);

    // Immediately snap to the active relaxed pose before mounting so zero T-pose frame ever renders
    this.evaluateTargetPose(this.activeState, this.smoothedSpeedMs, this.activeState === "crouch");
    this.applyBlendedPose(1.0);

    this.root.add(wrapper);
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
