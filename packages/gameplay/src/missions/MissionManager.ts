import {
  LEGACY_MISSION_ID_ALIASES,
  MISSION_CATALOG,
  STORY_NPCS,
  VEHICLE_FIXTURE_SPECS,
  type DialogueMissionAction,
  type MissionDef,
  type MissionObjective,
  type StoryNpc,
} from "@h12/content";
import { isInActionArena } from "../arena/ActionArenaState";

export type MissionStatus =
  | "locked"
  | "available"
  | "offered"
  | "active"
  | "suspended"
  | "failed"
  | "completed"
  | "rewarded";

export type RelationshipTier = "warm" | "neutral" | "cool";

export interface MissionEvent {
  type:
    | "mission_offered"
    | "mission_declined"
    | "mission_started"
    | "mission_suspended"
    | "mission_resumed"
    | "mission_retried"
    | "objective_completed"
    | "mission_completed"
    | "mission_failed";
  missionId: string;
  missionTitle: string;
  objectiveId?: string;
  objectiveTitle?: string;
  rewardCredits?: number;
  rewardUnlockId?: string;
  rewardAlreadyClaimed?: boolean;
  worldConsequenceFlag?: string;
  reason?: string;
}

export interface MissionStartOptions {
  startTimedOption?: boolean;
  resumeFromCheckpoint?: boolean;
}

export interface MissionTickOptions {
  prevPlayerPos?: [number, number, number];
  activeVehicleClass?: string | null;
  paused?: boolean;
  inActionArena?: boolean;
}

export type PhotoRejectionReason =
  | "no_active_photo_objective"
  | "out_of_range"
  | "occluded"
  | "invalid_camera_forward"
  | "not_facing_subject";

export interface PhotoCaptureResult {
  accepted: boolean;
  reason?: PhotoRejectionReason;
  dotProduct?: number;
  distanceM?: number;
}

export type ArenaMissionEventType =
  | "sparring_completed"
  | "sparring_wave_cleared"
  | "pursuit_completed";

export interface ArenaEventOptions {
  inActionArena?: boolean;
  playerPos?: [number, number, number];
}

export type MissionGraphAuditIssueCode =
  | "duplicate_mission_id"
  | "duplicate_objective_id"
  | "missing_giver_npc"
  | "missing_target_npc"
  | "missing_target_vehicle"
  | "unknown_prerequisite"
  | "unsatisfiable_any_prerequisites"
  | "unreachable_mission"
  | "invalid_checkpoint_index"
  | "arena_isolation_violation"
  | "peaceful_campus_violation";

export interface MissionGraphAuditIssue {
  missionId: string;
  objectiveId?: string;
  code: MissionGraphAuditIssueCode;
  message: string;
}

export interface MissionGraphAuditResult {
  valid: boolean;
  missionCount: number;
  reachableMissionIds: string[];
  unreachableMissionIds: string[];
  issues: MissionGraphAuditIssue[];
}

export interface MissionProgressSnapshot {
  activeMissionId: string | null;
  activeObjectiveIndex: number;
  completedMissionIds: string[];
  objectiveTimerRemaining: number | null;
  rewardedMissionIds?: string[];
  relationships?: Record<string, number>;
  worldFlags?: string[];
  savedPhotoObjectiveIds?: string[];
  lastCheckpointIndex?: number;
  declinedMissionIds?: string[];
  activeTimedOption?: boolean;
  suspendedMissionId?: string | null;
  suspendedObjectiveIndex?: number;
  suspendedTimerRemaining?: number | null;
  suspendedCheckpointIndex?: number;
  suspendedTimedOption?: boolean;
  failedMissionId?: string | null;
  failedCheckpointIndex?: number;
  failedTimedOption?: boolean;
}

const DEFAULT_PHOTO_MIN_DOT = 0.55;
const RELATIONSHIP_MIN = -100;
const RELATIONSHIP_MAX = 100;
const RELATIONSHIP_WARM_THRESHOLD = 10;
const RELATIONSHIP_COOL_THRESHOLD = -10;

const VEHICLE_CLASS_BY_ID: ReadonlyMap<string, string> = new Map(
  VEHICLE_FIXTURE_SPECS.map((spec) => [spec.id, spec.vehicleClass])
);

function clampRelationship(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(RELATIONSHIP_MIN, Math.min(RELATIONSHIP_MAX, Math.trunc(value)));
}

function isFiniteVec3(vec: readonly [number, number, number] | undefined): vec is [number, number, number] {
  return (
    vec !== undefined &&
    Number.isFinite(vec[0]) &&
    Number.isFinite(vec[1]) &&
    Number.isFinite(vec[2])
  );
}

function cross2D(
  ox: number,
  oz: number,
  px: number,
  pz: number,
  qx: number,
  qz: number
): number {
  return (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
}

function pointOnSegment2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  px: number,
  pz: number
): boolean {
  const eps = 1e-9;
  return (
    px >= Math.min(ax, bx) - eps &&
    px <= Math.max(ax, bx) + eps &&
    pz >= Math.min(az, bz) - eps &&
    pz <= Math.max(az, bz) + eps
  );
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): boolean {
  const eps = 1e-9;
  const d1 = cross2D(ax, az, bx, bz, cx, cz);
  const d2 = cross2D(ax, az, bx, bz, dx, dz);
  const d3 = cross2D(cx, cz, dx, dz, ax, az);
  const d4 = cross2D(cx, cz, dx, dz, bx, bz);

  if (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  ) {
    return true;
  }
  if (Math.abs(d1) <= eps && pointOnSegment2D(ax, az, bx, bz, cx, cz)) return true;
  if (Math.abs(d2) <= eps && pointOnSegment2D(ax, az, bx, bz, dx, dz)) return true;
  if (Math.abs(d3) <= eps && pointOnSegment2D(cx, cz, dx, dz, ax, az)) return true;
  if (Math.abs(d4) <= eps && pointOnSegment2D(cx, cz, dx, dz, bx, bz)) return true;
  return false;
}

function segmentIntersectsCircle2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  radius: number
): boolean {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 1e-12) {
    return Math.hypot(ax - cx, az - cz) <= radius;
  }
  const t = Math.max(0, Math.min(1, ((cx - ax) * vx + (cz - az) * vz) / lenSq));
  const closestX = ax + t * vx;
  const closestZ = az + t * vz;
  return Math.hypot(closestX - cx, closestZ - cz) <= radius;
}

