import {
  MISSION_CATALOG,
  type MissionDef,
  type MissionObjective,
} from "@h12/content";

export type MissionStatus = "locked" | "available" | "active" | "completed";

export interface MissionEvent {
  type: "mission_started" | "objective_completed" | "mission_completed" | "mission_failed";
  missionId: string;
  missionTitle: string;
  objectiveTitle?: string;
  rewardCredits?: number;
  rewardUnlockId?: string;
  reason?: string;
}

export interface MissionProgressSnapshot {
  activeMissionId: string | null;
  activeObjectiveIndex: number;
  completedMissionIds: string[];
  objectiveTimerRemaining: number | null;
}

export class MissionManager {
  private readonly missions = new Map<string, MissionDef>();
  private completed = new Set<string>();
  private activeMissionId: string | null = null;
  private activeObjectiveIndex = 0;
  private objectiveTimerRemaining: number | null = null;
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

  public listMissions(): Array<{ mission: MissionDef; status: MissionStatus }> {
    const list: Array<{ mission: MissionDef; status: MissionStatus }> = [];
    for (const mission of this.missions.values()) {
      list.push({ mission, status: this.getStatus(mission.id) });
    }
    return list;
  }

  public getStatus(missionId: string): MissionStatus {
    const m = this.missions.get(missionId);
    if (!m) return "locked";
    if (this.activeMissionId === missionId) return "active";
    if (this.completed.has(missionId) && !m.repeatable) return "completed";
    const prereqsMet = m.prerequisites.every((p) => this.completed.has(p));
    return prereqsMet ? "available" : "locked";
  }

  public startMission(missionId: string): boolean {
    const status = this.getStatus(missionId);
    const mission = this.missions.get(missionId);
    if (!mission || status !== "available") {
      return false;
    }
    this.activeMissionId = missionId;
    this.activeObjectiveIndex = 0;
    this.objectiveTimerRemaining = mission.objectives[0]?.timeLimitSeconds ?? null;
    this.emit({
      type: "mission_started",
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveTitle: mission.objectives[0]?.title,
    });
    return true;
  }

  public abandonActiveMission(): void {
    if (!this.activeMissionId) return;
    const mission = this.missions.get(this.activeMissionId);
    this.activeMissionId = null;
    this.activeObjectiveIndex = 0;
    this.objectiveTimerRemaining = null;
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

  public getTimerRemaining(): number | null {
    return this.objectiveTimerRemaining;
  }

  public tick(
    dt: number,
    playerPos: [number, number, number],
    activeVehicleId: string | null
  ): void {
    const obj = this.getActiveObjective();
    const mission = this.getActiveMission();
    if (!obj || !mission) return;

    if (this.objectiveTimerRemaining !== null) {
      this.objectiveTimerRemaining -= dt;
      if (this.objectiveTimerRemaining <= 0) {
        const failedId = mission.id;
        const failedTitle = mission.title;
        this.activeMissionId = null;
        this.activeObjectiveIndex = 0;
        this.objectiveTimerRemaining = null;
        this.emit({
          type: "mission_failed",
          missionId: failedId,
          missionTitle: failedTitle,
          reason: "Time limit expired",
        });
        return;
      }
    }

    const dx = playerPos[0] - obj.targetPosition[0];
    const dz = playerPos[2] - obj.targetPosition[2];
    const dist = Math.hypot(dx, dz);

    if (obj.type === "reach_location" && dist <= obj.radiusM) {
      this.advanceObjective();
    } else if (
      obj.type === "enter_vehicle" &&
      activeVehicleId !== null &&
      (!obj.targetVehicleId || activeVehicleId === obj.targetVehicleId)
    ) {
      this.advanceObjective();
    }
  }

  public notifyNpcInteraction(npcId: string): boolean {
    const obj = this.getActiveObjective();
    if (obj && obj.type === "talk_npc" && obj.targetNpcId === npcId) {
      this.advanceObjective();
      return true;
    }
    return false;
  }

  public notifyPhotoCaptured(playerPos: [number, number, number]): boolean {
    const obj = this.getActiveObjective();
    if (!obj || obj.type !== "photo_capture") return false;
    const dist = Math.hypot(
      playerPos[0] - obj.targetPosition[0],
      playerPos[2] - obj.targetPosition[2]
    );
    if (dist <= obj.radiusM) {
      this.advanceObjective();
      return true;
    }
    return false;
  }

  private advanceObjective(): void {
    const mission = this.getActiveMission();
    if (!mission) return;
    const completedObj = mission.objectives[this.activeObjectiveIndex];
    this.activeObjectiveIndex += 1;

    if (this.activeObjectiveIndex >= mission.objectives.length) {
      this.completed.add(mission.id);
      this.activeMissionId = null;
      this.activeObjectiveIndex = 0;
      this.objectiveTimerRemaining = null;
      this.emit({
        type: "mission_completed",
        missionId: mission.id,
        missionTitle: mission.title,
        rewardCredits: mission.rewardCredits,
        rewardUnlockId: mission.rewardUnlockId,
      });
      return;
    }

    const nextObj = mission.objectives[this.activeObjectiveIndex];
    if (nextObj?.timeLimitSeconds) {
      this.objectiveTimerRemaining = nextObj.timeLimitSeconds;
    }
    this.emit({
      type: "objective_completed",
      missionId: mission.id,
      missionTitle: mission.title,
      objectiveTitle: completedObj?.title,
    });
  }

  public exportSnapshot(): MissionProgressSnapshot {
    return {
      activeMissionId: this.activeMissionId,
      activeObjectiveIndex: this.activeObjectiveIndex,
      completedMissionIds: Array.from(this.completed).sort(),
      objectiveTimerRemaining: this.objectiveTimerRemaining,
    };
  }

  public restoreSnapshot(snapshot: MissionProgressSnapshot): void {
    this.completed = new Set(snapshot.completedMissionIds.filter((id) => this.missions.has(id)));
    if (snapshot.activeMissionId && this.missions.has(snapshot.activeMissionId)) {
      const m = this.missions.get(snapshot.activeMissionId)!;
      this.activeMissionId = m.id;
      this.activeObjectiveIndex = Math.max(
        0,
        Math.min(snapshot.activeObjectiveIndex, m.objectives.length - 1)
      );
      this.objectiveTimerRemaining = snapshot.objectiveTimerRemaining;
    } else {
      this.activeMissionId = null;
      this.activeObjectiveIndex = 0;
      this.objectiveTimerRemaining = null;
    }
  }
}
