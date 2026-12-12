import type { AudioSettings } from "@h12/content";

/**
 * Procedural browser-native Web Audio soundscape for PROJECT H-12.
 * Autoplay-safe: unlocks cleanly on first user gesture and never throws in headless browsers.
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private settings: AudioSettings;
  private stepTimer = 0;
  private birdTimer = 3.5;

  constructor(settings: AudioSettings) {
    this.settings = { ...settings };
  }

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return;
    }
    if (typeof window === "undefined") return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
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

      // White noise buffer shared by Islamabad breeze and Monsoon rain filters
      const bufLen = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Gentle campus wind ambience
      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = "bandpass";
      windFilter.frequency.value = 340;
      windFilter.Q.value = 0.8;
      const windGain = ctx.createGain();
      windGain.gain.value = 0.045;
      windSrc.connect(windFilter).connect(windGain).connect(ambience);
      windSrc.start();
      this.windGain = windGain;

      // Monsoon rain layer (modulated dynamically by rainIntensity)
      const rainSrc = ctx.createBufferSource();
      rainSrc.buffer = noiseBuf;
      rainSrc.loop = true;
      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = "highpass";
      rainFilter.frequency.value = 1150;
      const rainGain = ctx.createGain();
      rainGain.gain.value = 0.0;
      rainSrc.connect(rainFilter).connect(rainGain).connect(ambience);
      rainSrc.start();
      this.rainGain = rainGain;

      // Continuous vehicle engine synthesizer (muted when on foot)
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = 62;
      const engFilter = ctx.createBiquadFilter();
      engFilter.type = "lowpass";
      engFilter.frequency.value = 260;
      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;
      osc.connect(engFilter).connect(engGain).connect(sfx);
      osc.start();
      this.engineOsc = osc;
      this.engineGain = engGain;

      this.applySettings(this.settings);
    } catch {
      this.ctx = null;
    }
  }

  public applySettings(next: AudioSettings): void {
    this.settings = { ...next };
    if (!this.ctx || !this.masterGain || !this.ambienceGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(next.muted ? 0 : next.masterVolume, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(next.ambienceVolume, now, 0.05);
    this.sfxGain.gain.setTargetAtTime(next.sfxVolume, now, 0.05);
  }

  public update(
    dt: number,
    playerSpeedMs: number,
    grounded: boolean,
    isDriving: boolean,
    vehicleSpeedMs: number,
    isElectric: boolean,
    rainIntensity: number,
    daylightFactor: number
  ): void {
    if (!this.ctx || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(rainIntensity * 0.12, now, 0.2);
    }
    if (this.windGain) {
      this.windGain.gain.setTargetAtTime(0.035 + Math.min(0.08, Math.abs(vehicleSpeedMs) * 0.002), now, 0.15);
    }

    // Engine RPM modulation
    if (this.engineOsc && this.engineGain) {
      if (isDriving) {
        const speedNorm = Math.min(1, Math.abs(vehicleSpeedMs) / 28);
        this.engineOsc.type = isElectric ? "sine" : "sawtooth";
        const baseFreq = isElectric ? 140 + speedNorm * 320 : 54 + speedNorm * 135;
        this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
        this.engineGain.gain.setTargetAtTime(isElectric ? 0.032 + speedNorm * 0.035 : 0.045 + speedNorm * 0.05, now, 0.06);
      } else {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      }
    }

    // Rhythmic footsteps when walking/sprinting on campus ground
    if (!isDriving && grounded && playerSpeedMs > 0.7) {
      const cadence = playerSpeedMs > 6 ? 0.31 : 0.48;
      this.stepTimer += dt;
      if (this.stepTimer >= cadence) {
        this.stepTimer = 0;
        this.playFootstep(playerSpeedMs > 6);
      }
    } else {
      this.stepTimer = 0.25;
    }

    // Subtle Islamabad campus morning/afternoon birdsong
    if (daylightFactor > 0.3 && rainIntensity < 0.2) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.birdTimer = 6 + Math.random() * 9;
        this.playBirdChirp();
      }
    }
  }

  private playFootstep(sprint: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(sprint ? 165 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.065);
    gain.gain.setValueAtTime(sprint ? 0.08 : 0.048, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  private playBirdChirp(): void {
    if (!this.ctx || !this.ambienceGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    const f0 = 2200 + Math.random() * 900;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.28, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(f0 * 0.92, now + 0.16);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.022, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.18);
    osc.connect(gain).connect(this.ambienceGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playCue(kind: "interact" | "mission_complete" | "shutter"): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const freqs =
      kind === "mission_complete"
        ? [440, 554.37, 659.25]
        : kind === "shutter"
          ? [1200, 360]
          : [520, 660];

    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = kind === "shutter" ? "square" : "sine";
      const t0 = now + idx * (kind === "shutter" ? 0.025 : 0.08);
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.06, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + (kind === "mission_complete" ? 0.35 : 0.12));
      osc.connect(gain).connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 0.38);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