/**
 * Pure mission-graph verifier auditing prerequisites, reachability, cast/vehicle references,
 * checkpoint indices, and South Ring Quarry Arena isolation across the mission catalog.
 */
export function auditMissionGraph(
  catalog: readonly MissionDef[] = MISSION_CATALOG,
  cast: readonly StoryNpc[] = STORY_NPCS
): MissionGraphAuditResult {
  const issues: MissionGraphAuditIssue[] = [];
  const missionById = new Map<string, MissionDef>();
  const npcIds = new Set(cast.map((npc) => npc.id));

  for (const mission of catalog) {
    if (missionById.has(mission.id)) {
      issues.push({
        missionId: mission.id,
        code: "duplicate_mission_id",
        message: `Duplicate mission id "${mission.id}" in catalog.`,
      });
    } else {
      missionById.set(mission.id, mission);
    }
  }

  for (const mission of catalog) {
    if (!npcIds.has(mission.giverNpcId)) {
      issues.push({
        missionId: mission.id,
        code: "missing_giver_npc",
        message: `Mission "${mission.id}" references unknown giverNpcId "${mission.giverNpcId}".`,
      });
    }

    for (const prereqId of mission.prerequisites) {
      if (prereqId === mission.id || !missionById.has(prereqId)) {
        issues.push({
          missionId: mission.id,
          code: "unknown_prerequisite",
          message: `Mission "${mission.id}" has invalid prerequisite "${prereqId}".`,
        });
      }
    }

    const anyList = mission.anyPrerequisitesOf ?? [];
    const minAny = mission.minAnyPrerequisitesCount ?? 0;
    for (const prereqId of anyList) {
      if (prereqId === mission.id || !missionById.has(prereqId)) {
        issues.push({
          missionId: mission.id,
          code: "unknown_prerequisite",
          message: `Mission "${mission.id}" has invalid anyPrerequisitesOf entry "${prereqId}".`,
        });
      }
    }
    if (minAny > 0 && anyList.length < minAny) {
      issues.push({
        missionId: mission.id,
        code: "unsatisfiable_any_prerequisites",
        message: `Mission "${mission.id}" requires ${minAny} optional prerequisites but only lists ${anyList.length}.`,
      });
    }

    const seenObjectiveIds = new Set<string>();
    for (const obj of mission.objectives) {
      if (seenObjectiveIds.has(obj.id)) {
        issues.push({
          missionId: mission.id,
          objectiveId: obj.id,
          code: "duplicate_objective_id",
          message: `Mission "${mission.id}" contains duplicate objective id "${obj.id}".`,
        });
      } else {
        seenObjectiveIds.add(obj.id);
      }

      if (obj.targetNpcId && !npcIds.has(obj.targetNpcId)) {
        issues.push({
          missionId: mission.id,
          objectiveId: obj.id,
          code: "missing_target_npc",
          message: `Objective "${obj.id}" references unknown targetNpcId "${obj.targetNpcId}".`,
        });
      }

      if (obj.targetVehicleId && !VEHICLE_CLASS_BY_ID.has(obj.targetVehicleId)) {
        issues.push({
          missionId: mission.id,
          objectiveId: obj.id,
          code: "missing_target_vehicle",
          message: `Objective "${obj.id}" references unknown targetVehicleId "${obj.targetVehicleId}".`,
        });
      }

      if (
        obj.checkpointIndex !== undefined &&
        (obj.checkpointIndex < 0 || obj.checkpointIndex >= mission.objectives.length)
      ) {
        issues.push({
          missionId: mission.id,
          objectiveId: obj.id,
          code: "invalid_checkpoint_index",
          message: `Objective "${obj.id}" checkpointIndex ${obj.checkpointIndex} is outside [0..${mission.objectives.length - 1}].`,
        });
      }

      if (mission.locationPolicy === "action_arena" || obj.zonePolicy === "action_arena") {
        const [x, , z] = obj.targetPosition;
        const targetInside = isInActionArena(x, z);
        const segmentInside =
          obj.checkpointSegment === undefined ||
          (isInActionArena(obj.checkpointSegment[0], obj.checkpointSegment[1]) &&
            isInActionArena(obj.checkpointSegment[2], obj.checkpointSegment[3]));
        if (
          mission.locationPolicy === "action_arena" &&
          (obj.zonePolicy !== "action_arena" || !targetInside || !segmentInside)
        ) {
          issues.push({
            missionId: mission.id,
            objectiveId: obj.id,
            code: "arena_isolation_violation",
            message: `Action arena objective "${obj.id}" must stay strictly inside South Ring Quarry Arena bounds with zonePolicy="action_arena".`,
          });
        } else if (!targetInside || !segmentInside) {
          issues.push({
            missionId: mission.id,
            objectiveId: obj.id,
            code: "arena_isolation_violation",
            message: `Objective "${obj.id}" with zonePolicy="action_arena" lies outside South Ring Quarry Arena bounds.`,
          });
        }
      }

      if (mission.locationPolicy === "campus_peaceful") {
        if (obj.type === "arena_event" || obj.zonePolicy === "action_arena") {
          issues.push({
            missionId: mission.id,
            objectiveId: obj.id,
            code: "peaceful_campus_violation",
            message: `Peaceful campus mission "${mission.id}" cannot include action-arena objective "${obj.id}".`,
          });
        }
      }
    }
  }

  // Fixed-point reachability check to guarantee zero cycles or impossible prerequisite graphs
  const reachable = new Set<string>();
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const mission of catalog) {
      if (reachable.has(mission.id)) continue;
      const reqMet = mission.prerequisites.every((p) => reachable.has(p));
      if (!reqMet) continue;
      const minAny = mission.minAnyPrerequisitesCount ?? 0;
      const anyMet =
        !mission.anyPrerequisitesOf ||
        minAny <= 0 ||
        mission.anyPrerequisitesOf.filter((p) => reachable.has(p)).length >= minAny;
      if (anyMet) {
        reachable.add(mission.id);
        progressed = true;
      }
    }
  }

  const reachableMissionIds = catalog
    .filter((m) => reachable.has(m.id))
    .map((m) => m.id);
  const unreachableMissionIds = catalog
    .filter((m) => !reachable.has(m.id))
    .map((m) => m.id);

  for (const id of unreachableMissionIds) {
    issues.push({
      missionId: id,
      code: "unreachable_mission",
      message: `Mission "${id}" cannot be unlocked from initial game state due to unsatisfied or cyclic prerequisites.`,
    });
  }

  return {
    valid: issues.length === 0,
    missionCount: catalog.length,
    reachableMissionIds,
    unreachableMissionIds,
    issues,
  };
}

