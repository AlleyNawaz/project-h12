/**
 * Original fictional district policies, weather grip modifiers, and streaming
 * boundary readiness guards (WO-07, WO-08, WO-11, WO-12).
 *
 * Pure TypeScript with zero Three.js or DOM dependencies.
 */

import { ACTION_ARENA_BOUNDS } from "../arena/ActionArenaState";
import type { WeatherPreset } from "../environment/EnvironmentSimulation";

export type DistrictId =
  | "h12_campus_core"
  | "south_ring_quarry"
  | "mehr_bazaar"
  | "darya_works";

export type DistrictPolicyKind =
  | "campus_peaceful"
  | "action_arena"
  | "fictional_district";

export interface DistrictBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface FictionalDistrict {
  readonly id: DistrictId;
  readonly name: string;
  readonly policy: DistrictPolicyKind;
  readonly bounds: DistrictBounds;
  readonly actionAllowed: boolean;
  readonly speedLimitKmh: number;
  readonly summary: string;
}

export const WORLD_PLAYABLE_BOUNDS: DistrictBounds = {
  minX: -520,
  maxX: 520,
  minZ: -520,
  maxZ: 520,
};

export const DEFAULT_STREAMING_TILE_SIZE_M = 128;

export const FICTIONAL_DISTRICTS: readonly FictionalDistrict[] = [
  {
    id: "h12_campus_core",
    name: "Sector H-12 Campus Core",
    policy: "campus_peaceful",
    bounds: WORLD_PLAYABLE_BOUNDS,
    actionAllowed: false,
    speedLimitKmh: 35,
    summary:
      "Peaceful academic campus core with student walkways, study plazas, and courtyard canteens. Combat and sparring actions are blocked.",
  },
  {
    id: "south_ring_quarry",
    name: "South Ring Quarry Arena",
    policy: "action_arena",
    bounds: {
      minX: ACTION_ARENA_BOUNDS.minX,
      maxX: ACTION_ARENA_BOUNDS.maxX,
      minZ: ACTION_ARENA_BOUNDS.minZ,
      maxZ: ACTION_ARENA_BOUNDS.maxZ,
    },
    actionAllowed: true,
    speedLimitKmh: 90,
    summary:
      "Spatially isolated fictional proving ground for opt-in non-lethal sparring, stunt ramps, and closed-course pursuit circuits.",
  },
  {
    id: "mehr_bazaar",
    name: "Mehr Bazaar",
    policy: "fictional_district",
    bounds: {
      minX: -120,
      maxX: 40,
      minZ: 220,
      maxZ: 320,
    },
    actionAllowed: false,
    speedLimitKmh: 40,
    summary:
      "Fictional neighborhood delivery, street chai, and student maker-workshop hub west of NUST Central Library.",
  },
  {
    id: "darya_works",
    name: "Darya Works",
    policy: "fictional_district",
    bounds: {
      minX: -260,
      maxX: -130,
      minZ: 250,
      maxZ: 360,
    },
    actionAllowed: false,
    speedLimitKmh: 55,
    summary:
      "Fictional light-industrial garage district hosting workshop rivalries, commuter bike tuning, and a closed stunt test apron.",
  },
];

const DISTRICT_BY_ID: ReadonlyMap<DistrictId, FictionalDistrict> = new Map(
  FICTIONAL_DISTRICTS.map((district) => [district.id, district])
);

/**
 * Precedence order ensures South Ring Quarry Arena always wins on its exact
 * boundary, followed by specialized fictional districts, falling back cleanly
 * to the peaceful Sector H-12 Campus Core.
 */
const DISTRICT_LOOKUP_ORDER: readonly DistrictId[] = [
  "south_ring_quarry",
  "mehr_bazaar",
  "darya_works",
  "h12_campus_core",
];

function isPointInBounds(x: number, z: number, bounds: DistrictBounds): boolean {
  return x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;
}

