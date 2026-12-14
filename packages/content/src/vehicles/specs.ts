import { z } from "zod";

export const LegacyVehicleClassSchema = z.enum([
  "sedan",
  "shuttle",
  "hatchback",
  "scooter",
  "suv",
  "motorcycle",
]);
export type LegacyVehicleClass = z.infer<typeof LegacyVehicleClassSchema>;

export const VehicleClassSchema = z.enum([
  "sedan",
  "shuttle",
  "hatchback",
  "scooter",
  "suv",
  "motorcycle",
  "bicycle",
  "electric_shuttle",
]);
export type VehicleClass = z.infer<typeof VehicleClassSchema>;

export const Vec3TupleSchema = z.tuple([
  z.number().finite(),
  z.number().finite(),
  z.number().finite(),
]);
export type Vec3Tuple = z.infer<typeof Vec3TupleSchema>;

export const VehicleSeatSocketSpecSchema = z.object({
  seatId: z.literal("driver"),
  /** Pelvis socket in chassis/leanGroup visual space (meters; y measured above tire ground contact y=0). */
  pelvisLocal: Vec3TupleSchema,
  /** Left hand grip target in frontSteerPivot space for motorcycles, or cabin chassis space for cars. */
  leftGripLocal: Vec3TupleSchema,
  /** Right hand grip target in frontSteerPivot space for motorcycles, or cabin chassis space for cars. */
  rightGripLocal: Vec3TupleSchema,
  /** Left footpeg / pedal target in leanGroup/chassis visual space. */
  leftFootpegLocal: Vec3TupleSchema,
  /** Right footpeg / pedal target in leanGroup/chassis visual space. */
  rightFootpegLocal: Vec3TupleSchema,
  /** Steering pivot origin in leanGroup/chassis visual space. */
  steerPivotLocal: Vec3TupleSchema,
  /** Yaw offset converting +Z character forward to -Z vehicle forward (Math.PI). */
  riderForwardYawOffsetRad: z.number().finite(),
  openCabin: z.boolean(),
  visibleInThirdPerson: z.boolean(),
  riderPose: z.enum(["ride_motorcycle", "seated_driver"]),
  leanFactor: z.number().finite().min(0).max(1.5),
  torsoForwardLeanRad: z.number().finite().min(-0.5).max(0.9),
  passengerSeatLocal: Vec3TupleSchema.optional(),
});
export type VehicleSeatSocketSpec = z.infer<typeof VehicleSeatSocketSpecSchema>;

export const ShuttlePassengerSeatSocketSpecSchema = z.object({
  seatId: z.string().min(1),
  rowIndex: z.number().int().min(0).max(5),
  side: z.enum(["left", "right"]),
  /** Pelvis socket in shuttle ground-anchored visual space (meters; y measured above tire ground contact y=0). */
  pelvisLocal: Vec3TupleSchema,
  /** Left foot rest target on shuttle floor deck. */
  leftFootLocal: Vec3TupleSchema,
  /** Right foot rest target on shuttle floor deck. */
  rightFootLocal: Vec3TupleSchema,
  /** Yaw offset converting +Z character forward to -Z shuttle forward (Math.PI). */
  riderForwardYawOffsetRad: z.number().finite(),
  riderPose: z.literal("seated_driver"),
});
export type ShuttlePassengerSeatSocketSpec = z.infer<typeof ShuttlePassengerSeatSocketSpecSchema>;

