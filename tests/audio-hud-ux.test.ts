import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: () => null,
}));
import {
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_KEY_BINDINGS,
  GRAPHICS_PRESETS,
  type AudioSettings,
  type GraphicsPresetId,
} from "@h12/content";
import {
  SpatialAudioEngine,
  type AudioCueKind,
  type FootstepSurface,
} from "../packages/engine/src/audio/SpatialAudioEngine";
import {
  findDuplicateKeyBindingActions,
  GameHud,
  GRAPHICS_PRESET_TRADEOFFS,
  PauseDrawer,
  resolveKeyBindingChange,
} from "../packages/ui/src/index";
import {
  classifyLaunchError,
  computeReadinessChecklist,
} from "../apps/web/src/components/PlayExperience";

interface ParamCall {
  method: "setTargetAtTime" | "setValueAtTime" | "linearRampToValueAtTime" | "exponentialRampToValueAtTime";
  value: number;
  time: number;
  timeConstant?: number;
}

class MockAudioParam {
  public value: number;
  public calls: ParamCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  public setTargetAtTime(target: number, startTime: number, timeConstant: number): MockAudioParam {
    this.value = target;
    this.calls.push({ method: "setTargetAtTime", value: target, time: startTime, timeConstant });
    return this;
  }

  public setValueAtTime(value: number, startTime: number): MockAudioParam {
    this.value = value;
    this.calls.push({ method: "setValueAtTime", value, time: startTime });
    return this;
  }

  public linearRampToValueAtTime(value: number, endTime: number): MockAudioParam {
    this.value = value;
    this.calls.push({ method: "linearRampToValueAtTime", value, time: endTime });
    return this;
  }

  public exponentialRampToValueAtTime(value: number, endTime: number): MockAudioParam {
    this.value = value;
    this.calls.push({ method: "exponentialRampToValueAtTime", value, time: endTime });
    return this;
  }
}

class MockAudioNode {
  public connections: MockAudioNode[] = [];
  public disconnected = false;

  public connect(dest: MockAudioNode): MockAudioNode {
    this.connections.push(dest);
    return dest;
  }

  public disconnect(): void {
    this.disconnected = true;
  }
}

class MockGainNode extends MockAudioNode {
  public gain = new MockAudioParam(1);
}

class MockBiquadFilterNode extends MockAudioNode {
  public type: BiquadFilterType = "lowpass";
  public frequency = new MockAudioParam(350);
  public Q = new MockAudioParam(1);
}

class MockOscillatorNode extends MockAudioNode {
  public type: OscillatorType = "sine";
  public frequency = new MockAudioParam(440);
  public started = false;
  public stopped = false;

  public start(_when?: number): void {
    this.started = true;
  }

  public stop(_when?: number): void {
    this.stopped = true;
  }
}

class MockBufferSourceNode extends MockAudioNode {
  public buffer: AudioBuffer | null = null;
  public loop = false;
  public started = false;
  public stopped = false;

  public start(_when?: number): void {
    this.started = true;
  }

  public stop(_when?: number): void {
    this.stopped = true;
  }
}

class MockAudioBuffer {
  public readonly sampleRate: number;
  public readonly length: number;
  public readonly numberOfChannels: number;
  private readonly channels: Float32Array[];

  constructor(channels: number, length: number, sampleRate: number) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: channels }, () => new Float32Array(length));
  }

  public getChannelData(channel: number): Float32Array {
    return this.channels[channel] ?? new Float32Array(this.length);
  }
}

class MockAudioContext {
  public state: AudioContextState = "running";
  public currentTime = 0;
  public sampleRate = 48000;
  public destination = new MockAudioNode();

  public gains: MockGainNode[] = [];
  public filters: MockBiquadFilterNode[] = [];
  public oscillators: MockOscillatorNode[] = [];
  public bufferSources: MockBufferSourceNode[] = [];
  public suspendCalls = 0;
  public resumeCalls = 0;
  public closeCalls = 0;

