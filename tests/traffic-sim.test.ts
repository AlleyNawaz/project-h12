import { describe, expect, it } from "vitest";
import {
  ALL_TRAFFIC_STOP_REASONS,
  DEFAULT_OFFSCREEN_DISTANCE_M,
  KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS,
  TrafficSimulation,
  compileLane,
  computeSignedLeftOffset,
  createDefaultH12TrafficNetwork,
  getTrafficArchetypeSpec,
  isPointInKnowledgeCommonsArrivalBay,
  sampleCompiledLane,
  type JunctionNode,
  type ParkingBay,
  type TrafficLane,
  type TrafficNetwork,
  type TrafficParkingPhase,
} from "../packages/gameplay/src/traffic/TrafficSimulation";

const STEP_DT = 1 / 60;

function dist2D(a: readonly [number, number], b: readonly [number, number]): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

describe("TrafficSimulation — Road Graph & Left-Hand Pakistani Lanes (TR-01)", () => {
  it("builds a valid default H-12 spine network covering Scholar Ave, Knowledge Commons, Civic Hall, and Indus Loop", () => {
    const net = createDefaultH12TrafficNetwork();
    const laneIds = new Set(net.lanes.map((l) => l.id));
    const junctionIds = new Set(net.junctions.map((j) => j.id));

    expect(net.lanes.length).toBeGreaterThanOrEqual(8);
    expect(net.junctions.length).toBeGreaterThanOrEqual(4);
    expect(net.parkingBays.length).toBeGreaterThanOrEqual(4);

    // Verify all four named H-12 spine corridors exist
    const allLaneNames = net.lanes.map((l) => l.name.toLowerCase()).join(" | ");
    expect(allLaneNames).toContain("scholar avenue");
    expect(allLaneNames).toContain("knowledge commons");
    expect(allLaneNames).toContain("civic hall");
    expect(allLaneNames).toContain("indus loop");

    // Verify speed limits (8..12 m/s), positive Pakistani left-hand offset, crossings, stop lines & graph integrity
    let totalCrossings = 0;
    for (const lane of net.lanes) {
      expect(lane.speedLimitMs).toBeGreaterThanOrEqual(8);
      expect(lane.speedLimitMs).toBeLessThanOrEqual(12);
      expect(lane.leftHandOffsetM).toBeGreaterThan(0);
      expect(lane.points.length).toBeGreaterThanOrEqual(2);
      expect(lane.nextLaneIds.length).toBeGreaterThanOrEqual(1);
      for (const nextId of lane.nextLaneIds) {
        expect(laneIds.has(nextId)).toBe(true);
      }
      if (lane.junctionId) {
        expect(junctionIds.has(lane.junctionId)).toBe(true);
        expect(lane.stopLineDistanceM).toBeDefined();
      }
      totalCrossings += lane.crossingZones?.length ?? 0;
    }
    expect(totalCrossings).toBeGreaterThanOrEqual(6);

    for (const bay of net.parkingBays) {
      expect(laneIds.has(bay.laneId)).toBe(true);
      expect(bay.occupiedByVehicleId).toBeNull();
      expect(bay.clearanceRadiusM).toBeGreaterThan(2);
    }
  });

  it("places and drives vehicles strictly on the Pakistani left-hand side across every default H-12 lane", () => {
    const net = createDefaultH12TrafficNetwork();
    const sim = new TrafficSimulation(net);

    for (const lane of net.lanes) {
      const veh = sim.spawnVehicle({
        id: `probe_${lane.id}`,
        laneId: lane.id,
        distanceAlongLaneM: 20,
        speedMs: 6,
      });
      const compiled = compileLane(lane);
      const signedLeft = computeSignedLeftOffset(
        compiled,
        veh.distanceAlongLaneM,
        veh.position[0],
        veh.position[1]
      );
      expect(signedLeft).toBeCloseTo(lane.leftHandOffsetM, 4);
      expect(signedLeft).toBeGreaterThan(1.0);
    }

    // Verify opposing directions on Scholar Avenue occupy opposite sides of the centerline
    const eb = sim.getVehicle("probe_lane_scholar_ave_eb")!;
    const wb = sim.getVehicle("probe_lane_scholar_ave_wb")!;
    const ebCompiled = sim.getCompiledLane("lane_scholar_ave_eb")!;
    // Sample Scholar Ave EB centerline at midpoint & compare lateral position of EB vs WB cars at same centerline point
    const midCenter = sampleCompiledLane(ebCompiled, ebCompiled.totalLengthM * 0.5, 0);
    const ebSample = sampleCompiledLane(ebCompiled, ebCompiled.totalLengthM * 0.5);
    const wbCompiled = sim.getCompiledLane("lane_scholar_ave_wb")!;
    const wbSample = sampleCompiledLane(wbCompiled, wbCompiled.totalLengthM * 0.5);

    const ebSide =
      (ebSample.x - midCenter.centerX) * midCenter.leftX +
      (ebSample.z - midCenter.centerZ) * midCenter.leftZ;
    const wbSide =
      (wbSample.x - midCenter.centerX) * midCenter.leftX +
      (wbSample.z - midCenter.centerZ) * midCenter.leftZ;

    expect(ebSide).toBeGreaterThan(1.5);
    expect(wbSide).toBeLessThan(-1.5);
    expect(Math.hypot(ebSample.x - wbSample.x, ebSample.z - wbSample.z)).toBeGreaterThan(3.5);
    expect(eb.riderVisible).toBe(true);
    expect(wb.riderVisible).toBe(true);

    // Step for 4 seconds and confirm every active vehicle maintains positive Pakistani left-hand offset
    for (let i = 0; i < 240; i++) {
      sim.step(STEP_DT, { pedestrians: [] });
    }
    for (const v of sim.getVehicles()) {
      const compiled = sim.getCompiledLane(v.laneId)!;
      const offset = computeSignedLeftOffset(
        compiled,
        v.distanceAlongLaneM,
        v.position[0],
        v.position[1]
      );
      expect(offset).toBeCloseTo(compiled.lane.leftHandOffsetM, 3);
      expect(Number.isFinite(v.position[0])).toBe(true);
      expect(Number.isFinite(v.position[1])).toBe(true);
    }
  });

  it("runs the default H-12 multi-archetype fleet smoothly without overlaps or NaNs", () => {
    const sim = new TrafficSimulation();
    const fleet = sim.spawnDefaultH12Fleet(10);
    expect(fleet.length).toBe(10);

    for (let tick = 0; tick < 600; tick++) {
      sim.step(STEP_DT, { pedestrians: [], streetLightsOn: tick >= 300 });
    }

    const diag = sim.getDiagnostics();
    expect(diag.totalVehicles).toBe(10);
    expect(diag.movingCount).toBeGreaterThanOrEqual(6);

    for (const v of sim.getVehicles()) {
      expect(Number.isFinite(v.position[0])).toBe(true);
      expect(Number.isFinite(v.position[1])).toBe(true);
      expect(Number.isFinite(v.speedMs)).toBe(true);
      expect(v.headlightsOn).toBe(true);
      expect(v.riderVisible).toBe(true);
    }
  });

  it("keeps every default H-12 lane, left-hand offset, parking bay, and roaming fleet strictly outside the Knowledge Commons arrival bay (GAME-01 / T041)", () => {
    const net = createDefaultH12TrafficNetwork();
    const parkedSedanPos: [number, number] = [216, 304];
    const playerSpawnPos: [number, number] = [224.43, 311.2];

    // Protected Knowledge Commons arrival bay covers X:[210..227], Z:[297..316] (including X:[212..226], Z:[299..315])
    expect(KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.minX).toBeLessThanOrEqual(212);
    expect(KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.maxX).toBeGreaterThanOrEqual(226);
    expect(KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.minZ).toBeLessThanOrEqual(299);
    expect(KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.maxZ).toBeGreaterThanOrEqual(315);

    const outerCorridorLaneIds = new Set([
      "lane_kc_loop_southbound",
      "lane_kc_south_crescent_wb",
      "lane_civic_connector_sw",
    ]);

    for (const lane of net.lanes) {
      const compiled = compileLane(lane);
      const stepM = 0.25;
      for (let d = 0; d <= compiled.totalLengthM; d += stepM) {
        const pose = sampleCompiledLane(compiled, d);

        // Zero centerline or Pakistani left-hand offset points may enter the arrival bay
        expect(isPointInKnowledgeCommonsArrivalBay(pose.centerX, pose.centerZ)).toBe(false);
        expect(isPointInKnowledgeCommonsArrivalBay(pose.x, pose.z)).toBe(false);

        // Verify outer campus avenue containment for Knowledge Commons & Civic connector lanes
        if (outerCorridorLaneIds.has(lane.id)) {
          const centerOnOuterAvenue =
            pose.centerZ >= 324 || pose.centerX <= 202 || pose.centerZ <= 276;
          const offsetOnOuterAvenue =
            pose.z >= 324 || pose.x <= 202 || pose.z <= 276;
          expect(centerOnOuterAvenue).toBe(true);
          expect(offsetOnOuterAvenue).toBe(true);
        }
      }
    }

    // Curbside parking bays must also stay completely outside the Knowledge Commons arrival bay
    for (const bay of net.parkingBays) {
      const [bx, bz] = bay.position;
      expect(isPointInKnowledgeCommonsArrivalBay(bx, bz)).toBe(false);
      expect(dist2D(bay.position, parkedSedanPos)).toBeGreaterThan(15);
      expect(dist2D(bay.position, playerSpawnPos)).toBeGreaterThan(15);
    }

    // Simulate full 10-vehicle H-12 fleet for 30 seconds at 60 Hz and confirm zero vehicles invade the arrival bay
    const sim = new TrafficSimulation(net);
    sim.spawnDefaultH12Fleet(10);
    for (let tick = 0; tick < 30 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [] });
      for (const veh of sim.getVehicles()) {
        expect(isPointInKnowledgeCommonsArrivalBay(veh.position[0], veh.position[1])).toBe(false);
        expect(dist2D(veh.position, parkedSedanPos)).toBeGreaterThan(10);
        expect(dist2D(veh.position, playerSpawnPos)).toBeGreaterThan(10);
      }
    }

    const diag = sim.getDiagnostics();
    expect(diag.totalVehicles).toBe(10);
    expect(diag.movingCount).toBeGreaterThanOrEqual(6);
  });
});

