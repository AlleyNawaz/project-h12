import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export interface CloneNormalizedGlbOptions {
  targetHeightM?: number;
  targetLengthM?: number;
  anchorBottom?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

export interface PbrTextureSet {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
}

export type AssetLoadErrorKind =
  | "network"
  | "http_status"
  | "html_fallback"
  | "invalid_glb_header"
  | "decode"
  | "invalid_asset"
  | "cancelled";

export interface AssetLoadErrorOptions {
  status?: number;
  contentType?: string | null;
  cause?: unknown;
}

export class AssetLoadError extends Error {
  readonly kind: AssetLoadErrorKind;
  readonly url: string;
  readonly status?: number;
  readonly contentType?: string;

  constructor(
    kind: AssetLoadErrorKind,
    url: string,
    message: string,
    options?: AssetLoadErrorOptions
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AssetLoadError";
    this.kind = kind;
    this.url = url;
    if (options?.status !== undefined) {
      this.status = options.status;
    }
    if (options?.contentType !== undefined && options.contentType !== null) {
      this.contentType = options.contentType;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface AssetLoadRecord {
  readonly url: string;
  readonly generation: number;
  readonly attempts: number;
  readonly status: "loading" | "ready" | "failed";
  readonly startedAtMs: number;
  readonly finishedAtMs: number | null;
  readonly byteLength: number | null;
  readonly contentType: string | null;
  readonly errorKind: AssetLoadErrorKind | null;
  readonly errorMessage: string | null;
}

export interface AssetLoadSummary {
  total: number;
  loading: number;
  ready: number;
  failed: number;
  failedRecords: readonly AssetLoadRecord[];
}

export interface GlbFetchResponseLike {
  ok: boolean;
  status: number;
  statusText?: string;
  headers?: { get(name: string): string | null } | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type GlbFetchFn = (url: string) => Promise<GlbFetchResponseLike>;

export interface GlbParsedResult {
  scene: THREE.Group;
  animations?: THREE.AnimationClip[];
}

export type GlbParserFn = (
  buffer: ArrayBuffer,
  resourcePath: string,
  url: string
) => Promise<GlbParsedResult>;

const DEFAULT_GLB_RETRY_DELAYS_MS: readonly number[] = [150, 350];
const GLB_MIN_BYTE_LENGTH = 20;
const GLB_MAGIC_BYTES: readonly [number, number, number, number] = [0x67, 0x6c, 0x54, 0x46]; // "glTF"

let gltfLoader: GLTFLoader | null = null;
let textureLoader: THREE.TextureLoader | null = null;
let hdrLoader: HDRLoader | null = null;

let glbFetchOverride: GlbFetchFn | null = null;
let glbParserOverride: GlbParserFn | null = null;
let glbRetryDelaysOverride: readonly number[] | null = null;

const glbTemplateCache = new Map<string, Promise<THREE.Group>>();
const glbEntryTokens = new Map<string, symbol>();
const resolvedGlbTemplates = new Set<THREE.Group>();
const resolvedGlbTemplatesByUrl = new Map<string, THREE.Group>();
const assetLoadRecords = new Map<string, AssetLoadRecord>();
const generationCancelListeners = new Set<() => void>();

const rawTextureCache = new Map<string, Promise<THREE.Texture | null>>();
const resolvedRawTextures = new Set<THREE.Texture>();

const pbrSetCache = new Map<string, Promise<PbrTextureSet>>();
const resolvedPbrTextures = new Set<THREE.Texture>();

const hdriCache = new Map<string, Promise<THREE.DataTexture>>();
const resolvedHdriTextures = new Set<THREE.DataTexture>();

let cacheGeneration = 0;

/**
 * Inject a custom fetch implementation for deterministic GLB loader unit tests.
 * Pass `null` to restore default runtime `fetch`.
 */
export function setGlbFetchForTests(fn: GlbFetchFn | null): void {
  glbFetchOverride = fn;
}

/**
 * Inject a custom GLB buffer parser for deterministic Node unit tests.
 * Pass `null` to restore default `GLTFLoader.parseAsync`.
 */
export function setGlbParserForTests(fn: GlbParserFn | null): void {
  glbParserOverride = fn;
}

/**
 * Configure retry backoff delays (ms) for deterministic fast unit tests.
 * Pass `null` to restore the default `[150, 350]` ms schedule.
 */
export function setGlbRetryDelaysForTests(delaysMs: readonly number[] | null): void {
  glbRetryDelaysOverride = delaysMs ? [...delaysMs] : null;
}

function getGltfLoader(): GLTFLoader {
  if (!gltfLoader) {
    gltfLoader = new GLTFLoader();
  }
  return gltfLoader;
}

function getTextureLoader(): THREE.TextureLoader {
  if (!textureLoader) {
    textureLoader = new THREE.TextureLoader();
  }
  return textureLoader;
}

function getHdrLoader(): HDRLoader {
  if (!hdrLoader) {
    // HDRLoader is the non-deprecated Three.js r180+ successor to RGBELoader (identical RGBE parser, zero console warnings).
    hdrLoader = new HDRLoader();
  }
  return hdrLoader;
}

function isBrowserEnv(): boolean {
  return typeof window !== "undefined";
}

function disposeObjectResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) {
      geometries.add(obj.geometry);
    }
    const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of matList) {
      if (!mat) continue;
      materials.add(mat);
      collectMaterialTextures(mat, textures);
    }
  });

  for (const tex of textures) {
    tex.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
  for (const geo of geometries) {
    geo.dispose();
  }
}

function collectMaterialTextures(mat: THREE.Material, out: Set<THREE.Texture>): void {
  if (
    mat instanceof THREE.MeshStandardMaterial ||
    mat instanceof THREE.MeshPhysicalMaterial
  ) {
    const candidates: Array<THREE.Texture | null> = [
      mat.map,
      mat.normalMap,
      mat.roughnessMap,
      mat.metalnessMap,
      mat.aoMap,
      mat.emissiveMap,
      mat.alphaMap,
      mat.bumpMap,
      mat.displacementMap,
      mat.lightMap,
    ];
    for (const tex of candidates) {
      if (tex) out.add(tex);
    }
  } else if (mat instanceof THREE.MeshBasicMaterial) {
    if (mat.map) out.add(mat.map);
    if (mat.alphaMap) out.add(mat.alphaMap);
  }
}

function updateSkeletons(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.SkinnedMesh) {
      obj.skeleton.update();
    }
  });
}

