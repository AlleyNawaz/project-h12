import * as THREE from "three";
import { sampleTerrainHeight } from "@h12/content";

export type CameraMode = "third_person" | "first_person" | "vehicle_chase" | "photo_orbit";

export type RaycastDistanceFn = (
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDistance: number
) => number | null;

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = "third_person";
  private yaw = 0.25;
  private pitch = 0.22;
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private initialized = false;
  private photoDistance = 8.5;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.15, 2200);
  }

  public getMode(): CameraMode {
    return this.mode;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
    this.camera.fov = mode === "first_person" ? 72 : mode === "photo_orbit" ? 50 : 62;
    this.camera.updateProjectionMatrix();
  }

  public cycleOnFootMode(): CameraMode {
    const next: CameraMode = this.mode === "third_person" ? "first_person" : "third_person";
    this.setMode(next);
    return next;
  }

  public cycleCameraMode(isDriving: boolean): CameraMode {
    if (isDriving) {
      const next: CameraMode = this.mode === "first_person" ? "vehicle_chase" : "first_person";
      this.setMode(next);
      return next;
    }
    return this.cycleOnFootMode();
  }

  public getYaw(): number {
    return this.yaw;
  }

  public getPitch(): number {
    return this.pitch;
  }

  public setYaw(yaw: number): void {
    this.yaw = yaw;
  }

  public setOrbitAngles(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = Math.max(-0.55, Math.min(1.15, pitch));
  }

  public applyLookDelta(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = Math.max(-0.55, Math.min(1.15, this.pitch + dy));
  }

  public adjustPhotoZoom(delta: number): void {
    this.photoDistance = Math.max(3.5, Math.min(24.0, this.photoDistance + delta));
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public update(
    dt: number,
    targetPos: THREE.Vector3,
    targetYaw: number,
    isDriving: boolean,
    vehicleSpeedMs: number,
    raycastObstacle: RaycastDistanceFn,
    firstPersonEyePos?: THREE.Vector3
  ): void {
    const effectiveMode: CameraMode =
      this.mode === "photo_orbit"
        ? "photo_orbit"
        : isDriving
          ? this.mode === "first_person"
            ? "first_person"
            : "vehicle_chase"
          : this.mode;

    // Gentle chase alignment when driving fast
    if (effectiveMode === "vehicle_chase" && Math.abs(vehicleSpeedMs) > 2.0) {
      const desiredYaw = targetYaw + Math.PI;
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 2.4);
    }

    const pivot =
      effectiveMode === "first_person" && firstPersonEyePos
        ? firstPersonEyePos.clone()
        : targetPos.clone();
    if (!(effectiveMode === "first_person" && firstPersonEyePos)) {
      pivot.y +=
        effectiveMode === "first_person"
          ? isDriving
            ? 0.62
            : 1.62
          : effectiveMode === "vehicle_chase"
            ? 1.55
            : 1.55;
    }

    const desiredPos = new THREE.Vector3();
    const desiredLook = pivot.clone();

    if (effectiveMode === "first_person") {
      desiredPos.copy(pivot);
      const lookDir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        -Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch)
      );
      desiredLook.copy(pivot).addScaledVector(lookDir, 12);
    } else {
      const dist =
        effectiveMode === "photo_orbit"
          ? this.photoDistance
          : effectiveMode === "vehicle_chase"
            ? 7.2 + Math.min(2.2, Math.abs(vehicleSpeedMs) * 0.08)
            : 4.8;

      const offset = new THREE.Vector3(
        Math.sin(this.yaw) * Math.cos(this.pitch) * dist,
        Math.sin(this.pitch) * dist,
        Math.cos(this.yaw) * Math.cos(this.pitch) * dist
      );

      // Obstacle raycast prevention so buildings never block or clip camera
      const dir = offset.clone().normalize();
      const hitDist = raycastObstacle(pivot, dir, dist);
      const safeDist = hitDist !== null ? Math.max(1.1, hitDist - 0.45) : dist;
      desiredPos.copy(pivot).addScaledVector(dir, safeDist);

      // Never clip below local terrain surface
      const groundH = sampleTerrainHeight(desiredPos.x, desiredPos.z) + 0.45;
      if (desiredPos.y < groundH) {
        desiredPos.y = groundH;
      }

      if (effectiveMode === "vehicle_chase") {
        desiredLook.y += 0.35;
      }
    }

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.initialized = true;
    } else {
      const posSmooth = effectiveMode === "first_person" ? 1 : 1 - Math.exp(-dt * 12);
      const lookSmooth = effectiveMode === "first_person" ? 1 : 1 - Math.exp(-dt * 16);
      this.currentPos.lerp(desiredPos, posSmooth);
      this.currentLook.lerp(desiredLook, lookSmooth);
    }

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
