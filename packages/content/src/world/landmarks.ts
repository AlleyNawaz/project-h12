import { z } from "zod";
import { AuthoringStatusSchema, type BBox2D } from "./schema";

export const UNVERIFIED_LOCATION_LABEL = "Unverified location" as const;

export const LandmarkCategorySchema = z.enum([
  "school",
  "library",
  "auditorium",
  "dining",
  "sports",
  "health",
  "civic",
]);
export type LandmarkCategory = z.infer<typeof LandmarkCategorySchema>;

export const VerifiedLandmarkSchema = z.object({
  id: z.string().min(1),
  buildingId: z.string().min(1),
  displayName: z.string().min(1),
  shortName: z.string().min(1),
  acronym: z.string().min(1),
  aliases: z.array(z.string().min(1)).min(1),
  category: LandmarkCategorySchema,
  position: z.tuple([z.number(), z.number(), z.number()]),
  entrancePosition: z.tuple([z.number(), z.number(), z.number()]),
  sourceUrl: z
    .string()
    .url()
    .refine((value) => {
      try {
        const host = new URL(value).hostname.toLowerCase();
        return host === "nust.edu.pk" || host.endsWith(".nust.edu.pk");
      } catch {
        return false;
      }
    }, "Landmark sourceUrl must be an official nust.edu.pk URL"),
  confidence: z.literal("verified_public_reference"),
  authoringStatus: AuthoringStatusSchema,
  modelId: z.string().min(1),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  description: z.string().min(1),
});
export type VerifiedLandmark = z.infer<typeof VerifiedLandmarkSchema>;

export type LandmarkSearchResult =
  | {
      readonly status: "found";
      readonly query: string;
      readonly matchKind: "exact_id" | "exact_acronym" | "exact_name" | "exact_alias" | "substring";
      readonly landmark: VerifiedLandmark;
      readonly label: string;
    }
  | {
      readonly status: "ambiguous";
      readonly query: string;
      readonly reason: string;
      readonly candidates: readonly string[];
      readonly candidateLandmarks: readonly VerifiedLandmark[];
      readonly fallbackLabel: typeof UNVERIFIED_LOCATION_LABEL;
    }
  | {
      readonly status: "not_found";
      readonly query: string;
      readonly fallbackLabel: typeof UNVERIFIED_LOCATION_LABEL;
    };

export interface NearestLandmarkResult {
  readonly landmark: VerifiedLandmark | null;
  readonly distanceM: number;
  readonly label: string;
}

export type CampusBoundaryStatus = "inside" | "warning_band" | "outside";

export interface CampusBoundaryResult {
  readonly status: CampusBoundaryStatus;
  /** Signed distance in meters to the nearest perimeter edge (> 0 inside, 0 on boundary, < 0 outside). */
  readonly distanceToEdgeM: number;
  /** Guaranteed in-bounds interior coordinate [x, z] safe for soft player/vehicle return. */
  readonly returnPoint: [number, number];
  /** User-facing perimeter notice when inside the warning band or outside the boundary, otherwise null. */
  readonly warningMessage: string | null;
}

export interface MapNormCoord {
  readonly u: number;
  readonly v: number;
}

/** Finite Sector H-12 playable district axis-aligned bounding box in local metric meters (M11-T01). */
export const FINITE_CAMPUS_BOUNDS: Readonly<BBox2D> = Object.freeze({
  minX: -520,
  maxX: 520,
  minZ: -520,
  maxZ: 520,
});

/** Soft warning perimeter width inside the campus boundary polygon in meters (M11-T02). */
export const FINITE_CAMPUS_WARNING_MARGIN_M = 36 as const;

const BOUNDARY_RETURN_INSET_M = FINITE_CAMPUS_WARNING_MARGIN_M + 12;

/**
 * 12-vertex strictly convex chamfered natural campus perimeter polygon inside [-520..520] (M11-T01, M11-T02).
 * Ordered counter-clockwise in local (x, z) meters (+X East, +Z South, -Z North toward Margalla Hills).
 */