describe("TrafficSimulation — Smooth Car-Following & Lead-Gap Preservation (TR-02, TR-08)", () => {
  it("preserves safe lead gap with bounded deceleration and zero overlap when platoon brakes", () => {
    const laneA: TrafficLane = {
      id: "lane_straight_a",
      name: "Test Boulevard A",
      points: [
        [0, 0],
        [140, 0],
      ],
      speedLimitMs: 11,
      leftHandOffsetM: 1.7,
      nextLaneIds: ["lane_straight_b"],
      priority: 2,
      crossingZones: [{ id: "cz_end", distanceAlongLaneM: 110, halfWidthM: 3 }],
      stopLineDistanceM: 104,
    };
    const laneB: TrafficLane = {
      id: "lane_straight_b",
      name: "Test Boulevard B",
      points: [
        [140, 0],
        [280, 0],
      ],
      speedLimitMs: 11,
      leftHandOffsetM: 1.7,
      nextLaneIds: ["lane_straight_a"],
      priority: 2,
    };

    const sim = new TrafficSimulation({ lanes: [laneA, laneB], junctions: [], parkingBays: [] });
    const spec = getTrafficArchetypeSpec("sedan");
    const minPhysicalCenterDist = spec.lengthM + 0.95;

    // 4-car platoon cruising fast toward a crossing that becomes occupied
    sim.spawnVehicle({ id: "car_1", archetype: "sedan", laneId: "lane_straight_a", distanceAlongLaneM: 60, speedMs: 10.5 });
    sim.spawnVehicle({ id: "car_2", archetype: "sedan", laneId: "lane_straight_a", distanceAlongLaneM: 46, speedMs: 10.5 });
    sim.spawnVehicle({ id: "car_3", archetype: "sedan", laneId: "lane_straight_a", distanceAlongLaneM: 32, speedMs: 10.5 });
    sim.spawnVehicle({ id: "car_4", archetype: "sedan", laneId: "lane_straight_a", distanceAlongLaneM: 18, speedMs: 10.5 });

    // Pedestrian enters crossing at (110, -1.7) right on the left-hand lane
    let sawLeadVehicleReason = false;
    let maxAbsDecel = 0;

    for (let tick = 0; tick < 900; tick++) {
      const pedestrianPresent = tick < 420;
      sim.step(STEP_DT, {
        pedestrians: pedestrianPresent ? [{ x: 110, z: -1.7 }] : [],
      });

      const v1 = sim.getVehicle("car_1")!;
      const v2 = sim.getVehicle("car_2")!;
      const v3 = sim.getVehicle("car_3")!;
      const v4 = sim.getVehicle("car_4")!;

      const pairs: Array<[typeof v1, typeof v1]> = [
        [v1, v2],
        [v2, v3],
        [v3, v4],
      ];
      for (const [lead, follower] of pairs) {
        const d = dist2D(lead.position, follower.position);
        expect(d).toBeGreaterThan(minPhysicalCenterDist);
        if (follower.stopReason === "lead_vehicle") {
          sawLeadVehicleReason = true;
        }
        maxAbsDecel = Math.max(maxAbsDecel, -follower.accelerationMs2);
      }
    }

    expect(sawLeadVehicleReason).toBe(true);
    // Deceleration remains physically bounded
    expect(maxAbsDecel).toBeLessThanOrEqual(spec.maxBrakeDecelMs2 + 0.6);

    // After pedestrian clears and vehicles cross into lane_straight_b, all 4 are moving freely
    for (const id of ["car_1", "car_2", "car_3", "car_4"]) {
      expect(sim.getVehicle(id)!.speedMs).toBeGreaterThan(4.0);
    }
  });
});

