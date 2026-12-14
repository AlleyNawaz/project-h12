import type { BBox2D, WorldTile } from "./schema";
import { FINITE_CAMPUS_BOUNDS } from "./landmarks";

export type ChunkLoadState = "queued" | "loading" | "ready" | "unloaded";

export interface ChunkRecord {
  readonly tileId: string;
  readonly gridX: number;
  readonly gridZ: number;
  readonly boundsLocalMeters: Readonly<BBox2D>;
  state: ChunkLoadState;
  /** Monotonic generation incremented on every load start or cancellation to reject stale callbacks. */
  requestGeneration: number;
  /** Last computed Chebyshev tile distance from the player's current tile. */
  chebyshevDistance: number;
  /** Monotonic update tick counter when this chunk last transitioned or was visited. */
  lastTouchedTick: number;
  readonly buildingIds: readonly string[];
  readonly roadIds: readonly string[];
  readonly treeCount: number;
}

export interface ChunkStreamerOptions {
  /** World tile edge length in meters (default: 128). */
  tileSizeM?: number;
  /** Near-field Chebyshev radius kept resident around the player (default: 1 => 3x3 tiles). */
  nearFieldRadiusTiles?: number;
  /** Active streaming Chebyshev radius queued/loaded around the player (default: 2 => 5x5 tiles). */
  loadRadiusTiles?: number;
  /** Unload hysteresis Chebyshev radius; chunks strictly farther than this unload (default: 3). */
  unloadRadiusTiles?: number;
  /** Maximum chunks concurrently in "loading" state (default: 4). */
  maxConcurrentLoads?: number;
  /** Finite playable campus bounds enforced by the streamer (default: FINITE_CAMPUS_BOUNDS). */
  bounds?: Readonly<BBox2D>;
}

export interface ChunkUpdateResult {
  readonly tick: number;
  readonly playerTileId: string;
  readonly playerGrid: readonly [number, number];
  readonly clampedPosition: readonly [number, number];
  readonly queued: readonly string[];
  readonly startedLoading: readonly string[];
  readonly cancelled: readonly string[];
  readonly unloaded: readonly string[];
  readonly residentNearField: readonly string[];
  readonly pinnedEntityIds: readonly string[];
  readonly evictedEntityIds: readonly string[];
  readonly preservedPinnedEntityIds: readonly string[];
}

export interface ChunkStreamerStats {
  readonly totalChunks: number;
  readonly queued: number;
  readonly loading: number;
  readonly ready: number;
  readonly unloaded: number;
  readonly cancelledRequests: number;
  readonly completedLoads: number;
  readonly failedLoads: number;
  readonly unloadCount: number;
  readonly duplicateTilesIgnored: number;
  readonly rejectedOutOfBoundsTiles: number;
  readonly pinnedEntityCount: number;
}

function tileIntersectsBounds(tileBounds: BBox2D, worldBounds: Readonly<BBox2D>): boolean {
  return (
    tileBounds.maxX >= worldBounds.minX &&
    tileBounds.minX <= worldBounds.maxX &&
    tileBounds.maxZ >= worldBounds.minZ &&
    tileBounds.minZ <= worldBounds.maxZ
  );
}

function clampToBounds(
  x: number,
  z: number,
  bounds: Readonly<BBox2D>
): readonly [number, number] {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeZ = Number.isFinite(z) ? z : 0;
  // Pull slightly inside maxX/maxZ when exactly on the far boundary so floor(coord/tileSize) stays in-grid
  const maxSafeX = Math.max(bounds.minX, bounds.maxX - 1e-6);
  const maxSafeZ = Math.max(bounds.minZ, bounds.maxZ - 1e-6);
  return [
    Math.max(bounds.minX, Math.min(maxSafeX, safeX)),
    Math.max(bounds.minZ, Math.min(maxSafeZ, safeZ)),
  ];
}

/**
 * Pure TypeScript deterministic spatial chunk streaming state machine (M14, M11-T01).
 *
 * Guarantees:
 * - Zero duplicate chunk IDs across all lifecycle states ("queued" | "loading" | "ready" | "unloaded").
 * - Strict finite campus bounds enforcement (rejects out-of-bounds tiles and clamps queries).
 * - Immediate cancellation of stale queued/loading requests on rapid player jumps (M14-T03).
 * - Guaranteed near-field residency for tiles within radius <= 1 of the player (M14-T02).
 * - Mission entity pinning via `pinnedEntityIds` so active mission NPCs survive chunk unload (M14-T04).
 */
export class ChunkStreamer {
  readonly tileSizeM: number;
  readonly nearFieldRadiusTiles: number;
  readonly loadRadiusTiles: number;
  readonly unloadRadiusTiles: number;
  readonly maxConcurrentLoads: number;
  readonly bounds: Readonly<BBox2D>;

