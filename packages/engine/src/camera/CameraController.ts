import * as THREE from "three";
import { sampleTerrainHeight } from "@h12/content";

export type CameraMode =
  | "third_person"
  | "first_person"
  | "vehicle_chase"
  | "photo_orbit"
  | "shuttle_passenger";

export type RaycastDistanceFn = (
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDistance: number
) => number | null;

const OBSTACLE_CLEARANCE_MARGIN_M = 0.45;
const OBSTACLE_TIGHT_WALL_MARGIN_M = 0.15;
const OBSTACLE_RECOVERY_RATE = 5.5;
const THIRD_PERSON_DIST_M = 4.8;
const THIRD_PERSON_SAFE_DIST_FLOOR_M = 1.2;
const VEHICLE_CHASE_BASE_DIST_M = 7.2;
const VEHICLE_CHASE_SAFE_DIST_FLOOR_M = 2.65;
const VEHICLE_CHASE_ROOF_CLEAR_DIST_M = 3.1;
const VEHICLE_CHASE_MAX_ROOF_LIFT_M = 0.72;
const SHUTTLE_PASSENGER_DIST_M = 2.85;
const SHUTTLE_PASSENGER_SHOULDER_OFFSET_M = 0.42;
const SHUTTLE_PASSENGER_SAFE_DIST_FLOOR_M = 1.3;
const PHOTO_ORBIT_SAFE_DIST_FLOOR_M = 1.5;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export class CameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = "third_person";
  private lastEffectiveMode: CameraMode = "third_person";
  private yaw = 0.25;
  private pitch = 0.22;
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private smoothedPivotY = 0;
  private pivotYInitialized = false;
  private activeDistance = THIRD_PERSON_DIST_M;
  private distanceInitialized = false;
  private obstacleRetracted = false;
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
    this.camera.fov =
      mode === "first_person"
        ? 72
        : mode === "photo_orbit"
          ? 50
          : mode === "shuttle_passenger"
            ? 66
            : 62;
    this.camera.updateProjectionMatrix();
  }

  public getCurrentDistance(): number {
    return this.activeDistance;
  }

  public isObstacleRetracted(): boolean {
    return this.obstacleRetracted;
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
    this.pitch = clamp(pitch, -0.55, 1.15);
  }

  public applyLookDelta(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch + dy, -0.55, 1.15);
  }

  public adjustPhotoZoom(delta: number): void {
    this.photoDistance = clamp(this.photoDistance + delta, 3.5, 24.0);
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
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const absVehicleSpeed = Math.abs(Number.isFinite(vehicleSpeedMs) ? vehicleSpeedMs : 0);

    const effectiveMode: CameraMode =
      this.mode === "photo_orbit"
        ? "photo_orbit"
        : this.mode === "shuttle_passenger"
          ? "shuttle_passenger"
          : isDriving
            ? this.mode === "first_person"
              ? "first_person"
              : "vehicle_chase"
            : this.mode;
    const modeChanged = effectiveMode !== this.lastEffectiveMode;

    // Gentle chase alignment when driving fast (never fights manual orbit in shuttle_passenger or photo_orbit)
    if (effectiveMode === "vehicle_chase" && absVehicleSpeed > 2.0) {
      const desiredYaw = targetYaw + Math.PI;
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, safeDt * 2.4);
    }

    const pivot =
      effectiveMode === "first_person" && firstPersonEyePos
        ? firstPersonEyePos.clone()
        : targetPos.clone();

    if (!(effectiveMode === "first_person" && firstPersonEyePos)) {
      const targetTerrainY = sampleTerrainHeight(targetPos.x, targetPos.z);
      const rawPivotY =
        effectiveMode === "first_person"
          ? targetPos.y + (isDriving ? 0.62 : 1.62)
          : effectiveMode === "vehicle_chase"
            ? Math.max(targetPos.y + 1.78, targetTerrainY + 1.35)
            : effectiveMode === "shuttle_passenger"
              ? Math.max(targetPos.y + 1.68, targetTerrainY + 1.15)
              : Math.max(targetPos.y + 1.55, targetTerrainY + 0.95);

      if (effectiveMode === "first_person" || !this.pivotYInitialized || modeChanged) {
        this.smoothedPivotY = rawPivotY;
        this.pivotYInitialized = true;
      } else {
        const pivotRate = effectiveMode === "vehicle_chase" ? 10 : 14;
        const pivotAlpha = safeDt > 0 ? 1 - Math.exp(-pivotRate * safeDt) : 1;
        this.smoothedPivotY += (rawPivotY - this.smoothedPivotY) * pivotAlpha;
      }
      pivot.y = this.smoothedPivotY;
    }

    // Scenic over-shoulder lateral offset for open-canopy shuttle passenger view
    if (effectiveMode === "shuttle_passenger") {
      pivot.x += Math.cos(this.yaw) * SHUTTLE_PASSENGER_SHOULDER_OFFSET_M;
      pivot.z -= Math.sin(this.yaw) * SHUTTLE_PASSENGER_SHOULDER_OFFSET_M;
    }

    const desiredPos = new THREE.Vector3();
    const desiredLook = pivot.clone();
    let retractedImmediately = false;

    if (effectiveMode === "first_person") {
      this.activeDistance = 0;
      this.distanceInitialized = true;
      this.obstacleRetracted = false;
      desiredPos.copy(pivot);
      const lookDir = new THREE.Vector3(
        -Math.sin(this.yaw) * Math.cos(this.pitch),
        -Math.sin(this.pitch),
        -Math.cos(this.yaw) * Math.cos(this.pitch)
      );
      desiredLook.copy(pivot).addScaledVector(lookDir, 12);
    } else {
      const desiredDist =
        effectiveMode === "photo_orbit"
          ? this.photoDistance
          : effectiveMode === "vehicle_chase"
            ? VEHICLE_CHASE_BASE_DIST_M + Math.min(2.2, absVehicleSpeed * 0.08)
            : effectiveMode === "shuttle_passenger"
              ? SHUTTLE_PASSENGER_DIST_M
              : THIRD_PERSON_DIST_M;

      const safeDistFloor =
        effectiveMode === "photo_orbit"
          ? PHOTO_ORBIT_SAFE_DIST_FLOOR_M
          : effectiveMode === "vehicle_chase"
            ? VEHICLE_CHASE_SAFE_DIST_FLOOR_M
            : effectiveMode === "shuttle_passenger"
              ? SHUTTLE_PASSENGER_SAFE_DIST_FLOOR_M
              : THIRD_PERSON_SAFE_DIST_FLOOR_M;

      // Prevent chase camera from dipping low into motorcycle riders or vehicle roofs while orbiting
      const effectivePitch =
        effectiveMode === "vehicle_chase" ? Math.max(-0.08, this.pitch) : this.pitch;

      const dir = new THREE.Vector3(
        Math.sin(this.yaw) * Math.cos(effectivePitch),
        Math.sin(effectivePitch),
        Math.cos(this.yaw) * Math.cos(effectivePitch)
      ).normalize();

      // Obstacle raycast prevention with asymmetric spring-damped distance recovery (M10-T03):
      // instant pull-in on obstacle hit (zero wall clipping), smooth spring ease-out (~5.5/s) when clear
      const rawHitDist = raycastObstacle(pivot, dir, desiredDist);
      const hitDist =
        rawHitDist !== null && Number.isFinite(rawHitDist) && rawHitDist > 0
          ? Math.min(rawHitDist, desiredDist)
          : null;

      let targetSafeDist = desiredDist;
      if (hitDist !== null) {
        const padded = Math.max(safeDistFloor, hitDist - OBSTACLE_CLEARANCE_MARGIN_M);
        const wallCeiling = Math.max(0.45, hitDist - OBSTACLE_TIGHT_WALL_MARGIN_M);
        targetSafeDist = Math.min(padded, wallCeiling);
      }

      if (!this.distanceInitialized || modeChanged) {
        this.activeDistance = targetSafeDist;
        this.distanceInitialized = true;
      } else if (targetSafeDist < this.activeDistance) {
        this.activeDistance = targetSafeDist;
        retractedImmediately = hitDist !== null;
      } else if (targetSafeDist > this.activeDistance) {
        const recoverAlpha = safeDt > 0 ? 1 - Math.exp(-OBSTACLE_RECOVERY_RATE * safeDt) : 1;
        this.activeDistance += (targetSafeDist - this.activeDistance) * recoverAlpha;
        if (targetSafeDist - this.activeDistance < 1e-4) {
          this.activeDistance = targetSafeDist;
        }
      }

      this.obstacleRetracted = hitDist !== null || this.activeDistance < desiredDist - 0.02;
      desiredPos.copy(pivot).addScaledVector(dir, this.activeDistance);

      // Lift chase framing cleanly above rider helmet & vehicle roof if a tight wall compresses the boom
      if (
        effectiveMode === "vehicle_chase" &&
        this.activeDistance < VEHICLE_CHASE_ROOF_CLEAR_DIST_M
      ) {
        const compression = clamp(
          (VEHICLE_CHASE_ROOF_CLEAR_DIST_M - this.activeDistance) /
            (VEHICLE_CHASE_ROOF_CLEAR_DIST_M - 0.85),
          0,
          1
        );
        desiredPos.y += compression * VEHICLE_CHASE_MAX_ROOF_LIFT_M;
      }

      // Never clip below local terrain surface
      const terrainClearance = effectiveMode === "vehicle_chase" ? 0.65 : 0.45;
      const groundH = sampleTerrainHeight(desiredPos.x, desiredPos.z) + terrainClearance;
      if (desiredPos.y < groundH) {
        desiredPos.y = groundH;
      }

      if (effectiveMode === "vehicle_chase") {
        desiredLook.y += 0.32;
      } else if (effectiveMode === "shuttle_passenger") {
        desiredLook.y += 0.18;
      }
    }

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.initialized = true;
    } else if (effectiveMode === "first_person") {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
    } else if (retractedImmediately) {
      // Snap pull-in immediately on wall collision so the rendered camera never clips behind an obstacle
      this.currentPos.copy(desiredPos);
      const lookSmooth = safeDt > 0 ? 1 - Math.exp(-safeDt * 16) : 1;
      this.currentLook.lerp(desiredLook, lookSmooth);
    } else {
      const posRate = effectiveMode === "shuttle_passenger" ? 12 : 16;
      const posSmooth = safeDt > 0 ? 1 - Math.exp(-safeDt * posRate) : 1;
      const lookSmooth = safeDt > 0 ? 1 - Math.exp(-safeDt * 16) : 1;
      this.currentPos.lerp(desiredPos, posSmooth);
      this.currentLook.lerp(desiredLook, lookSmooth);
    }

    this.lastEffectiveMode = effectiveMode;
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
