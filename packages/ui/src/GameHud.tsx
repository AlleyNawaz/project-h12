"use client";

import type { H12WorldData, MissionDef, MissionObjective, StoryNpc } from "@h12/content";
import {
  ACTION_ARENA_ENTRY,
  type ArenaSnapshot,
  type AtmosphereState,
  type EconomyStateSnapshot,
  type NotificationCategory,
  type OccupancySnapshot,
  type PlayerVitalsSnapshot,
  type ZoneKind,
} from "@h12/gameplay";
import { Minimap } from "./Minimap";

const ARENA_FAST_TRAVEL_LABEL = "South Ring Quarry Arena (Fictional)";

export interface HudTelemetryData {
  backend: string;
  adapterInfo: string;
  fps: number;
  frameMsP50: number;
  frameMsP95: number;
  frameMsP99: number;
  physicsMs: number;
  drawCalls: number;
  triangles: number;
  activeTiles: number;
  jsHeapMb: number | null;
}

export interface HudDiagnosticsSummary {
  occupancyPhase: string;
  occupancyRevision: number;
  simTick: number;
  inputRevision: number;
  riderReady: boolean;
  riderMounted: boolean;
  riderVisibleMeshes: number;
  saddleErrorM: number | null;
  wristErrorM: number | null;
  footErrorM: number | null;
  freezeClassification: string;
  floorGuardCount: number;
}
export interface HudNotificationItem {
  id: number;
  title: string;
  body: string;
  tone: "info" | "success" | "warning";
  category?: NotificationCategory | string;
  remainingSec?: number;
}

export interface GameHudViewProps {
  world: H12WorldData;
  playerPosition: [number, number, number];
  playerYaw: number;
  speedKmh: number;
  inVehicleName: string | null;
  cameraMode: string;
  nearestLandmark: string;
  interactionPrompt: string | null;
  pointerLocked: boolean;
  clockText: string;
  atmosphere: AtmosphereState;
  activeMission: MissionDef | null;
  activeObjective: MissionObjective | null;
  objectiveDistanceM: number | null;
  objectiveTimerRemaining: number | null;
  progression: EconomyStateSnapshot;
  activeDialogue: { npc: StoryNpc; lineIndex: number } | null;
  notifications: ReadonlyArray<HudNotificationItem>;
  vehiclesMinimap: Array<{ id: string; name: string; x: number; z: number }>;
  trafficMinimap: Array<[number, number]>;
  performance: HudTelemetryData;
  photoMode: boolean;
  mapOpen: boolean;
  telemetryOpen: boolean;
  highContrast: boolean;
  onOpenPause: () => void;
  onToggleMap: () => void;
  onTogglePhotoMode: () => void;
  onCapturePhoto: () => void;
  onToggleTelemetry: () => void;
  onAdvanceDialogue: () => void;
  onCloseDialogue: () => void;
  onFastTravel: (x: number, z: number, name: string) => void;
  lastPhotoDataUrl: string | null;
  vitals?: PlayerVitalsSnapshot;
  occupancy?: OccupancySnapshot;
  diagnostics?: HudDiagnosticsSummary;
  zoneKind?: ZoneKind;
  arena?: ArenaSnapshot;
  onStartSparring?: () => void;
  onStartPursuit?: () => void;
  onStopArenaMode?: () => void;
}

function clampPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, (value / max) * 100));
}

