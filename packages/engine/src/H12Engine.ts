import * as THREE from "three";
import {
  getH12World,
  GRAPHICS_PRESETS,
  sampleTerrainHeight,
  VEHICLE_SPECS,
  type AccessibilitySettings,
  type AudioSettings,
  type GraphicsPresetId,
  type GraphicsSettings,
  type H12WorldData,
  type KeyBindings,
  type MissionDef,
  type MissionObjective,
  type StoryNpc,
} from "@h12/content";
import {
  createDefaultSettings,
  createSaveEnvelope,
  EcsWorld,
  EnvironmentSimulation,
  FixedStepClock,
  loadFromSlot,
  MissionManager,
  parseAndVerifySave,
  PlayerProgression,
  SAVE_SCHEMA_VERSION,
  saveToSlot,
  type AtmosphereState,
  type EconomyStateSnapshot,
  type MissionStatus,
  type SavePayload,
  type WeatherPreset,
} from "@h12/gameplay";
import { createProceduralPbrBundle, type PbrMaterialBundle } from "./materials/ProceduralPBR";
import {
  createUnifiedRenderer,
  type GpuCapabilityReport,
  type UnifiedRenderer,
} from "./renderer/RendererFactory";
import { PhysicsWorld } from "./physics/PhysicsWorld";
import { AtmosphereSystem } from "./sky/AtmosphereSystem";
import { buildH12World, type BuiltWorld } from "./world/WorldBuilder";
import { PlayerAvatar } from "./entities/PlayerAvatar";
import {
  createVehicleVisualRig,
  syncVehicleRig,
  type VehicleVisualRig,
} from "./entities/VehicleFactory";
import { NpcAndTrafficSystem } from "./entities/NpcAndTrafficSystem";
import { CameraController, type CameraMode } from "./camera/CameraController";
import { InputManager } from "./input/InputManager";
import { SpatialAudioEngine } from "./audio/SpatialAudioEngine";
import { PerformanceMonitor, type PerformanceSnapshot } from "./perf/PerformanceMonitor";

export type EngineLifecycleState = "uninitialized" | "ready" | "running" | "paused" | "disposed";

export interface ActiveDialogueState {
  npc: StoryNpc;
  lineIndex: number;
}

export interface HudNotification {
  id: number;
  title: string;
  body: string;
  tone: "info" | "success" | "warning";
}

export interface EngineHudSnapshot {
  lifecycle: EngineLifecycleState;
  playerPosition: [number, number, number];
  playerYaw: number;
  speedKmh: number;
  inVehicleId: string | null;
  inVehicleName: string | null;
  cameraMode: CameraMode;
  nearestLandmark: string;
  interactionPrompt: string | null;
  pointerLocked: boolean;
  clockText: string;
  atmosphere: AtmosphereState;
  activeMission: MissionDef | null;
  activeObjective: MissionObjective | null;
  objectiveDistanceM: number | null;
  objectiveTimerRemaining: number | null;
  missions: Array<{ mission: MissionDef; status: MissionStatus }>;
  progression: EconomyStateSnapshot;
  activeDialogue: ActiveDialogueState | null;
  notifications: HudNotification[];
  vehiclesMinimap: Array<{ id: string; name: string; x: number; z: number }>;
  trafficMinimap: Array<[number, number]>;
  settings: SavePayload["settings"];
  performance: PerformanceSnapshot;
  photoMode: boolean;
  mapOpen: boolean;
  telemetryOpen: boolean;
}

export interface H12EngineConfig {
  canvas: HTMLCanvasElement;
  initialSettings?: Partial<SavePayload["settings"]>;
  onProgress?: (phase: string, fraction: number) => void;
  onHudUpdate?: (snapshot: EngineHudSnapshot) => void;
}

export class H12Engine {
  private state: EngineLifecycleState = "uninitialized";
  private readonly worldData: H12WorldData = getH12World();
  private readonly clock = new FixedStepClock(60, 0.05, 4);
  private readonly ecs = new EcsWorld();
  private readonly env = new EnvironmentSimulation(17.1, "golden_hour", 0.08);
  private readonly missions = new MissionManager();
  private readonly progression = new PlayerProgression();
  private readonly perf = new PerformanceMonitor(180);

