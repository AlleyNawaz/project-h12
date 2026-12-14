/**
 * Pure TypeScript Playable Campus Activities System (M31-T01..T04, M36-T01..T03).
 *
 * Implements peaceful Sector H-12 university-life activities anchored to campus
 * landmarks with deterministic progress, interactive choice prompts, timed
 * checkpoint loops, idempotent first-completion reward ledgers, and save/load
 * persistence. Zero Three.js or DOM imports.
 */

import { z } from "zod";

export const CampusActivityIdSchema = z.enum([
  "act_seecs_lecture",
  "act_central_library_study",
  "act_sports_complex_sprint",
  "act_club_noticeboard",
]);
export type CampusActivityId = z.infer<typeof CampusActivityIdSchema>;

export const CampusActivityCategorySchema = z.enum([
  "class_attendance",
  "library_study",
  "sports",
  "student_club",
]);
export type CampusActivityCategory = z.infer<typeof CampusActivityCategorySchema>;

export const ActivityChoiceOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  responseText: z.string().min(1),
  scoreBonus: z.number().int().min(0),
});
export type ActivityChoiceOption = z.infer<typeof ActivityChoiceOptionSchema>;

export const ActivityPromptStepSchema = z.object({
  id: z.string().min(1),
  promptText: z.string().min(1),
  unlockAtFraction: z.number().finite().min(0).max(1),
  choices: z.array(ActivityChoiceOptionSchema).min(2),
});
export type ActivityPromptStep = z.infer<typeof ActivityPromptStepSchema>;

export const ActivityCheckpointSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  position: z.tuple([z.number().finite(), z.number().finite()]),
  radiusM: z.number().finite().positive(),
});
export type ActivityCheckpoint = z.infer<typeof ActivityCheckpointSchema>;

export const CampusActivityDefinitionSchema = z.object({
  id: CampusActivityIdSchema,
  title: z.string().min(1),
  category: CampusActivityCategorySchema,
  locationName: z.string().min(1),
  location: z.tuple([z.number().finite(), z.number().finite()]),
  entranceLocation: z.tuple([z.number().finite(), z.number().finite()]).optional(),
  interactionRadiusM: z.number().finite().positive(),
  durationSec: z.number().finite().positive(),
  rewardCredits: z.number().int().positive(),
  rewardBadgeId: z.string().min(1),
  rewardBadgeLabel: z.string().min(1),
  summary: z.string().min(1),
  peacefulOnly: z.literal(true),
  studyTopics: z.array(ActivityChoiceOptionSchema).min(1).optional(),
  prompts: z.array(ActivityPromptStepSchema).min(1).optional(),
  checkpoints: z.array(ActivityCheckpointSchema).min(1).optional(),
  timeLimitSec: z.number().finite().positive().optional(),
});
export type CampusActivityDefinition = z.infer<typeof CampusActivityDefinitionSchema>;