export const VehicleSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  vehicleClass: VehicleClassSchema,
  description: z.string().min(1),
  modelUrl: z.string().min(1).optional(),
  massKg: z.number().finite().positive().min(12).max(20000),
  lengthM: z.number().finite().positive().min(1.0).max(18.0),
  widthM: z.number().finite().positive().min(0.45).max(3.5),
  heightM: z.number().finite().positive().min(0.6).max(4.5),
  wheelbaseM: z.number().finite().positive().min(0.8).max(12.0),
  trackWidthM: z.number().finite().positive().min(0.25).max(3.0),
  wheelRadiusM: z.number().finite().positive().min(0.12).max(1.2),
  suspensionRestM: z.number().finite().positive().min(0.05).max(1.2),
  suspensionStiffness: z.number().finite().positive().min(5).max(250),
  suspensionDamping: z.number().finite().positive().min(0.5).max(80),
  maxEngineForce: z.number().finite().positive().min(200).max(100000),
  maxBrakeForce: z.number().finite().positive().min(200).max(120000),
  maxSteerRad: z.number().finite().positive().max(1.2),
  maxSpeedKmh: z.number().finite().positive().min(10).max(400),
  maxSpeedMs: z.number().finite().positive().min(2).max(120).optional(),
  lateralGrip: z.number().finite().positive().min(0.5).max(30),
  bodyColorHex: z.string().min(1),
  accentColorHex: z.string().min(1),
  spawnPosition: Vec3TupleSchema,
  spawnYawRad: z.number().finite(),
  costCredits: z.number().finite().int().nonnegative(),
  seatSocket: VehicleSeatSocketSpecSchema,
  passengerSeatSockets: ShuttlePassengerSeatSocketSpecSchema.array().optional(),
});

const LegacyVehicleSpecSchema = VehicleSpecSchema.extend({
  vehicleClass: LegacyVehicleClassSchema,
});

/**
 * Vehicle specification type. Defaults `TClass` to `LegacyVehicleClass` so existing engine audio
 * narrowing remains backwards-compatible while newer vehicle classes (`"bicycle"`, `"electric_shuttle"`)
 * opt in explicitly via `AnyVehicleSpec` or `VehicleSpec<VehicleClass>`.
 */
export type VehicleSpec<TClass extends VehicleClass = LegacyVehicleClass> = Omit<
  z.infer<typeof VehicleSpecSchema>,
  "vehicleClass"
> & {
  vehicleClass: TClass;
};

export type AnyVehicleSpec = VehicleSpec<VehicleClass>;

export function validateVehicleSpec(raw: unknown): AnyVehicleSpec {
  return VehicleSpecSchema.parse(raw);
}

export const ExtraVehicleModelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  vehicleClass: VehicleClassSchema,
  modelUrl: z.string().min(1),
  lengthM: z.number().finite().positive().min(1.0).max(18.0),
  defaultColorHex: z.string().min(1),
  accentColorHex: z.string().min(1),
});

export type ExtraVehicleModel = z.infer<typeof ExtraVehicleModelSchema>;

