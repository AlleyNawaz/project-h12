import { describe, expect, it } from "vitest";
import {
  CampusShuttleSystem,
  DEFAULT_SHUTTLE_CAPACITY,
  DEFAULT_SHUTTLE_LEFT_HAND_OFFSET_M,
  SHUTTLE_LINE_NAME,
  SHUTTLE_LOOP_STOPS,
  SHUTTLE_PLAYER_ACTOR_ID,
  type ShuttleObstacle,
  type ShuttlePhase,
} from "../packages/gameplay/src/shuttle/CampusShuttleSystem";
import {
  OccupancyController,
  getOccupancyRole,
  isDriverOccupancy,
  isPassengerOccupancy,
  isShuttlePassengerOccupancy,
} from "../packages/gameplay/src/occupancy/OccupancyStateMachine";
import { isPointInKnowledgeCommonsArrivalBay } from "../packages/gameplay/src/traffic/defaultNetwork";

const DT = 1 / 60;

function angleDiffRad(a: number, b: number): number {
  let diff = a - b;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff);
}

describe("CampusShuttleSystem — route geometry, closed loop traversal & headway (M27, M28)", () => {
  it("defines all 6 authored NUST H-12 campus stops on a smooth left-hand closed loop", () => {
    const sim = new CampusShuttleSystem();
    const stops = sim.getStops();
    expect(stops).toHaveLength(6);

    const expectedStops: Array<{ id: string; name: string; pos: [number, number] }> = [
      { id: "stop_central_library", name: "Central Library Stop", pos: [240.0, 294.5] },
      { id: "stop_jinnah_auditorium", name: "Jinnah Auditorium Stop", pos: [294.0, 174.0] },
      { id: "stop_sports_medical", name: "Sports Complex & Medical Stop", pos: [294.0, 12.0] },
      { id: "stop_concordia_1", name: "Concordia 1 Dining Stop", pos: [-18.0, -148.0] },
      { id: "stop_sada_igis", name: "SADA & IGIS Stop", pos: [-145.0, -48.0] },
      { id: "stop_seecs_concordia2", name: "SEECS & Concordia 2 Stop", pos: [-84.0, 274.0] },
    ];

    for (let i = 0; i < expectedStops.length; i++) {
      const stop = stops[i]!;
      const exp = expectedStops[i]!;
      expect(stop.id).toBe(exp.id);
      expect(stop.name).toBe(exp.name);
      expect(stop.position[0]).toBeCloseTo(exp.pos[0], 3);
      expect(stop.position[1]).toBeCloseTo(exp.pos[1], 3);

      // Route sample at stop's routeDistanceM lands directly at the authored stop bay
      const sample = sim.sampleRouteAt(stop.routeDistanceM, 0);
      expect(Math.hypot(sample.x - exp.pos[0], sample.z - exp.pos[1])).toBeLessThan(0.05);
      // Pakistani left-hand convention: shuttle lane sits +leftHandOffsetM left of road centerline
      const signedLeft =
        (sample.x - sample.roadCenterX) * sample.leftX +
        (sample.z - sample.roadCenterZ) * sample.leftZ;
      expect(signedLeft).toBeCloseTo(DEFAULT_SHUTTLE_LEFT_HAND_OFFSET_M, 4);

      // Alight position sits safely on the left curb (outside 2.08 m shuttle width)
      const alightLeft =
        (stop.alightPosition[0] - sample.x) * sample.leftX +
        (stop.alightPosition[1] - sample.z) * sample.leftZ;
      expect(alightLeft).toBeGreaterThan(2.0);
    }

    // Closed loop stays completely outside Knowledge Commons arrival bay and South Ring Quarry Arena
    const routePoints = sim.getRoutePoints();
    expect(routePoints.length).toBeGreaterThan(100);
    for (const [x, z] of routePoints) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(isPointInKnowledgeCommonsArrivalBay(x, z)).toBe(false);
      const inArena = x >= -390 && x <= -250 && z >= 350 && z <= 470;
      expect(inArena).toBe(false);
    }

    // Two active electric shuttles spaced 50% around the loop
    const shuttles = sim.getShuttles();
    expect(shuttles).toHaveLength(2);
    expect(shuttles[0]!.id).toBe("shuttle_green_1");
    expect(shuttles[0]!.name).toBe("Green Line Loop A");
    expect(shuttles[0]!.driverName).toBe("Ustad Rashid");
    expect(shuttles[1]!.id).toBe("shuttle_green_2");
    expect(shuttles[1]!.name).toBe("Green Line Loop B");
    expect(shuttles[1]!.driverName).toBe("Ustad Naveed");

    const loopLen = sim.getTotalLoopLengthM();
    const rawSep = Math.abs(shuttles[1]!.routeDistanceM - shuttles[0]!.routeDistanceM);
    const circularSep = Math.min(rawSep, loopLen - rawSep);
    expect(circularSep).toBeCloseTo(loopLen * 0.5, 1);
  });

  it("traverses the full closed loop across all 6 stops with smooth finite speeds, yaw, wheel spin, and ~45-60s two-shuttle headway", () => {
    const sim = new CampusShuttleSystem();
    const visitedByShuttle1 = new Set<number>();
    const visitedByShuttle2 = new Set<number>();
    const centralLibraryArrivals: Array<{ shuttleId: string; simSec: number }> = [];

    let prevS1 = sim.getShuttle("shuttle_green_1")!;
    let prevS2 = sim.getShuttle("shuttle_green_2")!;

    let anyNonFinite = false;
    let minSpeedObserved = Number.POSITIVE_INFINITY;
    let maxSpeedObserved = 0;
    let maxMoveDist = 0;
    let maxYawDelta = 0;
    let anyWheelRegression = false;
    let anyCapacityViolation = false;
    let anyDuplicateSeat = false;

    // Simulate 160 seconds at 60 Hz (full closed loop + both shuttles arriving at Central Library)
    for (let step = 0; step < 160 * 60; step++) {
      const snap = sim.step(DT, { timeOfDayHours: 9.5 });
      const s1 = snap.shuttles[0]!;
      const s2 = snap.shuttles[1]!;

      for (const [curr, prev, visited] of [
        [s1, prevS1, visitedByShuttle1],
        [s2, prevS2, visitedByShuttle2],
      ] as const) {
        if (
          !Number.isFinite(curr.position[0]) ||
          !Number.isFinite(curr.position[1]) ||
          !Number.isFinite(curr.yawRad) ||
          !Number.isFinite(curr.speedMs) ||
          !Number.isFinite(curr.wheelSpinRad) ||
          !Number.isFinite(curr.etaToNextStopSec)
        ) {
          anyNonFinite = true;
        }
        if (curr.speedMs < minSpeedObserved) minSpeedObserved = curr.speedMs;
        if (curr.speedMs > maxSpeedObserved) maxSpeedObserved = curr.speedMs;
        if (curr.wheelSpinRad < prev.wheelSpinRad) anyWheelRegression = true;

        const moveDist = Math.hypot(
          curr.position[0] - prev.position[0],
          curr.position[1] - prev.position[1]
        );
        if (moveDist > maxMoveDist) maxMoveDist = moveDist;

        const yawDelta = angleDiffRad(curr.yawRad, prev.yawRad);
        if (yawDelta > maxYawDelta) maxYawDelta = yawDelta;

        if (curr.seatedPassengerIds.length > curr.capacity) {
          anyCapacityViolation = true;
        }
        if (new Set(curr.seatedPassengerIds).size !== curr.seatedPassengerIds.length) {
          anyDuplicateSeat = true;
        }

        if (curr.phase === "boarding" && curr.dockedStopIndex !== null) {
          visited.add(curr.dockedStopIndex);
          if (prev.phase !== "boarding" && curr.dockedStopIndex === 0) {
            centralLibraryArrivals.push({
              shuttleId: curr.id,
              simSec: snap.simTimeSec,
            });
          }
        }
      }

      prevS1 = s1;
      prevS2 = s2;
    }

    expect(anyNonFinite).toBe(false);
    expect(minSpeedObserved).toBeGreaterThanOrEqual(0);
    expect(maxSpeedObserved).toBeLessThanOrEqual(21.0);
    expect(anyWheelRegression).toBe(false);
    expect(maxMoveDist).toBeLessThan(0.5);
    expect(maxYawDelta).toBeLessThan(0.08);
    expect(anyCapacityViolation).toBe(false);
    expect(anyDuplicateSeat).toBe(false);

    // Both shuttles visited all 6 stops and shuttle_green_1 completed >= 1 full closed lap
    expect(visitedByShuttle1.size).toBe(SHUTTLE_LOOP_STOPS.length);
    expect(visitedByShuttle2.size).toBe(SHUTTLE_LOOP_STOPS.length);
    expect(sim.getShuttle("shuttle_green_1")!.lapsCompleted).toBeGreaterThanOrEqual(1);
    expect(sim.getShuttle("shuttle_green_1")!.wheelSpinRad).toBeGreaterThan(2000);

    // Arrival headway between Green Line Loop A and Green Line Loop B at Central Library is ~45-60s
    expect(centralLibraryArrivals.length).toBeGreaterThanOrEqual(2);
    expect(centralLibraryArrivals[0]!.shuttleId).toBe("shuttle_green_1");
    expect(centralLibraryArrivals[1]!.shuttleId).toBe("shuttle_green_2");
    const headwaySec = centralLibraryArrivals[1]!.simSec - centralLibraryArrivals[0]!.simSec;
    expect(headwaySec).toBeGreaterThanOrEqual(45);
    expect(headwaySec).toBeLessThanOrEqual(62);
  });
});

