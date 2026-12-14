"use client";

import type {
  AccessibilitySettings,
  AudioSettings,
  GraphicsPresetId,
  GraphicsSettings,
  H12WorldData,
  KeyBindings,
  LandmarkCategory,
  LandmarkSearchResult,
  MissionDef,
  RemappableAction,
  RemappableKeyBindings,
  VerifiedLandmark,
} from "@h12/content";
import {
  DEFAULT_KEY_BINDINGS,
  DEFAULT_REMAPPABLE_KEY_BINDINGS,
  GRAPHICS_PRESETS,
  OUTFIT_PRESETS,
  REMAPPABLE_ACTIONS,
  resolveLandmarkQuery,
  sanitizeKeyBindings,
  toLegacyKeyBindings,
  UNVERIFIED_LOCATION_LABEL,
  VERIFIED_CAMPUS_LANDMARKS,
} from "@h12/content";
import type { EconomyStateSnapshot, MissionStatus, WeatherPreset } from "@h12/gameplay";
import { useEffect, useMemo, useState } from "react";

export interface CastRelationshipEntry {
  id: string;
  name: string;
  role: string;
  tier: "warm" | "neutral" | "cool";
  score: number;
}

export interface PauseDrawerSettingsSnapshot {
  graphics: GraphicsSettings;
  audio: AudioSettings;
  accessibility: AccessibilitySettings;
  keyBindings: KeyBindings;
}

export interface PauseDrawerProps {
  open: boolean;
  onClose: () => void;
  onResume: () => void;
  onSave: () => Promise<void>;
  onLoad: () => Promise<void>;
  onExportSave: () => string;
  onImportSave: (raw: string) => { ok: boolean; error?: string };
  onExportDiagnostics?: () => string | null;
  onRecover: () => void;
  onToggleFullscreen: () => void;
  onTeleportToArena?: () => void;
  missions: Array<{ mission: MissionDef; status: MissionStatus }>;
  activeMissionId: string | null;
  onStartMission: (id: string) => void;
  onAbandonMission: () => void;
  weather: WeatherPreset;
  timeOfDayHours: number;
  onSetWeather: (w: WeatherPreset) => void;
  onSetTimeOfDay: (h: number) => void;
  progression: EconomyStateSnapshot;
  onEquipOutfit: (id: string) => { ok: boolean; reason?: string };
  graphics: GraphicsSettings;
  audio: AudioSettings;
  accessibility: AccessibilitySettings;
  keyBindings: KeyBindings;
  onSelectPreset: (preset: Exclude<GraphicsPresetId, "custom">) => void;
  onUpdateGraphics: (next: GraphicsSettings) => void;
  onUpdateAudio: (next: AudioSettings) => void;
  onUpdateAccessibility: (next: AccessibilitySettings) => void;
  onUpdateKeyBindings: (next: KeyBindings) => void;
  onSettingsChange?: (next: PauseDrawerSettingsSnapshot) => void;
  world: H12WorldData;
  castRelationships?: ReadonlyArray<CastRelationshipEntry>;
  onFastTravel?: (x: number, z: number, name: string) => void;
  onSetRouteGuidance?: (landmarkId: string | null) => void;
  onTravelToArcade?: () => void;
  onReturnToCampus?: () => void;
  activeRouteLandmarkId?: string | null;
  inArcadeDistrict?: boolean;
}

type DrawerTab = "play" | "directory" | "missions" | "environment" | "wardrobe" | "settings";

export type DirectoryCategoryFilter = "all" | LandmarkCategory;

export interface VerifiedDirectoryQueryResult {
  readonly landmarks: readonly VerifiedLandmark[];
  readonly searchResult: LandmarkSearchResult | null;
}

interface LightingPresetOption {
  id: WeatherPreset;
  label: string;
  timeOfDayHours: number;
  clockLabel: string;
  hdriNote: string;
}

export interface KeyBindingResolution {
  nextBindings: KeyBindings;
  conflictAction: keyof KeyBindings | null;
  swappedToCode: string | null;
}

export interface RemappableKeyBindingResolution {
  nextBindings: RemappableKeyBindings;
  conflictAction: RemappableAction | null;
  swappedToCode: string | null;
}

const KEY_ACTION_LABELS: Record<keyof KeyBindings, string> = {
  forward: "Move Forward",
  backward: "Move Backward",
  left: "Strafe Left",
  right: "Strafe Right",
  sprint: "Sprint",
  jump: "Jump / Dodge",
  crouch: "Crouch",
  interact: "Interact / Talk",
  vehicle: "Enter / Exit Vehicle",
  camera: "Switch Camera",
  map: "Campus Map",
  photo: "Photo Mode",
  recover: "Recover Position",
};

export const REMAPPABLE_ACTION_LABELS: Record<RemappableAction, string> = {
  moveForward: "Move Forward",
  moveBackward: "Move Backward",
  moveLeft: "Strafe Left",
  moveRight: "Strafe Right",
  sprint: "Sprint",
  interact: "Interact / Talk",
  vehicleToggle: "Enter / Exit Vehicle",
  cameraToggle: "Switch Camera",
  mapToggle: "Campus Map",
  photoToggle: "Photo Mode",
  shuttleToggle: "Board / Alight Shuttle",
};

const EXTRA_LEGACY_ACTIONS: readonly (keyof KeyBindings)[] = ["jump", "crouch", "recover"];

const DIRECTORY_CATEGORY_FILTERS: readonly { id: DirectoryCategoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "school", label: "Schools" },
  { id: "library", label: "Library" },
  { id: "dining", label: "Dining" },
  { id: "sports", label: "Sports" },
  { id: "health", label: "Health" },
  { id: "auditorium", label: "Auditorium" },
  { id: "civic", label: "Civic" },
];

export const GRAPHICS_PRESET_TRADEOFFS: Record<
  Exclude<GraphicsPresetId, "custom">,
  { label: string; summary: string }
> = {
  low: {
    label: "Low",
    summary:
      "Reduces internal render scale to 75%, uses 512 px shadow maps, disables antialiasing, shortens draw distance to 320 m, and lowers pedestrian and traffic caps.",
  },
  medium: {
    label: "Medium (Safe Baseline)",
    summary:
      "Native 100% render scale with 1024 px shadows, antialiasing enabled, 520 m draw distance, and balanced pedestrian (16) and traffic (6) caps.",
  },
  high: {
    label: "High",
    summary:
      "Native 100% render scale with sharper 2048 px shadows, wider 760 m draw distance, and denser campus activity (24 pedestrians, 9 traffic vehicles).",
  },
  ultra: {
    label: "Ultra",
    summary:
      "Supersamples to 125% render scale with 2048 px shadows, full 100% vegetation density, 960 m draw distance, and elevated crowd and traffic caps.",
  },
  cinematic: {
    label: "Cinematic",
    summary:
      "Maximum detail for captures and high-end GPUs: 150% render scale, 4096 px shadows, 1200 m draw distance, full foliage, and maximum campus population.",
  },
};

export function resolveKeyBindingChange(
  current: KeyBindings,
  action: keyof KeyBindings,
  nextCode: string
): KeyBindingResolution {
  const previousCode = current[action];
  const actions = Object.keys(current) as Array<keyof KeyBindings>;
  const conflictAction =
    actions.find((other) => other !== action && current[other] === nextCode) ?? null;

  if (!conflictAction) {
    return {
      nextBindings: { ...current, [action]: nextCode },
      conflictAction: null,
      swappedToCode: null,
    };
  }

  const swappedToCode = previousCode !== nextCode ? previousCode : "";
  return {
    nextBindings: {
      ...current,
      [action]: nextCode,
      [conflictAction]: swappedToCode,
    },
    conflictAction,
    swappedToCode,
  };
}

/**
 * Pure helper resolving a remappable keybinding change against the canonical Wave 1
 * `REMAPPABLE_ACTIONS` map, swapping conflicting actions and passing through `sanitizeKeyBindings`
 * so movement controls remain conflict-free (M04-T03).
 */