export const VEHICLE_SPECS: readonly VehicleSpec[] = LegacyVehicleSpecSchema.array().parse([
  {
    id: "h12-sedan",
    name: "Potohar Touring Sedan",
    vehicleClass: "sedan",
    description: "Balanced all-wheel campus touring sedan with composed suspension and crisp brakes.",
    modelUrl: "/assets/models/vehicles/sedan.glb",
    massKg: 1420,
    lengthM: 4.58,
    widthM: 1.84,
    heightM: 1.44,
    wheelbaseM: 2.74,
    trackWidthM: 1.56,
    wheelRadiusM: 0.34,
    suspensionRestM: 0.36,
    suspensionStiffness: 34,
    suspensionDamping: 4.8,
    maxEngineForce: 5400,
    maxBrakeForce: 7200,
    maxSteerRad: 0.56,
    maxSpeedKmh: 112,
    lateralGrip: 7.4,
    bodyColorHex: "#c9b89e",
    accentColorHex: "#2d3538",
    spawnPosition: [220.4, 0.0, 307.8],
    spawnYawRad: 0.08,
    costCredits: 0,
    seatSocket: {
      seatId: "driver",
      pelvisLocal: [0.42, 0.64, 0.1],
      leftGripLocal: [0.24, 0.91, -0.34],
      rightGripLocal: [0.6, 0.91, -0.34],
      leftFootpegLocal: [0.29, 0.32, -0.6],
      rightFootpegLocal: [0.51, 0.32, -0.62],
      steerPivotLocal: [0.42, 0.9, -0.34],
      riderForwardYawOffsetRad: Math.PI,
      openCabin: false,
      visibleInThirdPerson: true,
      riderPose: "seated_driver",
      leanFactor: 0,
      torsoForwardLeanRad: -0.08,
      passengerSeatLocal: [-0.42, 0.64, 0.1],
    },
  },
  {
    id: "h12-hatch",
    name: "Margalla Sport Hatch",
    vehicleClass: "hatchback",
    description: "Compact agile hatchback tuned for tight Indus Loop hairpins and timed runs.",
    modelUrl: "/assets/models/vehicles/hatchback_sports.glb",
    massKg: 1180,
    lengthM: 4.08,
    widthM: 1.78,
    heightM: 1.42,
    wheelbaseM: 2.52,
    trackWidthM: 1.52,
    wheelRadiusM: 0.32,
    suspensionRestM: 0.32,
    suspensionStiffness: 38,
    suspensionDamping: 5.2,
    maxEngineForce: 5800,
    maxBrakeForce: 7600,
    maxSteerRad: 0.62,
    maxSpeedKmh: 126,
    lateralGrip: 8.2,
    bodyColorHex: "#b65336",
    accentColorHex: "#1f2428",
    spawnPosition: [-12.0, 0.0, 256.0],
    spawnYawRad: 0.2,
    costCredits: 200,
    seatSocket: {
      seatId: "driver",
      pelvisLocal: [0.4, 0.62, 0.08],
      leftGripLocal: [0.225, 0.89, -0.32],
      rightGripLocal: [0.575, 0.89, -0.32],
      leftFootpegLocal: [0.27, 0.3, -0.58],
      rightFootpegLocal: [0.49, 0.3, -0.6],
      steerPivotLocal: [0.4, 0.88, -0.32],
      riderForwardYawOffsetRad: Math.PI,
      openCabin: false,
      visibleInThirdPerson: true,
      riderPose: "seated_driver",
      leanFactor: 0,
      torsoForwardLeanRad: -0.06,
      passengerSeatLocal: [-0.4, 0.62, 0.08],
    },
  },
  {
    id: "h12-shuttle",
    name: "H-12 Electric Campus Shuttle",
    vehicleClass: "shuttle",
    description: "Whisper-quiet electric transit van with panoramic glass and steady urban torque.",
    modelUrl: "/assets/models/vehicles/van.glb",
    massKg: 2320,
    lengthM: 5.65,
    widthM: 2.08,
    heightM: 2.38,
    wheelbaseM: 3.45,
    trackWidthM: 1.78,
    wheelRadiusM: 0.4,
    suspensionRestM: 0.42,
    suspensionStiffness: 48,
    suspensionDamping: 6.4,
    maxEngineForce: 7200,
    maxBrakeForce: 9200,
    maxSteerRad: 0.5,
    maxSpeedKmh: 76,
    lateralGrip: 6.6,
    bodyColorHex: "#e8e3d9",
    accentColorHex: "#4b6147",
    spawnPosition: [212.0, 0.0, 178.0],
    spawnYawRad: 0.0,
    costCredits: 0,
    seatSocket: {
      seatId: "driver",
      pelvisLocal: [0.44, 0.94, -0.05],
      leftGripLocal: [0.24, 1.25, -0.52],
      rightGripLocal: [0.64, 1.25, -0.52],
      leftFootpegLocal: [0.3, 0.56, -0.66],
      rightFootpegLocal: [0.54, 0.56, -0.68],
      steerPivotLocal: [0.44, 1.24, -0.52],
      riderForwardYawOffsetRad: Math.PI,
      openCabin: false,
      visibleInThirdPerson: true,
      riderPose: "seated_driver",
      leanFactor: 0,
      torsoForwardLeanRad: 0.04,
      passengerSeatLocal: [-0.44, 0.94, -0.05],
    },
  },
  {
    id: "h12-scooter",
    name: "Margalla Touring Motorcycle",
    vehicleClass: "motorcycle",
    description:
      "Sculpted twin-cylinder touring motorcycle built for Sector H-12 boulevards and Margalla foothills.",
    massKg: 195,
    lengthM: 2.18,
    widthM: 0.78,
    heightM: 1.18,
    wheelbaseM: 1.44,
    trackWidthM: 0.48,
    wheelRadiusM: 0.31,
    suspensionRestM: 0.24,
    suspensionStiffness: 24,
    suspensionDamping: 3.8,
    maxEngineForce: 2250,
    maxBrakeForce: 2850,
    maxSteerRad: 0.66,
    maxSpeedKmh: 92,
    lateralGrip: 8.8,
    bodyColorHex: "#c45a2b",
    accentColorHex: "#1e2328",
    spawnPosition: [227.5, 0.0, 300.5],
    spawnYawRad: -Math.PI * 0.72,
    costCredits: 0,
    seatSocket: {
      seatId: "driver",
      pelvisLocal: [0, 0.78, 0.16],
      leftGripLocal: [-0.315, 0.945, 0.305],
      rightGripLocal: [0.315, 0.945, 0.305],
      leftFootpegLocal: [-0.21, 0.295, 0.14],
      rightFootpegLocal: [0.21, 0.295, 0.14],
      steerPivotLocal: [0, 0, -0.72],
      riderForwardYawOffsetRad: Math.PI,
      openCabin: true,
      visibleInThirdPerson: true,
      riderPose: "ride_motorcycle",
      leanFactor: 1.0,
      torsoForwardLeanRad: 0.26,
      passengerSeatLocal: [0, 0.84, 0.56],
    },
  },
]);

