import { describe, expect, it } from "vitest";
import {
  CAMPUS_HEALTH_REGEN_PER_SEC,
  PlayerVitals,
  SPRINT_STAMINA_DRAIN_PER_SEC,
  STAMINA_EXHAUSTION_RECOVERY,
  STAMINA_REGEN_DRIVING_PER_SEC,
  STAMINA_REGEN_IDLE_PER_SEC,
  STAMINA_REGEN_WALK_PER_SEC,
} from "../packages/gameplay/src/vitals/PlayerVitals";
import {
  DEFAULT_NOTIFICATION_TTL_SEC,
  NotificationQueue,
} from "../packages/gameplay/src/notifications/NotificationQueue";
import {
  ACTION_ARENA_BOUNDS,
  ACTION_ARENA_CENTER,
  ACTION_ARENA_ENTRY,
  ACTION_ARENA_ENTRY_2D,
  ACTION_ARENA_SPARRING_CENTER,
  ACTION_ARENA_SPARRING_CENTER_3D,
  ACTION_ARENA_STUNT_RAMPS,
  ActionArenaManager,
  CAMPUS_RETURN_POINT,
  CAMPUS_SAFE_BOUNDS,
  getZoneKind,
  isBoundsDisjointFromCampus,
  isInActionArena,
  isInsideActionArena,
  isPositionInDisconnectedArcade,
  MELEE_STRIKE_COOLDOWN_SEC,
  MELEE_STRIKE_RANGE_M,
  PURSUIT_CHECKPOINTS,
  PURSUIT_COMPLETION_CREDITS,
  PURSUIT_DURATION_SEC,
  WAVE_CLEAR_BASE_CREDITS,
  type ArenaEvent,
} from "../packages/gameplay/src/arena/ActionArenaState";

