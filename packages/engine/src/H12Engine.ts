import * as THREE from "three";
import {
  ALL_PLAYABLE_VEHICLE_SPECS,
  ChunkStreamer,
  evaluateCampusBoundary,
  findNearestVerifiedLandmark,
  getH12World,
  getVerifiedLandmarkById,
  GRAPHICS_PRESETS,
  sampleTerrainHeight,
  sanitizeGraphicsSettings,
  STORY_NPCS,
  VEHICLE_SPECS,
  type AccessibilitySettings,
  type AnyVehicleSpec,
  type AudioSettings,
  type CampusBoundaryResult,
  type ChunkStreamerStats,
  type DialogueNode,
  type GraphicsPresetId,
  type GraphicsSettings,
  type H12WorldData,
  type KeyBindings,
  type MissionDef,
  type MissionObjective,
  type StoryNpc,
} from "@h12/content";
import {
  ACTION_ARENA_BOUNDS,
  ACTION_ARENA_ENTRY,
  ActionArenaManager,
  CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION,
  CAMPUS_RETURN_POINT,
  CampusActivitiesManager,
  CampusShuttleSystem,
  createDefaultSettings,
  createSaveEnvelope,
  DEFAULT_ACTOR_ID,
  EcsWorld,
  EnvironmentSimulation,
  FixedStepClock,
  FOOD_MENU_ITEMS,
  FOOD_STALLS,
  getZoneKind,
  isInActionArena,
  loadFromSlot,
  MissionManager,
  NotificationQueue,
  OCCUPANCY_RESTORE_POLICY,
  OccupancyController,
  parseAndVerifySave,
  PlayerProgression,
  PlayerVitals,
  purchaseMenuItem,
  resolveDistrictAt,
  SAVE_SCHEMA_VERSION,
  saveToSlot,
  type ArenaSnapshot,
  type AtmosphereState,
  type CampusActivitiesSnapshot,
  type EconomyStateSnapshot,
  type FoodStallId,
  type MissionStatus,
  type NotificationCategory,
  type OccupancySnapshot,
  type PlayerVitalsSnapshot,
  type RelationshipTier,
  type SavePayload,
  type ShuttleObstacle,
  type ShuttleServiceHudSnapshot,
  type ShuttleState,
  type ShuttleStopState,
  type TimedNotification,
  type WeatherPreset,
  type ZoneKind,
} from "@h12/gameplay";
import { createProceduralPbrBundle, type PbrMaterialBundle } from "./materials/ProceduralPBR";
import {
  createUnifiedRenderer,
  type GpuCapabilityReport,
  type UnifiedRenderer,
} from "./renderer/RendererFactory";
import { PhysicsWorld } from "./physics/PhysicsWorld";
import type { FreezeDetectionStatus, VehicleTelemetrySample } from "./physics/VehicleTelemetry";
import { AtmosphereSystem } from "./sky/AtmosphereSystem";
import { buildH12World, type BuiltWorld } from "./world/WorldBuilder";
import { getAssetLoadSummary, type AssetLoadSummary } from "./assets/AssetLoader";
import { PlayerAvatar } from "./entities/PlayerAvatar";
import type { RigRenderabilityReport } from "./entities/RiggedCharacter";
import type { RiderDiagnosticSnapshot } from "./entities/rider/RiderSeatContract";
import {
  createVehicleVisualRig,
  syncVehicleRig,
  type VehicleVisualRig,
} from "./entities/VehicleFactory";
import {
  NpcAndTrafficSystem,
  type FocalReadinessResult,
  type PopulationPipelineReport,
} from "./entities/NpcAndTrafficSystem";
import { ShuttleVisualSystem } from "./entities/ShuttleVisualSystem";
import { ActionArenaSystem } from "./arena/ActionArenaSystem";
import { CameraController, type CameraMode } from "./camera/CameraController";
import {
  formatKeyCodeLabel,
  InputManager,
  type InputLifecycleDiagnostics,
} from "./input/InputManager";
import { SpatialAudioEngine } from "./audio/SpatialAudioEngine";
import {
  PerformanceMonitor,
  type PerformanceSessionReport,
  type PerformanceSnapshot,
} from "./perf/PerformanceMonitor";

export type EngineLifecycleState = "uninitialized" | "ready" | "running" | "paused" | "disposed";

export interface ActiveDialogueChoiceView {
  id: string;
  label: string;
  relationshipHint?: string;
}

export interface ActiveDialogueState {
  npc: StoryNpc;
  lineIndex: number;
  totalSteps?: number;
  nodeId?: string;
  nodeText?: string | null;
  choices?: readonly ActiveDialogueChoiceView[];
  urduDraft?: string | null;
  languageReviewStatus?: string | null;
  replyText?: string | null;
}

export interface ActiveFoodMenuView {
  stallId: FoodStallId;
  vendorName: string;
  items: Array<{
    id: string;
    name: string;
    priceCredits: number;
    staminaRestore: number;
    description: string;
  }>;
}

export interface CastRelationshipView {
  id: string;
  name: string;
  role: string;
  tier: RelationshipTier;
  score: number;
}

export type HudNotification = TimedNotification;

export interface EngineDiagnosticsSummary {
  occupancyPhase: string;
  occupancyRevision: number;
  simTick: number;
  inputRevision: number;
  riderReady: boolean;
  riderMounted: boolean;
  riderVisibleMeshes: number;
  saddleErrorM: number | null;
  wristErrorM: number | null;
  footErrorM: number | null;
  freezeClassification: FreezeDetectionStatus["classification"];
  floorGuardCount: number;
}

export interface EnginePopulationHudStatus {
  loadedNearby: number;
  visibleInView: number;
  failedCount: number;
  degradedWarning: string | null;
}

export interface EngineRouteGuidanceView {
  landmarkId: string;
  landmarkName: string;
  destinationName: string;
  targetPosition: [number, number];
  targetX: number;
  targetZ: number;
  distanceM: number;
}

export interface EngineCampusActivityView {
  activeTitle: string | null;
  progressFraction: number;
  statusMessage: string | null;
  nearbyPrompt: string | null;
  pendingPrompt: {
    question: string;
    options: Array<{ id: string; label: string }>;
  } | null;
}

export interface EngineShuttlePositionView {
  id: string;
  name: string;
  position: [number, number];
  x: number;
  z: number;
  yawRad: number;
  phase: string;
  availableSeats: number;
  capacity: number;
  nextStopName: string;
}

export interface EngineShuttleStopView {
  id: string;
  name: string;
  position: [number, number];
  x: number;
  z: number;
  queueLength: number;
  nextArrivalEtaSec: number;
}

export interface EngineDebugInspector {
  getOccupancy: () => OccupancySnapshot;
  getRiderDiagnostics: () => RiderDiagnosticSnapshot;
  getPlayerRenderability: () => RigRenderabilityReport;
  getPopulationPipelineReport: () => PopulationPipelineReport;
  getAssetLoadSummary: () => AssetLoadSummary;
  getPerformanceSessionReport: () => PerformanceSessionReport;
  getInputLifecycleDiagnostics: () => InputLifecycleDiagnostics;
  getVehicleTelemetry: (vehicleId: string) => {
    ring: readonly VehicleTelemetrySample[];
    freeze: FreezeDetectionStatus;
    floorGuardCount: number;
    boundaryCorrectionCount: number;
    terrainFallbackCount: number;
  } | null;
  getHudSnapshot: () => EngineHudSnapshot;
  getVehicleIds: () => string[];
  getVehiclePosition: (vehicleId: string) => [number, number, number] | null;
  getVehicleYaw: (vehicleId: string) => number | null;
  getCampusScheduleSummary: () => ReturnType<NpcAndTrafficSystem["getCampusScheduleSummary"]>;
  getTrafficDiagnostics: () => ReturnType<NpcAndTrafficSystem["getTrafficDiagnostics"]>;
  getAudioDiagnostics: () => ReturnType<SpatialAudioEngine["getDiagnostics"]>;
  getWorldFlags: () => string[];
  getShuttleSnapshot: () => {
    shuttles: ShuttleState[];
    stops: ShuttleStopState[];
    service: ShuttleServiceHudSnapshot;
  };
  getCampusActivitySnapshot: () => CampusActivitiesSnapshot;
  getBoundaryStatus: () => CampusBoundaryResult;
  getChunkStreamerStats: () => ChunkStreamerStats;
  setCameraOrbit?: (yaw: number, pitch: number) => void;
  cycleCamera?: () => CameraMode;
  teleportPlayerForQa?: (x: number, z: number, yaw?: number) => void;
  equipOutfit?: (outfitId: string) => { ok: boolean; reason?: string };
  swapRiderModelForQa?: (modelUrl: string) => void;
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
  vitals: PlayerVitalsSnapshot;
  occupancy: OccupancySnapshot;
  diagnostics: EngineDiagnosticsSummary;
  zoneKind: ZoneKind;
  districtName: string;
  arena: ArenaSnapshot;
  activeDialogue: ActiveDialogueState | null;
  activeFoodMenu: ActiveFoodMenuView | null;
  canSkipPresentation: boolean;
  castRelationships: CastRelationshipView[];
  notifications: TimedNotification[];
  vehiclesMinimap: Array<{ id: string; name: string; x: number; z: number }>;
  trafficMinimap: Array<[number, number]>;
  shuttleService: ShuttleServiceHudSnapshot;
  shuttlePositions: EngineShuttlePositionView[];
  shuttleStops: EngineShuttleStopView[];
  boundaryWarning: string | null;
  campusActivity: EngineCampusActivityView | null;
  routeGuidance: EngineRouteGuidanceView | null;
  settings: SavePayload["settings"];
  performance: PerformanceSnapshot;
  populationStatus: EnginePopulationHudStatus;
  photoMode: boolean;
  mapOpen: boolean;
  telemetryOpen: boolean;
}

export interface H12EngineConfig {
  canvas: HTMLCanvasElement;
  initialSettings?: Partial<SavePayload["settings"]>;
  onProgress?: (phase: string, fraction: number) => void;
  onHudUpdate?: (snapshot: EngineHudSnapshot) => void;
  onDeviceLoss?: (reason: string) => void;
}

function classifyStartupFailureKind(
  errors: readonly string[],
  timedOut: boolean,
  explicitKind?: string | null
): string {
  if (explicitKind && explicitKind !== "unknown" && explicitKind !== "disposed") {
    if (explicitKind === "http_status") return "network";
    if (explicitKind === "invalid_glb_header") return "decode";
    return explicitKind;
  }
  const combined = errors.join(" | ").toLowerCase();
  if (
    combined.includes("html_fallback") ||
    combined.includes("html fallback") ||
    combined.includes("text/html") ||
    combined.includes("<!doctype") ||
    combined.includes("html payload")
  ) {
    return "html_fallback";
  }
  if (
    combined.includes("invalid_rig") ||
    combined.includes("skinnedmesh") ||
    combined.includes("skeleton") ||
    combined.includes("empty mesh")
  ) {
    return "invalid_rig";
  }
  if (
    combined.includes("invalid_glb_header") ||
    combined.includes("magic") ||
    combined.includes("decode") ||
    combined.includes("parse")
  ) {
    return "decode";
  }
  if (
    combined.includes("failed to fetch") ||
    combined.includes("http ") ||
    combined.includes("404") ||
    combined.includes("500") ||
    combined.includes("network")
  ) {
    return "network";
  }
  return timedOut ? "timeout" : "network";
}

function createCategorizedStartupError(
  kind: string,
  message: string
): Error & { kind: string; category: string } {
  const err = new Error(message) as Error & { kind: string; category: string };
  err.kind = kind;
  err.category = kind;
  return err;
}

function buildRuntimePlayableVehicles(): readonly AnyVehicleSpec[] {
  const sedanTemplate = VEHICLE_SPECS[0];
  if (!sedanTemplate) return ALL_PLAYABLE_VEHICLE_SPECS;
  const arcadeProvingCar: AnyVehicleSpec = {
    ...sedanTemplate,
    id: "arcade-proving-gt",
    name: "Proving Grounds Sport Sedan",
    description:
      "Dedicated off-campus proving-ground sports sedan stationed inside the disconnected Fictional Arcade District.",
    modelUrl: "/assets/models/vehicles/sedan_sports.glb",
    bodyColorHex: "#c94c2f",
    accentColorHex: "#1d2229",
    spawnPosition: [4958.0, 0.0, 4912.0],
    spawnYawRad: 0.0,
  };
  return [...ALL_PLAYABLE_VEHICLE_SPECS, arcadeProvingCar];
}

export class H12Engine {
  private state: EngineLifecycleState = "uninitialized";
  private readonly worldData: H12WorldData = getH12World();
  private readonly runtimeVehicleSpecs: readonly AnyVehicleSpec[] = buildRuntimePlayableVehicles();
  private readonly clock = new FixedStepClock(60, 0.05, 4);
  private readonly ecs = new EcsWorld();
  private readonly env = new EnvironmentSimulation(17.1, "golden_hour", 0.08);
  private readonly missions = new MissionManager();
  private readonly progression = new PlayerProgression();
  private readonly vitals = new PlayerVitals();
  private readonly occupancy = new OccupancyController(DEFAULT_ACTOR_ID);
  private readonly notifications = new NotificationQueue(4, 4.2);
  private readonly arenaManager = new ActionArenaManager();
  private readonly shuttleSim = new CampusShuttleSystem();
  private readonly campusActivities = new CampusActivitiesManager();
  private readonly chunkStreamer = new ChunkStreamer(this.worldData.tiles);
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
  private shuttleVisuals!: ShuttleVisualSystem;
  private arenaVisuals!: ActionArenaSystem;
  private cameraCtrl!: CameraController;
  private input!: InputManager;
  private audio!: SpatialAudioEngine;

  private activeDialogue: ActiveDialogueState | null = null;
  private activeFoodMenu: ActiveFoodMenuView | null = null;
  private photoMode = false;
  private mapOpen = false;
  private telemetryOpen = false;
  private activeTiles = 0;
  private dodgeInvulnSec = 0;
  private prevFocusPos: [number, number, number] | null = null;
  private lastThrottleLoad = 0;
  private lastShuttlePhases = new Map<string, string>();
  private lastShuttleStopId: string | null = null;
  private activeRouteLandmarkId: string | null = null;
  private lastPinnedMissionNpcId: string | null = null;
  private lastBoundaryStatus: CampusBoundaryResult = evaluateCampusBoundary(
    this.worldData.spawnPoint[0],
    this.worldData.spawnPoint[2]
  );
  private boundaryClampCooldownSec = 0;
  private unsubscribeMissions: (() => void) | null = null;
  private unsubscribeArena: (() => void) | null = null;
  private unsubscribeActivities: (() => void) | null = null;
  private unsubscribeOccupancy: (() => void) | null = null;
  private unsubscribeFocusLoss: (() => void) | null = null;
  private unsubscribeDeviceLoss: (() => void) | null = null;