  private settings: SavePayload["settings"] = createDefaultSettings();
  private scene!: THREE.Scene;
  private renderer!: UnifiedRenderer;
  private pbr!: PbrMaterialBundle;
  private world!: BuiltWorld;
  private physics!: PhysicsWorld;
  private atmosphere!: AtmosphereSystem;
  private avatar!: PlayerAvatar;
  private vehicleRigs = new Map<string, VehicleVisualRig>();
  private npcTraffic!: NpcAndTrafficSystem;
  private cameraCtrl!: CameraController;
  private input!: InputManager;
  private audio!: SpatialAudioEngine;

  private activeVehicleId: string | null = null;
  private activeDialogue: ActiveDialogueState | null = null;
  private notifications: HudNotification[] = [];
  private nextNotifId = 1;
  private photoMode = false;
  private mapOpen = false;
  private telemetryOpen = false;
  private activeTiles = 0;

  private rafId: number | null = null;
  private lastFrameTs = 0;
  private hudEmitAccum = 0;
  private onHudUpdate: ((snapshot: EngineHudSnapshot) => void) | null = null;
  private playerEntityId = 0;
  private lastSpeedKmh = 0;
  private nearestLandmarkName = "Knowledge Commons Plaza";

  public getLifecycleState(): EngineLifecycleState {
    return this.state;
  }

  public getCapabilities(): GpuCapabilityReport | null {
    return this.renderer?.capabilities ?? null;
  }

  public getWorldData(): H12WorldData {
    return this.worldData;
  }

