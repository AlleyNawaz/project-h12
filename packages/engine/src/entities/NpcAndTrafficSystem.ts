import * as THREE from "three";
import {
  ALL_NAMED_CAMPUS_NPCS,
  sampleTerrainHeight,
  type H12WorldData,
  type StoryNpc,
} from "@h12/content";
import {
  ACTION_ARENA_CENTER,
  CampusScheduleSystem,
  createDefaultH12TrafficNetwork,
  isInActionArena,
  TrafficSimulation,
  type CampusSpineSummary,
  type CampusStudentAgent,
  type StudentActivity,
  type StuckRecoveryEvent,
  type TrafficDiagnostics,
  type TrafficNetwork,
} from "@h12/gameplay";
import { cloneNormalizedGlb } from "../assets/AssetLoader";
import {
  CHARACTER_MODEL_URLS,
  evictCharacterTemplateCache,
  RiggedCharacter,
  type CharacterAccessoryKind,
  type CharacterActionState,
  type CharacterModelKey,
} from "./RiggedCharacter";
import {
  buildCameraFrustum,
  captureCameraSnapshot,
  classifyActorReason,
  classifyPopulationLodTier,
  createEmptyReasonBreakdown,
  DEFAULT_CORRIDOR_RADIUS_M,
  DEFAULT_FOCAL_RADIUS_M,
  getPresetFocalFloor,
  hasLoadedVisibleMeshHierarchy,
  inspectObjectRenderability,
  isPointInFocalPlazaSightline,
  selectBudgetedIndices,
  type ActorPipelineRecord,
  type ActorVisibilityReason,
  type BudgetCandidate,
  type FocalReadinessResult,
  type PopulationActorKind,
  type PopulationLodTier,
  type PopulationPipelineReport,
} from "./population/PopulationDirector";

export type {
  ActorPipelineRecord,
  ActorVisibilityReason,
  FocalReadinessResult,
  PopulationActorKind,
  PopulationLodTier,
  PopulationPipelineReport,
};

export interface LivingStreetsSummary {
  visiblePedestrians: number;
  visibleTraffic: number;
  nearbyPedestrians: number;
  nearbyTraffic: number;
  scheduledDistinctActivities?: number;
  shelteringStudents?: number;
  loadedStoryNpcs?: number;
  loadedPedestrians?: number;
  failedCharacters?: number;
  pendingCharacters?: number;
}

export interface NpcTrafficUpdateOptions {
  readonly timeOfDayHours?: number;
  readonly rainIntensity?: number;
  readonly externalBlockedZones?: ReadonlyArray<{ x: number; z: number; radiusM: number }>;
}

export interface NpcAndTrafficInitOptions {
  readonly initialTimeOfDayHours?: number;
  readonly initialRainIntensity?: number;
}

export interface FocalReadinessOptions {
  readonly minStoryNpcs?: number;
  readonly minPedestrians?: number;
  readonly timeoutMs?: number;
}

type PathPoint = readonly [number, number];

interface RouteDef {
  readonly points: PathPoint[];
  readonly closed: boolean;
  readonly startSegIdx: number;
  readonly startT: number;
  readonly startDir: 1 | -1;
}

interface StoryNpcAgent {
  readonly actorId: string;
  readonly npc: StoryNpc;
  readonly group: THREE.Group;
  readonly character: RiggedCharacter;
  readonly ring: THREE.Mesh;
  readonly baseYaw: number;
  readonly idleAction: CharacterActionState | null;
  currentYaw: number;
  lodTier: PopulationLodTier;
  animAccumDt: number;
}

interface AmbientPedestrian {
  readonly actorId: string;
  readonly kind: "scheduled_student" | "ambient_pedestrian";
  readonly scheduledAgentId: string | null;
  readonly scheduledAgentIndex: number | null;
  readonly group: THREE.Group;
  readonly character: RiggedCharacter;
  readonly path: PathPoint[];
  readonly closed: boolean;
  segIdx: number;
  t: number;
  dir: 1 | -1;
  readonly baseSpeed: number;
  currentSpeed: number;
  yaw: number;
  sideOffsetM: number;
  state: "walking" | "paused";
  stateTimer: number;
  gazeOffsetRad: number;
  readonly pos: THREE.Vector3;
  budgetEnabled: boolean;
  scheduleVisible: boolean;
  entranceFadeAlpha: number;
  activity: string;
  lodTier: PopulationLodTier;
  animAccumDt: number;
}

interface TrafficVehicleArchetype {
  readonly id: string;
  readonly url: string;
  readonly targetLengthM: number;
  readonly maxSpeedMs: number;
  readonly lampHeightFraction: number;
}

interface TrafficAgent {
  readonly group: THREE.Group;
  readonly path: PathPoint[];
  readonly closed: boolean;
  readonly laneOffsetM: number;
  readonly archetype: TrafficVehicleArchetype;
  segIdx: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  readonly maxSpeed: number;
  readonly pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  wheelSpinRad: number;
  wheelSpinSign: 1 | -1;
  wheelRadiusM: number;
  wheelbaseM: number;
  trackWidthM: number;
  stuckTimer: number;
  braking: boolean;
  modelRoot: THREE.Group | null;
  wheels: THREE.Object3D[];
  headlightMat: THREE.MeshStandardMaterial | null;
  brakeLightMat: THREE.MeshStandardMaterial | null;
  beamMat: THREE.MeshBasicMaterial | null;
  beamMeshes: THREE.Mesh[];
  ownedMaterials: THREE.Material[];
}

const MAX_PEDESTRIANS = 36;
const MAX_TRAFFIC = 14;
const CORE_PEDESTRIAN_RADIUS_M = 190;
const CORE_TRAFFIC_CENTER_X = 200;
const CORE_TRAFFIC_CENTER_Z = 250;
const CORE_TRAFFIC_RADIUS_M = 240;
const CORE_ROAD_MIN_LENGTH_M = 45;
const FOOTWAY_SURFACE_OFFSET_M = 0.06;
const ROAD_SURFACE_OFFSET_M = 0.09;
const STORY_NPC_WAVE_RANGE_M = 9.0;
const STORY_NPC_RING_RANGE_M = 20.0;
const DEFAULT_INITIAL_TIME_OF_DAY_HOURS = 17.1;
const DEFAULT_FOCAL_STORY_NPC_COUNT = 4;
const FOCAL_STORY_NPC_IDS: readonly string[] = [
  "npc_bilal",
  "npc_tariq",
  "staff_ustad_rashid",
  "staff_prof_mehreen",
  "npc_amina",
  "npc_naveed",
];

const STORY_NPC_MODELS: Readonly<
  Record<
    string,
    {
      key: CharacterModelKey;
      heightM: number;
      accessories: readonly CharacterAccessoryKind[];
      accentHex: string;
      idleAction: CharacterActionState | null;
    }
  >
> = {
  npc_tariq: {
    key: "man_casual",
    heightM: 1.8,
    accessories: ["backpack"],
    accentHex: "#4d5948",
    idleAction: null,
  },
  npc_bilal: {
    key: "man_casual2",
    heightM: 1.78,
    accessories: ["waistcoat"],
    accentHex: "#31363c",
    idleAction: null,
  },
  npc_amina: {
    key: "woman_casual",
    heightM: 1.7,
    accessories: ["dupatta", "sketchbook"],
    accentHex: "#8d5841",
    idleAction: "carry_sketchbook",
  },
  npc_hira: {
    key: "woman_adventurer",
    heightM: 1.72,
    accessories: ["backpack"],
    accentHex: "#335449",
    idleAction: null,
  },
  npc_sana: {
    key: "woman_suit",
    heightM: 1.71,
    accessories: ["backpack"],
    accentHex: "#54473c",
    idleAction: null,
  },
  npc_faraz: {
    key: "man_adventurer",
    heightM: 1.82,
    accessories: ["waistcoat"],
    accentHex: "#8c4a32",
    idleAction: "converse",
  },
  npc_zoya: {
    key: "woman_formal",
    heightM: 1.69,
    accessories: ["dupatta"],
    accentHex: "#6f4956",
    idleAction: "converse",
  },
  npc_naveed: {
    key: "man_worker",
    heightM: 1.79,
    accessories: ["waistcoat"],
    accentHex: "#4b4338",
    idleAction: null,
  },
  staff_dr_kamran: {
    key: "man_suit",
    heightM: 1.81,
    accessories: [],
    accentHex: "#334155",
    idleAction: "converse",
  },
  staff_prof_mehreen: {
    key: "woman_suit",
    heightM: 1.71,
    accessories: ["dupatta", "sketchbook"],
    accentHex: "#4b5563",
    idleAction: "carry_sketchbook",
  },
  staff_nurse_ayesha: {
    key: "woman_formal",
    heightM: 1.7,
    accessories: ["dupatta"],
    accentHex: "#e2e8f0",
    idleAction: null,
  },
  staff_coach_salman: {
    key: "man_adventurer",
    heightM: 1.82,
    accessories: [],
    accentHex: "#1e40af",
    idleAction: null,
  },
  staff_ustad_rashid: {
    key: "man_worker",
    heightM: 1.78,
    accessories: ["waistcoat"],
    accentHex: "#3f6212",
    idleAction: null,
  },
  staff_rashida_bibi: {
    key: "woman_casual",
    heightM: 1.69,
    accessories: ["dupatta"],
    accentHex: "#9a3412",
    idleAction: null,
  },
};

function accessoriesForScheduledStudent(agent: CampusStudentAgent): {
  accessories: CharacterAccessoryKind[];
  accentHex: string;
} {
  const style = agent.outfitStyle.toLowerCase();
  const isWoman = agent.modelKey.startsWith("woman_");
  if (style.includes("kurta") || style.includes("dupatta")) {
    return { accessories: isWoman ? ["dupatta"] : ["waistcoat"], accentHex: "#7b5241" };
  }
  if (style.includes("shalwar") || style.includes("waistcoat")) {
    return { accessories: ["waistcoat"], accentHex: "#333940" };
  }
  if (style.includes("sketch") || style.includes("studio") || style.includes("architecture")) {
    return {
      accessories: isWoman ? ["dupatta", "sketchbook"] : ["sketchbook"],
      accentHex: "#6b5a47",
    };
  }
  return { accessories: ["backpack"], accentHex: "#3f4b44" };
}

function actionForScheduledActivity(
  agent: CampusStudentAgent,
  agentIndex: number
): CharacterActionState | null {
  if (agent.speedMs > 0.18) {
    if (agent.activity === "library_study" && agentIndex % 3 === 0) return "carry_sketchbook";
    return null;
  }
  const distToDest = Math.hypot(
    agent.destination[0] - agent.position[0],
    agent.destination[1] - agent.position[1]
  );
  if (agent.activity === "cafeteria_seated" && distToDest <= 1.25) {
    return "sit_bench";
  }
  switch (agent.activity) {
    case "conversing":
    case "society_noticeboard":
      return "converse";
    case "library_study":
      return agentIndex % 2 === 0 ? "carry_sketchbook" : "phone_glance";
    case "sheltering_rain":
    case "cafeteria_queue":
    case "lecture_dwell":
      return agentIndex % 2 === 0 ? "phone_glance" : null;
    default:
      return null;
  }
}

const PEDESTRIAN_ROSTER: readonly { key: CharacterModelKey; heightM: number }[] = [
  { key: "man_casual", heightM: 1.78 },
  { key: "woman_casual", heightM: 1.7 },
  { key: "man_suit", heightM: 1.81 },
  { key: "woman_suit", heightM: 1.73 },
  { key: "man_casual2", heightM: 1.76 },
  { key: "woman_formal", heightM: 1.72 },
  { key: "man_worker", heightM: 1.83 },
  { key: "woman_adventurer", heightM: 1.75 },
];

const TRAFFIC_ARCHETYPES: readonly TrafficVehicleArchetype[] = [
  {
    id: "sedan",
    url: "/assets/models/vehicles/sedan.glb",
    targetLengthM: 3.75,
    maxSpeedMs: 8.6,
    lampHeightFraction: 0.37,
  },
  {
    id: "suv_luxury",
    url: "/assets/models/vehicles/suv_luxury.glb",
    targetLengthM: 4.15,
    maxSpeedMs: 8.4,
    lampHeightFraction: 0.36,
  },
  {
    id: "taxi",
    url: "/assets/models/vehicles/taxi.glb",
    targetLengthM: 3.85,
    maxSpeedMs: 8.9,
    lampHeightFraction: 0.32,
  },
  {
    id: "hatchback_sports",
    url: "/assets/models/vehicles/hatchback_sports.glb",
    targetLengthM: 3.95,
    maxSpeedMs: 9.2,
    lampHeightFraction: 0.38,
  },
  {
    id: "van",
    url: "/assets/models/vehicles/van.glb",
    targetLengthM: 4.15,
    maxSpeedMs: 7.8,
    lampHeightFraction: 0.33,
  },
  {
    id: "sedan_sports",
    url: "/assets/models/vehicles/sedan_sports.glb",
    targetLengthM: 3.95,
    maxSpeedMs: 9.8,
    lampHeightFraction: 0.38,
  },
  {
    id: "delivery",
    url: "/assets/models/vehicles/delivery.glb",
    targetLengthM: 4.55,
    maxSpeedMs: 7.4,
    lampHeightFraction: 0.27,
  },
];

/**
 * 4 dedicated plaza promenade loops verified clear of every building footprint,
 * the Knowledge Commons stone planter, parked vehicles, trees, and Story NPCs
 * within X: [185..255], Z: [220..335] so living pedestrians are immediately
 * strolling and pausing in front of the opening camera on frame 1.
 */