describe("TrafficSimulation — Pedestrian Crossing Yield & FIFO Queue Draining (TR-03, A40, A42)", () => {
  it("stops approaching vehicles cleanly ahead of stop line, builds queue, holds safely, and drains FIFO when clear", () => {
    const lane: TrafficLane = {
      id: "lane_crosswalk",
      name: "Knowledge Commons Crossing Lane",
      points: [
        [0, 0],
        [150, 0],
      ],
      speedLimitMs: 9.0,
      leftHandOffsetM: 1.6,
      stopLineDistanceM: 52,
      nextLaneIds: ["lane_crosswalk"],
      priority: 2,
      crossingZones: [{ id: "cz_kc", distanceAlongLaneM: 58, halfWidthM: 3.0 }],
    };

    const sim = new TrafficSimulation({ lanes: [lane], junctions: [], parkingBays: [] });
    const halfLen = getTrafficArchetypeSpec("sedan").lengthM * 0.5;

    sim.spawnVehicle({ id: "q1", archetype: "sedan", laneId: "lane_crosswalk", distanceAlongLaneM: 22, speedMs: 8.5 });
    sim.spawnVehicle({ id: "q2", archetype: "sedan", laneId: "lane_crosswalk", distanceAlongLaneM: 11, speedMs: 8.5 });
    sim.spawnVehicle({ id: "q3", archetype: "sedan", laneId: "lane_crosswalk", distanceAlongLaneM: 1, speedMs: 8.5 });

    // Hold pedestrian inside crossing for 15 seconds (> deadlock threshold 12s to verify yield is never overridden)
    for (let tick = 0; tick < 15 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [{ x: 58, z: -1.6 }] });
    }

    const q1 = sim.getVehicle("q1")!;
    const q2 = sim.getVehicle("q2")!;
    const q3 = sim.getVehicle("q3")!;
    const diagStopped = sim.getDiagnostics();

    // Lead vehicle stopped cleanly before stop line with pedestrian_crossing reason
    expect(q1.speedMs).toBeLessThan(0.1);
    expect(q1.distanceAlongLaneM + halfLen).toBeLessThanOrEqual(52.05);
    expect(q1.stopReason).toBe("pedestrian_crossing");
    expect(q1.braking).toBe(true);

    // Followers queued cleanly behind q1 with zero overlap
    expect(q2.speedMs).toBeLessThan(0.1);
    expect(q3.speedMs).toBeLessThan(0.1);
    expect(q2.stopReason).toBe("lead_vehicle");
    expect(q3.stopReason).toBe("lead_vehicle");
    expect(q1.distanceAlongLaneM - q2.distanceAlongLaneM).toBeGreaterThan(5.0);
    expect(q2.distanceAlongLaneM - q3.distanceAlongLaneM).toBeGreaterThan(5.0);

    // Diagnostics confirm queue length and zero false deadlock triggers on pedestrian yield
    expect(diagStopped.maxQueueLength).toBe(3);
    expect(diagStopped.stopReasonCounts.pedestrian_crossing).toBe(1);
    expect(diagStopped.stopReasonCounts.lead_vehicle).toBe(2);
    expect(diagStopped.deadlockCount).toBe(0);

    // Now clear the pedestrian and track FIFO crossing order past s = 62 m
    const crossOrder: string[] = [];
    for (let tick = 0; tick < 12 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [] });
      for (const id of ["q1", "q2", "q3"]) {
        if (!crossOrder.includes(id) && sim.getVehicle(id)!.distanceAlongLaneM > 62) {
          crossOrder.push(id);
        }
      }
    }

    expect(crossOrder).toEqual(["q1", "q2", "q3"]);
    for (const id of ["q1", "q2", "q3"]) {
      const v = sim.getVehicle(id)!;
      expect(v.speedMs).toBeGreaterThan(4.0);
      expect(v.stopReason).toBe("none");
    }
  });

  it("also yields cleanly when an on-foot player occupies a crossing zone", () => {
    const lane: TrafficLane = {
      id: "lane_player_cz",
      name: "Plaza Crosswalk",
      points: [
        [0, 0],
        [100, 0],
      ],
      speedLimitMs: 8.5,
      leftHandOffsetM: 1.6,
      stopLineDistanceM: 44,
      nextLaneIds: ["lane_player_cz"],
      priority: 2,
      crossingZones: [{ id: "cz_plaza", distanceAlongLaneM: 50, halfWidthM: 3.0 }],
    };

    const sim = new TrafficSimulation({ lanes: [lane], junctions: [], parkingBays: [] });
    sim.spawnVehicle({ id: "v_yield", laneId: "lane_player_cz", distanceAlongLaneM: 12, speedMs: 8.0 });

    for (let tick = 0; tick < 6 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: [50, -1.6],
        playerRadiusM: 0.55,
        playerOccupiedVehicleId: null,
      });
    }

    const v = sim.getVehicle("v_yield")!;
    const halfLen = getTrafficArchetypeSpec("sedan").lengthM * 0.5;
    expect(v.speedMs).toBeLessThan(0.1);
    expect(v.distanceAlongLaneM + halfLen).toBeLessThanOrEqual(44.05);
    expect(v.stopReason).toBe("pedestrian_crossing");
  });
});

