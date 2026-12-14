import { describe, expect, it } from "vitest";
import {
  CAMPUS_ACTIVITY_CATALOG,
  CampusActivitiesManager,
  getCampusActivityById,
  type CampusActivityEvent,
} from "../packages/gameplay/src/activities/CampusActivitiesSystem";
import {
  ACTION_ARENA_BOUNDS,
  CAMPUS_SAFE_BOUNDS,
  isPositionInDisconnectedArcade,
} from "../packages/gameplay/src/arena/ActionArenaState";

describe("CAMPUS_ACTIVITY_CATALOG (M31-T01..T04)", () => {
  it("validates all 4 peaceful H-12 campus activities strictly inside campus bounds and outside the disconnected arcade", () => {
    expect(CAMPUS_ACTIVITY_CATALOG).toHaveLength(4);

    const ids = CAMPUS_ACTIVITY_CATALOG.map((a) => a.id);
    const badges = CAMPUS_ACTIVITY_CATALOG.map((a) => a.rewardBadgeId);
    expect(ids).toEqual([
      "act_seecs_lecture",
      "act_central_library_study",
      "act_sports_complex_sprint",
      "act_club_noticeboard",
    ]);
    expect(new Set(badges).size).toBe(4);

    for (const act of CAMPUS_ACTIVITY_CATALOG) {
      expect(act.peacefulOnly).toBe(true);
      const [x, z] = act.location;
      expect(x).toBeGreaterThanOrEqual(CAMPUS_SAFE_BOUNDS.minX);
      expect(x).toBeLessThanOrEqual(CAMPUS_SAFE_BOUNDS.maxX);
      expect(z).toBeGreaterThanOrEqual(CAMPUS_SAFE_BOUNDS.minZ);
      expect(z).toBeLessThanOrEqual(CAMPUS_SAFE_BOUNDS.maxZ);
      expect(isPositionInDisconnectedArcade(x, z)).toBe(false);
      expect(x).toBeLessThan(ACTION_ARENA_BOUNDS.minX);
      expect(act.title).not.toContain("\u2014");
      expect(act.summary).not.toContain("\u2014");
    }

    const seecs = getCampusActivityById("act_seecs_lecture")!;
    expect(seecs.category).toBe("class_attendance");
    expect(seecs.location).toEqual([-24.9, 286.2]);
    expect(seecs.durationSec).toBe(12);
    expect(seecs.prompts).toHaveLength(2);
    expect(seecs.rewardCredits).toBe(100);
    expect(seecs.rewardBadgeId).toBe("seecs_lecture_credit");

    const library = getCampusActivityById("act_central_library_study")!;
    expect(library.category).toBe("library_study");
    expect(library.location).toEqual([178.7, 311.2]);
    expect(library.studyTopics?.map((t) => t.label)).toEqual([
      "GIS Urban Mapping",
      "Embedded Systems",
      "South Asian Architecture",
    ]);
    expect(library.rewardCredits).toBe(90);
    expect(library.rewardBadgeId).toBe("library_scholar_credit");

    const sports = getCampusActivityById("act_sports_complex_sprint")!;
    expect(sports.category).toBe("sports");
    expect(sports.location).toEqual([251.4, -8.9]);
    expect(sports.checkpoints).toHaveLength(3);
    expect(sports.rewardCredits).toBe(120);
    expect(sports.rewardBadgeId).toBe("athletics_token");
    for (const cp of sports.checkpoints ?? []) {
      expect(cp.position[0]).toBeGreaterThanOrEqual(CAMPUS_SAFE_BOUNDS.minX);
      expect(cp.position[0]).toBeLessThanOrEqual(CAMPUS_SAFE_BOUNDS.maxX);
      expect(cp.position[1]).toBeGreaterThanOrEqual(CAMPUS_SAFE_BOUNDS.minZ);
      expect(cp.position[1]).toBeLessThanOrEqual(CAMPUS_SAFE_BOUNDS.maxZ);
      expect(isPositionInDisconnectedArcade(cp.position[0], cp.position[1])).toBe(false);
    }

    const club = getCampusActivityById("act_club_noticeboard")!;
    expect(club.category).toBe("student_club");
    expect(club.location).toEqual([-21.8, -189.0]);
    expect(club.rewardCredits).toBe(85);
    expect(club.rewardBadgeId).toBe("club_organizer_credit");
  });
});

