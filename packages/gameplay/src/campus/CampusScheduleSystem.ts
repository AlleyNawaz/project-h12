/**
 * Deterministic simulation-time adult student daily-life, routing, avoidance,
 * cafeteria seat reservation, rain sheltering, and LOD continuity scheduler
 * for the NUST Sector H-12 campus spine.
 *
 * Pure TypeScript with zero Three.js or DOM dependencies.
 */

export type CampusAnchorKind =
  | "academic_commons"
  | "library_frontage"
  | "cafeteria_courtyard"
  | "society_plaza"
  | "sports_lawn"
  | "transit_stop"
  | "rain_shelter";

export type StudentActivity =
  | "commuting"
  | "class_change"
  | "lecture_dwell"
  | "library_study"
  | "cafeteria_queue"
  | "cafeteria_seated"
  | "society_noticeboard"
  | "sports_pickup"
  | "sheltering_rain"
  | "conversing"
  | "yielding";

export type ScheduleWindowId =
  | "morning_commute"
  | "morning_lectures"
  | "lunch_rush"
  | "afternoon_campus"
  | "golden_hour_promenade"
  | "quiet_evening";

export type StudentLodTier = "near" | "mid" | "offscreen";

export type StudentModelKey =
  | "man_casual"
  | "woman_casual"
  | "man_suit"
  | "woman_suit"
  | "man_casual2"
  | "woman_formal"
  | "man_adventurer"
  | "woman_adventurer";

export interface CafeteriaSeatSpot {
  readonly seatId: string;
  readonly position: readonly [number, number];
  readonly facingYawRad: number;
}

export interface CampusActivityAnchor {
  readonly id: string;
  readonly kind: CampusAnchorKind;
  readonly label: string;
  readonly position: readonly [number, number];
  readonly radiusM: number;
  readonly isCovered: boolean;
  readonly entranceThresholdOnly?: boolean;
  readonly queueSlots?: readonly (readonly [number, number])[];
  readonly seatSpots?: readonly CafeteriaSeatSpot[];
}

export interface CampusCircleObstacle {
  readonly kind: "circle";
  readonly id: string;
  readonly center: readonly [number, number];
  readonly radiusM: number;
}

