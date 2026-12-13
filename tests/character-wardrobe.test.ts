import fs from "node:fs/promises";
import path from "node:path";
import * as THREE from "../packages/engine/node_modules/three";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OUTFIT_PRESETS } from "../packages/content/src/settings/presets";
import {
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  clearCharacterTemplateCache,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
  type CharacterAccessoryKind,
  type CharacterActionState,
  type CharacterModelKey,
} from "../packages/engine/src/entities/RiggedCharacter";
import { PlayerAvatar } from "../packages/engine/src/entities/PlayerAvatar";
import type {
  MountedSeatTargets,
  RiderCameraViewKind,
} from "../packages/engine/src/entities/rider/RiderSeatContract";

const PUBLIC_ROOT = path.resolve(import.meta.dirname, "../apps/web/public");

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

function findBone(root: THREE.Object3D, pattern: RegExp): THREE.Bone {
  let found: THREE.Bone | null = null;
  root.traverse((obj) => {
    if (!found && obj instanceof THREE.Bone && pattern.test(obj.name)) {
      found = obj;
    }
  });
  if (!found) {
    throw new Error(`Expected bone matching ${pattern} in character rig`);
  }
  return found;
}

function findAccessorySockets(root: THREE.Object3D): THREE.Group[] {
  const sockets: THREE.Group[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Group && obj.name.startsWith("AccessorySocket_")) {
      sockets.push(obj);
    }
  });
  return sockets;
}

function findAccessoryMeshes(root: THREE.Object3D, kind: CharacterAccessoryKind): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  const prefix = `Accessory_${kind}_`;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.name.startsWith(prefix)) {
      meshes.push(obj);
    }
  });
  return meshes;
}

function isGarishNeonHex(hex: string): boolean {
  const color = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  color.getHSL(hsl, THREE.SRGBColorSpace);
  // Realistic campus cloth stays below neon-grade saturation & high-luminance electric clipping
  return hsl.s > 0.78 && hsl.l > 0.42;
}

function createMockMotorcycleTargets(
  scene: THREE.Scene,
  opts: { openCabin?: boolean; cameraView?: RiderCameraViewKind } = {}
): MountedSeatTargets {
  const vehicle = new THREE.Group();
  vehicle.position.set(12, 0.5, -24);
  const seatAnchor = new THREE.Object3D();
  seatAnchor.position.set(0, 0.76, 0.14);
  seatAnchor.rotation.y = Math.PI;
  vehicle.add(seatAnchor);

  const leftGripTarget = new THREE.Object3D();
  leftGripTarget.position.set(-0.315, 0.945, -0.435);
  vehicle.add(leftGripTarget);

  const rightGripTarget = new THREE.Object3D();
  rightGripTarget.position.set(0.315, 0.945, -0.435);
  vehicle.add(rightGripTarget);

  const leftFootpegTarget = new THREE.Object3D();
  leftFootpegTarget.position.set(-0.21, 0.28, 0.14);
  vehicle.add(leftFootpegTarget);

  const rightFootpegTarget = new THREE.Object3D();
  rightFootpegTarget.position.set(0.21, 0.28, 0.14);
  vehicle.add(rightFootpegTarget);

  scene.add(vehicle);
  vehicle.updateMatrixWorld(true);

  const openCabin = opts.openCabin ?? true;
  return {
    seatId: openCabin ? "h12-scooter:driver" : "h12-sedan:driver",
    pose: openCabin ? "ride_motorcycle" : "seated_driver",
    seatAnchor,
    leftGripTarget,
    rightGripTarget,
    leftFootpegTarget,
    rightFootpegTarget,
    steerAngleRad: 0.12,
    speedMs: 11,
    braking: false,
    throttle: 0.45,
    leanRad: openCabin ? 0.08 : 0,
    openCabin,
    cameraView: opts.cameraView ?? "vehicle_chase",
  };
}