export const FINITE_CAMPUS_POLYGON: readonly (readonly [number, number])[] = Object.freeze([
  Object.freeze([-470, -520] as const),
  Object.freeze([470, -520] as const),
  Object.freeze([504, -504] as const),
  Object.freeze([520, -470] as const),
  Object.freeze([520, 470] as const),
  Object.freeze([504, 504] as const),
  Object.freeze([470, 520] as const),
  Object.freeze([-470, 520] as const),
  Object.freeze([-504, 504] as const),
  Object.freeze([-520, 470] as const),
  Object.freeze([-520, -470] as const),
  Object.freeze([-504, -504] as const),
]);

const RAW_VERIFIED_CAMPUS_LANDMARKS: readonly VerifiedLandmark[] = [
  {
    id: "lm_nust_central_library",
    buildingId: "bld_1056118368",
    displayName: "NUST Central Library",
    shortName: "Central Library",
    acronym: "CL",
    aliases: ["NUST Central Library", "Central Library", "CL", "Library", "Scholars Avenue Library"],
    category: "library",
    position: [178.701, 0, 311.204],
    entrancePosition: [212.425, 0, 311.204],
    sourceUrl: "https://nust.edu.pk/campus-life/campus-facilities/central-library/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_columns",
    priority: 1,
    description: "Flagship NUST H-12 central research library and study hub along Scholars Avenue.",
  },
  {
    id: "lm_jinnah_auditorium",
    buildingId: "bld_209836876",
    displayName: "Jinnah Auditorium",
    shortName: "Jinnah Auditorium",
    acronym: "JA",
    aliases: ["Jinnah Auditorium", "NUST Auditorium", "JA", "Main Auditorium"],
    category: "auditorium",
    position: [255.283, 0, 174.647],
    entrancePosition: [216.043, 0, 174.647],
    sourceUrl: "https://nust.edu.pk/about-us/campuses/islamabad-campus/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_columns",
    priority: 1,
    description: "Main ceremonial and convocation auditorium on the central Scholars Avenue spine.",
  },
  {
    id: "lm_seecs",
    buildingId: "bld_661630148",
    displayName: "School of Electrical Engineering and Computer Science",
    shortName: "SEECS",
    acronym: "SEECS",
    aliases: [
      "SEECS",
      "School of Electrical Engineering and Computer Science",
      "SEECS UG Block",
      "SEECS PG Block",
      "SEECS Faculty Block",
      "Electrical Engineering",
      "Computer Science",
    ],
    category: "school",
    position: [-24.862, 0, 286.233],
    entrancePosition: [-24.862, 0, 312.926],
    sourceUrl: "https://seecs.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 1,
    description: "School of Electrical Engineering and Computer Science (UG, PG, and Faculty blocks).",
  },
  {
    id: "lm_sns",
    buildingId: "bld_1359812880",
    displayName: "School of Natural Sciences",
    shortName: "SNS",
    acronym: "SNS",
    aliases: ["SNS", "School of Natural Sciences", "SNS New Building", "Natural Sciences"],
    category: "school",
    position: [355.983, 0, -418.778],
    entrancePosition: [355.983, 0, -382.412],
    sourceUrl: "https://sns.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 1,
    description: "School of Natural Sciences housing physics, chemistry, and mathematics departments.",
  },
  {
    id: "lm_scee",
    buildingId: "bld_209189592",
    displayName: "School of Civil and Environmental Engineering",
    shortName: "SCEE (NICE)",
    acronym: "SCEE",
    aliases: [
      "SCEE",
      "School of Civil and Environmental Engineering",
      "NICE",
      "NUST Institute of Civil Engineering",
      "Civil Engineering",
    ],
    category: "school",
    position: [-501.935, 0, 452.984],
    entrancePosition: [-501.935, 0, 403.69],
    sourceUrl: "https://scee.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 1,
    description: "School of Civil and Environmental Engineering (NUST Institute of Civil Engineering wing).",
  },
  {
    id: "lm_scee_iese",
    buildingId: "bld_rel_16441515",
    displayName: "Institute of Environmental Sciences and Engineering",
    shortName: "IESE",
    acronym: "IESE",
    aliases: [
      "IESE",
      "SCEE IESE",
      "Institute of Environmental Sciences and Engineering",
      "Environmental Engineering",
    ],
    category: "school",
    position: [-59.486, 0, -342.317],
    entrancePosition: [-20.362, 0, -342.317],
    sourceUrl: "https://scee.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 2,
    description: "Institute of Environmental Sciences and Engineering constituent wing of SCEE.",
  },
  {
    id: "lm_igis",
    buildingId: "bld_1253900709",
    displayName: "Institute of Geographical Information Systems",
    shortName: "IGIS",
    acronym: "IGIS",
    aliases: [
      "IGIS",
      "Institute of Geographical Information Systems",
      "GIS Institute",
      "Geoinformatics",
    ],
    category: "school",
    position: [-201.354, 0, -21.521],
    entrancePosition: [-179.16, 0, -21.521],
    sourceUrl: "https://igis.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 2,
    description: "Institute of Geographical Information Systems along IGIS Road in central H-12.",
  },
  {
    id: "lm_nbs",
    buildingId: "bld_rel_16441514",
    displayName: "NUST Business School",
    shortName: "NBS",
    acronym: "NBS",
    aliases: ["NBS", "NUST Business School", "Business School"],
    category: "school",
    position: [72.458, 0, 82.567],
    entrancePosition: [72.458, 0, 9.339],
    sourceUrl: "https://nbs.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_columns",
    priority: 1,
    description: "NUST Business School courtyard academic complex beside NBS Lawn and Scholars Avenue.",
  },
  {
    id: "lm_smme",
    buildingId: "bld_authored_smme",
    displayName: "School of Mechanical and Manufacturing Engineering",
    shortName: "SMME",
    acronym: "SMME",
    aliases: [
      "SMME",
      "School of Mechanical and Manufacturing Engineering",
      "Mechanical Engineering",
      "Manufacturing Engineering",
    ],
    category: "school",
    position: [325, 0, -330],
    entrancePosition: [351, 0, -330],
    sourceUrl: "https://smme.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "authored_game_placement",
    modelId: "quat_shop_balcony",
    priority: 1,
    description:
      "Campus-inspired placement for School of Mechanical and Manufacturing Engineering in the north-eastern engineering quad.",
  },
  {
    id: "lm_scme",
    buildingId: "bld_1035942966",
    displayName: "School of Chemical and Materials Engineering",
    shortName: "SCME",
    acronym: "SCME",
    aliases: [
      "SCME",
      "School of Chemical and Materials Engineering",
      "Chemical Engineering",
      "Materials Engineering",
    ],
    category: "school",
    position: [243.747, 0, -475.486],
    entrancePosition: [243.747, 0, -438.918],
    sourceUrl: "https://scme.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 2,
    description: "School of Chemical and Materials Engineering on the northern engineering corridor.",
  },
  {
    id: "lm_sada",
    buildingId: "bld_738027653",
    displayName: "School of Art, Design and Architecture",
    shortName: "SADA",
    acronym: "SADA",
    aliases: [
      "SADA",
      "School of Art, Design and Architecture",
      "School of Art Design and Architecture",
      "Architecture School",
    ],
    category: "school",
    position: [-153.457, 0, -133.596],
    entrancePosition: [-153.457, 0, -174.151],
    sourceUrl: "https://sada.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_columns",
    priority: 1,
    description: "School of Art, Design and Architecture studio complex near Concordia 1.",
  },
  {
    id: "lm_s3h",
    buildingId: "bld_536942055",
    displayName: "School of Social Sciences and Humanities",
    shortName: "S3H",
    acronym: "S3H",
    aliases: [
      "S3H",
      "School of Social Sciences and Humanities",
      "Social Sciences",
      "Humanities",
    ],
    category: "school",
    position: [226.237, 0, 52.861],
    entrancePosition: [197.638, 0, 52.861],
    sourceUrl: "https://s3h.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 1,
    description: "School of Social Sciences and Humanities along the central Scholars Avenue corridor.",
  },
  {
    id: "lm_asab",
    buildingId: "bld_208827279",
    displayName: "Atta-ur-Rahman School of Applied Biosciences",
    shortName: "ASAB",
    acronym: "ASAB",
    aliases: [
      "ASAB",
      "Atta-ur-Rahman School of Applied Biosciences",
      "Atta ur Rahman School of Applied Biosciences",
      "Applied Biosciences",
    ],
    category: "school",
    position: [-241.096, 0, -179.395],
    entrancePosition: [-241.096, 0, -217.951],
    sourceUrl: "https://asab.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 2,
    description: "Atta-ur-Rahman School of Applied Biosciences in the northwest research precinct.",
  },
  {
    id: "lm_nshs",
    buildingId: "bld_1150520234",
    displayName: "NUST School of Health Sciences",
    shortName: "NSHS",
    acronym: "NSHS",
    aliases: [
      "NSHS",
      "NUST School of Health Sciences",
      "School of Health Sciences",
      "Health Sciences",
    ],
    category: "school",
    position: [419.794, 0, -371.544],
    entrancePosition: [419.794, 0, -326.503],
    sourceUrl: "https://nshs.nust.edu.pk/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 1,
    description: "NUST School of Health Sciences academic complex on the northeastern campus link road.",
  },
  {
    id: "lm_concordia_1",
    buildingId: "bld_208966900",
    displayName: "Concordia 1",
    shortName: "Concordia 1",
    acronym: "C1",
    aliases: ["Concordia 1", "Concordia-1", "C1", "Concordia One"],
    category: "dining",
    position: [-21.792, 0, -189.028],
    entrancePosition: [-49.708, 0, -189.028],
    sourceUrl: "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_cafe_sign",
    priority: 1,
    description: "Concordia 1 student dining hall, cafeteria, and central meeting hub.",
  },
  {
    id: "lm_concordia_2",
    buildingId: "bld_209650351",
    displayName: "Concordia 2",
    shortName: "Concordia 2",
    acronym: "C2",
    aliases: ["Concordia 2", "Concordia-2", "C2", "Concordia Two"],
    category: "dining",
    position: [-224.723, 0, 196.518],
    entrancePosition: [-224.723, 0, 222.008],
    sourceUrl: "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_cafe_sign",
    priority: 1,
    description: "Concordia 2 western campus student dining court and social hub.",
  },
  {
    id: "lm_central_library_cafe",
    buildingId: "bld_670473305",
    displayName: "Central Library Cafe",
    shortName: "Library Cafe",
    acronym: "CLC",
    aliases: ["Central Library Cafe", "Library Cafe", "CLC"],
    category: "dining",
    position: [110.773, 0, 332.365],
    entrancePosition: [126.26, 0, 332.365],
    sourceUrl: "https://nust.edu.pk/campus-life/campus-facilities/cafeterias/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_cafe_sign",
    priority: 3,
    description: "Student courtyard cafe adjacent to NUST Central Library and SEECS.",
  },
  {
    id: "lm_sports_complex",
    buildingId: "bld_209832837",
    displayName: "Sports Complex",
    shortName: "Sports Complex",
    acronym: "SPX",
    aliases: [
      "Sports Complex",
      "NUST Sports Complex",
      "SPX",
      "Gymnasium",
      "NUST Old Gym",
      "Swimming Pool",
    ],
    category: "sports",
    position: [251.398, 0, -8.917],
    entrancePosition: [286.206, 0, -8.917],
    sourceUrl: "https://nust.edu.pk/campus-life/sports/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_balcony",
    priority: 1,
    description: "NUST H-12 athletic gymnasium, courts, and campus sports complex.",
  },
  {
    id: "lm_nust_medical_centre",
    buildingId: "bld_authored_medical_centre",
    displayName: "NUST Medical Centre",
    shortName: "Medical Centre",
    acronym: "NMC",
    aliases: [
      "NUST Medical Centre",
      "Medical Centre",
      "Medical Center",
      "NUST Medical Center",
      "NMC",
      "Campus Health Centre",
    ],
    category: "health",
    position: [245, 0, 405],
    entrancePosition: [245, 0, 423],
    sourceUrl: "https://nust.edu.pk/campus-life/campus-facilities/medical-centre/",
    confidence: "verified_public_reference",
    authoringStatus: "authored_game_placement",
    modelId: "quat_shop_balcony",
    priority: 1,
    description:
      "Campus-inspired placement for NUST Medical Centre serving the central civic and sports corridor.",
  },
  {
    id: "lm_nust_main_office",
    buildingId: "bld_209141896",
    displayName: "NUST Main Office",
    shortName: "Main Office",
    acronym: "NMO",
    aliases: ["NUST Main Office", "Main Office", "NMO", "Central Administration"],
    category: "civic",
    position: [239.26, 0, 251.831],
    entrancePosition: [205.823, 0, 251.831],
    sourceUrl: "https://nust.edu.pk/about-us/",
    confidence: "verified_public_reference",
    authoringStatus: "osm_inspired_footprint",
    modelId: "quat_shop_columns",
    priority: 1,
    description: "NUST Main Office flagship administrative building on Scholars Avenue.",
  },
];