export interface CampusBoxObstacle {
  readonly kind: "box";
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export type CampusObstacle = CampusCircleObstacle | CampusBoxObstacle;

export interface ActiveTrafficSample {
  readonly position: readonly [number, number];
  readonly velocity?: readonly [number, number];
}

export type TrafficInputPoint = readonly [number, number] | ActiveTrafficSample;

export interface CampusStudentAgent {
  readonly id: string;
  readonly name: string;
  readonly age: number;
  readonly hometown: string;
  readonly isExchangeStudent: boolean;
  readonly heightScale: number;
  readonly academicSchool: string;
  readonly modelKey: StudentModelKey;
  readonly outfitStyle: string;
  readonly socialGroupId: string;
  position: [number, number];
  yawRad: number;
  gazeYawRad: number;
  speedMs: number;
  activity: StudentActivity;
  scheduleWindow: ScheduleWindowId;
  destination: [number, number];
  waypoints: Array<[number, number]>;
  seatReservationId: string | null;
  lodTier: StudentLodTier;
  blockedDurationSec: number;
  stuckReplanCount: number;
  lastGreetingAtSimSec: number;
  greetingCooldownSec: number;
  entranceFadeAlpha: number;
  targetAnchorId: string;
  partnerAgentId?: string | null;
  gazeCooldownSec?: number;
  attentionDurationSec?: number;
  readonly peacefulOnly: true;
}

export interface StudentGreetingEvent {
  readonly agentId: string;
  readonly agentName: string;
  readonly greetingLine: string;
  readonly simTimeSec: number;
  readonly position: readonly [number, number];
}

export interface StuckRecoveryEvent {
  readonly agentId: string;
  readonly simTimeSec: number;
  readonly blockedPosition: readonly [number, number];
  readonly previousDestination: readonly [number, number];
  readonly fallbackWaypoint: readonly [number, number];
  readonly blockedDurationSec: number;
  readonly replanCount: number;
  readonly reason: "obstacle_blocked" | "crowd_deadlock" | "navigation_stall";
}

export interface CampusStepInput {
  readonly timeOfDayHours: number;
  readonly rainIntensity: number;
  readonly playerPos: readonly [number, number];
  readonly activeTrafficPositions?: readonly TrafficInputPoint[];
  readonly obstacles?: readonly CampusObstacle[];
  readonly onGreeting?: (event: StudentGreetingEvent) => void;
}

export interface CampusStepResult {
  readonly simTimeSec: number;
  readonly scheduleWindow: ScheduleWindowId;
  readonly raining: boolean;
  readonly greetings: readonly StudentGreetingEvent[];
  readonly stuckEvents: readonly StuckRecoveryEvent[];
  readonly agents: readonly CampusStudentAgent[];
}

export interface CampusSpineSummary {
  readonly visibleCount: number;
  readonly distinctActivities: number;
  readonly activityCounts: Readonly<Partial<Record<StudentActivity, number>>>;
  readonly shelteringCount: number;
  readonly stuckReplanTotal: number;
}

export interface CampusFocalSightlineSummary {
  readonly origin: readonly [number, number];
  readonly radiusM: number;
  readonly activeLimit: number;
  readonly activeWindow: ScheduleWindowId;
  readonly nearbyCount: number;
  readonly distinctActivities: number;
  readonly activityCounts: Readonly<Partial<Record<StudentActivity, number>>>;
  readonly fadeHiddenCount: number;
  readonly shelteringCount: number;
  readonly nearbyAgentIds: readonly string[];
}

export interface CampusScheduleSystemOptions {
  readonly initialTimeOfDayHours?: number;
  readonly initialRainIntensity?: number;
  readonly initialPlayerPos?: readonly [number, number];
  readonly obstacles?: readonly CampusObstacle[];
}

export const CAMPUS_SPINE_BOUNDS = {
  minX: 160,
  maxX: 270,
  minZ: -170,
  maxZ: 340,
} as const;

export const RAIN_SHELTER_THRESHOLD = 0.45;
export const RAIN_RESUME_THRESHOLD = 0.35;
export const PLAYER_PERSONAL_SPACING_M = 1.35;
export const PLAYER_SOFT_AVOID_RADIUS_M = 2.45;
export const PLAYER_GAZE_RANGE_M = 3.5;
export const PLAYER_GAZE_ATTENTION_DURATION_SEC = 2.5;
export const PLAYER_GAZE_COOLDOWN_SEC = 10.0;
export const DEFAULT_GREETING_COOLDOWN_SEC = 24.0;
export const STUCK_MIN_ADVANCE_M = 0.25;
export const STUCK_RECOVERY_THRESHOLD_SEC = 10.0;
export const LOD_NEAR_RADIUS_M = 65.0;
export const LOD_MID_RADIUS_M = 160.0;
export const MAX_STUCK_LOG_ENTRIES = 64;

const AGENT_COLLISION_RADIUS_M = 0.35;
const WAYPOINT_ARRIVAL_RADIUS_M = 0.55;
const TRAFFIC_YIELD_RADIUS_M = 5.5;
const MUTUAL_YIELD_RADIUS_M = 1.15;
const MUTUAL_PASS_RADIUS_M = 1.9;
const MAX_WALK_SPEED_MS = 1.95;

export const CAFETERIA_SEAT_SPOTS: readonly CafeteriaSeatSpot[] = [
  { seatId: "cafe_seat_01", position: [212.94, 332.12], facingYawRad: 2.72 },
  { seatId: "cafe_seat_02", position: [213.52, 330.8], facingYawRad: -0.42 },
  { seatId: "cafe_seat_03", position: [211.25, 331.37], facingYawRad: 2.72 },
  { seatId: "cafe_seat_04", position: [211.83, 330.05], facingYawRad: -0.42 },
  { seatId: "cafe_seat_05", position: [209.56, 330.61], facingYawRad: 2.72 },
  { seatId: "cafe_seat_06", position: [210.14, 329.3], facingYawRad: -0.42 },
];

export const CAFETERIA_QUEUE_SLOTS: readonly (readonly [number, number])[] = [
  [206.4, 325.0],
  [207.8, 325.4],
  [209.2, 325.8],
  [210.6, 326.2],
  [212.0, 326.6],
  [213.4, 327.0],
  [214.8, 327.4],
  [216.2, 327.8],
];

export const CAMPUS_ACTIVITY_ANCHORS: readonly CampusActivityAnchor[] = [
  {
    id: "anchor_academic_kc",
    kind: "academic_commons",
    label: "NUST Central Library Entrance",
    position: [214, 306],
    radiusM: 4.5,
    isCovered: false,
    entranceThresholdOnly: true,
  },
  {
    id: "anchor_academic_ch",
    kind: "academic_commons",
    label: "NUST Main Office Entrance",
    position: [222, 256],
    radiusM: 4.5,
    isCovered: false,
    entranceThresholdOnly: true,
  },
  {
    id: "anchor_library_frontage",
    kind: "library_frontage",
    label: "NUST Central Library Shaded Study Steps",
    position: [204, 314],
    radiusM: 4.0,
    isCovered: false,
  },
  {
    id: "anchor_cafeteria_courtyard",
    kind: "cafeteria_courtyard",
    label: "Naveed Ansari Chai & Courtyard Canteen",
    position: [204, 325],
    radiusM: 5.5,
    isCovered: true,
    queueSlots: CAFETERIA_QUEUE_SLOTS,
    seatSpots: CAFETERIA_SEAT_SPOTS,
  },
  {
    id: "anchor_society_plaza",
    kind: "society_plaza",
    label: "NUST Central Library Society Plaza",
    position: [218, 310],
    radiusM: 4.5,
    isCovered: false,
  },
  {
    id: "anchor_sports_lawn",
    kind: "sports_lawn",
    label: "Sports Complex Lawn",
    position: [234, -4],
    radiusM: 8.5,
    isCovered: false,
  },
  {
    id: "anchor_transit_stop",
    kind: "transit_stop",
    label: "Jinnah Auditorium & Scholars Avenue Shuttle Stop",
    position: [212, 184],
    radiusM: 5.0,
    isCovered: false,
  },
  {
    id: "anchor_rain_shelter_civic",
    kind: "rain_shelter",
    label: "NUST Main Office Covered Colonnade",
    position: [222, 254],
    radiusM: 4.5,
    isCovered: true,
  },
  {
    id: "anchor_rain_shelter_canteen",
    kind: "rain_shelter",
    label: "Courtyard Canteen Awning",
    position: [203, 324],
    radiusM: 4.5,
    isCovered: true,
  },
  {
    id: "anchor_rain_shelter_west",
    kind: "rain_shelter",
    label: "Concordia 2 Colonnade Shelter",
    position: [-196, 198],
    radiusM: 4.5,
    isCovered: true,
  },
  {
    id: "anchor_arrival_promenade",
    kind: "society_plaza",
    label: "NUST Central Library Arrival Promenade",
    position: [218, 294],
    radiusM: 6.0,
    isCovered: false,
  },
  {
    id: "anchor_transit_plaza_chat",
    kind: "society_plaza",
    label: "Scholars Avenue Transit Plaza Courtyard",
    position: [229, 300],
    radiusM: 5.0,
    isCovered: false,
  },
  {
    id: "anchor_rain_shelter_commons",
    kind: "rain_shelter",
    label: "NUST Central Library Porch Overhang",
    position: [214, 304],
    radiusM: 4.5,
    isCovered: true,
  },
  {
    id: "anchor_seecs_courtyard",
    kind: "academic_commons",
    label: "SEECS Courtyard",
    position: [22, 276],
    radiusM: 5.0,
    isCovered: false,
  },
  {
    id: "anchor_sada_courtyard",
    kind: "academic_commons",
    label: "SADA Architecture Courtyard",
    position: [-128, -124],
    radiusM: 5.5,
    isCovered: false,
  },
  {
    id: "anchor_concordia_one",
    kind: "society_plaza",
    label: "Concordia 1 Dining Terrace",
    position: [-18, -158],
    radiusM: 5.5,
    isCovered: false,
  },
  {
    id: "anchor_medical_centre",
    kind: "transit_stop",
    label: "NUST Medical Centre Walkway",
    position: [218.5, 118],
    radiusM: 4.5,
    isCovered: false,
  },
];

const ANCHOR_BY_ID: ReadonlyMap<string, CampusActivityAnchor> = new Map(
  CAMPUS_ACTIVITY_ANCHORS.map((anchor) => [anchor.id, anchor])
);

const RAIN_SHELTER_ANCHORS: readonly CampusActivityAnchor[] =
  CAMPUS_ACTIVITY_ANCHORS.filter((anchor) => anchor.kind === "rain_shelter");

const MAX_STUDENTS_PER_RAIN_SHELTER = 8;

const RAIN_SHELTER_SLOT_OFFSETS: readonly (readonly [number, number])[] = [
  [-1.8, -1.2],
  [0.0, -1.4],
  [1.8, -1.2],
  [-2.4, 0.4],
  [-0.8, 0.2],
  [0.8, 0.2],
  [2.4, 0.4],
  [-1.8, 1.8],
  [0.0, 1.8],
  [1.8, 1.8],
  [-3.2, -0.6],
  [3.2, -0.6],
];

/**
 * Verified exterior spine waypoints used for smooth walkway routing and stuck recovery
 * without cutting through building interiors.
 */
const SPINE_FALLBACK_WAYPOINTS: readonly (readonly [number, number])[] = [
  [219, 316],
  [224, 310],
  [226, 298],
  [220, 292],
  [216, 274],
  [218, 252],
  [220, 232],
  [216, 210],
  [212, 188],
  [208, 322],
  [215, 329],
  [232, 314],
  [234, 18],
];

const GREETING_LINES: readonly string[] = [
  "Assalam-o-Alaikum! Good luck with lectures today.",
  "Salam! Heading over to NUST Central Library?",
  "Hey there, Naveed's fresh chai is on right now.",
  "Good morning! Scholars Avenue gets busy between lectures at SEECS and S3H.",
  "Salam! Are you checking out the society noticeboard?",
  "Hey! Watch the footpath bend near NUST Main Office and Jinnah Auditorium.",
  "Assalam-o-Alaikum! Nice breeze across NUST Sector H-12 today.",
  "Salam! See you around Concordia 1 or the Sports Complex later.",
];

export const STUDENT_HEIGHT_SCALE_RANGE = {
  min: 0.94,
  max: 1.07,
} as const;

interface StudentRosterTemplate {
  readonly id: string;
  readonly name: string;
  readonly age: number;
  readonly hometown: string;
  readonly isExchangeStudent: boolean;
  readonly heightScale: number;
  readonly academicSchool: string;
  readonly modelKey: StudentModelKey;
  readonly outfitStyle: string;
  readonly socialGroupId: string;
  readonly baseWalkSpeedMs: number;
  readonly greetingCooldownSec: number;
}

const STUDENT_ROSTER: readonly StudentRosterTemplate[] = [
  { id: "stu_01", name: "Maham Farooq", age: 21, hometown: "Lahore", isExchangeStudent: false, heightScale: 0.96, academicSchool: "SEECS", modelKey: "woman_casual", outfitStyle: "linen_kameez_dupatta", socialGroupId: "grp_robotics", baseWalkSpeedMs: 1.38, greetingCooldownSec: 22 },
  { id: "stu_02", name: "Farid Hakim", age: 22, hometown: "Kuala Lumpur", isExchangeStudent: true, heightScale: 1.04, academicSchool: "SEECS", modelKey: "man_casual", outfitStyle: "batik_collar_shirt_chinos", socialGroupId: "grp_robotics", baseWalkSpeedMs: 1.44, greetingCooldownSec: 24 },
  { id: "stu_03", name: "Wanjiku Kamau", age: 21, hometown: "Nairobi", isExchangeStudent: true, heightScale: 1.01, academicSchool: "SADA", modelKey: "woman_formal", outfitStyle: "studio_tunic_trousers", socialGroupId: "grp_robotics", baseWalkSpeedMs: 1.32, greetingCooldownSec: 23 },
  { id: "stu_04", name: "Usman Javed", age: 23, hometown: "Peshawar", isExchangeStudent: false, heightScale: 1.06, academicSchool: "SMME", modelKey: "man_casual2", outfitStyle: "polo_tapered_chinos", socialGroupId: "grp_robotics", baseWalkSpeedMs: 1.48, greetingCooldownSec: 25 },
  { id: "stu_05", name: "Gulalai Afridi", age: 19, hometown: "Quetta", isExchangeStudent: false, heightScale: 0.95, academicSchool: "SADA", modelKey: "woman_adventurer", outfitStyle: "campus_cardigan_jeans", socialGroupId: "grp_architecture", baseWalkSpeedMs: 1.36, greetingCooldownSec: 22 },
  { id: "stu_06", name: "Kerem Yilmaz", age: 24, hometown: "Ankara", isExchangeStudent: true, heightScale: 1.05, academicSchool: "SADA", modelKey: "man_suit", outfitStyle: "studio_overshirt_chinos", socialGroupId: "grp_architecture", baseWalkSpeedMs: 1.41, greetingCooldownSec: 26 },
  { id: "stu_07", name: "Laiba Nadeem", age: 21, hometown: "Karachi", isExchangeStudent: false, heightScale: 0.98, academicSchool: "NBS", modelKey: "woman_suit", outfitStyle: "society_blazer_casual", socialGroupId: "grp_architecture", baseWalkSpeedMs: 1.34, greetingCooldownSec: 24 },
  { id: "stu_08", name: "Farhan Saleem", age: 22, hometown: "Gilgit", isExchangeStudent: false, heightScale: 1.07, academicSchool: "SCEE", modelKey: "man_adventurer", outfitStyle: "campus_hoodie_denim", socialGroupId: "grp_architecture", baseWalkSpeedMs: 1.5, greetingCooldownSec: 22 },
  { id: "stu_09", name: "Nadia Waheed", age: 25, hometown: "Multan", isExchangeStudent: false, heightScale: 0.94, academicSchool: "S3H", modelKey: "woman_casual", outfitStyle: "light_shawl_kurti", socialGroupId: "grp_debate", baseWalkSpeedMs: 1.3, greetingCooldownSec: 25 },
  { id: "stu_10", name: "Hamza Iqbal", age: 20, hometown: "Islamabad", isExchangeStudent: false, heightScale: 1.02, academicSchool: "SNS", modelKey: "man_casual", outfitStyle: "cotton_kurta_chinos", socialGroupId: "grp_debate", baseWalkSpeedMs: 1.42, greetingCooldownSec: 23 },
  { id: "stu_11", name: "Nimra Aziz", age: 23, hometown: "Rawalpindi", isExchangeStudent: false, heightScale: 0.97, academicSchool: "NBS", modelKey: "woman_formal", outfitStyle: "embroidered_kurti_jeans", socialGroupId: "grp_debate", baseWalkSpeedMs: 1.28, greetingCooldownSec: 24 },
  { id: "stu_12", name: "Taimoor Hassan", age: 22, hometown: "Lahore", isExchangeStudent: false, heightScale: 1.06, academicSchool: "SCME", modelKey: "man_casual2", outfitStyle: "oxford_shirt_trousers", socialGroupId: "grp_debate", baseWalkSpeedMs: 1.45, greetingCooldownSec: 27 },
  { id: "stu_13", name: "Leila Al-Mansoor", age: 21, hometown: "Amman", isExchangeStudent: true, heightScale: 0.99, academicSchool: "S3H", modelKey: "woman_suit", outfitStyle: "linen_kameez_shawl", socialGroupId: "grp_study_circle", baseWalkSpeedMs: 1.31, greetingCooldownSec: 22 },
  { id: "stu_14", name: "Omer Aslam", age: 26, hometown: "Faisalabad", isExchangeStudent: false, heightScale: 1.05, academicSchool: "IGIS", modelKey: "man_suit", outfitStyle: "postgrad_jacket_chinos", socialGroupId: "grp_study_circle", baseWalkSpeedMs: 1.37, greetingCooldownSec: 24 },
  { id: "stu_15", name: "Kinza Bashir", age: 19, hometown: "Karachi", isExchangeStudent: false, heightScale: 0.95, academicSchool: "ASAB", modelKey: "woman_casual", outfitStyle: "pastel_kurti_dupatta", socialGroupId: "grp_study_circle", baseWalkSpeedMs: 1.33, greetingCooldownSec: 23 },
  { id: "stu_16", name: "Haris Munir", age: 24, hometown: "Peshawar", isExchangeStudent: false, heightScale: 1.03, academicSchool: "SEECS", modelKey: "man_casual", outfitStyle: "denim_overshirt_kurta", socialGroupId: "grp_study_circle", baseWalkSpeedMs: 1.4, greetingCooldownSec: 25 },
  { id: "stu_17", name: "Mehak Akram", age: 20, hometown: "Multan", isExchangeStudent: false, heightScale: 0.98, academicSchool: "SADA", modelKey: "woman_adventurer", outfitStyle: "field_jacket_jeans", socialGroupId: "grp_photography", baseWalkSpeedMs: 1.39, greetingCooldownSec: 22 },
  { id: "stu_18", name: "Danish Gillani", age: 23, hometown: "Quetta", isExchangeStudent: false, heightScale: 1.07, academicSchool: "SCEE", modelKey: "man_adventurer", outfitStyle: "utility_vest_chinos", socialGroupId: "grp_photography", baseWalkSpeedMs: 1.46, greetingCooldownSec: 24 },
  { id: "stu_19", name: "Eshaal Anwar", age: 21, hometown: "Islamabad", isExchangeStudent: false, heightScale: 0.96, academicSchool: "NSHS", modelKey: "woman_formal", outfitStyle: "cotton_suit_dupatta", socialGroupId: "grp_photography", baseWalkSpeedMs: 1.35, greetingCooldownSec: 23 },
  { id: "stu_20", name: "Tural Mammadov", age: 22, hometown: "Baku", isExchangeStudent: true, heightScale: 1.04, academicSchool: "SMME", modelKey: "man_casual2", outfitStyle: "campus_polo_denim", socialGroupId: "grp_photography", baseWalkSpeedMs: 1.43, greetingCooldownSec: 26 },
  { id: "stu_21", name: "Fatima Jahangir", age: 25, hometown: "Gilgit", isExchangeStudent: false, heightScale: 1.0, academicSchool: "ASAB", modelKey: "woman_casual", outfitStyle: "athletic_warmups_kurti", socialGroupId: "grp_futsal", baseWalkSpeedMs: 1.49, greetingCooldownSec: 22 },
  { id: "stu_22", name: "Adeel Abbasi", age: 20, hometown: "Abbottabad", isExchangeStudent: false, heightScale: 1.02, academicSchool: "SEECS", modelKey: "man_casual", outfitStyle: "futsal_jersey_joggers", socialGroupId: "grp_futsal", baseWalkSpeedMs: 1.52, greetingCooldownSec: 24 },
  { id: "stu_23", name: "Mariam Sohail", age: 22, hometown: "Lahore", isExchangeStudent: false, heightScale: 0.97, academicSchool: "SNS", modelKey: "woman_adventurer", outfitStyle: "track_top_trousers", socialGroupId: "grp_futsal", baseWalkSpeedMs: 1.5, greetingCooldownSec: 23 },
  { id: "stu_24", name: "Zainab Latif", age: 24, hometown: "Karachi", isExchangeStudent: false, heightScale: 1.01, academicSchool: "NBS", modelKey: "woman_suit", outfitStyle: "athletic_windbreaker_kit", socialGroupId: "grp_futsal", baseWalkSpeedMs: 1.47, greetingCooldownSec: 25 },
];

interface ScheduledAssignment {
  readonly activity: StudentActivity;
  readonly anchorId: string;
  readonly secondaryAnchorId?: string;
  readonly spotOffset: readonly [number, number];
  readonly routeLoop?: readonly (readonly [number, number])[];
  readonly wantsSeat?: boolean;
  readonly queueIndex?: number;
  readonly partnerIndex?: number;
}

interface InternalStudentState {
  readonly template: StudentRosterTemplate;
  readonly agent: CampusStudentAgent;
  readonly index: number;
  baseActivity: StudentActivity;
  baseAnchorId: string;
  routeLoop: Array<[number, number]>;
  routeCursor: number;
  progressAnchorPos: [number, number];
  dwellTimerSec: number;
  mealDurationSec: number;
  shelteredUnderCover: boolean;
  replanCooldownSec: number;
  yieldingTimerSec: number;
}

function normalizeHours(hours: number): number {
  if (!Number.isFinite(hours)) return 8.25;
  return ((hours % 24) + 24) % 24;
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrapAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngleRad(from: number, to: number, t: number): number {
  const diff = wrapAngleRad(to - from);
  return wrapAngleRad(from + diff * clamp(t, 0, 1));
}

function getAnchorOrFallback(anchorId: string): CampusActivityAnchor {
  return ANCHOR_BY_ID.get(anchorId) ?? CAMPUS_ACTIVITY_ANCHORS[0]!;
}

/**
 * Resolves the canonical simulation-time schedule window for a 24-hour clock value.
 */
export function resolveScheduleWindow(timeOfDayHours: number): ScheduleWindowId {
  const h = normalizeHours(timeOfDayHours);
  if (h >= 8.0 && h < 9.0) return "morning_commute";
  if (h >= 9.0 && h < 12.5) return "morning_lectures";
  if (h >= 12.5 && h < 14.5) return "lunch_rush";
  if (h >= 14.5 && h < 17.5) return "afternoon_campus";
  if (h >= 17.5 && h < 20.5) return "golden_hour_promenade";
  return "quiet_evening";
}

/**
 * Classifies an agent's simulation LOD tier from horizontal distance to the player.
 */
export function classifyStudentLodTier(distanceM: number): StudentLodTier {
  if (!Number.isFinite(distanceM) || distanceM > LOD_MID_RADIUS_M) {
    return "offscreen";
  }
  if (distanceM <= LOD_NEAR_RADIUS_M) {
    return "near";
  }
  return "mid";
}

function pointCollidesObstacle(
  x: number,
  z: number,
  obstacle: CampusObstacle,
  paddingM = AGENT_COLLISION_RADIUS_M
): boolean {
  if (obstacle.kind === "circle") {
    const r = Math.max(0, obstacle.radiusM) + paddingM;
    return dist2D(x, z, obstacle.center[0], obstacle.center[1]) < r;
  }
  return (
    x >= obstacle.minX - paddingM &&
    x <= obstacle.maxX + paddingM &&
    z >= obstacle.minZ - paddingM &&
    z <= obstacle.maxZ + paddingM
  );
}

function pointCollidesAnyObstacle(
  x: number,
  z: number,
  obstacles: readonly CampusObstacle[],
  paddingM = AGENT_COLLISION_RADIUS_M
): boolean {
  for (let i = 0; i < obstacles.length; i += 1) {
    const obs = obstacles[i];
    if (obs && pointCollidesObstacle(x, z, obs, paddingM)) {
      return true;
    }
  }
  return false;
}

function segmentIntersectsAnyObstacle(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  obstacles: readonly CampusObstacle[],
  paddingM = AGENT_COLLISION_RADIUS_M
): boolean {
  if (obstacles.length === 0) return false;
  const totalDist = dist2D(ax, az, bx, bz);
  const steps = Math.max(2, Math.ceil(totalDist / 0.75));
  for (let s = 1; s <= steps; s += 1) {
    const t = s / steps;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    if (pointCollidesAnyObstacle(px, pz, obstacles, paddingM)) {
      return true;
    }
  }
  return false;
}

function computeSpineWaypoints(
  fromPos: readonly [number, number],
  toPos: readonly [number, number]
): Array<[number, number]> {
  const waypoints: Array<[number, number]> = [];
  const startZ = fromPos[1];
  const endZ = toPos[1];
  const directDist = dist2D(fromPos[0], fromPos[1], toPos[0], toPos[1]);

  if (directDist > 35 && Math.abs(endZ - startZ) > 30) {
    // Route cleanly through verified exterior spine corridor checkpoints
    const corridorZ: readonly [number, number][] = [
      [234, 18],
      [220, 90],
      [212, 184],
      [218, 224],
      [216, 254],
      [219, 294],
      [220, 312],
    ];
    const goingSouth = endZ > startZ;
    const ordered = goingSouth ? corridorZ : [...corridorZ].reverse();
    for (const node of ordered) {
      const between = goingSouth
        ? node[1] > startZ + 12 && node[1] < endZ - 12
        : node[1] < startZ - 12 && node[1] > endZ + 12;
      if (between) {
        waypoints.push([node[0], node[1]]);
      }
    }
  }

  waypoints.push([toPos[0], toPos[1]]);
  return waypoints;
}

function ringOffset(index: number, radiusM: number): [number, number] {
  const angle = (index * 2.399963229728653) % (Math.PI * 2);
  return [Math.cos(angle) * radiusM, Math.sin(angle) * radiusM];
}

function buildFocalArrivalPlazaAssignment(studentIndex: number): ScheduledAssignment {
  // Indices 0..7 always anchor the Arrival Plaza & opening NNW camera sightline
  // across every schedule window so Low (8), Medium (16), and High (24) presets
  // immediately display grounded, unobstructed social life (BOOT-08, POP-01..04).
  if (studentIndex === 0) {
    return {
      activity: "conversing",
      anchorId: "anchor_arrival_promenade",
      spotOffset: [-1.5, 6.5], // [216.5, 300.5] clear of sedan [216, 304] & Bilal [221.5, 297]
      partnerIndex: 1,
    };
  }
  if (studentIndex === 1) {
    return {
      activity: "conversing",
      anchorId: "anchor_arrival_promenade",
      spotOffset: [0.2, 5.6], // [218.2, 299.6] facing stu_01 cleanly (1.92m spacing)
      partnerIndex: 0,
    };
  }
  if (studentIndex === 2) {
    return {
      activity: "commuting",
      anchorId: "anchor_arrival_promenade",
      spotOffset: [-5.0, 14.0],
      routeLoop: [
        [213, 308],
        [215, 292],
        [229, 288],
        [234, 305],
        [228, 309],
      ],
    };
  }
  if (studentIndex === 3) {
    return {
      activity: "commuting",
      anchorId: "anchor_transit_plaza_chat",
      spotOffset: [0.0, -12.0],
      routeLoop: [
        [229, 288],
        [234, 305],
        [228, 309],
        [213, 308],
        [215, 292],
      ],
    };
  }
  if (studentIndex === 4) {
    return {
      activity: "society_noticeboard",
      anchorId: "anchor_arrival_promenade",
      spotOffset: [-4.8, 4.8], // [213.2, 298.8] unobstructed west plaza noticeboard edge
    };
  }
  if (studentIndex === 5) {
    return {
      activity: "society_noticeboard",
      anchorId: "anchor_transit_plaza_chat",
      spotOffset: [2.4, 0.6], // [231.4, 300.6] unobstructed east plaza showcase edge
    };
  }
  if (studentIndex === 6) {
    return {
      activity: "class_change",
      anchorId: "anchor_academic_kc",
      spotOffset: [6.0, -14.0],
      routeLoop: [
        [220.0, 292.0],
        [220.8, 257.0],
        [217.6, 257.0],
        [217.2, 292.0],
      ],
    };
  }
  return {
    activity: "class_change",
    anchorId: "anchor_academic_ch",
    spotOffset: [-4.4, 1.0],
    routeLoop: [
      [217.6, 257.0],
      [217.2, 292.0],
      [220.0, 292.0],
      [220.8, 257.0],
    ],
  };
}

function buildWindowAssignment(
  studentIndex: number,
  windowId: ScheduleWindowId
): ScheduledAssignment {
  if (studentIndex < 8) {
    return buildFocalArrivalPlazaAssignment(studentIndex);
  }

  switch (windowId) {
    case "morning_commute": {
      // Indices 8..15 (Medium preset): Canteen, Library Steps, Scholar Ave corridor
      if (studentIndex < 10) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      if (studentIndex < 13) {
        const studyIdx = studentIndex - 10;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [-1.4 + studyIdx * 1.7, -0.6 + (studyIdx % 2) * 1.4],
        };
      }
      if (studentIndex === 13) {
        return {
          activity: "cafeteria_queue",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          queueIndex: 0,
        };
      }
      if (studentIndex < 16) {
        const aveIdx = studentIndex - 14;
        return {
          activity: "class_change",
          anchorId: "anchor_academic_ch",
          spotOffset: [-2.0 + aveIdx * 3.0, -4.0 - aveIdx * 10.0],
          routeLoop: [
            [218.5 + aveIdx * 2.2, 256],
            [217.0 + aveIdx * 1.8, 224],
            [215.5 + aveIdx * 1.8, 252],
          ],
        };
      }
      // Indices 16..23 (High preset): Extra Canteen/Plaza, Transit Stop, Sports Lawn
      if (studentIndex === 16) {
        return {
          activity: "cafeteria_queue",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          queueIndex: 1,
        };
      }
      if (studentIndex === 17) {
        return {
          activity: "society_noticeboard",
          anchorId: "anchor_society_plaza",
          spotOffset: [-1.2, -0.8],
        };
      }
      if (studentIndex < 20) {
        const pairIdx = studentIndex - 18;
        return {
          activity: "conversing",
          anchorId: "anchor_transit_plaza_chat",
          spotOffset: [-0.6 + pairIdx * 1.7, 2.2 - pairIdx * 0.4],
          partnerIndex: pairIdx === 0 ? 19 : 18,
        };
      }
      if (studentIndex < 22) {
        const commIdx = studentIndex - 20;
        return {
          activity: "commuting",
          anchorId: "anchor_transit_stop",
          spotOffset: [1.5 + commIdx * 2.0, 6 + commIdx * 14],
          routeLoop: [
            [213 + commIdx * 1.4, 186],
            [216 + commIdx * 1.2, 224],
            [218 + commIdx * 1.0, 258],
          ],
        };
      }
      const sportIdx = studentIndex - 22;
      return {
        activity: "sports_pickup",
        anchorId: "anchor_sports_lawn",
        spotOffset: [-3.0 + sportIdx * 5.2, -2.0 + sportIdx * 2.5],
        routeLoop: [
          [231 + sportIdx * 4, -7],
          [237 + sportIdx * 2, -2],
          [235 - sportIdx * 2, 3],
          [229 + sportIdx * 3, -3],
        ],
      };
    }

    case "morning_lectures": {
      // Indices 8..16 (9 students): Entrance threshold lecture_dwell (VIS-05 alpha >= 0.45)
      if (studentIndex < 17) {
        const dwellIdx = studentIndex - 8;
        const isCivic = dwellIdx >= 5;
        const localIdx = dwellIdx % 5;
        const offset = ringOffset(localIdx, 2.0 + (localIdx % 2) * 0.8);
        return {
          activity: "lecture_dwell",
          anchorId: isCivic ? "anchor_academic_ch" : "anchor_academic_kc",
          spotOffset: [Math.abs(offset[0]) + 0.6, offset[1]],
        };
      }
      if (studentIndex < 20) {
        const studyIdx = studentIndex - 17;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [-1.8 + studyIdx * 1.9, -0.8 + (studyIdx % 2) * 1.6],
        };
      }
      if (studentIndex < 22) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      const lateIdx = studentIndex - 22;
      return {
        activity: "commuting",
        anchorId: "anchor_transit_stop",
        spotOffset: [lateIdx * 2.0, 20 + lateIdx * 16],
        routeLoop: [
          [213 + lateIdx * 1.5, 186],
          [217 + lateIdx * 1.2, 238],
          [215 + lateIdx * 1.2, 294],
        ],
      };
    }

    case "lunch_rush": {
      // Indices 8..13 (6 students): Exclusive cafeteria seating (all 6 seats occupied)
      if (studentIndex < 14) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      if (studentIndex < 19) {
        return {
          activity: "cafeteria_queue",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          queueIndex: studentIndex - 14,
        };
      }
      if (studentIndex < 21) {
        const pairIdx = studentIndex - 19;
        return {
          activity: "conversing",
          anchorId: "anchor_society_plaza",
          spotOffset: [-1.0 + pairIdx * 1.8, 1.5 - pairIdx * 0.5],
          partnerIndex: pairIdx === 0 ? 20 : 19,
        };
      }
      if (studentIndex < 23) {
        const studyIdx = studentIndex - 21;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [-1.0 + studyIdx * 2.2, 0.8],
        };
      }
      return {
        activity: "sports_pickup",
        anchorId: "anchor_sports_lawn",
        spotOffset: [0.0, 0.0],
        routeLoop: [
          [231, -6],
          [238, -2],
          [234, 2],
        ],
      };
    }