  public async init(config: H12EngineConfig): Promise<void> {
    if (this.state !== "uninitialized") {
      throw new Error(`H12Engine.init() called in invalid state: ${this.state}`);
    }

    this.onHudUpdate = config.onHudUpdate ?? null;
    if (config.initialSettings) {
      this.settings = {
        ...this.settings,
        ...config.initialSettings,
      };
    }

    const report = (phase: string, pct: number) => config.onProgress?.(phase, pct);
    report("Detecting GPU backend (WebGPU / WebGL 2)", 0.12);

    const width = Math.max(320, config.canvas.clientWidth || window.innerWidth);
    const height = Math.max(240, config.canvas.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    this.renderer = await createUnifiedRenderer(
      config.canvas,
      this.settings.graphics,
      width,
      height
    );

    report("Generating Sector H-12 PBR material atlas", 0.32);
    this.pbr = createProceduralPbrBundle(this.renderer.capabilities.maxAnisotropy);

    report("Booting Rapier3D WebAssembly physics world", 0.52);
    this.physics = await PhysicsWorld.create(this.worldData, VEHICLE_SPECS);

    report("Constructing H-12 campus buildings, roads, and urban forest", 0.72);
    this.atmosphere = new AtmosphereSystem(this.scene, this.settings.graphics);
    this.world = buildH12World(this.scene, this.worldData, this.pbr);
    this.world.setVegetationDensity(this.settings.graphics.vegetationDensity);

    this.avatar = new PlayerAvatar(this.scene);
    this.avatar.applyOutfit(this.progression.getActiveOutfitId());

    for (const spec of VEHICLE_SPECS) {
      const rig = createVehicleVisualRig(this.scene, spec);
      this.vehicleRigs.set(spec.id, rig);
    }

    report("Initializing campus pedestrians, traffic, and spatial audio", 0.88);
    this.npcTraffic = new NpcAndTrafficSystem(
      this.scene,
      this.worldData,
      this.settings.graphics.pedestrianCount,
      this.settings.graphics.trafficCount
    );

    this.cameraCtrl = new CameraController(width / height);
    this.input = new InputManager(this.settings.keyBindings as unknown as KeyBindings);
    this.input.setSensitivity(
      this.settings.accessibility.mouseSensitivity,
      this.settings.accessibility.invertY
    );
    this.input.attach(config.canvas);

    this.audio = new SpatialAudioEngine(this.settings.audio);

    this.playerEntityId = this.ecs.createEntity();
    const pPos = this.physics.getPlayerPosition();
    this.ecs.setComponent(this.playerEntityId, "transform", {
      x: pPos.x,
      y: pPos.y,
      z: pPos.z,
      yaw: this.physics.getPlayerYaw(),
      prevX: pPos.x,
      prevY: pPos.y,
      prevZ: pPos.z,
      prevYaw: this.physics.getPlayerYaw(),
    });
    this.ecs.setComponent(this.playerEntityId, "tag", { kind: "player", label: "Student Explorer" });

    this.wireEvents();
    this.missions.startMission("m01_orientation");
    this.pushNotification(
      "Welcome to PROJECT H-12",
      "Explore Sector H-12 on foot or press F near any parked vehicle to drive.",
      "info"
    );

    // Sync initial visual frame before loop starts
    this.syncVisuals(1 / 60, this.env.getState());
    this.renderer.render(this.scene, this.cameraCtrl.camera);

    report("Ready", 1.0);
    this.state = "ready";
    this.emitHudSnapshot();
  }

  private wireEvents(): void {
    this.missions.subscribe((ev) => {
      if (ev.type === "mission_completed") {
        if (ev.rewardCredits) this.progression.awardCredits(ev.rewardCredits);
        if (ev.rewardUnlockId) this.progression.unlockOutfit(ev.rewardUnlockId);
        this.audio.playCue("mission_complete");
        this.pushNotification(
          `Mission Complete: ${ev.missionTitle}`,
          `Earned +${ev.rewardCredits ?? 0} Campus Credits${ev.rewardUnlockId ? " and a new wardrobe outfit!" : "."}`,
          "success"
        );
      } else if (ev.type === "objective_completed") {
        this.audio.playCue("interact");
        this.pushNotification("Objective Updated", ev.objectiveTitle ?? ev.missionTitle, "info");
      } else if (ev.type === "mission_failed") {
        this.pushNotification(
          `Mission Ended: ${ev.missionTitle}`,
          ev.reason ?? "Try again anytime.",
          "warning"
        );
      }
      this.emitHudSnapshot();
    });

    this.input.onAction("interact", () => this.handleInteract());
    this.input.onAction("vehicle", () => this.handleVehicleToggle());
    this.input.onAction("camera", () => {
      if (this.photoMode) return;
      const mode = this.cameraCtrl.cycleOnFootMode();
      this.pushNotification(
        "Camera View",
        mode === "first_person" ? "First-Person Exploration" : "Third-Person Follow",
        "info"
      );
      this.emitHudSnapshot();
    });
    this.input.onAction("map", () => {
      this.mapOpen = !this.mapOpen;
      if (this.mapOpen) this.input.exitPointerLock();
      this.emitHudSnapshot();
    });
    this.input.onAction("photo", () => this.togglePhotoMode());
    this.input.onAction("recover", () => this.recoverPlayer());
    this.input.onAction("pause", () => {
      if (this.activeDialogue) {
        this.activeDialogue = null;
        this.emitHudSnapshot();
        return;
      }
      if (this.mapOpen) {
        this.mapOpen = false;
        this.emitHudSnapshot();
        return;
      }
      if (this.photoMode) {
        this.togglePhotoMode();
        return;
      }
      if (this.state === "running") this.pause();
      else if (this.state === "paused") this.resume();
    });
    this.input.onAction("telemetry", () => {
      this.telemetryOpen = !this.telemetryOpen;
      this.emitHudSnapshot();
    });

    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  private onVisibilityChange = (): void => {
    if (document.hidden && this.state === "running") {
      this.input.clearKeys();
      this.pause();
    }
  };

  public start(): void {
    if (this.state !== "ready" && this.state !== "paused") return;
    this.state = "running";
    this.clock.setPaused(false);
    this.lastFrameTs = performance.now();
    this.loop(this.lastFrameTs);
    this.emitHudSnapshot();
  }

  public pause(): void {
    if (this.state !== "running") return;
    this.state = "paused";
    this.clock.setPaused(true);
    this.input.exitPointerLock();
    this.input.clearKeys();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.emitHudSnapshot();
  }

  public resume(): void {
    if (this.state !== "paused") return;
    this.audio.unlock();
    this.start();
  }

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public requestPointerLock(): void {
    this.audio.unlock();
    if (this.state === "running" && !this.mapOpen && !this.activeDialogue) {
      this.input.requestPointerLock();
    }
  }

  public resize(width: number, height: number, dpr?: number): void {
    if (this.state === "disposed" || !this.renderer || !this.cameraCtrl) return;
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(240, Math.floor(height));
    const effectiveDpr =
      (dpr ?? Math.min(window.devicePixelRatio || 1, 2)) * this.settings.graphics.renderScale;
    this.renderer.setSize(w, h, effectiveDpr);
    this.cameraCtrl.resize(w / h);
  }

  private loop = (now: number): void => {
    if (this.state !== "running") return;
    this.rafId = requestAnimationFrame(this.loop);

    const frameStart = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;

    const inputState = this.input.sampleAndConsumeLook();
    if (!this.mapOpen && !this.activeDialogue) {
      this.cameraCtrl.applyLookDelta(inputState.lookDeltaX, inputState.lookDeltaY);
    }

    const physStart = performance.now();
    let grounded = true;
    let speedMs = 0;
    let crouching = false;

    if (!this.photoMode && !this.activeDialogue) {
      this.clock.advance(rawDt, (dt) => {
        if (this.activeVehicleId) {
          this.physics.stepVehicles(
            dt,
            this.activeVehicleId,
            inputState.moveForward,
            inputState.moveRight,
            inputState.handbrake
          );
        } else {
          this.physics.stepVehicles(dt, null, 0, 0, false);
          const out = this.physics.stepPlayerOnFoot(
            dt,
            inputState.moveForward,
            inputState.moveRight,
            this.cameraCtrl.getYaw(),
            inputState.sprint,
            inputState.jump,
            inputState.crouch
          );
          grounded = out.grounded;
          speedMs = out.speedMs;
          crouching = out.crouching;
        }
        this.physics.stepSimulation(dt);
        this.ecs.step(dt);
      });
    }
    const physMs = performance.now() - physStart;

    const atm = this.env.step(this.photoMode ? 0 : rawDt);
    this.syncVisuals(rawDt, atm, speedMs, crouching, grounded);
    this.renderer.render(this.scene, this.cameraCtrl.camera);

    const frameMs = performance.now() - frameStart;
    this.perf.recordFrame(frameMs, physMs);

    this.hudEmitAccum += rawDt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHudSnapshot();
    }
  };

  private syncVisuals(
    dt: number,
    atm: AtmosphereState,
    playerSpeedMs = 0,
    crouching = false,
    grounded = true
  ): void {
    const activeVeh = this.activeVehicleId
      ? this.physics.getVehicleState(this.activeVehicleId) ?? null
      : null;

    const focusPos = activeVeh ? activeVeh.position.clone() : this.physics.getPlayerPosition();
    let focusYaw = this.physics.getPlayerYaw();
    let vehSpeedMs = 0;
    let isElectric = false;

    if (activeVeh) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(activeVeh.quaternion);
      focusYaw = Math.atan2(fwd.x, fwd.z);
      vehSpeedMs = activeVeh.speedMs;
      isElectric =
        activeVeh.spec.vehicleClass === "shuttle" || activeVeh.spec.vehicleClass === "scooter";
      this.lastSpeedKmh = Math.round(Math.abs(vehSpeedMs) * 3.6);
    } else {
      this.lastSpeedKmh = Math.round(playerSpeedMs * 3.6);
    }

    // Update player avatar
    this.avatar.update(
      dt,
      focusPos,
      focusYaw,
      playerSpeedMs,
      crouching,
      !this.activeVehicleId && this.cameraCtrl.getMode() !== "first_person"
    );

    // Sync all vehicle meshes
    for (const [id, phys] of this.physics.getVehicleStates()) {
      const rig = this.vehicleRigs.get(id);
      if (rig) {
        syncVehicleRig(rig, phys, atm.streetLightsOn, id === this.activeVehicleId);
      }
    }

    // Update sky, weather, PBR wetness & emissive night windows, animated pond water
    this.atmosphere.update(dt, atm, focusPos);
    this.pbr.setWetness(atm.wetness);
    this.pbr.setNightFactor(atm.streetLightsOn ? Math.max(0.45, 1 - atm.daylightFactor) : 0);
    this.pbr.updateWater(dt);

    // Update world tile streaming & active mission beacon
    const activeObj = this.missions.getActiveObjective();
    this.activeTiles = this.world.update(
      dt,
      focusPos,
      this.settings.graphics.drawDistanceM,
      atm.streetLightsOn,
      activeObj ? activeObj.targetPosition : null
    );

    // Update NPC pedestrians & autonomous road traffic
    this.npcTraffic.update(dt, focusPos, atm.daylightFactor);

    // Advance mission objectives & landmark discovery
    const posTuple: [number, number, number] = [focusPos.x, focusPos.y, focusPos.z];
    this.missions.tick(dt, posTuple, this.activeVehicleId);
    this.checkLandmarks(focusPos);

    // Update camera with Rapier obstacle collision avoidance
    this.cameraCtrl.update(
      dt,
      focusPos,
      focusYaw,
      Boolean(this.activeVehicleId),
      vehSpeedMs,
      (origin, dir, maxDist) => this.physics.raycastCameraObstacle(origin, dir, maxDist)
    );

    // Update spatial audio layers
    this.audio.update(
      dt,
      playerSpeedMs,
      grounded,
      Boolean(this.activeVehicleId),
      vehSpeedMs,
      isElectric,
      atm.rainIntensity,
      atm.daylightFactor
    );
  }

