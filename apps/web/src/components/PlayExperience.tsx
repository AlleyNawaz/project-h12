"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getH12World,
  GRAPHICS_PRESETS,
  type GraphicsPresetId,
  type KeyBindings,
} from "@h12/content";
import {
  createDefaultSettings,
  hasSaveSlot,
  SAVE_SCHEMA_VERSION,
} from "@h12/gameplay";
import type { EngineDebugInspector, EngineHudSnapshot, H12Engine } from "@h12/engine";
import { GameHud, PauseDrawer } from "@h12/ui";

type BootStage = "prelaunch" | "loading" | "playing" | "error";

export type LaunchErrorCategory =
  | "network"
  | "html_fallback"
  | "decode"
  | "invalid_rig"
  | "unsupported_renderer"
  | "invalid_save"
  | "timeout"
  | "unknown";

export interface ClassifiedLaunchError {
  category: LaunchErrorCategory;
  badge: string;
  headline: string;
  detail: string;
  guidance: string;
  fromContinueSaved: boolean;
}

export interface H12BuildIdentity {
  worldVersion: string;
  saveSchemaVersion: number;
  preset: GraphicsPresetId;
  rendererBackend: string;
  gpuAdapter: string;
  buildSha: string;
  assetManifestHash: string | null;
}

export interface ReadinessChecklistStep {
  id: string;
  label: string;
  status: "done" | "active" | "pending";
}

export const LAUNCH_READINESS_TIMEOUT_MS = 25_000;

const VALID_ERROR_CATEGORIES: ReadonlySet<LaunchErrorCategory> = new Set([
  "network",
  "html_fallback",
  "decode",
  "invalid_rig",
  "unsupported_renderer",
  "invalid_save",
  "timeout",
  "unknown",
]);

const ERROR_CATEGORY_META: Record<
  LaunchErrorCategory,
  { badge: string; headline: string; guidance: string }
> = {
  network: {
    badge: "NETWORK ERROR",
    headline: "Required campus assets could not be fetched.",
    guidance:
      "Check that your network connection or local dev server is reachable, then select Retry Launch.",
  },
  html_fallback: {
    badge: "HTML FALLBACK",
    headline: "Asset server returned an HTML page instead of binary game data.",
    guidance:
      "Verify that static files under /assets are served directly without SPA rewrite fallbacks, then retry.",
  },
  decode: {
    badge: "ASSET DECODE ERROR",
    headline: "A 3D model, texture, HDRI sky, or WASM module could not be decoded.",
    guidance:
      "Reload the page to clear corrupted browser cache entries, or switch to a lower preset and retry.",
  },
  invalid_rig: {
    badge: "INVALID RIG",
    headline: "Character skeleton or rigged mesh validation failed.",
    guidance:
      "Ensure the bundled character GLB rigs are intact and uncorrupted, then select Retry Launch.",
  },
  unsupported_renderer: {
    badge: "UNSUPPORTED RENDERER",
    headline: "WebGPU and WebGL 2 graphics contexts are unavailable.",
    guidance:
      "Enable hardware acceleration in your browser settings or update your graphics driver, then retry.",
  },
  invalid_save: {
    badge: "INVALID SAVE",
    headline: "Saved session could not be verified or restored.",
    guidance:
      "Start a fresh exploration to keep playing without corrupting state, or retry if local storage was busy.",
  },
  timeout: {
    badge: "STARTUP TIMEOUT",
    headline: "Engine initialization did not complete in time.",
    guidance:
      "Close heavy background tabs or select a lighter graphics preset (Medium or Low), then select Retry Launch.",
  },
  unknown: {
    badge: "LAUNCH ERROR",
    headline: "Could not start the 3D viewport.",
    guidance:
      "Review the diagnostic detail below, then retry launch or return to the launch menu.",
  },
};

interface CategorizedErrorLike {
  kind?: unknown;
  category?: unknown;
  message?: unknown;
}

function asKnownCategory(value: unknown): LaunchErrorCategory | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase() as LaunchErrorCategory;
  return VALID_ERROR_CATEGORIES.has(normalized) ? normalized : null;
}