  private readonly chunks = new Map<string, ChunkRecord>();
  private readonly pinnedEntities = new Set<string>();
  private readonly chunkEntities = new Map<string, Set<string>>();
  private readonly survivingPinnedEntities = new Set<string>();

  private tickCounter = 0;
  private lastPlayerGrid: readonly [number, number] = [0, 0];
  private cancelledRequests = 0;
  private completedLoads = 0;
  private failedLoads = 0;
  private unloadCount = 0;
  private duplicateTilesIgnored = 0;
  private rejectedOutOfBoundsTiles = 0;

  constructor(tiles: readonly WorldTile[], options: ChunkStreamerOptions = {}) {
    this.tileSizeM = Math.max(16, options.tileSizeM ?? 128);
    this.nearFieldRadiusTiles = Math.max(1, Math.floor(options.nearFieldRadiusTiles ?? 1));
    this.loadRadiusTiles = Math.max(
      this.nearFieldRadiusTiles,
      Math.floor(options.loadRadiusTiles ?? 2)
    );
    this.unloadRadiusTiles = Math.max(
      this.loadRadiusTiles,
      Math.floor(options.unloadRadiusTiles ?? 3)
    );
    this.maxConcurrentLoads = Math.max(1, Math.floor(options.maxConcurrentLoads ?? 4));
    this.bounds = Object.freeze({ ...(options.bounds ?? FINITE_CAMPUS_BOUNDS) });

    for (const tile of tiles) {
      if (!tileIntersectsBounds(tile.boundsLocalMeters, this.bounds)) {
        this.rejectedOutOfBoundsTiles += 1;
        continue;
      }
      if (this.chunks.has(tile.tileId)) {
        this.duplicateTilesIgnored += 1;
        continue;
      }
      this.chunks.set(tile.tileId, {
        tileId: tile.tileId,
        gridX: tile.gridX,
        gridZ: tile.gridZ,
        boundsLocalMeters: Object.freeze({ ...tile.boundsLocalMeters }),
        state: "unloaded",
        requestGeneration: 0,
        chebyshevDistance: Infinity,
        lastTouchedTick: 0,
        buildingIds: Object.freeze([...tile.buildingIds]),
        roadIds: Object.freeze([...tile.roadIds]),
        treeCount: tile.treeCount,
      });
    }
  }

  /** Sorted deterministic list of currently pinned entity IDs that survive chunk unload (M14-T04). */
  get pinnedEntityIds(): readonly string[] {
    return Array.from(this.pinnedEntities).sort();
  }

  /** Pin an active mission NPC or quest entity so it survives chunk unload (M14-T04). */
  pinEntity(entityId: string, tileId?: string): void {
    const trimmed = entityId.trim();
    if (!trimmed) return;
    this.pinnedEntities.add(trimmed);
    this.survivingPinnedEntities.add(trimmed);
    if (tileId) {
      this.attachEntityToChunk(tileId, trimmed);
    }
  }

  /** Unpin an entity once its mission or protected interaction concludes. */
  unpinEntity(entityId: string): boolean {
    const removed = this.pinnedEntities.delete(entityId);
    this.survivingPinnedEntities.delete(entityId);
    return removed;
  }

  isEntityPinned(entityId: string): boolean {
    return this.pinnedEntities.has(entityId);
  }

  /** Returns false for pinned mission entities (must survive chunk unload), true for unpinned entities. */
  shouldEvictEntityOnUnload(entityId: string): boolean {
    return !this.pinnedEntities.has(entityId);
  }

  /** Associates a spawned entity (ambient or mission NPC) with a specific spatial chunk. */
  attachEntityToChunk(tileId: string, entityId: string): void {
    if (!this.chunks.has(tileId)) return;
    let bucket = this.chunkEntities.get(tileId);
    if (!bucket) {
      bucket = new Set<string>();
      this.chunkEntities.set(tileId, bucket);
    }
    bucket.add(entityId);
  }

  detachEntityFromChunk(tileId: string, entityId: string): boolean {
    const bucket = this.chunkEntities.get(tileId);
    if (!bucket) return false;
    return bucket.delete(entityId);
  }

  /** Returns all currently active entity IDs across loaded chunks plus all surviving pinned mission entities. */
  getActiveEntityIds(): readonly string[] {
    const active = new Set<string>(this.survivingPinnedEntities);
    for (const [tileId, entities] of this.chunkEntities.entries()) {
      const chunk = this.chunks.get(tileId);
      if (chunk && chunk.state !== "unloaded") {
        for (const id of entities) active.add(id);
      } else {
        for (const id of entities) {
          if (this.pinnedEntities.has(id)) {
            active.add(id);
          }
        }
      }
    }
    return Array.from(active).sort();
  }

