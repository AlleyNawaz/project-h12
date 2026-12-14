import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALL_PLAYABLE_VEHICLE_SPECS,
  DEFAULT_KEY_BINDINGS,
  DEFAULT_REMAPPABLE_KEY_BINDINGS,
  getH12World,
  toLegacyKeyBindings,
  VERIFIED_CAMPUS_LANDMARKS,
} from "@h12/content";
import {
  ACTION_ARENA_BOUNDS,
  CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION,
  CAMPUS_ACTIVITY_CATALOG,
  CampusActivitiesManager,
  CampusShuttleSystem,
  createDefaultH12TrafficNetwork,
  DEFAULT_H12_FLEET_SPECS,
  isInActionArena,
  TrafficSimulation,
} from "@h12/gameplay";
import {
  buildElectricShuttleVisual,
  CHARACTER_MODEL_URLS,
  clearCharacterTemplateCache,
  createArrivalClearedTrafficNetwork,
  formatKeyCodeLabel,
  H12Engine,
  InputManager,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
  THREE,
} from "@h12/engine";
import { PlayerAvatar } from "../packages/engine/src/entities/PlayerAvatar";
import { PhysicsWorld } from "../packages/engine/src/physics/PhysicsWorld";
import { SHOWCASE_SHOPFRONT_PLACEMENTS } from "../packages/engine/src/world/WorldBuilder";
import { resolveExtraLegacyKeyBindingChange } from "../packages/ui/src/PauseDrawer";

const PUBLIC_ROOT = path.resolve(process.cwd(), "apps/web/public");

function installDiskGlbLoader(): void {
  clearCharacterTemplateCache();
  setCharacterTemplateLoader(async (publicUrl: string) => {
    const rel = publicUrl.replace(/^\/+/, "");
    const abs = path.join(PUBLIC_ROOT, rel);
    const buf = fs.readFileSync(abs);
    return parseCharacterGlbBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  });
}

