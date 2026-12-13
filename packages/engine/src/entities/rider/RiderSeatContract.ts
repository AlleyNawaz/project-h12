import type * as THREE from "three";

export type RiderSeatPoseKind = "ride_motorcycle" | "seated_driver";

export type RiderCameraViewKind =
  | "third_person"
  | "first_person"
  | "vehicle_chase"
  | "photo_orbit";

export interface MountedSeatTargets {
  readonly seatId: string;
  readonly pose: RiderSeatPoseKind;
  readonly seatAnchor: THREE.Object3D;
  readonly leftGripTarget: THREE.Object3D;
  readonly rightGripTarget: THREE.Object3D;
  readonly leftFootpegTarget: THREE.Object3D;
  readonly rightFootpegTarget: THREE.Object3D;
  readonly steerAngleRad: number;
  readonly speedMs: number;
  readonly braking: boolean;
  readonly throttle: number;
  readonly leanRad: number;
  readonly torsoForwardLeanRad?: number;
  readonly openCabin: boolean;
  readonly cameraView: RiderCameraViewKind;
}

export interface RiderDiagnosticSnapshot {
  readonly mounted: boolean;
  readonly rigReady: boolean;
  readonly poseStatus: "provisional_procedural_ik" | "locomotion";
  readonly activeState: string;
  readonly modelUrl: string;
  readonly meshCount: number;
  readonly visibleMeshCount: number;
  readonly visibleAncestry: boolean;
  readonly worldBoundsMin: [number, number, number] | null;
  readonly worldBoundsMax: [number, number, number] | null;
  readonly saddleErrorM: number | null;
  readonly leftWristErrorM: number | null;
  readonly rightWristErrorM: number | null;
  readonly leftFootErrorM: number | null;
  readonly rightFootErrorM: number | null;
  readonly swapGeneration: number;
  readonly lastSwapError: string | null;
}