describe("TrafficSimulation — Junction Priority, Reservation & Blocked Exit Prevention (TR-03, A41)", () => {
  function buildCrossJunctionNetwork(): TrafficNetwork {
    const junction: JunctionNode = {
      id: "jnc_main",
      center: [60, 60],
      radiusM: 10,
      capacity: 1,
    };
    const lanes: TrafficLane[] = [
      {
        id: "lane_west_in",
        name: "West Approach (Major)",
        points: [
          [0, 60],
          [60, 60],
        ],
        speedLimitMs: 9.5,
        leftHandOffsetM: 1.6,
        stopLineDistanceM: 48,
        nextLaneIds: ["lane_east_out"],
        junctionId: "jnc_main",
        priority: 3,
      },
      {
        id: "lane_east_out",
        name: "East Exit",
        points: [
          [60, 60],
          [140, 60],
        ],
        speedLimitMs: 9.5,
        leftHandOffsetM: 1.6,
        nextLaneIds: ["lane_east_out"],
        priority: 3,
      },
      {
        id: "lane_north_in",
        name: "North Approach (Minor)",
        points: [
          [60, 0],
          [60, 60],
        ],
        speedLimitMs: 8.5,
        leftHandOffsetM: 1.6,
        stopLineDistanceM: 48,
        nextLaneIds: ["lane_south_out"],
        junctionId: "jnc_main",
        priority: 1,
      },
      {
        id: "lane_south_out",
        name: "South Exit",
        points: [
          [60, 60],
          [60, 140],
        ],
        speedLimitMs: 8.5,
        leftHandOffsetM: 1.6,
        nextLaneIds: ["lane_south_out"],
        priority: 1,
      },
    ];
    return { lanes, junctions: [junction], parkingBays: [] };
  }

  it("refuses junction entry when exit lane is blocked, preventing box-junction gridlock", () => {
    const sim = new TrafficSimulation(buildCrossJunctionNetwork());
    const halfLen = getTrafficArchetypeSpec("sedan").lengthM * 0.5;

    sim.spawnVehicle({
      id: "approach_car",
      laneId: "lane_west_in",
      distanceAlongLaneM: 18,
      speedMs: 8.5,
    });

    // Block the entry of lane_east_out right after the junction at (64, 58.4)
    const exitBlocker = [{ x: 64, z: 58.4, radiusM: 2.2 }];

    for (let tick = 0; tick < 6 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [], blockedZones: exitBlocker });
    }

    const car = sim.getVehicle("approach_car")!;
    expect(car.laneId).toBe("lane_west_in");
    expect(car.distanceAlongLaneM + halfLen).toBeLessThanOrEqual(48.05);
    expect(car.speedMs).toBeLessThan(0.1);
    expect(car.stopReason).toBe("junction_exit_blocked");
    expect(sim.getJunctionReservationOwners("jnc_main")).toEqual([]);

    // Clear the exit block -> car enters junction cleanly and exits onto lane_east_out
    for (let tick = 0; tick < 6 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [], blockedZones: [] });
    }

    const clearedCar = sim.getVehicle("approach_car")!;
    expect(clearedCar.laneId).toBe("lane_east_out");
    expect(clearedCar.distanceAlongLaneM).toBeGreaterThan(15);
    expect(clearedCar.speedMs).toBeGreaterThan(4.0);
    expect(sim.getJunctionReservationOwners("jnc_main")).toEqual([]);
  });

  it("enforces exclusive junction reservation ownership and priority yield between conflicting approaches", () => {
    const sim = new TrafficSimulation(buildCrossJunctionNetwork());
    const halfLen = getTrafficArchetypeSpec("sedan").lengthM * 0.5;

    // Both approach junction together; major west approach has higher priority (3 vs 1)
    sim.spawnVehicle({
      id: "major_car",
      laneId: "lane_west_in",
      distanceAlongLaneM: 34,
      speedMs: 6.5,
    });
    sim.spawnVehicle({
      id: "minor_car",
      laneId: "lane_north_in",
      distanceAlongLaneM: 34,
      speedMs: 6.5,
    });

    let sawMinorReservedYield = false;
    let majorEnteredFirst = false;

    for (let tick = 0; tick < 10 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [] });
      const major = sim.getVehicle("major_car")!;
      const minor = sim.getVehicle("minor_car")!;
      const owners = sim.getJunctionReservationOwners("jnc_main");

      // Capacity 1 junction must NEVER be simultaneously owned by both vehicles
      expect(owners.length).toBeLessThanOrEqual(1);

      if (major.laneId === "lane_east_out" && minor.laneId === "lane_north_in") {
        majorEnteredFirst = true;
      }
      if (minor.stopReason === "junction_reserved") {
        sawMinorReservedYield = true;
        expect(minor.reservationOwner).toBe("major_car");
        expect(minor.distanceAlongLaneM + halfLen).toBeLessThanOrEqual(48.1);
      }
    }

    expect(majorEnteredFirst).toBe(true);
    expect(sawMinorReservedYield).toBe(true);

    // After major clears, minor acquires reservation and exits smoothly onto lane_south_out
    expect(sim.getVehicle("major_car")!.laneId).toBe("lane_east_out");
    expect(sim.getVehicle("minor_car")!.laneId).toBe("lane_south_out");
    expect(sim.getJunctionReservationOwners("jnc_main")).toEqual([]);
  });
});

