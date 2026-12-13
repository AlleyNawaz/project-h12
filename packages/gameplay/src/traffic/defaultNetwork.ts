import { compileLane, computePolylineLength, sampleCompiledLane } from "./geometry";
import type {
  JunctionNode,
  ParkingBay,
  TrafficLane,
  TrafficNetwork,
  TrafficVehicleArchetypeSpec,
  TrafficVehicleSpawnSpec,
} from "./types";

/**
 * Protected Knowledge Commons arrival pedestrian & parked vehicle bay
 * (`Potohar Touring Sedan` at [216, 304] / [220.4, 307.8], parked motorcycles at [225..227.5, 300.5..303.5],
 * player spawn at [224.43, 311.2], Bilal at [221.5, 297.0], Tariq at [218.0, 314.0]).
 * No autonomous traffic lane centerline, left-hand travel offset, or curbside parking bay may enter this zone.
 */
export const KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS = {
  minX: 210,
  maxX: 227,
  minZ: 297,
  maxZ: 316,
} as const;

export function isPointInKnowledgeCommonsArrivalBay(x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  return (
    x >= KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.minX &&
    x <= KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.maxX &&
    z >= KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.minZ &&
    z <= KNOWLEDGE_COMMONS_ARRIVAL_BAY_BOUNDS.maxZ
  );
}

export const DEFAULT_VEHICLE_ARCHETYPE_SPEC: TrafficVehicleArchetypeSpec = {
  id: "sedan",
  lengthM: 4.2,
  widthM: 1.84,
  maxSpeedMs: 10.0,
  maxAccelMs2: 2.6,
  comfortDecelMs2: 3.2,
  maxBrakeDecelMs2: 9.2,
  openCabin: false,
};

export const TRAFFIC_ARCHETYPE_SPECS: Readonly<Record<string, TrafficVehicleArchetypeSpec>> = {
  sedan: DEFAULT_VEHICLE_ARCHETYPE_SPEC,
  sedan_sports: {
    id: "sedan_sports",
    lengthM: 4.1,
    widthM: 1.86,
    maxSpeedMs: 11.4,
    maxAccelMs2: 2.9,
    comfortDecelMs2: 3.5,
    maxBrakeDecelMs2: 9.6,
    openCabin: false,
  },
  taxi: {
    id: "taxi",
    lengthM: 4.0,
    widthM: 1.8,
    maxSpeedMs: 10.2,
    maxAccelMs2: 2.7,
    comfortDecelMs2: 3.3,
    maxBrakeDecelMs2: 9.2,
    openCabin: false,
  },
  hatchback: {
    id: "hatchback",
    lengthM: 3.9,
    widthM: 1.76,
    maxSpeedMs: 10.4,
    maxAccelMs2: 2.8,
    comfortDecelMs2: 3.3,
    maxBrakeDecelMs2: 9.4,
    openCabin: false,
  },
  hatchback_sports: {
    id: "hatchback_sports",
    lengthM: 3.95,
    widthM: 1.78,
    maxSpeedMs: 10.8,
    maxAccelMs2: 2.9,
    comfortDecelMs2: 3.4,
    maxBrakeDecelMs2: 9.5,
    openCabin: false,
  },
  suv: {
    id: "suv",
    lengthM: 4.4,
    widthM: 1.94,
    maxSpeedMs: 9.6,
    maxAccelMs2: 2.4,
    comfortDecelMs2: 3.1,
    maxBrakeDecelMs2: 8.8,
    openCabin: false,
  },
  suv_luxury: {
    id: "suv_luxury",
    lengthM: 4.45,
    widthM: 1.96,
    maxSpeedMs: 9.8,
    maxAccelMs2: 2.5,
    comfortDecelMs2: 3.1,
    maxBrakeDecelMs2: 8.9,
    openCabin: false,
  },
  van: {
    id: "van",
    lengthM: 4.5,
    widthM: 1.98,
    maxSpeedMs: 8.8,
    maxAccelMs2: 2.2,
    comfortDecelMs2: 2.9,
    maxBrakeDecelMs2: 8.4,
    openCabin: false,
  },
  shuttle: {
    id: "shuttle",
    lengthM: 5.4,
    widthM: 2.1,
    maxSpeedMs: 8.4,
    maxAccelMs2: 2.0,
    comfortDecelMs2: 2.8,
    maxBrakeDecelMs2: 8.0,
    openCabin: false,
  },
  delivery: {
    id: "delivery",
    lengthM: 4.7,
    widthM: 2.04,
    maxSpeedMs: 8.2,
    maxAccelMs2: 2.1,
    comfortDecelMs2: 2.8,
    maxBrakeDecelMs2: 8.2,
    openCabin: false,
  },
  motorcycle: {
    id: "motorcycle",
    lengthM: 2.1,
    widthM: 0.82,
    maxSpeedMs: 11.2,
    maxAccelMs2: 3.4,
    comfortDecelMs2: 3.8,
    maxBrakeDecelMs2: 9.8,
    openCabin: true,
  },
  scooter: {
    id: "scooter",
    lengthM: 1.95,
    widthM: 0.78,
    maxSpeedMs: 9.6,
    maxAccelMs2: 3.0,
    comfortDecelMs2: 3.6,
    maxBrakeDecelMs2: 9.5,
    openCabin: true,
  },
};

