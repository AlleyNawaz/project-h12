import * as THREE from "three";
import type { AtmosphereState } from "@h12/gameplay";
import type { GraphicsSettings } from "@h12/content";
import { loadHdriEquirect } from "../assets/AssetLoader";

type HdriSkyMode = "daylight" | "golden_hour" | "monsoon" | "night";

interface LightingRigPreset {
  hdriUrl: string;
  envIntensity: number;
  backgroundIntensity: number;
  sunIntensity: number;
  sunColorHex: string;
  hemiIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  fillIntensity: number;
  fillColorHex: string;
}

const LIGHTING_PRESETS: Record<HdriSkyMode, LightingRigPreset> = {
  daylight: {
    hdriUrl: "/assets/hdri/kloofendal_43d_clear_puresky.hdr",
    envIntensity: 1.15,
    backgroundIntensity: 1.0,
    sunIntensity: 2.6,
    sunColorHex: "#fff7e6",
    hemiIntensity: 1.25,
    hemiSkyHex: "#9ec8ee",
    hemiGroundHex: "#9a876f",
    fillIntensity: 0.45,
    fillColorHex: "#a8ccf0",
  },
  golden_hour: {
    hdriUrl: "/assets/hdri/belfast_sunset_puresky.hdr",
    envIntensity: 0.95,
    backgroundIntensity: 1.0,
    sunIntensity: 2.2,
    sunColorHex: "#ffbe6b",
    hemiIntensity: 1.05,
    hemiSkyHex: "#e0a676",
    hemiGroundHex: "#8f745a",
    fillIntensity: 0.45,
    fillColorHex: "#8eb2dc",
  },
  monsoon: {
    hdriUrl: "/assets/hdri/kloofendal_overcast_puresky.hdr",
    envIntensity: 0.85,
    backgroundIntensity: 0.88,
    sunIntensity: 1.1,
    sunColorHex: "#ccd9e6",
    hemiIntensity: 0.95,
    hemiSkyHex: "#8fa4b8",
    hemiGroundHex: "#5e676f",
    fillIntensity: 0.45,
    fillColorHex: "#9eb4c8",
  },
  night: {
    hdriUrl: "/assets/hdri/clarens_night_01.hdr",
    envIntensity: 0.22,
    backgroundIntensity: 0.24,
    sunIntensity: 0.42,
    sunColorHex: "#7ca2dc",
    hemiIntensity: 0.26,
    hemiSkyHex: "#263a5c",
    hemiGroundHex: "#18202c",
    fillIntensity: 0.14,
    fillColorHex: "#3e5c8a",
  },
};

function resolveSkyMode(state: AtmosphereState): HdriSkyMode {
  if (state.daylightFactor < 0.2) {
    return "night";
  }
  if (state.weather === "monsoon_rain" || state.rainIntensity > 0.2) {
    return "monsoon";
  }
  const isGoldenHours =
    (state.timeOfDayHours >= 16.0 && state.timeOfDayHours <= 19.2) ||
    (state.timeOfDayHours >= 5.2 && state.timeOfDayHours <= 8.0);
  if (state.weather === "golden_hour" || isGoldenHours) {
    return "golden_hour";
  }
  return "daylight";
}

/**
 * WebGPU + WebGL 2 compatible physical atmosphere system featuring Poly Haven 1K CC0
 * equirectangular HDRI IBL + sky backgrounds (with instant procedural sky dome fallback),
 * shadow-snapped sun/moon key light, hemisphere earth-bounce, cool-sky opposite fill light
 * (eliminating crushed dark shadow sides), atmospheric fog, and Monsoon Rain streaks.
 * Uses standard Three.js materials only (zero WebGL-only GLSL ShaderMaterial).
 */
