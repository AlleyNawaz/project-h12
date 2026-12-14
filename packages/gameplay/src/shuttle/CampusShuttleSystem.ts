/**
 * Deterministic pure-TypeScript simulation of NUST Sector H-12's fictional
 * Electric Campus Shuttle Loop (M27, M28).
 *
 * Zero Three.js or DOM imports so simulation executes deterministically in Node/Vitest.
 * Coordinate system: local metric meters shifted from EPSG:32643 (+X East, +Y Up, +Z South).
 * Pakistani left-hand lane convention: left normal = (+fwdZ, -fwdX).
 */

import type {
  BoardableShuttleResult,
  CampusShuttleSystemOptions,
  NearbyShuttleStopResult,
  ShuttleAlightResult,
  ShuttleBoardResult,
  ShuttleObstacle,
  ShuttlePassengerRecord,
  ShuttlePhase,
  ShuttleRequestAlightResult,
  ShuttleRouteSample,
  ShuttleServiceHudSnapshot,
  ShuttleState,
  ShuttleStepContext,
  ShuttleStepSnapshot,
  ShuttleStopAuthoringSpec,
  ShuttleStopState,
  ShuttleVec2,
} from "./types";

export type {
  BoardableShuttleResult,
  CampusShuttleSystemOptions,
  NearbyShuttleStopResult,
  ShuttleAlightResult,
  ShuttleBoardFailureReason,
  ShuttleBoardResult,
  ShuttleObstacle,
  ShuttlePassengerRecord,
  ShuttlePhase,
  ShuttleRequestAlightResult,
  ShuttleRouteSample,
  ShuttleServiceHudSnapshot,
  ShuttleState,
  ShuttleStepContext,
  ShuttleStepSnapshot,
  ShuttleStopAuthoringSpec,
  ShuttleStopId,
  ShuttleStopState,
  ShuttleVec2,
} from "./types";

export const SHUTTLE_LINE_NAME = "Green Line Campus Loop";
export const SHUTTLE_PLAYER_ACTOR_ID = "player";
export const DEFAULT_SHUTTLE_CAPACITY = 6;
export const DEFAULT_SHUTTLE_CRUISE_SPEED_MS = 19.8;
export const DEFAULT_SHUTTLE_MAX_ACCEL_MS2 = 4.8;
export const DEFAULT_SHUTTLE_COMFORT_DECEL_MS2 = 5.4;
export const DEFAULT_SHUTTLE_MAX_BRAKE_DECEL_MS2 = 8.6;
export const DEFAULT_SHUTTLE_DWELL_SEC = 4.0;
export const DEFAULT_SHUTTLE_LEFT_HAND_OFFSET_M = 1.65;
export const DEFAULT_SHUTTLE_WHEEL_RADIUS_M = 0.4;
export const DEFAULT_SHUTTLE_OBSTACLE_STOP_DISTANCE_M = 9.0;
export const DEFAULT_SHUTTLE_BLOCKED_RECOVERY_SEC = 6.0;
export const DEFAULT_SHUTTLE_BOARD_MAX_SPEED_MS = 1.2;
export const DEFAULT_SHUTTLE_ALIGHT_MAX_SPEED_MS = 1.5;

const MAX_STEP_INPUT_SEC = 5.0;
const MAX_SUBSTEP_SEC = 0.05;
const SUBDIVISIONS_PER_SPAN = 14;
const SHUTTLE_CORRIDOR_HALF_WIDTH_M = 1.45;
const INTER_SHUTTLE_GAP_M = 14.0;
const SAFE_ALIGHT_LEFT_OFFSET_M = 2.65;
const SHELTER_LEFT_OFFSET_M = 3.2;
const RECOVERY_MANEUVER_DURATION_SEC = 8.5;
const RECOVERY_CREEP_SPEED_MS = 2.8;
const RECOVERY_MAX_LATERAL_M = 5.2;
const RECOVERY_SMALL_OBSTACLE_LATERAL_M = 2.35;
const STOP_REQUEST_MIN_DWELL_SEC = 5.5;

/**
 * 6 authored fictional stops along the Sector H-12 Electric Campus Shuttle Loop.
 * Ordered counter-clockwise so Pakistani left-hand travel places the left-curb doors
 * directly facing campus plazas, shelters, and academic halls at every stop.
 */
export const SHUTTLE_LOOP_STOPS: ReadonlyArray<ShuttleStopAuthoringSpec> = [
  {
    id: "stop_central_library",
    name: "Central Library Stop",
    landmarkTag: "NUST Central Library & Main Office",
    position: [240.0, 294.5],
  },
  {
    id: "stop_jinnah_auditorium",
    name: "Jinnah Auditorium Stop",
    landmarkTag: "Jinnah Auditorium East Promenade",
    position: [294.0, 174.0],
  },
  {
    id: "stop_sports_medical",
    name: "Sports Complex & Medical Stop",
    landmarkTag: "Sports Complex & S3H Boulevard",
    position: [294.0, 12.0],
  },
  {
    id: "stop_concordia_1",
    name: "Concordia 1 Dining Stop",
    landmarkTag: "Concordia 1 Courtyard",
    position: [-18.0, -148.0],
  },
  {
    id: "stop_sada_igis",
    name: "SADA & IGIS Stop",
    landmarkTag: "SADA & IGIS Corridor",
    position: [-145.0, -48.0],
  },
  {
    id: "stop_seecs_concordia2",
    name: "SEECS & Concordia 2 Stop",
    landmarkTag: "SEECS & Concordia 2 Promenade",
    position: [-84.0, 274.0],
  },
];

interface RawControlWaypoint {
  readonly point: readonly [number, number];
  readonly stopIndex?: number;
}

/**
 * Closed-loop campus ring control waypoints passing directly through all 6 authored stops
 * along verified collider-free campus corridors (>= 5.3 m left-lane clearance from every
 * Rapier building collider, 0 intersections with the Central Library arrival bay
 * X: [210..227], Z: [297..316], and strictly inside the peaceful Sector H-12 campus).
 */
const RAW_LOOP_CONTROL_WAYPOINTS: ReadonlyArray<RawControlWaypoint> = [
  { point: [240.0, 294.5], stopIndex: 0 }, // Central Library Stop
  { point: [272.0, 290.0] },
  { point: [290.0, 264.0] },
  { point: [294.0, 220.0] },
  { point: [294.0, 174.0], stopIndex: 1 }, // Jinnah Auditorium Stop
  { point: [294.0, 114.0] },
  { point: [294.0, 56.0] },
  { point: [294.0, 12.0], stopIndex: 2 }, // Sports Complex & Medical Stop
  { point: [284.0, -52.0] },
  { point: [220.0, -96.0] },
  { point: [124.0, -124.0] },
  { point: [44.0, -144.0] },
  { point: [-18.0, -148.0], stopIndex: 3 }, // Concordia 1 Dining Stop
  { point: [-62.0, -148.0] },
  { point: [-102.0, -142.0] },
  { point: [-106.0, -90.0] },
  { point: [-145.0, -48.0], stopIndex: 4 }, // SADA & IGIS Stop
  { point: [-152.0, 24.0] },
  { point: [-140.0, 118.0] },
  { point: [-116.0, 204.0] },
  { point: [-84.0, 274.0], stopIndex: 5 }, // SEECS & Concordia 2 Stop
  { point: [-74.0, 326.0] },
  { point: [-14.0, 344.0] },
  { point: [54.0, 344.0] },
  { point: [84.0, 366.0] },
  { point: [134.0, 374.0] },
  { point: [186.0, 374.0] },
  { point: [228.0, 364.0] },
  { point: [236.0, 328.0] },
  { point: [238.0, 304.0] },
];

const COMMUTER_NAMES: ReadonlyArray<string> = [
  "Hamza Siddiqui",
  "Areeba Kamran",
  "Usman Farooq",
  "Maham Qureshi",
  "Danish Mehmood",
  "Hira Nadeem",
  "Faisal Javed",
  "Noor Fatima",
  "Saad Rehman",
  "Laiba Tariq",
  "Komal Nawaz",
  "Zainab Bukhari",
  "Talha Akram",
  "Sadia Khalid",
  "Hassan Raza",
  "Amna Sohail",
];

interface RouteSegment {
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly startFwdX: number;
  readonly startFwdZ: number;
  readonly endFwdX: number;
  readonly endFwdZ: number;
  readonly startDistM: number;
  readonly endDistM: number;
  readonly lengthM: number;
}

interface CompiledClosedRoute {
  readonly points: readonly ShuttleVec2[];
  readonly segments: readonly RouteSegment[];
  readonly totalLengthM: number;
  readonly stopDistancesM: readonly number[];
  readonly leftHandOffsetM: number;
}

interface QueuedPassenger {
  readonly id: string;
  readonly name: string;
  readonly destinationStopIndex: number;
}

interface InternalStop {
  readonly spec: ShuttleStopAuthoringSpec;
  readonly index: number;
  readonly routeDistanceM: number;
  readonly boardingYawRad: number;
  readonly shelterPosition: ShuttleVec2;
  readonly alightPosition: ShuttleVec2;
  readonly queue: QueuedPassenger[];
  spawnTimerSec: number;
}