export function resolveRemappableKeyBindingChange(
  current: RemappableKeyBindings,
  action: RemappableAction,
  nextCode: string
): RemappableKeyBindingResolution {
  const sanitizedCurrent = sanitizeKeyBindings(current);
  const trimmedCode = nextCode.trim();
  if (!trimmedCode) {
    return {
      nextBindings: sanitizedCurrent,
      conflictAction: null,
      swappedToCode: null,
    };
  }

  const previousCode = sanitizedCurrent[action];
  const conflictAction =
    REMAPPABLE_ACTIONS.find(
      (other) => other !== action && sanitizedCurrent[other] === trimmedCode
    ) ?? null;

  if (!conflictAction) {
    return {
      nextBindings: sanitizeKeyBindings({
        ...sanitizedCurrent,
        [action]: trimmedCode,
      }),
      conflictAction: null,
      swappedToCode: null,
    };
  }

  const swappedToCode = previousCode !== trimmedCode ? previousCode : null;
  const candidate: Record<string, string> = {
    ...sanitizedCurrent,
    [action]: trimmedCode,
    [conflictAction]: swappedToCode ?? DEFAULT_REMAPPABLE_KEY_BINDINGS[conflictAction],
  };

  return {
    nextBindings: sanitizeKeyBindings(candidate),
    conflictAction,
    swappedToCode,
  };
}

export interface ExtraLegacyKeyBindingResolution {
  nextRemappable: RemappableKeyBindings;
  nextLegacy: KeyBindings;
  conflictLabel: string | null;
  swappedToCode: string | null;
}

function formatShortKeyLabel(code: string | undefined | null): string {
  if (!code) return "";
  const trimmed = code.trim();
  if (trimmed.startsWith("Key") && trimmed.length === 4) return trimmed.slice(3);
  if (trimmed.startsWith("Digit") && trimmed.length === 6) return trimmed.slice(5);
  if (trimmed === "Space") return "Space";
  if (trimmed === "ShiftLeft" || trimmed === "ShiftRight") return "Shift";
  if (trimmed === "ControlLeft" || trimmed === "ControlRight") return "Ctrl";
  return trimmed;
}

/**
 * Pure helper resolving a legacy extra action (`jump`, `crouch`, `recover`) rebind against
 * BOTH `RemappableKeyBindings` (including `shuttleToggle`) and `KeyBindings`, always passing
 * through `toLegacyKeyBindings` so PauseDrawer, SaveSystem, and InputManager never diverge.
 */
export function resolveExtraLegacyKeyBindingChange(
  remappable: RemappableKeyBindings,
  legacy: KeyBindings,
  action: keyof KeyBindings,
  nextCode: string
): ExtraLegacyKeyBindingResolution {
  const sanitizedRemappable = sanitizeKeyBindings(remappable);
  const currentLegacy = toLegacyKeyBindings(sanitizedRemappable, legacy);
  const trimmedCode = nextCode.trim();
  if (!trimmedCode) {
    return {
      nextRemappable: sanitizedRemappable,
      nextLegacy: currentLegacy,
      conflictLabel: null,
      swappedToCode: null,
    };
  }

  const previousCode = currentLegacy[action];
  const remappableConflict =
    REMAPPABLE_ACTIONS.find((other) => sanitizedRemappable[other] === trimmedCode) ?? null;

  if (remappableConflict) {
    const swapTarget =
      previousCode && previousCode !== trimmedCode
        ? previousCode
        : DEFAULT_REMAPPABLE_KEY_BINDINGS[remappableConflict];
    const nextRemappable = sanitizeKeyBindings({
      ...sanitizedRemappable,
      [remappableConflict]: swapTarget,
    });
    const nextLegacy = toLegacyKeyBindings(nextRemappable, {
      ...currentLegacy,
      [action]: trimmedCode,
    });
    return {
      nextRemappable,
      nextLegacy,
      conflictLabel: REMAPPABLE_ACTION_LABELS[remappableConflict],
      swappedToCode: nextRemappable[remappableConflict],
    };
  }

  const resolution = resolveKeyBindingChange(currentLegacy, action, trimmedCode);
  const nextRemappable = sanitizeKeyBindings({
    ...sanitizedRemappable,
    ...resolution.nextBindings,
  });
  const nextLegacy = toLegacyKeyBindings(nextRemappable, resolution.nextBindings);
  return {
    nextRemappable,
    nextLegacy,
    conflictLabel: resolution.conflictAction ? KEY_ACTION_LABELS[resolution.conflictAction] : null,
    swappedToCode: resolution.swappedToCode,
  };
}

export function findDuplicateKeyBindingActions(
  bindings: KeyBindings
): ReadonlySet<keyof KeyBindings> {
  const byCode = new Map<string, Array<keyof KeyBindings>>();
  for (const action of Object.keys(bindings) as Array<keyof KeyBindings>) {
    const code = bindings[action];
    if (!code) continue;
    const list = byCode.get(code) ?? [];
    list.push(action);
    byCode.set(code, list);
  }
  const duplicates = new Set<keyof KeyBindings>();
  for (const actions of byCode.values()) {
    if (actions.length > 1) {
      for (const action of actions) duplicates.add(action);
    }
  }
  return duplicates;
}

/**
 * Pure helper powering the Verified Campus Directory panel inside PauseDrawer.
 * Applies official `resolveLandmarkQuery` semantics when searching and category filtering otherwise.
 */
export function getVerifiedDirectoryEntries(
  categoryFilter: DirectoryCategoryFilter = "all",
  query = ""
): VerifiedDirectoryQueryResult {
  const trimmed = query.trim();
  if (trimmed.length > 0) {
    const searchResult = resolveLandmarkQuery(trimmed);
    if (searchResult.status === "found") {
      return { landmarks: [searchResult.landmark], searchResult };
    }
    if (searchResult.status === "ambiguous") {
      return { landmarks: [...searchResult.candidateLandmarks], searchResult };
    }
    return { landmarks: [], searchResult };
  }

  const landmarks =
    categoryFilter === "all"
      ? [...VERIFIED_CAMPUS_LANDMARKS]
      : VERIFIED_CAMPUS_LANDMARKS.filter((lm) => lm.category === categoryFilter);

  return { landmarks, searchResult: null };
}

const LIGHTING_PRESETS: readonly LightingPresetOption[] = [
  {
    id: "clear_day",
    label: "Noon Daylight",
    timeOfDayHours: 12.5,
    clockLabel: "12:30 PKT",
    hdriNote: "Midday PureSky HDRI",
  },
  {
    id: "golden_hour",
    label: "Golden Hour",
    timeOfDayHours: 17.2,
    clockLabel: "17:12 PKT",
    hdriNote: "Belfast Sunset HDRI",
  },
  {
    id: "winter_haze",
    label: "Winter Haze",
    timeOfDayHours: 8.4,
    clockLabel: "08:24 PKT",
    hdriNote: "Overcast Mist HDRI",
  },
  {
    id: "monsoon_rain",
    label: "Monsoon Rain",
    timeOfDayHours: 15.5,
    clockLabel: "15:30 PKT",
    hdriNote: "Monsoon Overcast HDRI",
  },
  {
    id: "night_clear",
    label: "Clear Night",
    timeOfDayHours: 21.2,
    clockLabel: "21:12 PKT",
    hdriNote: "Clarens Night HDRI",
  },
];