  private checkLandmarks(pos: THREE.Vector3): void {
    let nearestName = this.nearestLandmarkName;
    let bestD2 = Infinity;
    for (const lm of this.worldData.landmarks) {
      const dx = lm.position[0] - pos.x;
      const dz = lm.position[2] - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearestName = lm.name;
      }
      if (d2 < 36 * 36) {
        if (this.progression.discoverLandmark(lm.id)) {
          this.audio.playCue("interact");
          this.pushNotification("Landmark Discovered", `${lm.name} (+25 Campus Credits)`, "success");
        }
      }
    }
    this.nearestLandmarkName = nearestName;
  }

  private findNearestVehicle(pos: THREE.Vector3, maxRangeM = 5.5): string | null {
    let bestId: string | null = null;
    let bestD2 = maxRangeM * maxRangeM;
    for (const [id, v] of this.physics.getVehicleStates()) {
      const d2 = (v.position.x - pos.x) ** 2 + (v.position.z - pos.z) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = id;
      }
    }
    return bestId;
  }

  private getInteractionPrompt(): string | null {
    if (this.activeDialogue) return "Press E or click Next to continue dialogue";
    if (this.activeVehicleId) return "Press F to exit vehicle";

    const pos = this.physics.getPlayerPosition();
    const npc = this.npcTraffic.findNearestStoryNpc(pos, 5.5);
    if (npc) return `Press E to speak with ${npc.name} (${npc.role})`;

    const vehId = this.findNearestVehicle(pos, 5.5);
    if (vehId) {
      const spec = VEHICLE_SPECS.find((v) => v.id === vehId);
      return `Press F to drive ${spec?.name ?? "vehicle"}`;
    }
    return null;
  }

  public handleInteract(): void {
    this.audio.unlock();
    if (this.activeDialogue) {
      this.advanceDialogue();
      return;
    }
    if (this.activeVehicleId) return;

    const npc = this.npcTraffic.findNearestStoryNpc(this.physics.getPlayerPosition(), 5.8);
    if (!npc) return;

    this.audio.playCue("interact");
    this.input.exitPointerLock();
    this.missions.notifyNpcInteraction(npc.id);
    if (npc.missionId && !this.missions.getActiveMission()) {
      this.missions.startMission(npc.missionId);
    }
    this.activeDialogue = { npc, lineIndex: 0 };
    this.emitHudSnapshot();
  }

  public advanceDialogue(): void {
    if (!this.activeDialogue) return;
    if (this.activeDialogue.lineIndex + 1 < this.activeDialogue.npc.dialogueLines.length) {
      this.activeDialogue = {
        ...this.activeDialogue,
        lineIndex: this.activeDialogue.lineIndex + 1,
      };
    } else {
      this.activeDialogue = null;
    }
    this.emitHudSnapshot();
  }

  public closeDialogue(): void {
    this.activeDialogue = null;
    this.emitHudSnapshot();
  }

  public handleVehicleToggle(): void {
    this.audio.unlock();
    if (this.activeVehicleId) {
      const veh = this.physics.getVehicleState(this.activeVehicleId);
      if (veh) {
        // Test left, right, and rear exit offsets to guarantee player never exits inside a wall
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(veh.quaternion);
        const back = new THREE.Vector3(0, 0, 1).applyQuaternion(veh.quaternion);
        const candidates = [
          new THREE.Vector3(veh.position.x - right.x * 2.4, 0, veh.position.z - right.z * 2.4),
          new THREE.Vector3(veh.position.x + right.x * 2.4, 0, veh.position.z + right.z * 2.4),
          new THREE.Vector3(veh.position.x + back.x * 3.4, 0, veh.position.z + back.z * 3.4),
        ];
        const safe = candidates.find((c) => this.physics.isPositionClearForExit(c.x, c.z));
        if (!safe) {
          this.pushNotification("Exit Obstructed", "Move slightly clear of walls to exit.", "warning");
          return;
        }
        this.physics.teleportPlayer(safe.x, safe.z);
      }
      this.activeVehicleId = null;
      this.cameraCtrl.setMode("third_person");
      this.audio.playCue("interact");
      this.emitHudSnapshot();
      return;
    }

    const nearId = this.findNearestVehicle(this.physics.getPlayerPosition(), 6.0);
    if (!nearId) return;
    this.activeVehicleId = nearId;
    this.cameraCtrl.setMode("vehicle_chase");
    this.audio.playCue("interact");
    const spec = VEHICLE_SPECS.find((v) => v.id === nearId);
    this.pushNotification("Vehicle Boarded", `Driving ${spec?.name ?? nearId}`, "info");
    this.emitHudSnapshot();
  }

  public togglePhotoMode(): void {
    this.photoMode = !this.photoMode;
    if (this.photoMode) {
      this.input.exitPointerLock();
      this.cameraCtrl.setMode("photo_orbit");
    } else {
      this.cameraCtrl.setMode(this.activeVehicleId ? "vehicle_chase" : "third_person");
    }
    this.emitHudSnapshot();
  }

  public capturePhoto(): string | null {
    if (!this.renderer) return null;
    this.renderer.render(this.scene, this.cameraCtrl.camera);
    this.audio.playCue("shutter");
    this.progression.recordPhoto();

    const pos = this.physics.getPlayerPosition();
    const matchedMission = this.missions.notifyPhotoCaptured([pos.x, pos.y, pos.z]);
    this.pushNotification(
      "Photo Captured",
      matchedMission
        ? "Objective viewpoint recorded!"
        : `Saved Sector H-12 frame #${this.progression.exportSnapshot().photosTaken}.`,
      "success"
    );
    this.emitHudSnapshot();
    try {
      return this.renderer.domElement.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  public recoverPlayer(): void {
    if (this.activeVehicleId) {
      const veh = this.physics.getVehicleState(this.activeVehicleId);
      if (veh) {
        const y = sampleTerrainHeight(veh.position.x, veh.position.z) + 1.4;
        veh.body.setTranslation({ x: veh.position.x, y, z: veh.position.z }, true);
        veh.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        veh.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        veh.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      }
    } else {
      const [sx, , sz] = this.worldData.spawnPoint;
      this.physics.teleportPlayer(sx, sz);
    }
    this.pushNotification("Position Recovered", "Restored cleanly to safe campus ground.", "info");
    this.emitHudSnapshot();
  }

  public fastTravelToLandmark(x: number, z: number, label: string): void {
    if (this.activeVehicleId) {
      this.activeVehicleId = null;
      this.cameraCtrl.setMode("third_person");
    }
    this.physics.teleportPlayer(x + 14, z + 14);
    this.mapOpen = false;
    this.pushNotification("Fast Travel", `Arrived near ${label}.`, "info");
    this.emitHudSnapshot();
  }

  public startMission(id: string): boolean {
    const ok = this.missions.startMission(id);
    if (ok) {
      const m = this.missions.getMission(id);
      this.pushNotification("Mission Active", m?.title ?? id, "info");
    }
    this.emitHudSnapshot();
    return ok;
  }

  public abandonMission(): void {
    this.missions.abandonActiveMission();
    this.emitHudSnapshot();
  }

  public setWeather(preset: WeatherPreset): void {
    this.env.setWeather(preset);
    this.emitHudSnapshot();
  }

  public setTimeOfDay(hours: number): void {
    this.env.setTimeOfDay(hours);
    this.emitHudSnapshot();
  }

  public applyGraphicsPreset(preset: Exclude<GraphicsPresetId, "custom">): void {
    this.updateGraphicsSettings({ ...GRAPHICS_PRESETS[preset] });
  }

  public updateGraphicsSettings(next: GraphicsSettings): void {
    this.settings = { ...this.settings, graphics: { ...next } };
    this.renderer.applySettings(next);
    this.atmosphere.applySettings(this.scene, next);
    this.world.setVegetationDensity(next.vegetationDensity);
    this.npcTraffic.setCounts(next.pedestrianCount, next.trafficCount);
    this.emitHudSnapshot();
  }

  public updateAudioSettings(next: AudioSettings): void {
    this.settings = { ...this.settings, audio: { ...next } };
    this.audio.applySettings(next);
    this.emitHudSnapshot();
  }

  public updateAccessibilitySettings(next: AccessibilitySettings): void {
    this.settings = { ...this.settings, accessibility: { ...next } };
    this.input.setSensitivity(next.mouseSensitivity, next.invertY);
    this.emitHudSnapshot();
  }

  public updateKeyBindings(next: KeyBindings): void {
    this.settings = { ...this.settings, keyBindings: { ...next } };
    this.input.setBindings(next);
    this.emitHudSnapshot();
  }

  public equipOrBuyOutfit(outfitId: string): { ok: boolean; reason?: string } {
    const res = this.progression.purchaseAndEquipOutfit(outfitId);
    if (res.ok) {
      this.avatar.applyOutfit(outfitId);
      this.audio.playCue("interact");
      this.pushNotification("Wardrobe Updated", "Equipped new Sector H-12 outfit.", "success");
    } else if (res.reason) {
      this.pushNotification("Wardrobe", res.reason, "warning");
    }
    this.emitHudSnapshot();
    return res;
  }

  public setMapOpen(open: boolean): void {
    this.mapOpen = open;
    if (open) this.input.exitPointerLock();
    this.emitHudSnapshot();
  }

  public setTelemetryOpen(open: boolean): void {
    this.telemetryOpen = open;
    this.emitHudSnapshot();
  }

  public buildSavePayload(): SavePayload {
    const pos = this.physics.getPlayerPosition();
    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      worldVersion: this.worldData.worldVersion,
      savedAtIso: new Date().toISOString(),
      player: {
        position: [pos.x, pos.y, pos.z],
        yawRad: this.physics.getPlayerYaw(),
        inVehicleId: this.activeVehicleId,
      },
      progression: this.progression.exportSnapshot(),
      missions: this.missions.exportSnapshot(),
      environment: {
        timeOfDayHours: this.env.getTimeOfDay(),
        weather: this.env.getWeather(),
      },
      settings: this.settings,
    };
  }

  public async saveGame(slotId = "autosave"): Promise<string> {
    const payload = this.buildSavePayload();
    const env = await saveToSlot(slotId, payload);
    this.pushNotification("Progress Saved", `Stored locally in slot "${slotId}".`, "success");
    this.emitHudSnapshot();
    return JSON.stringify(env, null, 2);
  }

  public exportSaveJson(): string {
    return JSON.stringify(createSaveEnvelope(this.buildSavePayload()), null, 2);
  }

  public async loadGame(slotId = "autosave"): Promise<boolean> {
    const payload = await loadFromSlot(slotId);
    if (!payload) return false;
    this.applySavePayload(payload);
    this.pushNotification("Progress Loaded", `Restored save slot "${slotId}".`, "success");
    this.emitHudSnapshot();
    return true;
  }

  public importSaveJson(raw: string): { ok: boolean; error?: string } {
    const parsed = parseAndVerifySave(raw);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    this.applySavePayload(parsed.payload);
    this.pushNotification("Save Imported", "Verified and restored imported progress.", "success");
    this.emitHudSnapshot();
    return { ok: true };
  }

  private applySavePayload(payload: SavePayload): void {
    this.activeVehicleId = null;
    this.cameraCtrl.setMode("third_person");
    this.physics.teleportPlayer(
      payload.player.position[0],
      payload.player.position[2],
      payload.player.yawRad
    );
    this.progression.restoreSnapshot(payload.progression);
    this.avatar.applyOutfit(this.progression.getActiveOutfitId());
    this.missions.restoreSnapshot(payload.missions);
    this.env.setWeather(payload.environment.weather);
    this.env.setTimeOfDay(payload.environment.timeOfDayHours);
    this.updateGraphicsSettings(payload.settings.graphics);
    this.updateAudioSettings(payload.settings.audio);
    this.updateAccessibilitySettings(payload.settings.accessibility);
    this.updateKeyBindings(payload.settings.keyBindings as unknown as KeyBindings);
  }

  private pushNotification(
    title: string,
    body: string,
    tone: HudNotification["tone"]
  ): void {
    const item: HudNotification = { id: this.nextNotifId++, title, body, tone };
    this.notifications = [item, ...this.notifications].slice(0, 4);
  }

  public getHudSnapshot(): EngineHudSnapshot {
    const activeVeh = this.activeVehicleId
      ? this.physics.getVehicleState(this.activeVehicleId) ?? null
      : null;
    const pos = activeVeh ? activeVeh.position : this.physics.getPlayerPosition();
    const activeObj = this.missions.getActiveObjective();
    const objDist = activeObj
      ? Math.round(
          Math.hypot(pos.x - activeObj.targetPosition[0], pos.z - activeObj.targetPosition[2])
        )
      : null;

    const vehiclesMinimap = Array.from(this.physics.getVehicleStates().values()).map((v) => ({
      id: v.spec.id,
      name: v.spec.name,
      x: v.position.x,
      z: v.position.z,
    }));

    return {
      lifecycle: this.state,
      playerPosition: [
        Math.round(pos.x * 10) / 10,
        Math.round(pos.y * 10) / 10,
        Math.round(pos.z * 10) / 10,
      ],
      playerYaw: this.cameraCtrl.getYaw(),
      speedKmh: this.lastSpeedKmh,
      inVehicleId: this.activeVehicleId,
      inVehicleName: activeVeh ? activeVeh.spec.name : null,
      cameraMode: this.cameraCtrl.getMode(),
      nearestLandmark: this.nearestLandmarkName,
      interactionPrompt: this.getInteractionPrompt(),
      pointerLocked: this.input.isPointerLocked(),
      clockText: this.env.formatClock(),
      atmosphere: this.env.getState(),
      activeMission: this.missions.getActiveMission(),
      activeObjective: activeObj,
      objectiveDistanceM: objDist,
      objectiveTimerRemaining: this.missions.getTimerRemaining(),
      missions: this.missions.listMissions(),
      progression: this.progression.exportSnapshot(),
      activeDialogue: this.activeDialogue,
      notifications: this.notifications,
      vehiclesMinimap,
      trafficMinimap: this.npcTraffic.getTrafficPositions(),
      settings: this.settings,
      performance: this.perf.getSnapshot(
        this.renderer.backend,
        this.renderer.capabilities.adapterInfo,
        this.renderer.getRenderStats(),
        this.activeTiles
      ),
      photoMode: this.photoMode,
      mapOpen: this.mapOpen,
      telemetryOpen: this.telemetryOpen,
    };
  }

  private emitHudSnapshot(): void {
    if (this.onHudUpdate && this.state !== "disposed") {
      this.onHudUpdate(this.getHudSnapshot());
    }
  }

  public dispose(): void {
    if (this.state === "disposed") return;
    this.state = "disposed";
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.input?.detach();
    this.audio?.dispose();
    this.avatar?.dispose(this.scene);
    for (const rig of this.vehicleRigs.values()) rig.dispose(this.scene);
    this.vehicleRigs.clear();
    this.npcTraffic?.dispose(this.scene);
    this.world?.dispose();
    this.atmosphere?.dispose();
    this.pbr?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
    this.ecs.clear();
  }
}
