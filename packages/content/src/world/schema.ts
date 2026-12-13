import { z } from "zod";
import rawWorld from "./h12-world.json";

export const ConfidenceClassSchema = z.enum([
  "verified_public_reference",
  "licensed_map_feature",
  "inferred_geometry",
  "fictional_design",
]);
export type ConfidenceClass = z.infer<typeof ConfidenceClassSchema>;

export const AuthoringStatusSchema = z.enum([
  "osm_inspired_footprint",
  "authored_game_placement",
]);
export type AuthoringStatus = z.infer<typeof AuthoringStatusSchema>;

export const BBox2DSchema = z.object({
  minX: z.number(),
  maxX: z.number(),
  minZ: z.number(),
  maxZ: z.number(),
});
export type BBox2D = z.infer<typeof BBox2DSchema>;

export const BuildingStyleSchema = z.enum([
  "concrete-modern",
  "brick-academic",
  "glass-pavilion",
  "atelier-cantilever",
  "plaza-cafe",
  "civic-colonnade",
  "auditorium",
  "courtyard-stone",
]);
export type BuildingStyle = z.infer<typeof BuildingStyleSchema>;

export const WorldBuildingSchema = z.object({
  id: z.string(),
  name: z.string(),
  acronym: z.string().optional(),
  style: BuildingStyleSchema,
  role: z.string(),
  height: z.number().positive(),
  floors: z.number().int().positive(),
  areaM2: z.number().positive(),
  centroid: z.tuple([z.number(), z.number()]),
  footprint: z.array(z.tuple([z.number(), z.number()])).min(3),
  bbox: BBox2DSchema,
  confidence: ConfidenceClassSchema,
  authoringStatus: AuthoringStatusSchema.optional(),
  sourceUrl: z.string().url().optional(),
});
export type WorldBuilding = z.infer<typeof WorldBuildingSchema>;

export const WorldRoadSchema = z.object({
  id: z.string(),
  name: z.string(),
  highway: z.string(),
  width: z.number().positive(),
  points: z.array(z.tuple([z.number(), z.number()])).min(2),
  bbox: BBox2DSchema,
  confidence: ConfidenceClassSchema,
});
export type WorldRoad = z.infer<typeof WorldRoadSchema>;

export const WorldFootwaySchema = z.object({
  id: z.string(),
  width: z.number().positive(),
  points: z.array(z.tuple([z.number(), z.number()])).min(2),
  bbox: BBox2DSchema,
  confidence: ConfidenceClassSchema,
});
export type WorldFootway = z.infer<typeof WorldFootwaySchema>;

export const WorldPolygonZoneSchema = z.object({
  id: z.string(),
  centroid: z.tuple([z.number(), z.number()]),
  polygon: z.array(z.tuple([z.number(), z.number()])).min(3),
  bbox: BBox2DSchema,
  confidence: ConfidenceClassSchema,
});

export const WorldGreenZoneSchema = WorldPolygonZoneSchema.extend({
  kind: z.string(),
});
export type WorldGreenZone = z.infer<typeof WorldGreenZoneSchema>;

export const WorldSportsPitchSchema = WorldPolygonZoneSchema.extend({
  sport: z.string(),
});
export type WorldSportsPitch = z.infer<typeof WorldSportsPitchSchema>;

export const WorldWaterBodySchema = WorldPolygonZoneSchema.extend({
  name: z.string(),
});
export type WorldWaterBody = z.infer<typeof WorldWaterBodySchema>;

export const TreeSpeciesSchema = z.enum([
  "chir_pine",
  "eucalyptus",
  "amaltas",
  "kachnar",
  "olive_shade",
]);
export type TreeSpecies = z.infer<typeof TreeSpeciesSchema>;

export const WorldTreeSchema = z.object({
  id: z.string(),
  species: TreeSpeciesSchema,
  x: z.number(),
  z: z.number(),
  scale: z.number().positive(),
  rotationY: z.number(),
});
export type WorldTree = z.infer<typeof WorldTreeSchema>;

