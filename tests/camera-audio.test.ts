import * as THREE from "../packages/engine/node_modules/three";
import { describe, expect, it } from "vitest";
import { DEFAULT_AUDIO_SETTINGS, sampleTerrainHeight, type AudioSettings } from "@h12/content";
import {
  CameraController,
  type CameraMode,
} from "../packages/engine/src/camera/CameraController";
import { SpatialAudioEngine } from "../packages/engine/src/audio/SpatialAudioEngine";

class MockAudioParam {
  public value: number;
  public calls: Array<{ method: string; value: number; time: number }> = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  public setTargetAtTime(target: number, startTime: number, _timeConstant: number): MockAudioParam {
    this.value = target;
    this.calls.push({ method: "setTargetAtTime", value: target, time: startTime });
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
  public connect(dest: MockAudioNode): MockAudioNode {
    this.connections.push(dest);
    return dest;
  }
  public disconnect(): void {
    // no-op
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
    if (this.state !== "closed") this.state = "suspended";
  }

  public async resume(): Promise<void> {
    if (this.state !== "closed") this.state = "running";
  }

  public async close(): Promise<void> {
    this.state = "closed";
  }
}

function createAudioHarness(overrides?: Partial<AudioSettings> & { speechVolume?: number }) {
  const ctx = new MockAudioContext();
  const settings = { ...DEFAULT_AUDIO_SETTINGS, ...overrides };
  const engine = new SpatialAudioEngine(settings, () => ctx as unknown as AudioContext);
  return { ctx, engine, settings };
}

describe("CameraController Anti-Clip Spring Recovery & Shuttle Passenger View (M10-T01..T04)", () => {
  it("retracts instantaneously on obstacle hit and recovers smoothly with spring ease-out (~5.5/s) when clear", () => {
    const ctrl = new CameraController(16 / 9);
    const targetPos = new THREE.Vector3(210, sampleTerrainHeight(210, 310), 310);

    // 1. Open space baseline (third_person default boom = 4.8m)
    ctrl.setOrbitAngles(0, 0.25);
    ctrl.update(1 / 60, targetPos, 0, false, 0, () => null);
    expect(ctrl.getCurrentDistance()).toBeCloseTo(4.8, 3);
    expect(ctrl.isObstacleRetracted()).toBe(false);

    // 2. Sudden wall/pillar at 2.3m -> MUST retract instantaneously on the exact frame (zero clipping!)
    const hitWallDist = 2.3;
    ctrl.update(1 / 60, targetPos, 0, false, 0, () => hitWallDist);
    const retractedDist = ctrl.getCurrentDistance();
    expect(retractedDist).toBeLessThan(hitWallDist);
    expect(retractedDist).toBeCloseTo(hitWallDist - 0.45, 2);
    expect(ctrl.isObstacleRetracted()).toBe(true);

    // Rendered camera position itself must immediately be in front of the wall on frame 1
    const pivot = new THREE.Vector3(targetPos.x, targetPos.y + 1.55, targetPos.z);
    expect(ctrl.camera.position.distanceTo(pivot)).toBeLessThan(hitWallDist);

    // 3. Clear the pillar -> smooth spring ease-out (NO instant jump back to 4.8m!)
    ctrl.update(1 / 60, targetPos, 0, false, 0, () => null);
    const afterOneFrame = ctrl.getCurrentDistance();
    expect(afterOneFrame).toBeGreaterThan(retractedDist + 0.15);
    expect(afterOneFrame).toBeLessThan(2.55);

    // Monotonic smooth recovery over 60 frames (~1 second) back toward 4.8m
    let prev = afterOneFrame;
    for (let i = 0; i < 60; i++) {
      ctrl.update(1 / 60, targetPos, 0, false, 0, () => null);
      const cur = ctrl.getCurrentDistance();
      expect(cur).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = cur;
    }
    expect(ctrl.getCurrentDistance()).toBeGreaterThan(4.75);
    expect(ctrl.isObstacleRetracted()).toBe(false);
  });

  it("frames vehicle_chase smoothly above roofs/riders and prevents clipping against tight walls & terrain", () => {
    const ctrl = new CameraController(16 / 9);
    const groundY = sampleTerrainHeight(120, 260);
    const targetPos = new THREE.Vector3(120, groundY, 260);

    ctrl.setMode("vehicle_chase");
    ctrl.setOrbitAngles(Math.PI, 0.2);

    // Open road cruise at 14 m/s
    for (let i = 0; i < 15; i++) {
      ctrl.update(1 / 60, targetPos, 0, true, 14, () => null);
    }
    const cruiseDist = ctrl.getCurrentDistance();
    expect(cruiseDist).toBeGreaterThan(8.0);
    expect(ctrl.camera.position.y).toBeGreaterThan(groundY + 1.8);

    // Mid obstacle at 3.4m respects chase safe floor (>= 2.65m) and stays clear of wall
    ctrl.update(1 / 60, targetPos, 0, true, 14, () => 3.4);
    expect(ctrl.getCurrentDistance()).toBeGreaterThanOrEqual(2.65);
    expect(ctrl.getCurrentDistance()).toBeLessThan(3.4);

    // Tight wall at 1.6m pulls strictly inside wall and applies roof/rider vertical clearance lift
    const camYBeforeTight = ctrl.camera.position.y;
    ctrl.update(1 / 60, targetPos, 0, true, 14, () => 1.6);
    expect(ctrl.getCurrentDistance()).toBeLessThan(1.6);
    expect(ctrl.camera.position.y).toBeGreaterThan(groundY + 1.8);
    expect(ctrl.camera.position.y).toBeGreaterThanOrEqual(camYBeforeTight - 0.8);

    // Even when looking upward from a low pitch, camera never clips below terrain
    ctrl.setOrbitAngles(Math.PI, -0.5);
    for (let i = 0; i < 20; i++) {
      ctrl.update(1 / 60, targetPos, 0, true, 4, () => null);
    }
    const camTerrain = sampleTerrainHeight(ctrl.camera.position.x, ctrl.camera.position.z);
    expect(ctrl.camera.position.y).toBeGreaterThanOrEqual(camTerrain + 0.64);
  });

  it("supports scenic shuttle_passenger mode with over-shoulder framing, free mouse orbit, and obstacle protection", () => {
    const ctrl = new CameraController(16 / 9);
    const mode: CameraMode = "shuttle_passenger";
    const groundY = sampleTerrainHeight(220, 300);
    const shuttlePos = new THREE.Vector3(220, groundY + 0.4, 300);

    ctrl.setMode(mode);
    expect(ctrl.getMode()).toBe("shuttle_passenger");
    expect(ctrl.camera.fov).toBe(66);

    ctrl.setOrbitAngles(0.5, 0.14);
    // Remains in shuttle_passenger even when isDriving=true and shuttle cruises at 10 m/s
    for (let i = 0; i < 30; i++) {
      ctrl.update(1 / 60, shuttlePos, 0, true, 10, () => null);
    }
    expect(ctrl.getCurrentDistance()).toBeCloseTo(2.85, 2);
    // Free mouse orbit is never overridden by chase snap-back
    expect(ctrl.getYaw()).toBeCloseTo(0.5, 5);

    const posBeforeDrag = ctrl.camera.position.clone();
    ctrl.applyLookDelta(0.75, 0.12);
    expect(ctrl.getYaw()).toBeCloseTo(-0.25, 5);
    for (let i = 0; i < 30; i++) {
      ctrl.update(1 / 60, shuttlePos, 0, true, 10, () => null);
    }
    expect(ctrl.camera.position.distanceTo(posBeforeDrag)).toBeGreaterThan(1.2);

    // Obstacle retraction works cleanly in shuttle_passenger too
    ctrl.update(1 / 60, shuttlePos, 0, true, 10, () => 1.85);
    expect(ctrl.getCurrentDistance()).toBeLessThan(1.85);
    expect(ctrl.isObstacleRetracted()).toBe(true);
  });
});

describe("SpatialAudioEngine Electric Shuttle, Bicycle Whir & Speech Volume Mixer (M39-T01..T04)", () => {
  it("synthesizes electric_shuttle inverter hum scaling with speed and plays two-tone stop arrival chime", () => {
    const { ctx, engine } = createAudioHarness();
    engine.unlock();

    const primaryOsc = ctx.oscillators[0]!;
    const subOsc = ctx.oscillators[1]!;
    const engineGain = ctx.gains[7]!;

    // Slow crawl vs cruising shuttle speed scales inverter pitch and gain smoothly
    ctx.currentTime = 1.0;
    engine.update(0.016, 0, true, true, 2.5, true, 0, 0.9, {
      vehicleClass: "electric_shuttle",
      throttleLoad: 0.25,
    });
    expect(engine.getDiagnostics().activeVehicleProfile).toBe("electric_shuttle");
    expect(primaryOsc.type).toBe("sine");
    expect(subOsc.type).toBe("sine");
    const slowFreq = primaryOsc.frequency.value;
    const slowGain = engineGain.gain.value;

    ctx.currentTime = 1.5;
    engine.update(0.016, 0, true, true, 12.0, true, 0, 0.9, {
      vehicleClass: "electric_shuttle",
      throttleLoad: 0.7,
    });
    const cruiseFreq = primaryOsc.frequency.value;
    const cruiseGain = engineGain.gain.value;
    expect(cruiseFreq).toBeGreaterThan(slowFreq + 80);
    expect(cruiseGain).toBeGreaterThan(slowGain);
    expect(subOsc.frequency.value).toBeCloseTo(cruiseFreq * 2.0, 2);

    // Gentle two-tone stop arrival chime spawns 2 sine oscillators routed to sfx bus
    const oscBeforeChime = ctx.oscillators.length;
    engine.playShuttleStopChime();
    expect(ctx.oscillators.length).toBe(oscBeforeChime + 2);
    expect(ctx.oscillators[oscBeforeChime]!.type).toBe("sine");
    expect(ctx.oscillators[oscBeforeChime + 1]!.type).toBe("sine");
    expect(ctx.oscillators[oscBeforeChime + 1]!.frequency.value).toBeGreaterThan(
      ctx.oscillators[oscBeforeChime]!.frequency.value
    );

    // Chime is silenced cleanly while muted or paused
    const oscAfterChime = ctx.oscillators.length;
    engine.setMuted(true);
    engine.playShuttleStopChime();
    expect(ctx.oscillators.length).toBe(oscAfterChime);
    engine.setMuted(false);
    engine.setPaused(true);
    engine.playShuttleStopChime();
    expect(ctx.oscillators.length).toBe(oscAfterChime);
  });

  it("synthesizes quiet bicycle freewheel/tire whir scaling with speed and completely silent at rest", () => {
    const { ctx, engine } = createAudioHarness();
    engine.unlock();

    const primaryOsc = ctx.oscillators[0]!;
    const engineGain = ctx.gains[7]!;
    const engineSubGain = ctx.gains[8]!;
    const vehicleNoiseGain = ctx.gains[9]!;
    const vehicleNoiseFilter = ctx.filters[6]!;

    // At rest: bicycle has zero engine idle sound
    ctx.currentTime = 1.0;
    engine.update(0.016, 0, true, true, 0, false, 0, 0.9, {
      vehicleClass: "bicycle",
      throttleLoad: 0,
    });
    expect(engine.getDiagnostics().activeVehicleProfile).toBe("bicycle");
    expect(engineGain.gain.value).toBe(0);
    expect(engineSubGain.gain.value).toBe(0);
    expect(vehicleNoiseGain.gain.value).toBe(0);

    // Pedaling slow (3 m/s) -> fast (9 m/s): whir pitch & tire noise scale cleanly while staying subtle
    ctx.currentTime = 1.5;
    engine.update(0.016, 0, true, true, 3.0, false, 0, 0.9, {
      vehicleClass: "bicycle",
      throttleLoad: 0.5,
    });
    const slowBikeFreq = primaryOsc.frequency.value;
    const slowNoiseFreq = vehicleNoiseFilter.frequency.value;
    const slowNoiseGain = vehicleNoiseGain.gain.value;
    expect(slowNoiseGain).toBeGreaterThan(0);

    ctx.currentTime = 2.0;
    engine.update(0.016, 0, true, true, 9.0, false, 0, 0.9, {
      vehicleClass: "bicycle",
      throttleLoad: 0.7,
    });
    expect(primaryOsc.frequency.value).toBeGreaterThan(slowBikeFreq + 80);
    expect(vehicleNoiseFilter.frequency.value).toBeGreaterThan(slowNoiseFreq + 500);
    expect(vehicleNoiseGain.gain.value).toBeGreaterThan(slowNoiseGain);
    expect(engineGain.gain.value).toBeLessThan(0.02);

    // Coasting on bicycle switches to delicate triangle freewheel pawl cadence
    ctx.currentTime = 2.5;
    engine.update(0.016, 0, true, true, 7.5, false, 0, 0.9, {
      vehicleClass: "bicycle",
      throttleLoad: 0,
    });
    expect(primaryOsc.type).toBe("triangle");
    expect(engineGain.gain.value).toBeGreaterThan(0);
  });

  it("supports independent speechVolume channel in setVolumes, setMuted, and preserves bounded emitter count", () => {
    const { ctx, engine } = createAudioHarness({ speechVolume: 0.85 });
    engine.unlock();

    expect(engine.getDiagnostics().activeEmitterCount).toBe(6);
    expect(engine.getDiagnostics().speechVolume).toBeCloseTo(0.85, 5);

    const masterGain = ctx.gains[0]!;
    const ambienceGain = ctx.gains[1]!;
    const sfxGain = ctx.gains[2]!;
    const musicGain = ctx.gains[3]!;
    const speechGain = engine.getSpeechGainNode() as unknown as MockGainNode;
    expect(speechGain).toBeDefined();
    expect(speechGain.gain.value).toBeCloseTo(0.85, 5);

    // 3-arg backwards-compatible setVolumes(music, sfx, ambience) preserves speechVolume untouched
    engine.setVolumes(0.3, 0.7, 0.5);
    expect(musicGain.gain.value).toBeCloseTo(0.3, 5);
    expect(sfxGain.gain.value).toBeCloseTo(0.7, 5);
    expect(ambienceGain.gain.value).toBeCloseTo(0.5, 5);
    expect(speechGain.gain.value).toBeCloseTo(0.85, 5);

    // 4-arg setVolumes(music, sfx, ambience, speech) adjusts speech independently
    engine.setVolumes(0.3, 0.7, 0.5, 0.4);
    expect(speechGain.gain.value).toBeCloseTo(0.4, 5);
    expect(engine.getDiagnostics().speechVolume).toBeCloseTo(0.4, 5);

    // Object form setVolumes({ speech }) updates only speech channel and clamps cleanly to [0..1]
    engine.setVolumes({ speech: 1.4 });
    expect(speechGain.gain.value).toBeCloseTo(1.0, 5);
    expect(musicGain.gain.value).toBeCloseTo(0.3, 5);
    expect(sfxGain.gain.value).toBeCloseTo(0.7, 5);
    expect(ambienceGain.gain.value).toBeCloseTo(0.5, 5);

    engine.setVolumes({ speechVolume: 0.25 });
    expect(engine.getVolumes()).toEqual({
      master: DEFAULT_AUDIO_SETTINGS.masterVolume,
      music: 0.3,
      sfx: 0.7,
      ambience: 0.5,
      speech: 0.25,
    });
    expect(speechGain.gain.value).toBeCloseTo(0.25, 5);

    // setMuted silences master cleanly and restores master on unmute while preserving mixer channels
    engine.setMuted(true);
    expect(masterGain.gain.value).toBe(0);
    expect(engine.getDiagnostics().muted).toBe(true);
    engine.setMuted(false);
    expect(masterGain.gain.value).toBeCloseTo(DEFAULT_AUDIO_SETTINGS.masterVolume, 5);
    expect(speechGain.gain.value).toBeCloseTo(0.25, 5);
  });
});