    case "afternoon_campus": {
      // Indices 8..15 (Medium preset): Canteen seating/queue, Library Steps, Scholar Ave corridor
      if (studentIndex < 10) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      if (studentIndex < 12) {
        return {
          activity: "cafeteria_queue",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          queueIndex: studentIndex - 10,
        };
      }
      if (studentIndex < 14) {
        const studyIdx = studentIndex - 12;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [-1.4 + studyIdx * 2.1, -0.5 + studyIdx * 1.4],
        };
      }
      if (studentIndex < 16) {
        const aveIdx = studentIndex - 14;
        return {
          activity: "class_change",
          anchorId: "anchor_academic_ch",
          spotOffset: [-2.2 + aveIdx * 3.2, -3.0 - aveIdx * 8.0],
          routeLoop: [
            [218.5 + aveIdx * 2.0, 258],
            [216.5 + aveIdx * 1.8, 224],
            [215.0 + aveIdx * 1.6, 212],
            [219.0 + aveIdx * 1.6, 250],
          ],
        };
      }
      // Indices 16..23 (High preset): Canteen, Transit Plaza chat pair, Transit Stop, Sports Lawn (4)
      if (studentIndex === 16) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      if (studentIndex < 19) {
        const pairIdx = studentIndex - 17;
        return {
          activity: "conversing",
          anchorId: "anchor_transit_plaza_chat",
          spotOffset: [-0.5 + pairIdx * 1.7, 2.4 - pairIdx * 0.5],
          partnerIndex: pairIdx === 0 ? 18 : 17,
        };
      }
      if (studentIndex === 19) {
        return {
          activity: "commuting",
          anchorId: "anchor_transit_stop",
          spotOffset: [1.5, 10.0],
          routeLoop: [
            [213.5, 185],
            [216.0, 218],
            [217.5, 246],
            [214.0, 214],
          ],
        };
      }
      const sportIdx = studentIndex - 20;
      const offset = ringOffset(sportIdx, 3.6);
      return {
        activity: "sports_pickup",
        anchorId: "anchor_sports_lawn",
        spotOffset: offset,
        routeLoop: [
          [234 + offset[0], -4 + offset[1]],
          [234 - offset[1] * 0.7, -4 + offset[0] * 0.7],
          [234 - offset[0] * 0.8, -4 - offset[1] * 0.8],
        ],
      };
    }

    case "golden_hour_promenade": {
      // Indices 8..15 (Medium preset): Canteen chai seats/queue & Society Plaza chat pair
      if (studentIndex < 12) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      if (studentIndex < 14) {
        return {
          activity: "cafeteria_queue",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          queueIndex: studentIndex - 12,
        };
      }
      if (studentIndex < 16) {
        const pairIdx = studentIndex - 14;
        return {
          activity: "conversing",
          anchorId: "anchor_society_plaza",
          spotOffset: [-1.2 + pairIdx * 1.8, 0.6 - pairIdx * 0.5],
          partnerIndex: pairIdx === 0 ? 15 : 14,
        };
      }
      // Indices 16..23 (High preset): Library steps, Scholar Ave commuters, Transit chat, Sports Lawn
      if (studentIndex < 18) {
        const studyIdx = studentIndex - 16;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [-1.4 + studyIdx * 2.2, -0.4 + studyIdx * 1.4],
        };
      }
      if (studentIndex < 20) {
        const commIdx = studentIndex - 18;
        return {
          activity: "commuting",
          anchorId: "anchor_transit_stop",
          spotOffset: [-1.0 + commIdx * 2.0, 12 + commIdx * 14],
          routeLoop: [
            [217 + commIdx * 1.4, 260],
            [216 + commIdx * 1.2, 224],
            [212 + commIdx * 1.0, 185],
          ],
        };
      }
      if (studentIndex < 22) {
        const pairIdx = studentIndex - 20;
        return {
          activity: "conversing",
          anchorId: "anchor_transit_plaza_chat",
          spotOffset: [-0.5 + pairIdx * 1.7, 2.4 - pairIdx * 0.5],
          partnerIndex: pairIdx === 0 ? 21 : 20,
        };
      }
      const sportIdx = studentIndex - 22;
      return {
        activity: "sports_pickup",
        anchorId: "anchor_sports_lawn",
        spotOffset: [-2.8 + sportIdx * 3.6, -1.2 + (sportIdx % 2) * 2.4],
        routeLoop: [
          [231 + sportIdx * 2, -6],
          [236 + sportIdx, -1],
          [233, 2],
        ],
      };
    }

    case "quiet_evening": {
      // Indices 8..15 (Medium preset): Lit Canteen chai seats/queue & Lit Library Study Steps
      if (studentIndex < 11) {
        return {
          activity: "cafeteria_seated",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          wantsSeat: true,
        };
      }
      if (studentIndex < 15) {
        const studyIdx = studentIndex - 11;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [-2.4 + (studyIdx % 2) * 2.2, -1.2 + Math.floor(studyIdx / 2) * 2.0],
        };
      }
      if (studentIndex === 15) {
        return {
          activity: "cafeteria_queue",
          anchorId: "anchor_cafeteria_courtyard",
          spotOffset: [0, 0],
          queueIndex: 0,
        };
      }
      // Indices 16..23 (High preset): Lit Transit Plaza chat pair, Library Study, Scholar Ave commuters
      if (studentIndex < 18) {
        const pairIdx = studentIndex - 16;
        return {
          activity: "conversing",
          anchorId: "anchor_transit_plaza_chat",
          spotOffset: [-0.5 + pairIdx * 1.7, 2.4 - pairIdx * 0.5],
          partnerIndex: pairIdx === 0 ? 17 : 16,
        };
      }
      if (studentIndex < 21) {
        const studyIdx = studentIndex - 18;
        return {
          activity: "library_study",
          anchorId: "anchor_library_frontage",
          spotOffset: [1.6 + (studyIdx % 2) * 1.9, -1.0 + Math.floor(studyIdx / 2) * 1.8],
        };
      }
      const commIdx = studentIndex - 21;
      return {
        activity: "commuting",
        anchorId: "anchor_transit_stop",
        spotOffset: [-1.4 + commIdx * 1.9, 6.0 + commIdx * 18.0],
        routeLoop: [
          [214 + commIdx * 1.6, 268],
          [216 + commIdx * 1.4, 224],
          [212 + commIdx * 1.2, 184],
        ],
      };
    }
  }
}

