import { z } from "zod";

export const MIN_FOCAL_PEDESTRIAN_COUNT = 4;
export const MAX_PEDESTRIAN_COUNT = 36;
export const MIN_FOCAL_TRAFFIC_COUNT = 2;
export const MAX_TRAFFIC_COUNT = 14;

export const ALLOWED_SHADOW_MAP_SIZES = [0, 512, 1024, 2048, 4096] as const;
export type ShadowMapSize = (typeof ALLOWED_SHADOW_MAP_SIZES)[number];

export const PREFERRED_BACKENDS = ["auto", "webgpu", "webgl2"] as const;
export type PreferredBackend = (typeof PREFERRED_BACKENDS)[number];

export const GraphicsPresetIdSchema = z.enum([
  "low",
  "medium",
  "high",
  "ultra",
  "cinematic",
  "custom",
]);
export type GraphicsPresetId = z.infer<typeof GraphicsPresetIdSchema>;

export const GraphicsSettingsSchema = z.object({
  preset: GraphicsPresetIdSchema,
  renderScale: z.number().finite().min(0.5).max(2.0),
  shadowMapSize: z.union([
    z.literal(0),
    z.literal(512),
    z.literal(1024),
    z.literal(2048),
    z.literal(4096),
  ]),
  drawDistanceM: z.number().finite().min(180).max(1200),
  vegetationDensity: z.number().finite().min(0.25).max(1.0),
  pedestrianCount: z.number().int().min(MIN_FOCAL_PEDESTRIAN_COUNT).max(MAX_PEDESTRIAN_COUNT),
  trafficCount: z.number().int().min(MIN_FOCAL_TRAFFIC_COUNT).max(MAX_TRAFFIC_COUNT),
  antialias: z.boolean(),
  fogEnabled: z.boolean(),
  preferredBackend: z.enum(PREFERRED_BACKENDS),
});
export type GraphicsSettings = z.infer<typeof GraphicsSettingsSchema>;