describe("TrafficSimulation — Deadlock Detection & Explainable Recovery (TR-03, TR-12, A42)", () => {
  it("recovers a mutual junction exit deadlock via alternate-lane reroute without teleporting near the player", () => {
    const net: TrafficNetwork = {
      junctions: [
        { id: "j1", center: [14, 0], radiusM: 4, capacity: 1 },
        { id: "j2", center: [0, 0], radiusM: 4, capacity: 1 },
      ],
      lanes: [
        {
          id: "loop_a",
          name: "Loop A",
          points: [
            [0, 0],
            [14, 0],
          ],
          speedLimitMs: 8.5,
          leftHandOffsetM: 1.5,
          stopLineDistanceM: 11,
          nextLaneIds: ["loop_b", "escape_a"],
          junctionId: "j1",
          priority: 2,
        },
        {
          id: "loop_b",
          name: "Loop B",
          points: [
            [14, 0],
            [0, 0],
          ],
          speedLimitMs: 8.5,
          leftHandOffsetM: 1.5,
          stopLineDistanceM: 11,
          nextLaneIds: ["loop_a"],
          junctionId: "j2",
          priority: 1,
        },
        {
          id: "escape_a",
          name: "Alternate Legal Exit",
          points: [
            [14, 0],
            [80, 0],
          ],
          speedLimitMs: 9.0,
          leftHandOffsetM: 1.5,
          nextLaneIds: ["escape_a"],
          priority: 2,
        },
      ],
      parkingBays: [],
    };

    const sim = new TrafficSimulation(net, { deadlockThresholdSec: 12.0 });
    sim.spawnVehicle({
      id: "dlk_a",
      laneId: "loop_a",
      distanceAlongLaneM: 7.5,
      speedMs: 0,
      plannedNextLaneId: "loop_b",
    });
    sim.spawnVehicle({
      id: "dlk_b",
      laneId: "loop_b",
      distanceAlongLaneM: 7.5,
      speedMs: 0,
      plannedNextLaneId: "loop_a",
    });

    // Player is watching right beside the junction (~12 m away)
    const watcherPlayerPos: [number, number] = [7, 12];
    let prevPosA = sim.getVehicle("dlk_a")!.position;
    let prevPosB = sim.getVehicle("dlk_b")!.position;
    let maxJumpM = 0;

    // Step 18 seconds at 60 Hz
    for (let tick = 0; tick < 18 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [], playerPosition: watcherPlayerPos });
      const currA = sim.getVehicle("dlk_a")!;
      const currB = sim.getVehicle("dlk_b")!;
      maxJumpM = Math.max(maxJumpM, dist2D(prevPosA, currA.position), dist2D(prevPosB, currB.position));
      prevPosA = currA.position;
      prevPosB = currB.position;
    }

    const log = sim.getDeadlockLog();
    const diag = sim.getDiagnostics();
    expect(log.length).toBeGreaterThanOrEqual(1);
    expect(diag.deadlockCount).toBe(log.length);

    const entry = log[0]!;
    expect(entry.action).toBe("reroute_alternate_exit");
    expect(entry.previousNextLaneId).toBe("loop_b");
    expect(entry.newNextLaneId).toBe("escape_a");
    expect(entry.teleported).toBe(false);
    expect(entry.playerDistanceM).not.toBeNull();
    expect(entry.playerDistanceM!).toBeLessThan(25);
    expect(entry.involvedVehicleIds).toContain("dlk_a");
    expect(entry.involvedVehicleIds).toContain("dlk_b");

    // Zero teleportation near player (max single 1/60s step < 0.35 m)
    expect(maxJumpM).toBeLessThan(0.35);

    // dlk_a rerouted cleanly onto escape_a and both vehicles are now moving freely
    const finalA = sim.getVehicle("dlk_a")!;
    const finalB = sim.getVehicle("dlk_b")!;
    expect(finalA.replanCount).toBeGreaterThanOrEqual(1);
    expect(finalA.laneId).toBe("escape_a");
    expect(finalA.speedMs).toBeGreaterThan(3.0);
    expect(finalB.speedMs).toBeGreaterThan(2.0);
  });

  it("resolves a mutual deadlock with zero alternate exits via controlled yield & courtesy creep without teleporting", () => {
    const net: TrafficNetwork = {
      junctions: [
        { id: "j1", center: [14, 0], radiusM: 4, capacity: 1 },
        { id: "j2", center: [0, 0], radiusM: 4, capacity: 1 },
      ],
      lanes: [
        {
          id: "tight_1",
          name: "Tight Loop 1",
          points: [
            [0, 0],
            [14, 0],
          ],
          speedLimitMs: 8.5,
          leftHandOffsetM: 1.5,
          stopLineDistanceM: 11,
          nextLaneIds: ["tight_2"],
          junctionId: "j1",
          priority: 3,
        },
        {
          id: "tight_2",
          name: "Tight Loop 2",
          points: [
            [14, 0],
            [0, 0],
          ],
          speedLimitMs: 8.5,
          leftHandOffsetM: 1.5,
          stopLineDistanceM: 11,
          nextLaneIds: ["tight_1"],
          junctionId: "j2",
          priority: 1,
        },
      ],
      parkingBays: [],
    };

    const sim = new TrafficSimulation(net, { deadlockThresholdSec: 12.0 });
    sim.spawnVehicle({ id: "major_stuck", laneId: "tight_1", distanceAlongLaneM: 7.5, speedMs: 0 });
    sim.spawnVehicle({ id: "minor_stuck", laneId: "tight_2", distanceAlongLaneM: 7.5, speedMs: 0 });

    const playerPos: [number, number] = [7, 10];
    let prevMajor = sim.getVehicle("major_stuck")!.position;
    let prevMinor = sim.getVehicle("minor_stuck")!.position;
    let maxStepDisp = 0;
    let majorMovedPastDeadlock = false;

    for (let tick = 0; tick < 18 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [], playerPosition: playerPos });
      const maj = sim.getVehicle("major_stuck")!;
      const min = sim.getVehicle("minor_stuck")!;
      maxStepDisp = Math.max(
        maxStepDisp,
        dist2D(prevMajor, maj.position),
        dist2D(prevMinor, min.position)
      );
      prevMajor = maj.position;
      prevMinor = min.position;
      if (maj.laneId === "tight_2") {
        majorMovedPastDeadlock = true;
      }
    }

    const log = sim.getDeadlockLog();
    expect(log.length).toBeGreaterThanOrEqual(1);
    expect(["courtesy_creep", "yield_lower_priority_reservation"]).toContain(log[0]!.action);
    expect(log[0]!.teleported).toBe(false);
    expect(maxStepDisp).toBeLessThan(0.35);
    expect(majorMovedPastDeadlock).toBe(true);
    expect(sim.getVehicle("major_stuck")!.replanCount + sim.getVehicle("minor_stuck")!.replanCount).toBeGreaterThanOrEqual(1);
  });

  it("yields a stalled junction reservation holder so conflicting traffic can clear (yield_lower_priority_reservation)", () => {
    const net: TrafficNetwork = {
      junctions: [{ id: "j_shared", center: [50, 50], radiusM: 8, capacity: 1 }],
      lanes: [
        {
          id: "in_minor",
          name: "Minor Approach",
          points: [
            [0, 50],
            [50, 50],
          ],
          speedLimitMs: 8.5,
          leftHandOffsetM: 1.5,
          stopLineDistanceM: 42,
          nextLaneIds: ["out_blocked"],
          junctionId: "j_shared",
          priority: 1,
        },
        {
          id: "out_blocked",
          name: "Blocked Exit",
          points: [
            [50, 50],
            [110, 50],
          ],
          speedLimitMs: 8.5,
          leftHandOffsetM: 1.5,
          nextLaneIds: ["out_blocked"],
          priority: 1,
        },
        {
          id: "in_major",
          name: "Major Approach",
          points: [
            [50, 0],
            [50, 50],
          ],
          speedLimitMs: 9.0,
          leftHandOffsetM: 1.5,
          stopLineDistanceM: 42,
          nextLaneIds: ["out_clear"],
          junctionId: "j_shared",
          priority: 3,
        },
        {
          id: "out_clear",
          name: "Clear Exit",
          points: [
            [50, 50],
            [50, 120],
          ],
          speedLimitMs: 9.0,
          leftHandOffsetM: 1.5,
          nextLaneIds: ["out_clear"],
          priority: 3,
        },
      ],
      parkingBays: [],
    };

    const sim = new TrafficSimulation(net, { deadlockThresholdSec: 12.0 });
    // Minor vehicle enters junction first when exit is momentarily clear, then stalls inside junction radius behind an obstruction on out_blocked
    sim.spawnVehicle({ id: "minor_holder", laneId: "in_minor", distanceAlongLaneM: 36, speedMs: 6.5 });
    for (let tick = 0; tick < 1.2 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [] });
    }
    expect(sim.getJunctionReservationOwners("j_shared")).toEqual(["minor_holder"]);

    // Now major vehicle arrives while minor_holder stalls at the start of out_blocked (still within j_shared radius 8m, clear of southbound x=51.5)
    sim.spawnVehicle({ id: "major_waiter", laneId: "in_major", distanceAlongLaneM: 28, speedMs: 6.0 });
    const stallObstacle = [{ x: 60.5, z: 48.5, radiusM: 1.2 }];

    for (let tick = 0; tick < 22 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: [35, 35],
        blockedZones: stallObstacle,
      });
    }

    const log = sim.getDeadlockLog();
    expect(log.length).toBeGreaterThanOrEqual(1);
    expect(log[0]!.action).toBe("yield_lower_priority_reservation");
    expect(log[0]!.teleported).toBe(false);
    expect(sim.getVehicle("minor_holder")!.replanCount).toBeGreaterThanOrEqual(1);
    // Once minor_holder yielded its stalled reservation, major_waiter cleared the junction onto out_clear
    expect(sim.getVehicle("major_waiter")!.laneId).toBe("out_clear");
    expect(sim.getVehicle("major_waiter")!.speedMs).toBeGreaterThan(3.0);
  });
});