export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly scene: THREE.Scene;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly skyCtx: CanvasRenderingContext2D;
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly sunDisc: THREE.Mesh;
  private readonly rainStreaks: THREE.LineSegments;
  private readonly rainMaterial: THREE.LineBasicMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainCount = 1400;
  private readonly fog: THREE.FogExp2;
  private readonly tmpSunDir = new THREE.Vector3();

  private readonly loadedHdris = new Map<HdriSkyMode, THREE.DataTexture>();
  private readonly loadingHdris = new Set<HdriSkyMode>();
  private desiredMode: HdriSkyMode | null = null;
  private appliedHdriMode: HdriSkyMode | null = null;
  private lastSkyKey = "";
  private disposed = false;

  constructor(scene: THREE.Scene, settings: GraphicsSettings) {
    this.scene = scene;

    // 1. Instant seamless procedural sky dome fallback (visible while active HDRI loads)
    this.skyCanvas = document.createElement("canvas");
    this.skyCanvas.width = 64;
    this.skyCanvas.height = 256;
    const ctx = this.skyCanvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable for sky dome.");
    this.skyCtx = ctx;

    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;
    const skyGeo = new THREE.SphereGeometry(1650, 28, 20);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    // 2. Solar / Lunar disc (shown during procedural fallback; hidden once real HDRI sky loads)
    const discGeo = new THREE.SphereGeometry(28, 16, 12);
    const discMat = new THREE.MeshBasicMaterial({
      color: "#fff2cc",
      fog: false,
      depthWrite: false,
    });
    this.sunDisc = new THREE.Mesh(discGeo, discMat);
    scene.add(this.sunDisc);

    // 3. Directional sun/moon key light with crisp snapped shadow frustum
    this.sunLight = new THREE.DirectionalLight("#fff1d6", 2.2);
    this.sunLight.castShadow = settings.shadowMapSize > 0;
    const smSize = Math.max(512, settings.shadowMapSize || 512);
    this.sunLight.shadow.mapSize.set(smSize, smSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const d = 115;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 4. Hemisphere atmospheric fill (sky tint + warm Potohar earth bounce)
    this.hemiLight = new THREE.HemisphereLight("#9ec8ee", "#8f745a", 1.05);
    scene.add(this.hemiLight);

    // 5. Cool-sky opposite directional fill light (no shadows) to prevent crushed black shadow sides (BUG-04)
    this.fillLight = new THREE.DirectionalLight("#a8ccf0", 0.45);
    this.fillLight.castShadow = false;
    scene.add(this.fillLight);
    scene.add(this.fillLight.target);

    // 6. Exponential atmospheric fog (Islamabad haze / golden mist / monsoon cloud)
    this.fog = new THREE.FogExp2("#d4b490", 0.0012);
    scene.fog = settings.fogEnabled ? this.fog : null;
    scene.backgroundBlurriness = 0.04;

    // 7. Pooled Monsoon Rain streaks (LineSegments — WebGPU + WebGL 2 native, zero GLSL)
    this.rainPositions = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 82;
      const ry = Math.random() * 38;
      const rz = (Math.random() - 0.5) * 82;
      const base = i * 6;
      this.rainPositions[base] = rx;
      this.rainPositions[base + 1] = ry;
      this.rainPositions[base + 2] = rz;
      this.rainPositions[base + 3] = rx + 0.14;
      this.rainPositions[base + 4] = ry - 1.15;
      this.rainPositions[base + 5] = rz + 0.06;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMaterial = new THREE.LineBasicMaterial({
      color: "#d4e4f4",
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainStreaks = new THREE.LineSegments(rainGeo, this.rainMaterial);
    this.rainStreaks.visible = false;
    this.rainStreaks.frustumCulled = false;
    scene.add(this.rainStreaks);
  }

  private applyLoadedHdri(mode: HdriSkyMode, texture: THREE.DataTexture): void {
    if (this.disposed) return;
    const preset = LIGHTING_PRESETS[mode];
    this.scene.environment = texture;
    this.scene.environmentIntensity = preset.envIntensity;
    this.scene.background = texture;
    this.scene.backgroundBlurriness = 0.04;
    this.scene.backgroundIntensity = preset.backgroundIntensity;
    this.skyMesh.visible = false;
    this.sunDisc.visible = false;
    this.appliedHdriMode = mode;
  }

  private activateProceduralFallback(): void {
    this.scene.background = null;
    this.skyMesh.visible = true;
    this.appliedHdriMode = null;
  }

  private syncHdriForMode(mode: HdriSkyMode): void {
    this.desiredMode = mode;
    const preset = LIGHTING_PRESETS[mode];
    this.scene.environmentIntensity = preset.envIntensity;
    this.scene.backgroundIntensity = preset.backgroundIntensity;

    const cached = this.loadedHdris.get(mode);
    if (cached) {
      if (this.appliedHdriMode !== mode) {
        this.applyLoadedHdri(mode, cached);
      }
      return;
    }

    // While the target HDRI is loading, immediately show matching procedural sky so transitions never flash stale skies.
    if (this.appliedHdriMode !== null) {
      this.activateProceduralFallback();
    }

    if (typeof window === "undefined" || this.disposed || this.loadingHdris.has(mode)) {
      return;
    }

    this.loadingHdris.add(mode);
    void loadHdriEquirect(preset.hdriUrl)
      .then((tex) => {
        this.loadingHdris.delete(mode);
        if (this.disposed) return;
        this.loadedHdris.set(mode, tex);
        if (this.desiredMode === mode) {
          this.applyLoadedHdri(mode, tex);
        }
      })
      .catch(() => {
        this.loadingHdris.delete(mode);
      });
  }

  private redrawSkyGradient(zenith: string, horizon: string, fogHex: string, night: boolean): void {
    const key = `${zenith}|${horizon}|${fogHex}|${night ? 1 : 0}`;
    if (key === this.lastSkyKey) return;
    this.lastSkyKey = key;

    const { skyCtx: ctx, skyCanvas: c } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, c.height);
    grad.addColorStop(0.0, zenith);
    grad.addColorStop(0.38, horizon);
    grad.addColorStop(0.52, fogHex);
    grad.addColorStop(1.0, fogHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, c.width, c.height);

    // Subtle crisp starlight near zenith at night
    if (night) {
      ctx.fillStyle = "rgba(235, 242, 255, 0.72)";
      for (let i = 0; i < 42; i++) {
        const sx = (i * 37) % c.width;
        const sy = (i * 53) % Math.floor(c.height * 0.36);
        ctx.fillRect(sx, sy, 1, 1);
      }
    }

    this.skyTexture.needsUpdate = true;
  }

  public applySettings(scene: THREE.Scene, settings: GraphicsSettings): void {
    scene.fog = settings.fogEnabled ? this.fog : null;
    this.sunLight.castShadow = settings.shadowMapSize > 0;
  }

  public update(dt: number, state: AtmosphereState, focusPos: THREE.Vector3): void {
    const mode = resolveSkyMode(state);
    const preset = LIGHTING_PRESETS[mode];
    const isNight = mode === "night";

    // Lazily load & activate matching Poly Haven 1K HDRI IBL + sky background
    this.syncHdriForMode(mode);

    this.skyMesh.position.copy(focusPos);
    if (this.skyMesh.visible) {
      this.redrawSkyGradient(state.skyZenithHex, state.skyHorizonHex, state.fogColorHex, isNight);
    }

    // Compute solar / lunar vector: high crisp sun at noon, low golden-hour elevation for long shadows, high moonlight at night
    let elev: number;
    if (isNight) {
      elev = 0.62;
    } else if (mode === "golden_hour") {
      elev = Math.max(0.18, Math.min(0.42, state.sunElevationRad));
    } else {
      elev = Math.max(0.48, state.sunElevationRad);
    }
    const az = state.sunAzimuthRad;
    this.tmpSunDir
      .set(
        Math.cos(elev) * Math.sin(az),
        Math.sin(elev),
        Math.cos(elev) * Math.cos(az)
      )
      .normalize();

    // Snap directional shadow target to 2 m world grid to eliminate shadow shimmering
    const snapX = Math.round(focusPos.x / 2) * 2;
    const snapZ = Math.round(focusPos.z / 2) * 2;
    this.sunLight.target.position.set(snapX, focusPos.y, snapZ);
    this.sunLight.position.set(
      snapX + this.tmpSunDir.x * 185,
      focusPos.y + this.tmpSunDir.y * 185,
      snapZ + this.tmpSunDir.z * 185
    );

    // Position opposite cool-sky fill light to lift shadow faces cleanly without casting double shadows
    this.fillLight.target.position.copy(focusPos);
    this.fillLight.position.set(
      focusPos.x - this.tmpSunDir.x * 160,
      focusPos.y + 98,
      focusPos.z - this.tmpSunDir.z * 160
    );

    if (this.skyMesh.visible) {
      this.sunDisc.visible = mode !== "monsoon";
      this.sunDisc.position.copy(focusPos).addScaledVector(this.tmpSunDir, 1320);
      (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(
        isNight ? "#dbe7ff" : preset.sunColorHex
      );
    }

    // Apply crisp balanced lighting values for Noon / Golden Hour / Monsoon / Clear Night
    this.sunLight.color.set(preset.sunColorHex);
    const hazeFactor = state.weather === "winter_haze" ? 0.86 : 1.0;
    this.sunLight.intensity = preset.sunIntensity * hazeFactor;

    this.hemiLight.color.set(preset.hemiSkyHex);
    this.hemiLight.groundColor.set(preset.hemiGroundHex);
    this.hemiLight.intensity = preset.hemiIntensity;

    this.fillLight.color.set(preset.fillColorHex);
    this.fillLight.intensity = preset.fillIntensity;

    this.fog.color.set(state.fogColorHex);
    this.fog.density = state.fogDensity;

    // Update active Monsoon Rain streak veil
    if (state.rainIntensity > 0.05) {
      this.rainStreaks.visible = true;
      this.rainStreaks.position.set(focusPos.x, focusPos.y, focusPos.z);
      this.rainMaterial.opacity = Math.min(0.65, 0.2 + state.rainIntensity * 0.38);

      const posAttr = this.rainStreaks.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = 30 * dt;
      const windX = 3.2 * dt;
      for (let i = 0; i < this.rainCount; i++) {
        const base = i * 6;
        let x0 = (arr[base] ?? 0) + windX;
        let y0 = (arr[base + 1] ?? 0) - fall;
        const z0 = arr[base + 2] ?? 0;

        if (y0 < -2) {
          y0 += 38;
        }
        if (x0 > 41) {
          x0 -= 82;
        }

        arr[base] = x0;
        arr[base + 1] = y0;
        arr[base + 3] = x0 + 0.14;
        arr[base + 4] = y0 - 1.15;
        arr[base + 5] = z0 + 0.06;
      }
      posAttr.needsUpdate = true;
    } else {
      this.rainStreaks.visible = false;
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.appliedHdriMode !== null) {
      this.scene.environment = null;
      this.scene.background = null;
      this.appliedHdriMode = null;
    }
    this.scene.remove(
      this.skyMesh,
      this.sunDisc,
      this.sunLight,
      this.sunLight.target,
      this.hemiLight,
      this.fillLight,
      this.fillLight.target,
      this.rainStreaks
    );
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.skyTexture.dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.rainStreaks.geometry.dispose();
    this.rainMaterial.dispose();
    this.loadedHdris.clear();
    this.loadingHdris.clear();
  }
}