describe("Independent Review Regression Suite (P1-1..P1-3, P2-1..P2-5)", () => {
  let physics: PhysicsWorld;

  beforeAll(async () => {
    installDiskGlbLoader();
    const world = getH12World();
    const arcadeCarSpec = {
      ...ALL_PLAYABLE_VEHICLE_SPECS[0]!,
      id: "arcade-proving-gt",
      name: "Margalla Proving GT",
      spawnPosition: [4958, 0, 4912] as [number, number, number],
      spawnYawRad: Math.PI,
    };
    physics = await PhysicsWorld.create(world, [...ALL_PLAYABLE_VEHICLE_SPECS, arcadeCarSpec]);
  }, 30000);

  afterAll(() => {
    setCharacterTemplateLoader(null);
    clearCharacterTemplateCache();
  });

  it("P1-1: samples the full shuttle circuit at 1 m intervals + vehicle envelope with zero Rapier building intersections and 6/6 clear alighting stops", () => {
    const sim = new CampusShuttleSystem({ enableAmbientQueues: false });
    const totalLen = sim.getTotalLoopLengthM();
    expect(totalLen).toBeGreaterThan(1200);

    const intersections: Array<{ distM: number; corner: string; x: number; z: number; reason?: string }> = [];
    const halfLen = 2.45;
    const halfWidth = 0.95;

    for (let d = 0; d < totalLen; d += 1.0) {
      const sample = sim.sampleRouteAt(d, 0);
      const corners: Array<{ label: string; x: number; z: number }> = [
        { label: "center", x: sample.x, z: sample.z },
        {
          label: "front_left",
          x: sample.x + sample.fwdX * halfLen + sample.leftX * halfWidth,
          z: sample.z + sample.fwdZ * halfLen + sample.leftZ * halfWidth,
        },
        {
          label: "front_right",
          x: sample.x + sample.fwdX * halfLen - sample.leftX * halfWidth,
          z: sample.z + sample.fwdZ * halfLen - sample.leftZ * halfWidth,
        },
        {
          label: "rear_left",
          x: sample.x - sample.fwdX * halfLen + sample.leftX * halfWidth,
          z: sample.z - sample.fwdZ * halfLen + sample.leftZ * halfWidth,
        },
        {
          label: "rear_right",
          x: sample.x - sample.fwdX * halfLen - sample.leftX * halfWidth,
          z: sample.z - sample.fwdZ * halfLen - sample.leftZ * halfWidth,
        },
      ];

      for (const c of corners) {
        const res = physics.validateSafeOnFootPosition(c.x, c.z, 0);
        if (!res.ok || res.adjusted) {
          intersections.push({
            distM: Number(d.toFixed(1)),
            corner: c.label,
            x: Number(c.x.toFixed(2)),
            z: Number(c.z.toFixed(2)),
            reason: res.reason,
          });
        }
      }
    }

    expect(intersections).toEqual([]);

    // Verify all 6 shuttle stops' alighting & shelter positions are unobstructed in Rapier3D
    for (const stop of sim.getStops()) {
      const alightCheck = physics.validateSafeOnFootPosition(
        stop.alightPosition[0],
        stop.alightPosition[1],
        0
      );
      expect(alightCheck.ok, `Stop ${stop.id} alight obstructed: ${alightCheck.reason}`).toBe(true);
      expect(alightCheck.adjusted).toBe(false);

      const shelterCheck = physics.validateSafeOnFootPosition(
        stop.shelterPosition[0],
        stop.shelterPosition[1],
        0
      );
      expect(shelterCheck.ok, `Stop ${stop.id} shelter obstructed: ${shelterCheck.reason}`).toBe(true);
      expect(shelterCheck.adjusted).toBe(false);
    }
  });

  it("P1-2: verifies all 20 landmark entrances and all 4 campus activities + sprint checkpoints are unobstructed in Rapier3D", () => {
    expect(VERIFIED_CAMPUS_LANDMARKS).toHaveLength(20);
    for (const lm of VERIFIED_CAMPUS_LANDMARKS) {
      const [ex, , ez] = lm.entrancePosition;
      const res = physics.validateSafeOnFootPosition(ex, ez, 0);
      expect(
        res.ok && !res.adjusted,
        `Landmark ${lm.id} (${lm.acronym}) entrance [${ex}, ${ez}] failed Rapier clearance: ${res.reason}`
      ).toBe(true);
    }

    expect(CAMPUS_ACTIVITY_CATALOG).toHaveLength(4);
    for (const act of CAMPUS_ACTIVITY_CATALOG) {
      const [ax, az] = act.entranceLocation ?? act.location;
      const res = physics.validateSafeOnFootPosition(ax, az, 0);
      expect(
        res.ok && !res.adjusted,
        `Activity ${act.id} entrance [${ax}, ${az}] failed Rapier clearance: ${res.reason}`
      ).toBe(true);
      for (const cp of act.checkpoints ?? []) {
        const cpRes = physics.validateSafeOnFootPosition(cp.position[0], cp.position[1], 0);
        expect(
          cpRes.ok && !cpRes.adjusted,
          `Activity ${act.id} checkpoint ${cp.id} [${cp.position[0]}, ${cp.position[1]}] failed Rapier clearance: ${cpRes.reason}`
        ).toBe(true);
      }
    }
  });

  it("P1-3: keeps arcade-proving-gt strictly contained inside ACTION_ARENA_BOUNDS even when pushed past all 4 edges", () => {
    const edgeProbes: Array<[number, number]> = [
      [4950, ACTION_ARENA_BOUNDS.minZ - 1], // [4950, 4859] — exact review reproduction
      [ACTION_ARENA_BOUNDS.minX - 2, 4950],
      [ACTION_ARENA_BOUNDS.maxX + 2, 4950],
      [4950, ACTION_ARENA_BOUNDS.maxZ + 2],
    ];

    for (const [px, pz] of edgeProbes) {
      physics.resetVehicleControlState("arcade-proving-gt", {
        x: px,
        y: physics.getArcadeFloorY() + 0.8,
        z: pz,
        yawRad: 0,
      });
      for (let i = 0; i < 6; i++) {
        physics.stepVehicles(1 / 60, "arcade-proving-gt", 1, 0, false);
        physics.stepSimulation(1 / 60);
      }
      const st = physics.getVehicleState("arcade-proving-gt")!;
      expect(isInActionArena(st.position.x, st.position.z)).toBe(true);
      expect(st.position.x).toBeGreaterThanOrEqual(ACTION_ARENA_BOUNDS.minX);
      expect(st.position.x).toBeLessThanOrEqual(ACTION_ARENA_BOUNDS.maxX);
      expect(st.position.z).toBeGreaterThanOrEqual(ACTION_ARENA_BOUNDS.minZ);
      expect(st.position.z).toBeLessThanOrEqual(ACTION_ARENA_BOUNDS.maxZ);
    }
  });

  it("P2-1: shuttle passenger IK places feet on authored floor sockets (>= 0.35 m from seat pelvis) across real GLBs", async () => {
    const scene = new THREE.Scene();
    const visual = buildElectricShuttleVisual("CENTRAL LIBRARY");
    visual.group.position.set(240, 0, 294.5);
    scene.add(visual.group);
    visual.group.updateMatrixWorld(true);

    expect(visual.passengerSeatSockets).toHaveLength(6);

    const modelUrls = Object.values(CHARACTER_MODEL_URLS);
    for (let i = 0; i < modelUrls.length; i++) {
      const sock = visual.passengerSeatSockets[i % visual.passengerSeatSockets.length]!;
      const avatar = new PlayerAvatar(scene, modelUrls[i]!);
      await avatar.waitForRigReady();

      const targets = {
        seatId: "passenger_front" as const,
        pose: "sit_shuttle" as const,
        seatAnchor: sock.seatAnchor,
        leftGripTarget: sock.leftGripTarget,
        rightGripTarget: sock.rightGripTarget,
        leftFootpegTarget: sock.leftFootpegTarget,
        rightFootpegTarget: sock.rightFootpegTarget,
        steerAngleRad: 0,
        speedMs: 6.0,
        braking: false,
        throttle: 0.25,
        leanRad: 0,
        torsoForwardLeanRad: 0.04,
        openCabin: true,
        cameraView: "shuttle_passenger" as const,
      };
      avatar.updateMounted(1 / 60, targets);
      const diag = avatar.getDiagnostics();

      expect(diag.rigReady).toBe(true);
      expect(diag.leftFootErrorM).not.toBeNull();
      expect(diag.rightFootErrorM).not.toBeNull();
      expect(diag.leftFootErrorM!).toBeLessThan(0.08);
      expect(diag.rightFootErrorM!).toBeLessThan(0.08);

      const pelvisPos = new THREE.Vector3();
      const leftFootTargetPos = new THREE.Vector3();
      const rightFootTargetPos = new THREE.Vector3();
      sock.seatAnchor.getWorldPosition(pelvisPos);
      sock.leftFootpegTarget.getWorldPosition(leftFootTargetPos);
      sock.rightFootpegTarget.getWorldPosition(rightFootTargetPos);

      expect(leftFootTargetPos.distanceTo(pelvisPos)).toBeGreaterThan(0.35);
      expect(rightFootTargetPos.distanceTo(pelvisPos)).toBeGreaterThan(0.35);
      expect(leftFootTargetPos.distanceTo(rightFootTargetPos)).toBeGreaterThan(0.15);

      avatar.dispose(scene);
    }

    visual.dispose();
  });

  it("P1-shopfronts: verifies all decorative showcase shopfront pads stay clear of runtime traffic lanes, parking bays, shuttle circuit, and Rapier colliders", () => {
    const runtimeNet = createArrivalClearedTrafficNetwork();
    const shuttleSim = new CampusShuttleSystem({ enableAmbientQueues: false });
    const totalLen = shuttleSim.getTotalLoopLengthM();

    const distToSeg = (
      px: number,
      pz: number,
      ax: number,
      az: number,
      bx: number,
      bz: number
    ): number => {
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
      return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
    };

    for (const shop of SHOWCASE_SHOPFRONT_PLACEMENTS) {
      const padRadiusM = Math.hypot(shop.padW * 0.5, shop.padD * 0.5);

      // Clear of all Rapier3D building colliders at shop center
      const centerRes = physics.validateSafeOnFootPosition(shop.x, shop.z, 0);
      expect(
        centerRes.ok && !centerRes.adjusted,
        `Showcase prop ${shop.name} center [${shop.x}, ${shop.z}] overlaps Rapier collider`
      ).toBe(true);

      // Clear of every traffic lane centerline + Pakistani left-hand offset + vehicle half-width
      for (const lane of runtimeNet.lanes) {
        const minRequiredM = padRadiusM + Math.abs(lane.leftHandOffsetM) + 1.25;
        for (let i = 0; i < lane.points.length - 1; i++) {
          const a = lane.points[i]!;
          const b = lane.points[i + 1]!;
          const d = distToSeg(shop.x, shop.z, a[0], a[1], b[0], b[1]);
          expect(
            d,
            `Showcase prop ${shop.name} [${shop.x},${shop.z}] too close (${d.toFixed(2)}m) to lane ${lane.id}`
          ).toBeGreaterThanOrEqual(minRequiredM);
        }
      }

      // Clear of every curbside parking bay
      for (const bay of runtimeNet.parkingBays) {
        const d = Math.hypot(shop.x - bay.position[0], shop.z - bay.position[1]);
        expect(
          d,
          `Showcase prop ${shop.name} too close (${d.toFixed(2)}m) to parking bay ${bay.id}`
        ).toBeGreaterThanOrEqual(padRadiusM + 2.5);
      }

      // Clear of the entire closed Electric Shuttle circuit
      for (let s = 0; s < totalLen; s += 2.0) {
        const pose = shuttleSim.sampleRouteAt(s, 0);
        const d = Math.hypot(shop.x - pose.x, shop.z - pose.z);
        expect(
          d,
          `Showcase prop ${shop.name} too close (${d.toFixed(2)}m) to shuttle circuit at s=${s}m`
        ).toBeGreaterThanOrEqual(padRadiusM + 2.5);
      }
    }
  });

  it("P2-2: extended 600-second coupled shuttle + traffic simulation maintains >= 4.0 m vehicle separation (including parked cars), >= 8.5 m inter-shuttle separation, and zero deadlocks on both networks + parked-on-lane bypass", () => {
    const runCoupledSimulation = (
      useRuntimeNetwork: boolean,
      extraParkedObstacles: ReadonlyArray<{ id: string; x: number; z: number; radiusM: number }> = []
    ): {
      minCarShuttleDistM: number;
      minShuttleShuttleDistM: number;
      maxNonBoardingStationarySec: number;
      maxFrameJumpM: number;
      minLapsCompleted: number;
    } => {
      const shuttleSim = new CampusShuttleSystem({ enableAmbientQueues: false });
      const trafficSim = new TrafficSimulation(
        useRuntimeNetwork ? createArrivalClearedTrafficNetwork() : createDefaultH12TrafficNetwork()
      );
      for (const spec of DEFAULT_H12_FLEET_SPECS) {
        trafficSim.spawnVehicle(spec);
      }

      const parkedVehicleObstacles = [
        ...(useRuntimeNetwork
          ? ALL_PLAYABLE_VEHICLE_SPECS.map((spec) => ({
              id: spec.id,
              x: spec.spawnPosition[0],
              z: spec.spawnPosition[2],
              radiusM: spec.vehicleClass === "bicycle" ? 0.9 : 1.7,
            }))
          : []),
        ...extraParkedObstacles,
      ];
      const staticObstacles = [
        ...parkedVehicleObstacles,
        ...(useRuntimeNetwork ? [{ id: "player_spawn", x: 224.43, z: 311.2, radiusM: 0.85 }] : []),
      ];

      let minCarShuttleDistM = Number.POSITIVE_INFINITY;
      let minShuttleShuttleDistM = Number.POSITIVE_INFINITY;
      const stationarySec = [0, 0];
      let maxNonBoardingStationarySec = 0;
      let maxFrameJumpM = 0;
      const prevPositions = shuttleSim.getShuttles().map((s) => [s.position[0], s.position[1]] as [number, number]);
      const dt = 1 / 60;

      for (let tick = 0; tick < 600 * 60; tick++) {
        const trafficObstacles = trafficSim
          .getVehicles()
          .filter((v) => !v.offscreen && v.parkingPhase !== "parked")
          .map((v) => ({
            id: `traffic_${v.id}`,
            x: v.position[0],
            z: v.position[1],
            radiusM: 2.35,
          }));

        shuttleSim.step(dt, {
          timeOfDayHours: 14.0,
          obstaclePositions: [...staticObstacles, ...trafficObstacles],
        });

        const shuttleZones = shuttleSim.getShuttles().map((s) => ({
          x: s.position[0],
          z: s.position[1],
          radiusM: 3.1,
        }));

        trafficSim.step(dt, {
          pedestrians: [],
          blockedZones: shuttleZones,
        });

        const shuttles = shuttleSim.getShuttles();
        if (shuttles.length >= 2) {
          const s0 = shuttles[0]!;
          const s1 = shuttles[1]!;
          const ssDist = Math.hypot(
            s0.position[0] - s1.position[0],
            s0.position[1] - s1.position[1]
          );
          if (ssDist < minShuttleShuttleDistM) minShuttleShuttleDistM = ssDist;
        }
        const vehicles = trafficSim.getVehicles();
        for (let k = 0; k < shuttles.length; k++) {
          const sh = shuttles[k]!;
          const prev = prevPositions[k]!;
          const frameJump = Math.hypot(sh.position[0] - prev[0], sh.position[1] - prev[1]);
          if (frameJump > maxFrameJumpM) maxFrameJumpM = frameJump;
          prev[0] = sh.position[0];
          prev[1] = sh.position[1];
          if (sh.speedMs < 0.05 && sh.phase !== "boarding") {
            stationarySec[k] = (stationarySec[k] ?? 0) + dt;
            if (stationarySec[k]! > maxNonBoardingStationarySec) {
              maxNonBoardingStationarySec = stationarySec[k]!;
            }
          } else {
            stationarySec[k] = 0;
          }
          // Measure against active traffic vehicles AND parked car/motorcycle obstacles (>= 1.5 m)
          for (const car of vehicles) {
            if (car.offscreen || car.parkingPhase === "parked") continue;
            const d = Math.hypot(
              sh.position[0] - car.position[0],
              sh.position[1] - car.position[1]
            );
            if (d < minCarShuttleDistM) minCarShuttleDistM = d;
          }
          for (const parked of parkedVehicleObstacles) {
            if (parked.radiusM < 1.5) continue;
            const d = Math.hypot(sh.position[0] - parked.x, sh.position[1] - parked.z);
            if (d < minCarShuttleDistM) minCarShuttleDistM = d;
          }
        }
      }
      const endShuttles = shuttleSim.getShuttles();
      const minLapsCompleted = Math.min(...endShuttles.map((s) => s.lapsCompleted));
      return {
        minCarShuttleDistM,
        minShuttleShuttleDistM,
        maxNonBoardingStationarySec,
        maxFrameJumpM,
        minLapsCompleted,
      };
    };

    const defaultRes = runCoupledSimulation(false);
    expect(defaultRes.minCarShuttleDistM).toBeGreaterThanOrEqual(4.0);
    expect(defaultRes.minShuttleShuttleDistM).toBeGreaterThanOrEqual(8.5);
    expect(defaultRes.maxNonBoardingStationarySec).toBeLessThan(15.0);
    expect(defaultRes.maxFrameJumpM).toBeLessThanOrEqual(0.45);
    expect(defaultRes.minLapsCompleted).toBeGreaterThanOrEqual(2);

    const runtimeRes = runCoupledSimulation(true);
    expect(runtimeRes.minCarShuttleDistM).toBeGreaterThanOrEqual(4.0);
    expect(runtimeRes.minShuttleShuttleDistM).toBeGreaterThanOrEqual(8.5);
    expect(runtimeRes.maxNonBoardingStationarySec).toBeLessThan(15.0);
    expect(runtimeRes.maxFrameJumpM).toBeLessThanOrEqual(0.45);
    expect(runtimeRes.minLapsCompleted).toBeGreaterThanOrEqual(2);

    // Review #4 exact repro: sedan parked directly on the shuttle lane at [295, 114] (radius 1.7 m)
    const parkedOnLaneRes = runCoupledSimulation(true, [
      { id: "h12-sedan-on-lane", x: 295.0, z: 114.0, radiusM: 1.7 },
    ]);
    expect(parkedOnLaneRes.minCarShuttleDistM).toBeGreaterThanOrEqual(4.0);
    expect(parkedOnLaneRes.minShuttleShuttleDistM).toBeGreaterThanOrEqual(8.5);
    expect(parkedOnLaneRes.maxNonBoardingStationarySec).toBeLessThan(15.0);
    expect(parkedOnLaneRes.maxFrameJumpM).toBeLessThanOrEqual(0.45);
    expect(parkedOnLaneRes.minLapsCompleted).toBeGreaterThanOrEqual(2);

    // Review #5 repro 1: sedan parked directly on Stop 1 (Jinnah Auditorium Stop) at [294, 174]
    const occupiedStopRes = runCoupledSimulation(true, [
      { id: "h12-sedan-on-stop1", x: 294.0, z: 174.0, radiusM: 1.7 },
    ]);
    expect(occupiedStopRes.minCarShuttleDistM).toBeGreaterThanOrEqual(4.0);
    expect(occupiedStopRes.minShuttleShuttleDistM).toBeGreaterThanOrEqual(8.5);
    expect(occupiedStopRes.maxNonBoardingStationarySec).toBeLessThan(15.0);
    expect(occupiedStopRes.maxFrameJumpM).toBeLessThanOrEqual(0.45);
    expect(occupiedStopRes.minLapsCompleted).toBeGreaterThanOrEqual(2);

    // Review #5 repro 2: side-parked sedan at [298, 114] — verifies continuous lateral motion (no 2.3 m jump)
    const sideParkedRes = runCoupledSimulation(true, [
      { id: "h12-sedan-side", x: 298.0, z: 114.0, radiusM: 1.7 },
    ]);
    expect(sideParkedRes.minCarShuttleDistM).toBeGreaterThanOrEqual(4.0);
    expect(sideParkedRes.minShuttleShuttleDistM).toBeGreaterThanOrEqual(8.5);
    expect(sideParkedRes.maxNonBoardingStationarySec).toBeLessThan(15.0);
    expect(sideParkedRes.maxFrameJumpM).toBeLessThanOrEqual(0.45);
    expect(sideParkedRes.minLapsCompleted).toBeGreaterThanOrEqual(2);

    // Impassable 3-wide parked blockade: recovery expires cleanly without ever snapping into obstacles
    const barricadeSim = new CampusShuttleSystem({ enableAmbientQueues: false });
    const barricade = [
      { id: "wall_left", x: 289.0, z: 114.0, radiusM: 1.7 },
      { id: "wall_center", x: 294.5, z: 114.0, radiusM: 1.7 },
      { id: "wall_right", x: 300.0, z: 114.0, radiusM: 1.7 },
    ];
    let minBarricadeDist = Number.POSITIVE_INFINITY;
    let minBarricadeBusDist = Number.POSITIVE_INFINITY;
    let maxBarricadeJumpM = 0;
    const prevBarricade = barricadeSim.getShuttles().map((s) => [s.position[0], s.position[1]] as [number, number]);
    for (let tick = 0; tick < 60 * 60; tick++) {
      const snap = barricadeSim.step(1 / 60, { timeOfDayHours: 14.0, obstaclePositions: barricade });
      const s0 = snap.shuttles[0]!;
      const s1 = snap.shuttles[1]!;
      minBarricadeBusDist = Math.min(
        minBarricadeBusDist,
        Math.hypot(s0.position[0] - s1.position[0], s0.position[1] - s1.position[1])
      );
      for (let k = 0; k < snap.shuttles.length; k++) {
        const sh = snap.shuttles[k]!;
        const p = prevBarricade[k]!;
        maxBarricadeJumpM = Math.max(maxBarricadeJumpM, Math.hypot(sh.position[0] - p[0], sh.position[1] - p[1]));
        p[0] = sh.position[0];
        p[1] = sh.position[1];
        for (const obs of barricade) {
          minBarricadeDist = Math.min(
            minBarricadeDist,
            Math.hypot(sh.position[0] - obs.x, sh.position[1] - obs.z)
          );
        }
      }
    }
    expect(minBarricadeDist).toBeGreaterThanOrEqual(4.0);
    expect(minBarricadeBusDist).toBeGreaterThanOrEqual(8.5);
    expect(maxBarricadeJumpM).toBeLessThanOrEqual(0.45);
  }, 30000);

  it("P2-3: pending campus activity prompt blocks handleInteract() NPC dialogue and openFoodMenu()", () => {
    const campusActivities = new CampusActivitiesManager();
    expect(campusActivities.startActivity("act_central_library_study").ok).toBe(true);
    campusActivities.advanceActivity(2.0, 218.0, 317.5);
    expect(campusActivities.getSnapshot().pendingPrompt).not.toBeNull();

    let npcLookupCalls = 0;
    const engineStub = Object.create(H12Engine.prototype) as Record<string, unknown>;
    engineStub.state = "running";
    engineStub.audio = { unlock: () => undefined, playCue: () => undefined };
    engineStub.campusActivities = campusActivities;
    engineStub.activeFoodMenu = null;
    engineStub.activeDialogue = null;
    engineStub.mapOpen = false;
    engineStub.photoMode = false;
    engineStub.occupancy = { getSnapshot: () => ({ phase: "OnFoot" }) };
    engineStub.physics = { getPlayerPosition: () => ({ x: 218.0, y: 1.0, z: 317.5 }) };
    engineStub.npcTraffic = {
      findNearestStoryNpc: () => {
        npcLookupCalls += 1;
        return { id: "npc_tariq", name: "Tariq Ilyas" };
      },
    };
    engineStub.input = { exitPointerLock: () => undefined };
    engineStub.emitHudSnapshot = () => undefined;

    (engineStub as unknown as H12Engine).handleInteract();
    (engineStub as unknown as H12Engine).openFoodMenu("stall_naveed_canteen");

    expect(npcLookupCalls).toBe(0);
    expect(engineStub.activeDialogue).toBeNull();
    expect(engineStub.activeFoodMenu).toBeNull();
    expect(campusActivities.getSnapshot().pendingPrompt).not.toBeNull();
  });

  it("P2-4: restoring an empty activity ledger resets completed activities so rewards are not suppressed", () => {
    const mgr = new CampusActivitiesManager();
    expect(mgr.startActivity("act_central_library_study").ok).toBe(true);
    mgr.advanceActivity(2.0, 212.4, 311.2);
    mgr.submitActivityChoice(0);
    for (let i = 0; i < 12; i++) mgr.advanceActivity(1.0, 212.4, 311.2);
    expect(mgr.getSnapshot().completedIds).toContain("act_central_library_study");
    expect(mgr.getSnapshot().totalCreditsEarned).toBe(90);

    // Simulating legacy save restore with omitted activities ledger
    mgr.cancelActiveActivity();
    mgr.importState({
      schemaVersion: CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION,
      completedIds: [],
      grantedRewardIds: [],
      totalCreditsEarned: 0,
    });
    expect(mgr.getSnapshot().completedIds).toEqual([]);

    expect(mgr.startActivity("act_central_library_study").ok).toBe(true);
    mgr.advanceActivity(2.0, 212.4, 311.2);
    mgr.submitActivityChoice(0);
    let creditsAwarded = 0;
    for (let i = 0; i < 12; i++) {
      const stepRes = mgr.advanceActivity(1.0, 212.4, 311.2);
      for (const ev of stepRes.events) {
        if (ev.type === "activity_completed") creditsAwarded += ev.creditsAwarded ?? 0;
      }
    }
    expect(creditsAwarded).toBe(90);
  });

  it("P2-5: formats remapped key labels cleanly and keeps InputManager & PauseDrawer toLegacyKeyBindings 100% synchronized", () => {
    expect(formatKeyCodeLabel("KeyG")).toBe("G");
    expect(formatKeyCodeLabel("Digit4")).toBe("4");
    expect(formatKeyCodeLabel("Space")).toBe("Space");

    const input = new InputManager();
    input.setKeyBindings({ interact: "Space", shuttleToggle: "KeyR" });
    const bindings = input.getKeyBindings();
    expect(bindings.interact).toBe("Space");
    expect(bindings.jump).not.toBe("Space");
    expect(bindings.shuttleToggle).toBe("KeyR");
    expect(bindings.recover).not.toBe("KeyR");

    const projected = toLegacyKeyBindings({
      ...DEFAULT_REMAPPABLE_KEY_BINDINGS,
      interact: "Space",
      shuttleToggle: "KeyR",
    });
    expect(projected.jump).toBe(bindings.jump);
    expect(projected.crouch).toBe(bindings.crouch);
    expect(projected.recover).toBe(bindings.recover);

    // Review #3 P2: rebinding legacy Recover onto KeyB (Shuttle) swaps cleanly across BOTH maps
    const extraRes = resolveExtraLegacyKeyBindingChange(
      DEFAULT_REMAPPABLE_KEY_BINDINGS,
      DEFAULT_KEY_BINDINGS,
      "recover",
      "KeyB"
    );
    expect(extraRes.conflictLabel).toBe("Board / Alight Shuttle");
    expect(extraRes.nextLegacy.recover).toBe("KeyB");
    expect(extraRes.nextRemappable.shuttleToggle).toBe("KeyR");

    const engineInput = new InputManager();
    engineInput.setKeyBindings({ ...extraRes.nextRemappable, ...extraRes.nextLegacy });
    const applied = engineInput.getKeyBindings();
    expect(applied.recover).toBe(extraRes.nextLegacy.recover);
    expect(applied.shuttleToggle).toBe(extraRes.nextRemappable.shuttleToggle);
  });
});
