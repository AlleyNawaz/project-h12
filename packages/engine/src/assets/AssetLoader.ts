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

let gltfLoader: GLTFLoader | null = null;
let textureLoader: THREE.TextureLoader | null = null;
let hdrLoader: HDRLoader | null = null;

const glbTemplateCache = new Map<string, Promise<THREE.Group>>();
const resolvedGlbTemplates = new Set<THREE.Group>();

const rawTextureCache = new Map<string, Promise<THREE.Texture | null>>();
const resolvedRawTextures = new Set<THREE.Texture>();

const pbrSetCache = new Map<string, Promise<PbrTextureSet>>();
const resolvedPbrTextures = new Set<THREE.Texture>();

const hdriCache = new Map<string, Promise<THREE.DataTexture>>();
const resolvedHdriTextures = new Set<THREE.DataTexture>();

let cacheGeneration = 0;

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

/**
 * Load and cache a GLB scene template from `publicUrl`.
 * Concurrent callers share one network request and GLTF parse.
 */
export function loadGlbTemplate(publicUrl: string): Promise<THREE.Group> {
  const existing = glbTemplateCache.get(publicUrl);
  if (existing) return existing;

  const gen = cacheGeneration;
  const promise = getGltfLoader()
    .loadAsync(publicUrl)
    .then((gltf) => {
      const group = gltf.scene;
      group.animations = gltf.animations;
      if (gen !== cacheGeneration) {
        disposeObjectResources(group);
        return group;
      }
      resolvedGlbTemplates.add(group);
      return group;
    })
    .catch((err: unknown) => {
      if (gen === cacheGeneration) {
        glbTemplateCache.delete(publicUrl);
      }
      throw err;
    });

  glbTemplateCache.set(publicUrl, promise);
  return promise;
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

  for (const group of resolvedGlbTemplates) {
    disposeObjectResources(group);
  }
  resolvedGlbTemplates.clear();
  glbTemplateCache.clear();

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
