/**
 * Pure TypeScript vehicle physics telemetry ring buffer and suspected-freeze classifier.
 * Zero DOM or Three.js dependencies so unit/regression tests run deterministically in Node.
 */

export interface VehicleTelemetrySample {
  tick: number;
  simTimeSec: number;
  vehicleId: string;
  throttle: number;
  steer: number;
  handbrake: boolean;
  position: [number, number, number];
  quaternion: [number, number, number, number];
  linvel: [number, number, number];
  angvel: [number, number, number];
  forwardSpeedMs: number;
  sleeping: boolean;
  groundedWheels: number;
  wheelContactFraction: number;
  wheelCompressions: [number, number, number, number];
  chassisContactCount: number;
  chassisContactNormalY: number;
  driveForce: number;
  braking: boolean;
  terrainFallbackCount: number;
  floorGuardCount: number;
  boundaryCorrectionCount: number;
}

export type FreezeClassification =
  | "none"
  | "suspected_freeze"
  | "obstructed"
  | "braking"
  | "paused"
  | "airborne";

export interface FreezeDetectionStatus {
  suspectedFreeze: boolean;
  classification: FreezeClassification;
  sustainedThrottleSec: number;
  displacementM: number;
  speedMs: number;
}

export const DEFAULT_TELEMETRY_RING_CAPACITY = 1200; // 20 seconds at 60 Hz

/**
 * Bounded O(1) circular telemetry buffer retaining the most recent `capacity` ticks.
 */
export class VehicleTelemetryRing {
  public readonly capacity: number;
  private readonly buffer: Array<VehicleTelemetrySample | undefined>;
  private writeIndex = 0;
  private count = 0;

  public constructor(capacity = DEFAULT_TELEMETRY_RING_CAPACITY) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(`VehicleTelemetryRing capacity must be a positive integer, got ${capacity}`);
    }
    this.capacity = capacity;
    this.buffer = new Array<VehicleTelemetrySample | undefined>(capacity);
  }

  public push(sample: VehicleTelemetrySample): void {
    this.buffer[this.writeIndex] = sample;
    this.writeIndex = (this.writeIndex + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count += 1;
    }
  }

  public getCount(): number {
    return this.count;
  }

  public getLatest(): VehicleTelemetrySample | null {
    if (this.count === 0) return null;
    const latestIdx = (this.writeIndex - 1 + this.capacity) % this.capacity;
    return this.buffer[latestIdx] ?? null;
  }

  public getSamples(): readonly VehicleTelemetrySample[] {
    if (this.count === 0) return [];
    const out = new Array<VehicleTelemetrySample>(this.count);
    const startIndex = this.count === this.capacity ? this.writeIndex : 0;
    for (let i = 0; i < this.count; i++) {
      const idx = (startIndex + i) % this.capacity;
      const sample = this.buffer[idx];
      if (sample !== undefined) {
        out[i] = sample;
      }
    }
    return out;
  }

  public exportJson(): string {
    return JSON.stringify(this.getSamples());
  }

  public clear(): void {
    this.buffer.fill(undefined);
    this.writeIndex = 0;
    this.count = 0;
  }
}

interface PositionHistoryEntry {
  simTimeSec: number;
  x: number;
  y: number;
  z: number;
}

export interface FreezeDetectorThresholds {
  throttleThreshold: number;
  sustainedDurationSec: number;
  maxDisplacementM: number;
  maxSpeedMs: number;
}

const DEFAULT_FREEZE_THRESHOLDS: FreezeDetectorThresholds = {
  throttleThreshold: 0.4,
  sustainedDurationSec: 2.0,
  maxDisplacementM: 0.2,
  maxSpeedMs: 0.1,
};

/**
 * Classifies vehicle freeze conditions (`PH-03`).
 * Flags `"suspected_freeze"` strictly when |throttle| > 0.4 is sustained for > 2.0 s
 * simulated time while unpaused, not braking/handbraking, grounded, clear of chassis
 * obstacle contacts, with displacement < 0.2 m over the window and speed < 0.1 m/s.
 */
export class SuspectedFreezeDetector {
  private readonly thresholds: FreezeDetectorThresholds;
  private sustainedThrottleSec = 0;
  private clearDriveSec = 0;
  private throttleWindow: PositionHistoryEntry[] = [];
  private throttleWindowHead = 0;
  private clearWindow: PositionHistoryEntry[] = [];
  private clearWindowHead = 0;
  private status: FreezeDetectionStatus = {
    suspectedFreeze: false,
    classification: "none",
    sustainedThrottleSec: 0,
    displacementM: 0,
    speedMs: 0,
  };