interface InternalShuttle {
  readonly id: string;
  readonly name: string;
  readonly lineName: string;
  readonly driverName: string;
  routeDistanceM: number;
  lateralOffsetM: number;
  position: ShuttleVec2;
  yawRad: number;
  speedMs: number;
  wheelSpinRad: number;
  phase: ShuttlePhase;
  currentStopIndex: number;
  dockedStopIndex: number | null;
  nextStopIndex: number;
  dwellRemainingSec: number;
  readonly capacity: number;
  readonly seats: Array<string | null>;
  readonly passengerMap: Map<string, ShuttlePassengerRecord>;
  playerBoarded: boolean;
  playerSeatIndex: number | null;
  stopRequestedByPlayer: boolean;
  blockedDurationSec: number;
  recoveryCount: number;
  recoveryActive: boolean;
  recoveryTimerSec: number;
  recoveryBypassSign: 1 | -1;
  doorsOpen: boolean;
  lapsCompleted: number;
  hasPassedStopZero: boolean;
  stopExchangeCounter: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function wrapLoopDistance(distanceM: number, totalLengthM: number): number {
  if (!Number.isFinite(distanceM) || totalLengthM <= 0) return 0;
  const mod = distanceM % totalLengthM;
  return mod < 0 ? mod + totalLengthM : mod;
}

function forwardLoopDistance(fromM: number, toM: number, totalLengthM: number): number {
  const diff = (toM - fromM) % totalLengthM;
  return diff < 0 ? diff + totalLengthM : diff;
}

function normalizeAngleRad(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Left-hand normal in right-handed XZ ground plane (+X East, +Y Up, +Z South):
 * `up (0, 1, 0) × forward (fwdX, 0, fwdZ) = (+fwdZ, 0, -fwdX)`.
 */
function computeLeftNormal(fwdX: number, fwdZ: number): [number, number] {
  return [fwdZ, -fwdX];
}

function deterministicHash(seed: number): number {
  const raw = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return raw - Math.floor(raw);
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Evaluates a centripetal Catmull-Rom spline (alpha = 0.5) between p1 and p2 at t in [0, 1].
 * Passes exactly through p1 (t = 0) and p2 (t = 1) with smooth C1 tangents and zero cusps.
 */
function evaluateCentripetalCatmullRom(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  p3: readonly [number, number],
  t: number
): ShuttleVec2 {
  const alpha = 0.5;
  const distPow = (a: readonly [number, number], b: readonly [number, number]): number => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return Math.pow(Math.max(d, 1e-4), alpha);
  };

  const t0 = 0;
  const t1 = t0 + distPow(p0, p1);
  const t2 = t1 + distPow(p1, p2);
  const t3 = t2 + distPow(p2, p3);

  const u = t1 + clamp(t, 0, 1) * (t2 - t1);

  const interp = (
    a: readonly [number, number],
    b: readonly [number, number],
    ta: number,
    tb: number
  ): ShuttleVec2 => {
    const denom = Math.max(tb - ta, 1e-6);
    const wa = (tb - u) / denom;
    const wb = (u - ta) / denom;
    return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb];
  };

  const a1 = interp(p0, p1, t0, t1);
  const a2 = interp(p1, p2, t1, t2);
  const a3 = interp(p2, p3, t2, t3);

  const b1 = interp(a1, a2, t0, t2);
  const b2 = interp(a2, a3, t1, t3);

  return interp(b1, b2, t1, t2);
}

function compileClosedShuttleRoute(leftHandOffsetM: number): CompiledClosedRoute {
  const nCtrl = RAW_LOOP_CONTROL_WAYPOINTS.length;
  const sampledPoints: ShuttleVec2[] = [];
  const stopVertexIndices = new Array<number>(SHUTTLE_LOOP_STOPS.length).fill(0);

  for (let i = 0; i < nCtrl; i++) {
    const ctrl = RAW_LOOP_CONTROL_WAYPOINTS[i]!;
    if (ctrl.stopIndex !== undefined) {
      stopVertexIndices[ctrl.stopIndex] = sampledPoints.length;
    }

    const p0 = RAW_LOOP_CONTROL_WAYPOINTS[(i - 1 + nCtrl) % nCtrl]!.point;
    const p1 = ctrl.point;
    const p2 = RAW_LOOP_CONTROL_WAYPOINTS[(i + 1) % nCtrl]!.point;
    const p3 = RAW_LOOP_CONTROL_WAYPOINTS[(i + 2) % nCtrl]!.point;

    for (let s = 0; s < SUBDIVISIONS_PER_SPAN; s++) {
      const t = s / SUBDIVISIONS_PER_SPAN;
      if (s === 0) {
        sampledPoints.push([p1[0], p1[1]]);
      } else {
        sampledPoints.push(evaluateCentripetalCatmullRom(p0, p1, p2, p3, t));
      }
    }
  }

  const nPts = sampledPoints.length;
  // Compute smooth unit forward tangent at each vertex across the closed loop
  const vertexFwd: Array<[number, number]> = new Array(nPts);
  for (let i = 0; i < nPts; i++) {
    const prev = sampledPoints[(i - 1 + nPts) % nPts]!;
    const curr = sampledPoints[i]!;
    const next = sampledPoints[(i + 1) % nPts]!;

    const dx1 = curr[0] - prev[0];
    const dz1 = curr[1] - prev[1];
    const l1 = Math.max(Math.hypot(dx1, dz1), 1e-6);

    const dx2 = next[0] - curr[0];
    const dz2 = next[1] - curr[1];
    const l2 = Math.max(Math.hypot(dx2, dz2), 1e-6);

    const avgX = dx1 / l1 + dx2 / l2;
    const avgZ = dz1 / l1 + dz2 / l2;
    const avgLen = Math.hypot(avgX, avgZ);
    if (avgLen > 1e-6) {
      vertexFwd[i] = [avgX / avgLen, avgZ / avgLen];
    } else {
      vertexFwd[i] = [dx2 / l2, dz2 / l2];
    }
  }

  const segments: RouteSegment[] = [];
  const cumulativeAtVertex: number[] = new Array(nPts).fill(0);
  let cursorDist = 0;

  for (let i = 0; i < nPts; i++) {
    cumulativeAtVertex[i] = cursorDist;
    const nextIdx = (i + 1) % nPts;
    const a = sampledPoints[i]!;
    const b = sampledPoints[nextIdx]!;
    const fA = vertexFwd[i]!;
    const fB = vertexFwd[nextIdx]!;
    const lengthM = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), 1e-4);

    segments.push({
      startX: a[0],
      startZ: a[1],
      endX: b[0],
      endZ: b[1],
      startFwdX: fA[0],
      startFwdZ: fA[1],
      endFwdX: fB[0],
      endFwdZ: fB[1],
      startDistM: cursorDist,
      endDistM: cursorDist + lengthM,
      lengthM,
    });
    cursorDist += lengthM;
  }

  const stopDistancesM = stopVertexIndices.map((vIdx) => cumulativeAtVertex[vIdx] ?? 0);

  return {
    points: sampledPoints,
    segments,
    totalLengthM: cursorDist,
    stopDistancesM,
    leftHandOffsetM,
  };
}

function sampleClosedRoute(
  route: CompiledClosedRoute,
  distanceM: number,
  extraLeftOffsetM = 0
): ShuttleRouteSample {
  const wrappedDist = wrapLoopDistance(distanceM, route.totalLengthM);

  // Binary search for segment containing wrappedDist
  let low = 0;
  let high = route.segments.length - 1;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (route.segments[mid]!.endDistM < wrappedDist) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  const seg = route.segments[low]!;
  const t = clamp((wrappedDist - seg.startDistM) / seg.lengthM, 0, 1);

  const laneX = seg.startX + (seg.endX - seg.startX) * t;
  const laneZ = seg.startZ + (seg.endZ - seg.startZ) * t;

  const rawFwdX = seg.startFwdX + (seg.endFwdX - seg.startFwdX) * t;
  const rawFwdZ = seg.startFwdZ + (seg.endFwdZ - seg.startFwdZ) * t;
  const fwdLen = Math.hypot(rawFwdX, rawFwdZ);
  const fwdX = fwdLen > 1e-6 ? rawFwdX / fwdLen : seg.startFwdX;
  const fwdZ = fwdLen > 1e-6 ? rawFwdZ / fwdLen : seg.startFwdZ;

  const [leftX, leftZ] = computeLeftNormal(fwdX, fwdZ);
  const yawRad = normalizeAngleRad(Math.atan2(fwdX, fwdZ));

  // Road centerline lies right of the left-hand shuttle lane by `leftHandOffsetM`.
  const roadCenterX = laneX - leftX * route.leftHandOffsetM;
  const roadCenterZ = laneZ - leftZ * route.leftHandOffsetM;

  return {
    distanceM: wrappedDist,
    roadCenterX,
    roadCenterZ,
    x: laneX + leftX * extraLeftOffsetM,
    z: laneZ + leftZ * extraLeftOffsetM,
    fwdX,
    fwdZ,
    leftX,
    leftZ,
    yawRad,
    leftHandOffsetM: route.leftHandOffsetM + extraLeftOffsetM,
  };
}

/**
 * Pure deterministic Electric Campus Shuttle Loop simulation for PROJECT H-12.
 */
export class CampusShuttleSystem {
  private readonly route: CompiledClosedRoute;
  private readonly stops: InternalStop[];
  private readonly shuttles: InternalShuttle[];

  private readonly cruiseSpeedMs: number;
  private readonly maxAccelMs2: number;
  private readonly comfortDecelMs2: number;
  private readonly maxBrakeDecelMs2: number;
  private readonly dwellDurationSec: number;
  private readonly wheelRadiusM: number;
  private readonly obstacleStopDistanceM: number;
  private readonly blockedRecoverySec: number;
  private readonly capacity: number;
  private readonly enableAmbientQueues: boolean;
  private readonly seed: number;

  private simTimeSec = 0;
  private npcSequenceCounter = 1;

  constructor(options: CampusShuttleSystemOptions = {}) {
    const leftHandOffsetM =
      options.leftHandOffsetM !== undefined &&
      Number.isFinite(options.leftHandOffsetM) &&
      options.leftHandOffsetM > 0
        ? options.leftHandOffsetM
        : DEFAULT_SHUTTLE_LEFT_HAND_OFFSET_M;

    this.cruiseSpeedMs =
      options.cruiseSpeedMs !== undefined &&
      Number.isFinite(options.cruiseSpeedMs) &&
      options.cruiseSpeedMs > 1
        ? options.cruiseSpeedMs
        : DEFAULT_SHUTTLE_CRUISE_SPEED_MS;
    this.maxAccelMs2 =
      options.maxAccelMs2 !== undefined &&
      Number.isFinite(options.maxAccelMs2) &&
      options.maxAccelMs2 > 0.5
        ? options.maxAccelMs2
        : DEFAULT_SHUTTLE_MAX_ACCEL_MS2;
    this.comfortDecelMs2 =
      options.comfortDecelMs2 !== undefined &&
      Number.isFinite(options.comfortDecelMs2) &&
      options.comfortDecelMs2 > 0.5
        ? options.comfortDecelMs2
        : DEFAULT_SHUTTLE_COMFORT_DECEL_MS2;
    this.maxBrakeDecelMs2 =
      options.maxBrakeDecelMs2 !== undefined &&
      Number.isFinite(options.maxBrakeDecelMs2) &&
      options.maxBrakeDecelMs2 >= this.comfortDecelMs2
        ? options.maxBrakeDecelMs2
        : Math.max(DEFAULT_SHUTTLE_MAX_BRAKE_DECEL_MS2, this.comfortDecelMs2);
    this.dwellDurationSec =
      options.dwellDurationSec !== undefined &&
      Number.isFinite(options.dwellDurationSec) &&
      options.dwellDurationSec >= 0.5
        ? options.dwellDurationSec
        : DEFAULT_SHUTTLE_DWELL_SEC;
    this.wheelRadiusM =
      options.wheelRadiusM !== undefined &&
      Number.isFinite(options.wheelRadiusM) &&
      options.wheelRadiusM > 0.1
        ? options.wheelRadiusM
        : DEFAULT_SHUTTLE_WHEEL_RADIUS_M;
    this.obstacleStopDistanceM =
      options.obstacleStopDistanceM !== undefined &&
      Number.isFinite(options.obstacleStopDistanceM) &&
      options.obstacleStopDistanceM > 1
        ? options.obstacleStopDistanceM
        : DEFAULT_SHUTTLE_OBSTACLE_STOP_DISTANCE_M;
    this.blockedRecoverySec =
      options.blockedRecoverySec !== undefined &&
      Number.isFinite(options.blockedRecoverySec) &&
      options.blockedRecoverySec > 0.5
        ? options.blockedRecoverySec
        : DEFAULT_SHUTTLE_BLOCKED_RECOVERY_SEC;
    this.capacity =
      options.capacity !== undefined &&
      Number.isInteger(options.capacity) &&
      options.capacity >= 1
        ? options.capacity
        : DEFAULT_SHUTTLE_CAPACITY;
    this.enableAmbientQueues = options.enableAmbientQueues ?? true;
    this.seed =
      options.seed !== undefined && Number.isFinite(options.seed)
        ? Math.floor(options.seed)
        : 1207;

    this.route = compileClosedShuttleRoute(leftHandOffsetM);

    // Initialize 6 authored stops along the compiled closed loop
    this.stops = SHUTTLE_LOOP_STOPS.map((spec, index) => {
      const routeDistanceM = this.route.stopDistancesM[index] ?? 0;
      const lanePose = sampleClosedRoute(this.route, routeDistanceM, 0);
      const shelterPose = sampleClosedRoute(this.route, routeDistanceM, SHELTER_LEFT_OFFSET_M);
      const alightPose = sampleClosedRoute(this.route, routeDistanceM, SAFE_ALIGHT_LEFT_OFFSET_M);
      return {
        spec,
        index,
        routeDistanceM,
        boardingYawRad: lanePose.yawRad,
        shelterPosition: [
          Number(shelterPose.x.toFixed(3)),
          Number(shelterPose.z.toFixed(3)),
        ],
        alightPosition: [
          Number(alightPose.x.toFixed(3)),
          Number(alightPose.z.toFixed(3)),
        ],
        queue: [],
        spawnTimerSec: 6 + index * 2.5,
      };
    });

    // Seed initial deterministic waiting queues at stops (leaving seats open for the player)
    if (this.enableAmbientQueues) {
      const initialCounts = [2, 2, 1, 2, 1, 2];
      for (let i = 0; i < this.stops.length; i++) {
        const count = initialCounts[i] ?? 1;
        for (let k = 0; k < count; k++) {
          this.spawnAmbientPassengerAtStop(i);
        }
      }
    }

    // Place 2 active electric shuttles spaced exactly 50% around the loop.
    // Shuttle A starts ~52 m upstream of Central Library Stop so the player sees it
    // approaching Scholar Avenue immediately upon spawning.
    const shuttle1StartS = wrapLoopDistance(
      this.stops[0]!.routeDistanceM - 52.0,
      this.route.totalLengthM
    );
    const shuttle2StartS = wrapLoopDistance(
      shuttle1StartS + this.route.totalLengthM * 0.5,
      this.route.totalLengthM
    );

    this.shuttles = [
      this.createShuttle(
        "shuttle_green_1",
        "Green Line Loop A",
        "Ustad Rashid",
        shuttle1StartS,
        10.5
      ),
      this.createShuttle(
        "shuttle_green_2",
        "Green Line Loop B",
        "Ustad Naveed",
        shuttle2StartS,
        10.5
      ),
    ];

    // Seed 2 deterministic onboard NPC passengers on each shuttle so shuttles feel alive
    // while preserving open seats (4/6 open) for immediate player boarding.
    if (this.enableAmbientQueues && this.capacity >= 3) {
      this.seedInitialOnboardPassengers(this.shuttles[0]!, 2);
      this.seedInitialOnboardPassengers(this.shuttles[1]!, 2);
    }
  }