function isPreservedGlossMaterial(materialName: string): boolean {
  const lower = materialName.toLowerCase();
  return (
    lower.includes("glass") ||
    lower.includes("window") ||
    lower.includes("chrome") ||
    lower.includes("metal") ||
    lower.includes("gold") ||
    lower.includes("silver") ||
    lower.includes("earring") ||
    lower.includes("pole") ||
    lower.includes("lamp") ||
    lower.includes("bulb") ||
    lower.includes("mirror")
  );
}

function normalizeMaterialForClone(
  source: THREE.Material,
  publicUrl: string
): THREE.Material {
  const cloned = source.clone();
  const isVehicle = publicUrl.includes("/vehicles/");
  if (isVehicle) {
    // Keep vehicle metallic/clearcoat properties intact.
    return cloned;
  }

  if (
    cloned instanceof THREE.MeshStandardMaterial ||
    cloned instanceof THREE.MeshPhysicalMaterial
  ) {
    const matName = cloned.name ?? "";
    const keepGloss = isPreservedGlossMaterial(matName);

    if (!keepGloss) {
      // Clamp overly glossy roughness (< 0.15 -> >= 0.55) on matte surfaces.
      if (cloned.roughness < 0.15) {
        cloned.roughness = 0.55;
      }

      // Quaternius FBX->GLB exports bake metalness ~0.4 & roughness ~0.27-0.42 on skin, cloth, foliage, and wood.
      // Soften those non-metallic organic materials so they read naturally under HDRI IBL.
      const isNature = publicUrl.includes("/nature/");
      const isCharacter = publicUrl.includes("/characters/");
      const isArchitectureOrBench =
        publicUrl.includes("/architecture/") || publicUrl.includes("/bench_");

      if (isNature) {
        cloned.roughness = Math.max(cloned.roughness, 0.72);
        if (cloned.metalness > 0.08 && cloned.metalness <= 0.45) {
          cloned.metalness = 0.04;
        }
      } else if (isCharacter) {
        cloned.roughness = Math.max(cloned.roughness, 0.62);
        if (cloned.metalness > 0.1 && cloned.metalness <= 0.45) {
          cloned.metalness = 0.06;
        }
      } else if (isArchitectureOrBench) {
        cloned.roughness = Math.max(cloned.roughness, 0.68);
        if (cloned.metalness > 0.1 && cloned.metalness <= 0.45) {
          cloned.metalness = 0.06;
        }
      }
    }
  }

  return cloned;
}

function formatErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.length > 0) {
    return err.message;
  }
  return String(err);
}

function looksLikeHtmlPayload(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  let offset = 0;
  // Skip optional UTF-8 BOM (EF BB BF)
  if (
    bytes.byteLength >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    offset = 3;
  }
  // Skip leading ASCII whitespace
  while (offset < bytes.byteLength && offset < 64) {
    const b = bytes[offset];
    if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) {
      offset += 1;
    } else {
      break;
    }
  }
  if (offset >= bytes.byteLength) return false;
  if (bytes[offset] === 0x3c) {
    // Starts with '<' (covers <!DOCTYPE, <html, <head, etc.)
    return true;
  }
  const sampleLen = Math.min(32, bytes.byteLength - offset);
  let ascii = "";
  for (let i = 0; i < sampleLen; i += 1) {
    const code = bytes[offset + i];
    if (code !== undefined) {
      ascii += String.fromCharCode(code);
    }
  }
  const lower = ascii.toLowerCase();
  return lower.startsWith("<!doctype") || lower.startsWith("<html");
}

/**
 * Validate a binary GLB payload before passing it to `GLTFLoader`.
 * Detects HTML-as-GLB SPA/404 fallbacks, rejected text/JSON content-types,
 * truncated payloads (< 20 bytes), and non-`glTF` magic headers.
 */
export function validateGlbBuffer(
  buffer: ArrayBuffer,
  url: string,
  contentType?: string | null
): void {
  const normalizedCt = (contentType ?? "").trim().toLowerCase();
  const bytes = new Uint8Array(buffer);

  const isHtmlContentType =
    normalizedCt.includes("text/html") || normalizedCt.includes("application/xhtml+xml");
  if (isHtmlContentType || looksLikeHtmlPayload(bytes)) {
    throw new AssetLoadError(
      "html_fallback",
      url,
      `Expected binary GLB for "${url}" but received an HTML fallback payload${
        contentType ? ` (Content-Type: ${contentType})` : ""
      }.`,
      { contentType }
    );
  }

  const isDisallowedTextContentType =
    normalizedCt.includes("text/plain") || normalizedCt.includes("application/json");
  if (isDisallowedTextContentType) {
    throw new AssetLoadError(
      "invalid_glb_header",
      url,
      `Expected binary GLB for "${url}" but received non-binary Content-Type "${contentType}".`,
      { contentType }
    );
  }

  if (buffer.byteLength < GLB_MIN_BYTE_LENGTH) {
    throw new AssetLoadError(
      "invalid_glb_header",
      url,
      `GLB payload for "${url}" is truncated (${buffer.byteLength} bytes; minimum ${GLB_MIN_BYTE_LENGTH}).`,
      { contentType }
    );
  }

  const hasValidMagic =
    bytes[0] === GLB_MAGIC_BYTES[0] &&
    bytes[1] === GLB_MAGIC_BYTES[1] &&
    bytes[2] === GLB_MAGIC_BYTES[2] &&
    bytes[3] === GLB_MAGIC_BYTES[3];

  if (!hasValidMagic) {
    const hexMagic = Array.from(bytes.subarray(0, 4))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join(" ");
    throw new AssetLoadError(
      "invalid_glb_header",
      url,
      `Invalid GLB magic header for "${url}" (got 0x[${hexMagic}], expected ASCII "glTF").`,
      { contentType }
    );
  }
}