export const WorldLandmarkSchema = z.object({
  id: z.string(),
  buildingId: z.string(),
  name: z.string(),
  shortName: z.string().optional(),
  acronym: z.string().optional(),
  role: z.string(),
  position: z.tuple([z.number(), z.number(), z.number()]),
  confidence: ConfidenceClassSchema,
  authoringStatus: AuthoringStatusSchema.optional(),
  sourceUrl: z.string().url().optional(),
});
export type WorldLandmark = z.infer<typeof WorldLandmarkSchema>;

export const WorldTileSchema = z.object({
  tileId: z.string(),
  gridX: z.number().int(),
  gridZ: z.number().int(),
  boundsLocalMeters: BBox2DSchema,
  buildingIds: z.array(z.string()),
  roadIds: z.array(z.string()),
  treeCount: z.number().int().nonnegative(),
});
export type WorldTile = z.infer<typeof WorldTileSchema>;

export const H12WorldSchema = z.object({
  schemaVersion: z.string(),
  worldVersion: z.string(),
  attribution: z.string(),
  sourceRef: z.string(),
  sourceOsmSha256: z.string(),
  contentHash: z.string(),
  coordinateSystem: z.object({
    sourceCrs: z.string(),
    projectedCrs: z.string(),
    originLat: z.number(),
    originLon: z.number(),
    originEastingM: z.number(),
    originNorthingM: z.number(),
    originElevationM: z.number(),
    axes: z.string(),
  }),
  boundsLocalMeters: BBox2DSchema,
  spawnPoint: z.tuple([z.number(), z.number(), z.number()]),
  stats: z.object({
    buildings: z.number().int(),
    roads: z.number().int(),
    footways: z.number().int(),
    greenZones: z.number().int(),
    sportsPitches: z.number().int(),
    waterBodies: z.number().int(),
    trees: z.number().int(),
    tiles: z.number().int(),
    filteredPrivateWays: z.number().int(),
  }),
  landmarks: z.array(WorldLandmarkSchema),
  buildings: z.array(WorldBuildingSchema),
  roads: z.array(WorldRoadSchema),
  footways: z.array(WorldFootwaySchema),
  greenZones: z.array(WorldGreenZoneSchema),
  sportsPitches: z.array(WorldSportsPitchSchema),
  waterBodies: z.array(WorldWaterBodySchema),
  trees: z.array(WorldTreeSchema),
  tiles: z.array(WorldTileSchema),
});

export type H12WorldData = z.infer<typeof H12WorldSchema>;

let cachedWorld: H12WorldData | null = null;

export function getH12World(): H12WorldData {
  if (!cachedWorld) {
    cachedWorld = H12WorldSchema.parse(rawWorld);
  }
  return cachedWorld;
}

/**
 * Deterministic Potohar plateau elevation model for Sector H-12 (meters above local 512 m datum).
 * Rises very gently northward (-Z toward the Margalla Hills) with smooth natural undulation
 * while remaining drivable and sidewalk-friendly across the central campus core.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  const northSlope = Math.max(-2.2, Math.min(4.8, (-z + 180) * 0.0045));
  const rollingA = Math.sin(x * 0.0085 + 0.4) * Math.cos(z * 0.0075 - 0.3) * 1.15;
  const rollingB = Math.sin((x + z) * 0.017) * 0.35;

  // Keep the central plaza & campus core gently graded (< 3.5 deg slope)
  const distFromCenter = Math.hypot(x, z);
  const outerFactor = Math.max(0, Math.min(1, (distFromCenter - 460) / 260));
  const perimeterHills =
    outerFactor *
    outerFactor *
    (Math.max(0, -z - 320) * 0.14 + Math.abs(Math.sin(x * 0.012) * Math.cos(z * 0.012)) * 14.0);

  return northSlope + rollingA + rollingB + perimeterHills;
}

/** Compute surface normal of terrain via central finite difference (unit vector). */
export function sampleTerrainNormal(x: number, z: number): [number, number, number] {
  const eps = 1.0;
  const hL = sampleTerrainHeight(x - eps, z);
  const hR = sampleTerrainHeight(x + eps, z);
  const hD = sampleTerrainHeight(x, z - eps);
  const hU = sampleTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}