/** Authoritative validated catalog of all verified official public NUST H-12 landmarks (M12-T01..T04). */
export const VERIFIED_CAMPUS_LANDMARKS: readonly VerifiedLandmark[] = Object.freeze(
  RAW_VERIFIED_CAMPUS_LANDMARKS.map((entry) => Object.freeze(VerifiedLandmarkSchema.parse(entry)))
);

const LANDMARK_BY_ID = new Map<string, VerifiedLandmark>(
  VERIFIED_CAMPUS_LANDMARKS.map((lm) => [lm.id, lm])
);
const LANDMARK_BY_BUILDING_ID = new Map<string, VerifiedLandmark>(
  VERIFIED_CAMPUS_LANDMARKS.map((lm) => [lm.buildingId, lm])
);
const LANDMARK_BY_ACRONYM = new Map<string, VerifiedLandmark>(
  VERIFIED_CAMPUS_LANDMARKS.map((lm) => [lm.acronym.toUpperCase(), lm])
);

function normalizeQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\u2013\u2014\-_,./()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const EXPLICIT_AMBIGUOUS_QUERIES: Readonly<
  Record<string, { readonly reason: string; readonly candidates: readonly string[] }>
> = Object.freeze({
  ns: {
    reason:
      'Ambiguous query "NS" matches multiple official NUST schools (SNS, NSHS, NBS). Specify an exact school acronym instead of guessing.',
    candidates: ["SNS", "NSHS", "NBS"],
  },
  concordia: {
    reason:
      'Ambiguous query "Concordia" matches multiple student dining hubs (Concordia 1, Concordia 2). Specify "Concordia 1" or "Concordia 2".',
    candidates: ["C1", "C2"],
  },
});

