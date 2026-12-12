/**
 * Deterministic 60 Hz fixed-timestep simulation clock with clamped accumulator
 * and render interpolation alpha. Independent of wall-clock drift and browser tabs.
 */
export class FixedStepClock {
  public readonly fixedDt: number;
  public readonly maxFrameDt: number;
  public readonly maxSubsteps: number;

  private accumulator = 0;
  private simTime = 0;
  private tickCount = 0;
  private paused = false;

  constructor(fixedHz = 60, maxFrameDt = 0.05, maxSubsteps = 4) {
    this.fixedDt = 1 / fixedHz;
    this.maxFrameDt = maxFrameDt;
    this.maxSubsteps = maxSubsteps;
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.accumulator = 0;
    }
  }

  public isPaused(): boolean {
    return this.paused;
  }

  public getSimulationTime(): number {
    return this.simTime;
  }

  public getTickCount(): number {
    return this.tickCount;
  }

  /**
   * Advance the clock by raw frame delta seconds and invoke `onFixedStep`
   * zero to `maxSubsteps` times. Returns render interpolation alpha in [0, 1).
   */
  public advance(rawDtSeconds: number, onFixedStep: (dt: number, tick: number) => void): number {
    if (this.paused || !Number.isFinite(rawDtSeconds) || rawDtSeconds <= 0) {
      return this.accumulator / this.fixedDt;
    }

    const clamped = Math.min(rawDtSeconds, this.maxFrameDt);
    this.accumulator += clamped;

    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSubsteps) {
      this.tickCount += 1;
      this.simTime += this.fixedDt;
      onFixedStep(this.fixedDt, this.tickCount);
      this.accumulator -= this.fixedDt;
      steps += 1;
    }

    if (steps === this.maxSubsteps && this.accumulator > this.fixedDt) {
      this.accumulator = 0;
    }

    return this.accumulator / this.fixedDt;
  }

  public reset(): void {
    this.accumulator = 0;
    this.simTime = 0;
    this.tickCount = 0;
  }
}
