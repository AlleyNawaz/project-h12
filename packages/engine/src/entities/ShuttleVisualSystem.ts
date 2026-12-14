import * as THREE from "three";
import { ELECTRIC_SHUTTLE_SPEC, sampleTerrainHeight } from "@h12/content";
import {
  SHUTTLE_PLAYER_ACTOR_ID,
  type ShuttlePhase,
  type ShuttleState,
} from "@h12/gameplay";
import {
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  type CharacterAccessoryKind,
  type CharacterModelKey,
} from "./RiggedCharacter";
import {
  buildElectricShuttleVisual,
  type ElectricShuttleVisual,
  type ShuttlePassengerSeatTargets,
} from "./VehicleFactory";

export interface ShuttlePlayerSeatTransform {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  yawRad: number;
}

export interface ShuttleObstacleCircle {
  x: number;
  z: number;
  radiusM: number;
}

interface ShuttlePassengerSlot {
  readonly seatIndex: number;
  readonly character: RiggedCharacter;
}

interface ShuttleVisualEntry {
  readonly id: string;
  readonly visual: ElectricShuttleVisual;
  readonly driver: RiggedCharacter;
  readonly passengerPool: readonly ShuttlePassengerSlot[];
  readonly position: THREE.Vector3;
  initialized: boolean;
  visible: boolean;
  currentYaw: number;
  pitch: number;
  roll: number;
  steerAngleRad: number;
  wheelSpinRad: number;
  lastSpeedMs: number;
  lastSignStopName: string;
  lastSignOpenSeats: number;
  lastSignStatusText: string;
}

interface ShuttlePassengerArchetype {
  readonly key: CharacterModelKey;
  readonly heightM: number;
  readonly heightScale: number;
  readonly shoulderScale: number;
  readonly accessories: readonly CharacterAccessoryKind[];
  readonly accentHex: string;
}

const SHUTTLE_PASSENGER_ARCHETYPES: readonly ShuttlePassengerArchetype[] = [
  {
    key: "woman_casual",
    heightM: 1.7,
    heightScale: 0.97,
    shoulderScale: 0.96,
    accessories: ["dupatta"],
    accentHex: "#8d5841",
  },
  {
    key: "man_casual",
    heightM: 1.78,
    heightScale: 1.03,
    shoulderScale: 1.02,
    accessories: ["backpack"],
    accentHex: "#3f4b44",
  },
  {
    key: "woman_formal",
    heightM: 1.7,
    heightScale: 1.0,
    shoulderScale: 0.98,
    accessories: ["dupatta"],
    accentHex: "#6f4956",
  },
  {
    key: "man_casual2",
    heightM: 1.78,
    heightScale: 0.98,
    shoulderScale: 1.04,
    accessories: ["waistcoat"],
    accentHex: "#31363c",
  },
  {
    key: "woman_suit",
    heightM: 1.71,
    heightScale: 1.02,
    shoulderScale: 0.97,
    accessories: ["backpack"],
    accentHex: "#4b5563",
  },
  {
    key: "man_adventurer",
    heightM: 1.8,
    heightScale: 1.05,
    shoulderScale: 1.05,
    accessories: ["backpack"],
    accentHex: "#3b5249",
  },
  {
    key: "woman_adventurer",
    heightM: 1.71,
    heightScale: 0.96,
    shoulderScale: 0.99,
    accessories: ["backpack"],
    accentHex: "#335449",
  },
  {
    key: "man_suit",
    heightM: 1.79,
    heightScale: 1.01,
    shoulderScale: 1.03,
    accessories: [],
    accentHex: "#334155",
  },
];

const SHUTTLE_ROAD_SURFACE_OFFSET_M = 0.05;
const SHUTTLE_OBSTACLE_RADIUS_M = 2.8;
const SHUTTLE_WHEELBASE_M = ELECTRIC_SHUTTLE_SPEC.wheelbaseM;
const SHUTTLE_TRACK_WIDTH_M = ELECTRIC_SHUTTLE_SPEC.trackWidthM;
const SHUTTLE_WHEEL_RADIUS_M = ELECTRIC_SHUTTLE_SPEC.wheelRadiusM;

