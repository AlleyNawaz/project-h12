/**
 * Pure TypeScript data model for PROJECT H-12 left-hand lane-graph traffic simulation.
 * Zero Three.js or DOM dependencies so simulation executes deterministically in Node/Vitest.
 *
 * Coordinate system: local metric meters (+X East, +Y Up, +Z South).
 * Left-hand Pakistani lane convention: positive `leftHandOffsetM` offsets vehicles
 * toward the left side of the travel direction (`(+fwdZ, -fwdX)` in XZ).
 */

export type Vec2 = [number, number];

export type TrafficStopReason =
  | "none"
  | "lead_vehicle"
  | "pedestrian_crossing"
  | "junction_reserved"
  | "junction_exit_blocked"
  | "player_obstacle"
  | "parking_clearance"
  | "deadlock_replan"
  | "parked";

export type TrafficTurnSignal = "none" | "left" | "right";

export type TrafficParkingPhase =
  | "driving"
  | "approach"
  | "align"
  | "stop"
  | "parked"
  | "departure";

export interface TrafficCrossingZone {
  id: string;
  distanceAlongLaneM: number;
  halfWidthM: number;
}

export interface TrafficLane {
  id: string;
  name: string;
  points: Array<[number, number]>;
  speedLimitMs: number;
  leftHandOffsetM: number;
  stopLineDistanceM?: number;
  nextLaneIds: string[];
  junctionId?: string;
  priority: number;
  crossingZones?: Array<TrafficCrossingZone>;
}

export interface JunctionNode {
  id: string;
  center: [number, number];
  radiusM: number;
  capacity: number;
}

export interface ParkingBay {
  id: string;
  position: [number, number];
  yawRad: number;
  laneId: string;
  approachDistanceM: number;
  clearanceRadiusM: number;
  occupiedByVehicleId: string | null;
}

export interface TrafficNetwork {
  lanes: TrafficLane[];
  junctions: JunctionNode[];
  parkingBays: ParkingBay[];
}

export interface TrafficVehicleArchetypeSpec {
  readonly id: string;
  readonly lengthM: number;
  readonly widthM: number;
  readonly maxSpeedMs: number;
  readonly maxAccelMs2: number;
  readonly comfortDecelMs2: number;
  readonly maxBrakeDecelMs2: number;
  readonly openCabin: boolean;
}

export interface TrafficVehicleState {
  id: string;
  archetype: string;
  laneId: string;
  distanceAlongLaneM: number;
  position: [number, number];
  yawRad: number;
  speedMs: number;
  desiredSpeedMs: number;
  accelerationMs2: number;
  braking: boolean;
  turnSignal: TrafficTurnSignal;
  headlightsOn: boolean;
  stopReason: TrafficStopReason;
  reservationOwner: string | null;
  blockedDurationSec: number;
  parkingPhase: TrafficParkingPhase;
  targetParkingBayId: string | null;
  playerOccupied: boolean;
  offscreen: boolean;
  replanCount: number;
  riderVisible: boolean;
}

export interface TrafficVehicleSpawnSpec {
  id?: string;
  archetype?: string;
  laneId: string;
  distanceAlongLaneM?: number;
  speedMs?: number;
  desiredSpeedMs?: number;
  targetParkingBayId?: string | null;
  parkingPhase?: TrafficParkingPhase;
  /** Optional parked dwell time in seconds before auto-departing. Omit or null to wait for explicit departure. */
  parkedDurationSec?: number | null;
  playerOccupied?: boolean;
  /** Optional explicit first exit lane ID when reaching the end of the current lane. */
  plannedNextLaneId?: string | null;
}

export interface TrafficPedestrianObstacle {
  x: number;
  z: number;
  radiusM?: number;
}

export interface TrafficBlockedZone {
  x: number;
  z: number;
  radiusM: number;
}

export interface TrafficStepContext {
  pedestrians: ReadonlyArray<TrafficPedestrianObstacle>;
  playerPosition?: readonly [number, number];
  playerRadiusM?: number;
  playerOccupiedVehicleId?: string | null;
  blockedZones?: ReadonlyArray<TrafficBlockedZone>;
  streetLightsOn?: boolean;
}

export type DeadlockRecoveryAction =
  | "reroute_alternate_exit"
  | "yield_lower_priority_reservation"
  | "courtesy_creep";

export interface DeadlockLogEntry {
  id: string;
  timeSec: number;
  vehicleId: string;
  involvedVehicleIds: string[];
  junctionId: string | null;
  laneId: string;
  blockedDurationSec: number;
  reason: string;
  action: DeadlockRecoveryAction;
  previousNextLaneId: string | null;
  newNextLaneId: string | null;
  playerDistanceM: number | null;
  teleported: false;
}

export interface TrafficVehicleDiagnostic {
  id: string;
  laneId: string;
  speedMs: number;
  stopReason: TrafficStopReason;
  reservationOwner: string | null;
  blockedDurationSec: number;
  parkingPhase: TrafficParkingPhase;
}

export interface TrafficDiagnostics {
  totalVehicles: number;
  movingCount: number;
  stoppedCount: number;
  maxQueueLength: number;
  maxBlockedDurationSec: number;
  deadlockCount: number;
  stopReasonCounts: Record<TrafficStopReason, number>;
  vehicles: TrafficVehicleDiagnostic[];
}

export interface TrafficSimulationOptions {
  /** Blocked duration threshold (seconds) before explainable deadlock recovery activates. Default: 12. */
  deadlockThresholdSec?: number;
  /** Distance from player (meters) beyond which vehicles run coarse offscreen continuity. Default: 220. */
  offscreenDistanceM?: number;
  /** Deterministic PRNG seed for route choice and fleet staggering. Default: 1212. */
  seed?: number;
  /** Optional initial vehicles to spawn immediately. */
  initialVehicles?: ReadonlyArray<TrafficVehicleSpawnSpec>;
}

export interface OffscreenSweepOptions {
  /** Minimum distance from player required before a vehicle is eligible for culling. Default: 260. */
  maxDistanceM?: number;
  /** Optional cap on total active vehicles after sweep. */
  maxActiveCount?: number;
  /** Optional player-occupied vehicle ID that is strictly protected from culling. */
  playerOccupiedVehicleId?: string | null;
}

export interface OffscreenSweepResult {
  despawnedIds: string[];
  protectedIds: string[];
}