function isPointInPlayableEnvelope(x: number, z: number): boolean {
  if (isPointInBounds(x, z, WORLD_PLAYABLE_BOUNDS)) return true;
  return (
    x >= ACTION_ARENA_BOUNDS.minX - 16 &&
    x <= ACTION_ARENA_BOUNDS.maxX + 16 &&
    z >= ACTION_ARENA_BOUNDS.minZ - 16 &&
    z <= ACTION_ARENA_BOUNDS.maxZ + 16
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getDistrictById(id: DistrictId): FictionalDistrict {
  return DISTRICT_BY_ID.get(id) ?? FICTIONAL_DISTRICTS[0]!;
}

/**
 * Resolves the authoritative district governing coordinates (x, z).
 * Invalid or non-finite inputs fail safe to the peaceful campus core.
 */
export function resolveDistrictAt(x: number, z: number): FictionalDistrict {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return getDistrictById("h12_campus_core");
  }
  for (const id of DISTRICT_LOOKUP_ORDER) {
    const district = getDistrictById(id);
    if (isPointInBounds(x, z, district.bounds)) {
      return district;
    }
  }
  return getDistrictById("h12_campus_core");
}

/**
 * Returns true strictly inside the isolated fictional South Ring Quarry Arena.
 * Enforces peaceful gameplay everywhere on the H-12 campus core and outside zones.
 */
export function isActionAllowedAt(x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return false;
  }
  return resolveDistrictAt(x, z).policy === "action_arena";
}

export type WeatherSurfaceState = "dry" | "hazy_cool" | "damp" | "wet_monsoon";

export interface WeatherGripModifier {
  readonly weather: WeatherPreset;
  readonly surfaceState: WeatherSurfaceState;
  /** Tire grip factor strictly bounded in [0.68, 1.0]. Never stalls vehicles silently. */
  readonly gripMultiplier: number;
  /** Braking distance scaling factor strictly bounded in [1.0, 1.38]. */
  readonly brakingDistanceMultiplier: number;
  /** Traction-controlled acceleration factor strictly bounded in [0.78, 1.0]. */
  readonly accelerationMultiplier: number;
  readonly advisoryLabel: string;
}

export const MIN_WEATHER_GRIP_MULTIPLIER = 0.68;
export const MAX_WEATHER_GRIP_MULTIPLIER = 1.0;
export const MIN_WEATHER_ACCEL_MULTIPLIER = 0.78;
export const MAX_WEATHER_BRAKING_MULTIPLIER = 1.38;

/**
 * Explicit, bounded road-grip modifier driven by EnvironmentSimulation weather
 * preset, precipitation intensity, and road surface wetness (WO-12).
 */
export function computeWeatherGripModifier(
  weather: WeatherPreset,
  rainIntensity: number,
  wetness: number
): WeatherGripModifier {
  const safeRain = clamp(Number.isFinite(rainIntensity) ? rainIntensity : 0, 0, 1);
  const safeWetness = clamp(Number.isFinite(wetness) ? wetness : 0, 0, 1);
  const effectiveMoisture = Math.max(safeWetness, safeRain * 0.85);

  let rawGrip = 1.0;
  let surfaceState: WeatherSurfaceState = "dry";
  let advisoryLabel = "Dry tarmac grip";

  if (weather === "monsoon_rain" || effectiveMoisture >= 0.45) {
    rawGrip = 1.0 - (0.22 * safeWetness + 0.1 * safeRain);
    surfaceState = "wet_monsoon";
    advisoryLabel = "Monsoon wet tarmac: reduced cornering grip and longer braking distance";
  } else if (effectiveMoisture >= 0.12) {
    rawGrip = 1.0 - (0.18 * safeWetness + 0.08 * safeRain);
    surfaceState = "damp";
    advisoryLabel = "Damp road surface: moderate grip reduction";
  } else if (weather === "winter_haze") {
    rawGrip = 0.96 - effectiveMoisture * 0.16;
    surfaceState = "hazy_cool";
    advisoryLabel = "Cool winter haze tarmac: slight morning dew reduction";
  }

  const gripMultiplier = clamp(
    rawGrip,
    MIN_WEATHER_GRIP_MULTIPLIER,
    MAX_WEATHER_GRIP_MULTIPLIER
  );
  const brakingDistanceMultiplier = clamp(
    1.0 / gripMultiplier,
    1.0,
    MAX_WEATHER_BRAKING_MULTIPLIER
  );
  const gripNorm =
    (gripMultiplier - MIN_WEATHER_GRIP_MULTIPLIER) /
    (MAX_WEATHER_GRIP_MULTIPLIER - MIN_WEATHER_GRIP_MULTIPLIER);
  const accelerationMultiplier = clamp(
    MIN_WEATHER_ACCEL_MULTIPLIER + (1.0 - MIN_WEATHER_ACCEL_MULTIPLIER) * gripNorm,
    MIN_WEATHER_ACCEL_MULTIPLIER,
    1.0
  );

  return {
    weather,
    surfaceState,
    gripMultiplier,
    brakingDistanceMultiplier,
    accelerationMultiplier,
    advisoryLabel,
  };
}