export class CampusScheduleSystem {
  private readonly states: InternalStudentState[] = [];
  private readonly seatReservations = new Map<string, string>();
  private readonly stuckEventLog: StuckRecoveryEvent[] = [];
  private obstacles: CampusObstacle[] = [];
  private simTimeSec = 0;
  private activeWindow: ScheduleWindowId;
  private raining = false;
  private stuckReplanTotal = 0;

  constructor(options: CampusScheduleSystemOptions = {}) {
    const initialHours = normalizeHours(options.initialTimeOfDayHours ?? 8.25);
    const initialRain = clamp(options.initialRainIntensity ?? 0, 0, 1);
    const initialPlayerPos: readonly [number, number] = options.initialPlayerPos ?? [224, 311];

    this.activeWindow = resolveScheduleWindow(initialHours);
    this.raining = initialRain >= RAIN_SHELTER_THRESHOLD;
    this.obstacles = options.obstacles ? [...options.obstacles] : [];

    for (let i = 0; i < STUDENT_ROSTER.length; i += 1) {
      const template = STUDENT_ROSTER[i]!;
      const assignment = buildWindowAssignment(i, this.activeWindow);
      const anchor = getAnchorOrFallback(assignment.anchorId);

      let startPos: [number, number];
      let destination: [number, number];
      let waypoints: Array<[number, number]> = [];
      let seatReservationId: string | null = null;
      let reservedSeatFacingYaw: number | null = null;
      let mealDurationSec = 38 + (i % 6) * 8;
      let activity = assignment.activity;

      if (assignment.wantsSeat) {
        const reservedSeat = this.tryReserveSeatInternal(template.id);
        if (reservedSeat) {
          seatReservationId = reservedSeat.seatId;
          reservedSeatFacingYaw = reservedSeat.facingYawRad;
          const seatIdx = CAFETERIA_SEAT_SPOTS.findIndex((s) => s.seatId === reservedSeat.seatId);
          mealDurationSec = 36 + Math.max(0, seatIdx) * 6;
          startPos = [reservedSeat.position[0], reservedSeat.position[1]];
          destination = [reservedSeat.position[0], reservedSeat.position[1]];
        } else {
          activity = "cafeteria_queue";
          const slot = CAFETERIA_QUEUE_SLOTS[i % CAFETERIA_QUEUE_SLOTS.length]!;
          startPos = [slot[0], slot[1]];
          destination = [slot[0], slot[1]];
        }
      } else if (activity === "cafeteria_queue") {
        const slotIndex = (assignment.queueIndex ?? i) % CAFETERIA_QUEUE_SLOTS.length;
        const slot = CAFETERIA_QUEUE_SLOTS[slotIndex]!;
        startPos = [slot[0], slot[1]];
        destination = [slot[0], slot[1]];
      } else if (assignment.routeLoop && assignment.routeLoop.length >= 2) {
        const first = assignment.routeLoop[0]!;
        const second = assignment.routeLoop[1]!;
        const frac = ((i * 0.27) % 0.8) + 0.1;
        startPos = [
          first[0] + (second[0] - first[0]) * frac,
          first[1] + (second[1] - first[1]) * frac,
        ];
        destination = [second[0], second[1]];
        waypoints = [[second[0], second[1]]];
      } else {
        startPos = [
          anchor.position[0] + assignment.spotOffset[0],
          anchor.position[1] + assignment.spotOffset[1],
        ];
        destination = [startPos[0], startPos[1]];
      }

      // Enforce safe personal spacing away from initial player position at spawn
      const initDistToPlayer = dist2D(
        startPos[0],
        startPos[1],
        initialPlayerPos[0],
        initialPlayerPos[1]
      );
      if (initDistToPlayer < PLAYER_PERSONAL_SPACING_M + 0.45 && !seatReservationId) {
        const pushAngle = (i * 1.17) % (Math.PI * 2);
        startPos = [
          initialPlayerPos[0] + Math.cos(pushAngle) * (PLAYER_PERSONAL_SPACING_M + 0.7),
          initialPlayerPos[1] + Math.sin(pushAngle) * (PLAYER_PERSONAL_SPACING_M + 0.7),
        ];
      }

      const initYaw =
        reservedSeatFacingYaw !== null
          ? reservedSeatFacingYaw
          : waypoints.length > 0
            ? Math.atan2(waypoints[0]![0] - startPos[0], waypoints[0]![1] - startPos[1])
            : ((i * 0.75) % (Math.PI * 2)) - Math.PI;

      const partnerAgentId =
        assignment.partnerIndex !== undefined
          ? (STUDENT_ROSTER[assignment.partnerIndex]?.id ?? null)
          : null;

      const lodTier = classifyStudentLodTier(
        dist2D(startPos[0], startPos[1], initialPlayerPos[0], initialPlayerPos[1])
      );

      const agent: CampusStudentAgent = {
        id: template.id,
        name: template.name,
        age: template.age,
        hometown: template.hometown,
        isExchangeStudent: template.isExchangeStudent,
        heightScale: template.heightScale,
        academicSchool: template.academicSchool,
        modelKey: template.modelKey,
        outfitStyle: template.outfitStyle,
        socialGroupId: template.socialGroupId,
        position: startPos,
        yawRad: initYaw,
        gazeYawRad: initYaw,
        speedMs: waypoints.length > 0 ? template.baseWalkSpeedMs : 0,
        activity,
        scheduleWindow: this.activeWindow,
        destination,
        waypoints,
        seatReservationId,
        lodTier,
        blockedDurationSec: 0,
        stuckReplanCount: 0,
        lastGreetingAtSimSec: -template.greetingCooldownSec,
        greetingCooldownSec: template.greetingCooldownSec,
        entranceFadeAlpha: activity === "lecture_dwell" ? 0.65 : 1.0,
        targetAnchorId: anchor.id,
        partnerAgentId,
        gazeCooldownSec: 0,
        attentionDurationSec: 0,
        peacefulOnly: true,
      };

      const routeLoop = assignment.routeLoop
        ? assignment.routeLoop.map((pt): [number, number] => [pt[0], pt[1]])
        : [];

      const state: InternalStudentState = {
        template,
        agent,
        index: i,
        baseActivity: activity,
        baseAnchorId: anchor.id,
        routeLoop,
        routeCursor: routeLoop.length > 1 ? 1 : 0,
        progressAnchorPos: [startPos[0], startPos[1]],
        dwellTimerSec: 0,
        mealDurationSec,
        shelteredUnderCover: anchor.isCovered && activity === "cafeteria_seated",
        replanCooldownSec: 0,
        yieldingTimerSec: 0,
      };

      this.states.push(state);
    }

    // Orient initial conversation pairs cleanly toward each other (AI-05)
    this.orientConversationPairsImmediately();

    if (this.raining) {
      this.transitionAllAgentsToRainShelters();
    }
  }

