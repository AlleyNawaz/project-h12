import { z } from "zod";
import {
  DEFAULT_ACCESSIBILITY_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_KEY_BINDINGS,
  GRAPHICS_PRESETS,
  GraphicsSettingsSchema,
} from "@h12/content";
import { WeatherPresetSchema } from "../environment/EnvironmentSimulation";

export const SAVE_SCHEMA_VERSION = 1;

export const SavePayloadSchema = z.object({
  schemaVersion: z.number().int().min(1),
  worldVersion: z.string(),
  savedAtIso: z.string(),
  player: z.object({
    position: z.tuple([z.number(), z.number(), z.number()]),
    yawRad: z.number(),
    inVehicleId: z.string().nullable(),
  }),
  progression: z.object({
    credits: z.number().int().nonnegative(),
    activeOutfitId: z.string(),
    unlockedOutfits: z.array(z.string()),
    inventory: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        category: z.enum(["gear", "pass", "photo", "collectible"]),
        quantity: z.number().int().positive(),
      })
    ),
    photosTaken: z.number().int().nonnegative(),
    discoveredLandmarks: z.array(z.string()),
  }),
  missions: z.object({
    activeMissionId: z.string().nullable(),
    activeObjectiveIndex: z.number().int().nonnegative(),
    completedMissionIds: z.array(z.string()),
    objectiveTimerRemaining: z.number().nullable(),
  }),
  environment: z.object({
    timeOfDayHours: z.number().min(0).max(24),
    weather: WeatherPresetSchema,
  }),
  settings: z.object({
    graphics: GraphicsSettingsSchema,
    audio: z.object({
      muted: z.boolean(),
      masterVolume: z.number().min(0).max(1),
      ambienceVolume: z.number().min(0).max(1),
      sfxVolume: z.number().min(0).max(1),
      musicVolume: z.number().min(0).max(1),
    }),
    accessibility: z.object({
      subtitles: z.boolean(),
      highContrastHud: z.boolean(),
      reducedMotion: z.boolean(),
      uiScale: z.number().min(0.85).max(1.35),
      mouseSensitivity: z.number().min(0.3).max(2.5),
      invertY: z.boolean(),
    }),
    keyBindings: z.record(z.string(), z.string()),
  }),
});

export type SavePayload = z.infer<typeof SavePayloadSchema>;

export const SaveEnvelopeSchema = z.object({
  payload: SavePayloadSchema,
  checksum: z.string().min(8),
});

export type SaveEnvelope = z.infer<typeof SaveEnvelopeSchema>;

/** Deterministic FNV-1a 64-bit hex checksum for pure sync verification across Node and browser. */
export function computeSaveChecksum(payload: SavePayload): string {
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
  return {
    payload: validated,
    checksum: computeSaveChecksum(validated),
  };
}

export function parseAndVerifySave(rawJson: string): {
  ok: true;
  payload: SavePayload;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: "Invalid JSON save format." };
  }

  const envRes = SaveEnvelopeSchema.safeParse(parsed);
  if (!envRes.success) {
    return { ok: false, error: "Save file schema validation failed." };
  }

  const expected = computeSaveChecksum(envRes.data.payload);
  if (expected !== envRes.data.checksum) {
    return { ok: false, error: "Save checksum mismatch: file may be corrupted or modified." };
  }

  return { ok: true, payload: envRes.data.payload };
}

export function createDefaultSettings(): SavePayload["settings"] {
  return {
    graphics: { ...GRAPHICS_PRESETS.high },
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    accessibility: { ...DEFAULT_ACCESSIBILITY_SETTINGS },
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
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
  const db = await openSaveDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(serialized, slotId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed."));
  });
  db.close();
  return envelope;
}

export async function loadFromSlot(slotId: string): Promise<SavePayload | null> {
  const db = await openSaveDb();
  const raw = await new Promise<string | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(slotId);
    req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : undefined);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB read failed."));
  });
  db.close();
  if (!raw) return null;
  const verified = parseAndVerifySave(raw);
  if (!verified.ok) {
    throw new Error(verified.error);
  }
  return verified.payload;
}

export async function hasSaveSlot(slotId: string): Promise<boolean> {
  try {
    const payload = await loadFromSlot(slotId);
    return payload !== null;
  } catch {
    return false;
  }
}
