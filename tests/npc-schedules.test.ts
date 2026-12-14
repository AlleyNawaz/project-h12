import { describe, expect, it } from "vitest";
import {
  CAFETERIA_SEAT_SPOTS,
  CAMPUS_ACTIVITY_ANCHORS,
  CAMPUS_SPINE_BOUNDS,
  CampusScheduleSystem,
  LOD_MID_RADIUS_M,
  LOD_NEAR_RADIUS_M,
  PLAYER_GAZE_ATTENTION_DURATION_SEC,
  PLAYER_GAZE_COOLDOWN_SEC,
  PLAYER_GAZE_RANGE_M,
  PLAYER_PERSONAL_SPACING_M,
  RAIN_SHELTER_THRESHOLD,
  STUDENT_HEIGHT_SCALE_RANGE,
  STUCK_RECOVERY_THRESHOLD_SEC,
  classifyStudentLodTier,
  resolveScheduleWindow,
  type CampusObstacle,
  type StudentActivity,
  type StudentGreetingEvent,
} from "../packages/gameplay/src/campus/CampusScheduleSystem";
import {
  FOOD_MENU_ITEMS,
  FOOD_STALLS,
  findNearestFoodStall,
  getMenuForStall,
  purchaseMenuItem,
} from "../packages/gameplay/src/campus/FoodStallEconomy";
import {
  DistrictStreamingGuard,
  FICTIONAL_DISTRICTS,
  MAX_WEATHER_BRAKING_MULTIPLIER,
  MAX_WEATHER_GRIP_MULTIPLIER,
  MIN_WEATHER_ACCEL_MULTIPLIER,
  MIN_WEATHER_GRIP_MULTIPLIER,
  computeWeatherGripModifier,
  getStreamingTileId,
  isActionAllowedAt,
  resolveDistrictAt,
  type StreamingPreloadRequest,
} from "../packages/gameplay/src/campus/DistrictPolicy";

const VALID_NON_COMBAT_ACTIVITIES = new Set<StudentActivity>([
  "commuting",
  "class_change",
  "lecture_dwell",
  "library_study",
  "cafeteria_queue",
  "cafeteria_seated",
  "society_noticeboard",
  "sports_pickup",
  "sheltering_rain",
  "conversing",
  "yielding",
]);