function isFiniteVector3(v: THREE.Vector3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function validateParsedGlbScene(root: THREE.Object3D, url: string): void {
  let meshCount = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount += 1;
    }
  });

  if (meshCount === 0) {
    throw new AssetLoadError(
      "invalid_asset",
      url,
      `Parsed GLB scene for "${url}" contains no renderable THREE.Mesh nodes.`
    );
  }

  root.updateMatrixWorld(true);
  updateSkeletons(root);

  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty() || !isFiniteVector3(box.min) || !isFiniteVector3(box.max)) {
    throw new AssetLoadError(
      "invalid_asset",
      url,
      `Parsed GLB scene for "${url}" has empty or non-finite bounding box.`
    );
  }

  const size = new THREE.Vector3();
  box.getSize(size);
  if (!isFiniteVector3(size) || size.lengthSq() <= 1e-10) {
    throw new AssetLoadError(
      "invalid_asset",
      url,
      `Parsed GLB scene for "${url}" has degenerate zero bounding size.`
    );
  }
}

function isRetryableAssetError(err: AssetLoadError): boolean {
  if (err.kind === "network") return true;
  if (err.kind === "http_status") {
    return err.status !== undefined && err.status >= 500 && err.status < 600;
  }
  return false;
}

function sleepWithGenerationCancel(ms: number, gen: number): Promise<void> {
  if (ms <= 0 || gen !== cacheGeneration) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      generationCancelListeners.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    generationCancelListeners.add(finish);
  });
}

function deriveResourcePath(publicUrl: string): string {
  const slashIdx = publicUrl.lastIndexOf("/");
  return slashIdx >= 0 ? publicUrl.slice(0, slashIdx + 1) : "";
}

function isCurrentGlbRequest(gen: number, publicUrl: string, token: symbol): boolean {
  return gen === cacheGeneration && glbEntryTokens.get(publicUrl) === token;
}

function updateAssetRecord(
  gen: number,
  publicUrl: string,
  token: symbol,
  patch: Partial<Omit<AssetLoadRecord, "url" | "generation">>
): void {
  if (!isCurrentGlbRequest(gen, publicUrl, token)) return;
  const current = assetLoadRecords.get(publicUrl);
  if (!current || current.generation !== gen) return;
  assetLoadRecords.set(publicUrl, {
    ...current,
    ...patch,
  });
}

function getActiveGlbFetch(): GlbFetchFn | null {
  if (glbFetchOverride) {
    return glbFetchOverride;
  }
  if (typeof globalThis.fetch === "function") {
    return (url: string) => globalThis.fetch(url);
  }
  return null;
}

async function parseGlbBuffer(
  buffer: ArrayBuffer,
  publicUrl: string,
  contentType: string | null
): Promise<GlbParsedResult> {
  const resourcePath = deriveResourcePath(publicUrl);
  try {
    if (glbParserOverride) {
      return await glbParserOverride(buffer, resourcePath, publicUrl);
    }
    const gltf = await getGltfLoader().parseAsync(buffer, resourcePath);
    return {
      scene: gltf.scene,
      animations: gltf.animations,
    };
  } catch (err: unknown) {
    if (err instanceof AssetLoadError) {
      throw err;
    }
    throw new AssetLoadError(
      "decode",
      publicUrl,
      `Failed to decode GLB "${publicUrl}": ${formatErrorMessage(err)}`,
      { contentType, cause: err }
    );
  }
}

