import { describe, expect, it } from "vitest";
import { getH12World, type WorldTile } from "@h12/content";
import {
  evaluateCampusBoundary,
  FINITE_CAMPUS_BOUNDS,
  FINITE_CAMPUS_POLYGON,
  FINITE_CAMPUS_WARNING_MARGIN_M,
  findNearestVerifiedLandmark,
  isPointInsideCampusPolygon,
  mapNormToWorld,
  resolveLandmarkQuery,
  UNVERIFIED_LOCATION_LABEL,
  VERIFIED_CAMPUS_LANDMARKS,
  VerifiedLandmarkSchema,
  worldToMapNorm,
} from "../packages/content/src/world/landmarks";
import { ChunkStreamer } from "../packages/content/src/world/ChunkStreamer";

describe("Verified NUST H-12 Landmarks & World Data Integrity (M12-T01..T04)", () => {
  it("exposes all 16+ verified official public NUST H-12 landmarks with provenance and matching h12-world.json centroids", () => {
    const world = getH12World();
    expect(world.worldVersion).toBe("h12-central-v1");
    expect(world.spawnPoint).toEqual([224.43, 0, 311.2]);
    expect(VERIFIED_CAMPUS_LANDMARKS.length).toBeGreaterThanOrEqual(18);

    const buildingsById = new Map(world.buildings.map((b) => [b.id, b]));
    const landmarkIds = new Set<string>();
    const buildingIds = new Set<string>();

    for (const lm of VERIFIED_CAMPUS_LANDMARKS) {
      expect(VerifiedLandmarkSchema.safeParse(lm).success).toBe(true);
      expect(landmarkIds.has(lm.id)).toBe(false);
      expect(buildingIds.has(lm.buildingId)).toBe(false);
      landmarkIds.add(lm.id);
      buildingIds.add(lm.buildingId);

      // Official provenance & confidence checks
      expect(lm.confidence).toBe("verified_public_reference");
      const parsedUrl = new URL(lm.sourceUrl);
      expect(
        parsedUrl.hostname === "nust.edu.pk" || parsedUrl.hostname.endsWith(".nust.edu.pk")
      ).toBe(true);

      // Matching building geometry inside h12-world.json & finite campus bounds
      const bld = buildingsById.get(lm.buildingId);
      expect(bld, `Building ${lm.buildingId} for ${lm.displayName} must exist in h12-world.json`).toBeDefined();
      expect(lm.position[0]).toBeCloseTo(bld!.centroid[0], 3);
      expect(lm.position[2]).toBeCloseTo(bld!.centroid[1], 3);

      expect(lm.position[0]).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minX);
      expect(lm.position[0]).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxX);
      expect(lm.position[2]).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minZ);
      expect(lm.position[2]).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxZ);
      expect(isPointInsideCampusPolygon(lm.position[0], lm.position[2])).toBe(true);
      expect(isPointInsideCampusPolygon(lm.entrancePosition[0], lm.entrancePosition[2])).toBe(true);
    }

    // Verify all 16 required public NUST landmarks + Concordia 1 & 2 + Main Office are present
    const acronyms = new Set(VERIFIED_CAMPUS_LANDMARKS.map((lm) => lm.acronym));
    for (const required of [
      "CL",
      "JA",
      "SEECS",
      "SNS",
      "SCEE",
      "IGIS",
      "NBS",
      "SMME",
      "SCME",
      "SADA",
      "S3H",
      "ASAB",
      "NSHS",
      "C1",
      "C2",
      "SPX",
      "NMC",
      "NMO",
    ]) {
      expect(acronyms.has(required), `Missing required verified landmark acronym ${required}`).toBe(true);
    }

    // Authored placements are explicitly tagged
    const smme = VERIFIED_CAMPUS_LANDMARKS.find((lm) => lm.acronym === "SMME");
    const medicalCentre = VERIFIED_CAMPUS_LANDMARKS.find((lm) => lm.acronym === "NMC");
    expect(smme?.authoringStatus).toBe("authored_game_placement");
    expect(medicalCentre?.authoringStatus).toBe("authored_game_placement");
  });

  it("removes legacy fictionalized landmark names and preserves strict hostel/private filtering in h12-world.json", () => {
    const world = getH12World();
    const forbiddenFictional = [
      "knowledge commons",
      "margalla grand auditorium",
      "computing & circuits",
      "sector h-12 civic hall",
    ];
    const forbiddenPrivate = [
      "hostel",
      "dorm",
      "mess",
      "fatima",
      "zainab",
      "ayesha",
      "khadija",
      "rumi",
      "chiller",
      "rector",
      "security",
    ];

    for (const b of world.buildings) {
      const lower = b.name.toLowerCase();
      for (const term of [...forbiddenFictional, ...forbiddenPrivate]) {
        expect(lower, `Building ${b.id} ("${b.name}") must not contain "${term}"`).not.toContain(term);
      }
    }
    for (const lm of world.landmarks) {
      const lower = lm.name.toLowerCase();
      for (const term of [...forbiddenFictional, ...forbiddenPrivate]) {
        expect(lower, `Landmark ${lm.id} ("${lm.name}") must not contain "${term}"`).not.toContain(term);
      }
    }
  });

  it("flags ambiguous 'NS' query without guessing while resolving every official NUST landmark query cleanly (M12-T03)", () => {
    const ambiguousNs = resolveLandmarkQuery("NS");
    expect(ambiguousNs.status).toBe("ambiguous");
    if (ambiguousNs.status === "ambiguous") {
      expect(ambiguousNs.candidates).toEqual(["SNS", "NSHS", "NBS"]);
      expect(ambiguousNs.reason.toLowerCase()).toContain("ns");
      expect(ambiguousNs.candidateLandmarks.map((l) => l.acronym)).toEqual(["SNS", "NSHS", "NBS"]);
      expect(ambiguousNs.fallbackLabel).toBe(UNVERIFIED_LOCATION_LABEL);
    }

    // Also case-insensitive and whitespace-padded "ns"
    const ambiguousLower = resolveLandmarkQuery("  ns  ");
    expect(ambiguousLower.status).toBe("ambiguous");

    // Generic "Concordia" is ambiguous between Concordia 1 and Concordia 2
    const ambiguousConcordia = resolveLandmarkQuery("Concordia");
    expect(ambiguousConcordia.status).toBe("ambiguous");
    if (ambiguousConcordia.status === "ambiguous") {
      expect(ambiguousConcordia.candidates).toEqual(["C1", "C2"]);
    }

    const expectedResolutions: Array<[string, string]> = [
      ["SEECS", "SEECS"],
      ["Central Library", "CL"],
      ["NUST Central Library", "CL"],
      ["Jinnah Auditorium", "JA"],
      ["SNS", "SNS"],
      ["SCEE", "SCEE"],
      ["IGIS", "IGIS"],
      ["NBS", "NBS"],
      ["SMME", "SMME"],
      ["SCME", "SCME"],
      ["SADA", "SADA"],
      ["S3H", "S3H"],
      ["ASAB", "ASAB"],
      ["NSHS", "NSHS"],
      ["Concordia 1", "C1"],
      ["Concordia 2", "C2"],
      ["Sports Complex", "SPX"],
      ["Medical Centre", "NMC"],
      ["NUST Main Office", "NMO"],
    ];

    for (const [query, expectedAcronym] of expectedResolutions) {
      const res = resolveLandmarkQuery(query);
      expect(res.status, `Query "${query}" should resolve cleanly`).toBe("found");
      if (res.status === "found") {
        expect(res.landmark.acronym).toBe(expectedAcronym);
        expect(res.label).toBe(res.landmark.displayName);
      }
    }

    // Unmatched and empty queries fall back explicitly to UNVERIFIED_LOCATION_LABEL
    for (const badQuery of ["", "   ", "Knowledge Commons", "Nonexistent Wing 999"]) {
      const res = resolveLandmarkQuery(badQuery);
      expect(res.status).toBe("not_found");
      if (res.status === "not_found") {
        expect(res.fallbackLabel).toBe(UNVERIFIED_LOCATION_LABEL);
      }
    }
  });

  it("finds nearest verified landmark within radius and returns 'Unverified location' when outside radius", () => {
    const library = VERIFIED_CAMPUS_LANDMARKS.find((lm) => lm.acronym === "CL")!;
    const nearLibrary = findNearestVerifiedLandmark(library.position[0] + 10, library.position[2] - 8);
    expect(nearLibrary.landmark?.acronym).toBe("CL");
    expect(nearLibrary.label).toBe("NUST Central Library");
    expect(nearLibrary.distanceM).toBeCloseTo(Math.hypot(10, -8), 5);

    const farAway = findNearestVerifiedLandmark(9999, 9999);
    expect(farAway.landmark).toBeNull();
    expect(farAway.distanceM).toBe(Infinity);
    expect(farAway.label).toBe(UNVERIFIED_LOCATION_LABEL);

    const invalid = findNearestVerifiedLandmark(Number.NaN, 0);
    expect(invalid.landmark).toBeNull();
    expect(invalid.label).toBe(UNVERIFIED_LOCATION_LABEL);
  });
});