export class MissionManager {
  private readonly missions = new Map<string, MissionDef>();
  private completed = new Set<string>();
  private rewardedMissionIds = new Set<string>();
  private relationships = new Map<string, number>();
  private worldFlags = new Set<string>();
  private savedPhotoObjectiveIds = new Set<string>();
  private declinedMissionIds = new Set<string>();

  private activeMissionId: string | null = null;
  private activeObjectiveIndex = 0;
  private objectiveTimerRemaining: number | null = null;
  private lastCheckpointIndex = 0;
  private activeTimedOption = false;

  private offeredMissionId: string | null = null;

  private suspendedMissionId: string | null = null;
  private suspendedObjectiveIndex = 0;
  private suspendedTimerRemaining: number | null = null;
  private suspendedCheckpointIndex = 0;
  private suspendedTimedOption = false;

  private failedMissionId: string | null = null;
  private failedCheckpointIndex = 0;
  private failedTimedOption = false;

  private listeners: Array<(event: MissionEvent) => void> = [];

  constructor(catalog: readonly MissionDef[] = MISSION_CATALOG) {
    for (const m of catalog) {
      this.missions.set(m.id, m);
    }
  }

  public subscribe(listener: (event: MissionEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private emit(event: MissionEvent): void {
    for (const l of this.listeners) {
      l(event);
    }
  }

  public getMission(id: string): MissionDef | undefined {
    return this.missions.get(id);
  }

  public auditGraph(cast: readonly StoryNpc[] = STORY_NPCS): MissionGraphAuditResult {
    return auditMissionGraph(Array.from(this.missions.values()), cast);
  }

  public listMissions(): Array<{ mission: MissionDef; status: MissionStatus }> {
    const list: Array<{ mission: MissionDef; status: MissionStatus }> = [];
    for (const mission of this.missions.values()) {
      list.push({ mission, status: this.getStatus(mission.id) });
    }
    return list;
  }

  public isCompleted(missionId: string): boolean {
    return this.completed.has(missionId);
  }

  public isRewardClaimed(missionId: string): boolean {
    return this.rewardedMissionIds.has(missionId);
  }

  public hasDeclinedMission(missionId: string): boolean {
    return this.declinedMissionIds.has(missionId);
  }

  private arePrerequisitesMet(mission: MissionDef): boolean {
    const allRequiredMet = mission.prerequisites.every((p) => this.completed.has(p));
    if (!allRequiredMet) return false;
    const minAny = mission.minAnyPrerequisitesCount ?? 0;
    if (mission.anyPrerequisitesOf && minAny > 0) {
      const completedCount = mission.anyPrerequisitesOf.filter((p) =>
        this.completed.has(p)
      ).length;
      if (completedCount < minAny) {
        return false;
      }
    }
    return true;
  }

  public getDetailedStatus(missionId: string): MissionStatus {
    const m = this.missions.get(missionId);
    if (!m) return "locked";
    if (this.activeMissionId === missionId) return "active";
    if (this.suspendedMissionId === missionId) return "suspended";
    if (this.failedMissionId === missionId) return "failed";
    if (this.completed.has(missionId) && !m.repeatable) {
      return this.rewardedMissionIds.has(missionId) ? "rewarded" : "completed";
    }
    if (!this.arePrerequisitesMet(m)) {
      return "locked";
    }
    if (this.offeredMissionId === missionId) {
      return "offered";
    }
    return "available";
  }

  public getStatus(missionId: string): MissionStatus {
    const detailed = this.getDetailedStatus(missionId);
    if (detailed === "rewarded") {
      return "completed";
    }
    return detailed;
  }

  public offerMission(missionId: string): boolean {
    const mission = this.missions.get(missionId);
    if (!mission) return false;
    const detailed = this.getDetailedStatus(missionId);
    if (detailed !== "available" && detailed !== "failed" && detailed !== "offered") {
      return false;
    }
    this.offeredMissionId = missionId;
    this.emit({
      type: "mission_offered",
      missionId: mission.id,
      missionTitle: mission.title,
    });
    return true;
  }

  public declineMission(missionId: string): boolean {
    const mission = this.missions.get(missionId);
    if (!mission) return false;
    if (this.activeMissionId === missionId) return false;
    if (this.completed.has(missionId) && !mission.repeatable) return false;
    if (!this.arePrerequisitesMet(mission)) return false;
    if (this.offeredMissionId === missionId) {
      this.offeredMissionId = null;
    }
    this.declinedMissionIds.add(missionId);
    this.emit({
      type: "mission_declined",
      missionId: mission.id,
      missionTitle: mission.title,
      reason: "Declined by player",
    });
    return true;
  }

  private resolveObjectiveTimeLimit(
    objective: MissionObjective | undefined,
    timedOption: boolean
  ): number | null {
    if (!objective) return null;
    if (objective.timeLimitSeconds !== undefined) {
      return objective.timeLimitSeconds;
    }
    if (timedOption && objective.timedVariantLimitSeconds !== undefined) {
      return objective.timedVariantLimitSeconds;
    }
    return null;
  }

  private computeStartObjectiveIndex(
    mission: MissionDef,
    requestedIndex: number
  ): number {
    let idx = Math.max(0, Math.min(requestedIndex, mission.objectives.length - 1));

    // If starting fresh on a mission with previously approved photo viewpoints,
    // resume at the first remaining photo (or post-photo objective) so players
    // never lose approved viewpoints across abandon/reload.
    if (idx === 0) {
      const firstPhotoIdx = mission.objectives.findIndex((o) => o.type === "photo_capture");
      if (firstPhotoIdx >= 0) {
        const hasAnySavedPhoto = mission.objectives.some(
          (o) => o.type === "photo_capture" && this.savedPhotoObjectiveIds.has(o.id)
        );
        if (hasAnySavedPhoto) {
          idx = firstPhotoIdx;
        }
      }
    }

    while (
      idx < mission.objectives.length - 1 &&
      mission.objectives[idx]?.type === "photo_capture" &&
      this.savedPhotoObjectiveIds.has(mission.objectives[idx]!.id)
    ) {
      idx += 1;
    }
    return idx;
  }

  private computeCheckpointUpTo(mission: MissionDef, objectiveIndex: number): number {
    let checkpoint = 0;
    const limit = Math.min(objectiveIndex, mission.objectives.length - 1);
    for (let i = 0; i <= limit; i += 1) {
      const cp = mission.objectives[i]?.checkpointIndex;
      if (cp !== undefined) {
        checkpoint = Math.max(checkpoint, Math.min(cp, limit));
      }
    }
    return checkpoint;
  }

  public startMission(missionId: string, options?: MissionStartOptions): boolean {
    const detailed = this.getDetailedStatus(missionId);
    const mission = this.missions.get(missionId);
    if (
      !mission ||
      (detailed !== "available" &&
        detailed !== "offered" &&
        detailed !== "failed" &&
        detailed !== "suspended")
    ) {
      return false;
    }

    const timedOption =
      options?.startTimedOption !== undefined
        ? Boolean(options.startTimedOption)
        : detailed === "failed" && options?.resumeFromCheckpoint
          ? this.failedTimedOption
          : false;

    const requestedIndex =
      options?.resumeFromCheckpoint && this.failedMissionId === missionId
        ? this.failedCheckpointIndex
        : 0;

    const startIndex = this.computeStartObjectiveIndex(mission, requestedIndex);

    this.activeMissionId = missionId;
    this.activeObjectiveIndex = startIndex;
    this.activeTimedOption = timedOption;
    this.lastCheckpointIndex = Math.max(
      this.computeCheckpointUpTo(mission, startIndex),
      options?.resumeFromCheckpoint ? startIndex : 0
    );
    this.objectiveTimerRemaining = this.resolveObjectiveTimeLimit(
      mission.objectives[startIndex],
      this.activeTimedOption
    );

    this.offeredMissionId = null;
    if (this.failedMissionId === missionId) {
      this.failedMissionId = null;
      this.failedCheckpointIndex = 0;
      this.failedTimedOption = false;
    }
    if (this.suspendedMissionId === missionId) {
      this.suspendedMissionId = null;
      this.suspendedObjectiveIndex = 0;
      this.suspendedTimerRemaining = null;
      this.suspendedCheckpointIndex = 0;
      this.suspendedTimedOption = false;
    }
    this.declinedMissionIds.delete(missionId);

    const startObj = mission.objectives[startIndex];
    this.emit({
      type: "mission_started",
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveId: startObj?.id,
      objectiveTitle: startObj?.title,
    });
    return true;
  }

  public setActiveTimedOption(timed: boolean): void {
    this.activeTimedOption = timed;
    const obj = this.getActiveObjective();
    if (!obj) return;
    if (obj.timeLimitSeconds === undefined && obj.timedVariantLimitSeconds !== undefined) {
      this.objectiveTimerRemaining = timed ? obj.timedVariantLimitSeconds : null;
    }
  }

  public failActiveMission(reason = "Mission failed"): boolean {
    if (!this.activeMissionId) return false;
    const mission = this.missions.get(this.activeMissionId);
    if (!mission) {
      this.activeMissionId = null;
      this.activeObjectiveIndex = 0;
      this.objectiveTimerRemaining = null;
      return false;
    }

    const checkpoint = Math.max(
      0,
      Math.min(this.lastCheckpointIndex, mission.objectives.length - 1)
    );
    this.failedMissionId = mission.id;
    this.failedCheckpointIndex = checkpoint;
    this.failedTimedOption = this.activeTimedOption;

    this.activeMissionId = null;
    this.activeObjectiveIndex = 0;
    this.objectiveTimerRemaining = null;
    this.lastCheckpointIndex = 0;
    this.activeTimedOption = false;

    this.emit({
      type: "mission_failed",
      missionId: mission.id,
      missionTitle: mission.title,
      reason,
    });
    return true;
  }

  public retryActiveMission(): boolean {
    const targetId = this.activeMissionId ?? this.failedMissionId;
    if (!targetId) return false;
    const mission = this.missions.get(targetId);
    if (!mission) return false;

    const useFailed = this.activeMissionId === null && this.failedMissionId === targetId;
    const rawCheckpoint = useFailed ? this.failedCheckpointIndex : this.lastCheckpointIndex;
    const timedOption = useFailed ? this.failedTimedOption : this.activeTimedOption;

    const resumeIndex = this.computeStartObjectiveIndex(mission, rawCheckpoint);

    this.activeMissionId = mission.id;
    this.activeObjectiveIndex = resumeIndex;
    this.lastCheckpointIndex = Math.max(
      resumeIndex,
      this.computeCheckpointUpTo(mission, resumeIndex)
    );
    this.activeTimedOption = timedOption;
    this.objectiveTimerRemaining = this.resolveObjectiveTimeLimit(
      mission.objectives[resumeIndex],
      this.activeTimedOption
    );

    if (useFailed) {
      this.failedMissionId = null;
      this.failedCheckpointIndex = 0;
      this.failedTimedOption = false;
    }

    const obj = mission.objectives[resumeIndex];
    this.emit({
      type: "mission_retried",
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveId: obj?.id,
      objectiveTitle: obj?.title,
    });
    return true;
  }

  public suspendActiveMission(): boolean {
    if (!this.activeMissionId) return false;
    const mission = this.missions.get(this.activeMissionId);
    if (!mission) return false;

    this.suspendedMissionId = this.activeMissionId;
    this.suspendedObjectiveIndex = this.activeObjectiveIndex;
    this.suspendedTimerRemaining = this.objectiveTimerRemaining;
    this.suspendedCheckpointIndex = this.lastCheckpointIndex;
    this.suspendedTimedOption = this.activeTimedOption;

    this.activeMissionId = null;
    this.activeObjectiveIndex = 0;
    this.objectiveTimerRemaining = null;
    this.lastCheckpointIndex = 0;
    this.activeTimedOption = false;

    this.emit({
      type: "mission_suspended",
      missionId: mission.id,
      missionTitle: mission.title,
    });
    return true;
  }

  public resumeSuspendedMission(): boolean {
    if (!this.suspendedMissionId || this.activeMissionId !== null) return false;
    const mission = this.missions.get(this.suspendedMissionId);
    if (!mission) {
      this.suspendedMissionId = null;
      return false;
    }

    const clampedIdx = Math.max(
      0,
      Math.min(this.suspendedObjectiveIndex, mission.objectives.length - 1)
    );
    this.activeMissionId = mission.id;
    this.activeObjectiveIndex = clampedIdx;
    this.objectiveTimerRemaining = this.suspendedTimerRemaining;
    this.lastCheckpointIndex = Math.max(
      0,
      Math.min(this.suspendedCheckpointIndex, clampedIdx)
    );
    this.activeTimedOption = this.suspendedTimedOption;

    this.suspendedMissionId = null;
    this.suspendedObjectiveIndex = 0;
    this.suspendedTimerRemaining = null;
    this.suspendedCheckpointIndex = 0;
    this.suspendedTimedOption = false;

    const obj = mission.objectives[clampedIdx];
    this.emit({
      type: "mission_resumed",
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveId: obj?.id,
      objectiveTitle: obj?.title,
    });
    return true;
  }

  public abandonActiveMission(): void {
    if (!this.activeMissionId) return;
    const mission = this.missions.get(this.activeMissionId);
    if (this.offeredMissionId === this.activeMissionId) {
      this.offeredMissionId = null;
    }
    this.activeMissionId = null;
    this.activeObjectiveIndex = 0;
    this.objectiveTimerRemaining = null;
    this.lastCheckpointIndex = 0;
    this.activeTimedOption = false;
    if (mission) {
      this.emit({
        type: "mission_failed",
        missionId: mission.id,
        missionTitle: mission.title,
        reason: "Cancelled by player",
      });
    }
  }

  public getActiveMission(): MissionDef | null {
    return this.activeMissionId ? this.missions.get(this.activeMissionId) ?? null : null;
  }

  public getActiveObjective(): MissionObjective | null {
    const m = this.getActiveMission();
    if (!m) return null;
    return m.objectives[this.activeObjectiveIndex] ?? null;
  }

  public getActiveObjectiveIndex(): number {
    return this.activeObjectiveIndex;
  }

  public getLastCheckpointIndex(): number {
    return this.failedMissionId !== null ? this.failedCheckpointIndex : this.lastCheckpointIndex;
  }

  public getTimerRemaining(): number | null {
    return this.objectiveTimerRemaining;
  }

  public getSavedPhotoObjectiveIds(): string[] {
    return Array.from(this.savedPhotoObjectiveIds).sort();
  }

  public getRelationship(npcId: string): number {
    return this.relationships.get(npcId) ?? 0;
  }

  public getRelationshipTier(npcId: string): RelationshipTier {
    const score = this.getRelationship(npcId);
    if (score >= RELATIONSHIP_WARM_THRESHOLD) return "warm";
    if (score <= RELATIONSHIP_COOL_THRESHOLD) return "cool";
    return "neutral";
  }

  public hasWorldFlag(flag: string): boolean {
    return this.worldFlags.has(flag);
  }

  public setWorldFlag(flag: string): void {
    const trimmed = flag.trim();
    if (trimmed.length > 0) {
      this.worldFlags.add(trimmed);
    }
  }

  public getWorldFlags(): string[] {
    return Array.from(this.worldFlags).sort();
  }

  public recordDialogueChoice(
    npcId: string,
    choiceId: string,
    relationshipDelta: number,
    worldFlag?: string,
    missionAction?: DialogueMissionAction
  ): boolean {
    const prev = this.relationships.get(npcId) ?? 0;
    this.relationships.set(npcId, clampRelationship(prev + relationshipDelta));

    if (worldFlag && worldFlag.trim().length > 0) {
      this.worldFlags.add(worldFlag.trim());
    }

    if (
      missionAction === "accept_timed" ||
      choiceId === "accept_timed" ||
      choiceId === "tariq_accept_timed"
    ) {
      this.setActiveTimedOption(true);
    } else if (
      missionAction === "accept_untimed" ||
      choiceId === "accept_untimed" ||
      choiceId === "tariq_accept_untimed"
    ) {
      this.setActiveTimedOption(false);
    }

    if (missionAction === "decline" && this.offeredMissionId) {
      this.declineMission(this.offeredMissionId);
    }

    const obj = this.getActiveObjective();
    if (!obj) return true;

    const isDeclineSparring =
      missionAction === "decline_sparring" ||
      choiceId === "decline_sparring" ||
      choiceId === "faraz_decline_sparring" ||
      worldFlag === "declined_south_ring_sparring";

    if (
      isDeclineSparring &&
      obj.type === "arena_event" &&
      obj.allowsDecline &&
      (!obj.targetNpcId || obj.targetNpcId === npcId)
    ) {
      this.worldFlags.add(worldFlag?.trim() || "declined_south_ring_sparring");
      this.advanceObjective();
      return true;
    }

    if (obj.type === "choice_branch" && (!obj.targetNpcId || obj.targetNpcId === npcId)) {
      const acceptedOptions = obj.choiceOptions;
      const matchesOption =
        !acceptedOptions ||
        acceptedOptions.length === 0 ||
        acceptedOptions.includes(choiceId) ||
        (worldFlag !== undefined && acceptedOptions.includes(worldFlag)) ||
        (missionAction !== undefined && acceptedOptions.includes(missionAction));

      if (matchesOption) {
        this.advanceObjective();
      }
    }

    return true;
  }

  public notifyArenaEvent(
    eventType: ArenaMissionEventType,
    options?: ArenaEventOptions
  ): boolean {
    if (options?.inActionArena === false) {
      return false;
    }
    if (
      options?.playerPos !== undefined &&
      (!isFiniteVec3(options.playerPos) ||
        !isInActionArena(options.playerPos[0], options.playerPos[2]))
    ) {
      return false;
    }
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj || obj.type !== "arena_event") {
      return false;
    }
    if (mission.locationPolicy !== "action_arena" && obj.zonePolicy !== "action_arena") {
      return false;
    }
    if (eventType === "sparring_completed" || eventType === "sparring_wave_cleared") {
      this.worldFlags.add("faraz_south_ring_sparring_completed");
    }
    this.advanceObjective();
    return true;
  }

  public declineOptionalArenaEvent(worldFlag = "declined_south_ring_sparring"): boolean {
    const obj = this.getActiveObjective();
    if (!obj || obj.type !== "arena_event" || !obj.allowsDecline) {
      return false;
    }
    this.setWorldFlag(worldFlag);
    this.advanceObjective();
    return true;
  }

  public skipActivePresentation(): boolean {
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj) return false;
    if (!mission.allowsSkipPresentation && !obj.allowsSkip) {
      return false;
    }
    if (obj.allowsSkip || obj.type === "choice_branch") {
      this.worldFlags.add("showcase_presentation_skipped");
      this.advanceObjective();
      return true;
    }
    return false;
  }

