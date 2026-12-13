export type PlayerOccupancy = "on_foot" | "driving";

export interface PlayerVitalsSnapshot {
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  exhausted: boolean;
  occupancy: PlayerOccupancy;
  activeVehicleId: string | null;
  knockedOut: boolean;
}

export type DamageRejectionReason =
  | "campus_peaceful_zone"
  | "already_knocked_out"
  | "invalid_amount";

export interface DamageResult {
  applied: boolean;
  reason?: DamageRejectionReason;
  damageApplied: number;
  remainingHealth: number;
  knockedOut: boolean;
}

export const SPRINT_STAMINA_DRAIN_PER_SEC = 22;
export const STAMINA_REGEN_IDLE_PER_SEC = 16;
export const STAMINA_REGEN_WALK_PER_SEC = 9;
export const STAMINA_REGEN_DRIVING_PER_SEC = 18;
export const STAMINA_EXHAUSTION_RECOVERY = 25;
export const CAMPUS_HEALTH_REGEN_PER_SEC = 3;

/**
 * Authoritative player vitals and occupancy simulation.
 * Pure TypeScript with zero rendering or DOM dependencies.
 */
export class PlayerVitals {
  private readonly maxHealth: number;
  private readonly maxStamina: number;
  private health: number;
  private stamina: number;
  private exhausted = false;
  private occupancy: PlayerOccupancy = "on_foot";
  private activeVehicleId: string | null = null;
  private knockedOut = false;

  constructor(maxHealth = 100, maxStamina = 100) {
    this.maxHealth = Number.isFinite(maxHealth) && maxHealth > 0 ? maxHealth : 100;
    this.maxStamina = Number.isFinite(maxStamina) && maxStamina > 0 ? maxStamina : 100;
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
  }

  /**
   * Atomically synchronizes player occupancy and active vehicle ID.
   * Entering "on_foot" always clears activeVehicleId to null.
   */
  public setOccupancy(occupancy: PlayerOccupancy, vehicleId: string | null = null): void {
    this.occupancy = occupancy;
    this.activeVehicleId = occupancy === "on_foot" ? null : vehicleId;
  }

  public getOccupancy(): PlayerOccupancy {
    return this.occupancy;
  }

  public getActiveVehicleId(): string | null {
    return this.activeVehicleId;
  }

  public getHealth(): number {
    return this.health;
  }

  public getStamina(): number {
    return this.stamina;
  }

  public isExhausted(): boolean {
    return this.exhausted;
  }

  public isKnockedOut(): boolean {
    return this.knockedOut;
  }

  public canSprint(): boolean {
    return (
      this.occupancy === "on_foot" &&
      !this.knockedOut &&
      !this.exhausted &&
      this.stamina > 0
    );
  }

  /**
   * Consumes stamina for instant actions such as dodge rolls or melee strikes.
   * Returns false without modifying stamina if insufficient or knocked out.
   */
  public consumeStamina(amount: number): boolean {
    if (
      this.knockedOut ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      this.stamina < amount
    ) {
      return false;
    }
    this.stamina = Math.max(0, this.stamina - amount);
    if (this.stamina <= 0) {
      this.stamina = 0;
      this.exhausted = true;
    }
    return true;
  }

  /**
   * Restores stamina (for example from campus cafeteria snacks/chai), clamping to maxStamina
   * and clearing exhaustion once above recovery threshold.
   */
  public restoreStamina(amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    const prev = this.stamina;
    this.stamina = Math.min(this.maxStamina, this.stamina + amount);
    if (this.exhausted && this.stamina >= 25) {
      this.exhausted = false;
    }
    return this.stamina - prev;
  }

  /**
   * Advances stamina drain/regeneration and peaceful campus health recovery.
   */
  public step(
    dt: number,
    isSprinting: boolean,
    isMoving: boolean,
    inActionArena = false
  ): PlayerVitalsSnapshot {
    if (!Number.isFinite(dt) || dt <= 0 || this.knockedOut) {
      return this.getSnapshot();
    }

    const activelySprinting =
      this.occupancy === "on_foot" &&
      isSprinting &&
      isMoving &&
      !this.exhausted &&
      this.stamina > 0;

    if (activelySprinting) {
      this.stamina = Math.max(0, this.stamina - SPRINT_STAMINA_DRAIN_PER_SEC * dt);
      if (this.stamina <= 0) {
        this.stamina = 0;
        this.exhausted = true;
      }
    } else {
      const regenRate =
        this.occupancy === "driving"
          ? STAMINA_REGEN_DRIVING_PER_SEC
          : isMoving
            ? STAMINA_REGEN_WALK_PER_SEC
            : STAMINA_REGEN_IDLE_PER_SEC;
      this.stamina = Math.min(this.maxStamina, this.stamina + regenRate * dt);
      if (
        this.exhausted &&
        (this.stamina > STAMINA_EXHAUSTION_RECOVERY || this.stamina >= this.maxStamina)
      ) {
        this.exhausted = false;
      }
    }

    // Gently recover health while resting peacefully outside the action arena.
    if (!inActionArena && !activelySprinting && this.health < this.maxHealth) {
      this.health = Math.min(this.maxHealth, this.health + CAMPUS_HEALTH_REGEN_PER_SEC * dt);
    }

    return this.getSnapshot();
  }

  /**
   * Applies non-lethal arena damage strictly inside the fictional action arena.
   * Rejects all damage while on the peaceful H-12 campus core.
   */
  public applyArenaDamage(amount: number, inActionArena: boolean): DamageResult {
    if (!inActionArena) {
      return {
        applied: false,
        reason: "campus_peaceful_zone",
        damageApplied: 0,
        remainingHealth: this.health,
        knockedOut: this.knockedOut,
      };
    }

    if (this.knockedOut) {
      return {
        applied: false,
        reason: "already_knocked_out",
        damageApplied: 0,
        remainingHealth: this.health,
        knockedOut: true,
      };
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        applied: false,
        reason: "invalid_amount",
        damageApplied: 0,
        remainingHealth: this.health,
        knockedOut: this.knockedOut,
      };
    }

    const prevHealth = this.health;
    this.health = Math.max(0, this.health - amount);
    if (this.health <= 0) {
      this.health = 0;
      this.knockedOut = true;
    }

    return {
      applied: true,
      damageApplied: prevHealth - this.health,
      remainingHealth: this.health,
      knockedOut: this.knockedOut,
    };
  }

  /**
   * Restores full health and stamina after arena knockout recovery.
   */
  public recoverFromKnockout(): void {
    this.health = this.maxHealth;
    this.stamina = this.maxStamina;
    this.exhausted = false;
    this.knockedOut = false;
  }

  public getSnapshot(): PlayerVitalsSnapshot {
    return {
      health: this.health,
      maxHealth: this.maxHealth,
      stamina: this.stamina,
      maxStamina: this.maxStamina,
      exhausted: this.exhausted,
      occupancy: this.occupancy,
      activeVehicleId: this.activeVehicleId,
      knockedOut: this.knockedOut,
    };
  }
}