export function getStreamingTileId(
  x: number,
  z: number,
  tileSizeM = DEFAULT_STREAMING_TILE_SIZE_M
): string {
  const safeSize = Number.isFinite(tileSizeM) && tileSizeM > 0 ? tileSizeM : DEFAULT_STREAMING_TILE_SIZE_M;
  const gridX = Math.floor(x / safeSize);
  const gridZ = Math.floor(z / safeSize);
  return `tile_${gridX}_${gridZ}`;
}

export interface DistrictStreamingGuardOptions {
  readonly tileSizeM?: number;
  readonly readyDistricts?: readonly DistrictId[];
  readonly readyTiles?: readonly string[];
  readonly enforceTileReadiness?: boolean;
  readonly minLookaheadM?: number;
  readonly preloadTimeHorizonSec?: number;
  readonly holdTimeHorizonSec?: number;
  readonly maxHoldDistanceM?: number;
  readonly onPreloadRequested?: (request: StreamingPreloadRequest) => void;
}

export interface StreamingPreloadRequest {
  readonly districts: readonly DistrictId[];
  readonly tiles: readonly string[];
}

export interface StreamingApproachInput {
  readonly position: readonly [number, number];
  readonly velocity?: readonly [number, number];
  readonly headingYawRad?: number;
  readonly speedMs?: number;
}

export interface StreamingGuardDecision {
  readonly canProceed: boolean;
  readonly holdBoundary: boolean;
  readonly feedbackMessage: string | null;
  readonly currentDistrictId: DistrictId;
  readonly approachingDistrictId: DistrictId | null;
  readonly approachingTileId: string | null;
  readonly preloadDistrictIds: readonly DistrictId[];
  readonly preloadTileIds: readonly string[];
  readonly recommendedMaxSpeedMs: number | null;
}

/**
 * Tracks loaded district and spatial tile readiness sets, proactively schedules
 * preloads along travel heading, and holds high-speed vehicles safely before
 * unloaded boundaries so motorcycles cannot enter unloaded voids (WO-11).
 */
export class DistrictStreamingGuard {
  private readonly tileSizeM: number;
  private readonly readyDistricts: Set<DistrictId>;
  private readonly readyTiles: Set<string>;
  private readonly enforceTileReadiness: boolean;
  private readonly minLookaheadM: number;
  private readonly preloadTimeHorizonSec: number;
  private readonly holdTimeHorizonSec: number;
  private readonly maxHoldDistanceM: number;
  private readonly onPreloadRequested?: (request: StreamingPreloadRequest) => void;
  private readonly pendingPreloadDistricts = new Set<DistrictId>();
  private readonly pendingPreloadTiles = new Set<string>();