const scratchScale = new THREE.Vector3();
const scratchForward = new THREE.Vector3();

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeAngleRad(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = normalizeAngleRad(target - current);
  return normalizeAngleRad(current + diff * clamp(alpha, 0, 1));
}

function hashShuttleId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function formatSignStopName(rawStopName: string): string {
  const trimmed = rawStopName.trim();
  if (!trimmed) return "CENTRAL LIBRARY";
  return trimmed.replace(/\s+stop$/i, "").toUpperCase();
}

function formatSignStatus(phase: ShuttlePhase, doorsOpen: boolean): string {
  if (doorsOpen || phase === "boarding") return "BOARDING";
  switch (phase) {
    case "approaching_stop":
      return "APPROACHING";
    case "departing":
      return "DEPARTING";
    case "yield_blocked":
      return "YIELDING";
    case "cruising":
    default:
      return "GREEN LINE";
  }
}

/**
 * 3D visual controller for the NUST Sector H-12 Electric Campus Shuttle fleet (M27, M28).
 *
 * Synchronizes each `ShuttleState` produced by `CampusShuttleSystem` to a sculpted
 * `ElectricShuttleVisual` rig with:
 * - Terrain-conforming grounding, pitch/roll, smooth yaw orientation, and spinning/steering wheels;
 * - Live CanvasTexture LED destination signboard updated only when destination/seats/status changes;
 * - A visible rigged Shuttle Driver styled in the `"shuttle_driver"` uniform holding the RHD wheel;
 * - Up to 6 pooled rigged NPC Passenger avatars attached to `passengerSeatAnchors[seatIndex]`
 *   while leaving unoccupied seats hidden and the player's occupied seat clear for `PlayerAvatar`.
 */
export class ShuttleVisualSystem {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly entries = new Map<string, ShuttleVisualEntry>();
  private disposed = false;