  public getAgents(): readonly CampusStudentAgent[] {
    return this.states.map((s) => s.agent);
  }

  public getAgentById(agentId: string): CampusStudentAgent | undefined {
    return this.states.find((s) => s.agent.id === agentId)?.agent;
  }

  public getSimTimeSec(): number {
    return this.simTimeSec;
  }

  public getScheduleWindow(): ScheduleWindowId {
    return this.activeWindow;
  }

  public isRaining(): boolean {
    return this.raining;
  }

  public getStuckEventLog(): readonly StuckRecoveryEvent[] {
    return this.stuckEventLog;
  }

  public getSeatReservations(): Readonly<Record<string, string | null>> {
    const out: Record<string, string | null> = {};
    for (const seat of CAFETERIA_SEAT_SPOTS) {
      out[seat.seatId] = this.seatReservations.get(seat.seatId) ?? null;
    }
    return out;
  }

  public setObstacles(obstacles: readonly CampusObstacle[]): void {
    this.obstacles = [...obstacles];
  }

  public addObstacle(obstacle: CampusObstacle): void {
    this.obstacles = [...this.obstacles.filter((o) => o.id !== obstacle.id), obstacle];
  }

  public clearObstacles(): void {
    this.obstacles = [];
  }

  /**
   * Authoritative guard confirming adult campus students are strictly peaceful
   * and can never enter a combat state (NP-15).
   */
  public canAgentEnterCombat(agentId: string): {
    readonly allowed: false;
    readonly reason: "campus_peaceful_student";
    readonly agentId: string;
  } {
    return {
      allowed: false,
      reason: "campus_peaceful_student",
      agentId,
    };
  }

  /**
   * Reserves an exclusive cafeteria seat for a student agent. Returns null if
   * all seats are taken or the requested seat is already occupied.
   */
  public tryReserveSeat(agentId: string, preferredSeatId?: string): string | null {
    const state = this.states.find((s) => s.agent.id === agentId);
    if (!state) return null;
    if (state.agent.seatReservationId) {
      return state.agent.seatReservationId;
    }
    const spot = this.tryReserveSeatInternal(agentId, preferredSeatId);
    if (!spot) return null;
    state.agent.seatReservationId = spot.seatId;
    return spot.seatId;
  }

  /**
   * Releases any cafeteria seat currently held by the given student agent.
   */
  public releaseSeat(agentId: string): boolean {
    const state = this.states.find((s) => s.agent.id === agentId);
    let released = false;
    for (const [seatId, ownerId] of this.seatReservations.entries()) {
      if (ownerId === agentId) {
        this.seatReservations.delete(seatId);
        released = true;
      }
    }
    if (state) {
      state.agent.seatReservationId = null;
    }
    return released;
  }

  /**
   * Directs a specific agent toward a walkable destination without teleporting.
   * Useful for deterministic scenario setup and obstacle-block testing.
   */
  public assignWalkTarget(
    agentId: string,
    destination: readonly [number, number],
    activity: StudentActivity = "class_change"
  ): boolean {
    const state = this.states.find((s) => s.agent.id === agentId);
    if (!state) return false;
    if (activity !== "cafeteria_seated") {
      this.releaseSeat(agentId);
    }
    state.baseActivity = activity;
    state.agent.activity = activity;
    state.agent.partnerAgentId = null;
    state.routeLoop = [];
    state.agent.destination = [destination[0], destination[1]];
    state.agent.waypoints = [[destination[0], destination[1]]];
    state.progressAnchorPos = [state.agent.position[0], state.agent.position[1]];
    state.agent.blockedDurationSec = 0;
    return true;
  }