export function PauseDrawer(props: PauseDrawerProps) {
  const {
    open,
    onClose,
    graphics,
    audio,
    accessibility,
    keyBindings,
    onUpdateGraphics,
    onUpdateAudio,
    onUpdateAccessibility,
    onUpdateKeyBindings,
    onSettingsChange,
  } = props;

  const [tab, setTab] = useState<DrawerTab>("play");
  const [saveBusy, setSaveBusy] = useState<"saving" | "loading" | "importing" | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{
    text: string;
    tone: "ok" | "error" | "info";
  } | null>(null);
  const [wardrobeMessage, setWardrobeMessage] = useState<{
    text: string;
    tone: "ok" | "error";
  } | null>(null);
  const [graphicsMessage, setGraphicsMessage] = useState<string | null>(null);
  const [rebindNotice, setRebindNotice] = useState<{
    tone: "info" | "warning";
    text: string;
  } | null>(null);
  const [importText, setImportText] = useState("");
  const [rebindingRemappable, setRebindingRemappable] = useState<RemappableAction | null>(null);
  const [rebindingLegacy, setRebindingLegacy] = useState<keyof KeyBindings | null>(null);
  const [directoryCategory, setDirectoryCategory] = useState<DirectoryCategoryFilter>("all");
  const [directoryQuery, setDirectoryQuery] = useState<string>("");

  const activeRemappableBindings: RemappableKeyBindings = useMemo(
    () => sanitizeKeyBindings(accessibility.keyBindings ?? keyBindings),
    [accessibility.keyBindings, keyBindings]
  );

  const effectiveLegacyBindings: KeyBindings = useMemo(
    () => toLegacyKeyBindings(activeRemappableBindings, keyBindings),
    [activeRemappableBindings, keyBindings]
  );

  const directoryData = useMemo(
    () => getVerifiedDirectoryEntries(directoryCategory, directoryQuery),
    [directoryCategory, directoryQuery]
  );

  const commitGraphics = (nextGraphics: GraphicsSettings) => {
    onUpdateGraphics(nextGraphics);
    onSettingsChange?.({
      graphics: nextGraphics,
      audio,
      accessibility,
      keyBindings,
    });
  };

  const commitAudio = (nextAudio: AudioSettings) => {
    onUpdateAudio(nextAudio);
    onSettingsChange?.({
      graphics,
      audio: nextAudio,
      accessibility,
      keyBindings,
    });
  };

  const commitAccessibility = (
    nextAccessibility: AccessibilitySettings,
    nextLegacyKeyBindings: KeyBindings = keyBindings
  ) => {
    onUpdateAccessibility(nextAccessibility);
    if (nextLegacyKeyBindings !== keyBindings) {
      onUpdateKeyBindings(nextLegacyKeyBindings);
    }
    onSettingsChange?.({
      graphics,
      audio,
      accessibility: nextAccessibility,
      keyBindings: nextLegacyKeyBindings,
    });
  };

  // Global keyboard handler while drawer is open: rebinding capture + clean Escape dismissal
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (rebindingRemappable) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        if (event.key === "Escape") {
          setRebindingRemappable(null);
          setRebindNotice({
            tone: "info",
            text: `Cancelled rebinding for ${REMAPPABLE_ACTION_LABELS[rebindingRemappable]}.`,
          });
          return;
        }

        const resolution = resolveRemappableKeyBindingChange(
          activeRemappableBindings,
          rebindingRemappable,
          event.code
        );
        const nextAccessibility: AccessibilitySettings = {
          ...accessibility,
          keyBindings: resolution.nextBindings,
        };
        const nextLegacy = toLegacyKeyBindings(resolution.nextBindings, effectiveLegacyBindings);
        const bumpedExtra = EXTRA_LEGACY_ACTIONS.find(
          (extra) => effectiveLegacyBindings[extra] !== nextLegacy[extra]
        );
        onUpdateAccessibility(nextAccessibility);
        onUpdateKeyBindings(nextLegacy);
        onSettingsChange?.({
          graphics,
          audio,
          accessibility: nextAccessibility,
          keyBindings: nextLegacy,
        });
        setRebindingRemappable(null);

        if (resolution.conflictAction) {
          const targetLabel = REMAPPABLE_ACTION_LABELS[rebindingRemappable];
          const conflictLabel = REMAPPABLE_ACTION_LABELS[resolution.conflictAction];
          const swappedText = resolution.swappedToCode
            ? `Swapped ${conflictLabel} to ${resolution.swappedToCode}.`
            : `Updated ${conflictLabel} safely.`;
          setRebindNotice({
            tone: "warning",
            text: `Key conflict resolved: ${event.code} was assigned to ${conflictLabel}. Assigned ${event.code} to ${targetLabel}. ${swappedText}`,
          });
        } else if (bumpedExtra) {
          const targetLabel = REMAPPABLE_ACTION_LABELS[rebindingRemappable];
          const extraLabel = KEY_ACTION_LABELS[bumpedExtra];
          setRebindNotice({
            tone: "warning",
            text: `Key conflict resolved: ${event.code} was assigned to ${extraLabel}. Assigned ${event.code} to ${targetLabel}. Reassigned ${extraLabel} to ${nextLegacy[bumpedExtra]}.`,
          });
        } else {
          setRebindNotice({
            tone: "info",
            text: `Assigned ${event.code} to ${REMAPPABLE_ACTION_LABELS[rebindingRemappable]}.`,
          });
        }
        return;
      }

      if (rebindingLegacy) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();

        if (event.key === "Escape") {
          setRebindingLegacy(null);
          setRebindNotice({
            tone: "info",
            text: `Cancelled rebinding for ${KEY_ACTION_LABELS[rebindingLegacy]}.`,
          });
          return;
        }

        const resolution = resolveExtraLegacyKeyBindingChange(
          activeRemappableBindings,
          effectiveLegacyBindings,
          rebindingLegacy,
          event.code
        );
        const nextAccessibility: AccessibilitySettings = {
          ...accessibility,
          keyBindings: resolution.nextRemappable,
        };
        onUpdateAccessibility(nextAccessibility);
        onUpdateKeyBindings(resolution.nextLegacy);
        onSettingsChange?.({
          graphics,
          audio,
          accessibility: nextAccessibility,
          keyBindings: resolution.nextLegacy,
        });
        setRebindingLegacy(null);

        const assignedCode = resolution.nextLegacy[rebindingLegacy];
        if (resolution.conflictLabel) {
          const targetLabel = KEY_ACTION_LABELS[rebindingLegacy];
          const swappedText = resolution.swappedToCode
            ? `Swapped ${resolution.conflictLabel} to ${resolution.swappedToCode}.`
            : `Updated ${resolution.conflictLabel} safely.`;
          setRebindNotice({
            tone: "warning",
            text: `Key conflict resolved: ${event.code} was already assigned to ${resolution.conflictLabel}. Assigned ${assignedCode} to ${targetLabel}. ${swappedText}`,
          });
        } else {
          setRebindNotice({
            tone: "info",
            text: `Assigned ${assignedCode} to ${KEY_ACTION_LABELS[rebindingLegacy]}.`,
          });
        }
        return;
      }

      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    open,
    rebindingRemappable,
    rebindingLegacy,
    activeRemappableBindings,
    effectiveLegacyBindings,
    accessibility,
    graphics,
    audio,
    onUpdateAccessibility,
    onUpdateKeyBindings,
    onSettingsChange,
    onClose,
  ]);

  if (!open) return null;

  const motionClass = accessibility.reducedMotion ? "transition-none" : "transition";
  const duplicateActions = findDuplicateKeyBindingActions(effectiveLegacyBindings);
  const speechVolume =
    typeof audio.speechVolume === "number" && Number.isFinite(audio.speechVolume)
      ? audio.speechVolume
      : 0.85;
  const subtitleScale =
    typeof accessibility.subtitleScale === "number" &&
    Number.isFinite(accessibility.subtitleScale)
      ? accessibility.subtitleScale
      : 1.0;
  const resolvedArcadeTravel = props.onTravelToArcade ?? props.onTeleportToArena;

  const handleSave = async () => {
    if (saveBusy !== null) return;
    setSaveBusy("saving");
    setSaveFeedback({ tone: "info", text: "Saving progress to local IndexedDB..." });
    try {
      await props.onSave();
      setSaveFeedback({ tone: "ok", text: "Progress stored locally in IndexedDB." });
    } catch (err) {
      const detail =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Local IndexedDB storage is unavailable in this browser session.";
      setSaveFeedback({ tone: "error", text: `Save failed: ${detail}` });
    } finally {
      setSaveBusy(null);
    }
  };

  const handleLoad = async () => {
    if (saveBusy !== null) return;
    setSaveBusy("loading");
    setSaveFeedback({ tone: "info", text: "Verifying and loading saved session..." });
    try {
      await props.onLoad();
      setSaveFeedback({ tone: "ok", text: "Loaded saved session." });
    } catch (err) {
      const detail =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "No saved session found or save checksum could not be verified.";
      setSaveFeedback({ tone: "error", text: `Load failed: ${detail}` });
    } finally {
      setSaveBusy(null);
    }
  };

  const handleExportDownload = () => {
    try {
      const json = props.onExportSave();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "project-h12-save.json";
      a.click();
      URL.revokeObjectURL(url);
      setSaveFeedback({ tone: "ok", text: "Downloaded verified save JSON." });
    } catch (err) {
      const detail =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Could not export save JSON.";
      setSaveFeedback({ tone: "error", text: `Export failed: ${detail}` });
    }
  };

  const handleExportDiagnostics = () => {
    if (!props.onExportDiagnostics) return;
    try {
      const json = props.onExportDiagnostics();
      if (!json) {
        setSaveFeedback({
          tone: "error",
          text: "Runtime diagnostics are currently unavailable.",
        });
        return;
      }
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "project-h12-diagnostics.json";
      a.click();
      URL.revokeObjectURL(url);
      setSaveFeedback({ tone: "ok", text: "Downloaded runtime diagnostics JSON." });
    } catch (err) {
      const detail =
        err instanceof Error && err.message.trim().length > 0
          ? err.message
          : "Could not export runtime diagnostics.";
      setSaveFeedback({ tone: "error", text: `Diagnostics export failed: ${detail}` });
    }
  };

  const handleImportSubmit = () => {
    if (saveBusy !== null) return;
    setSaveBusy("importing");
    try {
      const res = props.onImportSave(importText);
      if (res.ok) {
        setSaveFeedback({ tone: "ok", text: "Imported and restored verified save data." });
        setImportText("");
      } else {
        setSaveFeedback({
          tone: "error",
          text: `Import failed: ${res.error ?? "Invalid save envelope."}`,
        });
      }
    } catch (err) {
      const detail =
        err instanceof Error && err.message.trim().length > 0 ? err.message : "Import failed.";
      setSaveFeedback({ tone: "error", text: `Import failed: ${detail}` });
    } finally {
      setSaveBusy(null);
    }
  };

  const handleEquipOutfit = (outfitId: string, outfitName: string) => {
    const res = props.onEquipOutfit(outfitId);
    if (res.ok) {
      setWardrobeMessage({
        text: `Equipped ${outfitName}. Applied full rigged 3D character model.`,
        tone: "ok",
      });
    } else {
      setWardrobeMessage({
        text: res.reason ?? "Could not equip outfit.",
        tone: "error",
      });
    }
  };

  const handleApplyLightingPreset = (preset: LightingPresetOption) => {
    props.onSetWeather(preset.id);
    props.onSetTimeOfDay(preset.timeOfDayHours);
  };

  const handleTravelToArcade = () => {
    if (!resolvedArcadeTravel) return;
    resolvedArcadeTravel();
    props.onResume();
  };

  const handleReturnToCampus = () => {
    if (!props.onReturnToCampus) return;
    props.onReturnToCampus();
    props.onResume();
  };

  const handleResetSafeMediumDefaults = () => {
    props.onSelectPreset("medium");
    setGraphicsMessage(
      "Applied Safe Medium defaults (100% render scale, 1024 px shadows, 520 m draw distance, 16 pedestrians, 6 traffic)."
    );
  };

  const handleResetDefaultKeyBindings = () => {
    setRebindingRemappable(null);
    setRebindingLegacy(null);
    const defaultRemappable: RemappableKeyBindings = { ...DEFAULT_REMAPPABLE_KEY_BINDINGS };
    const defaultLegacy: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
    const nextAccessibility: AccessibilitySettings = {
      ...accessibility,
      keyBindings: defaultRemappable,
    };
    commitAccessibility(nextAccessibility, defaultLegacy);
    setRebindNotice({
      tone: "info",
      text: "Restored default keyboard bindings with zero conflicts.",
    });
  };

  const hasCastRelationships =
    Boolean(props.castRelationships) && (props.castRelationships?.length ?? 0) > 0;

  const tabs: Array<{ id: DrawerTab; label: string }> = [
    { id: "play", label: "Session" },
    { id: "directory", label: "Campus Directory" },
    { id: "missions", label: hasCastRelationships ? "Missions & Cast" : "Missions" },
    { id: "environment", label: "Atmosphere" },
    { id: "wardrobe", label: "Wardrobe" },
    { id: "settings", label: "Settings" },
  ];

  const activePresetDescription =
    graphics.preset === "custom"
      ? "Custom overrides active. Use the sliders below or reset to Safe Medium defaults if visual clarity or responsiveness drops."
      : GRAPHICS_PRESET_TRADEOFFS[graphics.preset].summary;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PROJECT H-12 Pause Menu"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0f0d]/85 p-4 text-[#f3efe6]"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-md border border-[#f3efe6]/20 bg-[#171a17] shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f3efe6]/15 px-6 py-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#f2be6b]">
              Sector H-12 Simulation Paused
            </p>
            <h2 className="text-xl font-semibold text-[#f3efe6]">PROJECT H-12</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={props.onResume}
              className={`min-h-[40px] cursor-pointer rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614] ${motionClass} hover:bg-[#e1a24c] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
            >
              Resume Campus
            </button>
          </div>
        </header>

        <nav
          aria-label="Pause Menu Sections"
          className="flex flex-wrap gap-1 border-b border-[#f3efe6]/12 bg-[#121512] px-4 py-2"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setRebindingRemappable(null);
                setRebindingLegacy(null);
              }}
              className={`min-h-[40px] cursor-pointer rounded px-3.5 py-2 text-sm font-medium ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                tab === t.id
                  ? "bg-[#2a3329] text-[#f3efe6]"
                  : "text-[#d4cec2] hover:bg-[#1f241f] hover:text-[#f3efe6]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === "play" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={saveBusy !== null}
                  onClick={() => void handleSave()}
                  className={`cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {saveBusy === "saving" ? "Saving Progress..." : "Save Progress Locally"}
                  <span className="mt-0.5 block text-xs text-[#c8c2b6]">
                    Writes checksum-verified state to IndexedDB
                  </span>
                </button>
                <button
                  type="button"
                  disabled={saveBusy !== null}
                  onClick={() => void handleLoad()}
                  className={`cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {saveBusy === "loading" ? "Loading Saved Progress..." : "Load Saved Progress"}
                  <span className="mt-0.5 block text-xs text-[#c8c2b6]">
                    Restores position, credits, outfits, and quests
                  </span>
                </button>
                <button
                  type="button"
                  onClick={props.onRecover}
                  className={`cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                >
                  Recover Position ({formatShortKeyLabel(effectiveLegacyBindings.recover) || "R"})
                  <span className="mt-0.5 block text-xs text-[#c8c2b6]">
                    Returns player or vehicle safely to clear ground
                  </span>
                </button>
                <button
                  type="button"
                  onClick={props.onToggleFullscreen}
                  className={`cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                >
                  Toggle Fullscreen Viewport
                  <span className="mt-0.5 block text-xs text-[#c8c2b6]">
                    Switch between browser window and fullscreen
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!resolvedArcadeTravel}
                  onClick={handleTravelToArcade}
                  className={`cursor-pointer rounded border border-[#d4923a]/60 bg-[#262015] px-4 py-3 text-left text-sm font-semibold text-[#f3efe6] ${motionClass} hover:border-[#f2be6b] hover:bg-[#312818] active:bg-[#1f1a11] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:border-[#f3efe6]/15 disabled:bg-[#1c1f1c] disabled:opacity-55 sm:col-span-2`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span>Travel to South Ring Action Arena (Fictional)</span>
                    <span className="rounded-xs border border-[#d4923a]/45 bg-[#1b1710] px-2 py-0.5 font-mono text-[10px] uppercase text-[#f2be6b]">
                      {resolvedArcadeTravel ? "Disconnected Off-Campus" : "Coming Soon"}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs font-normal text-[#dfd7c8]">
                    {resolvedArcadeTravel
                      ? "Travel to the disconnected non-campus proving ground for opt-in non-lethal sparring and stunt pursuits."
                      : "Fast travel to the disconnected Fictional Arcade District activates once engine wiring completes."}
                  </span>
                </button>
                {props.onReturnToCampus && (
                  <button
                    type="button"
                    onClick={handleReturnToCampus}
                    className={`cursor-pointer rounded border border-[#48b87d]/60 bg-[#13241b] px-4 py-3 text-left text-sm font-semibold text-[#d5f8e5] ${motionClass} hover:border-[#8be0b0] hover:bg-[#193024] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0] sm:col-span-2`}
                  >
                    Return to Peaceful Sector H-12 Campus
                    <span className="mt-0.5 block text-xs font-normal text-[#c2ded0]">
                      Exits off-campus arcade zones and places you safely on Scholars Avenue near NUST Central Library.
                    </span>
                  </button>
                )}
              </div>

              {saveFeedback && (
                <p
                  role={saveFeedback.tone === "error" ? "alert" : "status"}
                  aria-live={saveFeedback.tone === "error" ? "assertive" : "polite"}
                  className={`rounded border px-3.5 py-2 text-sm ${
                    saveFeedback.tone === "error"
                      ? "border-[#df7857]/70 bg-[#281b17] text-[#f7d8cf]"
                      : saveFeedback.tone === "ok"
                        ? "border-[#6da364]/55 bg-[#1b241a] text-[#e4f0e1]"
                        : "border-[#d4923a]/45 bg-[#262119] text-[#f3efe6]"
                  }`}
                >
                  <span className="mr-1.5 font-mono text-xs font-semibold">
                    {saveFeedback.tone === "error"
                      ? "[ERROR]"
                      : saveFeedback.tone === "ok"
                        ? "[OK]"
                        : "[BUSY]"}
                  </span>
                  {saveFeedback.text}
                </p>
              )}

              <div className="space-y-2 border-t border-[#f3efe6]/12 pt-4">
                <h3 className="text-sm font-semibold text-[#f3efe6]">Save File Backup, Import & Diagnostics</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saveBusy !== null}
                    onClick={handleExportDownload}
                    className={`min-h-[38px] cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium ${motionClass} hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    Download JSON Backup
                  </button>
                  {props.onExportDiagnostics && (
                    <button
                      type="button"
                      onClick={handleExportDiagnostics}
                      className={`min-h-[38px] cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                    >
                      Export Diagnostics JSON
                    </button>
                  )}
                </div>
                <label htmlFor="h12-save-import" className="block pt-2 text-xs text-[#d4cec2]">
                  Paste validated JSON save envelope to import:
                </label>
                <textarea
                  id="h12-save-import"
                  rows={3}
                  disabled={saveBusy !== null}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='{"payload":{...},"checksum":"..."}'
                  className="w-full rounded border border-[#f3efe6]/20 bg-[#101210] p-2 font-mono text-xs text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-55"
                />
                <button
                  type="button"
                  disabled={saveBusy !== null || importText.trim().length === 0}
                  onClick={handleImportSubmit}
                  className={`min-h-[38px] cursor-pointer rounded bg-[#495b45] px-3 py-1.5 text-xs font-semibold text-[#f3efe6] ${motionClass} hover:bg-[#576c52] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {saveBusy === "importing" ? "Importing Save..." : "Verify and Import Save"}
                </button>
              </div>

              <div className="border-t border-[#f3efe6]/12 pt-3 text-xs text-[#c8c2b6]">
                World Version: <span className="font-mono text-[#f3efe6]">{props.world.worldVersion}</span>{" "}
                | Attribution: {props.world.attribution}
              </div>
            </div>
          )}

          {tab === "directory" && (
            <div className="space-y-5">
              {/* Verified Campus Directory Header & Search */}
              <section aria-label="Verified Campus Directory" className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#f3efe6]">
                      Verified Campus Directory
                    </h3>
                    <p className="text-xs text-[#c8c2b6]">
                      Official public NUST Sector H-12 schools, libraries, dining halls, and civic facilities ({VERIFIED_CAMPUS_LANDMARKS.length} verified locations).
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="h12-directory-search" className="sr-only">
                    Search Verified Campus Directory
                  </label>
                  <input
                    id="h12-directory-search"
                    type="search"
                    value={directoryQuery}
                    onChange={(e) => setDirectoryQuery(e.target.value)}
                    placeholder="Search verified NUST landmarks (e.g. SEECS, Central Library, SNS)..."
                    className="min-h-[40px] w-full rounded border border-[#f3efe6]/22 bg-[#111411] px-3 py-2 text-xs text-[#f3efe6] placeholder:text-[#a8a397] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                  />
                  {directoryQuery.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDirectoryQuery("")}
                      className={`min-h-[40px] shrink-0 cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div
                  role="group"
                  aria-label="Directory category filters"
                  className="flex flex-wrap gap-1.5"
                >
                  {DIRECTORY_CATEGORY_FILTERS.map((cat) => {
                    const active = directoryCategory === cat.id && directoryQuery.trim().length === 0;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setDirectoryQuery("");
                          setDirectoryCategory(cat.id);
                        }}
                        className={`min-h-[32px] cursor-pointer rounded border px-2.5 py-1 text-[11px] font-medium ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                          active
                            ? "border-[#d4923a] bg-[#d4923a] font-semibold text-[#141614]"
                            : "border-[#f3efe6]/20 bg-[#1b1f1b] text-[#e4ddd0] hover:border-[#f3efe6]/45"
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                {directoryData.searchResult?.status === "ambiguous" && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="rounded border border-[#d4923a]/70 bg-[#292114] px-3 py-2 text-xs text-[#f7d89c]"
                  >
                    <span className="font-mono font-semibold text-[#f2be6b]">[AMBIGUOUS] </span>
                    {directoryData.searchResult.reason}
                  </p>
                )}

                {directoryData.searchResult?.status === "not_found" && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="rounded border border-[#df7857]/60 bg-[#241916] px-3 py-2.5 text-xs text-[#f5c8bc]"
                  >
                    <span className="font-mono font-semibold text-[#f5b9a8]">
                      {UNVERIFIED_LOCATION_LABEL}:{" "}
                    </span>
                    No verified NUST H-12 landmark matched &quot;{directoryQuery.trim()}&quot;.
                  </p>
                )}

                {directoryData.landmarks.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {directoryData.landmarks.map((lm) => {
                      const isActiveRoute = props.activeRouteLandmarkId === lm.id;
                      return (
                        <article
                          key={lm.id}
                          className={`flex flex-col justify-between gap-2.5 rounded border p-3.5 ${
                            isActiveRoute
                              ? "border-[#48b87d]/70 bg-[#15221b]"
                              : "border-[#f3efe6]/15 bg-[#1b1f1b]"
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] font-semibold text-[#f2be6b]">
                                {lm.acronym}
                              </span>
                              <span className="rounded-xs bg-[#262b26] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#d4cec2]">
                                {lm.category}
                              </span>
                            </div>
                            <h4 className="mt-1 text-sm font-semibold text-[#f3efe6]">
                              {lm.displayName}
                            </h4>
                            <p className="mt-0.5 text-xs leading-snug text-[#c8c2b6]">
                              {lm.description}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              disabled={!props.onSetRouteGuidance}
                              onClick={() =>
                                props.onSetRouteGuidance?.(isActiveRoute ? null : lm.id)
                              }
                              className={`min-h-[34px] flex-1 cursor-pointer rounded border px-2.5 py-1 text-xs font-semibold ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0] disabled:cursor-not-allowed disabled:opacity-45 ${
                                isActiveRoute
                                  ? "border-[#8be0b0] bg-[#1d3a2b] text-[#d5f8e5]"
                                  : "border-[#48b87d]/60 bg-[#15281e] text-[#b8f3d2] hover:border-[#8be0b0]"
                              }`}
                            >
                              {isActiveRoute ? "Clear Route" : "Set Route"}
                            </button>
                            <button
                              type="button"
                              disabled={!props.onFastTravel}
                              onClick={() => {
                                if (!props.onFastTravel) return;
                                props.onFastTravel(
                                  lm.entrancePosition[0],
                                  lm.entrancePosition[2],
                                  lm.displayName
                                );
                                props.onResume();
                              }}
                              className={`min-h-[34px] flex-1 cursor-pointer rounded bg-[#d4923a] px-2.5 py-1 text-xs font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45`}
                            >
                              Fast Travel
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Separate Disconnected Fictional Arcade District Card */}
              <section
                aria-label="Fictional Arcade District"
                className="rounded border border-[#d4923a]/60 bg-[#231d13] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#f3efe6]">
                    Fictional Arcade District
                  </h3>
                  <span className="rounded-xs border border-[#d4923a]/60 bg-[#18140d] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#f2be6b]">
                    Disconnected Non-Campus Proving Ground
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#e3dac9]">
                  Margalla Proving Grounds (South Ring Quarry) is a disconnected non-campus proving ground spatially isolated from the peaceful Sector H-12 campus core. Non-lethal arcade sparring, stunt ramps, and closed-course pursuit circuits execute strictly off-campus.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!resolvedArcadeTravel}
                    onClick={handleTravelToArcade}
                    className={`min-h-[38px] cursor-pointer rounded bg-[#d4923a] px-3.5 py-1.5 text-xs font-semibold text-[#141614] ${motionClass} hover:bg-[#e5a650] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    Visit Fictional Arcade District
                  </button>
                  {props.onReturnToCampus && (
                    <button
                      type="button"
                      onClick={handleReturnToCampus}
                      className={`min-h-[38px] cursor-pointer rounded border border-[#48b87d]/65 bg-[#13241b] px-3.5 py-1.5 text-xs font-semibold text-[#c7f5dc] ${motionClass} hover:border-[#8be0b0] hover:bg-[#1a3225] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8be0b0]`}
                    >
                      {props.inArcadeDistrict
                        ? "Exit Arcade to Campus"
                        : "Return to Campus"}
                    </button>
                  )}
                </div>
              </section>
            </div>
          )}

          {tab === "missions" && (
            <div className="space-y-6">
              <div className="space-y-3">
                {props.missions.length === 0 ? (
                  <p className="rounded border border-[#f3efe6]/15 bg-[#1e221e] px-4 py-6 text-center text-sm text-[#d4cec2]">
                    No missions available in this session.
                  </p>
                ) : (
                  props.missions.map(({ mission, status }) => (
                    <div
                      key={mission.id}
                      className="flex flex-col justify-between gap-3 rounded border border-[#f3efe6]/15 bg-[#1e221e] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] uppercase text-[#f2be6b]">
                            {mission.category === "story" ? `Chapter ${mission.chapter}` : "Side Activity"}
                          </span>
                          <span className="rounded bg-[#2b312b] px-2 py-0.5 text-[11px] uppercase text-[#e4ddd0]">
                            {status}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-[#f3efe6]">{mission.title}</h3>
                        <p className="text-sm text-[#d4cec2]">{mission.summary}</p>
                        <p className="font-mono text-xs text-[#a8bf9d]">
                          Reward: {mission.rewardCredits} Campus Credits
                          {mission.rewardUnlockId ? " + Wardrobe Unlock" : ""}
                        </p>
                      </div>
                      <div className="shrink-0">
                        {status === "active" ? (
                          <button
                            type="button"
                            onClick={props.onAbandonMission}
                            className={`min-h-[38px] cursor-pointer rounded border border-[#d4923a] px-3.5 py-2 text-xs font-semibold text-[#f3efe6] ${motionClass} hover:bg-[#2a251c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                          >
                            Abandon
                          </button>
                        ) : status === "available" ? (
                          <button
                            type="button"
                            onClick={() => {
                              props.onStartMission(mission.id);
                              props.onResume();
                            }}
                            className={`min-h-[38px] cursor-pointer rounded bg-[#d4923a] px-3.5 py-2 text-xs font-semibold text-[#141614] ${motionClass} hover:bg-[#e1a24c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]`}
                          >
                            Track Mission
                          </button>
                        ) : (
                          <span className="text-xs text-[#c8c2b6]">
                            {status === "completed" ? "Finished" : "Complete earlier chapter"}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {hasCastRelationships && props.castRelationships && (
                <section
                  aria-label="Campus Cast Relationships"
                  className="space-y-3 border-t border-[#f3efe6]/15 pt-5"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#f3efe6]">
                      Campus Cast Relationships
                    </h3>
                    <span className="font-mono text-[11px] text-[#c8c2b6]">
                      Updated by dialogue replies and campus favors
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {props.castRelationships.map((member) => {
                      const tierMarker =
                        member.tier === "warm"
                          ? "[WARM]"
                          : member.tier === "cool"
                            ? "[COOL]"
                            : "[NEUTRAL]";
                      const tierStyle =
                        member.tier === "warm"
                          ? "border-[#6da364]/60 bg-[#1b241a] text-[#b8e0b2]"
                          : member.tier === "cool"
                            ? "border-[#df7857]/60 bg-[#281b17] text-[#f5b9a8]"
                            : "border-[#f3efe6]/25 bg-[#252925] text-[#e4ddd0]";
                      const signedScore = member.score > 0 ? `+${member.score}` : `${member.score}`;
                      return (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-3 rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-3.5 py-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#f3efe6]">
                              {member.name}
                            </p>
                            <p className="truncate text-xs text-[#c8c2b6]">{member.role}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={`rounded-xs border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${tierStyle}`}
                            >
                              {tierMarker}
                            </span>
                            <span className="font-mono text-xs font-semibold text-[#f3efe6]">
                              {signedScore}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}

          {tab === "environment" && (
            <div className="space-y-6">
              <div>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#f3efe6]">
                    One-Click Lighting & HDRI Sky Presets
                  </h3>
                  <span className="font-mono text-[11px] text-[#c8c2b6]">
                    Syncs weather, sun arc, and Poly Haven HDRI sky
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {LIGHTING_PRESETS.map((preset) => {
                    const isActive = props.weather === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => handleApplyLightingPreset(preset)}
                        className={`cursor-pointer rounded border px-3.5 py-2.5 text-left ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                          isActive
                            ? "border-[#d4923a] bg-[#2a251c] text-[#f3efe6]"
                            : "border-[#f3efe6]/15 bg-[#1e221e] text-[#d4cec2] hover:border-[#f3efe6]/40 hover:text-[#f3efe6]"
                        }`}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#f3efe6]">
                            {preset.label}
                          </span>
                          {isActive && (
                            <span className="rounded-xs bg-[#d4923a] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#141614]">
                              Active
                            </span>
                          )}
                        </span>
                        <span className="mt-1 block font-mono text-[11px] text-[#d4cec2]">
                          {preset.clockLabel} | {preset.hdriNote}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#f3efe6]/12 pt-5">
                <label
                  htmlFor="h12-time-slider"
                  className="mb-2 flex items-center justify-between text-sm font-medium text-[#f3efe6]"
                >
                  <span>Simulated Time of Day</span>
                  <span className="font-mono text-[#f2be6b]">
                    {String(Math.floor(props.timeOfDayHours)).padStart(2, "0")}:
                    {String(Math.floor((props.timeOfDayHours % 1) * 60)).padStart(2, "0")} PKT
                  </span>
                </label>
                <input
                  id="h12-time-slider"
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.1}
                  value={props.timeOfDayHours}
                  onChange={(e) => props.onSetTimeOfDay(Number(e.target.value))}
                  className="w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                />
                <div className="mt-1 flex justify-between font-mono text-[11px] text-[#c8c2b6]">
                  <span>00:00 Night</span>
                  <span>06:30 Dawn</span>
                  <span>12:30 Noon</span>
                  <span>17:15 Golden Hour</span>
                  <span>22:00 Evening</span>
                </div>
              </div>
            </div>
          )}

          {tab === "wardrobe" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#f3efe6]/15 bg-[#1e221e] px-4 py-3">
                <div>
                  <span className="block text-sm font-medium text-[#f3efe6]">Available Balance</span>
                  <span className="text-xs text-[#d4cec2]">
                    Applies full rigged 3D character model ({OUTFIT_PRESETS.length} outfits)
                  </span>
                </div>
                <span className="font-mono text-base font-semibold text-[#f2be6b]">
                  {props.progression.credits} Campus Credits
                </span>
              </div>

              {wardrobeMessage && (
                <p
                  role="status"
                  aria-live="polite"
                  className={`rounded border px-3.5 py-2 text-xs ${
                    wardrobeMessage.tone === "ok"
                      ? "border-[#6da364]/50 bg-[#1b241a] text-[#e4f0e1]"
                      : "border-[#df7857]/55 bg-[#281b17] text-[#f7d8cf]"
                  }`}
                >
                  {wardrobeMessage.text}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {OUTFIT_PRESETS.map((outfit) => {
                  const unlocked = props.progression.unlockedOutfits.includes(outfit.id);
                  const equipped = props.progression.activeOutfitId === outfit.id;
                  return (
                    <div
                      key={outfit.id}
                      className={`flex items-center justify-between gap-3 rounded border p-3.5 ${
                        equipped
                          ? "border-[#6da364]/60 bg-[#1f261e]"
                          : "border-[#f3efe6]/15 bg-[#1e221e]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          aria-hidden="true"
                          className="flex h-10 w-10 shrink-0 flex-col overflow-hidden rounded border border-[#f3efe6]/25"
                        >
                          <span className="h-5 w-full" style={{ backgroundColor: outfit.jacketColor }} />
                          <span className="h-3 w-full" style={{ backgroundColor: outfit.pantsColor }} />
                          <span className="h-2 w-full" style={{ backgroundColor: outfit.accentColor }} />
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-[#f3efe6]">{outfit.name}</p>
                          <p className="font-mono text-xs text-[#d4cec2]">
                            {unlocked ? "Owned" : `${outfit.costCredits} Credits`}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={equipped}
                        onClick={() => handleEquipOutfit(outfit.id, outfit.name)}
                        className={`min-h-[38px] shrink-0 cursor-pointer rounded px-3 py-1.5 text-xs font-semibold ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] ${
                          equipped
                            ? "cursor-not-allowed border border-[#6da364]/50 bg-[#2d3b2b] text-[#d5e8d1]"
                            : "bg-[#d4923a] text-[#141614] hover:bg-[#e5a650] active:bg-[#c2822e]"
                        }`}
                      >
                        {equipped ? "Equipped" : unlocked ? "Equip" : "Unlock"}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold text-[#f3efe6]">Explorer Inventory</h3>
                {props.progression.inventory.length === 0 ? (
                  <p className="rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-4 py-3 text-xs text-[#d4cec2]">
                    No explorer items collected yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#f3efe6]/10 rounded border border-[#f3efe6]/15 bg-[#1b1f1b]">
                    {props.progression.inventory.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between px-4 py-2.5 text-sm"
                      >
                        <span>{item.name}</span>
                        <span className="font-mono text-xs text-[#d4cec2]">x{item.quantity}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {tab === "settings" && (
            <div className="space-y-6">
              {/* Graphics Tier & Honest Factual Tradeoffs */}
              <section aria-label="Graphics Quality Settings" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-[#f3efe6]">Graphics Quality Tier</h3>
                    <p className="text-xs text-[#c8c2b6]">
                      Select a preset to adjust render scale, shadow resolution, view distance, and campus crowd caps.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetSafeMediumDefaults}
                    className={`min-h-[38px] cursor-pointer rounded border border-[#d4923a]/65 bg-[#262015] px-3 py-1.5 text-xs font-semibold text-[#f2be6b] ${motionClass} hover:border-[#f2be6b] hover:bg-[#312818] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                  >
                    Reset to Safe Medium Defaults
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {(Object.keys(GRAPHICS_PRESETS) as Array<Exclude<GraphicsPresetId, "custom">>).map(
                    (preset) => {
                      const active = graphics.preset === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            props.onSelectPreset(preset);
                            setGraphicsMessage(null);
                          }}
                          className={`min-h-[40px] cursor-pointer rounded border px-3.5 py-1.5 text-xs font-semibold uppercase ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                            active
                              ? "border-[#d4923a] bg-[#d4923a] text-[#141614]"
                              : "border-[#f3efe6]/20 bg-[#1e221e] text-[#e4ddd0] hover:border-[#f3efe6]/45"
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    }
                  )}
                </div>

                {/* Factual Active Tier Tradeoff Card */}
                <div className="rounded border border-[#f3efe6]/15 bg-[#1b1f1b] p-3.5">
                  <p className="text-xs leading-relaxed text-[#ece7dc]">
                    {activePresetDescription}
                  </p>
                  <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-[#f3efe6]/10 pt-2.5 font-mono text-[11px] sm:grid-cols-3">
                    <div>
                      <dt className="text-[#c8c2b6]">Render Scale</dt>
                      <dd className="text-[#f3efe6]">
                        {Math.round(graphics.renderScale * 100)}%
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#c8c2b6]">Shadow Map</dt>
                      <dd className="text-[#f3efe6]">
                        {graphics.shadowMapSize > 0
                          ? `${graphics.shadowMapSize} px`
                          : "Off"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#c8c2b6]">Draw Distance</dt>
                      <dd className="text-[#f3efe6]">{graphics.drawDistanceM} m</dd>
                    </div>
                    <div>
                      <dt className="text-[#c8c2b6]">Pedestrian Cap</dt>
                      <dd className="text-[#f3efe6]">{graphics.pedestrianCount}</dd>
                    </div>
                    <div>
                      <dt className="text-[#c8c2b6]">Traffic Cap</dt>
                      <dd className="text-[#f3efe6]">{graphics.trafficCount}</dd>
                    </div>
                    <div>
                      <dt className="text-[#c8c2b6]">Antialiasing</dt>
                      <dd className="text-[#f3efe6]">
                        {graphics.antialias ? "Enabled" : "Disabled"}
                      </dd>
                    </div>
                  </dl>
                </div>

                {graphicsMessage && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="rounded border border-[#6da364]/50 bg-[#1b241a] px-3 py-2 text-xs text-[#e4f0e1]"
                  >
                    {graphicsMessage}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                  <label htmlFor="h12-render-scale" className="block text-xs text-[#d4cec2]">
                    Render Scale ({Math.round(graphics.renderScale * 100)}%)
                    <input
                      id="h12-render-scale"
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={graphics.renderScale}
                      onChange={(e) => {
                        setGraphicsMessage(null);
                        commitGraphics({
                          ...graphics,
                          preset: "custom",
                          renderScale: Number(e.target.value),
                        });
                      }}
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-draw-distance" className="block text-xs text-[#d4cec2]">
                    Draw Distance ({graphics.drawDistanceM} m)
                    <input
                      id="h12-draw-distance"
                      type="range"
                      min={220}
                      max={1200}
                      step={40}
                      value={graphics.drawDistanceM}
                      onChange={(e) => {
                        setGraphicsMessage(null);
                        commitGraphics({
                          ...graphics,
                          preset: "custom",
                          drawDistanceM: Number(e.target.value),
                        });
                      }}
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                </div>
              </section>

              {/* Audio Mixer: Mute + Master / Ambience / SFX / Music / Speech (M39-T04) */}
              <section
                aria-label="Audio Mixer Settings"
                className="space-y-3 border-t border-[#f3efe6]/12 pt-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#f3efe6]">Audio Mixer</h3>
                  <label
                    htmlFor="h12-audio-mute"
                    className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#f3efe6]"
                  >
                    <input
                      id="h12-audio-mute"
                      type="checkbox"
                      checked={audio.muted}
                      onChange={(e) => commitAudio({ ...audio, muted: e.target.checked })}
                      className="h-4 w-4 cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                    Mute All Audio
                  </label>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label htmlFor="h12-audio-master" className="block text-xs text-[#d4cec2]">
                    Master Volume ({Math.round(audio.masterVolume * 100)}%)
                    <input
                      id="h12-audio-master"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={audio.masterVolume}
                      onChange={(e) =>
                        commitAudio({
                          ...audio,
                          masterVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-audio-ambience" className="block text-xs text-[#d4cec2]">
                    Ambience Volume ({Math.round(audio.ambienceVolume * 100)}%)
                    <input
                      id="h12-audio-ambience"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={audio.ambienceVolume}
                      onChange={(e) =>
                        commitAudio({
                          ...audio,
                          ambienceVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-audio-sfx" className="block text-xs text-[#d4cec2]">
                    SFX Volume ({Math.round(audio.sfxVolume * 100)}%)
                    <input
                      id="h12-audio-sfx"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={audio.sfxVolume}
                      onChange={(e) =>
                        commitAudio({
                          ...audio,
                          sfxVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-audio-music" className="block text-xs text-[#d4cec2]">
                    Music Volume ({Math.round(audio.musicVolume * 100)}%)
                    <input
                      id="h12-audio-music"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={audio.musicVolume}
                      onChange={(e) =>
                        commitAudio({
                          ...audio,
                          musicVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-audio-speech" className="block text-xs text-[#d4cec2] sm:col-span-2">
                    Speech Volume ({Math.round(speechVolume * 100)}%)
                    <input
                      id="h12-audio-speech"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={speechVolume}
                      onChange={(e) =>
                        commitAudio({
                          ...audio,
                          speechVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                </div>
              </section>

              {/* Accessibility & Live Keybinding Remapper (M04-T03, M38-T03) */}
              <section
                aria-label="Accessibility and Controls Remapping"
                className="space-y-4 border-t border-[#f3efe6]/12 pt-4"
              >
                <h3 className="text-sm font-semibold text-[#f3efe6]">Accessibility & Controls</h3>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label
                    htmlFor="h12-acc-subtitles"
                    className="flex cursor-pointer items-center gap-2.5 rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-3 py-2.5 text-xs text-[#ece7dc]"
                  >
                    <input
                      id="h12-acc-subtitles"
                      type="checkbox"
                      checked={accessibility.subtitles}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          subtitles: e.target.checked,
                        })
                      }
                      className="h-4 w-4 cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                    Subtitles
                  </label>
                  <label
                    htmlFor="h12-acc-high-contrast"
                    className="flex cursor-pointer items-center gap-2.5 rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-3 py-2.5 text-xs text-[#ece7dc]"
                  >
                    <input
                      id="h12-acc-high-contrast"
                      type="checkbox"
                      checked={accessibility.highContrastHud}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          highContrastHud: e.target.checked,
                        })
                      }
                      className="h-4 w-4 cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                    High Contrast HUD
                  </label>
                  <label
                    htmlFor="h12-acc-reduced-motion"
                    className="flex cursor-pointer items-center gap-2.5 rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-3 py-2.5 text-xs text-[#ece7dc]"
                  >
                    <input
                      id="h12-acc-reduced-motion"
                      type="checkbox"
                      checked={accessibility.reducedMotion}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          reducedMotion: e.target.checked,
                        })
                      }
                      className="h-4 w-4 cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                    Reduced Motion
                  </label>
                  <label
                    htmlFor="h12-acc-invert-y"
                    className="flex cursor-pointer items-center gap-2.5 rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-3 py-2.5 text-xs text-[#ece7dc]"
                  >
                    <input
                      id="h12-acc-invert-y"
                      type="checkbox"
                      checked={accessibility.invertY}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          invertY: e.target.checked,
                        })
                      }
                      className="h-4 w-4 cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                    Invert Mouse Y
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label htmlFor="h12-acc-ui-scale" className="block text-xs text-[#d4cec2]">
                    UI Scale ({Math.round(accessibility.uiScale * 100)}%)
                    <input
                      id="h12-acc-ui-scale"
                      type="range"
                      min={0.85}
                      max={1.35}
                      step={0.05}
                      value={accessibility.uiScale}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          uiScale: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-acc-subtitle-scale" className="block text-xs text-[#d4cec2]">
                    Subtitle Scale ({subtitleScale.toFixed(2)}x)
                    <input
                      id="h12-acc-subtitle-scale"
                      type="range"
                      min={0.85}
                      max={1.6}
                      step={0.05}
                      value={subtitleScale}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          subtitleScale: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                  <label htmlFor="h12-acc-sensitivity" className="block text-xs text-[#d4cec2]">
                    Mouse Sensitivity ({accessibility.mouseSensitivity.toFixed(1)}x)
                    <input
                      id="h12-acc-sensitivity"
                      type="range"
                      min={0.4}
                      max={2.2}
                      step={0.1}
                      value={accessibility.mouseSensitivity}
                      onChange={(e) =>
                        commitAccessibility({
                          ...accessibility,
                          mouseSensitivity: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full cursor-pointer accent-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
                    />
                  </label>
                </div>

                {/* Controls & Remapping (Canonical REMAPPABLE_ACTIONS + Utility Actions) */}
                <div className="space-y-2.5 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-[#f3efe6]">
                        Controls & Remapping
                      </h4>
                      <p className="text-[11px] text-[#c8c2b6]">
                        Click any action, then press a new key. Pressing an existing key swaps bindings cleanly. Press Esc to cancel.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetDefaultKeyBindings}
                      className={`min-h-[36px] cursor-pointer rounded border border-[#f3efe6]/25 px-2.5 py-1 text-xs font-medium text-[#e4ddd0] ${motionClass} hover:border-[#d4923a] hover:text-[#f3efe6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]`}
                    >
                      Reset Defaults
                    </button>
                  </div>

                  {rebindNotice && (
                    <p
                      role="status"
                      aria-live="polite"
                      className={`rounded border px-3 py-2 text-xs ${
                        rebindNotice.tone === "warning"
                          ? "border-[#df7857]/65 bg-[#281b17] text-[#f7d8cf]"
                          : "border-[#d4923a]/45 bg-[#262119] text-[#f3efe6]"
                      }`}
                    >
                      {rebindNotice.text}
                    </p>
                  )}

                  {duplicateActions.size > 0 && (
                    <p
                      role="alert"
                      className="rounded border border-[#df7857]/70 bg-[#281b17] px-3 py-2 text-xs text-[#f7d8cf]"
                    >
                      [CONFLICT] Duplicate key bindings detected. Rebind highlighted actions or select Reset Defaults to resolve collisions.
                    </p>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {REMAPPABLE_ACTIONS.map((action) => {
                      const isListening = rebindingRemappable === action;
                      const bindingValue = activeRemappableBindings[action] || "Unassigned";
                      return (
                        <button
                          key={action}
                          type="button"
                          aria-label={`Rebind ${REMAPPABLE_ACTION_LABELS[action]}, currently ${bindingValue}`}
                          onClick={() => {
                            setRebindingLegacy(null);
                            setRebindingRemappable(action);
                            setRebindNotice({
                              tone: "info",
                              text: `Listening for a new key for ${REMAPPABLE_ACTION_LABELS[action]}. Press Esc to cancel.`,
                            });
                          }}
                          className={`flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                            isListening
                              ? "border-[#f2be6b] bg-[#2c2315] text-[#f3efe6]"
                              : "border-[#f3efe6]/18 bg-[#1b1f1b] text-[#e4ddd0] hover:border-[#d4923a]"
                          }`}
                        >
                          <span className="truncate text-left">
                            {REMAPPABLE_ACTION_LABELS[action]}
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-[#f2be6b]">
                            {isListening ? "Press key..." : bindingValue}
                          </span>
                        </button>
                      );
                    })}

                    {EXTRA_LEGACY_ACTIONS.map((action) => {
                      const isListening = rebindingLegacy === action;
                      const hasCollision = duplicateActions.has(action);
                      const bindingValue = effectiveLegacyBindings[action] || "Unassigned";
                      return (
                        <button
                          key={action}
                          type="button"
                          aria-label={`Rebind ${KEY_ACTION_LABELS[action]}, currently ${bindingValue}`}
                          onClick={() => {
                            setRebindingRemappable(null);
                            setRebindingLegacy(action);
                            setRebindNotice({
                              tone: "info",
                              text: `Listening for a new key for ${KEY_ACTION_LABELS[action]}. Press Esc to cancel.`,
                            });
                          }}
                          className={`flex min-h-[40px] cursor-pointer items-center justify-between gap-2 rounded border px-3 py-2 text-xs ${motionClass} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] ${
                            isListening
                              ? "border-[#f2be6b] bg-[#2c2315] text-[#f3efe6]"
                              : hasCollision
                                ? "border-[#df7857]/75 bg-[#281b17] text-[#f7d8cf]"
                                : "border-[#f3efe6]/18 bg-[#1b1f1b] text-[#e4ddd0] hover:border-[#d4923a]"
                          }`}
                        >
                          <span className="truncate text-left">
                            {hasCollision
                              ? `[CONFLICT] ${KEY_ACTION_LABELS[action]}`
                              : KEY_ACTION_LABELS[action]}
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-[#f2be6b]">
                            {isListening ? "Press key..." : bindingValue}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