export const GRAPHICS_PRESETS: Record<Exclude<GraphicsPresetId, "custom">, GraphicsSettings> = {
  low: {
    preset: "low",
    renderScale: 0.75,
    shadowMapSize: 512,
    drawDistanceM: 320,
    vegetationDensity: 0.4,
    pedestrianCount: 8,
    trafficCount: 3,
    antialias: false,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  medium: {
    preset: "medium",
    renderScale: 1.0,
    shadowMapSize: 1024,
    drawDistanceM: 520,
    vegetationDensity: 0.7,
    pedestrianCount: 16,
    trafficCount: 6,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  high: {
    preset: "high",
    renderScale: 1.0,
    shadowMapSize: 2048,
    drawDistanceM: 760,
    vegetationDensity: 0.62,
    pedestrianCount: 24,
    trafficCount: 9,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  ultra: {
    preset: "ultra",
    renderScale: 1.25,
    shadowMapSize: 2048,
    drawDistanceM: 960,
    vegetationDensity: 1.0,
    pedestrianCount: 30,
    trafficCount: 12,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
  cinematic: {
    preset: "cinematic",
    renderScale: 1.5,
    shadowMapSize: 4096,
    drawDistanceM: 1200,
    vegetationDensity: 1.0,
    pedestrianCount: 36,
    trafficCount: 14,
    antialias: true,
    fogEnabled: true,
    preferredBackend: "auto",
  },
};

export interface SanitizedGraphicsResult {
  settings: GraphicsSettings;
  warnings: string[];
  migrated: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeFiniteRange(
  rawValue: unknown,
  min: number,
  max: number,
  fallback: number,
  fieldName: string,
  warnings: string[]
): { value: number; changed: boolean } {
  if (typeof rawValue !== "number" || !Number.isFinite(rawValue)) {
    warnings.push(
      `Restored invalid saved ${fieldName} (${String(rawValue)}) to preset default (${fallback}).`
    );
    return { value: fallback, changed: true };
  }
  if (rawValue < min || rawValue > max) {
    const clamped = Math.min(max, Math.max(min, rawValue));
    warnings.push(`Clamped saved ${fieldName} (${rawValue}) to safe range [${min}, ${max}] (${clamped}).`);
    return { value: clamped, changed: true };
  }
  return { value: rawValue, changed: false };
}

function sanitizeFocalCount(
  rawValue: unknown,
  min: number,
  max: number,
  presetFloor: number,
  fieldName: string,
  warnings: string[]
): { value: number; changed: boolean } {
  const safeFloor = Math.min(max, Math.max(min, Math.round(presetFloor)));
  if (typeof rawValue !== "number" || !Number.isFinite(rawValue) || rawValue <= 0) {
    warnings.push(
      `Clamped invalid saved ${fieldName} (${String(rawValue)}) to focal minimum preset floor (${safeFloor}).`
    );
    return { value: safeFloor, changed: true };
  }
  if (rawValue < min) {
    warnings.push(
      `Clamped invalid saved ${fieldName} (${rawValue}) to focal minimum (${min}).`
    );
    return { value: min, changed: true };
  }
  if (rawValue > max) {
    warnings.push(
      `Clamped saved ${fieldName} (${rawValue}) to maximum (${max}).`
    );
    return { value: max, changed: true };
  }
  if (!Number.isInteger(rawValue)) {
    const rounded = Math.min(max, Math.max(min, Math.round(rawValue)));
    warnings.push(`Rounded non-integer saved ${fieldName} (${rawValue}) to ${rounded}.`);
    return { value: rounded, changed: true };
  }
  return { value: rawValue, changed: false };
}

function sanitizeShadowMapSize(
  rawValue: unknown,
  fallback: ShadowMapSize,
  warnings: string[]
): { value: ShadowMapSize; changed: boolean } {
  if (
    typeof rawValue === "number" &&
    Number.isFinite(rawValue) &&
    (ALLOWED_SHADOW_MAP_SIZES as readonly number[]).includes(rawValue)
  ) {
    return { value: rawValue as ShadowMapSize, changed: false };
  }
  if (typeof rawValue === "number" && Number.isFinite(rawValue) && rawValue > 0) {
    const positiveSizes: readonly ShadowMapSize[] = [512, 1024, 2048, 4096];
    let nearest: ShadowMapSize = positiveSizes[0]!;
    let bestDiff = Math.abs(rawValue - nearest);
    for (const candidate of positiveSizes) {
      const diff = Math.abs(rawValue - candidate);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = candidate;
      }
    }
    warnings.push(`Snapped unsupported saved shadowMapSize (${rawValue}) to ${nearest}.`);
    return { value: nearest, changed: true };
  }
  warnings.push(
    `Restored invalid saved shadowMapSize (${String(rawValue)}) to preset default (${fallback}).`
  );
  return { value: fallback, changed: true };
}

/**
 * Validates and migrates any legacy, partial, or corrupt graphics settings object into
 * a schema-compliant `GraphicsSettings` snapshot with focal population minimums enforced
 * (`pedestrianCount >= MIN_FOCAL_PEDESTRIAN_COUNT`, `trafficCount >= MIN_FOCAL_TRAFFIC_COUNT`).
 */
export function sanitizeGraphicsSettings(
  raw: unknown,
  fallbackPreset: Exclude<GraphicsPresetId, "custom"> = "high"
): SanitizedGraphicsResult {
  const safeFallbackPreset: Exclude<GraphicsPresetId, "custom"> =
    fallbackPreset in GRAPHICS_PRESETS ? fallbackPreset : "high";
  const fallbackDefaults = GRAPHICS_PRESETS[safeFallbackPreset];
  const warnings: string[] = [];

  if (!isPlainRecord(raw)) {
    warnings.push(
      `Missing or invalid saved graphics settings; restored "${safeFallbackPreset}" preset defaults.`
    );
    return {
      settings: { ...fallbackDefaults },
      warnings,
      migrated: true,
    };
  }

  let migrated = false;

  const presetParsed = GraphicsPresetIdSchema.safeParse(raw.preset);
  let preset: GraphicsPresetId;
  if (presetParsed.success) {
    preset = presetParsed.data;
  } else {
    preset = safeFallbackPreset;
    migrated = true;
    warnings.push(
      `Restored invalid saved graphics preset (${String(raw.preset)}) to "${safeFallbackPreset}".`
    );
  }

  const baseline = preset === "custom" ? fallbackDefaults : GRAPHICS_PRESETS[preset];

  const renderScale = sanitizeFiniteRange(
    raw.renderScale,
    0.5,
    2.0,
    baseline.renderScale,
    "renderScale",
    warnings
  );
  if (renderScale.changed) migrated = true;

  const shadowMapSize = sanitizeShadowMapSize(
    raw.shadowMapSize,
    baseline.shadowMapSize,
    warnings
  );
  if (shadowMapSize.changed) migrated = true;

  const drawDistanceM = sanitizeFiniteRange(
    raw.drawDistanceM,
    180,
    1200,
    baseline.drawDistanceM,
    "drawDistanceM",
    warnings
  );
  if (drawDistanceM.changed) migrated = true;

  const vegetationDensity = sanitizeFiniteRange(
    raw.vegetationDensity,
    0.25,
    1.0,
    baseline.vegetationDensity,
    "vegetationDensity",
    warnings
  );
  if (vegetationDensity.changed) migrated = true;

  const pedestrianCount = sanitizeFocalCount(
    raw.pedestrianCount,
    MIN_FOCAL_PEDESTRIAN_COUNT,
    MAX_PEDESTRIAN_COUNT,
    baseline.pedestrianCount,
    "pedestrianCount",
    warnings
  );
  if (pedestrianCount.changed) migrated = true;

  const trafficCount = sanitizeFocalCount(
    raw.trafficCount,
    MIN_FOCAL_TRAFFIC_COUNT,
    MAX_TRAFFIC_COUNT,
    baseline.trafficCount,
    "trafficCount",
    warnings
  );
  if (trafficCount.changed) migrated = true;

  let antialias: boolean;
  if (typeof raw.antialias === "boolean") {
    antialias = raw.antialias;
  } else {
    antialias = baseline.antialias;
    migrated = true;
    warnings.push(
      `Restored invalid saved antialias (${String(raw.antialias)}) to ${String(baseline.antialias)}.`
    );
  }

  let fogEnabled: boolean;
  if (typeof raw.fogEnabled === "boolean") {
    fogEnabled = raw.fogEnabled;
  } else {
    fogEnabled = baseline.fogEnabled;
    migrated = true;
    warnings.push(
      `Restored invalid saved fogEnabled (${String(raw.fogEnabled)}) to ${String(baseline.fogEnabled)}.`
    );
  }

  let preferredBackend: PreferredBackend;
  if (
    typeof raw.preferredBackend === "string" &&
    (PREFERRED_BACKENDS as readonly string[]).includes(raw.preferredBackend)
  ) {
    preferredBackend = raw.preferredBackend as PreferredBackend;
  } else {
    preferredBackend = baseline.preferredBackend;
    migrated = true;
    warnings.push(
      `Restored invalid saved preferredBackend (${String(raw.preferredBackend)}) to "${baseline.preferredBackend}".`
    );
  }

  const settings = GraphicsSettingsSchema.parse({
    preset,
    renderScale: renderScale.value,
    shadowMapSize: shadowMapSize.value,
    drawDistanceM: drawDistanceM.value,
    vegetationDensity: vegetationDensity.value,
    pedestrianCount: pedestrianCount.value,
    trafficCount: trafficCount.value,
    antialias,
    fogEnabled,
    preferredBackend,
  });

  return { settings, warnings, migrated };
}

export type OutfitStyleCategory =
  | "everyday_cotton"
  | "shalwar_kameez"
  | "kurta_dupatta"
  | "sportswear"
  | "workshop_wear"
  | "studio_outerwear";

export type OutfitAccessoryTag =
  | "backpack"
  | "sketchbook"
  | "waistcoat"
  | "dupatta"
  | "helmet_on_bike"
  | "apron";

export interface OutfitPreset {
  id: string;
  name: string;
  description?: string;
  jacketColor: string;
  pantsColor: string;
  accentColor: string;
  costCredits: number;
  unlockedByDefault: boolean;
  styleCategory?: OutfitStyleCategory;
  accessories?: ReadonlyArray<OutfitAccessoryTag>;
  culturalNote?: string;
  unlockMissionId?: string;
}

export const OUTFIT_PRESETS: readonly OutfitPreset[] = [
  {
    id: "outfit_campus_default",
    name: "H-12 Everyday Cotton & Jeans",
    description:
      "Loose breathable cotton shirt over dark denim trousers with a worn campus backpack for lectures and courtyard walks.",
    jacketColor: "#334756",
    pantsColor: "#26292e",
    accentColor: "#d99b43",
    costCredits: 0,
    unlockedByDefault: true,
    styleCategory: "everyday_cotton",
    accessories: ["backpack", "helmet_on_bike"],
    culturalNote:
      "Everyday Islamabad undergraduate wear inspired by Tariq: relaxed cotton shirt, dark jeans, and practical daypack.",
  },
  {
    id: "outfit_shalwar_waistcoat",
    name: "Islamabad Shalwar Kameez & Waistcoat",
    description:
      "Tailored charcoal wool-blend waistcoat layered over an off-white cotton kameez and matching shalwar for seminars and Friday gatherings.",
    jacketColor: "#3a3d42",
    pantsColor: "#e4dfd3",
    accentColor: "#8b6d4b",
    costCredits: 0,
    unlockedByDefault: true,
    styleCategory: "shalwar_kameez",
    accessories: ["waistcoat", "helmet_on_bike"],
    culturalNote:
      "Contemporary Islamabad campus staple inspired by Bilal: crisp off-white kameez paired with a matte charcoal waistcoat.",
  },
  {
    id: "outfit_kurta_dupatta",
    name: "Multan Cotton Kurta & Dupatta",
    description:
      "Earthy terracotta cotton kurta, dark tapered trousers, and a draped lawn dupatta suited for studio critiques and campus errands.",
    jacketColor: "#8f543e",
    pantsColor: "#2c2a28",
    accentColor: "#d8c29d",
    costCredits: 0,
    unlockedByDefault: true,
    styleCategory: "kurta_dupatta",
    accessories: ["dupatta", "sketchbook", "helmet_on_bike"],
    culturalNote:
      "Contemporary Pakistani student attire inspired by Amina: breathable Multan cotton kurta with a draped dupatta and architecture sketchbook.",
  },
  {
    id: "outfit_windbreaker",
    name: "Margalla Olive Windbreaker",
    description:
      "Weather-resistant olive shell jacket over dark utility trousers built for breezy Margalla mornings and light monsoon showers.",
    jacketColor: "#4f6448",
    pantsColor: "#2e2b27",
    accentColor: "#e8dfd1",
    costCredits: 150,
    unlockedByDefault: false,
    styleCategory: "studio_outerwear",
    accessories: ["helmet_on_bike"],
    culturalNote:
      "Light foothill commuter windbreaker worn along Scholar Avenue during winter haze and monsoon rain.",
  },
  {
    id: "outfit_sports_jacket",
    name: "Athletics Futsal Warmup Jacket",
    description:
      "Breathable deep emerald and slate athletic warmup jacket worn for inter-departmental futsal matches and evening track sessions.",
    jacketColor: "#234d3e",
    pantsColor: "#283036",
    accentColor: "#d7d2c5",
    costCredits: 220,
    unlockedByDefault: false,
    styleCategory: "sportswear",
    accessories: ["backpack", "helmet_on_bike"],
    culturalNote:
      "Campus athletics warmup kit inspired by Hira: understated emerald and slate layers unlocked via M04 or Campus Credits.",
    unlockMissionId: "M04",
  },
  {
    id: "outfit_workshop_gear",
    name: "Mehr Bazaar Studio Workwear",
    description:
      "Heavyweight cotton workshop jacket with rolled sleeves and utility apron for prototyping benches and bazaar hardware runs.",
    jacketColor: "#5c4a3a",
    pantsColor: "#262a2e",
    accentColor: "#c9914c",
    costCredits: 260,
    unlockedByDefault: false,
    styleCategory: "workshop_wear",
    accessories: ["apron", "backpack", "helmet_on_bike"],
    culturalNote:
      "Practical maker studio workwear inspired by Sana: durable muted cotton overshirt suited for lab benches and repair errands.",
  },
  {
    id: "outfit_engineer_jacket",
    name: "Circuits Field Jacket",
    description:
      "Multi-pocket terracotta twill field jacket over dark trousers for outdoor microclimate sensor calibration and robotics tests.",
    jacketColor: "#8c4a32",
    pantsColor: "#22262b",
    accentColor: "#d4a65e",
    costCredits: 300,
    unlockedByDefault: false,
    styleCategory: "workshop_wear",
    accessories: ["backpack", "helmet_on_bike"],
    culturalNote:
      "Field engineering jacket worn by Sector H-12 electronics students during outdoor instrumentation walks.",
  },
  {
    id: "outfit_studio_coat",
    name: "Atelier Sandstone Coat",
    description:
      "Structured sandstone wool-cotton coat over charcoal trousers for architecture juries and evening auditorium talks.",
    jacketColor: "#b8a386",
    pantsColor: "#252423",
    accentColor: "#3e523c",
    costCredits: 450,
    unlockedByDefault: false,
    styleCategory: "studio_outerwear",
    accessories: ["sketchbook", "helmet_on_bike"],
    culturalNote:
      "Islamabad winter studio coat paired with muted cedar green accents for Architecture Atelier reviews.",
  },
  {
    id: "outfit_campus_woman_casual",
    name: "H-12 Scholar Cotton Casual",
    description:
      "Muted sage cotton long shirt with dark trousers, draped shawl-style dupatta, and a lightweight daypack for everyday classes.",
    jacketColor: "#506458",
    pantsColor: "#2b2f36",
    accentColor: "#c9985a",
    costCredits: 0,
    unlockedByDefault: true,
    styleCategory: "everyday_cotton",
    accessories: ["dupatta", "backpack", "helmet_on_bike"],
    culturalNote:
      "Relaxed Pakistani university daily wear in breathable sage cotton with a shoulder dupatta and campus pack.",
  },
  {
    id: "outfit_campus_woman_formal",
    name: "Margalla Blazer & Kurta Ensemble",
    description:
      "Tailored rust-maroon blazer layered over a neutral cotton kurta and dark trousers for society debates and seminar panels.",
    jacketColor: "#7e463b",
    pantsColor: "#232529",
    accentColor: "#e6dbc9",
    costCredits: 180,
    unlockedByDefault: false,
    styleCategory: "studio_outerwear",
    accessories: ["dupatta", "helmet_on_bike"],
    culturalNote:
      "Smart Islamabad autumn seminar wear pairing a structured blazer with a soft cream dupatta.",
  },
];

export const REMAPPABLE_ACTIONS = [
  "moveForward",
  "moveBackward",
  "moveLeft",
  "moveRight",
  "sprint",
  "interact",
  "vehicleToggle",
  "cameraToggle",
  "mapToggle",
  "photoToggle",
  "shuttleToggle",
] as const;

export const RemappableActionSchema = z.enum(REMAPPABLE_ACTIONS);
export type RemappableAction = z.infer<typeof RemappableActionSchema>;

export const DEFAULT_REMAPPABLE_KEY_BINDINGS: Record<RemappableAction, string> = {
  moveForward: "KeyW",
  moveBackward: "KeyS",
  moveLeft: "KeyA",
  moveRight: "KeyD",
  sprint: "ShiftLeft",
  interact: "KeyE",
  vehicleToggle: "KeyF",
  cameraToggle: "KeyV",
  mapToggle: "KeyM",
  photoToggle: "KeyP",
  shuttleToggle: "KeyB",
};

const NonEmptyKeyCodeSchema = z.string().trim().min(1);

export const KeyBindingsSchema = z.object({
  moveForward: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.moveForward),
  moveBackward: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.moveBackward),
  moveLeft: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.moveLeft),
  moveRight: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.moveRight),
  sprint: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.sprint),
  interact: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.interact),
  vehicleToggle: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.vehicleToggle),
  cameraToggle: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.cameraToggle),
  mapToggle: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.mapToggle),
  photoToggle: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.photoToggle),
  shuttleToggle: NonEmptyKeyCodeSchema.default(DEFAULT_REMAPPABLE_KEY_BINDINGS.shuttleToggle),
});
export type RemappableKeyBindings = z.infer<typeof KeyBindingsSchema>;