/**
 * Second calibrated motorcycle fixture (upright 125cc commuter geometry) kept as a named export
 * alongside VEHICLE_SPECS to preserve existing catalog cardinality tests while providing dual
 * motorcycle coverage (touring + commuter).
 */
export const COMMUTER_MOTORCYCLE_SPEC: VehicleSpec = LegacyVehicleSpecSchema.parse({
  id: "h12-commuter-bike",
  name: "Islamabad 125 Commuter Motorcycle",
  vehicleClass: "motorcycle",
  description:
    "Lightweight upright 125cc commuter motorcycle built for nimble Sector H-12 campus loops and city avenues.",
  massKg: 122,
  lengthM: 2.02,
  widthM: 0.74,
  heightM: 1.12,
  wheelbaseM: 1.32,
  trackWidthM: 0.44,
  wheelRadiusM: 0.29,
  suspensionRestM: 0.22,
  suspensionStiffness: 22,
  suspensionDamping: 3.4,
  maxEngineForce: 1750,
  maxBrakeForce: 2350,
  maxSteerRad: 0.7,
  maxSpeedKmh: 84,
  lateralGrip: 8.6,
  bodyColorHex: "#1f4b6e",
  accentColorHex: "#1c2024",
  spawnPosition: [225.0, 0.0, 303.5],
  spawnYawRad: -Math.PI * 0.72,
  costCredits: 0,
  seatSocket: {
    seatId: "driver",
    pelvisLocal: [0, 0.76, 0.18],
    leftGripLocal: [-0.295, 0.96, 0.295],
    rightGripLocal: [0.295, 0.96, 0.295],
    leftFootpegLocal: [-0.195, 0.285, 0.08],
    rightFootpegLocal: [0.195, 0.285, 0.08],
    steerPivotLocal: [0, 0, -0.66],
    riderForwardYawOffsetRad: Math.PI,
    openCabin: true,
    visibleInThirdPerson: true,
    riderPose: "ride_motorcycle",
    leanFactor: 0.92,
    torsoForwardLeanRad: 0.14,
    passengerSeatLocal: [0, 0.8, 0.5],
  },
});

export const VEHICLE_FIXTURE_SPECS: readonly VehicleSpec[] = [
  ...VEHICLE_SPECS,
  COMMUTER_MOTORCYCLE_SPEC,
];

const CampusBicycleSpecSchema = VehicleSpecSchema.extend({
  vehicleClass: z.literal("bicycle"),
  maxSpeedMs: z.number().finite().positive().min(2).max(120),
});
export type CampusBicycleSpec = z.infer<typeof CampusBicycleSpecSchema>;

/**
 * Lightweight Sector H-12 campus commuter bicycle parked beside the Central Library bicycle rack
 * with calibrated saddle, swept handlebar grips, and horizontal-crank pedal targets.
 */