  /**
   * Advances all adult student schedules, local avoidance, seat rotation,
   * rain sheltering, stuck detection, and LOD continuity by dt seconds.
   */
  public step(dt: number, input: CampusStepInput): CampusStepResult {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.simTimeSec += safeDt;

    const nextWindow = resolveScheduleWindow(input.timeOfDayHours);
    const rainIntensity = clamp(
      Number.isFinite(input.rainIntensity) ? input.rainIntensity : 0,
      0,
      1
    );
    const activeObstacles = input.obstacles ?? this.obstacles;
    const trafficSamples = input.activeTrafficPositions ?? [];
    const greetings: StudentGreetingEvent[] = [];
    const stuckEvents: StuckRecoveryEvent[] = [];

    if (nextWindow !== this.activeWindow) {
      this.activeWindow = nextWindow;
      // Release seats from students leaving cafeteria seating before assigning new seats
      for (const state of this.states) {
        const nextAssignment = buildWindowAssignment(state.index, nextWindow);
        if (!nextAssignment.wantsSeat && state.agent.seatReservationId) {
          this.releaseSeat(state.agent.id);
        }
      }
      for (const state of this.states) {
        this.applyScheduleWindowSmoothly(state, nextWindow);
      }
    }

    const wasRaining = this.raining;
    if (!this.raining && rainIntensity >= RAIN_SHELTER_THRESHOLD) {
      this.raining = true;
    } else if (this.raining && rainIntensity < RAIN_RESUME_THRESHOLD) {
      this.raining = false;
    }

    if (!wasRaining && this.raining) {
      this.transitionAllAgentsToRainShelters();
    } else if (wasRaining && !this.raining) {
      for (const state of this.states) {
        state.shelteredUnderCover = false;
        this.applyScheduleWindowSmoothly(state, this.activeWindow);
      }
    }

    if (safeDt === 0) {
      return {
        simTimeSec: this.simTimeSec,
        scheduleWindow: this.activeWindow,
        raining: this.raining,
        greetings,
        stuckEvents,
        agents: this.getAgents(),
      };
    }

    // Rotate completed cafeteria meals and seat waiting queue students
    this.updateCafeteriaSeatingRotation(safeDt);

    for (let i = 0; i < this.states.length; i += 1) {
      const state = this.states[i]!;
      const agent = state.agent;
      agent.scheduleWindow = this.activeWindow;

      const distToPlayer = dist2D(
        agent.position[0],
        agent.position[1],
        input.playerPos[0],
        input.playerPos[1]
      );
      agent.lodTier = classifyStudentLodTier(distToPlayer);

      if (state.replanCooldownSec > 0) {
        state.replanCooldownSec = Math.max(0, state.replanCooldownSec - safeDt);
      }

      if (agent.lodTier === "offscreen") {
        this.stepOffscreenAgent(state, safeDt, input.playerPos);
        agent.entranceFadeAlpha = agent.activity === "lecture_dwell" ? 0.65 : 1.0;
        continue;
      }

      const stuckEvent = this.stepActiveAgent(
        state,
        safeDt,
        input.playerPos,
        trafficSamples,
        activeObstacles
      );
      if (stuckEvent) {
        stuckEvents.push(stuckEvent);
      }

      // Compute natural non-player goal facing (conversation partner or cafeteria seat)
      let hasActivePartner = false;
      let naturalGazeYaw = agent.yawRad;

      if (agent.activity === "conversing" && agent.speedMs < 0.15 && agent.partnerAgentId) {
        const partner = this.getAgentById(agent.partnerAgentId);
        if (
          partner &&
          partner.activity === "conversing" &&
          dist2D(agent.position[0], agent.position[1], partner.position[0], partner.position[1]) <= 6.0
        ) {
          const partnerYaw = Math.atan2(
            partner.position[0] - agent.position[0],
            partner.position[1] - agent.position[1]
          );
          agent.yawRad = lerpAngleRad(agent.yawRad, partnerYaw, Math.min(1, safeDt * 6.0));
          naturalGazeYaw = partnerYaw;
          hasActivePartner = true;
        }
      } else if (agent.activity === "cafeteria_seated" && agent.seatReservationId && agent.speedMs < 0.15) {
        const seat = CAFETERIA_SEAT_SPOTS.find((s) => s.seatId === agent.seatReservationId);
        if (seat) {
          agent.yawRad = lerpAngleRad(agent.yawRad, seat.facingYawRad, Math.min(1, safeDt * 6.0));
          naturalGazeYaw = seat.facingYawRad;
        }
      }

      // Polite gaze acknowledgment with per-agent attention duration & cooldown (AI-06)
      if ((agent.gazeCooldownSec ?? 0) > 0) {
        agent.gazeCooldownSec = Math.max(0, (agent.gazeCooldownSec ?? 0) - safeDt);
      }

      if (agent.lodTier === "near") {
        const updatedPlayerDist = dist2D(
          agent.position[0],
          agent.position[1],
          input.playerPos[0],
          input.playerPos[1]
        );
        if (updatedPlayerDist <= PLAYER_GAZE_RANGE_M) {
          let attentionRemaining = agent.attentionDurationSec ?? 0;
          if (attentionRemaining > 0) {
            attentionRemaining = Math.max(0, attentionRemaining - safeDt);
            agent.attentionDurationSec = attentionRemaining;
            if (attentionRemaining === 0) {
              agent.gazeCooldownSec = PLAYER_GAZE_COOLDOWN_SEC;
            }
          } else if ((agent.gazeCooldownSec ?? 0) <= 0) {
            attentionRemaining = Math.max(0, PLAYER_GAZE_ATTENTION_DURATION_SEC - safeDt);
            agent.attentionDurationSec = attentionRemaining;
          }

          if (attentionRemaining > 0) {
            const gazeTarget = Math.atan2(
              input.playerPos[0] - agent.position[0],
              input.playerPos[1] - agent.position[1]
            );
            agent.gazeYawRad = lerpAngleRad(agent.gazeYawRad, gazeTarget, Math.min(1, safeDt * 7.0));
            if (agent.speedMs < 0.15 && !hasActivePartner && !agent.seatReservationId) {
              agent.yawRad = lerpAngleRad(agent.yawRad, gazeTarget, Math.min(1, safeDt * 4.0));
            }
          } else {
            agent.gazeYawRad = lerpAngleRad(
              agent.gazeYawRad,
              naturalGazeYaw,
              Math.min(1, safeDt * 4.5)
            );
          }

          if (this.simTimeSec - agent.lastGreetingAtSimSec >= agent.greetingCooldownSec) {
            agent.lastGreetingAtSimSec = this.simTimeSec;
            const greetingEvent: StudentGreetingEvent = {
              agentId: agent.id,
              agentName: agent.name,
              greetingLine: GREETING_LINES[state.index % GREETING_LINES.length]!,
              simTimeSec: this.simTimeSec,
              position: [agent.position[0], agent.position[1]],
            };
            greetings.push(greetingEvent);
            input.onGreeting?.(greetingEvent);
          }
        } else {
          if ((agent.attentionDurationSec ?? 0) > 0) {
            agent.attentionDurationSec = 0;
            agent.gazeCooldownSec = Math.max(
              agent.gazeCooldownSec ?? 0,
              PLAYER_GAZE_COOLDOWN_SEC * 0.5
            );
          }
          agent.gazeYawRad = lerpAngleRad(
            agent.gazeYawRad,
            naturalGazeYaw,
            Math.min(1, safeDt * 4.5)
          );
        }
      } else {
        agent.attentionDurationSec = 0;
        agent.gazeYawRad = naturalGazeYaw;
      }

      // Entrance threshold dwell fade without entering walls or vanishing permanently (NP-07, VIS-05)
      if (agent.activity === "lecture_dwell") {
        const pulse = 0.65 + 0.2 * Math.sin(this.simTimeSec * 0.4 + state.index);
        agent.entranceFadeAlpha = clamp(pulse, 0.45, 0.9);
      } else {
        agent.entranceFadeAlpha = 1.0;
      }
    }

    return {
      simTimeSec: this.simTimeSec,
      scheduleWindow: this.activeWindow,
      raining: this.raining,
      greetings,
      stuckEvents,
      agents: this.getAgents(),
    };
  }

  /**
   * Computes focal spine population & activity diversity telemetry around playerPos.
   */
  public getSpineSummary(
    playerPos: readonly [number, number],
    radiusM = LOD_MID_RADIUS_M
  ): CampusSpineSummary {
    const safeRadius = Number.isFinite(radiusM) && radiusM > 0 ? radiusM : LOD_MID_RADIUS_M;
    const activityCounts: Partial<Record<StudentActivity, number>> = {};
    let visibleCount = 0;
    let shelteringCount = 0;

    for (const state of this.states) {
      const agent = state.agent;
      const d = dist2D(agent.position[0], agent.position[1], playerPos[0], playerPos[1]);
      if (d <= safeRadius) {
        visibleCount += 1;
        activityCounts[agent.activity] = (activityCounts[agent.activity] ?? 0) + 1;
        if (agent.activity === "sheltering_rain") {
          shelteringCount += 1;
        }
      }
    }

    return {
      visibleCount,
      distinctActivities: Object.keys(activityCounts).length,
      activityCounts,
      shelteringCount,
      stuckReplanTotal: this.stuckReplanTotal,
    };
  }

  /**
   * Computes preset-aware focal sightline telemetry around origin for the active
   * student slice (e.g. Low 8, Medium 16, High 24), including fade-hidden counts.
   */
  public getFocalSightlineSummary(
    origin: readonly [number, number],
    radiusM = 60.0,
    activeLimit = this.states.length
  ): CampusFocalSightlineSummary {
    const safeRadius = Number.isFinite(radiusM) && radiusM > 0 ? radiusM : 60.0;
    const clampedLimit = Number.isFinite(activeLimit)
      ? clamp(Math.floor(activeLimit), 0, this.states.length)
      : this.states.length;
    const activityCounts: Partial<Record<StudentActivity, number>> = {};
    const nearbyAgentIds: string[] = [];
    let nearbyCount = 0;
    let fadeHiddenCount = 0;
    let shelteringCount = 0;

    for (let i = 0; i < clampedLimit; i += 1) {
      const agent = this.states[i]!.agent;
      if (agent.entranceFadeAlpha <= 0.08) {
        fadeHiddenCount += 1;
        continue;
      }
      const d = dist2D(agent.position[0], agent.position[1], origin[0], origin[1]);
      if (d <= safeRadius) {
        nearbyCount += 1;
        nearbyAgentIds.push(agent.id);
        activityCounts[agent.activity] = (activityCounts[agent.activity] ?? 0) + 1;
        if (agent.activity === "sheltering_rain") {
          shelteringCount += 1;
        }
      }
    }

    return {
      origin: [origin[0], origin[1]],
      radiusM: safeRadius,
      activeLimit: clampedLimit,
      activeWindow: this.activeWindow,
      nearbyCount,
      distinctActivities: Object.keys(activityCounts).length,
      activityCounts,
      fadeHiddenCount,
      shelteringCount,
      nearbyAgentIds,
    };
  }

  private orientConversationPairsImmediately(): void {
    for (const state of this.states) {
      const agent = state.agent;
      if (agent.activity !== "conversing" || !agent.partnerAgentId) continue;
      const partner = this.getAgentById(agent.partnerAgentId);
      if (!partner) continue;
      const yaw = Math.atan2(
        partner.position[0] - agent.position[0],
        partner.position[1] - agent.position[1]
      );
      agent.yawRad = yaw;
      agent.gazeYawRad = yaw;
    }
  }

  private tryReserveSeatInternal(
    agentId: string,
    preferredSeatId?: string
  ): CafeteriaSeatSpot | null {
    if (preferredSeatId) {
      const preferred = CAFETERIA_SEAT_SPOTS.find((s) => s.seatId === preferredSeatId);
      if (preferred && !this.seatReservations.has(preferred.seatId)) {
        this.seatReservations.set(preferred.seatId, agentId);
        return preferred;
      }
      return null;
    }

    for (const seat of CAFETERIA_SEAT_SPOTS) {
      if (!this.seatReservations.has(seat.seatId)) {
        this.seatReservations.set(seat.seatId, agentId);
        return seat;
      }
    }
    return null;
  }

  private applyScheduleWindowSmoothly(
    state: InternalStudentState,
    windowId: ScheduleWindowId
  ): void {
    const agent = state.agent;
    const assignment = buildWindowAssignment(state.index, windowId);
    const anchor = getAnchorOrFallback(assignment.anchorId);

    agent.scheduleWindow = windowId;
    state.baseAnchorId = anchor.id;
    agent.targetAnchorId = anchor.id;
    agent.partnerAgentId =
      assignment.partnerIndex !== undefined
        ? (STUDENT_ROSTER[assignment.partnerIndex]?.id ?? null)
        : null;
    state.dwellTimerSec = 0;

    if (!assignment.wantsSeat && agent.seatReservationId) {
      this.releaseSeat(agent.id);
    }

    let nextActivity = assignment.activity;
    let targetPos: [number, number];

    if (assignment.wantsSeat) {
      const existingSeat = agent.seatReservationId
        ? CAFETERIA_SEAT_SPOTS.find((s) => s.seatId === agent.seatReservationId)
        : this.tryReserveSeatInternal(agent.id);
      if (existingSeat) {
        agent.seatReservationId = existingSeat.seatId;
        const seatIdx = CAFETERIA_SEAT_SPOTS.findIndex((s) => s.seatId === existingSeat.seatId);
        state.mealDurationSec = 36 + Math.max(0, seatIdx) * 6;
        targetPos = [existingSeat.position[0], existingSeat.position[1]];
      } else {
        nextActivity = "cafeteria_queue";
        const slot = CAFETERIA_QUEUE_SLOTS[state.index % CAFETERIA_QUEUE_SLOTS.length]!;
        targetPos = [slot[0], slot[1]];
      }
    } else if (nextActivity === "cafeteria_queue") {
      const slot = CAFETERIA_QUEUE_SLOTS[(assignment.queueIndex ?? state.index) % CAFETERIA_QUEUE_SLOTS.length]!;
      targetPos = [slot[0], slot[1]];
    } else if (assignment.routeLoop && assignment.routeLoop.length > 0) {
      const first = assignment.routeLoop[0]!;
      targetPos = [first[0], first[1]];
    } else {
      targetPos = [
        anchor.position[0] + assignment.spotOffset[0],
        anchor.position[1] + assignment.spotOffset[1],
      ];
    }

    state.baseActivity = nextActivity;
    state.routeLoop = assignment.routeLoop
      ? assignment.routeLoop.map((pt): [number, number] => [pt[0], pt[1]])
      : [];
    state.routeCursor = 0;

    if (this.raining) {
      this.transitionAgentToRainShelter(state);
      return;
    }

    agent.activity = nextActivity;
    agent.destination = [targetPos[0], targetPos[1]];
    agent.waypoints = computeSpineWaypoints(agent.position, targetPos);
    state.progressAnchorPos = [agent.position[0], agent.position[1]];
    agent.blockedDurationSec = 0;
  }