export interface KeyBindings {
  forward: string;
  backward: string;
  left: string;
  right: string;
  sprint: string;
  jump: string;
  crouch: string;
  interact: string;
  vehicle: string;
  camera: string;
  map: string;
  photo: string;
  recover: string;
}

export type KeyBindingsPatch = Partial<KeyBindings> & Partial<RemappableKeyBindings>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  forward: "KeyW",
  backward: "KeyS",
  left: "KeyA",
  right: "KeyD",
  sprint: "ShiftLeft",
  jump: "Space",
  crouch: "KeyC",
  interact: "KeyE",
  vehicle: "KeyF",
  camera: "KeyV",
  map: "KeyM",
  photo: "KeyP",
  recover: "KeyR",
};

const MOVEMENT_REMAPPABLE_ACTIONS = [
  "moveForward",
  "moveBackward",
  "moveLeft",
  "moveRight",
] as const;

const LEGACY_TO_REMAPPABLE_ALIAS: Partial<Record<RemappableAction, keyof KeyBindings>> = {
  moveForward: "forward",
  moveBackward: "backward",
  moveLeft: "left",
  moveRight: "right",
  sprint: "sprint",
  interact: "interact",
  vehicleToggle: "vehicle",
  cameraToggle: "camera",
  mapToggle: "map",
  photoToggle: "photo",
};