  public constructor(thresholds?: Partial<FreezeDetectorThresholds>) {
    this.thresholds = {
      ...DEFAULT_FREEZE_THRESHOLDS,
      ...thresholds,
    };
  }

  public getStatus(): FreezeDetectionStatus {
    return this.status;
  }

  public reset(): void {
    this.sustainedThrottleSec = 0;
    this.clearDriveSec = 0;
    this.throttleWindow = [];
    this.throttleWindowHead = 0;
    this.clearWindow = [];
    this.clearWindowHead = 0;
    this.status = {
      suspectedFreeze: false,
      classification: "none",
      sustainedThrottleSec: 0,
      displacementM: 0,
      speedMs: 0,
    };
  }

  private pushHistory(
    window: PositionHistoryEntry[],
    head: number,
    entry: PositionHistoryEntry,
    horizonSec: number
  ): { nextWindow: PositionHistoryEntry[]; nextHead: number; displacementM: number } {
    window.push(entry);
    let h = head;
    while (window.length - h > 2) {
      const nextOldest = window[h + 1];
      if (!nextOldest || entry.simTimeSec - nextOldest.simTimeSec < horizonSec) {
        break;
      }
      h += 1;
    }

    let nextWindow = window;
    if (h > 64 && h * 2 >= window.length) {
      nextWindow = window.slice(h);
      h = 0;
    }

    const ref = nextWindow[h] ?? entry;
    const displacementM = Math.hypot(entry.x - ref.x, entry.y - ref.y, entry.z - ref.z);
    return { nextWindow, nextHead: h, displacementM };
  }

  public evaluate(
    sample: VehicleTelemetrySample,
    dt: number,
    paused = false
  ): FreezeDetectionStatus {
    const linearSpeed = Math.hypot(sample.linvel[0], sample.linvel[1], sample.linvel[2]);
    const speedMs = Math.max(Math.abs(sample.forwardSpeedMs), linearSpeed);

    if (paused) {
      this.status = {
        suspectedFreeze: false,
        classification: "paused",
        sustainedThrottleSec: this.sustainedThrottleSec,
        displacementM: this.status.displacementM,
        speedMs,
      };
      return this.status;
    }

    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
    const hasThrottle = Math.abs(sample.throttle) > this.thresholds.throttleThreshold;
    const entry: PositionHistoryEntry = {
      simTimeSec: sample.simTimeSec,
      x: sample.position[0],
      y: sample.position[1],
      z: sample.position[2],
    };

    let throttleDisplacementM = 0;
    if (hasThrottle) {
      this.sustainedThrottleSec += safeDt;
      const res = this.pushHistory(
        this.throttleWindow,
        this.throttleWindowHead,
        entry,
        this.thresholds.sustainedDurationSec
      );
      this.throttleWindow = res.nextWindow;
      this.throttleWindowHead = res.nextHead;
      throttleDisplacementM = res.displacementM;
    } else {
      this.sustainedThrottleSec = 0;
      this.throttleWindow = [];
      this.throttleWindowHead = 0;
    }

    const isBraking = sample.braking || sample.handbrake;
    const isAirborne = sample.groundedWheels <= 0;
    const isObstructed = sample.chassisContactCount > 0;
    const isClearGroundedDrive = hasThrottle && !isBraking && !isAirborne && !isObstructed;

    let clearDisplacementM = throttleDisplacementM;
    if (isClearGroundedDrive) {
      this.clearDriveSec += safeDt;
      const res = this.pushHistory(
        this.clearWindow,
        this.clearWindowHead,
        entry,
        this.thresholds.sustainedDurationSec
      );
      this.clearWindow = res.nextWindow;
      this.clearWindowHead = res.nextHead;
      clearDisplacementM = res.displacementM;
    } else {
      this.clearDriveSec = 0;
      this.clearWindow = [];
      this.clearWindowHead = 0;
    }

    let classification: FreezeClassification = "none";
    let suspectedFreeze = false;

    if (isBraking) {
      classification = "braking";
    } else if (isAirborne) {
      classification = "airborne";
    } else if (isObstructed) {
      classification = "obstructed";
    } else if (
      this.clearDriveSec > this.thresholds.sustainedDurationSec &&
      clearDisplacementM < this.thresholds.maxDisplacementM &&
      speedMs < this.thresholds.maxSpeedMs
    ) {
      classification = "suspected_freeze";
      suspectedFreeze = true;
    }

    this.status = {
      suspectedFreeze,
      classification,
      sustainedThrottleSec: this.sustainedThrottleSec,
      displacementM: isClearGroundedDrive ? clearDisplacementM : throttleDisplacementM,
      speedMs,
    };
    return this.status;
  }
}
