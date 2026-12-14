import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  sampleTerrainHeight,
  sampleTerrainNormal,
  type AnyVehicleSpec,
  type H12WorldData,
} from "@h12/content";
import { ACTION_ARENA_BOUNDS, ACTION_ARENA_CENTER } from "@h12/gameplay";
import {
  DEFAULT_TELEMETRY_RING_CAPACITY,
  SuspectedFreezeDetector,
  VehicleTelemetryRing,
  type FreezeClassification,
  type FreezeDetectionStatus,
  type VehicleTelemetrySample,
} from "./VehicleTelemetry";

export {
  DEFAULT_TELEMETRY_RING_CAPACITY,
  SuspectedFreezeDetector,
  VehicleTelemetryRing,
  type FreezeClassification,
  type FreezeDetectionStatus,
  type VehicleTelemetrySample,
};

export type PlayerDrivingCollisionPolicy =
  | "on_foot_default"
  | "mounted_ignore_own_vehicle"
  | "recovering_suspended";

export type StaticObstacleTag = "curb" | "ramp" | "wall" | "pole";

export type SafeExitResult =
  | { ok: true; position: THREE.Vector3; side: string }
  | { ok: false; reason: string };

export interface SafeOnFootPositionResult {
  ok: boolean;
  adjusted: boolean;
  position: THREE.Vector3;
  reason?: string;
}

export interface VehicleTelemetrySnapshot {
  ring: readonly VehicleTelemetrySample[];
  freeze: FreezeDetectionStatus;
  floorGuardCount: number;
  boundaryCorrectionCount: number;
  terrainFallbackCount: number;
  contactImpulseClampCount: number;
}

export interface GroundRaycastResult {
  y: number;
  normal: THREE.Vector3;
  hit: boolean;
}

export interface PlayerPhysicsOutput {
  position: THREE.Vector3;
  yaw: number;
  speedMs: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
}

export interface VehiclePhysicsState {
  spec: AnyVehicleSpec;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  speedMs: number;
  steerAngle: number;
  wheelSpinRad: number;
  wheelCompressions: [number, number, number, number];
  braking: boolean;
  throttle: number;
}

interface VehicleRuntime {
  state: VehiclePhysicsState;
  isTwoWheeler: boolean;
  isBicycle: boolean;
  reverseEngaged: boolean;
  readyForImmediateReverse: boolean;
  brakeHoldSec: number;
  parkedIdleSec: number;
  lastDriveForce: number;
  lastGroundedWheels: number;
  lastWheelContactFraction: number;
  lastThrottleInput: number;
  lastSteerInput: number;
  lastHandbrake: boolean;
  lastChassisContactCount: number;
  lastChassisContactNormalY: number;
  terrainFallbackCount: number;
  floorGuardCount: number;
  boundaryCorrectionCount: number;
  contactImpulseClampCount: number;
  lastSafePosition: THREE.Vector3;
  lastSafeQuaternion: THREE.Quaternion;
  telemetryRing: VehicleTelemetryRing;
  freezeDetector: SuspectedFreezeDetector;
  lastFreezeStatus: FreezeDetectionStatus;
}

const HEIGHTFIELD_HALF_EXTENT = 640;
const ARCADE_FLOOR_PADDING_M = 20;
const ARCADE_FLOOR_BOUNDS = {
  minX: ACTION_ARENA_BOUNDS.minX - ARCADE_FLOOR_PADDING_M, // 4840
  maxX: ACTION_ARENA_BOUNDS.maxX + ARCADE_FLOOR_PADDING_M, // 5060
  minZ: ACTION_ARENA_BOUNDS.minZ - ARCADE_FLOOR_PADDING_M, // 4840
  maxZ: ACTION_ARENA_BOUNDS.maxZ + ARCADE_FLOOR_PADDING_M, // 5060
} as const;
const ARCADE_VEHICLE_CONTAINMENT_MARGIN_M = 3.5;
const ARCADE_PLAYER_CONTAINMENT_MARGIN_M = 2.0;
const ARCADE_FLOOR_HALF_THICKNESS_M = 2.0;
const REVERSE_SPEED_THRESHOLD_MS = 0.35;
const REVERSE_HOLD_DELAY_SEC = 0.18;
const EXIT_MAX_SLOPE_COS = Math.cos((42 * Math.PI) / 180);
const PLAYER_CAPSULE_HALF_HEIGHT = 0.52;
const PLAYER_CAPSULE_RADIUS = 0.36;
const MAX_ALLOWED_DOWN_SPEED_MS = -22.0;
const MAX_ALLOWED_UP_SPEED_TWO_WHEELER_MS = 11.5;
const MAX_ALLOWED_UP_SPEED_FOUR_WHEELER_MS = 10.5;
const MAX_CONTACT_UP_BOUNCE_SPEED_MS = 3.5;
const MAX_ANGULAR_SPEED_TWO_WHEELER_RAD_S = 6.5;
const MAX_ANGULAR_SPEED_FOUR_WHEELER_RAD_S = 5.5;
const MAX_CONTACT_ANGULAR_SPEED_RAD_S = 4.5;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isTwoWheelerSpec(spec: AnyVehicleSpec): boolean {
  return (
    spec.vehicleClass === "motorcycle" ||
    spec.vehicleClass === "scooter" ||
    spec.vehicleClass === "bicycle"
  );
}

function isBicycleSpec(spec: AnyVehicleSpec): boolean {
  return spec.vehicleClass === "bicycle";
}

function isInsideArcadeFloorBounds(x: number, z: number): boolean {
  return (
    x >= ARCADE_FLOOR_BOUNDS.minX &&
    x <= ARCADE_FLOOR_BOUNDS.maxX &&
    z >= ARCADE_FLOOR_BOUNDS.minZ &&
    z <= ARCADE_FLOOR_BOUNDS.maxZ
  );
}

function isInDisconnectedArcadeSector(x: number, z: number): boolean {
  return (
    x >= ARCADE_FLOOR_BOUNDS.minX - 120 &&
    x <= ARCADE_FLOOR_BOUNDS.maxX + 120 &&
    z >= ARCADE_FLOOR_BOUNDS.minZ - 120 &&
    z <= ARCADE_FLOOR_BOUNDS.maxZ + 120
  );
}

function isWithinPlayableBounds(x: number, z: number): boolean {
  if (Math.abs(x) <= 502 && Math.abs(z) <= 502) {
    return true;
  }
  return (
    x >= ACTION_ARENA_BOUNDS.minX + 1.5 &&
    x <= ACTION_ARENA_BOUNDS.maxX - 1.5 &&
    z >= ACTION_ARENA_BOUNDS.minZ + 1.5 &&
    z <= ACTION_ARENA_BOUNDS.maxZ - 1.5
  );
}

function computeEquilibriumRideHeight(spec: AnyVehicleSpec): number {
  const eqComp = Math.min(0.95, 9.81 / (1.12 * spec.suspensionStiffness));
  return spec.heightM * 0.25 + (1 - eqComp) * spec.suspensionRestM + spec.wheelRadiusM + 0.14;
}

export class PhysicsWorld {
  public readonly rapier = RAPIER;
  public readonly world: RAPIER.World;
  private readonly charController: RAPIER.KinematicCharacterController;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private readonly groundColliderHandle: number;
  private readonly arcadeGroundColliderHandle: number;
  private readonly arcadeFloorY: number;
  private readonly vehicles = new Map<string, VehiclePhysicsState>();
  private readonly vehicleRuntimes = new Map<string, VehicleRuntime>();
  private readonly buildingColliderHandles = new Set<number>();
  private readonly staticObstacleTags = new Map<number, StaticObstacleTag>();

  private playerVelX = 0;
  private playerVelY = 0;
  private playerVelZ = 0;
  private playerYaw = Math.PI;
  private playerGrounded = true;
  private playerCrouching = false;
  private playerColliderEnabled = true;
  private playerDrivingPolicy: PlayerDrivingCollisionPolicy = "on_foot_default";
  private explicitPlayerCollisionPolicy = false;

  private activeVehicleId: string | null = null;
  private simulationTick = 0;
  private simulationTimeSec = 0;
  private lastPublishedTick = -1;
  private simulationPaused = false;

  private constructor(
    world: RAPIER.World,
    charController: RAPIER.KinematicCharacterController,
    playerBody: RAPIER.RigidBody,
    playerCollider: RAPIER.Collider,
    groundColliderHandle: number,
    arcadeGroundColliderHandle: number,
    arcadeFloorY: number
  ) {
    this.world = world;
    this.charController = charController;
    this.playerBody = playerBody;
    this.playerCollider = playerCollider;
    this.groundColliderHandle = groundColliderHandle;
    this.arcadeGroundColliderHandle = arcadeGroundColliderHandle;
    this.arcadeFloorY = arcadeFloorY;
  }

  public static async create(
    worldData: H12WorldData,
    vehicleSpecs: readonly AnyVehicleSpec[]
  ): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.maxCcdSubsteps = 2;

    // 1. Static terrain heightfield covering 1280m x 1280m around Sector H-12
    const gridN = 128;
    const extent = HEIGHTFIELD_HALF_EXTENT * 2;
    const heights = new Float32Array((gridN + 1) * (gridN + 1));
    for (let r = 0; r <= gridN; r++) {
      for (let c = 0; c <= gridN; c++) {
        // Rapier3D heightfield is column-major heights[c * (nrows + 1) + r]:
        // column c varies along world X, row r varies along world Z.
        const x = (c / gridN - 0.5) * extent;
        const z = (r / gridN - 0.5) * extent;
        heights[c * (gridN + 1) + r] = sampleTerrainHeight(x, z);
      }
    }
    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const hfDesc = RAPIER.ColliderDesc.heightfield(
      gridN,
      gridN,
      heights,
      {
        x: extent,
        y: 1.0,
        z: extent,
      },
      RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES
    )
      .setFriction(1.0)
      .setRestitution(0.0);
    const groundCollider = world.createCollider(hfDesc, groundBody);

