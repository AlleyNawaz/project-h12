export type OccupancyPhase =
  | "OnFoot"
  | "Entering"
  | "Seated"
  | "Exiting"
  | "Recovering";

export type SeatId = "driver" | "passenger_front" | "pillion";

export type RequestSeatId = SeatId | "shuttle_passenger";

export type PassengerSeatKind = "passenger_front" | "pillion" | "shuttle_passenger";

export type OccupancyRole = "driver" | "passenger";

export type CollisionPolicy =
  | "on_foot_default"
  | "mounted_ignore_own_vehicle"
  | "recovering_suspended";

export const DEFAULT_TRANSITION_TIMEOUT_SEC = 3.0;
export const ENTRY_INTERACTION_COOLDOWN_SEC = 0.25;
export const DEFAULT_MAX_ENTRY_RANGE_M = 6.0;
export const DEFAULT_MAX_ENTRY_SPEED_MS = 5.5;
export const DEFAULT_ACTOR_ID = "player";
export const SAVE_OCCUPANCY_RESTORE_POLICY = "safe_on_foot_near_vehicle_v2" as const;

export type OccupancyRestorePolicy = typeof SAVE_OCCUPANCY_RESTORE_POLICY;

export interface OccupancySnapshot {
  readonly revision: number;
  readonly phase: OccupancyPhase;
  readonly actorId: string;
  readonly vehicleId: string | null;
  readonly seatId: SeatId | null;
  readonly role?: OccupancyRole;
  readonly passengerSeatKind?: PassengerSeatKind;
  readonly passengerSeatIndex?: number;
  readonly transitionGeneration: number;
  readonly collisionPolicy: CollisionPolicy;
  readonly riderReady: boolean;
  readonly transitionElapsedSec: number;
  readonly lastTransitionAtSimSec: number;
  readonly lastRejectionReason: string | null;
}

export interface SeatReservationEntry {
  readonly vehicleId: string;
  readonly seatId: SeatId;
  readonly actorId: string;
  readonly generation: number;
  readonly role?: OccupancyRole;
  readonly passengerSeatKind?: PassengerSeatKind;
  readonly passengerSeatIndex?: number;
}

export interface OccupancyMachineState {
  readonly snapshot: OccupancySnapshot;
  readonly reservations: readonly SeatReservationEntry[];
  readonly lastCompletedAtSimSec: number;
  readonly timeoutSec: number;
  readonly cooldownSec: number;
}

export interface OccupancyMachineOptions {
  readonly timeoutSec?: number;
  readonly cooldownSec?: number;
  readonly initialReservations?: readonly SeatReservationEntry[];
  readonly initialSimTimeSec?: number;
}

export interface RequestEnterEvent {
  readonly type: "REQUEST_ENTER";
  readonly actorId: string;
  readonly vehicleId: string;
  readonly seatId?: RequestSeatId;
  readonly role?: OccupancyRole;
  readonly passengerSeatIndex?: number;
  readonly vehicleExists: boolean;
  readonly vehicleReady: boolean;
  readonly distanceM: number;
  readonly maxRangeM?: number;
  readonly vehicleSpeedMs: number;
  readonly maxEntrySpeedMs?: number;
  readonly simTimeSec: number;
}

export interface BeginEnterParams {
  readonly actorId?: string;
  readonly vehicleId: string;
  readonly seatId?: RequestSeatId;
  readonly role?: OccupancyRole;
  readonly passengerSeatIndex?: number;
  readonly vehicleExists: boolean;
  readonly vehicleReady: boolean;
  readonly distanceM: number;
  readonly maxRangeM?: number;
  readonly vehicleSpeedMs: number;
  readonly maxEntrySpeedMs?: number;
  readonly simTimeSec: number;
}

export interface BeginPassengerEnterParams {
  readonly actorId?: string;
  readonly vehicleId: string;
  readonly seatId?: PassengerSeatKind;
  readonly passengerSeatIndex?: number;
  readonly vehicleExists: boolean;
  readonly vehicleReady: boolean;
  readonly distanceM: number;
  readonly maxRangeM?: number;
  readonly vehicleSpeedMs: number;
  readonly maxEntrySpeedMs?: number;
  readonly simTimeSec: number;
}

export interface CompleteEnterEvent {
  readonly type: "COMPLETE_ENTER";
  readonly transitionGeneration: number;
  readonly modelReady: boolean;
  readonly seatSocketReady: boolean;
  readonly colliderPolicyApplied: boolean;
  readonly simTimeSec: number;
}