  constructor(options: DistrictStreamingGuardOptions = {}) {
    this.tileSizeM =
      options.tileSizeM && Number.isFinite(options.tileSizeM) && options.tileSizeM > 0
        ? options.tileSizeM
        : DEFAULT_STREAMING_TILE_SIZE_M;
    this.readyDistricts = new Set<DistrictId>(options.readyDistricts ?? ["h12_campus_core"]);
    this.readyTiles = new Set<string>(options.readyTiles ?? []);
    this.enforceTileReadiness =
      options.enforceTileReadiness ?? (options.readyTiles !== undefined);
    this.minLookaheadM = options.minLookaheadM ?? 20;
    this.preloadTimeHorizonSec = options.preloadTimeHorizonSec ?? 2.5;
    this.holdTimeHorizonSec = options.holdTimeHorizonSec ?? 1.0;
    this.maxHoldDistanceM = options.maxHoldDistanceM ?? 40;
    this.onPreloadRequested = options.onPreloadRequested;
  }

  public markDistrictReady(districtId: DistrictId): void {
    this.readyDistricts.add(districtId);
    this.pendingPreloadDistricts.delete(districtId);
  }

  public markDistrictUnloaded(districtId: DistrictId): void {
    this.readyDistricts.delete(districtId);
  }

  public isDistrictReady(districtId: DistrictId): boolean {
    return this.readyDistricts.has(districtId);
  }

  public markTileReady(tileId: string): void {
    this.readyTiles.add(tileId);
    this.pendingPreloadTiles.delete(tileId);
  }

  public markTileUnloaded(tileId: string): void {
    this.readyTiles.delete(tileId);
  }

  public isTileReady(tileId: string): boolean {
    return this.readyTiles.has(tileId);
  }

  public getReadyDistricts(): DistrictId[] {
    return Array.from(this.readyDistricts).sort();
  }

  public getReadyTiles(): string[] {
    return Array.from(this.readyTiles).sort();
  }

  public getPendingPreloads(): StreamingPreloadRequest {
    return {
      districts: Array.from(this.pendingPreloadDistricts).sort(),
      tiles: Array.from(this.pendingPreloadTiles).sort(),
    };
  }

  public evaluateApproach(input: StreamingApproachInput): StreamingGuardDecision {
    const [x, z] = input.position;
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      return {
        canProceed: false,
        holdBoundary: true,
        feedbackMessage: "Holding position until valid world coordinates recover.",
        currentDistrictId: "h12_campus_core",
        approachingDistrictId: null,
        approachingTileId: null,
        preloadDistrictIds: [],
        preloadTileIds: [],
        recommendedMaxSpeedMs: 0,
      };
    }

    const currentDistrict = resolveDistrictAt(x, z);
    const { dirX, dirZ, speedMs } = this.extractMotionVector(input);

    const preloadLookaheadM = Math.max(
      this.minLookaheadM,
      speedMs * this.preloadTimeHorizonSec
    );
    const holdLookaheadM = clamp(
      Math.max(6.0, speedMs * this.holdTimeHorizonSec),
      6.0,
      this.maxHoldDistanceM
    );

    const preloadDistrictSet = new Set<DistrictId>();
    const preloadTileSet = new Set<string>();

    // Scan forward along heading to proactively request upcoming districts/tiles
    const preloadSamples = 10;
    for (let s = 0; s <= preloadSamples; s += 1) {
      const dist = (preloadLookaheadM * s) / preloadSamples;
      const sx = x + dirX * dist;
      const sz = z + dirZ * dist;
      if (!isPointInPlayableEnvelope(sx, sz)) continue;

      const sampleDistrict = resolveDistrictAt(sx, sz);
      if (!this.readyDistricts.has(sampleDistrict.id)) {
        preloadDistrictSet.add(sampleDistrict.id);
        this.pendingPreloadDistricts.add(sampleDistrict.id);
      }

      if (this.enforceTileReadiness) {
        const sampleTileId = getStreamingTileId(sx, sz, this.tileSizeM);
        if (!this.readyTiles.has(sampleTileId)) {
          preloadTileSet.add(sampleTileId);
          this.pendingPreloadTiles.add(sampleTileId);
        }
      }
    }