describe("Finite Campus Boundary & Minimap Coordinate Transform (M11-T01, M11-T02, M11-T04)", () => {
  it("defines a 12-vertex strictly convex chamfered boundary polygon inside [-520..520]", () => {
    expect(FINITE_CAMPUS_BOUNDS).toEqual({ minX: -520, maxX: 520, minZ: -520, maxZ: 520 });
    expect(FINITE_CAMPUS_WARNING_MARGIN_M).toBe(36);
    expect(FINITE_CAMPUS_POLYGON).toHaveLength(12);

    for (let i = 0; i < FINITE_CAMPUS_POLYGON.length; i++) {
      const [x, z] = FINITE_CAMPUS_POLYGON[i]!;
      expect(x).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minX);
      expect(x).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxX);
      expect(z).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minZ);
      expect(z).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxZ);

      // Strict convexity check (consistent positive cross product)
      const [x1, z1] = FINITE_CAMPUS_POLYGON[(i + 1) % FINITE_CAMPUS_POLYGON.length]!;
      const [x2, z2] = FINITE_CAMPUS_POLYGON[(i + 2) % FINITE_CAMPUS_POLYGON.length]!;
      const cross = (x1 - x) * (z2 - z1) - (z1 - z) * (x2 - x1);
      expect(cross).toBeGreaterThan(0);
    }
  });

  it("classifies inside, warning_band, and outside points accurately with valid in-bounds returnPoint", () => {
    // Deep campus center
    const center = evaluateCampusBoundary(0, 0);
    expect(center.status).toBe("inside");
    expect(center.distanceToEdgeM).toBeCloseTo(520, 3);
    expect(center.returnPoint).toEqual([0, 0]);
    expect(center.warningMessage).toBeNull();

    // Arrival plaza spawn point
    const spawn = evaluateCampusBoundary(224.43, 311.2);
    expect(spawn.status).toBe("inside");
    expect(spawn.distanceToEdgeM).toBeGreaterThan(FINITE_CAMPUS_WARNING_MARGIN_M);
    expect(spawn.warningMessage).toBeNull();

    // Warning band along east edge (20 m inside x = 520)
    const eastWarn = evaluateCampusBoundary(500, 0);
    expect(eastWarn.status).toBe("warning_band");
    expect(eastWarn.distanceToEdgeM).toBeCloseTo(20, 3);
    expect(eastWarn.warningMessage).not.toBeNull();
    expect(evaluateCampusBoundary(eastWarn.returnPoint[0], eastWarn.returnPoint[1]).status).toBe(
      "inside"
    );

    // Outside across edges and outside chamfered corners (e.g. [515, 515] is inside AABB but outside chamfer!)
    const outsideProbes: Array<[number, number]> = [
      [580, 0],
      [-640, 120],
      [0, -600],
      [0, 540],
      [515, 515],
      [-515, -515],
      [9999, -9999],
    ];
    for (const [ox, oz] of outsideProbes) {
      const res = evaluateCampusBoundary(ox, oz);
      expect(res.status, `Point [${ox}, ${oz}] must evaluate as outside`).toBe("outside");
      expect(res.distanceToEdgeM).toBeLessThan(0);
      expect(res.warningMessage).not.toBeNull();

      const [rx, rz] = res.returnPoint;
      expect(rx).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minX);
      expect(rx).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxX);
      expect(rz).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minZ);
      expect(rz).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxZ);
      expect(evaluateCampusBoundary(rx, rz).status).toBe("inside");
    }
  });

  it("round-trips worldToMapNorm and mapNormToWorld with sub-millimeter precision across campus", () => {
    const samples: Array<[number, number]> = [
      [-520, -520],
      [0, 0],
      [520, 520],
      [224.43, 311.2],
      [-501.935, 452.984],
      [355.983, -418.778],
      [-153.457, -133.596],
    ];
    for (const [x, z] of samples) {
      const norm = worldToMapNorm(x, z);
      expect(norm.u).toBeGreaterThanOrEqual(0);
      expect(norm.u).toBeLessThanOrEqual(1);
      expect(norm.v).toBeGreaterThanOrEqual(0);
      expect(norm.v).toBeLessThanOrEqual(1);

      const [xBack, zBack] = mapNormToWorld(norm.u, norm.v);
      expect(Math.abs(xBack - x)).toBeLessThan(1e-6);
      expect(Math.abs(zBack - z)).toBeLessThan(1e-6);
    }

    expect(worldToMapNorm(-520, -520)).toEqual({ u: 0, v: 0 });
    expect(worldToMapNorm(0, 0)).toEqual({ u: 0.5, v: 0.5 });
    expect(worldToMapNorm(520, 520)).toEqual({ u: 1, v: 1 });
  });
});

