import * as THREE from "three";
import type { GraphicsSettings } from "@h12/content";

export type RenderBackendName = "webgpu" | "webgl2";

export interface GpuCapabilityReport {
  webgpuSupported: boolean;
  webgl2Supported: boolean;
  activeBackend: RenderBackendName;
  adapterInfo: string;
  maxAnisotropy: number;
  fallbackReason?: string | null;
}

export interface UnifiedRenderer {
  readonly backend: RenderBackendName;
  readonly domElement: HTMLCanvasElement;
  readonly capabilities: GpuCapabilityReport;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  setSize(width: number, height: number, dpr: number): void;
  applySettings(settings: GraphicsSettings): void;
  getRenderStats(): { drawCalls: number; triangles: number; geometries: number; textures: number };
  onContextLost(cb: (reason: string) => void): () => void;
  dispose(): void;
}

interface NavigatorGpuLike {
  gpu?: {
    requestAdapter: () => Promise<{
      info?: { vendor?: string; architecture?: string; description?: string };
    } | null>;
  };
}

interface WebGpuDeviceLostInfoLike {
  readonly reason?: string;
  readonly message?: string;
}

interface WebGpuBackendLike {
  readonly isWebGPUBackend?: boolean;
  readonly isWebGLBackend?: boolean;
  readonly device?: {
    readonly lost?: Promise<WebGpuDeviceLostInfoLike>;
  };
}

interface InternalGpuProbe {
  webgpuSupported: boolean;
  webgl2Supported: boolean;
  adapterInfo: string;
  webgpuUnavailableReason: string | null;
}

function getDevicePixelRatio(): number {
  return typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
}

function formatErrorReason(err: unknown): string {
  if (err instanceof Error && err.message.length > 0) {
    return err.message;
  }
  return String(err);
}

async function probeGpuCapabilities(): Promise<InternalGpuProbe> {
  let webgpuSupported = false;
  let adapterInfo = "Unknown GPU";
  let webgpuUnavailableReason: string | null = null;

  const nav = typeof navigator !== "undefined" ? (navigator as unknown as NavigatorGpuLike) : null;
  if (nav?.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const desc =
          adapter.info?.description ||
          [adapter.info?.vendor, adapter.info?.architecture].filter(Boolean).join(" ");
        if (desc) adapterInfo = desc;
      } else {
        webgpuUnavailableReason = "WebGPU requestAdapter() returned no compatible GPU adapter";
      }
    } catch (err: unknown) {
      webgpuSupported = false;
      webgpuUnavailableReason = `WebGPU adapter probe failed: ${formatErrorReason(err)}`;
    }
  } else {
    webgpuUnavailableReason = "WebGPU (navigator.gpu) is not available in this browser";
  }

  let webgl2Supported = false;
  if (typeof document !== "undefined") {
    try {
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2");
      if (gl) {
        webgl2Supported = true;
        if (adapterInfo === "Unknown GPU") {
          const ext = gl.getExtension("WEBGL_debug_renderer_info");
          if (ext) {
            const rendererStr = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
            if (typeof rendererStr === "string" && rendererStr.length > 0) {
              adapterInfo = rendererStr;
            }
          }
        }
      }
    } catch {
      webgl2Supported = false;
    }
  }

  return { webgpuSupported, webgl2Supported, adapterInfo, webgpuUnavailableReason };
}

export async function detectGpuCapabilities(): Promise<{
  webgpuSupported: boolean;
  webgl2Supported: boolean;
  adapterInfo: string;
}> {
  const { webgpuSupported, webgl2Supported, adapterInfo } = await probeGpuCapabilities();
  return { webgpuSupported, webgl2Supported, adapterInfo };
}