    const preloadDistrictIds = Array.from(preloadDistrictSet).sort();
    const preloadTileIds = Array.from(preloadTileSet).sort();

    if (
      this.onPreloadRequested &&
      (preloadDistrictIds.length > 0 || preloadTileIds.length > 0)
    ) {
      this.onPreloadRequested({
        districts: preloadDistrictIds,
        tiles: preloadTileIds,
      });
    }

    // Check tight hold horizon so fast bikes cannot cross into unloaded geometry
    const holdSamples = 10;
    for (let s = 0; s <= holdSamples; s += 1) {
      const dist = (holdLookaheadM * s) / holdSamples;
      const sx = x + dirX * dist;
      const sz = z + dirZ * dist;

      if (!isPointInPlayableEnvelope(sx, sz)) {
        return {
          canProceed: false,
          holdBoundary: true,
          feedbackMessage: "Reached Sector H-12 playable district perimeter. Holding at boundary.",
          currentDistrictId: currentDistrict.id,
          approachingDistrictId: null,
          approachingTileId: null,
          preloadDistrictIds,
          preloadTileIds,
          recommendedMaxSpeedMs: 0,
        };
      }

      const targetDistrict = resolveDistrictAt(sx, sz);
      if (!this.readyDistricts.has(targetDistrict.id)) {
        return {
          canProceed: false,
          holdBoundary: true,
          feedbackMessage: `Holding at ${targetDistrict.name} boundary while district assets finish loading.`,
          currentDistrictId: currentDistrict.id,
          approachingDistrictId: targetDistrict.id,
          approachingTileId: this.enforceTileReadiness
            ? getStreamingTileId(sx, sz, this.tileSizeM)
            : null,
          preloadDistrictIds,
          preloadTileIds,
          recommendedMaxSpeedMs: 0,
        };
      }

      if (this.enforceTileReadiness) {
        const targetTileId = getStreamingTileId(sx, sz, this.tileSizeM);
        if (!this.readyTiles.has(targetTileId)) {
          return {
            canProceed: false,
            holdBoundary: true,
            feedbackMessage: `Holding at streaming boundary while sector tile ${targetTileId} finishes loading.`,
            currentDistrictId: currentDistrict.id,
            approachingDistrictId: targetDistrict.id,
            approachingTileId: targetTileId,
            preloadDistrictIds,
            preloadTileIds,
            recommendedMaxSpeedMs: 0,
          };
        }
      }
    }

    return {
      canProceed: true,
      holdBoundary: false,
      feedbackMessage: null,
      currentDistrictId: currentDistrict.id,
      approachingDistrictId: preloadDistrictIds[0] ?? null,
      approachingTileId: preloadTileIds[0] ?? null,
      preloadDistrictIds,
      preloadTileIds,
      recommendedMaxSpeedMs: null,
    };
  }

  private extractMotionVector(input: StreamingApproachInput): {
    dirX: number;
    dirZ: number;
    speedMs: number;
  } {
    if (
      input.velocity &&
      Number.isFinite(input.velocity[0]) &&
      Number.isFinite(input.velocity[1])
    ) {
      const vx = input.velocity[0];
      const vz = input.velocity[1];
      const speedMs = Math.hypot(vx, vz);
      if (speedMs > 0.001) {
        return { dirX: vx / speedMs, dirZ: vz / speedMs, speedMs };
      }
    }

    const speedMs =
      input.speedMs !== undefined && Number.isFinite(input.speedMs)
        ? Math.max(0, input.speedMs)
        : 0;
    if (input.headingYawRad !== undefined && Number.isFinite(input.headingYawRad)) {
      return {
        dirX: Math.sin(input.headingYawRad),
        dirZ: Math.cos(input.headingYawRad),
        speedMs,
      };
    }

    return { dirX: 0, dirZ: 0, speedMs };
  }
}
