import { z } from "zod";
import {
  AccessibilitySettingsSchema,
  AudioSettingsSchema,
  DEFAULT_ACCESSIBILITY_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_KEY_BINDINGS,
  DEFAULT_REMAPPABLE_KEY_BINDINGS,
  GRAPHICS_PRESETS,
  GraphicsSettingsSchema,
  REMAPPABLE_ACTIONS,
  sanitizeGraphicsSettings,
  sanitizeKeyBindings,
  toLegacyKeyBindings,
  type RemappableKeyBindings,
} from "@h12/content";
import { WeatherPresetSchema } from "../environment/EnvironmentSimulation";

export const SAVE_SCHEMA_VERSION = 2;

/** Maximum allowed size for serialized save JSON payloads (512 KiB). */
export const MAX_SAVE_BYTES = 512 * 1024;

/**
 * Explicit occupancy restore policy for Schema v2 saves.
 *
 * When a player saves while seated inside a vehicle, the save preserves the
 * vehicle identity (`inVehicleId`), seat assignment (`seatId`), and vehicle
 * transform (`savedVehiclePosition`, `savedVehicleYawRad`). On restore, the
 * runtime places the player safely on foot near the saved vehicle rather than
 * forcing an immediate physics-coupled seat re-entry, preventing seat traps,
 * terrain clipping, and occupancy desynchronization.
 */
export const OCCUPANCY_RESTORE_POLICY = "safe_on_foot_near_vehicle_v2" as const;
export type OccupancyRestorePolicy = typeof OCCUPANCY_RESTORE_POLICY;

export const SaveSeatIdSchema = z.enum(["driver", "passenger_front", "pillion"]);
export type SaveSeatId = z.infer<typeof SaveSeatIdSchema>;

const FiniteVec3Schema = z.tuple([
  z.number().finite(),
  z.number().finite(),
  z.number().finite(),
]);

export const SavePayloadSchema = z.object({
  schemaVersion: z.number().int().finite().min(1),
  worldVersion: z.string(),
  savedAtIso: z.string(),
  player: z.object({
    position: FiniteVec3Schema,
    yawRad: z.number().finite(),
    inVehicleId: z.string().nullable(),
    seatId: SaveSeatIdSchema.nullable().optional(),
    occupancyRestorePolicy: z.literal(OCCUPANCY_RESTORE_POLICY).optional(),
    savedVehiclePosition: FiniteVec3Schema.nullable().optional(),
    savedVehicleYawRad: z.number().finite().nullable().optional(),
  }),
  progression: z.object({
    credits: z.number().int().finite().nonnegative(),
    activeOutfitId: z.string(),
    unlockedOutfits: z.array(z.string()),
    inventory: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        category: z.enum(["gear", "pass", "photo", "collectible"]),
        quantity: z.number().int().finite().positive(),
      })
    ),
    photosTaken: z.number().int().finite().nonnegative(),
    discoveredLandmarks: z.array(z.string()),
  }),
  missions: z.object({
    activeMissionId: z.string().nullable(),
    activeObjectiveIndex: z.number().int().finite().nonnegative(),
    completedMissionIds: z.array(z.string()),
    objectiveTimerRemaining: z.number().finite().nullable(),
    rewardedMissionIds: z.array(z.string()).optional(),
    relationships: z.record(z.string(), z.number().finite()).optional(),
    worldFlags: z.array(z.string()).optional(),
    savedPhotoObjectiveIds: z.array(z.string()).optional(),
    lastCheckpointIndex: z.number().int().finite().nonnegative().optional(),
    declinedMissionIds: z.array(z.string()).optional(),
    activeTimedOption: z.boolean().optional(),
    suspendedMissionId: z.string().nullable().optional(),
    suspendedObjectiveIndex: z.number().int().finite().nonnegative().optional(),
    suspendedTimerRemaining: z.number().finite().nullable().optional(),
    suspendedCheckpointIndex: z.number().int().finite().nonnegative().optional(),
    suspendedTimedOption: z.boolean().optional(),
    failedMissionId: z.string().nullable().optional(),
    failedCheckpointIndex: z.number().int().finite().nonnegative().optional(),
    failedTimedOption: z.boolean().optional(),
  }),
  environment: z.object({
    timeOfDayHours: z.number().finite().min(0).max(24),
    weather: WeatherPresetSchema,
  }),
  settings: z.object({
    graphics: GraphicsSettingsSchema,
    audio: AudioSettingsSchema,
    accessibility: AccessibilitySettingsSchema,
    keyBindings: z.record(z.string(), z.string()),
  }),
  activities: z
    .object({
      completedIds: z.array(z.string()),
      grantedRewardIds: z.array(z.string()),
    })
    .optional(),
  shuttle: z
    .object({
      lastStopId: z.string().nullable(),
    })
    .optional(),
});