describe("CampusShuttleSystem — FIFO queues, atomic capacity clamping & alighting (M27-T03, M28-T02)", () => {
  it("boards waiting passengers in strict FIFO order, clamps at capacity 6, prevents double-seating, and frees seats on alighting", () => {
    const sim = new CampusShuttleSystem({ enableAmbientQueues: false });

    // Enqueue 9 waiting passengers at Central Library Stop (stop 0) with destination Jinnah Auditorium (stop 1)
    for (let i = 1; i <= 9; i++) {
      const ok = sim.enqueueWaitingPassenger("stop_central_library", `fifo_rider_${i}`, 1);
      expect(ok).toBe(true);
    }
    // Duplicate enqueue of already-queued actor is rejected cleanly
    expect(sim.enqueueWaitingPassenger("stop_central_library", "fifo_rider_1", 2)).toBe(false);

    expect(sim.getStop("stop_central_library")!.waitingQueueIds).toEqual([
      "fifo_rider_1",
      "fifo_rider_2",
      "fifo_rider_3",
      "fifo_rider_4",
      "fifo_rider_5",
      "fifo_rider_6",
      "fifo_rider_7",
      "fifo_rider_8",
      "fifo_rider_9",
    ]);

    // Advance until shuttle_green_1 docks and boards at stop_central_library
    let dockedAtStop0 = false;
    for (let step = 0; step < 12 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 8.5 });
      const s1 = sim.getShuttle("shuttle_green_1")!;
      if (s1.phase === "boarding" && s1.dockedStopIndex === 0) {
        dockedAtStop0 = true;
        break;
      }
    }
    expect(dockedAtStop0).toBe(true);

    const s1AtStop0 = sim.getShuttle("shuttle_green_1")!;
    expect(s1AtStop0.capacity).toBe(DEFAULT_SHUTTLE_CAPACITY);
    expect(s1AtStop0.seatedPassengerIds).toEqual([
      "fifo_rider_1",
      "fifo_rider_2",
      "fifo_rider_3",
      "fifo_rider_4",
      "fifo_rider_5",
      "fifo_rider_6",
    ]);
    expect(s1AtStop0.availableSeats).toBe(0);
    // Strict 1-to-1 seat slot exclusivity (each seat 0..5 holds one distinct rider)
    expect(s1AtStop0.seats).toEqual([
      "fifo_rider_1",
      "fifo_rider_2",
      "fifo_rider_3",
      "fifo_rider_4",
      "fifo_rider_5",
      "fifo_rider_6",
    ]);
    expect(new Set(s1AtStop0.passengers.map((p) => p.seatIndex)).size).toBe(6);

    // Remaining 3 riders stay in exact FIFO order in the stop queue
    expect(sim.getStop("stop_central_library")!.waitingQueueIds).toEqual([
      "fifo_rider_7",
      "fifo_rider_8",
      "fifo_rider_9",
    ]);

    // Player cannot board a full shuttle — fails cleanly with shuttle_full
    const fullBoard = sim.boardPlayer("shuttle_green_1");
    expect(fullBoard.ok).toBe(false);
    expect(fullBoard.reason).toBe("shuttle_full");
    expect(sim.findBoardableShuttle(240.0, 294.5)).toBeNull();

    // Enqueue 2 waiting riders at stop 1 (Jinnah Auditorium) heading to stop 2
    expect(sim.enqueueWaitingPassenger("stop_jinnah_auditorium", "jinnah_waiter_1", 2)).toBe(true);
    expect(sim.enqueueWaitingPassenger("stop_jinnah_auditorium", "jinnah_waiter_2", 2)).toBe(true);

    // Advance until shuttle_green_1 reaches stop 1 (Jinnah Auditorium)
    let dockedAtStop1 = false;
    for (let step = 0; step < 25 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 8.5 });
      const s1 = sim.getShuttle("shuttle_green_1")!;
      if (s1.phase === "boarding" && s1.dockedStopIndex === 1) {
        dockedAtStop1 = true;
        break;
      }
    }
    expect(dockedAtStop1).toBe(true);

    // All 6 stop-0 riders alighted first, freeing all 6 seats; then both stop-1 waiters boarded FIFO
    const s1AtStop1 = sim.getShuttle("shuttle_green_1")!;
    expect(s1AtStop1.seatedPassengerIds).toEqual(["jinnah_waiter_1", "jinnah_waiter_2"]);
    expect(s1AtStop1.availableSeats).toBe(4);
    expect(sim.getStop("stop_jinnah_auditorium")!.waitingQueueIds).toEqual([]);
  });
});