describe("CampusScheduleSystem", () => {
  it("initializes 24 deterministic adult students (ages 19-26) and all required spine anchors", () => {
    const sysA = new CampusScheduleSystem({ initialTimeOfDayHours: 8.3 });
    const sysB = new CampusScheduleSystem({ initialTimeOfDayHours: 8.3 });

    const agentsA = sysA.getAgents();
    const agentsB = sysB.getAgents();

    expect(agentsA).toHaveLength(24);
    expect(agentsA.map((a) => a.id)).toEqual(agentsB.map((a) => a.id));
    expect(agentsA.map((a) => a.position)).toEqual(agentsB.map((a) => a.position));

    const modelKeys = new Set<string>();
    const outfitStyles = new Set<string>();
    const socialGroups = new Set<string>();

    for (let i = 0; i < agentsA.length; i += 1) {
      const agent = agentsA[i]!;
      expect(agent.id).toBe(`stu_${String(i + 1).padStart(2, "0")}`);
      expect(agent.age).toBeGreaterThanOrEqual(19);
      expect(agent.age).toBeLessThanOrEqual(26);
      expect(agent.greetingCooldownSec).toBeGreaterThanOrEqual(20);
      expect(agent.peacefulOnly).toBe(true);
      expect(VALID_NON_COMBAT_ACTIVITIES.has(agent.activity)).toBe(true);
      modelKeys.add(agent.modelKey);
      outfitStyles.add(agent.outfitStyle);
      socialGroups.add(agent.socialGroupId);
    }

    expect(modelKeys.size).toBeGreaterThanOrEqual(6);
    expect(outfitStyles.size).toBeGreaterThanOrEqual(12);
    expect(socialGroups.size).toBeGreaterThanOrEqual(4);

    const anchorKinds = new Set(CAMPUS_ACTIVITY_ANCHORS.map((a) => a.kind));
    expect(anchorKinds).toEqual(
      new Set([
        "academic_commons",
        "library_frontage",
        "cafeteria_courtyard",
        "society_plaza",
        "sports_lawn",
        "transit_stop",
        "rain_shelter",
      ])
    );
    expect(CAFETERIA_SEAT_SPOTS).toHaveLength(6);
    expect(CAMPUS_SPINE_BOUNDS).toEqual({ minX: 160, maxX: 270, minZ: -170, maxZ: 340 });
  });

  it("uses verified public NUST venue labels and includes diverse Pakistani & international exchange students without nearby clones (M22, M25)", () => {
    const anchorLabels = CAMPUS_ACTIVITY_ANCHORS.map((a) => a.label);
    const joinedLabels = anchorLabels.join("\n");

    for (const legacy of [
      "Knowledge Commons",
      "Civic Hall",
      "Concordia Commons",
      "Concordia Pavilion",
      "Concordia West",
      "Athletics Sports Lawn",
    ]) {
      expect(joinedLabels).not.toContain(legacy);
    }
    for (const label of anchorLabels) {
      expect(label).not.toContain("\u2014");
    }

    for (const verifiedLandmark of [
      "NUST Central Library",
      "NUST Main Office",
      "Jinnah Auditorium",
      "Concordia 1",
      "Concordia 2",
      "SEECS",
      "SADA",
      "Sports Complex",
      "NUST Medical Centre",
    ]) {
      expect(joinedLabels).toContain(verifiedLandmark);
    }

    const system = new CampusScheduleSystem({ initialTimeOfDayHours: 17.1 });
    const agents = system.getAgents();

    const names = new Set(agents.map((a) => a.name));
    const hometowns = new Set(agents.map((a) => a.hometown));
    const outfits = new Set(agents.map((a) => a.outfitStyle));
    const heightScales = new Set(agents.map((a) => a.heightScale));
    const exchangeStudents = agents.filter((a) => a.isExchangeStudent);
    const pakistaniStudents = agents.filter((a) => !a.isExchangeStudent);

    expect(names.size).toBe(24);
    expect(outfits.size).toBe(24);
    expect(heightScales.size).toBeGreaterThanOrEqual(10);
    expect(exchangeStudents.length).toBeGreaterThanOrEqual(4);
    expect(pakistaniStudents.length).toBeGreaterThanOrEqual(16);

    for (const city of ["Lahore", "Karachi", "Quetta", "Gilgit", "Peshawar", "Multan", "Islamabad"]) {
      expect(hometowns.has(city)).toBe(true);
    }
    for (const intlCity of ["Kuala Lumpur", "Nairobi", "Ankara"]) {
      expect(hometowns.has(intlCity)).toBe(true);
    }

    for (const agent of agents) {
      expect(agent.heightScale).toBeGreaterThanOrEqual(STUDENT_HEIGHT_SCALE_RANGE.min);
      expect(agent.heightScale).toBeLessThanOrEqual(STUDENT_HEIGHT_SCALE_RANGE.max);
      expect(agent.academicSchool.length).toBeGreaterThanOrEqual(3);
    }

    // Focal 8 opening-plaza students have completely distinct modelKeys, outfits, and non-identical heights (M22-T04)
    const focalEight = agents.slice(0, 8);
    expect(new Set(focalEight.map((a) => a.modelKey)).size).toBe(8);
    expect(new Set(focalEight.map((a) => a.outfitStyle)).size).toBe(8);
    expect(new Set(focalEight.map((a) => a.heightScale)).size).toBe(8);
    expect(focalEight.some((a) => a.isExchangeStudent)).toBe(true);
  });

  it("populates the 08:00-09:00 class-change window with >= 12 visible students across >= 4 distinct activities on the focal spine (NP-13)", () => {
    const playerPos: [number, number] = [224, 311];
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 8.35,
      initialPlayerPos: playerPos,
    });

    for (let i = 0; i < 15; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.35,
        rainIntensity: 0,
        playerPos,
      });
    }

    const spineSummary = system.getSpineSummary(playerPos);
    expect(spineSummary.visibleCount).toBeGreaterThanOrEqual(12);
    expect(spineSummary.distinctActivities).toBeGreaterThanOrEqual(4);
    expect(spineSummary.shelteringCount).toBe(0);
    expect(spineSummary.stuckReplanTotal).toBe(0);

    // Even inside tight near-LOD sightline (65 m), the focal plaza remains lively
    const nearSummary = system.getSpineSummary(playerPos, LOD_NEAR_RADIUS_M);
    expect(nearSummary.visibleCount).toBeGreaterThanOrEqual(12);
    expect(nearSummary.distinctActivities).toBeGreaterThanOrEqual(4);
  });

  it("resolves all 6 simulation-time schedule windows and transitions smoothly without teleports (NP-06, NP-07)", () => {
    expect(resolveScheduleWindow(8.2)).toBe("morning_commute");
    expect(resolveScheduleWindow(10.5)).toBe("morning_lectures");
    expect(resolveScheduleWindow(13.2)).toBe("lunch_rush");
    expect(resolveScheduleWindow(15.5)).toBe("afternoon_campus");
    expect(resolveScheduleWindow(18.5)).toBe("golden_hour_promenade");
    expect(resolveScheduleWindow(22.0)).toBe("quiet_evening");
    expect(resolveScheduleWindow(6.5)).toBe("quiet_evening");

    const system = new CampusScheduleSystem({ initialTimeOfDayHours: 8.8 });
    const playerPos: [number, number] = [224, 311];

    const beforePositions = new Map(
      system.getAgents().map((a) => [a.id, [a.position[0], a.position[1]] as const])
    );

    // Transition smoothly into 09:00-12:30 morning lectures
    const dt = 0.1;
    system.step(dt, {
      timeOfDayHours: 9.5,
      rainIntensity: 0,
      playerPos,
    });

    expect(system.getScheduleWindow()).toBe("morning_lectures");
    for (const agent of system.getAgents()) {
      const prev = beforePositions.get(agent.id)!;
      const moved = Math.hypot(agent.position[0] - prev[0], agent.position[1] - prev[1]);
      expect(moved).toBeLessThanOrEqual(2.5 * dt + 0.01);
    }

    const lectureDwellers = system
      .getAgents()
      .filter((a) => a.activity === "lecture_dwell");
    expect(lectureDwellers.length).toBeGreaterThanOrEqual(8);
    for (const dweller of lectureDwellers) {
      expect(dweller.entranceFadeAlpha).toBeLessThan(1.0);
      expect(dweller.entranceFadeAlpha).toBeGreaterThanOrEqual(0.35);
    }
  });

  it("enforces strictly exclusive cafeteria seat reservations during lunch rush and seat rotation (WO-04)", () => {
    const system = new CampusScheduleSystem({ initialTimeOfDayHours: 13.0 });
    const playerPos: [number, number] = [224, 311];

    const assertZeroDoubleBooking = () => {
      const heldSeats = new Map<string, string>();
      for (const agent of system.getAgents()) {
        if (agent.seatReservationId !== null) {
          expect(heldSeats.has(agent.seatReservationId)).toBe(false);
          heldSeats.set(agent.seatReservationId, agent.id);
        }
      }
      expect(heldSeats.size).toBeLessThanOrEqual(CAFETERIA_SEAT_SPOTS.length);
      return heldSeats;
    };

    const initialSeats = assertZeroDoubleBooking();
    expect(initialSeats.size).toBe(6);

    // Explicit double-booking attempt against an occupied seat is rejected
    const queuedStudent = system
      .getAgents()
      .find((a) => a.activity === "cafeteria_queue")!;
    expect(queuedStudent).toBeDefined();
    expect(system.tryReserveSeat(queuedStudent.id, "cafe_seat_01")).toBeNull();
    expect(system.tryReserveSeat(queuedStudent.id)).toBeNull();

    const firstSeatedId = initialSeats.get("cafe_seat_01")!;

    // Step across lunch meal completion so seated diners rotate cleanly to queued students
    for (let i = 0; i < 450; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 13.15,
        rainIntensity: 0,
        playerPos,
      });
      assertZeroDoubleBooking();
    }

    // First seated diner finished and released seat; another student took over cleanly
    const reservationsAfter = system.getSeatReservations();
    expect(reservationsAfter.cafe_seat_01).not.toBe(firstSeatedId);
    expect(reservationsAfter.cafe_seat_01).not.toBeNull();
  });

  it("shifts outdoor students smoothly toward covered shelters during rain without deleting or teleporting pedestrians (WO-05, A30)", () => {
    const playerPos: [number, number] = [224, 311];
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 15.2,
      initialRainIntensity: 0,
      initialPlayerPos: playerPos,
    });

    const initialCount = system.getAgents().length;
    expect(initialCount).toBe(24);

    const shelterPoints = CAMPUS_ACTIVITY_ANCHORS.filter(
      (a) => a.kind === "rain_shelter" || a.kind === "cafeteria_courtyard"
    ).map((a) => a.position);

    const nearestShelterDist = (pos: readonly [number, number]): number =>
      Math.min(...shelterPoints.map((s) => Math.hypot(pos[0] - s[0], pos[1] - s[1])));

    const outdoorBeforeRain = system
      .getAgents()
      .filter((a) => a.activity !== "cafeteria_seated")
      .map((a) => ({ id: a.id, dist: nearestShelterDist(a.position) }));

    // Trigger monsoon rain above RAIN_SHELTER_THRESHOLD (0.45)
    const dt = 0.1;
    let maxSingleStepMoveM = 0;

    for (let tick = 0; tick < 180; tick += 1) {
      const prevMap = new Map(
        system.getAgents().map((a) => [a.id, [a.position[0], a.position[1]] as const])
      );
      system.step(dt, {
        timeOfDayHours: 15.2,
        rainIntensity: Math.max(RAIN_SHELTER_THRESHOLD + 0.35, 0.8),
        playerPos,
      });

      // Never delete pedestrians during rain
      expect(system.getAgents()).toHaveLength(initialCount);

      for (const agent of system.getAgents()) {
        const prev = prevMap.get(agent.id)!;
        const stepDist = Math.hypot(agent.position[0] - prev[0], agent.position[1] - prev[1]);
        if (stepDist > maxSingleStepMoveM) {
          maxSingleStepMoveM = stepDist;
        }
      }
    }

    // Normal walking speed only; zero teleportation
    expect(maxSingleStepMoveM).toBeLessThanOrEqual(2.0 * dt + 0.02);
    expect(system.isRaining()).toBe(true);

    const summary = system.getSpineSummary(playerPos);
    expect(summary.shelteringCount).toBeGreaterThanOrEqual(12);

    // Outdoor students made measurable progress toward covered shelters
    let movedCloserCount = 0;
    for (const entry of outdoorBeforeRain) {
      const current = system.getAgentById(entry.id)!;
      const nowDist = nearestShelterDist(current.position);
      if (nowDist < entry.dist - 0.5 || nowDist <= 6.5) {
        movedCloserCount += 1;
      }
    }
    expect(movedCloserCount).toBeGreaterThanOrEqual(18);

    // Rain clears -> students resume regular scheduled activities
    system.step(0.1, {
      timeOfDayHours: 15.3,
      rainIntensity: 0,
      playerPos,
    });
    expect(system.isRaining()).toBe(false);
    const shelteringAfterClear = system
      .getAgents()
      .filter((a) => a.activity === "sheltering_rain");
    expect(shelteringAfterClear).toHaveLength(0);
  });

  it("maintains >= 1.35 m player personal spacing, polite gaze within 3.5 m, and >= 20 s greeting cooldown (NP-09, A29)", () => {
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 8.3,
      initialPlayerPos: [250, 320],
    });

    const targetAgent = system.getAgentById("stu_18")!;
    // Place player 2.0 m away (inside 3.5 m gaze/greeting range, outside 1.35 m personal space)
    const playerPos: [number, number] = [
      targetAgent.position[0] + 2.0,
      targetAgent.position[1],
    ];

    const receivedGreetings: StudentGreetingEvent[] = [];

    // Run 15 seconds (150 ticks at 0.1s): expect at most 1 greeting from stu_18 (never spammed)
    for (let i = 0; i < 150; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos,
        onGreeting: (evt) => {
          if (evt.agentId === targetAgent.id) {
            receivedGreetings.push(evt);
          }
        },
      });
    }

    expect(receivedGreetings).toHaveLength(1);
    expect(receivedGreetings[0]!.greetingLine).not.toContain("—");

    // Verify polite gaze oriented toward player within 3.5 m
    const distToPlayer = Math.hypot(
      playerPos[0] - targetAgent.position[0],
      playerPos[1] - targetAgent.position[1]
    );
    expect(distToPlayer).toBeLessThanOrEqual(PLAYER_GAZE_RANGE_M);
    const expectedYaw = Math.atan2(
      playerPos[0] - targetAgent.position[0],
      playerPos[1] - targetAgent.position[1]
    );
    const yawError = Math.abs(
      Math.atan2(
        Math.sin(targetAgent.gazeYawRad - expectedYaw),
        Math.cos(targetAgent.gazeYawRad - expectedYaw)
      )
    );
    expect(yawError).toBeLessThan(0.25);

    // Advance past greetingCooldownSec (24 s total elapsed > 24 s) -> allows second greeting
    for (let i = 0; i < 120; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos,
        onGreeting: (evt) => {
          if (evt.agentId === targetAgent.id) {
            receivedGreetings.push(evt);
          }
        },
      });
    }
    expect(receivedGreetings).toHaveLength(2);
    expect(
      receivedGreetings[1]!.simTimeSec - receivedGreetings[0]!.simTimeSec
    ).toBeGreaterThanOrEqual(20);

    // Step player directly inside an unseated walking agent's space -> agent preserves >= 1.35 m spacing
    const walker = system.getAgentById("stu_01")!;
    const crowdedPos: [number, number] = [walker.position[0] + 0.4, walker.position[1]];
    for (let i = 0; i < 30; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos: crowdedPos,
      });
    }
    const spacingAfter = Math.hypot(
      walker.position[0] - crowdedPos[0],
      walker.position[1] - crowdedPos[1]
    );
    expect(spacingAfter).toBeGreaterThanOrEqual(PLAYER_PERSONAL_SPACING_M - 0.02);
  });

  it("yields cleanly when active traffic approaches a walking student", () => {
    const system = new CampusScheduleSystem({ initialTimeOfDayHours: 8.3 });
    const walker = system.getAgentById("stu_01")!;
    system.assignWalkTarget(walker.id, [walker.position[0], walker.position[1] - 25], "class_change");

    const trafficAhead: [number, number] = [walker.position[0], walker.position[1] - 3.0];
    system.step(0.1, {
      timeOfDayHours: 8.3,
      rainIntensity: 0,
      playerPos: [224, 311],
      activeTrafficPositions: [trafficAhead],
    });

    expect(walker.activity).toBe("yielding");
    expect(walker.speedMs).toBe(0);
  });

  it("performs narrow-path mutual yielding between oncoming students without deadlocking (NP-08)", () => {
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 8.3,
      initialPlayerPos: [250, 325],
    });
    const stuA = system.getAgentById("stu_01")!;
    const stuB = system.getAgentById("stu_02")!;

    // Place stu_01 and stu_02 face-to-face on a narrow spine path
    stuA.position = [220.0, 290.0];
    stuA.yawRad = 0; // heading +Z
    stuB.position = [220.0, 293.0];
    stuB.yawRad = Math.PI; // heading -Z

    system.assignWalkTarget(stuA.id, [220.0, 304.0], "class_change");
    system.assignWalkTarget(stuB.id, [220.0, 280.0], "class_change");

    let observedYield = false;
    for (let i = 0; i < 120; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos: [250, 325],
      });
      if (stuA.activity === "yielding" || stuB.activity === "yielding") {
        observedYield = true;
      }
    }

    expect(observedYield).toBe(true);
    // Both students successfully pass each other and reach near their targets
    expect(stuA.position[1]).toBeGreaterThan(298.0);
    expect(stuB.position[1]).toBeLessThan(286.0);
    expect(stuA.stuckReplanCount).toBe(0);
    expect(stuB.stuckReplanCount).toBe(0);
  });

  it("runs deterministically across a full 6-window daily cycle with afternoon sports pickup and zero NaN or seat conflicts", () => {
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 8.2,
      initialPlayerPos: [224, 311],
    });
    const cycleHours = [8.5, 10.5, 13.0, 15.5, 18.5, 22.0, 8.3];
    let sawAfternoonSports = false;

    for (const hour of cycleHours) {
      for (let i = 0; i < 20; i += 1) {
        system.step(0.1, {
          timeOfDayHours: hour,
          rainIntensity: 0,
          playerPos: [224, 311],
        });
      }

      const seats = new Set<string>();
      for (const agent of system.getAgents()) {
        expect(Number.isFinite(agent.position[0])).toBe(true);
        expect(Number.isFinite(agent.position[1])).toBe(true);
        expect(Number.isFinite(agent.yawRad)).toBe(true);
        expect(Number.isFinite(agent.speedMs)).toBe(true);
        if (agent.seatReservationId) {
          expect(seats.has(agent.seatReservationId)).toBe(false);
          seats.add(agent.seatReservationId);
        }
      }

      if (hour === 15.5) {
        const sportsCount = system
          .getAgents()
          .filter((a) => a.activity === "sports_pickup").length;
        if (sportsCount >= 4) {
          sawAfternoonSports = true;
        }
      }
    }

    expect(sawAfternoonSports).toBe(true);
  });

  it("triggers 10-second stuck recovery, replans to a reachable fallback waypoint, and logs structured stuck events (NP-08, A28)", () => {
    const system = new CampusScheduleSystem({ initialTimeOfDayHours: 8.3 });
    const walker = system.getAgentById("stu_01")!;
    const startX = walker.position[0];
    const startZ = walker.position[1];

    // Command walker due north (-Z) into an inescapable wide barricade wall
    system.assignWalkTarget(walker.id, [startX, startZ - 30], "class_change");

    const barricade: CampusObstacle = {
      kind: "box",
      id: "test_barricade_north",
      minX: startX - 18,
      maxX: startX + 18,
      minZ: startZ - 2.6,
      maxZ: startZ - 0.6,
    };
    system.setObstacles([barricade]);

    const playerPos: [number, number] = [250, 325];

    // Step 9.5 seconds: blocked at barricade, not yet replanned
    for (let i = 0; i < 95; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos,
      });
    }
    expect(walker.stuckReplanCount).toBe(0);
    expect(walker.blockedDurationSec).toBeGreaterThanOrEqual(8.5);
    expect(walker.blockedDurationSec).toBeLessThan(STUCK_RECOVERY_THRESHOLD_SEC);

    // Step across the 10-second threshold: automatic replan triggers
    const collectedStuckEvents = [];
    for (let i = 0; i < 20; i += 1) {
      const res = system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos,
      });
      collectedStuckEvents.push(...res.stuckEvents);
    }

    const walkerEvents = collectedStuckEvents.filter((e) => e.agentId === walker.id);
    expect(walkerEvents.length).toBeGreaterThanOrEqual(1);
    expect(walker.stuckReplanCount).toBeGreaterThanOrEqual(1);
    expect(system.getStuckEventLog().some((e) => e.agentId === walker.id)).toBe(true);
    expect(system.getSpineSummary(playerPos).stuckReplanTotal).toBeGreaterThanOrEqual(1);

    const firstEvent = walkerEvents[0]!;
    expect(firstEvent.blockedDurationSec).toBeGreaterThanOrEqual(STUCK_RECOVERY_THRESHOLD_SEC);
    expect(firstEvent.reason).toBe("obstacle_blocked");
    expect(firstEvent.fallbackWaypoint).not.toEqual(firstEvent.previousDestination);

    // After replan, walker resumes advancing along the fallback route
    const posAtReplan: [number, number] = [walker.position[0], walker.position[1]];
    for (let i = 0; i < 25; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos,
      });
    }
    const distMovedAfterReplan = Math.hypot(
      walker.position[0] - posAtReplan[0],
      walker.position[1] - posAtReplan[1]
    );
    expect(distMovedAfterReplan).toBeGreaterThan(1.0);

    // Intentionally stationary library students never trigger false stuck replans
    const stationaryStudent = system.getAgentById("stu_11")!;
    expect(stationaryStudent.activity).toBe("library_study");
    expect(stationaryStudent.stuckReplanCount).toBe(0);
  });

  it("maintains LOD continuity and never teleports offscreen agents inside player sightline (NP-14)", () => {
    expect(classifyStudentLodTier(30)).toBe("near");
    expect(classifyStudentLodTier(LOD_NEAR_RADIUS_M)).toBe("near");
    expect(classifyStudentLodTier(110)).toBe("mid");
    expect(classifyStudentLodTier(LOD_MID_RADIUS_M)).toBe("mid");
    expect(classifyStudentLodTier(220)).toBe("offscreen");

    const playerPos: [number, number] = [224, 311];
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 8.3,
      initialPlayerPos: playerPos,
    });

    const offscreenAgent = system.getAgentById("stu_23")!;
    expect(offscreenAgent.lodTier).toBe("offscreen");

    const prevPos: [number, number] = [offscreenAgent.position[0], offscreenAgent.position[1]];
    for (let i = 0; i < 40; i += 1) {
      const tickPrev: [number, number] = [offscreenAgent.position[0], offscreenAgent.position[1]];
      system.step(0.1, {
        timeOfDayHours: 8.3,
        rainIntensity: 0,
        playerPos,
      });
      const stepDist = Math.hypot(
        offscreenAgent.position[0] - tickPrev[0],
        offscreenAgent.position[1] - tickPrev[1]
      );
      expect(stepDist).toBeLessThanOrEqual(0.25);
      expect(
        Math.hypot(
          offscreenAgent.position[0] - playerPos[0],
          offscreenAgent.position[1] - playerPos[1]
        )
      ).toBeGreaterThan(LOD_NEAR_RADIUS_M);
    }

    const totalProgress = Math.hypot(
      offscreenAgent.position[0] - prevPos[0],
      offscreenAgent.position[1] - prevPos[1]
    );
    expect(totalProgress).toBeGreaterThan(1.0);
  });

  it("strictly enforces peaceful-only campus student invariants across all activities (NP-15)", () => {
    const system = new CampusScheduleSystem({ initialTimeOfDayHours: 8.3 });
    const windows = [8.3, 10.5, 13.0, 15.5, 18.5, 22.0];

    for (const hour of windows) {
      system.step(0.1, {
        timeOfDayHours: hour,
        rainIntensity: hour === 15.5 ? 0.8 : 0,
        playerPos: [224, 311],
      });
      for (const agent of system.getAgents()) {
        expect(agent.peacefulOnly).toBe(true);
        expect(VALID_NON_COMBAT_ACTIVITIES.has(agent.activity)).toBe(true);
        const combatCheck = system.canAgentEnterCombat(agent.id);
        expect(combatCheck.allowed).toBe(false);
        expect(combatCheck.reason).toBe("campus_peaceful_student");
      }
    }
  });

  it("T007: sustains zero focal fade dropouts across default 17.1 Golden Hour, 21.5 Night, and 0.75 Rain with distributed multi-shelter offsets (VIS-05, POP-07, AI-09)", () => {
    const spawnPos: readonly [number, number] = [224.43, 311.2];
    // Start at default constructor (8.25) and immediately step into 17.1 just like live runtime startup
    const system = new CampusScheduleSystem({ initialPlayerPos: spawnPos });

    // Phase 1: Default 17.1 Golden Hour startup (afternoon_campus window) over 10 seconds
    for (let i = 0; i < 100; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 17.1,
        rainIntensity: 0,
        playerPos: spawnPos,
      });
    }
    const goldenLow = system.getFocalSightlineSummary(spawnPos, 60, 8);
    const goldenMed = system.getFocalSightlineSummary(spawnPos, 60, 16);
    const goldenHigh = system.getFocalSightlineSummary(spawnPos, 60, 24);
    expect(goldenHigh.activeWindow).toBe("afternoon_campus");
    expect(goldenHigh.fadeHiddenCount).toBe(0);
    expect(goldenLow.nearbyCount).toBeGreaterThanOrEqual(4);
    expect(goldenMed.nearbyCount).toBeGreaterThanOrEqual(10);
    expect(goldenHigh.distinctActivities).toBeGreaterThanOrEqual(4);
    for (const agent of system.getAgents()) {
      expect(agent.entranceFadeAlpha).toBe(1.0);
    }

    // Phase 2: Transition to 18.5 golden_hour_promenade and then 21.5 Night (quiet_evening)
    for (let i = 0; i < 30; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 18.5,
        rainIntensity: 0,
        playerPos: spawnPos,
      });
    }
    const promLow = system.getFocalSightlineSummary(spawnPos, 60, 8);
    const promMed = system.getFocalSightlineSummary(spawnPos, 60, 16);
    expect(promLow.activeWindow).toBe("golden_hour_promenade");
    expect(promLow.fadeHiddenCount).toBe(0);
    expect(promLow.nearbyCount).toBeGreaterThanOrEqual(4);
    expect(promMed.nearbyCount).toBeGreaterThanOrEqual(10);

    for (let i = 0; i < 60; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 21.5,
        rainIntensity: 0,
        playerPos: spawnPos,
      });
    }
    const nightLow = system.getFocalSightlineSummary(spawnPos, 60, 8);
    const nightMed = system.getFocalSightlineSummary(spawnPos, 60, 16);
    const nightHigh = system.getFocalSightlineSummary(spawnPos, 60, 24);
    expect(nightHigh.activeWindow).toBe("quiet_evening");
    expect(nightHigh.fadeHiddenCount).toBe(0);
    expect(nightLow.nearbyCount).toBeGreaterThanOrEqual(4);
    expect(nightMed.nearbyCount).toBeGreaterThanOrEqual(10);
    expect(nightHigh.distinctActivities).toBeGreaterThanOrEqual(4);
    for (const agent of system.getAgents()) {
      expect(agent.entranceFadeAlpha).toBe(1.0);
    }

    // Verify morning_lectures lecture_dwell never drops below 0.45 (VIS-05)
    for (let i = 0; i < 40; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 10.5,
        rainIntensity: 0,
        playerPos: spawnPos,
      });
    }
    const lectureSummary = system.getFocalSightlineSummary(spawnPos, 60, 24);
    expect(lectureSummary.fadeHiddenCount).toBe(0);
    for (const agent of system.getAgents()) {
      if (agent.activity === "lecture_dwell") {
        expect(agent.entranceFadeAlpha).toBeGreaterThanOrEqual(0.45);
        expect(agent.entranceFadeAlpha).toBeLessThan(1.0);
      } else {
        expect(agent.entranceFadeAlpha).toBe(1.0);
      }
    }

    // Phase 3: Rain (0.75) during 17.1 distributes sheltering students cleanly across multiple canopies
    for (let i = 0; i < 150; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 17.1,
        rainIntensity: 0.75,
        playerPos: spawnPos,
      });
    }
    const rainSummary = system.getFocalSightlineSummary(spawnPos, 60, 24);
    expect(system.isRaining()).toBe(true);
    expect(rainSummary.fadeHiddenCount).toBe(0);
    expect(system.getFocalSightlineSummary(spawnPos, 60, 8).nearbyCount).toBeGreaterThanOrEqual(4);

    const shelteringAgents = system
      .getAgents()
      .filter((a) => a.activity === "sheltering_rain");
    const usedShelters = new Set(shelteringAgents.map((a) => a.targetAnchorId));
    expect(usedShelters.size).toBeGreaterThanOrEqual(3);
    expect(usedShelters.has("anchor_rain_shelter_commons")).toBe(true);
    expect(usedShelters.has("anchor_rain_shelter_civic")).toBe(true);
    expect(usedShelters.has("anchor_rain_shelter_canteen")).toBe(true);

    // Confirm non-overlapping shelter destination slots (no coordinate stacking)
    for (let i = 0; i < shelteringAgents.length; i += 1) {
      for (let j = i + 1; j < shelteringAgents.length; j += 1) {
        const a = shelteringAgents[i]!;
        const b = shelteringAgents[j]!;
        if (a.targetAnchorId === b.targetAnchorId) {
          const destSpacing = Math.hypot(
            a.destination[0] - b.destination[0],
            a.destination[1] - b.destination[1]
          );
          expect(destSpacing).toBeGreaterThanOrEqual(1.2);
        }
      }
    }
  });

  it("T009: meets focal sightline floors for Low (8), Medium (16), and High (24) preset slices at default 17.1 from spawn (BOOT-08, POP-01..POP-04)", () => {
    const spawnPos: readonly [number, number] = [224.43, 311.2];
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 17.1,
      initialPlayerPos: spawnPos,
    });

    // Check immediately at startup AND after 10 seconds so opening plaza never empties out
    const checkpoints = [0, 50, 100];
    let ticksRun = 0;
    for (const targetTicks of checkpoints) {
      while (ticksRun < targetTicks) {
        system.step(0.1, {
          timeOfDayHours: 17.1,
          rainIntensity: 0,
          playerPos: spawnPos,
        });
        ticksRun += 1;
      }

      const low = system.getFocalSightlineSummary(spawnPos, 60, 8);
      const medium = system.getFocalSightlineSummary(spawnPos, 60, 16);
      const high = system.getFocalSightlineSummary(spawnPos, 60, 24);

      expect(low.activeLimit).toBe(8);
      expect(low.nearbyCount).toBeGreaterThanOrEqual(4);
      expect(low.distinctActivities).toBeGreaterThanOrEqual(3);
      expect(low.fadeHiddenCount).toBe(0);

      expect(medium.activeLimit).toBe(16);
      expect(medium.nearbyCount).toBeGreaterThanOrEqual(10);
      expect(medium.distinctActivities).toBeGreaterThanOrEqual(4);
      expect(medium.fadeHiddenCount).toBe(0);

      expect(high.activeLimit).toBe(24);
      expect(high.nearbyCount).toBeGreaterThanOrEqual(12);
      expect(high.distinctActivities).toBeGreaterThanOrEqual(4);
      expect(high.fadeHiddenCount).toBe(0);
    }

    // Confirm opening conversation pair stu_01 & stu_02 stays clear of parked sedan [216, 304] and Bilal [221.5, 297.0]
    const stu1 = system.getAgentById("stu_01")!;
    const stu2 = system.getAgentById("stu_02")!;
    for (const stu of [stu1, stu2]) {
      expect(Math.hypot(stu.position[0] - 216, stu.position[1] - 304)).toBeGreaterThan(2.5);
      expect(Math.hypot(stu.position[0] - 221.5, stu.position[1] - 297.0)).toBeGreaterThan(2.5);
    }
  });

  it("T022: enforces conversation pair mutual facing, personal-space gaze cooldown, and narrow-path mutual passing without deadlock (AI-05, AI-06)", () => {
    const angleDiff = (a: number, b: number): number =>
      Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

    // 1. Conversation pair mutual facing at default 17.1 startup
    const farPlayerPos: readonly [number, number] = [224.43, 311.2];
    const system = new CampusScheduleSystem({
      initialTimeOfDayHours: 17.1,
      initialPlayerPos: farPlayerPos,
    });
    const stu1 = system.getAgentById("stu_01")!;
    const stu2 = system.getAgentById("stu_02")!;

    expect(stu1.activity).toBe("conversing");
    expect(stu2.activity).toBe("conversing");
    expect(stu1.partnerAgentId).toBe("stu_02");
    expect(stu2.partnerAgentId).toBe("stu_01");

    const yaw1To2 = Math.atan2(
      stu2.position[0] - stu1.position[0],
      stu2.position[1] - stu1.position[1]
    );
    const yaw2To1 = Math.atan2(
      stu1.position[0] - stu2.position[0],
      stu1.position[1] - stu2.position[1]
    );
    expect(angleDiff(stu1.yawRad, yaw1To2)).toBeLessThan(0.15);
    expect(angleDiff(stu1.gazeYawRad, yaw1To2)).toBeLessThan(0.15);
    expect(angleDiff(stu2.yawRad, yaw2To1)).toBeLessThan(0.15);
    expect(angleDiff(stu2.gazeYawRad, yaw2To1)).toBeLessThan(0.15);

    // 2. Player steps beside stu_01 (2.0 m south): brief acknowledgment, then gaze returns to partner during cooldown
    const nearStu1PlayerPos: readonly [number, number] = [stu1.position[0], stu1.position[1] + 2.0];
    const yaw1ToPlayer = Math.atan2(
      nearStu1PlayerPos[0] - stu1.position[0],
      nearStu1PlayerPos[1] - stu1.position[1]
    );
    // Sanity check that player is off-axis from partner
    expect(angleDiff(yaw1ToPlayer, yaw1To2)).toBeGreaterThan(0.9);

    // Step 1.0s (< PLAYER_GAZE_ATTENTION_DURATION_SEC): stu_01 politely glances toward player
    for (let i = 0; i < 10; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 17.1,
        rainIntensity: 0,
        playerPos: nearStu1PlayerPos,
      });
    }
    expect(stu1.attentionDurationSec).toBeGreaterThan(0);
    expect(angleDiff(stu1.gazeYawRad, yaw1ToPlayer)).toBeLessThan(0.3);

    // Step past attention window into cooldown (total 4.5s): stu_01 returns gaze to partner stu_02, not camera-magneted
    const extraTicks = Math.ceil((PLAYER_GAZE_ATTENTION_DURATION_SEC + 1.5) / 0.1);
    for (let i = 0; i < extraTicks; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 17.1,
        rainIntensity: 0,
        playerPos: nearStu1PlayerPos,
      });
    }
    expect(stu1.attentionDurationSec).toBe(0);
    expect(stu1.gazeCooldownSec).toBeGreaterThan(0);
    expect(stu1.gazeCooldownSec).toBeLessThanOrEqual(PLAYER_GAZE_COOLDOWN_SEC);
    expect(angleDiff(stu1.gazeYawRad, yaw1To2)).toBeLessThan(0.15);
    expect(angleDiff(stu1.yawRad, yaw1To2)).toBeLessThan(0.15);

    // 3. Narrow-path mutual passing without deadlock or stuck replans
    const passA = system.getAgentById("stu_03")!;
    const passB = system.getAgentById("stu_04")!;
    passA.position = [219.0, 270.0];
    passA.yawRad = 0;
    passB.position = [219.0, 273.2];
    passB.yawRad = Math.PI;
    system.assignWalkTarget(passA.id, [219.0, 286.0], "class_change");
    system.assignWalkTarget(passB.id, [219.0, 258.0], "class_change");

    let sawYield = false;
    for (let i = 0; i < 130; i += 1) {
      system.step(0.1, {
        timeOfDayHours: 17.1,
        rainIntensity: 0,
        playerPos: [250, 325],
      });
      if (passA.activity === "yielding" || passB.activity === "yielding") {
        sawYield = true;
      }
    }
    expect(sawYield).toBe(true);
    expect(passA.position[1]).toBeGreaterThan(280.0);
    expect(passB.position[1]).toBeLessThan(264.0);
    expect(passA.stuckReplanCount).toBe(0);
    expect(passB.stuckReplanCount).toBe(0);
  });
});