export interface FailEnterEvent {
  readonly type: "FAIL_ENTER";
  readonly transitionGeneration: number;
  readonly reason: string;
  readonly simTimeSec: number;
}

export interface RequestExitEvent {
  readonly type: "REQUEST_EXIT";
  readonly simTimeSec: number;
  readonly candidateClear: boolean;
  readonly reasonIfBlocked?: string;
}

export interface CompleteExitEvent {
  readonly type: "COMPLETE_EXIT";
  readonly transitionGeneration: number;
  readonly playerColliderRestored: boolean;
  readonly simTimeSec: number;
}

export interface RejectExitEvent {
  readonly type: "REJECT_EXIT";
  readonly transitionGeneration: number;
  readonly reason: string;
  readonly simTimeSec: number;
}

export interface RequestRecoverEvent {
  readonly type: "REQUEST_RECOVER";
  readonly reason: string;
  readonly simTimeSec: number;
}

export interface VehicleDespawnedEvent {
  readonly type: "VEHICLE_DESPAWNED";
  readonly vehicleId: string;
  readonly simTimeSec: number;
}

export interface CompleteRecoverEvent {
  readonly type: "COMPLETE_RECOVER";
  readonly transitionGeneration: number;
  readonly playerColliderRestored: boolean;
  readonly simTimeSec: number;
}

export interface TickOccupancyEvent {
  readonly type: "TICK";
  readonly dtSec: number;
  readonly simTimeSec: number;
}

export type OccupancyEvent =
  | RequestEnterEvent
  | CompleteEnterEvent
  | FailEnterEvent
  | RequestExitEvent
  | CompleteExitEvent
  | RejectExitEvent
  | RequestRecoverEvent
  | VehicleDespawnedEvent
  | CompleteRecoverEvent
  | TickOccupancyEvent;

export interface OccupancyReduceResult {
  readonly accepted: boolean;
  readonly reason: string | null;
  readonly state: OccupancyMachineState;
  readonly previous: OccupancySnapshot;
  readonly next: OccupancySnapshot;
}

export type OccupancyListener = (
  snapshot: OccupancySnapshot,
  previous: OccupancySnapshot,
  event: OccupancyEvent
) => void;

const FLOAT_EPSILON = 1e-9;

