import { describe, expect, it } from "vitest";
import {
  AccessibilitySettingsSchema,
  AudioSettingsSchema,
  DEFAULT_KEY_BINDINGS,
  DEFAULT_REMAPPABLE_KEY_BINDINGS,
  GRAPHICS_PRESETS,
  KeyBindingsSchema,
  MIN_FOCAL_PEDESTRIAN_COUNT,
  MIN_FOCAL_TRAFFIC_COUNT,
  RemappableActionSchema,
  sanitizeGraphicsSettings,
  sanitizeKeyBindings,
} from "@h12/content";
import {
  AtomicSlotStorage,
  computeSaveChecksum,
  createDefaultSettings,
  createSaveEnvelope,
  getBackupSlotKey,
  getPreMigrationBackupKey,
  hasSaveSlot,
  loadFromSlot,
  MAX_SAVE_BYTES,
  migrateSavePayload,
  OCCUPANCY_RESTORE_POLICY,
  parseAndVerifySave,
  PRE_MIGRATION_BACKUP_SUFFIX,
  SAVE_SCHEMA_VERSION,
  type SavePayload,
  type SlotKeyValueStore,
  type SlotTransactionStore,
} from "@h12/gameplay";

function makeBaseV2Payload(overrides?: {
  player?: Partial<SavePayload["player"]>;
  progression?: Partial<SavePayload["progression"]>;
  missions?: Partial<SavePayload["missions"]>;
  environment?: Partial<SavePayload["environment"]>;
  settings?: Partial<SavePayload["settings"]>;
  activities?: SavePayload["activities"];
  shuttle?: SavePayload["shuttle"];
  schemaVersion?: number;
}): SavePayload {
  const defaultSettings = createDefaultSettings();
  return {
    schemaVersion: overrides?.schemaVersion ?? SAVE_SCHEMA_VERSION,
    worldVersion: "h12-central-v1",
    savedAtIso: "2026-12-13T10:15:00.000Z",
    player: {
      position: [224, 0.5, 311],
      yawRad: 0.45,
      inVehicleId: null,
      seatId: null,
      occupancyRestorePolicy: OCCUPANCY_RESTORE_POLICY,
      savedVehiclePosition: null,
      savedVehicleYawRad: null,
      ...overrides?.player,
    },
    progression: {
      credits: 480,
      activeOutfitId: "outfit_windbreaker",
      unlockedOutfits: ["outfit_campus_default", "outfit_windbreaker", "outfit_engineer_jacket"],
      inventory: [
        { id: "item_camera", name: "Campus Rangefinder", category: "gear", quantity: 1 },
        { id: "item_pass_library", name: "Knowledge Commons Pass", category: "pass", quantity: 1 },
      ],
      photosTaken: 7,
      discoveredLandmarks: ["civic_hall_plaza", "knowledge_commons", "concordia_east"],
      ...overrides?.progression,
    },
    missions: {
      activeMissionId: "m02_circuit_blueprint",
      activeObjectiveIndex: 2,
      completedMissionIds: ["m01_orientation"],
      objectiveTimerRemaining: 94.5,
      ...overrides?.missions,
    },
    environment: {
      timeOfDayHours: 17.25,
      weather: "golden_hour",
      ...overrides?.environment,
    },
    settings: {
      graphics: { ...defaultSettings.graphics, ...overrides?.settings?.graphics },
      audio: { ...defaultSettings.audio, ...overrides?.settings?.audio },
      accessibility: {
        ...defaultSettings.accessibility,
        ...overrides?.settings?.accessibility,
        keyBindings: {
          ...defaultSettings.accessibility.keyBindings,
          ...overrides?.settings?.accessibility?.keyBindings,
        },
      },
      keyBindings: { ...defaultSettings.keyBindings, ...overrides?.settings?.keyBindings },
    },
    ...(overrides?.activities !== undefined ? { activities: overrides.activities } : {}),
    ...(overrides?.shuttle !== undefined ? { shuttle: overrides.shuttle } : {}),
  };
}

function makeLegacyV1Payload(inVehicleId: string | null = null): Record<string, unknown> {
  const settings = createDefaultSettings();
  return {
    schemaVersion: 1,
    worldVersion: "h12-central-v1",
    savedAtIso: "2026-11-01T14:30:00.000Z",
    player: {
      position: [188.25, 0.4, 265.75],
      yawRad: 1.15,
      inVehicleId,
    },
    progression: {
      credits: 640,
      activeOutfitId: "outfit_engineer_jacket",
      unlockedOutfits: ["outfit_campus_default", "outfit_windbreaker", "outfit_engineer_jacket"],
      inventory: [
        { id: "item_camera", name: "Campus Rangefinder", category: "gear", quantity: 1 },
        { id: "item_photo_01", name: "Sunset Quad Print", category: "photo", quantity: 3 },
      ],
      photosTaken: 11,
      discoveredLandmarks: ["civic_hall_plaza", "scholar_avenue", "central_library"],
    },
    missions: {
      activeMissionId: "m03_monsoon_relay",
      activeObjectiveIndex: 1,
      completedMissionIds: ["m01_orientation", "m02_circuit_blueprint"],
      objectiveTimerRemaining: 42.5,
    },
    environment: {
      timeOfDayHours: 18.5,
      weather: "monsoon_rain",
    },
    settings: {
      ...settings,
      audio: {
        muted: false,
        masterVolume: 0.6,
        ambienceVolume: 0.5,
        sfxVolume: 0.9,
        musicVolume: 0.35,
      },
      accessibility: {
        subtitles: true,
        highContrastHud: true,
        reducedMotion: true,
        uiScale: 1.15,
        mouseSensitivity: 1.4,
        invertY: true,
      },
      keyBindings: {
        ...settings.keyBindings,
        vehicle: "KeyG",
      },
    },
  };
}

function createInMemoryKvStore(backing = new Map<string, string>()): {
  backing: Map<string, string>;
  store: SlotKeyValueStore;
} {
  const store: SlotKeyValueStore = {
    get: (key) => backing.get(key),
    set: (key, value) => {
      backing.set(key, value);
    },
    delete: (key) => {
      backing.delete(key);
    },
  };
  return { backing, store };
}