describe("TrafficSimulation — Curbside Parking Bay Lifecycle & Clearance Enforcement (TR-04, A43)", () => {
  it("executes approach -> align -> stop -> parked -> departure -> driving while enforcing bay and merge clearance", () => {
    const lane: TrafficLane = {
      id: "lane_curb",
      name: "Knowledge Commons Curb Lane",
      points: [
        [0, 0],
        [140, 0],
      ],
      speedLimitMs: 8.5,
      leftHandOffsetM: 1.6,
      nextLaneIds: ["lane_curb"],
      priority: 2,
    };

    const bay: ParkingBay = {
      id: "bay_test_1",
      position: [46, -4.3],
      yawRad: Math.PI / 2,
      laneId: "lane_curb",
      approachDistanceM: 40,
      clearanceRadiusM: 3.4,
      occupiedByVehicleId: null,
    };

    const sim = new TrafficSimulation({ lanes: [lane], junctions: [], parkingBays: [bay] });
    sim.spawnVehicle({
      id: "parker_1",
      archetype: "sedan",
      laneId: "lane_curb",
      distanceAlongLaneM: 8,
      speedMs: 6.5,
      targetParkingBayId: "bay_test_1",
    });

    const observedPhases: TrafficParkingPhase[] = ["driving"];
    const recordPhase = (phase: TrafficParkingPhase) => {
      if (observedPhases[observedPhases.length - 1] !== phase) {
        observedPhases.push(phase);
      }
    };

    // Phase 1: Block the bay with the player so parker MUST hold at approach with parking_clearance
    let sawBayClearanceHold = false;
    for (let tick = 0; tick < 8 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: [46, -4.3],
        playerRadiusM: 0.6,
      });
      const v = sim.getVehicle("parker_1")!;
      recordPhase(v.parkingPhase);
      if (v.stopReason === "parking_clearance" && v.parkingPhase === "approach") {
        sawBayClearanceHold = true;
      }
      // Must NOT claim bay or enter align while player is inside bay clearance radius
      expect(v.parkingPhase).not.toBe("align");
      expect(v.parkingPhase).not.toBe("parked");
    }
    expect(sawBayClearanceHold).toBe(true);
    expect(sim.getParkingBay("bay_test_1")!.occupiedByVehicleId).toBeNull();
    expect(sim.getVehicle("parker_1")!.turnSignal).toBe("left");

    // Phase 2: Move player clear of bay -> vehicle completes approach -> align -> stop -> parked
    for (let tick = 0; tick < 10 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [], playerPosition: [0, 30] });
      recordPhase(sim.getVehicle("parker_1")!.parkingPhase);
    }

    const parked = sim.getVehicle("parker_1")!;
    expect(parked.parkingPhase).toBe("parked");
    expect(parked.speedMs).toBe(0);
    expect(parked.stopReason).toBe("parked");
    expect(parked.riderVisible).toBe(false);
    expect(dist2D(parked.position, bay.position)).toBeLessThan(0.15);
    expect(sim.getParkingBay("bay_test_1")!.occupiedByVehicleId).toBe("parker_1");

    // Phase 3: Request departure while a blockedZone occupies the merge corridor -> holds parking_clearance
    expect(sim.requestDeparture("parker_1")).toBe(true);
    let sawDepartureClearanceHold = false;
    for (let tick = 0; tick < 3 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: [0, 30],
        blockedZones: [{ x: 49, z: -1.6, radiusM: 2.5 }],
      });
      const v = sim.getVehicle("parker_1")!;
      recordPhase(v.parkingPhase);
      if (v.parkingPhase === "departure" && v.stopReason === "parking_clearance") {
        sawDepartureClearanceHold = true;
      }
      expect(v.parkingPhase).toBe("departure");
      expect(v.turnSignal).toBe("right");
      expect(v.riderVisible).toBe(true);
    }
    expect(sawDepartureClearanceHold).toBe(true);

    // Phase 4: Clear merge corridor -> vehicle merges cleanly back onto lane and resumes driving
    for (let tick = 0; tick < 8 * 60; tick++) {
      sim.step(STEP_DT, { pedestrians: [], playerPosition: [0, 30] });
      recordPhase(sim.getVehicle("parker_1")!.parkingPhase);
    }

    const resumed = sim.getVehicle("parker_1")!;
    expect(resumed.parkingPhase).toBe("driving");
    expect(resumed.targetParkingBayId).toBeNull();
    expect(resumed.speedMs).toBeGreaterThan(3.0);
    expect(resumed.riderVisible).toBe(true);
    expect(sim.getParkingBay("bay_test_1")!.occupiedByVehicleId).toBeNull();

    // Verify complete lifecycle sequence was executed in strict order
    expect(observedPhases).toEqual([
      "driving",
      "approach",
      "align",
      "stop",
      "parked",
      "departure",
      "driving",
    ]);
  });
});