async function executeValidatedGlbLoad(
  publicUrl: string,
  gen: number,
  token: symbol
): Promise<THREE.Group> {
  const fetchFn = getActiveGlbFetch();

  // Fallback for environments without fetch (and no test fetch override)
  if (!fetchFn) {
    updateAssetRecord(gen, publicUrl, token, { attempts: 1 });
    let group: THREE.Group;
    try {
      const gltf = await getGltfLoader().loadAsync(publicUrl);
      group = gltf.scene;
      group.animations = gltf.animations;
    } catch (err: unknown) {
      if (err instanceof AssetLoadError) throw err;
      throw new AssetLoadError(
        "decode",
        publicUrl,
        `Failed to load GLB "${publicUrl}": ${formatErrorMessage(err)}`,
        { cause: err }
      );
    }

    if (!isCurrentGlbRequest(gen, publicUrl, token)) {
      disposeObjectResources(group);
      throw new AssetLoadError(
        "cancelled",
        publicUrl,
        `GLB load for "${publicUrl}" was cancelled due to cache reset or eviction.`
      );
    }

    try {
      validateParsedGlbScene(group, publicUrl);
    } catch (err: unknown) {
      disposeObjectResources(group);
      throw err;
    }

    resolvedGlbTemplates.add(group);
    resolvedGlbTemplatesByUrl.set(publicUrl, group);
    updateAssetRecord(gen, publicUrl, token, {
      status: "ready",
      finishedAtMs: Date.now(),
      errorKind: null,
      errorMessage: null,
    });
    return group;
  }

  const retryDelays = glbRetryDelaysOverride ?? DEFAULT_GLB_RETRY_DELAYS_MS;
  const maxAttempts = retryDelays.length + 1;

  for (let attemptIdx = 0; attemptIdx < maxAttempts; attemptIdx += 1) {
    if (!isCurrentGlbRequest(gen, publicUrl, token)) {
      throw new AssetLoadError(
        "cancelled",
        publicUrl,
        `GLB load for "${publicUrl}" was cancelled due to cache reset or eviction.`
      );
    }

    const attemptNumber = attemptIdx + 1;
    updateAssetRecord(gen, publicUrl, token, {
      attempts: attemptNumber,
      status: "loading",
    });

    try {
      let response: GlbFetchResponseLike;
      try {
        response = await fetchFn(publicUrl);
      } catch (err: unknown) {
        if (err instanceof AssetLoadError) throw err;
        throw new AssetLoadError(
          "network",
          publicUrl,
          `Network error fetching GLB "${publicUrl}": ${formatErrorMessage(err)}`,
          { cause: err }
        );
      }

      if (!isCurrentGlbRequest(gen, publicUrl, token)) {
        throw new AssetLoadError(
          "cancelled",
          publicUrl,
          `GLB load for "${publicUrl}" was cancelled due to cache reset or eviction.`
        );
      }

      const contentType = response.headers?.get("content-type") ?? null;
      if (!response.ok) {
        throw new AssetLoadError(
          "http_status",
          publicUrl,
          `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""} loading GLB "${publicUrl}".`,
          { status: response.status, contentType }
        );
      }

      let buffer: ArrayBuffer;
      try {
        buffer = await response.arrayBuffer();
      } catch (err: unknown) {
        if (err instanceof AssetLoadError) throw err;
        throw new AssetLoadError(
          "network",
          publicUrl,
          `Failed reading response body for GLB "${publicUrl}": ${formatErrorMessage(err)}`,
          { contentType, cause: err }
        );
      }

      if (!isCurrentGlbRequest(gen, publicUrl, token)) {
        throw new AssetLoadError(
          "cancelled",
          publicUrl,
          `GLB load for "${publicUrl}" was cancelled due to cache reset or eviction.`
        );
      }

      updateAssetRecord(gen, publicUrl, token, {
        byteLength: buffer.byteLength,
        contentType,
      });

      // VIS-04: Validate GLB binary magic header & reject HTML fallbacks
      validateGlbBuffer(buffer, publicUrl, contentType);

      // Parse GLB payload
      const parsed = await parseGlbBuffer(buffer, publicUrl, contentType);
      const group = parsed.scene;
      group.animations = parsed.animations ?? [];

      if (!isCurrentGlbRequest(gen, publicUrl, token)) {
        disposeObjectResources(group);
        throw new AssetLoadError(
          "cancelled",
          publicUrl,
          `GLB load for "${publicUrl}" was cancelled due to cache reset or eviction.`
        );
      }

      // GPU-01: Validate parsed scene has >= 1 Mesh and finite non-zero bounds
      try {
        validateParsedGlbScene(group, publicUrl);
      } catch (err: unknown) {
        disposeObjectResources(group);
        throw err;
      }

      resolvedGlbTemplates.add(group);
      resolvedGlbTemplatesByUrl.set(publicUrl, group);
      updateAssetRecord(gen, publicUrl, token, {
        status: "ready",
        finishedAtMs: Date.now(),
        errorKind: null,
        errorMessage: null,
      });
      return group;
    } catch (err: unknown) {
      const assetErr =
        err instanceof AssetLoadError
          ? err
          : new AssetLoadError(
              "network",
              publicUrl,
              `Unexpected error loading GLB "${publicUrl}": ${formatErrorMessage(err)}`,
              { cause: err }
            );

      if (assetErr.kind === "cancelled" || !isCurrentGlbRequest(gen, publicUrl, token)) {
        throw new AssetLoadError(
          "cancelled",
          publicUrl,
          assetErr.message,
          { cause: assetErr }
        );
      }

      const delayMs = retryDelays[attemptIdx];
      if (delayMs !== undefined && isRetryableAssetError(assetErr)) {
        await sleepWithGenerationCancel(delayMs, gen);
        if (!isCurrentGlbRequest(gen, publicUrl, token)) {
          throw new AssetLoadError(
            "cancelled",
            publicUrl,
            `GLB load for "${publicUrl}" was cancelled during retry backoff.`
          );
        }
        continue;
      }

      throw assetErr;
    }
  }

  throw new AssetLoadError(
    "network",
    publicUrl,
    `Exhausted retry attempts loading GLB "${publicUrl}".`
  );
}

