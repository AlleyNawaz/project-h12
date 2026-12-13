"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  getH12World,
  GRAPHICS_PRESETS,
  type GraphicsPresetId,
  type KeyBindings,
} from "@h12/content";
import { createDefaultSettings, hasSaveSlot } from "@h12/gameplay";
import type { EngineHudSnapshot, H12Engine } from "@h12/engine";
import { GameHud, PauseDrawer } from "@h12/ui";

type BootStage = "prelaunch" | "loading" | "playing" | "error";

export function PlayExperience() {
  const world = getH12World();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<H12Engine | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [stage, setStage] = useState<BootStage>("prelaunch");
  const [selectedPreset, setSelectedPreset] = useState<Exclude<GraphicsPresetId, "custom">>("high");
  const [gpuInfo, setGpuInfo] = useState<{
    webgpuSupported: boolean;
    webgl2Supported: boolean;
    adapterInfo: string;
  } | null>(null);
  const [hasAutosave, setHasAutosave] = useState(false);
  const [loadPhase, setLoadPhase] = useState("Preparing engine...");
  const [loadFraction, setLoadFraction] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [hud, setHud] = useState<EngineHudSnapshot | null>(null);
  const [lastPhotoUrl, setLastPhotoUrl] = useState<string | null>(null);

  // Run GPU capability & local IndexedDB save detection on mount
  useEffect(() => {
    let active = true;
    const probe = async () => {
      try {
        const { detectGpuCapabilities } = await import("@h12/engine");
        const caps = await detectGpuCapabilities();
        if (active) setGpuInfo(caps);
      } catch {
        if (active) {
          setGpuInfo({
            webgpuSupported: false,
            webgl2Supported: false,
            adapterInfo: "Probe unavailable",
          });
        }
      }
      const saved = await hasSaveSlot("autosave");
      if (active) setHasAutosave(saved);
    };
    void probe();

    return () => {
      active = false;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep viewport resize synchronized with Three.js canvas
  useEffect(() => {
    const onResize = () => {
      if (engineRef.current && containerRef.current) {
        engineRef.current.resize(
          containerRef.current.clientWidth,
          containerRef.current.clientHeight
        );
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const launchWorld = async (continueSaved: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setStage("loading");
    setErrorText(null);
    setLoadFraction(0.05);
    setLoadPhase("Loading WebGPU / WebGL 2 engine modules");

    try {
      engineRef.current?.dispose();
      const { H12Engine: EngineCtor } = await import("@h12/engine");
      const engine = new EngineCtor();
      engineRef.current = engine;

      const defaults = createDefaultSettings();
      defaults.graphics = { ...GRAPHICS_PRESETS[selectedPreset] };

      await engine.init({
        canvas,
        initialSettings: defaults,
        onProgress: (phase, fraction) => {
          setLoadPhase(phase);
          setLoadFraction(fraction);
        },
        onHudUpdate: (snapshot) => {
          setHud(snapshot);
        },
      });

      if (continueSaved) {
        try {
          await engine.loadGame("autosave");
        } catch {
          // Continue cleanly from fresh spawn if autosave cannot be read
        }
      }

      engine.unlockAudio();
      engine.start();
      setStage("playing");
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : "Failed to initialize PROJECT H-12.");
      setStage("error");
    }
  };

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  const engine = engineRef.current;

  return (
    <div
      ref={containerRef}
      className="relative h-screen w-screen overflow-hidden bg-[#141614] text-[#f3efe6]"
    >
      {/* Always mounted canvas so client launch binds directly without remount flash */}
      <canvas
        ref={canvasRef}
        onClick={() => {
          if (stage === "playing" && hud?.lifecycle === "running" && !hud.mapOpen && !hud.activeDialogue) {
            engine?.requestPointerLock();
          }
        }}
        aria-label="PROJECT H-12 Live 3D Open World Viewport"
        className="block h-full w-full"
      />

      {/* Pre-Launch Capability Check & Main Menu */}
      {stage === "prelaunch" && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#141614]/96 p-5">
          <div className="w-full max-w-2xl rounded-md border border-[#f3efe6]/18 bg-[#191d19] p-6 shadow-2xl sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#f3efe6]/12 pb-5">
              <div>
                <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
                  Browser Launch Console
                </p>
                <h1 className="font-editorial mt-1 text-3xl text-[#f3efe6]">PROJECT H-12</h1>
                <p className="mt-1 text-sm text-[#c8c2b6]">
                  One Campus. An Entire World. Sector H-12, Islamabad.
                </p>
              </div>
              <Link
                href="/"
                className="rounded border border-[#f3efe6]/20 px-3.5 py-2 text-xs text-[#e4ddd0] hover:border-[#d4923a]"
              >
                Back to Site
              </Link>
            </div>

            {/* Live Browser GPU Diagnostic */}
            <div className="mt-5 rounded border border-[#f3efe6]/12 bg-[#141714] p-4">
              <p className="font-mono-tabular text-[11px] uppercase text-[#a8bf9d]">
                Detected Hardware Capabilities
              </p>
              {gpuInfo ? (
                <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-[#9c968a]">WebGPU</dt>
                    <dd className="font-mono-tabular text-[#f3efe6]">
                      {gpuInfo.webgpuSupported ? "Supported" : "Fallback to WebGL 2"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9c968a]">WebGL 2</dt>
                    <dd className="font-mono-tabular text-[#f3efe6]">
                      {gpuInfo.webgl2Supported ? "Ready" : "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#9c968a]">GPU Adapter</dt>
                    <dd className="truncate font-mono-tabular text-[#f3efe6]" title={gpuInfo.adapterInfo}>
                      {gpuInfo.adapterInfo}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-xs text-[#c8c2b6]">Checking GPU adapters...</p>
              )}
            </div>

            {/* Graphics Quality Preset Selection */}
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#c8c2b6]">
                Initial Graphics Preset
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(Object.keys(GRAPHICS_PRESETS) as Array<Exclude<GraphicsPresetId, "custom">>).map(
                  (preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSelectedPreset(preset)}
                      className={`min-h-[40px] rounded border px-3.5 py-1.5 text-xs font-semibold uppercase transition ${
                        selectedPreset === preset
                          ? "border-[#d4923a] bg-[#d4923a] text-[#141614]"
                          : "border-[#f3efe6]/20 bg-[#141714] text-[#e4ddd0] hover:border-[#f3efe6]/45"
                      }`}
                    >
                      {preset}
                    </button>
                  )
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={gpuInfo !== null && !gpuInfo.webgpuSupported && !gpuInfo.webgl2Supported}
                onClick={() => void launchWorld(false)}
                className="min-h-[48px] rounded bg-[#d4923a] px-6 py-3 text-sm font-semibold text-[#141614] hover:bg-[#e5a650] disabled:opacity-45"
              >
                New Exploration
              </button>
              {hasAutosave && (
                <button
                  type="button"
                  onClick={() => void launchWorld(true)}
                  className="min-h-[48px] rounded border border-[#d4923a] bg-[#242118] px-5 py-3 text-sm font-semibold text-[#f3efe6] hover:bg-[#2f2a1d]"
                >
                  Continue Saved Session
                </button>
              )}
              <Link
                href="/controls"
                className="min-h-[48px] inline-flex items-center rounded border border-[#f3efe6]/20 px-4 py-3 text-sm text-[#e4ddd0] hover:border-[#f3efe6]/45"
              >
                Controls Reference
              </Link>
            </div>

            <p className="mt-5 text-[11px] leading-relaxed text-[#9c968a]">
              WASD moves, Mouse looks, Shift sprints, Space jumps, E talks to NPCs, F drives
              vehicles, V switches camera, M opens map, P enters Photo Mode, Esc pauses. Base map
              outline {world.attribution}.
            </p>
          </div>
        </div>
      )}

      {/* Real Multi-Phase Loading Progress Overlay */}
      {stage === "loading" && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-40 flex items-center justify-center bg-[#141614] p-6"
        >
          <div className="w-full max-w-md space-y-4">
            <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
              Initializing Sector H-12
            </p>
            <h2 className="font-editorial text-2xl text-[#f3efe6]">{loadPhase}</h2>
            <div className="h-2 w-full overflow-hidden rounded bg-[#242924]">
              <div
                className="h-full bg-[#d4923a] transition-all duration-150"
                style={{ width: `${Math.round(loadFraction * 100)}%` }}
              />
            </div>
            <p className="font-mono-tabular text-xs text-[#b8b2a6]">
              {Math.round(loadFraction * 100)}% complete
            </p>
          </div>
        </div>
      )}

      {/* Recoverable Error Boundary UI */}
      {stage === "error" && (
        <div
          role="alert"
          className="absolute inset-0 z-50 flex items-center justify-center bg-[#141614] p-6"
        >
          <div className="max-w-lg space-y-4 rounded border border-[#d4923a]/40 bg-[#1c1f1c] p-6">
            <p className="font-mono-tabular text-xs uppercase text-[#d4923a]">Engine Initialization Error</p>
            <h2 className="font-editorial text-2xl text-[#f3efe6]">
              Could not start the 3D viewport.
            </h2>
            <p className="text-sm text-[#e4ddd0]">{errorText}</p>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStage("prelaunch")}
                className="rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614]"
              >
                Return to Launch Menu
              </button>
              <Link
                href="/system-requirements"
                className="rounded border border-[#f3efe6]/25 px-4 py-2 text-sm text-[#f3efe6]"
              >
                Check System Requirements
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Live Game HUD & Pause Drawer */}
      {stage === "playing" && hud && engine && (
        <>
          <GameHud
            world={world}
            playerPosition={hud.playerPosition}
            playerYaw={hud.playerYaw}
            speedKmh={hud.speedKmh}
            inVehicleName={hud.inVehicleName}
            cameraMode={hud.cameraMode}
            nearestLandmark={hud.nearestLandmark}
            interactionPrompt={hud.interactionPrompt}
            pointerLocked={hud.pointerLocked}
            clockText={hud.clockText}
            atmosphere={hud.atmosphere}
            activeMission={hud.activeMission}
            activeObjective={hud.activeObjective}
            objectiveDistanceM={hud.objectiveDistanceM}
            objectiveTimerRemaining={hud.objectiveTimerRemaining}
            progression={hud.progression}
            vitals={hud.vitals}
            occupancy={hud.occupancy}
            diagnostics={hud.diagnostics}
            zoneKind={hud.zoneKind}
            arena={hud.arena}
            activeDialogue={hud.activeDialogue}
            activeDialogueChoices={hud.activeDialogue?.choices}
            onSelectDialogueChoice={(choiceId) => engine.selectDialogueChoice(choiceId)}
            activeDialogueUrduDraft={hud.activeDialogue?.urduDraft}
            activeDialogueLanguageTag={hud.activeDialogue?.languageReviewStatus}
            canSkipPresentation={hud.canSkipPresentation}
            onSkipPresentation={() => engine.skipActivePresentation()}
            activeFoodMenu={hud.activeFoodMenu}
            onPurchaseFood={(itemId) => engine.purchaseFoodItem(itemId)}
            onCloseFoodMenu={() => engine.closeFoodMenu()}
            accessibility={hud.settings.accessibility}
            notifications={hud.notifications}
            vehiclesMinimap={hud.vehiclesMinimap}
            trafficMinimap={hud.trafficMinimap}
            performance={hud.performance}
            photoMode={hud.photoMode}
            mapOpen={hud.mapOpen}
            telemetryOpen={hud.telemetryOpen}
            highContrast={hud.settings.accessibility.highContrastHud}
            onOpenPause={() => engine.pause()}
            onToggleMap={() => engine.setMapOpen(!hud.mapOpen)}
            onTogglePhotoMode={() => engine.togglePhotoMode()}
            onCapturePhoto={() => {
              const url = engine.capturePhoto();
              if (url) setLastPhotoUrl(url);
            }}
            onToggleTelemetry={() => engine.setTelemetryOpen(!hud.telemetryOpen)}
            onAdvanceDialogue={() => engine.advanceDialogue()}
            onCloseDialogue={() => engine.closeDialogue()}
            onFastTravel={(x, z, name) => engine.fastTravelToLandmark(x, z, name)}
            onStartSparring={() => engine.startArenaSparring()}
            onStartPursuit={() => engine.startArenaPursuit()}
            onStopArenaMode={() => engine.stopArenaActivity()}
            lastPhotoDataUrl={lastPhotoUrl}
          />

          <PauseDrawer
            open={hud.lifecycle === "paused"}
            onClose={() => engine.resume()}
            onResume={() => engine.resume()}
            onSave={async () => {
              await engine.saveGame("autosave");
              setHasAutosave(true);
            }}
            onLoad={async () => {
              const ok = await engine.loadGame("autosave");
              if (!ok) throw new Error("No saved slot");
            }}
            onExportSave={() => engine.exportSaveJson()}
            onImportSave={(raw) => engine.importSaveJson(raw)}
            onRecover={() => {
              engine.recoverPlayer();
              engine.resume();
            }}
            onTeleportToArena={() => {
              engine.teleportToActionArena();
              engine.resume();
            }}
            onToggleFullscreen={toggleFullscreen}
            missions={hud.missions}
            castRelationships={hud.castRelationships}
            activeMissionId={hud.activeMission?.id ?? null}
            onStartMission={(id) => engine.startMission(id)}
            onAbandonMission={() => engine.abandonMission()}
            weather={hud.atmosphere.weather}
            timeOfDayHours={hud.atmosphere.timeOfDayHours}
            onSetWeather={(w) => engine.setWeather(w)}
            onSetTimeOfDay={(h) => engine.setTimeOfDay(h)}
            progression={hud.progression}
            onEquipOutfit={(id) => engine.equipOrBuyOutfit(id)}
            graphics={hud.settings.graphics}
            audio={hud.settings.audio}
            accessibility={hud.settings.accessibility}
            keyBindings={hud.settings.keyBindings as unknown as KeyBindings}
            onSelectPreset={(p) => engine.applyGraphicsPreset(p)}
            onUpdateGraphics={(g) => engine.updateGraphicsSettings(g)}
            onUpdateAudio={(a) => engine.updateAudioSettings(a)}
            onUpdateAccessibility={(acc) => engine.updateAccessibilitySettings(acc)}
            onUpdateKeyBindings={(kb) => engine.updateKeyBindings(kb)}
            world={world}
          />
        </>
      )}
    </div>
  );
}