const MOVEMENT_FALLBACK_CODES: readonly string[] = [
  DEFAULT_REMAPPABLE_KEY_BINDINGS.moveForward,
  DEFAULT_REMAPPABLE_KEY_BINDINGS.moveBackward,
  DEFAULT_REMAPPABLE_KEY_BINDINGS.moveLeft,
  DEFAULT_REMAPPABLE_KEY_BINDINGS.moveRight,
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
];

function extractValidKeyCode(raw: Record<string, unknown>, key: string): string | null {
  const value = raw[key];
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveRawRemappableCode(
  raw: Record<string, unknown>,
  action: RemappableAction
): string | null {
  const direct = extractValidKeyCode(raw, action);
  if (direct !== null) return direct;
  const legacyKey = LEGACY_TO_REMAPPABLE_ALIAS[action];
  if (legacyKey) {
    return extractValidKeyCode(raw, legacyKey);
  }
  return null;
}

/**
 * Sanitizes any partial, legacy, or malformed keybinding record into a complete
 * `RemappableKeyBindings` map where every action has a valid non-empty `.code`
 * and no two movement actions share the same conflicting key code.
 */
export function sanitizeKeyBindings(raw: unknown): RemappableKeyBindings {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_REMAPPABLE_KEY_BINDINGS };
  }

  const result: RemappableKeyBindings = { ...DEFAULT_REMAPPABLE_KEY_BINDINGS };

  // Non-movement actions: preserve valid non-empty key codes or fall back to defaults.
  for (const action of REMAPPABLE_ACTIONS) {
    if (
      action === "moveForward" ||
      action === "moveBackward" ||
      action === "moveLeft" ||
      action === "moveRight"
    ) {
      continue;
    }
    const candidate = resolveRawRemappableCode(raw, action);
    result[action] = candidate ?? DEFAULT_REMAPPABLE_KEY_BINDINGS[action];
  }

  // Movement actions: honor explicit non-conflicting choices first, then assign
  // conflict-free defaults so two movement actions can never collide.
  const claimedMovementCodes = new Set<string>();
  const unresolvedMovement: Array<(typeof MOVEMENT_REMAPPABLE_ACTIONS)[number]> = [];

  for (const action of MOVEMENT_REMAPPABLE_ACTIONS) {
    const candidate = resolveRawRemappableCode(raw, action);
    if (candidate !== null && !claimedMovementCodes.has(candidate)) {
      result[action] = candidate;
      claimedMovementCodes.add(candidate);
    } else {
      unresolvedMovement.push(action);
    }
  }

  for (const action of unresolvedMovement) {
    const preferredDefault = DEFAULT_REMAPPABLE_KEY_BINDINGS[action];
    if (!claimedMovementCodes.has(preferredDefault)) {
      result[action] = preferredDefault;
      claimedMovementCodes.add(preferredDefault);
      continue;
    }
    const fallback =
      MOVEMENT_FALLBACK_CODES.find((code) => !claimedMovementCodes.has(code)) ?? preferredDefault;
    result[action] = fallback;
    claimedMovementCodes.add(fallback);
  }

  return result;
}

