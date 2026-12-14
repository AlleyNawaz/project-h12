"use client";

import {
  UNVERIFIED_LOCATION_LABEL,
  type H12WorldData,
  type MissionDef,
  type MissionObjective,
  type StoryNpc,
} from "@h12/content";
import type {
  ArenaSnapshot,
  AtmosphereState,
  EconomyStateSnapshot,
  NotificationCategory,
  OccupancySnapshot,
  PlayerVitalsSnapshot,
  ShuttleServiceHudSnapshot,
  ZoneKind,
} from "@h12/gameplay";
import { useEffect } from "react";
import {
  Minimap,
  type MinimapRouteGuidance,
  type MinimapShuttlePosition,
  type MinimapShuttleStop,
} from "./Minimap";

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

export interface HudAccessibilityOptions {
  subtitles: boolean;
  highContrastHud: boolean;
  reducedMotion: boolean;
  uiScale: number;
  subtitleScale?: number;
}

export interface HudDialogueChoice {
  id: string;
  label: string;
  relationshipHint?: string;
}

export interface HudFoodMenuItem {
  id: string;
  name: string;
  priceCredits: number;
  staminaRestore: number;
  description: string;
}

export interface HudFoodMenu {
  vendorName: string;
  items: ReadonlyArray<HudFoodMenuItem>;
}

export interface HudSubtitleBanner {
  speaker: string;
  text: string;
  urduDraft?: string;
}

export interface HudPopulationStatus {
  loadedNearby: number;
  visibleInView: number;
  failedCount: number;
  degradedWarning?: string | null;
}

export interface HudBuildIdentity {
  worldVersion: string;
  saveSchemaVersion: number;
  preset: string;
  buildSha: string;
  assetManifestHash?: string | null;
}

export interface HudCampusActivityPromptOption {
  readonly id: string;
  readonly label: string;
}

export interface HudCampusActivityPrompt {
  readonly question: string;
  readonly options: ReadonlyArray<HudCampusActivityPromptOption>;
}

export interface HudCampusActivityState {
  readonly activeTitle: string | null;
  readonly progressFraction: number;
  readonly statusMessage: string | null;
  readonly nearbyPrompt: string | null;
  readonly pendingPrompt?: HudCampusActivityPrompt | null;
}

export interface HudRouteGuidance extends MinimapRouteGuidance {
  readonly distanceM: number;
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
  activeDialogue: {
    npc: StoryNpc;
    lineIndex: number;
    totalSteps?: number;
    nodeText?: string | null;
    replyText?: string | null;
  } | null;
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
  accessibility?: HudAccessibilityOptions;
  activeDialogueChoices?: ReadonlyArray<HudDialogueChoice>;
  onSelectDialogueChoice?: (choiceId: string) => void;
  activeDialogueUrduDraft?: string | null;
  activeDialogueLanguageTag?: string | null;
  canSkipPresentation?: boolean;
  onSkipPresentation?: () => void;
  activeFoodMenu?: HudFoodMenu | null;
  onPurchaseFood?: (itemId: string) => void;
  onCloseFoodMenu?: () => void;
  subtitleBanner?: HudSubtitleBanner | null;
  populationStatus?: HudPopulationStatus | null;
  onRetryAssets?: () => void;
  buildIdentity?: HudBuildIdentity | null;
  shuttleService?: ShuttleServiceHudSnapshot | null;
  boundaryWarning?: string | null;
  onReturnToCampus?: () => void;
  campusActivity?: HudCampusActivityState | null;
  onSubmitActivityChoice?: (choiceIndex: number) => void;
  onCancelActivity?: () => void;
  routeGuidance?: HudRouteGuidance | null;
  onSetRouteGuidance?: (landmarkId: string | null) => void;
  shuttlePositions?: ReadonlyArray<MinimapShuttlePosition>;
  shuttleStops?: ReadonlyArray<MinimapShuttleStop>;
  onTravelToArcade?: () => void;
  shuttleKeyLabel?: string;
  mapKeyLabel?: string;
  photoKeyLabel?: string;
  interactKeyLabel?: string;
}

const NEARBY_SHUTTLE_STOP_RADIUS_M = 28;

function clampPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, (value / max) * 100));
}

function clampUiScale(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 1.0;
  }
  return Math.max(0.85, Math.min(1.35, value));
}

function clampSubtitleScale(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 1.0;
  }
  return Math.max(0.85, Math.min(1.6, value));
}