export function getTrafficArchetypeSpec(archetype: string): TrafficVehicleArchetypeSpec {
  return TRAFFIC_ARCHETYPE_SPECS[archetype] ?? DEFAULT_VEHICLE_ARCHETYPE_SPEC;
}

function buildCurbsideParkingBay(
  id: string,
  lane: TrafficLane,
  approachDistanceM: number,
  bayAheadOffsetM = 6.0,
  extraLeftCurbOffsetM = 2.65,
  clearanceRadiusM = 3.4
): ParkingBay {
  const compiled = compileLane(lane);
  const sampleDist = Math.min(compiled.totalLengthM - 6, approachDistanceM + bayAheadOffsetM);
  const pose = sampleCompiledLane(
    compiled,
    sampleDist,
    lane.leftHandOffsetM + extraLeftCurbOffsetM
  );
  return {
    id,
    position: [Number(pose.x.toFixed(3)), Number(pose.z.toFixed(3))],
    yawRad: pose.yawRad,
    laneId: lane.id,
    approachDistanceM,
    clearanceRadiusM,
    occupiedByVehicleId: null,
  };
}

/**
 * Builds the default fictional Sector H-12 spine road network using authentic
 * local metric coordinates (+X East, +Z South) and Pakistani left-hand lane conventions:
 * - Scholar Avenue dual-carriageway & clockwise central roundabout
 * - Knowledge Commons Loop & South Crescent
 * - Civic Hall Crossing & Auditorium connector
 * - Indus Loop East & North Perimeter boulevards
 * - Marked zebra crossings, junction stop lines, speed limits (8–12 m/s), and left-curb parking bays
 */