function normalizeReason(reason: string | undefined, fallback: string): string {
  if (typeof reason !== "string") {
    return fallback;
  }
  const trimmed = reason.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function isTransitionalPhase(phase: OccupancyPhase): boolean {
  return phase === "Entering" || phase === "Exiting" || phase === "Recovering";
}

function isVehicleBoundPhase(phase: OccupancyPhase): boolean {
  return phase === "Entering" || phase === "Seated" || phase === "Exiting";
}

function canonicalizeSeatId(seatId: RequestSeatId): SeatId {
  return seatId === "shuttle_passenger" ? "passenger_front" : seatId;
}

function isPassengerRequestSeat(seatId: RequestSeatId): seatId is PassengerSeatKind {
  return seatId === "passenger_front" || seatId === "pillion" || seatId === "shuttle_passenger";
}

function attachOptionalOccupancyMeta(
  base: OccupancySnapshot,
  source: Pick<OccupancySnapshot, "role" | "passengerSeatKind" | "passengerSeatIndex">
): OccupancySnapshot {
  return {
    ...base,
    ...(source.role !== undefined ? { role: source.role } : {}),
    ...(source.passengerSeatKind !== undefined
      ? { passengerSeatKind: source.passengerSeatKind }
      : {}),
    ...(source.passengerSeatIndex !== undefined
      ? { passengerSeatIndex: source.passengerSeatIndex }
      : {}),
  };
}

function releaseActorReservations(
  reservations: readonly SeatReservationEntry[],
  actorId: string
): readonly SeatReservationEntry[] {
  return reservations.filter((entry) => entry.actorId !== actorId);
}

function findSeatReservation(
  reservations: readonly SeatReservationEntry[],
  vehicleId: string,
  seatId: RequestSeatId,
  passengerSeatIndex?: number
): SeatReservationEntry | undefined {
  const canonicalSeat = canonicalizeSeatId(seatId);
  return reservations.find((entry) => {
    if (entry.vehicleId !== vehicleId || entry.seatId !== canonicalSeat) {
      return false;
    }
    if (passengerSeatIndex === undefined) {
      return true;
    }
    return (
      entry.passengerSeatIndex === undefined ||
      entry.passengerSeatIndex === passengerSeatIndex
    );
  });
}

function rejectWithReason(
  state: OccupancyMachineState,
  reason: string,
  recordOnSnapshot = true
): OccupancyReduceResult {
  const previous = state.snapshot;
  if (!recordOnSnapshot || previous.lastRejectionReason === reason) {
    return {
      accepted: false,
      reason,
      state,
      previous,
      next: previous,
    };
  }

  const nextSnapshot: OccupancySnapshot = {
    ...previous,
    lastRejectionReason: reason,
  };
  const nextState: OccupancyMachineState = {
    ...state,
    snapshot: nextSnapshot,
  };
  return {
    accepted: false,
    reason,
    state: nextState,
    previous,
    next: nextSnapshot,
  };
}

function acceptTransition(
  state: OccupancyMachineState,
  nextSnapshot: OccupancySnapshot,
  reservations: readonly SeatReservationEntry[] = state.reservations,
  lastCompletedAtSimSec: number = state.lastCompletedAtSimSec
): OccupancyReduceResult {
  const nextState: OccupancyMachineState = {
    ...state,
    snapshot: nextSnapshot,
    reservations,
    lastCompletedAtSimSec,
  };
  return {
    accepted: true,
    reason: null,
    state: nextState,
    previous: state.snapshot,
    next: nextSnapshot,
  };
}

function assertNever(value: never): never {
  throw new Error(`Unhandled occupancy event: ${JSON.stringify(value)}`);
}

/**
 * Resolves the actor's active vehicle occupancy role ("driver" | "passenger"),
 * or null when on foot or recovering.
 */
export function getOccupancyRole(snapshot: OccupancySnapshot): OccupancyRole | null {
  if (
    snapshot.phase === "OnFoot" ||
    snapshot.phase === "Recovering" ||
    snapshot.seatId === null
  ) {
    return null;
  }
  if (snapshot.role !== undefined) {
    return snapshot.role;
  }
  return snapshot.seatId === "driver" ? "driver" : "passenger";
}

/**
 * Returns true when the actor is currently entering, seated in, or exiting a passenger seat.
 */
export function isPassengerOccupancy(snapshot: OccupancySnapshot): boolean {
  return getOccupancyRole(snapshot) === "passenger";
}

/**
 * Returns true when the actor is currently entering, seated in, or exiting a driver seat.
 */
export function isDriverOccupancy(snapshot: OccupancySnapshot): boolean {
  return getOccupancyRole(snapshot) === "driver";
}

/**
 * Returns true when the actor is currently bound to a campus shuttle passenger seat.
 */
export function isShuttlePassengerOccupancy(snapshot: OccupancySnapshot): boolean {
  return (
    isPassengerOccupancy(snapshot) &&
    snapshot.passengerSeatKind === "shuttle_passenger"
  );
}

/**
 * Returns true when the requested (vehicleId, seatId[, passengerSeatIndex]) tuple is currently reserved.
 */
export function isSeatReservedInState(
  state: OccupancyMachineState,
  vehicleId: string,
  seatId: RequestSeatId = "driver",
  passengerSeatIndex?: number
): boolean {
  return (
    findSeatReservation(state.reservations, vehicleId, seatId, passengerSeatIndex) !==
    undefined
  );
}

/**
 * Creates a clean initial occupancy machine state in the "OnFoot" phase.
 * Starts with revision = 1 and transitionGeneration = 0.
 */
export function createOccupancyState(
  actorId: string = DEFAULT_ACTOR_ID,
  options: OccupancyMachineOptions = {}
): OccupancyMachineState {
  const resolvedActorId =
    typeof actorId === "string" && actorId.trim().length > 0
      ? actorId.trim()
      : DEFAULT_ACTOR_ID;
  const timeoutSec =
    options.timeoutSec !== undefined &&
    Number.isFinite(options.timeoutSec) &&
    options.timeoutSec > 0
      ? options.timeoutSec
      : DEFAULT_TRANSITION_TIMEOUT_SEC;
  const cooldownSec =
    options.cooldownSec !== undefined &&
    Number.isFinite(options.cooldownSec) &&
    options.cooldownSec >= 0
      ? options.cooldownSec
      : ENTRY_INTERACTION_COOLDOWN_SEC;
  const initialSimTimeSec =
    options.initialSimTimeSec !== undefined && Number.isFinite(options.initialSimTimeSec)
      ? options.initialSimTimeSec
      : 0;
  const reservations: SeatReservationEntry[] = options.initialReservations
    ? options.initialReservations.map((entry) => ({
        vehicleId: entry.vehicleId,
        seatId: entry.seatId,
        actorId: entry.actorId,
        generation: entry.generation,
        ...(entry.role !== undefined ? { role: entry.role } : {}),
        ...(entry.passengerSeatKind !== undefined
          ? { passengerSeatKind: entry.passengerSeatKind }
          : {}),
        ...(entry.passengerSeatIndex !== undefined
          ? { passengerSeatIndex: entry.passengerSeatIndex }
          : {}),
      }))
    : [];

  return {
    snapshot: {
      revision: 1,
      phase: "OnFoot",
      actorId: resolvedActorId,
      vehicleId: null,
      seatId: null,
      transitionGeneration: 0,
      collisionPolicy: "on_foot_default",
      riderReady: false,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: initialSimTimeSec,
      lastRejectionReason: null,
    },
    reservations,
    lastCompletedAtSimSec: Number.NEGATIVE_INFINITY,
    timeoutSec,
    cooldownSec,
  };
}

function handleRequestEnter(
  state: OccupancyMachineState,
  event: RequestEnterEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }

  if (snapshot.phase !== "OnFoot") {
    switch (snapshot.phase) {
      case "Entering":
        return rejectWithReason(state, "already_entering");
      case "Seated":
        return rejectWithReason(state, "already_seated");
      case "Exiting":
        return rejectWithReason(state, "exit_in_progress");
      case "Recovering":
        return rejectWithReason(state, "recovery_in_progress");
    }
  }

  if (event.actorId !== snapshot.actorId) {
    return rejectWithReason(state, "actor_mismatch");
  }

  if (event.vehicleId.trim().length === 0) {
    return rejectWithReason(state, "invalid_vehicle_id");
  }

  if (
    state.cooldownSec > 0 &&
    Number.isFinite(state.lastCompletedAtSimSec) &&
    event.simTimeSec - state.lastCompletedAtSimSec + FLOAT_EPSILON < state.cooldownSec
  ) {
    return rejectWithReason(state, "entry_cooldown_active");
  }

  if (!event.vehicleExists) {
    return rejectWithReason(state, "vehicle_not_found");
  }

  if (!event.vehicleReady) {
    return rejectWithReason(state, "vehicle_not_ready");
  }

  const maxRangeM = event.maxRangeM ?? DEFAULT_MAX_ENTRY_RANGE_M;
  if (
    !Number.isFinite(event.distanceM) ||
    event.distanceM < 0 ||
    !Number.isFinite(maxRangeM) ||
    maxRangeM <= 0
  ) {
    return rejectWithReason(state, "invalid_entry_distance");
  }
  if (event.distanceM > maxRangeM) {
    return rejectWithReason(state, "vehicle_out_of_range");
  }

  const maxEntrySpeedMs = event.maxEntrySpeedMs ?? DEFAULT_MAX_ENTRY_SPEED_MS;
  if (
    !Number.isFinite(event.vehicleSpeedMs) ||
    !Number.isFinite(maxEntrySpeedMs) ||
    maxEntrySpeedMs < 0
  ) {
    return rejectWithReason(state, "invalid_vehicle_speed");
  }
  if (Math.abs(event.vehicleSpeedMs) > maxEntrySpeedMs) {
    return rejectWithReason(state, "vehicle_too_fast");
  }

  const requestedSeatId: RequestSeatId = event.seatId ?? "driver";
  const seatIsPassenger = isPassengerRequestSeat(requestedSeatId);

  if (event.role === "driver" && seatIsPassenger) {
    return rejectWithReason(state, "invalid_seat_role");
  }
  if (event.role === "passenger" && requestedSeatId === "driver") {
    return rejectWithReason(state, "invalid_seat_role");
  }

  const passengerSeatIndex = event.passengerSeatIndex;
  if (passengerSeatIndex !== undefined) {
    if (!Number.isInteger(passengerSeatIndex) || passengerSeatIndex < 0) {
      return rejectWithReason(state, "invalid_passenger_seat_index");
    }
    if (!seatIsPassenger && event.role !== "passenger") {
      return rejectWithReason(state, "invalid_seat_role");
    }
  }

  const canonicalSeatId: SeatId = canonicalizeSeatId(requestedSeatId);
  const existingReservation = findSeatReservation(
    state.reservations,
    event.vehicleId,
    requestedSeatId,
    passengerSeatIndex
  );
  if (existingReservation !== undefined) {
    return rejectWithReason(state, "seat_already_reserved");
  }

  const resolvedRole: OccupancyRole | undefined =
    event.role ?? (seatIsPassenger ? "passenger" : undefined);
  const passengerSeatKind: PassengerSeatKind | undefined = seatIsPassenger
    ? requestedSeatId
    : undefined;

  const nextGeneration = snapshot.transitionGeneration + 1;
  const reservation: SeatReservationEntry = {
    vehicleId: event.vehicleId,
    seatId: canonicalSeatId,
    actorId: snapshot.actorId,
    generation: nextGeneration,
    ...(resolvedRole !== undefined ? { role: resolvedRole } : {}),
    ...(passengerSeatKind !== undefined ? { passengerSeatKind } : {}),
    ...(passengerSeatIndex !== undefined ? { passengerSeatIndex } : {}),
  };
  const nextReservations = [
    ...releaseActorReservations(state.reservations, snapshot.actorId),
    reservation,
  ];

  const nextSnapshot: OccupancySnapshot = attachOptionalOccupancyMeta(
    {
      revision: snapshot.revision + 1,
      phase: "Entering",
      actorId: snapshot.actorId,
      vehicleId: event.vehicleId,
      seatId: canonicalSeatId,
      transitionGeneration: nextGeneration,
      collisionPolicy: "mounted_ignore_own_vehicle",
      riderReady: false,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: event.simTimeSec,
      lastRejectionReason: null,
    },
    {
      role: resolvedRole,
      passengerSeatKind,
      passengerSeatIndex,
    }
  );

  return acceptTransition(state, nextSnapshot, nextReservations);
}

