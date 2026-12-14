import {
  DEFAULT_H12_FLEET_SPECS,
  DEFAULT_VEHICLE_ARCHETYPE_SPEC,
  KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS,
  TRAFFIC_ARCHETYPE_SPECS,
  createDefaultH12TrafficNetwork,
  getTrafficArchetypeSpec,
  isPointInKnowledgeCommonsArrivalBay,
} from "./defaultNetwork";
import {
  clamp,
  compileLane,
  computeLeftNormal,
  computePolylineLength,
  computeSignedLeftOffset,
  deterministicFraction,
  distance2D,
  lerpAngle,
  normalizeAngleRad,
  sampleCompiledLane,
  smoothstep,
  type CompiledLane,
  type SampledLanePose,
} from "./geometry";
import type {
  DeadlockLogEntry,
  DeadlockRecoveryAction,
  JunctionNode,
  OffscreenSweepOptions,
  OffscreenSweepResult,
  ParkingBay,
  TrafficBlockedZone,
  TrafficCrossingZone,
  TrafficDiagnostics,
  TrafficLane,
  TrafficNetwork,
  TrafficParkingPhase,
  TrafficPedestrianObstacle,
  TrafficSimulationOptions,
  TrafficStepContext,
  TrafficStopReason,
  TrafficTurnSignal,
  TrafficVehicleArchetypeSpec,
  TrafficVehicleDiagnostic,
  TrafficVehicleSpawnSpec,
  TrafficVehicleState,
  Vec2,
} from "./types";

export {
  DEFAULT_H12_FLEET_SPECS,
  DEFAULT_VEHICLE_ARCHETYPE_SPEC,
  KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS,
  TRAFFIC_ARCHETYPE_SPECS,
  compileLane,
  computeLeftNormal,
  computePolylineLength,
  computeSignedLeftOffset,
  createDefaultH12TrafficNetwork,
  getTrafficArchetypeSpec,
  isPointInKnowledgeCommonsArrivalBay,
  sampleCompiledLane,
};

export type {
  CompiledLane,
  DeadlockLogEntry,
  DeadlockRecoveryAction,
  JunctionNode,
  OffscreenSweepOptions,
  OffscreenSweepResult,
  ParkingBay,
  SampledLanePose,
  TrafficBlockedZone,
  TrafficCrossingZone,
  TrafficDiagnostics,
  TrafficLane,
  TrafficNetwork,
  TrafficParkingPhase,
  TrafficPedestrianObstacle,
  TrafficSimulationOptions,
  TrafficStepContext,
  TrafficStopReason,
  TrafficTurnSignal,
  TrafficVehicleArchetypeSpec,
  TrafficVehicleDiagnostic,
  TrafficVehicleSpawnSpec,
  TrafficVehicleState,
  Vec2,
};

export const DEFAULT_DEADLOCK_THRESHOLD_SEC = 12.0;
export const DEFAULT_OFFSCREEN_DISTANCE_M = 220.0;

const MAX_STEP_INPUT_SEC = 5.0;
const MAX_SUBSTEP_SEC = 0.05;
const IDM_MIN_STANDSTILL_GAP_M = 2.4;
const IDM_TIME_HEADWAY_SEC = 1.4;
const IDM_STOP_LINE_GAP_M = 0.45;
const IDM_STOP_LINE_HEADWAY_SEC = 0.75;
const HARD_MIN_BUMPER_GAP_M = 1.0;
const JUNCTION_APPROACH_RANGE_M = 22.0;
const JUNCTION_RESERVATION_RANGE_M = 16.0;
const PRIORITY_STARVATION_FAIRNESS_SEC = 6.0;
const PARKING_APPROACH_WINDOW_M = 26.0;
const PARKING_STOP_SETTLE_SEC = 0.35;
const DEADLOCK_RECOVERY_COOLDOWN_SEC = 6.0;
const DEFAULT_PEDESTRIAN_RADIUS_M = 0.45;
const DEFAULT_PLAYER_RADIUS_M = 0.55;

export const ALL_TRAFFIC_STOP_REASONS: readonly TrafficStopReason[] = [
  "none",
  "lead_vehicle",
  "pedestrian_crossing",
  "junction_reserved",
  "junction_exit_blocked",
  "player_obstacle",
  "parking_clearance",
  "deadlock_replan",
  "parked",
];

interface JunctionRuntime {
  readonly node: JunctionNode;
  activeOwners: string[];
  waitingSinceSec: Map<string, number>;
}

interface InternalVehicle {
  readonly state: TrafficVehicleState;
  readonly spec: TrafficVehicleArchetypeSpec;
  plannedNextLaneId: string | null;
  routeStepCounter: number;
  activeJunctionId: string | null;
  enteredExitAfterJunction: boolean;
  blockingVehicleId: string | null;
  deadlockCooldownSec: number;
  yieldHoldTimerSec: number;
  courtesyCreepTimerSec: number;
  replanIndicatorTimerSec: number;
  pinnedPlayerOccupied: boolean;
  contextPlayerOccupied: boolean;
  parkedDurationSec: number | null;
  parkedElapsedSec: number;
  departureRequested: boolean;
  maneuverProgress: number;
  maneuverStartPos: [number, number];
  maneuverStartYaw: number;
  stopHoldTimerSec: number;
  laneTransitionGlide: boolean;
}

interface LongitudinalConstraint {
  accelMs2: number;
  reason: TrafficStopReason;
  distanceM: number;
  blockerVehicleId: string | null;
  reservationOwnerId: string | null;
  hardStopMaxS: number | null;
}

interface TickDecision {
  accelMs2: number;
  reason: TrafficStopReason;
  blockerVehicleId: string | null;
  reservationOwnerId: string | null;
  hardStopMaxS: number | null;
  leadVehicleId: string | null;
  leadSameLane: boolean;
  leadOnNextLane: boolean;
  turnSignal: TrafficTurnSignal;
}

function cloneLane(lane: TrafficLane): TrafficLane {
  return {
    ...lane,
    points: lane.points.map((pt) => [pt[0], pt[1]] as [number, number]),
    nextLaneIds: [...lane.nextLaneIds],
    crossingZones: lane.crossingZones
      ? lane.crossingZones.map((cz) => ({ ...cz }))
      : undefined,
  };
}

function cloneJunction(node: JunctionNode): JunctionNode {
  return {
    ...node,
    center: [node.center[0], node.center[1]],
  };
}

function cloneParkingBay(bay: ParkingBay): ParkingBay {
  return {
    ...bay,
    position: [bay.position[0], bay.position[1]],
  };
}

function cloneVehicleState(state: TrafficVehicleState): TrafficVehicleState {
  return {
    ...state,
    position: [state.position[0], state.position[1]],
  };
}

function createEmptyStopReasonCounts(): Record<TrafficStopReason, number> {
  return {
    none: 0,
    lead_vehicle: 0,
    pedestrian_crossing: 0,
    junction_reserved: 0,
    junction_exit_blocked: 0,
    player_obstacle: 0,
    parking_clearance: 0,
    deadlock_replan: 0,
    parked: 0,
  };
}

function computeIdmFreeAccel(
  speedMs: number,
  desiredSpeedMs: number,
  maxAccelMs2: number
): number {
  const safeDesired = Math.max(0.5, desiredSpeedMs);
  const ratio = clamp(speedMs / safeDesired, 0, 2.5);
  return maxAccelMs2 * (1 - ratio * ratio * ratio * ratio);
}

function computeIdmInteractionAccel(
  speedMs: number,
  desiredSpeedMs: number,
  netGapM: number,
  leadSpeedMs: number,
  spec: TrafficVehicleArchetypeSpec,
  standstillGapM: number,
  timeHeadwaySec: number
): number {
  const safeDesired = Math.max(0.5, desiredSpeedMs);
  const ratio = clamp(speedMs / safeDesired, 0, 2.5);
  const approachRate = speedMs - leadSpeedMs;
  const sqrtAb = Math.sqrt(spec.maxAccelMs2 * spec.comfortDecelMs2);
  const dynamicTerm = Math.max(
    0,
    speedMs * timeHeadwaySec + (speedMs * approachRate) / (2 * Math.max(0.1, sqrtAb))
  );
  const desiredGap = standstillGapM + dynamicTerm;

  if (netGapM <= Math.max(0.1, standstillGapM * 0.45) && speedMs >= leadSpeedMs - 0.05) {
    return -spec.maxBrakeDecelMs2;
  }

  // Eliminate IDM asymptotic standstill creep when stopping at a stop line or behind a stopped car
  if (leadSpeedMs < 0.15 && netGapM <= standstillGapM + 0.55 && speedMs < 0.75) {
    return netGapM <= standstillGapM ? -spec.maxBrakeDecelMs2 : -spec.comfortDecelMs2;
  }

  const gapRatio = desiredGap / Math.max(0.15, netGapM);
  const raw = spec.maxAccelMs2 * (1 - ratio * ratio * ratio * ratio - gapRatio * gapRatio);
  return clamp(raw, -spec.maxBrakeDecelMs2, spec.maxAccelMs2);
}

/**
 * Deterministic Pakistani left-hand lane-graph traffic simulator (`H12-F16`).
 * Drives both Node/Vitest unit verification and `NpcAndTrafficSystem` visual integration.
 */
export class TrafficSimulation {
  private readonly compiledLanes = new Map<string, CompiledLane>();
  private readonly laneOrder: string[] = [];
  private readonly junctions = new Map<string, JunctionRuntime>();
  private readonly parkingBays = new Map<string, ParkingBay>();
  private readonly vehicles = new Map<string, InternalVehicle>();
  private readonly vehicleOrder: string[] = [];
  private readonly deadlockLog: DeadlockLogEntry[] = [];

  private readonly deadlockThresholdSec: number;
  private readonly offscreenDistanceM: number;
  private readonly seed: number;

  private simTimeSec = 0;
  private nextAutoVehicleIndex = 1;
  private nextDeadlockId = 1;
  private lastContextOccupiedVehicleId: string | null = null;

  constructor(network?: TrafficNetwork, options: TrafficSimulationOptions = {}) {
    const net = network ?? createDefaultH12TrafficNetwork();
    this.deadlockThresholdSec = Math.max(
      1.0,
      options.deadlockThresholdSec ?? DEFAULT_DEADLOCK_THRESHOLD_SEC
    );
    this.offscreenDistanceM = Math.max(
      20.0,
      options.offscreenDistanceM ?? DEFAULT_OFFSCREEN_DISTANCE_M
    );
    this.seed = options.seed ?? 1212;

    for (const rawJunction of net.junctions) {
      const node = cloneJunction(rawJunction);
      this.junctions.set(node.id, {
        node,
        activeOwners: [],
        waitingSinceSec: new Map(),
      });
    }

    for (const rawLane of net.lanes) {
      const lane = cloneLane(rawLane);
      const compiled = compileLane(lane);
      this.compiledLanes.set(lane.id, compiled);
      this.laneOrder.push(lane.id);
    }

    for (const rawBay of net.parkingBays) {
      const bay = cloneParkingBay(rawBay);
      this.parkingBays.set(bay.id, bay);
    }

    if (options.initialVehicles) {
      for (const spec of options.initialVehicles) {
        this.spawnVehicle(spec);
      }
    }
  }

  public getSimulationTimeSec(): number {
    return this.simTimeSec;
  }

  public getLanes(): TrafficLane[] {
    return this.laneOrder.map((id) => cloneLane(this.compiledLanes.get(id)!.lane));
  }

  public getLane(laneId: string): TrafficLane | null {
    const compiled = this.compiledLanes.get(laneId);
    return compiled ? cloneLane(compiled.lane) : null;
  }

  public getCompiledLane(laneId: string): CompiledLane | null {
    return this.compiledLanes.get(laneId) ?? null;
  }

  public getJunctions(): JunctionNode[] {
    return Array.from(this.junctions.values(), (j) => cloneJunction(j.node));
  }

  public getJunctionReservationOwners(junctionId: string): string[] {
    const runtime = this.junctions.get(junctionId);
    return runtime ? [...runtime.activeOwners] : [];
  }

  public getParkingBays(): ParkingBay[] {
    return Array.from(this.parkingBays.values(), (bay) => cloneParkingBay(bay));
  }

  public getParkingBay(bayId: string): ParkingBay | null {
    const bay = this.parkingBays.get(bayId);
    return bay ? cloneParkingBay(bay) : null;
  }

  public getVehicle(vehicleId: string): TrafficVehicleState | null {
    const v = this.vehicles.get(vehicleId);
    return v ? cloneVehicleState(v.state) : null;
  }

  public getVehicles(): TrafficVehicleState[] {
    return this.vehicleOrder
      .map((id) => this.vehicles.get(id))
      .filter((v): v is InternalVehicle => v !== undefined)
      .map((v) => cloneVehicleState(v.state));
  }

  public getDeadlockLog(): ReadonlyArray<DeadlockLogEntry> {
    return this.deadlockLog.map((entry) => ({
      ...entry,
      involvedVehicleIds: [...entry.involvedVehicleIds],
    }));
  }

