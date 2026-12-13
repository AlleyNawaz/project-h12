import { describe, expect, it } from "vitest";
import {
  ALL_NAMED_CAMPUS_NPCS,
  CampusStaffRoleSchema,
  FACULTY_AND_STAFF_NPCS,
  LEGACY_MISSION_ID_ALIASES,
  MISSION_CATALOG,
  MissionDefSchema,
  STORY_NPCS,
  StoryNpcSchema,
  getNamedCampusNpcById,
  type MissionDef,
} from "@h12/content";
import {
  ACTION_ARENA_BOUNDS,
  MissionManager,
  PlayerProgression,
  auditMissionGraph,
  type MissionEvent,
} from "@h12/gameplay";

function completeM01(missions: MissionManager): void {
  expect(missions.startMission("m01_first_ride")).toBe(true);
  expect(missions.getTimerRemaining()).toBeNull();
  expect(missions.notifyNpcInteraction("npc_bilal")).toBe(true);
  // Sedan must not satisfy motorcycle requirement
  missions.tick(0.016, [226, 0, 302], "h12-sedan");
  expect(missions.getActiveObjective()?.id).toBe("m01_mount_motorcycle");
  // Mount commuter motorcycle
  missions.tick(0.016, [225, 0, 303.5], "h12-commuter-bike");
  expect(missions.getActiveObjective()?.id).toBe("m01_practice_straight");
  // Straight brake check on motorcycle
  missions.tick(0.016, [222, 0, 254], "h12-commuter-bike");
  expect(missions.getActiveObjective()?.id).toBe("m01_turn_sweep_gate");
  // Clear turn sweep gate
  missions.tick(0.016, [204, 0, 285], "h12-commuter-bike", {
    prevPlayerPos: [204, 0, 260],
  });
  expect(missions.getActiveObjective()?.id).toBe("m01_return_dismount");
  // Arriving mounted does not satisfy dismount requirement
  missions.tick(0.016, [223.5, 0, 298.5], "h12-commuter-bike");
  expect(missions.getActiveObjective()?.id).toBe("m01_return_dismount");
  // Dismount safely at Bilal's bay
  missions.tick(0.016, [223.5, 0, 298.5], null);
}

function completeM02(missions: MissionManager, timed = false): void {
  expect(missions.startMission("m02_showcase_borrowed_time", { startTimedOption: timed })).toBe(true);
  expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
  expect(missions.notifyNpcInteraction("npc_sana")).toBe(true);
  if (timed) {
    expect(missions.getTimerRemaining()).toBeGreaterThan(0);
  } else {
    expect(missions.getTimerRemaining()).toBeNull();
  }
  missions.tick(0.5, [212, 0, 310], "h12-sedan");
  expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
}

function completeM03(missions: MissionManager): void {
  expect(missions.startMission("m03_place_worth_drawing")).toBe(true);
  expect(missions.notifyNpcInteraction("npc_amina")).toBe(true);
  // Photo 1: NUST Central Library facade (facing west toward [178.7, 4.0, 311.2])
  expect(missions.notifyPhotoCaptured([204, 0, 311], [-1, 0.1, 0], false)).toBe(true);
  // Photo 2: NUST Main Office colonnade (facing east toward [239.3, 5.0, 251.8])
  expect(missions.notifyPhotoCaptured([218, 0, 252], [1, 0.15, 0], false)).toBe(true);
  // Photo 3: SADA courtyard (facing northwest toward [-153.5, 4.5, -133.6])
  expect(missions.notifyPhotoCaptured([-128, 0, -124], [-0.9, 0.15, -0.35], false)).toBe(true);
  // Choose exhibition venue with Amina
  expect(missions.getActiveObjective()?.id).toBe("m03_choose_venue");
  missions.recordDialogueChoice(
    "npc_amina",
    "amina_venue_knowledge_commons",
    10,
    "amina_venue_knowledge_commons"
  );
}

function completeM04(missions: MissionManager, interruptBreak = false): void {
  expect(missions.startMission("m04_five_minutes_match")).toBe(true);
  expect(missions.notifyNpcInteraction("npc_hira")).toBe(true);
  expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
  expect(missions.getActiveObjective()?.id).toBe("m04_cafeteria_break_choice");
  if (interruptBreak) {
    missions.recordDialogueChoice(
      "npc_naveed",
      "naveed_interrupt_break",
      -4,
      "m04_interrupted_cafeteria_break"
    );
  } else {
    missions.recordDialogueChoice(
      "npc_naveed",
      "naveed_respect_break",
      10,
      "m04_respected_cafeteria_break"
    );
  }
  expect(missions.getActiveObjective()?.id).toBe("m04_return_hira_drill");
  expect(missions.notifyNpcInteraction("npc_hira")).toBe(true);
}

function completeM05(missions: MissionManager, declineSparring: boolean): void {
  expect(missions.startMission("m05_south_ring_invitation")).toBe(true);
  missions.tick(0.016, [4950, 0, 4888], "h12-hatch", { inActionArena: true });
  expect(missions.notifyNpcInteraction("npc_faraz")).toBe(true);
  // Three closed-course driving gates in order
  missions.tick(0.016, [5002, 0, 4932], "h12-hatch", { inActionArena: true });
  missions.tick(0.016, [4995, 0, 4992], "h12-hatch", { inActionArena: true });
  missions.tick(0.016, [4902, 0, 4922], "h12-hatch", { inActionArena: true });
  expect(missions.getActiveObjective()?.id).toBe("m05_optional_sparring");

  if (declineSparring) {
    missions.recordDialogueChoice(
      "npc_faraz",
      "faraz_decline_sparring",
      4,
      "declined_south_ring_sparring",
      "decline_sparring"
    );
  } else {
    // Sparring must be blocked outside the isolated action arena
    expect(missions.notifyArenaEvent("sparring_wave_cleared", { inActionArena: false })).toBe(false);
    expect(missions.notifyArenaEvent("sparring_wave_cleared", { inActionArena: true })).toBe(true);
  }
}

