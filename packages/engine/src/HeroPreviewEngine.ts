import * as THREE from "three";
import { getH12World, GRAPHICS_PRESETS } from "@h12/content";
import { EnvironmentSimulation } from "@h12/gameplay";
import { createProceduralPbrBundle, type PbrMaterialBundle } from "./materials/ProceduralPBR";
import { createUnifiedRenderer, type UnifiedRenderer } from "./renderer/RendererFactory";
import { AtmosphereSystem } from "./sky/AtmosphereSystem";
import { buildH12World, type BuiltWorld } from "./world/WorldBuilder";

/**
 * Lightweight live real-time 3D preview renderer for the PROJECT H-12 landing page hero.
 * Renders the actual H-12 campus world at golden hour with gentle camera drift and a pause control.
 */
export class HeroPreviewEngine {
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private renderer!: UnifiedRenderer;
  private pbr!: PbrMaterialBundle;
  private atmosphere!: AtmosphereSystem;
  private world!: BuiltWorld;
  private readonly env = new EnvironmentSimulation(17.15, "golden_hour", 0);
  private rafId: number | null = null;
  private paused = false;
  private disposed = false;
  private angle = 0;
  private lastTs = 0;

  public async mount(canvas: HTMLCanvasElement, reducedMotion = false): Promise<string> {
    const worldData = getH12World();
    const width = Math.max(320, canvas.clientWidth || 1280);
    const height = Math.max(240, canvas.clientHeight || 640);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 2200);
    const settings = { ...GRAPHICS_PRESETS.medium, shadowMapSize: 1024 as const };
    this.renderer = await createUnifiedRenderer(canvas, settings, width, height);
    this.pbr = createProceduralPbrBundle(this.renderer.capabilities.maxAnisotropy);
    this.atmosphere = new AtmosphereSystem(this.scene, settings);
    this.world = buildH12World(this.scene, worldData, this.pbr);
    this.world.setVegetationDensity(0.8);

    this.paused = reducedMotion;
    this.updateCamera(0);
    this.renderer.render(this.scene, this.camera);

    if (!reducedMotion) {
      this.lastTs = performance.now();
      this.loop(this.lastTs);
    }
    return this.renderer.backend;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused && this.rafId === null && !this.disposed) {
      this.lastTs = performance.now();
      this.loop(this.lastTs);
    } else if (paused && this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public resize(width: number, height: number): void {
    if (this.disposed || !this.renderer) return;
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(240, Math.floor(height));
    this.renderer.setSize(w, h, Math.min(window.devicePixelRatio || 1, 1.5));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.paused) {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private updateCamera(dt: number): void {
    this.angle += dt * 0.045;
    // Sweep smoothly above Scholar Avenue overlooking Knowledge Commons, Civic Hall, and the northern Margalla Hills
    const cx = 195 + Math.sin(this.angle) * 65;
    const cz = 355 + Math.cos(this.angle * 0.7) * 38;
    const cy = 44 + Math.sin(this.angle * 0.5) * 6;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(140, 12, 110);

    const atm = this.env.getState();
    this.atmosphere.update(dt, atm, this.camera.position);
    this.pbr.updateWater(dt);
    this.world.update(dt, this.camera.position, 900, false, null);
  }

  private loop = (now: number): void => {
    if (this.disposed || this.paused) return;
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.world?.dispose();
    this.atmosphere?.dispose();
    this.pbr?.dispose();
    this.renderer?.dispose();
  }
}