describe("FoodStallEconomy", () => {
  it("exposes Naveed Ansari's Courtyard Canteen and Mehr Bazaar Chai Cart with transparent Campus Credits pricing", () => {
    expect(FOOD_STALLS).toHaveLength(2);
    const naveed = FOOD_STALLS.find((s) => s.vendorId === "npc_naveed");
    const mehrCart = FOOD_STALLS.find((s) => s.id === "stall_mehr_bazaar_chai");

    expect(naveed).toBeDefined();
    expect(naveed!.proprietorName).toBe("Naveed Ansari");
    expect(naveed!.name).toBe("Chai & Courtyard Canteen");
    expect(naveed!.position).toEqual([205.5, 324.5]);
    expect(naveed!.realMoneyPurchase).toBe(false);

    expect(mehrCart).toBeDefined();
    expect(mehrCart!.position).toEqual([-16.0, 268.0]);
    expect(mehrCart!.realMoneyPurchase).toBe(false);

    const expectedIds = [
      "doodh_patti_chai",
      "bun_kabab",
      "samosa_plate",
      "fresh_lime_soda",
      "aloo_paratha_roll",
    ];
    for (const id of expectedIds) {
      expect(FOOD_MENU_ITEMS.some((item) => item.id === id)).toBe(true);
    }

    for (const item of FOOD_MENU_ITEMS) {
      expect(item.priceCredits).toBeGreaterThanOrEqual(15);
      expect(item.priceCredits).toBeLessThanOrEqual(65);
      expect(item.staminaRecovery).toBeGreaterThanOrEqual(20);
      expect(item.staminaRecovery).toBeLessThanOrEqual(65);
      expect(item.buffDurationSec).toBeGreaterThan(0);
      expect(item.sprintDrainMultiplier).toBeLessThan(1.0);
      expect(item.realMoneyPurchase).toBe(false);
      expect(item.description).not.toContain("—");
      expect(item.buffLabel).not.toContain("—");
    }

    expect(getMenuForStall("stall_naveed_canteen").length).toBeGreaterThanOrEqual(5);
    const nearestCampus = findNearestFoodStall(205, 325, 10);
    expect(nearestCampus?.stall.vendorId).toBe("npc_naveed");
    const nearestMehr = findNearestFoodStall(-15, 267, 10);
    expect(nearestMehr?.stall.id).toBe("stall_mehr_bazaar_chai");
  });

  it("deducts exact credits, clamps stamina to maxStamina, and rejects insufficient funds or invalid requests (WO-04)", () => {
    const chai = purchaseMenuItem("doodh_patti_chai", 120, 40, 100);
    expect(chai.ok).toBe(true);
    expect(chai.nextCredits).toBe(100);
    expect(chai.nextStamina).toBe(65);
    expect(chai.staminaDelta).toBe(25);
    expect(chai.buffLabel).toBe("Warm Chai Focus");
    expect(chai.buffDurationSec).toBe(45);

    // Clamps recovered stamina cleanly at maxStamina
    const roll = purchaseMenuItem("aloo_paratha_roll", 100, 80, 100);
    expect(roll.ok).toBe(true);
    expect(roll.nextCredits).toBe(35);
    expect(roll.nextStamina).toBe(100);
    expect(roll.staminaDelta).toBe(20);

    // Rejects insufficient credits without altering balances
    const rejected = purchaseMenuItem("bun_kabab", 30, 50, 100);
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toBe("insufficient_credits");
    expect(rejected.nextCredits).toBe(30);
    expect(rejected.nextStamina).toBe(50);
    expect(rejected.staminaDelta).toBe(0);

    // Rejects unknown menu item
    const unknown = purchaseMenuItem("nonexistent_snack", 200, 50, 100);
    expect(unknown.ok).toBe(false);
    expect(unknown.reason).toBe("unknown_item");
    expect(unknown.nextCredits).toBe(200);

    // Rejects invalid balances
    const invalid = purchaseMenuItem("doodh_patti_chai", -10, 50, 100);
    expect(invalid.ok).toBe(false);
    expect(invalid.reason).toBe("invalid_balances");
  });
});