  /**
   * Populate the default H-12 spine network with a balanced multi-archetype campus fleet.
   */
  public spawnDefaultH12Fleet(count = DEFAULT_H12_FLEET_SPECS.length): TrafficVehicleState[] {
    const spawned: TrafficVehicleState[] = [];
    const safeCount = Math.max(0, Math.floor(count));
    for (let i = 0; i < safeCount; i++) {
      const preset = DEFAULT_H12_FLEET_SPECS[i % DEFAULT_H12_FLEET_SPECS.length]!;
      const pass = Math.floor(i / DEFAULT_H12_FLEET_SPECS.length);
      if (!this.compiledLanes.has(preset.laneId)) continue;
      const compiled = this.compiledLanes.get(preset.laneId)!;
      const baseDist = preset.distanceAlongLaneM ?? 15;
      const staggeredDist = clamp(baseDist + pass * 26, 4, Math.max(4, compiled.totalLengthM - 18));
      const id = pass === 0 && preset.id && !this.vehicles.has(preset.id)
        ? preset.id
        : `h12_traffic_${String(this.nextAutoVehicleIndex).padStart(2, "0")}`;
      spawned.push(
        this.spawnVehicle({
          ...preset,
          id,
          distanceAlongLaneM: staggeredDist,
        })
      );
    }
    return spawned;
  }

  public spawnVehicle(spec: TrafficVehicleSpawnSpec): TrafficVehicleState {
    const compiled = this.compiledLanes.get(spec.laneId);
    if (!compiled) {
      throw new Error(`TrafficSimulation.spawnVehicle: unknown laneId "${spec.laneId}"`);
    }

    const id = spec.id ?? `traffic_veh_${String(this.nextAutoVehicleIndex++).padStart(3, "0")}`;
    if (this.vehicles.has(id)) {
      throw new Error(`TrafficSimulation.spawnVehicle: duplicate vehicle id "${id}"`);
    }
    // Keep auto counter strictly ahead of any numeric suffix collisions
    this.nextAutoVehicleIndex = Math.max(this.nextAutoVehicleIndex, this.vehicles.size + 2);

    const archetype = spec.archetype ?? "sedan";
    const archetypeSpec = getTrafficArchetypeSpec(archetype);
    const startDist = clamp(spec.distanceAlongLaneM ?? 0, 0, compiled.totalLengthM);
    const pose = sampleCompiledLane(compiled, startDist);
    const desiredSpeedMs = clamp(
      spec.desiredSpeedMs ?? Math.min(compiled.lane.speedLimitMs, archetypeSpec.maxSpeedMs),
      0.5,
      Math.max(compiled.lane.speedLimitMs, archetypeSpec.maxSpeedMs)
    );

    const initialPhase: TrafficParkingPhase = spec.parkingPhase ?? "driving";
    const targetBayId = spec.targetParkingBayId ?? null;
    const playerOccupied = Boolean(spec.playerOccupied);

    let pos: [number, number] = [pose.x, pose.z];
    let yawRad = pose.yawRad;
    let speedMs = clamp(spec.speedMs ?? desiredSpeedMs * 0.6, 0, desiredSpeedMs);
    let stopReason: TrafficStopReason = "none";
    let riderVisible = true;

    if (initialPhase === "parked" && targetBayId) {
      const bay = this.parkingBays.get(targetBayId);
      if (bay) {
        pos = [bay.position[0], bay.position[1]];
        yawRad = bay.yawRad;
        bay.occupiedByVehicleId = id;
      }
      speedMs = 0;
      stopReason = "parked";
      riderVisible = playerOccupied;
    }

    const plannedNextLaneId =
      spec.plannedNextLaneId && compiled.lane.nextLaneIds.includes(spec.plannedNextLaneId)
        ? spec.plannedNextLaneId
        : this.chooseNextLaneId(compiled.lane, id, 0);

    const state: TrafficVehicleState = {
      id,
      archetype,
      laneId: compiled.lane.id,
      distanceAlongLaneM: startDist,
      position: pos,
      yawRad,
      speedMs,
      desiredSpeedMs,
      accelerationMs2: 0,
      braking: false,
      turnSignal: "none",
      headlightsOn: false,
      stopReason,
      reservationOwner: null,
      blockedDurationSec: 0,
      parkingPhase: initialPhase,
      targetParkingBayId: targetBayId,
      playerOccupied,
      offscreen: false,
      replanCount: 0,
      riderVisible,
    };

    const internal: InternalVehicle = {
      state,
      spec: archetypeSpec,
      plannedNextLaneId,
      routeStepCounter: 0,
      activeJunctionId: null,
      enteredExitAfterJunction: false,
      blockingVehicleId: null,
      deadlockCooldownSec: 0,
      yieldHoldTimerSec: 0,
      courtesyCreepTimerSec: 0,
      replanIndicatorTimerSec: 0,
      pinnedPlayerOccupied: playerOccupied,
      contextPlayerOccupied: false,
      parkedDurationSec: spec.parkedDurationSec ?? null,
      parkedElapsedSec: 0,
      departureRequested: false,
      maneuverProgress: 0,
      maneuverStartPos: [pos[0], pos[1]],
      maneuverStartYaw: yawRad,
      stopHoldTimerSec: 0,
      laneTransitionGlide: false,
    };

    this.vehicles.set(id, internal);
    this.vehicleOrder.push(id);
    return cloneVehicleState(state);
  }

  /**
   * Remove a vehicle from the simulation.
   * Strict occupancy protection (`TR-09`): refuses to despawn any `playerOccupied` vehicle.
   */
  public despawnVehicle(vehicleId: string): boolean {
    const internal = this.vehicles.get(vehicleId);
    if (!internal) return false;
    if (this.isVehicleOccupancyProtected(internal, this.lastContextOccupiedVehicleId)) {
      return false;
    }

    this.releaseVehicleResources(internal);
    this.vehicles.delete(vehicleId);
    const idx = this.vehicleOrder.indexOf(vehicleId);
    if (idx >= 0) {
      this.vehicleOrder.splice(idx, 1);
    }
    return true;
  }

  /**
   * Pin or release explicit player occupancy on a vehicle (`TR-09`).
   * Player-occupied vehicles are never overwritten by AI lane steering or despawned by offscreen sweeps.
   */
  public setPlayerOccupied(vehicleId: string, occupied: boolean): boolean {
    const internal = this.vehicles.get(vehicleId);
    if (!internal) return false;
    internal.pinnedPlayerOccupied = occupied;
    internal.state.playerOccupied = occupied || internal.contextPlayerOccupied;
    if (internal.state.playerOccupied) {
      internal.state.riderVisible = true;
      internal.state.blockedDurationSec = 0;
      internal.blockingVehicleId = null;
      this.releaseJunctionReservation(internal);
    }
    return true;
  }

  /**
   * Synchronize external physics transform for a player-occupied vehicle.
   */
  public syncPlayerVehicle(
    vehicleId: string,
    position: readonly [number, number],
    yawRad: number,
    speedMs: number
  ): boolean {
    const internal = this.vehicles.get(vehicleId);
    if (!internal) return false;
    internal.state.position = [position[0], position[1]];
    internal.state.yawRad = normalizeAngleRad(yawRad);
    internal.state.speedMs = Math.max(0, speedMs);
    internal.state.riderVisible = true;
    internal.state.blockedDurationSec = 0;
    return true;
  }

  /**
   * Instruct a vehicle to enter the parking lifecycle (`driving -> approach -> align -> stop -> parked`)
   * targeting `bayId`.
   */
  public requestParking(
    vehicleId: string,
    bayId: string,
    parkedDurationSec: number | null = null
  ): boolean {
    const internal = this.vehicles.get(vehicleId);
    const bay = this.parkingBays.get(bayId);
    if (!internal || !bay || internal.state.playerOccupied) return false;
    if (internal.state.parkingPhase === "parked" && internal.state.targetParkingBayId === bayId) {
      return true;
    }

    internal.state.targetParkingBayId = bayId;
    internal.parkedDurationSec = parkedDurationSec;
    internal.departureRequested = false;

    if (
      internal.state.laneId === bay.laneId &&
      internal.state.parkingPhase === "driving" &&
      internal.state.distanceAlongLaneM >= bay.approachDistanceM - PARKING_APPROACH_WINDOW_M &&
      internal.state.distanceAlongLaneM <= bay.approachDistanceM + 2.5
    ) {
      internal.state.parkingPhase = "approach";
      internal.state.turnSignal = this.computeBayTurnSignal(bay, false);
    }
    return true;
  }

  /**
   * Instruct a parked vehicle to begin `departure -> driving` once merge clearance is verified.
   */
  public requestDeparture(vehicleId: string): boolean {
    const internal = this.vehicles.get(vehicleId);
    if (!internal || internal.state.playerOccupied) return false;
    if (internal.state.parkingPhase !== "parked") return false;
    internal.departureRequested = true;
    return true;
  }

  /**
   * Manually set the planned exit lane for a vehicle (useful for routing & deterministic tests).
   */
  public setPlannedNextLane(vehicleId: string, nextLaneId: string): boolean {
    const internal = this.vehicles.get(vehicleId);
    if (!internal) return false;
    const compiled = this.compiledLanes.get(internal.state.laneId);
    if (!compiled || !compiled.lane.nextLaneIds.includes(nextLaneId)) {
      return false;
    }
    internal.plannedNextLaneId = nextLaneId;
    return true;
  }

