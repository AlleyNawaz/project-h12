/**
 * Pure TypeScript types for the PROJECT H-12 Electric Campus Shuttle Loop simulation
 * (M27, M28). Zero Three.js or DOM imports so simulation runs deterministically in Node/Vitest.
 *
 * Coordinate system: local metric meters shifted from EPSG:32643 (+X East, +Y Up, +Z South).
 * Left-hand Pakistani lane convention: positive left-hand offset points along (+fwdZ, -fwdX).
 */

export type ShuttleVec2 = [number, number];

export type ShuttleStopId =
  | "stop_central_library"
  | "stop_jinnah_auditorium"
  | "stop_sports_medical"
  | "stop_concordia_1"
  | "stop_sada_igis"
  | "stop_seecs_concordia2";

export type ShuttlePhase =
  | "cruising"
  | "approaching_stop"
  | "boarding"
  | "departing"
  | "yield_blocked";

export type ShuttleBoardFailureReason =
  | "shuttle_not_found"
  | "already_boarded"
  | "shuttle_full"
  | "shuttle_moving_too_fast"
  | "shuttle_not_boarding";

export interface ShuttleStopAuthoringSpec {
  readonly id: ShuttleStopId;
  readonly name: string;
  readonly landmarkTag: string;
  readonly position: readonly [number, number];
}

export interface ShuttleRouteSample {
  readonly distanceM: number;
  readonly roadCenterX: number;
  readonly roadCenterZ: number;
  readonly x: number;
  readonly z: number;
  readonly fwdX: number;
  readonly fwdZ: number;
  readonly leftX: number;
  readonly leftZ: number;
  readonly yawRad: number;
  readonly leftHandOffsetM: number;
}

export interface ShuttleStopState {
  readonly id: string;
  readonly name: string;
  readonly landmarkTag: string;
  readonly index: number;
  readonly position: ShuttleVec2;
  readonly shelterPosition: ShuttleVec2;
  readonly alightPosition: ShuttleVec2;
  readonly routeDistanceM: number;
  readonly boardingYawRad: number;
  readonly waitingQueueIds: string[];
  readonly queueLength: number;
  readonly nextShuttleId: string | null;
  readonly nextShuttleName: string | null;
  readonly nextArrivalEtaSec: number;
  readonly nextShuttleDistanceM: number;
}

export interface ShuttlePassengerRecord {
  readonly id: string;
  readonly name: string;
  readonly isPlayer: boolean;
  readonly seatIndex: number;
  readonly originStopIndex: number;
  readonly destinationStopIndex: number;
  readonly boardedAtSimSec: number;
}

export interface ShuttleState {
  readonly id: string;
  readonly name: string;
  readonly lineName: string;
  readonly driverName: string;
  readonly position: ShuttleVec2;
  readonly yawRad: number;
  readonly speedMs: number;
  readonly wheelSpinRad: number;
  readonly routeDistanceM: number;
  readonly phase: ShuttlePhase;
  readonly currentStopIndex: number;
  readonly dockedStopIndex: number | null;
  readonly nextStopIndex: number;
  readonly nextStopName: string;
  readonly distanceToNextStopM: number;
  readonly etaToNextStopSec: number;
  readonly dwellRemainingSec: number;
  readonly capacity: number;
  readonly seats: ReadonlyArray<string | null>;
  readonly seatedPassengerIds: string[];
  readonly availableSeats: number;
  readonly passengers: ShuttlePassengerRecord[];
  readonly playerBoarded: boolean;
  readonly playerSeatIndex: number | null;
  readonly stopRequestedByPlayer: boolean;
  readonly blockedDurationSec: number;
  readonly recoveryCount: number;
  readonly recoveryActive: boolean;
  readonly doorsOpen: boolean;
  readonly lapsCompleted: number;
}

export interface ShuttleObstacle {
  readonly x: number;
  readonly z: number;
  readonly radiusM: number;
  readonly id?: string;
}

export interface ShuttleStepContext {
  readonly timeOfDayHours: number;
  readonly obstaclePositions?: ReadonlyArray<ShuttleObstacle>;
  readonly playerPosition?: readonly [number, number];
}

export interface ShuttleStepSnapshot {
  readonly simTimeSec: number;
  readonly shuttles: ShuttleState[];
  readonly stops: ShuttleStopState[];
}

