export interface ArenaBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface ArenaStuntRampSpec {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly yawRad: number;
  readonly widthM: number;
  readonly lengthM: number;
  readonly heightM: number;
}

/**
 * Sector H-12 peaceful campus coordinate bounds (`X: [-520..520], Z: [-520..520]`).
 * The disconnected fictional arcade district must never intersect these bounds.
 */
export const CAMPUS_SAFE_BOUNDS: ArenaBounds = {
  minX: -520,
  maxX: 520,
  minZ: -520,
  maxZ: 520,
};

export const ACTION_ARENA_NAME = "Margalla Proving Grounds - Fictional Arcade District";

/**
 * Disconnected fictional arcade district: Margalla Proving Grounds.
 * Placed at completely disconnected scene coordinates centered at [4950, 4950]
 * (> 4,400 m away from every H-12 campus coordinate in [-520..520]) with zero
 * shared geographic coordinates or road routes with campus.
 * All non-lethal arcade sparring, stunt jumps, and pursuit challenges execute
 * strictly inside these bounds so the H-12 campus core remains 100% peaceful.
 */
export const ACTION_ARENA_BOUNDS: ArenaBounds = {
  minX: 4860,
  maxX: 5040,
  minZ: 4860,
  maxZ: 5040,
};

/** 3D [x, y, z] entry spawn inside the disconnected Margalla Proving Grounds. */
export const ACTION_ARENA_ENTRY: readonly [number, number, number] = [4950, 0, 4888] as const;
/** 2D [x, z] entry coordinate inside the disconnected Margalla Proving Grounds. */
export const ACTION_ARENA_ENTRY_2D: readonly [number, number] = [4950, 4888] as const;
/** 3D [x, y, z] geometric center of the disconnected Margalla Proving Grounds. */
export const ACTION_ARENA_CENTER: readonly [number, number, number] = [4950, 0, 4950] as const;
/** 2D [x, z] padded sparring ring center inside the disconnected arcade district. */
export const ACTION_ARENA_SPARRING_CENTER: readonly [number, number] = [4950, 4945] as const;
/** 3D [x, y, z] padded sparring ring center inside the disconnected arcade district. */
export const ACTION_ARENA_SPARRING_CENTER_3D: readonly [number, number, number] = [
  4950, 0, 4945,
] as const;

/** Safe peaceful H-12 campus return point [x, z] used when exiting the disconnected arcade. */
export const CAMPUS_RETURN_POINT: readonly [number, number] = [224.43, 311.2] as const;
/** Safe peaceful H-12 campus return position [x, y, z]. */
export const CAMPUS_RETURN_POSITION: readonly [number, number, number] = [
  224.43, 0, 311.2,
] as const;

export type ZoneKind = "campus_peaceful" | "fictional_action_arena";
export type ArenaMode = "free" | "sparring" | "pursuit";
export type ArenaRivalState =
  | "idle"
  | "circling"
  | "telegraph"
  | "attacking"
  | "stunned"
  | "down";

export interface ArenaRival {
  id: string;
  name: string;
  role: string;
  x: number;
  z: number;
  yaw: number;
  health: number;
  maxHealth: number;
  knockedOut: boolean;
  attackCooldown: number;
  state: ArenaRivalState;
}

export interface PursuitCheckpoint {
  id: string;
  label: string;
  x: number;
  z: number;
  radiusM: number;
}

export interface ArenaSnapshot {
  inArena: boolean;
  zoneKind: ZoneKind;
  mode: ArenaMode;
  score: number;
  combo: number;
  wave: number;
  rivals: ArenaRival[];
  pursuitHeat: number;
  pursuitTimerSec: number;
  pursuitCheckpointsCleared: number;
  pursuitTotalCheckpoints: number;
  activeCheckpointPos: [number, number, number] | null;
}

export type ArenaRejectionReason =
  | "campus_peaceful_zone"
  | "not_sparring"
  | "on_cooldown"
  | "no_target_in_range";

export interface ArenaActionResult {
  ok: boolean;
  reason?: ArenaRejectionReason;
}

export interface MeleeStrikeResult {
  ok: boolean;
  hit: boolean;
  reason?: ArenaRejectionReason;
  hitRivalId?: string;
  damageDealt: number;
  rivalKnockedOut: boolean;
  waveCleared: boolean;
  rewardCredits: number;
  scoreAwarded: number;
  combo: number;
}

