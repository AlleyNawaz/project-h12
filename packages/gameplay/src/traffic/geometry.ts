import type { TrafficLane, Vec2 } from "./types";

export interface CompiledLaneSegment {
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly startDistM: number;
  readonly endDistM: number;
  readonly lengthM: number;
  readonly fwdX: number;
  readonly fwdZ: number;
  /** Left-hand normal in XZ (+X East, +Y Up, +Z South): (+fwdZ, -fwdX). */
  readonly leftX: number;
  readonly leftZ: number;
  readonly yawRad: number;
}

export interface CompiledLane {
  readonly lane: TrafficLane;
  readonly segments: CompiledLaneSegment[];
  readonly totalLengthM: number;
  readonly startYawRad: number;
  readonly endYawRad: number;
}

export interface SampledLanePose {
  readonly centerX: number;
  readonly centerZ: number;
  readonly x: number;
  readonly z: number;
  readonly fwdX: number;
  readonly fwdZ: number;
  readonly leftX: number;
  readonly leftZ: number;
  readonly yawRad: number;
  readonly distanceM: number;
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function distance2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = normalizeAngleRad(target - current);
  return normalizeAngleRad(current + diff * clamp(alpha, 0, 1));
}

/**
 * Left-hand normal in right-handed XZ ground plane (+X East, +Y Up, +Z South):
 * `up (0, 1, 0) × forward (fwdX, 0, fwdZ) = (+fwdZ, 0, -fwdX)`.
 */
export function computeLeftNormal(fwdX: number, fwdZ: number): [number, number] {
  return [fwdZ, -fwdX];
}

/** Deterministic pseudo-random fraction in [0, 1) from integer/numeric seed. */
export function deterministicFraction(seed: number): number {
  const raw = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return raw - Math.floor(raw);
}

export function computePolylineLength(points: ReadonlyArray<readonly [number, number]>): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

export function compileLane(lane: TrafficLane): CompiledLane {
  const segments: CompiledLaneSegment[] = [];
  let cursorDist = 0;

  for (let i = 1; i < lane.points.length; i++) {
    const a = lane.points[i - 1]!;
    const b = lane.points[i]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const lengthM = Math.hypot(dx, dz);
    if (lengthM < 1e-5) continue;

    const fwdX = dx / lengthM;
    const fwdZ = dz / lengthM;
    const [leftX, leftZ] = computeLeftNormal(fwdX, fwdZ);
    const yawRad = Math.atan2(dx, dz);

    segments.push({
      startX: a[0],
      startZ: a[1],
      endX: b[0],
      endZ: b[1],
      startDistM: cursorDist,
      endDistM: cursorDist + lengthM,
      lengthM,
      fwdX,
      fwdZ,
      leftX,
      leftZ,
      yawRad,
    });
    cursorDist += lengthM;
  }

  if (segments.length === 0) {
    const origin = lane.points[0] ?? ([0, 0] as Vec2);
    segments.push({
      startX: origin[0],
      startZ: origin[1],
      endX: origin[0],
      endZ: origin[1] + 1,
      startDistM: 0,
      endDistM: 1,
      lengthM: 1,
      fwdX: 0,
      fwdZ: 1,
      leftX: 1,
      leftZ: 0,
      yawRad: 0,
    });
    cursorDist = 1;
  }

  const first = segments[0]!;
  const last = segments[segments.length - 1]!;

  return {
    lane,
    segments,
    totalLengthM: cursorDist,
    startYawRad: first.yawRad,
    endYawRad: last.yawRad,
  };
}

/**
 * Sample a world XZ pose along a compiled lane at arc distance `distanceM`
 * using either the lane's default Pakistani `leftHandOffsetM` or an explicit `lateralOffsetM`.
 */
export function sampleCompiledLane(
  compiled: CompiledLane,
  distanceM: number,
  lateralOffsetM: number = compiled.lane.leftHandOffsetM
): SampledLanePose {
  const clampedDist = clamp(distanceM, 0, compiled.totalLengthM);

  // Locate segment containing clampedDist
  let seg = compiled.segments[compiled.segments.length - 1]!;
  for (let i = 0; i < compiled.segments.length; i++) {
    const candidate = compiled.segments[i]!;
    if (clampedDist <= candidate.endDistM || i === compiled.segments.length - 1) {
      seg = candidate;
      break;
    }
  }

  const t = seg.lengthM > 1e-6 ? clamp((clampedDist - seg.startDistM) / seg.lengthM, 0, 1) : 0;
  const centerX = seg.startX + (seg.endX - seg.startX) * t;
  const centerZ = seg.startZ + (seg.endZ - seg.startZ) * t;

  return {
    centerX,
    centerZ,
    x: centerX + seg.leftX * lateralOffsetM,
    z: centerZ + seg.leftZ * lateralOffsetM,
    fwdX: seg.fwdX,
    fwdZ: seg.fwdZ,
    leftX: seg.leftX,
    leftZ: seg.leftZ,
    yawRad: seg.yawRad,
    distanceM: clampedDist,
  };
}

/**
 * Verify the signed lateral offset of a world point `(px, pz)` relative to the lane centerline
 * at `distanceM`. Positive values lie on the Pakistani left-hand side of travel direction.
 */
export function computeSignedLeftOffset(
  compiled: CompiledLane,
  distanceM: number,
  px: number,
  pz: number
): number {
  const sample = sampleCompiledLane(compiled, distanceM, 0);
  const dx = px - sample.centerX;
  const dz = pz - sample.centerZ;
  return dx * sample.leftX + dz * sample.leftZ;
}