function handleCompleteEnter(
  state: OccupancyMachineState,
  event: CompleteEnterEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase !== "Entering") {
    return rejectWithReason(state, "not_entering");
  }
  if (event.transitionGeneration !== snapshot.transitionGeneration) {
    return rejectWithReason(state, "stale_transition_generation");
  }
  if (!event.modelReady) {
    return rejectWithReason(state, "vehicle_model_not_ready");
  }
  if (!event.seatSocketReady) {
    return rejectWithReason(state, "seat_socket_not_ready");
  }
  if (!event.colliderPolicyApplied) {
    return rejectWithReason(state, "collider_policy_not_applied");
  }
  if (snapshot.vehicleId === null || snapshot.seatId === null) {
    return rejectWithReason(state, "missing_vehicle_binding");
  }

  const reservation = findSeatReservation(
    state.reservations,
    snapshot.vehicleId,
    snapshot.seatId,
    snapshot.passengerSeatIndex
  );
  if (reservation === undefined || reservation.actorId !== snapshot.actorId) {
    return rejectWithReason(state, "missing_seat_reservation");
  }

  const nextSnapshot: OccupancySnapshot = attachOptionalOccupancyMeta(
    {
      revision: snapshot.revision + 1,
      phase: "Seated",
      actorId: snapshot.actorId,
      vehicleId: snapshot.vehicleId,
      seatId: snapshot.seatId,
      transitionGeneration: snapshot.transitionGeneration,
      collisionPolicy: "mounted_ignore_own_vehicle",
      riderReady: true,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: event.simTimeSec,
      lastRejectionReason: null,
    },
    snapshot
  );

  return acceptTransition(state, nextSnapshot);
}