describe("PlayerVitals", () => {
  it("initializes with full health/stamina and synchronizes occupancy atomically", () => {
    const vitals = new PlayerVitals();
    const initial = vitals.getSnapshot();
    expect(initial).toEqual({
      health: 100,
      maxHealth: 100,
      stamina: 100,
      maxStamina: 100,
      exhausted: false,
      occupancy: "on_foot",
      activeVehicleId: null,
      knockedOut: false,
    });
    expect(vitals.canSprint()).toBe(true);

    vitals.setOccupancy("driving", "h12-sedan");
    expect(vitals.getSnapshot().occupancy).toBe("driving");
    expect(vitals.getSnapshot().activeVehicleId).toBe("h12-sedan");
    expect(vitals.canSprint()).toBe(false);

    // Returning to on_foot must force activeVehicleId to null even if passed a stale ID
    vitals.setOccupancy("on_foot", "h12-sedan");
    expect(vitals.getSnapshot().occupancy).toBe("on_foot");
    expect(vitals.getSnapshot().activeVehicleId).toBeNull();
    expect(vitals.canSprint()).toBe(true);
  });

  it("drains stamina while sprinting, enters exhaustion at 0, and recovers above 25", () => {
    const vitals = new PlayerVitals();

    // Sprint on foot for 1 second -> drains 22 stamina
    vitals.step(1.0, true, true);
    expect(vitals.getStamina()).toBeCloseTo(100 - SPRINT_STAMINA_DRAIN_PER_SEC, 5);
    expect(vitals.isExhausted()).toBe(false);
    expect(vitals.canSprint()).toBe(true);

    // Continue sprinting until fully exhausted
    vitals.step(4.0, true, true);
    expect(vitals.getStamina()).toBe(0);
    expect(vitals.isExhausted()).toBe(true);
    expect(vitals.canSprint()).toBe(false);

    // While exhausted, holding sprint while walking regenerates at walking rate (9/s)
    vitals.step(2.0, true, true);
    expect(vitals.getStamina()).toBeCloseTo(2 * STAMINA_REGEN_WALK_PER_SEC, 5); // 18
    expect(vitals.isExhausted()).toBe(true);
    expect(vitals.canSprint()).toBe(false);

    // Reach exactly 25 -> still exhausted until strictly above 25
    vitals.step(7 / STAMINA_REGEN_WALK_PER_SEC, false, true);
    expect(vitals.getStamina()).toBeCloseTo(STAMINA_EXHAUSTION_RECOVERY, 5);
    expect(vitals.isExhausted()).toBe(true);

    // Step slightly further -> now above 25 and exhaustion clears
    vitals.step(0.1, false, true);
    expect(vitals.getStamina()).toBeGreaterThan(STAMINA_EXHAUSTION_RECOVERY);
    expect(vitals.isExhausted()).toBe(false);
    expect(vitals.canSprint()).toBe(true);
  });

  it("regenerates stamina at idle (16/s), walk (9/s), and driving (18/s) rates", () => {
    const vitals = new PlayerVitals();
    expect(vitals.consumeStamina(60)).toBe(true);
    expect(vitals.getStamina()).toBe(40);

    // Rejects consumption larger than remaining stamina without mutating
    expect(vitals.consumeStamina(50)).toBe(false);
    expect(vitals.getStamina()).toBe(40);

    // Idle regen (+16/s)
    vitals.step(1.0, false, false);
    expect(vitals.getStamina()).toBeCloseTo(40 + STAMINA_REGEN_IDLE_PER_SEC, 5);

    // Walk regen (+9/s)
    vitals.step(1.0, false, true);
    expect(vitals.getStamina()).toBeCloseTo(
      40 + STAMINA_REGEN_IDLE_PER_SEC + STAMINA_REGEN_WALK_PER_SEC,
      5
    );

    // Driving regen (+18/s) even if sprint input is held
    vitals.setOccupancy("driving", "h12-coupe");
    vitals.step(1.0, true, true);
    expect(vitals.getStamina()).toBeCloseTo(
      40 +
        STAMINA_REGEN_IDLE_PER_SEC +
        STAMINA_REGEN_WALK_PER_SEC +
        STAMINA_REGEN_DRIVING_PER_SEC,
      5
    );
  });

  it("strictly blocks damage on peaceful campus, applies arena damage, regens peacefully, and recovers from knockout", () => {
    const vitals = new PlayerVitals();

    // Campus peaceful zone strictly rejects damage
    const blocked = vitals.applyArenaDamage(35, false);
    expect(blocked.applied).toBe(false);
    expect(blocked.reason).toBe("campus_peaceful_zone");
    expect(vitals.getHealth()).toBe(100);
    expect(vitals.isKnockedOut()).toBe(false);

    // Inside fictional action arena, damage applies
    const hit1 = vitals.applyArenaDamage(40, true);
    expect(hit1.applied).toBe(true);
    expect(hit1.damageApplied).toBe(40);
    expect(hit1.remainingHealth).toBe(60);
    expect(hit1.knockedOut).toBe(false);

    // Inside arena, passive campus health regen does not trigger
    vitals.step(2.0, false, false, true);
    expect(vitals.getHealth()).toBe(60);

    // Resting peacefully on campus gently regenerates health at 3/s
    vitals.step(2.0, false, false, false);
    expect(vitals.getHealth()).toBeCloseTo(60 + 2 * CAMPUS_HEALTH_REGEN_PER_SEC, 5);

    // Knockout at 0 health inside arena
    const ko = vitals.applyArenaDamage(200, true);
    expect(ko.applied).toBe(true);
    expect(ko.remainingHealth).toBe(0);
    expect(ko.knockedOut).toBe(true);
    expect(vitals.isKnockedOut()).toBe(true);
    expect(vitals.canSprint()).toBe(false);
    expect(vitals.consumeStamina(10)).toBe(false);

    // Further damage while knocked out is rejected
    const whileKo = vitals.applyArenaDamage(10, true);
    expect(whileKo.applied).toBe(false);
    expect(whileKo.reason).toBe("already_knocked_out");

    // Recovery restores full health, full stamina, and clears knockout
    vitals.recoverFromKnockout();
    expect(vitals.getHealth()).toBe(100);
    expect(vitals.getStamina()).toBe(100);
    expect(vitals.isExhausted()).toBe(false);
    expect(vitals.isKnockedOut()).toBe(false);
  });
});