const RAW_CAMPUS_ACTIVITIES: CampusActivityDefinition[] = [
  {
    id: "act_seecs_lecture",
    title: "SEECS Algorithms Lecture",
    category: "class_attendance",
    locationName: "SEECS",
    location: [-24.9, 286.2],
    entranceLocation: [-24.9, 321.5],
    interactionRadiusM: 12,
    durationSec: 12,
    rewardCredits: 100,
    rewardBadgeId: "seecs_lecture_credit",
    rewardBadgeLabel: "SEECS Algorithms Lecture Credit",
    summary:
      "Attend a focused 12-second interactive Algorithms lecture at SEECS and respond to two classroom check-in prompts.",
    peacefulOnly: true,
    prompts: [
      {
        id: "seecs_prompt_graph_complexity",
        promptText:
          "The lecturer traces Dijkstra's shortest path on a Sector H-12 walkway graph with a binary heap. What is the complexity?",
        unlockAtFraction: 0.25,
        choices: [
          {
            id: "opt_dijkstra_elogv",
            label: "O((V + E) log V) with priority-queue relaxations",
            responseText:
              "Spot on. You log the priority-queue bound cleanly in your lecture notebook.",
            scoreBonus: 50,
          },
          {
            id: "opt_dijkstra_walkthrough",
            label: "Ask for a 5-node H-12 path trace on the whiteboard",
            responseText:
              "Helpful question. The lecturer steps through a quick plaza-to-SEECS path trace for the class.",
            scoreBonus: 35,
          },
        ],
      },
      {
        id: "seecs_prompt_lab_scheduling",
        promptText:
          "SEECS labs have overlapping reservation slots this afternoon. Which method maximizes non-overlapping sessions?",
        unlockAtFraction: 0.65,
        choices: [
          {
            id: "opt_greedy_earliest_finish",
            label: "Greedy interval scheduling sorted by earliest finish time",
            responseText:
              "Correct. Sorting by earliest finish time leaves maximum room for upcoming labs.",
            scoreBonus: 50,
          },
          {
            id: "opt_weighted_interval_dp",
            label: "Weighted interval dynamic programming for priority labs",
            responseText:
              "Sharp extension. Weighted interval DP handles priority lab tiers without conflicts.",
            scoreBonus: 45,
          },
        ],
      },
    ],
  },
  {
    id: "act_central_library_study",
    title: "NUST Central Library Research Study",
    category: "library_study",
    locationName: "NUST Central Library",
    location: [178.7, 311.2],
    entranceLocation: [212.4, 311.2],
    interactionRadiusM: 12,
    durationSec: 10,
    rewardCredits: 90,
    rewardBadgeId: "library_scholar_credit",
    rewardBadgeLabel: "NUST Central Library Scholar Credit",
    summary:
      "Select a research topic in the quiet reading stacks at NUST Central Library and complete a focused study session.",
    peacefulOnly: true,
    studyTopics: [
      {
        id: "gis_urban_mapping",
        label: "GIS Urban Mapping",
        responseText:
          "You review Islamabad Sector H-12 elevation contours, campus drainage lines, and pedestrian corridors.",
        scoreBonus: 40,
      },
      {
        id: "embedded_systems",
        label: "Embedded Systems",
        responseText:
          "You study deterministic microcontroller interrupt latency, PWM motor control, and sensor buses.",
        scoreBonus: 40,
      },
      {
        id: "south_asian_architecture",
        label: "South Asian Architecture",
        responseText:
          "You examine brick jali daylight louvers, shaded courtyard ventilation, and Islamabad civic modernism.",
        scoreBonus: 40,
      },
    ],
  },
  {
    id: "act_sports_complex_sprint",
    title: "Sports Complex Track & Court Challenge",
    category: "sports",
    locationName: "Sports Complex",
    location: [251.4, -8.9],
    entranceLocation: [216.5, -8.9],
    interactionRadiusM: 12,
    durationSec: 45,
    timeLimitSec: 45,
    rewardCredits: 120,
    rewardBadgeId: "athletics_token",
    rewardBadgeLabel: "Sports Complex Athletics Token",
    summary:
      "Complete a timed 3-checkpoint sprint and agility loop around the Sports Complex track and outdoor courts.",
    peacefulOnly: true,
    checkpoints: [
      {
        id: "sports_cp_north_turn",
        label: "North Track Turn",
        position: [251.4, -39.0],
        radiusM: 6.5,
      },
      {
        id: "sports_cp_east_courts",
        label: "East Court Baseline",
        position: [287.5, -8.9],
        radiusM: 6.5,
      },
      {
        id: "sports_cp_finish_gate",
        label: "Athletics Finish Line",
        position: [251.4, 21.5],
        radiusM: 6.5,
      },
    ],
  },
  {
    id: "act_club_noticeboard",
    title: "SADA & Concordia Student Club Drive",
    category: "student_club",
    locationName: "Concordia 1",
    location: [-21.8, -189.0],
    entranceLocation: [8.5, -189.0],
    interactionRadiusM: 12,
    durationSec: 8,
    rewardCredits: 85,
    rewardBadgeId: "club_organizer_credit",
    rewardBadgeLabel: "SADA & Concordia Club Organizer Credit",
    summary:
      "Set up a student society booth and poster noticeboard at Concordia 1 to recruit new members between lectures.",
    peacefulOnly: true,
    prompts: [
      {
        id: "club_booth_setup",
        promptText: "Which student society booth are you setting up beside the Concordia 1 noticeboard?",
        unlockAtFraction: 0,
        choices: [
          {
            id: "club_sada_sketch",
            label: "SADA Architecture & Urban Sketching Table",
            responseText:
              "You pin fresh isometric campus study prints and arrange drawing boards neatly along the booth.",
            scoreBonus: 40,
          },
          {
            id: "club_robotics_makers",
            label: "H-12 Robotics & Open-Source Makers Desk",
            responseText:
              "You align the rover showcase poster and clip clean workshop sign-up sheets to the board.",
            scoreBonus: 40,
          },
          {
            id: "club_concordia_literary",
            label: "Concordia Literary & Film Circle Board",
            responseText:
              "You mount the evening reading showcase poster and organize society pass sign-up cards.",
            scoreBonus: 40,
          },
        ],
      },
      {
        id: "club_poster_recruitment",
        promptText: "Students gather between classes near the noticeboard. How do you run the recruitment pitch?",
        unlockAtFraction: 0.45,
        choices: [
          {
            id: "pitch_live_demo",
            label: "Host a quick hands-on table demonstration",
            responseText:
              "Curious students crowd around the booth and sign up for the first semester meetup.",
            scoreBonus: 45,
          },
          {
            id: "pitch_schedule_tour",
            label: "Walk visitors through the semester project calendar",
            responseText:
              "Several freshmen note down the showcase dates and add their names to the society roster.",
            scoreBonus: 40,
          },
        ],
      },
    ],
  },
];