export function classifyLaunchError(
  err: unknown,
  context?: { continueSaved?: boolean }
): ClassifiedLaunchError {
  const fromContinueSaved = Boolean(context?.continueSaved);
  const record =
    typeof err === "object" && err !== null ? (err as CategorizedErrorLike) : null;
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof record?.message === "string"
        ? record.message
        : typeof err === "string"
          ? err
          : "";
  const detail = rawMessage.trim() || "Failed to initialize PROJECT H-12.";

  let category =
    asKnownCategory(record?.kind) ?? asKnownCategory(record?.category) ?? null;

  if (!category) {
    const lower = detail.toLowerCase();
    if (
      lower.includes("timed out") ||
      lower.includes("timeout") ||
      lower.includes("startup readiness")
    ) {
      category = "timeout";
    } else if (
      lower.includes("html_fallback") ||
      lower.includes("html fallback") ||
      lower.includes("text/html") ||
      lower.includes("<!doctype") ||
      lower.includes("unexpected token '<'") ||
      lower.includes("received html")
    ) {
      category = "html_fallback";
    } else if (
      lower.includes("invalid_save") ||
      ((lower.includes("save") || lower.includes("autosave") || lower.includes("indexeddb")) &&
        (fromContinueSaved ||
          lower.includes("corrupt") ||
          lower.includes("checksum") ||
          lower.includes("schema") ||
          lower.includes("invalid") ||
          lower.includes("missing") ||
          lower.includes("restore") ||
          lower.includes("verified")))
    ) {
      category = "invalid_save";
    } else if (
      lower.includes("invalid_rig") ||
      lower.includes("skinnedmesh") ||
      lower.includes("skeleton") ||
      lower.includes("armature") ||
      lower.includes("rig ") ||
      lower.includes(" rig") ||
      lower.includes("bone")
    ) {
      category = "invalid_rig";
    } else if (
      lower.includes("unsupported_renderer") ||
      lower.includes("webgl") ||
      lower.includes("webgpu") ||
      lower.includes("gpu adapter") ||
      lower.includes("graphics context") ||
      lower.includes("context lost") ||
      lower.includes("unsupported renderer")
    ) {
      category = "unsupported_renderer";
    } else if (
      lower.includes("network") ||
      lower.includes("failed to fetch") ||
      lower.includes("fetch") ||
      lower.includes("http ") ||
      lower.includes("404") ||
      lower.includes("500") ||
      lower.includes("502") ||
      lower.includes("503") ||
      lower.includes("504") ||
      lower.includes("offline") ||
      lower.includes("cors") ||
      lower.includes("load failed") ||
      lower.includes("err_network")
    ) {
      category = "network";
    } else if (
      lower.includes("decode") ||
      lower.includes("glb") ||
      lower.includes("gltf") ||
      lower.includes("draco") ||
      lower.includes("hdr") ||
      lower.includes("wasm") ||
      lower.includes("webassembly") ||
      lower.includes("magic") ||
      lower.includes("parse")
    ) {
      category = "decode";
    } else {
      category = "unknown";
    }
  }

  const meta = ERROR_CATEGORY_META[category];
  return {
    category,
    badge: meta.badge,
    headline: meta.headline,
    detail,
    guidance: meta.guidance,
    fromContinueSaved,
  };
}

export function computeReadinessChecklist(
  fraction: number,
  phase: string
): ReadinessChecklistStep[] {
  const pct = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  const lower = phase.toLowerCase();

  const definitions: Array<{
    id: string;
    label: string;
    startAt: number;
    doneAt: number;
    phaseKeywords: string[];
  }> = [
    {
      id: "renderer",
      label: "Renderer & GPU",
      startAt: 0.0,
      doneAt: 0.3,
      phaseKeywords: ["gpu", "webgpu", "webgl", "renderer", "module"],
    },
    {
      id: "physics",
      label: "Rapier Physics",
      startAt: 0.3,
      doneAt: 0.7,
      phaseKeywords: ["pbr", "hdri", "rapier", "physics", "wasm"],
    },
    {
      id: "world",
      label: "Campus World",
      startAt: 0.7,
      doneAt: 0.85,
      phaseKeywords: ["campus", "district", "foliage", "arena", "world"],
    },
    {
      id: "cast",
      label: "Player Rig & Focal Cast",
      startAt: 0.85,
      doneAt: 0.95,
      phaseKeywords: ["pedestrian", "traffic", "rival", "rig", "cast", "audio"],
    },
    {
      id: "hud",
      label: "Camera & HUD",
      startAt: 0.95,
      doneAt: 1.0,
      phaseKeywords: ["saved", "restoring", "camera", "hud", "ready"],
    },
  ];

  let activeAssigned = false;
  return definitions.map((step, index) => {
    if (pct >= step.doneAt && (pct >= 1 || index < definitions.length - 1)) {
      return { id: step.id, label: step.label, status: "done" };
    }
    const matchesKeyword = step.phaseKeywords.some((kw) => lower.includes(kw));
    if (!activeAssigned && (pct >= step.startAt || matchesKeyword)) {
      activeAssigned = true;
      return { id: step.id, label: step.label, status: "active" };
    }
    return { id: step.id, label: step.label, status: "pending" };
  });
}