export function GameHud({
  world,
  playerPosition,
  playerYaw,
  speedKmh,
  inVehicleName,
  cameraMode,
  nearestLandmark,
  interactionPrompt,
  pointerLocked,
  clockText,
  atmosphere,
  activeMission,
  activeObjective,
  objectiveDistanceM,
  objectiveTimerRemaining,
  progression,
  activeDialogue,
  notifications,
  vehiclesMinimap,
  trafficMinimap,
  performance,
  photoMode,
  mapOpen,
  telemetryOpen,
  highContrast,
  onOpenPause,
  onToggleMap,
  onTogglePhotoMode,
  onCapturePhoto,
  onToggleTelemetry,
  onAdvanceDialogue,
  onCloseDialogue,
  onFastTravel,
  lastPhotoDataUrl,
  vitals,
  occupancy,
  diagnostics,
  zoneKind,
  arena,
  onStartSparring,
  onStartPursuit,
  onStopArenaMode,
}: GameHudViewProps) {
  const panelBg = highContrast
    ? "bg-[#0b0d0b]/95 border-[#f3efe6]/50"
    : "bg-[#141714]/84 border-[#f3efe6]/18";

  const resolvedVitals: PlayerVitalsSnapshot = vitals ?? {
    health: 100,
    maxHealth: 100,
    stamina: 100,
    maxStamina: 100,
    exhausted: false,
    occupancy: inVehicleName ? "driving" : "on_foot",
    activeVehicleId: null,
    knockedOut: false,
  };

  const resolvedZoneKind: ZoneKind =
    zoneKind ?? (arena?.inArena ? "fictional_action_arena" : "campus_peaceful");

  const healthPct = clampPercent(resolvedVitals.health, resolvedVitals.maxHealth);
  const staminaPct = clampPercent(resolvedVitals.stamina, resolvedVitals.maxStamina);
  const isLowHealth = healthPct < 35;

  // BUG-01 / ST-04 / UX-01 guard: derive driving status strictly from authoritative occupancy revision
  const isAuthoritativelySeated = occupancy
    ? occupancy.phase === "Seated" || occupancy.phase === "Entering"
    : vitals
      ? vitals.occupancy === "driving"
      : inVehicleName !== null;
  const isExplicitlyOnFoot = !isAuthoritativelySeated;
  const visibleNotifications = notifications.filter((n) => {
    if (typeof n.remainingSec === "number" && n.remainingSec <= 0) {
      return false;
    }
    const titleLower = n.title.toLowerCase();
    const isBoardedToast = titleLower.includes("boarded");
    if (isExplicitlyOnFoot && (n.category === "vehicle" || isBoardedToast)) {
      return false;
    }
    if (inVehicleName === null && isBoardedToast && (!n.category || n.category === "vehicle")) {
      return false;
    }
    return true;
  });

  const occupancyLabel = isExplicitlyOnFoot
    ? cameraMode === "first_person"
      ? "On Foot (1st Person)"
      : "On Foot (3rd Person)"
    : (inVehicleName ??
      (cameraMode === "first_person" ? "On Foot (1st Person)" : "On Foot (3rd Person)"));

  const arenaCheckpointPos = arena?.activeCheckpointPos ?? null;
  const activeRivalCount = arena ? arena.rivals.filter((r) => !r.knockedOut).length : 0;

  if (photoMode) {
    return (
      <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-5 text-[#f3efe6]">
        <div className="flex items-start justify-between">
          <div className={`pointer-events-auto rounded border px-3.5 py-2 text-xs ${panelBg}`}>
            <p className="font-mono uppercase text-[#d4923a]">Sector H-12 Photo Mode</p>
            <p className="mt-0.5 text-[#d4cec2]">Drag viewport to frame shot. Press P or Esc to exit.</p>
          </div>
          {lastPhotoDataUrl && (
            <div className={`pointer-events-auto flex items-center gap-3 rounded border p-2 ${panelBg}`}>
              <img
                src={lastPhotoDataUrl}
                alt="Latest Sector H-12 screenshot preview"
                width={96}
                height={54}
                className="h-12 w-22 rounded object-cover"
              />
              <a
                href={lastPhotoDataUrl}
                download="project-h12-photo.png"
                className="cursor-pointer rounded bg-[#495b45] px-2.5 py-1.5 text-xs font-semibold text-[#f3efe6] transition hover:bg-[#576c52] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]"
              >
                Download PNG
              </a>
            </div>
          )}
        </div>

        <div className="pointer-events-auto mx-auto flex items-center gap-3 rounded border border-[#f3efe6]/20 bg-[#141714]/90 px-4 py-2.5">
          <button
            type="button"
            onClick={onCapturePhoto}
            className="cursor-pointer rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614] transition hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]"
          >
            Capture Frame
          </button>
          <button
            type="button"
            onClick={onTogglePhotoMode}
            className="cursor-pointer rounded border border-[#f3efe6]/25 px-3.5 py-2 text-sm text-[#f3efe6] transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
          >
            Exit Photo Mode
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4 text-[#f3efe6]">
      {/* Top Row: Location / Zone Badge / Clock / Credits + Mission & Arena Overlays */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div className={`pointer-events-auto rounded border px-3.5 py-2.5 ${panelBg}`}>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono font-semibold text-[#d4923a]">{clockText} PKT</span>
              <span className="text-[#c8c2b6] capitalize">{atmosphere.weather.replace("_", " ")}</span>
              <span className="font-mono text-[#a9c49d]">{progression.credits} CR</span>
            </div>
            <p className="mt-0.5 text-sm font-semibold text-[#f3efe6]">{nearestLandmark}</p>
            <div className="mt-1.5 flex items-center">
              {resolvedZoneKind === "fictional_action_arena" ? (
                <span className="inline-flex items-center gap-1.5 rounded-xs border border-[#d4923a]/65 bg-[#2b2113] px-2 py-0.5 text-[11px] font-medium text-[#f2be6b]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[#e5a245]"
                  />
                  South Ring Arena (Fictional)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#b8d4b2]">
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 rounded-full bg-[#6da364]"
                  />
                  H-12 Peaceful Campus
                </span>
              )}
            </div>
            {!pointerLocked && (
              <p className="mt-1.5 text-[11px] text-[#c8c2b6]">
                Click world to lock mouse look, or drag viewport. Press Esc for menu.
              </p>
            )}
          </div>

          {telemetryOpen && (
            <div className={`rounded border px-3 py-2 font-mono text-[11px] leading-relaxed ${panelBg}`}>
              <p className="text-[#d4923a]">
                {performance.backend.toUpperCase()} | {performance.fps} FPS | p50 {performance.frameMsP50}ms | p95 {performance.frameMsP95}ms
              </p>
              <p className="text-[#d4cec2]">
                Physics {performance.physicsMs}ms | Calls {performance.drawCalls} | Tris {(performance.triangles / 1000).toFixed(1)}k | Tiles {performance.activeTiles}
              </p>
              <p className="text-[#b5afa2]">
                XYZ [{playerPosition[0]}, {playerPosition[1]}, {playerPosition[2]}]
                {performance.jsHeapMb !== null ? ` | Heap ${performance.jsHeapMb} MB` : ""}
              </p>
              {diagnostics && (
                <>
                  <p className="text-[#a9c49d]">
                    Occ {diagnostics.occupancyPhase} r{diagnostics.occupancyRevision} | Tick {diagnostics.simTick} | Inp r{diagnostics.inputRevision} | Freeze {diagnostics.freezeClassification}
                  </p>
                  <p className="text-[#c8c2b6]">
                    Rider {diagnostics.riderMounted ? "Mounted" : "OnFoot"} ({diagnostics.riderVisibleMeshes}m)
                    {diagnostics.saddleErrorM !== null ? ` | Sad ${diagnostics.saddleErrorM.toFixed(3)}m` : ""}
                    {diagnostics.wristErrorM !== null ? ` | Wr ${diagnostics.wristErrorM.toFixed(3)}m` : ""}
                    {diagnostics.footErrorM !== null ? ` | Ft ${diagnostics.footErrorM.toFixed(3)}m` : ""}
                    {` | Guard ${diagnostics.floorGuardCount}`}
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        {/* Top-Right Column: Active Mission Card + Fictional Action Arena Overlay */}
        <div className="flex flex-col items-end gap-2">
          {activeMission && activeObjective && (
            <div className={`max-w-xs rounded border px-4 py-3 ${panelBg}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase text-[#d4923a]">
                  {activeMission.title}
                </span>
                {objectiveDistanceM !== null && (
                  <span className="font-mono text-xs text-[#f3efe6]">{objectiveDistanceM} m</span>
                )}
              </div>
              <p className="mt-1 text-sm font-medium text-[#f3efe6]">{activeObjective.title}</p>
              <p className="mt-0.5 text-xs text-[#c8c2b6]">{activeObjective.hint}</p>
              {objectiveTimerRemaining !== null && (
                <p className="mt-1 font-mono text-xs text-[#e8a845]">
                  Time Remaining: {Math.max(0, Math.ceil(objectiveTimerRemaining))}s
                </p>
              )}
            </div>
          )}

          {arena?.inArena === true && (
            <section
              aria-label="South Ring Fictional Action Arena Controls"
              className={`pointer-events-auto w-72 max-w-[calc(100vw-2rem)] rounded border px-3.5 py-3 ${
                highContrast
                  ? "border-[#f2be6b] bg-[#0b0d0b]/95"
                  : "border-[#d4923a]/55 bg-[#171510]/90"
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#f3efe6]/12 pb-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[#e5a650]">
                  South Ring Arena
                </span>
                <span className="rounded-xs border border-[#d4923a]/40 bg-[#2b2113] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#f2be6b]">
                  {arena.mode === "sparring"
                    ? "Sparring"
                    : arena.mode === "pursuit"
                      ? "Pursuit"
                      : "Free Roam"}
                </span>
              </div>

              {/* Score / Combo / Wave Readout */}
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xs bg-[#1f1d17] px-2 py-1.5">
                  <span className="block font-mono text-[10px] uppercase text-[#c8c2b6]">Score</span>
                  <span className="font-mono text-sm font-semibold text-[#f3efe6]">
                    {arena.score}
                  </span>
                </div>
                <div className="rounded-xs bg-[#1f1d17] px-2 py-1.5">
                  <span className="block font-mono text-[10px] uppercase text-[#c8c2b6]">Combo</span>
                  <span className="font-mono text-sm font-semibold text-[#f2be6b]">
                    {arena.combo}x
                  </span>
                </div>
                <div className="rounded-xs bg-[#1f1d17] px-2 py-1.5">
                  <span className="block font-mono text-[10px] uppercase text-[#c8c2b6]">Wave</span>
                  <span className="font-mono text-sm font-semibold text-[#f3efe6]">
                    {arena.wave}
                  </span>
                </div>
              </div>

              {/* Mode-Specific Live Status */}
              {arena.mode === "sparring" && (
                <div className="mt-2 flex items-center justify-between rounded-xs border border-[#f3efe6]/12 bg-[#1e211c] px-2.5 py-1.5 text-xs">
                  <span className="text-[#c8c2b6]">Active Rivals</span>
                  <span className="font-mono font-semibold text-[#f3efe6]">
                    {activeRivalCount} / {arena.rivals.length}
                  </span>
                </div>
              )}

              {arena.mode === "pursuit" && (
                <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-xs border border-[#d4923a]/30 bg-[#221c12] px-2.5 py-1.5 text-xs">
                  <div>
                    <span className="block font-mono text-[10px] uppercase text-[#c8c2b6]">Heat</span>
                    <div className="mt-0.5 flex items-center gap-1">
                      <span className="font-mono font-semibold text-[#f2be6b]">
                        {arena.pursuitHeat}/3
                      </span>
                      <span className="inline-flex gap-0.5" aria-hidden="true">
                        {[1, 2, 3].map((lvl) => (
                          <span
                            key={lvl}
                            className={`h-1.5 w-1.5 rounded-xs ${
                              lvl <= arena.pursuitHeat ? "bg-[#e5a245]" : "bg-[#f3efe6]/20"
                            }`}
                          />
                        ))}
                      </span>
                    </div>
                  </div>
                  <div>
                    <span className="block font-mono text-[10px] uppercase text-[#c8c2b6]">
                      Checkpoints
                    </span>
                    <span className="font-mono font-semibold text-[#f3efe6]">
                      {arena.pursuitCheckpointsCleared}/{arena.pursuitTotalCheckpoints}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block font-mono text-[10px] uppercase text-[#c8c2b6]">
                      Timer
                    </span>
                    <span className="font-mono font-semibold text-[#f2be6b]">
                      {Math.max(0, Math.ceil(arena.pursuitTimerSec))}s
                    </span>
                  </div>
                </div>
              )}

              {/* Mode Control Buttons */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {arena.mode === "free" ? (
                  <>
                    <button
                      type="button"
                      disabled={!onStartSparring}
                      onClick={() => onStartSparring?.()}
                      className="flex-1 cursor-pointer rounded bg-[#d4923a] px-2.5 py-1.5 text-xs font-semibold text-[#141614] transition hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Start Sparring
                    </button>
                    <button
                      type="button"
                      disabled={!onStartPursuit}
                      onClick={() => onStartPursuit?.()}
                      className="flex-1 cursor-pointer rounded border border-[#d4923a]/65 bg-[#292115] px-2.5 py-1.5 text-xs font-semibold text-[#f3efe6] transition hover:border-[#f2be6b] hover:bg-[#352a19] active:bg-[#221b11] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Start Stunt Pursuit
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!onStopArenaMode}
                    onClick={() => onStopArenaMode?.()}
                    className="w-full cursor-pointer rounded border border-[#f3efe6]/30 bg-[#222520] px-3 py-1.5 text-xs font-semibold text-[#f3efe6] transition hover:border-[#d4923a] hover:bg-[#2b2a22] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Exit Mode
                  </button>
                )}
              </div>

              <p className="mt-2 border-t border-[#f3efe6]/10 pt-1.5 font-mono text-[11px] text-[#d4cec2]">
                Click / J: Strike | K / Space: Dodge
              </p>
            </section>
          )}
        </div>
      </div>

      {/* Subtle Center Reticle when Pointer Locked */}
      {pointerLocked && !activeDialogue && !mapOpen && (
        <div className="pointer-events-none fixed left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f3efe6]/75" />
      )}

      {/* Active NPC Dialogue Overlay */}
      {activeDialogue && (
        <div className="pointer-events-auto mx-auto mb-4 w-full max-w-xl rounded-md border border-[#d4923a]/50 bg-[#141714]/95 p-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-mono text-xs uppercase text-[#d4923a]">{activeDialogue.npc.role}</p>
              <h3 className="text-base font-semibold text-[#f3efe6]">{activeDialogue.npc.name}</h3>
            </div>
            <span className="font-mono text-xs text-[#b5afa2]">
              {activeDialogue.lineIndex + 1} / {activeDialogue.npc.dialogueLines.length}
            </span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[#ece7dc]">
            {activeDialogue.npc.dialogueLines[activeDialogue.lineIndex]}
          </p>
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCloseDialogue}
              className="cursor-pointer rounded border border-[#f3efe6]/20 px-3 py-1.5 text-xs text-[#c8c2b6] transition hover:border-[#f3efe6]/45 hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={onAdvanceDialogue}
              className="cursor-pointer rounded bg-[#d4923a] px-4 py-1.5 text-xs font-semibold text-[#141614] transition hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]"
            >
              {activeDialogue.lineIndex + 1 < activeDialogue.npc.dialogueLines.length ? "Next (E)" : "Finish (E)"}
            </button>
          </div>
        </div>
      )}

      {/* Full Interactive Campus World Map Modal */}
      {mapOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sector H-12 Interactive Campus Map"
          onKeyDown={(e) => {
            if (e.key === "Escape") onToggleMap();
          }}
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0d0f0d]/80 p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-[568px] flex-col items-center gap-3 overflow-y-auto rounded-md border border-[#f3efe6]/20 bg-[#171a17] p-5 shadow-2xl">
            <div className="flex w-full flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#f3efe6]">Sector H-12 Campus Map</h2>
                <p className="text-xs text-[#c8c2b6]">
                  Click any campus landmark or the South Ring Arena to fast-travel there. Map geometry © OpenStreetMap contributors.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onFastTravel(
                      ACTION_ARENA_ENTRY[0],
                      ACTION_ARENA_ENTRY[2],
                      ARENA_FAST_TRAVEL_LABEL
                    )
                  }
                  className="cursor-pointer rounded border border-[#d4923a]/65 bg-[#292115] px-2.5 py-1.5 text-xs font-medium text-[#f2be6b] transition hover:border-[#f2be6b] hover:bg-[#352a19] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                >
                  South Ring Arena
                </button>
                <button
                  type="button"
                  onClick={onToggleMap}
                  className="cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium text-[#f3efe6] transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                >
                  Close (M)
                </button>
              </div>
            </div>
            <Minimap
              world={world}
              playerX={playerPosition[0]}
              playerZ={playerPosition[2]}
              playerYaw={playerYaw}
              objectivePos={activeObjective ? activeObjective.targetPosition : null}
              vehicles={vehiclesMinimap}
              traffic={trafficMinimap}
              size={520}
              interactive
              showArenaZone
              arenaCheckpointPos={arenaCheckpointPos}
              onSelectLandmark={onFastTravel}
            />
          </div>
        </div>
      )}

      {/* Bottom Row: Vitals & Minimap + Contextual Prompts / Toasts + Speedometer & Action Bar */}
      <div className="flex items-end justify-between gap-3">
        <div className="pointer-events-auto flex flex-col gap-2">
          {/* Compact Health & Stamina Bars anchored directly above the minimap */}
          <div
            aria-label="Player Vitals"
            className={`w-[164px] rounded border px-2.5 py-2 ${panelBg}`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="tracking-wide text-[#c8c2b6]">HP</span>
                <span
                  className={`font-semibold ${
                    resolvedVitals.knockedOut || isLowHealth ? "text-[#f29a86]" : "text-[#f3efe6]"
                  }`}
                >
                  {resolvedVitals.knockedOut ? "KO" : Math.round(resolvedVitals.health)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Player health"
                aria-valuenow={Math.round(resolvedVitals.health)}
                aria-valuemin={0}
                aria-valuemax={Math.round(resolvedVitals.maxHealth)}
                className="h-1.5 w-full overflow-hidden rounded-xs bg-[#262b26]"
              >
                <div
                  className={`h-full transition-[width,background-color] duration-150 ${
                    isLowHealth ? "bg-[#df7857]" : "bg-[#6da364]"
                  }`}
                  style={{ width: `${healthPct}%` }}
                />
              </div>
            </div>

            <div className="mt-1.5 space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="tracking-wide text-[#c8c2b6]">STA</span>
                {resolvedVitals.exhausted ? (
                  <span className="text-[9px] font-semibold uppercase tracking-wide text-[#f2be6b]">
                    EXHAUSTED
                  </span>
                ) : (
                  <span className="font-semibold text-[#d4cec2]">
                    {Math.round(resolvedVitals.stamina)}
                  </span>
                )}
              </div>
              <div
                role="progressbar"
                aria-label="Player stamina"
                aria-valuenow={Math.round(resolvedVitals.stamina)}
                aria-valuemin={0}
                aria-valuemax={Math.round(resolvedVitals.maxStamina)}
                className="h-1.5 w-full overflow-hidden rounded-xs bg-[#262b26]"
              >
                <div
                  className={`h-full transition-[width,opacity] duration-150 ${
                    resolvedVitals.exhausted ? "bg-[#d4923a]/45" : "bg-[#d4923a]"
                  }`}
                  style={{ width: `${staminaPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="hidden sm:block">
            <button
              type="button"
              onClick={onToggleMap}
              aria-label="Open full Sector H-12 campus map"
              className="block cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
            >
              <Minimap
                world={world}
                playerX={playerPosition[0]}
                playerZ={playerPosition[2]}
                playerYaw={playerYaw}
                objectivePos={activeObjective ? activeObjective.targetPosition : null}
                vehicles={vehiclesMinimap}
                traffic={trafficMinimap}
                size={164}
                rangeMeters={210}
                showArenaZone
                arenaCheckpointPos={arenaCheckpointPos}
              />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col items-center gap-2">
          {interactionPrompt && !activeDialogue && (
            <div className="rounded border border-[#d4923a]/60 bg-[#181612]/90 px-4 py-2 text-xs font-medium text-[#f3efe6]">
              {interactionPrompt}
            </div>
          )}
          {visibleNotifications.slice(0, 2).map((n) => {
            const titleColor =
              n.tone === "success"
                ? "text-[#9cd094]"
                : n.tone === "warning"
                  ? "text-[#f29a86]"
                  : "text-[#e5a650]";
            return (
              <div
                key={n.id}
                role="status"
                aria-live="polite"
                className={`max-w-md rounded border px-3.5 py-2 text-xs ${panelBg}`}
              >
                <span className={`font-semibold ${titleColor}`}>{n.title}: </span>
                <span className="text-[#e4ddd0]">{n.body}</span>
              </div>
            );
          })}
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className={`rounded border px-3.5 py-2 text-right ${panelBg}`}>
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="font-mono text-2xl font-semibold text-[#f3efe6]">{speedKmh}</span>
              <span className="font-mono text-xs text-[#b5afa2]">KM/H</span>
            </div>
            <p className="text-xs text-[#c8c2b6]">{occupancyLabel}</p>
          </div>

          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={onToggleMap}
              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${panelBg}`}
            >
              Map [M]
            </button>
            <button
              type="button"
              onClick={onTogglePhotoMode}
              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${panelBg}`}
            >
              Photo [P]
            </button>
            <button
              type="button"
              onClick={onToggleTelemetry}
              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${panelBg}`}
            >
              Stats [F3]
            </button>
            <button
              type="button"
              onClick={onOpenPause}
              className="cursor-pointer rounded bg-[#d4923a] px-3 py-1.5 text-xs font-semibold text-[#141614] transition hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]"
            >
              Menu [Esc]
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