    // 1b. Solid static box floor collider covering the disconnected Fictional Arcade District
    // (ACTION_ARENA_BOUNDS padded to X: [4840..5060], Z: [4840..5060], top surface at center elevation)
    const arcadeFloorY = sampleTerrainHeight(ACTION_ARENA_CENTER[0], ACTION_ARENA_CENTER[2]);
    const arcadeCenterX = (ARCADE_FLOOR_BOUNDS.minX + ARCADE_FLOOR_BOUNDS.maxX) * 0.5;
    const arcadeCenterZ = (ARCADE_FLOOR_BOUNDS.minZ + ARCADE_FLOOR_BOUNDS.maxZ) * 0.5;
    const arcadeHalfX = (ARCADE_FLOOR_BOUNDS.maxX - ARCADE_FLOOR_BOUNDS.minX) * 0.5;
    const arcadeHalfZ = (ARCADE_FLOOR_BOUNDS.maxZ - ARCADE_FLOOR_BOUNDS.minZ) * 0.5;
    const arcadeGroundBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(
        arcadeCenterX,
        arcadeFloorY - ARCADE_FLOOR_HALF_THICKNESS_M,
        arcadeCenterZ
      )
    );
    const arcadeGroundCollider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(arcadeHalfX, ARCADE_FLOOR_HALF_THICKNESS_M, arcadeHalfZ)
        .setFriction(1.0)
        .setRestitution(0.0),
      arcadeGroundBody
    );

    // 2. Player kinematic capsule at safe campus plaza spawn
    const [sx, , sz] = worldData.spawnPoint;
    const sy = sampleTerrainHeight(sx, sz) + 1.05;
    const playerBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(sx, sy, sz)
    );
    const playerCollider = world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS).setFriction(
        0.2
      ),
      playerBody
    );

    const charController = world.createCharacterController(0.06);
    charController.enableAutostep(0.42, 0.25, true);
    charController.enableSnapToGround(0.35);
    charController.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    charController.setMinSlopeSlideAngle((52 * Math.PI) / 180);
    charController.setApplyImpulsesToDynamicBodies(true);

    const instance = new PhysicsWorld(
      world,
      charController,
      playerBody,
      playerCollider,
      groundCollider.handle,
      arcadeGroundCollider.handle,
      arcadeFloorY
    );

    // 3. Building static colliders from OSM footprints
    instance.buildBuildingColliders(worldData);

    // 4. Spawn drivable physics vehicles
    for (const spec of vehicleSpecs) {
      instance.spawnVehicle(spec);
    }

    // Index all initial colliders into Rapier's broad-phase immediately for pre-step queries
    instance.syncQueryPipeline();

    // Ensure initial on-foot spawn never overlaps a building collider or parked vehicle (`PLAY-01`)
    const safeSpawn = instance.validateSafeOnFootPosition(sx, sz);
    if (safeSpawn.ok && safeSpawn.adjusted) {
      instance.teleportPlayer(
        safeSpawn.position.x,
        safeSpawn.position.z,
        undefined,
        safeSpawn.position.y
      );
      instance.syncQueryPipeline();
    }

    return instance;
  }

  /**
   * Synchronizes newly added static/dynamic colliders into Rapier's broad-phase BVH
   * with a zero-delta step so spatial queries immediately observe them without advancing physics.
   */
  private syncQueryPipeline(): void {
    const prevTimestep = this.world.timestep;
    this.world.timestep = 0;
    this.world.step();
    this.world.timestep = prevTimestep;
  }

  private buildBuildingColliders(worldData: H12WorldData): void {
    for (const b of worldData.buildings) {
      const [cx, cz] = b.centroid;
      const baseH = sampleTerrainHeight(cx, cz);
      const halfW = Math.max(2.0, (b.bbox.maxX - b.bbox.minX) * 0.48);
      const halfD = Math.max(2.0, (b.bbox.maxZ - b.bbox.minZ) * 0.48);
      const halfH = b.height * 0.5 + 1.5;

      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(cx, baseH + b.height * 0.5 - 1.5, cz)
      );

      // Prefer exact convex hull of extruded OSM footprint where valid; fall back to clean OBB
      let colliderDesc: RAPIER.ColliderDesc | null = null;
      if (b.footprint.length >= 3 && b.footprint.length <= 24) {
        const verts: number[] = [];
        for (const [fx, fz] of b.footprint) {
          verts.push(fx - cx, -halfH, fz - cz);
          verts.push(fx - cx, halfH, fz - cz);
        }
        colliderDesc = RAPIER.ColliderDesc.convexHull(new Float32Array(verts));
      }
      if (!colliderDesc) {
        colliderDesc = RAPIER.ColliderDesc.cuboid(halfW, halfH, halfD);
      }
      colliderDesc.setFriction(0.45).setRestitution(0.05);
      const col = this.world.createCollider(colliderDesc, body);
      this.buildingColliderHandles.add(col.handle);
    }
  }

  private sampleGroundHeight(x: number, z: number): number {
    if (isInsideArcadeFloorBounds(x, z)) {
      return this.arcadeFloorY;
    }
    return sampleTerrainHeight(x, z);
  }

  private sampleGroundNormal(x: number, z: number): [number, number, number] {
    if (isInsideArcadeFloorBounds(x, z)) {
      return [0, 1, 0];
    }
    return sampleTerrainNormal(x, z);
  }

  public getArcadeFloorY(): number {
    return this.arcadeFloorY;
  }

  /**
   * Raycasts downward against walkable terrain/floor colliders across both campus [-520..520]
   * and the disconnected Fictional Arcade District [4840..5060], falling back seamlessly to
   * analytical terrain/arcade elevation when outside collider coverage.
   */
  public raycastGround(x: number, z: number, maxProbeHeight = 40): GroundRaycastResult {
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return { y: 0, normal: new THREE.Vector3(0, 1, 0), hit: false };
    }

    const fallbackY = this.sampleGroundHeight(x, z);
    const [fnx, fny, fnz] = this.sampleGroundNormal(x, z);
    const fallbackNormal = new THREE.Vector3(fnx, fny, fnz).normalize();

    const probeUp = Number.isFinite(maxProbeHeight) && maxProbeHeight > 0 ? maxProbeHeight : 40;
    const startY = fallbackY + probeUp;
    const ray = new RAPIER.Ray({ x, y: startY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRayAndGetNormal(
      ray,
      probeUp * 2 + 20,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.playerCollider,
      this.playerBody,
      (col) => {
        if (col.handle === this.playerCollider.handle || col.isSensor()) return false;
        if (
          col.handle === this.groundColliderHandle ||
          col.handle === this.arcadeGroundColliderHandle
        ) {
          return true;
        }
        if (col.shape.type === RAPIER.ShapeType.HeightField) return true;
        const tag = this.staticObstacleTags.get(col.handle);
        return tag === "ramp" || tag === "curb";
      }
    );

    if (hit && hit.timeOfImpact > 1e-4 && hit.normal.y >= 0.45) {
      return {
        y: startY - hit.timeOfImpact,
        normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z).normalize(),
        hit: true,
      };
    }

    return {
      y: fallbackY,
      normal: fallbackNormal,
      hit: false,
    };
  }

  private spawnVehicle(spec: AnyVehicleSpec): void {
    const isTwoWheeler = isTwoWheelerSpec(spec);
    const isBicycle = isBicycleSpec(spec);
    const [vx, , vz] = spec.spawnPosition;
    const vy = this.sampleGroundHeight(vx, vz) + computeEquilibriumRideHeight(spec) + 0.04;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spec.spawnYawRad);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(vx, vy, vz)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(isTwoWheeler ? 0.18 : 0.24)
      .setAngularDamping(isTwoWheeler ? 1.8 : 2.2)
      .setCanSleep(true)
      .setCcdEnabled(true);

    const body = this.world.createRigidBody(bodyDesc);

    // Smooth beveled chassis collider slightly raised relative to wheel contact line so
    // 0.05-0.10m curbs and ramp entries clear cleanly without snagging while walls/poles block solidly.
    const borderRadius = isTwoWheeler ? 0.08 : 0.1;
    const outerHalfX = spec.widthM * 0.48;
    const outerHalfY = spec.heightM * 0.36;
    const outerHalfZ = spec.lengthM * 0.48;
    const innerHalfX = Math.max(0.05, outerHalfX - borderRadius);
    const innerHalfY = Math.max(0.05, outerHalfY - borderRadius);
    const innerHalfZ = Math.max(0.05, outerHalfZ - borderRadius);

    const colDesc = RAPIER.ColliderDesc.roundCuboid(
      innerHalfX,
      innerHalfY,
      innerHalfZ,
      borderRadius
    )
      .setTranslation(0, 0.08, 0)
      .setMass(spec.massKg)
      .setFriction(0.18)
      .setRestitution(0.05);
    const collider = this.world.createCollider(colDesc, body);

    const state: VehiclePhysicsState = {
      spec,
      body,
      collider,
      position: new THREE.Vector3(vx, vy, vz),
      quaternion: q,
      speedMs: 0,
      steerAngle: 0,
      wheelSpinRad: 0,
      wheelCompressions: [0.36, 0.36, 0.36, 0.36],
      braking: false,
      throttle: 0,
    };

    const freezeDetector = new SuspectedFreezeDetector();
    const wheelCount = isTwoWheeler ? 2 : 4;

    this.vehicles.set(spec.id, state);
    this.vehicleRuntimes.set(spec.id, {
      state,
      isTwoWheeler,
      isBicycle,
      reverseEngaged: false,
      readyForImmediateReverse: true,
      brakeHoldSec: 0,
      parkedIdleSec: 0,
      lastDriveForce: 0,
      lastGroundedWheels: wheelCount,
      lastWheelContactFraction: 1,
      lastThrottleInput: 0,
      lastSteerInput: 0,
      lastHandbrake: false,
      lastChassisContactCount: 0,
      lastChassisContactNormalY: 0,
      terrainFallbackCount: 0,
      floorGuardCount: 0,
      boundaryCorrectionCount: 0,
      contactImpulseClampCount: 0,
      lastSafePosition: new THREE.Vector3(vx, vy, vz),
      lastSafeQuaternion: q.clone(),
      telemetryRing: new VehicleTelemetryRing(DEFAULT_TELEMETRY_RING_CAPACITY),
      freezeDetector,
      lastFreezeStatus: freezeDetector.getStatus(),
    });
  }

  public getVehicleStates(): Map<string, VehiclePhysicsState> {
    return this.vehicles;
  }

  public getVehicleState(id: string): VehiclePhysicsState | undefined {
    return this.vehicles.get(id);
  }

  public getSimulationTick(): number {
    return this.simulationTick;
  }

  public setSimulationPaused(paused: boolean): void {
    this.simulationPaused = paused;
  }

  public setPlayerDrivingCollisionPolicy(policy: PlayerDrivingCollisionPolicy): void {
    this.playerDrivingPolicy = policy;
    this.explicitPlayerCollisionPolicy = true;
    const shouldEnable = policy === "on_foot_default";
    if (this.playerColliderEnabled !== shouldEnable) {
      this.playerCollider.setEnabled(shouldEnable);
      this.playerColliderEnabled = shouldEnable;
    }
  }

  public isPlayerColliderEnabled(): boolean {
    return this.playerColliderEnabled;
  }

  public addStaticBoxObstacle(
    x: number,
    y: number,
    z: number,
    halfX: number,
    halfY: number,
    halfZ: number,
    yawRad = 0,
    pitchRad = 0,
    tag: StaticObstacleTag = "wall"
  ): number {
    const euler = new THREE.Euler(pitchRad, yawRad, 0, "YXZ");
    const q = new THREE.Quaternion().setFromEuler(euler);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(x, y, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
    );

    const friction = tag === "ramp" ? 0.85 : tag === "curb" ? 0.65 : 0.35;
    const restitution = tag === "wall" || tag === "pole" ? 0.05 : 0.0;
    const colDesc = RAPIER.ColliderDesc.cuboid(halfX, halfY, halfZ)
      .setFriction(friction)
      .setRestitution(restitution);
    const col = this.world.createCollider(colDesc, body);
    this.staticObstacleTags.set(col.handle, tag);
    this.syncQueryPipeline();
    return col.handle;
  }

  /**
   * Registers a solid triangular-prism ramp wedge collider matching ActionArenaSystem's
   * exact 6-vertex wedge geometry (entry lip y=0.04 at -length/2, launch lip y=heightM at +length/2,
   * solid vertical skirt down to y=-0.6) so there is zero deck misalignment or hollow underside gap.
   */
  public addStaticRampWedge(
    x: number,
    groundY: number,
    z: number,
    widthM: number,
    lengthM: number,
    heightM: number,
    yawRad: number
  ): number {
    const hw = widthM * 0.5;
    const hl = lengthM * 0.5;
    const lipY = 0.04;
    const skirtY = -0.6;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed()
        .setTranslation(x, groundY, z)
        .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
    );
    const verts = new Float32Array([
      -hw, skirtY, -hl,
      hw, skirtY, -hl,
      -hw, lipY, -hl,
      hw, lipY, -hl,
      -hw, skirtY, hl,
      hw, skirtY, hl,
      -hw, heightM, hl,
      hw, heightM, hl,
    ]);
    const colDesc = (
      RAPIER.ColliderDesc.convexHull(verts) ??
      RAPIER.ColliderDesc.cuboid(hw, heightM * 0.5, hl)
    )
      .setFriction(0.95)
      .setRestitution(0.0);
    const col = this.world.createCollider(colDesc, body);
    this.staticObstacleTags.set(col.handle, "ramp");
    this.syncQueryPipeline();
    return col.handle;
  }

  public resetVehicleControlState(
    vehicleId: string,
    safePos?: { x: number; y: number; z: number; yawRad?: number }
  ): void {
    const rt = this.vehicleRuntimes.get(vehicleId);
    if (!rt) return;

    const v = rt.state;
    v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    v.body.resetForces(true);
    v.body.resetTorques(true);

    if (safePos) {
      v.body.setTranslation({ x: safePos.x, y: safePos.y, z: safePos.z }, true);
      if (safePos.yawRad !== undefined) {
        const q = new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          safePos.yawRad
        );
        v.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
      }
      this.syncQueryPipeline();
    }

    v.body.wakeUp();

    v.steerAngle = 0;
    v.throttle = 0;
    v.braking = false;
    v.speedMs = 0;

    rt.reverseEngaged = false;
    rt.readyForImmediateReverse = true;
    rt.brakeHoldSec = 0;
    rt.parkedIdleSec = 0;
    rt.lastDriveForce = 0;
    rt.lastThrottleInput = 0;
    rt.lastSteerInput = 0;
    rt.lastHandbrake = false;
    rt.freezeDetector.reset();
    rt.lastFreezeStatus = rt.freezeDetector.getStatus();

    const t = v.body.translation();
    const r = v.body.rotation();
    v.position.set(t.x, t.y, t.z);
    v.quaternion.set(r.x, r.y, r.z, r.w);
    rt.lastSafePosition.set(t.x, t.y, t.z);
    rt.lastSafeQuaternion.set(r.x, r.y, r.z, r.w);
  }

  public getVehicleTelemetry(vehicleId: string): VehicleTelemetrySnapshot {
    const rt = this.vehicleRuntimes.get(vehicleId);
    if (!rt) {
      return {
        ring: [],
        freeze: {
          suspectedFreeze: false,
          classification: "none",
          sustainedThrottleSec: 0,
          displacementM: 0,
          speedMs: 0,
        },
        floorGuardCount: 0,
        boundaryCorrectionCount: 0,
        terrainFallbackCount: 0,
        contactImpulseClampCount: 0,
      };
    }

    return {
      ring: rt.telemetryRing.getSamples(),
      freeze: rt.lastFreezeStatus,
      floorGuardCount: rt.floorGuardCount,
      boundaryCorrectionCount: rt.boundaryCorrectionCount,
      terrainFallbackCount: rt.terrainFallbackCount,
      contactImpulseClampCount: rt.contactImpulseClampCount,
    };
  }

  public teleportPlayer(x: number, z: number, yaw?: number, overrideGroundY?: number): void {
    if (this.playerDrivingPolicy !== "recovering_suspended") {
      this.playerDrivingPolicy = "on_foot_default";
      if (!this.playerColliderEnabled) {
        this.playerCollider.setEnabled(true);
        this.playerColliderEnabled = true;
      }
    }
    const baseY =
      overrideGroundY !== undefined && Number.isFinite(overrideGroundY)
        ? overrideGroundY
        : this.sampleGroundHeight(x, z);
    const y = baseY + 1.05;
    this.playerBody.setNextKinematicTranslation({ x, y, z });
    this.playerBody.setTranslation({ x, y, z }, true);
    this.playerVelX = 0;
    this.playerVelY = 0;
    this.playerVelZ = 0;
    this.playerGrounded = true;
    if (yaw !== undefined) this.playerYaw = yaw;
  }

  public getPlayerPosition(): THREE.Vector3 {
    const t = this.playerBody.translation();
    return new THREE.Vector3(t.x, t.y - 0.88, t.z);
  }

  public getPlayerYaw(): number {
    return this.playerYaw;
  }

  public stepPlayerOnFoot(
    dt: number,
    moveForward: number,
    moveRight: number,
    cameraYaw: number,
    sprint: boolean,
    jump: boolean,
    crouch: boolean
  ): PlayerPhysicsOutput {
    this.playerCrouching = crouch;
    const maxSpeed = crouch ? 2.4 : sprint ? 8.2 : 4.6;

    // Movement vector aligned with camera horizontal orientation
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    let wishX = fwdX * moveForward + rightX * moveRight;
    let wishZ = fwdZ * moveForward + rightZ * moveRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-4) {
      wishX /= wishLen;
      wishZ /= wishLen;
      const targetYaw = Math.atan2(wishX, wishZ);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, dt * 11);
    }

    const accel = this.playerGrounded ? 18 : 6;
    const targetVx = wishX * maxSpeed * Math.min(1, wishLen);
    const targetVz = wishZ * maxSpeed * Math.min(1, wishLen);
    const blend = Math.min(1, dt * accel);
    this.playerVelX += (targetVx - this.playerVelX) * blend;
    this.playerVelZ += (targetVz - this.playerVelZ) * blend;

    if (this.playerGrounded) {
      this.playerVelY = jump && !crouch ? 6.2 : -0.8;
    } else {
      this.playerVelY = Math.max(-24, this.playerVelY - 19.6 * dt);
    }

    const desiredMove = {
      x: this.playerVelX * dt,
      y: this.playerVelY * dt,
      z: this.playerVelZ * dt,
    };

    this.charController.computeColliderMovement(this.playerCollider, desiredMove);
    const corrected = this.charController.computedMovement();
    this.playerGrounded = this.charController.computedGrounded();

    const cur = this.playerBody.translation();
    let nx = cur.x + corrected.x;
    let ny = cur.y + corrected.y;
    let nz = cur.z + corrected.z;

    // Keep player strictly inside playable H-12 campus or disconnected arcade bounds (independent of floor padding)
    if (isInDisconnectedArcadeSector(cur.x, cur.z)) {
      nx = clamp(
        nx,
        ACTION_ARENA_BOUNDS.minX + ARCADE_PLAYER_CONTAINMENT_MARGIN_M,
        ACTION_ARENA_BOUNDS.maxX - ARCADE_PLAYER_CONTAINMENT_MARGIN_M
      );
      nz = clamp(
        nz,
        ACTION_ARENA_BOUNDS.minZ + ARCADE_PLAYER_CONTAINMENT_MARGIN_M,
        ACTION_ARENA_BOUNDS.maxZ - ARCADE_PLAYER_CONTAINMENT_MARGIN_M
      );
    } else {
      nx = Math.max(-505, Math.min(505, nx));
      nz = Math.max(-505, Math.min(505, nz));
    }
    const minGroundY = this.sampleGroundHeight(nx, nz) + 0.88;
    if (ny <= minGroundY + 0.04 && this.playerVelY <= 0.1) {
      ny = Math.max(ny, minGroundY);
      this.playerVelY = 0;
      this.playerGrounded = true;
    } else if (ny < minGroundY) {
      ny = minGroundY;
      this.playerVelY = 0;
      this.playerGrounded = true;
    }

    this.playerBody.setNextKinematicTranslation({ x: nx, y: ny, z: nz });

    return {
      position: new THREE.Vector3(nx, ny - 0.88, nz),
      yaw: this.playerYaw,
      speedMs: Math.hypot(this.playerVelX, this.playerVelZ),
      grounded: this.playerGrounded,
      crouching: this.playerCrouching,
      sprinting: sprint && wishLen > 0.1 && !crouch,
    };
  }

  private queryChassisContacts(v: VehiclePhysicsState): { count: number; normalY: number } {
    let count = 0;
    let normalYSum = 0;

    this.world.contactPairsWith(v.collider, (other) => {
      if (other.handle === this.playerCollider.handle || other.isSensor()) {
        return;
      }
      this.world.contactPair(v.collider, other, (manifold, flipped) => {
        const nContacts = manifold.numContacts();
        let touching = false;
        for (let i = 0; i < nContacts; i++) {
          if (manifold.contactDist(i) <= 0.03) {
            touching = true;
            break;
          }
        }
        if (!touching && manifold.numSolverContacts() > 0) {
          touching = true;
        }
        if (!touching) return;

        const n = manifold.normal();
        const nyOnVehicle = flipped ? n.y : -n.y;
        count += 1;
        normalYSum += nyOnVehicle;
      });
    });

    return {
      count,
      normalY: count > 0 ? normalYSum / count : 0,
    };
  }

  public stepVehicles(
    dt: number,
    activeVehicleId: string | null,
    throttleInput: number,
    steerInput: number,
    handbrake: boolean
  ): void {
    this.activeVehicleId = activeVehicleId;

    // Manage kinematic player capsule collider policy so it never collides with own vehicle while driving.
    if (activeVehicleId !== null) {
      if (!this.explicitPlayerCollisionPolicy) {
        this.playerDrivingPolicy = "mounted_ignore_own_vehicle";
      }
      if (this.playerColliderEnabled) {
        this.playerCollider.setEnabled(false);
        this.playerColliderEnabled = false;
      }
    } else if (!this.explicitPlayerCollisionPolicy) {
      this.playerDrivingPolicy = "on_foot_default";
      if (!this.playerColliderEnabled) {
        this.playerCollider.setEnabled(true);
        this.playerColliderEnabled = true;
      }
    }

    const upWorld = new THREE.Vector3(0, 1, 0);

    for (const [id, rt] of this.vehicleRuntimes) {
      const v = rt.state;
      const spec = v.spec;
      const isDriven = id === activeVehicleId;
      const isTwoWheeler = rt.isTwoWheeler;
      const isBicycle = rt.isBicycle;
      const wheelCount = isTwoWheeler ? 2 : 4;

      const appliedThrottle = isDriven ? throttleInput : 0;
      const appliedSteer = isDriven ? steerInput : 0;
      const appliedHandbrake = isDriven ? handbrake : false;

      rt.lastThrottleInput = appliedThrottle;
      rt.lastSteerInput = appliedSteer;
      rt.lastHandbrake = appliedHandbrake;
      v.throttle = appliedThrottle;

      const hasDriverInput =
        isDriven &&
        (Math.abs(appliedThrottle) > 0.02 || Math.abs(appliedSteer) > 0.02 || appliedHandbrake);

      if (hasDriverInput) {
        if (v.body.isSleeping()) {
          v.body.wakeUp();
        }
        rt.parkedIdleSec = 0;
      } else if (v.body.isSleeping()) {
        // Keep idle sleeping vehicles asleep without injecting spurious wake impulses.
        rt.lastDriveForce = 0;
        v.braking = false;
        continue;
      }

      const t = v.body.translation();
      const r = v.body.rotation();
      const pos = new THREE.Vector3(t.x, t.y, t.z);
      const quat = new THREE.Quaternion(r.x, r.y, r.z, r.w);

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat).normalize();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize();

      const linVel = v.body.linvel();
      const angVelRaw = v.body.angvel();
      const vel = new THREE.Vector3(linVel.x, linVel.y, linVel.z);
      const angVel = new THREE.Vector3(angVelRaw.x, angVelRaw.y, angVelRaw.z);

      const forwardSpeed = vel.dot(forward);
      const maxSpeedMs = spec.maxSpeedMs ?? spec.maxSpeedKmh / 3.6;

      // Smooth steering angle with speed-sensitive attenuation
      const speedRatio = Math.min(1, Math.abs(forwardSpeed) / (isBicycle ? 12 : 28));
      const targetSteer = isDriven
        ? -appliedSteer * spec.maxSteerRad * (1 - speedRatio * (isBicycle ? 0.35 : 0.45))
        : 0;
      v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, dt * (isBicycle ? 10.0 : 8.5));

      // 2-wheel centerline model for motorcycles/scooters (`PH-04`), 4-wheel model for cars
      const halfWB = spec.wheelbaseM * 0.5;
      const halfTW = spec.trackWidthM * 0.5;
      const anchorY = -spec.heightM * 0.25;
      const wheelLocalOffsets: ReadonlyArray<readonly [number, number, number]> = isTwoWheeler
        ? [
            [0, anchorY, -halfWB], // Front centerline wheel
            [0, anchorY, halfWB], // Rear centerline wheel
          ]
        : [
            [-halfTW, anchorY, -halfWB], // FL
            [halfTW, anchorY, -halfWB], // FR
            [-halfTW, anchorY, halfWB], // RL
            [halfTW, anchorY, halfWB], // RR
          ];

      const rayMaxLen = spec.suspensionRestM + spec.wheelRadiusM + 0.14;
      const mass = v.body.mass();
      const perWheelSpringFactor = 1.12 / wheelCount;
      const perWheelDampingFactor = 1.0 / wheelCount;
      const maxWheelForce = mass * 9.81 * (3.6 / wheelCount);

      let groundedWheels = 0;
      const avgNormal = new THREE.Vector3(0, 0, 0);
      const wheelComps: number[] = [];

      for (let i = 0; i < wheelCount; i++) {
        const local = wheelLocalOffsets[i]!;
        const worldOrigin = new THREE.Vector3(local[0], local[1], local[2])
          .applyQuaternion(quat)
          .add(pos);

        let hitDist: number | null = null;
        let hitNormal: THREE.Vector3 | null = null;

        if (up.y > 0.25) {
          // Lift ray origin +0.15 m along chassis +up so heavy compression on ramps/curbs never starts inside the collider
          const rayLiftM = 0.15;
          const rayOriginX = worldOrigin.x + up.x * rayLiftM;
          const rayOriginY = worldOrigin.y + up.y * rayLiftM;
          const rayOriginZ = worldOrigin.z + up.z * rayLiftM;
          const ray = new RAPIER.Ray(
            { x: rayOriginX, y: rayOriginY, z: rayOriginZ },
            { x: -up.x, y: -up.y, z: -up.z }
          );
          const hit = this.world.castRayAndGetNormal(
            ray,
            rayMaxLen + rayLiftM,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
            undefined,
            v.collider,
            v.body,
            (col) => {
              if (col.handle === this.playerCollider.handle || col.handle === v.collider.handle) {
                return false;
              }
              if (this.buildingColliderHandles.has(col.handle)) {
                return false;
              }
              const tag = this.staticObstacleTags.get(col.handle);
              if (tag === "pole" || tag === "wall") {
                return false;
              }
              return true;
            }
          );

          if (hit && hit.timeOfImpact > 1e-4 && hit.normal.y >= 0.45) {
            hitDist = Math.max(0.01, hit.timeOfImpact - rayLiftM);
            hitNormal = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z).normalize();
          } else {
            // Analytical terrain/arcade fallback ONLY when outside heightfield & arcade floor coverage or below tolerance (`PH-05`)
            const terrainY = this.sampleGroundHeight(worldOrigin.x, worldOrigin.z);
            const analyticalDist = worldOrigin.y - terrainY;
            const insideArcadeFloor = isInsideArcadeFloorBounds(worldOrigin.x, worldOrigin.z);
            const outOfHeightfield =
              !insideArcadeFloor &&
              (Math.abs(worldOrigin.x) > HEIGHTFIELD_HALF_EXTENT - 5 ||
                Math.abs(worldOrigin.z) > HEIGHTFIELD_HALF_EXTENT - 5);
            if (outOfHeightfield || analyticalDist <= rayMaxLen - 0.16) {
              if (analyticalDist <= rayMaxLen) {
                hitDist = Math.max(0.01, analyticalDist);
                const [nx, ny, nz] = this.sampleGroundNormal(worldOrigin.x, worldOrigin.z);
                hitNormal = new THREE.Vector3(nx, ny, nz).normalize();
                rt.terrainFallbackCount += 1;
              }
            }
          }
        }

        if (hitDist !== null && hitNormal !== null && hitDist <= rayMaxLen && up.y > 0.25) {
          groundedWheels += 1;
          avgNormal.add(hitNormal);

          const compression = clamp((rayMaxLen - hitDist) / spec.suspensionRestM, 0, 1);
          wheelComps.push(compression);

          // Point velocity at wheel mount along surface normal prevents bogus damping on ramps
          const rArm = worldOrigin.clone().sub(pos);
          const vPoint = angVel.clone().cross(rArm).add(vel);
          const vAlongNormal = vPoint.dot(hitNormal);

          const springForce = compression * spec.suspensionStiffness * (mass * perWheelSpringFactor);
          const dampingScale = isBicycle ? 1.35 : 1.0;
          const dampingForce =
            -vAlongNormal * spec.suspensionDamping * dampingScale * (mass * perWheelDampingFactor);
          const totalForce = clamp(springForce + dampingForce, 0, maxWheelForce);
          const totalImpulse = totalForce * dt;

          v.body.applyImpulseAtPoint(
            {
              x: hitNormal.x * totalImpulse,
              y: hitNormal.y * totalImpulse,
              z: hitNormal.z * totalImpulse,
            },
            { x: worldOrigin.x, y: worldOrigin.y, z: worldOrigin.z },
            true
          );
        } else {
          wheelComps.push(0);
        }
      }

      // Populate 4-slot wheelCompressions compatible with VehicleFactory.syncVehicleRig
      if (isTwoWheeler) {
        const frontComp = wheelComps[0] ?? 0;
        const rearComp = wheelComps[1] ?? 0;
        v.wheelCompressions[0] = frontComp;
        v.wheelCompressions[1] = frontComp;
        v.wheelCompressions[2] = rearComp;
        v.wheelCompressions[3] = rearComp;
      } else {
        v.wheelCompressions[0] = wheelComps[0] ?? 0;
        v.wheelCompressions[1] = wheelComps[1] ?? 0;
        v.wheelCompressions[2] = wheelComps[2] ?? 0;
        v.wheelCompressions[3] = wheelComps[3] ?? 0;
      }

      const groundedFraction = groundedWheels / wheelCount;
      rt.lastGroundedWheels = groundedWheels;
      rt.lastWheelContactFraction = groundedFraction;

      if (groundedWheels > 0) {
        avgNormal.normalize();
      } else {
        avgNormal.copy(upWorld);
      }

      // Compute surface-aligned drive & lateral tangent directions so ramps receive true uphill thrust
      const driveDir = forward
        .clone()
        .addScaledVector(avgNormal, -forward.dot(avgNormal));
      if (driveDir.lengthSq() > 1e-6) {
        driveDir.normalize();
      } else {
        driveDir.copy(forward);
      }
      const lateralDir = right
        .clone()
        .addScaledVector(avgNormal, -right.dot(avgNormal));
      if (lateralDir.lengthSq() > 1e-6) {
        lateralDir.normalize();
      } else {
        lateralDir.copy(right);
      }

      const slopeForwardSpeed = vel.dot(driveDir);
      const slopeLateralSpeed = vel.dot(lateralDir);
      const slopeGravityAlongFwd = -mass * 9.81 * driveDir.y;

      const hx = spec.widthM * 0.48;
      const hy = spec.heightM * 0.36;
      const hz = spec.lengthM * 0.48;
      const iRoll = (mass * (hx * hx + hy * hy)) / 3;
      const iPitch = (mass * (hy * hy + hz * hz)) / 3;
      const iYaw = (mass * (hx * hx + hz * hz)) / 3;

      let driveForce = 0;
      v.braking = false;

      if (groundedWheels > 0) {
        // Touring motorcycle & bicycle service brakes tuned for smooth, non-flipping stops (`PH-14/A10`, `M07`)
        const serviceBrakeForce = isBicycle
          ? Math.min(spec.maxBrakeForce, mass * 4.2)
          : isTwoWheeler
            ? Math.min(spec.maxBrakeForce, mass * 3.55)
            : Math.min(spec.maxBrakeForce, mass * 4.8);
        const handbrakeMaxForce = isBicycle
          ? Math.min(spec.maxBrakeForce, mass * 5.8)
          : isTwoWheeler
            ? Math.min(spec.maxBrakeForce, mass * 6.5)
            : spec.maxBrakeForce;
        const maxReverseSpeedMs = isBicycle ? Math.min(maxSpeedMs * 0.25, 2.2) : maxSpeedMs * 0.38;

        if (isDriven) {
          if (appliedHandbrake) {
            v.braking = true;
            rt.reverseEngaged = false;
            rt.readyForImmediateReverse = false;
            rt.brakeHoldSec = 0;
            driveForce = clamp(
              -slopeForwardSpeed * mass * 8.0 - slopeGravityAlongFwd,
              -handbrakeMaxForce,
              handbrakeMaxForce
            );
          } else if (appliedThrottle > 0.05) {
            rt.reverseEngaged = false;
            rt.readyForImmediateReverse = false;
            rt.brakeHoldSec = 0;
            if (slopeForwardSpeed < -REVERSE_SPEED_THRESHOLD_MS) {
              v.braking = true;
              const maxStopForce =
                (-slopeForwardSpeed * mass) / Math.max(dt, 1e-4) +
                Math.max(0, -slopeGravityAlongFwd);
              driveForce = Math.min(serviceBrakeForce, maxStopForce);
            } else if (slopeForwardSpeed < maxSpeedMs) {
              if (isBicycle) {
                // Agile low-mass pedaling acceleration with gentle cadence taper near top speed
                const cadenceFactor =
                  1 - 0.32 * clamp(Math.max(0, slopeForwardSpeed) / Math.max(maxSpeedMs, 1), 0, 1);
                const pedalForce = Math.min(spec.maxEngineForce, mass * 10.5) * cadenceFactor;
                driveForce = appliedThrottle * pedalForce * groundedFraction;
              } else {
                driveForce = appliedThrottle * spec.maxEngineForce * groundedFraction;
              }
            } else {
              driveForce = -(slopeForwardSpeed - maxSpeedMs) * mass * 2.0;
            }
          } else if (appliedThrottle < -0.05) {
            // Brake-to-reverse gate (`PH-10`): NEVER snap straight from forward motion into reverse
            if (slopeForwardSpeed > REVERSE_SPEED_THRESHOLD_MS) {
              v.braking = true;
              rt.reverseEngaged = false;
              rt.readyForImmediateReverse = false;
              rt.brakeHoldSec = 0;
              const maxStopForce =
                (slopeForwardSpeed * mass) / Math.max(dt, 1e-4) +
                Math.max(0, slopeGravityAlongFwd);
              driveForce = -Math.min(serviceBrakeForce, maxStopForce);
            } else {
              if (!rt.reverseEngaged) {
                if (rt.readyForImmediateReverse) {
                  rt.reverseEngaged = true;
                } else {
                  rt.brakeHoldSec += dt;
                  if (rt.brakeHoldSec >= REVERSE_HOLD_DELAY_SEC) {
                    rt.reverseEngaged = true;
                  }
                }
              }

              if (!rt.reverseEngaged) {
                // Holding cleanly at zero speed during brake-to-reverse delay
                v.braking = true;
                driveForce = clamp(
                  -slopeForwardSpeed * mass * 10.0 - slopeGravityAlongFwd,
                  -serviceBrakeForce,
                  serviceBrakeForce
                );
              } else {
                v.braking = false;
                if (slopeForwardSpeed > -maxReverseSpeedMs) {
                  const reverseEngineForce = isBicycle
                    ? Math.min(spec.maxEngineForce * 0.45, mass * 2.8)
                    : spec.maxEngineForce * 0.65;
                  driveForce = appliedThrottle * reverseEngineForce * groundedFraction;
                } else {
                  driveForce = -(slopeForwardSpeed + maxReverseSpeedMs) * mass * 3.0;
                }
              }
            }
          } else {
            // Neutral throttle: natural rolling resistance + arm immediate reverse once stopped
            rt.brakeHoldSec = 0;
            if (Math.abs(slopeForwardSpeed) <= REVERSE_SPEED_THRESHOLD_MS) {
              rt.reverseEngaged = false;
              rt.readyForImmediateReverse = true;
            } else {
              rt.readyForImmediateReverse = false;
            }
            driveForce = -slopeForwardSpeed * mass * 0.55;
          }
        } else {
          // Parked holding brake so idle vehicles never roll away on slopes
          rt.reverseEngaged = false;
          rt.brakeHoldSec = 0;
          const holdMax = spec.maxBrakeForce;
          driveForce = clamp(
            -slopeForwardSpeed * mass * 6.0 - slopeGravityAlongFwd,
            -holdMax,
            holdMax
          );
        }

        // Low-speed wall-contact pivot relief so nose contact never locks steering dead (`A12`)
        const lowSpeedPivot =
          isDriven &&
          !appliedHandbrake &&
          Math.abs(slopeForwardSpeed) <= 0.45 &&
          Math.abs(appliedThrottle) > 0.1 &&
          Math.abs(appliedSteer) > 0.1;

        if (lowSpeedPivot && rt.lastChassisContactCount > 0 && appliedThrottle > 0.1) {
          driveForce *= 0.22;
        }

        // Lateral tire grip (reduced slightly under handbrake for controlled turns)
        const grip = appliedHandbrake && isDriven ? spec.lateralGrip * 0.42 : spec.lateralGrip;
        const lateralForce = -slopeLateralSpeed * mass * grip;

        const ix = (driveDir.x * driveForce + lateralDir.x * lateralForce) * dt;
        const iy = (driveDir.y * driveForce + lateralDir.y * lateralForce) * dt;
        const iz = (driveDir.z * driveForce + lateralDir.z * lateralForce) * dt;
        if (Number.isFinite(ix) && Number.isFinite(iy) && Number.isFinite(iz)) {
          v.body.applyImpulse({ x: ix, y: iy, z: iz }, true);
        }

        // Steering yaw torque (including low-speed pivot torque for obstacle escape)
        if (isDriven) {
          const maxYawImpulse = iYaw * 8.0;
          if (lowSpeedPivot) {
            const pivotSign = Math.sign(appliedThrottle);
            const desiredYawRate = v.steerAngle * 1.1 * pivotSign;
            const yawGain = Math.max(mass * 1.2, iYaw * 14.0);
            const yawImpulse = clamp(
              (desiredYawRate - angVel.y) * yawGain * dt,
              -maxYawImpulse,
              maxYawImpulse
            );
            if (Number.isFinite(yawImpulse)) {
              v.body.applyTorqueImpulse({ x: 0, y: yawImpulse, z: 0 }, true);
            }
          } else if (Math.abs(slopeForwardSpeed) > 0.25) {
            const dirSign = slopeForwardSpeed >= 0 ? 1 : -1;
            const speedFactor = Math.min(1, Math.abs(slopeForwardSpeed) / (isBicycle ? 4.2 : 7.5));
            const desiredYawRate = v.steerAngle * (isBicycle ? 2.4 : 2.75) * speedFactor * dirSign;
            const yawGain = Math.max(mass * 0.92, iYaw * 4.5);
            const yawImpulse = clamp(
              (desiredYawRate - angVel.y) * yawGain * dt,
              -maxYawImpulse,
              maxYawImpulse
            );
            if (Number.isFinite(yawImpulse)) {
              v.body.applyTorqueImpulse({ x: 0, y: yawImpulse, z: 0 }, true);
            }
          }
        }
      }

      rt.lastDriveForce = driveForce;

      // Critically damped roll & pitch stabilization (`PH-11`):
      // Aligns smoothly with ground/ramp normal while keeping two-wheelers rock-steady without oscillation.
      const targetUp = groundedWheels > 0 && avgNormal.y > 0.7 ? avgNormal : upWorld;
      const tiltAxis = new THREE.Vector3().crossVectors(up, targetUp);
      const rollErr = tiltAxis.dot(forward);
      const pitchErr = tiltAxis.dot(right);
      const angVelRoll = angVel.dot(forward);
      const angVelPitch = angVel.dot(right);

      const severeTilt = up.y < 0.45;
      const wnRoll = isTwoWheeler ? (severeTilt ? 13.0 : 12.0) : severeTilt ? 9.0 : 6.5;
      const wnPitch = isTwoWheeler ? (severeTilt ? 7.5 : 4.5) : severeTilt ? 7.0 : 4.0;
      const zetaRoll = isTwoWheeler ? 1.1 : 1.0;
      const zetaPitch = 0.95;

      const kpRoll = iRoll * wnRoll * wnRoll;
      const kdRoll = iRoll * 2.0 * zetaRoll * wnRoll;
      const kpPitch = iPitch * wnPitch * wnPitch;
      const kdPitch = iPitch * 2.0 * zetaPitch * wnPitch;

      const tauRoll = clamp(
        (rollErr * kpRoll - angVelRoll * kdRoll) * dt,
        -iRoll * 14.0,
        iRoll * 14.0
      );
      const tauPitch = clamp(
        (pitchErr * kpPitch - angVelPitch * kdPitch) * dt,
        -iPitch * 14.0,
        iPitch * 14.0
      );

      if (
        Number.isFinite(tauRoll) &&
        Number.isFinite(tauPitch) &&
        (Math.abs(tauRoll) > 1e-5 || Math.abs(tauPitch) > 1e-5)
      ) {
        v.body.applyTorqueImpulse(
          {
            x: forward.x * tauRoll + right.x * tauPitch,
            y: forward.y * tauRoll + right.y * tauPitch,
            z: forward.z * tauRoll + right.z * tauPitch,
          },
          true
        );
      }

      // Allow parked settled vehicles to sleep cleanly (`PH-09`)
      if (!isDriven) {
        const linSpeed = vel.length();
        const angSpeed = angVel.length();
        if (groundedWheels > 0 && up.y > 0.92 && linSpeed < 0.08 && angSpeed < 0.12) {
          rt.parkedIdleSec += dt;
          if (rt.parkedIdleSec >= 0.6) {
            v.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
            v.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
            v.body.sleep();
          }
        } else {
          rt.parkedIdleSec = 0;
        }
      } else {
        rt.parkedIdleSec = 0;
      }
    }
  }

  public stepSimulation(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
    this.simulationTick += 1;
    this.simulationTimeSec += dt;
    this.publishPostStepSnapshots(dt);
  }

  /**
   * Reads authoritative post-step transforms and velocities from Rapier after `stepSimulation`,
   * enforces instrumented boundary/floor guards, updates telemetry & freeze detection, and syncs
   * the parked kinematic player body while driving (`ST-07`, `PH-16`).
   * Idempotent if called again on the same simulation tick.
   */
  public publishPostStepSnapshots(dt: number): void {
    const isNewTick = this.lastPublishedTick !== this.simulationTick;
    this.lastPublishedTick = this.simulationTick;

    for (const [id, rt] of this.vehicleRuntimes) {
      const v = rt.state;
      const spec = v.spec;

      let t = v.body.translation();
      let r = v.body.rotation();
      let lv = v.body.linvel();
      let av = v.body.angvel();

      // Non-finite / NaN recovery guard (`PLAY-05`): recover cleanly to last known safe transform
      const quatNormSq = r.x * r.x + r.y * r.y + r.z * r.z + r.w * r.w;
      const hasInvalidState =
        !Number.isFinite(t.x) ||
        !Number.isFinite(t.y) ||
        !Number.isFinite(t.z) ||
        !Number.isFinite(r.x) ||
        !Number.isFinite(r.y) ||
        !Number.isFinite(r.z) ||
        !Number.isFinite(r.w) ||
        !Number.isFinite(quatNormSq) ||
        quatNormSq < 1e-6 ||
        !Number.isFinite(lv.x) ||
        !Number.isFinite(lv.y) ||
        !Number.isFinite(lv.z) ||
        !Number.isFinite(av.x) ||
        !Number.isFinite(av.y) ||
        !Number.isFinite(av.z);

      if (hasInvalidState) {
        v.body.setTranslation(
          {
            x: rt.lastSafePosition.x,
            y: rt.lastSafePosition.y,
            z: rt.lastSafePosition.z,
          },
          true
        );
        v.body.setRotation(
          {
            x: rt.lastSafeQuaternion.x,
            y: rt.lastSafeQuaternion.y,
            z: rt.lastSafeQuaternion.z,
            w: rt.lastSafeQuaternion.w,
          },
          true
        );
        v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        v.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        if (isNewTick) {
          rt.contactImpulseClampCount += 1;
        }
        t = v.body.translation();
        r = v.body.rotation();
        lv = v.body.linvel();
        av = v.body.angvel();
      }

      // Hard world boundary containment across both campus and disconnected arcade (`PH-12`, `M34-T01`):
      // Arcade vehicles are contained strictly inside ACTION_ARENA_BOUNDS (independent of static floor padding)
      // so driving toward the proving-ground perimeter never exits ACTION_ARENA_BOUNDS or triggers campus wrap.
      const inArcadeSector =
        isInDisconnectedArcadeSector(t.x, t.z) ||
        isInDisconnectedArcadeSector(spec.spawnPosition[0], spec.spawnPosition[2]);
      const arcadeMinX = ACTION_ARENA_BOUNDS.minX + ARCADE_VEHICLE_CONTAINMENT_MARGIN_M;
      const arcadeMaxX = ACTION_ARENA_BOUNDS.maxX - ARCADE_VEHICLE_CONTAINMENT_MARGIN_M;
      const arcadeMinZ = ACTION_ARENA_BOUNDS.minZ + ARCADE_VEHICLE_CONTAINMENT_MARGIN_M;
      const arcadeMaxZ = ACTION_ARENA_BOUNDS.maxZ - ARCADE_VEHICLE_CONTAINMENT_MARGIN_M;
      const outOfBounds = inArcadeSector
        ? t.x < arcadeMinX || t.x > arcadeMaxX || t.z < arcadeMinZ || t.z > arcadeMaxZ
        : Math.abs(t.x) > 495 || Math.abs(t.z) > 495;
      if (outOfBounds) {
        const clampedX = inArcadeSector
          ? clamp(t.x, arcadeMinX + 1.5, arcadeMaxX - 1.5)
          : Math.max(-492, Math.min(492, t.x));
        const clampedZ = inArcadeSector
          ? clamp(t.z, arcadeMinZ + 1.5, arcadeMaxZ - 1.5)
          : Math.max(-492, Math.min(492, t.z));
        v.body.setTranslation(
          {
            x: clampedX,
            y: this.sampleGroundHeight(clampedX, clampedZ) + computeEquilibriumRideHeight(spec),
            z: clampedZ,
          },
          true
        );
        v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        if (isNewTick) {
          rt.boundaryCorrectionCount += 1;
        }
        t = v.body.translation();
        lv = v.body.linvel();
      }

      // Terrain / arcade floor guard (instrumented, `PH-12`: should stay 0 on all normal authored routes)
      const minVehY = this.sampleGroundHeight(t.x, t.z) + spec.heightM * 0.42;
      if (t.y < minVehY) {
        v.body.setTranslation({ x: t.x, y: minVehY + 0.04, z: t.z }, true);
        if (lv.y < 0) {
          v.body.setLinvel({ x: lv.x, y: 0, z: lv.z }, true);
          lv = v.body.linvel();
        }
        if (isNewTick) {
          rt.floorGuardCount += 1;
        }
        t = v.body.translation();
      }

      const contacts = isNewTick
        ? this.queryChassisContacts(v)
        : { count: rt.lastChassisContactCount, normalY: rt.lastChassisContactNormalY };

      // Bounded contact & velocity spike clamping (`PLAY-05`):
      // Prevents extreme instantaneous contact impulses (curb corner, pole, traffic/vehicle hit)
      // from launching motorcycles skyward, slamming them through terrain, or spinning into NaN.
      const maxHorizSpeedMs = Math.max((spec.maxSpeedKmh / 3.6) * 1.45, 36.0);
      const isObstacleContact = isNewTick && contacts.count > 0 && contacts.normalY < 0.7;
      const maxUpSpeedMs = isObstacleContact
        ? MAX_CONTACT_UP_BOUNCE_SPEED_MS
        : rt.isTwoWheeler
          ? MAX_ALLOWED_UP_SPEED_TWO_WHEELER_MS
          : MAX_ALLOWED_UP_SPEED_FOUR_WHEELER_MS;
      const maxAngSpeedRadS = isObstacleContact
        ? MAX_CONTACT_ANGULAR_SPEED_RAD_S
        : rt.isTwoWheeler
          ? MAX_ANGULAR_SPEED_TWO_WHEELER_RAD_S
          : MAX_ANGULAR_SPEED_FOUR_WHEELER_RAD_S;

      let clampedVx = lv.x;
      let clampedVy = lv.y;
      let clampedVz = lv.z;
      let linClamped = false;

      const horizSpeed = Math.hypot(clampedVx, clampedVz);
      if (horizSpeed > maxHorizSpeedMs) {
        const scale = maxHorizSpeedMs / horizSpeed;
        clampedVx *= scale;
        clampedVz *= scale;
        linClamped = true;
      }
      if (clampedVy > maxUpSpeedMs) {
        clampedVy = maxUpSpeedMs;
        linClamped = true;
      } else if (clampedVy < MAX_ALLOWED_DOWN_SPEED_MS) {
        clampedVy = MAX_ALLOWED_DOWN_SPEED_MS;
        linClamped = true;
      }
      if (linClamped) {
        v.body.setLinvel({ x: clampedVx, y: clampedVy, z: clampedVz }, true);
        lv = v.body.linvel();
      }

      let clampedAx = av.x;
      let clampedAy = av.y;
      let clampedAz = av.z;
      let angClamped = false;
      const angMag = Math.hypot(clampedAx, clampedAy, clampedAz);
      if (angMag > maxAngSpeedRadS) {
        const scale = maxAngSpeedRadS / angMag;
        clampedAx *= scale;
        clampedAy *= scale;
        clampedAz *= scale;
        angClamped = true;
      }
      if (angClamped) {
        v.body.setAngvel({ x: clampedAx, y: clampedAy, z: clampedAz }, true);
        av = v.body.angvel();
      }
      if ((linClamped || angClamped) && isNewTick) {
        rt.contactImpulseClampCount += 1;
      }

      r = v.body.rotation();
      rt.lastSafePosition.set(t.x, t.y, t.z);
      rt.lastSafeQuaternion.set(r.x, r.y, r.z, r.w);

      v.position.set(t.x, t.y, t.z);
      v.quaternion.set(r.x, r.y, r.z, r.w);

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(v.quaternion).normalize();
      const forwardSpeed = lv.x * forward.x + lv.y * forward.y + lv.z * forward.z;
      v.speedMs = forwardSpeed;

      if (isNewTick) {
        // Derive wheel spin from authoritative post-step longitudinal velocity
        const spinScale = rt.lastGroundedWheels > 0 ? 1.0 : 0.25;
        v.wheelSpinRad =
          (v.wheelSpinRad + ((forwardSpeed * spinScale) / spec.wheelRadiusM) * dt) % (Math.PI * 2);

        rt.lastChassisContactCount = contacts.count;
        rt.lastChassisContactNormalY = contacts.normalY;

        const sample: VehicleTelemetrySample = {
          tick: this.simulationTick,
          simTimeSec: this.simulationTimeSec,
          vehicleId: id,
          throttle: rt.lastThrottleInput,
          steer: rt.lastSteerInput,
          handbrake: rt.lastHandbrake,
          position: [t.x, t.y, t.z],
          quaternion: [r.x, r.y, r.z, r.w],
          linvel: [lv.x, lv.y, lv.z],
          angvel: [av.x, av.y, av.z],
          forwardSpeedMs: forwardSpeed,
          sleeping: v.body.isSleeping(),
          groundedWheels: rt.lastGroundedWheels,
          wheelContactFraction: rt.lastWheelContactFraction,
          wheelCompressions: [
            v.wheelCompressions[0],
            v.wheelCompressions[1],
            v.wheelCompressions[2],
            v.wheelCompressions[3],
          ],
          chassisContactCount: contacts.count,
          chassisContactNormalY: contacts.normalY,
          driveForce: rt.lastDriveForce,
          braking: v.braking,
          terrainFallbackCount: rt.terrainFallbackCount,
          floorGuardCount: rt.floorGuardCount,
          boundaryCorrectionCount: rt.boundaryCorrectionCount,
        };

        rt.telemetryRing.push(sample);
        rt.lastFreezeStatus = rt.freezeDetector.evaluate(sample, dt, this.simulationPaused);
      }

      // Keep kinematic player synced to driven vehicle post-step (with player collider disabled)
      if (this.activeVehicleId === id) {
        this.playerBody.setNextKinematicTranslation({ x: t.x, y: t.y + 0.6, z: t.z });
      }
    }
  }

  /** Raycast static world colliders (buildings/walls) to prevent camera clipping. */
  public raycastCameraObstacle(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDistance: number
  ): number | null {
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z }
    );
    const hit = this.world.castRay(
      ray,
      maxDistance,
      true,
      undefined,
      undefined,
      this.playerCollider,
      this.playerBody,
      (col) =>
        this.buildingColliderHandles.has(col.handle) ||
        this.staticObstacleTags.get(col.handle) === "wall"
    );
    return hit ? hit.timeOfImpact : null;
  }

  /**
   * Evaluates left, right, rear-left, rear-right, and rear exit candidates around a vehicle
   * using capsule volume clearance, path sweep rays, slope validation (< 42 deg), and
   * chassis clearance >= widthM * 0.5 + 0.55 m (`ST-11`, `A08`).
   */
  public findSafeExitPosition(vehicleId: string): SafeExitResult {
    const v = this.vehicles.get(vehicleId);
    if (!v) {
      return { ok: false, reason: "vehicle_not_found" };
    }

    const spec = v.spec;
    const t = v.body.translation();
    const r = v.body.rotation();
    const pos = new THREE.Vector3(t.x, t.y, t.z);
    const quat = new THREE.Quaternion(r.x, r.y, r.z, r.w);

    const fwd3 = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    const fwdXZ = new THREE.Vector3(fwd3.x, 0, fwd3.z);
    if (fwdXZ.lengthSq() < 1e-6) {
      fwdXZ.set(0, 0, -1);
    } else {
      fwdXZ.normalize();
    }
    const rightXZ = new THREE.Vector3(-fwdXZ.z, 0, fwdXZ.x).normalize();
    const leftXZ = rightXZ.clone().negate();
    const rearXZ = fwdXZ.clone().negate();

    const minChassisClearance = spec.widthM * 0.5 + 0.55;
    const sideDist = Math.max(minChassisClearance + 0.2, spec.widthM * 0.5 + 0.75);
    const rearDiagSide = Math.max(minChassisClearance + 0.15, spec.widthM * 0.5 + 0.7);
    const rearDiagBack = spec.lengthM * 0.5 + 0.65;
    const rearDist = Math.max(minChassisClearance + 0.3, spec.lengthM * 0.5 + 0.85);

    const candidates: ReadonlyArray<{ side: string; x: number; z: number }> = [
      { side: "left", x: pos.x + leftXZ.x * sideDist, z: pos.z + leftXZ.z * sideDist },
      { side: "right", x: pos.x + rightXZ.x * sideDist, z: pos.z + rightXZ.z * sideDist },
      {
        side: "rear-left",
        x: pos.x + leftXZ.x * rearDiagSide + rearXZ.x * rearDiagBack,
        z: pos.z + leftXZ.z * rearDiagSide + rearXZ.z * rearDiagBack,
      },
      {
        side: "rear-right",
        x: pos.x + rightXZ.x * rearDiagSide + rearXZ.x * rearDiagBack,
        z: pos.z + rightXZ.z * rearDiagSide + rearXZ.z * rearDiagBack,
      },
      { side: "rear", x: pos.x + rearXZ.x * rearDist, z: pos.z + rearXZ.z * rearDist },
    ];

    const exitCapsule = new RAPIER.Capsule(PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS);
    const identityRot = { x: 0, y: 0, z: 0, w: 1 };
    const obstaclePredicate = (col: RAPIER.Collider): boolean => {
      if (col.handle === this.playerCollider.handle || col.isSensor()) return false;
      if (
        col.handle === this.groundColliderHandle ||
        col.handle === this.arcadeGroundColliderHandle
      ) {
        return false;
      }
      if (col.shape.type === RAPIER.ShapeType.HeightField) return false;
      const tag = this.staticObstacleTags.get(col.handle);
      if (tag === "ramp" || tag === "curb") return false;
      return true;
    };

    const probeOffsets: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [PLAYER_CAPSULE_RADIUS * 0.9, 0],
      [-PLAYER_CAPSULE_RADIUS * 0.9, 0],
      [0, PLAYER_CAPSULE_RADIUS * 0.9],
      [0, -PLAYER_CAPSULE_RADIUS * 0.9],
    ];

    for (const candidate of candidates) {
      const { x: cx, z: cz, side } = candidate;
      if (!Number.isFinite(cx) || !Number.isFinite(cz) || !isWithinPlayableBounds(cx, cz)) {
        continue;
      }

      const horizDist = Math.hypot(cx - pos.x, cz - pos.z);
      if (horizDist < minChassisClearance) {
        continue;
      }

      // 1. Sample walkable ground height & surface slope at candidate
      const probeStartY = pos.y + 1.4;
      const downRay = new RAPIER.Ray({ x: cx, y: probeStartY, z: cz }, { x: 0, y: -1, z: 0 });
      const groundHit = this.world.castRayAndGetNormal(
        downRay,
        6.0,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        this.playerCollider,
        this.playerBody,
        (col) => col.handle !== v.collider.handle && col.handle !== this.playerCollider.handle
      );

      let groundY: number;
      let groundNormalY: number;
      if (groundHit) {
        // Started inside a solid wall/building
        if (groundHit.timeOfImpact <= 0.05) {
          continue;
        }
        const hitTag = this.staticObstacleTags.get(groundHit.collider.handle);
        if (
          this.buildingColliderHandles.has(groundHit.collider.handle) ||
          hitTag === "wall" ||
          hitTag === "pole"
        ) {
          continue;
        }
        groundY = probeStartY - groundHit.timeOfImpact;
        groundNormalY = groundHit.normal.y;
      } else {
        groundY = this.sampleGroundHeight(cx, cz);
        const [, ny] = this.sampleGroundNormal(cx, cz);
        groundNormalY = ny;
      }

      if (!Number.isFinite(groundY) || !Number.isFinite(groundNormalY)) {
        continue;
      }
      if (groundNormalY <= EXIT_MAX_SLOPE_COS) {
        continue;
      }
      const approxVehicleBaseY = pos.y - spec.heightM * 0.5;
      if (Math.abs(groundY - approxVehicleBaseY) > 1.8) {
        continue;
      }

      // 2. Full capsule volume intersection test against buildings, walls, poles, and vehicles
      const capsuleCenterY =
        groundY + PLAYER_CAPSULE_RADIUS + PLAYER_CAPSULE_HALF_HEIGHT + 0.1;
      const overlap = this.world.intersectionWithShape(
        { x: cx, y: capsuleCenterY, z: cz },
        identityRot,
        exitCapsule,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        this.playerCollider,
        this.playerBody,
        obstaclePredicate
      );
      if (overlap !== null) {
        continue;
      }

      // 3. Swept horizontal path rays from vehicle to candidate so thin walls cannot be jumped over
      const dirX = (cx - pos.x) / horizDist;
      const dirZ = (cz - pos.z) / horizDist;
      const perpX = -dirZ;
      const perpZ = dirX;
      let pathBlocked = false;
      for (const rayHeight of [groundY + 0.9, groundY + 1.45]) {
        for (const latOff of [-0.22, 0, 0.22]) {
          const sx = pos.x + perpX * latOff;
          const sz = pos.z + perpZ * latOff;
          const pathRay = new RAPIER.Ray(
            { x: sx, y: rayHeight, z: sz },
            { x: dirX, y: 0, z: dirZ }
          );
          const blockHit = this.world.castRay(
            pathRay,
            horizDist + PLAYER_CAPSULE_RADIUS * 0.5,
            true,
            RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
            undefined,
            v.collider,
            v.body,
            (col) => col.handle !== v.collider.handle && obstaclePredicate(col)
          );
          if (blockHit !== null) {
            pathBlocked = true;
            break;
          }
        }
        if (pathBlocked) break;
      }
      if (pathBlocked) {
        continue;
      }

      // 4. Multi-offset vertical overhead clearance rays across capsule footprint
      let overheadBlocked = false;
      const topY = groundY + 2.2;
      const raySpan = 1.95;
      for (const [ox, oz] of probeOffsets) {
        const vertRay = new RAPIER.Ray({ x: cx + ox, y: topY, z: cz + oz }, { x: 0, y: -1, z: 0 });
        const overheadHit = this.world.castRay(
          vertRay,
          raySpan,
          true,
          RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
          undefined,
          this.playerCollider,
          this.playerBody,
          obstaclePredicate
        );
        if (overheadHit !== null) {
          overheadBlocked = true;
          break;
        }
      }
      if (overheadBlocked) {
        continue;
      }

      return {
        ok: true,
        position: new THREE.Vector3(cx, groundY, cz),
        side,
      };
    }

    return { ok: false, reason: "all_exit_candidates_obstructed" };
  }

  /**
   * Evaluates whether a world (x, z) on-foot position has walkable ground, acceptable slope,
   * and zero player-capsule or overhead overlap with buildings, walls, poles, or parked vehicles.
   */
  private evaluateOnFootClearance(
    x: number,
    z: number,
    overrideGroundY?: number
  ): { clear: boolean; groundY: number; reason?: string } {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !isWithinPlayableBounds(x, z)) {
      return { clear: false, groundY: 0, reason: "out_of_bounds" };
    }

    const isWalkableSurface = (col: RAPIER.Collider): boolean => {
      if (col.handle === this.playerCollider.handle || col.isSensor()) return false;
      if (
        col.handle === this.groundColliderHandle ||
        col.handle === this.arcadeGroundColliderHandle
      ) {
        return true;
      }
      if (col.shape.type === RAPIER.ShapeType.HeightField) return true;
      const tag = this.staticObstacleTags.get(col.handle);
      return tag === "ramp" || tag === "curb";
    };

    const isSolidObstacle = (col: RAPIER.Collider): boolean => {
      if (col.handle === this.playerCollider.handle || col.isSensor()) return false;
      if (isWalkableSurface(col)) return false;
      return true;
    };

    const terrainY = this.sampleGroundHeight(x, z);
    const hasOverrideY = overrideGroundY !== undefined && Number.isFinite(overrideGroundY);
    const probeStartY = hasOverrideY ? overrideGroundY + 1.5 : terrainY + 20.0;
    const probeSpan = hasOverrideY ? 3.5 : 24.0;
    const downRay = new RAPIER.Ray({ x, y: probeStartY, z }, { x: 0, y: -1, z: 0 });
    const walkableHit = this.world.castRayAndGetNormal(
      downRay,
      probeSpan,
      true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.playerCollider,
      this.playerBody,
      isWalkableSurface
    );

    let groundY: number;
    let groundNormalY: number;
    if (walkableHit && walkableHit.timeOfImpact > 1e-4) {
      groundY = probeStartY - walkableHit.timeOfImpact;
      groundNormalY = walkableHit.normal.y;
    } else {
      groundY = hasOverrideY ? overrideGroundY : terrainY;
      const [, ny] = this.sampleGroundNormal(x, z);
      groundNormalY = ny;
    }

    if (!Number.isFinite(groundY) || !Number.isFinite(groundNormalY)) {
      return { clear: false, groundY: terrainY, reason: "invalid_ground" };
    }
    if (groundNormalY <= EXIT_MAX_SLOPE_COS) {
      return { clear: false, groundY, reason: "steep_slope" };
    }

    const spawnCapsule = new RAPIER.Capsule(
      PLAYER_CAPSULE_HALF_HEIGHT,
      PLAYER_CAPSULE_RADIUS + 0.06
    );
    const capsuleCenterY = groundY + PLAYER_CAPSULE_RADIUS + PLAYER_CAPSULE_HALF_HEIGHT + 0.1;
    const overlap = this.world.intersectionWithShape(
      { x, y: capsuleCenterY, z },
      { x: 0, y: 0, z: 0, w: 1 },
      spawnCapsule,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      this.playerCollider,
      this.playerBody,
      isSolidObstacle
    );
    if (overlap !== null) {
      return { clear: false, groundY, reason: "obstacle_overlap" };
    }

    const probeOffsets: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [PLAYER_CAPSULE_RADIUS * 0.9, 0],
      [-PLAYER_CAPSULE_RADIUS * 0.9, 0],
      [0, PLAYER_CAPSULE_RADIUS * 0.9],
      [0, -PLAYER_CAPSULE_RADIUS * 0.9],
    ];
    const topY = groundY + 2.2;
    const raySpan = 1.95;
    for (const [ox, oz] of probeOffsets) {
      const vertRay = new RAPIER.Ray({ x: x + ox, y: topY, z: z + oz }, { x: 0, y: -1, z: 0 });
      const hit = this.world.castRay(
        vertRay,
        raySpan,
        true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined,
        this.playerCollider,
        this.playerBody,
        isSolidObstacle
      );
      if (hit !== null) {
        return { clear: false, groundY, reason: "overhead_obstructed" };
      }
    }

    return { clear: true, groundY };
  }

  /**
   * Returns true iff (x, z) is a walkable, slope-valid on-foot spawn/recovery location
   * completely clear of buildings, walls, poles, and parked vehicles (`PLAY-01`, `PLAY-06`).
   */
  public isSpawnPositionClear(x: number, z: number, overrideGroundY?: number): boolean {
    return this.evaluateOnFootClearance(x, z, overrideGroundY).clear;
  }

  /**
   * Validates an on-foot spawn or recovery coordinate against buildings, static obstacles,
   * and parked vehicles; if obstructed, deterministically locates the nearest clear walkable
   * coordinate within `maxSearchRadiusM` (`PLAY-01`, `PLAY-06`).
   */
  public validateSafeOnFootPosition(
    x: number,
    z: number,
    maxSearchRadiusM = 12,
    overrideGroundY?: number
  ): SafeOnFootPositionResult {
    const direct = this.evaluateOnFootClearance(x, z, overrideGroundY);
    if (direct.clear) {
      return {
        ok: true,
        adjusted: false,
        position: new THREE.Vector3(x, direct.groundY, z),
      };
    }

    const baseRadii = [1.5, 3.0, 4.5, 6.0, 8.0, 10.0, 12.0];
    const searchRadii = baseRadii.filter((rad) => rad <= maxSearchRadiusM);
    if (
      maxSearchRadiusM > 0 &&
      (searchRadii.length === 0 || searchRadii[searchRadii.length - 1]! < maxSearchRadiusM)
    ) {
      searchRadii.push(maxSearchRadiusM);
    }

    const angleSteps = 16;
    for (const radius of searchRadii) {
      for (let i = 0; i < angleSteps; i += 1) {
        const angle = (i / angleSteps) * Math.PI * 2;
        const cx = x + Math.cos(angle) * radius;
        const cz = z + Math.sin(angle) * radius;
        const candidate = this.evaluateOnFootClearance(cx, cz, overrideGroundY);
        if (candidate.clear) {
          return {
            ok: true,
            adjusted: true,
            position: new THREE.Vector3(cx, candidate.groundY, cz),
          };
        }
      }
    }

    return {
      ok: false,
      adjusted: false,
      position: new THREE.Vector3(
        Number.isFinite(x) ? x : 0,
        Number.isFinite(x) && Number.isFinite(z) ? this.sampleGroundHeight(x, z) : 0,
        Number.isFinite(z) ? z : 0
      ),
      reason: direct.reason ?? "no_clear_on_foot_position",
    };
  }

  /** Check whether a candidate exit position beside a vehicle is clear of buildings/walls. */
  public isPositionClearForExit(x: number, z: number): boolean {
    const y = this.sampleGroundHeight(x, z) + 1.1;
    const ray = new RAPIER.Ray({ x, y: y + 8, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      10,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (col) => {
        if (this.buildingColliderHandles.has(col.handle)) return true;
        const tag = this.staticObstacleTags.get(col.handle);
        return tag === "wall" || tag === "pole";
      }
    );
    return hit === null;
  }

  public dispose(): void {
    this.world.free();
  }
}