/**
 * Load and cache a GLB scene template from `publicUrl`.
 * Concurrent callers share one validated network request, retry loop, and GLTF parse.
 */
export function loadGlbTemplate(publicUrl: string): Promise<THREE.Group> {
  const existing = glbTemplateCache.get(publicUrl);
  if (existing) return existing;

  const gen = cacheGeneration;
  const token = Symbol(publicUrl);
  glbEntryTokens.set(publicUrl, token);

  assetLoadRecords.set(publicUrl, {
    url: publicUrl,
    generation: gen,
    attempts: 0,
    status: "loading",
    startedAtMs: Date.now(),
    finishedAtMs: null,
    byteLength: null,
    contentType: null,
    errorKind: null,
    errorMessage: null,
  });

  const promise = executeValidatedGlbLoad(publicUrl, gen, token).catch((err: unknown) => {
    const assetErr =
      err instanceof AssetLoadError
        ? err
        : new AssetLoadError(
            "network",
            publicUrl,
            formatErrorMessage(err),
            { cause: err }
          );

    if (isCurrentGlbRequest(gen, publicUrl, token)) {
      glbTemplateCache.delete(publicUrl);
      glbEntryTokens.delete(publicUrl);
      const current = assetLoadRecords.get(publicUrl);
      if (current && current.generation === gen) {
        assetLoadRecords.set(publicUrl, {
          ...current,
          status: "failed",
          finishedAtMs: Date.now(),
          contentType: assetErr.contentType ?? current.contentType,
          errorKind: assetErr.kind,
          errorMessage: assetErr.message,
        });
      }
    }
    throw assetErr;
  });

  glbTemplateCache.set(publicUrl, promise);
  return promise;
}

/**
 * Snapshot of all GLB asset load telemetry records in the current cache generation.
 */
export function getAssetLoadRecords(): readonly AssetLoadRecord[] {
  return Array.from(assetLoadRecords.values(), (rec) => ({ ...rec }));
}

/**
 * Aggregate readiness summary across tracked GLB asset loads in the current generation.
 */
export function getAssetLoadSummary(): AssetLoadSummary {
  const records = Array.from(assetLoadRecords.values(), (rec) => ({ ...rec }));
  let loading = 0;
  let ready = 0;
  let failed = 0;
  const failedRecords: AssetLoadRecord[] = [];

  for (const rec of records) {
    if (rec.status === "loading") {
      loading += 1;
    } else if (rec.status === "ready") {
      ready += 1;
    } else {
      failed += 1;
      failedRecords.push(rec);
    }
  }

  return {
    total: records.length,
    loading,
    ready,
    failed,
    failedRecords,
  };
}

