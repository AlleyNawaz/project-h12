import * as THREE from "three";
import type { VehicleSpec } from "@h12/content";
import type { VehiclePhysicsState } from "../physics/PhysicsWorld";

export interface VehicleVisualRig {
  spec: VehicleSpec;
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightSpot: THREE.SpotLight;
  dispose: (scene: THREE.Scene) => void;
}

export function createVehicleVisualRig(scene: THREE.Scene, spec: VehicleSpec): VehicleVisualRig {
  const group = new THREE.Group();
  group.name = `Vehicle_${spec.id}`;
  const disposables: Array<{ dispose(): void }> = [];

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: spec.bodyColorHex,
    roughness: 0.24,
    metalness: 0.35,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.accentColorHex,
    roughness: 0.65,
    metalness: 0.25,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: "#1b2833",
    roughness: 0.1,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.84,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: "#1c1e21", roughness: 0.88 });
  const rimMat = new THREE.MeshStandardMaterial({ color: "#bfc5cc", roughness: 0.28, metalness: 0.85 });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: "#fff8e0",
    emissive: new THREE.Color("#ffe7b0"),
    emissiveIntensity: 0.2,
    roughness: 0.2,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: "#8f1d1d",
    emissive: new THREE.Color("#ff2d2d"),
    emissiveIntensity: 0.15,
    roughness: 0.3,
  });

  disposables.push(bodyMat, trimMat, glassMat, tireMat, rimMat, headlightMat, brakeLightMat);

  if (spec.vehicleClass === "scooter") {
    const deckGeo = new THREE.BoxGeometry(spec.widthM * 0.72, 0.16, spec.lengthM * 0.68);
    const deck = new THREE.Mesh(deckGeo, bodyMat);
    deck.position.set(0, -0.08, 0);
    deck.castShadow = true;

    const stemGeo = new THREE.CylinderGeometry(0.05, 0.06, 0.82, 8);
    const stem = new THREE.Mesh(stemGeo, trimMat);
    stem.position.set(0, 0.35, -spec.lengthM * 0.3);
    stem.rotation.x = 0.18;

    const barGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.68, 8);
    barGeo.rotateZ(Math.PI / 2);
    const bar = new THREE.Mesh(barGeo, trimMat);
    bar.position.set(0, 0.74, -spec.lengthM * 0.24);

    const seatGeo = new THREE.BoxGeometry(0.32, 0.14, 0.56);
    const seat = new THREE.Mesh(seatGeo, trimMat);
    seat.position.set(0, 0.26, 0.22);

    const lampGeo = new THREE.BoxGeometry(0.16, 0.12, 0.08);
    const lamp = new THREE.Mesh(lampGeo, headlightMat);
    lamp.position.set(0, 0.62, -spec.lengthM * 0.36);

    const tail = new THREE.Mesh(lampGeo, brakeLightMat);
    tail.position.set(0, 0.24, spec.lengthM * 0.36);

    disposables.push(deckGeo, stemGeo, barGeo, seatGeo, lampGeo);
    group.add(deck, stem, bar, seat, lamp, tail);
  } else {
    // Sculpted lower chassis + bumper skirt + greenhouse cabin
    const chassisH = spec.vehicleClass === "shuttle" ? spec.heightM * 0.52 : spec.heightM * 0.42;
    const chassisGeo = new THREE.BoxGeometry(spec.widthM, chassisH, spec.lengthM);
    const chassis = new THREE.Mesh(chassisGeo, bodyMat);
    chassis.position.set(0, 0, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;

    const bumperGeo = new THREE.BoxGeometry(spec.widthM * 1.01, chassisH * 0.32, spec.lengthM * 1.02);
    const bumper = new THREE.Mesh(bumperGeo, trimMat);
    bumper.position.set(0, -chassisH * 0.36, 0);

    const cabinLen =
      spec.vehicleClass === "shuttle"
        ? spec.lengthM * 0.86
        : spec.vehicleClass === "hatchback"
          ? spec.lengthM * 0.58
          : spec.lengthM * 0.52;
    const cabinH = spec.vehicleClass === "shuttle" ? spec.heightM * 0.42 : spec.heightM * 0.4;
    const cabinZ = spec.vehicleClass === "shuttle" ? 0.05 : 0.18;

    const cabinGeo = new THREE.BoxGeometry(spec.widthM * 0.86, cabinH, cabinLen);
    const cabin = new THREE.Mesh(cabinGeo, glassMat);
    cabin.position.set(0, chassisH * 0.5 + cabinH * 0.45, cabinZ);
    cabin.castShadow = true;

    const roofGeo = new THREE.BoxGeometry(spec.widthM * 0.84, 0.09, cabinLen * 0.92);
    const roof = new THREE.Mesh(roofGeo, bodyMat);
    roof.position.set(0, chassisH * 0.5 + cabinH * 0.9, cabinZ);
    roof.castShadow = true;

    // Headlights & Taillights
    const lightGeo = new THREE.BoxGeometry(0.36, 0.16, 0.08);
    const hlL = new THREE.Mesh(lightGeo, headlightMat);
    hlL.position.set(-spec.widthM * 0.34, 0.06, -spec.lengthM * 0.502);
    const hlR = new THREE.Mesh(lightGeo, headlightMat);
    hlR.position.set(spec.widthM * 0.34, 0.06, -spec.lengthM * 0.502);

    const tlL = new THREE.Mesh(lightGeo, brakeLightMat);
    tlL.position.set(-spec.widthM * 0.34, 0.08, spec.lengthM * 0.502);
    const tlR = new THREE.Mesh(lightGeo, brakeLightMat);
    tlR.position.set(spec.widthM * 0.34, 0.08, spec.lengthM * 0.502);

    disposables.push(chassisGeo, bumperGeo, cabinGeo, roofGeo, lightGeo);
    group.add(chassis, bumper, cabin, roof, hlL, hlR, tlL, tlR);
  }

  // 4 Articulated Wheels (Front left/right steer pivots + spinning rims)
  const wheelGeo = new THREE.CylinderGeometry(spec.wheelRadiusM, spec.wheelRadiusM, 0.24, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(spec.wheelRadiusM * 0.58, spec.wheelRadiusM * 0.58, 0.255, 8);
  rimGeo.rotateZ(Math.PI / 2);
  disposables.push(wheelGeo, rimGeo);

  const halfWB = spec.wheelbaseM * 0.5;
  const halfTW = spec.trackWidthM * 0.5;
  const wheelCoords: [number, number, number][] = [
    [-halfTW, -spec.heightM * 0.3, -halfWB],
    [halfTW, -spec.heightM * 0.3, -halfWB],
    [-halfTW, -spec.heightM * 0.3, halfWB],
    [halfTW, -spec.heightM * 0.3, halfWB],
  ];

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];

  wheelCoords.forEach(([wx, wy, wz], idx) => {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);
    const wheelMesh = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    tire.castShadow = true;
    wheelMesh.add(tire, rim);
    pivot.add(wheelMesh);
    group.add(pivot);
    wheels.push(wheelMesh);
    if (idx < 2) frontWheelPivots.push(pivot);
  });

  // Real vehicle headlight spotlight illuminated at night/monsoon when driven
  const headlightSpot = new THREE.SpotLight("#fff2d2", 0, 52, Math.PI * 0.26, 0.55, 1.4);
  headlightSpot.position.set(0, 0.35, -spec.lengthM * 0.48);
  headlightSpot.target.position.set(0, -0.3, -18);
  group.add(headlightSpot, headlightSpot.target);

  scene.add(group);

  return {
    spec,
    group,
    wheels,
    frontWheelPivots,
    brakeLightMat,
    headlightMat,
    headlightSpot,
    dispose(s: THREE.Scene) {
      s.remove(group);
      for (const d of disposables) d.dispose();
    },
  };
}

export function syncVehicleRig(
  rig: VehicleVisualRig,
  phys: VehiclePhysicsState,
  lightsOn: boolean,
  isDriven: boolean
): void {
  rig.group.position.copy(phys.position);
  rig.group.quaternion.copy(phys.quaternion);

  for (const pivot of rig.frontWheelPivots) {
    pivot.rotation.y = phys.steerAngle;
  }
  rig.wheels.forEach((w, idx) => {
    w.rotation.x = -phys.wheelSpinRad;
    const comp = phys.wheelCompressions[idx] ?? 0.5;
    w.position.y = (comp - 0.5) * 0.16;
  });

  rig.brakeLightMat.emissiveIntensity = phys.braking ? 2.4 : lightsOn ? 0.65 : 0.12;
  rig.headlightMat.emissiveIntensity = lightsOn || isDriven ? 2.0 : 0.2;
  rig.headlightSpot.intensity = lightsOn && isDriven ? 32 : 0;
}
