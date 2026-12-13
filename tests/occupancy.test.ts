import { describe, expect, it } from "vitest";
import {
  createOccupancyState,
  DEFAULT_MAX_ENTRY_RANGE_M,
  DEFAULT_MAX_ENTRY_SPEED_MS,
  DEFAULT_TRANSITION_TIMEOUT_SEC,
  ENTRY_INTERACTION_COOLDOWN_SEC,
  isSeatReservedInState,
  OccupancyController,
  reduceOccupancy,
  SAVE_OCCUPANCY_RESTORE_POLICY,
  type OccupancyEvent,
  type OccupancyMachineState,
  type OccupancyPhase,
  type OccupancyRestorePolicy,
  type OccupancySnapshot,
  type RequestEnterEvent,
  type SeatId,
} from "../packages/gameplay/src/occupancy/OccupancyStateMachine";

function makeEnterEvent(
  overrides: Partial<RequestEnterEvent> = {}
): RequestEnterEvent {
  return {
    type: "REQUEST_ENTER",
    actorId: "player",
    vehicleId: "h12-sedan",
    seatId: "driver",
    vehicleExists: true,
    vehicleReady: true,
    distanceM: 2.0,
    vehicleSpeedMs: 0.4,
    simTimeSec: 1.0,
    ...overrides,
  };
}

function buildStateInPhase(
  phase: OccupancyPhase,
  vehicleId = "h12-sedan",
  seatId: SeatId = "driver"
): OccupancyMachineState {
  let state = createOccupancyState("player");
  if (phase === "OnFoot") {
    return state;
  }
  if (phase === "Recovering") {
    const res = reduceOccupancy(state, {
      type: "REQUEST_RECOVER",
      reason: "test_recover",
      simTimeSec: 1.0,
    });
    expect(res.accepted).toBe(true);
    return res.state;
  }

  const enterRes = reduceOccupancy(
    state,
    makeEnterEvent({ vehicleId, seatId, simTimeSec: 1.0 })
  );
  expect(enterRes.accepted).toBe(true);
  state = enterRes.state;
  if (phase === "Entering") {
    return state;
  }

  const completeEnterRes = reduceOccupancy(state, {
    type: "COMPLETE_ENTER",
    transitionGeneration: state.snapshot.transitionGeneration,
    modelReady: true,
    seatSocketReady: true,
    colliderPolicyApplied: true,
    simTimeSec: 1.2,
  });
  expect(completeEnterRes.accepted).toBe(true);
  state = completeEnterRes.state;
  if (phase === "Seated") {
    return state;
  }

  const exitRes = reduceOccupancy(state, {
    type: "REQUEST_EXIT",
    candidateClear: true,
    simTimeSec: 2.0,
  });
  expect(exitRes.accepted).toBe(true);
  return exitRes.state;
}