export function getVerifiedLandmarkById(id: string): VerifiedLandmark | undefined {
  return LANDMARK_BY_ID.get(id);
}

export function getVerifiedLandmarkByBuildingId(buildingId: string): VerifiedLandmark | undefined {
  return LANDMARK_BY_BUILDING_ID.get(buildingId);
}

/**
 * Deterministically resolves a player or map landmark query against verified official NUST H-12 landmarks.
 * Explicitly flags ambiguous queries such as "NS" without silently guessing (M12-T03) and returns
 * UNVERIFIED_LOCATION_LABEL when unmatched.
 */
export function resolveLandmarkQuery(query: string): LandmarkSearchResult {
  const normalized = normalizeQuery(query);
  if (!normalized) {
    return {
      status: "not_found",
      query,
      fallbackLabel: UNVERIFIED_LOCATION_LABEL,
    };
  }

  const explicitAmbiguous = EXPLICIT_AMBIGUOUS_QUERIES[normalized];
  if (explicitAmbiguous) {
    const candidateLandmarks = explicitAmbiguous.candidates
      .map((code) => LANDMARK_BY_ACRONYM.get(code.toUpperCase()))
      .filter((lm): lm is VerifiedLandmark => lm !== undefined);
    return {
      status: "ambiguous",
      query,
      reason: explicitAmbiguous.reason,
      candidates: [...explicitAmbiguous.candidates],
      candidateLandmarks,
      fallbackLabel: UNVERIFIED_LOCATION_LABEL,
    };
  }

  // 1. Exact ID match
  const exactId = VERIFIED_CAMPUS_LANDMARKS.filter((lm) => normalizeQuery(lm.id) === normalized);
  if (exactId.length === 1) {
    const lm = exactId[0]!;
    return { status: "found", query, matchKind: "exact_id", landmark: lm, label: lm.displayName };
  }

  // 2. Exact acronym match
  const exactAcronym = VERIFIED_CAMPUS_LANDMARKS.filter(
    (lm) => normalizeQuery(lm.acronym) === normalized
  );
  if (exactAcronym.length === 1) {
    const lm = exactAcronym[0]!;
    return {
      status: "found",
      query,
      matchKind: "exact_acronym",
      landmark: lm,
      label: lm.displayName,
    };
  }
  if (exactAcronym.length > 1) {
    return {
      status: "ambiguous",
      query,
      reason: `Ambiguous acronym "${query}" matched multiple verified landmarks.`,
      candidates: exactAcronym.map((lm) => lm.acronym),
      candidateLandmarks: exactAcronym,
      fallbackLabel: UNVERIFIED_LOCATION_LABEL,
    };
  }

  // 3. Exact displayName or shortName match
  const exactName = VERIFIED_CAMPUS_LANDMARKS.filter(
    (lm) => normalizeQuery(lm.displayName) === normalized || normalizeQuery(lm.shortName) === normalized
  );
  if (exactName.length === 1) {
    const lm = exactName[0]!;
    return { status: "found", query, matchKind: "exact_name", landmark: lm, label: lm.displayName };
  }
  if (exactName.length > 1) {
    return {
      status: "ambiguous",
      query,
      reason: `Ambiguous name "${query}" matched multiple verified landmarks.`,
      candidates: exactName.map((lm) => lm.acronym),
      candidateLandmarks: exactName,
      fallbackLabel: UNVERIFIED_LOCATION_LABEL,
    };
  }

  // 4. Exact alias match
  const exactAlias = VERIFIED_CAMPUS_LANDMARKS.filter((lm) =>
    lm.aliases.some((alias) => normalizeQuery(alias) === normalized)
  );
  if (exactAlias.length === 1) {
    const lm = exactAlias[0]!;
    return { status: "found", query, matchKind: "exact_alias", landmark: lm, label: lm.displayName };
  }
  if (exactAlias.length > 1) {
    return {
      status: "ambiguous",
      query,
      reason: `Ambiguous alias "${query}" matched multiple verified landmarks.`,
      candidates: exactAlias.map((lm) => lm.acronym),
      candidateLandmarks: exactAlias,
      fallbackLabel: UNVERIFIED_LOCATION_LABEL,
    };
  }

  // 5. Substring match (deterministic; flags ambiguity whenever multiple verified landmarks match)
  if (normalized.length >= 2) {
    const partial = VERIFIED_CAMPUS_LANDMARKS.filter((lm) => {
      if (
        normalizeQuery(lm.displayName).includes(normalized) ||
        normalizeQuery(lm.shortName).includes(normalized) ||
        normalizeQuery(lm.acronym).includes(normalized)
      ) {
        return true;
      }
      return lm.aliases.some((alias) => normalizeQuery(alias).includes(normalized));
    });

    if (partial.length === 1) {
      const lm = partial[0]!;
      return {
        status: "found",
        query,
        matchKind: "substring",
        landmark: lm,
        label: lm.displayName,
      };
    }
    if (partial.length > 1) {
      return {
        status: "ambiguous",
        query,
        reason: `Ambiguous query "${query}" matched ${partial.length} verified landmarks; specify a more precise name or acronym.`,
        candidates: partial.map((lm) => lm.acronym),
        candidateLandmarks: partial,
        fallbackLabel: UNVERIFIED_LOCATION_LABEL,
      };
    }
  }

  return {
    status: "not_found",
    query,
    fallbackLabel: UNVERIFIED_LOCATION_LABEL,
  };
}

