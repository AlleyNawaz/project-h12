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
  cloudOpacity: number;
  cloudColorHex: string;
  cloudDriftSpeed: number;
}

/**
 * Balanced physical lighting presets tuned for ACES Filmic tone mapping (exposure ~1.05):
 * - Daylight & Golden Hour preserve warm travertine/sandstone/plaster surface grain without blown-out whites
 * - Nighttime lifts path/plaza legibility with warm earth bounce + gentle ambient campus spill
 * - Monsoon delivers cohesive overcast cloud canopy, wet specular reflections, and smooth rain transitions
 */
const LIGHTING_PRESETS: Record<HdriSkyMode, LightingRigPreset> = {
  daylight: {
    hdriUrl: "/assets/hdri/kloofendal_43d_clear_puresky.hdr",
    envIntensity: 0.78,
    backgroundIntensity: 0.96,
    sunIntensity: 1.92,
    sunColorHex: "#fff2dc",
    hemiIntensity: 0.74,
    hemiSkyHex: "#8fbce6",
    hemiGroundHex: "#8c785f",
    fillIntensity: 0.28,
    fillColorHex: "#9bc2e8",
    cloudOpacity: 0.22,
    cloudColorHex: "#f4f7fb",
    cloudDriftSpeed: 0.004,
  },
  golden_hour: {
    hdriUrl: "/assets/hdri/belfast_sunset_puresky.hdr",
    envIntensity: 0.74,
    backgroundIntensity: 0.95,
    sunIntensity: 1.84,
    sunColorHex: "#ffb964",
    hemiIntensity: 0.7,
    hemiSkyHex: "#d99e6e",
    hemiGroundHex: "#7c624a",
    fillIntensity: 0.28,
    fillColorHex: "#82a8d4",
    cloudOpacity: 0.34,
    cloudColorHex: "#f2c396",
    cloudDriftSpeed: 0.005,
  },
  monsoon: {
    hdriUrl: "/assets/hdri/kloofendal_overcast_puresky.hdr",
    envIntensity: 0.72,
    backgroundIntensity: 0.84,
    sunIntensity: 0.92,
    sunColorHex: "#c6d6e6",
    hemiIntensity: 0.8,
    hemiSkyHex: "#869bb0",
    hemiGroundHex: "#555f68",
    fillIntensity: 0.34,
    fillColorHex: "#92a9bf",
    cloudOpacity: 0.74,
    cloudColorHex: "#738290",
    cloudDriftSpeed: 0.014,
  },
  night: {
    hdriUrl: "/assets/hdri/clarens_night_01.hdr",
    envIntensity: 0.32,
    backgroundIntensity: 0.34,
    sunIntensity: 0.56,
    sunColorHex: "#94b6e6",
    hemiIntensity: 0.44,
    hemiSkyHex: "#344c72",
    hemiGroundHex: "#3e3123",
    fillIntensity: 0.22,
    fillColorHex: "#73604a",
    cloudOpacity: 0.16,
    cloudColorHex: "#2e3d56",
    cloudDriftSpeed: 0.003,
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

function createSoftCloudTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  // Deterministic layered radial wisps tiled cleanly across UV edges
  let seed = 4127;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 64; i++) {
    const cx = rand() * size;
    const cy = rand() * size;
    const rx = 24 + rand() * 44;
    const alpha = 0.06 + rand() * 0.14;
    // Draw wrapped copies so the tile loops seamlessly
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rx < 0 || px - rx > size || py + rx < 0 || py - rx > size) continue;
        const grad = ctx.createRadialGradient(px, py, rx * 0.1, px, py, rx);
        grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
        grad.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.45})`);
        grad.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, rx, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.5, 3.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * WebGPU + WebGL 2 compatible physical atmosphere system featuring Poly Haven 1K CC0
 * equirectangular HDRI IBL + sky backgrounds (with instant procedural sky dome fallback),
 * balanced daylight/golden-hour/monsoon/night lighting, smooth atmospheric cloud/fog/rain
 * transitions, warm nighttime walkway ambient spill, and Monsoon Rain streaks.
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
  private readonly cloudDeck: THREE.Mesh;
  private readonly cloudMat: THREE.MeshBasicMaterial;
  private readonly cloudTexture: THREE.CanvasTexture | null;
  private readonly nightPathLight: THREE.PointLight;
  private readonly rainStreaks: THREE.LineSegments;
  private readonly rainMaterial: THREE.LineBasicMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainCount = 1400;
  private readonly fog: THREE.FogExp2;

  private readonly tmpSunDir = new THREE.Vector3();
  private readonly targetSunColor = new THREE.Color();
  private readonly targetHemiSky = new THREE.Color();
  private readonly targetHemiGround = new THREE.Color();
  private readonly targetFillColor = new THREE.Color();
  private readonly targetFogColor = new THREE.Color();
  private readonly targetCloudColor = new THREE.Color();

  private readonly loadedHdris = new Map<HdriSkyMode, THREE.DataTexture>();
  private readonly loadingHdris = new Set<HdriSkyMode>();
  private desiredMode: HdriSkyMode | null = null;
  private appliedHdriMode: HdriSkyMode | null = null;
  private lastSkyKey = "";
  private initialized = false;
  private smoothedRainOpacity = 0;
  private smoothedEnvIntensity = LIGHTING_PRESETS.golden_hour.envIntensity;
  private smoothedBgIntensity = LIGHTING_PRESETS.golden_hour.backgroundIntensity;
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

    // 3. Soft high-altitude drifting cloud deck (1 draw call, smooth weather opacity & tint transitions)
    this.cloudTexture = createSoftCloudTexture();
    const domeCapGeo = new THREE.SphereGeometry(
      1460,
      24,
      10,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.36
    );
    this.cloudMat = new THREE.MeshBasicMaterial({
      color: "#f2c396",
      map: this.cloudTexture ?? undefined,
      transparent: true,
      opacity: 0.28,
      side: THREE.BackSide,
      depthWrite: false,
      fog: true,
    });
    this.cloudDeck = new THREE.Mesh(domeCapGeo, this.cloudMat);
    this.cloudDeck.name = "H12_CloudDeck";
    this.cloudDeck.frustumCulled = false;
    this.cloudDeck.renderOrder = -1;
    scene.add(this.cloudDeck);

    // 4. Directional sun/moon key light with crisp snapped shadow frustum
    this.sunLight = new THREE.DirectionalLight("#ffb964", 1.84);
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

    // 5. Hemisphere atmospheric fill (sky tint + warm Potohar earth bounce)
    this.hemiLight = new THREE.HemisphereLight("#d99e6e", "#7c624a", 0.7);
    scene.add(this.hemiLight);

    // 6. Cool-sky opposite directional fill light (no shadows) to lift shadow sides cleanly
    this.fillLight = new THREE.DirectionalLight("#82a8d4", 0.28);
    this.fillLight.castShadow = false;
    scene.add(this.fillLight);
    scene.add(this.fillLight.target);

    // 7. Gentle warm nighttime walkway spill light following focus so paths stay legible after dark
    this.nightPathLight = new THREE.PointLight("#ffc77c", 0, 34, 1.5);
    this.nightPathLight.visible = false;
    scene.add(this.nightPathLight);

    // 8. Exponential atmospheric fog (Islamabad haze / golden mist / monsoon cloud)
    this.fog = new THREE.FogExp2("#d4b490", 0.00115);
    scene.fog = settings.fogEnabled ? this.fog : null;
    scene.backgroundBlurriness = 0.04;

    // 9. Pooled Monsoon Rain streaks (LineSegments — WebGPU + WebGL 2 native, zero GLSL)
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
      opacity: 0,
      depthWrite: false,
    });
    this.rainStreaks = new THREE.LineSegments(rainGeo, this.rainMaterial);
    this.rainStreaks.visible = false;
    this.rainStreaks.frustumCulled = false;
    scene.add(this.rainStreaks);
  }

  private applyLoadedHdri(mode: HdriSkyMode, texture: THREE.DataTexture): void {
    if (this.disposed) return;
    this.scene.environment = texture;
    this.scene.environmentIntensity = this.smoothedEnvIntensity;
    this.scene.background = texture;
    this.scene.backgroundBlurriness = 0.04;
    this.scene.backgroundIntensity = this.smoothedBgIntensity;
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
    this.scene.environmentIntensity = this.smoothedEnvIntensity;
    this.scene.backgroundIntensity = this.smoothedBgIntensity;

    const cached = this.loadedHdris.get(mode);
    if (cached) {
      if (this.appliedHdriMode !== mode) {
        this.applyLoadedHdri(mode, cached);
      }
      return;
    }

    if (this.appliedHdriMode !== null) {
      this.activateProceduralFallback();
    }

    if (typeof window === "undefined" || this.disposed || this.loadingHdris.has(mode)) {
      return;
    }

    const preset = LIGHTING_PRESETS[mode];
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
    const safeDt = Math.max(0, Math.min(0.1, dt));
    const blend = this.initialized ? 1 - Math.exp(-safeDt * 2.6) : 1.0;

    // Target lighting intensities with atmospheric winter haze / monsoon softening
    const hazeFactor = state.weather === "winter_haze" ? 0.84 : 1.0;
    const targetEnv = preset.envIntensity * (state.weather === "winter_haze" ? 0.92 : 1.0);
    const targetBg = preset.backgroundIntensity;
    const targetSunInt = preset.sunIntensity * hazeFactor;
    const targetHemiInt = preset.hemiIntensity;
    const targetFillInt = preset.fillIntensity;

    // Smoothly damp HDRI/IBL intensities so transitions never snap harshly
    this.smoothedEnvIntensity += (targetEnv - this.smoothedEnvIntensity) * blend;
    this.smoothedBgIntensity += (targetBg - this.smoothedBgIntensity) * blend;

    // Lazily load & activate matching Poly Haven 1K HDRI IBL + sky background
    this.syncHdriForMode(mode);

    this.skyMesh.position.copy(focusPos);
    if (this.skyMesh.visible) {
      this.redrawSkyGradient(state.skyZenithHex, state.skyHorizonHex, state.fogColorHex, isNight);
    }

    // Update drifting overhead cloud deck with smooth opacity & weather tint transitions
    this.cloudDeck.position.set(focusPos.x, focusPos.y - 620, focusPos.z);
    const targetCloudOp =
      state.weather === "winter_haze" ? Math.max(preset.cloudOpacity, 0.44) : preset.cloudOpacity;
    this.targetCloudColor.set(
      state.weather === "winter_haze" && !isNight ? "#d5cfc4" : preset.cloudColorHex
    );
    if (!this.initialized) {
      this.cloudMat.opacity = targetCloudOp;
      this.cloudMat.color.copy(this.targetCloudColor);
    } else {
      this.cloudMat.opacity += (targetCloudOp - this.cloudMat.opacity) * blend;
      this.cloudMat.color.lerp(this.targetCloudColor, blend);
    }
    this.cloudDeck.visible = this.cloudMat.opacity > 0.02;
    if (this.cloudTexture && safeDt > 0) {
      this.cloudTexture.offset.x = (this.cloudTexture.offset.x + safeDt * preset.cloudDriftSpeed) % 1;
      this.cloudTexture.offset.y =
        (this.cloudTexture.offset.y + safeDt * preset.cloudDriftSpeed * 0.35) % 1;
    }

    // Compute solar / lunar vector: crisp sun at noon, warm low golden-hour elevation, high moon at night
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
      .set(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az))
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

    // Smoothly interpolate sun, hemisphere, opposite fill, and atmospheric fog
    this.targetSunColor.set(preset.sunColorHex);
    this.targetHemiSky.set(preset.hemiSkyHex);
    this.targetHemiGround.set(preset.hemiGroundHex);
    this.targetFillColor.set(preset.fillColorHex);
    this.targetFogColor.set(state.fogColorHex);

    // Subtle soft atmospheric haze density tuned so the Margalla skyline reads cleanly in depth
    const targetFogDensity = Math.max(0.00065, Math.min(0.0026, state.fogDensity * 0.92));

    if (!this.initialized) {
      this.sunLight.color.copy(this.targetSunColor);
      this.sunLight.intensity = targetSunInt;
      this.hemiLight.color.copy(this.targetHemiSky);
      this.hemiLight.groundColor.copy(this.targetHemiGround);
      this.hemiLight.intensity = targetHemiInt;
      this.fillLight.color.copy(this.targetFillColor);
      this.fillLight.intensity = targetFillInt;
      this.fog.color.copy(this.targetFogColor);
      this.fog.density = targetFogDensity;
    } else {
      this.sunLight.color.lerp(this.targetSunColor, blend);
      this.sunLight.intensity += (targetSunInt - this.sunLight.intensity) * blend;
      this.hemiLight.color.lerp(this.targetHemiSky, blend);
      this.hemiLight.groundColor.lerp(this.targetHemiGround, blend);
      this.hemiLight.intensity += (targetHemiInt - this.hemiLight.intensity) * blend;
      this.fillLight.color.lerp(this.targetFillColor, blend);
      this.fillLight.intensity += (targetFillInt - this.fillLight.intensity) * blend;
      this.fog.color.lerp(this.targetFogColor, blend);
      this.fog.density += (targetFogDensity - this.fog.density) * blend;
    }

    // Warm nighttime walkway spill light keeps campus paths & steps comfortably readable after dusk
    const nightWeight = Math.max(0, Math.min(1, (0.34 - state.daylightFactor) / 0.24));
    const targetNightSpill = nightWeight * 7.5;
    if (!this.initialized) {
      this.nightPathLight.intensity = targetNightSpill;
    } else {
      this.nightPathLight.intensity += (targetNightSpill - this.nightPathLight.intensity) * blend;
    }
    this.nightPathLight.visible = this.nightPathLight.intensity > 0.15;
    if (this.nightPathLight.visible) {
      this.nightPathLight.position.set(focusPos.x, focusPos.y + 6.8, focusPos.z);
    }

    // Smoothly fade Monsoon Rain streak veil in and out
    const targetRainOp =
      state.rainIntensity > 0.05 ? Math.min(0.62, 0.16 + state.rainIntensity * 0.4) : 0;
    if (!this.initialized) {
      this.smoothedRainOpacity = targetRainOp;
    } else {
      this.smoothedRainOpacity += (targetRainOp - this.smoothedRainOpacity) * blend;
    }

    if (this.smoothedRainOpacity > 0.015) {
      this.rainStreaks.visible = true;
      this.rainStreaks.position.set(focusPos.x, focusPos.y, focusPos.z);
      this.rainMaterial.opacity = this.smoothedRainOpacity;

      const posAttr = this.rainStreaks.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = 30 * safeDt;
      const windX = 3.2 * safeDt;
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

    this.initialized = true;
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
      this.cloudDeck,
      this.sunLight,
      this.sunLight.target,
      this.hemiLight,
      this.fillLight,
      this.fillLight.target,
      this.nightPathLight,
      this.rainStreaks
    );
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.skyTexture.dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.cloudDeck.geometry.dispose();
    this.cloudMat.dispose();
    this.cloudTexture?.dispose();
    this.rainStreaks.geometry.dispose();
    this.rainMaterial.dispose();
    this.loadedHdris.clear();
    this.loadingHdris.clear();
  }
}
