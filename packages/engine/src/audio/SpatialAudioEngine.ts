import type { AudioSettings } from "@h12/content";

export type VehicleAudioClass = "motorcycle" | "sedan" | "hatchback" | "shuttle" | "suv";
export type FootstepSurface = "asphalt" | "pavers" | "grass" | "gravel";
export type AudioCueKind =
  | "interact"
  | "mission_complete"
  | "shutter"
  | "choice"
  | "purchase"
  | "warning";

export interface SpatialAudioUpdateOptions {
  vehicleClass?: VehicleAudioClass;
  throttleLoad?: number;
  surface?: FootstepSurface;
  nearbyCrowdCount?: number;
  districtId?: string;
}

export interface SpatialAudioDiagnostics {
  unlocked: boolean;
  state: string;
  paused: boolean;
  muted: boolean;
  activeEmitterCount: number;
  activeVehicleProfile: string;
  lastSurface: string;
}

interface SurfaceFootstepProfile {
  filterType: BiquadFilterType;
  filterFreqHz: number;
  filterQ: number;
  walkStartHz: number;
  sprintStartHz: number;
  endHz: number;
  durationSec: number;
  bodyGain: number;
  noiseGain: number;
}

const SURFACE_FOOTSTEP_PROFILES: Record<FootstepSurface, SurfaceFootstepProfile> = {
  asphalt: {
    filterType: "bandpass",
    filterFreqHz: 1400,
    filterQ: 1.2,
    walkStartHz: 148,
    sprintStartHz: 184,
    endHz: 54,
    durationSec: 0.068,
    bodyGain: 0.052,
    noiseGain: 0.024,
  },
  pavers: {
    filterType: "bandpass",
    filterFreqHz: 1960,
    filterQ: 2.3,
    walkStartHz: 205,
    sprintStartHz: 248,
    endHz: 76,
    durationSec: 0.058,
    bodyGain: 0.058,
    noiseGain: 0.032,
  },
  grass: {
    filterType: "lowpass",
    filterFreqHz: 520,
    filterQ: 0.7,
    walkStartHz: 94,
    sprintStartHz: 112,
    endHz: 42,
    durationSec: 0.11,
    bodyGain: 0.032,
    noiseGain: 0.034,
  },
  gravel: {
    filterType: "highpass",
    filterFreqHz: 2750,
    filterQ: 1.0,
    walkStartHz: 128,
    sprintStartHz: 156,
    endHz: 48,
    durationSec: 0.105,
    bodyGain: 0.04,
    noiseGain: 0.054,
  },
};

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function resolveAudioContextCtor(): (new () => AudioContext) | null {
  if (typeof window !== "undefined") {
    const win = window as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
    if (win.AudioContext) return win.AudioContext;
    if (win.webkitAudioContext) return win.webkitAudioContext;
  }
  if (typeof globalThis !== "undefined") {
    const g = globalThis as unknown as {
      AudioContext?: new () => AudioContext;
      webkitAudioContext?: new () => AudioContext;
    };
    if (g.AudioContext) return g.AudioContext;
    if (g.webkitAudioContext) return g.webkitAudioContext;
  }
  return null;
}