describe("NotificationQueue (BUG-01 regression & TTL)", () => {
  it("clears stale Vehicle Boarded toast immediately on exit and expires toasts by TTL", () => {
    const vitals = new PlayerVitals();
    const queue = new NotificationQueue();

    // Board vehicle -> sync occupancy + push vehicle toast
    vitals.setOccupancy("driving", "h12-sedan");
    queue.push("vehicle", "Vehicle Boarded", "Driving H-12 Campus Sedan.", "info");
    queue.push("mission", "Mission Active", "Head to Knowledge Commons.", "info");

    expect(queue.list().some((n) => n.category === "vehicle" && n.title === "Vehicle Boarded")).toBe(
      true
    );

    // BUG-01 fix: exiting vehicle synchronizes occupancy to on_foot and clears vehicle category
    vitals.setOccupancy("on_foot", null);
    const removed = queue.clearCategory("vehicle");
    expect(removed).toBe(1);
    expect(vitals.getOccupancy()).toBe("on_foot");
    expect(vitals.getActiveVehicleId()).toBeNull();
    expect(queue.list().some((n) => n.category === "vehicle")).toBe(false);
    // Unrelated mission toast stays intact until TTL expires
    expect(queue.list()).toHaveLength(1);
    expect(queue.list()[0]?.remainingSec).toBeCloseTo(DEFAULT_NOTIFICATION_TTL_SEC, 5);

    // Advance past default 4.2s TTL -> mission toast expires cleanly
    queue.tick(2.0);
    expect(queue.list()).toHaveLength(1);
    expect(queue.list()[0]?.remainingSec).toBeCloseTo(DEFAULT_NOTIFICATION_TTL_SEC - 2.0, 5);

    queue.tick(2.25);
    expect(queue.list()).toHaveLength(0);
  });

  it("deduplicates vehicle and combat categories and caps active notifications at 4", () => {
    const queue = new NotificationQueue();

    queue.push("vehicle", "Vehicle Boarded", "Entered H-12 Sedan.", "info", 5.0);
    queue.push("vehicle", "Vehicle Exited", "Now on foot.", "info", 3.0);
    const vehicleToasts = queue.list().filter((n) => n.category === "vehicle");
    expect(vehicleToasts).toHaveLength(1);
    expect(vehicleToasts[0]?.title).toBe("Vehicle Exited");

    queue.push("combat", "Wave 1 Started", "Apex Crew entered the ring.", "warning", 5.0);
    queue.push("combat", "Wave 1 Cleared", "Earned 150 Credits.", "success", 5.0);
    const combatToasts = queue.list().filter((n) => n.category === "combat");
    expect(combatToasts).toHaveLength(1);
    expect(combatToasts[0]?.title).toBe("Wave 1 Cleared");

    // Push additional discovery/system notifications to test 4-item cap
    queue.push("discovery", "Landmark 1", "Knowledge Commons", "info", 6.0);
    queue.push("discovery", "Landmark 2", "Civic Hall Plaza", "info", 6.0);
    queue.push("system", "Saved", "Autosave stored.", "success", 6.0);

    expect(queue.list()).toHaveLength(4);
    expect(queue.list()[0]?.title).toBe("Saved");

    queue.clear();
    expect(queue.list()).toHaveLength(0);
  });
});