export interface ArenaEvent {
  type:
    | "entered_arena"
    | "exited_arena"
    | "sparring_started"
    | "rival_hit"
    | "rival_knocked_out"
    | "wave_cleared"
    | "rival_attack_landed"
    | "pursuit_started"
    | "pursuit_checkpoint_cleared"
    | "pursuit_completed"
    | "pursuit_failed";
  message: string;
  rewardCredits?: number;
  damageToPlayer?: number;
  rivalId?: string;
  wave?: number;
  score?: number;
  heat?: number;
}

export interface ArenaTickResult {
  snapshot: ArenaSnapshot;
  damageToPlayer: number;
  rewardCredits: number;
  events: ArenaEvent[];
}

export interface ArenaExitResult {
  returnPoint: readonly [number, number];
  zoneKind: "campus_peaceful";
  wasInArena: boolean;
  cancelledMode: ArenaMode;
  snapshot: ArenaSnapshot;
  events: ArenaEvent[];
}

export const MELEE_STRIKE_RANGE_M = 2.6;
export const MELEE_STRIKE_DAMAGE = 30;
export const MELEE_STRIKE_COOLDOWN_SEC = 0.32;
export const RIVAL_ATTACK_RANGE_M = 2.45;
export const RIVAL_ATTACK_DAMAGE = 12;
export const PURSUIT_CIRCUIT_NAME = "Margalla Proving Grounds Stunt & Pursuit";
export const PURSUIT_DURATION_SEC = 75;
export const PURSUIT_COMPLETION_CREDITS = 300;
export const WAVE_CLEAR_BASE_CREDITS = 150;
export const WAVE_CLEAR_STEP_CREDITS = 50;

/**
 * 5-checkpoint stunt & pursuit circuit located strictly inside [4875..5025, 4875..5025]
 * within the disconnected Margalla Proving Grounds arcade district.
 */
export const PURSUIT_CHECKPOINTS: readonly PursuitCheckpoint[] = [
  { id: "cp_north_gate", label: "North Proving Gate", x: 4950, z: 4894, radiusM: 10 },
  { id: "cp_east_ramp", label: "East Stunt Ramp", x: 5006, z: 4928, radiusM: 10 },
  { id: "cp_south_hairpin", label: "South Rim Hairpin", x: 4998, z: 5002, radiusM: 10 },
  { id: "cp_west_chicane", label: "West Proving Chicane", x: 4894, z: 4998, radiusM: 10 },
  { id: "cp_apex_arch", label: "Apex Finish Arch", x: 4898, z: 4915, radiusM: 10 },
];

/**
 * Relocated stunt ramp layout located strictly inside [4875..5025, 4875..5025]
 * for the disconnected Margalla Proving Grounds circuit.
 */
export const ACTION_ARENA_STUNT_RAMPS: readonly ArenaStuntRampSpec[] = [
  {
    id: "ramp_east_launch",
    label: "East Proving Launch",
    x: 5006,
    z: 4948,
    yawRad: 0,
    widthM: 7.5,
    lengthM: 14.0,
    heightM: 2.35,
  },
  {
    id: "ramp_south_straight",
    label: "South Rim Table-Launch",
    x: 4948,
    z: 5006,
    yawRad: -Math.PI * 0.5,
    widthM: 7.5,
    lengthM: 14.0,
    heightM: 2.25,
  },
  {
    id: "ramp_west_circuit",
    label: "West Apex Kicker",
    x: 4896,
    z: 4952,
    yawRad: Math.PI,
    widthM: 7.5,
    lengthM: 14.0,
    heightM: 2.35,
  },
];

interface RivalTemplate {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly baseHealth: number;
  readonly moveSpeed: number;
  readonly orbitDir: 1 | -1;
  readonly spawnAngleRad: number;
  readonly initialCooldown: number;
}