describe("CampusActivitiesManager", () => {
  it("locates nearest campus activities within maxRangeM and guards invalid inputs", () => {
    const manager = new CampusActivitiesManager();

    const nearSeecs = manager.findNearestActivity(-22.0, 284.0);
    expect(nearSeecs?.activity.id).toBe("act_seecs_lecture");
    expect(nearSeecs?.distanceM).toBeLessThan(12);
    expect(nearSeecs?.completed).toBe(false);
    expect(nearSeecs?.rewardAlreadyGranted).toBe(false);

    const nearLibrary = manager.findNearestActivity(180.0, 310.0, 12);
    expect(nearLibrary?.activity.id).toBe("act_central_library_study");

    const nearSports = manager.findNearestActivity(250.0, -10.0, 12);
    expect(nearSports?.activity.id).toBe("act_sports_complex_sprint");

    const nearClub = manager.findNearestActivity(-21.8, -189.0, 12);
    expect(nearClub?.activity.id).toBe("act_club_noticeboard");

    // Far from all activities or tighter radius returns null
    expect(manager.findNearestActivity(0, 0, 12)).toBeNull();
    expect(manager.findNearestActivity(-10, 286.2, 5)).toBeNull();
    expect(manager.findNearestActivity(Number.NaN, 286.2)).toBeNull();
    expect(manager.findNearestActivity(-24.9, 286.2, -5)).toBeNull();
  });

  it("runs SEECS Algorithms Lecture (12 s + 2 choice prompts) and grants +100 CR & seecs_lecture_credit once", () => {
    const manager = new CampusActivitiesManager();
    const events: CampusActivityEvent[] = [];
    manager.subscribe((ev) => events.push(ev));

    const start = manager.startActivity("act_seecs_lecture");
    expect(start.ok).toBe(true);
    expect(start.snapshot.activeActivity?.activityId).toBe("act_seecs_lecture");
    expect(start.snapshot.activeActivity?.durationSec).toBe(12);
    expect(start.snapshot.activeActivity?.totalPromptsCount).toBe(2);

    // Rejects starting another activity while lecture is active
    const blockedStart = manager.startActivity("act_club_noticeboard");
    expect(blockedStart.ok).toBe(false);
    expect(blockedStart.reason).toBe("activity_already_active");

    // Advancing 12s before answering prompts does NOT prematurely complete
    const waitAllTime = manager.advanceActivity(12, -24.9, 286.2);
    expect(waitAllTime.active).toBe(true);
    expect(waitAllTime.completed).toBe(false);
    expect(waitAllTime.creditsAwarded).toBe(0);
    expect(waitAllTime.snapshot.progressFraction).toBeLessThan(1);
    expect(waitAllTime.snapshot.pendingPrompt).not.toBeNull();

    // Rejects invalid choice indices cleanly
    expect(manager.submitActivityChoice(-1).ok).toBe(false);
    expect(manager.submitActivityChoice(99).ok).toBe(false);
    expect(manager.submitActivityChoice(0.5).ok).toBe(false);

    // Answer Prompt 1 -> still waiting on Prompt 2
    const choice1 = manager.submitActivityChoice(0);
    expect(choice1.ok).toBe(true);
    expect(choice1.completed).toBe(false);
    expect(choice1.snapshot.activeActivity?.answeredPromptsCount).toBe(1);

    // Answer Prompt 2 while full 12s already elapsed -> completes cleanly
    const choice2 = manager.submitActivityChoice(1);
    expect(choice2.ok).toBe(true);
    expect(choice2.completed).toBe(true);
    expect(choice2.firstCompletion).toBe(true);
    expect(choice2.creditsAwarded).toBe(100);
    expect(choice2.badgeAwarded).toBe("seecs_lecture_credit");
    expect(choice2.scoreAwarded).toBeGreaterThan(100);
    expect(choice2.snapshot.activeActivity).toBeNull();
    expect(choice2.snapshot.progressFraction).toBe(1);
    expect(choice2.snapshot.completedIds).toEqual(["act_seecs_lecture"]);
    expect(choice2.snapshot.grantedRewardIds).toEqual(["seecs_lecture_credit"]);
    expect(choice2.snapshot.totalCreditsEarned).toBe(100);
    expect(events.some((e) => e.type === "activity_completed")).toBe(true);

    // Replay lecture for fun/practice: completes cleanly without double-granting credits (M36-T01)
    expect(manager.startActivity("act_seecs_lecture").ok).toBe(true);
    expect(manager.getSnapshot().activeActivity?.isReplay).toBe(true);
    expect(manager.submitActivityChoice(0).ok).toBe(true);
    expect(manager.submitActivityChoice(0).ok).toBe(true);
    const replayFinish = manager.advanceActivity(12, -24.9, 286.2);
    expect(replayFinish.completed).toBe(true);
    expect(replayFinish.firstCompletion).toBe(false);
    expect(replayFinish.creditsAwarded).toBe(0);
    expect(replayFinish.badgeAwarded).toBeNull();
    expect(replayFinish.snapshot.totalCreditsEarned).toBe(100);
    expect(replayFinish.snapshot.grantedRewardIds).toEqual(["seecs_lecture_credit"]);
    expect(replayFinish.snapshot.completionCounts.act_seecs_lecture).toBe(2);
  });

  it("runs NUST Central Library study via startup optionId and interactive choice, granting +90 CR & library_scholar_credit once", () => {
    const manager = new CampusActivitiesManager();

    // Rejects unknown startup study topic
    const badTopic = manager.startActivity("act_central_library_study", "unknown_topic");
    expect(badTopic.ok).toBe(false);
    expect(badTopic.reason).toBe("invalid_option");

    // Path A: start with explicit topic optionId ("gis_urban_mapping")
    const started = manager.startActivity("act_central_library_study", "gis_urban_mapping");
    expect(started.ok).toBe(true);
    expect(started.snapshot.activeActivity?.selectedOptionId).toBe("gis_urban_mapping");
    expect(started.snapshot.activeActivity?.selectedOptionLabel).toBe("GIS Urban Mapping");
    expect(started.snapshot.pendingPrompt).toBeNull();

    const midStep = manager.advanceActivity(5, 178.7, 311.2);
    expect(midStep.active).toBe(true);
    expect(midStep.completed).toBe(false);
    expect(midStep.snapshot.progressFraction).toBeGreaterThan(0.5);
    expect(midStep.snapshot.progressFraction).toBeLessThan(1);

    const finish = manager.advanceActivity(5, 178.7, 311.2);
    expect(finish.completed).toBe(true);
    expect(finish.firstCompletion).toBe(true);
    expect(finish.creditsAwarded).toBe(90);
    expect(finish.badgeAwarded).toBe("library_scholar_credit");
    expect(finish.snapshot.totalCreditsEarned).toBe(90);

    // Path B: replay by picking topic interactively via submitActivityChoice (Embedded Systems = index 1)
    expect(manager.startActivity("act_central_library_study").ok).toBe(true);
    expect(manager.getSnapshot().pendingPrompt?.choices.map((c) => c.label)).toEqual([
      "GIS Urban Mapping",
      "Embedded Systems",
      "South Asian Architecture",
    ]);
    const picked = manager.submitActivityChoice(1);
    expect(picked.ok).toBe(true);
    expect(picked.selectedOptionId).toBe("embedded_systems");
    const replayDone = manager.advanceActivity(10, 178.7, 311.2);
    expect(replayDone.completed).toBe(true);
    expect(replayDone.firstCompletion).toBe(false);
    expect(replayDone.creditsAwarded).toBe(0);
    expect(replayDone.badgeAwarded).toBeNull();
    expect(replayDone.snapshot.totalCreditsEarned).toBe(90);
  });

  it("runs Sports Complex 3-checkpoint timed sprint loop with ordering, timeout handling, score, and +120 CR once", () => {
    const manager = new CampusActivitiesManager();
    const sports = getCampusActivityById("act_sports_complex_sprint")!;
    const checkpoints = sports.checkpoints!;

    // Rejects passing an optionId to sports sprint
    expect(manager.startActivity("act_sports_complex_sprint", "invalid").ok).toBe(false);

    // Start run 1 and allow timer to expire cleanly
    expect(manager.startActivity("act_sports_complex_sprint").ok).toBe(true);
    expect(manager.submitActivityChoice(0).reason).toBe("no_active_prompt");
    const expired = manager.advanceActivity(50, 251.4, -8.9);
    expect(expired.active).toBe(false);
    expect(expired.completed).toBe(false);
    expect(expired.failed).toBe(true);
    expect(expired.creditsAwarded).toBe(0);
    expect(expired.events.some((e) => e.type === "activity_failed")).toBe(true);

    // Start run 2: out-of-order checkpoint 2 or 3 does not advance while checkpoint 1 is active
    expect(manager.startActivity("act_sports_complex_sprint").ok).toBe(true);
    const outOfOrder = manager.advanceActivity(1.0, checkpoints[1]!.position[0], checkpoints[1]!.position[1]);
    expect(outOfOrder.snapshot.activeActivity?.checkpointsCleared).toBe(0);

    // Clear all 3 checkpoints in order within the live timer
    const cp1 = manager.advanceActivity(4.0, checkpoints[0]!.position[0], checkpoints[0]!.position[1]);
    expect(cp1.active).toBe(true);
    expect(cp1.completed).toBe(false);
    expect(cp1.snapshot.activeActivity?.checkpointsCleared).toBe(1);
    expect(cp1.snapshot.progressFraction).toBeCloseTo(1 / 3, 5);
    expect(cp1.events.some((e) => e.type === "activity_checkpoint_cleared")).toBe(true);

    const cp2 = manager.advanceActivity(5.0, checkpoints[1]!.position[0], checkpoints[1]!.position[1]);
    expect(cp2.active).toBe(true);
    expect(cp2.completed).toBe(false);
    expect(cp2.snapshot.activeActivity?.checkpointsCleared).toBe(2);
    expect(cp2.snapshot.progressFraction).toBeCloseTo(2 / 3, 5);

    const cp3 = manager.advanceActivity(4.5, checkpoints[2]!.position[0], checkpoints[2]!.position[1]);
    expect(cp3.active).toBe(false);
    expect(cp3.completed).toBe(true);
    expect(cp3.firstCompletion).toBe(true);
    expect(cp3.creditsAwarded).toBe(120);
    expect(cp3.badgeAwarded).toBe("athletics_token");
    expect(cp3.scoreAwarded).toBeGreaterThan(300);
    expect(cp3.snapshot.bestSportsTimeSec).toBeCloseTo(14.5, 2);
    expect(cp3.snapshot.totalCreditsEarned).toBe(120);

    // Faster replay updates bestSportsTimeSec without double-granting credits
    expect(manager.startActivity("act_sports_complex_sprint").ok).toBe(true);
    manager.advanceActivity(3.0, checkpoints[0]!.position[0], checkpoints[0]!.position[1]);
    manager.advanceActivity(3.0, checkpoints[1]!.position[0], checkpoints[1]!.position[1]);
    const fasterReplay = manager.advanceActivity(
      3.0,
      checkpoints[2]!.position[0],
      checkpoints[2]!.position[1]
    );
    expect(fasterReplay.completed).toBe(true);
    expect(fasterReplay.firstCompletion).toBe(false);
    expect(fasterReplay.creditsAwarded).toBe(0);
    expect(fasterReplay.badgeAwarded).toBeNull();
    expect(fasterReplay.snapshot.bestSportsTimeSec).toBeCloseTo(9.0, 2);
    expect(fasterReplay.snapshot.totalCreditsEarned).toBe(120);
  });

  it("runs SADA & Concordia Student Club Drive and grants +85 CR & club_organizer_credit once", () => {
    const manager = new CampusActivitiesManager();

    expect(manager.startActivity("act_club_noticeboard").ok).toBe(true);
    const boothPick = manager.submitActivityChoice(0);
    expect(boothPick.ok).toBe(true);
    expect(boothPick.completed).toBe(false);

    const pitchPick = manager.submitActivityChoice(0);
    expect(pitchPick.ok).toBe(true);
    expect(pitchPick.completed).toBe(false);

    const done = manager.advanceActivity(8.0, -21.8, -189.0);
    expect(done.completed).toBe(true);
    expect(done.firstCompletion).toBe(true);
    expect(done.creditsAwarded).toBe(85);
    expect(done.badgeAwarded).toBe("club_organizer_credit");
    expect(done.snapshot.totalCreditsEarned).toBe(85);
  });

  it("supports safe cancelActiveActivity() without losing prior rewards and persists idempotent ledger across save/load (M36-T01, M36-T03)", () => {
    const manager = new CampusActivitiesManager();

    // Idle cancel is a clean no-op
    expect(manager.cancelActiveActivity().cancelled).toBe(false);

    // Complete 2 of 4 activities (SEECS +100 CR, Library +90 CR = 190 CR)
    expect(manager.startActivity("act_seecs_lecture").ok).toBe(true);
    manager.submitActivityChoice(0);
    manager.submitActivityChoice(0);
    manager.advanceActivity(12, -24.9, 286.2);

    expect(manager.startActivity("act_central_library_study", "south_asian_architecture").ok).toBe(true);
    manager.advanceActivity(10, 178.7, 311.2);
    expect(manager.getSnapshot().totalCreditsEarned).toBe(190);

    // Start club drive and cancel mid-session -> clears activeActivity, keeps 190 CR & 2 badges
    expect(manager.startActivity("act_club_noticeboard").ok).toBe(true);
    manager.advanceActivity(3, -21.8, -189.0);
    const cancelled = manager.cancelActiveActivity();
    expect(cancelled.cancelled).toBe(true);
    expect(cancelled.cancelledActivityId).toBe("act_club_noticeboard");
    expect(cancelled.snapshot.activeActivity).toBeNull();
    expect(cancelled.snapshot.progressFraction).toBe(0);
    expect(cancelled.snapshot.totalCreditsEarned).toBe(190);
    expect(cancelled.snapshot.grantedRewardIds).toEqual([
      "library_scholar_credit",
      "seecs_lecture_credit",
    ]);

    // Export and restore into a brand-new manager
    const saved = manager.exportState();
    const restored = new CampusActivitiesManager();
    expect(restored.importState(saved)).toBe(true);
    expect(restored.getSnapshot().completedIds).toEqual([
      "act_central_library_study",
      "act_seecs_lecture",
    ]);
    expect(restored.getSnapshot().grantedRewardIds).toEqual([
      "library_scholar_credit",
      "seecs_lecture_credit",
    ]);
    expect(restored.getSnapshot().totalCreditsEarned).toBe(190);

    // Replaying an already-completed activity after reload grants 0 extra credits (M36-T03)
    expect(restored.startActivity("act_seecs_lecture").ok).toBe(true);
    restored.submitActivityChoice(1);
    restored.submitActivityChoice(1);
    const postReloadReplay = restored.advanceActivity(12, -24.9, 286.2);
    expect(postReloadReplay.completed).toBe(true);
    expect(postReloadReplay.firstCompletion).toBe(false);
    expect(postReloadReplay.creditsAwarded).toBe(0);
    expect(postReloadReplay.snapshot.totalCreditsEarned).toBe(190);

    // Completing the remaining 2 activities reaches the exact 395 CR catalog sum
    expect(restored.startActivity("act_club_noticeboard", "club_robotics_makers").ok).toBe(true);
    restored.submitActivityChoice(1);
    const clubDone = restored.advanceActivity(8, -21.8, -189.0);
    expect(clubDone.creditsAwarded).toBe(85);
    expect(clubDone.badgeAwarded).toBe("club_organizer_credit");

    const sports = getCampusActivityById("act_sports_complex_sprint")!;
    expect(restored.startActivity("act_sports_complex_sprint").ok).toBe(true);
    for (const cp of sports.checkpoints!) {
      restored.advanceActivity(4, cp.position[0], cp.position[1]);
    }
    expect(restored.getSnapshot().totalCreditsEarned).toBe(395);
    expect(restored.getSnapshot().completedIds).toHaveLength(4);
    expect(restored.getSnapshot().grantedRewardIds).toHaveLength(4);

    // Corrupted payloads are rejected without mutating restored state
    expect(restored.importState(null)).toBe(false);
    expect(restored.importState({ schemaVersion: 99, completedIds: [] })).toBe(false);
    expect(
      restored.importState({
        schemaVersion: 1,
        completedIds: ["nonexistent_activity"],
        grantedRewardIds: [],
        totalCreditsEarned: 0,
      })
    ).toBe(false);
    expect(restored.getSnapshot().totalCreditsEarned).toBe(395);

    // Duplicate reward IDs in imported state are deduplicated without inflating credits
    const dedupCheck = new CampusActivitiesManager();
    expect(
      dedupCheck.importState({
        schemaVersion: 1,
        completedIds: ["act_seecs_lecture", "act_seecs_lecture"],
        grantedRewardIds: ["seecs_lecture_credit", "seecs_lecture_credit"],
        totalCreditsEarned: 9999,
      })
    ).toBe(true);
    expect(dedupCheck.getSnapshot().grantedRewardIds).toEqual(["seecs_lecture_credit"]);
    expect(dedupCheck.getSnapshot().totalCreditsEarned).toBe(100);
  });
});