function createLossDispatcher(initialCb?: (reason: string) => void): {
  subscribe: (cb: (reason: string) => void) => () => void;
  emit: (reason: string) => void;
  clear: () => void;
} {
  const listeners = new Set<(reason: string) => void>();
  if (initialCb) {
    listeners.add(initialCb);
  }
  let cleared = false;

  return {
    subscribe(cb: (reason: string) => void): () => void {
      if (cleared) return () => {};
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    emit(reason: string): void {
      if (cleared) return;
      for (const listener of Array.from(listeners)) {
        try {
          listener(reason);
        } catch {
          // Isolate listener failures so every recovery hook still fires.
        }
      }
    },
    clear(): void {
      cleared = true;
      listeners.clear();
    },
  };
}

export async function createUnifiedRenderer(
  canvas: HTMLCanvasElement,
  settings: GraphicsSettings,
  width: number,
  height: number,
  onDeviceLoss?: (reason: string) => void
): Promise<UnifiedRenderer> {
  const probe = await probeGpuCapabilities();
  const dpr = Math.min(getDevicePixelRatio(), 2) * settings.renderScale;

  let fallbackReason: string | null = null;
  if (settings.preferredBackend === "webgl2") {
    fallbackReason = "WebGL 2 explicitly selected in graphics settings";
  } else if (!probe.webgpuSupported) {
    fallbackReason = probe.webgpuUnavailableReason ?? "WebGPU is unavailable in this browser";
  }

  // Attempt WebGPU primary path when requested/auto and supported
  if (settings.preferredBackend !== "webgl2" && probe.webgpuSupported) {
    try {
      const webgpuMod = await import("three/webgpu");
      const wgpu = new webgpuMod.WebGPURenderer({
        canvas,
        antialias: settings.antialias,
        powerPreference: "high-performance",
      });
      await wgpu.init();

      const backend = (wgpu as unknown as { backend?: WebGpuBackendLike }).backend;
      if (backend && (backend.isWebGLBackend === true || backend.isWebGPUBackend === false)) {
        wgpu.dispose();
        throw new Error("WebGPURenderer fell back internally to WebGLBackend");
      }

      wgpu.setPixelRatio(dpr);
      wgpu.setSize(width, height, false);
      wgpu.toneMapping = THREE.ACESFilmicToneMapping;
      wgpu.toneMappingExposure = 1.05;
      wgpu.shadowMap.enabled = settings.shadowMapSize > 0;
      wgpu.shadowMap.type = THREE.PCFShadowMap;

      const lossDispatcher = createLossDispatcher(onDeviceLoss);
      let disposed = false;
      let deviceLossReported = false;

      const reportWebGpuLoss = (reason: string): void => {
        if (disposed || deviceLossReported) return;
        deviceLossReported = true;
        lossDispatcher.emit(reason);
      };

      const deviceLostPromise = backend?.device?.lost;
      if (deviceLostPromise && typeof deviceLostPromise.then === "function") {
        void deviceLostPromise.then(
          (info) => {
            if (disposed) return;
            const reasonTag = info?.reason ? ` (${info.reason})` : "";
            const messageSuffix = info?.message ? `: ${info.message}` : "";
            reportWebGpuLoss(`WebGPU device lost${reasonTag}${messageSuffix}`);
          },
          (err: unknown) => {
            reportWebGpuLoss(`WebGPU device lost: ${formatErrorReason(err)}`);
          }
        );
      }

      const prevOnDeviceLost =
        typeof wgpu.onDeviceLost === "function" ? wgpu.onDeviceLost.bind(wgpu) : null;
      wgpu.onDeviceLost = (info) => {
        if (prevOnDeviceLost) {
          try {
            prevOnDeviceLost(info);
          } catch {
            // Ignore upstream logging errors during device loss
          }
        }
        const reasonTag = info?.reason ? ` (${info.reason})` : "";
        const messageSuffix = info?.message ? `: ${info.message}` : "";
        reportWebGpuLoss(`WebGPU device lost${reasonTag}${messageSuffix}`);
      };

      const capabilities: GpuCapabilityReport = {
        webgpuSupported: probe.webgpuSupported,
        webgl2Supported: probe.webgl2Supported,
        adapterInfo: probe.adapterInfo,
        activeBackend: "webgpu",
        maxAnisotropy: 8,
        fallbackReason: null,
      };

      return {
        backend: "webgpu",
        domElement: wgpu.domElement,
        capabilities,
        render(scene, camera) {
          if (disposed || deviceLossReported) return;
          wgpu.render(scene, camera);
        },
        setSize(w, h, nextDpr) {
          wgpu.setPixelRatio(nextDpr);
          wgpu.setSize(w, h, false);
        },
        applySettings(next) {
          const scaledDpr = Math.min(getDevicePixelRatio(), 2) * next.renderScale;
          wgpu.setPixelRatio(scaledDpr);
          wgpu.shadowMap.enabled = next.shadowMapSize > 0;
        },
        getRenderStats() {
          const renderInfo = wgpu.info.render as {
            calls: number;
            drawCalls?: number;
            triangles: number;
          };
          return {
            drawCalls: renderInfo.drawCalls ?? renderInfo.calls,
            triangles: renderInfo.triangles,
            geometries: wgpu.info.memory.geometries,
            textures: wgpu.info.memory.textures,
          };
        },
        onContextLost(cb) {
          return lossDispatcher.subscribe(cb);
        },
        dispose() {
          if (disposed) return;
          disposed = true;
          lossDispatcher.clear();
          wgpu.dispose();
        },
      };
    } catch (err: unknown) {
      fallbackReason = `WebGPU initialization failed: ${formatErrorReason(err)}`;
    }
  }

  if (!probe.webgl2Supported) {
    throw new Error(
      "Neither WebGPU nor WebGL 2 is available in this browser. Enable hardware acceleration to play PROJECT H-12."
    );
  }

  const webgl = new THREE.WebGLRenderer({
    canvas,
    antialias: settings.antialias,
    powerPreference: "high-performance",
    preserveDrawingBuffer: true,
  });
  webgl.setPixelRatio(dpr);
  webgl.setSize(width, height, false);
  webgl.outputColorSpace = THREE.SRGBColorSpace;
  webgl.toneMapping = THREE.ACESFilmicToneMapping;
  webgl.toneMappingExposure = 1.05;
  webgl.shadowMap.enabled = settings.shadowMapSize > 0;
  webgl.shadowMap.type = THREE.PCFShadowMap;

  const lossDispatcher = createLossDispatcher(onDeviceLoss);
  let disposed = false;
  let contextLost = false;

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    if (disposed) return;
    contextLost = true;
    const statusMessage = (event as { statusMessage?: string }).statusMessage;
    const reason =
      typeof statusMessage === "string" && statusMessage.trim().length > 0
        ? `WebGL2 context lost: ${statusMessage.trim()}`
        : "WebGL2 context lost";
    lossDispatcher.emit(reason);
  };

  const handleContextRestored = (): void => {
    if (disposed) return;
    contextLost = false;
    webgl.outputColorSpace = THREE.SRGBColorSpace;
    webgl.toneMapping = THREE.ACESFilmicToneMapping;
    webgl.toneMappingExposure = 1.05;
    webgl.shadowMap.needsUpdate = true;
  };

  canvas.addEventListener("webglcontextlost", handleContextLost);
  canvas.addEventListener("webglcontextrestored", handleContextRestored);

  const maxAnisotropy = Math.min(8, webgl.capabilities.getMaxAnisotropy());
  const capabilities: GpuCapabilityReport = {
    webgpuSupported: probe.webgpuSupported,
    webgl2Supported: probe.webgl2Supported,
    adapterInfo: probe.adapterInfo,
    activeBackend: "webgl2",
    maxAnisotropy,
    fallbackReason,
  };

  return {
    backend: "webgl2",
    domElement: webgl.domElement,
    capabilities,
    render(scene, camera) {
      if (disposed || contextLost) return;
      webgl.render(scene, camera);
    },
    setSize(w, h, nextDpr) {
      webgl.setPixelRatio(nextDpr);
      webgl.setSize(w, h, false);
    },
    applySettings(next) {
      const scaledDpr = Math.min(getDevicePixelRatio(), 2) * next.renderScale;
      webgl.setPixelRatio(scaledDpr);
      webgl.shadowMap.enabled = next.shadowMapSize > 0;
    },
    getRenderStats() {
      return {
        drawCalls: webgl.info.render.calls,
        triangles: webgl.info.render.triangles,
        geometries: webgl.info.memory.geometries,
        textures: webgl.info.memory.textures,
      };
    },
    onContextLost(cb) {
      return lossDispatcher.subscribe(cb);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      canvas.removeEventListener("webglcontextrestored", handleContextRestored);
      lossDispatcher.clear();
      webgl.dispose();
    },
  };
}