  public createGain(): MockGainNode {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  public createBiquadFilter(): MockBiquadFilterNode {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  public createOscillator(): MockOscillatorNode {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  public createBufferSource(): MockBufferSourceNode {
    const node = new MockBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  public createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
    return new MockAudioBuffer(channels, length, sampleRate) as unknown as AudioBuffer;
  }

  public async suspend(): Promise<void> {
    this.suspendCalls += 1;
    if (this.state !== "closed") {
      this.state = "suspended";
    }
  }

  public async resume(): Promise<void> {
    this.resumeCalls += 1;
    if (this.state !== "closed") {
      this.state = "running";
    }
  }

  public async close(): Promise<void> {
    this.closeCalls += 1;
    this.state = "closed";
  }
}

function createAudioHarness(overrides?: Partial<AudioSettings>) {
  const ctx = new MockAudioContext();
  const settings: AudioSettings = { ...DEFAULT_AUDIO_SETTINGS, ...overrides };
  const engine = new SpatialAudioEngine(settings, () => ctx as unknown as AudioContext);
  return { ctx, engine, settings };
}

describe("SpatialAudioEngine (UX-06..UX-08, A57, A58)", () => {
  it("is strictly idempotent across repeated unlock() calls with bounded constant emitters (A58)", () => {
    const { ctx, engine } = createAudioHarness();

    expect(engine.getDiagnostics()).toMatchObject({
      unlocked: false,
      state: "uninitialized",
      paused: false,
      muted: false,
      activeEmitterCount: 0,
      activeVehicleProfile: "on_foot",
      lastSurface: "asphalt",
    });

    engine.unlock();
    const initialEmitterCount = engine.getDiagnostics().activeEmitterCount;
    const initialOscCount = ctx.oscillators.length;
    const initialBufCount = ctx.bufferSources.length;

    expect(initialEmitterCount).toBe(6);
    expect(initialOscCount).toBe(2);
    expect(initialBufCount).toBe(4);
    expect(engine.getDiagnostics().unlocked).toBe(true);

    // Repeated unlocks (e.g., focus changes or repeated user clicks) never spawn duplicate nodes
    for (let i = 0; i < 6; i++) {
      engine.unlock();
    }

    expect(engine.getDiagnostics().activeEmitterCount).toBe(initialEmitterCount);
    expect(ctx.oscillators.length).toBe(initialOscCount);
    expect(ctx.bufferSources.length).toBe(initialBufCount);
  });

  it("silences output on setPaused(true) and mute, then resumes cleanly without duplicates (UX-08, A57)", () => {
    const { ctx, engine, settings } = createAudioHarness({ masterVolume: 0.8, muted: false });
    engine.unlock();

    // Master gain is index 0
    const masterGain = ctx.gains[0];
    expect(masterGain).toBeDefined();
    expect(masterGain?.gain.value).toBeCloseTo(0.8, 5);

    const oscBeforePause = ctx.oscillators.length;
    const bufBeforePause = ctx.bufferSources.length;

    // Pause silences master output, suspends context, and blocks update/cues
    engine.setPaused(true);
    expect(masterGain?.gain.value).toBe(0);
    expect(ctx.suspendCalls).toBe(1);
    expect(engine.getDiagnostics().paused).toBe(true);
    expect(engine.getDiagnostics().state).toBe("suspended");

    // Updates and cues while paused must not allocate footsteps or cue oscillators
    engine.update(0.6, 8.0, true, false, 0, false, 0.5, 0.9, { surface: "gravel" });
    engine.playCue("interact");
    expect(ctx.oscillators.length).toBe(oscBeforePause);
    expect(ctx.bufferSources.length).toBe(bufBeforePause);

    // Unpause resumes cleanly and restores master gain without creating duplicate continuous nodes
    engine.setPaused(false);
    expect(ctx.resumeCalls).toBe(1);
    expect(engine.getDiagnostics().paused).toBe(false);
    expect(engine.getDiagnostics().state).toBe("running");
    expect(masterGain?.gain.value).toBeCloseTo(0.8, 5);
    expect(engine.getDiagnostics().activeEmitterCount).toBe(6);
    expect(ctx.oscillators.length).toBe(oscBeforePause);
    expect(ctx.bufferSources.length).toBe(bufBeforePause);

    // Mute silences master output even while unpaused
    engine.applySettings({ ...settings, muted: true });
    expect(masterGain?.gain.value).toBe(0);
    expect(engine.getDiagnostics().muted).toBe(true);

    // Changing volume while paused keeps master gain at 0 until unpaused
    engine.setPaused(true);
    engine.applySettings({ ...settings, muted: false, masterVolume: 0.65 });
    expect(masterGain?.gain.value).toBe(0);
    engine.setPaused(false);
    expect(masterGain?.gain.value).toBeCloseTo(0.65, 5);
    expect(engine.getDiagnostics().muted).toBe(false);
  });

  it("supports backwards-compatible 1-arg constructor using global AudioContext", () => {
    const g = globalThis as unknown as { AudioContext?: unknown };
    const prev = g.AudioContext;
    const instances: MockAudioContext[] = [];
    class GlobalMockCtx extends MockAudioContext {
      constructor() {
        super();
        instances.push(this);
      }
    }
    g.AudioContext = GlobalMockCtx;
    try {
      const engine = new SpatialAudioEngine(DEFAULT_AUDIO_SETTINGS);
      engine.unlock();
      engine.unlock();
      expect(instances.length).toBe(1);
      expect(engine.getDiagnostics().unlocked).toBe(true);
      expect(engine.getDiagnostics().activeEmitterCount).toBe(6);
      engine.dispose();
    } finally {
      if (prev === undefined) {
        delete g.AudioContext;
      } else {
        g.AudioContext = prev;
      }
    }
  });

  it("modulates motorcycle, electric shuttle, and sedan profiles distinctly across idle, load, and coast (UX-06)", () => {
    const { ctx, engine } = createAudioHarness();
    engine.unlock();

    // Persistent oscillators: [0] = primary engine, [1] = secondary sub/harmonic
    // Persistent engine gains: [0] master, [1] ambience, [2] sfx, [3] music, [4] wind, [5] rain, [6] crowd, [7] engineGain, [8] engineSubGain, [9] vehicleNoiseGain
    const primaryOsc = ctx.oscillators[0]!;
    const subOsc = ctx.oscillators[1]!;
    const engineFilter = ctx.filters[4]!;
    const engineGain = ctx.gains[7]!;
    const engineSubGain = ctx.gains[8]!;
    const vehicleNoiseGain = ctx.gains[9]!;

    // 1. Motorcycle: idle -> throttle load -> coast/decel
    ctx.currentTime = 1.0;
    engine.update(0.016, 0, true, true, 0.2, false, 0, 0.9, {
      vehicleClass: "motorcycle",
      throttleLoad: 0,
    });
    expect(engine.getDiagnostics().activeVehicleProfile).toBe("motorcycle");
    expect(primaryOsc.type).toBe("sawtooth");
    expect(subOsc.type).toBe("triangle");
    const motoIdleFreq = primaryOsc.frequency.value;
    const motoIdleFilter = engineFilter.frequency.value;
    const motoIdleGain = engineGain.gain.value;
    expect(subOsc.frequency.value).toBeCloseTo(motoIdleFreq * 0.5, 3);

    ctx.currentTime = 1.5;
    engine.update(0.016, 0, true, true, 16, false, 0, 0.9, {
      vehicleClass: "motorcycle",
      throttleLoad: 0.95,
    });
    const motoLoadFreq = primaryOsc.frequency.value;
    const motoLoadFilter = engineFilter.frequency.value;
    const motoLoadGain = engineGain.gain.value;
    expect(motoLoadFreq).toBeGreaterThan(motoIdleFreq + 50);
    expect(motoLoadFilter).toBeGreaterThan(motoIdleFilter + 300);
    expect(motoLoadGain).toBeGreaterThan(motoIdleGain);

    ctx.currentTime = 2.0;
    engine.update(0.016, 0, true, true, 16, false, 0, 0.9, {
      vehicleClass: "motorcycle",
      throttleLoad: 0,
    });
    const motoCoastFreq = primaryOsc.frequency.value;
    const motoCoastFilter = engineFilter.frequency.value;
    const motoCoastGain = engineGain.gain.value;
    expect(motoCoastFreq).toBeLessThan(motoLoadFreq);
    expect(motoCoastFilter).toBeLessThan(motoLoadFilter);
    expect(motoCoastGain).toBeLessThan(motoLoadGain);
    expect(vehicleNoiseGain.gain.value).toBeGreaterThan(0.015);

    // 2. Electric shuttle: clean sine inverter whine + 2x harmonic
    ctx.currentTime = 2.5;
    engine.update(0.016, 0, true, true, 14, true, 0, 0.9, {
      vehicleClass: "shuttle",
      throttleLoad: 0.7,
    });
    expect(engine.getDiagnostics().activeVehicleProfile).toBe("electric_shuttle");
    expect(primaryOsc.type).toBe("sine");
    expect(subOsc.type).toBe("sine");
    const shuttleFreq = primaryOsc.frequency.value;
    expect(shuttleFreq).toBeGreaterThan(motoLoadFreq);
    expect(subOsc.frequency.value).toBeCloseTo(shuttleFreq * 2.0, 2);

    // 3. Sedan: warm triangle 4-cyl road hum + broadband tire roll
    ctx.currentTime = 3.0;
    engine.update(0.016, 0, true, true, 14, false, 0, 0.9, {
      vehicleClass: "sedan",
      throttleLoad: 0.65,
    });
    expect(engine.getDiagnostics().activeVehicleProfile).toBe("sedan");
    expect(primaryOsc.type).toBe("triangle");
    expect(subOsc.type).toBe("sawtooth");
    expect(primaryOsc.frequency.value).toBeLessThan(shuttleFreq);
    expect(engineSubGain.gain.value).toBeGreaterThan(0);
    expect(vehicleNoiseGain.gain.value).toBeGreaterThan(0.01);

    // Returning on foot fades engine layers to zero
    ctx.currentTime = 3.5;
    engine.update(0.016, 2.0, true, false, 0, false, 0, 0.9);
    expect(engine.getDiagnostics().activeVehicleProfile).toBe("on_foot");
    expect(engineGain.gain.value).toBe(0);
    expect(engineSubGain.gain.value).toBe(0);
    expect(vehicleNoiseGain.gain.value).toBe(0);
  });

  it("varies surface footsteps, modulates crowd/rain ambience smoothly, plays all cues, and guards dispose()", () => {
    const { ctx, engine } = createAudioHarness();
    engine.unlock();

    const rainGain = ctx.gains[5]!;
    const crowdGain = ctx.gains[6]!;

    // Trigger one footstep per surface and verify distinct filter cutoffs
    const surfaces: FootstepSurface[] = ["asphalt", "pavers", "grass", "gravel"];
    const observedCutoffs: Record<string, number> = {};

    for (const surface of surfaces) {
      const filtersBefore = ctx.filters.length;
      // Step 3x 0.2s = 0.6s to exceed walk cadence (0.48s)
      for (let step = 0; step < 3; step++) {
        ctx.currentTime += 0.2;
        engine.update(0.2, 3.2, true, false, 0, false, 0.1, 0.85, {
          surface,
          nearbyCrowdCount: 8,
          districtId: "concordia_plaza",
        });
      }
      expect(engine.getDiagnostics().lastSurface).toBe(surface);
      expect(ctx.filters.length).toBeGreaterThan(filtersBefore);
      const stepFilter = ctx.filters[ctx.filters.length - 1]!;
      observedCutoffs[surface] = stepFilter.frequency.value;
    }

    // Distinct cutoffs across surfaces (grass softest, gravel crunchiest)
    expect(observedCutoffs.grass).toBeLessThan(observedCutoffs.asphalt!);
    expect(observedCutoffs.asphalt).toBeLessThan(observedCutoffs.pavers!);
    expect(observedCutoffs.pavers).toBeLessThan(observedCutoffs.gravel!);

    // Crowd bed responds smoothly to nearbyCrowdCount and rainIntensity crossfade
    ctx.currentTime += 0.5;
    engine.update(0.05, 0, true, false, 0, false, 0.0, 0.9, {
      nearbyCrowdCount: 0,
      districtId: "scholar_avenue",
    });
    expect(crowdGain.gain.value).toBe(0);
    expect(rainGain.gain.value).toBe(0);

    ctx.currentTime += 0.5;
    engine.update(0.05, 0, true, false, 0, false, 0.85, 0.4, {
      nearbyCrowdCount: 12,
      districtId: "cafeteria_c2",
    });
    expect(crowdGain.gain.value).toBeGreaterThan(0.02);
    expect(rainGain.gain.value).toBeGreaterThan(0.08);

    // Every cue kind executes cleanly
    const cues: AudioCueKind[] = [
      "interact",
      "mission_complete",
      "shutter",
      "choice",
      "purchase",
      "warning",
    ];
    for (const cue of cues) {
      const oscCount = ctx.oscillators.length;
      engine.playCue(cue);
      expect(ctx.oscillators.length).toBeGreaterThan(oscCount);
    }

    // Dispose stops persistent nodes, closes AudioContext, and blocks post-dispose mutations
    const oscBeforeDispose = ctx.oscillators.length;
    engine.dispose();
    expect(ctx.closeCalls).toBe(1);
    expect(engine.getDiagnostics()).toMatchObject({
      unlocked: false,
      state: "closed",
      paused: false,
      activeEmitterCount: 0,
      activeVehicleProfile: "on_foot",
    });

    // Post-dispose calls must remain safe no-ops
    engine.unlock();
    engine.setPaused(true);
    engine.applySettings({ ...DEFAULT_AUDIO_SETTINGS, muted: true });
    engine.update(0.2, 5, true, true, 20, false, 1, 1, { vehicleClass: "motorcycle" });
    engine.playCue("purchase");

    expect(engine.getDiagnostics().unlocked).toBe(false);
    expect(engine.getDiagnostics().activeEmitterCount).toBe(0);
    expect(engine.getDiagnostics().state).toBe("closed");
    expect(ctx.oscillators.length).toBe(oscBeforeDispose);
  });
});

describe("HUD & PauseDrawer UX Contracts (UX-02, UX-04, UX-05, UX-12, MI-10)", () => {
  it("exports GameHud and PauseDrawer cleanly", () => {
    expect(typeof GameHud).toBe("function");
    expect(typeof PauseDrawer).toBe("function");
  });

  it("detects and resolves keyboard rebind conflicts cleanly by swapping bindings (UX-04)", () => {
    const initial = { ...DEFAULT_KEY_BINDINGS };
    // Binding interact (KeyE) to KeyW (currently forward) must swap cleanly
    const resolved = resolveKeyBindingChange(initial, "interact", "KeyW");
    expect(resolved.conflictAction).toBe("forward");
    expect(resolved.swappedToCode).toBe("KeyE");
    expect(resolved.nextBindings.interact).toBe("KeyW");
    expect(resolved.nextBindings.forward).toBe("KeyE");
    expect(findDuplicateKeyBindingActions(resolved.nextBindings).size).toBe(0);

    // Binding to an unused key causes no conflict
    const clean = resolveKeyBindingChange(initial, "photo", "KeyG");
    expect(clean.conflictAction).toBeNull();
    expect(clean.nextBindings.photo).toBe("KeyG");
    expect(findDuplicateKeyBindingActions(clean.nextBindings).size).toBe(0);

    // Pre-existing duplicate detection flags colliding actions
    const collided = { ...DEFAULT_KEY_BINDINGS, map: "KeyW" };
    const dupes = findDuplicateKeyBindingActions(collided);
    expect(dupes.has("forward")).toBe(true);
    expect(dupes.has("map")).toBe(true);
  });

  it("describes every graphics preset factually with zero invented FPS estimates (UX-12)", () => {
    const presetIds = Object.keys(GRAPHICS_PRESETS) as Array<Exclude<GraphicsPresetId, "custom">>;
    for (const id of presetIds) {
      const info = GRAPHICS_PRESET_TRADEOFFS[id];
      expect(info).toBeDefined();
      expect(info.summary.length).toBeGreaterThan(20);
      expect(info.summary).not.toMatch(/\bfps\b/i);
      expect(info.summary).not.toMatch(/frames?\s*per\s*second/i);
    }
  });

  it("contains zero em dashes and satisfies UI accessibility and copy contracts", () => {
    const rootDir = path.resolve(import.meta.dirname, "..");
    const gameHudPath = path.join(rootDir, "packages/ui/src/GameHud.tsx");
    const pauseDrawerPath = path.join(rootDir, "packages/ui/src/PauseDrawer.tsx");
    const playExperiencePath = path.join(rootDir, "apps/web/src/components/PlayExperience.tsx");

    const gameHudSrc = fs.readFileSync(gameHudPath, "utf8");
    const pauseDrawerSrc = fs.readFileSync(pauseDrawerPath, "utf8");
    const playExperienceSrc = fs.readFileSync(playExperiencePath, "utf8");

    // Strict anti-slop rule: zero em dashes (U+2014) anywhere in UI components or launch console
    expect(gameHudSrc).not.toContain("\u2014");
    expect(pauseDrawerSrc).not.toContain("\u2014");
    expect(playExperienceSrc).not.toContain("\u2014");

    // GameHud UX-04 / UX-05 / MI-10 / WO-04 / BOOT-09 / POP-09 markers
    expect(gameHudSrc).toContain("Draft Urdu - pending language review");
    expect(gameHudSrc).toContain("[GOAL]");
    expect(gameHudSrc).toContain("[ARENA]");
    expect(gameHudSrc).toContain("[SAFE]");
    expect(gameHudSrc).toContain("activeDialogueChoices");
    expect(gameHudSrc).toContain("activeFoodMenu");
    expect(gameHudSrc).toContain("subtitleBanner");
    expect(gameHudSrc).toContain("populationStatus");
    expect(gameHudSrc).toContain("onRetryAssets");
    expect(gameHudSrc).toContain("Retry Assets");
    expect(gameHudSrc).toContain("buildIdentity");

    // PauseDrawer UX-04 / UX-05 / UX-12 / BOOT-09 / UXR-08 markers
    expect(pauseDrawerSrc).toContain("Reset to Safe Medium Defaults");
    expect(pauseDrawerSrc).toContain("SFX Volume");
    expect(pauseDrawerSrc).toContain("Music Volume");
    expect(pauseDrawerSrc).toContain("High Contrast HUD");
    expect(pauseDrawerSrc).toContain("Reduced Motion");
    expect(pauseDrawerSrc).toContain("UI Scale");
    expect(pauseDrawerSrc).toContain("castRelationships");
    expect(pauseDrawerSrc).toContain("saveBusy");
    expect(pauseDrawerSrc).toContain("onExportDiagnostics");
    expect(pauseDrawerSrc).toContain("Export Diagnostics JSON");
    expect(pauseDrawerSrc).not.toMatch(/\b\d+\s*fps\b/i);
  });

  it("enforces PlayExperience startup launch coordinator, error/retry recovery, build identity, and food-menu pointer guard (BOOT-01..BOOT-09, PLAY-04, PLAY-08)", () => {
    const rootDir = path.resolve(import.meta.dirname, "..");
    const playExperiencePath = path.join(rootDir, "apps/web/src/components/PlayExperience.tsx");
    const src = fs.readFileSync(playExperiencePath, "utf8");

    // PLAY-04: canvas pointer-lock click guard includes !hud.activeFoodMenu
    expect(src).toMatch(
      /!hud\.mapOpen\s*&&\s*!hud\.activeDialogue\s*&&\s*!hud\.activeFoodMenu/
    );

    // BOOT-06 & PLAY-08: single-flight launch guard + generation tracking + late-resolve disposal
    expect(src).toContain("inFlightLaunchRef");
    expect(src).toContain("launchGenerationRef");
    expect(src).toMatch(/if\s*\(\s*inFlightLaunchRef\.current\s*\|\|\s*stage\s*===\s*"loading"\s*\)/);
    expect(src).toContain("disposeEngineSafely");

    // BOOT-02 / BOOT-03: multi-phase readiness checklist
    expect(src).toContain("Renderer & GPU");
    expect(src).toContain("Rapier Physics");
    expect(src).toContain("Campus World");
    expect(src).toContain("Player Rig & Focal Cast");
    expect(src).toContain("Camera & HUD");

    // BOOT-05: readiness timeout guard
    expect(src).toContain("LAUNCH_READINESS_TIMEOUT_MS");
    expect(src).toContain("setTimeout");
    expect(src).toContain("clearTimeout");

    // BOOT-04 / BOOT-05 / BOOT-09: explicit error categories and recovery controls
    for (const category of [
      "network",
      "html_fallback",
      "decode",
      "invalid_rig",
      "unsupported_renderer",
      "invalid_save",
      "timeout",
      "unknown",
    ]) {
      expect(src).toContain(`"${category}"`);
    }
    expect(src).toContain("Retry Launch");
    expect(src).toContain("Start Fresh Exploration");
    expect(src).toContain("Return to Launch Menu");

    // BOOT-05 / BOOT-09: Continue Saved Session must NOT silently swallow loadGame failure
    expect(src).toContain('loaded = await engine.loadGame("autosave")');
    expect(src).toMatch(/if\s*\(\s*!loaded\s*\)\s*\{[\s\S]*?"invalid_save"/);
    expect(src).not.toContain("Continue cleanly from fresh spawn if autosave cannot be read");

    // BOOT-01: build identity exposure and pre-launch runtime metadata + preset population count
    expect(src).toContain("__H12_BUILD_IDENTITY__");
    expect(src).toContain("SAVE_SCHEMA_VERSION");
    expect(src).toContain("NEXT_PUBLIC_H12_BUILD_SHA");
    expect(src).toContain("world.worldVersion");
    expect(src).toContain("GRAPHICS_PRESETS[preset].pedestrianCount");
    expect(src).toContain('useState<Exclude<GraphicsPresetId, "custom">>("high")');
  });

  it("classifies startup error categories accurately and computes truthful readiness checklist states (BOOT-02..BOOT-05, BOOT-09)", () => {
    // Explicit kind / category overrides take precedence
    expect(
      classifyLaunchError(Object.assign(new Error("generic"), { kind: "html_fallback" })).category
    ).toBe("html_fallback");
    expect(
      classifyLaunchError(Object.assign(new Error("generic"), { category: "invalid_rig" })).category
    ).toBe("invalid_rig");

    // Message pattern classification across all supported startup error classes
    expect(classifyLaunchError(new Error("Failed to fetch /assets/campus.glb (404)")).category).toBe(
      "network"
    );
    expect(
      classifyLaunchError(new Error("Unexpected token '<', \"<!DOCTYPE html>...\" is not valid JSON"))
        .category
    ).toBe("html_fallback");
    expect(classifyLaunchError(new Error("Failed to decode GLB binary buffer")).category).toBe(
      "decode"
    );
    expect(classifyLaunchError(new Error("SkinnedMesh missing skeleton bone hierarchy")).category).toBe(
      "invalid_rig"
    );
    expect(classifyLaunchError(new Error("WebGL 2 graphics context unavailable")).category).toBe(
      "unsupported_renderer"
    );
    const saveErr = classifyLaunchError(new Error("Autosave checksum could not be verified"), {
      continueSaved: true,
    });
    expect(saveErr.category).toBe("invalid_save");
    expect(saveErr.fromContinueSaved).toBe(true);
    expect(classifyLaunchError(new Error("Startup readiness timed out after 25 seconds")).category).toBe(
      "timeout"
    );
    expect(classifyLaunchError(new Error("Unexpected internal failure")).category).toBe("unknown");

    // Multi-phase readiness checklist progression
    const earlySteps = computeReadinessChecklist(0.12, "Detecting GPU backend (WebGPU / WebGL 2)");
    expect(earlySteps).toHaveLength(5);
    expect(earlySteps[0]?.status).toBe("active");
    expect(earlySteps[4]?.status).toBe("pending");

    const midSteps = computeReadinessChecklist(
      0.72,
      "Constructing H-12 campus district, foliage, and South Ring Arena"
    );
    expect(midSteps[0]?.status).toBe("done");
    expect(midSteps[1]?.status).toBe("done");
    expect(midSteps[2]?.status).toBe("active");

    const doneSteps = computeReadinessChecklist(1.0, "Ready");
    expect(doneSteps.every((s) => s.status === "done")).toBe(true);
  });
});