export interface NearbyShuttleStopResult {
  readonly stop: ShuttleStopState;
  readonly distanceM: number;
  readonly queueLength: number;
  readonly nextShuttleId: string | null;
  readonly nextShuttleName: string | null;
  readonly etaSec: number;
  readonly shuttleDistanceM: number;
  readonly shuttlePhase: ShuttlePhase | null;
  readonly availableSeats: number;
  readonly capacity: number;
}

export interface BoardableShuttleResult {
  readonly shuttle: ShuttleState;
  readonly distanceM: number;
  readonly availableSeats: number;
  readonly nextStopName: string;
}

export interface ShuttleBoardResult {
  readonly ok: boolean;
  readonly reason: ShuttleBoardFailureReason | null;
  readonly shuttleId: string | null;
  readonly seatIndex: number | null;
  readonly seatId: "shuttle_passenger" | null;
  readonly nextStopIndex: number | null;
  readonly nextStopName: string | null;
}

export interface ShuttleRequestAlightResult {
  readonly ok: boolean;
  readonly reason: string | null;
  readonly shuttleId: string | null;
  readonly stopRequested: boolean;
  readonly canAlightNow: boolean;
  readonly nextStopIndex: number | null;
  readonly nextStopName: string | null;
  readonly etaToNextStopSec: number | null;
}

export interface ShuttleAlightResult {
  readonly ok: boolean;
  readonly alighted: boolean;
  readonly stopRequested: boolean;
  readonly reason: string | null;
  readonly shuttleId: string | null;
  readonly releasedSeatIndex: number | null;
  /** Safe left-curb alight coordinates `[x, z, yawRad]`, or null if stop was only requested. */
  readonly alightPose: [number, number, number] | null;
  readonly stopId: string | null;
  readonly stopName: string | null;
}

export interface ShuttleServiceHudSnapshot {
  readonly simTimeSec: number;
  readonly serviceActive: boolean;
  readonly lineName: string;
  readonly nearestStopId: string;
  readonly nearestStopName: string;
  readonly nearestStopDistanceM: number;
  readonly nearestStopQueueLength: number;
  readonly nextShuttleId: string;
  readonly nextShuttleName: string;
  readonly nextShuttleDistanceM: number;
  readonly nextShuttleEtaSec: number;
  readonly nextShuttlePhase: ShuttlePhase;
  readonly availableSeats: number;
  readonly capacity: number;
  readonly playerRiding: boolean;
  readonly ridingShuttleId: string | null;
  readonly ridingShuttleName: string | null;
  readonly ridingDriverName: string | null;
  readonly ridingSeatIndex: number | null;
  readonly ridingPhase: ShuttlePhase | null;
  readonly ridingNextStopId: string | null;
  readonly ridingNextStopName: string | null;
  readonly ridingEtaToNextStopSec: number | null;
  readonly stopRequested: boolean;
  readonly canBoardNearbyShuttle: boolean;
  readonly boardableShuttleId: string | null;
  readonly statusBanner: string;
}

export interface CampusShuttleSystemOptions {
  /** Nominal cruise speed along campus loop (m/s). Default tuned for ~50-58s two-shuttle headway. */
  readonly cruiseSpeedMs?: number;
  /** Nominal acceleration (m/s^2). Default: 4.5. */
  readonly maxAccelMs2?: number;
  /** Smooth braking deceleration into stops (m/s^2). Default: 5.0. */
  readonly comfortDecelMs2?: number;
  /** Emergency braking deceleration for obstacle yield (m/s^2). Default: 8.5. */
  readonly maxBrakeDecelMs2?: number;
  /** Dwell duration at each stop (seconds). Default: 4.2. */
  readonly dwellDurationSec?: number;
  /** Pakistani left-hand lane offset from road centerline (meters). Default: 1.65. */
  readonly leftHandOffsetM?: number;
  /** Wheel radius for physical wheel spin accumulation (meters). Default: 0.4. */
  readonly wheelRadiusM?: number;
  /** Forward corridor range for obstacle blocking detection (meters). Default: 9.0. */
  readonly obstacleStopDistanceM?: number;
  /** Blocked duration threshold before bounded creep/bypass recovery (seconds). Default: 6.0. */
  readonly blockedRecoverySec?: number;
  /** Seated passenger capacity per shuttle (excluding driver). Default: 6. */
  readonly capacity?: number;
  /** Enable ambient deterministic NPC stop queues. Default: true. */
  readonly enableAmbientQueues?: boolean;
  /** Deterministic PRNG seed. Default: 1207. */
  readonly seed?: number;
}