const LEGACY_EXTRA_FALLBACK_CODES: ReadonlyArray<string> = [
  "Space",
  "ControlLeft",
  "KeyR",
  "KeyC",
  "KeyZ",
  "KeyX",
  "KeyQ",
  "KeyV",
  "KeyG",
];

/**
 * Projects a sanitized `RemappableKeyBindings` map onto the 13-action `KeyBindings`
 * structure consumed by UI controls, InputManager, and legacy saves, resolving any conflicts
 * with legacy `jump`, `crouch`, or `recover` deterministically from a single source of truth.
 */
export function toLegacyKeyBindings(
  remappable: RemappableKeyBindings,
  base?: Partial<KeyBindings>
): KeyBindings {
  const used = new Set<string>(Object.values(remappable));
  const rawExtras: Record<"jump" | "crouch" | "recover", string> = {
    jump:
      typeof base?.jump === "string" && base.jump.trim().length > 0
        ? base.jump.trim()
        : DEFAULT_KEY_BINDINGS.jump,
    crouch:
      typeof base?.crouch === "string" && base.crouch.trim().length > 0
        ? base.crouch.trim()
        : DEFAULT_KEY_BINDINGS.crouch,
    recover:
      typeof base?.recover === "string" && base.recover.trim().length > 0
        ? base.recover.trim()
        : DEFAULT_KEY_BINDINGS.recover,
  };
  const defaults: Record<"jump" | "crouch" | "recover", string> = {
    jump: DEFAULT_KEY_BINDINGS.jump,
    crouch: DEFAULT_KEY_BINDINGS.crouch,
    recover: DEFAULT_KEY_BINDINGS.recover,
  };
  for (const key of ["jump", "crouch", "recover"] as const) {
    if (used.has(rawExtras[key])) {
      const replacement =
        LEGACY_EXTRA_FALLBACK_CODES.find(
          (cand) =>
            !used.has(cand) &&
            !Object.entries(rawExtras).some(([k, v]) => k !== key && v === cand)
        ) ?? defaults[key];
      rawExtras[key] = replacement;
    }
    used.add(rawExtras[key]);
  }

  return {
    forward: remappable.moveForward,
    backward: remappable.moveBackward,
    left: remappable.moveLeft,
    right: remappable.moveRight,
    sprint: remappable.sprint,
    jump: rawExtras.jump,
    crouch: rawExtras.crouch,
    interact: remappable.interact,
    vehicle: remappable.vehicleToggle,
    camera: remappable.cameraToggle,
    map: remappable.mapToggle,
    photo: remappable.photoToggle,
    recover: rawExtras.recover,
  };
}