export function createDefaultH12TrafficNetwork(): TrafficNetwork {
  const junctions: JunctionNode[] = [
    {
      id: "jnc_scholar_west_gate",
      center: [-120, 88],
      radiusM: 12,
      capacity: 2,
    },
    {
      id: "jnc_scholar_roundabout_west",
      center: [106, 200],
      radiusM: 12,
      capacity: 2,
    },
    {
      id: "jnc_civic_hall_crossing",
      center: [215, 228],
      radiusM: 11,
      capacity: 1,
    },
    {
      id: "jnc_knowledge_commons_plaza",
      center: [241, 338],
      radiusM: 11,
      capacity: 1,
    },
    {
      id: "jnc_indus_loop_east",
      center: [298, 142],
      radiusM: 12,
      capacity: 2,
    },
  ];

  const junctionRadiusById = new Map<string, number>();
  for (const j of junctions) {
    junctionRadiusById.set(j.id, j.radiusM);
  }

  const makeLane = (spec: Omit<TrafficLane, "stopLineDistanceM"> & { stopLineDistanceM?: number }): TrafficLane => {
    const len = computePolylineLength(spec.points);
    const jRad = spec.junctionId ? (junctionRadiusById.get(spec.junctionId) ?? 10) : 0;
    const defaultStopLine =
      spec.junctionId !== undefined
        ? Math.max(8, Number((len - jRad - 3.5).toFixed(2)))
        : undefined;
    return {
      ...spec,
      stopLineDistanceM: spec.stopLineDistanceM ?? defaultStopLine,
    };
  };

  const lanes: TrafficLane[] = [
    makeLane({
      id: "lane_scholar_ave_eb",
      name: "Scholar Avenue Eastbound",
      points: [
        [-120, 88],
        [-45, 125],
        [32, 163],
        [106, 200],
      ],
      speedLimitMs: 11.5,
      leftHandOffsetM: 1.85,
      nextLaneIds: ["lane_scholar_roundabout_north_cw", "lane_kc_loop_southbound"],
      junctionId: "jnc_scholar_roundabout_west",
      priority: 3,
      crossingZones: [
        {
          id: "cz_scholar_central_eb",
          distanceAlongLaneM: 124,
          halfWidthM: 3.0,
        },
      ],
    }),
    makeLane({
      id: "lane_scholar_ave_wb",
      name: "Scholar Avenue Westbound",
      points: [
        [106, 200],
        [32, 163],
        [-45, 125],
        [-120, 88],
      ],
      speedLimitMs: 11.5,
      leftHandOffsetM: 1.85,
      nextLaneIds: ["lane_scholar_ave_eb", "lane_indus_outer_north_eb"],
      junctionId: "jnc_scholar_west_gate",
      priority: 3,
      crossingZones: [
        {
          id: "cz_scholar_central_wb",
          distanceAlongLaneM: 128,
          halfWidthM: 3.0,
        },
      ],
    }),
    makeLane({
      id: "lane_scholar_roundabout_north_cw",
      name: "Scholar Avenue Roundabout North (CW)",
      points: [
        [106, 200],
        [118, 180],
        [140, 168],
        [164, 165],
        [189, 172],
        [207, 190],
        [216, 212],
        [215, 228],
      ],
      speedLimitMs: 9.0,
      leftHandOffsetM: 1.65,
      nextLaneIds: ["lane_scholar_roundabout_south_cw"],
      junctionId: "jnc_civic_hall_crossing",
      priority: 3,
      crossingZones: [
        {
          id: "cz_civic_hall_west",
          distanceAlongLaneM: 108,
          halfWidthM: 3.0,
        },
      ],
    }),
    makeLane({
      id: "lane_scholar_roundabout_south_cw",
      name: "Scholar Avenue Roundabout South (CW)",
      points: [
        [215, 228],
        [212, 246],
        [204, 261],
        [191, 272],
        [174, 279],
        [156, 279],
        [138, 274],
        [122, 263],
        [110, 248],
        [104, 228],
        [106, 200],
      ],
      speedLimitMs: 9.0,
      leftHandOffsetM: 1.65,
      nextLaneIds: [
        "lane_scholar_ave_wb",
        "lane_scholar_roundabout_north_cw",
        "lane_kc_loop_southbound",
      ],
      junctionId: "jnc_scholar_roundabout_west",
      priority: 3,
      crossingZones: [
        {
          id: "cz_civic_hall_southwest",
          distanceAlongLaneM: 38,
          halfWidthM: 3.0,
        },
      ],
    }),
    makeLane({
      id: "lane_kc_loop_southbound",
      name: "Knowledge Commons Loop Southbound",
      // Routed strictly along the outer Knowledge Commons South Crescent eastbound carriageway
      // (opposing lane_kc_south_crescent_wb with Pakistani left-hand separation; X <= 202 or Z >= 324)
      // so autonomous traffic never enters the Knowledge Commons arrival bay [210..227, 297..316].
      points: [
        [106, 200],
        [108, 256],
        [114, 292],
        [126, 322],
        [140, 345],
        [160, 357],
        [184, 359],
        [212, 352],
        [241, 338],
      ],
      speedLimitMs: 8.5,
      leftHandOffsetM: 1.6,
      nextLaneIds: ["lane_indus_loop_east_nb", "lane_kc_south_crescent_wb"],
      junctionId: "jnc_knowledge_commons_plaza",
      priority: 2,
      crossingZones: [
        {
          id: "cz_kc_plaza_north",
          distanceAlongLaneM: 58,
          halfWidthM: 3.0,
        },
        {
          id: "cz_kc_plaza_south",
          distanceAlongLaneM: 205,
          halfWidthM: 2.8,
        },
      ],
    }),
    makeLane({
      id: "lane_kc_south_crescent_wb",
      name: "Knowledge Commons South Crescent Westbound",
      points: [
        [241, 338],
        [212, 352],
        [184, 359],
        [160, 357],
        [140, 345],
        [126, 322],
        [114, 292],
        [108, 256],
        [106, 200],
      ],
      speedLimitMs: 9.0,
      leftHandOffsetM: 1.65,
      nextLaneIds: ["lane_scholar_roundabout_north_cw", "lane_scholar_ave_wb"],
      junctionId: "jnc_scholar_roundabout_west",
      priority: 1,
      crossingZones: [
        {
          id: "cz_kc_south_arcade",
          distanceAlongLaneM: 68,
          halfWidthM: 3.0,
        },
      ],
    }),
    makeLane({
      id: "lane_indus_loop_east_nb",
      name: "Indus Loop East Northbound",
      points: [
        [241, 338],
        [262, 322],
        [280, 299],
        [296, 264],
        [302, 228],
        [302, 182],
        [298, 142],
      ],
      speedLimitMs: 11.0,
      leftHandOffsetM: 1.9,
      nextLaneIds: ["lane_civic_connector_sw", "lane_indus_outer_north_wb"],
      junctionId: "jnc_indus_loop_east",
      priority: 2,
      crossingZones: [
        {
          id: "cz_indus_civic_east",
          distanceAlongLaneM: 112,
          halfWidthM: 3.2,
        },
      ],
    }),
    makeLane({
      id: "lane_civic_connector_sw",
      name: "Civic Hall & Auditorium Connector SW",
      points: [
        [298, 142],
        [282, 134],
        [264, 96],
        [240, 104],
        [220, 140],
        [208, 182],
        [215, 228],
      ],
      speedLimitMs: 9.5,
      leftHandOffsetM: 1.65,
      nextLaneIds: ["lane_scholar_roundabout_south_cw"],
      junctionId: "jnc_civic_hall_crossing",
      priority: 1,
      crossingZones: [
        {
          id: "cz_auditorium_promenade",
          distanceAlongLaneM: 126,
          halfWidthM: 3.0,
        },
      ],
    }),
    makeLane({
      id: "lane_indus_outer_north_wb",
      name: "Indus Loop North Perimeter Westbound",
      points: [
        [298, 142],
        [240, 62],
        [110, 24],
        [-20, 38],
        [-120, 88],
      ],
      speedLimitMs: 12.0,
      leftHandOffsetM: 1.95,
      nextLaneIds: ["lane_scholar_ave_eb"],
      junctionId: "jnc_scholar_west_gate",
      priority: 2,
      crossingZones: [
        {
          id: "cz_athletics_north_wb",
          distanceAlongLaneM: 155,
          halfWidthM: 3.2,
        },
      ],
    }),
    makeLane({
      id: "lane_indus_outer_north_eb",
      name: "Indus Loop North Perimeter Eastbound",
      points: [
        [-120, 88],
        [-20, 38],
        [110, 24],
        [240, 62],
        [298, 142],
      ],
      speedLimitMs: 12.0,
      leftHandOffsetM: 1.95,
      nextLaneIds: ["lane_civic_connector_sw"],
      junctionId: "jnc_indus_loop_east",
      priority: 2,
      crossingZones: [
        {
          id: "cz_athletics_north_eb",
          distanceAlongLaneM: 300,
          halfWidthM: 3.2,
        },
      ],
    }),
  ];

  const laneById = new Map<string, TrafficLane>();
  for (const lane of lanes) {
    laneById.set(lane.id, lane);
  }

  const parkingBays: ParkingBay[] = [
    buildCurbsideParkingBay("bay_kc_plaza_curb_1", laneById.get("lane_kc_loop_southbound")!, 45),
    buildCurbsideParkingBay("bay_kc_plaza_curb_2", laneById.get("lane_kc_loop_southbound")!, 175),
    buildCurbsideParkingBay("bay_indus_civic_curb_1", laneById.get("lane_indus_loop_east_nb")!, 60),
    buildCurbsideParkingBay(
      "bay_indus_auditorium_curb_2",
      laneById.get("lane_indus_loop_east_nb")!,
      148
    ),
    buildCurbsideParkingBay("bay_scholar_ave_eb_1", laneById.get("lane_scholar_ave_eb")!, 74),
    buildCurbsideParkingBay("bay_scholar_ave_wb_1", laneById.get("lane_scholar_ave_wb")!, 164),
  ];

  return {
    lanes,
    junctions,
    parkingBays,
  };
}