  private rafId: number | null = null;
  private lastFrameTs = 0;
  private hudEmitAccum = 0;
  private resourceSampleAccum = 0;
  private lastFocalReadiness: FocalReadinessResult | null = null;
  private onHudUpdate: ((snapshot: EngineHudSnapshot) => void) | null = null;
  private playerEntityId = 0;
  private lastSpeedKmh = 0;
  private lastGrounded = true;
  private lastPlayerSpeedMs = 0;
  private lastCrouching = false;
  private nearestLandmarkName = "NUST Central Library";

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
      const sanitizedGraphics = config.initialSettings.graphics
        ? sanitizeGraphicsSettings(
            config.initialSettings.graphics,
            this.settings.graphics.preset === "custom" ? "high" : this.settings.graphics.preset
          ).settings
        : this.settings.graphics;
      this.settings = {
        ...this.settings,
        ...config.initialSettings,
        graphics: sanitizedGraphics,
      };
    }

    const report = (phase: string, pct: number) => config.onProgress?.(phase, pct);
    report("Detecting GPU backend (WebGPU / WebGL 2)", 0.12);

    const width = Math.max(320, config.canvas.clientWidth || window.innerWidth);
    const height = Math.max(240, config.canvas.clientHeight || window.innerHeight);

    this.scene = new THREE.Scene();
    const createdRenderer = await createUnifiedRenderer(
      config.canvas,
      this.settings.graphics,
      width,
      height
    );
    if (this.getLifecycleState() === "disposed") {
      createdRenderer.dispose();
      return;
    }
    this.renderer = createdRenderer;
    this.unsubscribeDeviceLoss = this.renderer.onContextLost((reason) => {
      if (this.getLifecycleState() === "disposed") return;
      this.pause();
      this.input?.clearAllHeldState(true);
      config.onDeviceLoss?.(reason);
    });

    report("Loading Poly Haven 1K PBR materials and HDRI skies", 0.32);
    this.pbr = createProceduralPbrBundle(this.renderer.capabilities.maxAnisotropy);

    report("Booting Rapier3D WebAssembly physics world", 0.52);
    const createdPhysics = await PhysicsWorld.create(this.worldData, this.runtimeVehicleSpecs);
    if (this.getLifecycleState() === "disposed") {
      createdPhysics.dispose();
      return;
    }
    this.physics = createdPhysics;

    report("Constructing NUST Sector H-12 campus, foliage, and Electric Shuttle shelters", 0.72);
    this.atmosphere = new AtmosphereSystem(this.scene, this.settings.graphics);
    this.world = buildH12World(this.scene, this.worldData, this.pbr);
    this.world.setVegetationDensity(this.settings.graphics.vegetationDensity);

    this.avatar = new PlayerAvatar(this.scene);
    this.avatar.applyOutfit(this.progression.getActiveOutfitId());

    for (const spec of this.runtimeVehicleSpecs) {
      const rig = createVehicleVisualRig(this.scene, spec);
      this.vehicleRigs.set(spec.id, rig);
    }

    report("Spawning rigged cast, electric shuttles, traffic, and spatial audio", 0.84);
    const initialAtm = this.env.getState();
    this.npcTraffic = new NpcAndTrafficSystem(
      this.scene,
      this.worldData,
      this.settings.graphics.pedestrianCount,
      this.settings.graphics.trafficCount,
      {
        initialTimeOfDayHours: initialAtm.timeOfDayHours,
        initialRainIntensity: initialAtm.rainIntensity,
      }
    );
    this.shuttleVisuals = new ShuttleVisualSystem(this.scene);
    this.shuttleVisuals.sync(this.shuttleSim.getShuttles(), 0, initialAtm.daylightFactor);
    for (const s of this.shuttleSim.getShuttles()) {
      this.lastShuttlePhases.set(s.id, s.phase);
    }
    this.arenaVisuals = new ActionArenaSystem(this.scene);

    // Register solid triangular-prism stunt ramp wedges matching ActionArenaSystem geometry exactly
    for (const ramp of this.arenaVisuals.getStuntRamps()) {
      this.physics.addStaticRampWedge(
        ramp.position[0],
        ramp.position[1],
        ramp.position[2],
        ramp.widthM,
        ramp.lengthM,
        ramp.heightM,
        ramp.yawRad
      );
    }

    this.cameraCtrl = new CameraController(width / height);
    this.input = new InputManager({
      ...(this.settings.keyBindings as unknown as KeyBindings),
      ...(this.settings.accessibility.keyBindings ?? {}),
    });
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
    this.missions.startMission("m01_first_ride");
    this.chunkStreamer.update(pPos.x, pPos.z);
    this.chunkStreamer.flushLoadingQueue();
    this.pushNotification(
      "system",
      "Welcome to PROJECT H-12",
      "Explore NUST Sector H-12 on foot, press B to ride the Electric Shuttle, F for vehicles, or M to search landmarks.",
      "info",
      5.5
    );

    // Sync transforms before awaiting required player & focal NPC GLB readiness (BOOT-03, BOOT-04, VIS-02)
    this.syncVisuals(1 / 60, this.env.getState());
    report("Verifying player rig and focal campus cast", 0.92);

    const minFocalPeds = Math.min(4, Math.max(1, this.settings.graphics.pedestrianCount));
    const [playerReady, focalReadiness] = await Promise.all([
      Promise.race([
        this.avatar.waitForRigReady(),
        new Promise<boolean>((resolve) => {
          setTimeout(() => resolve(false), 12_000);
        }),
      ]),
      this.npcTraffic.waitForFocalPopulationReady({
        minStoryNpcs: 2,
        minPedestrians: minFocalPeds,
        timeoutMs: 12_000,
      }),
    ]);

    if (this.getLifecycleState() === "disposed") {
      return;
    }

    this.lastFocalReadiness = focalReadiness;

    const playerReport = this.avatar.getRenderabilityReport();
    const playerRenderablyValid =
      playerReady &&
      playerReport.rigReady &&
      playerReport.visibleAncestry &&
      playerReport.skinnedMeshCount > 0 &&
      playerReport.visibleSkinnedMeshCount > 0 &&
      playerReport.visibleMeshCount > 0 &&
      playerReport.hasFiniteWorldBounds &&
      playerReport.nonZeroScale;

    if (!playerRenderablyValid) {
      const tel = this.avatar.getRigLoadTelemetry();
      const errList = tel.errorMessage ? [tel.errorMessage] : focalReadiness.errors;
      const inferredKind =
        playerReport.failureReason && playerReady ? "invalid_rig" : tel.errorKind;
      const kind = classifyStartupFailureKind(errList, tel.state === "loading", inferredKind);
      const detail =
        tel.errorMessage ??
        (playerReport.failureReason
          ? `Player rig renderability check failed (${playerReport.failureReason})`
          : `Required player character rig "${tel.modelUrl}" did not finish loading.`);
      this.dispose();
      throw createCategorizedStartupError(
        kind,
        `Player character rig readiness failed (${tel.modelUrl}): ${detail}`
      );
    }

    if (
      !focalReadiness.ok &&
      focalReadiness.storyReady === 0 &&
      focalReadiness.pedestriansReady === 0
    ) {
      const kind = classifyStartupFailureKind(
        focalReadiness.errors,
        focalReadiness.timedOut,
        null
      );
      const sampleUrls = focalReadiness.failedUrls.slice(0, 3).join(", ") || "character GLBs";
      const sampleReason = focalReadiness.errors[0] ?? "focal character assets unavailable";
      this.dispose();
      throw createCategorizedStartupError(
        kind,
        `Required focal campus cast failed to load (${sampleUrls}): ${sampleReason}`
      );
    }

    // Re-sync and render the initial live frame AFTER character rigs are mounted (populated frame 0)
    this.syncVisuals(1 / 60, this.env.getState());
    this.renderer.render(this.scene, this.cameraCtrl.camera);

    const initStats = this.renderer.getRenderStats();
    const perfMem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
    const initHeapMb =
      perfMem && typeof perfMem.usedJSHeapSize === "number"
        ? perfMem.usedJSHeapSize / (1024 * 1024)
        : null;
    this.perf.recordResourceSample(initStats, initHeapMb);

    report("Ready", 1.0);
    this.state = "ready";
    this.installDebugInspector();
    this.emitHudSnapshot();
  }

  private getActiveVehicleId(): string | null {
    const occ = this.occupancy.getSnapshot();
    if (occ.phase !== "Seated" && occ.phase !== "Entering") return null;
    if (this.occupancy.isShuttlePassenger()) return null;
    return occ.vehicleId;
  }

  private getRidingShuttleId(): string | null {
    if (!this.occupancy.isShuttlePassenger()) return null;
    const occ = this.occupancy.getSnapshot();
    return occ.phase === "Seated" || occ.phase === "Entering" ? occ.vehicleId : null;
  }

  private getCurrentFocusPosition(): THREE.Vector3 {
    const ridingShuttleId = this.getRidingShuttleId();
    if (ridingShuttleId) {
      const shuttle = this.shuttleSim.getShuttle(ridingShuttleId);
      if (shuttle) {
        const y = sampleTerrainHeight(shuttle.position[0], shuttle.position[1]);
        return new THREE.Vector3(shuttle.position[0], y, shuttle.position[1]);
      }
    }
    const activeVehId = this.getActiveVehicleId();
    if (activeVehId) {
      const veh = this.physics.getVehicleState(activeVehId);
      if (veh) return veh.position.clone();
    }
    return this.physics.getPlayerPosition();
  }

  private installDebugInspector(): void {
    if (typeof window === "undefined") return;
    const isLocalHost =
      window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost";
    const allowQaMutators =
      process.env.NODE_ENV !== "production" ||
      (isLocalHost && window.location.search.includes("h12qa=1"));

    const inspector: EngineDebugInspector = {
      getOccupancy: () => this.occupancy.getSnapshot(),
      getRiderDiagnostics: () => this.avatar.getDiagnostics(),
      getPlayerRenderability: () => this.avatar.getRenderabilityReport(),
      getPopulationPipelineReport: () =>
        this.npcTraffic.getPopulationPipelineReport(
          this.cameraCtrl.camera,
          this.physics.getPlayerPosition()
        ),
      getAssetLoadSummary: () => getAssetLoadSummary(),
      getPerformanceSessionReport: () =>
        this.perf.getSessionReport({
          preset: this.settings.graphics.preset,
          backend: this.renderer.backend,
          adapterInfo: this.renderer.capabilities.adapterInfo,
          resolution: `${this.renderer.domElement.clientWidth || this.renderer.domElement.width}x${this.renderer.domElement.clientHeight || this.renderer.domElement.height}`,
          dpr: typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
        }),
      getInputLifecycleDiagnostics: () => this.input.getLifecycleDiagnostics(),
      getVehicleTelemetry: (vehicleId: string) =>
        this.physics.getVehicleState(vehicleId) ? this.physics.getVehicleTelemetry(vehicleId) : null,
      getHudSnapshot: () => this.getHudSnapshot(),
      getVehicleIds: () => Array.from(this.physics.getVehicleStates().keys()),
      getVehiclePosition: (vehicleId: string) => {
        const v = this.physics.getVehicleState(vehicleId);
        return v ? [v.position.x, v.position.y, v.position.z] : null;
      },
      getCampusScheduleSummary: () =>
        this.npcTraffic.getCampusScheduleSummary(this.physics.getPlayerPosition()),
      getTrafficDiagnostics: () => this.npcTraffic.getTrafficDiagnostics(),
      getAudioDiagnostics: () => this.audio.getDiagnostics(),
      getWorldFlags: () => this.missions.getWorldFlags(),
      getShuttleSnapshot: () => {
        const pos = this.getCurrentFocusPosition();
        return {
          shuttles: this.shuttleSim.getShuttles(),
          stops: this.shuttleSim.getStops(),
          service: this.shuttleSim.getServiceHudSnapshot(pos.x, pos.z),
        };
      },
      getCampusActivitySnapshot: () => this.campusActivities.getSnapshot(),
      getBoundaryStatus: () => ({ ...this.lastBoundaryStatus }),
      getChunkStreamerStats: () => this.chunkStreamer.getStats(),
      getVehicleYaw: (vehicleId: string) => {
        const v = this.physics.getVehicleState(vehicleId);
        if (!v) return null;
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(v.quaternion);
        return Math.atan2(fwd.x, fwd.z);
      },
    };

    if (allowQaMutators) {
      inspector.setCameraOrbit = (yaw: number, pitch: number) => {
        this.cameraCtrl.setOrbitAngles(yaw, pitch);
      };
      inspector.cycleCamera = () => {
        const activeId = this.getActiveVehicleId();
        const mode = this.cameraCtrl.cycleCameraMode(Boolean(activeId));
        if (mode === "first_person" && activeId) {
          const v = this.physics.getVehicleState(activeId);
          if (v) {
            const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(v.quaternion);
            this.cameraCtrl.setOrbitAngles(Math.atan2(fwd.x, fwd.z) + Math.PI, 0.04);
          }
        }
        this.emitHudSnapshot();
        return mode;
      };
      inspector.teleportPlayerForQa = (x: number, z: number, yaw?: number) => {
        this.forceRecoverToOnFoot("qa_reposition", x, z, yaw);
        this.emitHudSnapshot();
      };
      inspector.equipOutfit = (outfitId: string) => this.equipOrBuyOutfit(outfitId);
      inspector.swapRiderModelForQa = (modelUrl: string) => {
        if (!modelUrl.startsWith("/assets/models/characters/")) {
          return;
        }
        this.avatar.swapModel(modelUrl);
        this.emitHudSnapshot();
      };
    }

    (window as unknown as { __H12_DIAGNOSTICS__?: EngineDebugInspector }).__H12_DIAGNOSTICS__ =
      inspector;
  }

  private wireEvents(): void {
    this.unsubscribeMissions = this.missions.subscribe((ev) => {
      this.world?.setWorldConsequenceFlags(new Set(this.missions.getWorldFlags()));
      if (ev.type === "mission_completed") {
        if (ev.rewardCredits) this.progression.awardCredits(ev.rewardCredits);
        if (ev.rewardUnlockId) this.progression.unlockOutfit(ev.rewardUnlockId);
        this.audio.playCue("mission_complete");
        this.pushNotification(
          "mission",
          `Mission Complete: ${ev.missionTitle}`,
          `Earned +${ev.rewardCredits ?? 0} Campus Credits${ev.rewardUnlockId ? " and a new outfit!" : "."}`,
          "success",
          5.0
        );
      } else if (ev.type === "objective_completed") {
        this.audio.playCue("interact");
        this.pushNotification("mission", "Objective Updated", ev.objectiveTitle ?? ev.missionTitle, "info", 4.0);
      } else if (ev.type === "mission_failed") {
        this.pushNotification(
          "mission",
          `Mission Ended: ${ev.missionTitle}`,
          ev.reason ?? "Try again anytime.",
          "warning",
          4.5
        );
      }
      this.emitHudSnapshot();
    });

    this.unsubscribeArena = this.arenaManager.subscribe((ev) => {
      if (ev.type === "wave_cleared") {
        this.missions.notifyArenaEvent("sparring_wave_cleared");
        this.missions.notifyArenaEvent("sparring_completed");
        this.audio.playCue("mission_complete");
        this.pushNotification("combat", "South Ring Arena", ev.message, "success", 4.5);
      } else if (ev.type === "pursuit_completed") {
        this.missions.notifyArenaEvent("pursuit_completed");
        this.audio.playCue("mission_complete");
        this.pushNotification("combat", "South Ring Arena", ev.message, "success", 4.5);
      } else if (ev.type === "entered_arena") {
        this.pushNotification("combat", "South Ring Arena", ev.message, "info", 4.0);
      } else if (ev.type === "exited_arena") {
        this.notifications.clearCategory("combat");
        this.pushNotification("system", "Peaceful Campus", ev.message, "info", 3.2);
      } else if (ev.type === "pursuit_failed") {
        this.pushNotification("combat", "Pursuit Timed Out", ev.message, "warning", 4.0);
      } else if (ev.type === "rival_knocked_out" || ev.type === "pursuit_checkpoint_cleared") {
        this.audio.playCue("interact");
        this.pushNotification("combat", "Arena Update", ev.message, "success", 2.8);
      }
      this.emitHudSnapshot();
    });

    this.unsubscribeActivities = this.campusActivities.subscribe((ev) => {
      if (ev.type === "activity_completed") {
        if (ev.creditsAwarded && ev.creditsAwarded > 0) {
          this.progression.awardCredits(ev.creditsAwarded);
        }
        this.audio.playCue("mission_complete");
        this.pushNotification("mission", "Campus Activity Complete", ev.message, "success", 4.8);
      } else if (ev.type === "activity_checkpoint_cleared") {
        this.audio.playCue("interact");
        this.pushNotification("mission", "Checkpoint Cleared", ev.message, "success", 2.8);
      } else if (ev.type === "activity_failed") {
        this.audio.playCue("warning");
        this.pushNotification("mission", "Activity Ended", ev.message, "warning", 4.0);
      }
      this.emitHudSnapshot();
    });

    this.unsubscribeOccupancy = this.occupancy.subscribe((snap, prev) => {
      const seatedOrEntering = snap.phase === "Seated" || snap.phase === "Entering";
      this.vitals.setOccupancy(seatedOrEntering ? "driving" : "on_foot", snap.vehicleId);

      // If an Exiting/Entering transition timed out while playerBody was parked inside the vehicle,
      // relocate player safely clear of the vehicle before re-enabling the player collider.
      if (
        snap.phase === "OnFoot" &&
        snap.lastRejectionReason === "transition_timeout" &&
        prev.vehicleId
      ) {
        if (prev.passengerSeatKind === "shuttle_passenger") {
          const alightRes = this.shuttleSim.alightPlayer(prev.vehicleId, true);
          if (alightRes.alightPose) {
            this.physics.teleportPlayer(
              alightRes.alightPose[0],
              alightRes.alightPose[1],
              alightRes.alightPose[2]
            );
          } else {
            const [sx, , sz] = this.worldData.spawnPoint;
            this.physics.teleportPlayer(sx, sz);
          }
        } else {
          const safeExit = this.physics.findSafeExitPosition(prev.vehicleId);
          if (safeExit.ok) {
            this.physics.teleportPlayer(
              safeExit.position.x,
              safeExit.position.z,
              undefined,
              safeExit.position.y
            );
          } else {
            const [sx, , sz] = this.worldData.spawnPoint;
            this.physics.teleportPlayer(sx, sz);
          }
        }
      }

      this.physics.setPlayerDrivingCollisionPolicy(snap.collisionPolicy);

      if (snap.phase === "OnFoot" && prev.phase !== "OnFoot") {
        this.notifications.clearCategory("vehicle");
        const curCam = this.cameraCtrl.getMode();
        if (!this.photoMode && (curCam === "vehicle_chase" || curCam === "shuttle_passenger")) {
          this.cameraCtrl.setMode("third_person");
        }
        if (snap.lastRejectionReason === "transition_timeout") {
          const title =
            prev.phase === "Exiting"
              ? "Exit Timed Out"
              : prev.phase === "Recovering"
                ? "Recovery Timed Out"
                : "Boarding Timed Out";
          this.pushNotification(
            "system",
            title,
            "Restored cleanly on foot after a vehicle transition timeout.",
            "warning",
            3.8
          );
        }
      }
      this.emitHudSnapshot();
    });

    this.unsubscribeFocusLoss = this.input.onFocusLoss(() => {
      // ST-08: Reset fixed-step accumulator timing debt so returning from blur/background never jumps
      this.clock.setPaused(true);
      if (this.state === "running") {
        this.clock.setPaused(false);
      }
      this.lastFrameTs = performance.now();
    });

    this.input.onAction("interact", () => {
      if (this.state !== "running") return;
      this.handleInteract();
    });
    this.input.onAction("vehicle", () => {
      if (this.state !== "running") return;
      this.handleVehicleToggle();
    });
    this.input.onAction("shuttle", () => {
      if (this.state !== "running") return;
      this.handleShuttleToggle();
    });
    this.input.onAction("strike", () => {
      if (this.state !== "running") return;
      this.triggerArenaStrike();
    });
    this.input.onAction("dodge", () => {
      if (this.state !== "running") return;
      this.triggerArenaDodge();
    });
    this.input.onAction("camera", () => {
      if (this.state !== "running" || this.photoMode || this.hasPendingActivityPrompt()) return;
      const ridingShuttleId = this.getRidingShuttleId();
      if (ridingShuttleId) {
        const nextMode: CameraMode =
          this.cameraCtrl.getMode() === "first_person" ? "shuttle_passenger" : "first_person";
        this.cameraCtrl.setMode(nextMode);
        this.pushNotification(
          "system",
          "Camera View",
          nextMode === "first_person" ? "Shuttle Window View" : "Shuttle Passenger View",
          "info",
          2.5
        );
        this.emitHudSnapshot();
        return;
      }
      const activeId = this.getActiveVehicleId();
      const isDriving = Boolean(activeId);
      const mode = this.cameraCtrl.cycleCameraMode(isDriving);
      if (mode === "first_person" && activeId) {
        const v = this.physics.getVehicleState(activeId);
        if (v) {
          const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(v.quaternion);
          this.cameraCtrl.setOrbitAngles(Math.atan2(fwd.x, fwd.z) + Math.PI, 0.04);
        }
      }
      this.pushNotification(
        "system",
        "Camera View",
        mode === "first_person"
          ? isDriving
            ? "First-Person Rider View"
            : "First-Person Exploration"
          : isDriving
            ? "Third-Person Vehicle Chase"
            : "Third-Person Follow",
        "info",
        2.5
      );
      this.emitHudSnapshot();
    });
    this.input.onAction("map", () => {
      if (this.state !== "running" || this.hasPendingActivityPrompt()) return;
      this.mapOpen = !this.mapOpen;
      if (this.mapOpen) this.input.exitPointerLock();
      this.emitHudSnapshot();
    });
    this.input.onAction("photo", () => {
      if (this.state !== "running" || this.hasPendingActivityPrompt()) return;
      this.togglePhotoMode();
    });
    this.input.onAction("recover", () => {
      if (this.state !== "running" || this.hasPendingActivityPrompt()) return;
      this.recoverPlayer();
    });
    this.input.onAction("pause", () => {
      if (this.activeFoodMenu) {
        this.activeFoodMenu = null;
        this.emitHudSnapshot();
        return;
      }
      if (this.activeDialogue) {
        this.activeDialogue = null;
        this.npcTraffic?.setProtectedConversationActor(null);
        this.emitHudSnapshot();
        return;
      }
      if (this.hasPendingActivityPrompt()) {
        this.cancelCampusActivity();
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
    this.audio?.setPaused(false);
    this.lastFrameTs = performance.now();
    this.loop(this.lastFrameTs);
    this.emitHudSnapshot();
  }

  public pause(): void {
    if (this.state !== "running") return;
    this.state = "paused";
    this.clock.setPaused(true);
    this.audio?.setPaused(true);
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

  private hasPendingActivityPrompt(): boolean {
    return this.campusActivities.getSnapshot().pendingPrompt !== null;
  }

  public requestPointerLock(): void {
    this.audio.unlock();
    if (
      this.state === "running" &&
      !this.mapOpen &&
      !this.activeDialogue &&
      !this.activeFoodMenu &&
      !this.hasPendingActivityPrompt()
    ) {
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

    this.notifications.tick(rawDt);
    if (this.dodgeInvulnSec > 0) {
      this.dodgeInvulnSec = Math.max(0, this.dodgeInvulnSec - rawDt);
    }
    if (this.boundaryClampCooldownSec > 0) {
      this.boundaryClampCooldownSec = Math.max(0, this.boundaryClampCooldownSec - rawDt);
    }

    const pendingActivityPrompt = this.hasPendingActivityPrompt();
    const inputState = this.input.sampleAndConsumeLook();
    if (!this.mapOpen && !this.activeDialogue && !this.activeFoodMenu && !pendingActivityPrompt) {
      this.cameraCtrl.applyLookDelta(inputState.lookDeltaX, inputState.lookDeltaY);
    }

    const physStart = performance.now();
    const simPausedByModal =
      this.photoMode ||
      this.activeDialogue !== null ||
      this.activeFoodMenu !== null ||
      this.mapOpen ||
      pendingActivityPrompt;

    if (!simPausedByModal) {
      this.clock.advance(rawDt, (dt) => {
        const simSec = this.clock.getSimulationTime();
        this.occupancy.tick(dt, simSec);

        const occ = this.occupancy.getSnapshot();
        const isShuttlePassenger = this.occupancy.isShuttlePassenger();
        const drivenVehicleId = occ.phase === "Seated" && !isShuttlePassenger ? occ.vehicleId : null;
        const allowSprint = inputState.sprint && this.vitals.canSprint();
        const isMovingInput =
          Math.abs(inputState.moveForward) > 0.05 || Math.abs(inputState.moveRight) > 0.05;

        if (drivenVehicleId) {
          this.lastThrottleLoad = Math.max(0, Math.min(1, Math.abs(inputState.moveForward)));
          this.physics.stepVehicles(
            dt,
            drivenVehicleId,
            inputState.moveForward,
            inputState.moveRight,
            inputState.handbrake
          );
          this.lastGrounded = true;
          this.lastPlayerSpeedMs = 0;
          this.lastCrouching = false;
        } else if (occ.phase === "OnFoot") {
          this.lastThrottleLoad = 0;
          this.physics.stepVehicles(dt, null, 0, 0, false);
          const out = this.physics.stepPlayerOnFoot(
            dt,
            inputState.moveForward,
            inputState.moveRight,
            this.cameraCtrl.getYaw(),
            allowSprint,
            inputState.jump,
            inputState.crouch
          );
          this.lastGrounded = out.grounded;
          this.lastPlayerSpeedMs = out.speedMs;
          this.lastCrouching = out.crouching;
        } else {
          // Entering / Exiting / Recovering / Shuttle Passenger: hold physics vehicles neutrally
          this.lastThrottleLoad = 0;
          this.physics.stepVehicles(dt, null, 0, 0, false);
          this.lastGrounded = true;
          this.lastPlayerSpeedMs = 0;
          this.lastCrouching = false;
        }

        // stepSimulation automatically publishes authoritative post-step snapshots (ST-07, PH-16)
        this.physics.stepSimulation(dt);
        this.ecs.step(dt);

        // Step the autonomous Electric Campus Shuttle Loop (M27, M28) with reciprocal traffic awareness
        const shuttleObstacles: ShuttleObstacle[] = [];
        for (const [vid, vstate] of this.physics.getVehicleStates()) {
          if (!isInActionArena(vstate.position.x, vstate.position.z)) {
            shuttleObstacles.push({
              id: vid,
              x: vstate.position.x,
              z: vstate.position.z,
              radiusM: vstate.spec.vehicleClass === "bicycle" ? 0.9 : 1.7,
            });
          }
        }
        for (const tObs of this.npcTraffic.getTrafficVehicleObstacles()) {
          shuttleObstacles.push(tObs);
        }
        const playerBodyPos = this.physics.getPlayerPosition();
        if (occ.phase === "OnFoot" && !isInActionArena(playerBodyPos.x, playerBodyPos.z)) {
          shuttleObstacles.push({
            id: "player_on_foot",
            x: playerBodyPos.x,
            z: playerBodyPos.z,
            radiusM: 0.85,
          });
        }
        const shuttleStep = this.shuttleSim.step(dt, {
          timeOfDayHours: this.env.getTimeOfDay(),
          obstaclePositions: shuttleObstacles,
          playerPosition: [playerBodyPos.x, playerBodyPos.z],
        });
        for (const sh of shuttleStep.shuttles) {
          const prevPhase = this.lastShuttlePhases.get(sh.id);
          if (prevPhase !== "boarding" && sh.phase === "boarding") {
            const distToShuttle = Math.hypot(
              sh.position[0] - playerBodyPos.x,
              sh.position[1] - playerBodyPos.z
            );
            if (sh.playerBoarded || distToShuttle <= 32) {
              this.audio.playShuttleStopChime();
            }
            if (sh.playerBoarded && sh.stopRequestedByPlayer) {
              const dockedStop =
                sh.dockedStopIndex !== null ? shuttleStep.stops[sh.dockedStopIndex] : null;
              const shuttleKey = formatKeyCodeLabel(this.input.getKeyBindings().shuttleToggle) || "B";
              this.pushNotification(
                "vehicle",
                "Doors Open",
                `Stopped at ${dockedStop?.name ?? "campus stop"}. Press ${shuttleKey} to alight safely.`,
                "info",
                4.2
              );
            }
          }
          this.lastShuttlePhases.set(sh.id, sh.phase);
        }

        const posNow = this.getCurrentFocusPosition();
        const inArena = isInActionArena(posNow.x, posNow.z);
        this.vitals.step(
          dt,
          allowSprint && occ.phase === "OnFoot",
          isMovingInput && occ.phase === "OnFoot",
          inArena
        );

        // Step peaceful Sector H-12 campus activities when on campus
        if (!inArena) {
          this.campusActivities.advanceActivity(dt, posNow.x, posNow.z);
        }

        const activeVehIdNow = this.getActiveVehicleId();
        const arenaStep = this.arenaManager.tick(
          dt,
          [posNow.x, posNow.y, posNow.z],
          Boolean(activeVehIdNow)
        );
        if (arenaStep.rewardCredits > 0) {
          this.progression.awardCredits(arenaStep.rewardCredits);
        }
        if (arenaStep.damageToPlayer > 0 && this.dodgeInvulnSec <= 0 && inArena) {
          const dmg = this.vitals.applyArenaDamage(arenaStep.damageToPlayer, true);
          if (dmg.knockedOut) {
            this.arenaManager.stopActivity();
            this.vitals.recoverFromKnockout();
            this.forceRecoverToOnFoot(
              "arena_knockout",
              ACTION_ARENA_ENTRY[0],
              ACTION_ARENA_ENTRY[2],
              0
            );
            this.pushNotification(
              "combat",
              "Sparring Bout Ended",
              "Recovered at the South Ring Arena entrance with full health.",
              "warning",
              4.5
            );
          }
        }
      });
    }
    const physMs = performance.now() - physStart;

    const atm = this.env.step(simPausedByModal ? 0 : rawDt);
    this.syncVisuals(rawDt, atm, this.lastPlayerSpeedMs, this.lastCrouching, this.lastGrounded);
    this.renderer.render(this.scene, this.cameraCtrl.camera);

    const frameMs = performance.now() - frameStart;
    this.perf.recordFrame(frameMs, physMs);

    this.resourceSampleAccum += rawDt;
    if (this.resourceSampleAccum >= 1.0) {
      this.resourceSampleAccum = 0;
      const perfMem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory;
      const heapMb =
        perfMem && typeof perfMem.usedJSHeapSize === "number"
          ? perfMem.usedJSHeapSize / (1024 * 1024)
          : null;
      this.perf.recordResourceSample(this.renderer.getRenderStats(), heapMb);
    }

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
    const occ = this.occupancy.getSnapshot();
    const ridingShuttleId = this.getRidingShuttleId();
    const ridingShuttle = ridingShuttleId ? this.shuttleSim.getShuttle(ridingShuttleId) ?? null : null;
    const activeVehicleId = this.getActiveVehicleId();
    const activeVeh = activeVehicleId ? this.physics.getVehicleState(activeVehicleId) ?? null : null;

    // 1. Sync all vehicle visual rigs & live Electric Campus Shuttles FIRST so seat anchors have fresh world matrices
    const focusNowForCull = this.getCurrentFocusPosition();
    const viewerInArena = isInActionArena(focusNowForCull.x, focusNowForCull.z);
    for (const [id, phys] of this.physics.getVehicleStates()) {
      const rig = this.vehicleRigs.get(id);
      if (rig) {
        const vehInArena = isInActionArena(phys.position.x, phys.position.z);
        rig.group.visible = vehInArena === viewerInArena;
        if (rig.group.visible) {
          syncVehicleRig(rig, phys, atm.streetLightsOn, id === activeVehicleId, dt);
        }
      }
    }
    this.shuttleVisuals.sync(
      viewerInArena ? [] : this.shuttleSim.getShuttles(),
      dt,
      atm.daylightFactor,
      focusNowForCull
    );

    let focusPos: THREE.Vector3;
    let focusYaw = this.physics.getPlayerYaw();
    let vehSpeedMs = 0;
    let isElectric = false;

    const ridingSeatTransform =
      ridingShuttle && ridingShuttle.playerSeatIndex !== null
        ? this.shuttleVisuals.getPlayerSeatTransform(ridingShuttle.id, ridingShuttle.playerSeatIndex)
        : null;

    if (ridingShuttle) {
      const groundY = sampleTerrainHeight(ridingShuttle.position[0], ridingShuttle.position[1]);
      focusPos = ridingSeatTransform
        ? new THREE.Vector3(ridingSeatTransform.position.x, groundY, ridingSeatTransform.position.z)
        : new THREE.Vector3(ridingShuttle.position[0], groundY, ridingShuttle.position[1]);
      focusYaw = ridingShuttle.yawRad;
      vehSpeedMs = ridingShuttle.speedMs;
      isElectric = true;
      this.lastSpeedKmh = Math.round(Math.abs(vehSpeedMs) * 3.6);
    } else if (activeVeh) {
      focusPos = activeVeh.position.clone();
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(activeVeh.quaternion);
      focusYaw = Math.atan2(fwd.x, fwd.z);
      vehSpeedMs = activeVeh.speedMs;
      isElectric =
        activeVeh.spec.vehicleClass === "shuttle" ||
        activeVeh.spec.vehicleClass === "electric_shuttle" ||
        activeVeh.spec.vehicleClass === "scooter";
      this.lastSpeedKmh = Math.round(Math.abs(vehSpeedMs) * 3.6);
    } else {
      focusPos = this.physics.getPlayerPosition();
      this.lastSpeedKmh = Math.round(playerSpeedMs * 3.6);
    }

    const rawCamMode = this.cameraCtrl.getMode();
    const effectiveCamView =
      rawCamMode === "photo_orbit"
        ? "photo_orbit"
        : ridingShuttle
          ? rawCamMode === "first_person"
            ? "first_person"
            : "shuttle_passenger"
          : activeVeh
            ? rawCamMode === "first_person"
              ? "first_person"
              : "vehicle_chase"
            : rawCamMode;

    // 2. Render visible calibrated seated rider or shuttle passenger, or grounded locomotion on foot (RI-01..RI-10)
    const activeRig = activeVehicleId ? this.vehicleRigs.get(activeVehicleId) ?? null : null;
    const shuttleSeatSocket =
      ridingShuttle && ridingShuttle.playerSeatIndex !== null
        ? this.shuttleVisuals.getPlayerSeatSocket(ridingShuttle.id, ridingShuttle.playerSeatIndex)
        : null;

    if (ridingShuttle && shuttleSeatSocket) {
      this.avatar.updateMounted(dt, {
        seatId: "passenger_front",
        pose: "sit_shuttle",
        seatAnchor: shuttleSeatSocket.seatAnchor,
        leftGripTarget: shuttleSeatSocket.leftGripTarget,
        rightGripTarget: shuttleSeatSocket.rightGripTarget,
        leftFootpegTarget: shuttleSeatSocket.leftFootpegTarget,
        rightFootpegTarget: shuttleSeatSocket.rightFootpegTarget,
        steerAngleRad: 0,
        speedMs: ridingShuttle.speedMs,
        braking: ridingShuttle.phase === "approaching_stop",
        throttle: ridingShuttle.phase === "departing" ? 0.6 : 0.25,
        leanRad: 0,
        torsoForwardLeanRad: 0.04,
        openCabin: true,
        cameraView: effectiveCamView,
      });
    } else if (
      (occ.phase === "Seated" || occ.phase === "Entering") &&
      activeVeh &&
      activeRig &&
      activeRig.seatSocket.ready
    ) {
      const sock = activeRig.seatSocket;
      const leanRad = sock.seatAnchor.parent?.rotation.z ?? 0;
      const mountedPose =
        activeVeh.spec.vehicleClass === "bicycle" ? "ride_bicycle" : sock.spec.riderPose;
      this.avatar.updateMounted(dt, {
        seatId: sock.seatId,
        pose: mountedPose,
        seatAnchor: sock.seatAnchor,
        leftGripTarget: sock.leftGripTarget,
        rightGripTarget: sock.rightGripTarget,
        leftFootpegTarget: sock.leftFootpegTarget,
        rightFootpegTarget: sock.rightFootpegTarget,
        steerAngleRad: activeVeh.steerAngle,
        speedMs: activeVeh.speedMs,
        wheelSpeedMs: activeVeh.speedMs,
        braking: activeVeh.braking,
        throttle: activeVeh.throttle,
        leanRad,
        torsoForwardLeanRad: sock.spec.torsoForwardLeanRad,
        openCabin: sock.spec.openCabin,
        cameraView: effectiveCamView,
      });
    } else {
      this.avatar.update(
        dt,
        focusPos,
        focusYaw,
        playerSpeedMs,
        crouching,
        rawCamMode !== "first_person",
        grounded
      );
    }

    // Update HDRI sky, weather, PBR wetness & emissive night windows, animated pond water
    this.atmosphere.update(dt, atm, focusPos);
    this.pbr.setWetness(atm.wetness);
    this.pbr.setNightFactor(atm.streetLightsOn ? Math.max(0.45, 1 - atm.daylightFactor) : 0);
    this.pbr.updateWater(dt);

    // Update world tile streaming & active mission or route-guidance beacon
    const activeObj = this.missions.getActiveObjective();
    const routeLm = this.activeRouteLandmarkId
      ? getVerifiedLandmarkById(this.activeRouteLandmarkId) ?? null
      : null;
    const beaconTarget: [number, number, number] | null = routeLm
      ? [
          routeLm.entrancePosition[0],
          sampleTerrainHeight(routeLm.entrancePosition[0], routeLm.entrancePosition[2]),
          routeLm.entrancePosition[2],
        ]
      : activeObj
        ? activeObj.targetPosition
        : null;
    this.activeTiles = this.world.update(
      dt,
      focusPos,
      this.settings.graphics.drawDistanceM,
      atm.streetLightsOn,
      beaconTarget
    );

    // Advance rigged pedestrians, active sculpted road traffic, and mission objectives
    // (consistently paused whenever a modal or pending activity choice prompt is active — ST-09)
    const modalPaused =
      this.photoMode ||
      this.mapOpen ||
      Boolean(this.activeDialogue) ||
      Boolean(this.activeFoodMenu) ||
      this.hasPendingActivityPrompt();

    if (!modalPaused) {
      const shuttleBlockedZones = this.shuttleSim.getShuttles().map((sh) => ({
        x: sh.position[0],
        z: sh.position[1],
        radiusM: 3.1,
      }));
      this.npcTraffic.update(dt, focusPos, atm.daylightFactor, {
        timeOfDayHours: atm.timeOfDayHours,
        rainIntensity: atm.rainIntensity,
        externalBlockedZones: shuttleBlockedZones,
      });
    }

    // Update isolated Fictional Arcade District visuals & rivals
    this.arenaVisuals.update(dt, this.arenaManager.getSnapshot(), focusPos, atm.streetLightsOn);

    const posTuple: [number, number, number] = [focusPos.x, focusPos.y, focusPos.z];
    if (!modalPaused) {
      this.missions.tick(dt, posTuple, activeVehicleId ?? ridingShuttleId, {
        prevPlayerPos: this.prevFocusPos ?? posTuple,
        activeVehicleClass: ridingShuttle
          ? "shuttle"
          : activeVeh?.spec.vehicleClass === "bicycle"
            ? "motorcycle"
            : activeVeh?.spec.vehicleClass === "electric_shuttle"
              ? "shuttle"
              : activeVeh?.spec.vehicleClass ?? null,
        paused: false,
        inActionArena: isInActionArena(focusPos.x, focusPos.z),
      });
      this.checkLandmarks(focusPos);
    }
    this.prevFocusPos = posTuple;

    // Compute exact seated rider or shuttle passenger eye position in world space for first-person view
    let firstPersonEyePos: THREE.Vector3 | undefined;
    if (effectiveCamView === "first_person" && ridingShuttle && shuttleSeatSocket) {
      const seatWorld = new THREE.Vector3();
      shuttleSeatSocket.seatAnchor.updateWorldMatrix(true, false);
      shuttleSeatSocket.seatAnchor.getWorldPosition(seatWorld);
      firstPersonEyePos = seatWorld.add(new THREE.Vector3(0, 0.72, 0));
    } else if (effectiveCamView === "first_person" && activeVeh && activeRig?.seatSocket.ready) {
      const seatWorld = new THREE.Vector3();
      activeRig.seatSocket.seatAnchor.updateWorldMatrix(true, false);
      activeRig.seatSocket.seatAnchor.getWorldPosition(seatWorld);
      const vehUp = new THREE.Vector3(0, 1, 0).applyQuaternion(activeVeh.quaternion);
      const vehFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(activeVeh.quaternion);
      firstPersonEyePos = seatWorld
        .addScaledVector(vehUp, activeRig.seatSocket.spec.openCabin ? 0.75 : 0.64)
        .addScaledVector(vehFwd, activeRig.seatSocket.spec.openCabin ? 0.3 : 0.24);
    }

    // Update camera with Rapier obstacle collision avoidance
    this.cameraCtrl.update(
      dt,
      focusPos,
      focusYaw,
      Boolean(activeVehicleId),
      vehSpeedMs,
      (origin, dir, maxDist) => this.physics.raycastCameraObstacle(origin, dir, maxDist),
      firstPersonEyePos
    );

    // Update spatial audio layers with vehicle class, throttle load, surface, crowd & district context
    const audioDistrict = resolveDistrictAt(focusPos.x, focusPos.z);
    const audioSurface: "asphalt" | "pavers" | "grass" | "gravel" =
      audioDistrict.id === "south_ring_quarry"
        ? "gravel"
        : focusPos.x >= 196 && focusPos.x <= 238 && focusPos.z >= 292 && focusPos.z <= 332
          ? "pavers"
          : Boolean(activeVehicleId) || Boolean(ridingShuttleId)
            ? "asphalt"
            : "grass";
    const streetSummary = this.npcTraffic.getActiveSummary(focusPos, 45);
    const audioVehicleClass = ridingShuttle
      ? ("electric_shuttle" as const)
      : activeVeh?.spec.vehicleClass === "scooter"
        ? ("motorcycle" as const)
        : activeVeh?.spec.vehicleClass;
    this.audio.update(
      dt,
      playerSpeedMs,
      grounded,
      Boolean(activeVehicleId) || Boolean(ridingShuttleId),
      vehSpeedMs,
      isElectric,
      atm.rainIntensity,
      atm.daylightFactor,
      {
        vehicleClass: audioVehicleClass,
        throttleLoad: ridingShuttle ? Math.min(1, Math.abs(vehSpeedMs) / 14) : this.lastThrottleLoad,
        surface: audioSurface,
        nearbyCrowdCount: streetSummary.nearbyPedestrians,
        districtId: audioDistrict.id,
      }
    );
  }

  private checkLandmarks(pos: THREE.Vector3): void {
    if (isInActionArena(pos.x, pos.z)) {
      this.nearestLandmarkName = "Margalla Proving Grounds (Fictional Arcade)";
      this.lastBoundaryStatus = {
        status: "inside",
        distanceToEdgeM: 60,
        returnPoint: [pos.x, pos.z],
        warningMessage: null,
      };
      return;
    }

    // Authoritative verified public NUST H-12 landmark resolution (M12-T01..T04)
    const verifiedNearest = findNearestVerifiedLandmark(pos.x, pos.z, 140);
    this.nearestLandmarkName = verifiedNearest.label;

    for (const lm of this.worldData.landmarks) {
      const dx = lm.position[0] - pos.x;
      const dz = lm.position[2] - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 38 * 38) {
        if (this.progression.discoverLandmark(lm.id)) {
          this.audio.playCue("interact");
          this.pushNotification(
            "discovery",
            "Landmark Discovered",
            `${lm.name} (+25 Campus Credits)`,
            "success",
            4.0
          );
        }
      }
    }

    // Finite Sector H-12 campus boundary evaluation & graceful turnaround guidance (M11-T01, M11-T02).
    // Actors/vehicles inside the disconnected Fictional Arcade sector (X/Z > 2500 or arcade-proving-gt)
    // are contained strictly inside ACTION_ARENA_BOUNDS and never warped onto the peaceful campus.
    const activeVehIdForBounds = this.getActiveVehicleId();
    const inDisconnectedArcadeRegion =
      isInActionArena(pos.x, pos.z) ||
      (pos.x > 2500 && pos.z > 2500) ||
      activeVehIdForBounds === "arcade-proving-gt";

    if (inDisconnectedArcadeRegion) {
      if (!isInActionArena(pos.x, pos.z) && this.boundaryClampCooldownSec <= 0) {
        const clampedX = Math.max(
          ACTION_ARENA_BOUNDS.minX + 5,
          Math.min(ACTION_ARENA_BOUNDS.maxX - 5, pos.x)
        );
        const clampedZ = Math.max(
          ACTION_ARENA_BOUNDS.minZ + 5,
          Math.min(ACTION_ARENA_BOUNDS.maxZ - 5, pos.z)
        );
        if (activeVehIdForBounds) {
          const veh = this.physics.getVehicleState(activeVehIdForBounds);
          if (veh) {
            const groundY =
              this.physics.getArcadeFloorY() +
              veh.spec.heightM * 0.5 +
              veh.spec.suspensionRestM +
              0.15;
            this.physics.resetVehicleControlState(activeVehIdForBounds, {
              x: clampedX,
              y: groundY,
              z: clampedZ,
              yawRad: Math.atan2(4950 - clampedX, 4950 - clampedZ),
            });
          }
        } else {
          this.physics.teleportPlayer(
            clampedX,
            clampedZ,
            Math.atan2(4950 - clampedX, 4950 - clampedZ),
            this.physics.getArcadeFloorY()
          );
        }
        this.boundaryClampCooldownSec = 1.0;
        this.pushNotification(
          "system",
          "Proving Ground Perimeter",
          "Guided back inside the disconnected South Ring Arcade perimeter. Use Return to Campus to leave.",
          "info",
          3.4
        );
      }
      this.lastBoundaryStatus = evaluateCampusBoundary(
        this.worldData.spawnPoint[0],
        this.worldData.spawnPoint[2]
      );
    } else {
      const boundary = evaluateCampusBoundary(pos.x, pos.z);
      this.lastBoundaryStatus = boundary;
      if (boundary.status === "outside" && this.boundaryClampCooldownSec <= 0) {
        const [rx, rz] = boundary.returnPoint;
        if (activeVehIdForBounds) {
          const veh = this.physics.getVehicleState(activeVehIdForBounds);
          if (veh) {
            const groundY =
              sampleTerrainHeight(rx, rz) +
              veh.spec.heightM * 0.5 +
              veh.spec.suspensionRestM +
              0.15;
            this.physics.resetVehicleControlState(activeVehIdForBounds, {
              x: rx,
              y: groundY,
              z: rz,
              yawRad: Math.atan2(-rx, -rz),
            });
          }
        } else if (!this.getRidingShuttleId()) {
          this.physics.teleportPlayer(rx, rz, Math.atan2(-rx, -rz));
        }
        this.boundaryClampCooldownSec = 1.5;
        this.pushNotification(
          "system",
          "Campus Boundary Reached",
          "Guided back inside the NUST Sector H-12 playable campus perimeter.",
          "warning",
          3.8
        );
      }
    }

    // Deterministic spatial chunk streaming + active mission NPC pinning (M14-T01..T04)
    const activeObj = this.missions.getActiveObjective();
    const targetNpcId = activeObj?.targetNpcId ?? null;
    if (targetNpcId !== this.lastPinnedMissionNpcId) {
      if (this.lastPinnedMissionNpcId) {
        this.chunkStreamer.unpinEntity(this.lastPinnedMissionNpcId);
      }
      if (targetNpcId) {
        this.chunkStreamer.pinEntity(targetNpcId);
      }
      this.lastPinnedMissionNpcId = targetNpcId;
    }
    this.chunkStreamer.update(pos.x, pos.z);
    this.chunkStreamer.flushLoadingQueue();

    // Auto-clear active route guidance when arriving at verified landmark entrance
    if (this.activeRouteLandmarkId) {
      const dest = getVerifiedLandmarkById(this.activeRouteLandmarkId);
      if (dest) {
        const distEnt = Math.hypot(
          dest.entrancePosition[0] - pos.x,
          dest.entrancePosition[2] - pos.z
        );
        const distCenter = Math.hypot(dest.position[0] - pos.x, dest.position[2] - pos.z);
        if (Math.min(distEnt, distCenter) <= 16) {
          this.activeRouteLandmarkId = null;
          this.audio.playCue("interact");
          this.pushNotification(
            "system",
            "Destination Reached",
            `Arrived at ${dest.displayName}.`,
            "success",
            3.5
          );
        }
      } else {
        this.activeRouteLandmarkId = null;
      }
    }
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
    const bindings = this.input.getKeyBindings();
    const interactKey = formatKeyCodeLabel(bindings.interact) || "E";
    const vehicleKey = formatKeyCodeLabel(bindings.vehicleToggle) || "F";
    const shuttleKey = formatKeyCodeLabel(bindings.shuttleToggle) || "B";

    if (this.activeDialogue) return `Press ${interactKey} or click Next to continue dialogue`;
    const occ = this.occupancy.getSnapshot();
    if (this.occupancy.isShuttlePassenger()) {
      const sh = this.shuttleSim.getPlayerBoardedShuttle();
      if (sh && (sh.phase === "boarding" || sh.speedMs < 1.5)) {
        return `Press ${shuttleKey} to alight from Electric Shuttle`;
      }
      return sh?.stopRequestedByPlayer
        ? `Stop Requested - Press ${shuttleKey} again for immediate curb stop`
        : `Press ${shuttleKey} to request next shuttle stop`;
    }
    if (occ.phase === "Seated") return `Press ${vehicleKey} to exit vehicle`;
    if (occ.phase === "Entering") return "Mounting vehicle...";
    if (occ.phase !== "OnFoot") return null;

    const pos = this.physics.getPlayerPosition();
    const boardableShuttle = this.shuttleSim.findBoardableShuttle(pos.x, pos.z, 10.5);
    const shuttleSuffix = boardableShuttle
      ? ` | Press ${shuttleKey} to board ${boardableShuttle.shuttle.name}`
      : "";

    const npc = this.npcTraffic.findNearestStoryNpc(pos, 5.5);
    if (npc) return `Press ${interactKey} to speak with ${npc.name} (${npc.role})${shuttleSuffix}`;

    const vehId = this.findNearestVehicle(pos, 5.5);
    if (vehId) {
      const spec = this.runtimeVehicleSpecs.find((v) => v.id === vehId);
      const verb = spec?.vehicleClass === "bicycle" ? "ride" : "drive";
      return `Press ${vehicleKey} to ${verb} ${spec?.name ?? "vehicle"}${shuttleSuffix}`;
    }

    if (boardableShuttle) {
      return `Press ${shuttleKey} to board ${boardableShuttle.shuttle.name} (${boardableShuttle.availableSeats} seats open)`;
    }

    if (!isInActionArena(pos.x, pos.z) && !this.campusActivities.getSnapshot().activeActivity) {
      const nearAct = this.campusActivities.findNearestActivity(pos.x, pos.z, 12.0);
      if (nearAct) {
        return `Press ${interactKey} to join ${nearAct.activity.title}`;
      }
    }
    return null;
  }

  private selectInitialDialogueNode(npc: StoryNpc): { node: DialogueNode | undefined; index: number } {
    const nodes = npc.dialogueNodes;
    if (!nodes || nodes.length === 0) return { node: undefined, index: 0 };

    const activeObj = this.missions.getActiveObjective();
    if (
      activeObj &&
      (!activeObj.targetNpcId || activeObj.targetNpcId === npc.id) &&
      (activeObj.type === "choice_branch" || activeObj.type === "arena_event")
    ) {
      const choiceOpts = activeObj.choiceOptions ?? [];
      const matchIdx = nodes.findIndex((n) =>
        Boolean(
          n.choices?.some(
            (c) =>
              (activeObj.type === "arena_event" && c.missionAction === "decline_sparring") ||
              choiceOpts.includes(c.id) ||
              (c.worldFlag !== undefined && choiceOpts.includes(c.worldFlag)) ||
              (c.missionAction !== undefined && choiceOpts.includes(c.missionAction))
          )
        )
      );
      if (matchIdx >= 0) {
        return { node: nodes[matchIdx], index: matchIdx };
      }
    }
    return { node: nodes[0], index: 0 };
  }

  private buildDialogueStateForNode(
    npc: StoryNpc,
    node: DialogueNode | undefined,
    lineIndex: number,
    replyText: string | null = null
  ): ActiveDialogueState {
    const baseChoices: ActiveDialogueChoiceView[] =
      node?.choices?.map((c) => ({
        id: c.id,
        label: c.label,
        relationshipHint:
          c.relationshipDelta > 0
            ? "+Trust"
            : c.relationshipDelta < 0
              ? "Cautious"
              : undefined,
      })) ?? [];
    if (npc.id === "npc_naveed") {
      baseChoices.push({
        id: "__open_canteen_menu",
        label: "Open Chai & Courtyard Canteen Menu",
      });
    }
    const totalSteps =
      npc.dialogueNodes && npc.dialogueNodes.length > 0
        ? npc.dialogueNodes.length
        : npc.dialogueLines.length;
    return {
      npc,
      lineIndex,
      totalSteps,
      nodeId: node?.id,
      nodeText: node?.text ?? null,
      choices: baseChoices.length > 0 ? baseChoices : undefined,
      urduDraft: node?.urduDraftText ?? null,
      languageReviewStatus: npc.languageReviewStatus ?? null,
      replyText,
    };
  }

  public handleInteract(): void {
    if (this.state !== "running") return;
    this.audio.unlock();
    if (this.hasPendingActivityPrompt()) return;
    if (this.activeFoodMenu) {
      this.closeFoodMenu();
      return;
    }
    if (this.activeDialogue) {
      this.advanceDialogue();
      return;
    }
    if (this.mapOpen || this.photoMode) return;
    if (this.occupancy.getSnapshot().phase !== "OnFoot") return;

    const playerPos = this.physics.getPlayerPosition();
    const npc = this.npcTraffic.findNearestStoryNpc(playerPos, 5.8);
    if (!npc) {
      // Check for nearby peaceful Sector H-12 campus activity (M31)
      if (!isInActionArena(playerPos.x, playerPos.z)) {
        const nearAct = this.campusActivities.findNearestActivity(playerPos.x, playerPos.z, 12.0);
        if (nearAct && !this.campusActivities.getSnapshot().activeActivity) {
          this.startCampusActivity(nearAct.activity.id);
        }
      }
      return;
    }

    this.audio.playCue("interact");
    this.avatar.triggerAction("wave", 1.2);
    this.input.exitPointerLock();
    this.missions.notifyNpcInteraction(npc.id);
    if (npc.missionId && !this.missions.getActiveMission()) {
      const st = this.missions.getStatus(npc.missionId);
      if (st === "available") {
        this.missions.offerMission(npc.missionId);
        if (!npc.dialogueNodes?.some((n) => n.choices && n.choices.length > 0)) {
          this.missions.startMission(npc.missionId);
        }
      }
    }
    const { node: initialNode, index: initialIdx } = this.selectInitialDialogueNode(npc);
    this.activeDialogue = this.buildDialogueStateForNode(npc, initialNode, initialIdx, null);
    this.npcTraffic.setProtectedConversationActor(`story:${npc.id}`);
    this.emitHudSnapshot();
  }

  public selectDialogueChoice(choiceId: string): void {
    if (!this.activeDialogue) return;
    const { npc, nodeId } = this.activeDialogue;

    if (choiceId === "__open_canteen_menu") {
      this.activeDialogue = null;
      this.npcTraffic.setProtectedConversationActor(null);
      this.openFoodMenu("stall_naveed_canteen");
      return;
    }

    const nodes = npc.dialogueNodes ?? [];
    const currentNode = nodes.find((n) => n.id === nodeId) ?? nodes[0];
    const choice = currentNode?.choices?.find((c) => c.id === choiceId);
    if (!choice) {
      this.advanceDialogue();
      return;
    }

    this.audio.playCue("choice");
    this.missions.recordDialogueChoice(
      npc.id,
      choice.id,
      choice.relationshipDelta,
      choice.worldFlag,
      choice.missionAction
    );

    if (choice.missionAction === "accept" && npc.missionId && !this.missions.getActiveMission()) {
      this.missions.startMission(npc.missionId);
    } else if (
      choice.missionAction === "accept_timed" &&
      npc.missionId &&
      !this.missions.getActiveMission()
    ) {
      this.missions.startMission(npc.missionId, { startTimedOption: true });
    } else if (
      choice.missionAction === "accept_untimed" &&
      npc.missionId &&
      !this.missions.getActiveMission()
    ) {
      this.missions.startMission(npc.missionId, { startTimedOption: false });
    } else if (choice.missionAction === "decline" && npc.missionId) {
      this.missions.declineMission(npc.missionId);
    } else if (choice.missionAction === "decline_sparring") {
      this.missions.declineOptionalArenaEvent(choice.worldFlag);
    }

    this.world?.setWorldConsequenceFlags(new Set(this.missions.getWorldFlags()));

    const nextNode = choice.nextNodeId ? nodes.find((n) => n.id === choice.nextNodeId) : undefined;
    if (nextNode) {
      const nextIdx = Math.max(0, nodes.indexOf(nextNode));
      this.activeDialogue = this.buildDialogueStateForNode(npc, nextNode, nextIdx, choice.replyText);
    } else if (choice.replyText) {
      this.activeDialogue = {
        npc,
        lineIndex: Math.max(0, npc.dialogueLines.length - 1),
        nodeId: undefined,
        choices: undefined,
        urduDraft: null,
        languageReviewStatus: npc.languageReviewStatus ?? null,
        replyText: choice.replyText,
      };
    } else {
      this.activeDialogue = null;
      this.npcTraffic.setProtectedConversationActor(null);
    }
    this.emitHudSnapshot();
  }

  public advanceDialogue(): void {
    if (!this.activeDialogue) return;
    const { npc, lineIndex, nodeId, replyText } = this.activeDialogue;
    if (replyText && !nodeId) {
      this.activeDialogue = null;
      this.npcTraffic.setProtectedConversationActor(null);
      this.emitHudSnapshot();
      return;
    }
    const nodes = npc.dialogueNodes;
    if (nodes && nodes.length > 0 && nodeId) {
      const idx = nodes.findIndex((n) => n.id === nodeId);
      if (idx >= 0 && idx + 1 < nodes.length) {
        const nextNode = nodes[idx + 1]!;
        this.activeDialogue = this.buildDialogueStateForNode(npc, nextNode, idx + 1, null);
        this.emitHudSnapshot();
        return;
      }
      this.activeDialogue = null;
      this.npcTraffic.setProtectedConversationActor(null);
      this.emitHudSnapshot();
      return;
    }
    if (lineIndex + 1 < npc.dialogueLines.length) {
      this.activeDialogue = {
        ...this.activeDialogue,
        lineIndex: lineIndex + 1,
      };
    } else {
      this.activeDialogue = null;
      this.npcTraffic.setProtectedConversationActor(null);
    }
    this.emitHudSnapshot();
  }

  public closeDialogue(): void {
    this.activeDialogue = null;
    this.npcTraffic?.setProtectedConversationActor(null);
    this.emitHudSnapshot();
  }

  public openFoodMenu(stallId: FoodStallId = "stall_naveed_canteen"): void {
    if (this.hasPendingActivityPrompt()) return;
    const stall = FOOD_STALLS.find((s) => s.id === stallId) ?? FOOD_STALLS[0];
    if (!stall) return;
    this.input.exitPointerLock();
    const items = FOOD_MENU_ITEMS.filter((item) => item.availableAtStalls.includes(stall.id)).map(
      (item) => ({
        id: item.id,
        name: item.name,
        priceCredits: item.priceCredits,
        staminaRestore: item.staminaRecovery,
        description: `${item.description} (${item.buffLabel})`,
      })
    );
    this.activeFoodMenu = {
      stallId: stall.id,
      vendorName: `${stall.name} (${stall.proprietorName})`,
      items,
    };
    this.emitHudSnapshot();
  }

  public purchaseFoodItem(itemId: string): boolean {
    const vitSnap = this.vitals.getSnapshot();
    const res = purchaseMenuItem(
      itemId,
      this.progression.getCredits(),
      vitSnap.stamina,
      vitSnap.maxStamina
    );
    if (!res.ok) {
      this.audio.playCue("warning");
      this.pushNotification(
        "system",
        "Cannot Complete Order",
        res.reason === "insufficient_credits"
          ? `Requires ${res.priceCredits} Campus Credits.`
          : "Selected menu item is unavailable.",
        "warning",
        3.2
      );
      this.emitHudSnapshot();
      return false;
    }
    this.progression.spendCredits(res.priceCredits);
    this.vitals.restoreStamina(res.staminaDelta);
    this.audio.playCue("purchase");
    this.pushNotification(
      "system",
      "Chai & Courtyard Canteen",
      `Enjoyed ${itemId.replace(/_/g, " ")} (+${Math.round(res.staminaDelta)} STA, -${res.priceCredits} CR).`,
      "success",
      3.5
    );
    this.emitHudSnapshot();
    return true;
  }

  public closeFoodMenu(): void {
    this.activeFoodMenu = null;
    this.emitHudSnapshot();
  }

  public skipActivePresentation(): void {
    if (this.missions.skipActivePresentation()) {
      this.input.clearKeys();
      this.audio.playCue("interact");
      this.world?.setWorldConsequenceFlags(new Set(this.missions.getWorldFlags()));
      this.emitHudSnapshot();
    }
  }

  private forceRecoverToOnFoot(
    reason: string,
    targetX: number,
    targetZ: number,
    targetYaw?: number,
    overrideGroundY?: number
  ): void {
    const boardedShuttle = this.shuttleSim.getPlayerBoardedShuttle();
    if (boardedShuttle) {
      this.shuttleSim.alightPlayer(boardedShuttle.id, true);
    }
    const prevVehId = this.getActiveVehicleId();
    const simSec = this.clock.getSimulationTime();
    if (prevVehId) {
      this.physics.resetVehicleControlState(prevVehId);
    }
    const req = this.occupancy.dispatch({
      type: "REQUEST_RECOVER",
      reason,
      simTimeSec: simSec,
    });
    const activeGen = req.accepted
      ? req.next.transitionGeneration
      : this.occupancy.getSnapshot().transitionGeneration;

    this.physics.teleportPlayer(targetX, targetZ, targetYaw, overrideGroundY);
    this.physics.setPlayerDrivingCollisionPolicy("on_foot_default");

    if (this.occupancy.getSnapshot().phase === "Recovering") {
      this.occupancy.dispatch({
        type: "COMPLETE_RECOVER",
        transitionGeneration: activeGen,
        playerColliderRestored: this.physics.isPlayerColliderEnabled(),
        simTimeSec: simSec,
      });
    }
    this.notifications.clearCategory("vehicle");
    if (!this.photoMode) {
      this.cameraCtrl.setMode("third_person");
    }
  }

  public handleShuttleToggle(): void {
    if (this.state !== "running") return;
    this.audio.unlock();
    if (
      this.photoMode ||
      this.mapOpen ||
      this.activeDialogue ||
      this.activeFoodMenu ||
      this.hasPendingActivityPrompt()
    ) {
      return;
    }

    const simSec = this.clock.getSimulationTime();
    const occ = this.occupancy.getSnapshot();
    const shuttleKey = formatKeyCodeLabel(this.input.getKeyBindings().shuttleToggle) || "B";

    if (this.occupancy.isShuttlePassenger()) {
      const boarded = this.shuttleSim.getPlayerBoardedShuttle();
      const shuttleId = boarded?.id ?? occ.vehicleId;
      if (!shuttleId) {
        const [sx, , sz] = this.worldData.spawnPoint;
        this.forceRecoverToOnFoot("shuttle_desync_recovery", sx, sz);
        this.emitHudSnapshot();
        return;
      }

      const forceImmediate = Boolean(boarded?.stopRequestedByPlayer && boarded.phase !== "boarding");
      const alightRes = this.shuttleSim.alightPlayer(shuttleId, forceImmediate);
      if (alightRes.alighted && alightRes.alightPose) {
        const [rawAx, rawAz, ayaw] = alightRes.alightPose;
        const safeAlight = this.physics.validateSafeOnFootPosition(rawAx, rawAz, 12);
        const ax = safeAlight.ok ? safeAlight.position.x : rawAx;
        const az = safeAlight.ok ? safeAlight.position.z : rawAz;
        if (alightRes.stopId) {
          this.lastShuttleStopId = alightRes.stopId;
        }
        const exitReq = this.occupancy.dispatch({
          type: "REQUEST_EXIT",
          simTimeSec: simSec,
          candidateClear: safeAlight.ok,
        });
        if (!safeAlight.ok || !exitReq.accepted) {
          // If the exact curb candidate was obstructed, recover cleanly to nearest open plaza curb
          const fallbackSafe = this.physics.validateSafeOnFootPosition(
            boarded?.position[0] ?? rawAx,
            boarded?.position[1] ?? rawAz,
            24
          );
          const fx = fallbackSafe.ok ? fallbackSafe.position.x : this.worldData.spawnPoint[0];
          const fz = fallbackSafe.ok ? fallbackSafe.position.z : this.worldData.spawnPoint[2];
          this.forceRecoverToOnFoot("shuttle_alight_safe_fallback", fx, fz, ayaw);
        } else {
          this.physics.teleportPlayer(ax, az, ayaw, safeAlight.position.y);
          this.physics.setPlayerDrivingCollisionPolicy("on_foot_default");
          const completeExit = this.occupancy.dispatch({
            type: "COMPLETE_EXIT",
            transitionGeneration: exitReq.next.transitionGeneration,
            playerColliderRestored: this.physics.isPlayerColliderEnabled(),
            simTimeSec: simSec,
          });
          if (!completeExit.accepted) {
            this.forceRecoverToOnFoot("shuttle_alight_fallback", ax, az, ayaw, safeAlight.position.y);
          }
        }
        if (!this.photoMode) {
          this.cameraCtrl.setMode("third_person");
        }
        this.audio.playCue("interact");
        this.pushNotification(
          "vehicle",
          "Alighted from Shuttle",
          alightRes.stopName
            ? `Stepped onto the left curb at ${alightRes.stopName}.`
            : "Stepped safely onto the left campus curb.",
          "info",
          3.6
        );
        this.emitHudSnapshot();
        return;
      }

      if (alightRes.stopRequested) {
        this.audio.playCue("choice");
        this.pushNotification(
          "vehicle",
          "Stop Requested",
          `Shuttle doors will open at ${alightRes.stopName ?? "the next stop"}. Press ${shuttleKey} again for an immediate curb stop.`,
          "info",
          4.0
        );
        this.emitHudSnapshot();
      }
      return;
    }

    if (occ.phase !== "OnFoot") {
      return;
    }

    const playerPos = this.physics.getPlayerPosition();
    if (isInActionArena(playerPos.x, playerPos.z)) {
      this.pushNotification(
        "vehicle",
        "Campus Shuttle Service",
        "Electric shuttles operate exclusively on the peaceful NUST Sector H-12 campus loop.",
        "info",
        3.5
      );
      this.emitHudSnapshot();
      return;
    }

    const boardable = this.shuttleSim.findBoardableShuttle(playerPos.x, playerPos.z, 10.5);
    if (!boardable) {
      const hudInfo = this.shuttleSim.getServiceHudSnapshot(playerPos.x, playerPos.z);
      this.pushNotification(
        "vehicle",
        "Electric Campus Shuttle",
        `${hudInfo.nextShuttleName} arrives at ${hudInfo.nearestStopName} in ${Math.ceil(hudInfo.nextShuttleEtaSec)}s. Stand near a stop when it slows down to board.`,
        "info",
        3.8
      );
      this.emitHudSnapshot();
      return;
    }

    const boardRes = this.shuttleSim.boardPlayer(boardable.shuttle.id);
    if (!boardRes.ok || boardRes.seatIndex === null) {
      this.pushNotification(
        "vehicle",
        "Cannot Board Shuttle",
        boardRes.reason === "shuttle_full"
          ? "All 6 passenger seats are currently occupied. Catch the next shuttle."
          : "Wait until the shuttle slows down at a campus stop before boarding.",
        "warning",
        3.5
      );
      this.emitHudSnapshot();
      return;
    }

    const enterReq = this.occupancy.beginPassengerEnter({
      actorId: DEFAULT_ACTOR_ID,
      vehicleId: boardable.shuttle.id,
      seatId: "shuttle_passenger",
      passengerSeatIndex: boardRes.seatIndex,
      vehicleExists: true,
      vehicleReady: true,
      distanceM: boardable.distanceM,
      maxRangeM: 12.0,
      vehicleSpeedMs: boardable.shuttle.speedMs,
      maxEntrySpeedMs: 5.5,
      simTimeSec: simSec,
    });
    if (!enterReq.accepted) {
      this.shuttleSim.alightPlayer(boardable.shuttle.id, true);
      this.emitHudSnapshot();
      return;
    }

    const done = this.occupancy.dispatch({
      type: "COMPLETE_ENTER",
      transitionGeneration: enterReq.next.transitionGeneration,
      modelReady: this.avatar.isRigReady(),
      seatSocketReady: true,
      colliderPolicyApplied: !this.physics.isPlayerColliderEnabled(),
      simTimeSec: simSec,
    });
    if (!done.accepted) {
      this.shuttleSim.alightPlayer(boardable.shuttle.id, true);
      this.forceRecoverToOnFoot("shuttle_board_rollback", playerPos.x, playerPos.z);
      this.emitHudSnapshot();
      return;
    }

    const nearestStop = this.shuttleSim.findNearbyStop(playerPos.x, playerPos.z, 18);
    if (nearestStop) {
      this.lastShuttleStopId = nearestStop.stop.id;
    }
    this.cameraCtrl.setMode("shuttle_passenger");
    this.cameraCtrl.setOrbitAngles(boardable.shuttle.yawRad + Math.PI + 0.35, 0.24);
    this.audio.playShuttleStopChime();
    this.pushNotification(
      "vehicle",
      "Electric Shuttle Boarded",
      `Riding ${boardable.shuttle.name} (Seat ${boardRes.seatIndex + 1}/6) toward ${boardRes.nextStopName ?? "next stop"}. Press ${shuttleKey} to request stop.`,
      "success",
      4.2
    );
    this.emitHudSnapshot();
  }

  public startCampusActivity(activityId: string, optionId?: string): boolean {
    const res = this.campusActivities.startActivity(activityId, optionId);
    if (!res.ok) {
      this.pushNotification("mission", "Campus Activity", res.message, "warning", 3.2);
      this.emitHudSnapshot();
      return false;
    }
    this.audio.playCue("interact");
    if (res.snapshot.pendingPrompt) {
      this.input.exitPointerLock();
    }
    this.pushNotification("mission", "Campus Activity Started", res.message, "info", 4.0);
    this.emitHudSnapshot();
    return true;
  }

  public submitCampusActivityChoice(choiceIndex: number): boolean {
    const res = this.campusActivities.submitActivityChoice(choiceIndex);
    if (!res.ok) {
      this.audio.playCue("warning");
      this.emitHudSnapshot();
      return false;
    }
    this.audio.playCue("choice");
    this.pushNotification("mission", "Activity Response", res.message, "info", 3.5);
    this.emitHudSnapshot();
    return true;
  }

  public cancelCampusActivity(): void {
    const res = this.campusActivities.cancelActiveActivity();
    if (res.cancelled) {
      this.pushNotification("mission", "Activity Cancelled", res.snapshot.statusMessage, "info", 3.0);
    }
    this.emitHudSnapshot();
  }

  public setRouteGuidance(landmarkId: string | null): void {
    if (!landmarkId) {
      this.activeRouteLandmarkId = null;
      this.emitHudSnapshot();
      return;
    }
    const lm = getVerifiedLandmarkById(landmarkId);
    if (!lm) {
      this.pushNotification(
        "system",
        "Unverified Destination",
        "Route guidance requires a verified NUST Sector H-12 landmark.",
        "warning",
        3.2
      );
      this.emitHudSnapshot();
      return;
    }
    this.activeRouteLandmarkId = lm.id;
    this.audio.playCue("interact");
    this.pushNotification(
      "system",
      "Route Guidance Set",
      `Following beacon to ${lm.displayName} (${lm.acronym}).`,
      "info",
      3.5
    );
    this.emitHudSnapshot();
  }

  public handleVehicleToggle(): void {
    if (this.state !== "running") return;
    this.audio.unlock();
    if (
      this.photoMode ||
      this.mapOpen ||
      this.activeDialogue ||
      this.activeFoodMenu ||
      this.hasPendingActivityPrompt()
    ) {
      return;
    }

    if (this.occupancy.isShuttlePassenger()) {
      this.handleShuttleToggle();
      return;
    }

    const simSec = this.clock.getSimulationTime();
    const occ = this.occupancy.getSnapshot();

    if (occ.phase === "Seated" && occ.vehicleId) {
      const vehId = occ.vehicleId;
      const safeExit = this.physics.findSafeExitPosition(vehId);
      const exitReq = this.occupancy.dispatch({
        type: "REQUEST_EXIT",
        simTimeSec: simSec,
        candidateClear: safeExit.ok,
        reasonIfBlocked: safeExit.ok ? undefined : safeExit.reason,
      });

      if (!exitReq.accepted) {
        this.pushNotification(
          "vehicle",
          "Exit Obstructed",
          "Move slightly clear of walls or obstacles to exit safely.",
          "warning",
          3.0
        );
        this.emitHudSnapshot();
        return;
      }

      if (safeExit.ok) {
        this.physics.teleportPlayer(
          safeExit.position.x,
          safeExit.position.z,
          undefined,
          safeExit.position.y
        );
      }
      this.physics.setPlayerDrivingCollisionPolicy("on_foot_default");
      const completeExit = this.occupancy.dispatch({
        type: "COMPLETE_EXIT",
        transitionGeneration: exitReq.next.transitionGeneration,
        playerColliderRestored: this.physics.isPlayerColliderEnabled(),
        simTimeSec: simSec,
      });
      if (!completeExit.accepted) {
        const [sx, , sz] = this.worldData.spawnPoint;
        this.forceRecoverToOnFoot("exit_completion_fallback", sx, sz);
      }
      this.audio.playCue("interact");
      this.emitHudSnapshot();
      return;
    }

    if (occ.phase !== "OnFoot") {
      return;
    }

    const playerPos = this.physics.getPlayerPosition();
    const nearId = this.findNearestVehicle(playerPos, 6.0);
    if (!nearId) return;

    const veh = this.physics.getVehicleState(nearId);
    const rig = this.vehicleRigs.get(nearId);
    const dist = veh ? Math.hypot(veh.position.x - playerPos.x, veh.position.z - playerPos.z) : Infinity;

    const enterReq = this.occupancy.dispatch({
      type: "REQUEST_ENTER",
      actorId: DEFAULT_ACTOR_ID,
      vehicleId: nearId,
      seatId: "driver",
      vehicleExists: Boolean(veh),
      vehicleReady: Boolean(rig?.seatSocket.ready),
      distanceM: dist,
      maxRangeM: 6.0,
      vehicleSpeedMs: veh ? veh.speedMs : 0,
      maxEntrySpeedMs: 5.5,
      simTimeSec: simSec,
    });
    if (!enterReq.accepted) {
      this.emitHudSnapshot();
      return;
    }

    const gen = enterReq.next.transitionGeneration;
    const finalizeEnter = (modelReady: boolean): void => {
      if (this.state === "disposed") return;
      const cur = this.occupancy.getSnapshot();
      if (cur.phase !== "Entering" || cur.transitionGeneration !== gen) return;

      const currentRig = this.vehicleRigs.get(nearId);
      const seatReady = Boolean(currentRig?.seatSocket.ready);
      const colliderDisabled = !this.physics.isPlayerColliderEnabled();

      if (!modelReady || !seatReady || !colliderDisabled) {
        this.occupancy.dispatch({
          type: "FAIL_ENTER",
          transitionGeneration: gen,
          reason: !modelReady
            ? "rider_model_load_failed"
            : !seatReady
              ? "seat_socket_unavailable"
              : "collider_policy_not_applied",
          simTimeSec: this.clock.getSimulationTime(),
        });
        this.pushNotification(
          "system",
          "Could Not Mount Vehicle",
          "Rider model or seat socket was not ready. Try again.",
          "warning",
          3.5
        );
        return;
      }

      const done = this.occupancy.dispatch({
        type: "COMPLETE_ENTER",
        transitionGeneration: gen,
        modelReady: true,
        seatSocketReady: true,
        colliderPolicyApplied: true,
        simTimeSec: this.clock.getSimulationTime(),
      });
      if (done.accepted) {
        this.cameraCtrl.setMode("vehicle_chase");
        this.audio.playCue("interact");
        const spec = this.runtimeVehicleSpecs.find((v) => v.id === nearId);
        const actionVerb = spec?.vehicleClass === "bicycle" ? "Riding" : "Driving";
        this.pushNotification("vehicle", "Vehicle Boarded", `${actionVerb} ${spec?.name ?? nearId}`, "info", 3.5);
        this.emitHudSnapshot();
      }
    };

    if (this.avatar.isRigReady()) {
      finalizeEnter(true);
    } else {
      void this.avatar.waitForRigReady().then((ready) => finalizeEnter(ready));
    }
  }

  public triggerArenaStrike(): void {
    if (
      this.state !== "running" ||
      this.getActiveVehicleId() ||
      this.photoMode ||
      this.mapOpen ||
      this.activeDialogue ||
      this.activeFoodMenu ||
      this.hasPendingActivityPrompt()
    )
      return;
    const pos = this.physics.getPlayerPosition();
    if (!isInActionArena(pos.x, pos.z)) {
      return;
    }
    if (!this.vitals.consumeStamina(12)) {
      this.pushNotification("combat", "Low Stamina", "Catch your breath before striking again.", "warning", 2.0);
      this.emitHudSnapshot();
      return;
    }
    this.avatar.triggerAction("punch", 0.42);
    const res = this.arenaManager.playerMeleeStrike(pos.x, pos.z, this.physics.getPlayerYaw());
    if (res.hit) {
      this.audio.playCue("interact");
      if (res.rewardCredits > 0) this.progression.awardCredits(res.rewardCredits);
    }
    this.emitHudSnapshot();
  }

  public triggerArenaDodge(): void {
    if (
      this.state !== "running" ||
      this.getActiveVehicleId() ||
      this.photoMode ||
      this.mapOpen ||
      this.activeDialogue ||
      this.activeFoodMenu ||
      this.hasPendingActivityPrompt()
    )
      return;
    const pos = this.physics.getPlayerPosition();
    if (!isInActionArena(pos.x, pos.z)) return;
    if (!this.vitals.consumeStamina(16)) return;
    this.dodgeInvulnSec = 0.55;
    this.avatar.triggerAction("dodge", 0.45);
    this.audio.playCue("interact");
    this.emitHudSnapshot();
  }

  public startArenaSparring(): void {
    const activeVehId = this.getActiveVehicleId();
    const refPos = activeVehId
      ? this.physics.getVehicleState(activeVehId)?.position ?? this.physics.getPlayerPosition()
      : this.physics.getPlayerPosition();
    if (activeVehId) {
      const safe = this.physics.findSafeExitPosition(activeVehId);
      const tx = safe.ok ? safe.position.x : ACTION_ARENA_ENTRY[0];
      const tz = safe.ok ? safe.position.z : ACTION_ARENA_ENTRY[2];
      const ty = safe.ok ? safe.position.y : undefined;
      this.forceRecoverToOnFoot("start_arena_sparring", tx, tz, undefined, ty);
    }
    const pos = this.physics.getPlayerPosition();
    const res = this.arenaManager.startSparring(pos.x || refPos.x, pos.z || refPos.z);
    if (!res.ok) {
      this.pushNotification(
        "combat",
        "Peaceful Campus Core",
        "Travel to South Ring Quarry Arena to start sparring.",
        "warning",
        3.5
      );
    } else {
      this.pushNotification("combat", "Sparring Started", "Use J or Click to strike and K to dodge.", "info", 4.0);
    }
    this.emitHudSnapshot();
  }

  public startArenaPursuit(): void {
    const activeVehId = this.getActiveVehicleId();
    const pos = activeVehId
      ? this.physics.getVehicleState(activeVehId)?.position ?? this.physics.getPlayerPosition()
      : this.physics.getPlayerPosition();
    const res = this.arenaManager.startPursuit(pos.x, pos.z);
    if (!res.ok) {
      this.pushNotification(
        "combat",
        "Peaceful Campus Core",
        "Travel to South Ring Quarry Arena to start Stunt Pursuit.",
        "warning",
        3.5
      );
    } else {
      this.pushNotification(
        "combat",
        "South Ring Pursuit Active",
        "Hit all 5 glowing amber checkpoints around the quarry ring!",
        "info",
        4.5
      );
    }
    this.emitHudSnapshot();
  }

  public stopArenaActivity(): void {
    this.arenaManager.stopActivity();
    this.notifications.clearCategory("combat");
    this.emitHudSnapshot();
  }

  public travelToArcadeDistrict(): void {
    const arcadeY = this.physics.getArcadeFloorY();
    this.forceRecoverToOnFoot(
      "teleport_to_arena",
      ACTION_ARENA_ENTRY[0],
      ACTION_ARENA_ENTRY[2],
      0,
      arcadeY
    );
    this.cameraCtrl.setYaw(Math.PI);
    this.mapOpen = false;
    this.pushNotification(
      "combat",
      "Fictional Arcade District",
      "Entered the disconnected off-campus proving grounds. Campus remains peaceful.",
      "info",
      4.5
    );
    this.emitHudSnapshot();
  }

  public teleportToActionArena(): void {
    this.travelToArcadeDistrict();
  }

  public returnToCampus(): void {
    const exitRes = this.arenaManager.exitArcadeToCampus();
    this.notifications.clearCategory("combat");
    const [rx, rz] = exitRes.returnPoint ?? CAMPUS_RETURN_POINT;
    this.forceRecoverToOnFoot("return_to_campus", rx, rz, 0);
    this.lastBoundaryStatus = evaluateCampusBoundary(rx, rz);
    this.mapOpen = false;
    this.pushNotification(
      "system",
      "Returned to NUST Sector H-12",
      "Back inside the peaceful NUST Sector H-12 campus core.",
      "success",
      3.8
    );
    this.emitHudSnapshot();
  }

  public togglePhotoMode(): void {
    if (this.state !== "running" && !this.photoMode) return;
    if (!this.photoMode && this.hasPendingActivityPrompt()) return;
    this.photoMode = !this.photoMode;
    if (this.photoMode) {
      this.input.exitPointerLock();
      this.cameraCtrl.setMode("photo_orbit");
    } else {
      this.cameraCtrl.setMode(
        this.getRidingShuttleId()
          ? "shuttle_passenger"
          : this.getActiveVehicleId()
            ? "vehicle_chase"
            : "third_person"
      );
    }
    this.emitHudSnapshot();
  }

  public capturePhoto(): string | null {
    if (!this.renderer) return null;
    this.renderer.render(this.scene, this.cameraCtrl.camera);
    this.audio.playCue("shutter");
    this.progression.recordPhoto();

    const pos = this.physics.getPlayerPosition();
    const camForward = new THREE.Vector3();
    this.cameraCtrl.camera.getWorldDirection(camForward);
    const photoResult = this.missions.validateAndNotifyPhotoCaptured(
      [pos.x, pos.y, pos.z],
      [camForward.x, camForward.y, camForward.z]
    );
    const photoBody = photoResult.accepted
      ? "Objective viewpoint recorded!"
      : photoResult.reason === "not_facing_subject"
        ? "Frame the landmark subject in view and snap again."
        : photoResult.reason === "occluded"
          ? "Viewpoint is blocked. Step clear and frame again."
          : `Saved Sector H-12 frame #${this.progression.exportSnapshot().photosTaken}.`;
    this.pushNotification(
      "system",
      "Photo Captured",
      photoBody,
      photoResult.accepted ? "success" : "info",
      3.8
    );
    this.emitHudSnapshot();
    try {
      return this.renderer.domElement.toDataURL("image/png");
    } catch {
      return null;
    }
  }

  public recoverPlayer(): void {
    if (this.hasPendingActivityPrompt()) return;
    const occ = this.occupancy.getSnapshot();
    const curPos = this.getCurrentFocusPosition();
    const inArcadeRegion =
      isInActionArena(curPos.x, curPos.z) ||
      (curPos.x > 2500 && curPos.z > 2500) ||
      occ.vehicleId === "arcade-proving-gt";

    if (occ.phase === "Seated" && occ.vehicleId && !this.occupancy.isShuttlePassenger()) {
      const veh = this.physics.getVehicleState(occ.vehicleId);
      if (veh) {
        const y =
          (inArcadeRegion
            ? this.physics.getArcadeFloorY()
            : sampleTerrainHeight(veh.position.x, veh.position.z)) + 1.25;
        this.physics.resetVehicleControlState(occ.vehicleId, {
          x: veh.position.x,
          y,
          z: veh.position.z,
          yawRad: 0,
        });
        this.input.clearKeys();
        this.pushNotification(
          "system",
          "Vehicle Recovered",
          "Uprighted vehicle cleanly and cleared stale controls.",
          "info",
          3.2
        );
        this.emitHudSnapshot();
        return;
      }
    }

    if (inArcadeRegion) {
      // Keep manual recovery inside the disconnected Fictional Arcade; explicit campus return uses returnToCampus()
      this.forceRecoverToOnFoot(
        "arcade_manual_recover",
        ACTION_ARENA_ENTRY[0],
        ACTION_ARENA_ENTRY[2],
        0,
        this.physics.getArcadeFloorY()
      );
      this.pushNotification(
        "system",
        "Position Recovered",
        "Restored cleanly to South Ring Proving Ground entry. Use Return to Campus to leave.",
        "info",
        3.2
      );
      this.emitHudSnapshot();
      return;
    }

    const [sx, , sz] = this.worldData.spawnPoint;
    this.forceRecoverToOnFoot("manual_recover", sx, sz);
    this.pushNotification("system", "Position Recovered", "Restored cleanly to safe campus ground.", "info", 3.2);
    this.emitHudSnapshot();
  }

  public fastTravelToLandmark(x: number, z: number, label: string): void {
    if (isInActionArena(x, z)) {
      this.travelToArcadeDistrict();
      return;
    }
    const curPos = this.getCurrentFocusPosition();
    if (isInActionArena(curPos.x, curPos.z)) {
      this.arenaManager.exitArcadeToCampus();
      this.notifications.clearCategory("combat");
    }
    const boundCheck = evaluateCampusBoundary(x, z);
    const [rawDestX, rawDestZ] = boundCheck.status === "outside" ? boundCheck.returnPoint : [x, z];
    const safeDest = this.physics.validateSafeOnFootPosition(rawDestX, rawDestZ, 24);
    const destX = safeDest.ok ? safeDest.position.x : this.worldData.spawnPoint[0];
    const destZ = safeDest.ok ? safeDest.position.z : this.worldData.spawnPoint[2];
    const destGroundY = safeDest.ok ? safeDest.position.y : undefined;
    this.forceRecoverToOnFoot("fast_travel", destX, destZ, undefined, destGroundY);
    this.mapOpen = false;
    this.pushNotification("system", "Fast Travel", `Arrived at ${label}.`, "info", 3.5);
    this.emitHudSnapshot();
  }

  public startMission(id: string): boolean {
    const ok = this.missions.startMission(id);
    if (ok) {
      const m = this.missions.getMission(id);
      this.pushNotification("mission", "Mission Active", m?.title ?? id, "info", 4.0);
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
    const sanitized = sanitizeGraphicsSettings(
      next,
      next.preset === "custom" ? "high" : next.preset
    ).settings;
    this.settings = { ...this.settings, graphics: sanitized };
    this.renderer.applySettings(sanitized);
    this.atmosphere.applySettings(this.scene, sanitized);
    this.world.setVegetationDensity(sanitized.vegetationDensity);
    this.npcTraffic.setCounts(sanitized.pedestrianCount, sanitized.trafficCount);
    this.emitHudSnapshot();
  }

  public async retryFailedPopulationAssets(): Promise<FocalReadinessResult> {
    if (!this.avatar.isRigReady()) {
      await this.avatar.retryRigLoad();
    }
    const res = await this.npcTraffic.retryFailedCharacters();
    this.lastFocalReadiness = res;
    if (this.state !== "disposed") {
      this.syncVisuals(1 / 60, this.env.getState());
      this.pushNotification(
        "system",
        res.ok ? "Campus Cast Restored" : "Character Assets Partially Degraded",
        res.ok
          ? `Loaded ${res.storyReady} story cast and ${res.pedestriansReady} focal campus adults.`
          : `Still missing ${res.failedUrls.length} character model(s). Retry anytime from the HUD.`,
        res.ok ? "success" : "warning",
        4.2
      );
      this.emitHudSnapshot();
    }
    return res;
  }

  public updateAudioSettings(next: AudioSettings): void {
    this.settings = { ...this.settings, audio: { ...next } };
    this.audio.applySettings(next);
    this.emitHudSnapshot();
  }

  private syncEffectiveKeyBindingsToSettings(): void {
    const eff = this.input.getKeyBindings();
    const resolvedLegacy: KeyBindings = {
      forward: eff.forward,
      backward: eff.backward,
      left: eff.left,
      right: eff.right,
      sprint: eff.sprint,
      jump: eff.jump,
      crouch: eff.crouch,
      interact: eff.interact,
      vehicle: eff.vehicle,
      camera: eff.camera,
      map: eff.map,
      photo: eff.photo,
      recover: eff.recover,
    };
    const resolvedRemappable = {
      moveForward: eff.moveForward,
      moveBackward: eff.moveBackward,
      moveLeft: eff.moveLeft,
      moveRight: eff.moveRight,
      sprint: eff.sprint,
      interact: eff.interact,
      vehicleToggle: eff.vehicleToggle,
      cameraToggle: eff.cameraToggle,
      mapToggle: eff.mapToggle,
      photoToggle: eff.photoToggle,
      shuttleToggle: eff.shuttleToggle,
    };
    this.settings = {
      ...this.settings,
      keyBindings: { ...resolvedLegacy } as SavePayload["settings"]["keyBindings"],
      accessibility: {
        ...this.settings.accessibility,
        keyBindings: resolvedRemappable,
      },
    };
  }

  public updateAccessibilitySettings(next: AccessibilitySettings): void {
    this.settings = { ...this.settings, accessibility: { ...next } };
    this.input.setSensitivity(next.mouseSensitivity, next.invertY);
    if (next.keyBindings) {
      this.input.setKeyBindings(next.keyBindings);
      this.syncEffectiveKeyBindingsToSettings();
    }
    this.emitHudSnapshot();
  }

  public updateKeyBindings(next: KeyBindings): void {
    const prevShuttle = this.settings.accessibility.keyBindings?.shuttleToggle;
    this.input.setBindings({
      ...next,
      ...(prevShuttle ? { shuttleToggle: prevShuttle } : {}),
    });
    this.syncEffectiveKeyBindingsToSettings();
    this.emitHudSnapshot();
  }

  public equipOrBuyOutfit(outfitId: string): { ok: boolean; reason?: string } {
    const res = this.progression.purchaseAndEquipOutfit(outfitId);
    if (res.ok) {
      this.avatar.applyOutfit(outfitId);
      this.audio.playCue("interact");
      this.pushNotification("system", "Wardrobe Updated", "Equipped new rigged H-12 outfit.", "success", 3.5);
    } else if (res.reason) {
      this.pushNotification("system", "Wardrobe", res.reason, "warning", 3.5);
    }
    this.emitHudSnapshot();
    return res;
  }

  public setMapOpen(open: boolean): void {
    if (open && this.hasPendingActivityPrompt()) return;
    this.mapOpen = open;
    if (open) this.input.exitPointerLock();
    this.emitHudSnapshot();
  }

  public setTelemetryOpen(open: boolean): void {
    this.telemetryOpen = open;
    this.emitHudSnapshot();
  }

  public buildSavePayload(): SavePayload {
    const occ = this.occupancy.getSnapshot();
    const isShuttle = this.occupancy.isShuttlePassenger();
    const seatedVehId = occ.phase === "Seated" && !isShuttle ? occ.vehicleId : null;
    const seatedVeh = seatedVehId ? this.physics.getVehicleState(seatedVehId) ?? null : null;
    const pos = seatedVeh ? seatedVeh.position : this.getCurrentFocusPosition();

    let savedVehYaw: number | null = null;
    if (seatedVeh) {
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(seatedVeh.quaternion);
      savedVehYaw = Math.atan2(-fwd.x, -fwd.z);
    }

    const actState = this.campusActivities.exportState();

    return {
      schemaVersion: SAVE_SCHEMA_VERSION,
      worldVersion: this.worldData.worldVersion,
      savedAtIso: new Date().toISOString(),
      player: {
        position: [pos.x, pos.y, pos.z],
        yawRad: this.physics.getPlayerYaw(),
        inVehicleId: seatedVehId,
        seatId: seatedVehId ? occ.seatId ?? "driver" : null,
        occupancyRestorePolicy: OCCUPANCY_RESTORE_POLICY,
        savedVehiclePosition: seatedVeh
          ? [seatedVeh.position.x, seatedVeh.position.y, seatedVeh.position.z]
          : null,
        savedVehicleYawRad: savedVehYaw,
      },
      progression: this.progression.exportSnapshot(),
      missions: this.missions.exportSnapshot(),
      environment: {
        timeOfDayHours: this.env.getTimeOfDay(),
        weather: this.env.getWeather(),
      },
      settings: this.settings,
      activities: {
        completedIds: [...actState.completedIds],
        grantedRewardIds: [...actState.grantedRewardIds],
      },
      shuttle: {
        lastStopId: this.lastShuttleStopId,
      },
    };
  }

  public async saveGame(slotId = "autosave"): Promise<string> {
    const payload = this.buildSavePayload();
    const env = await saveToSlot(slotId, payload);
    this.pushNotification("system", "Progress Saved", `Stored locally in slot "${slotId}".`, "success", 3.5);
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
    this.pushNotification("system", "Progress Loaded", `Restored save slot "${slotId}".`, "success", 3.5);
    this.emitHudSnapshot();
    return true;
  }

  public importSaveJson(raw: string): { ok: boolean; error?: string } {
    const parsed = parseAndVerifySave(raw);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    this.applySavePayload(parsed.payload);
    this.pushNotification("system", "Save Imported", "Verified and restored imported progress.", "success", 3.8);
    this.emitHudSnapshot();
    return { ok: true };
  }

  private applySavePayload(payload: SavePayload): void {
    // ST-13 documented restore policy (safe_on_foot_near_vehicle_v2):
    // Reposition the saved vehicle if present and restore the player safely on foot beside it,
    // or fall back to campus spawnPoint if obstructed or vehicle missing (never inside chassis).
    let targetX = payload.player.position[0];
    let targetZ = payload.player.position[2];
    let targetGroundY: number | undefined;

    if (payload.player.inVehicleId) {
      const savedVeh = this.physics.getVehicleState(payload.player.inVehicleId);
      let placedBesideVehicle = false;
      if (savedVeh && payload.player.savedVehiclePosition) {
        const [vx, , vz] = payload.player.savedVehiclePosition;
        const groundY =
          sampleTerrainHeight(vx, vz) +
          savedVeh.spec.heightM * 0.5 +
          savedVeh.spec.suspensionRestM +
          0.1;
        this.physics.resetVehicleControlState(payload.player.inVehicleId, {
          x: vx,
          y: groundY,
          z: vz,
          yawRad: payload.player.savedVehicleYawRad ?? 0,
        });
        const safeBeside = this.physics.findSafeExitPosition(payload.player.inVehicleId);
        if (safeBeside.ok) {
          targetX = safeBeside.position.x;
          targetZ = safeBeside.position.z;
          targetGroundY = safeBeside.position.y;
          placedBesideVehicle = true;
        }
      }
      if (!placedBesideVehicle) {
        targetX = this.worldData.spawnPoint[0];
        targetZ = this.worldData.spawnPoint[2];
        targetGroundY = undefined;
      }
      this.pushNotification(
        "system",
        placedBesideVehicle ? "Vehicle Restored Nearby" : "Restored at Campus Spawn",
        placedBesideVehicle
          ? `Policy ${OCCUPANCY_RESTORE_POLICY}: placed safely on foot beside your parked vehicle.`
          : `Policy ${OCCUPANCY_RESTORE_POLICY}: saved vehicle area was unavailable, so you were restored safely at campus spawn.`,
        "info",
        4.2
      );
    }

    this.forceRecoverToOnFoot(
      "save_restore",
      targetX,
      targetZ,
      payload.player.yawRad,
      targetGroundY
    );
    this.progression.restoreSnapshot(payload.progression);
    this.avatar.applyOutfit(this.progression.getActiveOutfitId());
    this.missions.restoreSnapshot(payload.missions);
    this.world?.setWorldConsequenceFlags(new Set(this.missions.getWorldFlags()));
    this.campusActivities.cancelActiveActivity();
    if (payload.activities) {
      this.campusActivities.importState({
        schemaVersion: CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION,
        completedIds: payload.activities.completedIds,
        grantedRewardIds: payload.activities.grantedRewardIds,
        totalCreditsEarned: 0,
      });
    } else {
      this.campusActivities.importState({
        schemaVersion: CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION,
        completedIds: [],
        grantedRewardIds: [],
        totalCreditsEarned: 0,
      });
    }
    this.lastShuttleStopId = payload.shuttle?.lastStopId ?? null;
    this.env.setWeather(payload.environment.weather);
    this.env.setTimeOfDay(payload.environment.timeOfDayHours);
    this.updateGraphicsSettings(payload.settings.graphics);
    this.updateAudioSettings(payload.settings.audio);
    this.updateAccessibilitySettings(payload.settings.accessibility);
    this.updateKeyBindings(payload.settings.keyBindings as unknown as KeyBindings);
  }

  private pushNotification(
    category: NotificationCategory,
    title: string,
    body: string,
    tone: TimedNotification["tone"],
    ttlSec = 4.2
  ): void {
    this.notifications.push(category, title, body, tone, ttlSec);
  }

  public getHudSnapshot(): EngineHudSnapshot {
    const occ = this.occupancy.getSnapshot();
    const ridingShuttleId = this.getRidingShuttleId();
    const ridingShuttle = ridingShuttleId ? this.shuttleSim.getShuttle(ridingShuttleId) ?? null : null;
    const activeVehicleId = this.getActiveVehicleId();
    const activeVeh = activeVehicleId ? this.physics.getVehicleState(activeVehicleId) ?? null : null;
    const pos = this.getCurrentFocusPosition();
    const inArena = isInActionArena(pos.x, pos.z);
    const activeObj = this.missions.getActiveObjective();
    const objDist = activeObj
      ? Math.round(
          Math.hypot(pos.x - activeObj.targetPosition[0], pos.z - activeObj.targetPosition[2])
        )
      : null;

    const vehiclesMinimap = Array.from(this.physics.getVehicleStates().values())
      .filter((v) => !isInActionArena(v.position.x, v.position.z))
      .map((v) => ({
        id: v.spec.id,
        name: v.spec.name,
        x: v.position.x,
        z: v.position.z,
      }));

    const riderDiag = this.avatar.getDiagnostics();
    const vehTel = activeVehicleId ? this.physics.getVehicleTelemetry(activeVehicleId) : null;
    const wristErr =
      riderDiag.leftWristErrorM !== null && riderDiag.rightWristErrorM !== null
        ? Math.max(riderDiag.leftWristErrorM, riderDiag.rightWristErrorM)
        : riderDiag.leftWristErrorM ?? riderDiag.rightWristErrorM;
    const footErr =
      riderDiag.leftFootErrorM !== null && riderDiag.rightFootErrorM !== null
        ? Math.max(riderDiag.leftFootErrorM, riderDiag.rightFootErrorM)
        : riderDiag.leftFootErrorM ?? riderDiag.rightFootErrorM;

    const diagnostics: EngineDiagnosticsSummary = {
      occupancyPhase: occ.phase,
      occupancyRevision: occ.revision,
      simTick: this.physics.getSimulationTick(),
      inputRevision: this.input.getInputRevision(),
      riderReady: riderDiag.rigReady,
      riderMounted: riderDiag.mounted,
      riderVisibleMeshes: riderDiag.visibleMeshCount,
      saddleErrorM: riderDiag.saddleErrorM,
      wristErrorM: wristErr,
      footErrorM: footErr,
      freezeClassification: vehTel?.freeze.classification ?? "none",
      floorGuardCount: vehTel?.floorGuardCount ?? 0,
    };

    const pipelineReport = this.npcTraffic.getPopulationPipelineReport(
      this.cameraCtrl.camera,
      pos
    );
    const degradedWarning =
      pipelineReport.failedCount > 0
        ? `${pipelineReport.failedCount} character model(s) failed to load (${pipelineReport.loadedNearby60m} nearby loaded).`
        : this.lastFocalReadiness && !this.lastFocalReadiness.ok && pipelineReport.pendingCount > 0
          ? `Some focal character models are still loading (${pipelineReport.pendingCount} pending).`
          : null;
    const populationStatus: EnginePopulationHudStatus = {
      loadedNearby: pipelineReport.loadedNearby60m,
      visibleInView: pipelineReport.inCameraFrustum,
      failedCount: pipelineReport.failedCount,
      degradedWarning,
    };

    const shuttleService = this.shuttleSim.getServiceHudSnapshot(pos.x, pos.z);
    const shuttlePositions: EngineShuttlePositionView[] = this.shuttleSim
      .getShuttles()
      .map((s) => ({
        id: s.id,
        name: s.name,
        position: [s.position[0], s.position[1]],
        x: s.position[0],
        z: s.position[1],
        yawRad: s.yawRad,
        phase: s.phase,
        availableSeats: s.availableSeats,
        capacity: s.capacity,
        nextStopName: s.nextStopName,
      }));
    const shuttleStops: EngineShuttleStopView[] = this.shuttleSim.getStops().map((st) => ({
      id: st.id,
      name: st.name,
      position: [st.position[0], st.position[1]],
      x: st.position[0],
      z: st.position[1],
      queueLength: st.queueLength,
      nextArrivalEtaSec: st.nextArrivalEtaSec,
    }));

    const actSnap = this.campusActivities.getSnapshot();
    const nearAct =
      !inArena && !actSnap.activeActivity && occ.phase === "OnFoot"
        ? this.campusActivities.findNearestActivity(pos.x, pos.z, 12.0)
        : null;
    const interactKeyLabel = formatKeyCodeLabel(this.input.getKeyBindings().interact) || "E";
    const campusActivity: EngineCampusActivityView | null =
      actSnap.activeActivity || nearAct
        ? {
            activeTitle: actSnap.activeActivity ? actSnap.activeActivity.title : null,
            progressFraction: actSnap.progressFraction,
            statusMessage: actSnap.activeActivity ? actSnap.statusMessage : null,
            nearbyPrompt: nearAct ? `Press ${interactKeyLabel} to join ${nearAct.activity.title}` : null,
            pendingPrompt: actSnap.pendingPrompt
              ? {
                  question: actSnap.pendingPrompt.promptText,
                  options: actSnap.pendingPrompt.choices.map((c) => ({
                    id: c.id,
                    label: c.label,
                  })),
                }
              : null,
          }
        : null;

    let routeGuidance: EngineRouteGuidanceView | null = null;
    if (this.activeRouteLandmarkId) {
      const lm = getVerifiedLandmarkById(this.activeRouteLandmarkId);
      if (lm) {
        routeGuidance = {
          landmarkId: lm.id,
          landmarkName: lm.displayName,
          destinationName: lm.displayName,
          targetPosition: [lm.entrancePosition[0], lm.entrancePosition[2]],
          targetX: lm.entrancePosition[0],
          targetZ: lm.entrancePosition[2],
          distanceM: Math.round(
            Math.hypot(lm.entrancePosition[0] - pos.x, lm.entrancePosition[2] - pos.z)
          ),
        };
      }
    }

    const boundaryWarning =
      !inArena && this.lastBoundaryStatus.status !== "inside"
        ? this.lastBoundaryStatus.warningMessage
        : null;

    return {
      lifecycle: this.state,
      playerPosition: [
        Math.round(pos.x * 10) / 10,
        Math.round(pos.y * 10) / 10,
        Math.round(pos.z * 10) / 10,
      ],
      playerYaw: this.cameraCtrl.getYaw(),
      speedKmh: this.lastSpeedKmh,
      inVehicleId: ridingShuttle ? ridingShuttle.id : activeVehicleId,
      inVehicleName: ridingShuttle
        ? `${ridingShuttle.name} (Passenger)`
        : activeVeh
          ? activeVeh.spec.name
          : null,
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
      vitals: this.vitals.getSnapshot(),
      occupancy: occ,
      diagnostics,
      zoneKind: getZoneKind(pos.x, pos.z),
      districtName: resolveDistrictAt(pos.x, pos.z).name,
      arena: this.arenaManager.getSnapshot(),
      activeDialogue: this.activeDialogue,
      activeFoodMenu: this.activeFoodMenu,
      canSkipPresentation: Boolean(this.missions.getActiveMission()?.allowsSkipPresentation),
      castRelationships: STORY_NPCS.map((npc) => ({
        id: npc.id,
        name: npc.name,
        role: npc.role,
        tier: this.missions.getRelationshipTier(npc.id),
        score: this.missions.getRelationship(npc.id),
      })),
      notifications: this.notifications.list(),
      vehiclesMinimap,
      trafficMinimap: this.npcTraffic.getTrafficPositions(),
      shuttleService,
      shuttlePositions,
      shuttleStops,
      boundaryWarning,
      campusActivity,
      routeGuidance,
      settings: this.settings,
      performance: this.perf.getSnapshot(
        this.renderer.backend,
        this.renderer.capabilities.adapterInfo,
        this.renderer.getRenderStats(),
        this.activeTiles
      ),
      populationStatus,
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
    this.unsubscribeMissions?.();
    this.unsubscribeMissions = null;
    this.unsubscribeArena?.();
    this.unsubscribeArena = null;
    this.unsubscribeActivities?.();
    this.unsubscribeActivities = null;
    this.unsubscribeOccupancy?.();
    this.unsubscribeOccupancy = null;
    this.unsubscribeFocusLoss?.();
    this.unsubscribeFocusLoss = null;
    this.unsubscribeDeviceLoss?.();
    this.unsubscribeDeviceLoss = null;
    if (typeof window !== "undefined") {
      delete (window as unknown as { __H12_DIAGNOSTICS__?: EngineDebugInspector })
        .__H12_DIAGNOSTICS__;
    }
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    this.input?.dispose();
    this.audio?.dispose();
    this.avatar?.dispose(this.scene);
    for (const rig of this.vehicleRigs.values()) rig.dispose(this.scene);
    this.vehicleRigs.clear();
    this.npcTraffic?.dispose(this.scene);
    this.shuttleVisuals?.dispose(this.scene);
    this.arenaVisuals?.dispose(this.scene);
    this.world?.dispose();
    this.atmosphere?.dispose();
    this.pbr?.dispose();
    this.physics?.dispose();
    this.renderer?.dispose();
    this.ecs.clear();
  }
}