describe("CampusShuttleSystem — player boarding, riding, stop request, alighting & OccupancyController passenger mode (M05, M27-T03, M27-T04)", () => {
  it("supports player boarding at stop, smooth ride to next stop, stop request, left-curb alighting, and OccupancyController passenger lifecycle", () => {
    const sim = new CampusShuttleSystem();
    const occupancy = new OccupancyController(SHUTTLE_PLAYER_ACTOR_ID);

    // Player stands near Central Library Stop [222, 290]
    const nearbyStop = sim.findNearbyStop(240.0, 294.5, 12);
    expect(nearbyStop).not.toBeNull();
    expect(nearbyStop!.stop.id).toBe("stop_central_library");
    expect(nearbyStop!.etaSec).toBeGreaterThan(0);

    // Cannot board shuttle while it is cruising at high speed
    const earlyShuttle = sim.getShuttle("shuttle_green_1")!;
    expect(earlyShuttle.speedMs).toBeGreaterThan(5.0);
    const tooFast = sim.boardPlayer("shuttle_green_1");
    expect(tooFast.ok).toBe(false);
    expect(tooFast.reason).toBe("shuttle_moving_too_fast");

    // Step until shuttle_green_1 docks at Central Library Stop
    for (let step = 0; step < 12 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 10.0 });
      if (sim.getShuttle("shuttle_green_1")!.phase === "boarding") {
        break;
      }
    }

    const boardable = sim.findBoardableShuttle(240.0, 294.5, 9);
    expect(boardable).not.toBeNull();
    expect(boardable!.shuttle.id).toBe("shuttle_green_1");
    expect(boardable!.availableSeats).toBeGreaterThanOrEqual(1);

    // Board player atomically in shuttle sim + OccupancyController passenger state
    const boardRes = sim.boardPlayer(boardable!.shuttle.id);
    expect(boardRes.ok).toBe(true);
    expect(boardRes.reason).toBeNull();
    expect(boardRes.seatId).toBe("shuttle_passenger");
    expect(boardRes.seatIndex).not.toBeNull();
    expect(boardRes.seatIndex!).toBeGreaterThanOrEqual(0);
    expect(boardRes.seatIndex!).toBeLessThan(DEFAULT_SHUTTLE_CAPACITY);

    // Duplicate board attempt fails cleanly
    const dupBoard = sim.boardPlayer(boardable!.shuttle.id);
    expect(dupBoard.ok).toBe(false);
    expect(dupBoard.reason).toBe("already_boarded");

    // Mirror passenger seat reservation in OccupancyController
    const enterRes = occupancy.beginPassengerEnter({
      vehicleId: boardRes.shuttleId!,
      seatId: "shuttle_passenger",
      passengerSeatIndex: boardRes.seatIndex!,
      vehicleExists: true,
      vehicleReady: true,
      distanceM: boardable!.distanceM,
      maxRangeM: 9.0,
      vehicleSpeedMs: boardable!.shuttle.speedMs,
      maxEntrySpeedMs: 1.5,
      simTimeSec: sim.getSimTimeSec(),
    });
    expect(enterRes.accepted).toBe(true);
    expect(occupancy.isPassenger()).toBe(true);
    expect(occupancy.isShuttlePassenger()).toBe(true);
    expect(occupancy.isDriver()).toBe(false);
    expect(occupancy.getRole()).toBe("passenger");
    expect(occupancy.getSnapshot().passengerSeatIndex).toBe(boardRes.seatIndex);
    expect(
      occupancy.isSeatReserved(boardRes.shuttleId!, "shuttle_passenger", boardRes.seatIndex!)
    ).toBe(true);

    const completeEnter = occupancy.dispatch({
      type: "COMPLETE_ENTER",
      transitionGeneration: enterRes.next.transitionGeneration,
      modelReady: true,
      seatSocketReady: true,
      colliderPolicyApplied: true,
      simTimeSec: sim.getSimTimeSec() + 0.1,
    });
    expect(completeEnter.accepted).toBe(true);
    expect(completeEnter.next.phase).toBe("Seated");
    expect(getOccupancyRole(completeEnter.next)).toBe("passenger");
    expect(isPassengerOccupancy(completeEnter.next)).toBe(true);
    expect(isShuttlePassengerOccupancy(completeEnter.next)).toBe(true);
    expect(isDriverOccupancy(completeEnter.next)).toBe(false);

    // Step until shuttle departs and cruises toward Jinnah Auditorium Stop (stop 1)
    let cruisingSeen = false;
    for (let step = 0; step < 10 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 10.0 });
      const s = sim.getShuttle("shuttle_green_1")!;
      if (s.phase === "cruising" && s.speedMs > 6.0) {
        cruisingSeen = true;
        break;
      }
    }
    expect(cruisingSeen).toBe(true);

    // While cruising, alightPlayer without forceImmediate sets Stop Requested instead of ejecting mid-road
    const midRideAlight = sim.alightPlayer("shuttle_green_1");
    expect(midRideAlight.ok).toBe(true);
    expect(midRideAlight.alighted).toBe(false);
    expect(midRideAlight.stopRequested).toBe(true);
    expect(midRideAlight.alightPose).toBeNull();
    expect(sim.getShuttle("shuttle_green_1")!.stopRequestedByPlayer).toBe(true);
    expect(sim.getShuttle("shuttle_green_1")!.playerBoarded).toBe(true);

    // Service HUD snapshot reflects active ride & Stop Requested banner
    const cruisingShuttle = sim.getShuttle("shuttle_green_1")!;
    const hudRiding = sim.getServiceHudSnapshot(
      cruisingShuttle.position[0],
      cruisingShuttle.position[1]
    );
    expect(hudRiding.lineName).toBe(SHUTTLE_LINE_NAME);
    expect(hudRiding.playerRiding).toBe(true);
    expect(hudRiding.ridingShuttleId).toBe("shuttle_green_1");
    expect(hudRiding.ridingSeatIndex).toBe(boardRes.seatIndex);
    expect(hudRiding.ridingNextStopName).toBe("Jinnah Auditorium Stop");
    expect(hudRiding.stopRequested).toBe(true);
    expect(hudRiding.statusBanner).toContain("Stop Requested");

    // Step until shuttle arrives and opens doors at Jinnah Auditorium Stop (stop 1)
    let arrivedAtJinnah = false;
    for (let step = 0; step < 25 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 10.0 });
      const s = sim.getShuttle("shuttle_green_1")!;
      if (s.phase === "boarding" && s.dockedStopIndex === 1) {
        arrivedAtJinnah = true;
        break;
      }
    }
    expect(arrivedAtJinnah).toBe(true);

    // Now alight cleanly onto safe left-curb coordinates
    const seatBeforeAlight = sim.getShuttle("shuttle_green_1")!.playerSeatIndex!;
    const alightRes = sim.alightPlayer("shuttle_green_1");
    expect(alightRes.ok).toBe(true);
    expect(alightRes.alighted).toBe(true);
    expect(alightRes.stopRequested).toBe(false);
    expect(alightRes.releasedSeatIndex).toBe(seatBeforeAlight);
    expect(alightRes.stopId).toBe("stop_jinnah_auditorium");
    expect(alightRes.alightPose).not.toBeNull();

    const [ax, az, ayaw] = alightRes.alightPose!;
    expect(Number.isFinite(ax)).toBe(true);
    expect(Number.isFinite(az)).toBe(true);
    expect(Number.isFinite(ayaw)).toBe(true);

    // Verify alight coordinates sit strictly on the left curb relative to the shuttle heading
    const shuttleAtJinnah = sim.getShuttle("shuttle_green_1")!;
    expect(shuttleAtJinnah.playerBoarded).toBe(false);
    expect(shuttleAtJinnah.playerSeatIndex).toBeNull();
    expect(shuttleAtJinnah.seats[seatBeforeAlight]).toBeNull();

    const sampleAtJinnah = sim.sampleRouteAt(shuttleAtJinnah.routeDistanceM, 0);
    const leftOffsetM =
      (ax - shuttleAtJinnah.position[0]) * sampleAtJinnah.leftX +
      (az - shuttleAtJinnah.position[1]) * sampleAtJinnah.leftZ;
    expect(leftOffsetM).toBeGreaterThan(2.0);
    expect(leftOffsetM).toBeLessThan(4.0);

    // Complete passenger exit in OccupancyController and confirm reservation + passenger metadata cleared
    const exitReq = occupancy.dispatch({
      type: "REQUEST_EXIT",
      candidateClear: true,
      simTimeSec: sim.getSimTimeSec(),
    });
    expect(exitReq.accepted).toBe(true);
    const exitDone = occupancy.dispatch({
      type: "COMPLETE_EXIT",
      transitionGeneration: exitReq.next.transitionGeneration,
      playerColliderRestored: true,
      simTimeSec: sim.getSimTimeSec() + 0.1,
    });
    expect(exitDone.accepted).toBe(true);
    expect(exitDone.next.phase).toBe("OnFoot");
    expect(occupancy.getRole()).toBeNull();
    expect(occupancy.isPassenger()).toBe(false);
    expect(occupancy.getReservations()).toEqual([]);
  });

  it("supports requestPlayerAlight and forceImmediate safe halt alighting while cruising", () => {
    const sim = new CampusShuttleSystem({ enableAmbientQueues: false });

    // Dock at stop 0 and board player
    for (let step = 0; step < 12 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 14.0 });
      if (sim.getShuttle("shuttle_green_1")!.phase === "boarding") break;
    }
    const board = sim.boardPlayer("shuttle_green_1");
    expect(board.ok).toBe(true);

    // Cruise away from stop 0
    for (let step = 0; step < 8 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 14.0 });
      if (sim.getShuttle("shuttle_green_1")!.speedMs > 8.0) break;
    }

    const req = sim.requestPlayerAlight("shuttle_green_1");
    expect(req.ok).toBe(true);
    expect(req.stopRequested).toBe(true);
    expect(req.canAlightNow).toBe(false);

    // forceImmediate halts shuttle safely and alights onto left curb
    const forced = sim.alightPlayer("shuttle_green_1", true);
    expect(forced.ok).toBe(true);
    expect(forced.alighted).toBe(true);
    expect(forced.alightPose).not.toBeNull();
    expect(sim.getShuttle("shuttle_green_1")!.speedMs).toBe(0);
    expect(sim.getShuttle("shuttle_green_1")!.playerBoarded).toBe(false);
  });

  it("enforces distinct numbered shuttle seat exclusivity in OccupancyController", () => {
    const ctrl = new OccupancyController("player", {
      initialReservations: [
        {
          vehicleId: "shuttle_green_1",
          seatId: "driver",
          actorId: "ustad_rashid",
          generation: 1,
        },
        {
          vehicleId: "shuttle_green_1",
          seatId: "passenger_front",
          role: "passenger",
          passengerSeatKind: "shuttle_passenger",
          passengerSeatIndex: 0,
          actorId: "shuttle_npc_0001",
          generation: 2,
        },
      ],
    });

    // Attempting to claim already-reserved shuttle seat index 0 fails cleanly
    const takenSeat = ctrl.beginPassengerEnter({
      vehicleId: "shuttle_green_1",
      seatId: "shuttle_passenger",
      passengerSeatIndex: 0,
      vehicleExists: true,
      vehicleReady: true,
      distanceM: 2.5,
      vehicleSpeedMs: 0,
      simTimeSec: 10.0,
    });
    expect(takenSeat.accepted).toBe(false);
    expect(takenSeat.reason).toBe("seat_already_reserved");

    // Claiming open shuttle seat index 1 succeeds while keeping driver + NPC seat 0 intact
    const openSeat = ctrl.beginPassengerEnter({
      vehicleId: "shuttle_green_1",
      seatId: "shuttle_passenger",
      passengerSeatIndex: 1,
      vehicleExists: true,
      vehicleReady: true,
      distanceM: 2.5,
      vehicleSpeedMs: 0,
      simTimeSec: 10.0,
    });
    expect(openSeat.accepted).toBe(true);
    expect(ctrl.getReservations()).toHaveLength(3);
    expect(ctrl.isSeatReserved("shuttle_green_1", "shuttle_passenger", 0)).toBe(true);
    expect(ctrl.isSeatReserved("shuttle_green_1", "shuttle_passenger", 1)).toBe(true);
    expect(ctrl.isSeatReserved("shuttle_green_1", "shuttle_passenger", 2)).toBe(false);
  });
});