  private createShuttle(
    id: string,
    name: string,
    driverName: string,
    startDistanceM: number,
    initialSpeedMs: number
  ): InternalShuttle {
    const wrappedS = wrapLoopDistance(startDistanceM, this.route.totalLengthM);
    const pose = sampleClosedRoute(this.route, wrappedS, 0);
    const { currentStopIndex, nextStopIndex } = this.locateBracketingStops(wrappedS);

    return {
      id,
      name,
      lineName: SHUTTLE_LINE_NAME,
      driverName,
      routeDistanceM: wrappedS,
      lateralOffsetM: 0,
      position: [pose.x, pose.z],
      yawRad: pose.yawRad,
      speedMs: clamp(initialSpeedMs, 0, this.cruiseSpeedMs),
      wheelSpinRad: 0,
      phase: "cruising",
      currentStopIndex,
      dockedStopIndex: null,
      nextStopIndex,
      dwellRemainingSec: 0,
      capacity: this.capacity,
      seats: new Array<string | null>(this.capacity).fill(null),
      passengerMap: new Map<string, ShuttlePassengerRecord>(),
      playerBoarded: false,
      playerSeatIndex: null,
      stopRequestedByPlayer: false,
      blockedDurationSec: 0,
      recoveryCount: 0,
      recoveryActive: false,
      recoveryTimerSec: 0,
      recoveryBypassSign: -1,
      doorsOpen: false,
      lapsCompleted: 0,
      hasPassedStopZero: false,
      stopExchangeCounter: 0,
    };
  }

  private locateBracketingStops(routeDistanceM: number): {
    currentStopIndex: number;
    nextStopIndex: number;
  } {
    const total = this.route.totalLengthM;
    let bestNextIdx = 0;
    let bestNextDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < this.stops.length; i++) {
      const stopDist = forwardLoopDistance(routeDistanceM, this.stops[i]!.routeDistanceM, total);
      const effectiveDist = stopDist < 1e-4 ? total : stopDist;
      if (effectiveDist < bestNextDist) {
        bestNextDist = effectiveDist;
        bestNextIdx = i;
      }
    }