  private resolveVehicleClass(
    activeVehicleId: string | null,
    explicitClass?: string | null
  ): string | null {
    if (explicitClass && explicitClass.trim().length > 0) {
      return explicitClass;
    }
    if (!activeVehicleId) return null;
    return VEHICLE_CLASS_BY_ID.get(activeVehicleId) ?? null;
  }

  private matchesVehicleRequirement(
    obj: MissionObjective,
    activeVehicleId: string | null,
    vehicleClass: string | null
  ): boolean {
    if (obj.requiresOnFoot) {
      return activeVehicleId === null;
    }
    if (obj.targetVehicleId) {
      if (activeVehicleId !== obj.targetVehicleId) return false;
    }
    if (obj.requiredVehicleClass) {
      if (activeVehicleId === null) return false;
      if (obj.requiredVehicleClass !== "any" && vehicleClass !== obj.requiredVehicleClass) {
        return false;
      }
    }
    return true;
  }

  public tick(
    dt: number,
    playerPos: [number, number, number],
    activeVehicleId: string | null,
    options?: MissionTickOptions
  ): void {
    const obj = this.getActiveObjective();
    const mission = this.getActiveMission();
    if (!obj || !mission) return;

    if (options?.paused === true) {
      return;
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;

    if (this.objectiveTimerRemaining !== null) {
      this.objectiveTimerRemaining -= safeDt;
      if (this.objectiveTimerRemaining <= 0) {
        this.failActiveMission("Time limit expired");
        return;
      }
    }

    if (!isFiniteVec3(playerPos)) {
      return;
    }

    if (obj.zonePolicy === "action_arena") {
      if (options?.inActionArena === false) {
        return;
      }
      const posInArena =
        isInActionArena(playerPos[0], playerPos[2]) ||
        (isFiniteVec3(options?.prevPlayerPos) &&
          isInActionArena(options.prevPlayerPos[0], options.prevPlayerPos[2]));
      if (!posInArena) {
        return;
      }
    }

    const vehicleClass = this.resolveVehicleClass(activeVehicleId, options?.activeVehicleClass);

    if (obj.type === "enter_vehicle") {
      if (
        activeVehicleId !== null &&
        this.matchesVehicleRequirement(obj, activeVehicleId, vehicleClass)
      ) {
        this.advanceObjective();
      }
      return;
    }

    if (obj.type === "reach_location" || obj.type === "checkpoint_sequence") {
      if (!this.matchesVehicleRequirement(obj, activeVehicleId, vehicleClass)) {
        return;
      }

      const tx = obj.targetPosition[0];
      const tz = obj.targetPosition[2];
      const dist = Math.hypot(playerPos[0] - tx, playerPos[2] - tz);
      let crossed = dist <= obj.radiusM;

      if (!crossed && isFiniteVec3(options?.prevPlayerPos)) {
        const prev = options.prevPlayerPos;
        if (segmentIntersectsCircle2D(prev[0], prev[2], playerPos[0], playerPos[2], tx, tz, obj.radiusM)) {
          crossed = true;
        } else if (obj.checkpointSegment) {
          const [x1, z1, x2, z2] = obj.checkpointSegment;
          if (segmentsIntersect2D(prev[0], prev[2], playerPos[0], playerPos[2], x1, z1, x2, z2)) {
            crossed = true;
          }
        }
      }

      if (crossed) {
        this.advanceObjective();
      }
    }
  }

  public notifyNpcInteraction(
    npcId: string,
    options?: { inActionArena?: boolean }
  ): boolean {
    const obj = this.getActiveObjective();
    if (!obj || obj.type !== "talk_npc" || obj.targetNpcId !== npcId) {
      return false;
    }
    if (obj.zonePolicy === "action_arena" && options?.inActionArena === false) {
      return false;
    }
    this.advanceObjective();
    return true;
  }

  public validateAndNotifyPhotoCaptured(
    playerPos: [number, number, number],
    cameraForward?: [number, number, number],
    occluded?: boolean
  ): PhotoCaptureResult {
    const obj = this.getActiveObjective();
    if (!obj || obj.type !== "photo_capture") {
      return { accepted: false, reason: "no_active_photo_objective" };
    }

    if (!isFiniteVec3(playerPos)) {
      return { accepted: false, reason: "out_of_range" };
    }

    const dist = Math.hypot(
      playerPos[0] - obj.targetPosition[0],
      playerPos[2] - obj.targetPosition[2]
    );
    if (!Number.isFinite(dist) || dist > obj.radiusM) {
      return { accepted: false, reason: "out_of_range", distanceM: dist };
    }

    if (occluded === true) {
      return { accepted: false, reason: "occluded", distanceM: dist };
    }

    let dotProduct: number | undefined;
    if (cameraForward !== undefined && obj.photoFacingTarget !== undefined) {
      if (!isFiniteVec3(cameraForward)) {
        return { accepted: false, reason: "invalid_camera_forward", distanceM: dist };
      }
      const fwdLen = Math.hypot(cameraForward[0], cameraForward[1], cameraForward[2]);
      if (fwdLen <= 1e-6) {
        return { accepted: false, reason: "invalid_camera_forward", distanceM: dist };
      }
      const fx = cameraForward[0] / fwdLen;
      const fy = cameraForward[1] / fwdLen;
      const fz = cameraForward[2] / fwdLen;

      const toX = obj.photoFacingTarget[0] - playerPos[0];
      const toY = obj.photoFacingTarget[1] - playerPos[1];
      const toZ = obj.photoFacingTarget[2] - playerPos[2];
      const toLen = Math.hypot(toX, toY, toZ);

      if (toLen <= 1e-6) {
        dotProduct = 1;
      } else {
        dotProduct = (fx * toX + fy * toY + fz * toZ) / toLen;
        const minDot = obj.photoMinDot ?? DEFAULT_PHOTO_MIN_DOT;
        if (dotProduct < minDot) {
          return {
            accepted: false,
            reason: "not_facing_subject",
            dotProduct,
            distanceM: dist,
          };
        }
      }
    }

    this.savedPhotoObjectiveIds.add(obj.id);
    this.advanceObjective();
    return { accepted: true, dotProduct, distanceM: dist };
  }

  public notifyPhotoCaptured(
    playerPos: [number, number, number],
    cameraForward?: [number, number, number],
    occluded?: boolean
  ): boolean {
    return this.validateAndNotifyPhotoCaptured(playerPos, cameraForward, occluded).accepted;
  }

  private advanceObjective(): void {
    const mission = this.getActiveMission();
    if (!mission) return;
    const completedObj = mission.objectives[this.activeObjectiveIndex];
    this.activeObjectiveIndex += 1;

    while (
      this.activeObjectiveIndex < mission.objectives.length &&
      mission.objectives[this.activeObjectiveIndex]?.type === "photo_capture" &&
      this.savedPhotoObjectiveIds.has(mission.objectives[this.activeObjectiveIndex]!.id)
    ) {
      this.activeObjectiveIndex += 1;
    }

    if (this.activeObjectiveIndex >= mission.objectives.length) {
      const alreadyRewarded = this.rewardedMissionIds.has(mission.id);
      if (!alreadyRewarded) {
        this.rewardedMissionIds.add(mission.id);
      }
      if (mission.worldConsequenceFlag) {
        this.worldFlags.add(mission.worldConsequenceFlag);
      }
      this.completed.add(mission.id);
      this.activeMissionId = null;
      this.activeObjectiveIndex = 0;
      this.objectiveTimerRemaining = null;
      this.lastCheckpointIndex = 0;
      this.activeTimedOption = false;
      if (this.failedMissionId === mission.id) {
        this.failedMissionId = null;
        this.failedCheckpointIndex = 0;
        this.failedTimedOption = false;
      }
      if (this.suspendedMissionId === mission.id) {
        this.suspendedMissionId = null;
      }

      this.emit({
        type: "mission_completed",
        missionId: mission.id,
        missionTitle: mission.title,
        rewardCredits: alreadyRewarded ? undefined : mission.rewardCredits,
        rewardUnlockId: alreadyRewarded ? undefined : mission.rewardUnlockId,
        rewardAlreadyClaimed: alreadyRewarded,
        worldConsequenceFlag: mission.worldConsequenceFlag,
      });
      return;
    }

    const nextObj = mission.objectives[this.activeObjectiveIndex];
    if (nextObj?.checkpointIndex !== undefined) {
      this.lastCheckpointIndex = Math.max(
        this.lastCheckpointIndex,
        Math.min(nextObj.checkpointIndex, this.activeObjectiveIndex)
      );
    }

    const nextTimer = this.resolveObjectiveTimeLimit(nextObj, this.activeTimedOption);
    this.objectiveTimerRemaining = nextTimer;

    this.emit({
      type: "objective_completed",
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveId: completedObj?.id,
      objectiveTitle: completedObj?.title,
    });
  }

  public exportSnapshot(): MissionProgressSnapshot {
    const relationshipsObj: Record<string, number> = {};
    for (const [npcId, score] of Array.from(this.relationships.entries()).sort(([a], [b]) =>
      a.localeCompare(b)
    )) {
      relationshipsObj[npcId] = score;
    }

    return {
      activeMissionId: this.activeMissionId,
      activeObjectiveIndex: this.activeObjectiveIndex,
      completedMissionIds: Array.from(this.completed).sort(),
      objectiveTimerRemaining: this.objectiveTimerRemaining,
      rewardedMissionIds: Array.from(this.rewardedMissionIds).sort(),
      relationships: relationshipsObj,
      worldFlags: Array.from(this.worldFlags).sort(),
      savedPhotoObjectiveIds: Array.from(this.savedPhotoObjectiveIds).sort(),
      lastCheckpointIndex: this.lastCheckpointIndex,
      declinedMissionIds: Array.from(this.declinedMissionIds).sort(),
      activeTimedOption: this.activeTimedOption,
      suspendedMissionId: this.suspendedMissionId,
      suspendedObjectiveIndex: this.suspendedObjectiveIndex,
      suspendedTimerRemaining: this.suspendedTimerRemaining,
      suspendedCheckpointIndex: this.suspendedCheckpointIndex,
      suspendedTimedOption: this.suspendedTimedOption,
      failedMissionId: this.failedMissionId,
      failedCheckpointIndex: this.failedCheckpointIndex,
      failedTimedOption: this.failedTimedOption,
    };
  }

  private resolveSavedMissionId(rawId: string): string | null {
    if (this.missions.has(rawId)) return rawId;
    const mapped = LEGACY_MISSION_ID_ALIASES[rawId];
    if (mapped && this.missions.has(mapped)) return mapped;
    return null;
  }

  public restoreSnapshot(snapshot: MissionProgressSnapshot): void {
    const migratedCompleted = new Set<string>();
    for (const rawId of snapshot.completedMissionIds) {
      const resolved = this.resolveSavedMissionId(rawId);
      if (resolved) {
        migratedCompleted.add(resolved);
      }
    }
    this.completed = migratedCompleted;

    const migratedRewarded = new Set<string>();
    if (snapshot.rewardedMissionIds !== undefined) {
      for (const rawId of snapshot.rewardedMissionIds) {
        const resolved = this.resolveSavedMissionId(rawId);
        if (resolved) {
          migratedRewarded.add(resolved);
        }
      }
    } else {
      // Legacy saves without rewardedMissionIds must treat completed missions as
      // already rewarded so reload cannot duplicate credit or outfit grants (A51).
      for (const id of this.completed) {
        migratedRewarded.add(id);
      }
    }
    this.rewardedMissionIds = migratedRewarded;

    this.relationships = new Map<string, number>();
    if (snapshot.relationships) {
      for (const [npcId, val] of Object.entries(snapshot.relationships)) {
        if (typeof val === "number" && Number.isFinite(val)) {
          this.relationships.set(npcId, clampRelationship(val));
        }
      }
    }

    this.worldFlags = new Set<string>();
    if (snapshot.worldFlags) {
      for (const flag of snapshot.worldFlags) {
        if (typeof flag === "string" && flag.trim().length > 0) {
          this.worldFlags.add(flag.trim());
        }
      }
    } else {
      for (const id of this.completed) {
        const m = this.missions.get(id);
        if (m?.worldConsequenceFlag) {
          this.worldFlags.add(m.worldConsequenceFlag);
        }
      }
    }

    this.savedPhotoObjectiveIds = new Set<string>();
    if (snapshot.savedPhotoObjectiveIds) {
      for (const objId of snapshot.savedPhotoObjectiveIds) {
        if (typeof objId === "string" && objId.trim().length > 0) {
          this.savedPhotoObjectiveIds.add(objId.trim());
        }
      }
    }

    this.declinedMissionIds = new Set<string>();
    if (snapshot.declinedMissionIds) {
      for (const rawId of snapshot.declinedMissionIds) {
        const resolved = this.resolveSavedMissionId(rawId);
        if (resolved) {
          this.declinedMissionIds.add(resolved);
        }
      }
    }

    this.offeredMissionId = null;

    const resolvedActiveId = snapshot.activeMissionId
      ? this.resolveSavedMissionId(snapshot.activeMissionId)
      : null;

    if (resolvedActiveId) {
      const m = this.missions.get(resolvedActiveId)!;
      if (this.completed.has(m.id) && !m.repeatable) {
        this.activeMissionId = null;
        this.activeObjectiveIndex = 0;
        this.objectiveTimerRemaining = null;
        this.lastCheckpointIndex = 0;
        this.activeTimedOption = false;
      } else {
        const safeIdx = Number.isFinite(snapshot.activeObjectiveIndex)
          ? Math.max(0, Math.min(Math.trunc(snapshot.activeObjectiveIndex), m.objectives.length - 1))
          : 0;
        this.activeMissionId = m.id;
        this.activeObjectiveIndex = safeIdx;
        this.objectiveTimerRemaining =
          typeof snapshot.objectiveTimerRemaining === "number" &&
          Number.isFinite(snapshot.objectiveTimerRemaining) &&
          snapshot.objectiveTimerRemaining > 0
            ? snapshot.objectiveTimerRemaining
            : null;
        const savedCheckpoint =
          typeof snapshot.lastCheckpointIndex === "number" &&
          Number.isFinite(snapshot.lastCheckpointIndex)
            ? Math.trunc(snapshot.lastCheckpointIndex)
            : 0;
        this.lastCheckpointIndex = Math.max(
          0,
          Math.min(
            Math.max(savedCheckpoint, this.computeCheckpointUpTo(m, safeIdx)),
            safeIdx
          )
        );
        this.activeTimedOption = Boolean(snapshot.activeTimedOption);
      }
    } else {
      this.activeMissionId = null;
      this.activeObjectiveIndex = 0;
      this.objectiveTimerRemaining = null;
      this.lastCheckpointIndex = 0;
      this.activeTimedOption = false;
    }

    const resolvedSuspendedId = snapshot.suspendedMissionId
      ? this.resolveSavedMissionId(snapshot.suspendedMissionId)
      : null;
    if (
      resolvedSuspendedId &&
      resolvedSuspendedId !== this.activeMissionId &&
      (!this.completed.has(resolvedSuspendedId) || this.missions.get(resolvedSuspendedId)!.repeatable)
    ) {
      const sm = this.missions.get(resolvedSuspendedId)!;
      const safeIdx =
        typeof snapshot.suspendedObjectiveIndex === "number" &&
        Number.isFinite(snapshot.suspendedObjectiveIndex)
          ? Math.max(
              0,
              Math.min(Math.trunc(snapshot.suspendedObjectiveIndex), sm.objectives.length - 1)
            )
          : 0;
      this.suspendedMissionId = sm.id;
      this.suspendedObjectiveIndex = safeIdx;
      this.suspendedTimerRemaining =
        typeof snapshot.suspendedTimerRemaining === "number" &&
        Number.isFinite(snapshot.suspendedTimerRemaining) &&
        snapshot.suspendedTimerRemaining > 0
          ? snapshot.suspendedTimerRemaining
          : null;
      this.suspendedCheckpointIndex =
        typeof snapshot.suspendedCheckpointIndex === "number" &&
        Number.isFinite(snapshot.suspendedCheckpointIndex)
          ? Math.max(0, Math.min(Math.trunc(snapshot.suspendedCheckpointIndex), safeIdx))
          : 0;
      this.suspendedTimedOption = Boolean(snapshot.suspendedTimedOption);
    } else {
      this.suspendedMissionId = null;
      this.suspendedObjectiveIndex = 0;
      this.suspendedTimerRemaining = null;
      this.suspendedCheckpointIndex = 0;
      this.suspendedTimedOption = false;
    }

    const resolvedFailedId = snapshot.failedMissionId
      ? this.resolveSavedMissionId(snapshot.failedMissionId)
      : null;
    if (
      resolvedFailedId &&
      resolvedFailedId !== this.activeMissionId &&
      (!this.completed.has(resolvedFailedId) || this.missions.get(resolvedFailedId)!.repeatable)
    ) {
      const fm = this.missions.get(resolvedFailedId)!;
      const safeCp =
        typeof snapshot.failedCheckpointIndex === "number" &&
        Number.isFinite(snapshot.failedCheckpointIndex)
          ? Math.max(
              0,
              Math.min(Math.trunc(snapshot.failedCheckpointIndex), fm.objectives.length - 1)
            )
          : 0;
      this.failedMissionId = fm.id;
      this.failedCheckpointIndex = safeCp;
      this.failedTimedOption = Boolean(snapshot.failedTimedOption);
    } else {
      this.failedMissionId = null;
      this.failedCheckpointIndex = 0;
      this.failedTimedOption = false;
    }
  }
}