describe("Fictional Pakistani adult cast roster (H12-F12 / NP-10..NP-12)", () => {
  it("defines all 8 unique adult characters with zero duplicate Tariqs or Bilals", () => {
    expect(STORY_NPCS.length).toBe(8);

    const ids = STORY_NPCS.map((n) => n.id);
    const names = STORY_NPCS.map((n) => n.name);
    const firstNames = STORY_NPCS.map((n) => n.name.split(" ")[0]);

    expect(new Set(ids).size).toBe(8);
    expect(new Set(names).size).toBe(8);
    expect(new Set(firstNames).size).toBe(8);
    expect(firstNames.filter((f) => f === "Tariq").length).toBe(1);
    expect(firstNames.filter((f) => f === "Bilal").length).toBe(1);

    expect(ids).toEqual([
      "npc_tariq",
      "npc_bilal",
      "npc_amina",
      "npc_hira",
      "npc_sana",
      "npc_faraz",
      "npc_zoya",
      "npc_naveed",
    ]);

    for (const npc of STORY_NPCS) {
      expect(npc.age).toBeGreaterThanOrEqual(18);
      expect(npc.hometown.length).toBeGreaterThan(0);
      expect(npc.wardrobeBrief.length).toBeGreaterThan(10);
      expect(npc.personalityNotes.length).toBeGreaterThan(10);
      expect(npc.dialogueNodes?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(npc.relationshipGreetings).toBeDefined();

      // Verify every branching nextNodeId resolves within the NPC's own dialogue graph
      const nodeIds = new Set((npc.dialogueNodes ?? []).map((node) => node.id));
      for (const node of npc.dialogueNodes ?? []) {
        for (const choice of node.choices ?? []) {
          if (choice.nextNodeId) {
            expect(nodeIds.has(choice.nextNodeId)).toBe(true);
          }
        }
      }
    }

    // Schema must enforce adults-only minimum age of 18
    expect(() =>
      StoryNpcSchema.parse({
        ...STORY_NPCS[0],
        age: 17,
      })
    ).toThrow();
  });

  it("tags all Roman Urdu code-switching lines honestly as draft_pending_reviewer (NP-11)", () => {
    for (const npc of STORY_NPCS) {
      expect(npc.languageReviewStatus).not.toBe("reviewed");
      const hasUrduDraft = (npc.dialogueNodes ?? []).some(
        (node) => typeof node.urduDraftText === "string" && node.urduDraftText.length > 0
      );
      if (hasUrduDraft) {
        expect(npc.languageReviewStatus).toBe("draft_pending_reviewer");
      }
    }
    const taggedDraftCount = STORY_NPCS.filter(
      (npc) => npc.languageReviewStatus === "draft_pending_reviewer"
    ).length;
    expect(taggedDraftCount).toBe(8);
  });

  it("contains zero em dashes and uses verified public NUST landmark names across all cast and mission copy", () => {
    const stringsToAudit: string[] = [];

    for (const npc of ALL_NAMED_CAMPUS_NPCS) {
      stringsToAudit.push(npc.name, npc.role, npc.greeting, ...npc.dialogueLines);
      if (npc.directionsHint) stringsToAudit.push(npc.directionsHint);
      if (npc.relationshipGreetings) {
        stringsToAudit.push(
          npc.relationshipGreetings.warm,
          npc.relationshipGreetings.neutral,
          npc.relationshipGreetings.cool
        );
      }
      for (const node of npc.dialogueNodes ?? []) {
        stringsToAudit.push(node.text);
        if (node.urduDraftText) stringsToAudit.push(node.urduDraftText);
        for (const choice of node.choices ?? []) {
          stringsToAudit.push(choice.label, choice.replyText);
        }
      }
    }

    for (const mission of MISSION_CATALOG) {
      stringsToAudit.push(mission.title, mission.summary);
      for (const obj of mission.objectives) {
        stringsToAudit.push(obj.title, obj.hint);
      }
    }

    const legacySubstitutions = [
      "Knowledge Commons",
      "Civic Hall",
      "Concordia Commons East",
      "Concordia Pavilion West",
      "Concordia West Pavilion",
      "Computing & Circuits Hall",
      "Computing Hall",
      "Margalla Grand Auditorium",
      "Design & Architecture Atelier",
      "Design Atelier",
      "Humanities & Policy Hall",
      "Campus Athletics Pavilion",
      "Athletics Sports Lawn",
    ];

    for (const text of stringsToAudit) {
      expect(text).not.toContain("\u2014");
      for (const legacy of legacySubstitutions) {
        expect(text, `Legacy fictional landmark "${legacy}" found in "${text}"`).not.toContain(
          legacy
        );
      }
    }

    const combinedCopy = stringsToAudit.join("\n");
    for (const verifiedName of [
      "NUST Central Library",
      "NUST Main Office",
      "Jinnah Auditorium",
      "Concordia 1",
      "Concordia 2",
      "SEECS",
      "SADA",
      "S3H",
      "Sports Complex",
      "NUST Medical Centre",
    ]) {
      expect(combinedCopy).toContain(verifiedName);
    }
  });

  it("defines 6 fictional adult faculty and campus staff NPCs across distinct roles (M23-T01..T04)", () => {
    expect(FACULTY_AND_STAFF_NPCS).toHaveLength(6);
    expect(ALL_NAMED_CAMPUS_NPCS).toHaveLength(14);

    const ids = FACULTY_AND_STAFF_NPCS.map((npc) => npc.id);
    expect(ids).toEqual([
      "staff_dr_kamran",
      "staff_prof_mehreen",
      "staff_nurse_ayesha",
      "staff_coach_salman",
      "staff_ustad_rashid",
      "staff_rashida_bibi",
    ]);

    const roles = FACULTY_AND_STAFF_NPCS.map((npc) => npc.staffRole);
    expect(new Set(roles)).toEqual(
      new Set(["lecturer", "professor", "nurse", "coach", "shuttle_driver", "cafeteria_staff"])
    );

    const allIds = new Set(ALL_NAMED_CAMPUS_NPCS.map((n) => n.id));
    const allNames = new Set(ALL_NAMED_CAMPUS_NPCS.map((n) => n.name));
    expect(allIds.size).toBe(14);
    expect(allNames.size).toBe(14);

    for (const staff of FACULTY_AND_STAFF_NPCS) {
      expect(CampusStaffRoleSchema.safeParse(staff.staffRole).success).toBe(true);
      expect(staff.age).toBeGreaterThanOrEqual(24);
      expect(staff.district).toBe("h12_campus_core");
      expect(staff.languageReviewStatus).toBe("draft_pending_reviewer");
      expect(getNamedCampusNpcById(staff.id)?.name).toBe(staff.name);
      expect(staff.dialogueNodes?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(staff.relationshipGreetings).toBeDefined();

      const nodeIds = new Set((staff.dialogueNodes ?? []).map((node) => node.id));
      for (const node of staff.dialogueNodes ?? []) {
        for (const choice of node.choices ?? []) {
          if (choice.nextNodeId) {
            expect(nodeIds.has(choice.nextNodeId)).toBe(true);
          }
        }
      }
    }
  });

  it("cross-links every mission giver and NPC missionId cleanly and keeps M05 inside South Ring Arena", () => {
    expect(MISSION_CATALOG.length).toBe(6);

    const npcIds = new Set(STORY_NPCS.map((n) => n.id));
    const missionIds = new Set(MISSION_CATALOG.map((m) => m.id));

    for (const mission of MISSION_CATALOG) {
      expect(npcIds.has(mission.giverNpcId)).toBe(true);
    }
    for (const npc of STORY_NPCS) {
      if (npc.missionId) {
        expect(missionIds.has(npc.missionId)).toBe(true);
      }
    }

    // Action District Isolation: every M05 objective target must lie strictly inside South Ring Quarry Arena
    const m05 = MISSION_CATALOG.find((m) => m.id === "m05_south_ring_invitation")!;
    expect(m05.locationPolicy).toBe("action_arena");
    for (const obj of m05.objectives) {
      const [x, , z] = obj.targetPosition;
      expect(x).toBeGreaterThanOrEqual(ACTION_ARENA_BOUNDS.minX);
      expect(x).toBeLessThanOrEqual(ACTION_ARENA_BOUNDS.maxX);
      expect(z).toBeGreaterThanOrEqual(ACTION_ARENA_BOUNDS.minZ);
      expect(z).toBeLessThanOrEqual(ACTION_ARENA_BOUNDS.maxZ);
    }
  });
});

describe("Six original mission briefs end-to-end & M06 prerequisite gating (H12-F19)", () => {
  it("completes M01 through M06 end-to-end and enforces M06 prerequisite gating (M02 + any 2 others)", () => {
    const missions = new MissionManager();
    const progression = new PlayerProgression();
    const completedEvents: MissionEvent[] = [];

    missions.subscribe((ev) => {
      if (ev.type === "mission_completed") {
        completedEvents.push(ev);
        if (ev.rewardCredits) progression.awardCredits(ev.rewardCredits);
        if (ev.rewardUnlockId) progression.unlockOutfit(ev.rewardUnlockId);
      }
    });

    // Initial availability: M01..M04 open, M05 locked behind M01, M06 locked
    expect(missions.getStatus("m01_first_ride")).toBe("available");
    expect(missions.getStatus("m02_showcase_borrowed_time")).toBe("available");
    expect(missions.getStatus("m03_place_worth_drawing")).toBe("available");
    expect(missions.getStatus("m04_five_minutes_match")).toBe("available");
    expect(missions.getStatus("m05_south_ring_invitation")).toBe("locked");
    expect(missions.getStatus("m06_evening_showcase")).toBe("locked");

    // Complete M02 alone -> M06 still locked (needs 2 of M01/M03/M04/M05)
    completeM02(missions, false);
    expect(missions.getStatus("m02_showcase_borrowed_time")).toBe("completed");
    expect(missions.getDetailedStatus("m02_showcase_borrowed_time")).toBe("rewarded");
    expect(missions.hasWorldFlag("tariq_showcase_repaired")).toBe(true);
    expect(missions.getStatus("m06_evening_showcase")).toBe("locked");

    // Complete M01 -> unlocks M05, M06 still locked (only 1 of the 4 optional prereqs)
    completeM01(missions);
    expect(missions.isCompleted("m01_first_ride")).toBe(true);
    expect(missions.hasWorldFlag("bilal_practiced_rider")).toBe(true);
    expect(missions.getStatus("m05_south_ring_invitation")).toBe("available");
    expect(missions.getStatus("m06_evening_showcase")).toBe("locked");

    // Complete M03 -> now M02 + 2 others (M01, M03) complete -> M06 unlocks!
    completeM03(missions);
    expect(missions.isCompleted("m03_place_worth_drawing")).toBe(true);
    expect(missions.hasWorldFlag("amina_exhibition_placed")).toBe(true);
    expect(missions.getStatus("m06_evening_showcase")).toBe("available");

    // Complete M04 and M05 as well
    completeM04(missions, false);
    expect(missions.isCompleted("m04_five_minutes_match")).toBe(true);
    expect(missions.hasWorldFlag("hira_match_played")).toBe(true);
    expect(missions.hasWorldFlag("m04_respected_cafeteria_break")).toBe(true);
    expect(missions.getRelationshipTier("npc_naveed")).toBe("warm");

    completeM05(missions, false);
    expect(missions.isCompleted("m05_south_ring_invitation")).toBe(true);
    expect(missions.hasWorldFlag("faraz_south_ring_invited")).toBe(true);
    expect(missions.hasWorldFlag("faraz_south_ring_sparring_completed")).toBe(true);

    // Complete M06 with presenter choice (share credit with Tariq)
    expect(missions.startMission("m06_evening_showcase")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_zoya")).toBe(true);
    missions.tick(0.016, [216, 0, 312], null);
    missions.tick(0.016, [222, 0, 260], null);
    expect(missions.getActiveObjective()?.id).toBe("m06_presentation_choice");
    missions.recordDialogueChoice(
      "npc_zoya",
      "zoya_share_credit_tariq",
      12,
      "showcase_credit_shared_tariq",
      "share_credit_tariq"
    );

    expect(missions.isCompleted("m06_evening_showcase")).toBe(true);
    expect(missions.hasWorldFlag("showcase_credit_shared_tariq")).toBe(true);
    expect(missions.hasWorldFlag("evening_showcase_complete")).toBe(true);
    expect(completedEvents.length).toBe(6);
    expect(progression.getCredits()).toBe(120 + 180 + 320 + 280 + 260 + 400 + 500);
  });

  it("supports skipping the M06 presentation straight into aftermath free-roam", () => {
    const missions = new MissionManager();
    completeM01(missions);
    completeM02(missions, false);
    completeM04(missions, true);

    expect(missions.getStatus("m06_evening_showcase")).toBe("available");
    expect(missions.startMission("m06_evening_showcase")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_zoya")).toBe(true);
    missions.tick(0.016, [216, 0, 312], null);
    missions.tick(0.016, [222, 0, 260], null);
    expect(missions.getActiveObjective()?.id).toBe("m06_presentation_choice");

    expect(missions.skipActivePresentation()).toBe(true);
    expect(missions.isCompleted("m06_evening_showcase")).toBe(true);
    expect(missions.hasWorldFlag("showcase_presentation_skipped")).toBe(true);
    expect(missions.hasWorldFlag("evening_showcase_complete")).toBe(true);
    expect(missions.getActiveMission()).toBeNull();
  });
});

describe("MissionManager mechanics: swept checkpoints, photos, rewards, checkpoints & migration (H12-F18)", () => {
  it("detects high-speed swept checkpoint crossings without tunneling (MI-04)", () => {
    const sweptCatalog: MissionDef[] = MissionDefSchema.array().parse([
      {
        id: "test_swept_course",
        version: 2,
        chapter: 1,
        category: "side",
        title: "Swept Gate Test",
        summary: "Verify fast motorcycle crossing never tunnels past thin gates.",
        giverNpcId: "npc_bilal",
        prerequisites: [],
        objectives: [
          {
            id: "gate_circle",
            title: "Thin Circle Gate",
            hint: "Pass through the center circle gate.",
            type: "checkpoint_sequence",
            targetPosition: [0, 0, 0],
            radiusM: 4,
            requiredVehicleClass: "motorcycle",
          },
          {
            id: "gate_segment",
            title: "Directional Segment Gate",
            hint: "Cross the directional finish banner.",
            type: "checkpoint_sequence",
            targetPosition: [0, 0, 100],
            radiusM: 2,
            checkpointSegment: [-8, 100, 8, 100],
            requiredVehicleClass: "motorcycle",
          },
        ],
        rewardCredits: 100,
        repeatable: false,
      },
    ]);

    const missions = new MissionManager(sweptCatalog);
    expect(missions.startMission("test_swept_course")).toBe(true);

    // Wide pass (x = 15) must NOT false-trigger the radiusM = 4 circle gate
    missions.tick(0.05, [15, 0, 20], "h12-commuter-bike", {
      prevPlayerPos: [15, 0, -20],
    });
    expect(missions.getActiveObjective()?.id).toBe("gate_circle");

    // Sedan must NOT trigger a motorcycle-only gate even when sweeping directly through
    missions.tick(0.05, [0, 0, 20], "h12-sedan", {
      prevPlayerPos: [0, 0, -20],
    });
    expect(missions.getActiveObjective()?.id).toBe("gate_circle");

    // Fast motorcycle jumping z=-20 -> z=+20 in a single tick crosses the radiusM=4 gate cleanly
    missions.tick(0.05, [0, 0, 20], "h12-commuter-bike", {
      prevPlayerPos: [0, 0, -20],
    });
    expect(missions.getActiveObjective()?.id).toBe("gate_segment");

    // Sweeping across segment width (x = 6, outside radiusM = 2 but inside [-8..+8]) completes gate_segment
    missions.tick(0.05, [6, 0, 125], "h12-scooter", {
      prevPlayerPos: [6, 0, 75],
    });
    expect(missions.isCompleted("test_swept_course")).toBe(true);
  });

  it("rejects wrong-facing or occluded photos and retains approved M03 viewpoints across abandon and reload (A53)", () => {
    const missions = new MissionManager();
    expect(missions.startMission("m03_place_worth_drawing")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_amina")).toBe(true);
    expect(missions.getActiveObjective()?.id).toBe("m03_photo_knowledge_commons");

    // Out of range rejected
    const far = missions.validateAndNotifyPhotoCaptured([0, 0, 0], [-1, 0, 0], false);
    expect(far.accepted).toBe(false);
    expect(far.reason).toBe("out_of_range");

    // Facing away (dot < 0) rejected
    const facingAway = missions.validateAndNotifyPhotoCaptured([204, 0, 311], [1, 0, 0], false);
    expect(facingAway.accepted).toBe(false);
    expect(facingAway.reason).toBe("not_facing_subject");
    expect(facingAway.dotProduct).toBeLessThan(0);

    // Occluded shot rejected even when facing subject
    const occluded = missions.validateAndNotifyPhotoCaptured([204, 0, 311], [-1, 0.1, 0], true);
    expect(occluded.accepted).toBe(false);
    expect(occluded.reason).toBe("occluded");

    // Valid camera-facing shot accepted
    const valid = missions.validateAndNotifyPhotoCaptured([204, 0, 311], [-1, 0.1, 0], false);
    expect(valid.accepted).toBe(true);
    expect(valid.dotProduct).toBeGreaterThanOrEqual(0.55);
    expect(missions.getActiveObjective()?.id).toBe("m03_photo_civic_colonnade");

    // Abandon M03, serialize snapshot, reload into fresh MissionManager, restart M03
    missions.abandonActiveMission();
    expect(missions.getActiveMission()).toBeNull();
    const saved = missions.exportSnapshot();
    expect(saved.savedPhotoObjectiveIds).toContain("m03_photo_knowledge_commons");

    const reloaded = new MissionManager();
    reloaded.restoreSnapshot(saved);
    expect(reloaded.startMission("m03_place_worth_drawing")).toBe(true);
    // Already-approved NUST Central Library photo is preserved; player resumes on NUST Main Office photo
    expect(reloaded.getActiveObjective()?.id).toBe("m03_photo_civic_colonnade");
  });

  it("enforces strictly idempotent once-only rewards across duplicate triggers, replays, and save reloads (MI-01 / A51)", () => {
    const repeatableCatalog: MissionDef[] = MissionDefSchema.array().parse([
      {
        id: "test_repeatable_loop",
        version: 2,
        chapter: 0,
        category: "side",
        title: "Repeatable Campus Sprint",
        summary: "Test idempotent reward payouts across replays and save restores.",
        giverNpcId: "npc_hira",
        prerequisites: [],
        objectives: [
          {
            id: "finish_pad",
            title: "Reach Finish Pad",
            hint: "Step onto the finish pad.",
            type: "reach_location",
            targetPosition: [10, 0, 10],
            radiusM: 5,
          },
        ],
        rewardCredits: 250,
        rewardUnlockId: "outfit_windbreaker",
        repeatable: true,
      },
    ]);

    const missions = new MissionManager(repeatableCatalog);
    const payouts: Array<{ credits?: number; unlock?: string; claimed?: boolean }> = [];
    missions.subscribe((ev) => {
      if (ev.type === "mission_completed") {
        payouts.push({
          credits: ev.rewardCredits,
          unlock: ev.rewardUnlockId,
          claimed: ev.rewardAlreadyClaimed,
        });
      }
    });

    // First completion grants reward once
    expect(missions.startMission("test_repeatable_loop")).toBe(true);
    missions.tick(0.016, [10, 0, 10], null);
    // Duplicate tick on same frame does not re-emit completion
    missions.tick(0.016, [10, 0, 10], null);
    expect(payouts.length).toBe(1);
    expect(payouts[0]).toEqual({
      credits: 250,
      unlock: "outfit_windbreaker",
      claimed: false,
    });

    // Replay repeatable mission -> completes, but reward is NOT paid a second time
    expect(missions.startMission("test_repeatable_loop")).toBe(true);
    missions.tick(0.016, [10, 0, 10], null);
    expect(payouts.length).toBe(2);
    expect(payouts[1]).toEqual({
      credits: undefined,
      unlock: undefined,
      claimed: true,
    });

    // Save + reload into fresh MissionManager -> replay STILL does not double-pay
    const snap = missions.exportSnapshot();
    const reloaded = new MissionManager(repeatableCatalog);
    const reloadedPayouts: Array<number | undefined> = [];
    reloaded.subscribe((ev) => {
      if (ev.type === "mission_completed") {
        reloadedPayouts.push(ev.rewardCredits);
      }
    });
    reloaded.restoreSnapshot(snap);
    expect(reloaded.isRewardClaimed("test_repeatable_loop")).toBe(true);
    expect(reloaded.startMission("test_repeatable_loop")).toBe(true);
    reloaded.tick(0.016, [10, 0, 10], null);
    expect(reloadedPayouts).toEqual([undefined]);
  });

  it("freezes objective timer while paused and resumes M02 from Sana pickup checkpoint after failure (MI-02 / MI-14)", () => {
    const missions = new MissionManager();
    expect(missions.startMission("m02_showcase_borrowed_time", { startTimedOption: true })).toBe(true);
    expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_sana")).toBe(true);

    // Reached checkpoint 2 (m02_return_detour) with timed countdown active
    expect(missions.getActiveObjective()?.id).toBe("m02_return_detour");
    expect(missions.getLastCheckpointIndex()).toBe(2);
    const initialTimer = missions.getTimerRemaining();
    expect(initialTimer).toBe(110);

    // Paused tick freezes timer completely
    missions.tick(25, [0, 0, 266], "h12-sedan", { paused: true });
    expect(missions.getTimerRemaining()).toBe(initialTimer);

    // Suspend and resume preserves exact objective & remaining time
    expect(missions.suspendActiveMission()).toBe(true);
    expect(missions.getStatus("m02_showcase_borrowed_time")).toBe("suspended");
    expect(missions.resumeSuspendedMission()).toBe(true);
    expect(missions.getActiveObjective()?.id).toBe("m02_return_detour");
    expect(missions.getTimerRemaining()).toBe(initialTimer);

    // Let timer expire -> mission fails while preserving checkpoint 2
    missions.tick(115, [0, 0, 266], "h12-sedan", { paused: false });
    expect(missions.getStatus("m02_showcase_borrowed_time")).toBe("failed");
    expect(missions.getActiveMission()).toBeNull();
    expect(missions.getLastCheckpointIndex()).toBe(2);

    // Retry resumes directly at m02_return_detour without re-collecting part from Sana
    expect(missions.retryActiveMission()).toBe(true);
    expect(missions.getStatus("m02_showcase_borrowed_time")).toBe("active");
    expect(missions.getActiveObjective()?.id).toBe("m02_return_detour");
    expect(missions.getTimerRemaining()).toBe(110);

    // Finish from checkpoint cleanly
    missions.tick(1.0, [212, 0, 310], "h12-sedan");
    expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    expect(missions.isCompleted("m02_showcase_borrowed_time")).toBe(true);
  });

  it("handles mission decline without dead end (M04) and declining sparring while keeping M05 driving progress", () => {
    const missions = new MissionManager();

    // Offer and decline M04 cleanly, then return later and accept without dead end
    expect(missions.offerMission("m04_five_minutes_match")).toBe(true);
    expect(missions.getStatus("m04_five_minutes_match")).toBe("offered");
    expect(missions.declineMission("m04_five_minutes_match")).toBe(true);
    expect(missions.hasDeclinedMission("m04_five_minutes_match")).toBe(true);
    expect(missions.getStatus("m04_five_minutes_match")).toBe("available");
    completeM04(missions, true);
    expect(missions.isCompleted("m04_five_minutes_match")).toBe(true);
    expect(missions.hasWorldFlag("m04_interrupted_cafeteria_break")).toBe(true);

    // Complete M01 to unlock M05, run closed-course driving gates, then decline optional sparring
    completeM01(missions);
    completeM05(missions, true);
    expect(missions.isCompleted("m05_south_ring_invitation")).toBe(true);
    expect(missions.hasWorldFlag("declined_south_ring_sparring")).toBe(true);
    expect(missions.hasWorldFlag("faraz_south_ring_invited")).toBe(true);
    expect(missions.hasWorldFlag("faraz_south_ring_sparring_completed")).toBe(false);
  });

  it("migrates legacy v1 mission IDs cleanly and drops nonexistent active IDs safely (MI-13)", () => {
    expect(LEGACY_MISSION_ID_ALIASES).toEqual({
      m01_orientation: "m01_first_ride",
      m02_circuit_blueprint: "m02_showcase_borrowed_time",
      m03_festival_prep: "m06_evening_showcase",
      side_indus_trial: "m05_south_ring_invitation",
      side_photo_walk: "m03_place_worth_drawing",
    });

    const missions = new MissionManager();
    missions.restoreSnapshot({
      activeMissionId: "m01_orientation",
      activeObjectiveIndex: 2,
      completedMissionIds: ["side_photo_walk", "m02_circuit_blueprint"],
      objectiveTimerRemaining: null,
    });

    expect(missions.getActiveMission()?.id).toBe("m01_first_ride");
    expect(missions.getActiveObjectiveIndex()).toBe(2);
    expect(missions.isCompleted("m03_place_worth_drawing")).toBe(true);
    expect(missions.isCompleted("m02_showcase_borrowed_time")).toBe(true);
    // Legacy completed missions must be marked rewarded so they cannot pay twice
    expect(missions.isRewardClaimed("m03_place_worth_drawing")).toBe(true);
    expect(missions.isRewardClaimed("m02_showcase_borrowed_time")).toBe(true);

    // Nonexistent active mission ID drops safely instead of softlocking
    missions.restoreSnapshot({
      activeMissionId: "m99_removed_legacy_mission",
      activeObjectiveIndex: 4,
      completedMissionIds: ["m01_orientation", "m99_deleted_entry"],
      objectiveTimerRemaining: 30,
    });

    expect(missions.getActiveMission()).toBeNull();
    expect(missions.getActiveObjective()).toBeNull();
    expect(missions.getTimerRemaining()).toBeNull();
    expect(missions.isCompleted("m01_first_ride")).toBe(true);
    // Player is not softlocked and can immediately start another available mission
    expect(missions.startMission("m02_showcase_borrowed_time")).toBe(true);
  });

  it("clamps NPC relationships to [-100, +100], resolves warm/neutral/cool tiers, and supports dialogue-selected M02 timed option and M06 ask_zoya_present", () => {
    const missions = new MissionManager();

    expect(missions.getRelationship("npc_zoya")).toBe(0);
    expect(missions.getRelationshipTier("npc_zoya")).toBe("neutral");

    missions.recordDialogueChoice("npc_zoya", "positive_boost", 150);
    expect(missions.getRelationship("npc_zoya")).toBe(100);
    expect(missions.getRelationshipTier("npc_zoya")).toBe("warm");

    missions.recordDialogueChoice("npc_tariq", "negative_drop", -250);
    expect(missions.getRelationship("npc_tariq")).toBe(-100);
    expect(missions.getRelationshipTier("npc_tariq")).toBe("cool");

    // Start M02 untimed initially, then select accept_timed in dialogue with Tariq
    expect(missions.startMission("m02_showcase_borrowed_time")).toBe(true);
    missions.recordDialogueChoice(
      "npc_tariq",
      "tariq_accept_timed",
      8,
      "m02_branch_timed",
      "accept_timed"
    );
    expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_sana")).toBe(true);
    expect(missions.getActiveObjective()?.id).toBe("m02_return_detour");
    expect(missions.getTimerRemaining()).toBe(110);
    missions.tick(1.0, [212, 0, 310], "h12-sedan");
    expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    expect(missions.isCompleted("m02_showcase_borrowed_time")).toBe(true);

    // Unlock and complete M06 via ask_zoya_present branch
    completeM01(missions);
    completeM03(missions);
    expect(missions.startMission("m06_evening_showcase")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_zoya")).toBe(true);
    missions.tick(0.016, [216, 0, 312], null);
    missions.tick(0.016, [222, 0, 260], null);
    missions.recordDialogueChoice(
      "npc_zoya",
      "zoya_ask_present",
      8,
      "showcase_presented_by_zoya",
      "ask_zoya_present"
    );
    expect(missions.isCompleted("m06_evening_showcase")).toBe(true);
    expect(missions.hasWorldFlag("showcase_presented_by_zoya")).toBe(true);
  });
});

describe("Mission graph invariants & 6-mission lifecycle regression matrix (GAME-03..GAME-08 / T042..T044)", () => {
  it("audits the 6-mission graph cleanly with zero impossible prerequisites, invalid cast targets, or arena isolation leaks (T042)", () => {
    const missions = new MissionManager();
    const audit = missions.auditGraph();

    expect(audit.valid).toBe(true);
    expect(audit.missionCount).toBe(6);
    expect(audit.issues).toEqual([]);
    expect(audit.unreachableMissionIds).toEqual([]);
    expect(audit.reachableMissionIds).toEqual([
      "m01_first_ride",
      "m02_showcase_borrowed_time",
      "m03_place_worth_drawing",
      "m04_five_minutes_match",
      "m05_south_ring_invitation",
      "m06_evening_showcase",
    ]);

    // Verify auditMissionGraph catches cyclic prerequisites, missing NPCs, and arena isolation leaks
    const brokenCatalog: MissionDef[] = MissionDefSchema.array().parse([
      {
        id: "broken_cycle",
        version: 2,
        chapter: 1,
        category: "story",
        title: "Broken Cycle",
        summary: "Tests cycle detection.",
        giverNpcId: "npc_nonexistent",
        prerequisites: ["broken_cycle"],
        locationPolicy: "campus_peaceful",
        objectives: [
          {
            id: "bad_peaceful_arena",
            title: "Illegal Arena Event on Campus",
            hint: "Should be flagged by auditMissionGraph.",
            type: "arena_event",
            targetPosition: [220, 0, 300],
            radiusM: 8,
            targetNpcId: "npc_missing_target",
            checkpointIndex: 5,
            zonePolicy: "action_arena",
          },
        ],
        rewardCredits: 100,
        repeatable: false,
      },
    ]);
    const brokenAudit = auditMissionGraph(brokenCatalog, STORY_NPCS);
    expect(brokenAudit.valid).toBe(false);
    expect(brokenAudit.unreachableMissionIds).toEqual(["broken_cycle"]);
    const codes = new Set(brokenAudit.issues.map((i) => i.code));
    expect(codes.has("missing_giver_npc")).toBe(true);
    expect(codes.has("unknown_prerequisite")).toBe(true);
    expect(codes.has("missing_target_npc")).toBe(true);
    expect(codes.has("invalid_checkpoint_index")).toBe(true);
    expect(codes.has("arena_isolation_violation")).toBe(true);
    expect(codes.has("peaceful_campus_violation")).toBe(true);
    expect(codes.has("unreachable_mission")).toBe(true);
  });

  it("supports offer/decline -> free roam, abandon -> restart, and fail -> retry -> complete across all 6 missions (M01..M06) (T042 / T043)", () => {
    const missions = new MissionManager();
    const progression = new PlayerProgression();
    const completionCounts = new Map<string, number>();

    missions.subscribe((ev) => {
      if (ev.type === "mission_completed") {
        completionCounts.set(ev.missionId, (completionCounts.get(ev.missionId) ?? 0) + 1);
        if (ev.rewardCredits) progression.awardCredits(ev.rewardCredits);
        if (ev.rewardUnlockId) progression.unlockOutfit(ev.rewardUnlockId);
      }
    });

    const exerciseDeclineAbandonFailRetry = (
      missionId: string,
      advanceBeforeAbandon?: () => void,
      advanceBeforeFail?: () => void
    ): void => {
      // Offer & decline leaves free roam intact without softlocking
      expect(missions.offerMission(missionId)).toBe(true);
      expect(missions.getStatus(missionId)).toBe("offered");
      expect(missions.declineMission(missionId)).toBe(true);
      expect(missions.getActiveMission()).toBeNull();
      expect(missions.getStatus(missionId)).toBe("available");

      // Start -> optionally advance -> abandon -> resets state cleanly back to available
      expect(missions.startMission(missionId)).toBe(true);
      advanceBeforeAbandon?.();
      missions.abandonActiveMission();
      expect(missions.getActiveMission()).toBeNull();
      expect(missions.getTimerRemaining()).toBeNull();
      expect(missions.getStatus(missionId)).toBe("available");

      // Start -> optionally advance -> fail -> retry -> verify active state & timer integrity -> abandon before full completion run
      expect(missions.startMission(missionId)).toBe(true);
      advanceBeforeFail?.();
      expect(missions.failActiveMission("Synthetic test failure")).toBe(true);
      expect(missions.getStatus(missionId)).toBe("failed");
      expect(missions.getActiveMission()).toBeNull();
      expect(missions.retryActiveMission()).toBe(true);
      expect(missions.getStatus(missionId)).toBe("active");
      expect(missions.getActiveMission()?.id).toBe(missionId);
      missions.abandonActiveMission();
      expect(missions.getStatus(missionId)).toBe("available");
    };

    // Locked missions (M05, M06) cannot be offered, declined, or started before prerequisites
    expect(missions.offerMission("m05_south_ring_invitation")).toBe(false);
    expect(missions.declineMission("m05_south_ring_invitation")).toBe(false);
    expect(missions.startMission("m05_south_ring_invitation")).toBe(false);
    expect(missions.offerMission("m06_evening_showcase")).toBe(false);
    expect(missions.declineMission("m06_evening_showcase")).toBe(false);
    expect(missions.startMission("m06_evening_showcase")).toBe(false);

    // M01 lifecycle & completion
    exerciseDeclineAbandonFailRetry("m01_first_ride", () => {
      expect(missions.notifyNpcInteraction("npc_bilal")).toBe(true);
    });
    completeM01(missions);
    expect(missions.isCompleted("m01_first_ride")).toBe(true);

    // M02 lifecycle & timed completion (verify timer clears cleanly once entering untimed assembly objective)
    exerciseDeclineAbandonFailRetry("m02_showcase_borrowed_time", () => {
      expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    });
    expect(missions.startMission("m02_showcase_borrowed_time", { startTimedOption: true })).toBe(true);
    expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_sana")).toBe(true);
    expect(missions.getActiveObjective()?.id).toBe("m02_return_detour");
    expect(missions.getTimerRemaining()).toBe(110);
    missions.tick(5.0, [212, 0, 310], "h12-sedan");
    expect(missions.getActiveObjective()?.id).toBe("m02_assemble_display");
    // Advancing off timed return detour onto untimed assembly MUST clear objectiveTimerRemaining
    expect(missions.getTimerRemaining()).toBeNull();
    // Waiting 200s on untimed assembly must NOT fail M02
    missions.tick(200, [218, 0, 314], null);
    expect(missions.getActiveObjective()?.id).toBe("m02_assemble_display");
    expect(missions.notifyNpcInteraction("npc_tariq")).toBe(true);
    expect(missions.isCompleted("m02_showcase_borrowed_time")).toBe(true);

    // M03 lifecycle & completion
    exerciseDeclineAbandonFailRetry("m03_place_worth_drawing", () => {
      expect(missions.notifyNpcInteraction("npc_amina")).toBe(true);
    });
    completeM03(missions);
    expect(missions.isCompleted("m03_place_worth_drawing")).toBe(true);

    // M04 lifecycle & completion
    exerciseDeclineAbandonFailRetry("m04_five_minutes_match", () => {
      expect(missions.notifyNpcInteraction("npc_hira")).toBe(true);
    });
    completeM04(missions, false);
    expect(missions.isCompleted("m04_five_minutes_match")).toBe(true);

    // M05 lifecycle, strict arena isolation, ordered swept checkpoints & completion
    exerciseDeclineAbandonFailRetry("m05_south_ring_invitation");
    expect(missions.startMission("m05_south_ring_invitation")).toBe(true);
    // Campus position must NEVER advance M05 action_arena objectives
    missions.tick(0.016, [224, 0, 311], "h12-hatch");
    expect(missions.getActiveObjective()?.id).toBe("m05_travel_quarry");
    // Explicit inActionArena: false also blocks even if coordinates are inside disconnected arcade
    missions.tick(0.016, [4950, 0, 4888], "h12-hatch", { inActionArena: false });
    expect(missions.getActiveObjective()?.id).toBe("m05_travel_quarry");
    // Inside disconnected arcade advances cleanly
    missions.tick(0.016, [4950, 0, 4888], "h12-hatch");
    expect(missions.getActiveObjective()?.id).toBe("m05_faraz_briefing");
    // Briefing blocked if caller explicitly reports outside arena
    expect(missions.notifyNpcInteraction("npc_faraz", { inActionArena: false })).toBe(false);
    expect(missions.notifyNpcInteraction("npc_faraz", { inActionArena: true })).toBe(true);
    expect(missions.getActiveObjective()?.id).toBe("m05_gate_east_ramp");

    // Out-of-order crossing of Gate 2 or Gate 3 while Gate 1 is active must NOT advance
    missions.tick(0.016, [4995, 0, 4992], "h12-hatch", { inActionArena: true });
    missions.tick(0.016, [4902, 0, 4922], "h12-hatch", { inActionArena: true });
    expect(missions.getActiveObjective()?.id).toBe("m05_gate_east_ramp");

    // Fast single-tick swept crossings across Gate 1 -> Gate 2 -> Gate 3 advance strictly in order
    missions.tick(0.05, [5014, 0, 4932], "h12-hatch", {
      prevPlayerPos: [4988, 0, 4932],
      inActionArena: true,
    });
    expect(missions.getActiveObjective()?.id).toBe("m05_gate_south_hairpin");
    missions.tick(0.05, [4995, 0, 5004], "h12-hatch", {
      prevPlayerPos: [4995, 0, 4978],
      inActionArena: true,
    });
    expect(missions.getActiveObjective()?.id).toBe("m05_gate_west_finish");
    missions.tick(0.05, [4902, 0, 4908], "h12-hatch", {
      prevPlayerPos: [4902, 0, 4936],
      inActionArena: true,
    });
    expect(missions.getActiveObjective()?.id).toBe("m05_optional_sparring");

    // Arena event rejected when playerPos is on peaceful campus
    expect(
      missions.notifyArenaEvent("sparring_completed", { playerPos: [224, 0, 311] })
    ).toBe(false);
    expect(
      missions.notifyArenaEvent("sparring_completed", {
        inActionArena: true,
        playerPos: [4950, 0, 4945],
      })
    ).toBe(true);
    expect(missions.isCompleted("m05_south_ring_invitation")).toBe(true);

    // M06 lifecycle & completion
    exerciseDeclineAbandonFailRetry("m06_evening_showcase", () => {
      expect(missions.notifyNpcInteraction("npc_zoya")).toBe(true);
    });
    expect(missions.startMission("m06_evening_showcase")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_zoya")).toBe(true);
    missions.tick(0.016, [216, 0, 312], null);
    missions.tick(0.016, [222, 0, 260], null);
    expect(missions.skipActivePresentation()).toBe(true);
    expect(missions.isCompleted("m06_evening_showcase")).toBe(true);

    // Verify all 6 completed exactly once, with idempotent rewards & flags preserved across save/reload
    for (const mission of MISSION_CATALOG) {
      expect(completionCounts.get(mission.id)).toBe(1);
      expect(missions.isRewardClaimed(mission.id)).toBe(true);
      expect(missions.startMission(mission.id)).toBe(false);
      if (mission.worldConsequenceFlag) {
        expect(missions.hasWorldFlag(mission.worldConsequenceFlag)).toBe(true);
      }
    }

    const totalExpectedCredits = 120 + 180 + 320 + 280 + 260 + 400 + 500;
    expect(progression.getCredits()).toBe(totalExpectedCredits);

    // Snapshot round-trip (even with tampered stale failed/suspended/active IDs pointing at completed missions)
    const snap = missions.exportSnapshot();
    const restored = new MissionManager();
    const restoredCompletions: MissionEvent[] = [];
    restored.subscribe((ev) => {
      if (ev.type === "mission_completed") restoredCompletions.push(ev);
    });
    restored.restoreSnapshot({
      ...snap,
      activeMissionId: "m01_first_ride",
      failedMissionId: "m02_showcase_borrowed_time",
      suspendedMissionId: "m05_south_ring_invitation",
    });

    expect(restored.getActiveMission()).toBeNull();
    expect(restored.getStatus("m01_first_ride")).toBe("completed");
    expect(restored.getStatus("m02_showcase_borrowed_time")).toBe("completed");
    expect(restored.getStatus("m05_south_ring_invitation")).toBe("completed");
    expect(restored.retryActiveMission()).toBe(false);
    expect(restored.resumeSuspendedMission()).toBe(false);
    for (const mission of MISSION_CATALOG) {
      expect(restored.isRewardClaimed(mission.id)).toBe(true);
      expect(restored.startMission(mission.id)).toBe(false);
    }
    expect(restoredCompletions).toEqual([]);
  });

  it("prioritizes the currently active mission over an unrelated stale failed mission on retryActiveMission", () => {
    const missions = new MissionManager();
    // Fail M02 first
    expect(missions.startMission("m02_showcase_borrowed_time")).toBe(true);
    expect(missions.failActiveMission("Left plaza")).toBe(true);
    expect(missions.getStatus("m02_showcase_borrowed_time")).toBe("failed");

    // Start M01 and advance past Bilal's briefing, then call retryActiveMission()
    expect(missions.startMission("m01_first_ride")).toBe(true);
    expect(missions.notifyNpcInteraction("npc_bilal")).toBe(true);
    expect(missions.getActiveObjective()?.id).toBe("m01_mount_motorcycle");

    expect(missions.retryActiveMission()).toBe(true);
    expect(missions.getActiveMission()?.id).toBe("m01_first_ride");
    expect(missions.getActiveObjective()?.id).toBe("m01_talk_bilal");
  });
});