/**
 * Layered procedural Web Audio soundscape for PROJECT H-12.
 * Autoplay-safe, pause/mute-safe, and strictly bounded against duplicate emitters.
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private readonly audioContextFactory?: () => AudioContext;

  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private noiseBuf: AudioBuffer | null = null;
  private persistentSources: AudioScheduledSourceNode[] = [];

  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private crowdBandFilter: BiquadFilterNode | null = null;
  private crowdGain: GainNode | null = null;

  private enginePrimaryOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineSubFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private engineSubGain: GainNode | null = null;
  private vehicleNoiseFilter: BiquadFilterNode | null = null;
  private vehicleNoiseGain: GainNode | null = null;

  private settings: AudioSettings;
  private initialized = false;
  private disposed = false;
  private paused = false;

  private activeVehicleProfile = "on_foot";
  private lastSurface: FootstepSurface = "asphalt";
  private lastVehicleSpeedMs = 0;
  private phaseSec = 0;
  private stepTimer = 0;
  private birdTimer = 3.5;

  constructor(settings: AudioSettings, audioContextFactory?: () => AudioContext) {
    this.settings = { ...settings };
    this.audioContextFactory = audioContextFactory;
  }

  public unlock(): void {
    if (this.disposed) return;

    if (this.initialized && this.ctx) {
      if (!this.paused && this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        void this.ctx.resume();
      }
      return;
    }

    const createCtx = (): AudioContext | null => {
      if (this.audioContextFactory) return this.audioContextFactory();
      const AudioCtx = resolveAudioContextCtor();
      return AudioCtx ? new AudioCtx() : null;
    };

    try {
      const ctx = createCtx();
      if (!ctx) return;
      this.ctx = ctx;

      const master = ctx.createGain();
      master.connect(ctx.destination);
      this.masterGain = master;

      const ambience = ctx.createGain();
      ambience.connect(master);
      this.ambienceGain = ambience;

      const sfx = ctx.createGain();
      sfx.connect(master);
      this.sfxGain = sfx;

      const music = ctx.createGain();
      music.connect(master);
      this.musicGain = music;

      // Shared white noise buffer for wind, monsoon rain, courtyard murmur, tires, and footsteps
      const bufLen = Math.max(1024, Math.floor(ctx.sampleRate * 2));
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuf = noiseBuf;

      const sources: AudioScheduledSourceNode[] = [];

      // 1. Campus breeze layer
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = "bandpass";
      windFilter.frequency.value = 340;
      windFilter.Q.value = 0.8;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.035;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(ambience);
      windSrc.start();
      sources.push(windSrc);
      this.windFilter = windFilter;
      this.windGain = windGain;

      // 2. Monsoon rain layer
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = "highpass";
      rainFilter.frequency.value = 1200;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;
      rainSrc.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(ambience);
      rainSrc.start();
      sources.push(rainSrc);
      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      // 3. Ambient courtyard crowd murmur bed
      const crowdSrc = ctx.createBufferSource();
      crowdSrc.buffer = noiseBuf;
      crowdSrc.loop = true;
      const crowdBand = ctx.createBiquadFilter();
      crowdBand.type = "bandpass";
      crowdBand.frequency.value = 460;
      crowdBand.Q.value = 1.1;
      const crowdWarm = ctx.createBiquadFilter();
      crowdWarm.type = "lowpass";
      crowdWarm.frequency.value = 1150;
      const crowdGain = ctx.createGain();
      crowdGain.gain.value = 0;
      crowdSrc.connect(crowdBand);
      crowdBand.connect(crowdWarm);
      crowdWarm.connect(crowdGain);
      crowdGain.connect(ambience);
      crowdSrc.start();
      sources.push(crowdSrc);
      this.crowdBandFilter = crowdBand;
      this.crowdGain = crowdGain;

      // 4. Primary vehicle engine oscillator
      const enginePrimary = ctx.createOscillator();
      enginePrimary.type = "triangle";
      enginePrimary.frequency.value = 60;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = "lowpass";
      engineFilter.frequency.value = 260;
      const engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      enginePrimary.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(sfx);
      enginePrimary.start();
      sources.push(enginePrimary);
      this.enginePrimaryOsc = enginePrimary;
      this.engineFilter = engineFilter;
      this.engineGain = engineGain;

      // 5. Secondary sub-harmonic / inverter overtone oscillator
      const engineSub = ctx.createOscillator();
      engineSub.type = "triangle";
      engineSub.frequency.value = 30;
      const engineSubFilter = ctx.createBiquadFilter();
      engineSubFilter.type = "bandpass";
      engineSubFilter.frequency.value = 100;
      engineSubFilter.Q.value = 1.2;
      const engineSubGain = ctx.createGain();
      engineSubGain.gain.value = 0;
      engineSub.connect(engineSubFilter);
      engineSubFilter.connect(engineSubGain);
      engineSubGain.connect(sfx);
      engineSub.start();
      sources.push(engineSub);
      this.engineSubOsc = engineSub;
      this.engineSubFilter = engineSubFilter;
      this.engineSubGain = engineSubGain;

      // 6. Vehicle tire roll and exhaust burble broadband layer
      const vehicleNoiseSrc = ctx.createBufferSource();
      vehicleNoiseSrc.buffer = noiseBuf;
      vehicleNoiseSrc.loop = true;
      const vehicleNoiseFilter = ctx.createBiquadFilter();
      vehicleNoiseFilter.type = "bandpass";
      vehicleNoiseFilter.frequency.value = 420;
      vehicleNoiseFilter.Q.value = 0.85;
      const vehicleNoiseGain = ctx.createGain();
      vehicleNoiseGain.gain.value = 0;
      vehicleNoiseSrc.connect(vehicleNoiseFilter);
      vehicleNoiseFilter.connect(vehicleNoiseGain);
      vehicleNoiseGain.connect(sfx);
      vehicleNoiseSrc.start();
      sources.push(vehicleNoiseSrc);
      this.vehicleNoiseFilter = vehicleNoiseFilter;
      this.vehicleNoiseGain = vehicleNoiseGain;

      this.persistentSources = sources;
      this.initialized = true;
      this.applyEffectiveGains(ctx.currentTime);

      if (this.paused) {
        this.silenceActiveBeds(ctx.currentTime);
        if (ctx.state === "running" && typeof ctx.suspend === "function") {
          void ctx.suspend();
        }
      } else if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        void ctx.resume();
      }
    } catch {
      this.resetNodes();
      this.ctx = null;
      this.initialized = false;
    }
  }

  public setPaused(paused: boolean): void {
    if (this.disposed) return;
    this.paused = paused;
    if (!this.ctx || !this.masterGain) return;

    const now = this.ctx.currentTime;
    if (paused) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.025);
      this.silenceActiveBeds(now);
      if (this.ctx.state === "running" && typeof this.ctx.suspend === "function") {
        void this.ctx.suspend();
      }
    } else {
      if (this.ctx.state === "suspended" && typeof this.ctx.resume === "function") {
        void this.ctx.resume();
      }
      this.applyEffectiveGains(now);
      if (this.windGain) {
        this.windGain.gain.setTargetAtTime(0.035, now, 0.08);
      }
    }
  }

  public applySettings(next: AudioSettings): void {
    if (this.disposed) return;
    this.settings = { ...next };
    if (!this.ctx) return;
    this.applyEffectiveGains(this.ctx.currentTime);
  }

  public update(
    dt: number,
    playerSpeedMs: number,
    grounded: boolean,
    isDriving: boolean,
    vehicleSpeedMs: number,
    isElectric: boolean,
    rainIntensity: number,
    daylightFactor: number,
    options?: SpatialAudioUpdateOptions
  ): void {
    if (this.disposed || this.paused || !this.ctx || this.ctx.state !== "running") return;

    const safeDt = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
    const now = this.ctx.currentTime;
    const rainNorm = clamp01(rainIntensity);
    const dayNorm = clamp01(daylightFactor);
    const absVehSpeed = Math.abs(Number.isFinite(vehicleSpeedMs) ? vehicleSpeedMs : 0);
    const absPlayerSpeed = Math.abs(Number.isFinite(playerSpeedMs) ? playerSpeedMs : 0);

    this.phaseSec += safeDt;
    if (options?.surface) {
      this.lastSurface = options.surface;
    }

    // Smooth weather crossfade (rain + wind)
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(rainNorm * 0.125, now, 0.25);
    }
    if (this.rainFilter) {
      this.rainFilter.frequency.setTargetAtTime(1400 - rainNorm * 450, now, 0.25);
    }
    if (this.windGain) {
      const targetWind = 0.03 + rainNorm * 0.03 + Math.min(0.08, absVehSpeed * 0.002);
      this.windGain.gain.setTargetAtTime(targetWind, now, 0.18);
    }
    if (this.windFilter) {
      const targetWindFreq = 310 + rainNorm * 140 + Math.min(240, absVehSpeed * 7);
      this.windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.2);
    }

    // Ambient courtyard crowd murmur bed modulated smoothly by crowd count and district
    if (this.crowdGain && this.crowdBandFilter) {
      const crowdCount = Math.max(0, options?.nearbyCrowdCount ?? 0);
      const crowdFactor = Math.min(1, crowdCount / 12);
      const district = (options?.districtId ?? "").toLowerCase();
      let districtMul = 1.0;
      let crowdFreq = 460;
      if (district.includes("arena") || district.includes("quarry")) {
        districtMul = 0.35;
        crowdFreq = 360;
      } else if (
        district.includes("cafeteria") ||
        district.includes("concordia") ||
        district.includes("plaza") ||
        district.includes("c1") ||
        district.includes("c2") ||
        district.includes("c3")
      ) {
        districtMul = 1.15;
        crowdFreq = 540;
      }
      const rainDamp = 1 - rainNorm * 0.35;
      this.crowdBandFilter.frequency.setTargetAtTime(crowdFreq, now, 0.3);
      this.crowdGain.gain.setTargetAtTime(crowdFactor * districtMul * rainDamp * 0.055, now, 0.35);
    }

    // Distinct vehicle sound synthesis
    this.updateVehicleAudio(safeDt, now, isDriving, absVehSpeed, isElectric, options);

    // Surface-aware rhythmic footsteps when walking or sprinting on campus ground
    if (!isDriving && grounded && absPlayerSpeed > 0.7) {
      const sprint = absPlayerSpeed > 6;
      const cadence = sprint ? 0.31 : 0.48;
      this.stepTimer += safeDt;
      if (this.stepTimer >= cadence) {
        this.stepTimer = 0;
        this.playFootstep(sprint, this.lastSurface);
      }
    } else {
      this.stepTimer = 0.25;
    }

    // Smooth daylight campus birdsong crossfaded gently out during rain/dusk
    const birdWeight = dayNorm > 0.25 && rainNorm < 0.35 ? dayNorm * (1 - rainNorm / 0.35) : 0;
    if (birdWeight > 0.05) {
      this.birdTimer -= safeDt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 6 + Math.random() * 9;
        this.playBirdChirp(birdWeight);
      }
    }
  }

  public playCue(kind: AudioCueKind): void {
    if (
      this.disposed ||
      this.paused ||
      this.settings.muted ||
      !this.ctx ||
      !this.sfxGain ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    const now = this.ctx.currentTime;

    let freqs: readonly number[];
    let oscType: OscillatorType;
    let stepSpacing: number;
    let noteDecay: number;
    let peakGain: number;

    switch (kind) {
      case "mission_complete":
        freqs = [440, 554.37, 659.25, 880];
        oscType = "sine";
        stepSpacing = 0.075;
        noteDecay = 0.34;
        peakGain = 0.06;
        break;
      case "shutter":
        freqs = [1200, 360];
        oscType = "square";
        stepSpacing = 0.025;
        noteDecay = 0.09;
        peakGain = 0.055;
        break;
      case "choice":
        freqs = [587.33, 739.99];
        oscType = "triangle";
        stepSpacing = 0.055;
        noteDecay = 0.14;
        peakGain = 0.05;
        break;
      case "purchase":
        freqs = [523.25, 659.25, 783.99];
        oscType = "sine";
        stepSpacing = 0.065;
        noteDecay = 0.22;
        peakGain = 0.055;
        break;
      case "warning":
        freqs = [330, 261.63];
        oscType = "sawtooth";
        stepSpacing = 0.09;
        noteDecay = 0.18;
        peakGain = 0.042;
        break;
      case "interact":
      default:
        freqs = [520, 660];
        oscType = "sine";
        stepSpacing = 0.08;
        noteDecay = 0.12;
        peakGain = 0.06;
        break;
    }

    freqs.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = oscType;
      const t0 = now + idx * stepSpacing;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(peakGain, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + noteDecay);

      if (kind === "warning") {
        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 920;
        osc.connect(filter);
        filter.connect(gain);
      } else {
        osc.connect(gain);
      }

      gain.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + noteDecay + 0.04);
    });
  }

  public getDiagnostics(): SpatialAudioDiagnostics {
    const state = this.disposed
      ? "closed"
      : this.ctx
        ? this.ctx.state
        : "uninitialized";
    return {
      unlocked: this.initialized && !this.disposed && this.ctx !== null,
      state,
      paused: this.paused,
      muted: this.settings.muted,
      activeEmitterCount: this.persistentSources.length,
      activeVehicleProfile: this.activeVehicleProfile,
      lastSurface: this.lastSurface,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.paused = false;
    this.initialized = false;
    this.activeVehicleProfile = "on_foot";

    for (const source of this.persistentSources) {
      try {
        source.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors on shutdown
      }
    }
    this.resetNodes();

    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      if (typeof ctx.close === "function") {
        void ctx.close();
      }
    }
  }

  private applyEffectiveGains(now: number): void {
    if (!this.masterGain || !this.ambienceGain || !this.sfxGain || !this.musicGain) return;
    const targetMaster = this.paused || this.settings.muted ? 0 : clamp01(this.settings.masterVolume);
    this.masterGain.gain.setTargetAtTime(targetMaster, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(clamp01(this.settings.ambienceVolume), now, 0.05);
    this.sfxGain.gain.setTargetAtTime(clamp01(this.settings.sfxVolume), now, 0.05);
    this.musicGain.gain.setTargetAtTime(clamp01(this.settings.musicVolume), now, 0.05);
  }

  private silenceActiveBeds(now: number): void {
    this.engineGain?.gain.setTargetAtTime(0, now, 0.025);
    this.engineSubGain?.gain.setTargetAtTime(0, now, 0.025);
    this.vehicleNoiseGain?.gain.setTargetAtTime(0, now, 0.025);
    this.rainGain?.gain.setTargetAtTime(0, now, 0.025);
    this.windGain?.gain.setTargetAtTime(0, now, 0.025);
    this.crowdGain?.gain.setTargetAtTime(0, now, 0.025);
  }

  private resetNodes(): void {
    this.persistentSources = [];
    this.noiseBuf = null;
    this.masterGain = null;
    this.ambienceGain = null;
    this.sfxGain = null;
    this.musicGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.rainFilter = null;
    this.rainGain = null;
    this.crowdBandFilter = null;
    this.crowdGain = null;
    this.enginePrimaryOsc = null;
    this.engineSubOsc = null;
    this.engineFilter = null;
    this.engineSubFilter = null;
    this.engineGain = null;
    this.engineSubGain = null;
    this.vehicleNoiseFilter = null;
    this.vehicleNoiseGain = null;
  }

  private updateVehicleAudio(
    dt: number,
    now: number,
    isDriving: boolean,
    absSpeed: number,
    isElectric: boolean,
    options?: SpatialAudioUpdateOptions
  ): void {
    if (
      !this.enginePrimaryOsc ||
      !this.engineSubOsc ||
      !this.engineFilter ||
      !this.engineSubFilter ||
      !this.engineGain ||
      !this.engineSubGain ||
      !this.vehicleNoiseFilter ||
      !this.vehicleNoiseGain
    ) {
      return;
    }

    if (!isDriving) {
      this.activeVehicleProfile = "on_foot";
      this.lastVehicleSpeedMs = 0;
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.engineSubGain.gain.setTargetAtTime(0, now, 0.08);
      this.vehicleNoiseGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const speedNorm = Math.min(1, absSpeed / 28);
    const hasExplicitThrottle = typeof options?.throttleLoad === "number";
    const accel = dt > 0.001 ? (absSpeed - this.lastVehicleSpeedMs) / dt : 0;
    const rawThrottle = hasExplicitThrottle
      ? (options.throttleLoad as number)
      : absSpeed < 0.8
        ? 0
        : accel < -0.45
          ? 0
          : clamp01(0.25 + speedNorm * 0.55 + Math.max(0, accel) * 0.12);
    const throttle = clamp01(rawThrottle);
    const isIdle = absSpeed < 0.8 && throttle < 0.15;
    const isCoasting = hasExplicitThrottle
      ? !isIdle && rawThrottle <= 0.08 && absSpeed >= 1.5
      : !isIdle && accel < -0.45 && absSpeed >= 1.5;

    const vehicleClass = options?.vehicleClass;
    let profile: string;
    if (vehicleClass === "motorcycle") {
      profile = "motorcycle";
    } else if (isElectric || vehicleClass === "shuttle") {
      profile = "electric_shuttle";
    } else if (vehicleClass === "suv") {
      profile = "suv";
    } else if (vehicleClass === "hatchback") {
      profile = "hatchback";
    } else {
      profile = "sedan";
    }
    this.activeVehicleProfile = profile;

    if (profile === "motorcycle") {
      // Twin-cylinder pulse: sawtooth primary + octave-sub triangle thump + exhaust burble
      this.enginePrimaryOsc.type = "sawtooth";
      this.engineSubOsc.type = "triangle";
      this.engineFilter.type = "lowpass";
      this.engineSubFilter.type = "bandpass";

      if (isIdle) {
        const lope = Math.sin(this.phaseSec * 14) * 2.2;
        const primaryFreq = 56 + lope;
        this.enginePrimaryOsc.frequency.setTargetAtTime(primaryFreq, now, 0.06);
        this.engineSubOsc.frequency.setTargetAtTime(primaryFreq * 0.5, now, 0.06);
        this.engineFilter.frequency.setTargetAtTime(240, now, 0.07);
        this.engineSubFilter.frequency.setTargetAtTime(95, now, 0.07);
        this.engineSubFilter.Q.setTargetAtTime(1.4, now, 0.07);
        this.engineGain.gain.setTargetAtTime(0.036, now, 0.06);
        this.engineSubGain.gain.setTargetAtTime(0.048, now, 0.06);
        this.vehicleNoiseFilter.frequency.setTargetAtTime(190, now, 0.08);
        this.vehicleNoiseFilter.Q.setTargetAtTime(1.6, now, 0.08);
        this.vehicleNoiseGain.gain.setTargetAtTime(0.008, now, 0.08);
      } else if (isCoasting) {
        const primaryFreq = 60 + speedNorm * 112;
        const burblePulse = 0.5 + 0.5 * Math.sin(this.phaseSec * 26);
        this.enginePrimaryOsc.frequency.setTargetAtTime(primaryFreq, now, 0.07);
        this.engineSubOsc.frequency.setTargetAtTime(primaryFreq * 0.5, now, 0.07);
        this.engineFilter.frequency.setTargetAtTime(220 + speedNorm * 280, now, 0.07);
        this.engineSubFilter.frequency.setTargetAtTime(92 + speedNorm * 110, now, 0.07);
        this.engineSubFilter.Q.setTargetAtTime(1.5, now, 0.07);
        this.engineGain.gain.setTargetAtTime(0.03 + speedNorm * 0.02, now, 0.07);
        this.engineSubGain.gain.setTargetAtTime(0.032 + speedNorm * 0.018, now, 0.07);
        this.vehicleNoiseFilter.frequency.setTargetAtTime(260 + speedNorm * 180, now, 0.06);
        this.vehicleNoiseFilter.Q.setTargetAtTime(2.0, now, 0.06);
        this.vehicleNoiseGain.gain.setTargetAtTime(
          0.016 + speedNorm * 0.016 + burblePulse * 0.012,
          now,
          0.05
        );
      } else {
        const primaryFreq = 72 + speedNorm * 148 + throttle * 42;
        this.enginePrimaryOsc.frequency.setTargetAtTime(primaryFreq, now, 0.05);
        this.engineSubOsc.frequency.setTargetAtTime(primaryFreq * 0.5, now, 0.05);
        this.engineFilter.frequency.setTargetAtTime(
          340 + speedNorm * 640 + throttle * 420,
          now,
          0.05
        );
        this.engineSubFilter.frequency.setTargetAtTime(110 + speedNorm * 160, now, 0.06);
        this.engineSubFilter.Q.setTargetAtTime(1.2, now, 0.06);
        this.engineGain.gain.setTargetAtTime(
          0.048 + speedNorm * 0.036 + throttle * 0.034,
          now,
          0.05
        );
        this.engineSubGain.gain.setTargetAtTime(
          0.044 + speedNorm * 0.025 + throttle * 0.022,
          now,
          0.05
        );
        this.vehicleNoiseFilter.frequency.setTargetAtTime(380 + speedNorm * 520, now, 0.07);
        this.vehicleNoiseFilter.Q.setTargetAtTime(1.0, now, 0.07);
        this.vehicleNoiseGain.gain.setTargetAtTime(0.012 + speedNorm * 0.018, now, 0.07);
      }
    } else if (profile === "electric_shuttle") {
      // Smooth inverter whine (sine fundamental + subtle second harmonic + quiet tire roll)
      this.enginePrimaryOsc.type = "sine";
      this.engineSubOsc.type = "sine";
      this.engineFilter.type = "lowpass";
      this.engineSubFilter.type = "bandpass";

      const primaryFreq = isIdle
        ? 145
        : isCoasting
          ? 138 + speedNorm * 310
          : 155 + speedNorm * 355 + throttle * 36;
      const primaryGain = isIdle
        ? 0.012
        : isCoasting
          ? 0.02 + speedNorm * 0.02
          : 0.028 + speedNorm * 0.034 + throttle * 0.014;

      this.enginePrimaryOsc.frequency.setTargetAtTime(primaryFreq, now, 0.06);
      this.engineSubOsc.frequency.setTargetAtTime(primaryFreq * 2.0, now, 0.06);
      this.engineFilter.frequency.setTargetAtTime(950 + speedNorm * 1350, now, 0.08);
      this.engineSubFilter.frequency.setTargetAtTime(primaryFreq * 2.0, now, 0.07);
      this.engineSubFilter.Q.setTargetAtTime(1.0, now, 0.07);
      this.engineGain.gain.setTargetAtTime(primaryGain, now, 0.06);
      this.engineSubGain.gain.setTargetAtTime(primaryGain * 0.25, now, 0.06);
      this.vehicleNoiseFilter.frequency.setTargetAtTime(520 + speedNorm * 480, now, 0.08);
      this.vehicleNoiseFilter.Q.setTargetAtTime(0.9, now, 0.08);
      this.vehicleNoiseGain.gain.setTargetAtTime(
        absSpeed < 0.5 ? 0 : 0.008 + speedNorm * 0.028,
        now,
        0.08
      );
    } else {
      // Sedan / Hatchback / SUV: warm 4-cylinder road hum + broadband tire roll
      const classPitch = profile === "suv" ? 0.88 : profile === "hatchback" ? 1.12 : 1.0;
      this.enginePrimaryOsc.type = "triangle";
      this.engineSubOsc.type = "sawtooth";
      this.engineFilter.type = "lowpass";
      this.engineSubFilter.type = "lowpass";

      const primaryFreq = isIdle
        ? 54 * classPitch
        : isCoasting
          ? (56 + speedNorm * 92) * classPitch
          : (62 + speedNorm * 112 + throttle * 28) * classPitch;
      const filterFreq = isIdle
        ? 210
        : isCoasting
          ? 245 + speedNorm * 260
          : 300 + speedNorm * 430 + throttle * 200;
      const primaryGain = isIdle
        ? 0.028
        : isCoasting
          ? 0.026 + speedNorm * 0.022
          : 0.038 + speedNorm * 0.038 + throttle * 0.018;

      this.enginePrimaryOsc.frequency.setTargetAtTime(primaryFreq, now, 0.06);
      this.engineSubOsc.frequency.setTargetAtTime(primaryFreq * 0.5, now, 0.06);
      this.engineFilter.frequency.setTargetAtTime(filterFreq, now, 0.07);
      this.engineSubFilter.frequency.setTargetAtTime(160 + speedNorm * 180, now, 0.07);
      this.engineGain.gain.setTargetAtTime(primaryGain, now, 0.06);
      this.engineSubGain.gain.setTargetAtTime(primaryGain * 0.38, now, 0.06);
      this.vehicleNoiseFilter.frequency.setTargetAtTime(460 + speedNorm * 620, now, 0.08);
      this.vehicleNoiseFilter.Q.setTargetAtTime(0.75, now, 0.08);
      this.vehicleNoiseGain.gain.setTargetAtTime(
        absSpeed < 0.6 ? 0 : 0.01 + speedNorm * 0.038,
        now,
        0.08
      );
    }

    this.lastVehicleSpeedMs = absSpeed;
  }

  private playFootstep(sprint: boolean, surface: FootstepSurface): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const profile = SURFACE_FOOTSTEP_PROFILES[surface];
    const gainScale = sprint ? 1.45 : 1.0;

    // Low-end foot impact body
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(sprint ? profile.sprintStartHz : profile.walkStartHz, now);
    osc.frequency.exponentialRampToValueAtTime(profile.endHz, now + profile.durationSec * 0.85);
    oscGain.gain.setValueAtTime(profile.bodyGain * gainScale, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + profile.durationSec);
    osc.connect(oscGain);
    oscGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + profile.durationSec + 0.01);

    // Surface texture transient (stone clack, grass brush, gravel grit, asphalt tap)
    if (this.noiseBuf) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = profile.filterType;
      filter.frequency.setValueAtTime(profile.filterFreqHz, now);
      filter.Q.setValueAtTime(profile.filterQ, now);
      const noiseGain = this.ctx.createGain();
      noiseGain.gain.setValueAtTime(profile.noiseGain * gainScale, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + profile.durationSec);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.sfxGain);
      noise.start(now);
      noise.stop(now + profile.durationSec + 0.01);
    }
  }

  private playBirdChirp(weight: number): void {
    if (!this.ctx || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    const f0 = 2200 + Math.random() * 900;
    const peak = Math.max(0.004, 0.022 * clamp01(weight));
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.28, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.92, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    osc.connect(gain);
    gain.connect(this.ambienceGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }
}