describe("OccupancyStateMachine — legal transitions & invariants (ST-01, ST-02, ST-13)", () => {
  it("initializes cleanly in OnFoot with revision=1 and exposes save restore policy constant", () => {
    const policy: OccupancyRestorePolicy = SAVE_OCCUPANCY_RESTORE_POLICY;
    expect(policy).toBe("safe_on_foot_near_vehicle_v2");
    expect(DEFAULT_TRANSITION_TIMEOUT_SEC).toBe(3.0);
    expect(ENTRY_INTERACTION_COOLDOWN_SEC).toBe(0.25);

    const state = createOccupancyState("player");
    expect(state.snapshot).toEqual({
      revision: 1,
      phase: "OnFoot",
      actorId: "player",
      vehicleId: null,
      seatId: null,
      transitionGeneration: 0,
      collisionPolicy: "on_foot_default",
      riderReady: false,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: 0,
      lastRejectionReason: null,
    });
    expect(state.reservations).toEqual([]);
    expect(state.timeoutSec).toBe(DEFAULT_TRANSITION_TIMEOUT_SEC);
    expect(state.cooldownSec).toBe(ENTRY_INTERACTION_COOLDOWN_SEC);
  });

  it("executes full OnFoot -> Entering -> Seated -> Exiting -> OnFoot cycle with monotonic revision and transitionGeneration", () => {
    let state = createOccupancyState("player");

    // OnFoot -> Entering (at simTimeSec = 0 must NOT be blocked by initial cooldown)
    const r1 = reduceOccupancy(state, makeEnterEvent({ simTimeSec: 0 }));
    expect(r1.accepted).toBe(true);
    expect(r1.reason).toBeNull();
    expect(r1.previous.phase).toBe("OnFoot");
    expect(r1.next).toEqual({
      revision: 2,
      phase: "Entering",
      actorId: "player",
      vehicleId: "h12-sedan",
      seatId: "driver",
      transitionGeneration: 1,
      collisionPolicy: "mounted_ignore_own_vehicle",
      riderReady: false,
      transitionElapsedSec: 0,
      lastTransitionAtSimSec: 0,
      lastRejectionReason: null,
    });
    expect(r1.state.reservations).toEqual([
      {
        vehicleId: "h12-sedan",
        seatId: "driver",
        actorId: "player",
        generation: 1,
      },
    ]);
    expect(isSeatReservedInState(r1.state, "h12-sedan", "driver")).toBe(true);
    state = r1.state;

    // Entering -> Seated
    const r2 = reduceOccupancy(state, {
      type: "COMPLETE_ENTER",
      transitionGeneration: 1,
      modelReady: true,
      seatSocketReady: true,
      colliderPolicyApplied: true,
      simTimeSec: 0.4,
    });
    expect(r2.accepted).toBe(true);
    expect(r2.reason).toBeNull();
    expect(r2.next.revision).toBe(3);
    expect(r2.next.phase).toBe("Seated");
    expect(r2.next.transitionGeneration).toBe(1);
    expect(r2.next.collisionPolicy).toBe("mounted_ignore_own_vehicle");
    expect(r2.next.riderReady).toBe(true);
    expect(r2.next.vehicleId).toBe("h12-sedan");
    expect(r2.next.seatId).toBe("driver");
    expect(r2.state.reservations).toHaveLength(1);
    state = r2.state;

    // Seated -> Exiting
    const r3 = reduceOccupancy(state, {
      type: "REQUEST_EXIT",
      simTimeSec: 4.0,
      candidateClear: true,
    });
    expect(r3.accepted).toBe(true);
    expect(r3.reason).toBeNull();
    expect(r3.next.revision).toBe(4);
    expect(r3.next.phase).toBe("Exiting");
    expect(r3.next.transitionGeneration).toBe(2);
    expect(r3.next.vehicleId).toBe("h12-sedan");
    expect(r3.next.seatId).toBe("driver");
    expect(r3.next.collisionPolicy).toBe("mounted_ignore_own_vehicle");
    expect(r3.next.riderReady).toBe(false);
    expect(r3.state.reservations).toHaveLength(1);
    state = r3.state;

    // Exiting -> OnFoot
    const r4 = reduceOccupancy(state, {
      type: "COMPLETE_EXIT",
      transitionGeneration: 2,
      playerColliderRestored: true,
      simTimeSec: 4.3,
    });
    expect(r4.accepted).toBe(true);
    expect(r4.reason).toBeNull();
    expect(r4.next.revision).toBe(5);
    expect(r4.next.phase).toBe("OnFoot");
    expect(r4.next.transitionGeneration).toBe(2);
    expect(r4.next.vehicleId).toBeNull();
    expect(r4.next.seatId).toBeNull();
    expect(r4.next.collisionPolicy).toBe("on_foot_default");
    expect(r4.next.riderReady).toBe(false);
    expect(r4.state.reservations).toEqual([]);
    expect(r4.state.lastCompletedAtSimSec).toBe(4.3);
    expect(isSeatReservedInState(r4.state, "h12-sedan", "driver")).toBe(false);
  });

  it("enforces entry cooldown after completed exit while allowing entry once cooldown expires", () => {
    const exiting = buildStateInPhase("Exiting");
    const completed = reduceOccupancy(exiting, {
      type: "COMPLETE_EXIT",
      transitionGeneration: exiting.snapshot.transitionGeneration,
      playerColliderRestored: true,
      simTimeSec: 10.0,
    });
    expect(completed.accepted).toBe(true);
    const revAfterExit = completed.next.revision;

    // 0.10s after exit (< 0.25s cooldown) -> rejected without advancing revision
    const tooSoon = reduceOccupancy(
      completed.state,
      makeEnterEvent({ simTimeSec: 10.1 })
    );
    expect(tooSoon.accepted).toBe(false);
    expect(tooSoon.reason).toBe("entry_cooldown_active");
    expect(tooSoon.next.revision).toBe(revAfterExit);
    expect(tooSoon.next.phase).toBe("OnFoot");
    expect(tooSoon.state.reservations).toHaveLength(0);

    // Exactly at 0.25s boundary -> accepted
    const atBoundary = reduceOccupancy(
      tooSoon.state,
      makeEnterEvent({ simTimeSec: 10.0 + ENTRY_INTERACTION_COOLDOWN_SEC })
    );
    expect(atBoundary.accepted).toBe(true);
    expect(atBoundary.next.phase).toBe("Entering");
    expect(atBoundary.next.revision).toBe(revAfterExit + 1);
    expect(atBoundary.next.lastRejectionReason).toBeNull();

    // Explicit cooldownSec = 0 allows immediate re-entry after completed exit
    let zeroCd = createOccupancyState("player", { cooldownSec: 0 });
    zeroCd = reduceOccupancy(zeroCd, makeEnterEvent({ simTimeSec: 1.0 })).state;
    zeroCd = reduceOccupancy(zeroCd, {
      type: "COMPLETE_ENTER",
      transitionGeneration: zeroCd.snapshot.transitionGeneration,
      modelReady: true,
      seatSocketReady: true,
      colliderPolicyApplied: true,
      simTimeSec: 1.1,
    }).state;
    zeroCd = reduceOccupancy(zeroCd, {
      type: "REQUEST_EXIT",
      candidateClear: true,
      simTimeSec: 2.0,
    }).state;
    zeroCd = reduceOccupancy(zeroCd, {
      type: "COMPLETE_EXIT",
      transitionGeneration: zeroCd.snapshot.transitionGeneration,
      playerColliderRestored: true,
      simTimeSec: 2.1,
    }).state;
    const immediateReEnter = reduceOccupancy(
      zeroCd,
      makeEnterEvent({ simTimeSec: 2.1 })
    );
    expect(immediateReEnter.accepted).toBe(true);
    expect(immediateReEnter.next.phase).toBe("Entering");
  });

  it("never mutates input state, snapshot, or reservations when reducing events", () => {
    const initial = createOccupancyState("player", {
      initialReservations: [
        {
          vehicleId: "h12-coupe",
          seatId: "driver",
          actorId: "npc-ali",
          generation: 1,
        },
      ],
    });
    const snapshotBefore = { ...initial.snapshot };
    const reservationsBefore = initial.reservations.map((r) => ({ ...r }));

    const r1 = reduceOccupancy(
      initial,
      makeEnterEvent({ vehicleId: "h12-coupe", seatId: "passenger_front" })
    );
    expect(r1.accepted).toBe(true);
    expect(initial.snapshot).toEqual(snapshotBefore);
    expect(initial.reservations).toEqual(reservationsBefore);
    expect(r1.state.reservations).toHaveLength(2);
  });
});

