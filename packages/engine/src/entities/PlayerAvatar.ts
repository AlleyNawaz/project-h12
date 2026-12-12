import * as THREE from "three";
import { OUTFIT_PRESETS } from "@h12/content";

export class PlayerAvatar {
  public readonly group = new THREE.Group();
  private readonly torso: THREE.Mesh;
  private readonly leftArm: THREE.Mesh;
  private readonly rightArm: THREE.Mesh;
  private readonly leftLeg: THREE.Mesh;
  private readonly rightLeg: THREE.Mesh;
  private readonly jacketMat: THREE.MeshStandardMaterial;
  private readonly pantsMat: THREE.MeshStandardMaterial;
  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private walkPhase = 0;

  constructor(scene: THREE.Scene) {
    this.jacketMat = new THREE.MeshStandardMaterial({ color: "#334756", roughness: 0.78 });
    this.pantsMat = new THREE.MeshStandardMaterial({ color: "#26292e", roughness: 0.85 });
    this.accentMat = new THREE.MeshStandardMaterial({ color: "#d99b43", roughness: 0.55 });
    const skinMat = new THREE.MeshStandardMaterial({ color: "#c99772", roughness: 0.68 });
    const hairMat = new THREE.MeshStandardMaterial({ color: "#1d1a18", roughness: 0.82 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: "#232528", roughness: 0.7 });

    this.disposables.push(this.jacketMat, this.pantsMat, this.accentMat, skinMat, hairMat, shoeMat);

    const torsoGeo = new THREE.CapsuleGeometry(0.2, 0.34, 6, 10);
    this.torso = new THREE.Mesh(torsoGeo, this.jacketMat);
    this.torso.scale.set(1.18, 1.0, 0.72);
    this.torso.position.y = 1.14;
    this.torso.castShadow = true;

    const backpackGeo = new THREE.BoxGeometry(0.28, 0.36, 0.13);
    const backpack = new THREE.Mesh(backpackGeo, this.accentMat);
    backpack.position.set(0, 1.16, -0.17);
    backpack.castShadow = true;

    const neckGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.1, 8);
    const neck = new THREE.Mesh(neckGeo, skinMat);
    neck.position.y = 1.45;

    const headGeo = new THREE.SphereGeometry(0.135, 14, 12);
    const head = new THREE.Mesh(headGeo, skinMat);
    head.position.y = 1.58;
    head.castShadow = true;

    const hairGeo = new THREE.SphereGeometry(0.143, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58);
    const hair = new THREE.Mesh(hairGeo, hairMat);
    hair.position.y = 1.6;

    const limbGeo = new THREE.CapsuleGeometry(0.062, 0.4, 5, 8);
    const legGeo = new THREE.CapsuleGeometry(0.078, 0.52, 5, 8);
    const shoeGeo = new THREE.BoxGeometry(0.115, 0.08, 0.22);

    this.leftArm = new THREE.Mesh(limbGeo, this.jacketMat);
    this.leftArm.position.set(-0.27, 1.1, 0);
    this.leftArm.castShadow = true;

    this.rightArm = new THREE.Mesh(limbGeo, this.jacketMat);
    this.rightArm.position.set(0.27, 1.1, 0);
    this.rightArm.castShadow = true;

    this.leftLeg = new THREE.Mesh(legGeo, this.pantsMat);
    this.leftLeg.position.set(-0.11, 0.45, 0);
    this.leftLeg.castShadow = true;
    const lShoe = new THREE.Mesh(shoeGeo, shoeMat);
    lShoe.position.set(0, -0.36, 0.04);
    this.leftLeg.add(lShoe);

    this.rightLeg = new THREE.Mesh(legGeo, this.pantsMat);
    this.rightLeg.position.set(0.11, 0.45, 0);
    this.rightLeg.castShadow = true;
    const rShoe = new THREE.Mesh(shoeGeo, shoeMat);
    rShoe.position.set(0, -0.36, 0.04);
    this.rightLeg.add(rShoe);

    this.disposables.push(torsoGeo, backpackGeo, neckGeo, headGeo, hairGeo, limbGeo, legGeo, shoeGeo);
    this.group.add(this.torso, backpack, neck, head, hair, this.leftArm, this.rightArm, this.leftLeg, this.rightLeg);
    scene.add(this.group);
  }

  public applyOutfit(outfitId: string): void {
    const preset = OUTFIT_PRESETS.find((o) => o.id === outfitId) ?? OUTFIT_PRESETS[0]!;
    this.jacketMat.color.set(preset.jacketColor);
    this.pantsMat.color.set(preset.pantsColor);
    this.accentMat.color.set(preset.accentColor);
  }

  public update(
    dt: number,
    position: THREE.Vector3,
    yaw: number,
    speedMs: number,
    crouching: boolean,
    visible: boolean
  ): void {
    this.group.visible = visible;
    if (!visible) return;

    this.group.position.copy(position);
    this.group.rotation.y = yaw;
    this.group.scale.y = crouching ? 0.78 : 1.0;

    if (speedMs > 0.25) {
      this.walkPhase += dt * (speedMs > 6 ? 12.5 : 8.2);
      const swing = Math.sin(this.walkPhase) * (speedMs > 6 ? 0.68 : 0.42);
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.85;
      this.rightArm.rotation.x = swing * 0.85;
      this.torso.position.y = 1.12 + Math.abs(Math.cos(this.walkPhase)) * 0.03;
    } else {
      this.walkPhase += dt * 1.8;
      this.leftLeg.rotation.x *= 0.85;
      this.rightLeg.rotation.x *= 0.85;
      this.leftArm.rotation.x *= 0.85;
      this.rightArm.rotation.x *= 0.85;
      this.torso.position.y = 1.12 + Math.sin(this.walkPhase) * 0.008;
    }
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
  }
}