/**
 * Zod-validated catalog of all 4 playable peaceful Sector H-12 campus activities.
 */
export const CAMPUS_ACTIVITY_CATALOG: readonly CampusActivityDefinition[] = Object.freeze(
  z.array(CampusActivityDefinitionSchema).length(4).parse(RAW_CAMPUS_ACTIVITIES)
);

const ACTIVITY_BY_ID: ReadonlyMap<CampusActivityId, CampusActivityDefinition> = new Map(
  CAMPUS_ACTIVITY_CATALOG.map((activity) => [activity.id, activity])
);

const ACTIVITY_BY_BADGE_ID: ReadonlyMap<string, CampusActivityDefinition> = new Map(
  CAMPUS_ACTIVITY_CATALOG.map((activity) => [activity.rewardBadgeId, activity])
);

export function getCampusActivityById(activityId: string): CampusActivityDefinition | null {
  return ACTIVITY_BY_ID.get(activityId as CampusActivityId) ?? null;
}

export interface NearestCampusActivity {
  readonly activity: CampusActivityDefinition;
  readonly distanceM: number;
  readonly completed: boolean;
  readonly rewardAlreadyGranted: boolean;
}

export type ActivityRejectionReason =
  | "unknown_activity"
  | "activity_already_active"
  | "invalid_option"
  | "no_active_activity"
  | "no_active_prompt"
  | "invalid_choice_index";

export interface ActiveCampusActivitySnapshot {
  readonly activityId: CampusActivityId;
  readonly title: string;
  readonly category: CampusActivityCategory;
  readonly locationName: string;
  readonly location: readonly [number, number];
  readonly elapsedSec: number;
  readonly durationSec: number;
  readonly remainingTimeSec: number;
  readonly selectedOptionId: string | null;
  readonly selectedOptionLabel: string | null;
  readonly answeredPromptsCount: number;
  readonly totalPromptsCount: number;
  readonly pendingPrompt: ActivityPromptStep | null;
  readonly checkpointsCleared: number;
  readonly totalCheckpoints: number;
  readonly activeCheckpoint: ActivityCheckpoint | null;
  readonly score: number;
  readonly isReplay: boolean;
}

export interface CampusActivitiesSnapshot {
  readonly activeActivity: ActiveCampusActivitySnapshot | null;
  readonly completedIds: CampusActivityId[];
  readonly grantedRewardIds: string[];
  readonly totalCreditsEarned: number;
  readonly progressFraction: number;
  readonly statusMessage: string;
  readonly pendingPrompt: ActivityPromptStep | null;
  readonly bestSportsTimeSec: number | null;
  readonly lastCompletionScore: number | null;
  readonly completionCounts: Readonly<Record<CampusActivityId, number>>;
}

export type CampusActivityEventType =
  | "activity_started"
  | "activity_choice_submitted"
  | "activity_checkpoint_cleared"
  | "activity_completed"
  | "activity_failed"
  | "activity_cancelled";

export interface CampusActivityEvent {
  readonly type: CampusActivityEventType;
  readonly activityId: CampusActivityId;
  readonly message: string;
  readonly creditsAwarded?: number;
  readonly badgeAwarded?: string | null;
  readonly scoreAwarded?: number;
  readonly firstCompletion?: boolean;
  readonly checkpointIndex?: number;
}

export interface ActivityStartResult {
  readonly ok: boolean;
  readonly reason?: ActivityRejectionReason;
  readonly message: string;
  readonly snapshot: CampusActivitiesSnapshot;
}

export interface ActivityStepResult {
  readonly active: boolean;
  readonly completed: boolean;
  readonly failed: boolean;
  readonly firstCompletion: boolean;
  readonly creditsAwarded: number;
  readonly badgeAwarded: string | null;
  readonly scoreAwarded: number;
  readonly events: CampusActivityEvent[];
  readonly snapshot: CampusActivitiesSnapshot;
}

export interface ActivityChoiceResult {
  readonly ok: boolean;
  readonly reason?: ActivityRejectionReason;
  readonly message: string;
  readonly selectedOptionId?: string;
  readonly completed: boolean;
  readonly firstCompletion: boolean;
  readonly creditsAwarded: number;
  readonly badgeAwarded: string | null;
  readonly scoreAwarded: number;
  readonly events: CampusActivityEvent[];
  readonly snapshot: CampusActivitiesSnapshot;
}