const RIVAL_ROSTER: readonly RivalTemplate[] = [
  {
    id: "rival_vex",
    name: "Vex (Apex Crew)",
    role: "Apex Crew Captain",
    baseHealth: 90,
    moveSpeed: 3.1,
    orbitDir: 1,
    spawnAngleRad: -Math.PI * 0.5,
    initialCooldown: 0.9,
  },
  {
    id: "rival_kael",
    name: "Kael (Quarry Striker)",
    role: "Quarry Striker",
    baseHealth: 75,
    moveSpeed: 3.35,
    orbitDir: -1,
    spawnAngleRad: Math.PI * 0.18,
    initialCooldown: 1.5,
  },
  {
    id: "rival_nadia_v",
    name: "Nadia-V (Ring Sparrer)",
    role: "Ring Sparrer",
    baseHealth: 60,
    moveSpeed: 3.55,
    orbitDir: 1,
    spawnAngleRad: Math.PI * 0.82,
    initialCooldown: 2.1,
  },
];

interface InternalRival extends ArenaRival {
  moveSpeed: number;
  orbitDir: 1 | -1;
  stateTimer: number;
  attackDelivered: boolean;
}

const ARENA_PLAYABLE_MARGIN_M = 5;
const RIVAL_PREFERRED_DIST_M = 2.15;
const RIVAL_TELEGRAPH_SEC = 0.55;
const RIVAL_ATTACK_ACTIVE_SEC = 0.25;
const RIVAL_STUN_SEC = 0.45;
const RIVAL_ATTACK_COOLDOWN_SEC = 1.6;
const COMBO_DECAY_SEC = 4.0;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampInsideArena(x: number, z: number): [number, number] {
  return [
    clamp(
      x,
      ACTION_ARENA_BOUNDS.minX + ARENA_PLAYABLE_MARGIN_M,
      ACTION_ARENA_BOUNDS.maxX - ARENA_PLAYABLE_MARGIN_M
    ),
    clamp(
      z,
      ACTION_ARENA_BOUNDS.minZ + ARENA_PLAYABLE_MARGIN_M,
      ACTION_ARENA_BOUNDS.maxZ - ARENA_PLAYABLE_MARGIN_M
    ),
  ];
}

export function isInActionArena(x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  return (
    x >= ACTION_ARENA_BOUNDS.minX &&
    x <= ACTION_ARENA_BOUNDS.maxX &&
    z >= ACTION_ARENA_BOUNDS.minZ &&
    z <= ACTION_ARENA_BOUNDS.maxZ
  );
}

export function isInsideActionArena(x: number, z: number): boolean {
  return isInActionArena(x, z);
}

export function isPositionInDisconnectedArcade(x: number, z: number): boolean {
  return isInActionArena(x, z);
}

export function isBoundsDisjointFromCampus(bounds: ArenaBounds = ACTION_ARENA_BOUNDS): boolean {
  const xDisjoint =
    bounds.maxX < CAMPUS_SAFE_BOUNDS.minX || bounds.minX > CAMPUS_SAFE_BOUNDS.maxX;
  const zDisjoint =
    bounds.maxZ < CAMPUS_SAFE_BOUNDS.minZ || bounds.minZ > CAMPUS_SAFE_BOUNDS.maxZ;
  return xDisjoint || zDisjoint;
}

export function getZoneKind(x: number, z: number): ZoneKind {
  return isInActionArena(x, z) ? "fictional_action_arena" : "campus_peaceful";
}

/**
 * Deterministic state manager for the disconnected fictional Margalla Proving Grounds
 * arcade district. Enforces strict scene isolation (M34-T01, M34-T04): combat state
 * cannot activate outside ACTION_ARENA_BOUNDS, and exiting to campus or moving outside
 * bounds immediately terminates active sparring/pursuit and clears all combat state.
 */
export class ActionArenaManager {
  private lastPlayerX: number = CAMPUS_RETURN_POINT[0];
  private lastPlayerZ: number = CAMPUS_RETURN_POINT[1];
  private inArena = false;
  private mode: ArenaMode = "free";
  private score = 0;
  private combo = 0;
  private comboDecayTimer = 0;
  private wave = 0;
  private completedWaves = 0;
  private meleeCooldownSec = 0;

  private rivals: InternalRival[] = [];

  private pursuitHeat = 0;
  private pursuitTimerSec = 0;
  private pursuitCheckpointsCleared = 0;

  private listeners: Array<(event: ArenaEvent) => void> = [];