  private transitionAllAgentsToRainShelters(): void {
    const shelterOccupancy = new Map<string, number>();
    for (const state of this.states) {
      this.transitionAgentToRainShelter(state, shelterOccupancy);
    }
  }

  private transitionAgentToRainShelter(
    state: InternalStudentState,
    shelterOccupancy?: Map<string, number>
  ): void {
    const agent = state.agent;
    const currentAnchor = ANCHOR_BY_ID.get(agent.targetAnchorId);

    // Keep students already seated beneath the covered courtyard canteen canopy
    if (
      agent.activity === "cafeteria_seated" &&
      agent.seatReservationId &&
      currentAnchor?.isCovered &&
      dist2D(
        agent.position[0],
        agent.position[1],
        currentAnchor.position[0],
        currentAnchor.position[1]
      ) <= currentAnchor.radiusM + 3.0
    ) {
      state.shelteredUnderCover = true;
      return;
    }

    // Choose nearest covered rain shelter with capacity balancing across campus canopies (AI-09)
    const rankedShelters = RAIN_SHELTER_ANCHORS.map((shelter) => ({
      shelter,
      dist: dist2D(
        agent.position[0],
        agent.position[1],
        shelter.position[0],
        shelter.position[1]
      ),
    })).sort((a, b) => a.dist - b.dist);

    const getShelterCount = (shelterId: string): number => {
      if (shelterOccupancy) {
        return shelterOccupancy.get(shelterId) ?? 0;
      }
      let count = 0;
      for (const other of this.states) {
        if (
          other.index !== state.index &&
          other.agent.activity === "sheltering_rain" &&
          other.agent.targetAnchorId === shelterId
        ) {
          count += 1;
        }
      }
      return count;
    };

    const nearestEntry = rankedShelters[0]!;
    let chosenEntry = nearestEntry;
    for (const candidate of rankedShelters) {
      if (
        candidate.dist <= nearestEntry.dist + 55.0 &&
        getShelterCount(candidate.shelter.id) < MAX_STUDENTS_PER_RAIN_SHELTER
      ) {
        chosenEntry = candidate;
        break;
      }
    }

    const bestShelter = chosenEntry.shelter;
    const bestDist = chosenEntry.dist;

    if (agent.seatReservationId && bestShelter.id !== "anchor_cafeteria_courtyard") {
      this.releaseSeat(agent.id);
    }

    const slotIdx = getShelterCount(bestShelter.id);
    if (shelterOccupancy) {
      shelterOccupancy.set(bestShelter.id, slotIdx + 1);
    }

    let target: [number, number];
    if (slotIdx < RAIN_SHELTER_SLOT_OFFSETS.length) {
      const slotOffset = RAIN_SHELTER_SLOT_OFFSETS[slotIdx]!;
      target = [bestShelter.position[0] + slotOffset[0], bestShelter.position[1] + slotOffset[1]];
    } else {
      const extraIdx = slotIdx - RAIN_SHELTER_SLOT_OFFSETS.length;
      const angle = (extraIdx * Math.PI) / 6 + 0.25;
      target = [
        bestShelter.position[0] + Math.cos(angle) * 4.2,
        bestShelter.position[1] + Math.sin(angle) * 4.2,
      ];
    }

    agent.activity = "sheltering_rain";
    agent.targetAnchorId = bestShelter.id;
    agent.destination = [target[0], target[1]];
    agent.waypoints = computeSpineWaypoints(agent.position, target);
    state.shelteredUnderCover = bestDist <= bestShelter.radiusM;
    state.progressAnchorPos = [agent.position[0], agent.position[1]];
    agent.blockedDurationSec = 0;
  }

  private updateCafeteriaSeatingRotation(dt: number): void {
    if (this.raining) return;

    for (const state of this.states) {
      const agent = state.agent;
      if (agent.activity === "cafeteria_seated" && agent.seatReservationId) {
        const atSeat = dist2D(
          agent.position[0],
          agent.position[1],
          agent.destination[0],
          agent.destination[1]
        ) <= 0.85;
        if (atSeat) {
          state.dwellTimerSec += dt;
          if (state.dwellTimerSec >= state.mealDurationSec && this.activeWindow === "lunch_rush") {
            this.releaseSeat(agent.id);
            state.dwellTimerSec = 0;
            state.baseActivity = "conversing";
            agent.activity = "conversing";
            const plaza = getAnchorOrFallback("anchor_society_plaza");
            const offset = ringOffset(state.index, 2.8);
            const target: [number, number] = [
              plaza.position[0] + offset[0],
              plaza.position[1] + offset[1],
            ];
            agent.targetAnchorId = plaza.id;
            agent.destination = target;
            agent.waypoints = computeSpineWaypoints(agent.position, target);
          }
        }
      }
    }

    // Seat queued students whenever a cafeteria seat opens
    for (const state of this.states) {
      const agent = state.agent;
      if (agent.activity !== "cafeteria_queue" || agent.seatReservationId) {
        continue;
      }
      const spot = this.tryReserveSeatInternal(agent.id);
      if (!spot) break;
      agent.seatReservationId = spot.seatId;
      state.baseActivity = "cafeteria_seated";
      agent.activity = "cafeteria_seated";
      state.dwellTimerSec = 0;
      const seatIdx = CAFETERIA_SEAT_SPOTS.findIndex((s) => s.seatId === spot.seatId);
      state.mealDurationSec = 36 + Math.max(0, seatIdx) * 6;
      agent.destination = [spot.position[0], spot.position[1]];
      agent.waypoints = [[spot.position[0], spot.position[1]]];
    }
  }

  private stepOffscreenAgent(
    state: InternalStudentState,
    dt: number,
    playerPos: readonly [number, number]
  ): void {
    const agent = state.agent;
    const waypoint = agent.waypoints[0];
    if (!waypoint) {
      if (state.routeLoop.length >= 2 && !this.raining) {
        state.routeCursor = (state.routeCursor + 1) % state.routeLoop.length;
        const nextPt = state.routeLoop[state.routeCursor]!;
        agent.destination = [nextPt[0], nextPt[1]];
        agent.waypoints = [[nextPt[0], nextPt[1]]];
      } else {
        agent.speedMs = 0;
        return;
      }
    }

    const activeTarget = agent.waypoints[0];
    if (!activeTarget) {
      agent.speedMs = 0;
      return;
    }

    const dx = activeTarget[0] - agent.position[0];
    const dz = activeTarget[1] - agent.position[1];
    const dist = Math.hypot(dx, dz);
    if (dist <= WAYPOINT_ARRIVAL_RADIUS_M) {
      agent.waypoints.shift();
      agent.speedMs = 0;
      return;
    }

    const desiredSpeed = this.raining
      ? Math.min(MAX_WALK_SPEED_MS, state.template.baseWalkSpeedMs * 1.18)
      : state.template.baseWalkSpeedMs;
    const maxStep = Math.min(dist, desiredSpeed * dt);
    const nextX = agent.position[0] + (dx / dist) * maxStep;
    const nextZ = agent.position[1] + (dz / dist) * maxStep;

    // Never teleport or jump inside player sightline (LOD_NEAR_RADIUS_M) in one step
    if (dist2D(nextX, nextZ, playerPos[0], playerPos[1]) <= LOD_NEAR_RADIUS_M) {
      agent.speedMs = 0;
      return;
    }

    agent.position = [nextX, nextZ];
    agent.yawRad = Math.atan2(dx, dz);
    agent.gazeYawRad = agent.yawRad;
    agent.speedMs = maxStep / dt;
    agent.blockedDurationSec = 0;
    state.progressAnchorPos = [nextX, nextZ];
  }

