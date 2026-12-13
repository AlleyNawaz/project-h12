"use client";

import type {
  AccessibilitySettings,
  AudioSettings,
  GraphicsPresetId,
  GraphicsSettings,
  H12WorldData,
  KeyBindings,
  MissionDef,
} from "@h12/content";
import { GRAPHICS_PRESETS, OUTFIT_PRESETS } from "@h12/content";
import type { EconomyStateSnapshot, MissionStatus, WeatherPreset } from "@h12/gameplay";
import { useState } from "react";

export interface PauseDrawerProps {
  open: boolean;
  onClose: () => void;
  onResume: () => void;
  onSave: () => Promise<void>;
  onLoad: () => Promise<void>;
  onExportSave: () => string;
  onImportSave: (raw: string) => { ok: boolean; error?: string };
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
  world: H12WorldData;
}

type DrawerTab = "play" | "missions" | "environment" | "wardrobe" | "settings";

interface LightingPresetOption {
  id: WeatherPreset;
  label: string;
  timeOfDayHours: number;
  clockLabel: string;
  hdriNote: string;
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
  const [tab, setTab] = useState<DrawerTab>("play");
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [wardrobeMessage, setWardrobeMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [importText, setImportText] = useState("");
  const [rebindingAction, setRebindingAction] = useState<keyof KeyBindings | null>(null);

  if (!props.open) return null;

  const handleSave = async () => {
    try {
      await props.onSave();
      setSaveMessage("Progress stored locally in IndexedDB.");
    } catch {
      setSaveMessage("Local IndexedDB storage is unavailable in this browser session.");
    }
  };

  const handleLoad = async () => {
    try {
      await props.onLoad();
      setSaveMessage("Loaded saved session.");
    } catch {
      setSaveMessage("No saved session found or save checksum could not be verified.");
    }
  };

  const handleExportDownload = () => {
    const json = props.onExportSave();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "project-h12-save.json";
    a.click();
    URL.revokeObjectURL(url);
    setSaveMessage("Downloaded verified save JSON.");
  };

  const handleImportSubmit = () => {
    const res = props.onImportSave(importText);
    if (res.ok) {
      setSaveMessage("Imported and restored verified save data.");
      setImportText("");
    } else {
      setSaveMessage(res.error ?? "Import failed.");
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

  const handleTeleportToArena = () => {
    if (!props.onTeleportToArena) return;
    props.onTeleportToArena();
    props.onResume();
  };

  const tabs: Array<{ id: DrawerTab; label: string }> = [
    { id: "play", label: "Session" },
    { id: "missions", label: "Missions" },
    { id: "environment", label: "Atmosphere" },
    { id: "wardrobe", label: "Wardrobe" },
    { id: "settings", label: "Settings" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PROJECT H-12 Pause Menu"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d0f0d]/85 p-4 text-[#f3efe6]"
      onKeyDown={(e) => {
        if (rebindingAction) {
          e.preventDefault();
          e.stopPropagation();
          props.onUpdateKeyBindings({ ...props.keyBindings, [rebindingAction]: e.code });
          setRebindingAction(null);
          return;
        }
        if (e.key === "Escape") props.onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-md border border-[#f3efe6]/20 bg-[#171a17] shadow-2xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f3efe6]/15 px-6 py-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-[#d4923a]">
              Sector H-12 Simulation Paused
            </p>
            <h2 className="text-xl font-semibold text-[#f3efe6]">PROJECT H-12</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={props.onResume}
              className="cursor-pointer rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614] transition hover:bg-[#e1a24c] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]"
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
              onClick={() => setTab(t.id)}
              className={`cursor-pointer rounded px-3.5 py-2 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${
                tab === t.id
                  ? "bg-[#2a3329] text-[#f3efe6]"
                  : "text-[#c8c2b6] hover:bg-[#1f241f] hover:text-[#f3efe6]"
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
                  onClick={handleSave}
                  className="cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                >
                  Save Progress Locally
                  <span className="mt-0.5 block text-xs text-[#b5afa2]">
                    Writes checksum-verified state to IndexedDB
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleLoad}
                  className="cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                >
                  Load Saved Progress
                  <span className="mt-0.5 block text-xs text-[#b5afa2]">
                    Restores position, credits, outfits, and quests
                  </span>
                </button>
                <button
                  type="button"
                  onClick={props.onRecover}
                  className="cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                >
                  Recover Position (R)
                  <span className="mt-0.5 block text-xs text-[#b5afa2]">
                    Returns player or vehicle safely to clear ground
                  </span>
                </button>
                <button
                  type="button"
                  onClick={props.onToggleFullscreen}
                  className="cursor-pointer rounded border border-[#f3efe6]/20 bg-[#222722] px-4 py-3 text-left text-sm font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                >
                  Toggle Fullscreen Viewport
                  <span className="mt-0.5 block text-xs text-[#b5afa2]">
                    Switch between browser window and fullscreen
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!props.onTeleportToArena}
                  onClick={handleTeleportToArena}
                  className="cursor-pointer rounded border border-[#d4923a]/60 bg-[#262015] px-4 py-3 text-left text-sm font-semibold text-[#f3efe6] transition hover:border-[#f2be6b] hover:bg-[#312818] active:bg-[#1f1a11] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:border-[#f3efe6]/15 disabled:bg-[#1c1f1c] disabled:opacity-55 sm:col-span-2"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span>Travel to South Ring Action Arena (Fictional)</span>
                    <span className="rounded-xs border border-[#d4923a]/45 bg-[#1b1710] px-2 py-0.5 font-mono text-[10px] uppercase text-[#f2be6b]">
                      {props.onTeleportToArena ? "Off-Campus Zone" : "Coming Soon"}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs font-normal text-[#dfd7c8]">
                    {props.onTeleportToArena
                      ? "Jump straight to the isolated fictional quarry for non-lethal sparring and stunt pursuits."
                      : "Fast travel to the South Ring Quarry Arena will activate once engine wiring completes."}
                  </span>
                </button>
              </div>

              {saveMessage && (
                <p
                  role="status"
                  aria-live="polite"
                  className="rounded border border-[#d4923a]/40 bg-[#262119] px-3.5 py-2 text-sm text-[#f3efe6]"
                >
                  {saveMessage}
                </p>
              )}

              <div className="space-y-2 border-t border-[#f3efe6]/12 pt-4">
                <h3 className="text-sm font-semibold text-[#f3efe6]">Save File Backup & Import</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleExportDownload}
                    className="cursor-pointer rounded border border-[#f3efe6]/25 px-3 py-1.5 text-xs font-medium transition hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
                  >
                    Download JSON Backup
                  </button>
                </div>
                <label htmlFor="h12-save-import" className="block pt-2 text-xs text-[#c8c2b6]">
                  Paste validated JSON save envelope to import:
                </label>
                <textarea
                  id="h12-save-import"
                  rows={3}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder='{"payload":{...},"checksum":"..."}'
                  className="w-full rounded border border-[#f3efe6]/20 bg-[#101210] p-2 font-mono text-xs text-[#f3efe6]"
                />
                <button
                  type="button"
                  disabled={importText.trim().length === 0}
                  onClick={handleImportSubmit}
                  className="cursor-pointer rounded bg-[#495b45] px-3 py-1.5 text-xs font-semibold text-[#f3efe6] transition hover:bg-[#576c52] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Verify and Import Save
                </button>
              </div>

              <div className="border-t border-[#f3efe6]/12 pt-3 text-xs text-[#b5afa2]">
                World Version: <span className="font-mono text-[#f3efe6]">{props.world.worldVersion}</span>{" "}
                | Attribution: {props.world.attribution}
              </div>
            </div>
          )}

          {tab === "missions" && (
            <div className="space-y-3">
              {props.missions.length === 0 ? (
                <p className="rounded border border-[#f3efe6]/15 bg-[#1e221e] px-4 py-6 text-center text-sm text-[#c8c2b6]">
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
                        <span className="font-mono text-[11px] uppercase text-[#d4923a]">
                          {mission.category === "story" ? `Chapter ${mission.chapter}` : "Side Activity"}
                        </span>
                        <span className="rounded bg-[#2b312b] px-2 py-0.5 text-[11px] uppercase text-[#e4ddd0]">
                          {status}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-[#f3efe6]">{mission.title}</h3>
                      <p className="text-sm text-[#c8c2b6]">{mission.summary}</p>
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
                          className="cursor-pointer rounded border border-[#d4923a] px-3.5 py-2 text-xs font-semibold text-[#f3efe6] transition hover:bg-[#2a251c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a]"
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
                          className="cursor-pointer rounded bg-[#d4923a] px-3.5 py-2 text-xs font-semibold text-[#141614] transition hover:bg-[#e1a24c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6]"
                        >
                          Track Mission
                        </button>
                      ) : (
                        <span className="text-xs text-[#b5afa2]">
                          {status === "completed" ? "Finished" : "Complete earlier chapter"}
                        </span>
                      )}
                    </div>
                  </div>
                ))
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
                  <span className="font-mono text-[11px] text-[#b5afa2]">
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
                        className={`cursor-pointer rounded border px-3.5 py-2.5 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4923a] ${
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
                        <span className="mt-1 block font-mono text-[11px] text-[#c8c2b6]">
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
                  <span className="font-mono text-[#d4923a]">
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
                  className="w-full accent-[#d4923a]"
                />
                <div className="mt-1 flex justify-between font-mono text-[11px] text-[#b5afa2]">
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
                  <span className="text-xs text-[#c8c2b6]">
                    Applies full rigged 3D character model ({OUTFIT_PRESETS.length} outfits)
                  </span>
                </div>
                <span className="font-mono text-base font-semibold text-[#d4923a]">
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
                          <p className="font-mono text-xs text-[#c8c2b6]">
                            {unlocked ? "Owned" : `${outfit.costCredits} Credits`}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={equipped}
                        onClick={() => handleEquipOutfit(outfit.id, outfit.name)}
                        className={`shrink-0 cursor-pointer rounded px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] ${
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
                  <p className="rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-4 py-3 text-xs text-[#c8c2b6]">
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
                        <span className="font-mono text-xs text-[#c8c2b6]">x{item.quantity}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {tab === "settings" && (
            <div className="space-y-6">
              <div>
                <h3 className="mb-2 text-sm font-semibold text-[#f3efe6]">Graphics Quality Tier</h3>
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(GRAPHICS_PRESETS) as Array<Exclude<GraphicsPresetId, "custom">>).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => props.onSelectPreset(preset)}
                        className={`cursor-pointer rounded border px-3 py-1.5 text-xs font-semibold uppercase ${
                          props.graphics.preset === preset
                            ? "border-[#d4923a] bg-[#d4923a] text-[#141614]"
                            : "border-[#f3efe6]/20 bg-[#1e221e] text-[#e4ddd0]"
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block text-xs text-[#c8c2b6]">
                    Render Scale ({Math.round(props.graphics.renderScale * 100)}%)
                    <input
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={props.graphics.renderScale}
                      onChange={(e) =>
                        props.onUpdateGraphics({
                          ...props.graphics,
                          preset: "custom",
                          renderScale: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full accent-[#d4923a]"
                    />
                  </label>
                  <label className="block text-xs text-[#c8c2b6]">
                    Draw Distance ({props.graphics.drawDistanceM} m)
                    <input
                      type="range"
                      min={220}
                      max={1200}
                      step={40}
                      value={props.graphics.drawDistanceM}
                      onChange={(e) =>
                        props.onUpdateGraphics({
                          ...props.graphics,
                          preset: "custom",
                          drawDistanceM: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full accent-[#d4923a]"
                    />
                  </label>
                </div>
              </div>

              <div className="border-t border-[#f3efe6]/12 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-[#f3efe6]">Audio Mixer</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={props.audio.muted}
                      onChange={(e) =>
                        props.onUpdateAudio({ ...props.audio, muted: e.target.checked })
                      }
                      className="accent-[#d4923a]"
                    />
                    Mute All Audio
                  </label>
                  <label className="block text-xs text-[#c8c2b6]">
                    Master ({Math.round(props.audio.masterVolume * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={props.audio.masterVolume}
                      onChange={(e) =>
                        props.onUpdateAudio({
                          ...props.audio,
                          masterVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full accent-[#d4923a]"
                    />
                  </label>
                  <label className="block text-xs text-[#c8c2b6]">
                    Ambience ({Math.round(props.audio.ambienceVolume * 100)}%)
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={props.audio.ambienceVolume}
                      onChange={(e) =>
                        props.onUpdateAudio({
                          ...props.audio,
                          ambienceVolume: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full accent-[#d4923a]"
                    />
                  </label>
                </div>
              </div>

              <div className="border-t border-[#f3efe6]/12 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-[#f3efe6]">Accessibility & Controls</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#e4ddd0]">
                    <input
                      type="checkbox"
                      checked={props.accessibility.highContrastHud}
                      onChange={(e) =>
                        props.onUpdateAccessibility({
                          ...props.accessibility,
                          highContrastHud: e.target.checked,
                        })
                      }
                      className="accent-[#d4923a]"
                    />
                    High-Contrast HUD
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[#e4ddd0]">
                    <input
                      type="checkbox"
                      checked={props.accessibility.invertY}
                      onChange={(e) =>
                        props.onUpdateAccessibility({
                          ...props.accessibility,
                          invertY: e.target.checked,
                        })
                      }
                      className="accent-[#d4923a]"
                    />
                    Invert Mouse Y
                  </label>
                  <label className="block text-xs text-[#c8c2b6]">
                    Mouse Sensitivity ({props.accessibility.mouseSensitivity.toFixed(1)}x)
                    <input
                      type="range"
                      min={0.4}
                      max={2.2}
                      step={0.1}
                      value={props.accessibility.mouseSensitivity}
                      onChange={(e) =>
                        props.onUpdateAccessibility({
                          ...props.accessibility,
                          mouseSensitivity: Number(e.target.value),
                        })
                      }
                      className="mt-1 w-full accent-[#d4923a]"
                    />
                  </label>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(Object.keys(props.keyBindings) as Array<keyof KeyBindings>).map((action) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => setRebindingAction(action)}
                      className="flex cursor-pointer items-center justify-between rounded border border-[#f3efe6]/15 bg-[#1b1f1b] px-2.5 py-1.5 text-xs hover:border-[#d4923a]"
                    >
                      <span className="capitalize text-[#c8c2b6]">{action}</span>
                      <span className="font-mono text-[#d4923a]">
                        {rebindingAction === action ? "Press key..." : props.keyBindings[action]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
