import * as THREE from "three";
import {
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  type CharacterActionState,
  type CharacterModelKey,
} from "./RiggedCharacter";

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

  public constructor(scene: THREE.Scene) {
    this.group.name = "H12_PlayerAvatar";
    this.character = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
    this.group.add(this.character.root);
    scene.add(this.group);
  }

  public applyOutfit(outfitId: string): void {
    const targetUrl = resolveOutfitModelUrl(outfitId);
    this.character.swapModel(targetUrl);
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

    if (this.activeAction !== null) {
      this.actionRemainingSec -= safeDt;
      if (this.actionRemainingSec <= 0) {
        this.activeAction = null;
        this.actionRemainingSec = 0;
      }
    }

    this.group.visible = visible;
    if (!visible) return;

    this.group.position.copy(position);
    this.group.rotation.y = yaw;
    this.group.scale.set(1, 1, 1);

    const actionOverride: CharacterActionState | null = this.activeAction;
    this.character.update(safeDt, speedMs, grounded, crouching, actionOverride);
  }

  public dispose(scene: THREE.Scene): void {
    this.character.dispose();
    scene.remove(this.group);
  }
}