/**
 * Evict a single GLB cache entry and its telemetry record so callers can retry
 * that specific asset without invalidating other cached GLB templates.
 */
export function evictGlbCacheEntry(publicUrl: string): void {
  glbEntryTokens.delete(publicUrl);
  glbTemplateCache.delete(publicUrl);

  const resolved = resolvedGlbTemplatesByUrl.get(publicUrl);
  if (resolved) {
    resolvedGlbTemplatesByUrl.delete(publicUrl);
    resolvedGlbTemplates.delete(resolved);
    disposeObjectResources(resolved);
  }

  assetLoadRecords.delete(publicUrl);
}

/**
 * Clone a cached GLB template using `SkeletonUtils.clone` (safe for both rigged
 * skinned characters and static meshes), normalize its physical metric scale and
 * ground anchor, enable shadows, clamp matte roughness, and wrap in an outer
 * `THREE.Group` so callers can freely transform the returned root.
 */
export async function cloneNormalizedGlb(
  publicUrl: string,
  options?: CloneNormalizedGlbOptions
): Promise<THREE.Group> {
  const template = await loadGlbTemplate(publicUrl);
  const clone = SkeletonUtils.clone(template);

  // Quaternius GLBs bake scale: 100 on child nodes; force world matrices & skeletons up to date before measuring.
  clone.updateMatrixWorld(true);
  updateSkeletons(clone);

  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    let uniformScale = 1;
    if (
      options?.targetHeightM !== undefined &&
      options.targetHeightM > 0 &&
      size.y > 1e-4
    ) {
      uniformScale = options.targetHeightM / size.y;
    } else if (
      options?.targetLengthM !== undefined &&
      options.targetLengthM > 0 &&
      size.z > 1e-4
    ) {
      uniformScale = options.targetLengthM / size.z;
    }

    if (uniformScale !== 1) {
      clone.scale.multiplyScalar(uniformScale);
      clone.updateMatrixWorld(true);
      updateSkeletons(clone);
      box.setFromObject(clone);
    }

    if (options?.anchorBottom !== false && !box.isEmpty()) {
      clone.position.y -= box.min.y;
      clone.updateMatrixWorld(true);
    }
  }

  const castShadow = options?.castShadow ?? true;
  const receiveShadow = options?.receiveShadow ?? true;

  clone.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = castShadow;
    child.receiveShadow = receiveShadow;
    if (child instanceof THREE.SkinnedMesh) {
      child.frustumCulled = false;
    }

    if (Array.isArray(child.material)) {
      child.material = child.material.map((m) => normalizeMaterialForClone(m, publicUrl));
    } else if (child.material) {
      child.material = normalizeMaterialForClone(child.material, publicUrl);
    }
  });

  const wrapper = new THREE.Group();
  const baseName = publicUrl.split("/").pop() ?? "asset";
  wrapper.name = `GLB_${baseName}`;
  wrapper.animations = template.animations;
  wrapper.add(clone);
  return wrapper;
}

function loadRawTexture(url: string): Promise<THREE.Texture | null> {
  const existing = rawTextureCache.get(url);
  if (existing) return existing;

  if (!isBrowserEnv()) {
    return Promise.resolve(null);
  }

  const gen = cacheGeneration;
  const promise = new Promise<THREE.Texture | null>((resolve) => {
    getTextureLoader().load(
      url,
      (tex) => {
        if (gen !== cacheGeneration) {
          tex.dispose();
          resolve(null);
          return;
        }
        resolvedRawTextures.add(tex);
        resolve(tex);
      },
      undefined,
      () => {
        if (gen === cacheGeneration) {
          rawTextureCache.delete(url);
        }
        resolve(null);
      }
    );
  });

  rawTextureCache.set(url, promise);
  return promise;
}