  /** Returns all registered in-bounds tile IDs (guaranteed duplicate-free). */
  getAllTileIds(): readonly string[] {
    return Array.from(this.chunks.keys()).sort();
  }

  getChunk(tileId: string): Readonly<ChunkRecord> | undefined {
    return this.chunks.get(tileId);
  }

  getChunkState(tileId: string): ChunkLoadState | undefined {
    return this.chunks.get(tileId)?.state;
  }

  getChunksByState(state: ChunkLoadState): readonly Readonly<ChunkRecord>[] {
    const out: ChunkRecord[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.state === state) out.push(chunk);
    }
    out.sort((a, b) => a.tileId.localeCompare(b.tileId));
    return out;
  }

  /**
   * Advances the chunk streaming state machine for a player world position (x, z):
   * 1. Enforces finite campus bounds by clamping (x, z) inside `this.bounds`.
   * 2. Immediately cancels stale "queued" or "loading" chunks that moved beyond `loadRadiusTiles`.
   * 3. Unloads "ready" chunks beyond `unloadRadiusTiles` while preserving all `pinnedEntityIds`.
   * 4. Queues unloaded chunks within `loadRadiusTiles` (near-field radius <= 1 first) and promotes
   *    up to `maxConcurrentLoads` into "loading".
   */
  update(playerX: number, playerZ: number): ChunkUpdateResult {
    this.tickCounter += 1;
    const clampedPosition = clampToBounds(playerX, playerZ, this.bounds);
    const gridX = Math.floor(clampedPosition[0] / this.tileSizeM);
    const gridZ = Math.floor(clampedPosition[1] / this.tileSizeM);
    this.lastPlayerGrid = [gridX, gridZ];
    const playerTileId = `tile_${gridX}_${gridZ}`;

    const cancelled: string[] = [];
    const unloaded: string[] = [];
    const queued: string[] = [];
    const startedLoading: string[] = [];
    const evictedEntityIds: string[] = [];
    const preservedPinnedEntityIds: string[] = [];

    // Recompute Chebyshev distances and handle cancellation + unloading first
    for (const chunk of this.chunks.values()) {
      const dist = Math.max(Math.abs(chunk.gridX - gridX), Math.abs(chunk.gridZ - gridZ));
      chunk.chebyshevDistance = dist;

      // Cancel stale queued or in-flight loading requests outside active load radius (M14-T03)
      if ((chunk.state === "queued" || chunk.state === "loading") && dist > this.loadRadiusTiles) {
        chunk.state = "unloaded";
        chunk.requestGeneration += 1;
        chunk.lastTouchedTick = this.tickCounter;
        this.cancelledRequests += 1;
        cancelled.push(chunk.tileId);
        continue;
      }

      // Unload distant ready chunks beyond unload hysteresis radius, preserving pinned mission NPCs (M14-T04)
      if (chunk.state === "ready" && dist > this.unloadRadiusTiles) {
        chunk.state = "unloaded";
        chunk.requestGeneration += 1;
        chunk.lastTouchedTick = this.tickCounter;
        this.unloadCount += 1;
        unloaded.push(chunk.tileId);

        const attached = this.chunkEntities.get(chunk.tileId);
        if (attached) {
          for (const entityId of Array.from(attached).sort()) {
            if (this.pinnedEntities.has(entityId)) {
              this.survivingPinnedEntities.add(entityId);
              preservedPinnedEntityIds.push(entityId);
            } else {
              attached.delete(entityId);
              evictedEntityIds.push(entityId);
            }
          }
        }
      }
    }

    // Queue all unloaded chunks within active load radius (prioritizing near-field radius <= 1)
    const candidatesToQueue: ChunkRecord[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.state === "unloaded" && chunk.chebyshevDistance <= this.loadRadiusTiles) {
        candidatesToQueue.push(chunk);
      }
    }
    candidatesToQueue.sort((a, b) => {
      const aNear = a.chebyshevDistance <= this.nearFieldRadiusTiles ? 0 : 1;
      const bNear = b.chebyshevDistance <= this.nearFieldRadiusTiles ? 0 : 1;
      if (aNear !== bNear) return aNear - bNear;
      if (a.chebyshevDistance !== b.chebyshevDistance) {
        return a.chebyshevDistance - b.chebyshevDistance;
      }
      return a.tileId.localeCompare(b.tileId);
    });

    for (const chunk of candidatesToQueue) {
      chunk.state = "queued";
      chunk.lastTouchedTick = this.tickCounter;
      queued.push(chunk.tileId);
    }

    // Promote queued chunks into loading up to maxConcurrentLoads (near-field first)
    let activeLoadingCount = 0;
    const queuedChunks: ChunkRecord[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.state === "loading") activeLoadingCount += 1;
      else if (chunk.state === "queued") queuedChunks.push(chunk);
    }

    queuedChunks.sort((a, b) => {
      const aNear = a.chebyshevDistance <= this.nearFieldRadiusTiles ? 0 : 1;
      const bNear = b.chebyshevDistance <= this.nearFieldRadiusTiles ? 0 : 1;
      if (aNear !== bNear) return aNear - bNear;
      if (a.chebyshevDistance !== b.chebyshevDistance) {
        return a.chebyshevDistance - b.chebyshevDistance;
      }
      return a.tileId.localeCompare(b.tileId);
    });

    for (const chunk of queuedChunks) {
      if (activeLoadingCount >= this.maxConcurrentLoads) break;
      chunk.state = "loading";
      chunk.requestGeneration += 1;
      chunk.lastTouchedTick = this.tickCounter;
      activeLoadingCount += 1;
      startedLoading.push(chunk.tileId);
    }

    const residentNearField: string[] = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.state === "ready" && chunk.chebyshevDistance <= this.nearFieldRadiusTiles) {
        residentNearField.push(chunk.tileId);
      }
    }

    cancelled.sort();
    unloaded.sort();
    residentNearField.sort();
    evictedEntityIds.sort();
    preservedPinnedEntityIds.sort();

    return {
      tick: this.tickCounter,
      playerTileId,
      playerGrid: [gridX, gridZ],
      clampedPosition,
      queued,
      startedLoading,
      cancelled,
      unloaded,
      residentNearField,
      pinnedEntityIds: this.pinnedEntityIds,
      evictedEntityIds,
      preservedPinnedEntityIds,
    };
  }

  /**
   * Marks an in-flight chunk load as ready. Rejects stale completions whose generation does not match
   * or chunks that were already cancelled/unloaded (M14-T03).
   */
  completeLoad(tileId: string, expectedGeneration?: number): boolean {
    const chunk = this.chunks.get(tileId);
    if (!chunk || chunk.state !== "loading") return false;
    if (expectedGeneration !== undefined && chunk.requestGeneration !== expectedGeneration) {
      return false;
    }
    chunk.state = "ready";
    chunk.lastTouchedTick = this.tickCounter;
    this.completedLoads += 1;
    return true;
  }

  /**
   * Marks an in-flight chunk load as failed and transitions it cleanly back to "unloaded".
   * Ignores stale failure callbacks from cancelled generations.
   */
  failLoad(tileId: string, expectedGeneration?: number): boolean {
    const chunk = this.chunks.get(tileId);
    if (!chunk || chunk.state !== "loading") return false;
    if (expectedGeneration !== undefined && chunk.requestGeneration !== expectedGeneration) {
      return false;
    }
    chunk.state = "unloaded";
    chunk.requestGeneration += 1;
    chunk.lastTouchedTick = this.tickCounter;
    this.failedLoads += 1;
    return true;
  }

  /** Synchronously completes all currently "loading" chunks in deterministic order. */
  flushLoadingQueue(): readonly string[] {
    const completed: string[] = [];
    const loading = this.getChunksByState("loading");
    for (const chunk of loading) {
      if (this.completeLoad(chunk.tileId, chunk.requestGeneration)) {
        completed.push(chunk.tileId);
      }
    }
    return completed;
  }

  /** Returns all tile IDs inside the player's current near-field ring (radius <= nearFieldRadiusTiles). */
  getNearFieldTileIds(): readonly string[] {
    const [gx, gz] = this.lastPlayerGrid;
    const out: string[] = [];
    for (const chunk of this.chunks.values()) {
      const dist = Math.max(Math.abs(chunk.gridX - gx), Math.abs(chunk.gridZ - gz));
      if (dist <= this.nearFieldRadiusTiles) {
        out.push(chunk.tileId);
      }
    }
    return out.sort();
  }

  getStats(): ChunkStreamerStats {
    let queued = 0;
    let loading = 0;
    let ready = 0;
    let unloaded = 0;
    for (const chunk of this.chunks.values()) {
      if (chunk.state === "queued") queued += 1;
      else if (chunk.state === "loading") loading += 1;
      else if (chunk.state === "ready") ready += 1;
      else unloaded += 1;
    }
    return {
      totalChunks: this.chunks.size,
      queued,
      loading,
      ready,
      unloaded,
      cancelledRequests: this.cancelledRequests,
      completedLoads: this.completedLoads,
      failedLoads: this.failedLoads,
      unloadCount: this.unloadCount,
      duplicateTilesIgnored: this.duplicateTilesIgnored,
      rejectedOutOfBoundsTiles: this.rejectedOutOfBoundsTiles,
      pinnedEntityCount: this.pinnedEntities.size,
    };
  }
}
