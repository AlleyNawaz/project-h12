import * as THREE from "three";
import type { GraphicsSettings } from "@h12/content";

export type RenderBackendName = "webgpu" | "webgl2";

export interface GpuCapabilityReport {
  webgpuSupported: boolean;
  webgl2Supported: boolean;
  activeBackend: RenderBackendName;
  adapterInfo: string;
  maxAnisotropy: number;
}

export interface UnifiedRenderer {
  readonly backend: RenderBackendName;
  readonly domElement: HTMLCanvasElement;
  readonly capabilities: GpuCapabilityReport;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  setSize(width: number, height: number, dpr: number): void;
  applySettings(settings: GraphicsSettings): void;
  getRenderStats(): { drawCalls: number; triangles: number; geometries: number; textures: number };
  dispose(): void;
}

interface NavigatorGpuLike {
  gpu?: {
    requestAdapter: () => Promise<{
      info?: { vendor?: string; architecture?: string; description?: string };
    } | null>;
  };
}

export async function detectGpuCapabilities(): Promise<{
  webgpuSupported: boolean;
  webgl2Supported: boolean;
  adapterInfo: string;
}> {
  let webgpuSupported = false;
  let adapterInfo = "Unknown GPU";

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
      }
    } catch {
      webgpuSupported = false;
    }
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

  return { webgpuSupported, webgl2Supported, adapterInfo };
}

export async function createUnifiedRenderer(
  canvas: HTMLCanvasElement,
  settings: GraphicsSettings,
  width: number,
  height: number
): Promise<UnifiedRenderer> {
  const probe = await detectGpuCapabilities();
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * settings.renderScale;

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
      wgpu.setPixelRatio(dpr);
      wgpu.setSize(width, height, false);
      wgpu.toneMapping = THREE.ACESFilmicToneMapping;
      wgpu.toneMappingExposure = 1.05;
      wgpu.shadowMap.enabled = settings.shadowMapSize > 0;
      wgpu.shadowMap.type = THREE.PCFShadowMap;

      const capabilities: GpuCapabilityReport = {
        ...probe,
        activeBackend: "webgpu",
        maxAnisotropy: 8,
      };

      return {
        backend: "webgpu",
        domElement: wgpu.domElement,
        capabilities,
        render(scene, camera) {
          wgpu.render(scene, camera);
        },
        setSize(w, h, nextDpr) {
          wgpu.setPixelRatio(nextDpr);
          wgpu.setSize(w, h, false);
        },
        applySettings(next) {
          const scaledDpr = Math.min(window.devicePixelRatio || 1, 2) * next.renderScale;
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
        dispose() {
          wgpu.dispose();
        },
      };
    } catch {
      // Fall through cleanly to verified WebGL 2 fallback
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

  const maxAnisotropy = Math.min(8, webgl.capabilities.getMaxAnisotropy());
  const capabilities: GpuCapabilityReport = {
    ...probe,
    activeBackend: "webgl2",
    maxAnisotropy,
  };

  return {
    backend: "webgl2",
    domElement: webgl.domElement,
    capabilities,
    render(scene, camera) {
      webgl.render(scene, camera);
    },
    setSize(w, h, nextDpr) {
      webgl.setPixelRatio(nextDpr);
      webgl.setSize(w, h, false);
    },
    applySettings(next) {
      const scaledDpr = Math.min(window.devicePixelRatio || 1, 2) * next.renderScale;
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
    dispose() {
      webgl.dispose();
    },
  };
}