export type SavePayload = z.infer<typeof SavePayloadSchema>;

export const SaveEnvelopeSchema = z.object({
  payload: SavePayloadSchema,
  checksum: z.string().min(8),
});

export type SaveEnvelope = z.infer<typeof SaveEnvelopeSchema>;

export type SaveMigrationResult =
  | {
      ok: true;
      payload: SavePayload;
      migratedFromVersion: number;
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
    };

const RawEnvelopeSchema = z.object({
  payload: z.record(z.string(), z.unknown()),
  checksum: z.string().min(8),
});

const utf8Encoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

function getUtf8ByteLength(text: string): number {
  if (utf8Encoder) {
    return utf8Encoder.encode(text).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function exceedsMaxSaveBytes(serialized: string): boolean {
  return serialized.length > MAX_SAVE_BYTES || getUtf8ByteLength(serialized) > MAX_SAVE_BYTES;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampFiniteIfNeeded(
  value: unknown,
  min: number,
  max: number,
  fieldPath: string,
  warnings: string[]
): unknown {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return value;
  }
  if (value < min || value > max) {
    const clamped = Math.min(max, Math.max(min, value));
    warnings.push(`Clamped legacy ${fieldPath} from ${value} to ${clamped}.`);
    return clamped;
  }
  return value;
}

function areRemappableBindingsEqual(
  raw: Record<string, unknown>,
  sanitized: RemappableKeyBindings
): boolean {
  for (const action of REMAPPABLE_ACTIONS) {
    if (raw[action] !== sanitized[action]) {
      return false;
    }
  }
  return true;
}

const REMAPPABLE_ONLY_ACTION_KEYS = [
  "moveForward",
  "moveBackward",
  "moveLeft",
  "moveRight",
  "vehicleToggle",
  "cameraToggle",
  "mapToggle",
  "photoToggle",
  "shuttleToggle",
] as const;

function hasAnyRemappableOnlyKey(raw: Record<string, unknown>): boolean {
  for (const action of REMAPPABLE_ONLY_ACTION_KEYS) {
    if (action in raw) return true;
  }
  return false;
}

function normalizeLegacyKeyBindingsField(
  rawKeyBindings: unknown,
  resolvedRemappable: RemappableKeyBindings,
  warnings: string[]
): { value: unknown; changed: boolean } {
  if (rawKeyBindings === undefined) {
    warnings.push("Backfilled missing settings.keyBindings with defaults.");
    return {
      value: { ...toLegacyKeyBindings(resolvedRemappable) },
      changed: true,
    };
  }
  if (!isRecord(rawKeyBindings)) {
    return { value: rawKeyBindings, changed: false };
  }

  for (const val of Object.values(rawKeyBindings)) {
    if (typeof val !== "string") {
      return { value: rawKeyBindings, changed: false };
    }
  }

  if (hasAnyRemappableOnlyKey(rawKeyBindings)) {
    return { value: rawKeyBindings, changed: false };
  }

  let missingAnyCanonical = false;
  const legacyDefaults = toLegacyKeyBindings(resolvedRemappable);
  const merged: Record<string, string> = {};
  for (const [key, val] of Object.entries(rawKeyBindings)) {
    merged[key] = val as string;
  }
  for (const [key, fallbackCode] of Object.entries(legacyDefaults)) {
    if (!(key in merged) || merged[key]?.trim().length === 0) {
      merged[key] = fallbackCode;
      missingAnyCanonical = true;
    }
  }
  if (missingAnyCanonical) {
    warnings.push("Backfilled missing legacy keys in settings.keyBindings with defaults.");
    return { value: merged, changed: true };
  }
  return { value: rawKeyBindings, changed: false };
}

function normalizeAudioForMigration(
  rawAudio: unknown,
  clampLegacyRanges: boolean,
  warnings: string[]
): { value: unknown; changed: boolean } {
  if (!isRecord(rawAudio)) {
    return { value: rawAudio, changed: false };
  }

  const next: Record<string, unknown> = { ...rawAudio };
  let changed = false;

  if (clampLegacyRanges) {
    for (const field of [
      "masterVolume",
      "ambienceVolume",
      "sfxVolume",
      "musicVolume",
    ] as const) {
      const clamped = clampFiniteIfNeeded(
        rawAudio[field],
        0,
        1,
        `settings.audio.${field}`,
        warnings
      );
      if (clamped !== rawAudio[field]) {
        next[field] = clamped;
        changed = true;
      }
    }
    if (rawAudio.speechVolume !== undefined) {
      const clampedSpeech = clampFiniteIfNeeded(
        rawAudio.speechVolume,
        0,
        1,
        "settings.audio.speechVolume",
        warnings
      );
      if (clampedSpeech !== rawAudio.speechVolume) {
        next.speechVolume = clampedSpeech;
        changed = true;
      }
    }
  }

  if (rawAudio.speechVolume === undefined) {
    next.speechVolume = DEFAULT_AUDIO_SETTINGS.speechVolume;
    changed = true;
    warnings.push(
      `Backfilled missing settings.audio.speechVolume to default (${DEFAULT_AUDIO_SETTINGS.speechVolume}).`
    );
  }

  return { value: changed ? next : rawAudio, changed };
}

function normalizeAccessibilityForMigration(
  rawAccessibility: unknown,
  rawSettingsKeyBindings: unknown,
  clampLegacyRanges: boolean,
  warnings: string[]
): { value: unknown; changed: boolean; resolvedRemappable: RemappableKeyBindings } {
  const fallbackRemappable = sanitizeKeyBindings(
    isRecord(rawSettingsKeyBindings) ? rawSettingsKeyBindings : undefined
  );

  if (!isRecord(rawAccessibility)) {
    return {
      value: rawAccessibility,
      changed: false,
      resolvedRemappable: fallbackRemappable,
    };
  }

  const next: Record<string, unknown> = { ...rawAccessibility };
  let changed = false;

  if (clampLegacyRanges) {
    const clampedUiScale = clampFiniteIfNeeded(
      rawAccessibility.uiScale,
      0.85,
      1.35,
      "settings.accessibility.uiScale",
      warnings
    );
    if (clampedUiScale !== rawAccessibility.uiScale) {
      next.uiScale = clampedUiScale;
      changed = true;
    }

    const clampedSens = clampFiniteIfNeeded(
      rawAccessibility.mouseSensitivity,
      0.3,
      2.5,
      "settings.accessibility.mouseSensitivity",
      warnings
    );
    if (clampedSens !== rawAccessibility.mouseSensitivity) {
      next.mouseSensitivity = clampedSens;
      changed = true;
    }

    if (rawAccessibility.subtitleScale !== undefined) {
      const clampedSubScale = clampFiniteIfNeeded(
        rawAccessibility.subtitleScale,
        0.85,
        1.6,
        "settings.accessibility.subtitleScale",
        warnings
      );
      if (clampedSubScale !== rawAccessibility.subtitleScale) {
        next.subtitleScale = clampedSubScale;
        changed = true;
      }
    }
  }

  if (rawAccessibility.reducedMotion === undefined) {
    next.reducedMotion = DEFAULT_ACCESSIBILITY_SETTINGS.reducedMotion;
    changed = true;
    warnings.push(
      `Backfilled missing settings.accessibility.reducedMotion to default (${String(DEFAULT_ACCESSIBILITY_SETTINGS.reducedMotion)}).`
    );
  }

  if (rawAccessibility.subtitleScale === undefined) {
    next.subtitleScale = DEFAULT_ACCESSIBILITY_SETTINGS.subtitleScale;
    changed = true;
    warnings.push(
      `Backfilled missing settings.accessibility.subtitleScale to default (${DEFAULT_ACCESSIBILITY_SETTINGS.subtitleScale}).`
    );
  }

  let resolvedRemappable = fallbackRemappable;
  if (rawAccessibility.keyBindings === undefined) {
    next.keyBindings = fallbackRemappable;
    changed = true;
    warnings.push("Backfilled missing settings.accessibility.keyBindings with defaults.");
  } else if (isRecord(rawAccessibility.keyBindings)) {
    const sanitized = sanitizeKeyBindings(rawAccessibility.keyBindings);
    resolvedRemappable = sanitized;
    if (!areRemappableBindingsEqual(rawAccessibility.keyBindings, sanitized)) {
      next.keyBindings = sanitized;
      changed = true;
      warnings.push(
        "Sanitized partial or conflicting settings.accessibility.keyBindings to safe defaults."
      );
    }
  }

  return {
    value: changed ? next : rawAccessibility,
    changed,
    resolvedRemappable,
  };
}

function formatZodError(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "Save file schema validation failed.";
  const path = first.path.length > 0 ? `${first.path.map(String).join(".")}: ` : "";
  return `Save file schema validation failed (${path}${first.message}).`;
}

/** Deterministic FNV-1a 64-bit hex checksum for pure sync verification across Node and browser. */
export function computeSaveChecksum(payload: SavePayload | Record<string, unknown>): string {
  const canonical = JSON.stringify(payload);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function createSaveEnvelope(payload: SavePayload): SaveEnvelope {
  const validated = SavePayloadSchema.parse(payload);
  const normalized: SavePayload =
    validated.schemaVersion === SAVE_SCHEMA_VERSION
      ? {
          ...validated,
          player: {
            ...validated.player,
            seatId:
              validated.player.seatId !== undefined
                ? validated.player.seatId
                : validated.player.inVehicleId
                  ? "driver"
                  : null,
            occupancyRestorePolicy:
              validated.player.occupancyRestorePolicy ?? OCCUPANCY_RESTORE_POLICY,
          },
        }
      : validated;

  return {
    payload: normalized,
    checksum: computeSaveChecksum(normalized),
  };
}

/**
 * Validates and migrates a raw save payload to the latest `SAVE_SCHEMA_VERSION`.
 *
 * - Migrates `schemaVersion === 1` saves cleanly to v2 without dropping progress or settings.
 * - Normalizes v2 occupancy metadata (`seatId`, `occupancyRestorePolicy`).
 * - Rejects unsupported future versions (`schemaVersion > SAVE_SCHEMA_VERSION`) explicitly.
 */
export function migrateSavePayload(raw: unknown): SaveMigrationResult {
  if (!isRecord(raw)) {
    return { ok: false, error: "Save payload must be a JSON object." };
  }

  const rawVersion = raw.schemaVersion;
  if (
    typeof rawVersion !== "number" ||
    !Number.isFinite(rawVersion) ||
    !Number.isInteger(rawVersion) ||
    rawVersion < 1
  ) {
    return { ok: false, error: "Save payload has an invalid schemaVersion." };
  }

  if (rawVersion > SAVE_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported future save schema version ${rawVersion} (maximum supported: ${SAVE_SCHEMA_VERSION}).`,
    };
  }

  const warnings: string[] = [];

  if (rawVersion === 1) {
    const rawPlayer = isRecord(raw.player) ? raw.player : undefined;
    const rawEnv = isRecord(raw.environment) ? raw.environment : undefined;
    const rawSettings = isRecord(raw.settings) ? raw.settings : undefined;
    const rawGraphics =
      rawSettings && "graphics" in rawSettings ? rawSettings.graphics : undefined;

    const sanitizedV1Graphics = rawSettings ? sanitizeGraphicsSettings(rawGraphics) : null;
    if (sanitizedV1Graphics && sanitizedV1Graphics.warnings.length > 0) {
      warnings.push(...sanitizedV1Graphics.warnings);
    }

    const normalizedV1Audio = rawSettings
      ? normalizeAudioForMigration(rawSettings.audio, true, warnings)
      : null;
    const normalizedV1Accessibility = rawSettings
      ? normalizeAccessibilityForMigration(
          rawSettings.accessibility,
          rawSettings.keyBindings,
          true,
          warnings
        )
      : null;
    const normalizedV1KeyBindings =
      rawSettings && normalizedV1Accessibility
        ? normalizeLegacyKeyBindingsField(
            rawSettings.keyBindings,
            normalizedV1Accessibility.resolvedRemappable,
            warnings
          )
        : null;

    const inVehicleId =
      rawPlayer && typeof rawPlayer.inVehicleId === "string" && rawPlayer.inVehicleId.length > 0
        ? rawPlayer.inVehicleId
        : null;

    const migratedSeatId =
      rawPlayer && rawPlayer.seatId !== undefined
        ? inVehicleId
          ? rawPlayer.seatId ?? "driver"
          : null
        : inVehicleId
          ? "driver"
          : null;

    const migratedVehiclePos =
      rawPlayer && rawPlayer.savedVehiclePosition !== undefined
        ? rawPlayer.savedVehiclePosition
        : inVehicleId && rawPlayer && Array.isArray(rawPlayer.position)
          ? [...rawPlayer.position]
          : null;

    const migratedVehicleYaw =
      rawPlayer && rawPlayer.savedVehicleYawRad !== undefined
        ? rawPlayer.savedVehicleYawRad
        : inVehicleId && rawPlayer && typeof rawPlayer.yawRad === "number"
          ? rawPlayer.yawRad
          : null;

    const candidate: Record<string, unknown> = {
      ...raw,
      schemaVersion: SAVE_SCHEMA_VERSION,
      player: rawPlayer
        ? {
            ...rawPlayer,
            inVehicleId,
            seatId: migratedSeatId,
            occupancyRestorePolicy: OCCUPANCY_RESTORE_POLICY,
            savedVehiclePosition: migratedVehiclePos,
            savedVehicleYawRad: migratedVehicleYaw,
          }
        : raw.player,
      environment: rawEnv
        ? {
            ...rawEnv,
            timeOfDayHours: clampFiniteIfNeeded(
              rawEnv.timeOfDayHours,
              0,
              24,
              "environment.timeOfDayHours",
              warnings
            ),
          }
        : raw.environment,
      settings: rawSettings
        ? {
            ...rawSettings,
            graphics: sanitizedV1Graphics ? sanitizedV1Graphics.settings : rawSettings.graphics,
            audio: normalizedV1Audio ? normalizedV1Audio.value : rawSettings.audio,
            accessibility: normalizedV1Accessibility
              ? normalizedV1Accessibility.value
              : rawSettings.accessibility,
            keyBindings: normalizedV1KeyBindings
              ? normalizedV1KeyBindings.value
              : rawSettings.keyBindings,
          }
        : raw.settings,
    };

    const validated = SavePayloadSchema.safeParse(candidate);
    if (!validated.success) {
      return { ok: false, error: formatZodError(validated.error) };
    }

    warnings.push(
      `Migrated save payload from schema v1 to v2 (occupancy restore policy: ${OCCUPANCY_RESTORE_POLICY}).`
    );
    return {
      ok: true,
      payload: validated.data,
      migratedFromVersion: 1,
      warnings,
    };
  }

  // Current version (schemaVersion === SAVE_SCHEMA_VERSION)
  // Sanitize graphics settings and backfill backwards-compatible settings fields even on v2
  // payloads so legacy/corrupt saves never erase focal NPCs, lose progress, or brick a save.
  let v2Candidate: Record<string, unknown> = raw;
  if (isRecord(raw.settings)) {
    const sanitizedV2Graphics = sanitizeGraphicsSettings(raw.settings.graphics);
    if (sanitizedV2Graphics.migrated) {
      warnings.push(...sanitizedV2Graphics.warnings);
    }

    const normalizedV2Audio = normalizeAudioForMigration(raw.settings.audio, false, warnings);
    const normalizedV2Accessibility = normalizeAccessibilityForMigration(
      raw.settings.accessibility,
      raw.settings.keyBindings,
      false,
      warnings
    );
    const normalizedV2KeyBindings = normalizeLegacyKeyBindingsField(
      raw.settings.keyBindings,
      normalizedV2Accessibility.resolvedRemappable,
      warnings
    );

    if (
      sanitizedV2Graphics.migrated ||
      normalizedV2Audio.changed ||
      normalizedV2Accessibility.changed ||
      normalizedV2KeyBindings.changed
    ) {
      v2Candidate = {
        ...raw,
        settings: {
          ...raw.settings,
          graphics: sanitizedV2Graphics.migrated
            ? sanitizedV2Graphics.settings
            : raw.settings.graphics,
          audio: normalizedV2Audio.value,
          accessibility: normalizedV2Accessibility.value,
          keyBindings: normalizedV2KeyBindings.value,
        },
      };
    }
  }

  const validated = SavePayloadSchema.safeParse(v2Candidate);
  if (!validated.success) {
    return { ok: false, error: formatZodError(validated.error) };
  }

  const data = validated.data;
  const hasVehicle =
    typeof data.player.inVehicleId === "string" && data.player.inVehicleId.length > 0;

  let normalizedSeatId: SaveSeatId | null;
  if (hasVehicle) {
    if (data.player.seatId === undefined || data.player.seatId === null) {
      normalizedSeatId = "driver";
      warnings.push('Normalized missing seatId to "driver" for seated vehicle save.');
    } else {
      normalizedSeatId = data.player.seatId;
    }
  } else {
    if (data.player.seatId !== undefined && data.player.seatId !== null) {
      warnings.push("Cleared seatId because player.inVehicleId is null.");
    }
    normalizedSeatId = null;
  }

  const normalizedPayload: SavePayload = {
    ...data,
    player: {
      ...data.player,
      inVehicleId: hasVehicle ? data.player.inVehicleId : null,
      seatId: normalizedSeatId,
      occupancyRestorePolicy: data.player.occupancyRestorePolicy ?? OCCUPANCY_RESTORE_POLICY,
    },
  };

  return {
    ok: true,
    payload: normalizedPayload,
    migratedFromVersion: rawVersion,
    warnings,
  };
}

export function parseAndVerifySave(rawJson: string): SaveMigrationResult {
  if (typeof rawJson !== "string") {
    return { ok: false, error: "Invalid JSON save format." };
  }

  if (exceedsMaxSaveBytes(rawJson)) {
    return { ok: false, error: "Save file exceeds maximum allowed size (512 KiB)." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: "Invalid JSON save format." };
  }

  const rawEnvRes = RawEnvelopeSchema.safeParse(parsed);
  if (!rawEnvRes.success) {
    return { ok: false, error: "Save file schema validation failed." };
  }

  // Verify checksum against the original raw parsed payload BEFORE migration so
  // legacy v1 saves with valid v1 checksums pass integrity verification cleanly.
  const expected = computeSaveChecksum(rawEnvRes.data.payload);
  if (expected !== rawEnvRes.data.checksum) {
    return { ok: false, error: "Save checksum mismatch: file may be corrupted or modified." };
  }

  return migrateSavePayload(rawEnvRes.data.payload);
}

export function createDefaultSettings(): SavePayload["settings"] {
  return {
    graphics: { ...GRAPHICS_PRESETS.high },
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    accessibility: {
      ...DEFAULT_ACCESSIBILITY_SETTINGS,
      keyBindings: { ...DEFAULT_REMAPPABLE_KEY_BINDINGS },
    },
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

export const BACKUP_SLOT_SUFFIX = "__backup";

export function getBackupSlotKey(slotId: string): string {
  return `${slotId}${BACKUP_SLOT_SUFFIX}`;
}

export const PRE_MIGRATION_BACKUP_SUFFIX = "__pre_migration_backup";

export function getPreMigrationBackupKey(slotId: string): string {
  return `${slotId}${PRE_MIGRATION_BACKUP_SUFFIX}`;
}

export interface SlotTransactionStore {
  get(key: string): Promise<string | undefined> | string | undefined;
  set(key: string, value: string): Promise<void> | void;
  delete?(key: string): Promise<void> | void;
}

export interface SlotKeyValueStore extends SlotTransactionStore {
  runTransaction?<T>(
    mode: "readonly" | "readwrite",
    fn: (tx: SlotTransactionStore) => Promise<T> | T
  ): Promise<T>;
}

export interface AtomicLoadDetails {
  payload: SavePayload | null;
  recoveredFromBackup: boolean;
  migratedFromVersion: number | null;
  warnings: string[];
}

interface ResolvedSlotLoad {
  details: AtomicLoadDetails;
  sourceRaw: string | undefined;
  requiresPreMigrationBackup: boolean;
}

function shouldPreservePreMigrationBackup(verified: {
  migratedFromVersion: number;
  warnings: string[];
}): boolean {
  return verified.migratedFromVersion < SAVE_SCHEMA_VERSION || verified.warnings.length > 0;
}

function resolveSlotLoadWithSource(
  slotId: string,
  primaryRaw: string | undefined,
  backupRaw: string | undefined
): ResolvedSlotLoad {
  const backupKey = getBackupSlotKey(slotId);

  if (primaryRaw === undefined) {
    if (backupRaw !== undefined) {
      const backupVerified = parseAndVerifySave(backupRaw);
      if (backupVerified.ok) {
        return {
          details: {
            payload: backupVerified.payload,
            recoveredFromBackup: true,
            migratedFromVersion: backupVerified.migratedFromVersion,
            warnings: [
              ...backupVerified.warnings,
              `Primary save slot "${slotId}" was missing; recovered from backup "${backupKey}".`,
            ],
          },
          sourceRaw: backupRaw,
          requiresPreMigrationBackup: shouldPreservePreMigrationBackup(backupVerified),
        };
      }
    }
    return {
      details: {
        payload: null,
        recoveredFromBackup: false,
        migratedFromVersion: null,
        warnings: [],
      },
      sourceRaw: undefined,
      requiresPreMigrationBackup: false,
    };
  }

  const primaryVerified = parseAndVerifySave(primaryRaw);
  if (primaryVerified.ok) {
    return {
      details: {
        payload: primaryVerified.payload,
        recoveredFromBackup: false,
        migratedFromVersion: primaryVerified.migratedFromVersion,
        warnings: primaryVerified.warnings,
      },
      sourceRaw: primaryRaw,
      requiresPreMigrationBackup: shouldPreservePreMigrationBackup(primaryVerified),
    };
  }

  if (backupRaw !== undefined) {
    const backupVerified = parseAndVerifySave(backupRaw);
    if (backupVerified.ok) {
      return {
        details: {
          payload: backupVerified.payload,
          recoveredFromBackup: true,
          migratedFromVersion: backupVerified.migratedFromVersion,
          warnings: [
            ...backupVerified.warnings,
            `Primary save slot "${slotId}" failed verification (${primaryVerified.error}); recovered from backup "${backupKey}".`,
          ],
        },
        sourceRaw: backupRaw,
        requiresPreMigrationBackup: shouldPreservePreMigrationBackup(backupVerified),
      };
    }
    throw new Error(
      `${primaryVerified.error} Backup recovery also failed: ${backupVerified.error}`
    );
  }

  throw new Error(primaryVerified.error);
}

/**
 * Pure, testable atomic slot storage wrapper with backup-on-write, pre-migration
 * raw envelope preservation (`${slotId}__pre_migration_backup`), and automatic
 * recovery from `${slotId}__backup` on corrupted or interrupted primary writes.
 */
export class AtomicSlotStorage {
  private readonly store: SlotKeyValueStore;

  constructor(store: SlotKeyValueStore) {
    this.store = store;
  }

  private async readAndResolve(slotId: string): Promise<ResolvedSlotLoad> {
    const backupKey = getBackupSlotKey(slotId);
    const readBoth = async (
      tx: SlotTransactionStore
    ): Promise<{ primaryRaw: string | undefined; backupRaw: string | undefined }> => {
      const primaryRaw = await tx.get(slotId);
      const backupRaw = await tx.get(backupKey);
      return { primaryRaw, backupRaw };
    };

    const { primaryRaw, backupRaw } = this.store.runTransaction
      ? await this.store.runTransaction("readonly", readBoth)
      : await readBoth(this.store);

    return resolveSlotLoadWithSource(slotId, primaryRaw, backupRaw);
  }

  private async preservePreMigrationBackupIfAbsent(
    slotId: string,
    rawEnvelope: string
  ): Promise<void> {
    const preMigrationKey = getPreMigrationBackupKey(slotId);
    const writePreMigration = async (tx: SlotTransactionStore): Promise<void> => {
      const existing = await tx.get(preMigrationKey);
      if (existing === undefined) {
        await tx.set(preMigrationKey, rawEnvelope);
      }
    };

    if (this.store.runTransaction) {
      await this.store.runTransaction("readwrite", writePreMigration);
    } else {
      await writePreMigration(this.store);
    }
  }

  public async save(slotId: string, payload: SavePayload): Promise<SaveEnvelope> {
    const envelope = createSaveEnvelope(payload);
    const serialized = JSON.stringify(envelope);
    if (exceedsMaxSaveBytes(serialized)) {
      throw new Error("Save file exceeds maximum allowed size (512 KiB).");
    }

    const backupKey = getBackupSlotKey(slotId);
    const preMigrationKey = getPreMigrationBackupKey(slotId);
    const performWrite = async (tx: SlotTransactionStore): Promise<void> => {
      const existingRaw = await tx.get(slotId);
      if (typeof existingRaw === "string") {
        const existingVerified = parseAndVerifySave(existingRaw);
        if (existingVerified.ok) {
          if (shouldPreservePreMigrationBackup(existingVerified)) {
            const existingPreMigration = await tx.get(preMigrationKey);
            if (existingPreMigration === undefined) {
              await tx.set(preMigrationKey, existingRaw);
            }
          }
          await tx.set(backupKey, existingRaw);
        }
      }
      await tx.set(slotId, serialized);
    };

    if (this.store.runTransaction) {
      await this.store.runTransaction("readwrite", performWrite);
    } else {
      await performWrite(this.store);
    }

    return envelope;
  }

  public async loadWithDetails(slotId: string): Promise<AtomicLoadDetails> {
    const resolved = await this.readAndResolve(slotId);
    if (resolved.requiresPreMigrationBackup && resolved.sourceRaw !== undefined) {
      await this.preservePreMigrationBackupIfAbsent(slotId, resolved.sourceRaw);
    }
    return resolved.details;
  }

  public async load(slotId: string): Promise<SavePayload | null> {
    const details = await this.loadWithDetails(slotId);
    return details.payload;
  }

  public async recoverFromBackup(slotId: string): Promise<SavePayload | null> {
    const backupKey = getBackupSlotKey(slotId);
    const readBackup = async (tx: SlotTransactionStore): Promise<string | undefined> => {
      return await tx.get(backupKey);
    };

    const backupRaw = this.store.runTransaction
      ? await this.store.runTransaction("readonly", readBackup)
      : await readBackup(this.store);

    if (backupRaw === undefined) {
      return null;
    }

    const verified = parseAndVerifySave(backupRaw);
    return verified.ok ? verified.payload : null;
  }

  public async has(slotId: string): Promise<boolean> {
    try {
      const resolved = await this.readAndResolve(slotId);
      return resolved.details.payload !== null;
    } catch {
      return false;
    }
  }
}

const DB_NAME = "project-h12-saves";
const DB_VERSION = 1;
const STORE_NAME = "slots";

function openSaveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable in this environment."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB."));
  });
}

export async function saveToSlot(slotId: string, payload: SavePayload): Promise<SaveEnvelope> {
  const envelope = createSaveEnvelope(payload);
  const serialized = JSON.stringify(envelope);
  if (exceedsMaxSaveBytes(serialized)) {
    throw new Error("Save file exceeds maximum allowed size (512 KiB).");
  }

  const backupKey = getBackupSlotKey(slotId);
  const preMigrationKey = getPreMigrationBackupKey(slotId);
  const db = await openSaveDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(slotId);
      const getPreMigReq = store.get(preMigrationKey);
      let existingRaw: string | undefined;
      let existingPreMigration: string | undefined;
      let readsCompleted = 0;

      const finishWrite = () => {
        readsCompleted += 1;
        if (readsCompleted < 2) return;
        try {
          if (existingRaw !== undefined) {
            const existingVerified = parseAndVerifySave(existingRaw);
            if (existingVerified.ok) {
              if (
                shouldPreservePreMigrationBackup(existingVerified) &&
                existingPreMigration === undefined
              ) {
                store.put(existingRaw, preMigrationKey);
              }
              store.put(existingRaw, backupKey);
            }
          }
          store.put(serialized, slotId);
        } catch (err) {
          tx.abort();
          reject(err instanceof Error ? err : new Error("IndexedDB write failed."));
        }
      };

      getReq.onsuccess = () => {
        existingRaw = typeof getReq.result === "string" ? getReq.result : undefined;
        finishWrite();
      };
      getPreMigReq.onsuccess = () => {
        existingPreMigration =
          typeof getPreMigReq.result === "string" ? getPreMigReq.result : undefined;
        finishWrite();
      };
      getReq.onerror = () => reject(getReq.error ?? new Error("IndexedDB read failed."));
      getPreMigReq.onerror = () =>
        reject(getPreMigReq.error ?? new Error("IndexedDB pre-migration backup read failed."));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
    });
  } finally {
    db.close();
  }
  return envelope;
}

export async function recoverSlotFromBackup(slotId: string): Promise<SavePayload | null> {
  const backupKey = getBackupSlotKey(slotId);
  const db = await openSaveDb();
  let backupRaw: string | undefined;
  try {
    backupRaw = await new Promise<string | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(backupKey);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : undefined);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB backup read failed."));
    });
  } finally {
    db.close();
  }

  if (backupRaw === undefined) {
    return null;
  }

  const verified = parseAndVerifySave(backupRaw);
  return verified.ok ? verified.payload : null;
}

export async function loadFromSlot(slotId: string): Promise<SavePayload | null> {
  const backupKey = getBackupSlotKey(slotId);
  const db = await openSaveDb();
  let primaryRaw: string | undefined;
  let backupRaw: string | undefined;
  try {
    const pair = await new Promise<{
      primaryRaw: string | undefined;
      backupRaw: string | undefined;
    }>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const primaryReq = store.get(slotId);
      const backupReq = store.get(backupKey);
      let loadedPrimary: string | undefined;
      let loadedBackup: string | undefined;
      let primaryCorruptType = false;
      let backupCorruptType = false;

      primaryReq.onsuccess = () => {
        if (typeof primaryReq.result === "string") {
          loadedPrimary = primaryReq.result;
        } else if (primaryReq.result !== undefined) {
          primaryCorruptType = true;
        }
      };
      backupReq.onsuccess = () => {
        if (typeof backupReq.result === "string") {
          loadedBackup = backupReq.result;
        } else if (backupReq.result !== undefined) {
          backupCorruptType = true;
        }
      };
      primaryReq.onerror = () => reject(primaryReq.error ?? new Error("IndexedDB read failed."));
      backupReq.onerror = () =>
        reject(backupReq.error ?? new Error("IndexedDB backup read failed."));
      tx.oncomplete = () =>
        resolve({
          primaryRaw: primaryCorruptType ? "__H12_CORRUPT_NON_STRING_RECORD__" : loadedPrimary,
          backupRaw: backupCorruptType ? "__H12_CORRUPT_NON_STRING_RECORD__" : loadedBackup,
        });
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB read failed."));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB read aborted."));
    });
    primaryRaw = pair.primaryRaw;
    backupRaw = pair.backupRaw;
  } finally {
    db.close();
  }

  const resolved = resolveSlotLoadWithSource(slotId, primaryRaw, backupRaw);
  if (resolved.requiresPreMigrationBackup && resolved.sourceRaw !== undefined) {
    const preMigrationKey = getPreMigrationBackupKey(slotId);
    const rawToPreserve = resolved.sourceRaw;
    const writeDb = await openSaveDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = writeDb.transaction(STORE_NAME, "readwrite");
        const store = tx.objectStore(STORE_NAME);
        const existingReq = store.get(preMigrationKey);
        existingReq.onsuccess = () => {
          if (typeof existingReq.result !== "string") {
            store.put(rawToPreserve, preMigrationKey);
          }
        };
        existingReq.onerror = () =>
          reject(existingReq.error ?? new Error("IndexedDB pre-migration backup read failed."));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB pre-migration backup write failed."));
        tx.onabort = () =>
          reject(tx.error ?? new Error("IndexedDB pre-migration backup transaction aborted."));
      });
    } finally {
      writeDb.close();
    }
  }
  return resolved.details.payload;
}

export async function hasSaveSlot(slotId: string): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  try {
    const db = await openSaveDb();
    try {
      const hasRaw = await new Promise<boolean>((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const primaryReq = store.get(slotId);
        const backupReq = store.get(getBackupSlotKey(slotId));
        let primaryPresent = false;
        let backupPresent = false;
        primaryReq.onsuccess = () => {
          primaryPresent = primaryReq.result !== undefined;
        };
        backupReq.onsuccess = () => {
          backupPresent = backupReq.result !== undefined;
        };
        tx.oncomplete = () => resolve(primaryPresent || backupPresent);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      });
      return hasRaw;
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}
