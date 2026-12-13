import * as THREE from "three";
import {
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  type CharacterActionState,
  type CharacterModelKey,
} from "./RiggedCharacter";
import type { MountedSeatTargets, RiderDiagnosticSnapshot } from "./rider/RiderSeatContract";

export type PlayerTriggeredAction = "punch" | "dodge" | "wave";

const DEFAULT_ACTION_DURATIONS: Record<PlayerTriggeredAction, number> = {
  punch: 0.45,
  dodge: 0.45,
  wave: 1.6,
};

const OUTFIT_MODEL_MAP: Record<string, CharacterModelKey> = {
  // Primary campus wardrobe presets from @h12/content OUTFIT_PRESETS
  outfit_campus_default: "man_casual",
  outfit_windbreaker: "man_adventurer",
  outfit_engineer_jacket: "man_worker",
  outfit_studio_coat: "man_suit",
  // Optional woman wardrobe presets
  outfit_woman_casual: "woman_casual",
  outfit_woman_formal: "woman_formal",
  outfit_woman_suit: "woman_suit",
  outfit_woman_adventurer: "woman_adventurer",
  outfit_campus_woman: "woman_casual",
  outfit_formal_woman: "woman_formal",
  outfit_campus_woman_casual: "woman_casual",
  outfit_campus_woman_formal: "woman_formal",
};

// Pre-allocated scratch objects for zero-allocation mounted seatWorld decomposition
const scratchSeatPos = new THREE.Vector3();
const scratchSeatQuat = new THREE.Quaternion();
const scratchSeatScale = new THREE.Vector3();

function resolveOutfitModelUrl(outfitId: string): string {
  const mappedKey = OUTFIT_MODEL_MAP[outfitId];
  if (mappedKey) {
    return CHARACTER_MODEL_URLS[mappedKey];
  }
  if (Object.prototype.hasOwnProperty.call(CHARACTER_MODEL_URLS, outfitId)) {
    return CHARACTER_MODEL_URLS[outfitId as CharacterModelKey];
  }
  return CHARACTER_MODEL_URLS.man_casual;
}

export class PlayerAvatar {
  public readonly group = new THREE.Group();

  private readonly character: RiggedCharacter;
  private activeAction: PlayerTriggeredAction | null = null;
  private actionRemainingSec = 0;
  private mounted = false;
  private lastMountedTargets: MountedSeatTargets | null = null;

  public constructor(scene: THREE.Scene, initialModelUrl: string = CHARACTER_MODEL_URLS.man_casual, targetHeightM = 1.78) {
    this.group.name = "H12_PlayerAvatar";
    this.character = new RiggedCharacter(initialModelUrl, targetHeightM);
    this.group.add(this.character.root);
    scene.add(this.group);
  }

  public applyOutfit(outfitId: string): void {
    const targetUrl = resolveOutfitModelUrl(outfitId);
    this.character.swapModel(targetUrl);
  }

  public swapModel(modelUrl: string): void {
    this.character.swapModel(modelUrl);
  }

  public isRigReady(): boolean {
    return this.character.isReady();
  }

  public waitForRigReady(): Promise<boolean> {
    return this.character.waitForReady();
  }

  public getActiveModelUrl(): string {
    return this.character.getModelUrl();
  }

  public getDiagnostics(): RiderDiagnosticSnapshot {
    return this.character.measureMountedDiagnostics(this.mounted ? this.lastMountedTargets : null);
  }

  public triggerAction(action: PlayerTriggeredAction, durationSec?: number): void {
    const resolvedDuration =
      durationSec !== undefined && Number.isFinite(durationSec) && durationSec > 0
        ? durationSec
        : DEFAULT_ACTION_DURATIONS[action];
    this.activeAction = action;
    this.actionRemainingSec = resolvedDuration;
    this.character.resetActionTimer();
  }

  public update(
    dt: number,
    position: THREE.Vector3,
    yaw: number,
    speedMs: number,
    crouching: boolean,
    visible: boolean,
    grounded = true
  ): void {
    const safeDt = Math.max(0, dt);

    if (this.mounted) {
      // Clean dismount reset: strip all vehicle lean/pitch/roll & restore full head visibility (RI-08, RI-10)
      this.mounted = false;
      this.lastMountedTargets = null;
      this.group.quaternion.identity();
      this.character.setFirstPersonHeadHidden(false);
    }

    if (this.activeAction !== null) {
      this.actionRemainingSec -= safeDt;
      if (this.actionRemainingSec <= 0) {
        this.activeAction = null;
        this.actionRemainingSec = 0;
      }
    }

    this.group.visible = visible;
    this.group.position.copy(position);
    this.group.quaternion.identity();
    this.group.rotation.set(0, yaw, 0);
    this.group.scale.set(1, 1, 1);

    const actionOverride: CharacterActionState | null = this.activeAction;
    if (!visible) {
      // Keep internal state synced out of mounted pose even if dismounted in first-person
      if (
        this.character.getActionState() === "ride_motorcycle" ||
        this.character.getActionState() === "seated_driver"
      ) {
        this.character.update(safeDt, speedMs, grounded, crouching, actionOverride);
      }
      return;
    }

    this.group.updateMatrixWorld(true);
    this.character.update(safeDt, speedMs, grounded, crouching, actionOverride);
  }

  /**
   * Mounts the player avatar cleanly onto a vehicle seat anchor (`RI-01`..`RI-10`).
   * Composes exact world transform directly from `targets.seatAnchor.matrixWorld` (zero double-applied
   * vehicle transform), keeps rider visible across all third-person/chase/orbit views, and hides ONLY
   * the head when riding in first-person open-cabin mode so hands on handlebars stay visible.
   */
  public updateMounted(dt: number, targets: MountedSeatTargets): void {
    const safeDt = Math.max(0, dt);

    this.activeAction = null;
    this.actionRemainingSec = 0;
    this.mounted = true;
    this.lastMountedTargets = targets;

    if (targets.cameraView === "first_person") {
      this.group.visible = targets.openCabin;
      this.character.setFirstPersonHeadHidden(true);
    } else {
      this.group.visible = true;
      this.character.setFirstPersonHeadHidden(false);
    }

    targets.seatAnchor.updateWorldMatrix(true, false);
    targets.seatAnchor.matrixWorld.decompose(scratchSeatPos, scratchSeatQuat, scratchSeatScale);
    this.group.position.copy(scratchSeatPos);
    this.group.quaternion.copy(scratchSeatQuat);
    this.group.scale.set(1, 1, 1);
    this.group.updateMatrixWorld(true);

    this.character.updateMounted(safeDt, targets);
  }

  public dispose(scene: THREE.Scene): void {
    this.mounted = false;
    this.lastMountedTargets = null;
    this.character.dispose();
    scene.remove(this.group);
  }
}