function handleFailEnter(
  state: OccupancyMachineState,
  event: FailEnterEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase !== "Entering") {
    return rejectWithReason(state, "not_entering");
  }
  if (event.transitionGeneration !== snapshot.transitionGeneration) {
    return rejectWithReason(state, "stale_transition_generation");
  }

  const failureReason = normalizeReason(event.reason, "enter_failed");
  const nextReservations = releaseActorReservations(state.reservations, snapshot.actorId);
  const nextSnapshot: OccupancySnapshot = {
    revision: snapshot.revision + 1,
    phase: "OnFoot",
    actorId: snapshot.actorId,
    vehicleId: null,
    seatId: null,
    transitionGeneration: snapshot.transitionGeneration + 1,
    collisionPolicy: "on_foot_default",
    riderReady: false,
    transitionElapsedSec: 0,
    lastTransitionAtSimSec: event.simTimeSec,
    lastRejectionReason: failureReason,
  };

  return acceptTransition(state, nextSnapshot, nextReservations);
}

function handleRequestExit(
  state: OccupancyMachineState,
  event: RequestExitEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase !== "Seated") {
    return rejectWithReason(state, "not_seated");
  }
  if (!event.candidateClear) {
    return rejectWithReason(
      state,
      normalizeReason(event.reasonIfBlocked, "exit_obstructed")
    );
  }
  if (snapshot.vehicleId === null || snapshot.seatId === null) {
    return rejectWithReason(state, "missing_vehicle_binding");
  }

  const nextSnapshot: OccupancySnapshot = attachOptionalOccupancyMeta(
    {
      revision: snapshot.revision + 1,
      phase: "Exiting",
      actorId: snapshot.actorId,
      vehicleId: snapshot.vehicleId,
      seatId: snapshot.seatId,
      transitionGeneration: snapshot.transitionGeneration + 1,
      collisionPolicy: "mounted_ignore_own_vehicle",
      riderReady: false,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: event.simTimeSec,
      lastRejectionReason: null,
    },
    snapshot
  );

  return acceptTransition(state, nextSnapshot);
}