  public subscribe(listener: (event: ArenaEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private emit(event: ArenaEvent, collector?: ArenaEvent[]): void {
    collector?.push(event);
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  public getPursuitCheckpoints(): readonly PursuitCheckpoint[] {
    return PURSUIT_CHECKPOINTS;
  }

  public getStuntRamps(): readonly ArenaStuntRampSpec[] {
    return ACTION_ARENA_STUNT_RAMPS;
  }

  private clearCombatState(): void {
    this.mode = "free";
    this.rivals = [];
    this.combo = 0;
    this.comboDecayTimer = 0;
    this.meleeCooldownSec = 0;
    this.pursuitHeat = 0;
    this.pursuitTimerSec = 0;
    this.pursuitCheckpointsCleared = 0;
  }

  private updatePosition(playerX?: number, playerZ?: number): boolean {
    if (playerX !== undefined || playerZ !== undefined) {
      if (
        playerX === undefined ||
        playerZ === undefined ||
        !Number.isFinite(playerX) ||
        !Number.isFinite(playerZ)
      ) {
        this.inArena = false;
        return false;
      }
      this.lastPlayerX = playerX;
      this.lastPlayerZ = playerZ;
      this.inArena = isInActionArena(playerX, playerZ);
    }
    return this.inArena;
  }

  /**
   * Starts a non-lethal stylized melee sparring wave with 3 fictional adult rivals.
   * Strictly blocked outside ACTION_ARENA_BOUNDS.
   */
  public startSparring(playerX?: number, playerZ?: number): ArenaActionResult {
    const inside = this.updatePosition(playerX, playerZ);
    if (!inside) {
      this.clearCombatState();
      return { ok: false, reason: "campus_peaceful_zone" };
    }

    const nextWave = this.completedWaves + 1;
    this.wave = nextWave;
    this.mode = "sparring";
    this.combo = 0;
    this.comboDecayTimer = 0;
    this.meleeCooldownSec = 0;
    this.pursuitHeat = 0;
    this.pursuitTimerSec = 0;
    this.pursuitCheckpointsCleared = 0;

    const [anchorX, anchorZ] = clampInsideArena(this.lastPlayerX, this.lastPlayerZ);
    const spawnRadiusM = 5.5;
    const waveBonusHp = (nextWave - 1) * 15;

    this.rivals = RIVAL_ROSTER.map((template) => {
      const rawX = anchorX + Math.cos(template.spawnAngleRad) * spawnRadiusM;
      const rawZ = anchorZ + Math.sin(template.spawnAngleRad) * spawnRadiusM;
      const [rx, rz] = clampInsideArena(rawX, rawZ);
      const maxHealth = template.baseHealth + waveBonusHp;
      return {
        id: template.id,
        name: template.name,
        role: template.role,
        x: rx,
        z: rz,
        yaw: Math.atan2(this.lastPlayerX - rx, this.lastPlayerZ - rz),
        health: maxHealth,
        maxHealth,
        knockedOut: false,
        attackCooldown: template.initialCooldown,
        state: "circling",
        moveSpeed: template.moveSpeed,
        orbitDir: template.orbitDir,
        stateTimer: 0,
        attackDelivered: false,
      };
    });

    this.emit({
      type: "sparring_started",
      message: `Margalla Proving Grounds Sparring Wave ${nextWave} started against Apex Crew.`,
      wave: nextWave,
    });

    return { ok: true };
  }

  /**
   * Executes a non-lethal player melee strike within 2.6 m during sparring.
   * Strictly blocked outside ACTION_ARENA_BOUNDS.
   */
  public playerMeleeStrike(
    playerX?: number,
    playerZ?: number,
    playerYaw?: number
  ): MeleeStrikeResult {
    const inside = this.updatePosition(playerX, playerZ);
    if (!inside) {
      this.clearCombatState();
      return {
        ok: false,
        hit: false,
        reason: "campus_peaceful_zone",
        damageDealt: 0,
        rivalKnockedOut: false,
        waveCleared: false,
        rewardCredits: 0,
        scoreAwarded: 0,
        combo: 0,
      };
    }

    if (this.mode !== "sparring") {
      return {
        ok: false,
        hit: false,
        reason: "not_sparring",
        damageDealt: 0,
        rivalKnockedOut: false,
        waveCleared: false,
        rewardCredits: 0,
        scoreAwarded: 0,
        combo: this.combo,
      };
    }

    if (this.meleeCooldownSec > 0) {
      return {
        ok: false,
        hit: false,
        reason: "on_cooldown",
        damageDealt: 0,
        rivalKnockedOut: false,
        waveCleared: false,
        rewardCredits: 0,
        scoreAwarded: 0,
        combo: this.combo,
      };
    }

    this.meleeCooldownSec = MELEE_STRIKE_COOLDOWN_SEC;

    // Select best standing rival within MELEE_STRIKE_RANGE_M (2.6 m)
    const forwardX = playerYaw !== undefined && Number.isFinite(playerYaw) ? Math.sin(playerYaw) : 0;
    const forwardZ = playerYaw !== undefined && Number.isFinite(playerYaw) ? Math.cos(playerYaw) : 0;
    const hasFacing = playerYaw !== undefined && Number.isFinite(playerYaw);

    let bestTarget: InternalRival | null = null;
    let bestRank = Number.POSITIVE_INFINITY;

    for (const rival of this.rivals) {
      if (rival.knockedOut) continue;
      const dx = rival.x - this.lastPlayerX;
      const dz = rival.z - this.lastPlayerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > MELEE_STRIKE_RANGE_M) continue;

      let alignmentPenalty = 0;
      if (hasFacing && dist > 0.001) {
        const dot = (dx / dist) * forwardX + (dz / dist) * forwardZ;
        alignmentPenalty = (1 - dot) * 0.6;
      }

      const rank = dist + alignmentPenalty;
      if (rank < bestRank) {
        bestRank = rank;
        bestTarget = rival;
      }
    }

    if (!bestTarget) {
      return {
        ok: true,
        hit: false,
        reason: "no_target_in_range",
        damageDealt: 0,
        rivalKnockedOut: false,
        waveCleared: false,
        rewardCredits: 0,
        scoreAwarded: 0,
        combo: this.combo,
      };
    }

    const damage = MELEE_STRIKE_DAMAGE;
    const prevHp = bestTarget.health;
    bestTarget.health = Math.max(0, bestTarget.health - damage);
    const damageDealt = prevHp - bestTarget.health;

    this.combo += 1;
    this.comboDecayTimer = COMBO_DECAY_SEC;

    let scoreAwarded = 50 + (this.combo - 1) * 15;
    let rivalKnockedOut = false;

    if (bestTarget.health <= 0) {
      bestTarget.health = 0;
      bestTarget.knockedOut = true;
      bestTarget.state = "down";
      bestTarget.stateTimer = 0;
      rivalKnockedOut = true;
      scoreAwarded += 100;
      this.emit({
        type: "rival_knocked_out",
        message: `${bestTarget.name} tapped out of the sparring ring!`,
        rivalId: bestTarget.id,
        score: scoreAwarded,
      });
    } else {
      bestTarget.state = "stunned";
      bestTarget.stateTimer = RIVAL_STUN_SEC;
      bestTarget.attackDelivered = false;
      // Apply a small knockback impulse while keeping rival strictly inside arena bounds
      const pushDx = bestTarget.x - this.lastPlayerX;
      const pushDz = bestTarget.z - this.lastPlayerZ;
      const pushLen = Math.hypot(pushDx, pushDz);
      if (pushLen > 0.001) {
        const [nx, nz] = clampInsideArena(
          bestTarget.x + (pushDx / pushLen) * 0.55,
          bestTarget.z + (pushDz / pushLen) * 0.55
        );
        bestTarget.x = nx;
        bestTarget.z = nz;
      }
      this.emit({
        type: "rival_hit",
        message: `Landed stylized strike on ${bestTarget.name} (${this.combo}x combo).`,
        rivalId: bestTarget.id,
        score: scoreAwarded,
      });
    }

    let waveCleared = false;
    let rewardCredits = 0;

    if (this.rivals.every((r) => r.knockedOut)) {
      waveCleared = true;
      this.completedWaves = Math.max(this.completedWaves, this.wave);
      rewardCredits = WAVE_CLEAR_BASE_CREDITS + (this.wave - 1) * WAVE_CLEAR_STEP_CREDITS;
      scoreAwarded += 250;
      this.mode = "free";
      this.emit({
        type: "wave_cleared",
        message: `Sparring Wave ${this.wave} cleared! Earned ${rewardCredits} Campus Credits.`,
        rewardCredits,
        wave: this.wave,
        score: scoreAwarded,
      });
    }

    this.score += scoreAwarded;

    return {
      ok: true,
      hit: true,
      hitRivalId: bestTarget.id,
      damageDealt,
      rivalKnockedOut,
      waveCleared,
      rewardCredits,
      scoreAwarded,
      combo: this.combo,
    };
  }

  /**
   * Starts the fictional "Margalla Proving Grounds Stunt & Pursuit" 5-checkpoint driving circuit.
   * Strictly blocked outside ACTION_ARENA_BOUNDS.
   */
  public startPursuit(playerX?: number, playerZ?: number): ArenaActionResult {
    const inside = this.updatePosition(playerX, playerZ);
    if (!inside) {
      this.clearCombatState();
      return { ok: false, reason: "campus_peaceful_zone" };
    }

    this.mode = "pursuit";
    this.rivals = [];
    this.combo = 0;
    this.comboDecayTimer = 0;
    this.pursuitCheckpointsCleared = 0;
    this.pursuitHeat = 1;
    this.pursuitTimerSec = PURSUIT_DURATION_SEC;

    this.emit({
      type: "pursuit_started",
      message: `${PURSUIT_CIRCUIT_NAME} active: clear all ${PURSUIT_CHECKPOINTS.length} proving-ground checkpoints!`,
      heat: this.pursuitHeat,
    });

    return { ok: true };
  }

  /**
   * Cleanly cancels any active sparring or pursuit challenge without resetting lifetime score.
   */
  public stopActivity(): void {
    this.mode = "free";
    this.combo = 0;
    this.comboDecayTimer = 0;
    this.meleeCooldownSec = 0;
    this.pursuitHeat = 0;
    this.pursuitTimerSec = 0;
    this.pursuitCheckpointsCleared = 0;
    for (const rival of this.rivals) {
      if (!rival.knockedOut) {
        rival.state = "idle";
      }
    }
  }

  /**
   * Immediately exits the disconnected fictional arcade district back to the
   * peaceful H-12 campus return point, terminating any active sparring or pursuit
   * match and clearing all combat state (M34-T04).
   */
  public exitArcadeToCampus(): ArenaExitResult {
    const events: ArenaEvent[] = [];
    const wasInArena = this.inArena;
    const cancelledMode = this.mode;

    this.lastPlayerX = CAMPUS_RETURN_POINT[0];
    this.lastPlayerZ = CAMPUS_RETURN_POINT[1];
    this.inArena = false;

    if (cancelledMode === "pursuit") {
      this.emit(
        {
          type: "pursuit_failed",
          message: `${PURSUIT_CIRCUIT_NAME} cancelled upon returning to peaceful campus.`,
        },
        events
      );
    }

    this.clearCombatState();

    if (wasInArena || cancelledMode !== "free") {
      this.emit(
        {
          type: "exited_arena",
          message: "Returned to peaceful Sector H-12 campus core.",
        },
        events
      );
    }

    return {
      returnPoint: CAMPUS_RETURN_POINT,
      zoneKind: "campus_peaceful",
      wasInArena,
      cancelledMode,
      snapshot: this.getSnapshot(),
      events,
    };
  }

  /**
   * Advances arena zone presence, sparring rival AI, combo decay, and pursuit circuit logic.
   */
  public tick(
    dt: number,
    playerPos: readonly [number, number, number],
    _isDriving = false
  ): ArenaTickResult {
    const events: ArenaEvent[] = [];
    let damageToPlayer = 0;
    let rewardCredits = 0;

    const px = playerPos[0];
    const pz = playerPos[2];
    const wasInArena = this.inArena;
    const prevMode = this.mode;
    const nowInArena = this.updatePosition(px, pz);

    if (!wasInArena && nowInArena) {
      this.emit(
        {
          type: "entered_arena",
          message: `Entered ${ACTION_ARENA_NAME}.`,
        },
        events
      );
    } else if (wasInArena && !nowInArena) {
      if (prevMode === "pursuit") {
        this.emit(
          {
            type: "pursuit_failed",
            message: `${PURSUIT_CIRCUIT_NAME} cancelled after leaving the proving grounds perimeter.`,
          },
          events
        );
      }
      this.clearCombatState();
      this.emit(
        {
          type: "exited_arena",
          message: "Returned to peaceful Sector H-12 campus core.",
        },
        events
      );
    } else if (!nowInArena) {
      // Defensive M34-T04 invariant: combat state can never linger outside ACTION_ARENA_BOUNDS
      if (this.mode !== "free" || this.rivals.length > 0 || this.combo > 0 || this.pursuitHeat > 0) {
        this.clearCombatState();
      }
    }

    if (!Number.isFinite(dt) || dt <= 0) {
      return {
        snapshot: this.getSnapshot(),
        damageToPlayer,
        rewardCredits,
        events,
      };
    }

    if (this.meleeCooldownSec > 0) {
      this.meleeCooldownSec = Math.max(0, this.meleeCooldownSec - dt);
    }

    if (this.combo > 0) {
      this.comboDecayTimer -= dt;
      if (this.comboDecayTimer <= 0) {
        this.combo = 0;
        this.comboDecayTimer = 0;
      }
    }

    if (!nowInArena) {
      return {
        snapshot: this.getSnapshot(),
        damageToPlayer: 0,
        rewardCredits: 0,
        events,
      };
    }

    if (this.mode === "sparring") {
      damageToPlayer += this.stepSparringRivals(dt, px, pz, events);
    } else if (this.mode === "pursuit") {
      rewardCredits += this.stepPursuit(dt, px, pz, events);
    }

    return {
      snapshot: this.getSnapshot(),
      damageToPlayer,
      rewardCredits,
      events,
    };
  }

  private stepSparringRivals(
    dt: number,
    playerX: number,
    playerZ: number,
    events: ArenaEvent[]
  ): number {
    let damageToPlayer = 0;
    let hasActiveAttacker = this.rivals.some(
      (r) => !r.knockedOut && (r.state === "telegraph" || r.state === "attacking")
    );

    for (let i = 0; i < this.rivals.length; i += 1) {
      const rival = this.rivals[i];
      if (!rival || rival.knockedOut || rival.state === "down") {
        continue;
      }

      const toPlayerX = playerX - rival.x;
      const toPlayerZ = playerZ - rival.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);
      if (dist > 0.001) {
        rival.yaw = Math.atan2(toPlayerX, toPlayerZ);
      }

      if (rival.state === "stunned") {
        rival.stateTimer -= dt;
        if (rival.stateTimer <= 0) {
          rival.state = "circling";
          rival.stateTimer = 0;
        }
        continue;
      }

      if (rival.state === "idle") {
        rival.state = "circling";
      }

      if (rival.state === "circling") {
        rival.attackCooldown = Math.max(0, rival.attackCooldown - dt);

        // Move toward preferred engagement distance while orbiting smoothly
        if (dist > 0.001) {
          const dirX = toPlayerX / dist;
          const dirZ = toPlayerZ / dist;
          const radialError = dist - RIVAL_PREFERRED_DIST_M;
          const radialWeight = clamp(radialError * 0.9, -0.5, 1.0);
          const tangentX = -dirZ * rival.orbitDir;
          const tangentZ = dirX * rival.orbitDir;
          const tangentWeight = dist > 4.0 ? 0.25 : 0.65;

          const moveX = dirX * radialWeight + tangentX * tangentWeight;
          const moveZ = dirZ * radialWeight + tangentZ * tangentWeight;
          const moveLen = Math.hypot(moveX, moveZ);
          if (moveLen > 0.001) {
            const stepDist = rival.moveSpeed * dt;
            const [nx, nz] = clampInsideArena(
              rival.x + (moveX / moveLen) * stepDist,
              rival.z + (moveZ / moveLen) * stepDist
            );
            rival.x = nx;
            rival.z = nz;
          }
        }

        const updatedDist = Math.hypot(playerX - rival.x, playerZ - rival.z);
        if (
          updatedDist <= RIVAL_ATTACK_RANGE_M &&
          rival.attackCooldown <= 0 &&
          !hasActiveAttacker
        ) {
          rival.state = "telegraph";
          rival.stateTimer = RIVAL_TELEGRAPH_SEC;
          rival.attackDelivered = false;
          hasActiveAttacker = true;
        }
        continue;
      }

      if (rival.state === "telegraph") {
        rival.stateTimer -= dt;
        if (rival.stateTimer <= 0) {
          rival.state = "attacking";
          rival.stateTimer = RIVAL_ATTACK_ACTIVE_SEC;
          rival.attackDelivered = false;
        }
        continue;
      }

      if (rival.state === "attacking") {
        if (!rival.attackDelivered) {
          rival.attackDelivered = true;
          if (dist <= RIVAL_ATTACK_RANGE_M) {
            damageToPlayer += RIVAL_ATTACK_DAMAGE;
            this.combo = 0;
            this.comboDecayTimer = 0;
            this.emit(
              {
                type: "rival_attack_landed",
                message: `${rival.name} landed a sparring counter!`,
                damageToPlayer: RIVAL_ATTACK_DAMAGE,
                rivalId: rival.id,
              },
              events
            );
          }
        }

        rival.stateTimer -= dt;
        if (rival.stateTimer <= 0) {
          rival.state = "circling";
          rival.stateTimer = 0;
          rival.attackCooldown = RIVAL_ATTACK_COOLDOWN_SEC + i * 0.25;
        }
      }
    }

    return damageToPlayer;
  }

  private stepPursuit(
    dt: number,
    playerX: number,
    playerZ: number,
    events: ArenaEvent[]
  ): number {
    this.pursuitTimerSec = Math.max(0, this.pursuitTimerSec - dt);
    if (this.pursuitTimerSec <= 0) {
      this.mode = "free";
      this.pursuitHeat = 0;
      this.pursuitCheckpointsCleared = 0;
      this.emit(
        {
          type: "pursuit_failed",
          message: `${PURSUIT_CIRCUIT_NAME} timer expired.`,
        },
        events
      );
      return 0;
    }

    const activeCp = PURSUIT_CHECKPOINTS[this.pursuitCheckpointsCleared];
    if (!activeCp) {
      this.mode = "free";
      this.pursuitHeat = 0;
      return 0;
    }

    const dist = Math.hypot(playerX - activeCp.x, playerZ - activeCp.z);
    if (dist > activeCp.radiusM) {
      return 0;
    }

    this.pursuitCheckpointsCleared += 1;
    const cpScore = 100 * Math.max(1, this.pursuitHeat);
    this.score += cpScore;

    if (this.pursuitCheckpointsCleared >= PURSUIT_CHECKPOINTS.length) {
      const timeBonus = Math.round(this.pursuitTimerSec * 5);
      const completionScore = 500 + timeBonus;
      this.score += completionScore;
      this.mode = "free";
      this.pursuitHeat = 0;
      this.emit(
        {
          type: "pursuit_completed",
          message: `Completed ${PURSUIT_CIRCUIT_NAME}! Earned ${PURSUIT_COMPLETION_CREDITS} Campus Credits.`,
          rewardCredits: PURSUIT_COMPLETION_CREDITS,
          score: cpScore + completionScore,
        },
        events
      );
      return PURSUIT_COMPLETION_CREDITS;
    }

    // Escalate abstract proving-ground heat cleanly within 1..3 as checkpoints are cleared
    this.pursuitHeat = this.pursuitCheckpointsCleared >= 4 ? 3 : this.pursuitCheckpointsCleared >= 2 ? 2 : 1;

    this.emit(
      {
        type: "pursuit_checkpoint_cleared",
        message: `Cleared ${activeCp.label} (${this.pursuitCheckpointsCleared}/${PURSUIT_CHECKPOINTS.length}) - Heat ${this.pursuitHeat}.`,
        score: cpScore,
        heat: this.pursuitHeat,
      },
      events
    );

    return 0;
  }

  public getSnapshot(): ArenaSnapshot {
    const activeCp =
      this.mode === "pursuit"
        ? PURSUIT_CHECKPOINTS[this.pursuitCheckpointsCleared] ?? null
        : null;

    return {
      inArena: this.inArena,
      zoneKind: this.inArena ? "fictional_action_arena" : "campus_peaceful",
      mode: this.mode,
      score: this.score,
      combo: this.combo,
      wave: this.wave,
      rivals: this.rivals.map((r) => ({
        id: r.id,
        name: r.name,
        role: r.role,
        x: r.x,
        z: r.z,
        yaw: r.yaw,
        health: r.health,
        maxHealth: r.maxHealth,
        knockedOut: r.knockedOut,
        attackCooldown: r.attackCooldown,
        state: r.state,
      })),
      pursuitHeat: this.pursuitHeat,
      pursuitTimerSec: this.pursuitTimerSec,
      pursuitCheckpointsCleared: this.pursuitCheckpointsCleared,
      pursuitTotalCheckpoints: PURSUIT_CHECKPOINTS.length,
      activeCheckpointPos: activeCp ? [activeCp.x, 0, activeCp.z] : null,
    };
  }
}
