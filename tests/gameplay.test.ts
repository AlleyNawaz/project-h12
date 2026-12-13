import { describe, expect, it } from "vitest";
import {
  getH12World,
  MISSION_CATALOG,
  sampleTerrainHeight,
  sampleTerrainNormal,
  STORY_NPCS,
  VEHICLE_SPECS,
} from "@h12/content";
import {
  createDefaultSettings,
  createSaveEnvelope,
  EcsWorld,
  EnvironmentSimulation,
  FixedStepClock,
  MissionManager,
  parseAndVerifySave,
  PlayerProgression,
  SAVE_SCHEMA_VERSION,
} from "@h12/gameplay";

describe("@h12/content world and catalogs", () => {
  it("loads and validates the deterministic H-12 world dataset", () => {
    const world = getH12World();
    expect(world.worldVersion).toBe("h12-central-v1");
    expect(world.attribution).toContain("OpenStreetMap");
    expect(world.buildings.length).toBeGreaterThan(20);
    expect(world.roads.length).toBeGreaterThan(20);
    expect(world.landmarks.length).toBeGreaterThanOrEqual(8);
    expect(world.tiles.length).toBeGreaterThan(10);
  });

  it("computes smooth terrain heights and unit normals", () => {
    const hCenter = sampleTerrainHeight(0, 0);
    const hNorth = sampleTerrainHeight(0, -300);
    expect(Number.isFinite(hCenter)).toBe(true);
    expect(hNorth).toBeGreaterThan(hCenter);

    const [nx, ny, nz] = sampleTerrainNormal(210, 300);
    const len = Math.hypot(nx, ny, nz);
    expect(len).toBeCloseTo(1.0, 5);
    expect(ny).toBeGreaterThan(0.9);
  });

  it("validates vehicle, mission, and NPC definitions", () => {
    expect(VEHICLE_SPECS.length).toBe(4);
    expect(MISSION_CATALOG.length).toBe(6);
    expect(STORY_NPCS.length).toBe(8);
  });
});

describe("@h12/gameplay core simulation", () => {
  it("runs FixedStepClock deterministically with clamped catch-up", () => {
    const clock = new FixedStepClock(60, 0.05, 4);
    let steps = 0;
    const alpha = clock.advance(0.025, () => {
      steps += 1;
    });
    expect(steps).toBe(1);
    expect(alpha).toBeGreaterThan(0.4);
    expect(alpha).toBeLessThan(0.6);

    // Massive spike (tab switch) must be clamped and never spiral
    let spikeSteps = 0;
    clock.advance(5.0, () => {
      spikeSteps += 1;
    });
    expect(spikeSteps).toBeLessThanOrEqual(4);

    // Pausing stops ticks
    clock.setPaused(true);
    let pausedSteps = 0;
    clock.advance(0.05, () => {
      pausedSteps += 1;
    });
    expect(pausedSteps).toBe(0);
  });

  it("manages ECS entities and ordered systems cleanly", () => {
    const ecs = new EcsWorld();
    const order: string[] = [];
    ecs.registerSystem("render-prep", 20, () => order.push("render-prep"));
    ecs.registerSystem("physics", 10, () => order.push("physics"));

    const e = ecs.createEntity();
    ecs.setComponent(e, "transform", {
      x: 1,
      y: 2,
      z: 3,
      yaw: 0,
      prevX: 1,
      prevY: 2,
      prevZ: 3,
      prevYaw: 0,
    });
    ecs.step(1 / 60);
    expect(order).toEqual(["physics", "render-prep"]);
    expect(ecs.getComponent(e, "transform")?.x).toBe(1);
    expect(ecs.destroyEntity(e)).toBe(true);
    expect(ecs.isAlive(e)).toBe(false);
    expect(ecs.entityCount()).toBe(0);
  });

  it("blends Islamabad atmosphere, day-night, and monsoon wetness", () => {
    const env = new EnvironmentSimulation(17.1, "golden_hour", 0);
    const gold = env.getState();
    expect(gold.rainIntensity).toBe(0);
    expect(gold.daylightFactor).toBeGreaterThan(0.15);

    env.setWeather("monsoon_rain");
    for (let i = 0; i < 120; i++) {
      env.step(0.1);
    }
    const rain = env.getState();
    expect(rain.rainIntensity).toBeGreaterThan(0.8);
    expect(rain.wetness).toBeGreaterThan(0.8);
    expect(rain.streetLightsOn).toBe(true);

    env.setWeather("night_clear");
    const night = env.getState();
    expect(night.streetLightsOn).toBe(true);
    expect(night.daylightFactor).toBeLessThan(0.18);
  });

  it("advances story missions, awards progression, and unlocks prerequisites", () => {
    const missions = new MissionManager();
    const progression = new PlayerProgression();
    const events: string[] = [];
    missions.subscribe((ev) => {
      events.push(ev.type);
      if (ev.type === "mission_completed") {
        if (ev.rewardCredits) progression.awardCredits(ev.rewardCredits);
        if (ev.rewardUnlockId) progression.unlockOutfit(ev.rewardUnlockId);
      }
    });

    expect(missions.getStatus("m01_first_ride")).toBe("available");
    expect(missions.getStatus("m05_south_ring_invitation")).toBe("locked");
    expect(missions.startMission("m01_first_ride")).toBe(true);

    // Objective 1: speak with Bilal
    expect(missions.notifyNpcInteraction("npc_bilal")).toBe(true);
    // Objective 2: mount commuter or touring motorcycle
    missions.tick(0.016, [225, 0, 303], "h12-commuter-bike");
    // Objective 3: accelerate & brake in practice stop area
    missions.tick(0.016, [222, 0, 254], "h12-commuter-bike");
    // Objective 4: sweep practice turn gate
    missions.tick(0.016, [204, 0, 276], "h12-commuter-bike", {
      prevPlayerPos: [204, 0, 268],
    });
    // Objective 5: return and dismount beside Bilal
    missions.tick(0.016, [223.5, 0, 298.5], null);

    expect(missions.getStatus("m01_first_ride")).toBe("completed");
    expect(missions.getStatus("m05_south_ring_invitation")).toBe("available");
    expect(progression.getCredits()).toBe(120 + 180);
    expect(missions.hasWorldFlag("bilal_practiced_rider")).toBe(true);
    expect(events).toContain("mission_completed");
  });

  it("validates save checksums and rejects tampered payloads", () => {
    const payload = {
      schemaVersion: SAVE_SCHEMA_VERSION,
      worldVersion: "h12-central-v1",
      savedAtIso: "2026-12-13T00:00:00.000Z",
      player: { position: [224, 0, 311] as [number, number, number], yawRad: 0, inVehicleId: null },
      progression: new PlayerProgression().exportSnapshot(),
      missions: new MissionManager().exportSnapshot(),
      environment: { timeOfDayHours: 17.1, weather: "golden_hour" as const },
      settings: createDefaultSettings(),
    };

    const envelope = createSaveEnvelope(payload);
    const raw = JSON.stringify(envelope);
    const okResult = parseAndVerifySave(raw);
    expect(okResult.ok).toBe(true);

    // Tamper with credits
    const tampered = raw.replace('"credits":120', '"credits":999999');
    const badResult = parseAndVerifySave(tampered);
    expect(badResult.ok).toBe(false);
  });
});