/**
 * Finds the nearest verified NUST H-12 landmark within maxRadiusM (default: 120 m).
 * Returns UNVERIFIED_LOCATION_LABEL when outside radius or given non-finite coordinates.
 */
export function findNearestVerifiedLandmark(
  x: number,
  z: number,
  maxRadiusM = 120
): NearestLandmarkResult {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(maxRadiusM) || maxRadiusM < 0) {
    return {
      landmark: null,
      distanceM: Infinity,
      label: UNVERIFIED_LOCATION_LABEL,
    };
  }

  let best: VerifiedLandmark | null = null;
  let bestDist = Infinity;

  for (const lm of VERIFIED_CAMPUS_LANDMARKS) {
    const dist = Math.hypot(lm.position[0] - x, lm.position[2] - z);
    if (dist > maxRadiusM) continue;
    if (
      best === null ||
      dist < bestDist - 1e-6 ||
      (Math.abs(dist - bestDist) <= 1e-6 &&
        (lm.priority < best.priority || (lm.priority === best.priority && lm.id < best.id)))
    ) {
      best = lm;
      bestDist = dist;
    }
  }

  if (!best) {
    return {
      landmark: null,
      distanceM: Infinity,
      label: UNVERIFIED_LOCATION_LABEL,
    };
  }

  return {
    landmark: best,
    distanceM: bestDist,
    label: best.displayName,
  };
}

function closestPointOnSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; dist: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  const t = lenSq <= 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + t * abx;
  const cz = az + t * abz;
  return { x: cx, z: cz, dist: Math.hypot(px - cx, pz - cz) };
}

/** Tests whether local metric coordinate (x, z) lies inside or on FINITE_CAMPUS_POLYGON. */
export function isPointInsideCampusPolygon(x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;

  const poly = FINITE_CAMPUS_POLYGON;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;

    // On-edge tolerance counts as inside the closed boundary
    if (closestPointOnSegment2D(x, z, xj, zj, xi, zi).dist <= 1e-9) {
      return true;
    }

    const intersects = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function computeSafeReturnPoint(closestX: number, closestZ: number): [number, number] {
  const distToOrigin = Math.hypot(closestX, closestZ);
  if (distToOrigin <= 1e-6) {
    return [0, 0];
  }
  const inset = Math.min(BOUNDARY_RETURN_INSET_M, distToOrigin);
  const scale = (distToOrigin - inset) / distToOrigin;
  return [Number((closestX * scale).toFixed(3)), Number((closestZ * scale).toFixed(3))];
}

/**
 * Evaluates a local (x, z) coordinate against the finite 12-vertex Sector H-12 campus boundary (M11-T01, M11-T02).
 * Returns status ("inside" | "warning_band" | "outside"), signed distance to the nearest boundary edge,
 * a guaranteed in-bounds interior returnPoint, and an optional warningMessage.
 */
export function evaluateCampusBoundary(x: number, z: number): CampusBoundaryResult {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return {
      status: "outside",
      distanceToEdgeM: -Infinity,
      returnPoint: [0, 0],
      warningMessage: "Invalid coordinate outside Sector H-12 campus perimeter. Returning to campus center.",
    };
  }

  const poly = FINITE_CAMPUS_POLYGON;
  let nearestEdgeDist = Infinity;
  let nearestEdgeX = 0;
  let nearestEdgeZ = 0;

  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i]!;
    const [bx, bz] = poly[(i + 1) % poly.length]!;
    const hit = closestPointOnSegment2D(x, z, ax, az, bx, bz);
    if (hit.dist < nearestEdgeDist) {
      nearestEdgeDist = hit.dist;
      nearestEdgeX = hit.x;
      nearestEdgeZ = hit.z;
    }
  }

  const inside = isPointInsideCampusPolygon(x, z);
  if (!inside) {
    return {
      status: "outside",
      distanceToEdgeM: -nearestEdgeDist,
      returnPoint: computeSafeReturnPoint(nearestEdgeX, nearestEdgeZ),
      warningMessage:
        "You have reached the Sector H-12 campus boundary. Returning to the campus perimeter.",
    };
  }

  if (nearestEdgeDist <= FINITE_CAMPUS_WARNING_MARGIN_M) {
    return {
      status: "warning_band",
      distanceToEdgeM: nearestEdgeDist,
      returnPoint: computeSafeReturnPoint(nearestEdgeX, nearestEdgeZ),
      warningMessage:
        "Approaching the Sector H-12 campus boundary — head back toward central campus roads.",
    };
  }

  return {
    status: "inside",
    distanceToEdgeM: nearestEdgeDist,
    returnPoint: [x, z],
    warningMessage: null,
  };
}

/**
 * Projects a local metric world coordinate (x, z) to normalized [0..1] minimap coordinates (M11-T04).
 * u = 0 is West (minX), u = 1 is East (maxX); v = 0 is North (minZ / -Z), v = 1 is South (maxZ / +Z).
 */
export function worldToMapNorm(
  x: number,
  z: number,
  bounds: Readonly<BBox2D> = FINITE_CAMPUS_BOUNDS
): MapNormCoord {
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  return {
    u: (x - bounds.minX) / width,
    v: (z - bounds.minZ) / depth,
  };
}

/**
 * Unprojects a normalized minimap coordinate (u, v) back to local metric world coordinates [x, z] (M11-T04).
 */
export function mapNormToWorld(
  u: number,
  v: number,
  bounds: Readonly<BBox2D> = FINITE_CAMPUS_BOUNDS
): [number, number] {
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  return [bounds.minX + u * width, bounds.minZ + v * depth];
}