describe("DistrictPolicy, WeatherGrip & DistrictStreamingGuard", () => {
  it("defines the 4 original fictional districts and strictly isolates action rules to South Ring Quarry Arena (WO-07, WO-08)", () => {
    expect(FICTIONAL_DISTRICTS.map((d) => d.id)).toEqual([
      "h12_campus_core",
      "south_ring_quarry",
      "mehr_bazaar",
      "darya_works",
    ]);

    // Peaceful H-12 campus core
    expect(resolveDistrictAt(224, 311).id).toBe("h12_campus_core");
    expect(resolveDistrictAt(224, 311).policy).toBe("campus_peaceful");
    expect(isActionAllowedAt(224, 311)).toBe(false);

    // Disconnected fictional arcade district (X: [4860..5040], Z: [4860..5040])
    expect(resolveDistrictAt(4950, 4950).id).toBe("south_ring_quarry");
    expect(resolveDistrictAt(4950, 4950).policy).toBe("action_arena");
    expect(isActionAllowedAt(4950, 4950)).toBe(true);
    expect(isActionAllowedAt(5040, 4860)).toBe(true);
    expect(isActionAllowedAt(5040.5, 4860)).toBe(false);

    // Fictional Mehr Bazaar hub (X: [-120..40], Z: [220..320])
    expect(resolveDistrictAt(-16, 268).id).toBe("mehr_bazaar");
    expect(resolveDistrictAt(-16, 268).policy).toBe("fictional_district");
    expect(isActionAllowedAt(-16, 268)).toBe(false);

    // Fictional Darya Works garage district (X: [-260..-130], Z: [250..360])
    expect(resolveDistrictAt(-195, 305).id).toBe("darya_works");
    expect(resolveDistrictAt(-195, 305).policy).toBe("fictional_district");
    expect(isActionAllowedAt(-195, 305)).toBe(false);

    // Non-finite coordinates fail safe to peaceful campus core
    expect(resolveDistrictAt(Number.NaN, 100).id).toBe("h12_campus_core");
    expect(isActionAllowedAt(Number.NaN, 100)).toBe(false);
  });

  it("computes explicit, bounded weather grip modifiers that never silently stall vehicles (WO-12)", () => {
    const dry = computeWeatherGripModifier("clear_day", 0, 0);
    expect(dry.gripMultiplier).toBe(1.0);
    expect(dry.brakingDistanceMultiplier).toBe(1.0);
    expect(dry.accelerationMultiplier).toBe(1.0);
    expect(dry.surfaceState).toBe("dry");

    const haze = computeWeatherGripModifier("winter_haze", 0, 0);
    expect(haze.gripMultiplier).toBeLessThan(1.0);
    expect(haze.gripMultiplier).toBeGreaterThanOrEqual(MIN_WEATHER_GRIP_MULTIPLIER);
    expect(haze.surfaceState).toBe("hazy_cool");

    const monsoon = computeWeatherGripModifier("monsoon_rain", 0.9, 0.92);
    expect(monsoon.surfaceState).toBe("wet_monsoon");
    expect(monsoon.gripMultiplier).toBeLessThan(dry.gripMultiplier);
    expect(monsoon.gripMultiplier).toBeGreaterThanOrEqual(MIN_WEATHER_GRIP_MULTIPLIER);
    expect(monsoon.gripMultiplier).toBeLessThanOrEqual(MAX_WEATHER_GRIP_MULTIPLIER);
    expect(monsoon.accelerationMultiplier).toBeGreaterThanOrEqual(MIN_WEATHER_ACCEL_MULTIPLIER);
    expect(monsoon.brakingDistanceMultiplier).toBeGreaterThan(1.0);
    expect(monsoon.brakingDistanceMultiplier).toBeLessThanOrEqual(MAX_WEATHER_BRAKING_MULTIPLIER);
    expect(monsoon.advisoryLabel).not.toContain("—");

    // Extreme out-of-range inputs stay strictly bounded and finite
    const extreme = computeWeatherGripModifier("monsoon_rain", 99, 99);
    expect(extreme.gripMultiplier).toBe(MIN_WEATHER_GRIP_MULTIPLIER);
    expect(extreme.accelerationMultiplier).toBe(MIN_WEATHER_ACCEL_MULTIPLIER);
    expect(extreme.brakingDistanceMultiplier).toBeLessThanOrEqual(MAX_WEATHER_BRAKING_MULTIPLIER);
  });

  it("preloads upcoming districts/tiles along heading and holds fast motorcycles safely before unloaded boundaries (WO-11)", () => {
    const preloadLog: StreamingPreloadRequest[] = [];
    const guard = new DistrictStreamingGuard({
      readyDistricts: ["h12_campus_core"],
      onPreloadRequested: (req) => preloadLog.push(req),
    });

    // Cruising inside ready campus core -> allowed
    const insideCampus = guard.evaluateApproach({
      position: [220, 300],
      velocity: [0, -15],
    });
    expect(insideCampus.canProceed).toBe(true);
    expect(insideCampus.holdBoundary).toBe(false);
    expect(insideCampus.feedbackMessage).toBeNull();

    // Fast motorcycle (24 m/s) approaching unloaded disconnected arcade district from east boundary (5048, 4950 -> west)
    const approachingUnloaded = guard.evaluateApproach({
      position: [5048, 4950],
      velocity: [-24, 0],
    });
    expect(approachingUnloaded.canProceed).toBe(false);
    expect(approachingUnloaded.holdBoundary).toBe(true);
    expect(approachingUnloaded.approachingDistrictId).toBe("south_ring_quarry");
    expect(approachingUnloaded.preloadDistrictIds).toContain("south_ring_quarry");
    expect(approachingUnloaded.recommendedMaxSpeedMs).toBe(0);
    expect(approachingUnloaded.feedbackMessage).toContain("South Ring Quarry Arena");
    expect(approachingUnloaded.feedbackMessage).not.toContain("—");
    expect(preloadLog.some((r) => r.districts.includes("south_ring_quarry"))).toBe(true);

    // Once streaming loader marks district ready, bike proceeds smoothly
    guard.markDistrictReady("south_ring_quarry");
    const afterReady = guard.evaluateApproach({
      position: [5048, 4950],
      velocity: [-24, 0],
    });
    expect(afterReady.canProceed).toBe(true);
    expect(afterReady.holdBoundary).toBe(false);
    expect(afterReady.feedbackMessage).toBeNull();
    expect(guard.getPendingPreloads().districts).not.toContain("south_ring_quarry");

    // Tile-level streaming readiness guard holds before an unloaded spatial tile
    const currentTile = getStreamingTileId(10, 260);
    const nextWestTile = getStreamingTileId(-10, 260);
    expect(currentTile).not.toBe(nextWestTile);

    const tileGuard = new DistrictStreamingGuard({
      readyDistricts: ["h12_campus_core", "mehr_bazaar"],
      readyTiles: [currentTile],
      enforceTileReadiness: true,
    });

    const tileHold = tileGuard.evaluateApproach({
      position: [8, 260],
      velocity: [-20, 0],
    });
    expect(tileHold.canProceed).toBe(false);
    expect(tileHold.holdBoundary).toBe(true);
    expect(tileHold.approachingTileId).toBe(nextWestTile);
    expect(tileHold.preloadTileIds).toContain(nextWestTile);
    expect(tileHold.feedbackMessage).toContain(nextWestTile);

    tileGuard.markTileReady(nextWestTile);
    const tileProceed = tileGuard.evaluateApproach({
      position: [8, 260],
      velocity: [-20, 0],
    });
    expect(tileProceed.canProceed).toBe(true);
    expect(tileProceed.holdBoundary).toBe(false);

    // Heading + speed interface also holds safely before world playable perimeter
    const perimeterHold = guard.evaluateApproach({
      position: [515, 0],
      headingYawRad: Math.PI / 2,
      speedMs: 22,
    });
    expect(perimeterHold.canProceed).toBe(false);
    expect(perimeterHold.holdBoundary).toBe(true);
    expect(perimeterHold.feedbackMessage).toContain("perimeter");
  });
});