describe("Deterministic ChunkStreamer Lifecycle (M14, M11-T01)", () => {
  it("deduplicates tile IDs, enforces finite campus bounds, and guarantees zero duplicate IDs across all states", () => {
    const world = getH12World();
    const outOfBoundsTile: WorldTile = {
      tileId: "tile_99_99",
      gridX: 99,
      gridZ: 99,
      boundsLocalMeters: { minX: 12672, maxX: 12800, minZ: 12672, maxZ: 12800 },
      buildingIds: [],
      roadIds: [],
      treeCount: 0,
    };
    const duplicateTile = world.tiles[0]!;

    const streamer = new ChunkStreamer([...world.tiles, duplicateTile, outOfBoundsTile], {
      maxConcurrentLoads: 4,
    });

    const stats = streamer.getStats();
    expect(stats.duplicateTilesIgnored).toBe(1);
    expect(stats.rejectedOutOfBoundsTiles).toBe(1);
    expect(streamer.getChunk("tile_99_99")).toBeUndefined();

    const allIds = streamer.getAllTileIds();
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds.length).toBe(world.tiles.length);

    // Out-of-bounds player coordinates clamp cleanly within FINITE_CAMPUS_BOUNDS
    const clampedStep = streamer.update(2500, -4000);
    expect(clampedStep.clampedPosition[0]).toBeLessThanOrEqual(FINITE_CAMPUS_BOUNDS.maxX);
    expect(clampedStep.clampedPosition[1]).toBeGreaterThanOrEqual(FINITE_CAMPUS_BOUNDS.minZ);
    expect(clampedStep.startedLoading.length).toBeLessThanOrEqual(4);

    // Sum of all disjoint state buckets equals totalChunks (no tile can exist in 2 states)
    const afterStats = streamer.getStats();
    expect(afterStats.queued + afterStats.loading + afterStats.ready + afterStats.unloaded).toBe(
      afterStats.totalChunks
    );
  });

  it("keeps near-field chunks (radius <= 1) resident and cancels stale queued/loading requests on rapid jump (M14-T02, M14-T03)", () => {
    const world = getH12World();
    const streamer = new ChunkStreamer(world.tiles, {
      nearFieldRadiusTiles: 1,
      loadRadiusTiles: 2,
      unloadRadiusTiles: 3,
      maxConcurrentLoads: 4,
    });

    // Spawn near NUST Central Library [224.43, 311.2] -> tile_1_2
    const step1 = streamer.update(224.43, 311.2);
    expect(step1.playerTileId).toBe("tile_1_2");
    expect(step1.startedLoading.length).toBeGreaterThan(0);

    // Capture in-flight loading chunks and their generations before jumping across campus
    const inFlightBeforeJump = streamer
      .getChunksByState("loading")
      .map((c) => ({ tileId: c.tileId, gen: c.requestGeneration }));
    expect(inFlightBeforeJump.length).toBeGreaterThan(0);

    // Rapid teleport to opposite northwest quadrant (ASAB / SADA area [-380, -380] -> tile_-3_-3)
    const jumpStep = streamer.update(-380, -380);
    expect(jumpStep.playerTileId).toBe("tile_-3_-3");
    expect(jumpStep.cancelled.length).toBeGreaterThan(0);

    // Every previously in-flight SE tile must be cancelled, unloaded, and reject stale completions
    for (const stale of inFlightBeforeJump) {
      expect(jumpStep.cancelled).toContain(stale.tileId);
      expect(streamer.getChunkState(stale.tileId)).toBe("unloaded");
      expect(streamer.completeLoad(stale.tileId, stale.gen)).toBe(false);
      expect(streamer.getChunkState(stale.tileId)).toBe("unloaded");
    }

    // Pump loading queue until all near-field (radius <= 1) chunks around [-380, -380] are ready
    for (let i = 0; i < 6; i++) {
      streamer.flushLoadingQueue();
      streamer.update(-380, -380);
    }
    const nearFieldIds = streamer.getNearFieldTileIds();
    expect(nearFieldIds.length).toBeGreaterThan(0);
    const stableStep = streamer.update(-370, -375);
    for (const nfId of nearFieldIds) {
      expect(streamer.getChunkState(nfId)).toBe("ready");
      expect(stableStep.residentNearField).toContain(nfId);
    }
  });

  it("preserves pinned mission entities across chunk unload while evicting unpinned ambient entities (M14-T04)", () => {
    const world = getH12World();
    const streamer = new ChunkStreamer(world.tiles, {
      nearFieldRadiusTiles: 1,
      loadRadiusTiles: 2,
      unloadRadiusTiles: 2,
      maxConcurrentLoads: 8,
    });

    // Load chunks around spawn tile_1_2
    for (let i = 0; i < 4; i++) {
      streamer.update(224.43, 311.2);
      streamer.flushLoadingQueue();
    }
    expect(streamer.getChunkState("tile_1_2")).toBe("ready");

    // Attach an ambient pedestrian (unpinned) and an active mission NPC (pinned) to tile_1_2
    streamer.attachEntityToChunk("tile_1_2", "ambient_student_07");
    streamer.pinEntity("npc_bilal", "tile_1_2");
    expect(streamer.pinnedEntityIds).toEqual(["npc_bilal"]);
    expect(streamer.isEntityPinned("npc_bilal")).toBe(true);
    expect(streamer.shouldEvictEntityOnUnload("npc_bilal")).toBe(false);
    expect(streamer.shouldEvictEntityOnUnload("ambient_student_07")).toBe(true);

    // Move far across campus so tile_1_2 unloads
    const unloadStep = streamer.update(-420, -420);
    expect(unloadStep.unloaded).toContain("tile_1_2");
    expect(streamer.getChunkState("tile_1_2")).toBe("unloaded");

    // Ambient student is evicted; pinned mission NPC survives chunk unload
    expect(unloadStep.evictedEntityIds).toContain("ambient_student_07");
    expect(unloadStep.preservedPinnedEntityIds).toContain("npc_bilal");
    expect(streamer.pinnedEntityIds).toEqual(["npc_bilal"]);
    expect(streamer.getActiveEntityIds()).toContain("npc_bilal");
    expect(streamer.getActiveEntityIds()).not.toContain("ambient_student_07");

    // Unpinning cleans up once mission completes
    expect(streamer.unpinEntity("npc_bilal")).toBe(true);
    expect(streamer.pinnedEntityIds).toEqual([]);
  });
});