describe("Contemporary Pakistani Wardrobe, Bone-Socketed Accessories & Campus Poses", () => {
  beforeEach(() => {
    setCharacterTemplateLoader(loadRealGlbFromDisk);
  });

  afterEach(() => {
    setCharacterTemplateLoader(null);
    clearCharacterTemplateCache();
  });

  it("validates all 10 contemporary Pakistani OUTFIT_PRESETS with unique IDs, realistic non-neon colors, and zero em dashes", () => {
    expect(OUTFIT_PRESETS).toHaveLength(10);

    const ids = OUTFIT_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(OUTFIT_PRESETS.length);

    // Preserve all 6 original IDs + 4 new contemporary Pakistani IDs
    const requiredIds = [
      "outfit_campus_default",
      "outfit_windbreaker",
      "outfit_engineer_jacket",
      "outfit_studio_coat",
      "outfit_campus_woman_casual",
      "outfit_campus_woman_formal",
      "outfit_shalwar_waistcoat",
      "outfit_kurta_dupatta",
      "outfit_sports_jacket",
      "outfit_workshop_gear",
    ];
    for (const id of requiredIds) {
      expect(ids).toContain(id);
    }

    const byId = new Map(OUTFIT_PRESETS.map((p) => [p.id, p]));
    expect(byId.get("outfit_campus_default")?.name).toBe("H-12 Everyday Cotton & Jeans");
    expect(byId.get("outfit_shalwar_waistcoat")?.unlockedByDefault).toBe(true);
    expect(byId.get("outfit_kurta_dupatta")?.unlockedByDefault).toBe(true);
    expect(byId.get("outfit_sports_jacket")?.costCredits).toBe(220);
    expect(byId.get("outfit_workshop_gear")?.costCredits).toBe(260);

    for (const preset of OUTFIT_PRESETS) {
      expect(preset.name.trim().length).toBeGreaterThan(3);
      expect(preset.name).not.toContain("\u2014");
      expect(preset.description ?? "").not.toContain("\u2014");
      expect(preset.culturalNote ?? "").not.toContain("\u2014");
      expect(preset.styleCategory).toBeDefined();
      expect(preset.accessories && preset.accessories.length).toBeGreaterThan(0);
      expect(preset.culturalNote && preset.culturalNote.length).toBeGreaterThan(15);

      for (const hex of [preset.jacketColor, preset.pantsColor, preset.accentColor]) {
        expect(hex).toMatch(/^#[0-9a-fA-F]{6}$/);
        expect(isGarishNeonHex(hex)).toBe(false);
      }
    }
  });

  it("mounts helmet, backpack, sketchbook, dupatta, and waistcoat onto real skeleton bones within anatomical bounds, calibrated PBR roughness, and zero leaks", async () => {
    const testRigs: readonly CharacterModelKey[] = ["man_casual", "woman_casual"];
    const allKinds: readonly CharacterAccessoryKind[] = [
      "helmet",
      "backpack",
      "sketchbook",
      "dupatta",
      "waistcoat",
    ];

    for (const rigKey of testRigs) {
      const scene = new THREE.Scene();
      const character = new RiggedCharacter(CHARACTER_MODEL_URLS[rigKey], 1.78);
      scene.add(character.root);

      try {
        expect(await character.waitForReady()).toBe(true);
        character.setAccessories(allKinds, "#c9985a");
        character.update(1 / 60, 0, true, false, "idle");
        character.root.updateMatrixWorld(true);

        expect(character.getActiveAccessories()).toEqual([...allKinds]);
        const sockets = findAccessorySockets(character.root);
        expect(sockets).toHaveLength(allKinds.length);

        const headBone = findBone(character.root, /^Head$/i);
        const chestBone = findBone(character.root, /^Chest$/i);
        const handLBone = findBone(character.root, /^Hand\.?L$/i);
        const handLWorld = handLBone.getWorldPosition(new THREE.Vector3());

        const expectedHost: Record<CharacterAccessoryKind, THREE.Bone> = {
          helmet: headBone,
          backpack: chestBone,
          waistcoat: chestBone,
          dupatta: chestBone,
          sketchbook: handLBone,
        };

        for (const kind of allKinds) {
          const socket = sockets.find((s) => s.name === `AccessorySocket_${kind}`);
          expect(socket).toBeDefined();
          expect(socket!.parent).toBe(expectedHost[kind]);

          const meshes = findAccessoryMeshes(character.root, kind);
          expect(meshes.length).toBeGreaterThan(0);

          for (const mesh of meshes) {
            const worldPos = mesh.getWorldPosition(new THREE.Vector3());
            expect(Number.isFinite(worldPos.x)).toBe(true);
            expect(Number.isFinite(worldPos.y)).toBe(true);
            expect(Number.isFinite(worldPos.z)).toBe(true);
            expect(Math.abs(worldPos.x)).toBeLessThanOrEqual(0.85);
            expect(worldPos.y).toBeGreaterThanOrEqual(0.45);
            expect(worldPos.y).toBeLessThanOrEqual(1.95);
            expect(Math.abs(worldPos.z)).toBeLessThanOrEqual(0.65);

            const mat = mesh.material as THREE.MeshStandardMaterial;
            expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);

            if (kind === "helmet") {
              expect(worldPos.y).toBeGreaterThan(1.48);
              expect(worldPos.y).toBeLessThan(1.92);
              if (mesh.name.endsWith("shell_dome")) {
                expect(mat.roughness).toBeCloseTo(0.42, 2);
              }
            } else {
              // All cloth, canvas, wool, lawn, and sketchbook cover/paper surfaces stay matte dielectric
              expect(mat.roughness).toBeGreaterThanOrEqual(0.72);
              expect(mat.metalness).toBe(0);
            }

            if (kind === "sketchbook") {
              expect(worldPos.distanceTo(handLWorld)).toBeLessThan(0.28);
            }
          }
        }

        // Track GPU resource disposal events on currently mounted accessory geometries & materials
        const trackedGeos = new Set<THREE.BufferGeometry>();
        const trackedMats = new Set<THREE.Material>();
        let disposedGeoCount = 0;
        let disposedMatCount = 0;
        for (const kind of allKinds) {
          for (const mesh of findAccessoryMeshes(character.root, kind)) {
            if (!trackedGeos.has(mesh.geometry)) {
              trackedGeos.add(mesh.geometry);
              mesh.geometry.addEventListener("dispose", () => {
                disposedGeoCount += 1;
              });
            }
            const mat = mesh.material as THREE.Material;
            if (!trackedMats.has(mat)) {
              trackedMats.add(mat);
              mat.addEventListener("dispose", () => {
                disposedMatCount += 1;
              });
            }
          }
        }
        expect(trackedGeos.size).toBeGreaterThan(0);
        expect(trackedMats.size).toBeGreaterThan(0);

        // Switching active accessories removes replaced sockets cleanly and disposes GPU resources (AR-17)
        character.setAccessories(["dupatta", "sketchbook"], "#d8c29d");
        expect(disposedGeoCount).toBe(trackedGeos.size);
        expect(disposedMatCount).toBe(trackedMats.size);
        expect(character.getActiveAccessories()).toEqual(["dupatta", "sketchbook"]);
        const afterSwitchSockets = findAccessorySockets(character.root);
        expect(afterSwitchSockets).toHaveLength(2);
        expect(findAccessoryMeshes(character.root, "helmet")).toHaveLength(0);
        expect(findAccessoryMeshes(character.root, "backpack")).toHaveLength(0);
        expect(findAccessoryMeshes(character.root, "waistcoat")).toHaveLength(0);
        expect(findAccessoryMeshes(character.root, "dupatta").length).toBeGreaterThan(0);
        expect(findAccessoryMeshes(character.root, "sketchbook").length).toBeGreaterThan(0);

        // Clearing removes all sockets
        character.setAccessories([]);
        expect(character.getActiveAccessories()).toEqual([]);
        expect(findAccessorySockets(character.root)).toHaveLength(0);
      } finally {
        character.dispose();
        expect(character.getActiveAccessories()).toEqual([]);
        expect(findAccessorySockets(character.root)).toHaveLength(0);
      }
    }
  });

  it("hides helmet meshes during first-person head culling and restores both head and helmet in third-person", async () => {
    const scene = new THREE.Scene();
    const character = new RiggedCharacter(CHARACTER_MODEL_URLS.man_casual, 1.78);
    scene.add(character.root);

    try {
      expect(await character.waitForReady()).toBe(true);
      character.setAccessories(["helmet", "backpack"], "#d99b43");
      character.update(1 / 60, 0, true, false, "idle");

      const helmetMeshes = findAccessoryMeshes(character.root, "helmet");
      const backpackMeshes = findAccessoryMeshes(character.root, "backpack");
      const headBone = findBone(character.root, /^Head$/i);
      expect(helmetMeshes.length).toBeGreaterThan(0);
      expect(backpackMeshes.length).toBeGreaterThan(0);

      // Enable first-person culling
      character.setFirstPersonHeadHidden(true);
      for (const mesh of helmetMeshes) {
        expect(mesh.visible).toBe(false);
      }
      for (const mesh of backpackMeshes) {
        expect(mesh.visible).toBe(true);
      }
      expect(headBone.scale.x).toBeCloseTo(0.001, 5);
      expect(headBone.scale.y).toBeCloseTo(0.001, 5);

      // Restore third-person visibility
      character.setFirstPersonHeadHidden(false);
      for (const mesh of helmetMeshes) {
        expect(mesh.visible).toBe(true);
      }
      expect(headBone.scale.x).toBeCloseTo(1, 5);
      expect(headBone.scale.y).toBeCloseTo(1, 5);

      // Verify head GLB meshes are visible again too
      let visibleHeadMeshes = 0;
      character.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && /head/i.test(obj.name) && obj.visible) {
          visibleHeadMeshes += 1;
        }
      });
      expect(visibleHeadMeshes).toBeGreaterThan(0);
    } finally {
      character.dispose();
    }
  });

  it("drives natural campus social poses (sit_bench, phone_glance, converse, carry_sketchbook) with finite bone transforms", async () => {
    const socialStates: readonly CharacterActionState[] = [
      "sit_bench",
      "phone_glance",
      "converse",
      "carry_sketchbook",
    ];

    for (const rigKey of ["man_casual2", "woman_casual"] as const) {
      const scene = new THREE.Scene();
      const character = new RiggedCharacter(CHARACTER_MODEL_URLS[rigKey], 1.78);
      scene.add(character.root);

      try {
        expect(await character.waitForReady()).toBe(true);
        character.setAccessories(["sketchbook"], "#d8c29d");

        for (const pose of socialStates) {
          const walkSpeed = pose === "phone_glance" || pose === "carry_sketchbook" ? 1.4 : 0;
          for (let frame = 0; frame < 40; frame++) {
            character.update(1 / 30, walkSpeed, true, false, pose);
          }
          character.root.updateMatrixWorld(true);
          expect(character.getActionState()).toBe(pose);

          // Every bone must have finite world position & finite quaternion (zero NaNs)
          let boneCount = 0;
          character.root.traverse((obj) => {
            if (obj instanceof THREE.Bone) {
              boneCount += 1;
              const wp = obj.getWorldPosition(new THREE.Vector3());
              const wq = obj.getWorldQuaternion(new THREE.Quaternion());
              expect(Number.isFinite(wp.x)).toBe(true);
              expect(Number.isFinite(wp.y)).toBe(true);
              expect(Number.isFinite(wp.z)).toBe(true);
              expect(Number.isFinite(wq.x)).toBe(true);
              expect(Number.isFinite(wq.y)).toBe(true);
              expect(Number.isFinite(wq.z)).toBe(true);
              expect(Number.isFinite(wq.w)).toBe(true);
            }
          });
          expect(boneCount).toBeGreaterThan(30);

          const hipsPos = findBone(character.root, /^Hips$/i).getWorldPosition(new THREE.Vector3());
          const footLPos = findBone(character.root, /^Foot\.?L$/i).getWorldPosition(new THREE.Vector3());
          const kneeLPos = findBone(character.root, /^LowerLeg\.?L$/i).getWorldPosition(new THREE.Vector3());
          const handLPos = findBone(character.root, /^Hand\.?L$/i).getWorldPosition(new THREE.Vector3());
          const handRPos = findBone(character.root, /^Hand\.?R$/i).getWorldPosition(new THREE.Vector3());

          if (pose === "sit_bench") {
            expect(hipsPos.y).toBeGreaterThan(0.36);
            expect(hipsPos.y).toBeLessThan(0.62);
            expect(kneeLPos.z).toBeGreaterThan(hipsPos.z + 0.15);
            expect(footLPos.y).toBeGreaterThanOrEqual(-0.12);
            expect(footLPos.y).toBeLessThan(0.24);
          } else if (pose === "phone_glance") {
            expect(handRPos.y).toBeGreaterThan(hipsPos.y + 0.12);
          } else if (pose === "converse") {
            expect(hipsPos.y).toBeGreaterThan(0.75);
            expect(handRPos.y).toBeGreaterThan(hipsPos.y - 0.05);
          } else if (pose === "carry_sketchbook") {
            expect(handLPos.y).toBeGreaterThan(hipsPos.y - 0.08);
            const sketchMeshes = findAccessoryMeshes(character.root, "sketchbook");
            expect(sketchMeshes.length).toBeGreaterThan(0);
            const folioWorld = sketchMeshes[0]!.getWorldPosition(new THREE.Vector3());
            expect(folioWorld.distanceTo(handLPos)).toBeLessThan(0.28);
          }
        }
      } finally {
        character.dispose();
      }
    }
  });

  it("auto-equips helmet on open-cabin motorcycles in PlayerAvatar and removes it on dismount while preserving outfit accessories", async () => {
    const scene = new THREE.Scene();
    const avatar = new PlayerAvatar(scene, CHARACTER_MODEL_URLS.man_casual, 1.78);

    try {
      expect(await avatar.waitForRigReady()).toBe(true);

      // Apply Bilal-style Shalwar Kameez & Waistcoat preset
      avatar.applyOutfit("outfit_shalwar_waistcoat");
      expect(await avatar.waitForRigReady()).toBe(true);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.man_casual2);
      expect(avatar.getActiveAccessories()).toContain("waistcoat");
      expect(avatar.getActiveAccessories()).not.toContain("helmet");

      // Toggle carry prop cleanly
      avatar.setCarryProp("sketchbook");
      expect(avatar.getCarryProp()).toBe("sketchbook");
      expect(avatar.getActiveAccessories()).toEqual(["waistcoat", "sketchbook"]);
      avatar.setCarryProp("none");
      expect(avatar.getActiveAccessories()).toEqual(["waistcoat"]);

      // Mount open-cabin motorcycle -> auto-equips commuter helmet alongside waistcoat
      const motoTargets = createMockMotorcycleTargets(scene, {
        openCabin: true,
        cameraView: "vehicle_chase",
      });
      avatar.updateMounted(1 / 60, motoTargets);
      expect(avatar.getActiveAccessories()).toEqual(["waistcoat", "helmet"]);
      const helmetMeshes = findAccessoryMeshes(avatar.group, "helmet");
      expect(helmetMeshes.length).toBeGreaterThan(0);
      expect(helmetMeshes.every((m) => m.visible)).toBe(true);

      // First-person motorcycle view hides helmet so camera lens stays unobstructed
      avatar.updateMounted(1 / 60, { ...motoTargets, cameraView: "first_person" });
      expect(helmetMeshes.every((m) => !m.visible)).toBe(true);

      // Third-person chase restores helmet visibility
      avatar.updateMounted(1 / 60, { ...motoTargets, cameraView: "vehicle_chase" });
      expect(helmetMeshes.every((m) => m.visible)).toBe(true);

      // Enclosed sedan does not keep commuter motorcycle helmet equipped
      const carTargets = createMockMotorcycleTargets(scene, {
        openCabin: false,
        cameraView: "vehicle_chase",
      });
      avatar.updateMounted(1 / 60, carTargets);
      expect(avatar.getActiveAccessories()).toEqual(["waistcoat"]);
      expect(findAccessoryMeshes(avatar.group, "helmet")).toHaveLength(0);

      // Re-mount motorcycle then dismount onto foot -> helmet removed, waistcoat preserved
      avatar.updateMounted(1 / 60, motoTargets);
      expect(avatar.getActiveAccessories()).toContain("helmet");

      avatar.update(1 / 60, new THREE.Vector3(20, 0, 20), 0.4, 0, false, true, true);
      expect(avatar.getActiveAccessories()).toEqual(["waistcoat"]);
      expect(findAccessoryMeshes(avatar.group, "helmet")).toHaveLength(0);
      expect(findAccessoryMeshes(avatar.group, "waistcoat").length).toBeGreaterThan(0);

      // Verify remaining new Pakistani wardrobe presets swap rigs & mount expected accessories
      avatar.applyOutfit("outfit_kurta_dupatta");
      expect(await avatar.waitForRigReady()).toBe(true);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.woman_casual);
      expect(avatar.getActiveAccessories()).toEqual(["dupatta", "sketchbook"]);

      avatar.applyOutfit("outfit_sports_jacket");
      expect(await avatar.waitForRigReady()).toBe(true);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.woman_adventurer);
      expect(avatar.getActiveAccessories()).toEqual(["backpack"]);

      avatar.applyOutfit("outfit_workshop_gear");
      expect(await avatar.waitForRigReady()).toBe(true);
      expect(avatar.getActiveModelUrl()).toBe(CHARACTER_MODEL_URLS.woman_suit);
      expect(avatar.getActiveAccessories()).toEqual(["backpack"]);
    } finally {
      avatar.dispose(scene);
    }
  });
});