describe("OccupancyStateMachine — illegal transition matrix", () => {
  const illegalMatrix: Array<{
    phase: OccupancyPhase;
    label: string;
    buildEvent: (state: OccupancyMachineState) => OccupancyEvent;
  }> = [
    // From OnFoot
    {
      phase: "OnFoot",
      label: "COMPLETE_ENTER",
      buildEvent: (s) => ({
        type: "COMPLETE_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        modelReady: true,
        seatSocketReady: true,
        colliderPolicyApplied: true,
        simTimeSec: 2,
      }),
    },
    {
      phase: "OnFoot",
      label: "FAIL_ENTER",
      buildEvent: (s) => ({
        type: "FAIL_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 2,
      }),
    },
    {
      phase: "OnFoot",
      label: "REQUEST_EXIT",
      buildEvent: () => ({
        type: "REQUEST_EXIT",
        candidateClear: true,
        simTimeSec: 2,
      }),
    },
    {
      phase: "OnFoot",
      label: "COMPLETE_EXIT",
      buildEvent: (s) => ({
        type: "COMPLETE_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 2,
      }),
    },
    {
      phase: "OnFoot",
      label: "REJECT_EXIT",
      buildEvent: (s) => ({
        type: "REJECT_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 2,
      }),
    },
    {
      phase: "OnFoot",
      label: "COMPLETE_RECOVER",
      buildEvent: (s) => ({
        type: "COMPLETE_RECOVER",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 2,
      }),
    },
    // From Entering
    {
      phase: "Entering",
      label: "REQUEST_ENTER",
      buildEvent: () => makeEnterEvent({ simTimeSec: 2 }),
    },
    {
      phase: "Entering",
      label: "REQUEST_EXIT",
      buildEvent: () => ({
        type: "REQUEST_EXIT",
        candidateClear: true,
        simTimeSec: 2,
      }),
    },
    {
      phase: "Entering",
      label: "COMPLETE_EXIT",
      buildEvent: (s) => ({
        type: "COMPLETE_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 2,
      }),
    },
    {
      phase: "Entering",
      label: "REJECT_EXIT",
      buildEvent: (s) => ({
        type: "REJECT_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 2,
      }),
    },
    {
      phase: "Entering",
      label: "COMPLETE_RECOVER",
      buildEvent: (s) => ({
        type: "COMPLETE_RECOVER",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 2,
      }),
    },
    // From Seated
    {
      phase: "Seated",
      label: "REQUEST_ENTER",
      buildEvent: () => makeEnterEvent({ simTimeSec: 3 }),
    },
    {
      phase: "Seated",
      label: "COMPLETE_ENTER",
      buildEvent: (s) => ({
        type: "COMPLETE_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        modelReady: true,
        seatSocketReady: true,
        colliderPolicyApplied: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Seated",
      label: "FAIL_ENTER",
      buildEvent: (s) => ({
        type: "FAIL_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "late_fail",
        simTimeSec: 3,
      }),
    },
    {
      phase: "Seated",
      label: "COMPLETE_EXIT",
      buildEvent: (s) => ({
        type: "COMPLETE_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Seated",
      label: "REJECT_EXIT",
      buildEvent: (s) => ({
        type: "REJECT_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 3,
      }),
    },
    {
      phase: "Seated",
      label: "COMPLETE_RECOVER",
      buildEvent: (s) => ({
        type: "COMPLETE_RECOVER",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 3,
      }),
    },
    // From Exiting
    {
      phase: "Exiting",
      label: "REQUEST_ENTER",
      buildEvent: () => makeEnterEvent({ simTimeSec: 3 }),
    },
    {
      phase: "Exiting",
      label: "COMPLETE_ENTER",
      buildEvent: (s) => ({
        type: "COMPLETE_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        modelReady: true,
        seatSocketReady: true,
        colliderPolicyApplied: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Exiting",
      label: "FAIL_ENTER",
      buildEvent: (s) => ({
        type: "FAIL_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 3,
      }),
    },
    {
      phase: "Exiting",
      label: "REQUEST_EXIT",
      buildEvent: () => ({
        type: "REQUEST_EXIT",
        candidateClear: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Exiting",
      label: "COMPLETE_RECOVER",
      buildEvent: (s) => ({
        type: "COMPLETE_RECOVER",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 3,
      }),
    },
    // From Recovering
    {
      phase: "Recovering",
      label: "REQUEST_ENTER",
      buildEvent: () => makeEnterEvent({ simTimeSec: 3 }),
    },
    {
      phase: "Recovering",
      label: "COMPLETE_ENTER",
      buildEvent: (s) => ({
        type: "COMPLETE_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        modelReady: true,
        seatSocketReady: true,
        colliderPolicyApplied: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Recovering",
      label: "FAIL_ENTER",
      buildEvent: (s) => ({
        type: "FAIL_ENTER",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 3,
      }),
    },
    {
      phase: "Recovering",
      label: "REQUEST_EXIT",
      buildEvent: () => ({
        type: "REQUEST_EXIT",
        candidateClear: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Recovering",
      label: "COMPLETE_EXIT",
      buildEvent: (s) => ({
        type: "COMPLETE_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 3,
      }),
    },
    {
      phase: "Recovering",
      label: "REJECT_EXIT",
      buildEvent: (s) => ({
        type: "REJECT_EXIT",
        transitionGeneration: s.snapshot.transitionGeneration,
        reason: "invalid",
        simTimeSec: 3,
      }),
    },
    {
      phase: "Recovering",
      label: "REQUEST_RECOVER",
      buildEvent: () => ({
        type: "REQUEST_RECOVER",
        reason: "double_recover",
        simTimeSec: 3,
      }),
    },
  ];

  it("rejects every illegal phase-event edge with a non-empty reason and zero revision advancement", () => {
    for (const testCase of illegalMatrix) {
      const state = buildStateInPhase(testCase.phase);
      const result = reduceOccupancy(state, testCase.buildEvent(state));

      expect(result.accepted, `${testCase.phase} + ${testCase.label}`).toBe(false);
      expect(
        typeof result.reason === "string" && result.reason.trim().length > 0,
        `${testCase.phase} + ${testCase.label} reason`
      ).toBe(true);
      expect(result.next.revision).toBe(state.snapshot.revision);
      expect(result.next.phase).toBe(testCase.phase);
      expect(result.next.transitionGeneration).toBe(state.snapshot.transitionGeneration);
      expect(result.next.vehicleId).toBe(state.snapshot.vehicleId);
      expect(result.next.seatId).toBe(state.snapshot.seatId);
    }
  });
});

describe("OccupancyStateMachine — entry guards, spam protection, and seat exclusivity (A07, ST-03)", () => {
  it("A07: rapid 20x REQUEST_ENTER spam yields exactly one seat reservation and zero duplicate riders", () => {
    const controller = new OccupancyController("player");
    let acceptedCount = 0;
    let rejectedCount = 0;

    for (let i = 0; i < 20; i++) {
      const res = controller.dispatch(
        makeEnterEvent({
          vehicleId: "h12-moto",
          seatId: "driver",
          simTimeSec: 5.0 + i * 0.005,
        })
      );
      if (res.accepted) {
        acceptedCount += 1;
      } else {
        rejectedCount += 1;
        expect(res.reason).toBe("already_entering");
      }
    }

    expect(acceptedCount).toBe(1);
    expect(rejectedCount).toBe(19);
    expect(controller.getSnapshot().phase).toBe("Entering");
    expect(controller.getSnapshot().revision).toBe(2);
    expect(controller.getSnapshot().transitionGeneration).toBe(1);
    expect(controller.getReservations()).toEqual([
      {
        vehicleId: "h12-moto",
        seatId: "driver",
        actorId: "player",
        generation: 1,
      },
    ]);
    expect(controller.isSeatReserved("h12-moto", "driver")).toBe(true);
    expect(controller.isSeatReserved("h12-moto", "pillion")).toBe(false);
  });

  it("validates all REQUEST_ENTER preconditions (actor, exists, ready, range, speed, seat lock)", () => {
    const base = createOccupancyState("player", {
      initialReservations: [
        {
          vehicleId: "h12-suv",
          seatId: "driver",
          actorId: "npc-driver",
          generation: 1,
        },
      ],
    });

    const rejectedCases: Array<[Partial<RequestEnterEvent>, string]> = [
      [{ actorId: "other-actor" }, "actor_mismatch"],
      [{ vehicleId: "   " }, "invalid_vehicle_id"],
      [{ vehicleExists: false }, "vehicle_not_found"],
      [{ vehicleReady: false }, "vehicle_not_ready"],
      [{ distanceM: DEFAULT_MAX_ENTRY_RANGE_M + 0.01 }, "vehicle_out_of_range"],
      [{ distanceM: 3.1, maxRangeM: 3.0 }, "vehicle_out_of_range"],
      [{ distanceM: -1 }, "invalid_entry_distance"],
      [{ vehicleSpeedMs: DEFAULT_MAX_ENTRY_SPEED_MS + 0.1 }, "vehicle_too_fast"],
      [{ vehicleSpeedMs: -(DEFAULT_MAX_ENTRY_SPEED_MS + 0.5) }, "vehicle_too_fast"],
      [{ vehicleSpeedMs: 2.5, maxEntrySpeedMs: 2.0 }, "vehicle_too_fast"],
      [{ vehicleId: "h12-suv", seatId: "driver" }, "seat_already_reserved"],
      [{ simTimeSec: Number.NaN }, "invalid_sim_time"],
    ];

    for (const [overrides, expectedReason] of rejectedCases) {
      const res = reduceOccupancy(base, makeEnterEvent(overrides));
      expect(res.accepted).toBe(false);
      expect(res.reason).toBe(expectedReason);
      expect(res.next.revision).toBe(base.snapshot.revision);
      expect(res.next.phase).toBe("OnFoot");
      expect(res.state.reservations).toHaveLength(1);
    }

    // Passenger seat on same vehicle remains available and preserves NPC driver reservation
    const passengerRes = reduceOccupancy(
      base,
      makeEnterEvent({ vehicleId: "h12-suv", seatId: "passenger_front" })
    );
    expect(passengerRes.accepted).toBe(true);
    expect(passengerRes.state.reservations).toHaveLength(2);
    expect(isSeatReservedInState(passengerRes.state, "h12-suv", "driver")).toBe(true);
    expect(isSeatReservedInState(passengerRes.state, "h12-suv", "passenger_front")).toBe(
      true
    );
  });

  it("ST-03: rejects COMPLETE_ENTER if any readiness gate is false and rolls back cleanly on FAIL_ENTER", () => {
    const entering = buildStateInPhase("Entering", "h12-moto", "driver");
    const gen = entering.snapshot.transitionGeneration;
    const rev = entering.snapshot.revision;

    const missingModel = reduceOccupancy(entering, {
      type: "COMPLETE_ENTER",
      transitionGeneration: gen,
      modelReady: false,
      seatSocketReady: true,
      colliderPolicyApplied: true,
      simTimeSec: 1.3,
    });
    expect(missingModel.accepted).toBe(false);
    expect(missingModel.reason).toBe("vehicle_model_not_ready");
    expect(missingModel.next.phase).toBe("Entering");
    expect(missingModel.next.revision).toBe(rev);
    expect(missingModel.next.riderReady).toBe(false);

    const missingSocket = reduceOccupancy(entering, {
      type: "COMPLETE_ENTER",
      transitionGeneration: gen,
      modelReady: true,
      seatSocketReady: false,
      colliderPolicyApplied: true,
      simTimeSec: 1.35,
    });
    expect(missingSocket.accepted).toBe(false);
    expect(missingSocket.reason).toBe("seat_socket_not_ready");
    expect(missingSocket.next.phase).toBe("Entering");
    expect(missingSocket.next.revision).toBe(rev);

    const missingCollider = reduceOccupancy(entering, {
      type: "COMPLETE_ENTER",
      transitionGeneration: gen,
      modelReady: true,
      seatSocketReady: true,
      colliderPolicyApplied: false,
      simTimeSec: 1.4,
    });
    expect(missingCollider.accepted).toBe(false);
    expect(missingCollider.reason).toBe("collider_policy_not_applied");
    expect(missingCollider.next.phase).toBe("Entering");
    expect(missingCollider.next.revision).toBe(rev);

    // FAIL_ENTER with stale generation rejected
    const staleFail = reduceOccupancy(entering, {
      type: "FAIL_ENTER",
      transitionGeneration: gen + 99,
      reason: "wrong_gen",
      simTimeSec: 1.45,
    });
    expect(staleFail.accepted).toBe(false);
    expect(staleFail.reason).toBe("stale_transition_generation");
    expect(staleFail.next.revision).toBe(rev);

    // FAIL_ENTER with matching generation rolls back atomically
    const rolledBack = reduceOccupancy(entering, {
      type: "FAIL_ENTER",
      transitionGeneration: gen,
      reason: "seat_socket_missing",
      simTimeSec: 1.5,
    });
    expect(rolledBack.accepted).toBe(true);
    expect(rolledBack.reason).toBeNull();
    expect(rolledBack.next.phase).toBe("OnFoot");
    expect(rolledBack.next.vehicleId).toBeNull();
    expect(rolledBack.next.seatId).toBeNull();
    expect(rolledBack.next.collisionPolicy).toBe("on_foot_default");
    expect(rolledBack.next.riderReady).toBe(false);
    expect(rolledBack.next.revision).toBe(rev + 1);
    expect(rolledBack.next.transitionGeneration).toBe(gen + 1);
    expect(rolledBack.next.lastRejectionReason).toBe("seat_socket_missing");
    expect(rolledBack.state.reservations).toEqual([]);
  });
});

describe("OccupancyStateMachine — blocked exit, exit rollback, and collider restore (A08, ST-05)", () => {
  it("A08: blocked REQUEST_EXIT keeps actor Seated with reservation intact", () => {
    const seated = buildStateInPhase("Seated", "h12-coupe", "driver");
    const rev = seated.snapshot.revision;
    const gen = seated.snapshot.transitionGeneration;

    const blockedDefault = reduceOccupancy(seated, {
      type: "REQUEST_EXIT",
      candidateClear: false,
      simTimeSec: 3.0,
    });
    expect(blockedDefault.accepted).toBe(false);
    expect(blockedDefault.reason).toBe("exit_obstructed");
    expect(blockedDefault.next.phase).toBe("Seated");
    expect(blockedDefault.next.vehicleId).toBe("h12-coupe");
    expect(blockedDefault.next.seatId).toBe("driver");
    expect(blockedDefault.next.riderReady).toBe(true);
    expect(blockedDefault.next.revision).toBe(rev);
    expect(blockedDefault.next.transitionGeneration).toBe(gen);
    expect(blockedDefault.state.reservations).toHaveLength(1);

    const blockedCustom = reduceOccupancy(seated, {
      type: "REQUEST_EXIT",
      candidateClear: false,
      reasonIfBlocked: "wall_on_both_sides",
      simTimeSec: 3.2,
    });
    expect(blockedCustom.accepted).toBe(false);
    expect(blockedCustom.reason).toBe("wall_on_both_sides");
    expect(blockedCustom.next.lastRejectionReason).toBe("wall_on_both_sides");
    expect(blockedCustom.next.phase).toBe("Seated");
    expect(blockedCustom.next.revision).toBe(rev);
  });

  it("ST-05: COMPLETE_EXIT requires playerColliderRestored=true, and REJECT_EXIT restores Seated safely", () => {
    const exiting = buildStateInPhase("Exiting", "h12-sedan", "driver");
    const rev = exiting.snapshot.revision;
    const gen = exiting.snapshot.transitionGeneration;

    const missingCollider = reduceOccupancy(exiting, {
      type: "COMPLETE_EXIT",
      transitionGeneration: gen,
      playerColliderRestored: false,
      simTimeSec: 2.2,
    });
    expect(missingCollider.accepted).toBe(false);
    expect(missingCollider.reason).toBe("player_collider_not_restored");
    expect(missingCollider.next.phase).toBe("Exiting");
    expect(missingCollider.next.revision).toBe(rev);
    expect(missingCollider.next.collisionPolicy).toBe("mounted_ignore_own_vehicle");
    expect(missingCollider.state.reservations).toHaveLength(1);

    // Stale REJECT_EXIT rejected without changing state
    const staleReject = reduceOccupancy(exiting, {
      type: "REJECT_EXIT",
      transitionGeneration: gen + 10,
      reason: "wrong_gen",
      simTimeSec: 2.25,
    });
    expect(staleReject.accepted).toBe(false);
    expect(staleReject.reason).toBe("stale_transition_generation");
    expect(staleReject.next.phase).toBe("Exiting");
    expect(staleReject.next.revision).toBe(rev);

    // REJECT_EXIT safely returns to Seated and increments generation
    const rejectedExit = reduceOccupancy(exiting, {
      type: "REJECT_EXIT",
      transitionGeneration: gen,
      reason: "dynamic_obstacle_moved_in",
      simTimeSec: 2.3,
    });
    expect(rejectedExit.accepted).toBe(true);
    expect(rejectedExit.next.phase).toBe("Seated");
    expect(rejectedExit.next.vehicleId).toBe("h12-sedan");
    expect(rejectedExit.next.seatId).toBe("driver");
    expect(rejectedExit.next.riderReady).toBe(true);
    expect(rejectedExit.next.collisionPolicy).toBe("mounted_ignore_own_vehicle");
    expect(rejectedExit.next.revision).toBe(rev + 1);
    expect(rejectedExit.next.transitionGeneration).toBe(gen + 1);
    expect(rejectedExit.next.lastRejectionReason).toBe("dynamic_obstacle_moved_in");
    expect(rejectedExit.state.reservations).toHaveLength(1);
    expect(isSeatReservedInState(rejectedExit.state, "h12-sedan", "driver")).toBe(true);
  });
});

describe("OccupancyStateMachine — despawn, recovery, stale generation, and timeout rollback (ST-10, ST-12, ST-14, A61, A62)", () => {
  it("ST-10 / A61: VEHICLE_DESPAWNED transitions Entering, Seated, and Exiting to Recovering with zero dangling vehicleId", () => {
    const boundPhases: readonly OccupancyPhase[] = ["Entering", "Seated", "Exiting"];

    for (const phase of boundPhases) {
      const state = buildStateInPhase(phase, "h12-shuttle", "driver");
      const rev = state.snapshot.revision;
      const gen = state.snapshot.transitionGeneration;

      // Unrelated vehicle despawn is ignored cleanly without touching state or revision
      const unrelated = reduceOccupancy(state, {
        type: "VEHICLE_DESPAWNED",
        vehicleId: "some-other-car",
        simTimeSec: 5.0,
      });
      expect(unrelated.accepted).toBe(false);
      expect(unrelated.reason).toBe("vehicle_not_bound");
      expect(unrelated.next.revision).toBe(rev);
      expect(unrelated.next.phase).toBe(phase);
      expect(unrelated.next.vehicleId).toBe("h12-shuttle");
      expect(unrelated.next.lastRejectionReason).toBe(state.snapshot.lastRejectionReason);
      expect(unrelated.state.reservations).toHaveLength(1);

      // Bound vehicle despawn immediately enters Recovering and releases reservation
      const despawned = reduceOccupancy(state, {
        type: "VEHICLE_DESPAWNED",
        vehicleId: "h12-shuttle",
        simTimeSec: 5.5,
      });
      expect(despawned.accepted).toBe(true);
      expect(despawned.next.phase).toBe("Recovering");
      expect(despawned.next.vehicleId).toBeNull();
      expect(despawned.next.seatId).toBeNull();
      expect(despawned.next.collisionPolicy).toBe("recovering_suspended");
      expect(despawned.next.riderReady).toBe(false);
      expect(despawned.next.revision).toBe(rev + 1);
      expect(despawned.next.transitionGeneration).toBe(gen + 1);
      expect(despawned.next.lastRejectionReason).toBe("vehicle_despawned");
      expect(despawned.state.reservations).toEqual([]);
    }

    // Despawn while OnFoot is cleanly ignored
    const onFoot = createOccupancyState("player");
    const ignoredOnFoot = reduceOccupancy(onFoot, {
      type: "VEHICLE_DESPAWNED",
      vehicleId: "h12-shuttle",
      simTimeSec: 5.5,
    });
    expect(ignoredOnFoot.accepted).toBe(false);
    expect(ignoredOnFoot.next.revision).toBe(onFoot.snapshot.revision);
    expect(ignoredOnFoot.next.phase).toBe("OnFoot");
  });

  it("ST-14: REQUEST_RECOVER clears reservations consistently from OnFoot, Entering, Seated, and Exiting and completes cleanly", () => {
    const recoverablePhases: readonly OccupancyPhase[] = [
      "OnFoot",
      "Entering",
      "Seated",
      "Exiting",
    ];

    for (const phase of recoverablePhases) {
      const state = buildStateInPhase(phase, "h12-hatch", "driver");
      const rev = state.snapshot.revision;
      const gen = state.snapshot.transitionGeneration;

      const rec = reduceOccupancy(state, {
        type: "REQUEST_RECOVER",
        reason: "player_hotkey_recover",
        simTimeSec: 6.0,
      });
      expect(rec.accepted).toBe(true);
      expect(rec.next.phase).toBe("Recovering");
      expect(rec.next.vehicleId).toBeNull();
      expect(rec.next.seatId).toBeNull();
      expect(rec.next.collisionPolicy).toBe("recovering_suspended");
      expect(rec.next.riderReady).toBe(false);
      expect(rec.next.revision).toBe(rev + 1);
      expect(rec.next.transitionGeneration).toBe(gen + 1);
      expect(rec.next.lastRejectionReason).toBe("player_hotkey_recover");
      expect(rec.state.reservations).toEqual([]);

      // COMPLETE_RECOVER requires playerColliderRestored === true
      const missingCollider = reduceOccupancy(rec.state, {
        type: "COMPLETE_RECOVER",
        transitionGeneration: rec.next.transitionGeneration,
        playerColliderRestored: false,
        simTimeSec: 6.1,
      });
      expect(missingCollider.accepted).toBe(false);
      expect(missingCollider.reason).toBe("player_collider_not_restored");
      expect(missingCollider.next.phase).toBe("Recovering");

      const done = reduceOccupancy(rec.state, {
        type: "COMPLETE_RECOVER",
        transitionGeneration: rec.next.transitionGeneration,
        playerColliderRestored: true,
        simTimeSec: 6.2,
      });
      expect(done.accepted).toBe(true);
      expect(done.next.phase).toBe("OnFoot");
      expect(done.next.collisionPolicy).toBe("on_foot_default");
      expect(done.next.riderReady).toBe(false);
      expect(done.next.vehicleId).toBeNull();
      expect(done.next.seatId).toBeNull();
      expect(done.next.revision).toBe(rev + 2);
      expect(done.next.lastRejectionReason).toBeNull();
    }
  });

  it("ST-12 / A61: rejects stale transitionGeneration async completions after timeout, exit, and recovery", () => {
    // 1. Stale COMPLETE_ENTER after timeout rollback + fresh re-entry
    const entering = buildStateInPhase("Entering", "h12-sedan", "driver");
    const staleEnterGen = entering.snapshot.transitionGeneration; // 1

    const timedOut = reduceOccupancy(entering, {
      type: "TICK",
      dtSec: DEFAULT_TRANSITION_TIMEOUT_SEC,
      simTimeSec: 4.0,
    });
    expect(timedOut.accepted).toBe(true);
    expect(timedOut.next.phase).toBe("OnFoot");
    expect(timedOut.next.transitionGeneration).toBe(staleEnterGen + 1);

    const reEntering = reduceOccupancy(
      timedOut.state,
      makeEnterEvent({ vehicleId: "h12-coupe", simTimeSec: 5.0 })
    );
    expect(reEntering.accepted).toBe(true);
    expect(reEntering.next.transitionGeneration).toBe(staleEnterGen + 2);

    const staleEnterComplete = reduceOccupancy(reEntering.state, {
      type: "COMPLETE_ENTER",
      transitionGeneration: staleEnterGen,
      modelReady: true,
      seatSocketReady: true,
      colliderPolicyApplied: true,
      simTimeSec: 5.1,
    });
    expect(staleEnterComplete.accepted).toBe(false);
    expect(staleEnterComplete.reason).toBe("stale_transition_generation");
    expect(staleEnterComplete.next.phase).toBe("Entering");
    expect(staleEnterComplete.next.vehicleId).toBe("h12-coupe");
    expect(staleEnterComplete.next.revision).toBe(reEntering.next.revision);

    // 2. Stale COMPLETE_EXIT after REJECT_EXIT + new REQUEST_EXIT
    const exiting = buildStateInPhase("Exiting", "h12-sedan", "driver");
    const staleExitGen = exiting.snapshot.transitionGeneration;

    const rejected = reduceOccupancy(exiting, {
      type: "REJECT_EXIT",
      transitionGeneration: staleExitGen,
      reason: "door_blocked",
      simTimeSec: 2.5,
    });
    expect(rejected.accepted).toBe(true);

    const exitingAgain = reduceOccupancy(rejected.state, {
      type: "REQUEST_EXIT",
      candidateClear: true,
      simTimeSec: 3.0,
    });
    expect(exitingAgain.accepted).toBe(true);

    const staleExitComplete = reduceOccupancy(exitingAgain.state, {
      type: "COMPLETE_EXIT",
      transitionGeneration: staleExitGen,
      playerColliderRestored: true,
      simTimeSec: 3.1,
    });
    expect(staleExitComplete.accepted).toBe(false);
    expect(staleExitComplete.reason).toBe("stale_transition_generation");
    expect(staleExitComplete.next.phase).toBe("Exiting");

    // 3. Stale COMPLETE_RECOVER after timeout + second recovery
    const recovering = buildStateInPhase("Recovering");
    const staleRecoverGen = recovering.snapshot.transitionGeneration;
    const recoverTimedOut = reduceOccupancy(recovering, {
      type: "TICK",
      dtSec: DEFAULT_TRANSITION_TIMEOUT_SEC,
      simTimeSec: 4.5,
    });
    expect(recoverTimedOut.next.phase).toBe("OnFoot");

    const recoveringAgain = reduceOccupancy(recoverTimedOut.state, {
      type: "REQUEST_RECOVER",
      reason: "second_recovery",
      simTimeSec: 5.0,
    });
    const staleRecoverComplete = reduceOccupancy(recoveringAgain.state, {
      type: "COMPLETE_RECOVER",
      transitionGeneration: staleRecoverGen,
      playerColliderRestored: true,
      simTimeSec: 5.2,
    });
    expect(staleRecoverComplete.accepted).toBe(false);
    expect(staleRecoverComplete.reason).toBe("stale_transition_generation");
    expect(staleRecoverComplete.next.phase).toBe("Recovering");
  });

  it("A62: TICK advances transitionElapsedSec only in transitional phases and auto-rolls back at timeoutSec", () => {
    // Non-transitional phases ignore elapsed timer
    for (const stablePhase of ["OnFoot", "Seated"] as const) {
      const stable = buildStateInPhase(stablePhase);
      const ticked = reduceOccupancy(stable, {
        type: "TICK",
        dtSec: 10.0,
        simTimeSec: 15.0,
      });
      expect(ticked.accepted).toBe(true);
      expect(ticked.next.phase).toBe(stablePhase);
      expect(ticked.next.transitionElapsedSec).toBe(0);
      expect(ticked.next.revision).toBe(stable.snapshot.revision);
    }

    // All transitional phases roll back cleanly after 180 fixed 60 Hz ticks (3.0s)
    for (const transitionalPhase of ["Entering", "Exiting", "Recovering"] as const) {
      let state = buildStateInPhase(transitionalPhase, "h12-moto", "driver");
      const startRev = state.snapshot.revision;
      const startGen = state.snapshot.transitionGeneration;

      // Tick 179 frames (just under 3.0s): elapsed increases, phase and revision stay unchanged
      for (let i = 1; i <= 179; i++) {
        const step = reduceOccupancy(state, {
          type: "TICK",
          dtSec: 1 / 60,
          simTimeSec: 2.0 + i / 60,
        });
        expect(step.accepted).toBe(true);
        expect(step.next.phase).toBe(transitionalPhase);
        expect(step.next.revision).toBe(startRev);
        state = step.state;
      }
      expect(state.snapshot.transitionElapsedSec).toBeCloseTo(179 / 60, 5);

      // Frame 180 reaches 3.0s -> automatic rollback to OnFoot
      const timedOut = reduceOccupancy(state, {
        type: "TICK",
        dtSec: 1 / 60,
        simTimeSec: 5.0,
      });
      expect(timedOut.accepted).toBe(true);
      expect(timedOut.next.phase).toBe("OnFoot");
      expect(timedOut.next.vehicleId).toBeNull();
      expect(timedOut.next.seatId).toBeNull();
      expect(timedOut.next.collisionPolicy).toBe("on_foot_default");
      expect(timedOut.next.riderReady).toBe(false);
      expect(timedOut.next.transitionElapsedSec).toBe(0);
      expect(timedOut.next.lastRejectionReason).toBe("transition_timeout");
      expect(timedOut.next.revision).toBe(startRev + 1);
      expect(timedOut.next.transitionGeneration).toBe(startGen + 1);
      expect(timedOut.state.reservations).toEqual([]);
    }

    // Invalid dtSec (negative or NaN) rejected without advancing revision
    const entering = buildStateInPhase("Entering");
    const negTick = reduceOccupancy(entering, {
      type: "TICK",
      dtSec: -0.5,
      simTimeSec: 3.0,
    });
    expect(negTick.accepted).toBe(false);
    expect(negTick.reason).toBe("invalid_dt");
    expect(negTick.next.revision).toBe(entering.snapshot.revision);
  });
});

describe("OccupancyController — stateful wrapper & subscriptions", () => {
  it("notifies subscribers only on revision-changing accepted transitions and supports unsubscribe", () => {
    const controller = new OccupancyController("player", {
      timeoutSec: 2.0,
      cooldownSec: 0.25,
    });
    const transitions: Array<{
      from: OccupancyPhase;
      to: OccupancyPhase;
      revision: number;
      eventType: OccupancyEvent["type"];
    }> = [];

    const unsubscribe = controller.subscribe(
      (next: OccupancySnapshot, previous: OccupancySnapshot, event: OccupancyEvent) => {
        transitions.push({
          from: previous.phase,
          to: next.phase,
          revision: next.revision,
          eventType: event.type,
        });
      }
    );

    // Rejected event must NOT notify listeners
    const rejected = controller.dispatch(makeEnterEvent({ distanceM: 12.0, simTimeSec: 1.0 }));
    expect(rejected.accepted).toBe(false);
    expect(transitions).toHaveLength(0);

    // Accepted entry notifies listener
    const entered = controller.dispatch(
      makeEnterEvent({ vehicleId: "h12-sedan", seatId: "driver", simTimeSec: 1.5 })
    );
    expect(entered.accepted).toBe(true);
    expect(controller.isSeatReserved("h12-sedan", "driver")).toBe(true);
    expect(transitions).toEqual([
      { from: "OnFoot", to: "Entering", revision: 2, eventType: "REQUEST_ENTER" },
    ]);

    // Non-timeout tick advances elapsed timer without firing transition listeners
    const midTick = controller.tick(1.0, 2.5);
    expect(midTick.accepted).toBe(true);
    expect(controller.getSnapshot().transitionElapsedSec).toBeCloseTo(1.0, 6);
    expect(transitions).toHaveLength(1);

    // Timeout tick triggers rollback and notifies listener
    const timeoutTick = controller.tick(1.0, 3.5);
    expect(timeoutTick.accepted).toBe(true);
    expect(controller.getSnapshot().phase).toBe("OnFoot");
    expect(controller.isSeatReserved("h12-sedan", "driver")).toBe(false);
    expect(controller.getReservations()).toEqual([]);
    expect(transitions).toEqual([
      { from: "OnFoot", to: "Entering", revision: 2, eventType: "REQUEST_ENTER" },
      { from: "Entering", to: "OnFoot", revision: 3, eventType: "TICK" },
    ]);

    // Unsubscribe stops further notifications
    unsubscribe();
    const reEnter = controller.dispatch(makeEnterEvent({ simTimeSec: 4.0 }));
    expect(reEnter.accepted).toBe(true);
    expect(transitions).toHaveLength(2);
  });
});
