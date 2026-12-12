import * as THREE from "three";
import type { AtmosphereState } from "@h12/gameplay";
import type { GraphicsSettings } from "@h12/content";

/**
 * WebGPU + WebGL 2 compatible physical sky dome, dynamic sun/moon lighting with
 * snapped directional shadows, atmospheric haze, and pooled Monsoon Rain particles.
 * Uses standard Three.js materials + procedural canvas sky textures (zero WebGL-only GLSL).
 */
export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyCanvas: HTMLCanvasElement;
  private readonly skyCtx: CanvasRenderingContext2D;
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly sunDisc: THREE.Mesh;
  private readonly rainPoints: THREE.Points;
  private readonly rainPositions: Float32Array;
  private readonly rainCount = 1400;
  private readonly fog: THREE.FogExp2;
  private lastSkyKey = "";

  constructor(scene: THREE.Scene, settings: GraphicsSettings) {
    // 1. Dynamic sky dome (CanvasTexture updated cleanly on zenith/horizon shifts)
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

    // 2. Solar / Lunar disc
    const discGeo = new THREE.SphereGeometry(28, 16, 12);
    const discMat = new THREE.MeshBasicMaterial({
      color: "#fff2cc",
      fog: false,
      depthWrite: false,
    });
    this.sunDisc = new THREE.Mesh(discGeo, discMat);
    scene.add(this.sunDisc);

    // 3. Directional sun/moon key light with crisp snapped shadow frustum
    this.sunLight = new THREE.DirectionalLight("#fff1d6", 2.5);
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
    this.hemiLight = new THREE.HemisphereLight("#9bb8d4", "#5c5244", 0.78);
    scene.add(this.hemiLight);

    // 5. Exponential atmospheric fog (Islamabad haze / golden mist / monsoon cloud)
    this.fog = new THREE.FogExp2("#d4b490", 0.0012);
    scene.fog = settings.fogEnabled ? this.fog : null;

    // 6. Pooled Monsoon Rain particle cloud (repositioned around player)
    this.rainPositions = new Float32Array(this.rainCount * 3);
    for (let i = 0; i < this.rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 90;
      this.rainPositions[i * 3 + 1] = Math.random() * 40;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute("position", new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: "#cbd9e6",
      size: 0.22,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.rainPoints.frustumCulled = false;
    scene.add(this.rainPoints);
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
        const sx = ((i * 37) % c.width);
        const sy = ((i * 53) % Math.floor(c.height * 0.36));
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
    this.skyMesh.position.copy(focusPos);
    const isNight = state.daylightFactor < 0.2;
    this.redrawSkyGradient(state.skyZenithHex, state.skyHorizonHex, state.fogColorHex, isNight);

    // Compute solar vector (if night, flip to high moonlight so architecture stays readable)
    const elev = isNight ? 0.62 : Math.max(0.12, state.sunElevationRad);
    const az = state.sunAzimuthRad;
    const sunDir = new THREE.Vector3(
      Math.cos(elev) * Math.sin(az),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(az)
    ).normalize();

    // Snap directional shadow target to 2 m world grid to eliminate shadow shimmering
    const snapX = Math.round(focusPos.x / 2) * 2;
    const snapZ = Math.round(focusPos.z / 2) * 2;
    this.sunLight.target.position.set(snapX, focusPos.y, snapZ);
    this.sunLight.position.set(
      snapX + sunDir.x * 185,
      focusPos.y + sunDir.y * 185,
      snapZ + sunDir.z * 185
    );

    this.sunDisc.position.copy(focusPos).addScaledVector(sunDir, 1320);
    (this.sunDisc.material as THREE.MeshBasicMaterial).color.set(
      isNight ? "#dbe7ff" : state.sunColorHex
    );

    this.sunLight.color.set(state.sunColorHex);
    const baseSunIntensity = isNight ? 0.55 : 1.55 + state.daylightFactor * 2.25;
    const rainDim = 1 - state.rainIntensity * 0.35;
    this.sunLight.intensity = baseSunIntensity * rainDim;

    this.hemiLight.color.set(state.ambientColorHex);
    this.hemiLight.groundColor.set(isNight ? "#26303d" : "#877761");
    this.hemiLight.intensity = isNight ? 0.52 : 1.15 + state.daylightFactor * 0.45;

    this.fog.color.set(state.fogColorHex);
    this.fog.density = state.fogDensity;

    // Update Monsoon Rain particle veil
    if (state.rainIntensity > 0.05) {
      this.rainPoints.visible = true;
      this.rainPoints.position.set(focusPos.x, focusPos.y, focusPos.z);
      const posAttr = this.rainPoints.geometry.getAttribute("position") as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = 26 * dt;
      for (let i = 0; i < this.rainCount; i++) {
        let y = (arr[i * 3 + 1] ?? 0) - fall;
        if (y < -2) y += 40;
        arr[i * 3 + 1] = y;
      }
      posAttr.needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
    }
  }

  public dispose(): void {
    this.skyMesh.geometry.dispose();
    (this.skyMesh.material as THREE.Material).dispose();
    this.skyTexture.dispose();
    this.sunDisc.geometry.dispose();
    (this.sunDisc.material as THREE.Material).dispose();
    this.rainPoints.geometry.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
  }
}