describe("CampusShuttleSystem — obstacle blocking, bounded recovery & live real-motion ETA (M28-T03, M28-T04)", () => {
  it("smoothly halts to yield_blocked for < 9m obstacles and performs bounded creep/bypass recovery after > 6s without runaway velocity or NaN", () => {
    const sim = new CampusShuttleSystem({ enableAmbientQueues: false });

    // Let shuttle_green_1 finish Stop 0 boarding and reach steady cruise along a straight corridor
    for (let step = 0; step < 12 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 11.0 });
      const s = sim.getShuttle("shuttle_green_1")!;
      if (s.currentStopIndex === 0 && s.phase === "cruising" && s.speedMs > 10.0) {
        break;
      }
    }

    const beforeBlock = sim.getShuttle("shuttle_green_1")!;
    expect(beforeBlock.phase).toBe("cruising");
    expect(beforeBlock.speedMs).toBeGreaterThan(8.0);

    // Place a static vehicle obstacle 6.5 m directly ahead in the shuttle's forward corridor
    const sample = sim.sampleRouteAt(beforeBlock.routeDistanceM, 0);
    const blocker: ShuttleObstacle = {
      id: "parked_blocker",
      x: beforeBlock.position[0] + sample.fwdX * 6.5,
      z: beforeBlock.position[1] + sample.fwdZ * 6.5,
      radiusM: 1.2,
    };

    // Step 4 seconds with obstacle present: shuttle must enter yield_blocked and smoothly decelerate to 0
    let sawYieldBlocked = false;
    let reachedStopSpeed = false;
    let etaAtStopStart = 0;
    let etaAfterWaiting = 0;

    for (let step = 0; step < 4 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 11.0, obstaclePositions: [blocker] });
      const s = sim.getShuttle("shuttle_green_1")!;
      expect(Number.isFinite(s.speedMs)).toBe(true);
      expect(Number.isFinite(s.position[0])).toBe(true);
      expect(Number.isFinite(s.position[1])).toBe(true);
      expect(s.speedMs).toBeGreaterThanOrEqual(0);
      expect(s.speedMs).toBeLessThanOrEqual(21.0);

      if (s.phase === "yield_blocked") {
        sawYieldBlocked = true;
      }
      if (s.phase === "yield_blocked" && s.speedMs === 0) {
        if (!reachedStopSpeed) {
          reachedStopSpeed = true;
          etaAtStopStart = s.etaToNextStopSec;
        }
        etaAfterWaiting = s.etaToNextStopSec;
      }
    }

    expect(sawYieldBlocked).toBe(true);
    expect(reachedStopSpeed).toBe(true);
    const stalledState = sim.getShuttle("shuttle_green_1")!;
    expect(stalledState.phase).toBe("yield_blocked");
    expect(stalledState.speedMs).toBe(0);
    expect(stalledState.blockedDurationSec).toBeGreaterThan(2.5);
    expect(stalledState.recoveryCount).toBe(0);

    // While stalled, ETA does NOT fake-count down to 0
    expect(etaAtStopStart).toBeGreaterThan(3.0);
    expect(etaAfterWaiting).toBeGreaterThan(3.0);

    // Continue stepping past the 6s blocked threshold so bounded recovery triggers and clears the obstacle
    let maxRecoverySpeed = 0;
    let sawRecoveryActive = false;
    const distanceBeforeRecovery = stalledState.routeDistanceM;

    for (let step = 0; step < 8 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 11.0, obstaclePositions: [blocker] });
      const s = sim.getShuttle("shuttle_green_1")!;
      expect(Number.isFinite(s.speedMs)).toBe(true);
      expect(Number.isFinite(s.position[0])).toBe(true);
      expect(Number.isFinite(s.position[1])).toBe(true);
      expect(Number.isFinite(s.yawRad)).toBe(true);
      expect(s.speedMs).toBeGreaterThanOrEqual(0);
      expect(s.speedMs).toBeLessThanOrEqual(21.0);

      if (s.recoveryActive) {
        sawRecoveryActive = true;
        if (s.speedMs > maxRecoverySpeed) {
          maxRecoverySpeed = s.speedMs;
        }
      }
    }

    const afterRecovery = sim.getShuttle("shuttle_green_1")!;
    expect(sawRecoveryActive).toBe(true);
    expect(afterRecovery.recoveryCount).toBeGreaterThanOrEqual(1);
    // Recovery creep speed is strictly bounded (<= 3.0 m/s, zero runaway velocity)
    expect(maxRecoverySpeed).toBeGreaterThan(0.5);
    expect(maxRecoverySpeed).toBeLessThanOrEqual(3.05);
    // Shuttle made real forward progress past the static blocker
    expect(afterRecovery.routeDistanceM).toBeGreaterThan(distanceBeforeRecovery + 6.0);
  });

  it("computes live ETA directly from actual shuttle distance and motion rather than a decoupled static timer", () => {
    const sim = new CampusShuttleSystem({ enableAmbientQueues: false });

    // Wait until shuttle_green_1 departs stop 0 and cruises toward stop 1 (Jinnah Auditorium)
    for (let step = 0; step < 12 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 12.5 });
      const s = sim.getShuttle("shuttle_green_1")!;
      if (s.currentStopIndex === 0 && s.nextStopIndex === 1 && s.phase === "cruising") {
        break;
      }
    }

    const t0 = sim.getShuttle("shuttle_green_1")!;
    const hud0 = sim.getServiceHudSnapshot(294.0, 174.0); // standing at Jinnah Auditorium Stop
    expect(hud0.nearestStopId).toBe("stop_jinnah_auditorium");
    expect(hud0.nextShuttleId).toBe("shuttle_green_1");
    expect(hud0.nextShuttleEtaSec).toBeCloseTo(t0.etaToNextStopSec, 1);

    // Advance 3 seconds of unobstructed cruising: distance shrinks AND ETA drops in lockstep
    for (let step = 0; step < 3 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 12.5 });
    }
    const t1 = sim.getShuttle("shuttle_green_1")!;
    expect(t1.distanceToNextStopM).toBeLessThan(t0.distanceToNextStopM - 20);
    expect(t1.etaToNextStopSec).toBeLessThan(t0.etaToNextStopSec - 1.5);

    // Block shuttle for 2 seconds: actual distance stops shrinking, so ETA stays elevated above a naive -2s countdown
    const sample = sim.sampleRouteAt(t1.routeDistanceM, 0);
    const blocker: ShuttleObstacle = {
      x: t1.position[0] + sample.fwdX * 5.0,
      z: t1.position[1] + sample.fwdZ * 5.0,
      radiusM: 1.0,
    };
    for (let step = 0; step < 2 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 12.5, obstaclePositions: [blocker] });
    }
    const tBlocked = sim.getShuttle("shuttle_green_1")!;
    expect(tBlocked.phase).toBe("yield_blocked");
    expect(tBlocked.etaToNextStopSec).toBeGreaterThan(t1.etaToNextStopSec);

    // Verify all phases are valid union values and zero-dt / NaN-dt calls are safe no-ops
    const validPhases: ReadonlySet<ShuttlePhase> = new Set([
      "cruising",
      "approaching_stop",
      "boarding",
      "departing",
      "yield_blocked",
    ]);
    sim.step(0, { timeOfDayHours: 12.5 });
    sim.step(-1, { timeOfDayHours: 12.5 });
    sim.step(Number.NaN, { timeOfDayHours: Number.NaN });
    for (const s of sim.getShuttles()) {
      expect(validPhases.has(s.phase)).toBe(true);
      expect(Number.isFinite(s.position[0])).toBe(true);
      expect(Number.isFinite(s.position[1])).toBe(true);
      expect(Number.isFinite(s.etaToNextStopSec)).toBe(true);
    }
  });

  it("matches predicted stop ETA and arriving shuttle ID against actual simulated arrivals across all 6 stops", () => {
    const sim = new CampusShuttleSystem();
    const initialStops = sim.getStops();
    const firstArrivals = new Map<number, { shuttleId: string; simSec: number }>();
    const prevPhases = new Map<string, ShuttlePhase>();

    for (let step = 0; step < 90 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 10.0 });
      for (const s of sim.getShuttles()) {
        const prev = prevPhases.get(s.id);
        if (s.phase === "boarding" && prev !== "boarding" && s.dockedStopIndex !== null) {
          if (!firstArrivals.has(s.dockedStopIndex)) {
            firstArrivals.set(s.dockedStopIndex, {
              shuttleId: s.id,
              simSec: sim.getSimTimeSec(),
            });
          }
        }
        prevPhases.set(s.id, s.phase);
      }
    }

    for (const stop of initialStops) {
      const actual = firstArrivals.get(stop.index);
      expect(actual).toBeDefined();
      expect(actual!.shuttleId).toBe(stop.nextShuttleId);
      expect(Math.abs(stop.nextArrivalEtaSec - actual!.simSec)).toBeLessThan(1.5);
    }
  });

  it("allows boarding during slow approaching_stop or departing (< 1.2 m/s) and rejects when >= 1.2 m/s", () => {
    const sim = new CampusShuttleSystem({ enableAmbientQueues: false });

    // Advance until shuttle_green_1 finishes stop 0 boarding and begins slow departing (< 1.2 m/s)
    let sawSlowDeparting = false;
    for (let step = 0; step < 15 * 60; step++) {
      sim.step(DT, { timeOfDayHours: 9.0 });
      const s1 = sim.getShuttle("shuttle_green_1")!;
      if (s1.phase === "departing" && s1.speedMs > 0 && s1.speedMs < 1.2) {
        sawSlowDeparting = true;
        const boardable = sim.findBoardableShuttle(s1.position[0], s1.position[1], 9);
        expect(boardable).not.toBeNull();
        expect(boardable!.shuttle.id).toBe("shuttle_green_1");
        const res = sim.boardPlayer("shuttle_green_1");
        expect(res.ok).toBe(true);
        expect(res.seatIndex).toBe(0);
        break;
      }
    }
    expect(sawSlowDeparting).toBe(true);
  });

  it("produces bit-for-bit deterministic simulation state across identical runs", () => {
    const runA = new CampusShuttleSystem({ seed: 2026 });
    const runB = new CampusShuttleSystem({ seed: 2026 });

    for (let step = 0; step < 60 * 60; step++) {
      runA.step(DT, { timeOfDayHours: 8.75 });
      runB.step(DT, { timeOfDayHours: 8.75 });
    }

    expect(runA.getShuttles()).toEqual(runB.getShuttles());
    expect(runA.getStops()).toEqual(runB.getStops());
    expect(runA.getServiceHudSnapshot(240.0, 294.5)).toEqual(
      runB.getServiceHudSnapshot(240.0, 294.5)
    );
  });
});