    const currentStopIndex = (bestNextIdx - 1 + this.stops.length) % this.stops.length;
    return { currentStopIndex, nextStopIndex: bestNextIdx };
  }

  private pickDeterministicDestination(originStopIndex: number, actorId: string): number {
    const stopCount = this.stops.length;
    if (stopCount <= 1) return originStopIndex;
    const h = hashString(`${this.seed}:${actorId}:${originStopIndex}`);
    const hops = 1 + (h % (stopCount - 1));
    return (originStopIndex + hops) % stopCount;
  }

  private pickDeterministicName(actorId: string): string {
    const h = hashString(`${this.seed}:name:${actorId}`);
    return COMMUTER_NAMES[h % COMMUTER_NAMES.length] ?? "Campus Rider";
  }

  private spawnAmbientPassengerAtStop(stopIndex: number): void {
    const stop = this.stops[stopIndex];
    if (!stop) return;
    const seq = this.npcSequenceCounter++;
    const id = `shuttle_npc_${String(seq).padStart(4, "0")}`;
    const dest = this.pickDeterministicDestination(stopIndex, id);
    stop.queue.push({
      id,
      name: this.pickDeterministicName(id),
      destinationStopIndex: dest,
    });
  }

  private seedInitialOnboardPassengers(shuttle: InternalShuttle, count: number): void {
    for (let k = 0; k < count; k++) {
      const seq = this.npcSequenceCounter++;
      const id = `shuttle_npc_${String(seq).padStart(4, "0")}`;
      const origin = shuttle.currentStopIndex;
      const dest = (shuttle.nextStopIndex + (k % Math.max(1, this.stops.length - 1))) % this.stops.length;
      this.assignSeatAtomic(shuttle, {
        id,
        name: this.pickDeterministicName(id),
        isPlayer: false,
        originStopIndex: origin,
        destinationStopIndex: dest === origin ? (origin + 1) % this.stops.length : dest,
      });
    }
  }

  private isActorSeatedAnywhere(actorId: string): boolean {
    for (const shuttle of this.shuttles) {
      if (shuttle.passengerMap.has(actorId)) {
        return true;
      }
    }
    return false;
  }

  private isActorQueuedAnywhere(actorId: string): boolean {
    for (const stop of this.stops) {
      if (stop.queue.some((q) => q.id === actorId)) {
        return true;
      }
    }
    return false;
  }

  private assignSeatAtomic(
    shuttle: InternalShuttle,
    passenger: {
      id: string;
      name: string;
      isPlayer: boolean;
      originStopIndex: number;
      destinationStopIndex: number;
    }
  ): number | null {
    if (passenger.id.trim().length === 0) return null;
    if (this.isActorSeatedAnywhere(passenger.id)) return null;

    const freeIdx = shuttle.seats.indexOf(null);
    if (freeIdx === -1) return null;

    shuttle.seats[freeIdx] = passenger.id;
    shuttle.passengerMap.set(passenger.id, {
      id: passenger.id,
      name: passenger.name,
      isPlayer: passenger.isPlayer,
      seatIndex: freeIdx,
      originStopIndex: passenger.originStopIndex,
      destinationStopIndex: passenger.destinationStopIndex,
      boardedAtSimSec: this.simTimeSec,
    });

    if (passenger.isPlayer) {
      shuttle.playerBoarded = true;
      shuttle.playerSeatIndex = freeIdx;
      shuttle.stopRequestedByPlayer = false;
    }

    return freeIdx;
  }

  private releaseSeatAtomic(shuttle: InternalShuttle, actorId: string): number | null {
    const rec = shuttle.passengerMap.get(actorId);
    if (!rec) return null;

    const seatIndex = rec.seatIndex;
    if (shuttle.seats[seatIndex] === actorId) {
      shuttle.seats[seatIndex] = null;
    } else {
      // Defensive scan in case of unexpected mismatch
      const foundIdx = shuttle.seats.indexOf(actorId);
      if (foundIdx !== -1) {
        shuttle.seats[foundIdx] = null;
      }
    }
    shuttle.passengerMap.delete(actorId);

    if (rec.isPlayer || actorId === SHUTTLE_PLAYER_ACTOR_ID) {
      shuttle.playerBoarded = false;
      shuttle.playerSeatIndex = null;
      shuttle.stopRequestedByPlayer = false;
    }

    return seatIndex;
  }

  private getSeatedCount(shuttle: InternalShuttle): number {
    let count = 0;
    for (let i = 0; i < shuttle.seats.length; i++) {
      if (shuttle.seats[i] !== null) count += 1;
    }
    return count;
  }

  /**
   * Computes real kinematic travel time for `distanceM` starting at `startSpeedMs`,
   * cruising up to `cruiseSpeedMs`, and decelerating smoothly to rest at the stop.
   */
  private computeLegKinematicTimeSec(distanceM: number, startSpeedMs: number): number {
    if (!Number.isFinite(distanceM) || distanceM <= 0.05) return 0;

    const v0 = clamp(startSpeedMs, 0, this.cruiseSpeedMs);
    const vMax = this.cruiseSpeedMs;
    const a = this.maxAccelMs2;
    const d = this.comfortDecelMs2;

    const brakeDistFromV0 = (v0 * v0) / (2 * d);
    if (distanceM <= brakeDistFromV0) {
      return (2 * distanceM) / Math.max(v0, 0.8);
    }

    const accelDistToMax = Math.max(0, (vMax * vMax - v0 * v0) / (2 * a));
    const brakeDistFromMax = (vMax * vMax) / (2 * d);

    if (distanceM >= accelDistToMax + brakeDistFromMax) {
      const tAccel = Math.max(0, (vMax - v0) / a);
      const cruiseDist = distanceM - accelDistToMax - brakeDistFromMax;
      const tCruise = cruiseDist / vMax;
      const tBrake = vMax / d;
      return tAccel + tCruise + tBrake;
    }

    // Triangular speed profile peaking below cruise speed
    const peakSq = (2 * a * d * distanceM + d * v0 * v0) / (a + d);
    const vPeak = Math.sqrt(Math.max(v0 * v0, peakSq));
    const tAccel = Math.max(0, (vPeak - v0) / a);
    const tBrake = vPeak / d;
    return tAccel + tBrake;
  }

  /**
   * Computes ACTUAL ETA (seconds) for `shuttle` to arrive at `targetStopIndex`
   * from real remaining arc-length, current speed, intermediate stop dwells,
   * and obstacle yield delay (never a decoupled countdown timer).
   */
  private computeEtaToStop(shuttle: InternalShuttle, targetStopIndex: number): {
    distanceM: number;
    etaSec: number;
  } {
    const targetStop = this.stops[targetStopIndex];
    if (!targetStop) return { distanceM: 0, etaSec: 0 };

    if (shuttle.phase === "boarding" && shuttle.dockedStopIndex === targetStopIndex) {
      return { distanceM: 0, etaSec: 0 };
    }

    const totalLen = this.route.totalLengthM;
    const distanceM = forwardLoopDistance(shuttle.routeDistanceM, targetStop.routeDistanceM, totalLen);

    // Count intermediate stops strictly between shuttle's nextStop and targetStop
    let intermediateStops = 0;
    let cursorIdx = shuttle.nextStopIndex;
    let safety = 0;
    while (cursorIdx !== targetStopIndex && safety < this.stops.length) {
      intermediateStops += 1;
      cursorIdx = (cursorIdx + 1) % this.stops.length;
      safety += 1;
    }

    const perStopOverheadSec =
      this.dwellDurationSec +
      this.cruiseSpeedMs / (2 * this.maxAccelMs2) +
      this.cruiseSpeedMs / (2 * this.comfortDecelMs2);

    let etaSec = 0;

    if (shuttle.phase === "boarding") {
      etaSec += Math.max(0, shuttle.dwellRemainingSec);
      const firstLegDist = forwardLoopDistance(
        shuttle.routeDistanceM,
        this.stops[shuttle.nextStopIndex]!.routeDistanceM,
        totalLen
      );
      if (intermediateStops === 0) {
        etaSec += this.computeLegKinematicTimeSec(distanceM, 0);
      } else {
        const remainingAfterFirst = Math.max(0, distanceM - firstLegDist);
        etaSec += this.computeLegKinematicTimeSec(firstLegDist, 0);
        etaSec += remainingAfterFirst / this.cruiseSpeedMs;
        etaSec += intermediateStops * perStopOverheadSec;
      }
    } else if (shuttle.phase === "yield_blocked") {
      // While blocked, distance does not shrink and ETA accounts for remaining yield/recovery delay
      const expectedDelaySec = Math.max(
        0.5,
        this.blockedRecoverySec - shuttle.blockedDurationSec + 1.5
      );
      etaSec += expectedDelaySec;
      if (intermediateStops === 0) {
        etaSec += this.computeLegKinematicTimeSec(distanceM, 0);
      } else {
        const firstLegDist = forwardLoopDistance(
          shuttle.routeDistanceM,
          this.stops[shuttle.nextStopIndex]!.routeDistanceM,
          totalLen
        );
        const remainingAfterFirst = Math.max(0, distanceM - firstLegDist);
        etaSec += this.computeLegKinematicTimeSec(firstLegDist, 0);
        etaSec += remainingAfterFirst / this.cruiseSpeedMs;
        etaSec += intermediateStops * perStopOverheadSec;
      }
    } else if (intermediateStops === 0) {
      etaSec += this.computeLegKinematicTimeSec(distanceM, shuttle.speedMs);
    } else {
      const firstLegDist = forwardLoopDistance(
        shuttle.routeDistanceM,
        this.stops[shuttle.nextStopIndex]!.routeDistanceM,
        totalLen
      );
      const remainingAfterFirst = Math.max(0, distanceM - firstLegDist);
      etaSec += this.computeLegKinematicTimeSec(firstLegDist, shuttle.speedMs);
      etaSec += remainingAfterFirst / this.cruiseSpeedMs;
      etaSec += intermediateStops * perStopOverheadSec;
    }

    return {
      distanceM: Number(Math.max(0, distanceM).toFixed(3)),
      etaSec: Number(Math.max(0, Number.isFinite(etaSec) ? etaSec : 0).toFixed(2)),
    };
  }

  private findNextArrivingShuttleForStop(stopIndex: number): {
    shuttle: InternalShuttle;
    distanceM: number;
    etaSec: number;
  } {
    let bestShuttle = this.shuttles[0]!;
    let bestEta = Number.POSITIVE_INFINITY;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const shuttle of this.shuttles) {
      const est = this.computeEtaToStop(shuttle, stopIndex);
      if (est.etaSec < bestEta - 1e-4 || (Math.abs(est.etaSec - bestEta) <= 1e-4 && est.distanceM < bestDist)) {
        bestEta = est.etaSec;
        bestDist = est.distanceM;
        bestShuttle = shuttle;
      }
    }

    return {
      shuttle: bestShuttle,
      distanceM: bestDist,
      etaSec: bestEta,
    };
  }

  private detectForwardCorridorBlockage(
    shuttle: InternalShuttle,
    pose: ShuttleRouteSample,
    obstacles: ReadonlyArray<ShuttleObstacle>
  ): {
    blocked: boolean;
    blockedByShuttle: boolean;
    minClearanceM: number;
    obstacleLateralOffsetM: number;
  } {
    let blocked = false;
    let blockedByShuttle = false;
    let minClearanceM = Number.POSITIVE_INFINITY;
    let obstacleLateralOffsetM = 0;

    const stoppingDistM = (shuttle.speedMs * shuttle.speedMs) / (2 * this.maxBrakeDecelMs2);
    const dynamicLookaheadM = Math.max(this.obstacleStopDistanceM, stoppingDistM + 6.5);

    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i]!;
      if (!Number.isFinite(obs.x) || !Number.isFinite(obs.z)) continue;
      const radiusM = Number.isFinite(obs.radiusM) && obs.radiusM > 0 ? obs.radiusM : 0.6;
      const isVehicleObstacle = radiusM >= 1.5;

      const dx = obs.x - shuttle.position[0];
      const dz = obs.z - shuttle.position[1];
      const longDist = dx * pose.fwdX + dz * pose.fwdZ;
      const latDist = dx * pose.leftX + dz * pose.leftZ;

      const stopWindowM = isVehicleObstacle ? dynamicLookaheadM : this.obstacleStopDistanceM;
      const corridorHalfM =
        SHUTTLE_CORRIDOR_HALF_WIDTH_M + radiusM + (isVehicleObstacle ? 1.35 : 0);
      const clearanceM = longDist - radiusM - (isVehicleObstacle ? 2.65 : 0);
      const centerDistM = Math.hypot(dx, dz);
      // Only treat vehicles strictly ahead (longDist > 0.25) as blocking; vehicles already abreast
      // or behind clear out cleanly as the shuttle advances instead of locking both vehicles in place.
      const closeVehicleConflict =
        isVehicleObstacle &&
        longDist > 0.25 &&
        Math.abs(latDist) < corridorHalfM &&
        centerDistM < radiusM + 3.1;
      if (
        closeVehicleConflict ||
        (longDist > 0.25 &&
          clearanceM < stopWindowM &&
          Math.abs(latDist) < corridorHalfM)
      ) {
        blocked = true;
        const clampedClearance = closeVehicleConflict ? 0.1 : Math.max(0.1, clearanceM);
        if (clampedClearance < minClearanceM) {
          minClearanceM = clampedClearance;
          obstacleLateralOffsetM = latDist;
        }
      }
    }

    // Reciprocal shuttle-to-shuttle occupancy guard: never tailgate or overtake another shuttle
    for (const other of this.shuttles) {
      if (other.id === shuttle.id) continue;
      const loopGap = forwardLoopDistance(
        shuttle.routeDistanceM,
        other.routeDistanceM,
        this.route.totalLengthM
      );
      const dx = other.position[0] - shuttle.position[0];
      const dz = other.position[1] - shuttle.position[1];
      const euclideanDist = Math.hypot(dx, dz);
      const fwdDist = dx * pose.fwdX + dz * pose.fwdZ;

      if (
        (loopGap > 0.01 && loopGap < INTER_SHUTTLE_GAP_M) ||
        (euclideanDist < 12.0 && fwdDist > 0.1)
      ) {
        const effectiveGap = Math.min(loopGap, euclideanDist);
        const clearanceM = effectiveGap - 8.5;
        blocked = true;
        blockedByShuttle = true;
        if (clearanceM < minClearanceM) {
          minClearanceM = Math.max(0.1, clearanceM);
          obstacleLateralOffsetM = 0;
        }
      }
    }

    return { blocked, blockedByShuttle, minClearanceM, obstacleLateralOffsetM };
  }

  private executeStopExchange(shuttle: InternalShuttle, stopIndex: number): void {
    const stop = this.stops[stopIndex];
    if (!stop) return;

    shuttle.stopExchangeCounter += 1;

    // 1. Alight NPC passengers whose destination is this stop FIRST (atomically freeing seats)
    const alightingIds: string[] = [];
    for (const rec of shuttle.passengerMap.values()) {
      if (!rec.isPlayer && rec.destinationStopIndex === stopIndex) {
        alightingIds.push(rec.id);
      }
    }
    for (const npcId of alightingIds) {
      this.releaseSeatAtomic(shuttle, npcId);
    }

    // 2. Board waiting queue NPCs in strict FIFO order up to shuttle capacity
    while (stop.queue.length > 0 && this.getSeatedCount(shuttle) < shuttle.capacity) {
      const nextWaiting = stop.queue[0]!;
      // Prevent duplicate seating if actor already seated somewhere
      if (this.isActorSeatedAnywhere(nextWaiting.id)) {
        stop.queue.shift();
        continue;
      }

      const assignedSeat = this.assignSeatAtomic(shuttle, {
        id: nextWaiting.id,
        name: nextWaiting.name,
        isPlayer: false,
        originStopIndex: stopIndex,
        destinationStopIndex:
          nextWaiting.destinationStopIndex === stopIndex
            ? (stopIndex + 1) % this.stops.length
            : nextWaiting.destinationStopIndex,
      });

      if (assignedSeat === null) {
        break;
      }
      stop.queue.shift();
    }
  }

  private updateAmbientQueues(dtSec: number, timeOfDayHours: number): void {
    if (!this.enableAmbientQueues) return;

    const hour = ((timeOfDayHours % 24) + 24) % 24;
    const isPeak = (hour >= 7.5 && hour <= 10.5) || (hour >= 12.0 && hour <= 17.5);
    const isLateNight = hour >= 22.0 || hour < 6.0;

    const ambientSoftCap = isLateNight ? 1 : isPeak ? 3 : 2;
    const spawnIntervalSec = isLateNight ? 55.0 : isPeak ? 18.0 : 28.0;

    for (let i = 0; i < this.stops.length; i++) {
      const stop = this.stops[i]!;
      if (stop.queue.length >= ambientSoftCap) {
        continue;
      }
      stop.spawnTimerSec -= dtSec;
      if (stop.spawnTimerSec <= 0) {
        this.spawnAmbientPassengerAtStop(i);
        const jitter =
          0.75 + 0.5 * deterministicHash(this.seed + i * 31 + this.npcSequenceCounter * 7);
        stop.spawnTimerSec = spawnIntervalSec * jitter;
      }
    }
  }

  private stepSingleShuttle(
    shuttle: InternalShuttle,
    dtSec: number,
    obstacles: ReadonlyArray<ShuttleObstacle>
  ): void {
    const totalLen = this.route.totalLengthM;

    // Case 1: Boarding dwell at docked stop
    if (shuttle.phase === "boarding") {
      shuttle.speedMs = 0;
      shuttle.doorsOpen = true;
      shuttle.blockedDurationSec = 0;
      shuttle.dwellRemainingSec = Math.max(0, shuttle.dwellRemainingSec - dtSec);

      if (shuttle.dwellRemainingSec <= 0) {
        shuttle.doorsOpen = false;
        shuttle.dockedStopIndex = null;
        // Stop-request bell resets once doors close after servicing the requested stop
        shuttle.stopRequestedByPlayer = false;
        shuttle.phase = "departing";
      }

      const dockedPose = sampleClosedRoute(this.route, shuttle.routeDistanceM, 0);
      shuttle.position = [dockedPose.x, dockedPose.z];
      shuttle.yawRad = dockedPose.yawRad;
      return;
    }

    const basePose = sampleClosedRoute(this.route, shuttle.routeDistanceM, shuttle.lateralOffsetM);
    const nextStop = this.stops[shuttle.nextStopIndex]!;
    const distToNextStop = forwardLoopDistance(
      shuttle.routeDistanceM,
      nextStop.routeDistanceM,
      totalLen
    );

    const isBlockedByOtherShuttle = (pose: ShuttleRouteSample, sCandidate: number): boolean => {
      for (const other of this.shuttles) {
        if (other.id === shuttle.id) continue;
        const d = Math.hypot(pose.x - other.position[0], pose.z - other.position[1]);
        if (d < 9.0) {
          return true;
        }
        const fwdGap = forwardLoopDistance(sCandidate, other.routeDistanceM, totalLen);
        if (fwdGap < 9.0) {
          return true;
        }
      }
      return false;
    };

    const isPoseClearOfVehicles = (pose: ShuttleRouteSample, sCandidate: number): boolean => {
      for (let i = 0; i < obstacles.length; i++) {
        const obs = obstacles[i]!;
        if (!Number.isFinite(obs.x) || !Number.isFinite(obs.z)) continue;
        const r = Number.isFinite(obs.radiusM) && obs.radiusM > 0 ? obs.radiusM : 0.6;
        if (r < 1.5) continue; // Small pedestrian/cone bypasses use gentle lateral sweep
        const d = Math.hypot(pose.x - obs.x, pose.z - obs.z);
        if (d < r + 2.55) {
          return false;
        }
      }
      // Reciprocal shuttle occupancy guard: never approach another shuttle
      return !isBlockedByOtherShuttle(pose, sCandidate);
    };

    const maxLatStep = 4.5 * dtSec;

    // Case 2: Active bounded creep/bypass recovery maneuver (continuous lateral offset, never snaps)
    if (shuttle.recoveryActive) {
      const nextTimerSec = Math.max(0, shuttle.recoveryTimerSec - dtSec);
      const progress = clamp(
        1 - nextTimerSec / RECOVERY_MANEUVER_DURATION_SEC,
        0,
        1
      );

      // If approaching a stop bay that is itself occupied or while still laterally offset, advance
      // nextStopIndex immediately so recovery never slows/clamps against an occupied stop bay.
      let activeNextStop = nextStop;
      let activeDistToNextStop = distToNextStop;
      if (activeDistToNextStop <= 1.2) {
        const dockProbe = sampleClosedRoute(this.route, activeNextStop.routeDistanceM, 0);
        if (
          Math.abs(shuttle.lateralOffsetM) > maxLatStep + 0.01 ||
          !isPoseClearOfVehicles(dockProbe, activeNextStop.routeDistanceM)
        ) {
          shuttle.currentStopIndex = shuttle.nextStopIndex;
          shuttle.nextStopIndex = (shuttle.nextStopIndex + 1) % this.stops.length;
          activeNextStop = this.stops[shuttle.nextStopIndex]!;
          activeDistToNextStop = forwardLoopDistance(
            shuttle.routeDistanceM,
            activeNextStop.routeDistanceM,
            totalLen
          );
        }
      }

      // Strictly bounded creep speed during recovery (<= RECOVERY_CREEP_SPEED_MS, never runaway)
      const targetSpeed = Math.min(
        RECOVERY_CREEP_SPEED_MS,
        activeDistToNextStop > 2.0 ? RECOVERY_CREEP_SPEED_MS : 1.2
      );
      const candidateSpeed =
        shuttle.speedMs < targetSpeed
          ? Math.min(targetSpeed, shuttle.speedMs + 2.2 * dtSec)
          : Math.max(targetSpeed, shuttle.speedMs - this.comfortDecelMs2 * dtSec);

      const advanceM = Math.min(candidateSpeed * dtSec, Math.max(0, activeDistToNextStop));
      const candidateS = wrapLoopDistance(shuttle.routeDistanceM + advanceM, totalLen);

      // Determine whether a large vehicle (>= 1.5 m) occupies the corridor ahead
      const hasVehicleAhead = obstacles.some((obs) => {
        if (!Number.isFinite(obs.x) || !Number.isFinite(obs.z)) return false;
        const r = Number.isFinite(obs.radiusM) && obs.radiusM > 0 ? obs.radiusM : 0.6;
        if (r < 1.5) return false;
        const dx = obs.x - basePose.x;
        const dz = obs.z - basePose.z;
        const fwd = dx * basePose.fwdX + dz * basePose.fwdZ;
        return fwd > -3.5 && fwd < 12.0 && Math.hypot(dx, dz) < r + 7.5;
      });

      const gentleSweepLat =
        shuttle.recoveryBypassSign *
        Math.sin(Math.PI * progress) *
        RECOVERY_SMALL_OBSTACLE_LATERAL_M;

      let chosenLat: number | null = null;
      let shouldAdvanceForward = true;

      if (!hasVehicleAhead) {
        // Rate-limit gentle sweep identically to vehicle bypass so lateralOffsetM is always continuous
        const gentleDelta = gentleSweepLat - shuttle.lateralOffsetM;
        const steppedGentleLat =
          Math.abs(gentleDelta) <= maxLatStep
            ? gentleSweepLat
            : shuttle.lateralOffsetM + Math.sign(gentleDelta) * maxLatStep;
        const probe = sampleClosedRoute(this.route, candidateS, steppedGentleLat);
        if (isPoseClearOfVehicles(probe, candidateS)) {
          chosenLat = steppedGentleLat;
        }
      }

      if (chosenLat === null) {
        // Choose the smallest lateral offset along the preferred (or opposite) side that clears
        // all vehicles across the immediate lookahead window [0, 3, 6 m] so parked cars are bypassed cleanly.
        const sign = shuttle.recoveryBypassSign;
        const magnitudes = [0, 1.45, 2.35, 3.3, 4.25, RECOVERY_MAX_LATERAL_M];
        const orderedTargets: number[] = [0];
        for (let i = 1; i < magnitudes.length; i++) {
          const m = magnitudes[i]!;
          orderedTargets.push(sign * m, -sign * m);
        }

        let desiredTargetLat: number | null = null;
        for (const targetLat of orderedTargets) {
          const s0 = sampleClosedRoute(this.route, candidateS, targetLat);
          const s3 = sampleClosedRoute(
            this.route,
            wrapLoopDistance(candidateS + 3.0, totalLen),
            targetLat
          );
          const s6 = sampleClosedRoute(
            this.route,
            wrapLoopDistance(candidateS + 6.0, totalLen),
            targetLat
          );
          if (
            isPoseClearOfVehicles(s0, candidateS) &&
            isPoseClearOfVehicles(s3, wrapLoopDistance(candidateS + 3.0, totalLen)) &&
            isPoseClearOfVehicles(s6, wrapLoopDistance(candidateS + 6.0, totalLen))
          ) {
            desiredTargetLat = targetLat;
            break;
          }
        }
        if (desiredTargetLat === null) {
          // Fallback: any offset clear at candidateS + 2 m
          for (const targetLat of orderedTargets) {
            const s0 = sampleClosedRoute(this.route, candidateS, targetLat);
            const s2 = sampleClosedRoute(
              this.route,
              wrapLoopDistance(candidateS + 2.0, totalLen),
              targetLat
            );
            if (
              isPoseClearOfVehicles(s0, candidateS) &&
              isPoseClearOfVehicles(s2, wrapLoopDistance(candidateS + 2.0, totalLen))
            ) {
              desiredTargetLat = targetLat;
              break;
            }
          }
        }

        if (desiredTargetLat !== null) {
          if (desiredTargetLat * sign < -0.1) {
            shuttle.recoveryBypassSign = sign === 1 ? -1 : 1;
          }
          const delta = desiredTargetLat - shuttle.lateralOffsetM;
          const steppedLat =
            Math.abs(delta) <= maxLatStep
              ? desiredTargetLat
              : shuttle.lateralOffsetM + Math.sign(delta) * maxLatStep;

          const fwdProbe = sampleClosedRoute(this.route, candidateS, steppedLat);
          if (isPoseClearOfVehicles(fwdProbe, candidateS)) {
            chosenLat = steppedLat;
            shouldAdvanceForward = true;
          } else {
            // Pull out laterally first while holding routeDistanceM until the passing lane opens
            const holdProbe = sampleClosedRoute(this.route, shuttle.routeDistanceM, steppedLat);
            if (isPoseClearOfVehicles(holdProbe, shuttle.routeDistanceM)) {
              chosenLat = steppedLat;
              shouldAdvanceForward = false;
            }
          }
        }
      }

      if (chosenLat === null) {
        // Hold safely at current lateralOffsetM (never snapping onto an occupied centerline)
        // while still decrementing recoveryTimerSec so recovery never locks indefinitely.
        shuttle.recoveryTimerSec = nextTimerSec;
        shuttle.speedMs = 0;
        shuttle.phase = "yield_blocked";
        if (shuttle.recoveryTimerSec <= 0) {
          shuttle.recoveryActive = false;
          shuttle.blockedDurationSec = 0;
        }
        return;
      }

      shuttle.recoveryTimerSec = nextTimerSec;
      shuttle.lateralOffsetM = chosenLat;
      if (shouldAdvanceForward) {
        shuttle.speedMs = candidateSpeed;
        const prevS = shuttle.routeDistanceM;
        shuttle.routeDistanceM = candidateS;
        shuttle.wheelSpinRad += advanceM / this.wheelRadiusM;
        if (prevS > shuttle.routeDistanceM) {
          shuttle.hasPassedStopZero = true;
        }
      } else {
        shuttle.speedMs = 0.6;
      }

      const nextPose = sampleClosedRoute(this.route, shuttle.routeDistanceM, shuttle.lateralOffsetM);
      shuttle.position = [nextPose.x, nextPose.z];
      shuttle.yawRad = nextPose.yawRad;

      const remainingAfter = forwardLoopDistance(
        shuttle.routeDistanceM,
        activeNextStop.routeDistanceM,
        totalLen
      );
      if (remainingAfter <= 0.35) {
        const stopDockPose = sampleClosedRoute(this.route, activeNextStop.routeDistanceM, 0);
        if (
          Math.abs(shuttle.lateralOffsetM) <= maxLatStep + 0.01 &&
          isPoseClearOfVehicles(stopDockPose, activeNextStop.routeDistanceM)
        ) {
          shuttle.recoveryActive = false;
          shuttle.recoveryTimerSec = 0;
          shuttle.lateralOffsetM = 0;
          this.dockAtNextStop(shuttle);
          return;
        }
        // Stop bay itself is occupied or shuttle is still laterally offset: skip past smoothly
        shuttle.currentStopIndex = shuttle.nextStopIndex;
        shuttle.nextStopIndex = (shuttle.nextStopIndex + 1) % this.stops.length;
      }

      if (shuttle.recoveryTimerSec <= 0) {
        shuttle.recoveryActive = false;
        shuttle.phase = remainingAfter <= 42 ? "approaching_stop" : "cruising";
      } else {
        shuttle.phase = remainingAfter <= 42 ? "approaching_stop" : "cruising";
      }
      return;
    }

    // Case 3: Check forward obstacle corridor (< 9 m)
    const blockage = this.detectForwardCorridorBlockage(shuttle, basePose, obstacles);
    if (blockage.blocked) {
      shuttle.phase = "yield_blocked";
      shuttle.blockedDurationSec += dtSec;

      // Smoothly decelerate to 0 without overshoot or negative velocity
      if (shuttle.speedMs > 0) {
        const stopGap = Math.max(0.25, blockage.minClearanceM);
        const reqDecel = (shuttle.speedMs * shuttle.speedMs) / (2 * stopGap);
        const decel = clamp(
          Math.max(this.comfortDecelMs2, reqDecel * 1.15),
          this.comfortDecelMs2,
          this.maxBrakeDecelMs2
        );
        shuttle.speedMs = Math.max(0, shuttle.speedMs - decel * dtSec);
        if (shuttle.speedMs < 0.04 || blockage.minClearanceM <= 0.9) {
          shuttle.speedMs = 0;
        }
      }

      const creepDist = Math.min(shuttle.speedMs * dtSec, Math.max(0, distToNextStop - 0.5));
      if (creepDist > 0) {
        const nextS = wrapLoopDistance(shuttle.routeDistanceM + creepDist, totalLen);
        const creepPose = sampleClosedRoute(this.route, nextS, shuttle.lateralOffsetM);
        if (isPoseClearOfVehicles(creepPose, nextS)) {
          shuttle.routeDistanceM = nextS;
          shuttle.wheelSpinRad += creepDist / this.wheelRadiusM;
        } else {
          shuttle.speedMs = 0;
        }
      }

      // Maintain continuous lateralOffsetM while yielding — NEVER snap onto an occupied centerline
      const updatedPose = sampleClosedRoute(
        this.route,
        shuttle.routeDistanceM,
        shuttle.lateralOffsetM
      );
      shuttle.position = [updatedPose.x, updatedPose.z];
      shuttle.yawRad = updatedPose.yawRad;

      // Bounded recovery after blocked > blockedRecoverySec (6.0 s) — NEVER overtake another shuttle
      if (!blockage.blockedByShuttle && shuttle.blockedDurationSec > this.blockedRecoverySec) {
        shuttle.recoveryCount += 1;
        shuttle.recoveryActive = true;
        shuttle.recoveryTimerSec = RECOVERY_MANEUVER_DURATION_SEC;
        // Bypass toward the clearer side (away from obstacle lateral offset)
        shuttle.recoveryBypassSign = blockage.obstacleLateralOffsetM >= 0 ? -1 : 1;
        shuttle.blockedDurationSec = 0;
        shuttle.phase = "cruising";
      } else if (blockage.blockedByShuttle) {
        shuttle.blockedDurationSec = 0;
      }
      return;
    }

    // Case 4: Normal departing / cruising / approaching_stop kinematics
    // (Do NOT reset blockedDurationSec until finalPose passes live clearance below!)
    const fullBrakeDistM =
      (this.cruiseSpeedMs * this.cruiseSpeedMs) / (2 * this.comfortDecelMs2);
    const approachTriggerM = Math.max(38.0, fullBrakeDistM + 8.0);

    let targetSpeedMs = this.cruiseSpeedMs;

    if (distToNextStop <= approachTriggerM) {
      shuttle.phase = "approaching_stop";
      const kinematicTarget = Math.sqrt(
        Math.max(0, 2 * this.comfortDecelMs2 * Math.max(0, distToNextStop - 0.1))
      );
      const rollInFloor = distToNextStop > 0.35 ? 0.55 : 0;
      targetSpeedMs = clamp(Math.max(kinematicTarget, rollInFloor), 0, this.cruiseSpeedMs);
    } else if (shuttle.phase === "departing") {
      const distFromCurrentStop = forwardLoopDistance(
        this.stops[shuttle.currentStopIndex]!.routeDistanceM,
        shuttle.routeDistanceM,
        totalLen
      );
      if (shuttle.speedMs >= Math.min(4.5, this.cruiseSpeedMs * 0.35) || distFromCurrentStop >= 10.0) {
        shuttle.phase = "cruising";
      }
    } else {
      shuttle.phase = "cruising";
    }

    if (shuttle.speedMs < targetSpeedMs) {
      shuttle.speedMs = Math.min(targetSpeedMs, shuttle.speedMs + this.maxAccelMs2 * dtSec);
    } else if (shuttle.speedMs > targetSpeedMs) {
      const reqDecel =
        distToNextStop > 0.25
          ? (shuttle.speedMs * shuttle.speedMs) / (2 * distToNextStop)
          : this.maxBrakeDecelMs2;
      const decel = clamp(
        Math.max(this.comfortDecelMs2, reqDecel * 1.12),
        this.comfortDecelMs2,
        this.maxBrakeDecelMs2
      );
      shuttle.speedMs = Math.max(targetSpeedMs, shuttle.speedMs - decel * dtSec);
    }

    shuttle.speedMs = clamp(shuttle.speedMs, 0, this.cruiseSpeedMs);
    const stepDistM = shuttle.speedMs * dtSec;

    if (stepDistM >= distToNextStop - 0.12 || distToNextStop <= 0.25) {
      const stopDockPose = sampleClosedRoute(this.route, nextStop.routeDistanceM, 0);
      if (
        Math.abs(shuttle.lateralOffsetM) <= maxLatStep + 0.01 &&
        isPoseClearOfVehicles(stopDockPose, nextStop.routeDistanceM)
      ) {
        shuttle.blockedDurationSec = 0;
        shuttle.wheelSpinRad += Math.max(0, distToNextStop) / this.wheelRadiusM;
        shuttle.lateralOffsetM = 0;
        this.dockAtNextStop(shuttle);
        return;
      }
      // Stop bay is currently occupied or shuttle is still laterally offset: pass smoothly without snapping
      shuttle.currentStopIndex = shuttle.nextStopIndex;
      shuttle.nextStopIndex = (shuttle.nextStopIndex + 1) % this.stops.length;
    }

    const prevS = shuttle.routeDistanceM;
    const nextS = wrapLoopDistance(shuttle.routeDistanceM + stepDistM, totalLen);

    // Smoothly relax any post-bypass lateralOffsetM back toward 0 ONLY while clear of vehicles
    let nextLat = shuttle.lateralOffsetM;
    if (Math.abs(nextLat) > 0.001) {
      const relaxStep = Math.min(Math.abs(nextLat), 2.4 * dtSec);
      const candidateLat = nextLat - Math.sign(nextLat) * relaxStep;
      const relaxedPose = sampleClosedRoute(this.route, nextS, candidateLat);
      if (isPoseClearOfVehicles(relaxedPose, nextS)) {
        nextLat = Math.abs(candidateLat) < 0.005 ? 0 : candidateLat;
      }
    }

    const finalPose = sampleClosedRoute(this.route, nextS, nextLat);
    if (!isPoseClearOfVehicles(finalPose, nextS)) {
      shuttle.speedMs = 0;
      shuttle.phase = "yield_blocked";
      if (isBlockedByOtherShuttle(finalPose, nextS)) {
        shuttle.blockedDurationSec = 0;
      } else {
        // Count obstacle holds near abreast vehicles/occupied stops so recovery triggers cleanly
        shuttle.blockedDurationSec += dtSec;
        if (shuttle.blockedDurationSec > this.blockedRecoverySec) {
          shuttle.recoveryCount += 1;
          shuttle.recoveryActive = true;
          shuttle.recoveryTimerSec = RECOVERY_MANEUVER_DURATION_SEC;
          shuttle.blockedDurationSec = 0;
          shuttle.phase = "cruising";
        }
      }
      return;
    }

    // Confirmed clear corridor & movement: reset blocked timer
    shuttle.blockedDurationSec = 0;

    shuttle.routeDistanceM = nextS;
    shuttle.lateralOffsetM = nextLat;
    shuttle.wheelSpinRad += stepDistM / this.wheelRadiusM;

    if (prevS > shuttle.routeDistanceM) {
      shuttle.hasPassedStopZero = true;
    }

    shuttle.position = [finalPose.x, finalPose.z];
    shuttle.yawRad = finalPose.yawRad;
  }

  private dockAtNextStop(shuttle: InternalShuttle): void {
    const arrivedStopIdx = shuttle.nextStopIndex;
    const stop = this.stops[arrivedStopIdx]!;

    if (arrivedStopIdx === 0 && shuttle.hasPassedStopZero) {
      shuttle.lapsCompleted += 1;
    }
    if (arrivedStopIdx === 0) {
      shuttle.hasPassedStopZero = true;
    }

    shuttle.routeDistanceM = stop.routeDistanceM;
    shuttle.speedMs = 0;
    shuttle.currentStopIndex = arrivedStopIdx;
    shuttle.dockedStopIndex = arrivedStopIdx;
    shuttle.nextStopIndex = (arrivedStopIdx + 1) % this.stops.length;
    shuttle.phase = "boarding";
    shuttle.doorsOpen = true;
    shuttle.blockedDurationSec = 0;
    shuttle.dwellRemainingSec = shuttle.stopRequestedByPlayer
      ? Math.max(this.dwellDurationSec, STOP_REQUEST_MIN_DWELL_SEC)
      : this.dwellDurationSec;

    const dockedPose = sampleClosedRoute(this.route, shuttle.routeDistanceM, 0);
    shuttle.position = [dockedPose.x, dockedPose.z];
    shuttle.yawRad = dockedPose.yawRad;

    this.executeStopExchange(shuttle, arrivedStopIdx);
  }

  private buildShuttleSnapshot(shuttle: InternalShuttle): ShuttleState {
    const seatedPassengerIds: string[] = [];
    for (let i = 0; i < shuttle.seats.length; i++) {
      const id = shuttle.seats[i];
      if (id !== null && id !== undefined) {
        seatedPassengerIds.push(id);
      }
    }

    const passengers: ShuttlePassengerRecord[] = [];
    for (let i = 0; i < shuttle.seats.length; i++) {
      const id = shuttle.seats[i];
      if (id !== null && id !== undefined) {
        const rec = shuttle.passengerMap.get(id);
        if (rec) {
          passengers.push({ ...rec });
        }
      }
    }

    const nextStop = this.stops[shuttle.nextStopIndex]!;
    const etaInfo = this.computeEtaToStop(shuttle, shuttle.nextStopIndex);

    return {
      id: shuttle.id,
      name: shuttle.name,
      lineName: shuttle.lineName,
      driverName: shuttle.driverName,
      position: [shuttle.position[0], shuttle.position[1]],
      yawRad: shuttle.yawRad,
      speedMs: Number(shuttle.speedMs.toFixed(4)),
      wheelSpinRad: shuttle.wheelSpinRad,
      routeDistanceM: Number(shuttle.routeDistanceM.toFixed(4)),
      phase: shuttle.phase,
      currentStopIndex: shuttle.currentStopIndex,
      dockedStopIndex: shuttle.dockedStopIndex,
      nextStopIndex: shuttle.nextStopIndex,
      nextStopName: nextStop.spec.name,
      distanceToNextStopM: etaInfo.distanceM,
      etaToNextStopSec: etaInfo.etaSec,
      dwellRemainingSec: Number(shuttle.dwellRemainingSec.toFixed(3)),
      capacity: shuttle.capacity,
      seats: [...shuttle.seats],
      seatedPassengerIds,
      availableSeats: shuttle.capacity - seatedPassengerIds.length,
      passengers,
      playerBoarded: shuttle.playerBoarded,
      playerSeatIndex: shuttle.playerSeatIndex,
      stopRequestedByPlayer: shuttle.stopRequestedByPlayer,
      blockedDurationSec: Number(shuttle.blockedDurationSec.toFixed(3)),
      recoveryCount: shuttle.recoveryCount,
      recoveryActive: shuttle.recoveryActive,
      doorsOpen: shuttle.doorsOpen,
      lapsCompleted: shuttle.lapsCompleted,
    };
  }

  private buildStopSnapshot(stop: InternalStop): ShuttleStopState {
    const nextArriving = this.findNextArrivingShuttleForStop(stop.index);
    return {
      id: stop.spec.id,
      name: stop.spec.name,
      landmarkTag: stop.spec.landmarkTag,
      index: stop.index,
      position: [stop.spec.position[0], stop.spec.position[1]],
      shelterPosition: [stop.shelterPosition[0], stop.shelterPosition[1]],
      alightPosition: [stop.alightPosition[0], stop.alightPosition[1]],
      routeDistanceM: Number(stop.routeDistanceM.toFixed(3)),
      boardingYawRad: stop.boardingYawRad,
      waitingQueueIds: stop.queue.map((q) => q.id),
      queueLength: stop.queue.length,
      nextShuttleId: nextArriving.shuttle.id,
      nextShuttleName: nextArriving.shuttle.name,
      nextArrivalEtaSec: nextArriving.etaSec,
      nextShuttleDistanceM: nextArriving.distanceM,
    };
  }

  private findInternalShuttle(shuttleId: string): InternalShuttle | undefined {
    return this.shuttles.find((s) => s.id === shuttleId);
  }

  private isShuttleBoardable(shuttle: InternalShuttle): boolean {
    if (this.getSeatedCount(shuttle) >= shuttle.capacity) {
      return false;
    }
    if (shuttle.phase === "boarding") {
      return true;
    }
    if (
      (shuttle.phase === "approaching_stop" || shuttle.phase === "departing") &&
      shuttle.speedMs < DEFAULT_SHUTTLE_BOARD_MAX_SPEED_MS
    ) {
      return true;
    }
    return false;
  }

  private computeSafeAlightPose(shuttle: InternalShuttle): [number, number, number] {
    const curbPose = sampleClosedRoute(
      this.route,
      shuttle.routeDistanceM,
      SAFE_ALIGHT_LEFT_OFFSET_M
    );
    return [
      Number(curbPose.x.toFixed(4)),
      Number(curbPose.z.toFixed(4)),
      curbPose.yawRad,
    ];
  }

  /**
   * Advances the electric campus shuttle loop simulation by `dt` seconds.
   * Uses clamped substeps so fixed 60 Hz or coarser caller steps stay smooth and deterministic.
   */
  public step(
    dt: number,
    context: ShuttleStepContext = { timeOfDayHours: 10.0 }
  ): ShuttleStepSnapshot {
    if (!Number.isFinite(dt) || dt <= 0) {
      return {
        simTimeSec: this.simTimeSec,
        shuttles: this.getShuttles(),
        stops: this.getStops(),
      };
    }

    const totalDt = clamp(dt, 0, MAX_STEP_INPUT_SEC);
    const substeps = Math.max(1, Math.ceil(totalDt / MAX_SUBSTEP_SEC));
    const subDt = totalDt / substeps;
    const obstacles = context.obstaclePositions ?? [];
    const timeOfDayHours = Number.isFinite(context.timeOfDayHours)
      ? context.timeOfDayHours
      : 10.0;

    for (let s = 0; s < substeps; s++) {
      this.simTimeSec += subDt;
      this.updateAmbientQueues(subDt, timeOfDayHours);
      for (const shuttle of this.shuttles) {
        this.stepSingleShuttle(shuttle, subDt, obstacles);
      }
    }

    return {
      simTimeSec: this.simTimeSec,
      shuttles: this.getShuttles(),
      stops: this.getStops(),
    };
  }

  /**
   * Enqueues a fictional NPC waiting passenger at the back of a stop's FIFO queue.
   */
  public enqueueWaitingPassenger(
    stopId: string,
    passengerId: string,
    destinationStopIndex?: number
  ): boolean {
    const trimmed = passengerId.trim();
    if (trimmed.length === 0 || trimmed === SHUTTLE_PLAYER_ACTOR_ID) {
      return false;
    }
    const stop = this.stops.find((s) => s.spec.id === stopId);
    if (!stop) return false;
    if (this.isActorQueuedAnywhere(trimmed) || this.isActorSeatedAnywhere(trimmed)) {
      return false;
    }

    const validDest =
      destinationStopIndex !== undefined &&
      Number.isInteger(destinationStopIndex) &&
      destinationStopIndex >= 0 &&
      destinationStopIndex < this.stops.length &&
      destinationStopIndex !== stop.index
        ? destinationStopIndex
        : this.pickDeterministicDestination(stop.index, trimmed);

    stop.queue.push({
      id: trimmed,
      name: this.pickDeterministicName(trimmed),
      destinationStopIndex: validDest,
    });
    return true;
  }

  /**
   * Returns the nearest authored shuttle stop within `maxRangeM` (default 12 m)
   * together with live approaching shuttle ETA and waiting queue length.
   */
  public findNearbyStop(
    x: number,
    z: number,
    maxRangeM = 12
  ): NearbyShuttleStopResult | null {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(maxRangeM) || maxRangeM <= 0) {
      return null;
    }

    let bestStop: InternalStop | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const stop of this.stops) {
      const d = Math.hypot(stop.spec.position[0] - x, stop.spec.position[1] - z);
      if (d <= maxRangeM && d < bestDist) {
        bestDist = d;
        bestStop = stop;
      }
    }

    if (!bestStop) return null;

    const stopSnapshot = this.buildStopSnapshot(bestStop);
    const arriving = this.findNextArrivingShuttleForStop(bestStop.index);
    const shuttleSnap = this.buildShuttleSnapshot(arriving.shuttle);

    return {
      stop: stopSnapshot,
      distanceM: Number(bestDist.toFixed(3)),
      queueLength: stopSnapshot.queueLength,
      nextShuttleId: shuttleSnap.id,
      nextShuttleName: shuttleSnap.name,
      etaSec: arriving.etaSec,
      shuttleDistanceM: arriving.distanceM,
      shuttlePhase: shuttleSnap.phase,
      availableSeats: shuttleSnap.availableSeats,
      capacity: shuttleSnap.capacity,
    };
  }

  /**
   * Returns the nearest shuttle within `maxRangeM` (default 9 m) currently in `"boarding"`
   * (or slow `"approaching_stop"` / `"departing"` < 1.2 m/s) with an available passenger seat.
   */
  public findBoardableShuttle(
    x: number,
    z: number,
    maxRangeM = 9
  ): BoardableShuttleResult | null {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(maxRangeM) || maxRangeM <= 0) {
      return null;
    }

    let bestShuttle: InternalShuttle | null = null;
    let bestDist = Number.POSITIVE_INFINITY;

    for (const shuttle of this.shuttles) {
      if (!this.isShuttleBoardable(shuttle)) continue;
      const d = Math.hypot(shuttle.position[0] - x, shuttle.position[1] - z);
      if (d <= maxRangeM && d < bestDist) {
        bestDist = d;
        bestShuttle = shuttle;
      }
    }

    if (!bestShuttle) return null;

    const snap = this.buildShuttleSnapshot(bestShuttle);
    return {
      shuttle: snap,
      distanceM: Number(bestDist.toFixed(3)),
      availableSeats: snap.availableSeats,
      nextStopName: snap.nextStopName,
    };
  }

  /**
   * Atomically assigns an open passenger seat (`0..capacity-1`) to `"player"` on `shuttleId`.
   * Fails cleanly with a descriptive reason if full, moving too fast, not boarding, or already boarded.
   */
  public boardPlayer(shuttleId: string): ShuttleBoardResult {
    const shuttle = this.findInternalShuttle(shuttleId);
    if (!shuttle) {
      return {
        ok: false,
        reason: "shuttle_not_found",
        shuttleId: null,
        seatIndex: null,
        seatId: null,
        nextStopIndex: null,
        nextStopName: null,
      };
    }

    if (this.isActorSeatedAnywhere(SHUTTLE_PLAYER_ACTOR_ID)) {
      return {
        ok: false,
        reason: "already_boarded",
        shuttleId: shuttle.id,
        seatIndex: shuttle.playerSeatIndex,
        seatId: null,
        nextStopIndex: shuttle.nextStopIndex,
        nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
      };
    }

    if (shuttle.speedMs >= DEFAULT_SHUTTLE_BOARD_MAX_SPEED_MS) {
      return {
        ok: false,
        reason: "shuttle_moving_too_fast",
        shuttleId: shuttle.id,
        seatIndex: null,
        seatId: null,
        nextStopIndex: shuttle.nextStopIndex,
        nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
      };
    }

    if (
      shuttle.phase !== "boarding" &&
      shuttle.phase !== "approaching_stop" &&
      shuttle.phase !== "departing"
    ) {
      return {
        ok: false,
        reason: "shuttle_not_boarding",
        shuttleId: shuttle.id,
        seatIndex: null,
        seatId: null,
        nextStopIndex: shuttle.nextStopIndex,
        nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
      };
    }

    if (this.getSeatedCount(shuttle) >= shuttle.capacity) {
      return {
        ok: false,
        reason: "shuttle_full",
        shuttleId: shuttle.id,
        seatIndex: null,
        seatId: null,
        nextStopIndex: shuttle.nextStopIndex,
        nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
      };
    }

    const assignedSeat = this.assignSeatAtomic(shuttle, {
      id: SHUTTLE_PLAYER_ACTOR_ID,
      name: "Player",
      isPlayer: true,
      originStopIndex: shuttle.currentStopIndex,
      destinationStopIndex: shuttle.nextStopIndex,
    });

    if (assignedSeat === null) {
      return {
        ok: false,
        reason: "shuttle_full",
        shuttleId: shuttle.id,
        seatIndex: null,
        seatId: null,
        nextStopIndex: shuttle.nextStopIndex,
        nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
      };
    }

    return {
      ok: true,
      reason: null,
      shuttleId: shuttle.id,
      seatIndex: assignedSeat,
      seatId: "shuttle_passenger",
      nextStopIndex: shuttle.nextStopIndex,
      nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
    };
  }

  /**
   * Signals `"Stop Requested"` on the player's current shuttle so the HUD shows
   * the request and the shuttle holds doors open cleanly at the next stop.
   */
  public requestPlayerAlight(shuttleId: string): ShuttleRequestAlightResult {
    const shuttle = this.findInternalShuttle(shuttleId);
    if (!shuttle) {
      return {
        ok: false,
        reason: "shuttle_not_found",
        shuttleId: null,
        stopRequested: false,
        canAlightNow: false,
        nextStopIndex: null,
        nextStopName: null,
        etaToNextStopSec: null,
      };
    }

    if (!shuttle.playerBoarded) {
      return {
        ok: false,
        reason: "player_not_boarded",
        shuttleId: shuttle.id,
        stopRequested: false,
        canAlightNow: false,
        nextStopIndex: shuttle.nextStopIndex,
        nextStopName: this.stops[shuttle.nextStopIndex]!.spec.name,
        etaToNextStopSec: null,
      };
    }

    shuttle.stopRequestedByPlayer = true;
    const canAlightNow =
      shuttle.phase === "boarding" || shuttle.speedMs < DEFAULT_SHUTTLE_ALIGHT_MAX_SPEED_MS;
    const nextStop = this.stops[shuttle.nextStopIndex]!;
    const eta = this.computeEtaToStop(shuttle, shuttle.nextStopIndex);

    return {
      ok: true,
      reason: null,
      shuttleId: shuttle.id,
      stopRequested: true,
      canAlightNow,
      nextStopIndex: shuttle.nextStopIndex,
      nextStopName: nextStop.spec.name,
      etaToNextStopSec: eta.etaSec,
    };
  }

  /**
   * Alights the player from `shuttleId`.
   * - If the shuttle is at a stop (`phase === "boarding"`) or slow (`speedMs < 1.5`),
   *   atomically releases the player's seat and returns safe left-curb `[x, z, yawRad]`.
   * - If cruising and `forceImmediate` is false, sets `stopRequestedByPlayer = true`
   *   so the shuttle displays `"Stop Requested"` for smooth alighting at the next stop.
   * - If `forceImmediate` is true, halts the shuttle safely and alights onto the left curb.
   */
  public alightPlayer(shuttleId: string, forceImmediate = false): ShuttleAlightResult {
    const shuttle = this.findInternalShuttle(shuttleId);
    if (!shuttle) {
      return {
        ok: false,
        alighted: false,
        stopRequested: false,
        reason: "shuttle_not_found",
        shuttleId: null,
        releasedSeatIndex: null,
        alightPose: null,
        stopId: null,
        stopName: null,
      };
    }

    if (!shuttle.playerBoarded) {
      return {
        ok: false,
        alighted: false,
        stopRequested: false,
        reason: "player_not_boarded",
        shuttleId: shuttle.id,
        releasedSeatIndex: null,
        alightPose: null,
        stopId: null,
        stopName: null,
      };
    }

    const safeToAlightNow =
      shuttle.phase === "boarding" || shuttle.speedMs < DEFAULT_SHUTTLE_ALIGHT_MAX_SPEED_MS;

    if (!safeToAlightNow && !forceImmediate) {
      shuttle.stopRequestedByPlayer = true;
      const nextStop = this.stops[shuttle.nextStopIndex]!;
      return {
        ok: true,
        alighted: false,
        stopRequested: true,
        reason: "stop_requested_for_next_stop",
        shuttleId: shuttle.id,
        releasedSeatIndex: null,
        alightPose: null,
        stopId: nextStop.spec.id,
        stopName: nextStop.spec.name,
      };
    }

    if (!safeToAlightNow && forceImmediate) {
      shuttle.speedMs = 0;
      shuttle.phase = "departing";
      shuttle.recoveryActive = false;
      shuttle.recoveryTimerSec = 0;
    }

    const releasedSeatIndex = this.releaseSeatAtomic(shuttle, SHUTTLE_PLAYER_ACTOR_ID);
    const alightPose = this.computeSafeAlightPose(shuttle);
    const activeStop =
      shuttle.dockedStopIndex !== null ? this.stops[shuttle.dockedStopIndex]! : null;

    return {
      ok: true,
      alighted: true,
      stopRequested: false,
      reason: null,
      shuttleId: shuttle.id,
      releasedSeatIndex,
      alightPose,
      stopId: activeStop ? activeStop.spec.id : null,
      stopName: activeStop ? activeStop.spec.name : null,
    };
  }

  /**
   * Builds a live Service HUD Snapshot (M28-T01, M28-T04) anchored to the player's
   * world coordinates `[playerX, playerZ]`, including live nearest stop, next arriving shuttle
   * distance & real ETA, open seat counts, and active ride / stop-requested status.
   */
  public getServiceHudSnapshot(playerX: number, playerZ: number): ShuttleServiceHudSnapshot {
    const px = Number.isFinite(playerX) ? playerX : this.stops[0]!.spec.position[0];
    const pz = Number.isFinite(playerZ) ? playerZ : this.stops[0]!.spec.position[1];

    let nearestStop = this.stops[0]!;
    let nearestDist = Number.POSITIVE_INFINITY;
    for (const stop of this.stops) {
      const d = Math.hypot(stop.spec.position[0] - px, stop.spec.position[1] - pz);
      if (d < nearestDist) {
        nearestDist = d;
        nearestStop = stop;
      }
    }

    const nextArriving = this.findNextArrivingShuttleForStop(nearestStop.index);
    const nextShuttleSnap = this.buildShuttleSnapshot(nextArriving.shuttle);
    const boardable = this.findBoardableShuttle(px, pz);

    const ridingInternal = this.shuttles.find((s) => s.playerBoarded) ?? null;
    const ridingSnap = ridingInternal ? this.buildShuttleSnapshot(ridingInternal) : null;
    const ridingNextStop = ridingSnap ? this.stops[ridingSnap.nextStopIndex]! : null;

    let statusBanner: string;
    if (ridingSnap && ridingNextStop) {
      if (ridingSnap.phase === "boarding" && ridingSnap.dockedStopIndex !== null) {
        const dockedName = this.stops[ridingSnap.dockedStopIndex]!.spec.name;
        statusBanner = ridingSnap.stopRequestedByPlayer
          ? `Stop Requested — Doors open at ${dockedName}`
          : `Boarding at ${dockedName} — Next: ${ridingNextStop.spec.name}`;
      } else if (ridingSnap.stopRequestedByPlayer) {
        statusBanner = `Stop Requested — Alighting at ${ridingNextStop.spec.name} (${Math.ceil(ridingSnap.etaToNextStopSec)}s)`;
      } else {
        statusBanner = `Riding ${ridingSnap.name} — Next: ${ridingNextStop.spec.name} (${Math.ceil(ridingSnap.etaToNextStopSec)}s)`;
      }
    } else if (nextArriving.etaSec <= 0.5) {
      statusBanner = `${nextShuttleSnap.name} boarding at ${nearestStop.spec.name} (${nextShuttleSnap.availableSeats}/${nextShuttleSnap.capacity} seats open)`;
    } else {
      statusBanner = `${nextShuttleSnap.name} arriving at ${nearestStop.spec.name} in ${Math.ceil(nextArriving.etaSec)}s (${nextShuttleSnap.availableSeats}/${nextShuttleSnap.capacity} seats open)`;
    }

    return {
      simTimeSec: this.simTimeSec,
      serviceActive: true,
      lineName: SHUTTLE_LINE_NAME,
      nearestStopId: nearestStop.spec.id,
      nearestStopName: nearestStop.spec.name,
      nearestStopDistanceM: Number(nearestDist.toFixed(3)),
      nearestStopQueueLength: nearestStop.queue.length,
      nextShuttleId: nextShuttleSnap.id,
      nextShuttleName: nextShuttleSnap.name,
      nextShuttleDistanceM: nextArriving.distanceM,
      nextShuttleEtaSec: nextArriving.etaSec,
      nextShuttlePhase: nextShuttleSnap.phase,
      availableSeats: nextShuttleSnap.availableSeats,
      capacity: nextShuttleSnap.capacity,
      playerRiding: ridingSnap !== null,
      ridingShuttleId: ridingSnap ? ridingSnap.id : null,
      ridingShuttleName: ridingSnap ? ridingSnap.name : null,
      ridingDriverName: ridingSnap ? ridingSnap.driverName : null,
      ridingSeatIndex: ridingSnap ? ridingSnap.playerSeatIndex : null,
      ridingPhase: ridingSnap ? ridingSnap.phase : null,
      ridingNextStopId: ridingNextStop ? ridingNextStop.spec.id : null,
      ridingNextStopName: ridingNextStop ? ridingNextStop.spec.name : null,
      ridingEtaToNextStopSec: ridingSnap ? ridingSnap.etaToNextStopSec : null,
      stopRequested: ridingSnap ? ridingSnap.stopRequestedByPlayer : false,
      canBoardNearbyShuttle: ridingSnap === null && boardable !== null,
      boardableShuttleId: ridingSnap === null && boardable ? boardable.shuttle.id : null,
      statusBanner,
    };
  }

  public getSimTimeSec(): number {
    return this.simTimeSec;
  }

  public getStops(): ShuttleStopState[] {
    return this.stops.map((s) => this.buildStopSnapshot(s));
  }

  public getStop(stopId: string): ShuttleStopState | undefined {
    const found = this.stops.find((s) => s.spec.id === stopId);
    return found ? this.buildStopSnapshot(found) : undefined;
  }

  public getShuttles(): ShuttleState[] {
    return this.shuttles.map((s) => this.buildShuttleSnapshot(s));
  }

  public getShuttle(shuttleId: string): ShuttleState | undefined {
    const found = this.findInternalShuttle(shuttleId);
    return found ? this.buildShuttleSnapshot(found) : undefined;
  }

  public getPlayerBoardedShuttle(): ShuttleState | null {
    const found = this.shuttles.find((s) => s.playerBoarded);
    return found ? this.buildShuttleSnapshot(found) : null;
  }

  public getTotalLoopLengthM(): number {
    return this.route.totalLengthM;
  }

  public getRoutePoints(): ShuttleVec2[] {
    return this.route.points.map((pt) => [pt[0], pt[1]]);
  }

  public sampleRouteAt(distanceM: number, extraLeftOffsetM = 0): ShuttleRouteSample {
    return sampleClosedRoute(this.route, distanceM, extraLeftOffsetM);
  }
}