describe("TrafficSimulation — Offscreen Continuity, Occupancy Protection & Diagnostics (TR-09, TR-12, A54)", () => {
  it("advances offscreen vehicles coarsely without despawning/teleporting and NEVER despawns or overwrites player-occupied vehicles", () => {
    const sim = new TrafficSimulation();
    const playerPos: [number, number] = [224, 311];

    // Spawn 1 nearby vehicle, 1 far AI offscreen vehicle (> 220m), and 2 far player-occupied vehicles
    sim.spawnVehicle({
      id: "near_ai",
      laneId: "lane_kc_loop_southbound",
      distanceAlongLaneM: 20,
      speedMs: 6.0,
    });
    const farStart = sim.spawnVehicle({
      id: "far_ai",
      laneId: "lane_scholar_ave_eb",
      distanceAlongLaneM: 10,
      speedMs: 8.0,
    });
    const pinnedOccupied = sim.spawnVehicle({
      id: "player_bike",
      archetype: "motorcycle",
      laneId: "lane_scholar_ave_wb",
      distanceAlongLaneM: 180,
      speedMs: 0,
      playerOccupied: true,
    });
    const ctxOccupied = sim.spawnVehicle({
      id: "player_sedan_ctx",
      archetype: "sedan",
      laneId: "lane_indus_outer_north_wb",
      distanceAlongLaneM: 250,
      speedMs: 0,
    });

    expect(dist2D(farStart.position, playerPos)).toBeGreaterThan(DEFAULT_OFFSCREEN_DISTANCE_M);
    expect(dist2D(pinnedOccupied.position, playerPos)).toBeGreaterThan(DEFAULT_OFFSCREEN_DISTANCE_M);

    const pinnedStartPos = [...pinnedOccupied.position];
    const ctxStartPos = [...ctxOccupied.position];
    let prevFarPos = farStart.position;
    let maxFarTickJump = 0;

    for (let tick = 0; tick < 8 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: playerPos,
        playerOccupiedVehicleId: "player_sedan_ctx",
        streetLightsOn: true,
      });
      const currFar = sim.getVehicle("far_ai")!;
      maxFarTickJump = Math.max(maxFarTickJump, dist2D(prevFarPos, currFar.position));
      prevFarPos = currFar.position;
    }

    // Far AI vehicle remained present, flagged offscreen, advanced smoothly without teleporting
    const farEnd = sim.getVehicle("far_ai")!;
    expect(farEnd.offscreen).toBe(true);
    expect(farEnd.distanceAlongLaneM).toBeGreaterThan(farStart.distanceAlongLaneM + 30);
    expect(maxFarTickJump).toBeLessThan(0.5);

    // Player-occupied vehicles were NEVER overwritten by AI steering and keep visible rider
    const pinnedAfter = sim.getVehicle("player_bike")!;
    const ctxAfter = sim.getVehicle("player_sedan_ctx")!;
    expect(pinnedAfter.playerOccupied).toBe(true);
    expect(pinnedAfter.riderVisible).toBe(true);
    expect(pinnedAfter.position).toEqual(pinnedStartPos);
    expect(ctxAfter.playerOccupied).toBe(true);
    expect(ctxAfter.riderVisible).toBe(true);
    expect(ctxAfter.position).toEqual(ctxStartPos);

    // Direct despawn refuses player-occupied vehicles
    expect(sim.despawnVehicle("player_bike")).toBe(false);
    expect(sim.despawnVehicle("player_sedan_ctx")).toBe(false);

    // Offscreen sweep culls regular far AI beyond threshold while strictly protecting player-occupied vehicles
    const sweep = sim.sweepOffscreen(playerPos, {
      maxDistanceM: DEFAULT_OFFSCREEN_DISTANCE_M,
      playerOccupiedVehicleId: "player_sedan_ctx",
    });
    expect(sweep.despawnedIds).toContain("far_ai");
    expect(sweep.despawnedIds).not.toContain("near_ai");
    expect(sweep.despawnedIds).not.toContain("player_bike");
    expect(sweep.despawnedIds).not.toContain("player_sedan_ctx");
    expect(sweep.protectedIds).toContain("player_bike");
    expect(sweep.protectedIds).toContain("player_sedan_ctx");

    expect(sim.getVehicle("player_bike")).not.toBeNull();
    expect(sim.getVehicle("player_sedan_ctx")).not.toBeNull();
    expect(sim.getVehicle("near_ai")).not.toBeNull();

    // Diagnostics contract check (TR-12)
    const diag = sim.getDiagnostics();
    expect(diag.totalVehicles).toBe(3);
    expect(diag.vehicles.length).toBe(3);
    for (const reason of ALL_TRAFFIC_STOP_REASONS) {
      expect(typeof diag.stopReasonCounts[reason]).toBe("number");
    }
    const reasonSum = Object.values(diag.stopReasonCounts).reduce((a, b) => a + b, 0);
    expect(reasonSum).toBe(diag.totalVehicles);
  });

  it("stops safely for a player standing directly in a travel lane outside crossings (player_obstacle)", () => {
    const lane: TrafficLane = {
      id: "lane_plaza_open",
      name: "Open Plaza Boulevard",
      points: [
        [0, 0],
        [100, 0],
      ],
      speedLimitMs: 9.0,
      leftHandOffsetM: 1.6,
      nextLaneIds: ["lane_plaza_open"],
      priority: 2,
    };
    const sim = new TrafficSimulation({ lanes: [lane], junctions: [], parkingBays: [] });
    sim.spawnVehicle({ id: "car_obs", laneId: "lane_plaza_open", distanceAlongLaneM: 10, speedMs: 8.5 });

    // Player stands directly in the left-hand lane at (45, -1.6)
    for (let tick = 0; tick < 6 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: [45, -1.6],
        playerRadiusM: 0.6,
      });
    }

    const stopped = sim.getVehicle("car_obs")!;
    expect(stopped.speedMs).toBeLessThan(0.1);
    expect(stopped.stopReason).toBe("player_obstacle");
    expect(stopped.position[0]).toBeLessThan(43.0);

    // Player steps out of the lane -> vehicle smoothly resumes
    for (let tick = 0; tick < 4 * 60; tick++) {
      sim.step(STEP_DT, {
        pedestrians: [],
        playerPosition: [45, -10.0],
        playerRadiusM: 0.6,
      });
    }
    const resumed = sim.getVehicle("car_obs")!;
    expect(resumed.speedMs).toBeGreaterThan(4.0);
    expect(resumed.stopReason).toBe("none");
  });

  it("is 100% deterministic across runs and handles coarse or non-positive dt safely", () => {
    const runScenario = () => {
      const sim = new TrafficSimulation(createDefaultH12TrafficNetwork(), { seed: 4242 });
      sim.spawnDefaultH12Fleet(8);
      // Verify invalid/zero dt values are clean no-ops
      sim.step(0, { pedestrians: [] });
      sim.step(-0.5, { pedestrians: [] });
      sim.step(Number.NaN, { pedestrians: [] });

      for (let tick = 0; tick < 300; tick++) {
        sim.step(STEP_DT, {
          pedestrians: [{ x: 210, z: 270 }],
          playerPosition: [224, 311],
          streetLightsOn: tick > 150,
        });
      }
      return {
        vehicles: sim.getVehicles(),
        diag: sim.getDiagnostics(),
      };
    };

    const runA = runScenario();
    const runB = runScenario();
    expect(runA).toEqual(runB);

    // Verify coarse dt (0.5 s) sub-steps accurately without overshooting a crossing stop line
    const lane: TrafficLane = {
      id: "lane_coarse",
      name: "Coarse Step Test Lane",
      points: [
        [0, 0],
        [120, 0],
      ],
      speedLimitMs: 10,
      leftHandOffsetM: 1.6,
      stopLineDistanceM: 48,
      nextLaneIds: ["lane_coarse"],
      priority: 2,
      crossingZones: [{ id: "cz_coarse", distanceAlongLaneM: 54, halfWidthM: 3 }],
    };
    const coarseSim = new TrafficSimulation({ lanes: [lane], junctions: [], parkingBays: [] });
    coarseSim.spawnVehicle({ id: "v_coarse", laneId: "lane_coarse", distanceAlongLaneM: 10, speedMs: 9.5 });
    for (let i = 0; i < 14; i++) {
      coarseSim.step(0.5, { pedestrians: [{ x: 54, z: -1.6 }] });
    }
    const v = coarseSim.getVehicle("v_coarse")!;
    const halfLen = getTrafficArchetypeSpec("sedan").lengthM * 0.5;
    expect(v.speedMs).toBeLessThan(0.1);
    expect(v.distanceAlongLaneM + halfLen).toBeLessThanOrEqual(48.05);
    expect(v.stopReason).toBe("pedestrian_crossing");
  });
});