function scaledPx(basePx: number, scale: number): string {
  return `${Math.round(basePx * scale)}px`;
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
  accessibility,
  activeDialogueChoices,
  onSelectDialogueChoice,
  activeDialogueUrduDraft,
  activeDialogueLanguageTag,
  canSkipPresentation,
  onSkipPresentation,
  activeFoodMenu,
  onPurchaseFood,
  onCloseFoodMenu,
  subtitleBanner,
  populationStatus,
  onRetryAssets,
  buildIdentity,
  shuttleService = null,
  boundaryWarning = null,
  onReturnToCampus,
  campusActivity = null,
  onSubmitActivityChoice,
  onCancelActivity,
  routeGuidance = null,
  onSetRouteGuidance,
  shuttlePositions,
  shuttleStops,
  onTravelToArcade,
  shuttleKeyLabel = "B",
  mapKeyLabel = "M",
  photoKeyLabel = "P",
  interactKeyLabel = "E",
}: GameHudViewProps) {
  const effectiveHighContrast = accessibility?.highContrastHud ?? highContrast;
  const subtitlesEnabled = accessibility?.subtitles ?? true;
  const reducedMotion = accessibility?.reducedMotion ?? false;
  const uiScale = clampUiScale(accessibility?.uiScale);
  const subtitleScale = clampSubtitleScale(accessibility?.subtitleScale);
  const effectiveSubtitleScale = uiScale * subtitleScale;

  const motionClass = reducedMotion ? "transition-none" : "transition";
  const barWidthMotion = reducedMotion
    ? "transition-none"
    : "transition-[width,background-color] duration-150";
  const staminaMotion = reducedMotion
    ? "transition-none"
    : "transition-[width,opacity] duration-150";

  const panelBg = effectiveHighContrast
    ? "bg-[#080a08]/96 border-[#f3efe6]/75"
    : "bg-[#141714]/88 border-[#f3efe6]/20";

  const activeActivityPrompt =
    !activeDialogue && !activeFoodMenu && !mapOpen ? campusActivity?.pendingPrompt ?? null : null;

  // Keyboard shortcuts for active dialogue choices (1..9, Escape), food stall menu (Escape), and campus activity prompts (1..9)
  useEffect(() => {
    if (!activeDialogue && !activeFoodMenu && !activeActivityPrompt) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTextInput =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (activeFoodMenu) {
        if (event.key === "Escape" && onCloseFoodMenu) {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          onCloseFoodMenu();
        }
        return;
      }

      if (activeDialogue) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          onCloseDialogue();
          return;
        }
        if (
          !isTextInput &&
          activeDialogueChoices &&
          activeDialogueChoices.length > 0 &&
          onSelectDialogueChoice &&
          event.key >= "1" &&
          event.key <= "9"
        ) {
          const idx = Number(event.key) - 1;
          const choice = activeDialogueChoices[idx];
          if (choice) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            onSelectDialogueChoice(choice.id);
          }
        }
        return;
      }

      if (activeActivityPrompt) {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.stopImmediatePropagation();
          onCancelActivity?.();
          return;
        }
        if (
          !isTextInput &&
          onSubmitActivityChoice &&
          event.key >= "1" &&
          event.key <= "9"
        ) {
          const idx = Number(event.key) - 1;
          if (idx >= 0 && idx < activeActivityPrompt.options.length) {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            onSubmitActivityChoice(idx);
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    activeDialogue,
    activeDialogueChoices,
    onSelectDialogueChoice,
    onCloseDialogue,
    activeFoodMenu,
    onCloseFoodMenu,
    activeActivityPrompt,
    onSubmitActivityChoice,
    onCancelActivity,
  ]);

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

  const resolvedLandmarkLabel =
    nearestLandmark.trim().length > 0 ? nearestLandmark : UNVERIFIED_LOCATION_LABEL;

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
  const hasDialogueChoices =
    Boolean(activeDialogueChoices) && (activeDialogueChoices?.length ?? 0) > 0;
  const urduLanguageBanner =
    activeDialogueLanguageTag === "draft_pending_reviewer"
      ? "Draft Urdu - pending language review"
      : activeDialogueLanguageTag
        ? activeDialogueLanguageTag
        : "Roman Urdu";

  // Live NUST Electric Shuttle visibility (M28-T04): active when player is riding or near a stop
  const isRidingShuttle = Boolean(shuttleService && shuttleService.playerRiding);
  const isNearShuttleStop = Boolean(
    shuttleService &&
      shuttleService.serviceActive &&
      (shuttleService.canBoardNearbyShuttle ||
        shuttleService.nearestStopDistanceM <= NEARBY_SHUTTLE_STOP_RADIUS_M)
  );
  const showShuttleCard = Boolean(shuttleService && (isRidingShuttle || isNearShuttleStop));
  const shuttleNextStopName = shuttleService
    ? isRidingShuttle
      ? shuttleService.ridingNextStopName ?? shuttleService.nearestStopName
      : shuttleService.nearestStopName
    : "";
  const shuttleEtaSec = shuttleService
    ? Math.max(
        0,
        Math.ceil(
          isRidingShuttle
            ? shuttleService.ridingEtaToNextStopSec ?? shuttleService.nextShuttleEtaSec
            : shuttleService.nextShuttleEtaSec
        )
      )
    : 0;

  const activityProgressPct = clampPercent(campusActivity?.progressFraction ?? 0, 1);

  if (photoMode) {
    return (
      <div
        data-ui-scale={uiScale.toFixed(2)}
        data-subtitle-scale={subtitleScale.toFixed(2)}
        data-reduced-motion={reducedMotion ? "true" : "false"}
        data-high-contrast={effectiveHighContrast ? "true" : "false"}
        className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-5 text-[#f3efe6]"
      >
        <div className="flex items-start justify-between">
          <div className={`pointer-events-auto rounded border px-3.5 py-2 text-xs ${panelBg}`}>
            <p className="font-mono uppercase text-[#d4923a]">Sector H-12 Photo Mode</p>
            <p className="mt-0.5 text-[#d4cec2]">
              Drag viewport to frame shot. Press {photoKeyLabel} or Esc to exit.
            </p>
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
                className={`cursor-pointer rounded bg-[#495b45] px-2.5 py-1.5 text-xs font-semibold text-[#f3efe6] ${motionClass} hover:bg-[#576c52] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
              >
                Download PNG
              </a>
            </div>
          )}
        </div>

        <div className="pointer-events-auto mx-auto flex items-center gap-3 rounded border border-[#f3efe6]/20 bg-[#141714]/92 px-4 py-2.5">
          <button
            type="button"
            onClick={onCapturePhoto}
            className={`min-h-[40px] cursor-pointer rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
          >
            Capture Frame
          </button>
          <button
            type="button"
            onClick={onTogglePhotoMode}
            className={`min-h-[40px] cursor-pointer rounded border border-[#f3efe6]/25 px-3.5 py-2 text-sm text-[#f3efe6] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]`}
          >
            Exit Photo Mode
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-ui-scale={uiScale.toFixed(2)}
      data-subtitle-scale={subtitleScale.toFixed(2)}
      data-reduced-motion={reducedMotion ? "true" : "false"}
      data-high-contrast={effectiveHighContrast ? "true" : "false"}
      className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4 text-[#f3efe6]"
    >
      {/* Top Row: Location / Zone Badge / Shuttle Card + Boundary Banner + Mission / Activity / Arena Overlays */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 max-w-xs space-y-2">
          <div className={`pointer-events-auto rounded border px-3.5 py-2.5 ${panelBg}`}>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-mono font-semibold text-[#f2be6b]">{clockText} PKT</span>
              <span className="text-[#d4cec2] capitalize">{atmosphere.weather.replace("_", " ")}</span>
              <span className="font-mono text-[#a9c49d]">{progression.credits} CR</span>
            </div>
            <p
              className="mt-0.5 truncate font-semibold text-[#f3efe6]"
              style={{ fontSize: scaledPx(14, uiScale) }}
              title={resolvedLandmarkLabel}
            >
              {resolvedLandmarkLabel}
            </p>
            <div className="mt-1.5 flex items-center">
              {resolvedZoneKind === "fictional_action_arena" ? (
                <span className="inline-flex items-center gap-1.5 rounded-xs border border-[#d4923a]/70 bg-[#2b2113] px-2 py-0.5 text-[11px] font-medium text-[#f2be6b]">
                  <span className="font-mono font-semibold">[ARENA]</span>
                  <span>South Ring Arena (Fictional Arcade)</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#c2e0bc]">
                  <span className="font-mono font-semibold">[SAFE]</span>
                  <span>H-12 Peaceful Campus</span>
                </span>
              )}
            </div>
            {!pointerLocked && (
              <p className="mt-1.5 text-[11px] text-[#d4cec2]">
                Click world to lock mouse look, or drag viewport. Press Esc for menu.
              </p>
            )}
          </div>

          {/* Active Route Guidance Readout (M13-T04) */}
          {routeGuidance && (
            <div
              role="status"
              aria-live="polite"
              aria-label="Active campus route guidance"
              className={`pointer-events-auto flex items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${
                effectiveHighContrast
                  ? "border-[#8be0b0] bg-[#080a08]/96"
                  : "border-[#48b87d]/60 bg-[#111d16]/92"
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 font-mono text-[10px] font-semibold uppercase text-[#8be0b0]">
                    [ROUTE]
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-[#c7edd8]">
                    {Math.max(0, Math.round(routeGuidance.distanceM))} m
                  </span>
                </div>
                <p
                  className="truncate font-medium text-[#f3efe6]"
                  title={routeGuidance.destinationName}
                >
                  {routeGuidance.destinationName}
                </p>
              </div>
              {onSetRouteGuidance && (
                <button
                  type="button"
                  onClick={() => onSetRouteGuidance(null)}
                  className={`shrink-0 cursor-pointer rounded border border-[#48b87d]/55 px-2 py-0.5 font-mono text-[10px] font-medium text-[#d5f8e5] ${motionClass} hover:border-[#f2be6b] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0]`}
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {/* Live NUST Electric Shuttle HUD Card (M28-T04) */}
          {showShuttleCard && shuttleService && (
            <section
              aria-label="NUST Electric Shuttle Status"
              className={`rounded border px-3 py-2.5 text-xs ${
                effectiveHighContrast
                  ? "border-[#8be0b0] bg-[#080a08]/96"
                  : "border-[#3f9d6c]/65 bg-[#101c15]/92"
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#48b87d]/25 pb-1.5">
                <span className="font-mono text-[11px] font-semibold uppercase text-[#8be0b0]">
                  NUST Electric Shuttle
                </span>
                <span className="rounded-xs border border-[#48b87d]/50 bg-[#183024] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#c7f5dc]">
                  {isRidingShuttle
                    ? shuttleService.stopRequested
                      ? "Stop Req"
                      : "On Board"
                    : shuttleService.canBoardNearbyShuttle
                      ? "Boarding"
                      : "Approaching"}
                </span>
              </div>

              <div className="mt-1.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#c7ded0]">
                    {isRidingShuttle ? "Next Stop" : "Stop"}
                  </span>
                  <span className="truncate font-semibold text-[#f3efe6]">
                    {shuttleNextStopName}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 pt-0.5 font-mono text-[11px]">
                  <div className="rounded-xs bg-[#17281f] px-1.5 py-1">
                    <span className="block text-[9px] uppercase text-[#a9ccb8]">ETA</span>
                    <span className="font-semibold text-[#f2be6b]">{shuttleEtaSec}s</span>
                  </div>
                  <div className="rounded-xs bg-[#17281f] px-1.5 py-1">
                    <span className="block text-[9px] uppercase text-[#a9ccb8]">Seats</span>
                    <span className="font-semibold text-[#f3efe6]">
                      {shuttleService.availableSeats} / {shuttleService.capacity}
                    </span>
                  </div>
                  <div className="rounded-xs bg-[#17281f] px-1.5 py-1">
                    <span className="block text-[9px] uppercase text-[#a9ccb8]">Queue</span>
                    <span className="font-semibold text-[#c7f5dc]">
                      {shuttleService.nearestStopQueueLength}
                    </span>
                  </div>
                </div>
                <p className="pt-1 font-mono text-[11px] font-medium text-[#b8f3d2]">
                  {isRidingShuttle
                    ? shuttleService.stopRequested
                      ? `Stop requested. Press ${shuttleKeyLabel} to Request Stop / Alight at doors.`
                      : `Press ${shuttleKeyLabel} to Request Stop / Alight`
                    : shuttleService.canBoardNearbyShuttle
                      ? `Press ${shuttleKeyLabel} to Board`
                      : `${shuttleService.nextShuttleName} arriving. Press ${shuttleKeyLabel} to Board when docked.`}
                </p>
              </div>
            </section>
          )}

          {populationStatus &&
            (Boolean(populationStatus.degradedWarning) || populationStatus.failedCount > 0) && (
              <div
                role="status"
                aria-live="polite"
                aria-label="Campus population asset warning"
                className={`pointer-events-auto rounded border px-3 py-2 text-xs ${
                  effectiveHighContrast
                    ? "border-[#f29a86] bg-[#080a08]/96"
                    : "border-[#df7857]/60 bg-[#231916]/92"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-mono text-[11px] font-semibold text-[#f5b9a8]">
                    [WARN] Campus Population Degraded
                  </p>
                  {onRetryAssets && (
                    <button
                      type="button"
                      onClick={onRetryAssets}
                      className={`shrink-0 cursor-pointer rounded border border-[#df7857]/70 bg-[#32211c] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#f3efe6] ${motionClass} hover:border-[#f2be6b] hover:bg-[#3e2922] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                    >
                      Retry Assets
                    </button>
                  )}
                </div>
                <p className="mt-1 leading-snug text-[#f0ded8]">
                  {populationStatus.degradedWarning ??
                    `${populationStatus.failedCount} nearby character asset(s) failed to load.`}
                </p>
                <p className="mt-1 font-mono text-[10px] text-[#d8c4bd]">
                  Nearby {populationStatus.loadedNearby} | Visible {populationStatus.visibleInView} | Failed{" "}
                  {populationStatus.failedCount}
                </p>
              </div>
            )}

          {telemetryOpen && (
            <div className={`rounded border px-3 py-2 font-mono text-[11px] leading-relaxed ${panelBg}`}>
              <p className="text-[#f2be6b]">
                {performance.backend.toUpperCase()} | {performance.fps} FPS | p50 {performance.frameMsP50}ms | p95 {performance.frameMsP95}ms
              </p>
              {buildIdentity && (
                <p className="text-[#b8c4b2]">
                  Build {buildIdentity.buildSha} | World {buildIdentity.worldVersion} | Schema v
                  {buildIdentity.saveSchemaVersion} | Preset {buildIdentity.preset.toUpperCase()}
                  {buildIdentity.assetManifestHash ? ` | Manifest ${buildIdentity.assetManifestHash}` : ""}
                </p>
              )}
              <p className="text-[#d4cec2]">
                Physics {performance.physicsMs}ms | Calls {performance.drawCalls} | Tris {(performance.triangles / 1000).toFixed(1)}k | Tiles {performance.activeTiles}
              </p>
              <p className="text-[#c8c2b6]">
                XYZ [{playerPosition[0]}, {playerPosition[1]}, {playerPosition[2]}]
                {performance.jsHeapMb !== null ? ` | Heap ${performance.jsHeapMb} MB` : ""}
              </p>
              {populationStatus && (
                <p className="text-[#d4cec2]">
                  Pop Nearby {populationStatus.loadedNearby} | Visible {populationStatus.visibleInView} | Failed{" "}
                  {populationStatus.failedCount}
                </p>
              )}
              {diagnostics && (
                <>
                  <p className="text-[#a9c49d]">
                    Occ {diagnostics.occupancyPhase} r{diagnostics.occupancyRevision} | Tick {diagnostics.simTick} | Inp r{diagnostics.inputRevision} | Freeze {diagnostics.freezeClassification}
                  </p>
                  <p className="text-[#d4cec2]">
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

        {/* Center-Top Finite Campus Boundary Turnaround Banner (M11-T02) */}
        <div className="flex min-w-0 flex-1 flex-col items-center">
          {boundaryWarning && boundaryWarning.trim().length > 0 && (
            <div
              role="alert"
              aria-live="polite"
              className={`pointer-events-auto flex max-w-md flex-wrap items-center justify-center gap-2.5 rounded border px-3.5 py-2 text-center text-xs shadow-lg ${
                effectiveHighContrast
                  ? "border-[#f2be6b] bg-[#080a08]/98 text-[#ffffff]"
                  : "border-[#d4923a]/80 bg-[#271e11]/95 text-[#f7e7c9]"
              }`}
            >
              <span className="font-mono text-[11px] font-semibold uppercase text-[#f2be6b]">
                [PERIMETER]
              </span>
              <span className="font-medium">{boundaryWarning}</span>
              {onReturnToCampus && (
                <button
                  type="button"
                  onClick={onReturnToCampus}
                  className={`min-h-[32px] cursor-pointer rounded bg-[#d4923a] px-2.5 py-1 text-[11px] font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
                >
                  Return to Campus
                </button>
              )}
            </div>
          )}
        </div>

        {/* Top-Right Column: Active Mission Card + Campus Activity Progress + Fictional Action Arena Overlay */}
        <div className="flex shrink-0 flex-col items-end gap-2">
          {activeMission && activeObjective && (
            <section
              aria-label="Active Mission Objective"
              className={`max-w-xs rounded border px-4 py-3 ${panelBg}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase text-[#f2be6b]">
                  [GOAL] {activeMission.title}
                </span>
                {objectiveDistanceM !== null && (
                  <span className="font-mono text-xs text-[#f3efe6]">{objectiveDistanceM} m</span>
                )}
              </div>
              <p
                className="mt-1 font-medium text-[#f3efe6]"
                style={{ fontSize: scaledPx(14, uiScale) }}
              >
                {activeObjective.title}
              </p>
              <p
                className="mt-0.5 text-[#d4cec2]"
                style={{ fontSize: scaledPx(12, uiScale) }}
              >
                {activeObjective.hint}
              </p>
              {objectiveTimerRemaining !== null && (
                <p className="mt-1 font-mono text-xs text-[#f2be6b]">
                  Time Remaining: {Math.max(0, Math.ceil(objectiveTimerRemaining))}s
                </p>
              )}
            </section>
          )}

          {/* Active Campus Activity Card (M31): Lecture / Library Study / Sports / Club */}
          {campusActivity && campusActivity.activeTitle && (
            <section
              aria-label="Active Campus Activity"
              className={`pointer-events-auto w-72 max-w-[calc(100vw-2rem)] rounded border px-3.5 py-3 ${
                effectiveHighContrast
                  ? "border-[#8be0b0] bg-[#080a08]/96"
                  : "border-[#48b87d]/60 bg-[#121c16]/94"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold uppercase text-[#8be0b0]">
                  [ACTIVITY]
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#f3efe6]">
                    {Math.round(activityProgressPct)}%
                  </span>
                  {onCancelActivity && (
                    <button
                      type="button"
                      onClick={onCancelActivity}
                      className={`cursor-pointer rounded border border-[#f3efe6]/25 px-2 py-0.5 text-[10px] font-medium text-[#e4ddd0] ${motionClass} hover:border-[#df7857] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
              <p
                className="mt-1 font-semibold text-[#f3efe6]"
                style={{ fontSize: scaledPx(13, uiScale) }}
              >
                {campusActivity.activeTitle}
              </p>
              <div
                role="progressbar"
                aria-label={`${campusActivity.activeTitle} progress`}
                aria-valuenow={Math.round(activityProgressPct)}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 h-1.5 w-full overflow-hidden rounded-xs bg-[#212d25]"
              >
                <div
                  className={`h-full bg-[#48b87d] ${barWidthMotion}`}
                  style={{ width: `${activityProgressPct}%` }}
                />
              </div>
              {campusActivity.statusMessage && (
                <p
                  className="mt-1.5 leading-snug text-[#d4ded7]"
                  style={{ fontSize: scaledPx(12, uiScale) }}
                >
                  {campusActivity.statusMessage}
                </p>
              )}
            </section>
          )}

          {canSkipPresentation && onSkipPresentation && !activeDialogue && (
            <button
              type="button"
              onClick={onSkipPresentation}
              className={`pointer-events-auto min-h-[40px] cursor-pointer rounded border border-[#d4923a]/70 bg-[#181612]/94 px-3.5 py-1.5 text-xs font-semibold text-[#f3efe6] ${motionClass} hover:border-[#f2be6b] hover:bg-[#262015] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
            >
              Skip Presentation
            </button>
          )}

          {arena?.inArena === true && (
            <section
              aria-label="South Ring Fictional Action Arena Controls"
              className={`pointer-events-auto w-72 max-w-[calc(100vw-2rem)] rounded border px-3.5 py-3 ${
                effectiveHighContrast
                  ? "border-[#f2be6b] bg-[#080a08]/96"
                  : "border-[#d4923a]/55 bg-[#171510]/92"
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#f3efe6]/15 pb-2">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-[#f2be6b]">
                  [ARENA] South Ring Arena
                </span>
                <span className="rounded-xs border border-[#d4923a]/50 bg-[#2b2113] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#f2be6b]">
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
                  <span className="block font-mono text-[10px] uppercase text-[#d4cec2]">Score</span>
                  <span className="font-mono text-sm font-semibold text-[#f3efe6]">
                    {arena.score}
                  </span>
                </div>
                <div className="rounded-xs bg-[#1f1d17] px-2 py-1.5">
                  <span className="block font-mono text-[10px] uppercase text-[#d4cec2]">Combo</span>
                  <span className="font-mono text-sm font-semibold text-[#f2be6b]">
                    {arena.combo}x
                  </span>
                </div>
                <div className="rounded-xs bg-[#1f1d17] px-2 py-1.5">
                  <span className="block font-mono text-[10px] uppercase text-[#d4cec2]">Wave</span>
                  <span className="font-mono text-sm font-semibold text-[#f3efe6]">
                    {arena.wave}
                  </span>
                </div>
              </div>

              {/* Mode-Specific Live Status */}
              {arena.mode === "sparring" && (
                <div className="mt-2 flex items-center justify-between rounded-xs border border-[#f3efe6]/15 bg-[#1e211c] px-2.5 py-1.5 text-xs">
                  <span className="text-[#d4cec2]">Active Rivals</span>
                  <span className="font-mono font-semibold text-[#f3efe6]">
                    {activeRivalCount} / {arena.rivals.length}
                  </span>
                </div>
              )}

              {arena.mode === "pursuit" && (
                <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-xs border border-[#d4923a]/35 bg-[#221c12] px-2.5 py-1.5 text-xs">
                  <div>
                    <span className="block font-mono text-[10px] uppercase text-[#d4cec2]">Heat</span>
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
                    <span className="block font-mono text-[10px] uppercase text-[#d4cec2]">
                      Checkpoints
                    </span>
                    <span className="font-mono font-semibold text-[#f3efe6]">
                      {arena.pursuitCheckpointsCleared}/{arena.pursuitTotalCheckpoints}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="block font-mono text-[10px] uppercase text-[#d4cec2]">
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
                      className={`min-h-[38px] flex-1 cursor-pointer rounded bg-[#d4923a] px-2.5 py-1.5 text-xs font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45`}
                    >
                      Start Sparring
                    </button>
                    <button
                      type="button"
                      disabled={!onStartPursuit}
                      onClick={() => onStartPursuit?.()}
                      className={`min-h-[38px] flex-1 cursor-pointer rounded border border-[#d4923a]/65 bg-[#292115] px-2.5 py-1.5 text-xs font-semibold text-[#f3efe6] ${motionClass} hover:border-[#f2be6b] hover:bg-[#352a19] active:bg-[#221b11] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] disabled:cursor-not-allowed disabled:opacity-45`}
                    >
                      Start Stunt Pursuit
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={!onStopArenaMode}
                    onClick={() => onStopArenaMode?.()}
                    className={`min-h-[38px] w-full cursor-pointer rounded border border-[#f3efe6]/30 bg-[#222520] px-3 py-1.5 text-xs font-semibold text-[#f3efe6] ${motionClass} hover:border-[#d4923a] hover:bg-[#2b2a22] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    Exit Mode
                  </button>
                )}

                {onReturnToCampus && (
                  <button
                    type="button"
                    onClick={onReturnToCampus}
                    className={`min-h-[36px] w-full cursor-pointer rounded border border-[#48b87d]/60 bg-[#13241b] px-3 py-1.5 text-xs font-semibold text-[#b8f3d2] ${motionClass} hover:border-[#8be0b0] hover:bg-[#193024] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0]`}
                  >
                    Return to Campus
                  </button>
                )}
              </div>

              <p className="mt-2 border-t border-[#f3efe6]/12 pt-1.5 font-mono text-[11px] text-[#d4cec2]">
                Click / J: Strike | K / Space: Dodge
              </p>
            </section>
          )}
        </div>
      </div>

      {/* Subtle Center Reticle when Pointer Locked */}
      {pointerLocked && !activeDialogue && !mapOpen && !activeFoodMenu && !activeActivityPrompt && (
        <div className="pointer-events-none fixed left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f3efe6]/75" />
      )}

      {/* Interactive Campus Activity Prompt Overlay (M31) */}
      {activeActivityPrompt && campusActivity && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={campusActivity.activeTitle ?? "Campus Activity Prompt"}
          className={`pointer-events-auto mx-auto mb-3 w-full max-w-xl rounded-md border p-4 shadow-2xl ${
            effectiveHighContrast
              ? "border-[#8be0b0] bg-[#080a08]/98"
              : "border-[#48b87d]/65 bg-[#121b15]/96"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-semibold uppercase text-[#8be0b0]">
              {campusActivity.activeTitle ?? "Campus Activity"}
            </span>
            {onCancelActivity && (
              <button
                type="button"
                onClick={onCancelActivity}
                className={`cursor-pointer rounded border border-[#f3efe6]/25 px-2.5 py-1 text-[11px] text-[#e4ddd0] ${motionClass} hover:border-[#df7857] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
              >
                Cancel
              </button>
            )}
          </div>
          <p
            className="mt-2 leading-relaxed text-[#f3efe6]"
            style={{ fontSize: scaledPx(14, uiScale) }}
          >
            {activeActivityPrompt.question}
          </p>
          <div role="group" aria-label="Campus activity options" className="mt-3 space-y-2">
            {activeActivityPrompt.options.map((option, idx) => (
              <button
                key={option.id}
                type="button"
                disabled={!onSubmitActivityChoice}
                onClick={() => onSubmitActivityChoice?.(idx)}
                className={`flex min-h-[42px] w-full cursor-pointer items-center gap-3 rounded border px-3.5 py-2 text-left ${motionClass} ${
                  effectiveHighContrast
                    ? "border-[#f3efe6]/60 bg-[#121612] text-[#ffffff] hover:border-[#8be0b0]"
                    : "border-[#f3efe6]/20 bg-[#19231d] text-[#f3efe6] hover:border-[#48b87d] hover:bg-[#1f2e25]"
                } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0] disabled:cursor-not-allowed disabled:opacity-50`}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#48b87d]/70 bg-[#152c20] font-mono text-xs font-semibold text-[#9be4bc]"
                >
                  {idx + 1}
                </span>
                <span
                  className="font-medium text-[#f3efe6]"
                  style={{ fontSize: scaledPx(13, uiScale) }}
                >
                  {option.label}
                </span>
              </button>
            ))}
          </div>
          <p className="mt-2.5 font-mono text-[11px] text-[#b8c8be]">
            Press 1-{activeActivityPrompt.options.length} or click a response
          </p>
        </div>
      )}

      {/* Active NPC Dialogue Overlay with Accessible Subtitles & Branching Choices */}
      {activeDialogue && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={`Dialogue with ${activeDialogue.npc.name}`}
          className={`pointer-events-auto mx-auto mb-4 w-full max-w-2xl rounded-md border p-5 shadow-2xl ${
            effectiveHighContrast
              ? "border-[#f2be6b] bg-[#080a08]/98"
              : "border-[#d4923a]/60 bg-[#121512]/96"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-xs uppercase text-[#f2be6b]">
                {activeDialogue.npc.role}
              </p>
              <h3
                className="font-semibold text-[#f3efe6]"
                style={{ fontSize: scaledPx(17, uiScale) }}
              >
                {activeDialogue.npc.name}
              </h3>
            </div>
            <div className="flex items-center gap-2">
              {canSkipPresentation && onSkipPresentation && (
                <button
                  type="button"
                  onClick={onSkipPresentation}
                  className={`cursor-pointer rounded border border-[#f3efe6]/25 px-2.5 py-1 text-xs font-medium text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                >
                  Skip
                </button>
              )}
              <span className="font-mono text-xs text-[#d4cec2]">
                {activeDialogue.lineIndex + 1} /{" "}
                {activeDialogue.totalSteps ?? activeDialogue.npc.dialogueLines.length}
              </span>
            </div>
          </div>

          <p
            className="mt-3 leading-relaxed text-[#f3efe6]"
            style={{ fontSize: scaledPx(14, effectiveSubtitleScale) }}
          >
            {activeDialogue.replyText ??
              activeDialogue.nodeText ??
              activeDialogue.npc.dialogueLines[activeDialogue.lineIndex] ??
              activeDialogue.npc.greeting}
          </p>

          {subtitlesEnabled && activeDialogueUrduDraft && (
            <div className="mt-3 rounded border border-[#d4923a]/40 bg-[#1b1e19] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-semibold text-[#f2be6b]">
                  {urduLanguageBanner}
                </span>
              </div>
              <p
                className="mt-1 leading-relaxed text-[#ece7dc]"
                style={{ fontSize: scaledPx(13, effectiveSubtitleScale) }}
              >
                {activeDialogueUrduDraft}
              </p>
            </div>
          )}

          {hasDialogueChoices && activeDialogueChoices && (
            <div
              role="group"
              aria-label="Dialogue reply choices"
              className="mt-4 space-y-2"
            >
              {activeDialogueChoices.map((choice, idx) => (
                <button
                  key={choice.id}
                  type="button"
                  disabled={!onSelectDialogueChoice}
                  onClick={() => onSelectDialogueChoice?.(choice.id)}
                  className={`flex min-h-[44px] w-full cursor-pointer items-start gap-3 rounded border px-3.5 py-2.5 text-left ${motionClass} ${
                    effectiveHighContrast
                      ? "border-[#f3efe6]/60 bg-[#121612] text-[#ffffff] hover:border-[#f2be6b] hover:bg-[#1d221c]"
                      : "border-[#f3efe6]/22 bg-[#1a1e1a] text-[#f3efe6] hover:border-[#d4923a] hover:bg-[#242820]"
                  } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#d4923a]/70 bg-[#2b2113] font-mono text-xs font-semibold text-[#f2be6b]"
                  >
                    {idx + 1}
                  </span>
                  <span className="flex-1">
                    <span
                      className="block font-medium text-[#f3efe6]"
                      style={{ fontSize: scaledPx(13, uiScale) }}
                    >
                      {choice.label}
                    </span>
                    {choice.relationshipHint && (
                      <span className="mt-0.5 block font-mono text-[11px] text-[#d4cec2]">
                        {choice.relationshipHint}
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            {hasDialogueChoices && activeDialogueChoices ? (
              <span className="font-mono text-[11px] text-[#d4cec2]">
                Press 1-{activeDialogueChoices.length}, Tab + Enter, or click a reply
              </span>
            ) : (
              <span className="font-mono text-[11px] text-[#d4cec2]">
                Press {interactKeyLabel} to continue or Esc to close
              </span>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCloseDialogue}
                className={`min-h-[38px] cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs text-[#e4ddd0] ${motionClass} hover:border-[#f3efe6]/55 hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
              >
                Close (Esc)
              </button>
              {(!hasDialogueChoices || !onSelectDialogueChoice) && (
                <button
                  type="button"
                  onClick={onAdvanceDialogue}
                  className={`min-h-[38px] cursor-pointer rounded bg-[#d4923a] px-4 py-1.5 text-xs font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
                >
                  {activeDialogue.lineIndex + 1 < activeDialogue.npc.dialogueLines.length
                    ? `Next (${interactKeyLabel})`
                    : `Finish (${interactKeyLabel})`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Cafeteria Food Stall Quick Panel */}
      {activeFoodMenu && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${activeFoodMenu.vendorName} Menu`}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onCloseFoodMenu?.();
            }
          }}
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0b0d0b]/82 p-4"
        >
          <div
            className={`w-full max-w-md rounded-md border p-5 shadow-2xl ${
              effectiveHighContrast
                ? "border-[#f2be6b] bg-[#080a08]"
                : "border-[#d4923a]/55 bg-[#151815]"
            }`}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#f3efe6]/15 pb-3">
              <div>
                <p className="font-mono text-[11px] uppercase text-[#f2be6b]">
                  Campus Refreshment Stall
                </p>
                <h2
                  className="font-semibold text-[#f3efe6]"
                  style={{ fontSize: scaledPx(17, uiScale) }}
                >
                  {activeFoodMenu.vendorName}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded border border-[#6da364]/50 bg-[#1b241a] px-2.5 py-1 font-mono text-xs font-semibold text-[#b8e0b2]">
                  {progression.credits} CR
                </span>
                <button
                  type="button"
                  onClick={() => onCloseFoodMenu?.()}
                  disabled={!onCloseFoodMenu}
                  className={`min-h-[38px] cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1 text-xs font-medium text-[#f3efe6] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  Close (Esc)
                </button>
              </div>
            </div>

            {activeFoodMenu.items.length === 0 ? (
              <p className="mt-4 rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-4 py-5 text-center text-xs text-[#d4cec2]">
                No items available at this stall right now.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {activeFoodMenu.items.map((item) => {
                  const canAfford = progression.credits >= item.priceCredits;
                  const deficit = item.priceCredits - progression.credits;
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded border border-[#f3efe6]/18 bg-[#1b1f1b] px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="font-semibold text-[#f3efe6]"
                            style={{ fontSize: scaledPx(14, uiScale) }}
                          >
                            {item.name}
                          </span>
                          <span className="rounded-xs bg-[#263324] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#b8e0b2]">
                            +{item.staminaRestore} STA
                          </span>
                        </div>
                        <p
                          className="mt-0.5 text-[#d4cec2]"
                          style={{ fontSize: scaledPx(12, uiScale) }}
                        >
                          {item.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford || !onPurchaseFood}
                        onClick={() => onPurchaseFood?.(item.id)}
                        className={`min-h-[44px] shrink-0 cursor-pointer rounded px-3 py-2 text-xs font-semibold ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] ${
                          canAfford && onPurchaseFood
                            ? "bg-[#d4923a] text-[#141614] hover:bg-[#e5a650] active:bg-[#c2822e]"
                            : "cursor-not-allowed border border-[#f3efe6]/20 bg-[#232723] text-[#c8c2b6]"
                        }`}
                      >
                        {!onPurchaseFood
                          ? "Unavailable"
                          : canAfford
                            ? `Buy (${item.priceCredits} CR)`
                            : `Need ${deficit} CR`}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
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
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onToggleMap();
            }
          }}
          className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#0d0f0d]/82 p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-[600px] flex-col gap-3 overflow-y-auto rounded-md border border-[#f3efe6]/20 bg-[#171a17] p-5 shadow-2xl">
            <div className="flex w-full flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="text-base font-semibold text-[#f3efe6]">Sector H-12 Campus Map</h2>
                <p className="text-xs text-[#d4cec2]">
                  Search verified NUST landmarks, filter categories, set route guidance, or fast-travel. Map geometry © OpenStreetMap contributors.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleMap}
                className={`min-h-[38px] shrink-0 cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium text-[#f3efe6] ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]`}
              >
                Close ({mapKeyLabel})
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
              arenaCheckpointPos={arenaCheckpointPos}
              onSelectLandmark={onFastTravel}
              routeGuidance={routeGuidance}
              onSetRouteGuidance={onSetRouteGuidance}
              shuttlePositions={shuttlePositions}
              shuttleStops={shuttleStops}
              onTravelToArcade={onTravelToArcade}
              reducedMotion={reducedMotion}
            />
          </div>
        </div>
      )}

      {/* Bottom Row: Vitals & Minimap + Subtitles / Prompts / Toasts + Speedometer & Action Bar */}
      <div className="flex items-end justify-between gap-3">
        <div className="pointer-events-auto flex shrink-0 flex-col gap-2">
          {/* Compact Health & Stamina Bars anchored directly above the minimap */}
          <div
            aria-label="Player Vitals"
            className={`w-[164px] rounded border px-2.5 py-2 ${panelBg}`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="tracking-wide text-[#d4cec2]">HP</span>
                <span
                  className={`font-semibold ${
                    resolvedVitals.knockedOut || isLowHealth ? "text-[#f29a86]" : "text-[#f3efe6]"
                  }`}
                >
                  {resolvedVitals.knockedOut
                    ? "KO"
                    : isLowHealth
                      ? `[LOW] ${Math.round(resolvedVitals.health)}`
                      : Math.round(resolvedVitals.health)}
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
                  className={`h-full ${barWidthMotion} ${
                    isLowHealth ? "bg-[#df7857]" : "bg-[#6da364]"
                  }`}
                  style={{ width: `${healthPct}%` }}
                />
              </div>
            </div>

            <div className="mt-1.5 space-y-1">
              <div className="flex items-center justify-between font-mono text-[10px]">
                <span className="tracking-wide text-[#d4cec2]">STA</span>
                {resolvedVitals.exhausted ? (
                  <span className="text-[9px] font-semibold uppercase tracking-wide text-[#f2be6b]">
                    EXHAUSTED
                  </span>
                ) : (
                  <span className="font-semibold text-[#e4ddd0]">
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
                  className={`h-full ${staminaMotion} ${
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
                arenaCheckpointPos={arenaCheckpointPos}
                routeGuidance={routeGuidance}
                shuttlePositions={shuttlePositions}
                shuttleStops={shuttleStops}
                reducedMotion={reducedMotion}
              />
            </button>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col items-center gap-2">
          {subtitlesEnabled && subtitleBanner && !activeDialogue && (
            <div
              role="status"
              aria-live="polite"
              aria-label="Live dialogue subtitles"
              className={`max-w-xl rounded border px-4 py-2.5 text-center ${
                effectiveHighContrast
                  ? "border-[#f2be6b] bg-[#080a08]/98"
                  : "border-[#f3efe6]/30 bg-[#0d100d]/94"
              }`}
            >
              <p
                className="leading-snug text-[#f3efe6]"
                style={{ fontSize: scaledPx(13, effectiveSubtitleScale) }}
              >
                <span className="font-semibold text-[#f2be6b]">{subtitleBanner.speaker}: </span>
                <span>{subtitleBanner.text}</span>
              </p>
              {subtitleBanner.urduDraft && (
                <p
                  className="mt-1 text-[#d4cec2]"
                  style={{ fontSize: scaledPx(12, effectiveSubtitleScale) }}
                >
                  {subtitleBanner.urduDraft}
                </p>
              )}
            </div>
          )}

          {interactionPrompt && !activeDialogue && !activeFoodMenu && (
            <div
              className="rounded border border-[#d4923a]/65 bg-[#181612]/94 px-4 py-2 font-medium text-[#f3efe6]"
              style={{ fontSize: scaledPx(12, uiScale) }}
            >
              {interactionPrompt}
            </div>
          )}

          {!interactionPrompt &&
            !activeDialogue &&
            !activeFoodMenu &&
            campusActivity &&
            !campusActivity.activeTitle &&
            campusActivity.nearbyPrompt && (
              <div
                className="rounded border border-[#48b87d]/65 bg-[#121f17]/94 px-4 py-2 font-medium text-[#e6f7ed]"
                style={{ fontSize: scaledPx(12, uiScale) }}
              >
                {campusActivity.nearbyPrompt}
              </div>
            )}

          {visibleNotifications.slice(0, 2).map((n) => {
            const titleColor =
              n.tone === "success"
                ? "text-[#a6d99e]"
                : n.tone === "warning"
                  ? "text-[#f29a86]"
                  : "text-[#f2be6b]";
            const tonePrefix =
              n.tone === "success" ? "[OK]" : n.tone === "warning" ? "[WARN]" : "[INFO]";
            return (
              <div
                key={n.id}
                role="status"
                aria-live="polite"
                className={`max-w-md rounded border px-3.5 py-2 text-xs ${panelBg}`}
              >
                <span className={`font-mono font-semibold ${titleColor}`}>{tonePrefix} </span>
                <span className={`font-semibold ${titleColor}`}>{n.title}: </span>
                <span className="text-[#ece7dc]">{n.body}</span>
              </div>
            );
          })}
        </div>

        <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-2">
          <div className={`rounded border px-3.5 py-2 text-right ${panelBg}`}>
            <div className="flex items-baseline justify-end gap-1.5">
              <span className="font-mono text-2xl font-semibold text-[#f3efe6]">{speedKmh}</span>
              <span className="font-mono text-xs text-[#c8c2b6]">KM/H</span>
            </div>
            <p className="text-xs text-[#d4cec2]">{occupancyLabel}</p>
          </div>

          <div className="flex flex-wrap justify-end gap-1.5">
            <button
              type="button"
              onClick={onToggleMap}
              className={`min-h-[36px] cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${panelBg}`}
            >
              Map [{mapKeyLabel}]
            </button>
            <button
              type="button"
              onClick={onTogglePhotoMode}
              className={`min-h-[36px] cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${panelBg}`}
            >
              Photo [{photoKeyLabel}]
            </button>
            <button
              type="button"
              onClick={onToggleTelemetry}
              className={`min-h-[36px] cursor-pointer rounded border px-2.5 py-1.5 text-xs font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${panelBg}`}
            >
              Stats [F3]
            </button>
            <button
              type="button"
              onClick={onOpenPause}
              className={`min-h-[36px] cursor-pointer rounded bg-[#d4923a] px-3 py-1.5 text-xs font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
            >
              Menu [Esc]
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