function createCategorizedError(category: LaunchErrorCategory, message: string): Error {
  return Object.assign(new Error(message), { kind: category, category });
}

function disposeEngineSafely(instance: H12Engine | null): void {
  if (!instance) return;
  try {
    instance.dispose();
  } catch {
    // Ignore secondary cleanup errors during teardown
  }
}

export function PlayExperience() {
  const world = getH12World();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<H12Engine | null>(null);
  const inFlightEngineRef = useRef<H12Engine | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Authoritative single-flight launch coordination refs
  const launchGenerationRef = useRef(0);
  const inFlightLaunchRef = useRef(false);
  const unmountedRef = useRef(false);
  const lastContinueModeRef = useRef(false);
  const latestPhaseRef = useRef("Loading WebGPU / WebGL 2 engine modules");
  const timeoutIdRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [stage, setStage] = useState<BootStage>("prelaunch");
  const [selectedPreset, setSelectedPreset] =
    useState<Exclude<GraphicsPresetId, "custom">>("high");
  const [gpuInfo, setGpuInfo] = useState<{
    webgpuSupported: boolean;
    webgl2Supported: boolean;
    adapterInfo: string;
  } | null>(null);
  const [hasAutosave, setHasAutosave] = useState(false);
  const [loadPhase, setLoadPhase] = useState("Preparing engine...");
  const [loadFraction, setLoadFraction] = useState(0);
  const [launchError, setLaunchError] = useState<ClassifiedLaunchError | null>(null);
  const [hud, setHud] = useState<EngineHudSnapshot | null>(null);
  const [lastPhotoUrl, setLastPhotoUrl] = useState<string | null>(null);

  const buildSha = process.env.NEXT_PUBLIC_H12_BUILD_SHA ?? "local-dev";
  const assetManifestHash = process.env.NEXT_PUBLIC_H12_ASSET_MANIFEST_HASH ?? null;

  const resolvedRendererBackend = useMemo(() => {
    if (hud?.performance.backend) return hud.performance.backend;
    if (!gpuInfo) return "probing";
    if (gpuInfo.webgpuSupported) return "webgpu";
    if (gpuInfo.webgl2Supported) return "webgl2";
    return "unsupported";
  }, [hud?.performance.backend, gpuInfo]);

  const buildIdentity: H12BuildIdentity = useMemo(
    () => ({
      worldVersion: world.worldVersion,
      saveSchemaVersion: SAVE_SCHEMA_VERSION,
      preset: hud?.settings.graphics.preset ?? selectedPreset,
      rendererBackend: resolvedRendererBackend,
      gpuAdapter: hud?.performance.adapterInfo ?? gpuInfo?.adapterInfo ?? "Detecting...",
      buildSha,
      assetManifestHash,
    }),
    [
      world.worldVersion,
      hud?.settings.graphics.preset,
      hud?.performance.adapterInfo,
      selectedPreset,
      resolvedRendererBackend,
      gpuInfo?.adapterInfo,
      buildSha,
      assetManifestHash,
    ]
  );

  // Expose read-only window.__H12_BUILD_IDENTITY__ (BOOT-01)
  useEffect(() => {
    if (typeof window === "undefined") return;
    Object.defineProperty(window, "__H12_BUILD_IDENTITY__", {
      value: Object.freeze({ ...buildIdentity }),
      writable: false,
      configurable: true,
      enumerable: true,
    });
  }, [buildIdentity]);

  const clearLaunchTimeout = () => {
    if (timeoutIdRef.current !== null) {
      clearTimeout(timeoutIdRef.current);
      timeoutIdRef.current = null;
    }
  };

  // Run GPU capability & local IndexedDB save detection on mount, and dispose cleanly on unmount
  useEffect(() => {
    let active = true;
    unmountedRef.current = false;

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
      try {
        const saved = await hasSaveSlot("autosave");
        if (active) setHasAutosave(saved);
      } catch {
        if (active) setHasAutosave(false);
      }
    };
    void probe();

    return () => {
      active = false;
      unmountedRef.current = true;
      launchGenerationRef.current += 1;
      inFlightLaunchRef.current = false;
      clearLaunchTimeout();
      disposeEngineSafely(inFlightEngineRef.current);
      inFlightEngineRef.current = null;
      disposeEngineSafely(engineRef.current);
      engineRef.current = null;
      if (typeof window !== "undefined") {
        delete (window as unknown as { __H12_BUILD_IDENTITY__?: unknown })
          .__H12_BUILD_IDENTITY__;
      }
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
    // Strictly single-flight idempotent launch guard (BOOT-06, PLAY-08)
    if (inFlightLaunchRef.current || stage === "loading") {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    inFlightLaunchRef.current = true;
    lastContinueModeRef.current = continueSaved;
    const generation = launchGenerationRef.current + 1;
    launchGenerationRef.current = generation;

    const isStale = () =>
      unmountedRef.current || launchGenerationRef.current !== generation;

    setStage("loading");
    setLaunchError(null);
    setHud(null);
    setLoadFraction(0.05);
    latestPhaseRef.current = "Loading WebGPU / WebGL 2 engine modules";
    setLoadPhase(latestPhaseRef.current);

    // Ensure no prior engine instance remains active before constructing a new one
    disposeEngineSafely(inFlightEngineRef.current);
    inFlightEngineRef.current = null;
    disposeEngineSafely(engineRef.current);
    engineRef.current = null;

    let timedOut = false;
    let localEngine: H12Engine | null = null;

    const timeoutPromise = new Promise<never>((_, reject) => {
      clearLaunchTimeout();
      timeoutIdRef.current = setTimeout(() => {
        timedOut = true;
        reject(
          createCategorizedError(
            "timeout",
            `Startup readiness timed out after ${Math.round(LAUNCH_READINESS_TIMEOUT_MS / 1000)} seconds during: ${latestPhaseRef.current}.`
          )
        );
      }, LAUNCH_READINESS_TIMEOUT_MS);
    });

    const initFlow = (async (): Promise<H12Engine | null> => {
      const { H12Engine: EngineCtor } = await import("@h12/engine");
      if (isStale() || timedOut) {
        return null;
      }

      const engine = new EngineCtor();
      localEngine = engine;
      inFlightEngineRef.current = engine;

      const defaults = createDefaultSettings();
      defaults.graphics = { ...GRAPHICS_PRESETS[selectedPreset] };

      await engine.init({
        canvas,
        initialSettings: defaults,
        onProgress: (phase, fraction) => {
          if (isStale() || timedOut) return;
          latestPhaseRef.current = phase;
          setLoadPhase(phase);
          setLoadFraction(Math.max(0, Math.min(1, fraction)));
        },
        onHudUpdate: (snapshot) => {
          if (unmountedRef.current || engineRef.current !== engine) return;
          setHud(snapshot);
        },
        onDeviceLoss: (reason) => {
          const matchesActiveEngine =
            engineRef.current === engine ||
            (localEngine === engine && launchGenerationRef.current === generation);
          if (unmountedRef.current || !matchesActiveEngine) return;
          launchGenerationRef.current += 1;
          inFlightLaunchRef.current = false;
          clearLaunchTimeout();
          disposeEngineSafely(engine);
          if (inFlightEngineRef.current === engine) {
            inFlightEngineRef.current = null;
          }
          if (engineRef.current === engine) {
            engineRef.current = null;
          }
          setHud(null);
          setLaunchError(
            classifyLaunchError(
              createCategorizedError(
                "unsupported_renderer",
                `Graphics context lost (${reason}). Select Retry Launch to recreate the 3D viewport.`
              ),
              { continueSaved: lastContinueModeRef.current }
            )
          );
          setStage("error");
        },
      });

      if (isStale() || timedOut) {
        disposeEngineSafely(engine);
        return null;
      }

      if (continueSaved) {
        latestPhaseRef.current = "Verifying and restoring saved session";
        setLoadPhase(latestPhaseRef.current);
        setLoadFraction(0.96);

        let loaded = false;
        try {
          loaded = await engine.loadGame("autosave");
        } catch (saveErr) {
          const detail =
            saveErr instanceof Error && saveErr.message.trim().length > 0
              ? saveErr.message
              : "Could not read local autosave from IndexedDB.";
          throw createCategorizedError(
            "invalid_save",
            `Saved session could not be restored: ${detail}`
          );
        }

        if (!loaded) {
          throw createCategorizedError(
            "invalid_save",
            "Saved session could not be verified or was missing from local IndexedDB storage."
          );
        }
      }

      if (isStale() || timedOut) {
        disposeEngineSafely(engine);
        return null;
      }

      return engine;
    })();

    // Ensure late settlements after timeout/unmount always dispose cleanly and never emit unhandled rejections
    void initFlow
      .then((lateEngine) => {
        if (lateEngine && engineRef.current !== lateEngine && (isStale() || timedOut)) {
          disposeEngineSafely(lateEngine);
        }
      })
      .catch(() => {
        // Error is surfaced through Promise.race below
      });

    try {
      const readyEngine = await Promise.race([initFlow, timeoutPromise]);
      if (launchGenerationRef.current === generation) {
        clearLaunchTimeout();
      }

      if (!readyEngine || isStale() || timedOut) {
        if (inFlightEngineRef.current === readyEngine) {
          inFlightEngineRef.current = null;
        }
        disposeEngineSafely(readyEngine);
        return;
      }

      if (inFlightEngineRef.current === readyEngine) {
        inFlightEngineRef.current = null;
      }
      engineRef.current = readyEngine;
      readyEngine.unlockAudio();
      readyEngine.start();
      setLoadFraction(1);
      setLoadPhase("Ready");
      setStage("playing");
    } catch (err) {
      if (inFlightEngineRef.current === localEngine) {
        inFlightEngineRef.current = null;
      }
      if (launchGenerationRef.current === generation) {
        clearLaunchTimeout();
        // Invalidate any late-resolving initialization steps from this launch generation
        launchGenerationRef.current += 1;
        inFlightLaunchRef.current = false;
        disposeEngineSafely(localEngine);
        disposeEngineSafely(engineRef.current);
        engineRef.current = null;

        if (!unmountedRef.current) {
          setLaunchError(classifyLaunchError(err, { continueSaved }));
          setStage("error");
        }
      } else {
        disposeEngineSafely(localEngine);
      }
    } finally {
      if (launchGenerationRef.current === generation) {
        clearLaunchTimeout();
        inFlightLaunchRef.current = false;
      }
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

  const exportDiagnosticsJson = (): string | null => {
    if (!hud) return null;
    const inspector =
      typeof window !== "undefined"
        ? (window as unknown as { __H12_DIAGNOSTICS__?: EngineDebugInspector })
            .__H12_DIAGNOSTICS__
        : undefined;

    const report = {
      exportedAtIso: new Date().toISOString(),
      buildIdentity,
      lifecycle: hud.lifecycle,
      zoneKind: hud.zoneKind,
      districtName: hud.districtName,
      playerPosition: hud.playerPosition,
      performance: hud.performance,
      diagnostics: hud.diagnostics,
      occupancy: hud.occupancy,
      audio: inspector ? inspector.getAudioDiagnostics() : null,
      traffic: inspector ? inspector.getTrafficDiagnostics() : null,
      campusSchedule: inspector ? inspector.getCampusScheduleSummary() : null,
      populationPipeline: inspector ? inspector.getPopulationPipelineReport() : null,
      assetLoads: inspector ? inspector.getAssetLoadSummary() : null,
      performanceSession: inspector ? inspector.getPerformanceSessionReport() : null,
      inputLifecycle: inspector ? inspector.getInputLifecycleDiagnostics() : null,
      playerRenderability: inspector ? inspector.getPlayerRenderability() : null,
      shuttle: inspector ? inspector.getShuttleSnapshot() : null,
      campusActivities: inspector ? inspector.getCampusActivitySnapshot() : null,
      boundaryStatus: inspector ? inspector.getBoundaryStatus() : null,
      chunkStreamer: inspector ? inspector.getChunkStreamerStats() : null,
    };
    return JSON.stringify(report, null, 2);
  };

  const engine = engineRef.current;
  const isLaunching = stage === "loading";
  const gpuUnsupported =
    gpuInfo !== null && !gpuInfo.webgpuSupported && !gpuInfo.webgl2Supported;
  const readinessSteps = useMemo(
    () => computeReadinessChecklist(loadFraction, loadPhase),
    [loadFraction, loadPhase]
  );

  return (
    <div
      ref={containerRef}
      className="relative h-screen w-screen overflow-hidden bg-[#141614] text-[#f3efe6]"
    >
      {/* Always mounted canvas so client launch binds directly without remount flash */}
      <canvas
        ref={canvasRef}
        onClick={() => {
          if (
            stage === "playing" &&
            hud?.lifecycle === "running" &&
            !hud.mapOpen &&
            !hud.activeDialogue &&
            !hud.activeFoodMenu &&
            !hud.campusActivity?.pendingPrompt
          ) {
            engine?.requestPointerLock();
          }
        }}
        aria-label="PROJECT H-12 Live 3D Open World Viewport"
        className="block h-full w-full"
      />

      {/* Pre-Launch Capability Check & Main Menu */}
      {stage === "prelaunch" && (
        <div className="absolute inset-0 z-40 flex items-center justify-center overflow-y-auto bg-[#141614]/96 p-5">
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
                className="cursor-pointer rounded border border-[#f3efe6]/20 px-3.5 py-2 text-xs text-[#e4ddd0] hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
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
                    <dd
                      className="truncate font-mono-tabular text-[#f3efe6]"
                      title={gpuInfo.adapterInfo}
                    >
                      {gpuInfo.adapterInfo}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-xs text-[#c8c2b6]">Checking GPU adapters...</p>
              )}

              {/* Compact Build & Runtime Identity (BOOT-01) */}
              <div className="mt-3 border-t border-[#f3efe6]/10 pt-2.5 font-mono-tabular text-[11px] text-[#c8c2b6]">
                <span className="text-[#a8bf9d]">Build &amp; Runtime Identity:</span>{" "}
                <span className="text-[#f3efe6]">World {buildIdentity.worldVersion}</span> |{" "}
                <span>Save Schema v{buildIdentity.saveSchemaVersion}</span> |{" "}
                <span>Preset {selectedPreset.toUpperCase()}</span> |{" "}
                <span>Backend {buildIdentity.rendererBackend.toUpperCase()}</span> |{" "}
                <span>Build {buildIdentity.buildSha}</span>
                {buildIdentity.assetManifestHash && (
                  <>
                    {" "}
                    | <span>Manifest {buildIdentity.assetManifestHash}</span>
                  </>
                )}
              </div>
            </div>

            {/* Graphics Quality Preset Selection */}
            <div className="mt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#c8c2b6]">
                Initial Graphics Preset (Nearby Pedestrian Cap)
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {(Object.keys(GRAPHICS_PRESETS) as Array<Exclude<GraphicsPresetId, "custom">>).map(
                  (preset) => {
                    const nearbyCap = GRAPHICS_PRESETS[preset].pedestrianCount;
                    const active = selectedPreset === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        disabled={isLaunching}
                        onClick={() => setSelectedPreset(preset)}
                        className={`min-h-[40px] cursor-pointer rounded border px-3.5 py-1.5 text-xs font-semibold uppercase transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45 ${
                          active
                            ? "border-[#d4923a] bg-[#d4923a] text-[#141614]"
                            : "border-[#f3efe6]/20 bg-[#141714] text-[#e4ddd0] hover:border-[#f3efe6]/45"
                        }`}
                      >
                        {preset} ({nearbyCap})
                      </button>
                    );
                  }
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={isLaunching || gpuUnsupported}
                onClick={() => void launchWorld(false)}
                className="min-h-[48px] cursor-pointer rounded bg-[#d4923a] px-6 py-3 text-sm font-semibold text-[#141614] hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45"
              >
                New Exploration
              </button>
              {hasAutosave && (
                <button
                  type="button"
                  disabled={isLaunching || gpuUnsupported}
                  onClick={() => void launchWorld(true)}
                  className="min-h-[48px] cursor-pointer rounded border border-[#d4923a] bg-[#242118] px-5 py-3 text-sm font-semibold text-[#f3efe6] hover:bg-[#2f2a1d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Continue Saved Session
                </button>
              )}
              <Link
                href="/controls"
                className="inline-flex min-h-[48px] cursor-pointer items-center rounded border border-[#f3efe6]/20 px-4 py-3 text-sm text-[#e4ddd0] hover:border-[#f3efe6]/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
              >
                Controls Reference
              </Link>
            </div>

            <p className="mt-5 text-[11px] leading-relaxed text-[#9c968a]">
              WASD moves, Mouse looks, Shift sprints, Space jumps, E talks to NPCs or joins campus
              activities, B boards the Electric Shuttle, F drives vehicles or rides the bicycle, V
              switches camera, M opens map, P enters Photo Mode, Esc pauses. Base map outline{" "}
              {world.attribution}.
            </p>
          </div>
        </div>
      )}

      {/* Real Multi-Phase Loading Progress & Readiness Checklist Overlay */}
      {stage === "loading" && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-40 flex items-center justify-center bg-[#141614] p-6"
        >
          <div className="w-full max-w-md space-y-4 rounded-md border border-[#f3efe6]/15 bg-[#191d19] p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono-tabular text-xs uppercase tracking-wider text-[#d4923a]">
                Initializing Sector H-12
              </p>
              <span className="font-mono-tabular text-xs font-semibold text-[#f3efe6]">
                {Math.round(loadFraction * 100)}%
              </span>
            </div>
            <h2 className="font-editorial text-2xl text-[#f3efe6]">{loadPhase}</h2>
            <div
              role="progressbar"
              aria-label="Sector H-12 initialization progress"
              aria-valuenow={Math.round(loadFraction * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 w-full overflow-hidden rounded bg-[#242924]"
            >
              <div
                className="h-full bg-[#d4923a] transition-all duration-150"
                style={{ width: `${Math.round(loadFraction * 100)}%` }}
              />
            </div>

            <ol aria-label="Startup readiness checklist" className="space-y-1.5 pt-1">
              {readinessSteps.map((step) => {
                const statusTag =
                  step.status === "done"
                    ? "[DONE]"
                    : step.status === "active"
                      ? "[ACTIVE]"
                      : "[WAIT]";
                const statusClass =
                  step.status === "done"
                    ? "text-[#a9c49d]"
                    : step.status === "active"
                      ? "text-[#f2be6b]"
                      : "text-[#9c968a]";
                return (
                  <li
                    key={step.id}
                    className="flex items-center justify-between gap-3 rounded border border-[#f3efe6]/10 bg-[#141714] px-3 py-1.5 text-xs"
                  >
                    <span className="text-[#e4ddd0]">{step.label}</span>
                    <span className={`font-mono-tabular font-semibold ${statusClass}`}>
                      {statusTag}
                    </span>
                  </li>
                );
              })}
            </ol>

            <p className="font-mono-tabular text-[11px] text-[#b8b2a6]">
              {Math.round(loadFraction * 100)}% complete | Preset {selectedPreset.toUpperCase()} | Build{" "}
              {buildIdentity.buildSha}
            </p>
          </div>
        </div>
      )}

      {/* Recoverable Error Boundary UI (BOOT-04, BOOT-05, BOOT-09) */}
      {stage === "error" && launchError && (
        <div
          role="alert"
          aria-live="assertive"
          className="absolute inset-0 z-50 flex items-center justify-center bg-[#141614] p-6"
        >
          <div className="w-full max-w-lg space-y-4 rounded-md border border-[#df7857]/55 bg-[#1c1f1c] p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-xs border border-[#df7857]/60 bg-[#2b1d18] px-2 py-0.5 font-mono-tabular text-[11px] font-semibold uppercase text-[#f5b9a8]">
                {launchError.badge}
              </span>
              <span className="font-mono-tabular text-[11px] text-[#b8b2a6]">
                category: {launchError.category}
              </span>
            </div>
            <h2 className="font-editorial text-2xl text-[#f3efe6]">{launchError.headline}</h2>
            <p className="rounded border border-[#f3efe6]/12 bg-[#141714] px-3.5 py-2.5 font-mono-tabular text-xs text-[#f0ded8]">
              {launchError.detail}
            </p>
            <p className="text-sm leading-relaxed text-[#e4ddd0]">{launchError.guidance}</p>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                disabled={isLaunching}
                onClick={() => void launchWorld(lastContinueModeRef.current)}
                className="min-h-[42px] cursor-pointer rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614] hover:bg-[#e5a650] active:bg-[#c2822e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3efe6] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Retry Launch
              </button>
              {(launchError.category === "invalid_save" || launchError.fromContinueSaved) && (
                <button
                  type="button"
                  disabled={isLaunching}
                  onClick={() => void launchWorld(false)}
                  className="min-h-[42px] cursor-pointer rounded border border-[#d4923a] bg-[#242118] px-4 py-2 text-sm font-semibold text-[#f3efe6] hover:bg-[#2f2a1d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  Start Fresh Exploration
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setLaunchError(null);
                  setStage("prelaunch");
                }}
                className="min-h-[42px] cursor-pointer rounded border border-[#f3efe6]/25 px-4 py-2 text-sm font-medium text-[#f3efe6] hover:border-[#d4923a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
              >
                Return to Launch Menu
              </button>
              <Link
                href="/system-requirements"
                className="inline-flex min-h-[42px] cursor-pointer items-center rounded border border-[#f3efe6]/20 px-4 py-2 text-sm text-[#e4ddd0] hover:border-[#f3efe6]/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f2be6b]"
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
            buildIdentity={{
              worldVersion: buildIdentity.worldVersion,
              saveSchemaVersion: buildIdentity.saveSchemaVersion,
              preset: buildIdentity.preset,
              buildSha: buildIdentity.buildSha,
              assetManifestHash: buildIdentity.assetManifestHash,
            }}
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
            populationStatus={hud.populationStatus}
            onRetryAssets={() => void engine.retryFailedPopulationAssets()}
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
            shuttleService={hud.shuttleService}
            shuttleKeyLabel={
              hud.settings.accessibility.keyBindings?.shuttleToggle
                ?.replace(/^Key/, "")
                .replace(/^Digit/, "") || "B"
            }
            mapKeyLabel={
              (hud.settings.accessibility.keyBindings?.mapToggle ?? hud.settings.keyBindings.map)
                ?.replace(/^Key/, "")
                .replace(/^Digit/, "") || "M"
            }
            photoKeyLabel={
              (hud.settings.accessibility.keyBindings?.photoToggle ?? hud.settings.keyBindings.photo)
                ?.replace(/^Key/, "")
                .replace(/^Digit/, "") || "P"
            }
            interactKeyLabel={
              (hud.settings.accessibility.keyBindings?.interact ?? hud.settings.keyBindings.interact)
                ?.replace(/^Key/, "")
                .replace(/^Digit/, "") || "E"
            }
            shuttlePositions={hud.shuttlePositions}
            shuttleStops={hud.shuttleStops}
            boundaryWarning={hud.boundaryWarning}
            onReturnToCampus={() => engine.returnToCampus()}
            campusActivity={hud.campusActivity}
            onSubmitActivityChoice={(choiceIndex) => engine.submitCampusActivityChoice(choiceIndex)}
            onCancelActivity={() => engine.cancelCampusActivity()}
            routeGuidance={hud.routeGuidance}
            onSetRouteGuidance={(landmarkId) => engine.setRouteGuidance(landmarkId)}
            onTravelToArcade={() => engine.travelToArcadeDistrict()}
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
              if (!ok) {
                throw new Error("No verified autosave slot was found in local IndexedDB.");
              }
            }}
            onExportSave={() => engine.exportSaveJson()}
            onImportSave={(raw) => engine.importSaveJson(raw)}
            onExportDiagnostics={exportDiagnosticsJson}
            onRecover={() => {
              engine.recoverPlayer();
              engine.resume();
            }}
            onTeleportToArena={() => {
              engine.travelToArcadeDistrict();
              engine.resume();
            }}
            onTravelToArcade={() => {
              engine.travelToArcadeDistrict();
              engine.resume();
            }}
            onReturnToCampus={() => {
              engine.returnToCampus();
              engine.resume();
            }}
            onFastTravel={(x, z, name) => engine.fastTravelToLandmark(x, z, name)}
            onSetRouteGuidance={(landmarkId) => engine.setRouteGuidance(landmarkId)}
            activeRouteLandmarkId={hud.routeGuidance?.landmarkId ?? null}
            inArcadeDistrict={hud.arena.inArena}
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
