import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ALL_PLAYABLE_VEHICLE_SPECS,
  getH12World,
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
  formatKeyCodeLabel,
  InputManager,
  parseCharacterGlbBuffer,
  setCharacterTemplateLoader,
  THREE,
} from "@h12/engine";
import { PlayerAvatar } from "../packages/engine/src/entities/PlayerAvatar";
import { PhysicsWorld } from "../packages/engine/src/physics/PhysicsWorld";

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

  it("P2-2: coupled 120-second shuttle + traffic simulation maintains safe separation with reciprocal obstacles", () => {
    const shuttleSim = new CampusShuttleSystem({ enableAmbientQueues: false });
    const trafficSim = new TrafficSimulation(createDefaultH12TrafficNetwork());
    for (const spec of DEFAULT_H12_FLEET_SPECS) {
      trafficSim.spawnVehicle(spec);
    }

    let minCenterDistM = Number.POSITIVE_INFINITY;
    const dt = 1 / 60;

    for (let tick = 0; tick < 120 * 60; tick++) {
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
        obstaclePositions: trafficObstacles,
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
      const vehicles = trafficSim.getVehicles();
      for (const sh of shuttles) {
        for (const car of vehicles) {
          if (car.offscreen || car.parkingPhase === "parked") continue;
          const d = Math.hypot(
            sh.position[0] - car.position[0],
            sh.position[1] - car.position[1]
          );
          if (d < minCenterDistM) minCenterDistM = d;
        }
      }
    }

    expect(minCenterDistM).toBeGreaterThanOrEqual(4.0);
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

  it("P2-5: formats remapped key labels cleanly and resolves conflicts against legacy jump/crouch/recover controls", () => {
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
  });
});