export const CAMPUS_BICYCLE_SPEC: CampusBicycleSpec = CampusBicycleSpecSchema.parse({
  id: "h12-bicycle",
  name: "Margalla Campus Bicycle",
  vehicleClass: "bicycle",
  description:
    "Lightweight diamond-frame city bicycle with front wire basket, swept handlebars, brass bell, and rear luggage rack for Sector H-12 campus pathways.",
  massKg: 18,
  lengthM: 1.76,
  widthM: 0.62,
  heightM: 1.06,
  wheelbaseM: 1.08,
  trackWidthM: 0.28,
  wheelRadiusM: 0.34,
  suspensionRestM: 0.1,
  suspensionStiffness: 20,
  suspensionDamping: 3.2,
  maxEngineForce: 260,
  maxBrakeForce: 340,
  maxSteerRad: 0.72,
  maxSpeedKmh: 33.12,
  maxSpeedMs: 9.2,
  lateralGrip: 7.8,
  bodyColorHex: "#1c6b4a",
  accentColorHex: "#2d3338",
  spawnPosition: [214.0, 0.0, 299.0],
  spawnYawRad: -Math.PI * 0.5,
  costCredits: 0,
  seatSocket: {
    seatId: "driver",
    pelvisLocal: [0, 0.87, 0.24],
    leftGripLocal: [-0.28, 1.03, 0.29],
    rightGripLocal: [0.28, 1.03, 0.29],
    leftFootpegLocal: [-0.155, 0.33, -0.07],
    rightFootpegLocal: [0.155, 0.33, 0.19],
    steerPivotLocal: [0, 0, -0.54],
    riderForwardYawOffsetRad: Math.PI,
    openCabin: true,
    visibleInThirdPerson: true,
    riderPose: "ride_motorcycle",
    leanFactor: 0.88,
    torsoForwardLeanRad: 0.18,
  },
});

/**
 * Six calibrated non-overlapping passenger bench seats (3 open rows x 2 seats per row)
 * inside the open-sided NUST Electric Campus Shuttle (`4.9m x 1.78m x 2.18m`).
 */
export const SHUTTLE_PASSENGER_SEAT_SOCKETS: readonly ShuttlePassengerSeatSocketSpec[] =
  ShuttlePassengerSeatSocketSpecSchema.array().parse([
    {
      seatId: "passenger_row1_left",
      rowIndex: 0,
      side: "left",
      pelvisLocal: [-0.39, 0.8, -0.14],
      leftFootLocal: [-0.5, 0.39, -0.54],
      rightFootLocal: [-0.28, 0.39, -0.54],
      riderForwardYawOffsetRad: Math.PI,
      riderPose: "seated_driver",
    },
    {
      seatId: "passenger_row1_right",
      rowIndex: 0,
      side: "right",
      pelvisLocal: [0.39, 0.8, -0.14],
      leftFootLocal: [0.28, 0.39, -0.54],
      rightFootLocal: [0.5, 0.39, -0.54],
      riderForwardYawOffsetRad: Math.PI,
      riderPose: "seated_driver",
    },
    {
      seatId: "passenger_row2_left",
      rowIndex: 1,
      side: "left",
      pelvisLocal: [-0.39, 0.8, 0.74],
      leftFootLocal: [-0.5, 0.39, 0.34],
      rightFootLocal: [-0.28, 0.39, 0.34],
      riderForwardYawOffsetRad: Math.PI,
      riderPose: "seated_driver",
    },
    {
      seatId: "passenger_row2_right",
      rowIndex: 1,
      side: "right",
      pelvisLocal: [0.39, 0.8, 0.74],
      leftFootLocal: [0.28, 0.39, 0.34],
      rightFootLocal: [0.5, 0.39, 0.34],
      riderForwardYawOffsetRad: Math.PI,
      riderPose: "seated_driver",
    },
    {
      seatId: "passenger_row3_left",
      rowIndex: 2,
      side: "left",
      pelvisLocal: [-0.39, 0.8, 1.62],
      leftFootLocal: [-0.5, 0.39, 1.22],
      rightFootLocal: [-0.28, 0.39, 1.22],
      riderForwardYawOffsetRad: Math.PI,
      riderPose: "seated_driver",
    },
    {
      seatId: "passenger_row3_right",
      rowIndex: 2,
      side: "right",
      pelvisLocal: [0.39, 0.8, 1.62],
      leftFootLocal: [0.28, 0.39, 1.22],
      rightFootLocal: [0.5, 0.39, 1.22],
      riderForwardYawOffsetRad: Math.PI,
      riderPose: "seated_driver",
    },
  ]);