  private stepActiveAgent(
    state: InternalStudentState,
    dt: number,
    playerPos: readonly [number, number],
    trafficSamples: readonly TrafficInputPoint[],
    obstacles: readonly CampusObstacle[]
  ): StuckRecoveryEvent | null {
    const agent = state.agent;

    // Advance loop waypoints if current queue emptied
    if (agent.waypoints.length === 0) {
      if (state.routeLoop.length >= 2 && !this.raining && state.baseActivity !== "cafeteria_seated") {
        state.routeCursor = (state.routeCursor + 1) % state.routeLoop.length;
        const nextLoopPt = state.routeLoop[state.routeCursor]!;
        agent.destination = [nextLoopPt[0], nextLoopPt[1]];
        agent.waypoints = [[nextLoopPt[0], nextLoopPt[1]]];
      }
    }

    const target = agent.waypoints[0];
    const hasWalkGoal =
      target !== undefined &&
      dist2D(agent.position[0], agent.position[1], target[0], target[1]) > WAYPOINT_ARRIVAL_RADIUS_M;

    if (!hasWalkGoal) {
      if (target !== undefined) {
        agent.waypoints.shift();
      }
      if (agent.activity === "sheltering_rain") {
        state.shelteredUnderCover = true;
      } else if (agent.activity === "yielding") {
        agent.activity = this.raining ? "sheltering_rain" : state.baseActivity;
      }
      agent.speedMs = 0;
      agent.blockedDurationSec = 0;
      state.progressAnchorPos = [agent.position[0], agent.position[1]];

      // Maintain polite personal spacing even when stationary if player walks right up
      this.applyStationaryPlayerSpacing(agent, dt, playerPos, obstacles);
      return null;
    }

    const toTargetX = target[0] - agent.position[0];
    const toTargetZ = target[1] - agent.position[1];
    const targetDist = Math.hypot(toTargetX, toTargetZ);
    const dirX = toTargetX / targetDist;
    const dirZ = toTargetZ / targetDist;

    // Traffic crossing yield
    if (this.shouldYieldToTraffic(agent.position, dirX, dirZ, trafficSamples)) {
      agent.activity = "yielding";
      agent.speedMs = 0;
      state.yieldingTimerSec = 0.6;
      agent.blockedDurationSec = 0;
      state.progressAnchorPos = [agent.position[0], agent.position[1]];
      return null;
    }

    // Mutual narrow-path yielding & separation with oncoming peers
    let speedFactor = 1.0;
    let steerX = dirX;
    let steerZ = dirZ;
    let mustYieldToPeer = false;

    for (let j = 0; j < this.states.length; j += 1) {
      if (j === state.index) continue;
      const other = this.states[j]!.agent;
      if (other.lodTier === "offscreen") continue;
      const dx = other.position[0] - agent.position[0];
      const dz = other.position[1] - agent.position[1];
      const d = Math.hypot(dx, dz);
      if (d <= 0.001 || d > MUTUAL_PASS_RADIUS_M) continue;

      const otherDirX = Math.sin(other.yawRad);
      const otherDirZ = Math.cos(other.yawRad);
      const headingDot = dirX * otherDirX + dirZ * otherDirZ;
      const isAhead = (dx / d) * dirX + (dz / d) * dirZ > 0.25;

      // Lateral right-hand polite pass offset
      const rightX = -dirZ;
      const rightZ = dirX;
      const repulse = (MUTUAL_PASS_RADIUS_M - d) / MUTUAL_PASS_RADIUS_M;
      steerX += rightX * repulse * 0.65 - (dx / d) * repulse * 0.45;
      steerZ += rightZ * repulse * 0.65 - (dz / d) * repulse * 0.45;

      if (headingDot < -0.45 && isAhead && d < MUTUAL_YIELD_RADIUS_M) {
        if (state.index > j) {
          mustYieldToPeer = true;
        } else {
          speedFactor = Math.min(speedFactor, 0.72);
        }
      }
    }

    if (mustYieldToPeer) {
      agent.activity = "yielding";
      agent.speedMs = 0;
      state.yieldingTimerSec = 0.35;
      agent.blockedDurationSec = 0;
      state.progressAnchorPos = [agent.position[0], agent.position[1]];
      return null;
    }

    if (state.yieldingTimerSec > 0) {
      state.yieldingTimerSec = Math.max(0, state.yieldingTimerSec - dt);
      if (state.yieldingTimerSec === 0 && agent.activity === "yielding") {
        agent.activity = this.raining ? "sheltering_rain" : state.baseActivity;
      }
    } else if (agent.activity === "yielding") {
      agent.activity = this.raining ? "sheltering_rain" : state.baseActivity;
    }

    // Player personal spacing steering
    const awayFromPlayerX = agent.position[0] - playerPos[0];
    const awayFromPlayerZ = agent.position[1] - playerPos[1];
    const playerDist = Math.hypot(awayFromPlayerX, awayFromPlayerZ);
    if (playerDist < PLAYER_SOFT_AVOID_RADIUS_M) {
      const safeDist = Math.max(0.001, playerDist);
      const nx = awayFromPlayerX / safeDist;
      const nz = awayFromPlayerZ / safeDist;
      const weight =
        playerDist < PLAYER_PERSONAL_SPACING_M
          ? 2.8
          : ((PLAYER_SOFT_AVOID_RADIUS_M - playerDist) /
              (PLAYER_SOFT_AVOID_RADIUS_M - PLAYER_PERSONAL_SPACING_M)) *
            1.4;
      const tangentSign = state.index % 2 === 0 ? 1 : -1;
      steerX += nx * weight + -nz * tangentSign * 0.55;
      steerZ += nz * weight + nx * tangentSign * 0.55;
    }

    const steerLen = Math.hypot(steerX, steerZ);
    const moveDirX = steerLen > 0.001 ? steerX / steerLen : dirX;
    const moveDirZ = steerLen > 0.001 ? steerZ / steerLen : dirZ;

    const baseSpeed = this.raining
      ? Math.min(MAX_WALK_SPEED_MS, state.template.baseWalkSpeedMs * 1.18)
      : state.template.baseWalkSpeedMs;
    const stepSpeed = baseSpeed * speedFactor;
    const stepDist = Math.min(targetDist, stepSpeed * dt);

    // Attempt forward move and narrow tangential slide without penetrating obstacles
    const candidateAngles = [0, 0.52, -0.52];
    let moved = false;
    let committedX = agent.position[0];
    let committedZ = agent.position[1];

    for (const angleOffset of candidateAngles) {
      const cosA = Math.cos(angleOffset);
      const sinA = Math.sin(angleOffset);
      const tryDirX = moveDirX * cosA - moveDirZ * sinA;
      const tryDirZ = moveDirX * sinA + moveDirZ * cosA;
      const candX = agent.position[0] + tryDirX * stepDist;
      const candZ = agent.position[1] + tryDirZ * stepDist;

      if (pointCollidesAnyObstacle(candX, candZ, obstacles)) {
        continue;
      }

      // Enforce personal spacing bubble >= PLAYER_PERSONAL_SPACING_M
      const candPlayerDist = dist2D(candX, candZ, playerPos[0], playerPos[1]);
      if (candPlayerDist < PLAYER_PERSONAL_SPACING_M && candPlayerDist < playerDist) {
        continue;
      }

      committedX = candX;
      committedZ = candZ;
      moved = true;
      break;
    }

    if (moved) {
      const moveDx = committedX - agent.position[0];
      const moveDz = committedZ - agent.position[1];
      const actualDist = Math.hypot(moveDx, moveDz);
      agent.position = [committedX, committedZ];
      agent.speedMs = actualDist / dt;
      if (actualDist > 0.0005) {
        const moveYaw = Math.atan2(moveDx, moveDz);
        agent.yawRad = lerpAngleRad(agent.yawRad, moveYaw, Math.min(1, dt * 8.0));
      }
    } else {
      agent.speedMs = 0;
    }

    // Track 10-second stuck progress window (NP-08)
    const advanceFromAnchor = dist2D(
      agent.position[0],
      agent.position[1],
      state.progressAnchorPos[0],
      state.progressAnchorPos[1]
    );

    if (advanceFromAnchor >= STUCK_MIN_ADVANCE_M) {
      state.progressAnchorPos = [agent.position[0], agent.position[1]];
      agent.blockedDurationSec = 0;
      return null;
    }

    agent.blockedDurationSec += dt;
    if (
      agent.blockedDurationSec >= STUCK_RECOVERY_THRESHOLD_SEC &&
      state.replanCooldownSec <= 0
    ) {
      return this.replanStuckAgent(state, obstacles);
    }

    return null;
  }

  private applyStationaryPlayerSpacing(
    agent: CampusStudentAgent,
    dt: number,
    playerPos: readonly [number, number],
    obstacles: readonly CampusObstacle[]
  ): void {
    if (agent.seatReservationId && agent.activity === "cafeteria_seated") {
      return;
    }
    const dx = agent.position[0] - playerPos[0];
    const dz = agent.position[1] - playerPos[1];
    const d = Math.hypot(dx, dz);
    if (d >= PLAYER_PERSONAL_SPACING_M) return;

    const nx = d > 0.001 ? dx / d : 1;
    const nz = d > 0.001 ? dz / d : 0;
    const needed = PLAYER_PERSONAL_SPACING_M - d + 0.05;
    const step = Math.min(needed, 1.45 * dt);
    const candX = agent.position[0] + nx * step;
    const candZ = agent.position[1] + nz * step;
    if (!pointCollidesAnyObstacle(candX, candZ, obstacles)) {
      agent.position = [candX, candZ];
      agent.speedMs = step / dt;
    }
  }

  private shouldYieldToTraffic(
    agentPos: readonly [number, number],
    dirX: number,
    dirZ: number,
    trafficSamples: readonly TrafficInputPoint[]
  ): boolean {
    for (let i = 0; i < trafficSamples.length; i += 1) {
      const sample = trafficSamples[i];
      if (!sample) continue;
      const pos = Array.isArray(sample)
        ? sample
        : (sample as ActiveTrafficSample).position;
      const dx = pos[0] - agentPos[0];
      const dz = pos[1] - agentPos[1];
      const d = Math.hypot(dx, dz);
      if (d > TRAFFIC_YIELD_RADIUS_M) continue;
      if (d < 3.4) return true;
      const aheadDot = (dx / d) * dirX + (dz / d) * dirZ;
      if (aheadDot > 0.2) return true;
    }
    return false;
  }

  private replanStuckAgent(
    state: InternalStudentState,
    obstacles: readonly CampusObstacle[]
  ): StuckRecoveryEvent {
    const agent = state.agent;
    const prevDest: [number, number] = [agent.destination[0], agent.destination[1]];
    const blockedPos: [number, number] = [agent.position[0], agent.position[1]];
    const blockedDuration = agent.blockedDurationSec;

    const fallback = this.selectReachableFallbackWaypoint(blockedPos, prevDest, obstacles, state.index);

    agent.stuckReplanCount += 1;
    this.stuckReplanTotal += 1;
    agent.blockedDurationSec = 0;
    state.replanCooldownSec = 1.0;
    state.progressAnchorPos = [blockedPos[0], blockedPos[1]];
    agent.destination = [fallback[0], fallback[1]];
    agent.waypoints = [[fallback[0], fallback[1]]];
    state.routeLoop = [];

    const reason: StuckRecoveryEvent["reason"] =
      obstacles.length > 0 ? "obstacle_blocked" : "navigation_stall";

    const event: StuckRecoveryEvent = {
      agentId: agent.id,
      simTimeSec: this.simTimeSec,
      blockedPosition: blockedPos,
      previousDestination: prevDest,
      fallbackWaypoint: fallback,
      blockedDurationSec: blockedDuration,
      replanCount: agent.stuckReplanCount,
      reason,
    };

    this.stuckEventLog.push(event);
    if (this.stuckEventLog.length > MAX_STUCK_LOG_ENTRIES) {
      this.stuckEventLog.shift();
    }
    return event;
  }

  private selectReachableFallbackWaypoint(
    fromPos: readonly [number, number],
    previousDest: readonly [number, number],
    obstacles: readonly CampusObstacle[],
    seedIndex: number
  ): [number, number] {
    // Prefer a spine fallback point with an unobstructed line of travel
    let bestPoint: [number, number] | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = 0; i < SPINE_FALLBACK_WAYPOINTS.length; i += 1) {
      const wp = SPINE_FALLBACK_WAYPOINTS[(i + seedIndex) % SPINE_FALLBACK_WAYPOINTS.length]!;
      const distFromSelf = dist2D(fromPos[0], fromPos[1], wp[0], wp[1]);
      if (distFromSelf < 3.0) continue;
      if (dist2D(previousDest[0], previousDest[1], wp[0], wp[1]) < 2.0) continue;
      if (pointCollidesAnyObstacle(wp[0], wp[1], obstacles, AGENT_COLLISION_RADIUS_M + 0.5)) {
        continue;
      }
      if (segmentIntersectsAnyObstacle(fromPos[0], fromPos[1], wp[0], wp[1], obstacles)) {
        continue;
      }
      if (distFromSelf < bestScore) {
        bestScore = distFromSelf;
        bestPoint = [wp[0], wp[1]];
      }
    }

    if (bestPoint) return bestPoint;

    // Fallback: step cleanly away from previous blocked heading by 6 meters
    const backDx = fromPos[0] - previousDest[0];
    const backDz = fromPos[1] - previousDest[1];
    const backLen = Math.hypot(backDx, backDz);
    if (backLen > 0.001) {
      const retreat: [number, number] = [
        fromPos[0] + (backDx / backLen) * 6.0,
        fromPos[1] + (backDz / backLen) * 6.0,
      ];
      if (!pointCollidesAnyObstacle(retreat[0], retreat[1], obstacles)) {
        return retreat;
      }
    }

    return [224, 310];
  }
}