function handleCompleteExit(
  state: OccupancyMachineState,
  event: CompleteExitEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase !== "Exiting") {
    return rejectWithReason(state, "not_exiting");
  }
  if (event.transitionGeneration !== snapshot.transitionGeneration) {
    return rejectWithReason(state, "stale_transition_generation");
  }
  if (!event.playerColliderRestored) {
    return rejectWithReason(state, "player_collider_not_restored");
  }

  const nextReservations = releaseActorReservations(state.reservations, snapshot.actorId);
  const nextSnapshot: OccupancySnapshot = {
    revision: snapshot.revision + 1,
    phase: "OnFoot",
    actorId: snapshot.actorId,
    vehicleId: null,
    seatId: null,
    transitionGeneration: snapshot.transitionGeneration,
    collisionPolicy: "on_foot_default",
    riderReady: false,
    transitionElapsedSec: 0,
    lastTransitionAtSimSec: event.simTimeSec,
    lastRejectionReason: null,
  };

  return acceptTransition(state, nextSnapshot, nextReservations, event.simTimeSec);
}

function handleRejectExit(
  state: OccupancyMachineState,
  event: RejectExitEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase !== "Exiting") {
    return rejectWithReason(state, "not_exiting");
  }
  if (event.transitionGeneration !== snapshot.transitionGeneration) {
    return rejectWithReason(state, "stale_transition_generation");
  }
  if (snapshot.vehicleId === null || snapshot.seatId === null) {
    return rejectWithReason(state, "missing_vehicle_binding");
  }

  const rejectionReason = normalizeReason(event.reason, "exit_rejected");
  const nextSnapshot: OccupancySnapshot = attachOptionalOccupancyMeta(
    {
      revision: snapshot.revision + 1,
      phase: "Seated",
      actorId: snapshot.actorId,
      vehicleId: snapshot.vehicleId,
      seatId: snapshot.seatId,
      transitionGeneration: snapshot.transitionGeneration + 1,
      collisionPolicy: "mounted_ignore_own_vehicle",
      riderReady: true,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: event.simTimeSec,
      lastRejectionReason: rejectionReason,
    },
    snapshot
  );

  return acceptTransition(state, nextSnapshot);
}

function handleRequestRecover(
  state: OccupancyMachineState,
  event: RequestRecoverEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase === "Recovering") {
    return rejectWithReason(state, "already_recovering");
  }

  const recoverReason = normalizeReason(event.reason, "recovery_requested");
  const nextReservations = releaseActorReservations(state.reservations, snapshot.actorId);
  const nextSnapshot: OccupancySnapshot = {
    revision: snapshot.revision + 1,
    phase: "Recovering",
    actorId: snapshot.actorId,
    vehicleId: null,
    seatId: null,
    transitionGeneration: snapshot.transitionGeneration + 1,
    collisionPolicy: "recovering_suspended",
    riderReady: false,
    transitionElapsedSec: 0,
    lastTransitionAtSimSec: event.simTimeSec,
    lastRejectionReason: recoverReason,
  };

  return acceptTransition(state, nextSnapshot, nextReservations);
}