function configurePbrTexture(
  base: THREE.Texture | null,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  gen: number
): THREE.Texture | null {
  if (!base) return null;
  const tex = base.clone();
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, Math.min(16, anisotropy));
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;

  if (gen !== cacheGeneration) {
    tex.dispose();
    return null;
  }
  resolvedPbrTextures.add(tex);
  return tex;
}

/**
 * Load and cache a Poly Haven 1K PBR texture trio (`/assets/textures/<textureId>/{diff,nor_gl,rough}.jpg`)
 * with verified color spaces (`SRGBColorSpace` for albedo, `NoColorSpace` for normal/roughness),
 * `RepeatWrapping`, mipmaps, and non-throwing failure fallback.
 */
export function loadPbrTextureSet(
  textureId: string,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 8
): Promise<PbrTextureSet> {
  if (!isBrowserEnv()) {
    return Promise.resolve({ map: null, normalMap: null, roughnessMap: null });
  }

  const clampedAniso = Math.max(1, Math.min(16, anisotropy));
  const key = `${textureId}|${repeatX}|${repeatY}|${clampedAniso}`;
  const existing = pbrSetCache.get(key);
  if (existing) return existing;

  const gen = cacheGeneration;
  const baseUrl = `/assets/textures/${textureId}`;

  const promise = Promise.all([
    loadRawTexture(`${baseUrl}/diff.jpg`),
    loadRawTexture(`${baseUrl}/nor_gl.jpg`),
    loadRawTexture(`${baseUrl}/rough.jpg`),
  ])
    .then(([rawDiff, rawNor, rawRough]): PbrTextureSet => ({
      map: configurePbrTexture(rawDiff, true, repeatX, repeatY, clampedAniso, gen),
      normalMap: configurePbrTexture(rawNor, false, repeatX, repeatY, clampedAniso, gen),
      roughnessMap: configurePbrTexture(rawRough, false, repeatX, repeatY, clampedAniso, gen),
    }))
    .catch((): PbrTextureSet => {
      if (gen === cacheGeneration) {
        pbrSetCache.delete(key);
      }
      return { map: null, normalMap: null, roughnessMap: null };
    });

  pbrSetCache.set(key, promise);
  return promise;
}

/**
 * Load and cache a Radiance HDRI equirectangular environment texture (`THREE.DataTexture`)
 * configured with `THREE.EquirectangularReflectionMapping` (compatible with both WebGPU and WebGL 2).
 */
export function loadHdriEquirect(publicUrl: string): Promise<THREE.DataTexture> {
  const existing = hdriCache.get(publicUrl);
  if (existing) return existing;

  const gen = cacheGeneration;
  const promise = getHdrLoader()
    .loadAsync(publicUrl)
    .then((tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.needsUpdate = true;
      if (gen !== cacheGeneration) {
        tex.dispose();
        return tex;
      }
      resolvedHdriTextures.add(tex);
      return tex;
    })
    .catch((err: unknown) => {
      if (gen === cacheGeneration) {
        hdriCache.delete(publicUrl);
      }
      throw err;
    });

  hdriCache.set(publicUrl, promise);
  return promise;
}

/**
 * Dispose all cached GLB templates, PBR textures, and HDRI textures and clear loader caches.
 */
export function clearAssetCaches(): void {
  cacheGeneration += 1;

  for (const cancel of Array.from(generationCancelListeners)) {
    cancel();
  }
  generationCancelListeners.clear();

  for (const group of resolvedGlbTemplates) {
    disposeObjectResources(group);
  }
  resolvedGlbTemplates.clear();
  resolvedGlbTemplatesByUrl.clear();
  glbTemplateCache.clear();
  glbEntryTokens.clear();
  assetLoadRecords.clear();

  for (const tex of resolvedPbrTextures) {
    tex.dispose();
  }
  resolvedPbrTextures.clear();
  pbrSetCache.clear();

  for (const tex of resolvedRawTextures) {
    tex.dispose();
  }
  resolvedRawTextures.clear();
  rawTextureCache.clear();

  for (const hdri of resolvedHdriTextures) {
    hdri.dispose();
  }
  resolvedHdriTextures.clear();
  hdriCache.clear();
}