export interface ActivityCancelResult {
  readonly cancelled: boolean;
  readonly cancelledActivityId: CampusActivityId | null;
  readonly snapshot: CampusActivitiesSnapshot;
}

export const CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION = 1 as const;

export const CampusActivitiesSavedStateSchema = z.object({
  schemaVersion: z.literal(CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION),
  completedIds: z.array(CampusActivityIdSchema),
  grantedRewardIds: z.array(z.string().min(1)),
  totalCreditsEarned: z.number().int().nonnegative(),
  completionCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
  bestSportsTimeSec: z.number().finite().nonnegative().nullable().optional(),
  selectedLibraryTopics: z.array(z.string().min(1)).optional(),
});
export type CampusActivitiesSavedState = z.infer<typeof CampusActivitiesSavedStateSchema>;

interface InternalActiveActivity {
  readonly definition: CampusActivityDefinition;
  elapsedSec: number;
  selectedOptionId: string | null;
  selectedOptionLabel: string | null;
  answeredPromptIds: string[];
  selectedChoiceIds: string[];
  checkpointsCleared: number;
  score: number;
  readonly isReplay: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function createEmptyCompletionCounts(): Record<CampusActivityId, number> {
  return {
    act_seecs_lecture: 0,
    act_central_library_study: 0,
    act_sports_complex_sprint: 0,
    act_club_noticeboard: 0,
  };
}

function getEffectivePrompts(def: CampusActivityDefinition): readonly ActivityPromptStep[] {
  if (def.prompts && def.prompts.length > 0) {
    return def.prompts;
  }
  if (def.studyTopics && def.studyTopics.length > 0) {
    return [
      {
        id: "library_topic_selection",
        promptText: "Choose a research topic for your NUST Central Library study session:",
        unlockAtFraction: 0,
        choices: def.studyTopics,
      },
    ];
  }
  return [];
}

function matchChoiceOption(
  choices: readonly ActivityChoiceOption[],
  optionId: string
): ActivityChoiceOption | null {
  const trimmed = optionId.trim();
  if (!trimmed) return null;
  const byId = choices.find((c) => c.id === trimmed);
  if (byId) return byId;
  const lowered = trimmed.toLowerCase();
  return choices.find((c) => c.label.toLowerCase() === lowered) ?? null;
}

/**
 * Deterministic manager for playable peaceful Sector H-12 campus activities.
 * Enforces single active activity gating, interactive prompt & timed checkpoint
 * completion, and an idempotent first-completion reward ledger across replays
 * and save/load cycles (M31-T01..T04, M36-T01..T03).
 */
export class CampusActivitiesManager {
  private active: InternalActiveActivity | null = null;
  private completedIds = new Set<CampusActivityId>();
  private grantedRewardIds = new Set<string>();
  private completionCounts: Record<CampusActivityId, number> = createEmptyCompletionCounts();
  private totalCreditsEarned = 0;
  private bestSportsTimeSec: number | null = null;
  private lastCompletionScore: number | null = null;
  private selectedLibraryTopics = new Set<string>();
  private lastProgressFraction = 0;
  private statusMessage = "Explore Sector H-12 campus landmarks to join peaceful university activities.";
  private listeners: Array<(event: CampusActivityEvent) => void> = [];

  public subscribe(listener: (event: CampusActivityEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((entry) => entry !== listener);
    };
  }

  private emit(event: CampusActivityEvent, collector?: CampusActivityEvent[]): void {
    collector?.push(event);
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  public hasCompletedActivity(activityId: CampusActivityId): boolean {
    return this.completedIds.has(activityId);
  }

  public hasGrantedReward(rewardBadgeId: string): boolean {
    return this.grantedRewardIds.has(rewardBadgeId);
  }

  /**
   * Returns the closest campus activity within `maxRangeM` (default 12 m) of (x, z),
   * or null if no campus activity is within range or inputs are non-finite.
   */
  public findNearestActivity(
    x: number,
    z: number,
    maxRangeM = 12
  ): NearestCampusActivity | null {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(maxRangeM) || maxRangeM < 0) {
      return null;
    }

    let nearest: NearestCampusActivity | null = null;
    for (const activity of CAMPUS_ACTIVITY_CATALOG) {
      const distCenter = Math.hypot(x - activity.location[0], z - activity.location[1]);
      const distEntrance = activity.entranceLocation
        ? Math.hypot(x - activity.entranceLocation[0], z - activity.entranceLocation[1])
        : distCenter;
      const dist = Math.min(distCenter, distEntrance);
      if (dist <= maxRangeM && (!nearest || dist < nearest.distanceM)) {
        nearest = {
          activity,
          distanceM: dist,
          completed: this.completedIds.has(activity.id),
          rewardAlreadyGranted: this.grantedRewardIds.has(activity.rewardBadgeId),
        };
      }
    }
    return nearest;
  }