const ElectricShuttleSpecSchema = VehicleSpecSchema.extend({
  vehicleClass: z.literal("electric_shuttle"),
  maxSpeedMs: z.number().finite().positive().min(2).max(120),
  passengerSeatSockets: ShuttlePassengerSeatSocketSpecSchema.array().length(6),
});
export type ElectricShuttleSpec = z.infer<typeof ElectricShuttleSpecSchema>;

/**
 * Open-sided NUST Electric Campus Shuttle (`~4.9m x 1.78m x 2.18m`) with solar canopy,
 * live LED destination signboard, forward RHD driver bench, and 6 open passenger bench seats.
 */
export const ELECTRIC_SHUTTLE_SPEC: ElectricShuttleSpec = ElectricShuttleSpecSchema.parse({
  id: "h12-electric-shuttle",
  name: "NUST Electric Campus Shuttle",
  vehicleClass: "electric_shuttle",
  description:
    "Open-sided emerald-and-pearl solar-canopy electric campus shuttle carrying a driver and six passengers along the Sector H-12 university loop.",
  massKg: 1850,
  lengthM: 4.9,
  widthM: 1.78,
  heightM: 2.18,
  wheelbaseM: 3.2,
  trackWidthM: 1.56,
  wheelRadiusM: 0.3,
  suspensionRestM: 0.28,
  suspensionStiffness: 42,
  suspensionDamping: 5.8,
  maxEngineForce: 6200,
  maxBrakeForce: 8400,
  maxSteerRad: 0.54,
  maxSpeedKmh: 41.4,
  maxSpeedMs: 11.5,
  lateralGrip: 7.2,
  bodyColorHex: "#ecebe4",
  accentColorHex: "#115740",
  spawnPosition: [208.0, 0.0, 290.0],
  spawnYawRad: 0.0,
  costCredits: 0,
  seatSocket: {
    seatId: "driver",
    pelvisLocal: [0.38, 0.8, -1.0],
    leftGripLocal: [0.21, 1.12, -1.46],
    rightGripLocal: [0.55, 1.12, -1.46],
    leftFootpegLocal: [0.25, 0.4, -1.58],
    rightFootpegLocal: [0.49, 0.4, -1.58],
    steerPivotLocal: [0.38, 1.11, -1.46],
    riderForwardYawOffsetRad: Math.PI,
    openCabin: true,
    visibleInThirdPerson: true,
    riderPose: "seated_driver",
    leanFactor: 0,
    torsoForwardLeanRad: 0.04,
    passengerSeatLocal: [-0.38, 0.8, -1.0],
  },
  passengerSeatSockets: [...SHUTTLE_PASSENGER_SEAT_SOCKETS],
});

export const ALL_PLAYABLE_VEHICLE_SPECS = [
  ...VEHICLE_SPECS,
  COMMUTER_MOTORCYCLE_SPEC,
  CAMPUS_BICYCLE_SPEC,
] as const;

export const EXTRA_VEHICLE_MODELS: readonly ExtraVehicleModel[] =
  ExtraVehicleModelSchema.array().parse([
    {
      id: "h12-sedan-sports",
      name: "Margalla GT Sport Sedan",
      vehicleClass: "sedan",
      modelUrl: "/assets/models/vehicles/sedan_sports.glb",
      lengthM: 4.48,
      defaultColorHex: "#b84432",
      accentColorHex: "#20252b",
    },
    {
      id: "h12-suv-luxury",
      name: "Potohar Executive SUV",
      vehicleClass: "suv",
      modelUrl: "/assets/models/vehicles/suv_luxury.glb",
      lengthM: 4.82,
      defaultColorHex: "#314252",
      accentColorHex: "#23282e",
    },
    {
      id: "h12-taxi",
      name: "Islamabad Metro Cab",
      vehicleClass: "sedan",
      modelUrl: "/assets/models/vehicles/taxi.glb",
      lengthM: 4.46,
      defaultColorHex: "#e0a526",
      accentColorHex: "#25292e",
    },
    {
      id: "h12-delivery",
      name: "Campus Logistics Delivery Van",
      vehicleClass: "shuttle",
      modelUrl: "/assets/models/vehicles/delivery.glb",
      lengthM: 5.15,
      defaultColorHex: "#e6e1d6",
      accentColorHex: "#44535c",
    },
  ]);