/**
 * Default H-12 campus fleet spawn presets staggered cleanly across Scholar Avenue,
 * Knowledge Commons Loop, Civic Hall Crossing, and Indus Loop.
 */
export const DEFAULT_H12_FLEET_SPECS: ReadonlyArray<TrafficVehicleSpawnSpec> = [
  { id: "h12_traffic_01", archetype: "sedan", laneId: "lane_kc_loop_southbound", distanceAlongLaneM: 16, speedMs: 6.5 },
  { id: "h12_traffic_02", archetype: "taxi", laneId: "lane_scholar_roundabout_north_cw", distanceAlongLaneM: 32, speedMs: 7.0 },
  { id: "h12_traffic_03", archetype: "suv_luxury", laneId: "lane_indus_loop_east_nb", distanceAlongLaneM: 35, speedMs: 8.2 },
  { id: "h12_traffic_04", archetype: "motorcycle", laneId: "lane_scholar_roundabout_south_cw", distanceAlongLaneM: 28, speedMs: 7.8 },
  { id: "h12_traffic_05", archetype: "hatchback_sports", laneId: "lane_civic_connector_sw", distanceAlongLaneM: 45, speedMs: 7.4 },
  { id: "h12_traffic_06", archetype: "van", laneId: "lane_scholar_ave_eb", distanceAlongLaneM: 60, speedMs: 8.0 },
  { id: "h12_traffic_07", archetype: "sedan_sports", laneId: "lane_scholar_ave_wb", distanceAlongLaneM: 75, speedMs: 8.6 },
  { id: "h12_traffic_08", archetype: "shuttle", laneId: "lane_kc_south_crescent_wb", distanceAlongLaneM: 42, speedMs: 6.8 },
  { id: "h12_traffic_09", archetype: "delivery", laneId: "lane_indus_outer_north_wb", distanceAlongLaneM: 110, speedMs: 7.6 },
  { id: "h12_traffic_10", archetype: "scooter", laneId: "lane_indus_outer_north_eb", distanceAlongLaneM: 90, speedMs: 8.0 },
];