function handleVehicleDespawned(
  state: OccupancyMachineState,
  event: VehicleDespawnedEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (event.vehicleId.trim().length === 0) {
    return rejectWithReason(state, "invalid_vehicle_id");
  }

  if (
    !isVehicleBoundPhase(snapshot.phase) ||
    snapshot.vehicleId !== event.vehicleId
  ) {
    return rejectWithReason(state, "vehicle_not_bound", false);
  }

  const nextReservations = state.reservations.filter(
    (entry) =>
      entry.actorId !== snapshot.actorId && entry.vehicleId !== event.vehicleId
  );
  const nextSnapshot: OccupancySnapshot = {
    revision: snapshot.revision + 1,
    phase: "Recovering",
    actorId: snapshot.actorId,
    vehicleId: null,
    seatId: null,
    transitionGeneration: snapshot.transitionGeneration + 1,
    collisionPolicy: "recovering_suspended",
    riderReady: false,
    transitionElapsedSec: 0,
    lastTransitionAtSimSec: event.simTimeSec,
    lastRejectionReason: "vehicle_despawned",
  };

  return acceptTransition(state, nextSnapshot, nextReservations);
}

function handleCompleteRecover(
  state: OccupancyMachineState,
  event: CompleteRecoverEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time");
  }
  if (snapshot.phase !== "Recovering") {
    return rejectWithReason(state, "not_recovering");
  }
  if (event.transitionGeneration !== snapshot.transitionGeneration) {
    return rejectWithReason(state, "stale_transition_generation");
  }
  if (!event.playerColliderRestored) {
    return rejectWithReason(state, "player_collider_not_restored");
  }

  const nextReservations = releaseActorReservations(state.reservations, snapshot.actorId);
  const nextSnapshot: OccupancySnapshot = {
    revision: snapshot.revision + 1,
    phase: "OnFoot",
    actorId: snapshot.actorId,
    vehicleId: null,
    seatId: null,
    transitionGeneration: snapshot.transitionGeneration,
    collisionPolicy: "on_foot_default",
    riderReady: false,
    transitionElapsedSec: 0,
    lastTransitionAtSimSec: event.simTimeSec,
    lastRejectionReason: null,
  };

  return acceptTransition(state, nextSnapshot, nextReservations);
}

function handleTick(
  state: OccupancyMachineState,
  event: TickOccupancyEvent
): OccupancyReduceResult {
  const { snapshot } = state;

  if (!Number.isFinite(event.dtSec) || event.dtSec < 0) {
    return rejectWithReason(state, "invalid_dt", false);
  }
  if (!Number.isFinite(event.simTimeSec)) {
    return rejectWithReason(state, "invalid_sim_time", false);
  }

  if (!isTransitionalPhase(snapshot.phase)) {
    return {
      accepted: true,
      reason: null,
      state,
      previous: snapshot,
      next: snapshot,
    };
  }

  const nextElapsed = snapshot.transitionElapsedSec + event.dtSec;
  if (nextElapsed + FLOAT_EPSILON >= state.timeoutSec) {
    const nextReservations = releaseActorReservations(
      state.reservations,
      snapshot.actorId
    );
    const nextSnapshot: OccupancySnapshot = {
      revision: snapshot.revision + 1,
      phase: "OnFoot",
      actorId: snapshot.actorId,
      vehicleId: null,
      seatId: null,
      transitionGeneration: snapshot.transitionGeneration + 1,
      collisionPolicy: "on_foot_default",
      riderReady: false,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: event.simTimeSec,
      lastRejectionReason: "transition_timeout",
    };

    return acceptTransition(state, nextSnapshot, nextReservations);
  }

  if (event.dtSec === 0) {
    return {
      accepted: true,
      reason: null,
      state,
      previous: snapshot,
      next: snapshot,
    };
  }

  const nextSnapshot: OccupancySnapshot = {
    ...snapshot,
    transitionElapsedSec: nextElapsed,
  };

  return acceptTransition(state, nextSnapshot);
}

/**
 * Pure deterministic reducer for authoritative vehicle occupancy transitions.
 * Never mutates input state or reservations; enforces single-seat exclusivity,
 * generation-guarded async completions, collision policy integrity, and timeout rollback.
 */