  public constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = "H12_ElectricShuttles";
    scene.add(this.root);
  }

  private createShuttleEntry(shuttle: ShuttleState): ShuttleVisualEntry {
    const initialStopName = formatSignStopName(shuttle.nextStopName);
    const initialStatus = formatSignStatus(shuttle.phase, shuttle.doorsOpen);
    const visual = buildElectricShuttleVisual(initialStopName);
    visual.group.name = `ElectricShuttle_${shuttle.id}`;
    visual.group.rotation.order = "YXZ";
    visual.updateDestinationSign(initialStopName, shuttle.availableSeats, initialStatus);

    // Visible rigged Shuttle Driver seated on the forward RHD driver bench (canopy casts shuttle shadow)
    const driver = new RiggedCharacter(CHARACTER_MODEL_URLS.man_worker, 1.78);
    driver.setCastShadow(false);
    driver.applyCampusRoleStyling("shuttle_driver");
    driver.setAccessories(["waistcoat"], "#115740");
    driver.root.position.set(0, 0, 0);
    driver.root.rotation.set(0, 0, 0);
    visual.driverSeatAnchor.add(driver.root);

    // 6 pooled rigged adult student NPC passenger avatars mounted to exact bench seat anchors
    const idSeed = hashShuttleId(shuttle.id);
    const passengerPool: ShuttlePassengerSlot[] = [];
    for (let seatIndex = 0; seatIndex < visual.passengerSeatAnchors.length; seatIndex++) {
      const anchor = visual.passengerSeatAnchors[seatIndex]!;
      const archetype =
        SHUTTLE_PASSENGER_ARCHETYPES[(idSeed + seatIndex) % SHUTTLE_PASSENGER_ARCHETYPES.length]!;
      const character = new RiggedCharacter(CHARACTER_MODEL_URLS[archetype.key], archetype.heightM);
      character.setCastShadow(false);
      character.setBodyProportions(archetype.heightScale, archetype.shoulderScale);
      if (archetype.accessories.length > 0) {
        character.setAccessories(archetype.accessories, archetype.accentHex);
      }
      character.root.position.set(0, 0, 0);
      character.root.rotation.set(0, 0, 0);
      character.root.visible = false;
      anchor.add(character.root);
      passengerPool.push({ seatIndex, character });
    }

    this.root.add(visual.group);

    const entry: ShuttleVisualEntry = {
      id: shuttle.id,
      visual,
      driver,
      passengerPool,
      position: new THREE.Vector3(shuttle.position[0], 0, shuttle.position[1]),
      initialized: false,
      visible: true,
      currentYaw: shuttle.yawRad,
      pitch: 0,
      roll: 0,
      steerAngleRad: 0,
      wheelSpinRad: shuttle.wheelSpinRad,
      lastSpeedMs: shuttle.speedMs,
      lastSignStopName: initialStopName,
      lastSignOpenSeats: shuttle.availableSeats,
      lastSignStatusText: initialStatus,
    };

    this.entries.set(shuttle.id, entry);
    return entry;
  }

  public sync(
    shuttles: readonly ShuttleState[],
    dt: number,
    daylightFactor = 0.85,
    viewerPos?: THREE.Vector3
  ): void {
    if (this.disposed) return;

    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    const lowLightFactor = clamp((0.6 - daylightFactor) / 0.45, 0, 1);
    const seenIds = new Set<string>();

    for (let s = 0; s < shuttles.length; s++) {
      const shuttle = shuttles[s]!;
      seenIds.add(shuttle.id);

      let entry = this.entries.get(shuttle.id);
      if (!entry) {
        entry = this.createShuttleEntry(shuttle);
      }

      const x = shuttle.position[0];
      const z = shuttle.position[1];
      const viewerDist = viewerPos ? Math.hypot(x - viewerPos.x, z - viewerPos.z) : 0;
      const showShuttle = shuttle.playerBoarded || !viewerPos || viewerDist < 240;
      entry.visible = showShuttle;
      entry.visual.group.visible = showShuttle;
      if (!showShuttle) {
        entry.position.set(x, sampleTerrainHeight(x, z) + SHUTTLE_ROAD_SURFACE_OFFSET_M, z);
        continue;
      }

      const targetYaw = normalizeAngleRad(shuttle.yawRad);

      if (!entry.initialized) {
        entry.currentYaw = targetYaw;
        entry.steerAngleRad = 0;
        entry.wheelSpinRad = shuttle.wheelSpinRad;
        entry.lastSpeedMs = shuttle.speedMs;
      } else {
        const yawDelta = normalizeAngleRad(targetYaw - entry.currentYaw);
        const yawRate = yawDelta / safeDt;
        const targetSteer = clamp(yawRate * 0.48, -0.46, 0.46);
        entry.steerAngleRad += (targetSteer - entry.steerAngleRad) * (1 - Math.exp(-10 * safeDt));
        entry.currentYaw = lerpAngle(entry.currentYaw, targetYaw, 1 - Math.exp(-12 * safeDt));

        if (shuttle.speedMs > 0.01) {
          entry.wheelSpinRad =
            (entry.wheelSpinRad + (shuttle.speedMs * safeDt) / SHUTTLE_WHEEL_RADIUS_M) %
            (Math.PI * 2);
        }
      }

      // Ground shuttle cleanly on Potohar terrain with smooth pitch & roll alignment
      const fwdX = Math.sin(entry.currentYaw);
      const fwdZ = Math.cos(entry.currentYaw);
      const leftX = fwdZ;
      const leftZ = -fwdX;
      const halfWB = SHUTTLE_WHEELBASE_M * 0.5;
      const halfTW = SHUTTLE_TRACK_WIDTH_M * 0.5;

      const hFront = sampleTerrainHeight(x + fwdX * halfWB, z + fwdZ * halfWB);
      const hRear = sampleTerrainHeight(x - fwdX * halfWB, z - fwdZ * halfWB);
      const hLeft = sampleTerrainHeight(x + leftX * halfTW, z + leftZ * halfTW);
      const hRight = sampleTerrainHeight(x - leftX * halfTW, z - leftZ * halfTW);

      const groundY = (hFront + hRear + hLeft + hRight) * 0.25 + SHUTTLE_ROAD_SURFACE_OFFSET_M;
      const targetPitch = clamp(Math.atan2(hFront - hRear, SHUTTLE_WHEELBASE_M), -0.22, 0.22);
      const targetRoll = clamp(Math.atan2(hRight - hLeft, SHUTTLE_TRACK_WIDTH_M), -0.18, 0.18);

      const orientBlend = entry.initialized ? 1 - Math.exp(-9 * safeDt) : 1;
      entry.pitch += (targetPitch - entry.pitch) * orientBlend;
      entry.roll += (targetRoll - entry.roll) * orientBlend;
      entry.initialized = true;

      entry.position.set(x, groundY, z);
      entry.visual.group.position.copy(entry.position);
      // ElectricShuttleVisual faces local -Z; rotate by currentYaw + PI so nose faces (+sin(yaw), +cos(yaw))
      entry.visual.group.rotation.set(
        entry.pitch,
        normalizeAngleRad(entry.currentYaw + Math.PI),
        entry.roll
      );

      // Update rotating alloy wheels & front steering pivots
      entry.visual.setWheelMotion(entry.wheelSpinRad, entry.steerAngleRad);

      // Update headlights & brake lights
      const isBraking =
        shuttle.phase === "boarding" ||
        shuttle.phase === "yield_blocked" ||
        shuttle.speedMs < 0.35 ||
        shuttle.speedMs < entry.lastSpeedMs - 0.15;
      entry.visual.headlightMat.emissiveIntensity = 0.55 + lowLightFactor * 2.0;
      entry.visual.brakeLightMat.emissiveIntensity = isBraking
        ? 2.6
        : 0.25 + lowLightFactor * 0.7;
      entry.lastSpeedMs = shuttle.speedMs;

      // Update live LED destination signboard only when destination, seats, or status changes
      const signStopName = formatSignStopName(shuttle.nextStopName);
      const signOpenSeats = shuttle.availableSeats;
      const signStatusText = formatSignStatus(shuttle.phase, shuttle.doorsOpen);
      if (
        signStopName !== entry.lastSignStopName ||
        signOpenSeats !== entry.lastSignOpenSeats ||
        signStatusText !== entry.lastSignStatusText
      ) {
        entry.visual.updateDestinationSign(signStopName, signOpenSeats, signStatusText);
        entry.lastSignStopName = signStopName;
        entry.lastSignOpenSeats = signOpenSeats;
        entry.lastSignStatusText = signStatusText;
      }

      // Refresh shuttle matrices prior to driver IK & seat anchor world queries
      entry.visual.group.updateMatrixWorld(true);

      const showOccupants = shuttle.playerBoarded || !viewerPos || viewerDist < 90;
      entry.driver.root.visible = showOccupants;
      if (showOccupants) {
        // Drive seated Shuttle Driver with hands on steering wheel & feet on floor pedals
        entry.driver.updateMounted(safeDt, {
          seatId: "driver",
          pose: "seated_driver",
          seatAnchor: entry.visual.driverSeatAnchor,
          leftGripTarget: entry.visual.leftGripTarget,
          rightGripTarget: entry.visual.rightGripTarget,
          leftFootpegTarget: entry.visual.leftFootpegTarget,
          rightFootpegTarget: entry.visual.rightFootpegTarget,
          steerAngleRad: entry.steerAngleRad,
          speedMs: shuttle.speedMs,
          braking: isBraking,
          throttle: isBraking ? 0 : clamp(shuttle.speedMs / 12, 0, 1),
          leanRad: 0,
          torsoForwardLeanRad: ELECTRIC_SHUTTLE_SPEC.seatSocket.torsoForwardLeanRad,
          openCabin: true,
          cameraView: "vehicle_chase",
        });
      }

      // Toggle & animate pooled rigged NPC passengers (leaving player's occupied seat clear)
      for (let seatIndex = 0; seatIndex < entry.passengerPool.length; seatIndex++) {
        const slot = entry.passengerPool[seatIndex]!;
        const occupantId = shuttle.seats[seatIndex] ?? null;
        const isPlayerSeat =
          (shuttle.playerBoarded && shuttle.playerSeatIndex === seatIndex) ||
          occupantId === SHUTTLE_PLAYER_ACTOR_ID;
        const shouldShowNpc = showOccupants && occupantId !== null && !isPlayerSeat;

        slot.character.root.visible = shouldShowNpc;
        if (shouldShowNpc) {
          slot.character.update(safeDt, 0, true, false, "sit_shuttle");
        }
      }
    }

    // Hide any shuttle visuals no longer present in the simulation snapshot
    for (const [id, entry] of this.entries) {
      if (!seenIds.has(id)) {
        entry.visible = false;
        entry.visual.group.visible = false;
      }
    }
  }

  /**
   * Computes the exact world-space position, orientation quaternion, and forward yaw
   * of a shuttle passenger bench seat anchor so `H12Engine` can mount `PlayerAvatar`
   * directly onto the seat in `"sit_shuttle"` pose.
   */
  public getPlayerSeatTransform(
    shuttleId: string,
    seatIndex: number
  ): ShuttlePlayerSeatTransform | null {
    if (this.disposed) return null;
    const entry = this.entries.get(shuttleId);
    if (!entry || !entry.visible) return null;
    if (!Number.isInteger(seatIndex) || seatIndex < 0) return null;

    const anchor = entry.visual.passengerSeatAnchors[seatIndex];
    if (!anchor) return null;

    entry.visual.group.updateMatrixWorld(true);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    anchor.matrixWorld.decompose(position, quaternion, scratchScale);

    // RiggedCharacter faces local +Z inside the seat anchor frame
    scratchForward.set(0, 0, 1).applyQuaternion(quaternion);
    const yawRad = normalizeAngleRad(Math.atan2(scratchForward.x, scratchForward.z));

    return { position, quaternion, yawRad };
  }

  /** Returns the raw 3D passenger seat anchor Object3D for direct mounted IK attachment if needed. */
  public getPlayerSeatAnchor(shuttleId: string, seatIndex: number): THREE.Object3D | null {
    if (this.disposed) return null;
    const entry = this.entries.get(shuttleId);
    if (!entry || !entry.visible) return null;
    if (!Number.isInteger(seatIndex) || seatIndex < 0) return null;
    return entry.visual.passengerSeatAnchors[seatIndex] ?? null;
  }

  /**
   * Returns the complete authored seat + foot + lap/hand IK target socket for a shuttle passenger seat
   * so mounted passenger IK rests feet on the shuttle floor deck instead of collapsing onto the pelvis.
   */
  public getPlayerSeatSocket(
    shuttleId: string,
    seatIndex: number
  ): ShuttlePassengerSeatTargets | null {
    if (this.disposed) return null;
    const entry = this.entries.get(shuttleId);
    if (!entry || !entry.visible) return null;
    if (!Number.isInteger(seatIndex) || seatIndex < 0) return null;
    entry.visual.group.updateMatrixWorld(true);
    return entry.visual.passengerSeatSockets[seatIndex] ?? null;
  }

  /** Returns the underlying `ElectricShuttleVisual` rig for inspection or diagnostics. */
  public getShuttleVisual(shuttleId: string): ElectricShuttleVisual | null {
    if (this.disposed) return null;
    return this.entries.get(shuttleId)?.visual ?? null;
  }

  public getShuttleIds(): string[] {
    return Array.from(this.entries.keys());
  }

  public getShuttleObstacles(): ShuttleObstacleCircle[] {
    if (this.disposed) return [];
    const obstacles: ShuttleObstacleCircle[] = [];
    for (const entry of this.entries.values()) {
      if (!entry.visible) continue;
      obstacles.push({
        x: entry.position.x,
        z: entry.position.z,
        radiusM: SHUTTLE_OBSTACLE_RADIUS_M,
      });
    }
    return obstacles;
  }

  public dispose(scene: THREE.Scene): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const entry of this.entries.values()) {
      entry.driver.dispose();
      for (const slot of entry.passengerPool) {
        slot.character.dispose();
      }
      entry.visual.dispose();
    }
    this.entries.clear();

    scene.remove(this.root);
    if (scene !== this.scene) {
      this.scene.remove(this.root);
    }
  }
}