describe("ActionArenaState & ActionArenaManager (M34-T01, M34-T04)", () => {
  it("enforces complete coordinate disjointness from [-520..520] campus bounds and strict scene isolation (M34-T01, M34-T04)", () => {
    // Relocated disconnected arcade bounds centered at [4950, 4950], > 4,400 m from campus
    expect(ACTION_ARENA_BOUNDS).toEqual({
      minX: 4860,
      maxX: 5040,
      minZ: 4860,
      maxZ: 5040,
    });
    expect(ACTION_ARENA_BOUNDS.minX).toBeGreaterThan(1000);
    expect(ACTION_ARENA_BOUNDS.minZ).toBeGreaterThan(1000);
    expect(isBoundsDisjointFromCampus(ACTION_ARENA_BOUNDS)).toBe(true);

    const minSeparationM = Math.hypot(
      ACTION_ARENA_BOUNDS.minX - CAMPUS_SAFE_BOUNDS.maxX,
      ACTION_ARENA_BOUNDS.minZ - CAMPUS_SAFE_BOUNDS.maxZ
    );
    expect(minSeparationM).toBeGreaterThan(4400);

    // Key relocated coordinates and campus return point
    expect(ACTION_ARENA_ENTRY).toEqual([4950, 0, 4888]);
    expect(ACTION_ARENA_ENTRY_2D).toEqual([4950, 4888]);
    expect(ACTION_ARENA_CENTER).toEqual([4950, 0, 4950]);
    expect(ACTION_ARENA_SPARRING_CENTER).toEqual([4950, 4945]);
    expect(ACTION_ARENA_SPARRING_CENTER_3D).toEqual([4950, 0, 4945]);
    expect(CAMPUS_RETURN_POINT).toEqual([224.43, 311.2]);

    // Every campus coordinate and legacy quarry coordinate inside [-520..520] is strictly peaceful
    const campusSamples: ReadonlyArray<readonly [number, number]> = [
      CAMPUS_RETURN_POINT,
      [0, 0],
      [-12, -162],
      [-24.9, 286.2],
      [178.7, 311.2],
      [251.4, -8.9],
      [-21.8, -189.0],
      [-520, -520],
      [520, 520],
      [-320, 412], // legacy quarry center must now be peaceful campus
      [-318, 358], // legacy quarry entry must now be peaceful campus
      [-390, 350],
      [-250, 470],
    ];
    for (const [cx, cz] of campusSamples) {
      expect(isInActionArena(cx, cz)).toBe(false);
      expect(isInsideActionArena(cx, cz)).toBe(false);
      expect(isPositionInDisconnectedArcade(cx, cz)).toBe(false);
      expect(getZoneKind(cx, cz)).toBe("campus_peaceful");
    }

    // Just outside disconnected arcade boundaries and non-finite inputs
    expect(isPositionInDisconnectedArcade(ACTION_ARENA_BOUNDS.minX - 0.1, 4950)).toBe(false);
    expect(isPositionInDisconnectedArcade(ACTION_ARENA_BOUNDS.maxX + 0.1, 4950)).toBe(false);
    expect(isPositionInDisconnectedArcade(4950, ACTION_ARENA_BOUNDS.minZ - 0.1)).toBe(false);
    expect(isPositionInDisconnectedArcade(4950, ACTION_ARENA_BOUNDS.maxZ + 0.1)).toBe(false);
    expect(isPositionInDisconnectedArcade(Number.NaN, 4950)).toBe(false);
    expect(isPositionInDisconnectedArcade(4950, Number.POSITIVE_INFINITY)).toBe(false);

    // Entry, center, sparring center, and exact bounds corners are inside disconnected arcade
    expect(isInActionArena(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2])).toBe(true);
    expect(isInsideActionArena(ACTION_ARENA_ENTRY_2D[0], ACTION_ARENA_ENTRY_2D[1])).toBe(true);
    expect(isPositionInDisconnectedArcade(ACTION_ARENA_ENTRY_2D[0], ACTION_ARENA_ENTRY_2D[1])).toBe(
      true
    );
    expect(getZoneKind(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2])).toBe(
      "fictional_action_arena"
    );
    expect(isPositionInDisconnectedArcade(ACTION_ARENA_CENTER[0], ACTION_ARENA_CENTER[2])).toBe(
      true
    );
    expect(
      isPositionInDisconnectedArcade(
        ACTION_ARENA_SPARRING_CENTER[0],
        ACTION_ARENA_SPARRING_CENTER[1]
      )
    ).toBe(true);
    expect(isPositionInDisconnectedArcade(ACTION_ARENA_BOUNDS.minX, ACTION_ARENA_BOUNDS.minZ)).toBe(
      true
    );
    expect(isPositionInDisconnectedArcade(ACTION_ARENA_BOUNDS.maxX, ACTION_ARENA_BOUNDS.maxZ)).toBe(
      true
    );

    // All relocated stunt ramps sit strictly inside [4875..5025, 4875..5025]
    expect(ACTION_ARENA_STUNT_RAMPS).toHaveLength(3);
    for (const ramp of ACTION_ARENA_STUNT_RAMPS) {
      expect(ramp.x).toBeGreaterThanOrEqual(4875);
      expect(ramp.x).toBeLessThanOrEqual(5025);
      expect(ramp.z).toBeGreaterThanOrEqual(4875);
      expect(ramp.z).toBeLessThanOrEqual(5025);
      expect(isPositionInDisconnectedArcade(ramp.x, ramp.z)).toBe(true);
    }

    // Campus core strictly blocks sparring, strikes, and pursuit (M34-T04)
    const arena = new ActionArenaManager();
    arena.tick(0.016, [CAMPUS_RETURN_POINT[0], 0, CAMPUS_RETURN_POINT[1]], false);
    expect(arena.startSparring()).toEqual({ ok: false, reason: "campus_peaceful_zone" });
    expect(arena.startSparring(-320, 412)).toEqual({ ok: false, reason: "campus_peaceful_zone" });
    expect(arena.startPursuit()).toEqual({ ok: false, reason: "campus_peaceful_zone" });
    const strike = arena.playerMeleeStrike(CAMPUS_RETURN_POINT[0], CAMPUS_RETURN_POINT[1]);
    expect(strike.ok).toBe(false);
    expect(strike.hit).toBe(false);
    expect(strike.reason).toBe("campus_peaceful_zone");
    expect(arena.getSnapshot().mode).toBe("free");
    expect(arena.getSnapshot().zoneKind).toBe("campus_peaceful");
    expect(arena.getSnapshot().rivals).toHaveLength(0);
  });

  it("runs a complete non-lethal sparring wave inside the disconnected arcade and resets combat cleanly on exit", () => {
    const arena = new ActionArenaManager();
    const vitals = new PlayerVitals();
    const events: ArenaEvent[] = [];
    arena.subscribe((ev) => events.push(ev));

    // Enter disconnected arcade sparring center and start Wave 1
    const enterTick = arena.tick(0.016, ACTION_ARENA_SPARRING_CENTER_3D, false);
    expect(enterTick.snapshot.inArena).toBe(true);
    expect(enterTick.snapshot.zoneKind).toBe("fictional_action_arena");
    expect(enterTick.events.some((e) => e.type === "entered_arena")).toBe(true);

    const started = arena.startSparring();
    expect(started.ok).toBe(true);

    const wave1 = arena.getSnapshot();
    expect(wave1.mode).toBe("sparring");
    expect(wave1.wave).toBe(1);
    expect(wave1.rivals).toHaveLength(3);
    expect(wave1.rivals.map((r) => r.name)).toEqual([
      "Vex (Apex Crew)",
      "Kael (Quarry Striker)",
      "Nadia-V (Ring Sparrer)",
    ]);
    for (const rival of wave1.rivals) {
      expect(isPositionInDisconnectedArcade(rival.x, rival.z)).toBe(true);
    }

    // Strike from center before rivals close distance (> 2.6 m) misses cleanly
    const whiff = arena.playerMeleeStrike(
      ACTION_ARENA_SPARRING_CENTER[0],
      ACTION_ARENA_SPARRING_CENTER[1]
    );
    expect(whiff.ok).toBe(true);
    expect(whiff.hit).toBe(false);
    expect(whiff.reason).toBe("no_target_in_range");

    // Let rivals advance, telegraph, and deliver a sparring attack
    let sawTelegraph = false;
    let totalDamageReceived = 0;
    for (let i = 0; i < 60; i += 1) {
      const res = arena.tick(0.05, ACTION_ARENA_SPARRING_CENTER_3D, false);
      if (res.snapshot.rivals.some((r) => r.state === "telegraph")) {
        sawTelegraph = true;
      }
      if (res.damageToPlayer > 0) {
        totalDamageReceived += res.damageToPlayer;
        const dmgRes = vitals.applyArenaDamage(res.damageToPlayer, res.snapshot.inArena);
        expect(dmgRes.applied).toBe(true);
      }
    }
    expect(sawTelegraph).toBe(true);
    expect(totalDamageReceived).toBeGreaterThan(0);
    expect(vitals.getHealth()).toBeLessThan(100);

    // Move within 2.6 m of each standing rival and defeat Wave 1
    let waveClearedCredits = 0;
    let guard = 0;
    while (arena.getSnapshot().mode === "sparring" && guard < 30) {
      guard += 1;
      const target = arena.getSnapshot().rivals.find((r) => !r.knockedOut);
      expect(target).toBeDefined();
      if (!target) break;

      // Position player 1.5 m from target (strictly within MELEE_STRIKE_RANGE_M = 2.6 m)
      const px = target.x;
      const pz = Math.min(ACTION_ARENA_BOUNDS.maxZ - 6, target.z + 1.5);
      expect(Math.hypot(target.x - px, target.z - pz)).toBeLessThanOrEqual(MELEE_STRIKE_RANGE_M);

      // Wait out strike cooldown deterministically
      arena.tick(MELEE_STRIKE_COOLDOWN_SEC + 0.02, [px, 0, pz], false);
      const hit = arena.playerMeleeStrike(px, pz);
      expect(hit.ok).toBe(true);
      expect(hit.hit).toBe(true);
      expect(hit.damageDealt).toBeGreaterThan(0);
      if (hit.waveCleared) {
        waveClearedCredits = hit.rewardCredits;
      }
    }

    const postWave = arena.getSnapshot();
    expect(postWave.mode).toBe("free");
    expect(postWave.wave).toBe(1);
    expect(postWave.score).toBeGreaterThan(0);
    expect(postWave.rivals.every((r) => r.knockedOut && r.state === "down")).toBe(true);
    expect(waveClearedCredits).toBe(WAVE_CLEAR_BASE_CREDITS);
    expect(events.some((e) => e.type === "wave_cleared")).toBe(true);

    // Leaving arcade bounds via tick mid-wave immediately clears combat state & rivals (M34-T04)
    expect(
      arena.startSparring(ACTION_ARENA_SPARRING_CENTER[0], ACTION_ARENA_SPARRING_CENTER[1]).ok
    ).toBe(true);
    expect(arena.getSnapshot().wave).toBe(2);
    expect(arena.getSnapshot().rivals).toHaveLength(3);
    const exitRes = arena.tick(
      0.016,
      [CAMPUS_RETURN_POINT[0], 0, CAMPUS_RETURN_POINT[1]],
      false
    );
    expect(exitRes.snapshot.inArena).toBe(false);
    expect(exitRes.snapshot.zoneKind).toBe("campus_peaceful");
    expect(exitRes.snapshot.mode).toBe("free");
    expect(exitRes.snapshot.rivals).toHaveLength(0);
    expect(exitRes.snapshot.combo).toBe(0);
    expect(exitRes.damageToPlayer).toBe(0);
    expect(exitRes.events.some((e) => e.type === "exited_arena")).toBe(true);

    // Calling exitArcadeToCampus() mid-sparring immediately terminates combat and returns CAMPUS_RETURN_POINT (M34-T04)
    expect(arena.startSparring(ACTION_ARENA_CENTER[0], ACTION_ARENA_CENTER[2]).ok).toBe(true);
    expect(arena.getSnapshot().mode).toBe("sparring");
    const explicitExit = arena.exitArcadeToCampus();
    expect(explicitExit.returnPoint).toEqual(CAMPUS_RETURN_POINT);
    expect(explicitExit.zoneKind).toBe("campus_peaceful");
    expect(explicitExit.wasInArena).toBe(true);
    expect(explicitExit.cancelledMode).toBe("sparring");
    expect(explicitExit.snapshot.inArena).toBe(false);
    expect(explicitExit.snapshot.zoneKind).toBe("campus_peaceful");
    expect(explicitExit.snapshot.mode).toBe("free");
    expect(explicitExit.snapshot.rivals).toHaveLength(0);
    expect(explicitExit.events.some((e) => e.type === "exited_arena")).toBe(true);

    // Subsequent combat attempts after exitArcadeToCampus() remain blocked on campus
    expect(arena.playerMeleeStrike().reason).toBe("campus_peaceful_zone");
    expect(arena.startSparring().reason).toBe("campus_peaceful_zone");
  });

  it("runs the relocated 5-checkpoint Stunt & Pursuit circuit inside [4875..5025] with heat 1..3 and exit cleanup", () => {
    expect(PURSUIT_CHECKPOINTS).toHaveLength(5);
    for (const cp of PURSUIT_CHECKPOINTS) {
      expect(cp.x).toBeGreaterThanOrEqual(4875);
      expect(cp.x).toBeLessThanOrEqual(5025);
      expect(cp.z).toBeGreaterThanOrEqual(4875);
      expect(cp.z).toBeLessThanOrEqual(5025);
      expect(isPositionInDisconnectedArcade(cp.x, cp.z)).toBe(true);
    }

    const arena = new ActionArenaManager();
    expect(arena.startPursuit(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2])).toEqual({ ok: true });

    const startSnap = arena.getSnapshot();
    expect(startSnap.mode).toBe("pursuit");
    expect(startSnap.pursuitHeat).toBe(1);
    expect(startSnap.pursuitTimerSec).toBe(PURSUIT_DURATION_SEC);
    expect(startSnap.pursuitCheckpointsCleared).toBe(0);
    expect(startSnap.pursuitTotalCheckpoints).toBe(5);
    expect(startSnap.activeCheckpointPos).toEqual([
      PURSUIT_CHECKPOINTS[0]?.x,
      0,
      PURSUIT_CHECKPOINTS[0]?.z,
    ]);

    const observedHeats: number[] = [startSnap.pursuitHeat];
    let completionReward = 0;

    for (const cp of PURSUIT_CHECKPOINTS) {
      const tickRes = arena.tick(1.5, [cp.x, 0, cp.z], true);
      if (tickRes.snapshot.mode === "pursuit") {
        observedHeats.push(tickRes.snapshot.pursuitHeat);
      }
      if (tickRes.rewardCredits > 0) {
        completionReward += tickRes.rewardCredits;
      }
    }

    // Heat progressed cleanly within 1..3 during the run
    expect(observedHeats).toContain(1);
    expect(observedHeats).toContain(2);
    expect(observedHeats).toContain(3);
    expect(Math.max(...observedHeats)).toBeLessThanOrEqual(3);

    const endSnap = arena.getSnapshot();
    expect(endSnap.mode).toBe("free");
    expect(endSnap.pursuitCheckpointsCleared).toBe(5);
    expect(endSnap.pursuitTotalCheckpoints).toBe(5);
    expect(endSnap.activeCheckpointPos).toBeNull();
    expect(endSnap.pursuitHeat).toBe(0);
    expect(endSnap.pursuitTimerSec).toBeLessThan(PURSUIT_DURATION_SEC);
    expect(endSnap.score).toBeGreaterThan(0);
    expect(completionReward).toBe(PURSUIT_COMPLETION_CREDITS);

    // Leaving the arena perimeter cancels an active pursuit cleanly
    expect(arena.startPursuit(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2]).ok).toBe(true);
    const leaveRes = arena.tick(0.5, [0, 0, 0], true);
    expect(leaveRes.snapshot.mode).toBe("free");
    expect(leaveRes.snapshot.inArena).toBe(false);
    expect(leaveRes.snapshot.zoneKind).toBe("campus_peaceful");
    expect(leaveRes.snapshot.pursuitHeat).toBe(0);
    expect(leaveRes.snapshot.pursuitTimerSec).toBe(0);
    expect(leaveRes.events.some((e) => e.type === "pursuit_failed")).toBe(true);
    expect(leaveRes.events.some((e) => e.type === "exited_arena")).toBe(true);

    // exitArcadeToCampus() mid-pursuit also cancels pursuit and restores campus status cleanly
    expect(arena.startPursuit(ACTION_ARENA_ENTRY[0], ACTION_ARENA_ENTRY[2]).ok).toBe(true);
    const exitPursuit = arena.exitArcadeToCampus();
    expect(exitPursuit.returnPoint).toEqual(CAMPUS_RETURN_POINT);
    expect(exitPursuit.cancelledMode).toBe("pursuit");
    expect(exitPursuit.snapshot.mode).toBe("free");
    expect(exitPursuit.snapshot.pursuitHeat).toBe(0);
    expect(exitPursuit.snapshot.inArena).toBe(false);
    expect(exitPursuit.events.some((e) => e.type === "pursuit_failed")).toBe(true);
    expect(exitPursuit.events.some((e) => e.type === "exited_arena")).toBe(true);
  });
});