export function reduceOccupancy(
  state: OccupancyMachineState,
  event: OccupancyEvent
): OccupancyReduceResult {
  switch (event.type) {
    case "REQUEST_ENTER":
      return handleRequestEnter(state, event);
    case "COMPLETE_ENTER":
      return handleCompleteEnter(state, event);
    case "FAIL_ENTER":
      return handleFailEnter(state, event);
    case "REQUEST_EXIT":
      return handleRequestExit(state, event);
    case "COMPLETE_EXIT":
      return handleCompleteExit(state, event);
    case "REJECT_EXIT":
      return handleRejectExit(state, event);
    case "REQUEST_RECOVER":
      return handleRequestRecover(state, event);
    case "VEHICLE_DESPAWNED":
      return handleVehicleDespawned(state, event);
    case "COMPLETE_RECOVER":
      return handleCompleteRecover(state, event);
    case "TICK":
      return handleTick(state, event);
    default:
      return assertNever(event);
  }
}

/**
 * Stateful controller wrapping reduceOccupancy with defensive snapshots
 * and revision-change subscriber notifications.
 */
export class OccupancyController {
  private state: OccupancyMachineState;
  private listeners: OccupancyListener[] = [];

  constructor(actorId: string = DEFAULT_ACTOR_ID, options: OccupancyMachineOptions = {}) {
    this.state = createOccupancyState(actorId, options);
  }

  public getSnapshot(): OccupancySnapshot {
    return { ...this.state.snapshot };
  }

  public getState(): OccupancyMachineState {
    return {
      ...this.state,
      snapshot: { ...this.state.snapshot },
      reservations: this.getReservations(),
    };
  }

  public dispatch(event: OccupancyEvent): OccupancyReduceResult {
    const result = reduceOccupancy(this.state, event);
    this.state = result.state;
    if (result.accepted && result.next.revision !== result.previous.revision) {
      const nextCopy: OccupancySnapshot = { ...result.next };
      const prevCopy: OccupancySnapshot = { ...result.previous };
      for (const listener of [...this.listeners]) {
        listener(nextCopy, prevCopy, event);
      }
    }
    return result;
  }

  public tick(dtSec: number, simTimeSec: number): OccupancyReduceResult {
    return this.dispatch({
      type: "TICK",
      dtSec,
      simTimeSec,
    });
  }

  public beginEnter(params: BeginEnterParams): OccupancyReduceResult {
    return this.dispatch({
      type: "REQUEST_ENTER",
      actorId: params.actorId ?? this.state.snapshot.actorId,
      vehicleId: params.vehicleId,
      seatId: params.seatId,
      role: params.role,
      passengerSeatIndex: params.passengerSeatIndex,
      vehicleExists: params.vehicleExists,
      vehicleReady: params.vehicleReady,
      distanceM: params.distanceM,
      maxRangeM: params.maxRangeM,
      vehicleSpeedMs: params.vehicleSpeedMs,
      maxEntrySpeedMs: params.maxEntrySpeedMs,
      simTimeSec: params.simTimeSec,
    });
  }

  public beginPassengerEnter(params: BeginPassengerEnterParams): OccupancyReduceResult {
    return this.beginEnter({
      actorId: params.actorId,
      vehicleId: params.vehicleId,
      seatId: params.seatId ?? "shuttle_passenger",
      role: "passenger",
      passengerSeatIndex: params.passengerSeatIndex,
      vehicleExists: params.vehicleExists,
      vehicleReady: params.vehicleReady,
      distanceM: params.distanceM,
      maxRangeM: params.maxRangeM,
      vehicleSpeedMs: params.vehicleSpeedMs,
      maxEntrySpeedMs: params.maxEntrySpeedMs,
      simTimeSec: params.simTimeSec,
    });
  }

  public getRole(): OccupancyRole | null {
    return getOccupancyRole(this.state.snapshot);
  }

  public isPassenger(): boolean {
    return isPassengerOccupancy(this.state.snapshot);
  }

  public isDriver(): boolean {
    return isDriverOccupancy(this.state.snapshot);
  }

  public isShuttlePassenger(): boolean {
    return isShuttlePassengerOccupancy(this.state.snapshot);
  }

  public isSeatReserved(
    vehicleId: string,
    seatId: RequestSeatId = "driver",
    passengerSeatIndex?: number
  ): boolean {
    return isSeatReservedInState(this.state, vehicleId, seatId, passengerSeatIndex);
  }

  public getReservations(): readonly SeatReservationEntry[] {
    return this.state.reservations.map((entry) => ({ ...entry }));
  }

  public subscribe(listener: OccupancyListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((existing) => existing !== listener);
    };
  }
}