  /**
   * Sweep far-offscreen vehicles (e.g., when lowering traffic density preset) while
   * strictly preserving vehicles within `maxDistanceM` and NEVER despawning or modifying
   * any `playerOccupied` vehicle (`TR-09`).
   */
  public sweepOffscreen(
    playerPosition: readonly [number, number],
    options: OffscreenSweepOptions = {}
  ): OffscreenSweepResult {
    const maxDistanceM = Math.max(this.offscreenDistanceM, options.maxDistanceM ?? 260);
    const protectedId = options.playerOccupiedVehicleId ?? this.lastContextOccupiedVehicleId;
    const despawnedIds: string[] = [];
    const protectedIds: string[] = [];

    const candidates: Array<{ internal: InternalVehicle; dist: number }> = [];
    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal) continue;
      if (this.isVehicleOccupancyProtected(internal, protectedId)) {
        protectedIds.push(id);
        continue;
      }
      const dist = distance2D(
        internal.state.position[0],
        internal.state.position[1],
        playerPosition[0],
        playerPosition[1]
      );
      if (dist > maxDistanceM) {
        candidates.push({ internal, dist });
      }
    }

    // Cull farthest offscreen vehicles first when maxActiveCount is requested; otherwise all beyond maxDistanceM
    candidates.sort((a, b) => b.dist - a.dist);

    const maxActiveCount = options.maxActiveCount;
    for (const { internal } of candidates) {
      if (maxActiveCount !== undefined && this.vehicles.size <= maxActiveCount) {
        break;
      }
      if (this.despawnVehicle(internal.state.id)) {
        despawnedIds.push(internal.state.id);
      }
    }

    return { despawnedIds, protectedIds };
  }

  /**
   * Advance the traffic simulation by `dt` seconds with dynamic world obstacles.
   * Sub-steps internally at <= 0.05 s so large caller dt values never overshoot stop lines or lead bumpers.
   */
  public step(
    dt: number,
    context: TrafficStepContext = { pedestrians: [] }
  ): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const clampedTotal = Math.min(dt, MAX_STEP_INPUT_SEC);
    const steps = Math.max(1, Math.ceil(clampedTotal / MAX_SUBSTEP_SEC));
    const subDt = clampedTotal / steps;

    for (let i = 0; i < steps; i++) {
      this.stepSubtick(subDt, context);
    }
  }

  public getDiagnostics(): TrafficDiagnostics {
    const stopReasonCounts = createEmptyStopReasonCounts();
    const vehicles: TrafficVehicleDiagnostic[] = [];
    const queuedCountByLane = new Map<string, number>();

    let movingCount = 0;
    let stoppedCount = 0;
    let maxBlockedDurationSec = 0;

    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal) continue;
      const s = internal.state;
      stopReasonCounts[s.stopReason] += 1;

      if (s.speedMs >= 0.25) {
        movingCount += 1;
      } else {
        stoppedCount += 1;
      }

      if (s.blockedDurationSec > maxBlockedDurationSec) {
        maxBlockedDurationSec = s.blockedDurationSec;
      }

      if (
        s.speedMs < 0.5 &&
        s.parkingPhase === "driving" &&
        s.stopReason !== "none" &&
        s.stopReason !== "parked"
      ) {
        queuedCountByLane.set(s.laneId, (queuedCountByLane.get(s.laneId) ?? 0) + 1);
      }

      vehicles.push({
        id: s.id,
        laneId: s.laneId,
        speedMs: s.speedMs,
        stopReason: s.stopReason,
        reservationOwner: s.reservationOwner,
        blockedDurationSec: s.blockedDurationSec,
        parkingPhase: s.parkingPhase,
      });
    }

    let maxQueueLength = 0;
    for (const count of queuedCountByLane.values()) {
      if (count > maxQueueLength) {
        maxQueueLength = count;
      }
    }

    return {
      totalVehicles: vehicles.length,
      movingCount,
      stoppedCount,
      maxQueueLength,
      maxBlockedDurationSec,
      deadlockCount: this.deadlockLog.length,
      stopReasonCounts,
      vehicles,
    };
  }

  private stepSubtick(dt: number, context: TrafficStepContext): void {
    this.simTimeSec += dt;

    // 0. Synchronize occupancy flags, timers, offscreen status, and lighting
    this.syncContextFlags(dt, context);

    // 1. Release completed junction reservations
    this.releaseClearedJunctionReservations();

    // 2. Grant junction reservations by priority + FIFO (skipping blocked exits & obstructed approaches)
    this.processJunctionReservations(context);

    // 3. Evaluate driving decisions & parking transitions from clean tick snapshot
    const decisions = new Map<string, TickDecision>();
    const prevDistanceById = new Map<string, number>();

    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal) continue;
      prevDistanceById.set(id, internal.state.distanceAlongLaneM);

      if (internal.state.playerOccupied) {
        internal.state.blockedDurationSec = 0;
        internal.state.riderVisible = true;
        internal.blockingVehicleId = null;
        continue;
      }

      if (internal.state.parkingPhase !== "driving") {
        this.stepParkingVehicle(internal, dt, context);
        continue;
      }

      if (internal.state.offscreen) {
        this.stepOffscreenVehicle(internal, dt);
        continue;
      }

      // Check whether vehicle should enter parking approach phase on this lane
      if (this.tryBeginParkingApproach(internal)) {
        this.stepParkingVehicle(internal, dt, context);
        continue;
      }

      const decision = this.evaluateDrivingDecision(internal, context);
      decisions.set(id, decision);
    }

    // 4. Integrate driving vehicles in front-to-back lane order so lead-gap clamping is airtight
    const drivingByLane = new Map<string, InternalVehicle[]>();
    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal || !decisions.has(id)) continue;
      const list = drivingByLane.get(internal.state.laneId);
      if (list) {
        list.push(internal);
      } else {
        drivingByLane.set(internal.state.laneId, [internal]);
      }
    }

    for (const list of drivingByLane.values()) {
      list.sort((a, b) => b.state.distanceAlongLaneM - a.state.distanceAlongLaneM);
      for (const internal of list) {
        const decision = decisions.get(internal.state.id)!;
        this.integrateDrivingVehicle(internal, decision, dt, prevDistanceById);
      }
    }

    // 5. Update blocked duration timers & invoke explainable deadlock detection/recovery
    this.updateBlockedTimersAndRecoverDeadlocks(dt, context);
  }

  private syncContextFlags(dt: number, context: TrafficStepContext): void {
    const ctxOccId = context.playerOccupiedVehicleId;
    if (ctxOccId !== undefined) {
      this.lastContextOccupiedVehicleId = ctxOccId;
    }

    const streetLightsOn = Boolean(context.streetLightsOn);

    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal) continue;

      if (ctxOccId !== undefined) {
        internal.contextPlayerOccupied = ctxOccId !== null && ctxOccId === id;
      }
      internal.state.playerOccupied =
        internal.pinnedPlayerOccupied || internal.contextPlayerOccupied;

      if (internal.state.playerOccupied) {
        internal.state.riderVisible = true;
        internal.state.headlightsOn = streetLightsOn;
        this.releaseJunctionReservation(internal);
      } else {
        internal.state.riderVisible = internal.state.parkingPhase !== "parked";
        internal.state.headlightsOn =
          streetLightsOn && internal.state.parkingPhase !== "parked";
      }

      if (internal.deadlockCooldownSec > 0) {
        internal.deadlockCooldownSec = Math.max(0, internal.deadlockCooldownSec - dt);
      }
      if (internal.yieldHoldTimerSec > 0) {
        internal.yieldHoldTimerSec = Math.max(0, internal.yieldHoldTimerSec - dt);
      }
      if (internal.courtesyCreepTimerSec > 0) {
        internal.courtesyCreepTimerSec = Math.max(0, internal.courtesyCreepTimerSec - dt);
      }
      if (internal.replanIndicatorTimerSec > 0) {
        internal.replanIndicatorTimerSec = Math.max(0, internal.replanIndicatorTimerSec - dt);
      }

      if (context.playerPosition) {
        const distToPlayer = distance2D(
          internal.state.position[0],
          internal.state.position[1],
          context.playerPosition[0],
          context.playerPosition[1]
        );
        internal.state.offscreen = distToPlayer > this.offscreenDistanceM;
      } else {
        internal.state.offscreen = false;
      }
    }
  }

  private isVehicleOccupancyProtected(
    internal: InternalVehicle,
    extraOccupiedId: string | null
  ): boolean {
    return (
      internal.state.playerOccupied ||
      internal.pinnedPlayerOccupied ||
      internal.contextPlayerOccupied ||
      (extraOccupiedId !== null && internal.state.id === extraOccupiedId)
    );
  }

  private releaseVehicleResources(internal: InternalVehicle): void {
    this.releaseJunctionReservation(internal);
    for (const j of this.junctions.values()) {
      j.waitingSinceSec.delete(internal.state.id);
    }
    for (const bay of this.parkingBays.values()) {
      if (bay.occupiedByVehicleId === internal.state.id) {
        bay.occupiedByVehicleId = null;
      }
    }
  }

  private releaseJunctionReservation(internal: InternalVehicle): void {
    if (!internal.activeJunctionId) return;
    const runtime = this.junctions.get(internal.activeJunctionId);
    if (runtime) {
      const idx = runtime.activeOwners.indexOf(internal.state.id);
      if (idx >= 0) {
        runtime.activeOwners.splice(idx, 1);
      }
    }
    internal.activeJunctionId = null;
    internal.enteredExitAfterJunction = false;
    if (internal.state.reservationOwner === internal.state.id) {
      internal.state.reservationOwner = null;
    }
  }

  private releaseClearedJunctionReservations(): void {
    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal || !internal.activeJunctionId) continue;

      const runtime = this.junctions.get(internal.activeJunctionId);
      if (!runtime) {
        internal.activeJunctionId = null;
        internal.enteredExitAfterJunction = false;
        internal.state.reservationOwner = null;
        continue;
      }

      const compiled = this.compiledLanes.get(internal.state.laneId);
      if (!compiled) {
        this.releaseJunctionReservation(internal);
        continue;
      }

      if (internal.enteredExitAfterJunction) {
        const distFromCenter = distance2D(
          internal.state.position[0],
          internal.state.position[1],
          runtime.node.center[0],
          runtime.node.center[1]
        );
        const clearByRadius =
          distFromCenter > runtime.node.radiusM + internal.spec.lengthM * 0.5 &&
          internal.state.distanceAlongLaneM >= Math.min(2.5, compiled.totalLengthM * 0.25);
        const clearByArc =
          internal.state.distanceAlongLaneM >=
          Math.min(compiled.totalLengthM * 0.6, runtime.node.radiusM + internal.spec.lengthM + 2.0);
        if (clearByRadius || clearByArc) {
          this.releaseJunctionReservation(internal);
        }
      } else if (compiled.lane.junctionId !== internal.activeJunctionId) {
        // Vehicle left the approach lane without matching the junction
        this.releaseJunctionReservation(internal);
      }
    }
  }

  private processJunctionReservations(context: TrafficStepContext): void {
    // Track which vehicles are still eligible waiters for each junction
    const activeWaitersByJunction = new Map<
      string,
      Array<{ internal: InternalVehicle; priority: number; arrivedAtSec: number }>
    >();

    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (
        !internal ||
        internal.state.playerOccupied ||
        internal.state.parkingPhase !== "driving" ||
        internal.state.offscreen
      ) {
        continue;
      }

      const compiled = this.compiledLanes.get(internal.state.laneId);
      if (!compiled || !compiled.lane.junctionId) continue;

      const runtime = this.junctions.get(compiled.lane.junctionId);
      if (!runtime) continue;

      const halfLen = internal.spec.lengthM * 0.5;
      const stopLineS = this.resolveJunctionStopLineDistance(compiled, runtime.node);
      const frontBumperS = internal.state.distanceAlongLaneM + halfLen;
      const distToStopLine = stopLineS - frontBumperS;

      // If vehicle already holds this junction before crossing the stop line,
      // release it if its exit suddenly became blocked or a crossing right before stop line is occupied.
      if (internal.activeJunctionId === runtime.node.id) {
        if (!internal.enteredExitAfterJunction && frontBumperS <= stopLineS + 0.35) {
          const exitCheck =
            internal.courtesyCreepTimerSec > 0
              ? { blocked: false, blockerId: null }
              : this.checkExitLaneBlocked(internal, internal.plannedNextLaneId, context);
          const crossingBlocks = this.hasOccupiedCrossingBeforeDistance(
            internal,
            compiled,
            stopLineS + 0.5,
            context
          );
          if (exitCheck.blocked || crossingBlocks) {
            this.releaseJunctionReservation(internal);
          }
        }
        continue;
      }

      // Only the head vehicle on its lane within approach range may queue for the junction
      if (distToStopLine > JUNCTION_RESERVATION_RANGE_M || frontBumperS > stopLineS + 1.2) {
        runtime.waitingSinceSec.delete(id);
        continue;
      }

      if (this.hasVehicleAheadOnSameLane(internal)) {
        runtime.waitingSinceSec.delete(id);
        continue;
      }

      // Yielding due to deadlock recovery temporarily forfeits acquiring the junction
      if (internal.yieldHoldTimerSec > 0) {
        runtime.waitingSinceSec.delete(id);
        continue;
      }

      // Do not acquire junction reservation if crossing ahead of stop line is occupied
      if (this.hasOccupiedCrossingBeforeDistance(internal, compiled, stopLineS + 0.5, context)) {
        runtime.waitingSinceSec.delete(id);
        continue;
      }

      // Do not acquire junction reservation if exit lane is blocked (box-junction rule!)
      if (internal.courtesyCreepTimerSec <= 0) {
        const exitCheck = this.checkExitLaneBlocked(internal, internal.plannedNextLaneId, context);
        if (exitCheck.blocked) {
          runtime.waitingSinceSec.delete(id);
          continue;
        }
      }

      let arrivedAt = runtime.waitingSinceSec.get(id);
      if (arrivedAt === undefined) {
        arrivedAt = this.simTimeSec;
        runtime.waitingSinceSec.set(id, arrivedAt);
      }

      const list = activeWaitersByJunction.get(runtime.node.id);
      const entry = {
        internal,
        priority: compiled.lane.priority,
        arrivedAtSec: arrivedAt,
      };
      if (list) {
        list.push(entry);
      } else {
        activeWaitersByJunction.set(runtime.node.id, [entry]);
      }
    }

    // Prune stale waiting timestamps and grant available reservation slots
    for (const runtime of this.junctions.values()) {
      const candidates = activeWaitersByJunction.get(runtime.node.id) ?? [];
      const activeCandidateIds = new Set(candidates.map((c) => c.internal.state.id));
      for (const waitingId of Array.from(runtime.waitingSinceSec.keys())) {
        if (!activeCandidateIds.has(waitingId)) {
          runtime.waitingSinceSec.delete(waitingId);
        }
      }

      if (candidates.length === 0) continue;

      candidates.sort((a, b) => {
        const aWait = this.simTimeSec - a.arrivedAtSec;
        const bWait = this.simTimeSec - b.arrivedAtSec;
        const aStarved = aWait - bWait >= PRIORITY_STARVATION_FAIRNESS_SEC;
        const bStarved = bWait - aWait >= PRIORITY_STARVATION_FAIRNESS_SEC;

        if (aStarved && !bStarved) return -1;
        if (bStarved && !aStarved) return 1;

        if (a.priority !== b.priority) {
          return b.priority - a.priority;
        }
        if (a.arrivedAtSec !== b.arrivedAtSec) {
          return a.arrivedAtSec - b.arrivedAtSec;
        }
        return a.internal.state.id.localeCompare(b.internal.state.id);
      });

      for (const candidate of candidates) {
        if (runtime.activeOwners.length >= Math.max(1, runtime.node.capacity)) {
          break;
        }
        // For multi-capacity roundabouts, avoid granting simultaneously to two vehicles right next to each other
        let conflictWithExisting = false;
        if (runtime.activeOwners.length > 0) {
          for (const ownerId of runtime.activeOwners) {
            const owner = this.vehicles.get(ownerId);
            if (!owner) continue;
            const d = distance2D(
              owner.state.position[0],
              owner.state.position[1],
              candidate.internal.state.position[0],
              candidate.internal.state.position[1]
            );
            if (d < 7.5) {
              conflictWithExisting = true;
              break;
            }
          }
        }
        if (conflictWithExisting) continue;

        runtime.activeOwners.push(candidate.internal.state.id);
        runtime.waitingSinceSec.delete(candidate.internal.state.id);
        candidate.internal.activeJunctionId = runtime.node.id;
        candidate.internal.enteredExitAfterJunction = false;
        candidate.internal.state.reservationOwner = candidate.internal.state.id;
      }
    }
  }

  private resolveCrossingStopLineDistance(
    compiled: CompiledLane,
    crossing: TrafficCrossingZone
  ): number {
    const crossingFrontEdge = crossing.distanceAlongLaneM - crossing.halfWidthM;
    const explicit = compiled.lane.stopLineDistanceM;
    if (
      explicit !== undefined &&
      explicit <= crossingFrontEdge &&
      crossingFrontEdge - explicit <= 14.0
    ) {
      return clamp(explicit, 0, compiled.totalLengthM);
    }
    return clamp(crossingFrontEdge - 1.2, 0, compiled.totalLengthM);
  }

  private resolveJunctionStopLineDistance(
    compiled: CompiledLane,
    junction: JunctionNode
  ): number {
    const explicit = compiled.lane.stopLineDistanceM;
    if (explicit !== undefined) {
      const farFromEnd = compiled.totalLengthM - explicit > junction.radiusM + 24.0;
      const pairedWithEarlyCrossing = (compiled.lane.crossingZones ?? []).some((cz) => {
        const frontEdge = cz.distanceAlongLaneM - cz.halfWidthM;
        return explicit <= frontEdge && frontEdge - explicit <= 14.0;
      });
      if (!farFromEnd || !pairedWithEarlyCrossing) {
        return clamp(explicit, 0, compiled.totalLengthM);
      }
    }
    return clamp(compiled.totalLengthM - Math.max(4.0, junction.radiusM * 0.75), 0, compiled.totalLengthM);
  }

  private isCrossingZoneOccupied(
    compiled: CompiledLane,
    crossing: TrafficCrossingZone,
    context: TrafficStepContext
  ): boolean {
    const centerPose = sampleCompiledLane(compiled, crossing.distanceAlongLaneM, 0);
    const lanePose = sampleCompiledLane(compiled, crossing.distanceAlongLaneM);
    const maxCenterLat = Math.abs(compiled.lane.leftHandOffsetM) + 3.5;
    const maxLaneLat = 4.5;

    const testPoint = (px: number, pz: number, radiusM: number): boolean => {
      const dxCenter = px - centerPose.centerX;
      const dzCenter = pz - centerPose.centerZ;
      const along = dxCenter * centerPose.fwdX + dzCenter * centerPose.fwdZ;
      if (Math.abs(along) > crossing.halfWidthM + 1.5 + radiusM) {
        return false;
      }
      const latCenter = Math.abs(dxCenter * centerPose.leftX + dzCenter * centerPose.leftZ);
      const dxLane = px - lanePose.x;
      const dzLane = pz - lanePose.z;
      const latLane = Math.abs(dxLane * lanePose.leftX + dzLane * lanePose.leftZ);
      return latLane <= maxLaneLat + radiusM || latCenter <= maxCenterLat + radiusM;
    };

    for (const ped of context.pedestrians) {
      if (testPoint(ped.x, ped.z, ped.radiusM ?? DEFAULT_PEDESTRIAN_RADIUS_M)) {
        return true;
      }
    }

    // On-foot player inside/approaching crossing triggers crossing yield
    if (context.playerPosition && !context.playerOccupiedVehicleId) {
      const pr = context.playerRadiusM ?? DEFAULT_PLAYER_RADIUS_M;
      if (testPoint(context.playerPosition[0], context.playerPosition[1], pr)) {
        return true;
      }
    }

    return false;
  }

  private hasOccupiedCrossingBeforeDistance(
    internal: InternalVehicle,
    compiled: CompiledLane,
    maxDistanceM: number,
    context: TrafficStepContext
  ): boolean {
    const crossings = compiled.lane.crossingZones;
    if (!crossings || crossings.length === 0) return false;
    const frontBumperS = internal.state.distanceAlongLaneM + internal.spec.lengthM * 0.5;
    for (const cz of crossings) {
      const stopLineS = this.resolveCrossingStopLineDistance(compiled, cz);
      if (stopLineS <= maxDistanceM && frontBumperS <= stopLineS + 0.6) {
        if (this.isCrossingZoneOccupied(compiled, cz, context)) {
          return true;
        }
      }
    }
    return false;
  }

  private hasVehicleAheadOnSameLane(internal: InternalVehicle): boolean {
    for (const id of this.vehicleOrder) {
      if (id === internal.state.id) continue;
      const other = this.vehicles.get(id);
      if (!other || other.state.parkingPhase === "parked") continue;
      if (
        other.state.laneId === internal.state.laneId &&
        other.state.distanceAlongLaneM > internal.state.distanceAlongLaneM
      ) {
        return true;
      }
    }
    return false;
  }

  private checkExitLaneBlocked(
    internal: InternalVehicle,
    exitLaneId: string | null,
    context: TrafficStepContext
  ): { blocked: boolean; blockerId: string | null } {
    if (!exitLaneId) return { blocked: false, blockerId: null };
    const exitCompiled = this.compiledLanes.get(exitLaneId);
    if (!exitCompiled) return { blocked: false, blockerId: null };

    const hardClearDist = Math.min(exitCompiled.totalLengthM, internal.spec.lengthM + 2.4);
    const slowClearDist = Math.min(exitCompiled.totalLengthM, internal.spec.lengthM + 5.6);

    for (const id of this.vehicleOrder) {
      if (id === internal.state.id) continue;
      const other = this.vehicles.get(id);
      if (!other || other.state.parkingPhase === "parked") continue;
      if (other.state.laneId !== exitLaneId) continue;

      const otherRearS = other.state.distanceAlongLaneM - other.spec.lengthM * 0.5;
      if (otherRearS < hardClearDist) {
        return { blocked: true, blockerId: other.state.id };
      }
      if (other.state.speedMs < 2.5 && otherRearS < slowClearDist) {
        return { blocked: true, blockerId: other.state.id };
      }
    }

    // Check static blocked zones or stationary player occupying the entry of the exit lane
    const checkSpan = Math.min(exitCompiled.totalLengthM, internal.spec.lengthM + 4.5);
    const sampleStep = 2.0;
    for (let s = 0.5; s <= checkSpan; s += sampleStep) {
      const pose = sampleCompiledLane(exitCompiled, s);
      if (context.blockedZones) {
        for (const zone of context.blockedZones) {
          const d = distance2D(pose.x, pose.z, zone.x, zone.z);
          if (d < zone.radiusM + internal.spec.widthM * 0.5 + 0.45) {
            return { blocked: true, blockerId: null };
          }
        }
      }
      const playerIsTrackedTrafficVehicle =
        Boolean(context.playerOccupiedVehicleId) &&
        this.vehicles.has(context.playerOccupiedVehicleId!);
      if (context.playerPosition && !playerIsTrackedTrafficVehicle) {
        const pr = context.playerRadiusM ?? DEFAULT_PLAYER_RADIUS_M;
        const d = distance2D(
          pose.x,
          pose.z,
          context.playerPosition[0],
          context.playerPosition[1]
        );
        if (d < pr + internal.spec.widthM * 0.5 + 0.8) {
          return { blocked: true, blockerId: null };
        }
      }
    }

    return { blocked: false, blockerId: null };
  }

  private findLeadVehicle(
    internal: InternalVehicle,
    compiled: CompiledLane
  ): {
    lead: InternalVehicle;
    netGapM: number;
    sameLane: boolean;
    onNextLane: boolean;
  } | null {
    const selfHalfLen = internal.spec.lengthM * 0.5;
    const selfFrontS = internal.state.distanceAlongLaneM + selfHalfLen;
    let best: {
      lead: InternalVehicle;
      netGapM: number;
      sameLane: boolean;
      onNextLane: boolean;
    } | null = null;

    // 1. Vehicles ahead on the same lane
    for (const id of this.vehicleOrder) {
      if (id === internal.state.id) continue;
      const other = this.vehicles.get(id);
      if (!other || other.state.parkingPhase === "parked") continue;
      if (other.state.laneId !== internal.state.laneId) continue;
      if (other.state.distanceAlongLaneM <= internal.state.distanceAlongLaneM) continue;

      const otherRearS = other.state.distanceAlongLaneM - other.spec.lengthM * 0.5;
      const netGapM = otherRearS - selfFrontS;
      if (!best || netGapM < best.netGapM) {
        best = { lead: other, netGapM, sameLane: true, onNextLane: false };
      }
    }

    // 2. Vehicles near the start of plannedNextLaneId (seamless cross-lane following!)
    if (internal.plannedNextLaneId) {
      const distToLaneEnd = Math.max(0, compiled.totalLengthM - internal.state.distanceAlongLaneM);
      if (distToLaneEnd < 42.0) {
        for (const id of this.vehicleOrder) {
          if (id === internal.state.id) continue;
          const other = this.vehicles.get(id);
          if (!other || other.state.parkingPhase === "parked") continue;
          if (other.state.laneId !== internal.plannedNextLaneId) continue;

          const centerArcDist = distToLaneEnd + other.state.distanceAlongLaneM;
          const netGapM = centerArcDist - selfHalfLen - other.spec.lengthM * 0.5;
          if (netGapM < 40.0 && (!best || netGapM < best.netGapM)) {
            best = { lead: other, netGapM, sameLane: false, onNextLane: true };
          }
        }
      }
    }

    return best;
  }

  private evaluateDrivingDecision(
    internal: InternalVehicle,
    context: TrafficStepContext
  ): TickDecision {
    const state = internal.state;
    const compiled = this.compiledLanes.get(state.laneId)!;
    const pose = sampleCompiledLane(compiled, state.distanceAlongLaneM);
    const halfLen = internal.spec.lengthM * 0.5;
    const halfWidth = internal.spec.widthM * 0.5;
    const frontBumperS = state.distanceAlongLaneM + halfLen;

    // Desired speed capped by lane speed limit and vehicle capability, plus gentle courtesy creep speed
    let desiredSpeed = Math.min(
      state.desiredSpeedMs,
      compiled.lane.speedLimitMs,
      internal.spec.maxSpeedMs
    );
    if (internal.courtesyCreepTimerSec > 0) {
      desiredSpeed = Math.min(desiredSpeed, 2.8);
    }

    const freeAccel = computeIdmFreeAccel(state.speedMs, desiredSpeed, internal.spec.maxAccelMs2);
    const constraints: LongitudinalConstraint[] = [];

    // 0. Active deadlock yield hold
    if (internal.yieldHoldTimerSec > 0) {
      constraints.push({
        accelMs2: -internal.spec.maxBrakeDecelMs2,
        reason: "deadlock_replan",
        distanceM: 0,
        blockerVehicleId: null,
        reservationOwnerId: null,
        hardStopMaxS: state.distanceAlongLaneM,
      });
    }

    // 1. Lead vehicle on current or planned next lane
    const leadInfo = this.findLeadVehicle(internal, compiled);
    if (leadInfo && leadInfo.netGapM < 42.0) {
      const leadAccel = computeIdmInteractionAccel(
        state.speedMs,
        desiredSpeed,
        leadInfo.netGapM,
        leadInfo.lead.state.speedMs,
        internal.spec,
        IDM_MIN_STANDSTILL_GAP_M,
        IDM_TIME_HEADWAY_SEC
      );
      if (leadAccel < freeAccel - 0.15 || leadInfo.netGapM < 8.0) {
        constraints.push({
          accelMs2: leadAccel,
          reason: "lead_vehicle",
          distanceM: Math.max(0, leadInfo.netGapM),
          blockerVehicleId: leadInfo.lead.state.id,
          reservationOwnerId: null,
          hardStopMaxS: null,
        });
      }
    }

    // 2. Spatial forward-cone check for vehicles on converging/crossing lanes
    for (const id of this.vehicleOrder) {
      if (id === state.id) continue;
      if (leadInfo && leadInfo.lead.state.id === id) continue;
      const other = this.vehicles.get(id);
      if (!other || other.state.parkingPhase === "parked" || other.state.offscreen) continue;
      if (other.state.laneId === state.laneId) continue;

      const dx = other.state.position[0] - state.position[0];
      const dz = other.state.position[1] - state.position[1];
      const ahead = dx * pose.fwdX + dz * pose.fwdZ;
      if (ahead <= 0.4 || ahead > 16.0) continue;

      const lateral = Math.abs(dx * pose.leftX + dz * pose.leftZ);
      if (lateral > halfWidth + other.spec.widthM * 0.5 + 0.55) continue;

      const otherFwdX = Math.sin(other.state.yawRad);
      const otherFwdZ = Math.cos(other.state.yawRad);
      const alignment = pose.fwdX * otherFwdX + pose.fwdZ * otherFwdZ;

      if (alignment > 0.45) {
        const netGap = ahead - halfLen - other.spec.lengthM * 0.5;
        const accel = computeIdmInteractionAccel(
          state.speedMs,
          desiredSpeed,
          netGap,
          other.state.speedMs * alignment,
          internal.spec,
          IDM_MIN_STANDSTILL_GAP_M,
          IDM_TIME_HEADWAY_SEC
        );
        if (accel < freeAccel - 0.15 || netGap < 7.0) {
          constraints.push({
            accelMs2: accel,
            reason: "lead_vehicle",
            distanceM: Math.max(0, netGap),
            blockerVehicleId: other.state.id,
            reservationOwnerId: null,
            hardStopMaxS: null,
          });
        }
      } else if (ahead < 10.0) {
        const netGap = ahead - halfLen - other.spec.widthM * 0.5 - 0.8;
        const accel = computeIdmInteractionAccel(
          state.speedMs,
          desiredSpeed,
          netGap,
          0,
          internal.spec,
          1.2,
          0.9
        );
        constraints.push({
          accelMs2: accel,
          reason: "lead_vehicle",
          distanceM: Math.max(0, netGap),
          blockerVehicleId: other.state.id,
          reservationOwnerId: null,
          hardStopMaxS: null,
        });
      }
    }

    // 3. Marked pedestrian zebra crossing zones on current lane (and near start of next lane)
    const crossings = compiled.lane.crossingZones ?? [];
    for (const cz of crossings) {
      if (!this.isCrossingZoneOccupied(compiled, cz, context)) continue;

      const stopLineS = this.resolveCrossingStopLineDistance(compiled, cz);
      const gapToStopLine = stopLineS - frontBumperS;

      if (frontBumperS <= stopLineS + 0.55) {
        if (gapToStopLine < 36.0) {
          const accel = computeIdmInteractionAccel(
            state.speedMs,
            desiredSpeed,
            Math.max(0, gapToStopLine),
            0,
            internal.spec,
            IDM_STOP_LINE_GAP_M,
            IDM_STOP_LINE_HEADWAY_SEC
          );
          constraints.push({
            accelMs2: accel,
            reason: "pedestrian_crossing",
            distanceM: Math.max(0, gapToStopLine),
            blockerVehicleId: null,
            reservationOwnerId: null,
            hardStopMaxS: Math.max(0, stopLineS - halfLen),
          });
        }
      } else if (state.distanceAlongLaneM < cz.distanceAlongLaneM + cz.halfWidthM) {
        // Vehicle already crossed stop line when pedestrian entered: brake immediately if pedestrian is ahead
        const pedAhead = this.findNearestForwardPedestrianGap(
          state.position,
          pose,
          halfLen,
          halfWidth,
          context
        );
        if (pedAhead !== null && pedAhead < 9.0) {
          constraints.push({
            accelMs2: -internal.spec.maxBrakeDecelMs2,
            reason: "pedestrian_crossing",
            distanceM: Math.max(0, pedAhead),
            blockerVehicleId: null,
            reservationOwnerId: null,
            hardStopMaxS: state.distanceAlongLaneM + Math.max(0, pedAhead - 0.5),
          });
        }
      }
    }

    // Cross-lane lookahead for occupied crossings near the start of plannedNextLaneId
    if (internal.plannedNextLaneId) {
      const distToEnd = compiled.totalLengthM - state.distanceAlongLaneM;
      if (distToEnd < 24.0) {
        const nextCompiled = this.compiledLanes.get(internal.plannedNextLaneId);
        if (nextCompiled?.lane.crossingZones) {
          for (const cz of nextCompiled.lane.crossingZones) {
            if (cz.distanceAlongLaneM > 22.0) continue;
            if (!this.isCrossingZoneOccupied(nextCompiled, cz, context)) continue;
            const nextStopLineS = this.resolveCrossingStopLineDistance(nextCompiled, cz);
            const totalGap = distToEnd + nextStopLineS - halfLen;
            if (totalGap >= -0.5 && totalGap < 32.0) {
              const accel = computeIdmInteractionAccel(
                state.speedMs,
                desiredSpeed,
                Math.max(0, totalGap),
                0,
                internal.spec,
                IDM_STOP_LINE_GAP_M,
                IDM_STOP_LINE_HEADWAY_SEC
              );
              constraints.push({
                accelMs2: accel,
                reason: "pedestrian_crossing",
                distanceM: Math.max(0, totalGap),
                blockerVehicleId: null,
                reservationOwnerId: null,
                hardStopMaxS: null,
              });
            }
          }
        }
      }
    }

    // Direct forward pedestrian safety yield even outside marked crossings
    const forwardPedGap = this.findNearestForwardPedestrianGap(
      state.position,
      pose,
      halfLen,
      halfWidth,
      context
    );
    if (forwardPedGap !== null && forwardPedGap < 12.0) {
      const accel = computeIdmInteractionAccel(
        state.speedMs,
        desiredSpeed,
        forwardPedGap,
        0,
        internal.spec,
        1.5,
        0.9
      );
      constraints.push({
        accelMs2: accel,
        reason: "pedestrian_crossing",
        distanceM: Math.max(0, forwardPedGap),
        blockerVehicleId: null,
        reservationOwnerId: null,
        hardStopMaxS: state.distanceAlongLaneM + Math.max(0, forwardPedGap - 0.8),
      });
    }

    // 4. Player obstacle & static blocked zones in forward corridor
    if (context.playerPosition) {
      const pr = context.playerRadiusM ?? DEFAULT_PLAYER_RADIUS_M;
      const dx = context.playerPosition[0] - state.position[0];
      const dz = context.playerPosition[1] - state.position[1];
      const ahead = dx * pose.fwdX + dz * pose.fwdZ;
      const lat = Math.abs(dx * pose.leftX + dz * pose.leftZ);
      if (ahead > 0.2 && ahead < 16.0 && lat < halfWidth + pr + 0.95) {
        const netGap = Math.max(0, ahead - halfLen - pr - 1.2);
        const accel = computeIdmInteractionAccel(
          state.speedMs,
          desiredSpeed,
          netGap,
          0,
          internal.spec,
          1.2,
          0.9
        );
        constraints.push({
          accelMs2: accel,
          reason: "player_obstacle",
          distanceM: netGap,
          blockerVehicleId: null,
          reservationOwnerId: null,
          hardStopMaxS: state.distanceAlongLaneM + netGap,
        });
      }
    }

    if (context.blockedZones) {
      const dynamicZoneLookaheadM = Math.max(
        18.0,
        (state.speedMs * state.speedMs) / (2 * Math.max(1, internal.spec.maxBrakeDecelMs2)) + 8.5
      );
      for (const zone of context.blockedZones) {
        const isLargeVehicleZone = zone.radiusM >= 2.0;
        const dx = zone.x - state.position[0];
        const dz = zone.z - state.position[1];
        const ahead = dx * pose.fwdX + dz * pose.fwdZ;
        const lat = Math.abs(dx * pose.leftX + dz * pose.leftZ);
        const centerDist = Math.hypot(dx, dz);
        const closeZoneConflict =
          isLargeVehicleZone &&
          ahead > 0.25 &&
          lat < halfWidth + zone.radiusM + 1.25 &&
          centerDist < halfLen + zone.radiusM + 1.0;
        const lookaheadM = isLargeVehicleZone ? dynamicZoneLookaheadM : 18.0;
        const latMarginM = isLargeVehicleZone ? 1.25 : 0.45;
        const minAheadM = isLargeVehicleZone ? 0.25 : 0.2;
        if (
          closeZoneConflict ||
          (ahead > minAheadM &&
            ahead < lookaheadM + zone.radiusM &&
            lat < halfWidth + zone.radiusM + latMarginM)
        ) {
          const bufferM = isLargeVehicleZone ? 1.5 : 1.0;
          const netGap = closeZoneConflict
            ? 0
            : Math.max(0, ahead - halfLen - zone.radiusM - bufferM);
          const accel =
            isLargeVehicleZone && netGap <= 1.4
              ? -internal.spec.maxBrakeDecelMs2
              : computeIdmInteractionAccel(
                  state.speedMs,
                  desiredSpeed,
                  netGap,
                  0,
                  internal.spec,
                  isLargeVehicleZone ? 1.4 : 1.2,
                  isLargeVehicleZone ? 1.1 : 0.9
                );
          constraints.push({
            accelMs2: accel,
            reason: "player_obstacle",
            distanceM: netGap,
            blockerVehicleId: null,
            reservationOwnerId: null,
            hardStopMaxS: state.distanceAlongLaneM + netGap,
          });
        }
      }
    }

    // 5. Junction exit clearance & reservation ownership check
    let effectiveReservationOwner: string | null =
      internal.activeJunctionId !== null ? state.id : null;

    if (compiled.lane.junctionId) {
      const runtime = this.junctions.get(compiled.lane.junctionId);
      if (runtime) {
        const stopLineS = this.resolveJunctionStopLineDistance(compiled, runtime.node);
        const gapToStopLine = stopLineS - frontBumperS;

        if (frontBumperS <= stopLineS + 0.8 && gapToStopLine <= JUNCTION_APPROACH_RANGE_M) {
          const holdsReservation = internal.activeJunctionId === runtime.node.id;

          if (!holdsReservation) {
            const exitCheck =
              internal.courtesyCreepTimerSec > 0
                ? { blocked: false, blockerId: null }
                : this.checkExitLaneBlocked(internal, internal.plannedNextLaneId, context);

            if (exitCheck.blocked) {
              const accel = computeIdmInteractionAccel(
                state.speedMs,
                desiredSpeed,
                Math.max(0, gapToStopLine),
                0,
                internal.spec,
                IDM_STOP_LINE_GAP_M,
                IDM_STOP_LINE_HEADWAY_SEC
              );
              constraints.push({
                accelMs2: accel,
                reason: "junction_exit_blocked",
                distanceM: Math.max(0, gapToStopLine),
                blockerVehicleId: exitCheck.blockerId,
                reservationOwnerId: null,
                hardStopMaxS: Math.max(0, stopLineS - halfLen),
              });
            } else if (runtime.activeOwners.length >= Math.max(1, runtime.node.capacity)) {
              const ownerId = runtime.activeOwners[0] ?? null;
              effectiveReservationOwner = ownerId;
              const accel = computeIdmInteractionAccel(
                state.speedMs,
                desiredSpeed,
                Math.max(0, gapToStopLine),
                0,
                internal.spec,
                IDM_STOP_LINE_GAP_M,
                IDM_STOP_LINE_HEADWAY_SEC
              );
              constraints.push({
                accelMs2: accel,
                reason: "junction_reserved",
                distanceM: Math.max(0, gapToStopLine),
                blockerVehicleId: ownerId,
                reservationOwnerId: ownerId,
                hardStopMaxS: Math.max(0, stopLineS - halfLen),
              });
            } else if (
              gapToStopLine > JUNCTION_RESERVATION_RANGE_M &&
              runtime.activeOwners.length > 0
            ) {
              // Gentle anticipation when junction currently has an occupant
              const ownerId = runtime.activeOwners[0] ?? null;
              const accel = computeIdmInteractionAccel(
                state.speedMs,
                desiredSpeed,
                Math.max(0, gapToStopLine),
                0,
                internal.spec,
                IDM_STOP_LINE_GAP_M,
                IDM_STOP_LINE_HEADWAY_SEC
              );
              constraints.push({
                accelMs2: accel,
                reason: "junction_reserved",
                distanceM: Math.max(0, gapToStopLine),
                blockerVehicleId: ownerId,
                reservationOwnerId: ownerId,
                hardStopMaxS: Math.max(0, stopLineS - halfLen),
              });
            }
          }
        }
      }
    }

    // Select the most restrictive active constraint
    let chosenAccel = freeAccel;
    let chosenReason: TrafficStopReason =
      internal.replanIndicatorTimerSec > 0 && state.speedMs < 0.45 ? "deadlock_replan" : "none";
    let chosenBlockerId: string | null = null;
    let chosenReservationOwner = effectiveReservationOwner;
    let hardStopMaxS: number | null = null;

    if (constraints.length > 0) {
      // Sort by lowest acceleration first; break near-ties by smallest distance so the immediate cause wins
      constraints.sort((a, b) => {
        if (Math.abs(a.accelMs2 - b.accelMs2) > 0.35) {
          return a.accelMs2 - b.accelMs2;
        }
        return a.distanceM - b.distanceM;
      });

      const primary = constraints[0]!;
      const isActivelyConstraining =
        primary.accelMs2 < freeAccel - 0.05 || (state.speedMs < 0.3 && primary.accelMs2 <= 0.1);
      if (isActivelyConstraining) {
        chosenAccel = primary.accelMs2;
        const isYieldingOrStopped =
          primary.accelMs2 < -0.15 ||
          state.speedMs < 0.45 ||
          primary.reason === "deadlock_replan";
        if (isYieldingOrStopped) {
          chosenReason = primary.reason;
          chosenBlockerId = primary.blockerVehicleId;
        }
        if (primary.reservationOwnerId !== null) {
          chosenReservationOwner = primary.reservationOwnerId;
        }
      }

      for (const c of constraints) {
        if (c.hardStopMaxS !== null) {
          hardStopMaxS =
            hardStopMaxS === null ? c.hardStopMaxS : Math.min(hardStopMaxS, c.hardStopMaxS);
        }
      }
    }

    // Compute junction turn signal when approaching a turn onto plannedNextLaneId
    let turnSignal: TrafficTurnSignal = "none";
    const distToLaneEnd = compiled.totalLengthM - state.distanceAlongLaneM;
    if (distToLaneEnd <= 28.0 && internal.plannedNextLaneId) {
      const nextCompiled = this.compiledLanes.get(internal.plannedNextLaneId);
      if (nextCompiled) {
        const deltaYaw = normalizeAngleRad(nextCompiled.startYawRad - compiled.endYawRad);
        if (deltaYaw > 0.25) {
          turnSignal = "left";
        } else if (deltaYaw < -0.25) {
          turnSignal = "right";
        }
      }
    }

    return {
      accelMs2: clamp(chosenAccel, -internal.spec.maxBrakeDecelMs2, internal.spec.maxAccelMs2),
      reason: chosenReason,
      blockerVehicleId: chosenBlockerId,
      reservationOwnerId: chosenReservationOwner,
      hardStopMaxS,
      leadVehicleId: leadInfo ? leadInfo.lead.state.id : null,
      leadSameLane: Boolean(leadInfo?.sameLane),
      leadOnNextLane: Boolean(leadInfo?.onNextLane),
      turnSignal,
    };
  }

  private findNearestForwardPedestrianGap(
    pos: readonly [number, number],
    pose: SampledLanePose,
    halfLen: number,
    halfWidth: number,
    context: TrafficStepContext
  ): number | null {
    let minGap: number | null = null;
    for (const ped of context.pedestrians) {
      const r = ped.radiusM ?? DEFAULT_PEDESTRIAN_RADIUS_M;
      const dx = ped.x - pos[0];
      const dz = ped.z - pos[1];
      const ahead = dx * pose.fwdX + dz * pose.fwdZ;
      if (ahead <= 0.1 || ahead > 14.0) continue;
      const lat = Math.abs(dx * pose.leftX + dz * pose.leftZ);
      if (lat > halfWidth + r + 0.75) continue;
      const netGap = Math.max(0, ahead - halfLen - r - 0.8);
      if (minGap === null || netGap < minGap) {
        minGap = netGap;
      }
    }
    return minGap;
  }

  private integrateDrivingVehicle(
    internal: InternalVehicle,
    decision: TickDecision,
    dt: number,
    prevDistanceById: ReadonlyMap<string, number>
  ): void {
    const state = internal.state;
    const compiled = this.compiledLanes.get(state.laneId)!;
    const prevSpeed = state.speedMs;

    let nextSpeed = clamp(
      prevSpeed + decision.accelMs2 * dt,
      0,
      Math.max(compiled.lane.speedLimitMs, internal.spec.maxSpeedMs)
    );
    let ds = Math.max(0, 0.5 * (prevSpeed + nextSpeed) * dt);
    let nextS = state.distanceAlongLaneM + ds;

    // Hard stop line clamp (prevents numerical overshoot past occupied crossing / stop line)
    if (decision.hardStopMaxS !== null && state.distanceAlongLaneM <= decision.hardStopMaxS + 0.15) {
      if (nextS > decision.hardStopMaxS) {
        nextS = Math.max(state.distanceAlongLaneM, decision.hardStopMaxS);
        nextSpeed = 0;
      }
    }

    // Hard bumper-to-bumper non-penetration guard against lead vehicle (same lane or next lane)
    if (decision.leadVehicleId) {
      const lead = this.vehicles.get(decision.leadVehicleId);
      if (lead && lead.state.parkingPhase !== "parked") {
        const minCenterGap =
          internal.spec.lengthM * 0.5 + lead.spec.lengthM * 0.5 + HARD_MIN_BUMPER_GAP_M;
        if (decision.leadSameLane && lead.state.laneId === state.laneId) {
          const prevLeadS = prevDistanceById.get(lead.state.id) ?? lead.state.distanceAlongLaneM;
          const safeLeadS = Math.min(prevLeadS, lead.state.distanceAlongLaneM);
          const maxAllowedS = safeLeadS - minCenterGap;
          if (nextS > maxAllowedS) {
            nextS = Math.max(state.distanceAlongLaneM, maxAllowedS);
            nextSpeed = Math.min(nextSpeed, lead.state.speedMs);
          }
        } else if (
          decision.leadOnNextLane &&
          internal.plannedNextLaneId &&
          lead.state.laneId === internal.plannedNextLaneId
        ) {
          const leadDistFromCurrentStart = compiled.totalLengthM + lead.state.distanceAlongLaneM;
          const maxAllowedS = leadDistFromCurrentStart - minCenterGap;
          if (nextS > maxAllowedS) {
            nextS = Math.max(state.distanceAlongLaneM, maxAllowedS);
            nextSpeed = Math.min(nextSpeed, lead.state.speedMs);
          }
        }
      }
    }

    ds = Math.max(0, nextS - state.distanceAlongLaneM);
    const effectiveAccel = dt > 1e-6 ? (nextSpeed - prevSpeed) / dt : 0;

    state.speedMs = nextSpeed;
    state.accelerationMs2 = effectiveAccel;
    state.stopReason = decision.reason;
    state.reservationOwner = decision.reservationOwnerId;
    state.turnSignal = decision.turnSignal;
    state.braking =
      decision.accelMs2 < -0.35 ||
      (nextSpeed < 0.25 && decision.reason !== "none" && decision.reason !== "parked");
    internal.blockingVehicleId = decision.blockerVehicleId;

    // Advance along lane and transition cleanly onto plannedNextLaneId at lane end
    let currentCompiled = compiled;
    let remainingS = nextS;
    let transitionedLane = false;

    if (remainingS >= currentCompiled.totalLengthM) {
      const nextLaneId =
        internal.plannedNextLaneId ??
        this.chooseNextLaneId(currentCompiled.lane, state.id, internal.routeStepCounter);

      if (nextLaneId && this.compiledLanes.has(nextLaneId)) {
        const overshoot = remainingS - currentCompiled.totalLengthM;
        const nextCompiled = this.compiledLanes.get(nextLaneId)!;

        // Mark that vehicle has transitioned across its reserved junction onto the exit lane
        if (
          internal.activeJunctionId &&
          currentCompiled.lane.junctionId === internal.activeJunctionId
        ) {
          internal.enteredExitAfterJunction = true;
        }

        state.laneId = nextCompiled.lane.id;
        internal.routeStepCounter += 1;
        internal.plannedNextLaneId = this.chooseNextLaneId(
          nextCompiled.lane,
          state.id,
          internal.routeStepCounter
        );
        currentCompiled = nextCompiled;
        remainingS = clamp(overshoot, 0, Math.max(0, nextCompiled.totalLengthM - 0.1));
        transitionedLane = true;
        internal.laneTransitionGlide = true;
      } else {
        // Dead-end fallback: hold cleanly at lane end
        remainingS = currentCompiled.totalLengthM;
        state.speedMs = 0;
      }
    }

    state.distanceAlongLaneM = remainingS;
    const newPose = sampleCompiledLane(currentCompiled, remainingS);
    const dxPos = newPose.x - state.position[0];
    const dzPos = newPose.z - state.position[1];
    const targetMoveDist = Math.hypot(dxPos, dzPos);
    const maxSmoothMove = Math.max(state.speedMs * 1.45, 5.5) * dt;
    if ((transitionedLane || internal.laneTransitionGlide) && targetMoveDist > maxSmoothMove && targetMoveDist > 1e-5) {
      const ratio = maxSmoothMove / targetMoveDist;
      state.position = [state.position[0] + dxPos * ratio, state.position[1] + dzPos * ratio];
      const moveYaw = Math.atan2(dxPos, dzPos);
      state.yawRad = lerpAngle(state.yawRad, moveYaw, 1 - Math.exp(-9.0 * dt));
    } else {
      internal.laneTransitionGlide = false;
      state.position = [newPose.x, newPose.z];
      state.yawRad = lerpAngle(state.yawRad, newPose.yawRad, 1 - Math.exp(-9.0 * dt));
    }
  }

  private stepOffscreenVehicle(internal: InternalVehicle, dt: number): void {
    const state = internal.state;
    const compiled = this.compiledLanes.get(state.laneId);
    if (!compiled) return;

    // Coarse offscreen lane advancement without despawning or teleporting into view
    const targetSpeed = Math.min(
      state.desiredSpeedMs,
      compiled.lane.speedLimitMs,
      internal.spec.maxSpeedMs
    );

    // Lightweight same-lane spacing so offscreen vehicles don't pile onto one point
    let maxDist = Infinity;
    for (const id of this.vehicleOrder) {
      if (id === state.id) continue;
      const other = this.vehicles.get(id);
      if (!other || other.state.parkingPhase === "parked") continue;
      if (
        other.state.laneId === state.laneId &&
        other.state.distanceAlongLaneM > state.distanceAlongLaneM
      ) {
        const safePos =
          other.state.distanceAlongLaneM -
          other.spec.lengthM * 0.5 -
          internal.spec.lengthM * 0.5 -
          3.0;
        if (safePos < maxDist) maxDist = safePos;
      }
    }

    const desiredAccel = clamp(
      (targetSpeed - state.speedMs) * 1.4,
      -internal.spec.comfortDecelMs2,
      internal.spec.maxAccelMs2
    );
    let nextSpeed = clamp(state.speedMs + desiredAccel * dt, 0, targetSpeed);
    let nextS = state.distanceAlongLaneM + nextSpeed * dt;

    if (nextS > maxDist) {
      nextS = Math.max(state.distanceAlongLaneM, maxDist);
      nextSpeed = 0;
    }

    let currentCompiled = compiled;
    if (nextS >= currentCompiled.totalLengthM) {
      const nextLaneId =
        internal.plannedNextLaneId ??
        this.chooseNextLaneId(currentCompiled.lane, state.id, internal.routeStepCounter);
      if (nextLaneId && this.compiledLanes.has(nextLaneId)) {
        const overshoot = nextS - currentCompiled.totalLengthM;
        const nextCompiled = this.compiledLanes.get(nextLaneId)!;
        this.releaseJunctionReservation(internal);
        state.laneId = nextCompiled.lane.id;
        internal.routeStepCounter += 1;
        internal.plannedNextLaneId = this.chooseNextLaneId(
          nextCompiled.lane,
          state.id,
          internal.routeStepCounter
        );
        currentCompiled = nextCompiled;
        nextS = clamp(overshoot, 0, Math.max(0, nextCompiled.totalLengthM - 0.1));
      } else {
        nextS = currentCompiled.totalLengthM;
        nextSpeed = 0;
      }
    }

    state.distanceAlongLaneM = nextS;
    state.speedMs = nextSpeed;
    state.accelerationMs2 = desiredAccel;
    state.stopReason = nextSpeed < 0.25 ? "lead_vehicle" : "none";
    state.braking = nextSpeed < 0.25;
    state.turnSignal = "none";
    state.blockedDurationSec = 0;
    internal.blockingVehicleId = null;

    const pose = sampleCompiledLane(currentCompiled, nextS);
    const dxPos = pose.x - state.position[0];
    const dzPos = pose.z - state.position[1];
    const targetMoveDist = Math.hypot(dxPos, dzPos);
    const maxSmoothMove = Math.max(state.speedMs * 1.45, 5.5) * dt;
    if (targetMoveDist > maxSmoothMove && targetMoveDist > 1e-5) {
      const ratio = maxSmoothMove / targetMoveDist;
      state.position = [state.position[0] + dxPos * ratio, state.position[1] + dzPos * ratio];
      state.yawRad = Math.atan2(dxPos, dzPos);
    } else {
      state.position = [pose.x, pose.z];
      state.yawRad = pose.yawRad;
    }
  }

  private tryBeginParkingApproach(internal: InternalVehicle): boolean {
    const bayId = internal.state.targetParkingBayId;
    if (!bayId) return false;
    const bay = this.parkingBays.get(bayId);
    if (!bay || bay.laneId !== internal.state.laneId) return false;

    const s = internal.state.distanceAlongLaneM;
    if (s >= bay.approachDistanceM - PARKING_APPROACH_WINDOW_M && s <= bay.approachDistanceM + 2.5) {
      internal.state.parkingPhase = "approach";
      internal.state.turnSignal = this.computeBayTurnSignal(bay, false);
      return true;
    }
    return false;
  }

  private computeBayTurnSignal(bay: ParkingBay, departing: boolean): TrafficTurnSignal {
    const compiled = this.compiledLanes.get(bay.laneId);
    if (!compiled) return departing ? "right" : "left";
    const lanePose = sampleCompiledLane(compiled, bay.approachDistanceM);
    const dx = bay.position[0] - lanePose.x;
    const dz = bay.position[1] - lanePose.z;
    const sideDot = dx * lanePose.leftX + dz * lanePose.leftZ;
    const bayIsOnLeft = sideDot >= 0;
    if (!departing) {
      return bayIsOnLeft ? "left" : "right";
    }
    return bayIsOnLeft ? "right" : "left";
  }

  private isParkingBayClear(
    bay: ParkingBay,
    selfId: string,
    context: TrafficStepContext
  ): boolean {
    if (bay.occupiedByVehicleId !== null && bay.occupiedByVehicleId !== selfId) {
      return false;
    }

    const rBay = bay.clearanceRadiusM;
    const [bx, bz] = bay.position;

    for (const id of this.vehicleOrder) {
      if (id === selfId) continue;
      const other = this.vehicles.get(id);
      if (!other) continue;
      const d = distance2D(other.state.position[0], other.state.position[1], bx, bz);
      if (d < rBay + other.spec.widthM * 0.5) {
        return false;
      }
    }

    for (const ped of context.pedestrians) {
      const pr = ped.radiusM ?? DEFAULT_PEDESTRIAN_RADIUS_M;
      if (distance2D(ped.x, ped.z, bx, bz) < rBay + pr) {
        return false;
      }
    }

    if (context.playerPosition) {
      const pr = context.playerRadiusM ?? DEFAULT_PLAYER_RADIUS_M;
      if (
        distance2D(context.playerPosition[0], context.playerPosition[1], bx, bz) <
        rBay + pr
      ) {
        return false;
      }
    }

    if (context.blockedZones) {
      for (const zone of context.blockedZones) {
        if (distance2D(zone.x, zone.z, bx, bz) < rBay + zone.radiusM) {
          return false;
        }
      }
    }

    return true;
  }

  private isDepartureMergeClear(
    bay: ParkingBay,
    internal: InternalVehicle,
    mergeDistM: number,
    mergePos: readonly [number, number],
    context: TrafficStepContext
  ): boolean {
    const midX = (bay.position[0] + mergePos[0]) * 0.5;
    const midZ = (bay.position[1] + mergePos[1]) * 0.5;
    const checkRadius = bay.clearanceRadiusM;

    for (const id of this.vehicleOrder) {
      if (id === internal.state.id) continue;
      const other = this.vehicles.get(id);
      if (!other) continue;

      if (other.state.parkingPhase !== "parked" && other.state.laneId === bay.laneId) {
        const relS = other.state.distanceAlongLaneM - mergeDistM;
        if (relS > -16.0 && relS < 8.0) {
          return false;
        }
      }

      const dMerge = distance2D(
        other.state.position[0],
        other.state.position[1],
        mergePos[0],
        mergePos[1]
      );
      const dMid = distance2D(other.state.position[0], other.state.position[1], midX, midZ);
      if (Math.min(dMerge, dMid) < checkRadius + other.spec.widthM * 0.5) {
        return false;
      }
    }

    for (const ped of context.pedestrians) {
      const pr = ped.radiusM ?? DEFAULT_PEDESTRIAN_RADIUS_M;
      if (
        distance2D(ped.x, ped.z, mergePos[0], mergePos[1]) < checkRadius + pr ||
        distance2D(ped.x, ped.z, midX, midZ) < checkRadius + pr
      ) {
        return false;
      }
    }

    if (context.playerPosition) {
      const pr = context.playerRadiusM ?? DEFAULT_PLAYER_RADIUS_M;
      if (
        distance2D(context.playerPosition[0], context.playerPosition[1], mergePos[0], mergePos[1]) <
          checkRadius + pr ||
        distance2D(context.playerPosition[0], context.playerPosition[1], midX, midZ) <
          checkRadius + pr
      ) {
        return false;
      }
    }

    if (context.blockedZones) {
      for (const zone of context.blockedZones) {
        if (
          distance2D(zone.x, zone.z, mergePos[0], mergePos[1]) < checkRadius + zone.radiusM ||
          distance2D(zone.x, zone.z, midX, midZ) < checkRadius + zone.radiusM
        ) {
          return false;
        }
      }
    }

    return true;
  }

  private stepParkingVehicle(
    internal: InternalVehicle,
    dt: number,
    context: TrafficStepContext
  ): void {
    const state = internal.state;
    const bay = state.targetParkingBayId
      ? this.parkingBays.get(state.targetParkingBayId) ?? null
      : null;

    if (!bay) {
      state.parkingPhase = "driving";
      state.turnSignal = "none";
      state.stopReason = "none";
      return;
    }

    const compiled = this.compiledLanes.get(bay.laneId);
    if (!compiled) {
      state.parkingPhase = "driving";
      return;
    }

    switch (state.parkingPhase) {
      case "approach": {
        state.turnSignal = this.computeBayTurnSignal(bay, false);
        const remaining = bay.approachDistanceM - state.distanceAlongLaneM;
        const clear = this.isParkingBayClear(bay, state.id, context);

        // Smooth deceleration toward approach point (down to ~1.8 m/s when clear, or 0 when blocked)
        const targetSpeed = clear
          ? clamp(Math.sqrt(Math.max(0, remaining) * 1.4) + 1.5, 1.5, 5.0)
          : remaining > 1.2
            ? clamp(Math.sqrt(Math.max(0, remaining) * 2.2), 0, 4.0)
            : 0;

        const prevSpeed = state.speedMs;
        const accel = clamp(
          (targetSpeed - prevSpeed) * 3.0,
          -internal.spec.maxBrakeDecelMs2,
          internal.spec.maxAccelMs2
        );
        let nextSpeed = Math.max(0, prevSpeed + accel * dt);
        let nextS = state.distanceAlongLaneM + 0.5 * (prevSpeed + nextSpeed) * dt;

        if (nextS >= bay.approachDistanceM) {
          nextS = bay.approachDistanceM;
          if (!clear) {
            nextSpeed = 0;
          }
        }

        state.distanceAlongLaneM = nextS;
        state.speedMs = nextSpeed;
        state.accelerationMs2 = dt > 1e-6 ? (nextSpeed - prevSpeed) / dt : 0;
        const pose = sampleCompiledLane(compiled, nextS);
        state.position = [pose.x, pose.z];
        state.yawRad = lerpAngle(state.yawRad, pose.yawRad, 1 - Math.exp(-8.0 * dt));

        if (nextS >= bay.approachDistanceM - 0.85) {
          if (!clear) {
            state.speedMs = 0;
            state.braking = true;
            state.stopReason = "parking_clearance";
          } else {
            bay.occupiedByVehicleId = state.id;
            state.parkingPhase = "align";
            state.stopReason = "none";
            state.braking = false;
            internal.maneuverProgress = 0;
            internal.maneuverStartPos = [state.position[0], state.position[1]];
            internal.maneuverStartYaw = state.yawRad;
          }
        } else {
          state.braking = state.accelerationMs2 < -0.3;
          state.stopReason = !clear && remaining < 3.5 ? "parking_clearance" : "none";
        }
        break;
      }

      case "align": {
        state.turnSignal = this.computeBayTurnSignal(bay, false);
        const clear = this.isParkingBayClear(bay, state.id, context);
        if (!clear) {
          const prevSpeed = state.speedMs;
          state.speedMs = Math.max(0, prevSpeed - internal.spec.maxBrakeDecelMs2 * dt);
          state.accelerationMs2 = dt > 1e-6 ? (state.speedMs - prevSpeed) / dt : 0;
          state.braking = true;
          state.stopReason = "parking_clearance";
          break;
        }

        const totalManeuverDist = Math.max(
          2.0,
          distance2D(
            internal.maneuverStartPos[0],
            internal.maneuverStartPos[1],
            bay.position[0],
            bay.position[1]
          )
        );
        const maneuverSpeed = 2.1;
        state.speedMs = maneuverSpeed;
        state.accelerationMs2 = 0;
        state.braking = false;
        state.stopReason = "none";

        internal.maneuverProgress = clamp(
          internal.maneuverProgress + (maneuverSpeed * dt) / totalManeuverDist,
          0,
          1
        );
        const s = smoothstep(internal.maneuverProgress);
        const nextX =
          internal.maneuverStartPos[0] + (bay.position[0] - internal.maneuverStartPos[0]) * s;
        const nextZ =
          internal.maneuverStartPos[1] + (bay.position[1] - internal.maneuverStartPos[1]) * s;

        const chordYaw = Math.atan2(
          bay.position[0] - internal.maneuverStartPos[0],
          bay.position[1] - internal.maneuverStartPos[1]
        );
        const targetYaw =
          internal.maneuverProgress < 0.65
            ? lerpAngle(internal.maneuverStartYaw, chordYaw, smoothstep(internal.maneuverProgress / 0.65))
            : lerpAngle(chordYaw, bay.yawRad, smoothstep((internal.maneuverProgress - 0.65) / 0.35));

        state.position = [nextX, nextZ];
        state.yawRad = targetYaw;

        if (internal.maneuverProgress >= 1) {
          state.parkingPhase = "stop";
          state.position = [bay.position[0], bay.position[1]];
          state.yawRad = bay.yawRad;
          internal.stopHoldTimerSec = 0;
        }
        break;
      }

      case "stop": {
        const prevSpeed = state.speedMs;
        const nextSpeed = Math.max(0, prevSpeed - internal.spec.comfortDecelMs2 * 2.0 * dt);
        state.speedMs = nextSpeed;
        state.accelerationMs2 = dt > 1e-6 ? (nextSpeed - prevSpeed) / dt : 0;
        state.braking = true;
        state.position = [bay.position[0], bay.position[1]];
        state.yawRad = bay.yawRad;
        internal.stopHoldTimerSec += dt;

        if (nextSpeed <= 0.05 && internal.stopHoldTimerSec >= PARKING_STOP_SETTLE_SEC) {
          state.speedMs = 0;
          state.accelerationMs2 = 0;
          state.braking = false;
          state.turnSignal = "none";
          state.stopReason = "parked";
          state.blockedDurationSec = 0;
          state.parkingPhase = "parked";
          state.riderVisible = state.playerOccupied;
          bay.occupiedByVehicleId = state.id;
          internal.parkedElapsedSec = 0;
        }
        break;
      }

      case "parked": {
        state.speedMs = 0;
        state.accelerationMs2 = 0;
        state.braking = false;
        state.turnSignal = "none";
        state.stopReason = "parked";
        state.blockedDurationSec = 0;
        state.position = [bay.position[0], bay.position[1]];
        state.yawRad = bay.yawRad;
        bay.occupiedByVehicleId = state.id;
        internal.parkedElapsedSec += dt;

        const timerExpired =
          internal.parkedDurationSec !== null &&
          internal.parkedElapsedSec >= internal.parkedDurationSec;
        if (internal.departureRequested || timerExpired) {
          state.parkingPhase = "departure";
          state.turnSignal = this.computeBayTurnSignal(bay, true);
          state.riderVisible = true;
          internal.maneuverProgress = 0;
          internal.maneuverStartPos = [bay.position[0], bay.position[1]];
          internal.maneuverStartYaw = bay.yawRad;
          internal.departureRequested = false;
        }
        break;
      }

      case "departure": {
        state.turnSignal = this.computeBayTurnSignal(bay, true);
        state.riderVisible = true;
        const mergeDist = clamp(bay.approachDistanceM + 9.0, 2.0, Math.max(2.0, compiled.totalLengthM - 4.0));
        const mergePose = sampleCompiledLane(compiled, mergeDist);
        const mergePos: [number, number] = [mergePose.x, mergePose.z];

        const mergeClear = this.isDepartureMergeClear(bay, internal, mergeDist, mergePos, context);
        if (!mergeClear) {
          const prevSpeed = state.speedMs;
          state.speedMs = Math.max(0, prevSpeed - internal.spec.maxBrakeDecelMs2 * dt);
          state.accelerationMs2 = dt > 1e-6 ? (state.speedMs - prevSpeed) / dt : 0;
          state.braking = true;
          state.stopReason = "parking_clearance";
          break;
        }

        const totalManeuverDist = Math.max(
          2.0,
          distance2D(
            internal.maneuverStartPos[0],
            internal.maneuverStartPos[1],
            mergePos[0],
            mergePos[1]
          )
        );
        const maneuverSpeed = 2.6;
        state.speedMs = maneuverSpeed;
        state.accelerationMs2 = 0.8;
        state.braking = false;
        state.stopReason = "none";

        internal.maneuverProgress = clamp(
          internal.maneuverProgress + (maneuverSpeed * dt) / totalManeuverDist,
          0,
          1
        );
        const s = smoothstep(internal.maneuverProgress);
        const nextX =
          internal.maneuverStartPos[0] + (mergePos[0] - internal.maneuverStartPos[0]) * s;
        const nextZ =
          internal.maneuverStartPos[1] + (mergePos[1] - internal.maneuverStartPos[1]) * s;
        const chordYaw = Math.atan2(
          mergePos[0] - internal.maneuverStartPos[0],
          mergePos[1] - internal.maneuverStartPos[1]
        );
        const targetYaw =
          internal.maneuverProgress < 0.6
            ? lerpAngle(internal.maneuverStartYaw, chordYaw, smoothstep(internal.maneuverProgress / 0.6))
            : lerpAngle(chordYaw, mergePose.yawRad, smoothstep((internal.maneuverProgress - 0.6) / 0.4));

        state.position = [nextX, nextZ];
        state.yawRad = targetYaw;

        if (internal.maneuverProgress > 0.5 && bay.occupiedByVehicleId === state.id) {
          bay.occupiedByVehicleId = null;
        }

        if (internal.maneuverProgress >= 1) {
          if (bay.occupiedByVehicleId === state.id) {
            bay.occupiedByVehicleId = null;
          }
          state.laneId = compiled.lane.id;
          state.distanceAlongLaneM = mergeDist;
          state.position = [mergePose.x, mergePose.z];
          state.yawRad = mergePose.yawRad;
          state.parkingPhase = "driving";
          state.targetParkingBayId = null;
          state.turnSignal = "none";
          state.stopReason = "none";
          state.blockedDurationSec = 0;
          internal.plannedNextLaneId = this.chooseNextLaneId(
            compiled.lane,
            state.id,
            internal.routeStepCounter
          );
        }
        break;
      }

      case "driving":
        break;
    }
  }

  private updateBlockedTimersAndRecoverDeadlocks(
    dt: number,
    context: TrafficStepContext
  ): void {
    for (const id of this.vehicleOrder) {
      const internal = this.vehicles.get(id);
      if (!internal) continue;
      const s = internal.state;

      if (
        s.playerOccupied ||
        s.offscreen ||
        s.parkingPhase === "parked" ||
        s.speedMs >= 0.4
      ) {
        s.blockedDurationSec = 0;
        continue;
      }

      if (s.speedMs < 0.25 && s.stopReason !== "none" && s.stopReason !== "parked") {
        s.blockedDurationSec += dt;
      }
    }

    // 1. Detect mutual wait-for cycles (e.g., A waiting on B while B waits on A at junctions)
    const handledInTick = new Set<string>();

    for (const startId of this.vehicleOrder) {
      if (handledInTick.has(startId)) continue;
      const startVeh = this.vehicles.get(startId);
      if (!startVeh || !this.isDeadlockEligible(startVeh)) continue;

      const visited = new Map<string, number>();
      const chain: InternalVehicle[] = [];
      let cursor: InternalVehicle | undefined = startVeh;

      while (cursor && !visited.has(cursor.state.id)) {
        visited.set(cursor.state.id, chain.length);
        chain.push(cursor);
        const nextId = cursor.blockingVehicleId;
        if (!nextId) {
          cursor = undefined;
          break;
        }
        const nextVeh = this.vehicles.get(nextId);
        if (!nextVeh || !this.isDeadlockEligible(nextVeh)) {
          cursor = undefined;
          break;
        }
        cursor = nextVeh;
      }

      if (cursor && visited.has(cursor.state.id)) {
        const cycleStartIdx = visited.get(cursor.state.id)!;
        const cycle = chain.slice(cycleStartIdx);
        if (cycle.length >= 2) {
          const maxBlocked = Math.max(...cycle.map((v) => v.state.blockedDurationSec));
          const minBlocked = Math.min(...cycle.map((v) => v.state.blockedDurationSec));
          const anyCooling = cycle.some((v) => v.deadlockCooldownSec > 0);

          if (
            !anyCooling &&
            maxBlocked >= this.deadlockThresholdSec &&
            minBlocked >= this.deadlockThresholdSec * 0.5
          ) {
            this.resolveMutualDeadlockCycle(cycle, context);
            for (const member of cycle) {
              handledInTick.add(member.state.id);
            }
          }
        }
      }
    }

    // 2. Detect persistent single-vehicle junction gridlock (> deadlockThresholdSec, non-pedestrian/non-player)
    for (const id of this.vehicleOrder) {
      if (handledInTick.has(id)) continue;
      const internal = this.vehicles.get(id);
      if (!internal || !this.isDeadlockEligible(internal)) continue;
      if (internal.deadlockCooldownSec > 0) continue;
      if (internal.state.blockedDurationSec <= this.deadlockThresholdSec) continue;

      if (
        internal.state.stopReason === "junction_exit_blocked" ||
        internal.state.stopReason === "junction_reserved"
      ) {
        this.resolvePersistentJunctionGridlock(internal, context);
        handledInTick.add(id);
      }
    }
  }

  private isDeadlockEligible(internal: InternalVehicle): boolean {
    const s = internal.state;
    if (s.playerOccupied || s.offscreen || s.parkingPhase !== "driving") return false;
    if (
      s.stopReason === "pedestrian_crossing" ||
      s.stopReason === "player_obstacle" ||
      s.stopReason === "parked" ||
      s.stopReason === "none"
    ) {
      return false;
    }
    return s.speedMs < 0.25;
  }

  private findAlternateClearExitLane(
    internal: InternalVehicle,
    context: TrafficStepContext
  ): string | null {
    const compiled = this.compiledLanes.get(internal.state.laneId);
    if (!compiled || compiled.lane.nextLaneIds.length <= 1) return null;

    for (const candidateId of compiled.lane.nextLaneIds) {
      if (candidateId === internal.plannedNextLaneId) continue;
      const exitCheck = this.checkExitLaneBlocked(internal, candidateId, context);
      if (!exitCheck.blocked) {
        return candidateId;
      }
    }
    return null;
  }

  private resolveMutualDeadlockCycle(
    cycle: InternalVehicle[],
    context: TrafficStepContext
  ): void {
    const involvedIds = cycle.map((v) => v.state.id).sort();

    // Sort descending by lane priority, then deterministic ID (lowest priority yields first)
    const ranked = [...cycle].sort((a, b) => {
      const pa = this.compiledLanes.get(a.state.laneId)?.lane.priority ?? 0;
      const pb = this.compiledLanes.get(b.state.laneId)?.lane.priority ?? 0;
      if (pa !== pb) return pa - pb;
      return b.state.id.localeCompare(a.state.id);
    });

    // Tier 1: Reroute any cycle member that has a clear alternate legal exit lane
    for (const member of ranked) {
      const altExit = this.findAlternateClearExitLane(member, context);
      if (altExit) {
        const prevNext = member.plannedNextLaneId;
        member.plannedNextLaneId = altExit;
        member.state.replanCount += 1;
        member.state.stopReason = "deadlock_replan";
        member.replanIndicatorTimerSec = 0.6;
        member.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;
        this.recordDeadlockRecovery(
          member,
          involvedIds,
          "reroute_alternate_exit",
          `Mutual junction deadlock across [${involvedIds.join(", ")}]: rerouted "${member.state.id}" onto clear exit lane "${altExit}"`,
          prevNext,
          altExit,
          context
        );
        for (const v of cycle) {
          v.state.blockedDurationSec = 0;
        }
        return;
      }
    }

    // Tier 2: If any cycle member holds a junction reservation blocking the cycle,
    // yield the lowest-priority reservation holder so the blocked vehicle ahead can clear.
    const reservationHolders = ranked.filter((v) => v.activeJunctionId !== null);
    if (reservationHolders.length > 0) {
      const yielder = reservationHolders[0]!;
      const winner =
        ranked.find((v) => v.state.id !== yielder.state.id) ?? ranked[ranked.length - 1]!;
      this.releaseJunctionReservation(yielder);
      yielder.yieldHoldTimerSec = 2.5;
      yielder.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;
      yielder.state.replanCount += 1;
      yielder.state.stopReason = "deadlock_replan";
      yielder.replanIndicatorTimerSec = 1.0;

      winner.courtesyCreepTimerSec = 4.0;
      winner.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;

      this.recordDeadlockRecovery(
        yielder,
        involvedIds,
        "yield_lower_priority_reservation",
        `Mutual junction deadlock across [${involvedIds.join(", ")}]: reservation holder "${yielder.state.id}" yielded junction so "${winner.state.id}" can clear`,
        yielder.plannedNextLaneId,
        yielder.plannedNextLaneId,
        context
      );

      for (const v of cycle) {
        v.state.blockedDurationSec = 0;
      }
      return;
    }

    // Tier 3: Mutual exit-block cycle with no alternate exit — lower-priority vehicle holds
    // while higher-priority vehicle executes controlled low-speed courtesy creep (zero teleporting).
    const yielder = ranked[0]!;
    const winner = ranked[ranked.length - 1]!;
    yielder.yieldHoldTimerSec = 2.5;
    yielder.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;
    yielder.state.replanCount += 1;
    yielder.state.stopReason = "deadlock_replan";
    yielder.replanIndicatorTimerSec = 1.0;

    winner.courtesyCreepTimerSec = 4.5;
    winner.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;
    winner.state.replanCount += 1;
    winner.replanIndicatorTimerSec = 0.6;

    this.recordDeadlockRecovery(
      winner,
      involvedIds,
      "courtesy_creep",
      `Mutual junction exit deadlock across [${involvedIds.join(", ")}]: "${yielder.state.id}" yielded while higher-priority "${winner.state.id}" executes controlled courtesy creep`,
      winner.plannedNextLaneId,
      winner.plannedNextLaneId,
      context
    );

    for (const v of cycle) {
      v.state.blockedDurationSec = 0;
    }
  }

  private resolvePersistentJunctionGridlock(
    internal: InternalVehicle,
    context: TrafficStepContext
  ): void {
    const involvedIds = [internal.state.id];
    if (internal.blockingVehicleId && !involvedIds.includes(internal.blockingVehicleId)) {
      involvedIds.push(internal.blockingVehicleId);
    }

    // Tier 1: Reroute onto an alternate clear legal exit lane
    const altExit = this.findAlternateClearExitLane(internal, context);
    if (altExit) {
      const prevNext = internal.plannedNextLaneId;
      internal.plannedNextLaneId = altExit;
      internal.state.replanCount += 1;
      internal.state.stopReason = "deadlock_replan";
      internal.replanIndicatorTimerSec = 0.6;
      internal.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;
      this.recordDeadlockRecovery(
        internal,
        involvedIds,
        "reroute_alternate_exit",
        `Persistent ${internal.state.stopReason} (> ${this.deadlockThresholdSec}s) on "${internal.state.laneId}": rerouted onto clear exit lane "${altExit}"`,
        prevNext,
        altExit,
        context
      );
      internal.state.blockedDurationSec = 0;
      return;
    }

    // Tier 2: If blocked on a reservation held by another vehicle that is itself blocked, yield that reservation
    if (internal.state.stopReason === "junction_reserved" && internal.blockingVehicleId) {
      const holder = this.vehicles.get(internal.blockingVehicleId);
      if (holder && holder.activeJunctionId && holder.state.speedMs < 0.25) {
        this.releaseJunctionReservation(holder);
        holder.yieldHoldTimerSec = 2.5;
        holder.deadlockCooldownSec = DEADLOCK_RECOVERY_COOLDOWN_SEC;
        holder.state.replanCount += 1;
        holder.state.stopReason = "deadlock_replan";
        holder.replanIndicatorTimerSec = 0.8;
        this.recordDeadlockRecovery(
          holder,
          involvedIds,
          "yield_lower_priority_reservation",
          `Stalled reservation owner "${holder.state.id}" yielded junction so waiting vehicle "${internal.state.id}" can clear`,
          holder.plannedNextLaneId,
          holder.plannedNextLaneId,
          context
        );
        holder.state.blockedDurationSec = 0;
        internal.state.blockedDurationSec = 0;
      }
    }
  }

  private recordDeadlockRecovery(
    actor: InternalVehicle,
    involvedVehicleIds: string[],
    action: DeadlockRecoveryAction,
    reason: string,
    previousNextLaneId: string | null,
    newNextLaneId: string | null,
    context: TrafficStepContext
  ): void {
    const compiled = this.compiledLanes.get(actor.state.laneId);
    const playerDistanceM = context.playerPosition
      ? distance2D(
          actor.state.position[0],
          actor.state.position[1],
          context.playerPosition[0],
          context.playerPosition[1]
        )
      : null;

    this.deadlockLog.push({
      id: `dlk_${String(this.nextDeadlockId++).padStart(4, "0")}`,
      timeSec: Number(this.simTimeSec.toFixed(3)),
      vehicleId: actor.state.id,
      involvedVehicleIds: [...involvedVehicleIds],
      junctionId: compiled?.lane.junctionId ?? null,
      laneId: actor.state.laneId,
      blockedDurationSec: Number(actor.state.blockedDurationSec.toFixed(3)),
      reason,
      action,
      previousNextLaneId,
      newNextLaneId,
      playerDistanceM: playerDistanceM !== null ? Number(playerDistanceM.toFixed(3)) : null,
      teleported: false,
    });
  }

  private chooseNextLaneId(
    lane: TrafficLane,
    vehicleId: string,
    stepCounter: number
  ): string | null {
    if (lane.nextLaneIds.length === 0) return null;
    if (lane.nextLaneIds.length === 1) return lane.nextLaneIds[0]!;

    let idHash = 0;
    for (let i = 0; i < vehicleId.length; i++) {
      idHash = (idHash * 31 + vehicleId.charCodeAt(i)) | 0;
    }
    const frac = deterministicFraction(this.seed + idHash * 0.013 + stepCounter * 17.3);
    const index = Math.floor(frac * lane.nextLaneIds.length) % lane.nextLaneIds.length;
    return lane.nextLaneIds[index]!;
  }
}
