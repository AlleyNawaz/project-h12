"use client";

import type { H12WorldData, MissionDef, MissionObjective, StoryNpc } from "@h12/content";
import type { AtmosphereState, EconomyStateSnapshot } from "@h12/gameplay";
import { Minimap } from "./Minimap";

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
  notifications: Array<{ id: number; title: string; body: string; tone: "info" | "success" | "warning" }>;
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
}: GameHudViewProps) {
  const panelBg = highContrast
    ? "bg-[#0b0d0b]/95 border-[#f3efe6]/50"
    : "bg-[#141714]/82 border-[#f3efe6]/18";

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
                className="cursor-pointer rounded bg-[#495b45] px-2.5 py-1.5 text-xs font-semibold text-[#f3efe6]"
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
            className="cursor-pointer rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614]"
          >
            Capture Frame
          </button>
          <button
            type="button"
            onClick={onTogglePhotoMode}
            className="cursor-pointer rounded border border-[#f3efe6]/25 px-3.5 py-2 text-sm text-[#f3efe6]"
          >
            Exit Photo Mode
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4 text-[#f3efe6]">
      {/* Top Row: Location / Clock / Credits + Mission Objective */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div className={`pointer-events-auto rounded border px-3.5 py-2.5 ${panelBg}`}>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono font-semibold text-[#d4923a]">{clockText} PKT</span>
              <span className="text-[#c8c2b6] capitalize">{atmosphere.weather.replace("_", " ")}</span>
              <span className="font-mono text-[#a9c49d]">{progression.credits} CR</span>
            </div>
            <p className="mt-0.5 text-sm font-semibold text-[#f3efe6]">{nearestLandmark}</p>
            {!pointerLocked && (
              <p className="mt-1 text-[11px] text-[#c8c2b6]">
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
            </div>
          )}
        </div>

        {/* Active Mission Card */}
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
            <span className="font-mono text-xs text-[#a9a396]">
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
              className="cursor-pointer rounded border border-[#f3efe6]/20 px-3 py-1.5 text-xs text-[#c8c2b6]"
            >
              Close
            </button>
            <button
              type="button"
              onClick={onAdvanceDialogue}
              className="cursor-pointer rounded bg-[#d4923a] px-4 py-1.5 text-xs font-semibold text-[#141614]"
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
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0d0f0d]/80 p-4"
        >
          <div className="flex flex-col items-center gap-3 rounded-md border border-[#f3efe6]/20 bg-[#171a17] p-5 shadow-2xl">
            <div className="flex w-full items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-[#f3efe6]">Sector H-12 Campus Map</h2>
                <p className="text-xs text-[#b5afa2]">
                  Click any landmark on the map to fast-travel there. Map geometry © OpenStreetMap contributors.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleMap}
                className="cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium text-[#f3efe6]"
              >
                Close (M)
              </button>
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
              onSelectLandmark={onFastTravel}
            />
          </div>
        </div>
      )}

      {/* Bottom Row: Minimap + Contextual Prompts / Toasts + Speedometer & Action Bar */}
      <div className="flex items-end justify-between gap-3">
        <div className="pointer-events-auto hidden sm:block">
          <button
            type="button"
            onClick={onToggleMap}
            aria-label="Open full Sector H-12 campus map"
            className="block cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-[#d4923a]"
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
            />
          </button>
        </div>

        <div className="flex flex-1 flex-col items-center gap-2">
          {interactionPrompt && !activeDialogue && (
            <div className="rounded border border-[#d4923a]/60 bg-[#181612]/90 px-4 py-2 text-xs font-medium text-[#f3efe6]">
              {interactionPrompt}
            </div>
          )}
          {notifications.slice(0, 2).map((n) => (
            <div
              key={n.id}
              className={`max-w-md rounded border px-3.5 py-2 text-xs ${panelBg}`}
            >
              <span className="font-semibold text-[#d4923a]">{n.title}: </span>
              <span className="text-[#e4ddd0]">{n.body}</span>
            </div>
          ))}
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className={`rounded border px-3.5 py-2 text-right ${panelBg}`}>
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="font-mono text-2xl font-semibold text-[#f3efe6]">{speedKmh}</span>
              <span className="font-mono text-xs text-[#b5afa2]">KM/H</span>
            </div>
            <p className="text-xs text-[#c8c2b6]">
              {inVehicleName ?? (cameraMode === "first_person" ? "On Foot (1st Person)" : "On Foot (3rd Person)")}
            </p>
          </div>

          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={onToggleMap}
              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium hover:border-[#d4923a] ${panelBg}`}
            >
              Map [M]
            </button>
            <button
              type="button"
              onClick={onTogglePhotoMode}
              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium hover:border-[#d4923a] ${panelBg}`}
            >
              Photo [P]
            </button>
            <button
              type="button"
              onClick={onToggleTelemetry}
              className={`cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium hover:border-[#d4923a] ${panelBg}`}
            >
              Stats [F3]
            </button>
            <button
              type="button"
              onClick={onOpenPause}
              className="cursor-pointer rounded bg-[#d4923a] px-3 py-1.5 text-xs font-semibold text-[#141614]"
            >
              Menu [Esc]
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