describe("SaveSystem v2 occupancy policy, safety guards, migration, and atomic recovery", () => {
  it("A21: preserves seated vehicle occupancy fields and policy across export/import round-trip", () => {
    expect(SAVE_SCHEMA_VERSION).toBe(2);
    expect(MAX_SAVE_BYTES).toBe(512 * 1024);
    expect(OCCUPANCY_RESTORE_POLICY).toBe("safe_on_foot_near_vehicle_v2");

    const seatedPayload = makeBaseV2Payload({
      player: {
        position: [142.5, 0.85, 290.25],
        yawRad: -0.75,
        inVehicleId: "h12-scooter",
        seatId: "driver",
        occupancyRestorePolicy: OCCUPANCY_RESTORE_POLICY,
        savedVehiclePosition: [142.5, 0.85, 290.25],
        savedVehicleYawRad: -0.75,
      },
    });

    const envelope = createSaveEnvelope(seatedPayload);
    const exportedJson = JSON.stringify(envelope, null, 2);
    const imported = parseAndVerifySave(exportedJson);

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.migratedFromVersion).toBe(2);
    expect(imported.warnings).toEqual([]);
    expect(imported.payload.schemaVersion).toBe(2);
    expect(imported.payload.player.inVehicleId).toBe("h12-scooter");
    expect(imported.payload.player.seatId).toBe("driver");
    expect(imported.payload.player.occupancyRestorePolicy).toBe("safe_on_foot_near_vehicle_v2");
    expect(imported.payload.player.savedVehiclePosition).toEqual([142.5, 0.85, 290.25]);
    expect(imported.payload.player.savedVehicleYawRad).toBe(-0.75);

    // Pillion seat and omitted occupancyRestorePolicy also normalize cleanly on v2 round-trip
    const pillionPayload: SavePayload = {
      ...makeBaseV2Payload(),
      player: {
        position: [12, 1.1, -48],
        yawRad: 0.2,
        inVehicleId: "h12-scooter",
        seatId: "pillion",
        savedVehiclePosition: [12, 1.1, -48],
        savedVehicleYawRad: 0.2,
      },
    };
    const pillionImported = parseAndVerifySave(JSON.stringify(createSaveEnvelope(pillionPayload)));
    expect(pillionImported.ok).toBe(true);
    if (!pillionImported.ok) return;
    expect(pillionImported.payload.player.seatId).toBe("pillion");
    expect(pillionImported.payload.player.occupancyRestorePolicy).toBe(OCCUPANCY_RESTORE_POLICY);
    expect(pillionImported.payload.player.savedVehiclePosition).toEqual([12, 1.1, -48]);
  });

  it("A22: rejects oversized, invalid JSON, non-finite coordinates, tampered checksums, and future versions without throwing", () => {
    // 1. Oversized save (> 512 KiB) rejected BEFORE JSON.parse
    const oversizedAscii = "x".repeat(MAX_SAVE_BYTES + 1);
    const oversizedRes = parseAndVerifySave(oversizedAscii);
    expect(oversizedRes).toEqual({
      ok: false,
      error: "Save file exceeds maximum allowed size (512 KiB).",
    });

    // Multi-byte UTF-8 string under char limit but over 512 KiB byte limit
    const oversizedUtf8 = "\u{1F697}".repeat(Math.ceil(MAX_SAVE_BYTES / 4) + 1);
    expect(oversizedUtf8.length).toBeLessThanOrEqual(MAX_SAVE_BYTES);
    const oversizedUtf8Res = parseAndVerifySave(oversizedUtf8);
    expect(oversizedUtf8Res).toEqual({
      ok: false,
      error: "Save file exceeds maximum allowed size (512 KiB).",
    });

    // 2. Invalid JSON formats
    expect(parseAndVerifySave("{broken json").ok).toBe(false);
    expect(parseAndVerifySave("").ok).toBe(false);
    expect(parseAndVerifySave('{"payload":{"player":{"position":[NaN,0,0]}},"checksum":"12345678"}').ok).toBe(
      false
    );

    // 3. NaN / Infinity / non-finite numeric fields (direct migration & signed JSON)
    const nonFiniteCases: Array<{
      label: string;
      nullableField?: boolean;
      mutate: (p: SavePayload) => void;
    }> = [
      {
        label: "player.position NaN",
        mutate: (p) => {
          p.player.position = [Number.NaN, 0, 10];
        },
      },
      {
        label: "player.position Infinity",
        mutate: (p) => {
          p.player.position = [0, Number.POSITIVE_INFINITY, 10];
        },
      },
      {
        label: "player.yawRad -Infinity",
        mutate: (p) => {
          p.player.yawRad = Number.NEGATIVE_INFINITY;
        },
      },
      {
        label: "player.savedVehiclePosition NaN",
        mutate: (p) => {
          p.player.savedVehiclePosition = [1, 2, Number.NaN];
        },
      },
      {
        label: "player.savedVehicleYawRad Infinity",
        nullableField: true,
        mutate: (p) => {
          p.player.savedVehicleYawRad = Number.POSITIVE_INFINITY;
        },
      },
      {
        label: "environment.timeOfDayHours NaN",
        mutate: (p) => {
          p.environment.timeOfDayHours = Number.NaN;
        },
      },
      {
        label: "settings.audio.masterVolume Infinity",
        mutate: (p) => {
          p.settings.audio.masterVolume = Number.POSITIVE_INFINITY;
        },
      },
      {
        label: "settings.accessibility.uiScale NaN",
        mutate: (p) => {
          p.settings.accessibility.uiScale = Number.NaN;
        },
      },
      {
        label: "settings.accessibility.mouseSensitivity Infinity",
        mutate: (p) => {
          p.settings.accessibility.mouseSensitivity = Number.POSITIVE_INFINITY;
        },
      },
      {
        label: "missions.objectiveTimerRemaining Infinity",
        nullableField: true,
        mutate: (p) => {
          p.missions.objectiveTimerRemaining = Number.POSITIVE_INFINITY;
        },
      },
    ];

    for (const testCase of nonFiniteCases) {
      const broken = makeBaseV2Payload();
      testCase.mutate(broken);

      const directRes = migrateSavePayload(broken);
      expect(directRes.ok, `Expected migrateSavePayload to reject ${testCase.label}`).toBe(false);

      if (!testCase.nullableField) {
        // Non-nullable fields serialized through JSON (where NaN/Infinity become null) also fail verification
        const signedBroken = JSON.stringify({
          payload: broken,
          checksum: computeSaveChecksum(broken),
        });
        const parsedRes = parseAndVerifySave(signedBroken);
        expect(parsedRes.ok, `Expected parseAndVerifySave to reject ${testCase.label}`).toBe(false);
      }
    }

    // Stringified "NaN"/"Infinity" in nullable numeric fields are also rejected by parseAndVerifySave
    const stringifiedTimerPayload: Record<string, unknown> = {
      ...makeBaseV2Payload(),
      missions: {
        ...makeBaseV2Payload().missions,
        objectiveTimerRemaining: "Infinity",
      },
    };
    const stringifiedTimerRaw = JSON.stringify({
      payload: stringifiedTimerPayload,
      checksum: computeSaveChecksum(stringifiedTimerPayload),
    });
    expect(parseAndVerifySave(stringifiedTimerRaw).ok).toBe(false);

    // 4. Tampered checksum
    const validRaw = JSON.stringify(createSaveEnvelope(makeBaseV2Payload()));
    const tamperedRaw = validRaw.replace('"credits":480', '"credits":999999');
    const tamperedRes = parseAndVerifySave(tamperedRaw);
    expect(tamperedRes.ok).toBe(false);
    if (!tamperedRes.ok) {
      expect(tamperedRes.error.toLowerCase()).toContain("checksum");
    }

    // 5. Unsupported future schema version (schemaVersion: 99) with valid checksum
    const futurePayload: Record<string, unknown> = {
      ...makeBaseV2Payload(),
      schemaVersion: 99,
    };
    const futureEnvelopeJson = JSON.stringify({
      payload: futurePayload,
      checksum: computeSaveChecksum(futurePayload),
    });
    const futureParsed = parseAndVerifySave(futureEnvelopeJson);
    expect(futureParsed.ok).toBe(false);
    if (!futureParsed.ok) {
      expect(futureParsed.error).toContain("99");
      expect(futureParsed.error.toLowerCase()).toContain("unsupported");
    }

    const futureMigrated = migrateSavePayload(futurePayload);
    expect(futureMigrated.ok).toBe(false);
    if (!futureMigrated.ok) {
      expect(futureMigrated.error).toContain("99");
    }
  });

  it("A55 (part 1): verifies legacy v1 checksum before migration and upgrades cleanly to v2 without data loss", () => {
    // Seated v1 save (no seatId, no occupancyRestorePolicy, no savedVehiclePosition)
    const v1Seated = makeLegacyV1Payload("h12-sedan");
    const v1SeatedEnvelopeJson = JSON.stringify({
      payload: v1Seated,
      checksum: computeSaveChecksum(v1Seated),
    });

    const migratedSeated = parseAndVerifySave(v1SeatedEnvelopeJson);
    expect(migratedSeated.ok).toBe(true);
    if (!migratedSeated.ok) return;

    expect(migratedSeated.migratedFromVersion).toBe(1);
    expect(migratedSeated.warnings.length).toBeGreaterThan(0);
    expect(migratedSeated.payload.schemaVersion).toBe(2);

    // Occupancy defaults populated for v2
    expect(migratedSeated.payload.player.inVehicleId).toBe("h12-sedan");
    expect(migratedSeated.payload.player.seatId).toBe("driver");
    expect(migratedSeated.payload.player.occupancyRestorePolicy).toBe(OCCUPANCY_RESTORE_POLICY);
    expect(migratedSeated.payload.player.savedVehiclePosition).toEqual([188.25, 0.4, 265.75]);
    expect(migratedSeated.payload.player.savedVehicleYawRad).toBe(1.15);

    // Progression, missions, environment, and settings preserved intact
    expect(migratedSeated.payload.progression.credits).toBe(640);
    expect(migratedSeated.payload.progression.activeOutfitId).toBe("outfit_engineer_jacket");
    expect(migratedSeated.payload.progression.unlockedOutfits).toEqual([
      "outfit_campus_default",
      "outfit_windbreaker",
      "outfit_engineer_jacket",
    ]);
    expect(migratedSeated.payload.progression.discoveredLandmarks).toEqual([
      "civic_hall_plaza",
      "scholar_avenue",
      "central_library",
    ]);
    expect(migratedSeated.payload.progression.photosTaken).toBe(11);
    expect(migratedSeated.payload.progression.inventory).toHaveLength(2);
    expect(migratedSeated.payload.missions).toEqual({
      activeMissionId: "m03_monsoon_relay",
      activeObjectiveIndex: 1,
      completedMissionIds: ["m01_orientation", "m02_circuit_blueprint"],
      objectiveTimerRemaining: 42.5,
    });
    expect(migratedSeated.payload.environment).toEqual({
      timeOfDayHours: 18.5,
      weather: "monsoon_rain",
    });
    expect(migratedSeated.payload.settings.audio.masterVolume).toBe(0.6);
    expect(migratedSeated.payload.settings.accessibility.highContrastHud).toBe(true);
    expect(migratedSeated.payload.settings.accessibility.uiScale).toBe(1.15);
    expect(migratedSeated.payload.settings.keyBindings.vehicle).toBe("KeyG");

    // On-foot v1 save migrates with seatId: null
    const v1OnFoot = makeLegacyV1Payload(null);
    const v1OnFootEnvelopeJson = JSON.stringify({
      payload: v1OnFoot,
      checksum: computeSaveChecksum(v1OnFoot),
    });
    const migratedOnFoot = parseAndVerifySave(v1OnFootEnvelopeJson);
    expect(migratedOnFoot.ok).toBe(true);
    if (!migratedOnFoot.ok) return;

    expect(migratedOnFoot.migratedFromVersion).toBe(1);
    expect(migratedOnFoot.payload.schemaVersion).toBe(2);
    expect(migratedOnFoot.payload.player.inVehicleId).toBeNull();
    expect(migratedOnFoot.payload.player.seatId).toBeNull();
    expect(migratedOnFoot.payload.player.occupancyRestorePolicy).toBe(OCCUPANCY_RESTORE_POLICY);

    // Out-of-bounds finite legacy settings clamp safely during v1 -> v2 migration
    const v1Drifted = makeLegacyV1Payload(null);
    (v1Drifted.environment as Record<string, unknown>).timeOfDayHours = 25.5;
    ((v1Drifted.settings as Record<string, unknown>).audio as Record<string, unknown>).masterVolume = 1.4;
    const migratedDrifted = migrateSavePayload(v1Drifted);
    expect(migratedDrifted.ok).toBe(true);
    if (!migratedDrifted.ok) return;
    expect(migratedDrifted.payload.environment.timeOfDayHours).toBe(24);
    expect(migratedDrifted.payload.settings.audio.masterVolume).toBe(1);
    expect(migratedDrifted.warnings.some((w) => w.includes("Clamped legacy"))).toBe(true);
  });

  it("A55 (part 2): recovers prior valid save from backup via AtomicSlotStorage on interrupted/corrupt primary write", async () => {
    const backing = new Map<string, string>();
    let failPrimaryWriteWithCorruption = false;

    const faultInjectableStore: SlotKeyValueStore = {
      get: (key) => backing.get(key),
      set: (key, value) => {
        if (failPrimaryWriteWithCorruption && !key.endsWith("__backup")) {
          // Simulate power loss / tab crash leaving truncated JSON in primary slot
          backing.set(key, value.slice(0, 64));
          throw new Error("Simulated interrupted primary write");
        }
        backing.set(key, value);
      },
      delete: (key) => {
        backing.delete(key);
      },
    };

    const storage = new AtomicSlotStorage(faultInjectableStore);

    // Save #1 -> primary stores 300 credits, no backup yet
    const save1 = makeBaseV2Payload({ progression: { credits: 300 } });
    await storage.save("autosave", save1);
    expect(backing.has("autosave")).toBe(true);
    expect(backing.has(getBackupSlotKey("autosave"))).toBe(false);

    // Save #2 -> Save #1 promoted to autosave__backup, primary updated to 750 credits
    const save2 = makeBaseV2Payload({
      progression: { credits: 750 },
      player: {
        position: [45, 0.5, -120],
        yawRad: 0.9,
        inVehicleId: "h12-scooter",
        seatId: "driver",
        occupancyRestorePolicy: OCCUPANCY_RESTORE_POLICY,
        savedVehiclePosition: [45, 0.5, -120],
        savedVehicleYawRad: 0.9,
      },
    });
    await storage.save("autosave", save2);
    expect(backing.has(getBackupSlotKey("autosave"))).toBe(true);

    const loadedBeforeCrash = await storage.loadWithDetails("autosave");
    expect(loadedBeforeCrash.recoveredFromBackup).toBe(false);
    expect(loadedBeforeCrash.payload?.progression.credits).toBe(750);

    // Save #3 -> backup receives Save #2 (750 credits), then primary write interrupts mid-stream
    failPrimaryWriteWithCorruption = true;
    const save3 = makeBaseV2Payload({ progression: { credits: 1200 } });
    await expect(storage.save("autosave", save3)).rejects.toThrow(
      "Simulated interrupted primary write"
    );

    // Verify primary is indeed corrupted
    expect(parseAndVerifySave(backing.get("autosave") ?? "").ok).toBe(false);

    // Automatic recovery from autosave__backup restores Save #2 cleanly!
    const recoveredDetails = await storage.loadWithDetails("autosave");
    expect(recoveredDetails.recoveredFromBackup).toBe(true);
    expect(recoveredDetails.payload?.progression.credits).toBe(750);
    expect(recoveredDetails.payload?.player.inVehicleId).toBe("h12-scooter");
    expect(recoveredDetails.payload?.player.seatId).toBe("driver");
    expect(recoveredDetails.payload?.player.occupancyRestorePolicy).toBe(OCCUPANCY_RESTORE_POLICY);
    expect(recoveredDetails.warnings.some((w) => w.includes("autosave__backup"))).toBe(true);

    const recoveredViaLoad = await storage.load("autosave");
    expect(recoveredViaLoad?.progression.credits).toBe(750);

    const recoveredDirect = await storage.recoverFromBackup("autosave");
    expect(recoveredDirect?.progression.credits).toBe(750);
    expect(await storage.has("autosave")).toBe(true);

    // A second failed write while primary is already corrupted must NOT overwrite the valid backup
    const save4 = makeBaseV2Payload({ progression: { credits: 1500 } });
    await expect(storage.save("autosave", save4)).rejects.toThrow(
      "Simulated interrupted primary write"
    );
    const stillRecovered = await storage.load("autosave");
    expect(stillRecovered?.progression.credits).toBe(750);

    // Once storage recovers, a fresh valid write succeeds and restores normal non-backup loads
    failPrimaryWriteWithCorruption = false;
    await storage.save("autosave", save4);
    const freshLoad = await storage.loadWithDetails("autosave");
    expect(freshLoad.recoveredFromBackup).toBe(false);
    expect(freshLoad.payload?.progression.credits).toBe(1500);
  });

  it("supports atomic transactional rollback and legacy v1 backup recovery in AtomicSlotStorage", async () => {
    // 1. Transactional rollback leaves prior primary slot completely untouched
    const committed = new Map<string, string>();
    let abortOnPrimarySet = false;

    const transactionalStore: SlotKeyValueStore = {
      get: (key) => committed.get(key),
      set: (key, value) => {
        committed.set(key, value);
      },
      runTransaction: async (_mode, fn) => {
        const staged = new Map(committed);
        const tx: SlotTransactionStore = {
          get: (key) => staged.get(key),
          set: (key, value) => {
            if (abortOnPrimarySet && !key.endsWith("__backup")) {
              throw new Error("Simulated IndexedDB transaction abort");
            }
            staged.set(key, value);
          },
          delete: (key) => {
            staged.delete(key);
          },
        };
        const result = await fn(tx);
        committed.clear();
        for (const [k, v] of staged.entries()) {
          committed.set(k, v);
        }
        return result;
      },
    };

    const txStorage = new AtomicSlotStorage(transactionalStore);
    await txStorage.save("slot1", makeBaseV2Payload({ progression: { credits: 500 } }));

    abortOnPrimarySet = true;
    await expect(
      txStorage.save("slot1", makeBaseV2Payload({ progression: { credits: 900 } }))
    ).rejects.toThrow("Simulated IndexedDB transaction abort");

    const afterAbort = await txStorage.loadWithDetails("slot1");
    expect(afterAbort.recoveredFromBackup).toBe(false);
    expect(afterAbort.payload?.progression.credits).toBe(500);

    // 2. Corrupted primary slot with valid legacy v1 backup recovers AND migrates to v2
    const { backing, store } = createInMemoryKvStore();
    const v1Backup = makeLegacyV1Payload("h12-sedan");
    backing.set("legacySlot", "{corrupt-primary");
    backing.set(
      getBackupSlotKey("legacySlot"),
      JSON.stringify({ payload: v1Backup, checksum: computeSaveChecksum(v1Backup) })
    );

    const legacyStorage = new AtomicSlotStorage(store);
    const recoveredLegacy = await legacyStorage.loadWithDetails("legacySlot");
    expect(recoveredLegacy.recoveredFromBackup).toBe(true);
    expect(recoveredLegacy.migratedFromVersion).toBe(1);
    expect(recoveredLegacy.payload?.schemaVersion).toBe(2);
    expect(recoveredLegacy.payload?.player.seatId).toBe("driver");
    expect(recoveredLegacy.payload?.progression.credits).toBe(640);

    // 3. Both primary and backup corrupted throws cleanly and recoverFromBackup returns null
    backing.set("brokenSlot", "{corrupt-primary");
    backing.set(getBackupSlotKey("brokenSlot"), "{corrupt-backup");
    await expect(legacyStorage.load("brokenSlot")).rejects.toThrow();
    expect(await legacyStorage.recoverFromBackup("brokenSlot")).toBeNull();
    expect(await legacyStorage.has("brokenSlot")).toBe(false);
    expect(await legacyStorage.load("emptySlot")).toBeNull();
  });

  it("T003: sanitizes corrupt/zero/missing graphics settings to focal population minimums without silent zeroing", () => {
    expect(MIN_FOCAL_PEDESTRIAN_COUNT).toBe(4);
    expect(MIN_FOCAL_TRAFFIC_COUNT).toBe(2);

    // Clean valid settings pass through untouched
    const clean = sanitizeGraphicsSettings({
      ...GRAPHICS_PRESETS.medium,
      pedestrianCount: 12,
      trafficCount: 5,
    });
    expect(clean.migrated).toBe(false);
    expect(clean.warnings).toEqual([]);
    expect(clean.settings.pedestrianCount).toBe(12);
    expect(clean.settings.trafficCount).toBe(5);

    // Zero, negative, NaN, Infinity, below-floor, and missing values clamp/restore safely
    const zeroed = sanitizeGraphicsSettings({
      preset: "low",
      pedestrianCount: 0,
      trafficCount: 0,
      renderScale: Number.NaN,
      drawDistanceM: 40,
      vegetationDensity: Number.POSITIVE_INFINITY,
      shadowMapSize: 768,
      antialias: "yes",
      fogEnabled: null,
      preferredBackend: "vulkan_invalid",
    });
    expect(zeroed.migrated).toBe(true);
    expect(zeroed.settings.pedestrianCount).toBeGreaterThanOrEqual(MIN_FOCAL_PEDESTRIAN_COUNT);
    expect(zeroed.settings.trafficCount).toBeGreaterThanOrEqual(MIN_FOCAL_TRAFFIC_COUNT);
    expect(zeroed.settings.renderScale).toBe(GRAPHICS_PRESETS.low.renderScale);
    expect(zeroed.settings.drawDistanceM).toBe(180);
    expect(zeroed.settings.vegetationDensity).toBe(GRAPHICS_PRESETS.low.vegetationDensity);
    expect(zeroed.settings.shadowMapSize).toBe(512);
    expect(zeroed.settings.antialias).toBe(GRAPHICS_PRESETS.low.antialias);
    expect(zeroed.settings.fogEnabled).toBe(GRAPHICS_PRESETS.low.fogEnabled);
    expect(zeroed.settings.preferredBackend).toBe("auto");
    expect(zeroed.warnings.some((w) => w.includes("pedestrianCount"))).toBe(true);
    expect(zeroed.warnings.some((w) => w.includes("trafficCount"))).toBe(true);
    expect(zeroed.warnings.some((w) => w.includes("preferredBackend"))).toBe(true);

    // Positive sub-floor count clamps to exact focal minimum
    const subFloor = sanitizeGraphicsSettings({
      ...GRAPHICS_PRESETS.high,
      preset: "custom",
      pedestrianCount: 2,
      trafficCount: 1,
      renderScale: 1.15,
      drawDistanceM: 600,
      vegetationDensity: 0.75,
      shadowMapSize: 1024,
      antialias: true,
      fogEnabled: false,
      preferredBackend: "webgl2",
    });
    expect(subFloor.migrated).toBe(true);
    expect(subFloor.settings.pedestrianCount).toBe(MIN_FOCAL_PEDESTRIAN_COUNT);
    expect(subFloor.settings.trafficCount).toBe(MIN_FOCAL_TRAFFIC_COUNT);
    // Valid user preferences are preserved
    expect(subFloor.settings.renderScale).toBe(1.15);
    expect(subFloor.settings.drawDistanceM).toBe(600);
    expect(subFloor.settings.fogEnabled).toBe(false);
    expect(subFloor.settings.preferredBackend).toBe("webgl2");

    // Non-object graphics input falls back cleanly without throwing
    const missing = sanitizeGraphicsSettings(undefined, "medium");
    expect(missing.migrated).toBe(true);
    expect(missing.settings).toEqual(GRAPHICS_PRESETS.medium);
    expect(missing.warnings.length).toBeGreaterThan(0);
  });

  it("T048: migrates legacy v1 and v2 saves with pedestrianCount=0 or missing graphics and preserves untouched raw JSON in __pre_migration_backup", async () => {
    expect(PRE_MIGRATION_BACKUP_SUFFIX).toBe("__pre_migration_backup");
    expect(getPreMigrationBackupKey("slot1")).toBe("slot1__pre_migration_backup");

    // 1. Legacy v1 save with pedestrianCount: 0 and trafficCount: 0
    const v1ZeroCrowd = makeLegacyV1Payload(null);
    ((v1ZeroCrowd.settings as Record<string, unknown>).graphics as Record<string, unknown>) = {
      ...GRAPHICS_PRESETS.medium,
      pedestrianCount: 0,
      trafficCount: 0,
    };
    const rawV1ZeroJson = JSON.stringify({
      payload: v1ZeroCrowd,
      checksum: computeSaveChecksum(v1ZeroCrowd),
    });

    const { backing, store } = createInMemoryKvStore();
    backing.set("slot_v1_zero", rawV1ZeroJson);
    const storage = new AtomicSlotStorage(store);

    const loadedV1Details = await storage.loadWithDetails("slot_v1_zero");
    expect(loadedV1Details.payload).not.toBeNull();
    expect(loadedV1Details.migratedFromVersion).toBe(1);
    expect(loadedV1Details.payload?.schemaVersion).toBe(2);
    expect(loadedV1Details.payload?.settings.graphics.pedestrianCount).toBeGreaterThanOrEqual(
      MIN_FOCAL_PEDESTRIAN_COUNT
    );
    expect(loadedV1Details.payload?.settings.graphics.trafficCount).toBeGreaterThanOrEqual(
      MIN_FOCAL_TRAFFIC_COUNT
    );
    expect(loadedV1Details.warnings.some((w) => w.includes("pedestrianCount"))).toBe(true);
    // Original untouched raw v1 JSON preserved verbatim in slot_v1_zero__pre_migration_backup
    expect(backing.get(getPreMigrationBackupKey("slot_v1_zero"))).toBe(rawV1ZeroJson);

    // Subsequent migrated save must NOT clobber the untouched pre-migration backup
    await storage.save("slot_v1_zero", loadedV1Details.payload!);
    expect(backing.get(getPreMigrationBackupKey("slot_v1_zero"))).toBe(rawV1ZeroJson);

    // 2. Legacy v1 save with completely missing graphics object
    const v1MissingGfx = makeLegacyV1Payload("h12-commuter-bike");
    delete (v1MissingGfx.settings as Record<string, unknown>).graphics;
    const rawV1MissingGfxJson = JSON.stringify({
      payload: v1MissingGfx,
      checksum: computeSaveChecksum(v1MissingGfx),
    });
    backing.set("slot_v1_missing_gfx", rawV1MissingGfxJson);

    const loadedMissingGfx = await storage.load("slot_v1_missing_gfx");
    expect(loadedMissingGfx).not.toBeNull();
    expect(loadedMissingGfx?.schemaVersion).toBe(2);
    expect(loadedMissingGfx?.settings.graphics.pedestrianCount).toBeGreaterThanOrEqual(
      MIN_FOCAL_PEDESTRIAN_COUNT
    );
    expect(loadedMissingGfx?.settings.graphics.trafficCount).toBeGreaterThanOrEqual(
      MIN_FOCAL_TRAFFIC_COUNT
    );
    expect(loadedMissingGfx?.progression.credits).toBe(640);
    expect(backing.get(getPreMigrationBackupKey("slot_v1_missing_gfx"))).toBe(rawV1MissingGfxJson);

    // 3. v2 save with corrupt pedestrianCount: 0 preserves user preferences AND creates pre-migration backup
    const v2CorruptCrowd: Record<string, unknown> = {
      ...makeBaseV2Payload(),
      settings: {
        ...makeBaseV2Payload().settings,
        graphics: {
          ...GRAPHICS_PRESETS.high,
          renderScale: 1.25,
          pedestrianCount: 0,
        },
      },
    };
    const rawV2CorruptJson = JSON.stringify({
      payload: v2CorruptCrowd,
      checksum: computeSaveChecksum(v2CorruptCrowd),
    });
    backing.set("slot_v2_zero", rawV2CorruptJson);

    const loadedV2Corrupt = await storage.loadWithDetails("slot_v2_zero");
    expect(loadedV2Corrupt.payload).not.toBeNull();
    expect(loadedV2Corrupt.payload?.settings.graphics.pedestrianCount).toBeGreaterThanOrEqual(
      MIN_FOCAL_PEDESTRIAN_COUNT
    );
    // Valid user renderScale preference preserved
    expect(loadedV2Corrupt.payload?.settings.graphics.renderScale).toBe(1.25);
    expect(loadedV2Corrupt.warnings.some((w) => w.includes("pedestrianCount"))).toBe(true);
    expect(backing.get(getPreMigrationBackupKey("slot_v2_zero"))).toBe(rawV2CorruptJson);

    // 4. Clean v2 save loads with zero warnings and does NOT create a pre-migration backup
    await storage.save("slot_v2_clean", makeBaseV2Payload());
    const cleanLoaded = await storage.loadWithDetails("slot_v2_clean");
    expect(cleanLoaded.warnings).toEqual([]);
    expect(backing.has(getPreMigrationBackupKey("slot_v2_clean"))).toBe(false);
  });

  it("P2-03: hasSaveSlot surfaces corrupt, empty-string, and non-string IndexedDB slots so Continue triggers categorized recovery instead of hiding", async () => {
    const storeMap = new Map<string, unknown>();
    storeMap.set("autosave", "{corrupted-json-not-valid");
    storeMap.set("empty_slot", "");
    storeMap.set("object_slot", { corrupted: true });
    storeMap.set("number_slot", 12345);
    storeMap.set("null_slot", null);

    const fakeIndexedDb = {
      open: () => {
        const req: {
          result?: unknown;
          onsuccess?: (() => void) | null;
          onerror?: (() => void) | null;
          onupgradeneeded?: (() => void) | null;
        } = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => undefined,
          close: () => undefined,
          transaction: () => {
            const tx: {
              oncomplete?: (() => void) | null;
              onerror?: (() => void) | null;
              onabort?: (() => void) | null;
              objectStore: () => {
                get: (key: string) => {
                  result?: unknown;
                  onsuccess?: (() => void) | null;
                  onerror?: (() => void) | null;
                };
              };
            } = {
              objectStore: () => ({
                get: (key: string) => {
                  const getReq: {
                    result?: unknown;
                    onsuccess?: (() => void) | null;
                    onerror?: (() => void) | null;
                  } = {};
                  queueMicrotask(() => {
                    getReq.result = storeMap.get(key);
                    getReq.onsuccess?.();
                  });
                  return getReq;
                },
              }),
            };
            queueMicrotask(() => {
              queueMicrotask(() => {
                tx.oncomplete?.();
              });
            });
            return tx;
          },
        };
        queueMicrotask(() => {
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      },
    };

    const g = globalThis as unknown as { indexedDB?: unknown };
    const previousIndexedDb = g.indexedDB;
    g.indexedDB = fakeIndexedDb;
    try {
      expect(await hasSaveSlot("autosave")).toBe(true);
      await expect(loadFromSlot("autosave")).rejects.toThrow(/valid JSON/i);

      expect(await hasSaveSlot("empty_slot")).toBe(true);
      await expect(loadFromSlot("empty_slot")).rejects.toThrow(/valid JSON/i);

      expect(await hasSaveSlot("object_slot")).toBe(true);
      await expect(loadFromSlot("object_slot")).rejects.toThrow(/valid JSON/i);

      expect(await hasSaveSlot("number_slot")).toBe(true);
      await expect(loadFromSlot("number_slot")).rejects.toThrow(/valid JSON/i);

      expect(await hasSaveSlot("null_slot")).toBe(true);
      await expect(loadFromSlot("null_slot")).rejects.toThrow(/valid JSON/i);

      expect(await hasSaveSlot("nonexistent_slot")).toBe(false);
    } finally {
      if (previousIndexedDb === undefined) {
        delete g.indexedDB;
      } else {
        g.indexedDB = previousIndexedDb;
      }
    }
  });

  it("M04-T03 / M38-T03 / M39-T04 / M40: persists custom keyBindings, accessibility, speechVolume, activities, and shuttle across save round-trip", () => {
    // 1. Default settings populate new accessibility, audio, and keybinding defaults cleanly
    const defaults = createDefaultSettings();
    expect(defaults.audio.speechVolume).toBe(0.85);
    expect(defaults.accessibility.reducedMotion).toBe(false);
    expect(defaults.accessibility.subtitleScale).toBe(1.0);
    expect(defaults.accessibility.keyBindings).toEqual(DEFAULT_REMAPPABLE_KEY_BINDINGS);
    expect(defaults.keyBindings).toEqual(DEFAULT_KEY_BINDINGS);

    // 2. Content schemas validate and backfill defaults backwards-compatibly
    expect(RemappableActionSchema.safeParse("shuttleToggle").success).toBe(true);
    expect(RemappableActionSchema.safeParse("unknownAction").success).toBe(false);
    expect(KeyBindingsSchema.parse({ moveForward: "KeyI" }).moveForward).toBe("KeyI");
    expect(KeyBindingsSchema.parse({ moveForward: "KeyI" }).shuttleToggle).toBe("KeyB");
    expect(
      AudioSettingsSchema.parse({
        muted: false,
        masterVolume: 0.7,
        ambienceVolume: 0.5,
        sfxVolume: 0.8,
        musicVolume: 0.3,
      }).speechVolume
    ).toBe(0.85);
    const parsedAcc = AccessibilitySettingsSchema.parse({
      subtitles: true,
      highContrastHud: false,
      uiScale: 1.0,
      mouseSensitivity: 1.0,
      invertY: false,
    });
    expect(parsedAcc.reducedMotion).toBe(false);
    expect(parsedAcc.subtitleScale).toBe(1.0);
    expect(parsedAcc.keyBindings).toEqual(DEFAULT_REMAPPABLE_KEY_BINDINGS);

    // 3. sanitizeKeyBindings rejects empty/invalid entries and prevents duplicate movement keys
    const sanitized = sanitizeKeyBindings({
      moveForward: "KeyS",
      moveBackward: "KeyS",
      moveLeft: "",
      moveRight: "KeyL",
      interact: "  KeyQ  ",
      shuttleToggle: null,
    });
    expect(sanitized.moveForward).toBe("KeyS");
    expect(sanitized.moveBackward).not.toBe("KeyS");
    expect(sanitized.moveLeft).toBe("KeyA");
    expect(sanitized.moveRight).toBe("KeyL");
    expect(sanitized.interact).toBe("KeyQ");
    expect(sanitized.shuttleToggle).toBe("KeyB");
    expect(
      new Set([
        sanitized.moveForward,
        sanitized.moveBackward,
        sanitized.moveLeft,
        sanitized.moveRight,
      ]).size
    ).toBe(4);

    // 4. Full round-trip via createSaveEnvelope -> parseAndVerifySave preserves all new fields
    const customPayload = makeBaseV2Payload({
      settings: {
        audio: {
          ...defaults.audio,
          speechVolume: 0.6,
        },
        accessibility: {
          ...defaults.accessibility,
          reducedMotion: true,
          subtitleScale: 1.35,
          keyBindings: {
            ...DEFAULT_REMAPPABLE_KEY_BINDINGS,
            moveForward: "KeyI",
            interact: "KeyQ",
            shuttleToggle: "KeyU",
          },
        },
        keyBindings: {
          ...DEFAULT_KEY_BINDINGS,
          forward: "KeyI",
          interact: "KeyQ",
        },
      },
      activities: {
        completedIds: ["act_library_sprint", "act_concordia_photo"],
        grantedRewardIds: ["reward_library_pin"],
      },
      shuttle: {
        lastStopId: "stop_c1_plaza",
      },
    });

    const envelope = createSaveEnvelope(customPayload);
    const roundTrip = parseAndVerifySave(JSON.stringify(envelope));
    expect(roundTrip.ok).toBe(true);
    if (!roundTrip.ok) return;

    expect(roundTrip.warnings).toEqual([]);
    expect(roundTrip.payload.settings.audio.speechVolume).toBe(0.6);
    expect(roundTrip.payload.settings.accessibility.reducedMotion).toBe(true);
    expect(roundTrip.payload.settings.accessibility.subtitleScale).toBe(1.35);
    expect(roundTrip.payload.settings.accessibility.keyBindings.moveForward).toBe("KeyI");
    expect(roundTrip.payload.settings.accessibility.keyBindings.interact).toBe("KeyQ");
    expect(roundTrip.payload.settings.accessibility.keyBindings.shuttleToggle).toBe("KeyU");
    expect(roundTrip.payload.settings.keyBindings.forward).toBe("KeyI");
    expect(roundTrip.payload.settings.keyBindings.interact).toBe("KeyQ");
    expect(roundTrip.payload.activities).toEqual({
      completedIds: ["act_library_sprint", "act_concordia_photo"],
      grantedRewardIds: ["reward_library_pin"],
    });
    expect(roundTrip.payload.shuttle).toEqual({ lastStopId: "stop_c1_plaza" });

    // Non-finite speechVolume and subtitleScale are rejected cleanly without throwing
    const badSpeech = makeBaseV2Payload();
    badSpeech.settings.audio.speechVolume = Number.NaN;
    expect(migrateSavePayload(badSpeech).ok).toBe(false);

    const badSubScale = makeBaseV2Payload();
    badSubScale.settings.accessibility.subtitleScale = Number.POSITIVE_INFINITY;
    expect(migrateSavePayload(badSubScale).ok).toBe(false);
  });

  it("M40: migrates legacy v1 and v2 saves missing keyBindings, reducedMotion, subtitleScale, and speechVolume cleanly without data loss", async () => {
    // 1. Legacy v1 save missing keyBindings, reducedMotion, subtitleScale, speechVolume, activities, shuttle
    const legacyV1 = makeLegacyV1Payload("h12-sedan");
    const v1Settings = legacyV1.settings as Record<string, unknown>;
    delete (v1Settings.accessibility as Record<string, unknown>).reducedMotion;
    delete (v1Settings.accessibility as Record<string, unknown>).subtitleScale;
    delete (v1Settings.accessibility as Record<string, unknown>).keyBindings;
    delete (v1Settings.audio as Record<string, unknown>).speechVolume;
    delete v1Settings.keyBindings;

    const rawLegacyV1 = JSON.stringify({
      payload: legacyV1,
      checksum: computeSaveChecksum(legacyV1),
    });
    const migratedV1 = parseAndVerifySave(rawLegacyV1);
    expect(migratedV1.ok).toBe(true);
    if (!migratedV1.ok) return;

    expect(migratedV1.migratedFromVersion).toBe(1);
    expect(migratedV1.payload.progression.credits).toBe(640);
    expect(migratedV1.payload.missions.completedMissionIds).toEqual([
      "m01_orientation",
      "m02_circuit_blueprint",
    ]);
    expect(migratedV1.payload.settings.audio.speechVolume).toBe(0.85);
    expect(migratedV1.payload.settings.accessibility.reducedMotion).toBe(false);
    expect(migratedV1.payload.settings.accessibility.subtitleScale).toBe(1.0);
    expect(migratedV1.payload.settings.accessibility.keyBindings).toEqual(
      DEFAULT_REMAPPABLE_KEY_BINDINGS
    );
    expect(migratedV1.payload.settings.keyBindings).toEqual(DEFAULT_KEY_BINDINGS);
    expect(migratedV1.payload.activities).toBeUndefined();
    expect(migratedV1.payload.shuttle).toBeUndefined();

    // 2. Legacy v1 save with custom legacy keyBindings carries custom keys into accessibility.keyBindings
    const legacyV1CustomKb = makeLegacyV1Payload(null);
    const v1CustomRes = parseAndVerifySave(
      JSON.stringify({
        payload: legacyV1CustomKb,
        checksum: computeSaveChecksum(legacyV1CustomKb),
      })
    );
    expect(v1CustomRes.ok).toBe(true);
    if (!v1CustomRes.ok) return;
    expect(v1CustomRes.payload.settings.keyBindings.vehicle).toBe("KeyG");
    expect(v1CustomRes.payload.settings.accessibility.keyBindings.vehicleToggle).toBe("KeyG");
    expect(v1CustomRes.payload.settings.accessibility.keyBindings.shuttleToggle).toBe("KeyB");

    // 3. Legacy v2 save (pre-update format) backfills missing settings fields & preserves __pre_migration_backup
    const legacyV2: Record<string, unknown> = {
      ...makeBaseV2Payload({ progression: { credits: 910 } }),
      settings: {
        graphics: { ...GRAPHICS_PRESETS.high },
        audio: {
          muted: false,
          masterVolume: 0.7,
          ambienceVolume: 0.6,
          sfxVolume: 0.8,
          musicVolume: 0.35,
        },
        accessibility: {
          subtitles: true,
          highContrastHud: true,
          uiScale: 1.1,
          mouseSensitivity: 1.25,
          invertY: false,
        },
      },
    };
    const rawLegacyV2 = JSON.stringify({
      payload: legacyV2,
      checksum: computeSaveChecksum(legacyV2),
    });

    const { backing, store } = createInMemoryKvStore();
    backing.set("slot_v2_legacy_settings", rawLegacyV2);
    const storage = new AtomicSlotStorage(store);
    const loadedV2 = await storage.loadWithDetails("slot_v2_legacy_settings");

    expect(loadedV2.payload).not.toBeNull();
    expect(loadedV2.payload?.progression.credits).toBe(910);
    expect(loadedV2.payload?.settings.audio.masterVolume).toBe(0.7);
    expect(loadedV2.payload?.settings.audio.speechVolume).toBe(0.85);
    expect(loadedV2.payload?.settings.accessibility.highContrastHud).toBe(true);
    expect(loadedV2.payload?.settings.accessibility.reducedMotion).toBe(false);
    expect(loadedV2.payload?.settings.accessibility.subtitleScale).toBe(1.0);
    expect(loadedV2.payload?.settings.accessibility.keyBindings).toEqual(
      DEFAULT_REMAPPABLE_KEY_BINDINGS
    );
    expect(loadedV2.payload?.settings.keyBindings).toEqual(DEFAULT_KEY_BINDINGS);
    expect(backing.get(getPreMigrationBackupKey("slot_v2_legacy_settings"))).toBe(rawLegacyV2);

    // 4. Partial legacy keyBindings with only { interact: "KeyQ" } backfills missing movement & action defaults
    const partialKbV2: Record<string, unknown> = {
      ...makeBaseV2Payload(),
      settings: {
        ...makeBaseV2Payload().settings,
        accessibility: {
          subtitles: true,
          highContrastHud: false,
          reducedMotion: false,
          uiScale: 1.0,
          mouseSensitivity: 1.0,
          invertY: false,
        },
        keyBindings: {
          interact: "KeyQ",
        },
      },
    };
    const partialKbRes = parseAndVerifySave(
      JSON.stringify({
        payload: partialKbV2,
        checksum: computeSaveChecksum(partialKbV2),
      })
    );
    expect(partialKbRes.ok).toBe(true);
    if (!partialKbRes.ok) return;
    expect(partialKbRes.payload.settings.keyBindings.interact).toBe("KeyQ");
    expect(partialKbRes.payload.settings.keyBindings.forward).toBe(DEFAULT_KEY_BINDINGS.forward);
    expect(partialKbRes.payload.settings.accessibility.keyBindings.interact).toBe("KeyQ");
    expect(partialKbRes.payload.settings.accessibility.keyBindings.moveForward).toBe("KeyW");
    expect(partialKbRes.payload.settings.accessibility.keyBindings.shuttleToggle).toBe("KeyB");
  });
});