const PLAZA_PROMENADE_LOOPS: readonly (readonly PathPoint[])[] = [
  // Loop 1: Knowledge Commons Arrival Plaza Forecourt (immediately framing spawn)
  [
    [223, 323],
    [233, 325],
    [239, 317],
    [236, 304],
    [228, 294],
    [219, 295],
    [227, 304],
    [228, 316],
  ],
  // Loop 2: Civic Hall West Terrace & Scholar Roundabout Sidewalk (center camera sightline)
  [
    [191, 276],
    [202, 268],
    [213, 256],
    [221, 240],
    [226, 224],
    [218, 220],
    [206, 234],
    [196, 252],
    [186, 267],
  ],
  // Loop 3: Civic Hall South Courtyard & East Promenade
  [
    [231, 301],
    [240, 290],
    [251, 278],
    [255, 294],
    [254, 312],
    [244, 325],
    [235, 316],
  ],
  // Loop 4: Knowledge Commons South Arcade Walk
  [
    [186, 333],
    [203, 335],
    [220, 334],
    [220, 327],
    [206, 329],
    [191, 331],
  ],
  // Loop 5: Scholar Avenue 200 m Corridor Spine Walk (Z: 300 -> 125)
  [
    [216, 296],
    [218, 256],
    [214, 212],
    [212, 168],
    [218, 128],
    [224, 168],
    [222, 212],
    [224, 256],
    [223, 296],
  ],
];

/**
 * Guaranteed continuous closed boulevard loop circling Scholar Avenue,
 * Civic Hall, Margalla Grand Auditorium, and Knowledge Commons Plaza
 * (verified 0 building/tree/planter/parked-vehicle collisions and routed cleanly
 * outside the arrival plaza parking bay X:[210..226], Z:[298..315]).
 */
export const GUARANTEED_BOULEVARD_LOOP: readonly PathPoint[] = [
  [240.6, 338.7],
  [250.8, 331.3],
  [261.8, 321.6],
  [271.7, 310.8],
  [280.4, 298.9],
  [288.7, 284.7],
  [296.5, 263.7],
  [299.3, 252.0],
  [301.7, 228.1],
  [302.0, 204.0],
  [302.4, 181.7],
  [298.3, 139.1],
  [286.1, 136.9],
  [281.5, 134.4],
  [275.6, 123.3],
  [272.7, 112.6],
  [271.5, 101.4],
  [264.0, 93.0],
  [248.0, 96.5],
  [240.2, 103.2],
  [228.9, 119.9],
  [218.5, 140.0],
  [210.0, 162.0],
  [203.3, 182.5],
  [210.3, 191.8],
  [215.4, 202.3],
  [218.2, 213.6],
  [218.7, 225.2],
  [216.9, 236.7],
  [212.8, 247.6],
  [206.6, 257.4],
  [199.5, 266.8],
  [232.0, 274.0],
  [256.0, 294.0],
  [252.0, 326.0],
];

/**
 * Fallback Scholar Avenue central roundabout loop (matching OSM road_260070668)
 * inside X: [104..219], Z: [164..280] directly ahead of the opening camera.
 */
const SCHOLAR_ROUNDABOUT_FALLBACK: readonly PathPoint[] = [
  [103.1, 229.4],
  [102.8, 217.7],
  [104.7, 206.6],
  [109.4, 194.9],
  [115.9, 185.1],
  [122.3, 178.5],
  [131.8, 171.8],
  [142.4, 167.0],
  [153.8, 164.5],
  [161.6, 164.1],
  [173.2, 165.4],
  [184.3, 169.1],
  [194.5, 174.8],
  [203.3, 182.5],
  [210.3, 191.8],
  [215.4, 202.3],
  [218.2, 213.6],
  [218.7, 225.2],
  [216.9, 236.7],
  [212.8, 247.6],
  [206.6, 257.4],
  [198.5, 265.8],
  [192.3, 270.5],
  [181.9, 275.8],
  [170.6, 278.9],
  [158.9, 279.7],
  [147.4, 278.2],
  [136.3, 274.4],
  [126.2, 268.4],
  [117.6, 260.6],
  [110.7, 251.3],
  [105.8, 240.7],
];

const WHEEL_NAMES = new Set([
  "wheel-front-left",
  "wheel-front-right",
  "wheel-back-left",
  "wheel-back-right",
]);

const scratchBoxA = new THREE.Box3();
const scratchBoxB = new THREE.Box3();
const scratchVecA = new THREE.Vector3();
const scratchVecB = new THREE.Vector3();
const scratchSize = new THREE.Vector3();

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = normalizeAngleRad(target - current);
  return normalizeAngleRad(current + diff * clamp(alpha, 0, 1));
}

function seededFraction(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function computePolylineLength(points: readonly PathPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}

function findClosestPointIndex(
  points: readonly PathPoint[],
  tx: number,
  tz: number
): { dist: number; index: number } {
  let bestDist = Infinity;
  let bestIndex = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const d = Math.hypot(p[0] - tx, p[1] - tz);
    if (d < bestDist) {
      bestDist = d;
      bestIndex = i;
    }
  }
  return { dist: bestDist, index: bestIndex };
}

function detectClosedLoop(points: readonly PathPoint[]): { points: PathPoint[]; closed: boolean } {
  if (points.length < 4) {
    return { points: [...points], closed: false };
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const endGap = Math.hypot(first[0] - last[0], first[1] - last[1]);
  if (endGap < 12) {
    const trimmed = endGap < 0.5 ? points.slice(0, -1) : [...points];
    return { points: trimmed, closed: trimmed.length >= 3 };
  }
  return { points: [...points], closed: false };
}

/**
 * Slices a contiguous local window around `centerIndex` for very long campus
 * polylines (e.g. 2.4 km Indus Loop or 3.2 km perimeter walkways) so agents
 * continuously patrol the active vertical-slice spine rather than wandering away.
 */
function sliceLocalCorridor(
  points: readonly PathPoint[],
  centerIndex: number,
  halfSpanM: number
): { points: PathPoint[]; localCenterIdx: number } {
  if (points.length <= 4) {
    return { points: [...points], localCenterIdx: clamp(centerIndex, 0, Math.max(0, points.length - 1)) };
  }

  let startIdx = centerIndex;
  let backDist = 0;
  while (startIdx > 0 && backDist < halfSpanM) {
    const cur = points[startIdx]!;
    const prev = points[startIdx - 1]!;
    backDist += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    startIdx--;
  }

  let endIdx = centerIndex;
  let fwdDist = 0;
  while (endIdx < points.length - 1 && fwdDist < halfSpanM) {
    const cur = points[endIdx]!;
    const next = points[endIdx + 1]!;
    fwdDist += Math.hypot(next[0] - cur[0], next[1] - cur[1]);
    endIdx++;
  }

  if (endIdx - startIdx < 2) {
    startIdx = Math.max(0, centerIndex - 1);
    endIdx = Math.min(points.length - 1, centerIndex + 1);
  }

  return {
    points: points.slice(startIdx, endIdx + 1),
    localCenterIdx: clamp(centerIndex - startIdx, 0, Math.max(0, endIdx - startIdx)),
  };
}

function getSegmentEndpoints(
  path: readonly PathPoint[],
  closed: boolean,
  segIdx: number,
  dir: 1 | -1
): { a: PathPoint; b: PathPoint; nextIdx: number } | null {
  const n = path.length;
  if (n < 2) return null;
  if (closed) {
    const idx = ((segIdx % n) + n) % n;
    const nextIdx = (idx + dir + n) % n;
    return { a: path[idx]!, b: path[nextIdx]!, nextIdx };
  }
  const idx = clamp(segIdx, 0, n - 1);
  const nextIdx = idx + dir;
  if (nextIdx < 0 || nextIdx >= n) {
    return null;
  }
  return { a: path[idx]!, b: path[nextIdx]!, nextIdx };
}

function collectAndTuneVehicleMaterials(
  root: THREE.Object3D
): THREE.Material[] {
  const owned: THREE.Material[] = [];
  const seen = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const isWheel = obj.name.toLowerCase().includes("wheel");
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat || seen.has(mat)) continue;
      seen.add(mat);
      owned.push(mat);

      if (mat instanceof THREE.MeshStandardMaterial) {
        if (isWheel) {
          mat.roughness = Math.max(mat.roughness, 0.72);
          mat.metalness = Math.min(mat.metalness, 0.12);
          mat.envMapIntensity = 0.7;
        } else {
          mat.roughness = Math.min(mat.roughness, 0.36);
          mat.metalness = Math.max(mat.metalness, 0.22);
          mat.envMapIntensity = 1.15;
        }
        mat.needsUpdate = true;
      }
    }
  });

  return owned;
}

/**
 * Routes the southbound Knowledge Commons loop lane cleanly east of the arrival plaza
 * parking bay (`X:[210..226], Z:[298..315]`) so autonomous traffic never encroaches
 * on the parked Potohar Touring Sedan or player spawn (`GAME-01`).
 */
export function createArrivalClearedTrafficNetwork(): TrafficNetwork {
  const network = createDefaultH12TrafficNetwork();
  const clearedPoints: Array<[number, number]> = [
    [215, 228],
    [206, 256],
    [199.5, 266.8],
    [232.0, 274.0],
    [256.0, 294.0],
    [252.0, 326.0],
    [240.6, 338.7],
  ];

  const kcLane = network.lanes.find((l) => l.id === "lane_kc_loop_southbound");
  if (kcLane) {
    kcLane.points = clearedPoints;
    const totalLen = computePolylineLength(clearedPoints);
    kcLane.stopLineDistanceM = Math.max(8, totalLen - 12);
    kcLane.crossingZones = [
      {
        id: "cz_kc_plaza_north",
        distanceAlongLaneM: 58,
        halfWidthM: 3.0,
      },
      {
        id: "cz_kc_plaza_south",
        distanceAlongLaneM: Math.min(118, Math.max(76, totalLen - 28)),
        halfWidthM: 2.8,
      },
    ];
  }

  const bay2 = network.parkingBays.find((b) => b.id === "bay_kc_plaza_curb_2");
  if (bay2) {
    bay2.position = [257.8, 308.0];
    bay2.yawRad = Math.atan2(-4, 32);
    bay2.approachDistanceM = 96;
  }

  return network;
}

export class NpcAndTrafficSystem {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly storyNpcGroups = new Map<string, StoryNpcAgent>();
  private readonly campusSchedules: CampusScheduleSystem;
  private readonly trafficSim = new TrafficSimulation(createArrivalClearedTrafficNetwork());
  private readonly pedestrians: AmbientPedestrian[] = [];
  private readonly traffic: TrafficAgent[] = [];
  private readonly sharedDisposables: Array<{ dispose(): void }> = [];

  private readonly headlightLensGeo: THREE.PlaneGeometry;
  private readonly taillightLensGeo: THREE.PlaneGeometry;
  private readonly headlightBeamGeo: THREE.PlaneGeometry;
  private readonly ringMat: THREE.MeshBasicMaterial;