  /**
   * Starts a playable campus activity. Rejects if another activity is already active,
   * if `activityId` is unknown, or if an invalid `optionId` is supplied.
   */
  public startActivity(activityId: string, optionId?: string): ActivityStartResult {
    const def = getCampusActivityById(activityId);
    if (!def) {
      return {
        ok: false,
        reason: "unknown_activity",
        message: `Unknown campus activity "${activityId}".`,
        snapshot: this.getSnapshot(),
      };
    }

    if (this.active !== null) {
      return {
        ok: false,
        reason: "activity_already_active",
        message: `Finish or cancel "${this.active.definition.title}" before starting "${def.title}".`,
        snapshot: this.getSnapshot(),
      };
    }

    const prompts = getEffectivePrompts(def);
    let selectedOptionId: string | null = null;
    let selectedOptionLabel: string | null = null;
    const answeredPromptIds: string[] = [];
    const selectedChoiceIds: string[] = [];
    let initialScore = 0;

    if (optionId !== undefined) {
      const firstPrompt = prompts[0];
      if (!firstPrompt) {
        return {
          ok: false,
          reason: "invalid_option",
          message: `"${def.title}" does not accept a startup option.`,
          snapshot: this.getSnapshot(),
        };
      }
      const matched = matchChoiceOption(firstPrompt.choices, optionId);
      if (!matched) {
        return {
          ok: false,
          reason: "invalid_option",
          message: `Invalid option "${optionId}" for "${def.title}".`,
          snapshot: this.getSnapshot(),
        };
      }
      selectedOptionId = matched.id;
      selectedOptionLabel = matched.label;
      answeredPromptIds.push(firstPrompt.id);
      selectedChoiceIds.push(matched.id);
      initialScore += matched.scoreBonus;
      if (def.id === "act_central_library_study") {
        this.selectedLibraryTopics.add(matched.id);
      }
    }

    const isReplay = this.completedIds.has(def.id);
    this.active = {
      definition: def,
      elapsedSec: 0,
      selectedOptionId,
      selectedOptionLabel,
      answeredPromptIds,
      selectedChoiceIds,
      checkpointsCleared: 0,
      score: initialScore,
      isReplay,
    };
    this.lastProgressFraction = this.computeActiveProgress();

    if (def.category === "sports") {
      const firstCp = def.checkpoints?.[0];
      this.statusMessage = firstCp
        ? `${def.title} started! Sprint to ${firstCp.label} (1/${def.checkpoints?.length ?? 3}).`
        : `${def.title} started!`;
    } else if (selectedOptionLabel) {
      this.statusMessage = `${def.title} started (${selectedOptionLabel}). Focus to complete the session.`;
    } else {
      this.statusMessage = `${def.title} started at ${def.locationName}.`;
    }

    this.emit({
      type: "activity_started",
      activityId: def.id,
      message: this.statusMessage,
    });

    return {
      ok: true,
      message: this.statusMessage,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Advances timed focus sessions (lecture/library/club) or spatial checkpoint
   * progression and live countdown timer for the Sports Complex sprint loop.
   */
  public advanceActivity(dt: number, playerX: number, playerZ: number): ActivityStepResult {
    const events: CampusActivityEvent[] = [];
    if (this.active === null) {
      return {
        active: false,
        completed: false,
        failed: false,
        firstCompletion: false,
        creditsAwarded: 0,
        badgeAwarded: null,
        scoreAwarded: 0,
        events,
        snapshot: this.getSnapshot(),
      };
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const active = this.active;
    const def = active.definition;

    if (def.category === "sports") {
      const checkpoints = def.checkpoints ?? [];
      const limitSec = def.timeLimitSec ?? def.durationSec;
      active.elapsedSec += safeDt;

      if (active.elapsedSec >= limitSec) {
        this.active = null;
        this.lastProgressFraction = 0;
        this.statusMessage = `${def.title} timer expired (${limitSec}s). Try the sprint loop again!`;
        this.emit(
          {
            type: "activity_failed",
            activityId: def.id,
            message: this.statusMessage,
          },
          events
        );
        return {
          active: false,
          completed: false,
          failed: true,
          firstCompletion: false,
          creditsAwarded: 0,
          badgeAwarded: null,
          scoreAwarded: 0,
          events,
          snapshot: this.getSnapshot(),
        };
      }

      if (Number.isFinite(playerX) && Number.isFinite(playerZ)) {
        const nextCp = checkpoints[active.checkpointsCleared];
        if (nextCp) {
          const dist = Math.hypot(playerX - nextCp.position[0], playerZ - nextCp.position[1]);
          if (dist <= nextCp.radiusM) {
            active.checkpointsCleared += 1;
            active.score += 100;
            this.lastProgressFraction = this.computeActiveProgress();

            this.emit(
              {
                type: "activity_checkpoint_cleared",
                activityId: def.id,
                message: `Cleared ${nextCp.label} (${active.checkpointsCleared}/${checkpoints.length}).`,
                checkpointIndex: active.checkpointsCleared,
              },
              events
            );

            if (active.checkpointsCleared >= checkpoints.length) {
              const remainingSec = Math.max(0, limitSec - active.elapsedSec);
              const timeBonus = Math.round(remainingSec * 10);
              active.score += timeBonus;
              if (
                this.bestSportsTimeSec === null ||
                active.elapsedSec < this.bestSportsTimeSec
              ) {
                this.bestSportsTimeSec = Number(active.elapsedSec.toFixed(2));
              }
              return this.finalizeActiveCompletion(events);
            }

            const upcomingCp = checkpoints[active.checkpointsCleared];
            this.statusMessage = upcomingCp
              ? `Cleared ${nextCp.label} (${active.checkpointsCleared}/${checkpoints.length}). Next: ${upcomingCp.label}.`
              : `Cleared ${nextCp.label}.`;
          }
        }
      }

      this.lastProgressFraction = this.computeActiveProgress();
      return {
        active: true,
        completed: false,
        failed: false,
        firstCompletion: false,
        creditsAwarded: 0,
        badgeAwarded: null,
        scoreAwarded: 0,
        events,
        snapshot: this.getSnapshot(),
      };
    }

    // Timed & interactive campus sessions (lecture, library study, club noticeboard)
    active.elapsedSec = Math.min(def.durationSec, active.elapsedSec + safeDt);
    this.lastProgressFraction = this.computeActiveProgress();

    const pendingPrompt = this.getPendingPrompt();
    if (active.elapsedSec >= def.durationSec && pendingPrompt === null) {
      return this.finalizeActiveCompletion(events);
    }

    if (pendingPrompt !== null) {
      this.statusMessage = pendingPrompt.promptText;
    } else {
      const remaining = Math.max(0, def.durationSec - active.elapsedSec);
      this.statusMessage = `${def.title} in progress (${remaining.toFixed(1)}s remaining).`;
    }

    return {
      active: true,
      completed: false,
      failed: false,
      firstCompletion: false,
      creditsAwarded: 0,
      badgeAwarded: null,
      scoreAwarded: 0,
      events,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Submits an interactive choice index for the active lecture, library study,
   * or student club activity prompt.
   */
  public submitActivityChoice(choiceIndex: number): ActivityChoiceResult {
    const events: CampusActivityEvent[] = [];
    if (this.active === null) {
      return {
        ok: false,
        reason: "no_active_activity",
        message: "No active campus activity to submit a choice for.",
        completed: false,
        firstCompletion: false,
        creditsAwarded: 0,
        badgeAwarded: null,
        scoreAwarded: 0,
        events,
        snapshot: this.getSnapshot(),
      };
    }

    const pendingPrompt = this.getPendingPrompt();
    if (!pendingPrompt) {
      return {
        ok: false,
        reason: "no_active_prompt",
        message: `"${this.active.definition.title}" has no pending choice prompt.`,
        completed: false,
        firstCompletion: false,
        creditsAwarded: 0,
        badgeAwarded: null,
        scoreAwarded: 0,
        events,
        snapshot: this.getSnapshot(),
      };
    }

    if (
      !Number.isInteger(choiceIndex) ||
      choiceIndex < 0 ||
      choiceIndex >= pendingPrompt.choices.length
    ) {
      return {
        ok: false,
        reason: "invalid_choice_index",
        message: `Choice index ${choiceIndex} is out of range [0..${pendingPrompt.choices.length - 1}].`,
        completed: false,
        firstCompletion: false,
        creditsAwarded: 0,
        badgeAwarded: null,
        scoreAwarded: 0,
        events,
        snapshot: this.getSnapshot(),
      };
    }

    const choice = pendingPrompt.choices[choiceIndex]!;
    const active = this.active;
    const def = active.definition;

    active.answeredPromptIds.push(pendingPrompt.id);
    active.selectedChoiceIds.push(choice.id);
    active.score += choice.scoreBonus;

    if (active.selectedOptionId === null) {
      active.selectedOptionId = choice.id;
      active.selectedOptionLabel = choice.label;
    }
    if (def.id === "act_central_library_study") {
      this.selectedLibraryTopics.add(choice.id);
    }

    this.statusMessage = choice.responseText;
    this.lastProgressFraction = this.computeActiveProgress();

    this.emit(
      {
        type: "activity_choice_submitted",
        activityId: def.id,
        message: choice.responseText,
      },
      events
    );

    if (active.elapsedSec >= def.durationSec && this.getPendingPrompt() === null) {
      const completion = this.finalizeActiveCompletion(events);
      return {
        ok: true,
        message: this.statusMessage,
        selectedOptionId: choice.id,
        completed: true,
        firstCompletion: completion.firstCompletion,
        creditsAwarded: completion.creditsAwarded,
        badgeAwarded: completion.badgeAwarded,
        scoreAwarded: completion.scoreAwarded,
        events,
        snapshot: completion.snapshot,
      };
    }

    return {
      ok: true,
      message: choice.responseText,
      selectedOptionId: choice.id,
      completed: false,
      firstCompletion: false,
      creditsAwarded: 0,
      badgeAwarded: null,
      scoreAwarded: 0,
      events,
      snapshot: this.getSnapshot(),
    };
  }

  /**
   * Cancels the currently active campus activity cleanly without altering
   * previously earned completions, badges, or credits.
   */
  public cancelActiveActivity(): ActivityCancelResult {
    if (this.active === null) {
      return {
        cancelled: false,
        cancelledActivityId: null,
        snapshot: this.getSnapshot(),
      };
    }

    const cancelledId = this.active.definition.id;
    const cancelledTitle = this.active.definition.title;
    this.active = null;
    this.lastProgressFraction = 0;
    this.statusMessage = `Cancelled ${cancelledTitle}.`;

    this.emit({
      type: "activity_cancelled",
      activityId: cancelledId,
      message: this.statusMessage,
    });

    return {
      cancelled: true,
      cancelledActivityId: cancelledId,
      snapshot: this.getSnapshot(),
    };
  }

  private getPendingPrompt(): ActivityPromptStep | null {
    if (this.active === null) return null;
    const prompts = getEffectivePrompts(this.active.definition);
    for (const prompt of prompts) {
      if (!this.active.answeredPromptIds.includes(prompt.id)) {
        return prompt;
      }
    }
    return null;
  }

  private computeActiveProgress(): number {
    if (this.active === null) {
      return this.lastProgressFraction;
    }
    const def = this.active.definition;
    if (def.category === "sports") {
      const total = Math.max(1, def.checkpoints?.length ?? 1);
      return clamp(this.active.checkpointsCleared / total, 0, 1);
    }

    const timeFrac = clamp(this.active.elapsedSec / def.durationSec, 0, 1);
    const prompts = getEffectivePrompts(def);
    if (prompts.length === 0) {
      return timeFrac;
    }

    const promptFrac = clamp(this.active.answeredPromptIds.length / prompts.length, 0, 1);
    if (def.category === "student_club") {
      return clamp(timeFrac * 0.5 + promptFrac * 0.5, 0, 1);
    }
    if (def.category === "library_study") {
      return clamp(timeFrac * 0.75 + promptFrac * 0.25, 0, 1);
    }
    return clamp(timeFrac * 0.7 + promptFrac * 0.3, 0, 1);
  }

  private finalizeActiveCompletion(events: CampusActivityEvent[]): ActivityStepResult {
    const active = this.active!;
    const def = active.definition;

    this.completedIds.add(def.id);
    this.completionCounts[def.id] = (this.completionCounts[def.id] ?? 0) + 1;

    const firstCompletion = !this.grantedRewardIds.has(def.rewardBadgeId);
    let creditsAwarded = 0;
    let badgeAwarded: string | null = null;

    if (firstCompletion) {
      this.grantedRewardIds.add(def.rewardBadgeId);
      this.totalCreditsEarned += def.rewardCredits;
      creditsAwarded = def.rewardCredits;
      badgeAwarded = def.rewardBadgeId;
    }

    const finalScore = Math.max(100, active.score + 100);
    this.lastCompletionScore = finalScore;
    this.active = null;
    this.lastProgressFraction = 1;

    this.statusMessage = firstCompletion
      ? `Completed ${def.title}! Earned +${creditsAwarded} CR and "${def.rewardBadgeId}" badge.`
      : `Practice replay complete: ${def.title} (Score ${finalScore}). First-completion reward already claimed.`;

    this.emit(
      {
        type: "activity_completed",
        activityId: def.id,
        message: this.statusMessage,
        creditsAwarded,
        badgeAwarded,
        scoreAwarded: finalScore,
        firstCompletion,
      },
      events
    );

    return {
      active: false,
      completed: true,
      failed: false,
      firstCompletion,
      creditsAwarded,
      badgeAwarded,
      scoreAwarded: finalScore,
      events,
      snapshot: this.getSnapshot(),
    };
  }

  public getSnapshot(): CampusActivitiesSnapshot {
    const pendingPrompt = this.getPendingPrompt();
    const active = this.active;
    let activeSnapshot: ActiveCampusActivitySnapshot | null = null;

    if (active !== null) {
      const def = active.definition;
      const prompts = getEffectivePrompts(def);
      const checkpoints = def.checkpoints ?? [];
      const limitSec = def.timeLimitSec ?? def.durationSec;
      activeSnapshot = {
        activityId: def.id,
        title: def.title,
        category: def.category,
        locationName: def.locationName,
        location: [def.location[0], def.location[1]],
        elapsedSec: active.elapsedSec,
        durationSec: def.durationSec,
        remainingTimeSec: Math.max(0, limitSec - active.elapsedSec),
        selectedOptionId: active.selectedOptionId,
        selectedOptionLabel: active.selectedOptionLabel,
        answeredPromptsCount: active.answeredPromptIds.length,
        totalPromptsCount: prompts.length,
        pendingPrompt,
        checkpointsCleared: active.checkpointsCleared,
        totalCheckpoints: checkpoints.length,
        activeCheckpoint:
          def.category === "sports"
            ? (checkpoints[active.checkpointsCleared] ?? null)
            : null,
        score: active.score,
        isReplay: active.isReplay,
      };
    }

    return {
      activeActivity: activeSnapshot,
      completedIds: Array.from(this.completedIds).sort(),
      grantedRewardIds: Array.from(this.grantedRewardIds).sort(),
      totalCreditsEarned: this.totalCreditsEarned,
      progressFraction: this.computeActiveProgress(),
      statusMessage: this.statusMessage,
      pendingPrompt,
      bestSportsTimeSec: this.bestSportsTimeSec,
      lastCompletionScore: this.lastCompletionScore,
      completionCounts: { ...this.completionCounts },
    };
  }

  /**
   * Serializes the idempotent completion and reward ledger for SaveSystem storage.
   */
  public exportState(): CampusActivitiesSavedState {
    return {
      schemaVersion: CAMPUS_ACTIVITIES_SAVE_SCHEMA_VERSION,
      completedIds: Array.from(this.completedIds).sort(),
      grantedRewardIds: Array.from(this.grantedRewardIds).sort(),
      totalCreditsEarned: this.totalCreditsEarned,
      completionCounts: { ...this.completionCounts },
      bestSportsTimeSec: this.bestSportsTimeSec,
      selectedLibraryTopics: Array.from(this.selectedLibraryTopics).sort(),
    };
  }

  /**
   * Restores saved completion and reward state with Zod validation and
   * idempotent reward ledger reconciliation (M36-T01, M36-T03).
   * Invalid payloads return false without mutating current state.
   */
  public importState(saved: unknown): boolean {
    const parsed = CampusActivitiesSavedStateSchema.safeParse(saved);
    if (!parsed.success) {
      return false;
    }

    const data = parsed.data;
    const nextCompleted = new Set<CampusActivityId>(data.completedIds);
    const nextGranted = new Set<string>();
    let ledgerCredits = 0;

    for (const rewardId of data.grantedRewardIds) {
      const def = ACTIVITY_BY_BADGE_ID.get(rewardId);
      if (def && !nextGranted.has(rewardId)) {
        nextGranted.add(rewardId);
        ledgerCredits += def.rewardCredits;
      }
    }

    const nextCounts = createEmptyCompletionCounts();
    for (const activity of CAMPUS_ACTIVITY_CATALOG) {
      const savedCount = data.completionCounts?.[activity.id] ?? 0;
      nextCounts[activity.id] = nextCompleted.has(activity.id)
        ? Math.max(1, savedCount)
        : savedCount;
    }

    this.active = null;
    this.completedIds = nextCompleted;
    this.grantedRewardIds = nextGranted;
    this.completionCounts = nextCounts;
    this.totalCreditsEarned = ledgerCredits;
    this.bestSportsTimeSec = data.bestSportsTimeSec ?? null;
    this.selectedLibraryTopics = new Set(data.selectedLibraryTopics ?? []);
    this.lastCompletionScore = null;
    this.lastProgressFraction = 0;
    this.statusMessage =
      nextCompleted.size > 0
        ? `Restored ${nextCompleted.size} completed campus activity record(s).`
        : "Explore Sector H-12 campus landmarks to join peaceful university activities.";

    return true;
  }
}