export const AudioSettingsSchema = z.object({
  muted: z.boolean(),
  masterVolume: z.number().finite().min(0).max(1),
  ambienceVolume: z.number().finite().min(0).max(1),
  sfxVolume: z.number().finite().min(0).max(1),
  musicVolume: z.number().finite().min(0).max(1),
  speechVolume: z.number().finite().min(0).max(1).default(0.85),
});
export type AudioSettings = z.infer<typeof AudioSettingsSchema>;

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  muted: false,
  masterVolume: 0.75,
  ambienceVolume: 0.65,
  sfxVolume: 0.85,
  musicVolume: 0.4,
  speechVolume: 0.85,
};

export const AccessibilitySettingsSchema = z.object({
  subtitles: z.boolean(),
  highContrastHud: z.boolean(),
  reducedMotion: z.boolean().default(false),
  uiScale: z.number().finite().min(0.85).max(1.35),
  mouseSensitivity: z.number().finite().min(0.3).max(2.5),
  invertY: z.boolean(),
  subtitleScale: z.number().finite().min(0.85).max(1.6).default(1.0),
  keyBindings: KeyBindingsSchema.default(() => ({ ...DEFAULT_REMAPPABLE_KEY_BINDINGS })),
});
export type AccessibilitySettings = z.infer<typeof AccessibilitySettingsSchema>;

export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  subtitles: true,
  highContrastHud: false,
  reducedMotion: false,
  uiScale: 1.0,
  mouseSensitivity: 1.0,
  invertY: false,
  subtitleScale: 1.0,
  keyBindings: { ...DEFAULT_REMAPPABLE_KEY_BINDINGS },
};