  private readonly lastPlayerPos = new THREE.Vector3();
  private activePedCount: number;
  private activeTrafficCount: number;
  private effectiveVisiblePedCount: number;
  private lastTimeOfDayHours: number;
  private protectedConversationActorId: string | null = null;
  private budgetOrderedIndices: number[] = [];
  private simTickCounter = 0;
  private elapsedSec = 0;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    worldData: H12WorldData,
    pedestrianCount: number,
    trafficCount: number,
    initOptions?: NpcAndTrafficInitOptions
  ) {
    this.scene = scene;
    this.root.name = "H12_NpcAndTraffic";
    this.activePedCount = Math.max(0, pedestrianCount);
    this.activeTrafficCount = Math.max(0, trafficCount);
    this.effectiveVisiblePedCount = this.activePedCount;

    const [spawnX, spawnY, spawnZ] = worldData.spawnPoint;
    this.lastPlayerPos.set(spawnX, spawnY, spawnZ);
    this.lastTimeOfDayHours =
      initOptions?.initialTimeOfDayHours ?? DEFAULT_INITIAL_TIME_OF_DAY_HOURS;
    const initialRainIntensity = initOptions?.initialRainIntensity ?? 0;

    // Match initial schedule clock to H12Engine Golden Hour (17.1) so frame 1 never triggers an exodus
    this.campusSchedules = new CampusScheduleSystem({
      initialTimeOfDayHours: this.lastTimeOfDayHours,
      initialRainIntensity,
      initialPlayerPos: [spawnX, spawnZ],
    });

    scene.add(this.root);

    // Shared UI indicator & planar vehicle lamp geometries (zero primitive Box/Sphere/Capsule humans or cars)
    const ringGeo = new THREE.RingGeometry(0.75, 0.95, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: "#d99b43",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    this.headlightLensGeo = new THREE.PlaneGeometry(0.28, 0.14);
    this.taillightLensGeo = new THREE.PlaneGeometry(0.28, 0.13);
    this.headlightBeamGeo = new THREE.PlaneGeometry(0.95, 3.8);
    this.headlightBeamGeo.rotateX(-Math.PI / 2);

    this.sharedDisposables.push(
      ringGeo,
      this.ringMat,
      this.headlightLensGeo,
      this.taillightLensGeo,
      this.headlightBeamGeo
    );

    // 1. Named Story NPCs rendered with rigged CC0 adult humanoids
    this.initStoryNpcs(ringGeo);

    // 2. Living Adult Pedestrians prioritized around Knowledge Commons Plaza & Scholar Avenue
    this.initPedestrians(worldData, spawnX, spawnZ);

    // 3. Sculpted CC0 GLB Campus Traffic driven by left-hand lane-graph TrafficSimulation + boulevard loop
    this.trafficSim.spawnDefaultH12Fleet();
    this.initTraffic(worldData);
  }

  private initStoryNpcs(ringGeo: THREE.RingGeometry): void {
    for (const npc of ALL_NAMED_CAMPUS_NPCS) {
      const mapping = STORY_NPC_MODELS[npc.id] ?? {
        key: (npc.modelKey ?? "man_suit") as CharacterModelKey,
        heightM: 1.78,
        accessories: [],
        accentHex: npc.shirtColor,
        idleAction: null,
      };
      const character = new RiggedCharacter(CHARACTER_MODEL_URLS[mapping.key], mapping.heightM);
      if (npc.staffRole) {
        character.applyCampusRoleStyling(npc.staffRole);
      }
      if (mapping.accessories.length > 0) {
        character.setAccessories(mapping.accessories, mapping.accentHex);
      }

      const g = new THREE.Group();
      g.name = `StoryNpc_${npc.id}`;

      const ring = new THREE.Mesh(ringGeo, this.ringMat);
      ring.position.y = 0.06;
      ring.visible = false;

      g.add(character.root, ring);
      const groundY = isInActionArena(npc.position[0], npc.position[2])
        ? sampleTerrainHeight(ACTION_ARENA_CENTER[0], ACTION_ARENA_CENTER[2])
        : sampleTerrainHeight(npc.position[0], npc.position[2]);
      const y = groundY + FOOTWAY_SURFACE_OFFSET_M;
      g.position.set(npc.position[0], y, npc.position[2]);
      g.rotation.y = npc.yawRad;
      this.root.add(g);

      this.storyNpcGroups.set(npc.id, {
        actorId: `story:${npc.id}`,
        npc,
        group: g,
        character,
        ring,
        baseYaw: npc.yawRad,
        idleAction: mapping.idleAction,
        currentYaw: npc.yawRad,
        lodTier: classifyPopulationLodTier(
          Math.hypot(
            npc.position[0] - this.lastPlayerPos.x,
            npc.position[2] - this.lastPlayerPos.z
          )
        ),
        animAccumDt: 0,
      });
    }
  }

  private initPedestrians(worldData: H12WorldData, spawnX: number, spawnZ: number): void {
    const scheduledAgents = this.campusSchedules.getAgents();
    const ambientSlotCount = Math.max(0, MAX_PEDESTRIANS - scheduledAgents.length);

    // Build ambient routes for slots [scheduledAgents.length .. MAX_PEDESTRIANS - 1]:
    // Priority 1: Dedicated focal plaza promenade loops & Scholar Avenue 200 m corridor
    // directly framing the arrival courtyard, Bilal's transit plaza, Civic Hall approach, and Knowledge Commons arcade.
    const ambientRoutes: RouteDef[] = [];
    const plazaAssignments: readonly { loopIdx: number; segIdx: number; t: number; dir: 1 | -1 }[] = [
      { loopIdx: 0, segIdx: 4, t: 0.25, dir: 1 }, // Arrival plaza forecourt straight ahead (~17 m)
      { loopIdx: 0, segIdx: 5, t: 0.45, dir: 1 }, // Arrival plaza west-center sightline (~16 m)
      { loopIdx: 1, segIdx: 1, t: 0.3, dir: 1 }, // Civic Hall west terrace in camera sightline (~50 m)
      { loopIdx: 2, segIdx: 0, t: 0.4, dir: 1 }, // Civic Hall south courtyard (~18 m)
      { loopIdx: 4, segIdx: 0, t: 0.35, dir: 1 }, // Scholar Avenue 200 m corridor near segment (~30 m)
      { loopIdx: 4, segIdx: 2, t: 0.4, dir: 1 }, // Scholar Avenue 200 m corridor mid segment (~110 m)
      { loopIdx: 3, segIdx: 1, t: 0.5, dir: 1 }, // Knowledge Commons south arcade (~24 m)
      { loopIdx: 0, segIdx: 6, t: 0.35, dir: 1 }, // Knowledge Commons east walk (~9 m)
    ];

    for (const assign of plazaAssignments) {
      if (ambientRoutes.length >= ambientSlotCount) break;
      const pts = PLAZA_PROMENADE_LOOPS[assign.loopIdx]!;
      ambientRoutes.push({
        points: [...pts],
        closed: true,
        startSegIdx: assign.segIdx % pts.length,
        startT: assign.t,
        startDir: assign.dir,
      });
    }

    // Priority 2: Closest real OSM footways within <= 190 m of spawn with local corridor slicing
    interface RankedFootway {
      points: PathPoint[];
      dist: number;
      closestIndex: number;
      lengthM: number;
    }

    const usableFootways = worldData.footways.filter((w) => w.points.length >= 2);
    const coreFootways: RankedFootway[] = [];
    const outerFootways: RankedFootway[] = [];

    for (const fw of usableFootways) {
      const lengthM = computePolylineLength(fw.points);
      if (lengthM < 6) continue;
      const { dist, index } = findClosestPointIndex(fw.points, spawnX, spawnZ);
      const entry: RankedFootway = {
        points: fw.points,
        dist,
        closestIndex: index,
        lengthM,
      };
      if (dist <= CORE_PEDESTRIAN_RADIUS_M) {
        coreFootways.push(entry);
      } else {
        outerFootways.push(entry);
      }
    }

    coreFootways.sort((a, b) => a.dist - b.dist);
    outerFootways.sort((a, b) => a.dist - b.dist);

    const footwayPool = coreFootways.length > 0 ? coreFootways : outerFootways;
    let fillerIdx = 0;
    while (ambientRoutes.length < ambientSlotCount) {
      if (footwayPool.length > 0) {
        const fw = footwayPool[fillerIdx % footwayPool.length]!;
        const pass = Math.floor(fillerIdx / footwayPool.length);
        const sliced =
          fw.lengthM > 260
            ? sliceLocalCorridor(fw.points, fw.closestIndex, 130)
            : { points: [...fw.points], localCenterIdx: fw.closestIndex };
        const closedCheck = detectClosedLoop(sliced.points);
        const pts = closedCheck.points;
        const maxSeg = closedCheck.closed ? pts.length : Math.max(1, pts.length - 1);
        const startSegIdx = clamp(
          sliced.localCenterIdx + (pass % 2 === 0 ? 0 : 1),
          0,
          Math.max(0, maxSeg - 1)
        );
        const dir: 1 | -1 = fillerIdx % 2 === 0 ? 1 : -1;
        const safeSeg =
          !closedCheck.closed && dir === -1 && startSegIdx === 0
            ? Math.min(1, pts.length - 1)
            : !closedCheck.closed && dir === 1 && startSegIdx >= pts.length - 1
              ? Math.max(0, pts.length - 2)
              : startSegIdx;
        ambientRoutes.push({
          points: pts,
          closed: closedCheck.closed,
          startSegIdx: safeSeg,
          startT: (0.2 + fillerIdx * 0.23) % 0.85,
          startDir: dir,
        });
      } else {
        const fallbackLoop = PLAZA_PROMENADE_LOOPS[fillerIdx % PLAZA_PROMENADE_LOOPS.length]!;
        ambientRoutes.push({
          points: [...fallbackLoop],
          closed: true,
          startSegIdx: fillerIdx % fallbackLoop.length,
          startT: (fillerIdx * 0.31) % 0.9,
          startDir: fillerIdx % 2 === 0 ? 1 : -1,
        });
      }
      fillerIdx++;
    }

    // 1. Scheduled Campus Students (slots 0..23): placed immediately at their simulation-time positions
    for (let i = 0; i < scheduledAgents.length && i < MAX_PEDESTRIANS; i++) {
      const scheduledAgent = scheduledAgents[i]!;
      const modelKey = scheduledAgent.modelKey as CharacterModelKey;
      const baseHeightM = modelKey.startsWith("woman_") ? 1.7 : 1.78;
      const character = new RiggedCharacter(CHARACTER_MODEL_URLS[modelKey], baseHeightM);
      const shoulderScale = clamp(
        0.95 + seededFraction(i * 29 + 13) * 0.12 + (scheduledAgent.heightScale - 1.0) * 0.25,
        0.94,
        1.08
      );
      character.setBodyProportions(scheduledAgent.heightScale, shoulderScale);
      const acc = accessoriesForScheduledStudent(scheduledAgent);
      character.setAccessories(acc.accessories, acc.accentHex);

      const g = new THREE.Group();
      g.name = `Pedestrian_${scheduledAgent.id}`;
      g.add(character.root);

      const px = scheduledAgent.position[0];
      const pz = scheduledAgent.position[1];
      const py = sampleTerrainHeight(px, pz) + FOOTWAY_SURFACE_OFFSET_M;
      const initYaw =
        scheduledAgent.speedMs > 0.15 ? scheduledAgent.yawRad : scheduledAgent.gazeYawRad;

      g.position.set(px, py, pz);
      g.rotation.y = initYaw;
      this.root.add(g);

      const fallbackLoop = PLAZA_PROMENADE_LOOPS[i % PLAZA_PROMENADE_LOOPS.length]!;
      const distToSpawn = Math.hypot(px - spawnX, pz - spawnZ);
      const scheduleVisible = scheduledAgent.entranceFadeAlpha > 0.08;

      this.pedestrians.push({
        actorId: `ped:${scheduledAgent.id}`,
        kind: "scheduled_student",
        scheduledAgentId: scheduledAgent.id,
        scheduledAgentIndex: i,
        group: g,
        character,
        path: [...fallbackLoop],
        closed: true,
        segIdx: 0,
        t: 0,
        dir: 1,
        baseSpeed: 1.4,
        currentSpeed: scheduledAgent.speedMs,
        yaw: initYaw,
        sideOffsetM: 0,
        state: scheduledAgent.speedMs > 0.15 ? "walking" : "paused",
        stateTimer: 8.0,
        gazeOffsetRad: 0,
        pos: new THREE.Vector3(px, py, pz),
        budgetEnabled: false,
        scheduleVisible,
        entranceFadeAlpha: scheduledAgent.entranceFadeAlpha,
        activity: scheduledAgent.activity,
        lodTier: classifyPopulationLodTier(distToSpawn),
        animAccumDt: 0,
      });
    }

    // 2. Ambient Focal Plaza & Scholar Avenue Corridor Promenaders (slots 24..35)
    for (let a = 0; a < ambientRoutes.length; a++) {
      const slotIndex = this.pedestrians.length;
      const route = ambientRoutes[a]!;
      const preset = PEDESTRIAN_ROSTER[slotIndex % PEDESTRIAN_ROSTER.length]!;
      const modelKey = preset.key;
      const baseHeightM = modelKey.startsWith("woman_") ? 1.7 : 1.78;
      const character = new RiggedCharacter(CHARACTER_MODEL_URLS[modelKey], baseHeightM);
      const heightScale = clamp(0.95 + seededFraction(slotIndex * 17 + 3) * 0.11, 0.93, 1.08);
      const shoulderScale = clamp(0.95 + seededFraction(slotIndex * 37 + 19) * 0.11, 0.94, 1.08);
      character.setBodyProportions(heightScale, shoulderScale);
      character.setAccessories(
        modelKey.startsWith("woman_") ? ["dupatta"] : ["backpack"],
        modelKey.startsWith("woman_") ? "#7b5241" : "#3f4b44"
      );

      const g = new THREE.Group();
      g.name = `Pedestrian_ambient_${slotIndex}`;
      g.add(character.root);

      const seg = getSegmentEndpoints(route.points, route.closed, route.startSegIdx, route.startDir);
      const startA = seg ? seg.a : route.points[0]!;
      const startB = seg ? seg.b : route.points[Math.min(1, route.points.length - 1)]!;
      const px = startA[0] + (startB[0] - startA[0]) * route.startT;
      const pz = startA[1] + (startB[1] - startA[1]) * route.startT;
      const py = sampleTerrainHeight(px, pz) + FOOTWAY_SURFACE_OFFSET_M;
      const initYaw = Math.atan2(startB[0] - startA[0], startB[1] - startA[1]);

      g.position.set(px, py, pz);
      g.rotation.y = initYaw;
      this.root.add(g);

      const startPaused = a % 5 === 2;
      const baseSpeed = 1.25 + seededFraction(slotIndex * 31 + 11) * 0.4;
      const initialTimer = startPaused
        ? 3.0 + seededFraction(slotIndex * 19 + 5) * 3.0
        : 6.0 + seededFraction(slotIndex * 23 + 7) * 14.0;
      const distToSpawn = Math.hypot(px - spawnX, pz - spawnZ);

      this.pedestrians.push({
        actorId: `ped:ambient_${slotIndex}`,
        kind: "ambient_pedestrian",
        scheduledAgentId: null,
        scheduledAgentIndex: null,
        group: g,
        character,
        path: route.points,
        closed: route.closed,
        segIdx: route.startSegIdx,
        t: route.startT,
        dir: route.startDir,
        baseSpeed,
        currentSpeed: startPaused ? 0 : baseSpeed,
        yaw: initYaw,
        sideOffsetM: 0,
        state: startPaused ? "paused" : "walking",
        stateTimer: initialTimer,
        gazeOffsetRad: (seededFraction(slotIndex * 41 + 9) - 0.5) * 0.9,
        pos: new THREE.Vector3(px, py, pz),
        budgetEnabled: false,
        scheduleVisible: true,
        entranceFadeAlpha: 1.0,
        activity: startPaused ? "plaza_pause" : "plaza_promenade",
        lodTier: classifyPopulationLodTier(distToSpawn),
        animAccumDt: 0,
      });
    }

    this.recomputeBudgetSelection(this.lastPlayerPos, this.effectiveVisiblePedCount);
  }

  private initTraffic(worldData: H12WorldData): void {
    // Rank OSM roads near the Scholar Avenue / Knowledge Commons / Civic Hall / Indus Loop corridor
    interface RankedRoad {
      id: string;
      name: string;
      points: PathPoint[];
      closed: boolean;
      distCore: number;
      closestIndex: number;
      lengthM: number;
      width: number;
    }

    const coreRoads: RankedRoad[] = [];
    const outerRoads: RankedRoad[] = [];

    for (const r of worldData.roads) {
      if (r.points.length < 2) continue;
      // Avoid routing autonomous traffic straight over the arrival plaza road where the player & sedan spawn
      if (r.id === "road_1213442936") continue;
      const lengthM = computePolylineLength(r.points);
      if (lengthM < CORE_ROAD_MIN_LENGTH_M) continue;

      const closedCheck = detectClosedLoop(r.points);
      const { dist, index } = findClosestPointIndex(
        closedCheck.points,
        CORE_TRAFFIC_CENTER_X,
        CORE_TRAFFIC_CENTER_Z
      );
      const entry: RankedRoad = {
        id: r.id,
        name: r.name,
        points: closedCheck.points,
        closed: closedCheck.closed,
        distCore: dist,
        closestIndex: index,
        lengthM,
        width: r.width,
      };
      if (dist <= CORE_TRAFFIC_RADIUS_M) {
        coreRoads.push(entry);
      } else {
        outerRoads.push(entry);
      }
    }

    coreRoads.sort((a, b) => a.distCore - b.distCore);
    outerRoads.sort((a, b) => a.distCore - b.distCore);

    // Find key central corridors if present in worldData
    const roundaboutRoad = coreRoads.find((r) => r.closed && r.distCore < 60) ?? null;
    const roundaboutPts: PathPoint[] = roundaboutRoad
      ? roundaboutRoad.points
      : [...SCHOLAR_ROUNDABOUT_FALLBACK];

    const crescentRoad =
      coreRoads.find((r) => !r.closed && r.id === "road_1213442937") ??
      coreRoads.find((r) => !r.closed && r.distCore < 110 && r.lengthM >= 120) ??
      null;

    const indusRoad =
      coreRoads.find((r) => r.name.toLowerCase().includes("indus")) ??
      coreRoads.find((r) => !r.closed && r.width >= 8.0) ??
      null;

    const indusSlice = indusRoad
      ? sliceLocalCorridor(indusRoad.points, indusRoad.closestIndex, 240)
      : null;

    const remainingCoreRoads = coreRoads.filter(
      (r) =>
        r !== roundaboutRoad &&
        r !== crescentRoad &&
        r !== indusRoad
    );

    interface TrafficSlotPlan {
      path: PathPoint[];
      closed: boolean;
      startSegIdx: number;
      startT: number;
      startDir: 1 | -1;
      laneOffsetM: number;
    }

    const makeOpenPlan = (
      pts: PathPoint[],
      centerIdx: number,
      dir: 1 | -1,
      t: number,
      laneOffsetM: number
    ): TrafficSlotPlan => {
      const safeSeg =
        dir === -1 && centerIdx <= 0
          ? Math.min(1, pts.length - 1)
          : dir === 1 && centerIdx >= pts.length - 1
            ? Math.max(0, pts.length - 2)
            : centerIdx;
      return {
        path: pts,
        closed: false,
        startSegIdx: safeSeg,
        startT: t,
        startDir: dir,
        laneOffsetM,
      };
    };

    const boulevardPts = [...GUARANTEED_BOULEVARD_LOOP];
    const boulevardLen = boulevardPts.length;
    const rbLen = roundaboutPts.length;

    const slotPlans: TrafficSlotPlan[] = [
      // Slot 0: Grand Boulevard approaching Knowledge Commons Plaza straight ahead in opening camera
      {
        path: boulevardPts,
        closed: true,
        startSegIdx: Math.min(boulevardLen - 1, 29),
        startT: 0.35,
        startDir: 1,
        laneOffsetM: 1.35,
      },
      // Slot 1: Scholar Avenue Central Roundabout dead-center in opening camera view
      {
        path: roundaboutPts,
        closed: true,
        startSegIdx: Math.min(rbLen - 1, Math.floor(rbLen * 0.56)),
        startT: 0.25,
        startDir: 1,
        laneOffsetM: 1.4,
      },
      // Slot 2: Knowledge Commons South Crescent (or boulevard south-east) heading SW past plaza
      crescentRoad
        ? makeOpenPlan(
            crescentRoad.points,
            Math.min(crescentRoad.points.length - 2, 5),
            1,
            0.3,
            1.45
          )
        : {
            path: boulevardPts,
            closed: true,
            startSegIdx: 2,
            startT: 0.2,
            startDir: 1,
            laneOffsetM: 1.35,
          },
      // Slot 3: Grand Boulevard sweeping north-east past Civic Hall East
      {
        path: boulevardPts,
        closed: true,
        startSegIdx: 4,
        startT: 0.4,
        startDir: 1,
        laneOffsetM: 1.35,
      },
      // Slot 4: Scholar Avenue Central Roundabout rounding south-west arc toward plaza
      {
        path: roundaboutPts,
        closed: true,
        startSegIdx: Math.min(rbLen - 1, Math.floor(rbLen * 0.8)),
        startT: 0.4,
        startDir: 1,
        laneOffsetM: 1.4,
      },
      // Slot 5: Indus Loop core boulevard (8.4m wide) cruising past Knowledge Commons SE
      indusSlice
        ? makeOpenPlan(
            indusSlice.points,
            clamp(indusSlice.localCenterIdx + 1, 0, indusSlice.points.length - 2),
            1,
            0.35,
            1.85
          )
        : {
            path: boulevardPts,
            closed: true,
            startSegIdx: 12,
            startT: 0.3,
            startDir: 1,
            laneOffsetM: 1.35,
          },
      // Slot 6: Grand Boulevard descending past Margalla Grand Auditorium toward Civic Hall
      {
        path: boulevardPts,
        closed: true,
        startSegIdx: Math.min(boulevardLen - 1, 20),
        startT: 0.25,
        startDir: 1,
        laneOffsetM: 1.35,
      },
      // Slot 7: Opposite-lane traffic on Knowledge Commons South Crescent cruising NE
      crescentRoad
        ? makeOpenPlan(
            crescentRoad.points,
            clamp(crescentRoad.points.length - 4, 1, crescentRoad.points.length - 1),
            -1,
            0.35,
            1.45
          )
        : {
            path: roundaboutPts,
            closed: true,
            startSegIdx: Math.min(rbLen - 1, Math.floor(rbLen * 0.25)),
            startT: 0.5,
            startDir: 1,
            laneOffsetM: 1.4,
          },
      // Slot 8: Scholar Avenue Central Roundabout north arc
      {
        path: roundaboutPts,
        closed: true,
        startSegIdx: Math.min(rbLen - 1, Math.floor(rbLen * 0.28)),
        startT: 0.3,
        startDir: 1,
        laneOffsetM: 1.4,
      },
      // Slot 9: Opposite-lane traffic on Indus Loop core cruising NE
      indusSlice
        ? makeOpenPlan(
            indusSlice.points,
            clamp(indusSlice.localCenterIdx + 3, 1, indusSlice.points.length - 1),
            -1,
            0.4,
            1.85
          )
        : {
            path: boulevardPts,
            closed: true,
            startSegIdx: 14,
            startT: 0.5,
            startDir: 1,
            laneOffsetM: 1.35,
          },
    ];

    // Fill slots 10..13 (for Ultra/Cinematic presets) from remaining prioritized core/outer OSM roads
    const extraRoads = [...remainingCoreRoads, ...outerRoads];
    let extraCursor = 0;
    while (slotPlans.length < MAX_TRAFFIC) {
      const road = extraRoads[extraCursor % Math.max(1, extraRoads.length)];
      if (road) {
        const sliced =
          !road.closed && road.lengthM > 420
            ? sliceLocalCorridor(road.points, road.closestIndex, 220)
            : { points: road.points, localCenterIdx: road.closestIndex };
        const dir: 1 | -1 = extraCursor % 2 === 0 ? 1 : -1;
        const laneOffsetM = road.width >= 7.5 ? 1.8 : 1.4;
        if (road.closed) {
          slotPlans.push({
            path: sliced.points,
            closed: true,
            startSegIdx: sliced.localCenterIdx % sliced.points.length,
            startT: (0.2 + extraCursor * 0.29) % 0.85,
            startDir: 1,
            laneOffsetM,
          });
        } else {
          slotPlans.push(
            makeOpenPlan(
              sliced.points,
              sliced.localCenterIdx,
              dir,
              (0.2 + extraCursor * 0.29) % 0.85,
              laneOffsetM
            )
          );
        }
      } else {
        slotPlans.push({
          path: boulevardPts,
          closed: true,
          startSegIdx: (extraCursor * 7) % boulevardLen,
          startT: 0.5,
          startDir: 1,
          laneOffsetM: 1.35,
        });
      }
      extraCursor++;
    }

    for (let i = 0; i < slotPlans.length; i++) {
      const plan = slotPlans[i]!;
      const archetype = TRAFFIC_ARCHETYPES[i % TRAFFIC_ARCHETYPES.length]!;
      const g = new THREE.Group();
      g.name = `Traffic_${archetype.id}_${i}`;
      g.rotation.order = "YXZ";

      const seg = getSegmentEndpoints(plan.path, plan.closed, plan.startSegIdx, plan.startDir);
      const a = seg ? seg.a : plan.path[0]!;
      const b = seg ? seg.b : plan.path[Math.min(1, plan.path.length - 1)]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const segLen = Math.hypot(dx, dz) || 1;
      const fwdX = dx / segLen;
      const fwdZ = dz / segLen;
      // Left-hand Pakistani lane offset: local +X (left) in world XZ is (+fwdZ, -fwdX)
      const cx = a[0] + dx * plan.startT + fwdZ * plan.laneOffsetM;
      const cz = a[1] + dz * plan.startT - fwdX * plan.laneOffsetM;
      const cy = sampleTerrainHeight(cx, cz) + ROAD_SURFACE_OFFSET_M;
      const initYaw = Math.atan2(dx, dz);

      g.position.set(cx, cy, cz);
      g.rotation.set(0, initYaw, 0);
      g.visible = i < this.activeTrafficCount;
      this.root.add(g);

      const speedJitter = (seededFraction(i * 29 + 7) - 0.5) * 1.1;
      const maxSpeed = clamp(archetype.maxSpeedMs + speedJitter, 6.8, 10.6);

      const agent: TrafficAgent = {
        group: g,
        path: plan.path,
        closed: plan.closed,
        laneOffsetM: plan.laneOffsetM,
        archetype,
        segIdx: plan.startSegIdx,
        t: plan.startT,
        dir: plan.startDir,
        speed: maxSpeed * 0.72,
        maxSpeed,
        pos: new THREE.Vector3(cx, cy, cz),
        yaw: initYaw,
        pitch: 0,
        roll: 0,
        wheelSpinRad: seededFraction(i * 13 + 2) * Math.PI * 2,
        wheelSpinSign: 1,
        wheelRadiusM: 0.34,
        wheelbaseM: 2.4,
        trackWidthM: 1.6,
        stuckTimer: 0,
        braking: false,
        modelRoot: null,
        wheels: [],
        headlightMat: null,
        brakeLightMat: null,
        beamMat: null,
        beamMeshes: [],
        ownedMaterials: [],
      };

      this.traffic.push(agent);
      this.loadTrafficVehicleGlb(agent);
    }
  }

  private loadTrafficVehicleGlb(agent: TrafficAgent): void {
    cloneNormalizedGlb(agent.archetype.url, {
      targetLengthM: agent.archetype.targetLengthM,
      anchorBottom: true,
      castShadow: false,
      receiveShadow: true,
    })
      .then((modelWrapper) => {
        const ownedMats = collectAndTuneVehicleMaterials(modelWrapper);

        // Clean async disposal guard: never leak meshes or cloned materials if disposed before load finishes
        if (this.disposed) {
          for (const mat of ownedMats) {
            mat.dispose();
          }
          return;
        }

        // Measure wheel positions in isolated normalized wrapper space to guarantee +Z forward orientation
        modelWrapper.updateMatrixWorld(true);
        const wheels: THREE.Object3D[] = [];
        let frontLeft: THREE.Object3D | null = null;
        let frontRight: THREE.Object3D | null = null;
        let backLeft: THREE.Object3D | null = null;
        let backRight: THREE.Object3D | null = null;

        modelWrapper.traverse((obj) => {
          const lower = obj.name.toLowerCase();
          if (WHEEL_NAMES.has(lower)) {
            wheels.push(obj);
            if (lower === "wheel-front-left") frontLeft = obj;
            else if (lower === "wheel-front-right") frontRight = obj;
            else if (lower === "wheel-back-left") backLeft = obj;
            else if (lower === "wheel-back-right") backRight = obj;
          }
        });

        const frontSample: THREE.Object3D | null = frontLeft ?? frontRight;
        const backSample: THREE.Object3D | null = backLeft ?? backRight;

        if (frontSample && backSample) {
          scratchBoxA.setFromObject(frontSample).getCenter(scratchVecA);
          scratchBoxB.setFromObject(backSample).getCenter(scratchVecB);

          // Orient headlights/front strictly toward +Z (matching Math.atan2(dx, dz) forward yaw)
          if (scratchVecA.z < scratchVecB.z) {
            modelWrapper.rotation.y = Math.PI;
            agent.wheelSpinSign = -1;
          } else {
            modelWrapper.rotation.y = 0;
            agent.wheelSpinSign = 1;
          }

          agent.wheelbaseM = clamp(Math.abs(scratchVecA.z - scratchVecB.z), 1.6, 3.8);
          scratchBoxA.getSize(scratchSize);
          if (Number.isFinite(scratchSize.y) && scratchSize.y > 0.15) {
            agent.wheelRadiusM = clamp(scratchSize.y * 0.5, 0.22, 0.55);
          }
        }

        if (frontLeft && frontRight) {
          scratchBoxA.setFromObject(frontLeft).getCenter(scratchVecA);
          scratchBoxB.setFromObject(frontRight).getCenter(scratchVecB);
          agent.trackWidthM = clamp(Math.abs(scratchVecA.x - scratchVecB.x), 1.1, 2.4);
        }

        // Subtle lower-slung sedan/hatch profile matching real campus vehicle proportions
        if (!/van|delivery/i.test(agent.archetype.url)) {
          modelWrapper.scale.y *= 0.82;
        }

        // Recompute bounds after orientation normalization & center horizontally while keeping wheels grounded at y = 0
        modelWrapper.updateMatrixWorld(true);
        const bodyBox = new THREE.Box3().setFromObject(modelWrapper);
        if (!bodyBox.isEmpty()) {
          const centerX = (bodyBox.min.x + bodyBox.max.x) * 0.5;
          const centerZ = (bodyBox.min.z + bodyBox.max.z) * 0.5;
          modelWrapper.position.x -= centerX;
          modelWrapper.position.z -= centerZ;
          modelWrapper.position.y -= bodyBox.min.y;
          modelWrapper.updateMatrixWorld(true);
          bodyBox.setFromObject(modelWrapper);
        }

        // Attach emissive planar headlights, brake lights, and subtle night headlight road pools
        const headlightMat = new THREE.MeshStandardMaterial({
          color: "#fff8df",
          emissive: new THREE.Color("#ffe7ad"),
          emissiveIntensity: 0.3,
          roughness: 0.2,
          metalness: 0.1,
        });
        const brakeLightMat = new THREE.MeshStandardMaterial({
          color: "#7a1414",
          emissive: new THREE.Color("#ff2424"),
          emissiveIntensity: 0.2,
          roughness: 0.25,
          metalness: 0.1,
        });
        const beamMat = new THREE.MeshBasicMaterial({
          color: "#ffeec2",
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        ownedMats.push(headlightMat, brakeLightMat, beamMat);

        const size = bodyBox.getSize(scratchSize);
        const halfW = Math.max(0.65, size.x * 0.5);
        const lampX = halfW * 0.62;
        const lampY = Math.max(0.42, bodyBox.min.y + size.y * agent.archetype.lampHeightFraction);
        const frontZ = bodyBox.max.z + 0.018;
        const rearZ = bodyBox.min.z - 0.018;

        const hlLeft = new THREE.Mesh(this.headlightLensGeo, headlightMat);
        hlLeft.position.set(lampX, lampY, frontZ);
        const hlRight = new THREE.Mesh(this.headlightLensGeo, headlightMat);
        hlRight.position.set(-lampX, lampY, frontZ);

        const blLeft = new THREE.Mesh(this.taillightLensGeo, brakeLightMat);
        blLeft.position.set(lampX, lampY + 0.04, rearZ);
        blLeft.rotation.y = Math.PI;
        const blRight = new THREE.Mesh(this.taillightLensGeo, brakeLightMat);
        blRight.position.set(-lampX, lampY + 0.04, rearZ);
        blRight.rotation.y = Math.PI;

        const beamLeft = new THREE.Mesh(this.headlightBeamGeo, beamMat);
        beamLeft.position.set(lampX * 0.85, 0.06, frontZ + 2.05);
        beamLeft.visible = false;
        const beamRight = new THREE.Mesh(this.headlightBeamGeo, beamMat);
        beamRight.position.set(-lampX * 0.85, 0.06, frontZ + 2.05);
        beamRight.visible = false;

        const lampRig = new THREE.Group();
        lampRig.name = "TrafficLampRig";
        lampRig.add(hlLeft, hlRight, blLeft, blRight, beamLeft, beamRight);

        agent.modelRoot = modelWrapper;
        agent.wheels = wheels;
        agent.headlightMat = headlightMat;
        agent.brakeLightMat = brakeLightMat;
        agent.beamMat = beamMat;
        agent.beamMeshes = [beamLeft, beamRight];
        agent.ownedMaterials = ownedMats;

        agent.group.add(modelWrapper, lampRig);
      })
      .catch((error: unknown) => {
        if (this.disposed) return;
        if (typeof window !== "undefined") {
          console.warn(`[NpcAndTrafficSystem] Failed to load "${agent.archetype.url}":`, error);
        }
      });
  }

  private isProtectedPedestrian(ped: AmbientPedestrian): boolean {
    if (!this.protectedConversationActorId) return false;
    return (
      ped.actorId === this.protectedConversationActorId ||
      (ped.scheduledAgentId !== null &&
        ped.scheduledAgentId === this.protectedConversationActorId)
    );
  }

  private recomputeBudgetSelection(referencePos: THREE.Vector3, maxActiveCount: number): void {
    const candidates: BudgetCandidate[] = new Array(this.pedestrians.length);
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const distToPlayerM = Math.hypot(ped.pos.x - referencePos.x, ped.pos.z - referencePos.z);
      const isProtected = this.isProtectedPedestrian(ped);
      const inFocalSightline =
        isPointInFocalPlazaSightline(ped.pos.x, ped.pos.z) || distToPlayerM <= 32;
      const inCorridor200m =
        distToPlayerM <= DEFAULT_CORRIDOR_RADIUS_M &&
        ped.pos.x >= 160 &&
        ped.pos.x <= 270 &&
        ped.pos.z >= 100 &&
        ped.pos.z <= 345;

      candidates[i] = {
        index: i,
        actorId: ped.actorId,
        isScheduled: ped.kind === "scheduled_student",
        isLoaded: ped.character.isReady(),
        scheduleVisible: ped.scheduleVisible || isProtected,
        distanceToPlayerM: distToPlayerM,
        inFocalSightline,
        inCorridor200m,
        previouslyEnabled: ped.budgetEnabled,
      };
    }

    const selection = selectBudgetedIndices(candidates, {
      maxActiveCount,
      protectedActorId: this.protectedConversationActorId,
    });
    this.budgetOrderedIndices = [...selection.orderedIndices];

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const enabled = selection.selectedIndices.has(i);
      const visible = enabled && (ped.scheduleVisible || this.isProtectedPedestrian(ped));
      ped.budgetEnabled = enabled;
      ped.group.visible = visible;
    }
  }

  public setProtectedConversationActor(actorId: string | null): void {
    this.protectedConversationActorId = actorId;
    if (!this.disposed) {
      this.recomputeBudgetSelection(this.lastPlayerPos, this.effectiveVisiblePedCount);
    }
  }

  public setCounts(pedestrianCount: number, trafficCount: number): void {
    this.activePedCount = Math.max(0, pedestrianCount);
    this.activeTrafficCount = Math.max(0, trafficCount);
    this.effectiveVisiblePedCount = this.activePedCount;

    this.recomputeBudgetSelection(this.lastPlayerPos, this.effectiveVisiblePedCount);
    for (let i = 0; i < this.traffic.length; i++) {
      this.traffic[i]!.group.visible = i < this.activeTrafficCount;
    }
  }

  private isActorRenderablyReady(character: RiggedCharacter): boolean {
    if (!character.isReady()) return false;
    const inspection = inspectObjectRenderability(character.root, this.scene);
    return (
      inspection.rigValid &&
      inspection.sceneAttached &&
      inspection.hasFiniteBounds &&
      inspection.skinnedMeshCount > 0 &&
      inspection.meshCount > 0
    );
  }

  private isActorVisuallyRenderable(character: RiggedCharacter): boolean {
    if (!character.isReady()) return false;
    const inspection = inspectObjectRenderability(character.root, this.scene);
    return inspection.renderedCandidate;
  }

  public async waitForFocalPopulationReady(
    options?: FocalReadinessOptions
  ): Promise<FocalReadinessResult> {
    if (this.disposed) {
      return {
        ok: false,
        storyReady: 0,
        storyFailed: 0,
        pedestriansReady: 0,
        pedestriansFailed: 0,
        timedOut: false,
        failedUrls: [],
        errors: ["NpcAndTrafficSystem disposed"],
      };
    }

    const minStoryNpcs = Math.max(0, options?.minStoryNpcs ?? DEFAULT_FOCAL_STORY_NPC_COUNT);
    const targetStoryCount =
      minStoryNpcs === 0 ? 0 : Math.max(minStoryNpcs, DEFAULT_FOCAL_STORY_NPC_COUNT);
    const minPedestrians = Math.max(
      0,
      options?.minPedestrians ?? Math.min(4, this.activePedCount)
    );
    const timeoutMs = Math.max(50, options?.timeoutMs ?? 12000);
    const playerInArcade = isInActionArena(this.lastPlayerPos.x, this.lastPlayerPos.z);

    // 1. Focal named cast (nearby Central Library / Scholars Avenue cast on campus; never gate campus readiness on disconnected arcade NPCs)
    const focalStories: StoryNpcAgent[] = [];
    const seenStoryIds = new Set<string>();
    if (!playerInArcade) {
      for (const id of FOCAL_STORY_NPC_IDS) {
        if (focalStories.length >= targetStoryCount) break;
        const story = this.storyNpcGroups.get(id);
        if (!story) continue;
        if (isInActionArena(story.group.position.x, story.group.position.z)) continue;
        focalStories.push(story);
        seenStoryIds.add(id);
      }
    }
    if (focalStories.length < targetStoryCount) {
      const remaining = [...this.storyNpcGroups.values()]
        .filter(
          (s) =>
            !seenStoryIds.has(s.npc.id) &&
            (playerInArcade || !isInActionArena(s.group.position.x, s.group.position.z))
        )
        .sort(
          (a, b) =>
            Math.hypot(
              a.group.position.x - this.lastPlayerPos.x,
              a.group.position.z - this.lastPlayerPos.z
            ) -
            Math.hypot(
              b.group.position.x - this.lastPlayerPos.x,
              b.group.position.z - this.lastPlayerPos.z
            )
        );
      for (const s of remaining) {
        if (focalStories.length >= targetStoryCount) break;
        focalStories.push(s);
        seenStoryIds.add(s.npc.id);
      }
    }

    // 2. Focal nearby pedestrians prioritized by active budget selection
    this.recomputeBudgetSelection(this.lastPlayerPos, this.effectiveVisiblePedCount);
    const targetPedCount =
      this.activePedCount <= 0
        ? 0
        : Math.min(
            Math.max(4, minPedestrians, this.effectiveVisiblePedCount),
            this.activePedCount,
            this.pedestrians.length
          );
    const focalPeds: AmbientPedestrian[] = [];
    for (let i = 0; i < this.budgetOrderedIndices.length && focalPeds.length < targetPedCount; i++) {
      const ped = this.pedestrians[this.budgetOrderedIndices[i]!];
      if (ped) focalPeds.push(ped);
    }

    const waitAll = Promise.all([
      ...focalStories.map((s) => s.character.waitForReady()),
      ...focalPeds.map((p) => p.character.waitForReady()),
    ]);

    let timedOut = false;
    let timerHandle: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        waitAll.then(() => {
          timedOut = false;
        }),
        new Promise<void>((resolve) => {
          timerHandle = setTimeout(() => {
            timedOut = true;
            resolve();
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timerHandle !== null) {
        clearTimeout(timerHandle);
      }
    }

    if (!this.disposed) {
      this.recomputeBudgetSelection(this.lastPlayerPos, this.effectiveVisiblePedCount);
    }

    let storyReady = 0;
    let storyFailed = 0;
    let pedestriansReady = 0;
    let pedestriansFailed = 0;
    let criticalStoryFailed = false;
    const failedUrlSet = new Set<string>();
    const errorSet = new Set<string>();

    for (const story of focalStories) {
      if (this.isActorVisuallyRenderable(story.character)) {
        storyReady += 1;
      } else {
        storyFailed += 1;
        if (story.npc.id === "npc_bilal") {
          criticalStoryFailed = true;
        }
        failedUrlSet.add(story.character.getModelUrl());
        errorSet.add(
          story.character.getLastSwapError() ??
            (timedOut
              ? "Timed out waiting for story NPC model"
              : "Story NPC model not visually renderable")
        );
      }
    }

    for (const ped of focalPeds) {
      if (this.isActorVisuallyRenderable(ped.character)) {
        pedestriansReady += 1;
      } else {
        pedestriansFailed += 1;
        failedUrlSet.add(ped.character.getModelUrl());
        errorSet.add(
          ped.character.getLastSwapError() ??
            (timedOut
              ? "Timed out waiting for pedestrian model"
              : "Pedestrian model not visually renderable")
        );
      }
    }

    const requiredStories = Math.min(minStoryNpcs, focalStories.length);
    const requiredPeds = Math.min(minPedestrians, focalPeds.length);
    const ok =
      !timedOut &&
      !criticalStoryFailed &&
      storyReady >= requiredStories &&
      pedestriansReady >= requiredPeds;

    return {
      ok,
      storyReady,
      storyFailed,
      pedestriansReady,
      pedestriansFailed,
      timedOut,
      failedUrls: [...failedUrlSet],
      errors: [...errorSet],
    };
  }

  public async retryFailedCharacters(): Promise<FocalReadinessResult> {
    if (this.disposed) {
      return {
        ok: false,
        storyReady: 0,
        storyFailed: 0,
        pedestriansReady: 0,
        pedestriansFailed: 0,
        timedOut: false,
        failedUrls: [],
        errors: ["NpcAndTrafficSystem disposed"],
      };
    }

    // Deduplicate cache eviction per unique failed URL so characters sharing a GLB coalesce onto 1 download (P2-02)
    const charactersToRetry: RiggedCharacter[] = [];
    const uniqueFailedUrls = new Set<string>();
    for (const story of this.storyNpcGroups.values()) {
      if (!this.isActorRenderablyReady(story.character)) {
        charactersToRetry.push(story.character);
        uniqueFailedUrls.add(story.character.getModelUrl());
      }
    }
    for (const ped of this.pedestrians) {
      if (!this.isActorRenderablyReady(ped.character)) {
        charactersToRetry.push(ped.character);
        uniqueFailedUrls.add(ped.character.getModelUrl());
      }
    }

    for (const url of uniqueFailedUrls) {
      evictCharacterTemplateCache(url);
    }

    const retryPromises: Array<Promise<boolean>> = charactersToRetry.map((character) =>
      character.retryLoad({ skipCacheEvict: true }).catch(() => false)
    );

    if (retryPromises.length > 0) {
      await Promise.all(retryPromises);
    }

    return this.waitForFocalPopulationReady();
  }

  public findNearestStoryNpc(pos: THREE.Vector3, maxRangeM = 5.5): StoryNpc | null {
    let best: StoryNpc | null = null;
    let bestD2 = maxRangeM * maxRangeM;
    for (const story of this.storyNpcGroups.values()) {
      if (!this.isActorVisuallyRenderable(story.character)) continue;
      const dx = story.group.position.x - pos.x;
      const dz = story.group.position.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = story.npc;
      }
    }
    return best;
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    daylightFactor: number,
    options?: NpcTrafficUpdateOptions
  ): void {
    if (this.disposed) return;
    const clampedDt = clamp(dt, 0, 0.1);
    this.simTickCounter += 1;
    this.elapsedSec += clampedDt;
    this.lastPlayerPos.copy(playerPos);

    this.updateStoryNpcs(clampedDt, playerPos);
    this.updateTraffic(clampedDt, playerPos, daylightFactor, options?.externalBlockedZones);
    this.updatePedestrians(clampedDt, playerPos, daylightFactor, options);
  }

  /** Returns active autonomous traffic vehicle obstacle footprints for reciprocal shuttle coordination. */
  public getTrafficVehicleObstacles(): Array<{ id: string; x: number; z: number; radiusM: number }> {
    const out: Array<{ id: string; x: number; z: number; radiusM: number }> = [];
    const simVehicles = this.trafficSim.getVehicles();
    const activeCount = Math.min(this.activeTrafficCount, simVehicles.length);
    for (let i = 0; i < activeCount; i++) {
      const sv = simVehicles[i]!;
      if (sv.offscreen || sv.parkingPhase === "parked") continue;
      out.push({
        id: `traffic_${sv.id}`,
        x: sv.position[0],
        z: sv.position[1],
        radiusM: 2.35,
      });
    }
    return out;
  }

  private updateStoryNpcs(dt: number, playerPos: THREE.Vector3): void {
    const pulseScale = 1 + Math.sin(this.elapsedSec * 2.8) * 0.045;
    this.ringMat.opacity = 0.56 + Math.sin(this.elapsedSec * 2.8) * 0.16;

    let storyIndex = 0;
    const playerInArena = isInActionArena(playerPos.x, playerPos.z);
    for (const story of this.storyNpcGroups.values()) {
      const dx = playerPos.x - story.group.position.x;
      const dz = playerPos.z - story.group.position.z;
      const dist = Math.hypot(dx, dz);
      const storyInArena = isInActionArena(story.group.position.x, story.group.position.z);
      story.group.visible = storyInArena === playerInArena && dist < 110;
      story.lodTier = classifyPopulationLodTier(dist, story.lodTier);
      story.character.setCastShadow(story.group.visible && dist < 18);

      const isRenderable =
        story.group.visible &&
        dist < STORY_NPC_RING_RANGE_M &&
        this.isActorVisuallyRenderable(story.character);
      story.ring.visible = isRenderable;
      if (story.ring.visible) {
        story.ring.scale.set(pulseScale, 1, pulseScale);
      }

      const desiredAction: CharacterActionState | null =
        dist < STORY_NPC_WAVE_RANGE_M ? "wave" : story.idleAction;

      if (dist < STORY_NPC_WAVE_RANGE_M) {
        const targetYaw = Math.atan2(dx, dz);
        story.currentYaw = lerpAngle(story.currentYaw, targetYaw, 1 - Math.exp(-5.2 * dt));
        story.group.rotation.y = story.currentYaw;
      } else {
        story.currentYaw = lerpAngle(story.currentYaw, story.baseYaw, 1 - Math.exp(-2.4 * dt));
        story.group.rotation.y = story.currentYaw;
      }

      // LOD animation throttling for far (> 95 m) Story NPCs (`PERF-04`)
      if (story.lodTier === "far") {
        story.animAccumDt += dt;
        if ((this.simTickCounter + storyIndex) % 3 === 0) {
          story.character.update(
            Math.min(story.animAccumDt, 0.1),
            0,
            true,
            false,
            desiredAction
          );
          story.animAccumDt = 0;
        }
      } else {
        story.character.update(
          Math.min(dt + story.animAccumDt, 0.1),
          0,
          true,
          false,
          desiredAction
        );
        story.animAccumDt = 0;
      }
      storyIndex += 1;
    }
  }

  private updatePedestrians(
    dt: number,
    playerPos: THREE.Vector3,
    daylightFactor: number,
    options?: NpcTrafficUpdateOptions
  ): void {
    // Quieter footpaths late at night while keeping campus promenades visibly populated
    const effectivePeds =
      daylightFactor < 0.18
        ? Math.min(this.activePedCount, Math.max(8, Math.floor(this.activePedCount * 0.55)))
        : this.activePedCount;
    this.effectiveVisiblePedCount = effectivePeds;

    const visibleTrafficCount = Math.min(this.activeTrafficCount, this.traffic.length);

    // Step simulation-time CampusScheduleSystem for focal adult students (stu_01..stu_24)
    const timeOfDayHours =
      options?.timeOfDayHours ??
      (daylightFactor > 0.35 ? DEFAULT_INITIAL_TIME_OF_DAY_HOURS : 21.0);
    this.lastTimeOfDayHours = timeOfDayHours;
    const rainIntensity = options?.rainIntensity ?? 0;
    const trafficSamples: Array<readonly [number, number]> = [];
    for (let c = 0; c < visibleTrafficCount; c++) {
      const car = this.traffic[c]!;
      trafficSamples.push([car.pos.x, car.pos.z]);
    }
    const scheduleStep = this.campusSchedules.step(dt, {
      timeOfDayHours,
      rainIntensity,
      playerPos: [playerPos.x, playerPos.z],
      activeTrafficPositions: trafficSamples,
    });

    // Sync scheduled student positions, visibility, and activities before budget selection
    for (let i = 0; i < scheduleStep.agents.length && i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      if (ped.scheduledAgentIndex === null) continue;
      const agent = scheduleStep.agents[ped.scheduledAgentIndex]!;
      const px = agent.position[0];
      const pz = agent.position[1];
      const py = sampleTerrainHeight(px, pz) + FOOTWAY_SURFACE_OFFSET_M;
      ped.pos.set(px, py, pz);
      ped.yaw = agent.speedMs > 0.15 ? agent.yawRad : agent.gazeYawRad;
      ped.currentSpeed = agent.speedMs;
      ped.entranceFadeAlpha = agent.entranceFadeAlpha;
      ped.activity = agent.activity;
      ped.scheduleVisible = agent.entranceFadeAlpha > 0.08;
    }

    // Prioritize focal sightline, protected conversation partner, loaded rigs, and 200 m corridor
    this.recomputeBudgetSelection(playerPos, effectivePeds);

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      if (!ped.budgetEnabled || !ped.group.visible) continue;

      const distToPlayer = Math.hypot(
        playerPos.x - ped.pos.x,
        playerPos.z - ped.pos.z
      );
      ped.lodTier = classifyPopulationLodTier(distToPlayer, ped.lodTier);
      ped.character.setCastShadow(distToPlayer < 16);

      if (ped.scheduledAgentIndex !== null) {
        const agent = scheduleStep.agents[ped.scheduledAgentIndex];
        if (!agent) continue;

        if (ped.character.getActiveAccessories().length === 0) {
          const acc = accessoriesForScheduledStudent(agent);
          ped.character.setAccessories(acc.accessories, acc.accentHex);
        }

        ped.group.position.copy(ped.pos);
        ped.group.rotation.y = ped.yaw;

        const action = actionForScheduledActivity(agent, i);
        if (ped.lodTier === "far") {
          ped.animAccumDt += dt;
          if ((this.simTickCounter + i) % 3 === 0) {
            ped.character.update(
              Math.min(ped.animAccumDt, 0.1),
              agent.speedMs,
              true,
              false,
              action
            );
            ped.animAccumDt = 0;
          }
        } else {
          ped.character.update(
            Math.min(dt + ped.animAccumDt, 0.1),
            agent.speedMs,
            true,
            false,
            action
          );
          ped.animAccumDt = 0;
        }
        continue;
      }

      let seg = getSegmentEndpoints(ped.path, ped.closed, ped.segIdx, ped.dir);
      if (!seg) {
        ped.dir = ped.dir === 1 ? -1 : 1;
        seg = getSegmentEndpoints(ped.path, ped.closed, ped.segIdx, ped.dir);
        if (!seg) {
          ped.character.update(dt, 0, true, false, null);
          continue;
        }
      }

      const dx = seg.b[0] - seg.a[0];
      const dz = seg.b[1] - seg.a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.15) {
        ped.segIdx = seg.nextIdx;
        ped.t = 0;
        ped.character.update(dt, 0, true, false, null);
        continue;
      }

      const fwdX = dx / segLen;
      const fwdZ = dz / segLen;
      const leftX = fwdZ;
      const leftZ = -fwdX;

      // Advance stroll / idle-pause schedule (realistic 3–6 s pauses gazing around or chatting)
      ped.stateTimer -= dt;
      if (ped.stateTimer <= 0) {
        if (ped.state === "walking") {
          ped.state = "paused";
          ped.stateTimer = 3.0 + seededFraction(i * 19 + Math.floor(this.elapsedSec * 0.5)) * 3.0;
          ped.gazeOffsetRad =
            (seededFraction(i * 43 + Math.floor(this.elapsedSec)) - 0.5) * 1.15;
        } else {
          ped.state = "walking";
          ped.stateTimer = 10.0 + seededFraction(i * 29 + Math.floor(this.elapsedSec * 0.3)) * 12.0;
        }
      }

      let targetSideOffset = 0;
      let speedMul = ped.state === "paused" ? 0 : 1.0;

      // 1. Polite sideways avoidance around the player (< 2.8 m)
      const toPlayerX = playerPos.x - ped.pos.x;
      const toPlayerZ = playerPos.z - ped.pos.z;
      if (distToPlayer < 2.8 && distToPlayer > 0.01) {
        const playerSide = toPlayerX * leftX + toPlayerZ * leftZ;
        const playerAhead = toPlayerX * fwdX + toPlayerZ * fwdZ;
        const avoidDir = playerSide >= 0 ? -1 : 1;
        const urgency = clamp((2.8 - distToPlayer) / 1.8, 0.25, 1.0);
        targetSideOffset += avoidDir * 1.15 * urgency;
        if (playerAhead > -0.2 && distToPlayer < 1.7) {
          speedMul *= 0.22;
        }
      }

      // 2. Smooth step-aside when a traffic vehicle passes nearby
      for (let c = 0; c < visibleTrafficCount; c++) {
        const car = this.traffic[c]!;
        const toCarX = car.pos.x - ped.pos.x;
        const toCarZ = car.pos.z - ped.pos.z;
        const dCarSq = toCarX * toCarX + toCarZ * toCarZ;
        if (dCarSq < 6.2 * 6.2 && dCarSq > 0.01) {
          const dCar = Math.sqrt(dCarSq);
          const carSide = toCarX * leftX + toCarZ * leftZ;
          const carAhead = toCarX * fwdX + toCarZ * fwdZ;
          const stepDir = carSide >= 0 ? -1 : 1;
          const weight = clamp((6.2 - dCar) / 3.2, 0.2, 1.0);
          targetSideOffset += stepDir * 1.35 * weight;
          if (carAhead > 0.2 && dCar < 4.5 && car.speed > 0.8) {
            speedMul = 0;
          }
        }
      }

      // 3. Gentle pedestrian-to-pedestrian local separation across all currently active pedestrians
      for (let j = 0; j < this.pedestrians.length; j++) {
        if (j === i) continue;
        const other = this.pedestrians[j]!;
        if (!other.group.visible) continue;
        const toOtherX = other.pos.x - ped.pos.x;
        const toOtherZ = other.pos.z - ped.pos.z;
        const dSq = toOtherX * toOtherX + toOtherZ * toOtherZ;
        if (dSq < 1.45 * 1.45 && dSq > 0.002) {
          const otherSide = toOtherX * leftX + toOtherZ * leftZ;
          const sepDir = otherSide >= 0 ? -1 : 1;
          targetSideOffset += sepDir * 0.48;
        }
      }

      targetSideOffset = clamp(targetSideOffset, -1.45, 1.45);
      ped.sideOffsetM += (targetSideOffset - ped.sideOffsetM) * (1 - Math.exp(-5.0 * dt));

      const desiredSpeed = ped.baseSpeed * speedMul;
      ped.currentSpeed += (desiredSpeed - ped.currentSpeed) * (1 - Math.exp(-7.5 * dt));

      if (ped.currentSpeed > 0.04) {
        ped.t += (ped.currentSpeed * dt) / segLen;
        if (ped.t >= 1) {
          const overshootM = (ped.t - 1) * segLen;
          ped.segIdx = seg.nextIdx;
          if (!ped.closed && (ped.segIdx === 0 || ped.segIdx === ped.path.length - 1)) {
            ped.dir = ped.dir === 1 ? -1 : 1;
          }
          const nextSeg = getSegmentEndpoints(ped.path, ped.closed, ped.segIdx, ped.dir);
          if (nextSeg) {
            seg = nextSeg;
            const nextLen = Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
            ped.t = nextLen > 0.15 ? clamp(overshootM / nextLen, 0, 0.95) : 0;
          } else {
            ped.t = 0;
          }
        }
      }

      const segDx = seg.b[0] - seg.a[0];
      const segDz = seg.b[1] - seg.a[1];
      const curLen = Math.hypot(segDx, segDz) || 1;
      const curLeftX = segDz / curLen;
      const curLeftZ = -segDx / curLen;

      const px = seg.a[0] + segDx * ped.t + curLeftX * ped.sideOffsetM;
      const pz = seg.a[1] + segDz * ped.t + curLeftZ * ped.sideOffsetM;
      const py = sampleTerrainHeight(px, pz) + FOOTWAY_SURFACE_OFFSET_M;

      ped.pos.set(px, py, pz);
      ped.group.position.copy(ped.pos);
      ped.activity = ped.state === "paused" ? "plaza_pause" : "plaza_promenade";
      ped.entranceFadeAlpha = 1.0;

      const pathYaw = Math.atan2(segDx, segDz);
      let targetYaw = pathYaw;
      if (ped.state === "paused") {
        // Glance naturally toward passing player if nearby, or gently scan the plaza
        if (distToPlayer < 7.0) {
          targetYaw = Math.atan2(toPlayerX, toPlayerZ);
        } else {
          targetYaw = pathYaw + ped.gazeOffsetRad;
        }
      }
      ped.yaw = lerpAngle(ped.yaw, targetYaw, 1 - Math.exp(-6.5 * dt));
      ped.group.rotation.y = ped.yaw;

      const animSpeed = ped.currentSpeed > 0.16 ? ped.currentSpeed : 0;
      // Throttle skeletal updates for far (> 95 m) ambient pedestrians (`PERF-04`)
      if (ped.lodTier === "far") {
        ped.animAccumDt += dt;
        if ((this.simTickCounter + i) % 3 === 0) {
          ped.character.update(
            Math.min(ped.animAccumDt, 0.1),
            animSpeed,
            true,
            false,
            null
          );
          ped.animAccumDt = 0;
        }
      } else {
        ped.character.update(
          Math.min(dt + ped.animAccumDt, 0.1),
          animSpeed,
          true,
          false,
          null
        );
        ped.animAccumDt = 0;
      }
    }
  }

  private updateTraffic(
    dt: number,
    playerPos: THREE.Vector3,
    daylightFactor: number,
    externalBlockedZones?: ReadonlyArray<{ x: number; z: number; radiusM: number }>
  ): void {
    const visibleCount = Math.min(this.activeTrafficCount, this.traffic.length);
    const lowLightFactor = clamp((0.6 - daylightFactor) / 0.45, 0, 1);

    // Step authoritative left-hand lane-graph TrafficSimulation (pedestrian crossing yield,
    // junction reservations, blocked-exit checks, queue draining, deadlock recovery & shuttle yielding)
    const activePedObstacles: Array<{ x: number; z: number }> = [];
    for (let p = 0; p < this.pedestrians.length; p++) {
      const ped = this.pedestrians[p]!;
      if (ped.group.visible && ped.budgetEnabled) {
        activePedObstacles.push({ x: ped.pos.x, z: ped.pos.z });
      }
    }
    this.trafficSim.step(dt, {
      pedestrians: activePedObstacles,
      playerPosition: [playerPos.x, playerPos.z],
      blockedZones: externalBlockedZones,
      streetLightsOn: lowLightFactor > 0.15,
    });
    const simVehicles = this.trafficSim.getVehicles();
    const simDrivenCount = Math.min(simVehicles.length, visibleCount);

    const playerInArenaTraffic = isInActionArena(playerPos.x, playerPos.z);
    for (let i = 0; i < simDrivenCount; i++) {
      const car = this.traffic[i]!;
      const sv = simVehicles[i]!;
      const distToCar = Math.hypot(sv.position[0] - playerPos.x, sv.position[1] - playerPos.z);
      car.group.visible = !playerInArenaTraffic && distToCar < 185;
      car.speed = sv.speedMs;
      car.braking = sv.braking || sv.stopReason !== "none";
      car.yaw = sv.yawRad;

      const cx = sv.position[0];
      const cz = sv.position[1];
      const headingFwdX = Math.sin(car.yaw);
      const headingFwdZ = Math.cos(car.yaw);
      const headingLeftX = headingFwdZ;
      const headingLeftZ = -headingFwdX;
      const halfWB = car.wheelbaseM * 0.5;
      const halfTW = car.trackWidthM * 0.5;

      const hFront = sampleTerrainHeight(cx + headingFwdX * halfWB, cz + headingFwdZ * halfWB);
      const hRear = sampleTerrainHeight(cx - headingFwdX * halfWB, cz - headingFwdZ * halfWB);
      const hLeft = sampleTerrainHeight(cx + headingLeftX * halfTW, cz + headingLeftZ * halfTW);
      const hRight = sampleTerrainHeight(cx - headingLeftX * halfTW, cz - headingLeftZ * halfTW);

      const cy = (hFront + hRear + hLeft + hRight) * 0.25 + ROAD_SURFACE_OFFSET_M;
      const targetPitch = clamp(-Math.atan2(hFront - hRear, car.wheelbaseM), -0.26, 0.26);
      const targetRoll = clamp(Math.atan2(hLeft - hRight, car.trackWidthM), -0.22, 0.22);

      const orientBlend = 1 - Math.exp(-8.5 * dt);
      car.pitch += (targetPitch - car.pitch) * orientBlend;
      car.roll += (targetRoll - car.roll) * orientBlend;

      car.pos.set(cx, cy, cz);
      car.group.position.copy(car.pos);
      car.group.rotation.set(car.pitch, car.yaw, car.roll);

      if (car.wheels.length > 0 && car.speed > 0.01) {
        car.wheelSpinRad =
          (car.wheelSpinRad + (car.speed * dt) / car.wheelRadiusM) % (Math.PI * 2);
        const signedAngle = car.wheelSpinSign * car.wheelSpinRad;
        for (const wheel of car.wheels) {
          wheel.rotation.x = signedAngle;
        }
      }

      if (car.headlightMat) {
        car.headlightMat.emissiveIntensity = 0.25 + lowLightFactor * 2.35;
      }
      if (car.brakeLightMat) {
        car.brakeLightMat.emissiveIntensity = car.braking
          ? 2.8
          : 0.18 + lowLightFactor * 0.72;
      }
      if (car.beamMat) {
        const beamVisible = lowLightFactor > 0.15;
        car.beamMat.opacity = beamVisible ? lowLightFactor * 0.24 : 0;
        for (const beam of car.beamMeshes) {
          beam.visible = beamVisible;
        }
      }
    }

    for (let i = simDrivenCount; i < this.traffic.length; i++) {
      const car = this.traffic[i]!;
      const visible = !playerInArenaTraffic && i < visibleCount;
      car.group.visible = visible;
      if (!visible) continue;

      let seg = getSegmentEndpoints(car.path, car.closed, car.segIdx, car.dir);
      if (!seg) {
        car.dir = car.dir === 1 ? -1 : 1;
        seg = getSegmentEndpoints(car.path, car.closed, car.segIdx, car.dir);
        if (!seg) continue;
      }

      const dx = seg.b[0] - seg.a[0];
      const dz = seg.b[1] - seg.a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.5) {
        car.segIdx = seg.nextIdx;
        car.t = 0;
        continue;
      }

      const fwdX = dx / segLen;
      const fwdZ = dz / segLen;
      const leftX = fwdZ;
      const leftZ = -fwdX;

      let targetSpeed = car.maxSpeed;
      let mustYield = false;

      // 1. Peaceful yield when the player steps into the car's forward lane corridor
      const toPlayerX = playerPos.x - car.pos.x;
      const toPlayerZ = playerPos.z - car.pos.z;
      const playerFwd = toPlayerX * fwdX + toPlayerZ * fwdZ;
      const playerLat = Math.abs(toPlayerX * leftX + toPlayerZ * leftZ);
      if (playerFwd > 1.2 && playerFwd < 11.0 && playerLat < 2.65) {
        mustYield = true;
        targetSpeed = 0;
      }

      // 2. Smooth following distance & intersection braking behind other active traffic cars
      for (let j = 0; j < visibleCount; j++) {
        if (j === i) continue;
        const other = this.traffic[j]!;
        const toOtherX = other.pos.x - car.pos.x;
        const toOtherZ = other.pos.z - car.pos.z;
        const ahead = toOtherX * fwdX + toOtherZ * fwdZ;
        if (ahead <= 0.5 || ahead >= 14.5) continue;

        const lateral = Math.abs(toOtherX * leftX + toOtherZ * leftZ);
        if (lateral > 2.45) continue;

        const otherFwdX = Math.sin(other.yaw);
        const otherFwdZ = Math.cos(other.yaw);
        const alignment = fwdX * otherFwdX + fwdZ * otherFwdZ;

        if (alignment > 0.35 || ahead < 9.5) {
          const safeGap = ahead - 6.8;
          if (safeGap <= 0) {
            targetSpeed = 0;
            mustYield = true;
          } else {
            const matchSpeed = alignment > 0.35 ? other.speed + safeGap * 0.9 : safeGap * 1.1;
            targetSpeed = Math.min(targetSpeed, Math.max(0, matchSpeed));
          }
        }
      }

      // Smooth longitudinal acceleration / braking
      const prevSpeed = car.speed;
      if (targetSpeed < car.speed) {
        const brakeDecel = mustYield ? 13.5 : 8.5;
        car.speed = Math.max(targetSpeed, car.speed - brakeDecel * dt);
      } else {
        car.speed = Math.min(targetSpeed, car.speed + 4.2 * dt);
      }

      car.braking = mustYield || car.speed < prevSpeed - 0.04 || car.speed < 0.35;

      // Deadlock recovery if held stopped > 7.5 s (unless player is standing directly in bumper path)
      if (car.speed < 0.25) {
        car.stuckTimer += dt;
        const playerDirectlyBlocking = playerFwd > 0.5 && playerFwd < 6.0 && playerLat < 2.2;
        if (car.stuckTimer > 7.5 && !playerDirectlyBlocking) {
          car.segIdx = seg.nextIdx;
          car.t = 0.05;
          car.stuckTimer = 0;
          car.speed = Math.min(car.maxSpeed * 0.45, 3.2);
          continue;
        }
      } else {
        car.stuckTimer = 0;
      }

      car.t += (car.speed * dt) / segLen;
      if (car.t >= 1) {
        const overshootM = (car.t - 1) * segLen;
        car.segIdx = seg.nextIdx;
        let didUTurn = false;
        if (!car.closed && (car.segIdx === 0 || car.segIdx === car.path.length - 1)) {
          // Smooth U-turn into opposite Pakistani left-hand lane at open road terminus
          car.dir = car.dir === 1 ? -1 : 1;
          didUTurn = true;
        }
        const nextSeg = getSegmentEndpoints(car.path, car.closed, car.segIdx, car.dir);
        if (nextSeg) {
          seg = nextSeg;
          const nextLen = Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]);
          car.t = !didUTurn && nextLen > 0.5 ? clamp(overshootM / nextLen, 0, 0.95) : 0;
        } else {
          car.t = 0;
        }
      }

      const curDx = seg.b[0] - seg.a[0];
      const curDz = seg.b[1] - seg.a[1];
      const curLen = Math.hypot(curDx, curDz) || 1;
      const curFwdX = curDx / curLen;
      const curFwdZ = curDz / curLen;
      const curLeftX = curFwdZ;
      const curLeftZ = -curFwdX;

      // Keep vehicle cleanly in left-hand Pakistani driving lane (+laneOffsetM along left normal)
      const cx = seg.a[0] + curDx * car.t + curLeftX * car.laneOffsetM;
      const cz = seg.a[1] + curDz * car.t + curLeftZ * car.laneOffsetM;

      // Smooth yaw heading matching +Z forward direction
      const targetYaw = Math.atan2(curDx, curDz);
      car.yaw = lerpAngle(car.yaw, targetYaw, 1 - Math.exp(-6.5 * dt));

      // Terrain-conforming height, pitch (front vs rear wheel), and roll (left vs right wheel)
      const headingFwdX = Math.sin(car.yaw);
      const headingFwdZ = Math.cos(car.yaw);
      const headingLeftX = headingFwdZ;
      const headingLeftZ = -headingFwdX;
      const halfWB = car.wheelbaseM * 0.5;
      const halfTW = car.trackWidthM * 0.5;

      const hFront = sampleTerrainHeight(cx + headingFwdX * halfWB, cz + headingFwdZ * halfWB);
      const hRear = sampleTerrainHeight(cx - headingFwdX * halfWB, cz - headingFwdZ * halfWB);
      const hLeft = sampleTerrainHeight(cx + headingLeftX * halfTW, cz + headingLeftZ * halfTW);
      const hRight = sampleTerrainHeight(cx - headingLeftX * halfTW, cz - headingLeftZ * halfTW);

      const cy = (hFront + hRear + hLeft + hRight) * 0.25 + ROAD_SURFACE_OFFSET_M;
      const targetPitch = clamp(-Math.atan2(hFront - hRear, car.wheelbaseM), -0.26, 0.26);
      const targetRoll = clamp(Math.atan2(hLeft - hRight, car.trackWidthM), -0.22, 0.22);

      const orientBlend = 1 - Math.exp(-8.5 * dt);
      car.pitch += (targetPitch - car.pitch) * orientBlend;
      car.roll += (targetRoll - car.roll) * orientBlend;

      car.pos.set(cx, cy, cz);
      car.group.position.copy(car.pos);
      car.group.rotation.set(car.pitch, car.yaw, car.roll);

      // Spin all 4 named wheel meshes proportionally to linear road speed
      if (car.wheels.length > 0 && car.speed > 0.01) {
        car.wheelSpinRad =
          (car.wheelSpinRad + (car.speed * dt) / car.wheelRadiusM) % (Math.PI * 2);
        const signedAngle = car.wheelSpinSign * car.wheelSpinRad;
        for (const wheel of car.wheels) {
          wheel.rotation.x = signedAngle;
        }
      }

      // Modulate glowing headlights & red brake lights for night / monsoon overcast / braking
      if (car.headlightMat) {
        car.headlightMat.emissiveIntensity = 0.25 + lowLightFactor * 2.35;
      }
      if (car.brakeLightMat) {
        car.brakeLightMat.emissiveIntensity = car.braking
          ? 2.8
          : 0.18 + lowLightFactor * 0.72;
      }
      if (car.beamMat) {
        const beamVisible = lowLightFactor > 0.15;
        car.beamMat.opacity = beamVisible ? lowLightFactor * 0.24 : 0;
        for (const beam of car.beamMeshes) {
          beam.visible = beamVisible;
        }
      }
    }
  }

  public getTrafficPositions(): Array<[number, number]> {
    return this.traffic
      .slice(0, Math.min(this.activeTrafficCount, this.traffic.length))
      .map((t) => [t.pos.x, t.pos.z]);
  }

  public getPopulationPipelineReport(
    camera?: THREE.Camera,
    referencePos?: THREE.Vector3
  ): PopulationPipelineReport {
    const refX = referencePos ? referencePos.x : this.lastPlayerPos.x;
    const refZ = referencePos ? referencePos.z : this.lastPlayerPos.z;
    const frustum = camera ? buildCameraFrustum(camera) : undefined;
    const cameraSnapshot = camera ? captureCameraSnapshot(camera) : null;
    const hasCamera = camera !== undefined;

    const actors: ActorPipelineRecord[] = [];
    const reasonBreakdown = createEmptyReasonBreakdown();
    const nearbyActivitySet = new Set<string>();

    let configured = 0;
    let instantiated = 0;
    let modelRequested = 0;
    let decoded = 0;
    let rigValid = 0;
    let sceneAttached = 0;
    let scheduleVisible = 0;
    let budgetEnabled = 0;
    let nearby60m = 0;
    let inCameraFrustum = 0;
    let renderedCandidates = 0;
    let loadedNearby60m = 0;
    let loadedStoryNpcs = 0;
    let failedCount = 0;
    let pendingCount = 0;
    let loadedFocalPedestrians65m = 0;

    const pushActorRecord = (
      actorId: string,
      kind: PopulationActorKind,
      character: RiggedCharacter,
      pos: THREE.Vector3,
      actorScheduleVisible: boolean,
      actorBudgetEnabled: boolean,
      entranceFadeAlpha: number,
      activity: string,
      lodTier: PopulationLodTier
    ): void => {
      const inspection = inspectObjectRenderability(character.root, this.scene, frustum);
      const isDecoded = character.isReady();
      const errorMessage = character.getLastSwapError();
      const actorRigValid = isDecoded && inspection.rigValid;
      const distM = Math.hypot(pos.x - refX, pos.z - refZ);
      const isNearby60m = distM <= 60;
      const isRenderedCandidate =
        actorRigValid &&
        inspection.sceneAttached &&
        inspection.ancestorVisible &&
        actorScheduleVisible &&
        actorBudgetEnabled &&
        inspection.hasFiniteBounds &&
        inspection.skinnedMeshCount > 0 &&
        inspection.visibleSkinnedMeshCount > 0;

      const reason = classifyActorReason({
        decoded: isDecoded,
        rigValid: actorRigValid,
        sceneAttached: inspection.sceneAttached,
        ancestorVisible: inspection.ancestorVisible,
        scheduleVisible: actorScheduleVisible,
        budgetEnabled: actorBudgetEnabled,
        meshCount: inspection.meshCount,
        visibleMeshCount: inspection.visibleMeshCount,
        visibleSkinnedMeshCount: inspection.visibleSkinnedMeshCount,
        hasFiniteBounds: inspection.hasFiniteBounds,
        inCameraFrustum: inspection.inCameraFrustum,
        hasCamera,
        distanceToPlayerM: distM,
        errorMessage,
      });
      const actorInFrustum = reason === "visible_in_frustum";

      const record: ActorPipelineRecord = {
        actorId,
        kind,
        modelUrl: character.getModelUrl(),
        position: [pos.x, pos.y, pos.z],
        distanceToPlayerM: distM,
        configured: true,
        instantiated: true,
        modelRequested: true,
        decoded: isDecoded,
        rigValid: actorRigValid,
        sceneAttached: inspection.sceneAttached,
        ancestorVisible: inspection.ancestorVisible,
        scheduleVisible: actorScheduleVisible,
        budgetEnabled: actorBudgetEnabled,
        nearby60m: isNearby60m,
        inCameraFrustum: actorInFrustum,
        renderedCandidate: isRenderedCandidate,
        meshCount: inspection.meshCount,
        visibleMeshCount: inspection.visibleMeshCount,
        entranceFadeAlpha,
        activity,
        lodTier,
        reason,
        errorMessage,
      };

      actors.push(record);
      reasonBreakdown[reason] += 1;

      configured += 1;
      instantiated += 1;
      modelRequested += 1;
      if (isDecoded) {
        decoded += 1;
      } else if (errorMessage !== null) {
        failedCount += 1;
      } else {
        pendingCount += 1;
      }
      if (actorRigValid) rigValid += 1;
      if (inspection.sceneAttached) sceneAttached += 1;
      if (actorScheduleVisible) scheduleVisible += 1;
      if (actorBudgetEnabled) budgetEnabled += 1;
      if (isNearby60m) nearby60m += 1;
      if (actorInFrustum) inCameraFrustum += 1;
      if (isRenderedCandidate) {
        renderedCandidates += 1;
        if (isNearby60m) {
          loadedNearby60m += 1;
          if (kind !== "story_npc") {
            nearbyActivitySet.add(activity);
          }
        }
        if (kind !== "story_npc" && distM <= DEFAULT_FOCAL_RADIUS_M) {
          loadedFocalPedestrians65m += 1;
        }
      }
      if (kind === "story_npc" && actorRigValid && inspection.sceneAttached && inspection.meshCount > 0) {
        loadedStoryNpcs += 1;
      }
    };

    for (const story of this.storyNpcGroups.values()) {
      const distM = Math.hypot(
        story.group.position.x - refX,
        story.group.position.z - refZ
      );
      pushActorRecord(
        story.actorId,
        "story_npc",
        story.character,
        story.group.position,
        true,
        true,
        1.0,
        story.idleAction ?? "story_npc_idle",
        classifyPopulationLodTier(distM, story.lodTier)
      );
    }

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const distM = Math.hypot(ped.pos.x - refX, ped.pos.z - refZ);
      pushActorRecord(
        ped.actorId,
        ped.kind,
        ped.character,
        ped.pos,
        ped.scheduleVisible || this.isProtectedPedestrian(ped),
        ped.budgetEnabled,
        ped.entranceFadeAlpha,
        ped.activity,
        classifyPopulationLodTier(distM, ped.lodTier)
      );
    }

    const focalFloorTarget = getPresetFocalFloor(this.effectiveVisiblePedCount);
    const presetFloorMet = loadedFocalPedestrians65m >= focalFloorTarget;

    return {
      configured,
      instantiated,
      modelRequested,
      decoded,
      rigValid,
      sceneAttached,
      scheduleVisible,
      budgetEnabled,
      nearby60m,
      inCameraFrustum,
      renderedCandidates,
      loadedNearby60m,
      loadedStoryNpcs,
      failedCount,
      pendingCount,
      distinctNearbyActivities: nearbyActivitySet.size,
      reasonBreakdown,
      cameraSnapshot,
      timeOfDayHours: this.lastTimeOfDayHours,
      presetFloorMet,
      actors,
    };
  }

  public getActiveSummary(
    referencePos?: THREE.Vector3,
    nearbyRadiusM = CORE_PEDESTRIAN_RADIUS_M
  ): LivingStreetsSummary {
    const refX = referencePos ? referencePos.x : this.lastPlayerPos.x;
    const refZ = referencePos ? referencePos.z : this.lastPlayerPos.z;
    const r2 = nearbyRadiusM * nearbyRadiusM;

    let loadedStoryNpcs = 0;
    let loadedPedestrians = 0;
    let failedCharacters = 0;
    let pendingCharacters = 0;

    for (const story of this.storyNpcGroups.values()) {
      if (this.isActorRenderablyReady(story.character)) {
        loadedStoryNpcs += 1;
      } else if (story.character.getLastSwapError() !== null) {
        failedCharacters += 1;
      } else if (!story.character.isReady()) {
        pendingCharacters += 1;
      } else {
        failedCharacters += 1;
      }
    }

    let visiblePedestrians = 0;
    let nearbyPedestrians = 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const renderablyReady = this.isActorRenderablyReady(ped.character);
      if (renderablyReady) {
        loadedPedestrians += 1;
      } else if (ped.character.getLastSwapError() !== null || ped.character.isReady()) {
        failedCharacters += 1;
      } else {
        pendingCharacters += 1;
      }

      const isActuallyVisible =
        renderablyReady &&
        ped.budgetEnabled &&
        (ped.scheduleVisible || this.isProtectedPedestrian(ped)) &&
        ped.group.visible &&
        hasLoadedVisibleMeshHierarchy(ped.character.root, this.scene);
      if (!isActuallyVisible) continue;

      visiblePedestrians += 1;
      const dx = ped.pos.x - refX;
      const dz = ped.pos.z - refZ;
      if (dx * dx + dz * dz <= r2) {
        nearbyPedestrians += 1;
      }
    }

    let visibleTraffic = 0;
    let nearbyTraffic = 0;
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i]!;
      const isVisible = car.group.visible && i < this.activeTrafficCount;
      if (!isVisible) continue;
      visibleTraffic += 1;
      const dx = car.pos.x - refX;
      const dz = car.pos.z - refZ;
      if (dx * dx + dz * dz <= r2) {
        nearbyTraffic += 1;
      }
    }

    const spineSummary = this.getCampusScheduleSummary(referencePos, nearbyRadiusM);

    return {
      visiblePedestrians,
      visibleTraffic,
      nearbyPedestrians,
      nearbyTraffic,
      scheduledDistinctActivities: spineSummary.distinctActivities,
      shelteringStudents: spineSummary.shelteringCount,
      loadedStoryNpcs,
      loadedPedestrians,
      failedCharacters,
      pendingCharacters,
    };
  }

  public getCampusScheduleSummary(
    referencePos?: THREE.Vector3,
    radiusM = CORE_PEDESTRIAN_RADIUS_M
  ): CampusSpineSummary {
    const refX = referencePos ? referencePos.x : this.lastPlayerPos.x;
    const refZ = referencePos ? referencePos.z : this.lastPlayerPos.z;
    const r2 = radiusM * radiusM;

    const rawSummary = this.campusSchedules.getSpineSummary([refX, refZ], radiusM);
    const agents = this.campusSchedules.getAgents();

    const activityCounts: Partial<Record<StudentActivity, number>> = {};
    let visibleCount = 0;
    let shelteringCount = 0;

    for (let i = 0; i < agents.length && i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const agent = agents[i]!;
      const isActuallyVisible =
        ped.character.isReady() &&
        ped.budgetEnabled &&
        (ped.scheduleVisible || this.isProtectedPedestrian(ped)) &&
        ped.group.visible &&
        hasLoadedVisibleMeshHierarchy(ped.character.root, this.scene);
      if (!isActuallyVisible) continue;

      const dx = ped.pos.x - refX;
      const dz = ped.pos.z - refZ;
      if (dx * dx + dz * dz > r2) continue;

      visibleCount += 1;
      activityCounts[agent.activity] = (activityCounts[agent.activity] ?? 0) + 1;
      if (agent.activity === "sheltering_rain") {
        shelteringCount += 1;
      }
    }

    return {
      visibleCount,
      distinctActivities: Object.keys(activityCounts).length,
      activityCounts,
      shelteringCount,
      stuckReplanTotal: rawSummary.stuckReplanTotal,
    };
  }

  public getCampusStuckEvents(): readonly StuckRecoveryEvent[] {
    return this.campusSchedules.getStuckEventLog();
  }

  public getTrafficDiagnostics(): TrafficDiagnostics {
    return this.trafficSim.getDiagnostics();
  }

  public dispose(scene: THREE.Scene): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const story of this.storyNpcGroups.values()) {
      story.character.dispose();
    }
    this.storyNpcGroups.clear();

    for (const ped of this.pedestrians) {
      ped.character.dispose();
    }
    this.pedestrians.length = 0;

    for (const car of this.traffic) {
      for (const mat of car.ownedMaterials) {
        mat.dispose();
      }
      car.ownedMaterials.length = 0;
      car.wheels.length = 0;
      car.beamMeshes.length = 0;
      car.modelRoot = null;
    }
    this.traffic.length = 0;

    scene.remove(this.root);
    for (const d of this.sharedDisposables) {
      d.dispose();
    }
    this.sharedDisposables.length = 0;
  }
}
