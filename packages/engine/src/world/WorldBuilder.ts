import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  sampleTerrainHeight,
  type BuildingStyle,
  type H12WorldData,
  type TreeSpecies,
  type WorldBuilding,
  type WorldRoad,
} from "@h12/content";
import { cloneNormalizedGlb } from "../assets/AssetLoader";
import type { PbrMaterialBundle } from "../materials/ProceduralPBR";

export interface BuiltWorld {
  root: THREE.Group;
  tileGroups: Map<string, { group: THREE.Group; centerX: number; centerZ: number }>;
  lampPositions: THREE.Vector3[];
  pooledLampLights: THREE.PointLight[];
  waypointGroup: THREE.Group;
  update: (
    dt: number,
    focusPos: THREE.Vector3,
    drawDistanceM: number,
    streetLightsOn: boolean,
    waypointPos: [number, number, number] | null
  ) => number;
  setVegetationDensity: (density: number) => void;
  setWorldConsequenceFlags: (flags: ReadonlySet<string>) => void;
  dispose: () => void;
}

interface InstancePlacement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  scaleY?: number;
  tintSeed?: number;
}

interface LampPlacement {
  x: number;
  y: number;
  z: number;
  rotY: number;
}

interface RoadSample {
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  rightX: number;
  rightZ: number;
  width: number;
}

interface ClearanceZone {
  x: number;
  z: number;
  radius: number;
}

interface HeroLandmarkSpec {
  title: string;
  subtitle: string;
  accentHex: string;
  headerBgHex: string;
  heroKind: "library" | "auditorium" | "main_office" | "academic" | "concordia" | "sports";
  preferredEdgeIdx?: number;
  secondarySignEdgeIdx?: number;
}

interface BakedGltfPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  isLampBulb: boolean;
}

export interface ShowcaseShopfrontPlacement {
  readonly name: string;
  readonly url: string;
  readonly x: number;
  readonly z: number;
  readonly targetHeightM: number;
  readonly rotY: number;
  readonly padW: number;
  readonly padD: number;
}

const ARCHITECTURE_ASSET_PATHS = {
  cafeSign: "/assets/models/architecture/cafe_sign.glb",
  shopColumns: "/assets/models/architecture/shop_columns.glb",
  shopBalcony: "/assets/models/architecture/shop_balcony.glb",
} as const;

/**
 * Authoritative coordinates for decorative architectural showcase props around the Central Library
 * plaza. Positioned clear of all 66 building footprints, the closed Electric Shuttle loop,
 * and every lane/parking bay of `createArrivalClearedTrafficNetwork()`.
 */
export const SHOWCASE_SHOPFRONT_PLACEMENTS: ReadonlyArray<ShowcaseShopfrontPlacement> = [
  {
    name: "KnowledgeCommons_EspressoKiosk",
    url: ARCHITECTURE_ASSET_PATHS.cafeSign,
    x: 203.0,
    z: 326.0,
    targetHeightM: 5.2,
    rotY: Math.atan2(219.0 - 203.0, 311.0 - 326.0),
    padW: 7.4,
    padD: 7.4,
  },
  {
    name: "ScholarOverlook_ShopColumns",
    url: ARCHITECTURE_ASSET_PATHS.shopColumns,
    x: 262.0,
    z: 348.0,
    targetHeightM: 9.5,
    rotY: Math.atan2(224.0 - 262.0, 312.0 - 348.0),
    padW: 8.8,
    padD: 9.8,
  },
  {
    name: "ScholarOverlook_ShopBalcony",
    url: ARCHITECTURE_ASSET_PATHS.shopBalcony,
    x: 274.0,
    z: 348.0,
    targetHeightM: 9.5,
    rotY: Math.atan2(224.0 - 274.0, 312.0 - 348.0),
    padW: 8.6,
    padD: 9.4,
  },
];

const PROP_ASSET_PATHS = {
  lightCurved: "/assets/models/props/light_curved.glb",
  lightDouble: "/assets/models/props/light_double.glb",
  signStop: "/assets/models/props/sign_stop.glb",
  signNoParking: "/assets/models/props/sign_noparking.glb",
} as const;

const POLYHAVEN_PROP_PATHS = {
  streetLamp: "/assets/models/polyhaven/street_lamp_01/street_lamp_01.gltf",
  woodenBench: "/assets/models/polyhaven/painted_wooden_bench/painted_wooden_bench.gltf",
  cafeTableSet:
    "/assets/models/polyhaven/outdoor_table_chair_set_01/outdoor_table_chair_set_01.gltf",
  coffeeCart: "/assets/models/polyhaven/CoffeeCart_01/CoffeeCart_01.gltf",
  planterBox: "/assets/models/polyhaven/planter_box_01/planter_box_01.gltf",
  chalkboard: "/assets/models/polyhaven/standing_chalkboard_01/standing_chalkboard_01.gltf",
} as const;

const HERO_LANDMARK_SPECS: Record<string, HeroLandmarkSpec> = {
  bld_1056118368: {
    title: "NUST CENTRAL LIBRARY",
    subtitle: "CENTRAL RESEARCH LIBRARY  |  SECTOR H-12",
    accentHex: "#dfa243",
    headerBgHex: "#152536",
    heroKind: "library",
    preferredEdgeIdx: 19,
  },
  bld_209836876: {
    title: "JINNAH AUDITORIUM",
    subtitle: "MAIN CONVENTION & CEREMONIAL HALL",
    accentHex: "#e2aa4a",
    headerBgHex: "#1c2630",
    heroKind: "auditorium",
    preferredEdgeIdx: 16,
  },
  bld_209141896: {
    title: "NUST MAIN OFFICE",
    subtitle: "RECTORATE & CENTRAL ADMINISTRATION",
    accentHex: "#dfa243",
    headerBgHex: "#162432",
    heroKind: "main_office",
    preferredEdgeIdx: 16,
    secondarySignEdgeIdx: 23,
  },
  bld_661630148: {
    title: "SEECS",
    subtitle: "ELECTRICAL ENGINEERING & COMPUTER SCIENCE",
    accentHex: "#e09a48",
    headerBgHex: "#261c19",
    heroKind: "academic",
  },
  bld_738027653: {
    title: "SADA",
    subtitle: "SCHOOL OF ART, DESIGN & ARCHITECTURE",
    accentHex: "#d6a564",
    headerBgHex: "#242220",
    heroKind: "academic",
  },
  bld_536942055: {
    title: "S3H",
    subtitle: "SCHOOL OF SOCIAL SCIENCES & HUMANITIES",
    accentHex: "#d8a855",
    headerBgHex: "#1b2824",
    heroKind: "academic",
  },
  bld_1035942966: {
    title: "SCME",
    subtitle: "CHEMICAL & MATERIALS ENGINEERING",
    accentHex: "#df9444",
    headerBgHex: "#291e1a",
    heroKind: "academic",
  },
  bld_208827279: {
    title: "ASAB",
    subtitle: "ATTA-UR-RAHMAN SCHOOL OF APPLIED BIOSCIENCES",
    accentHex: "#6ec496",
    headerBgHex: "#182924",
    heroKind: "academic",
  },
  bld_1253900709: {
    title: "IGIS",
    subtitle: "INSTITUTE OF GEOGRAPHICAL INFORMATION SYSTEMS",
    accentHex: "#6fb8d6",
    headerBgHex: "#172530",
    heroKind: "academic",
  },
  bld_209189592: {
    title: "SCEE (NICE)",
    subtitle: "CIVIL & ENVIRONMENTAL ENGINEERING",
    accentHex: "#d99d4e",
    headerBgHex: "#26211c",
    heroKind: "academic",
  },
  bld_1150520234: {
    title: "NSHS",
    subtitle: "NUST SCHOOL OF HEALTH SCIENCES",
    accentHex: "#6dc2a8",
    headerBgHex: "#182a2a",
    heroKind: "academic",
  },
  bld_208966900: {
    title: "CONCORDIA 1",
    subtitle: "STUDENT COMMONS & DINING PLAZA",
    accentHex: "#e4a448",
    headerBgHex: "#232a20",
    heroKind: "concordia",
  },
  bld_209650351: {
    title: "CONCORDIA 2",
    subtitle: "WEST STUDENT COMMONS & CAFE",
    accentHex: "#e4a448",
    headerBgHex: "#232a20",
    heroKind: "concordia",
  },
  bld_209832837: {
    title: "SPORTS COMPLEX",
    subtitle: "NUST ATHLETICS & RECREATION CENTER",
    accentHex: "#6bc47f",
    headerBgHex: "#182a20",
    heroKind: "sports",
  },
};

const CURB_ROAD_IDS = new Set<string>(["road_1213442937", "road_260070668"]);

let sharedGltfLoader: GLTFLoader | null = null;

function getSharedGltfLoader(): GLTFLoader {
  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
  }
  return sharedGltfLoader;
}

/** Deterministic fast PRNG (Mulberry32) for procedural botanical geometry & perimeter woods. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Load a Kenney street-lamp GLB without triggering an HTTP 404 on its external `Textures/colormap.png`
 * reference, normalize its metric height and ground anchor, bake world matrices into owned cloned
 * geometries, and dispose all temporary parsed GLTF resources.
 */
async function loadNormalizedLampGeometries(
  publicUrl: string,
  targetHeightM: number
): Promise<THREE.BufferGeometry[]> {
  const gltf = await getSharedGltfLoader().loadAsync(publicUrl);
  const sceneRoot = gltf.scene;
  sceneRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(sceneRoot);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    if (size.y > 1e-4) {
      sceneRoot.scale.multiplyScalar(targetHeightM / size.y);
      sceneRoot.updateMatrixWorld(true);
      box.setFromObject(sceneRoot);
    }
    sceneRoot.position.y -= box.min.y;
    sceneRoot.updateMatrixWorld(true);
  }

  const bakedGeos: THREE.BufferGeometry[] = [];
  const tempGeos = new Set<THREE.BufferGeometry>();
  const tempMats = new Set<THREE.Material>();
  const tempTexs = new Set<THREE.Texture>();

  sceneRoot.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    tempGeos.add(child.geometry);
    const baked = child.geometry.clone();
    baked.applyMatrix4(child.matrixWorld);
    if (!baked.getAttribute("normal")) {
      baked.computeVertexNormals();
    }
    bakedGeos.push(baked);

    const mats = Array.isArray(child.material) ? child.material : [child.material];
    for (const m of mats) {
      if (!m) continue;
      tempMats.add(m);
      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
        if (m.map) tempTexs.add(m.map);
        if (m.normalMap) tempTexs.add(m.normalMap);
        if (m.roughnessMap) tempTexs.add(m.roughnessMap);
        if (m.metalnessMap) tempTexs.add(m.metalnessMap);
        if (m.emissiveMap) tempTexs.add(m.emissiveMap);
      }
    }
  });

  for (const tex of tempTexs) tex.dispose();
  for (const mat of tempMats) mat.dispose();
  for (const geo of tempGeos) geo.dispose();

  return bakedGeos;
}

/**
 * Load a Poly Haven 1K glTF prop (`.gltf` + `.bin` + 1K PBR textures), normalize its metric
 * height and bottom anchor (`y = 0`), bake node transforms into owned geometries/materials,
 * and return clean GPU-instanceable parts plus any loaded textures for lifecycle tracking.
 */
async function loadNormalizedPolyHavenGltf(
  publicUrl: string,
  targetHeightM: number
): Promise<{ parts: BakedGltfPart[]; textures: THREE.Texture[] }> {
  const gltf = await getSharedGltfLoader().loadAsync(publicUrl);
  const sceneRoot = gltf.scene;
  sceneRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(sceneRoot);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    if (size.y > 1e-4) {
      sceneRoot.scale.multiplyScalar(targetHeightM / size.y);
      sceneRoot.updateMatrixWorld(true);
      box.setFromObject(sceneRoot);
    }
    const centerX = (box.min.x + box.max.x) * 0.5;
    const centerZ = (box.min.z + box.max.z) * 0.5;
    sceneRoot.position.x -= centerX;
    sceneRoot.position.y -= box.min.y;
    sceneRoot.position.z -= centerZ;
    sceneRoot.updateMatrixWorld(true);
  }

  const parts: BakedGltfPart[] = [];
  const textures = new Set<THREE.Texture>();
  const rawGeos = new Set<THREE.BufferGeometry>();
  const rawMats = new Set<THREE.Material>();

  const registerMatTextures = (m: THREE.Material): void => {
    if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
      const candidates = [m.map, m.normalMap, m.roughnessMap, m.metalnessMap, m.aoMap, m.emissiveMap];
      for (const t of candidates) {
        if (t) {
          t.anisotropy = Math.max(t.anisotropy, 4);
          textures.add(t);
        }
      }
    }
  };

  sceneRoot.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    rawGeos.add(child.geometry);
    const bakedGeo = child.geometry.clone();
    bakedGeo.applyMatrix4(child.matrixWorld);
    if (!bakedGeo.getAttribute("normal")) {
      bakedGeo.computeVertexNormals();
    }

    const matList = Array.isArray(child.material) ? child.material : [child.material];
    const groups = bakedGeo.groups;

    if (Array.isArray(child.material) && groups.length > 0) {
      // Preserve multi-material Poly Haven props cleanly by using cloned material array via single draw
      const clonedMats = matList.map((m) => {
        rawMats.add(m);
        const c = m.clone();
        registerMatTextures(c);
        if (
          (c instanceof THREE.MeshStandardMaterial || c instanceof THREE.MeshPhysicalMaterial) &&
          c.name.toLowerCase().includes("bulb")
        ) {
          c.emissive = new THREE.Color("#ffbe62");
          c.emissiveIntensity = 0.25;
        }
        return c;
      });
      // For InstancedMesh compatibility across WebGPU & WebGL2, split multi-group mesh per material
      const posAttr = bakedGeo.getAttribute("position");
      const normAttr = bakedGeo.getAttribute("normal");
      const uvAttr = bakedGeo.getAttribute("uv");
      const idxAttr = bakedGeo.index;

      if (posAttr && idxAttr) {
        for (const grp of groups) {
          const matIdx = grp.materialIndex ?? 0;
          const mat = clonedMats[matIdx] ?? clonedMats[0];
          if (!mat) continue;
          const subGeo = new THREE.BufferGeometry();
          const subIdx: number[] = [];
          for (let k = grp.start; k < grp.start + grp.count; k++) {
            subIdx.push(idxAttr.getX(k));
          }
          subGeo.setAttribute("position", posAttr.clone());
          if (normAttr) subGeo.setAttribute("normal", normAttr.clone());
          if (uvAttr) subGeo.setAttribute("uv", uvAttr.clone());
          subGeo.setIndex(subIdx);
          const isBulb = (mat.name ?? "").toLowerCase().includes("bulb");
          parts.push({ geometry: subGeo, material: mat, isLampBulb: isBulb });
        }
        bakedGeo.dispose();
        return;
      }
    }

    const firstMat = matList[0];
    if (!firstMat) {
      bakedGeo.dispose();
      return;
    }
    rawMats.add(firstMat);
    const clonedMat = firstMat.clone();
    registerMatTextures(clonedMat);
    const isBulb = (clonedMat.name ?? "").toLowerCase().includes("bulb");
    if (
      isBulb &&
      (clonedMat instanceof THREE.MeshStandardMaterial ||
        clonedMat instanceof THREE.MeshPhysicalMaterial)
    ) {
      clonedMat.emissive = new THREE.Color("#ffbe62");
      clonedMat.emissiveIntensity = 0.25;
    }
    parts.push({ geometry: bakedGeo, material: clonedMat, isLampBulb: isBulb });
  });

  for (const g of rawGeos) g.dispose();
  for (const m of rawMats) m.dispose();

  return { parts, textures: Array.from(textures) };
}

/** Dispose only cloned materials owned by a normalized GLB clone (never shared template geometries/textures). */
function disposeClonedGroupMaterials(root: THREE.Object3D): void {
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (Array.isArray(obj.material)) {
      for (const m of obj.material) {
        if (m) materials.add(m);
      }
    } else if (obj.material) {
      materials.add(obj.material);
    }
  });
  for (const m of materials) {
    m.dispose();
  }
}

/** Ensure polygon ring has positive signed area in XZ so (dz/len, -dx/len) always points outward. */
function ensureOutwardRing(ring: [number, number][]): [number, number][] {
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    area2 += x0 * z1 - x1 * z0;
  }
  return area2 >= 0 ? ring : [...ring].reverse();
}

/** Miter-offset a 2D polygon ring outward by `offsetM` meters with sharp-corner clamping. */
function offsetPolygonOutward(ring: [number, number][], offsetM: number): [number, number][] {
  const n = ring.length;
  const edgeNormals: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    edgeNormals.push([dz / len, -dx / len]);
  }

  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const [x, z] = ring[i]!;
    const [px, pz] = edgeNormals[(i - 1 + n) % n]!;
    const [nx, nz] = edgeNormals[i]!;
    const bx = px + nx;
    const bz = pz + nz;
    const bLen = Math.hypot(bx, bz);
    if (bLen < 1e-3) {
      out.push([x + nx * offsetM, z + nz * offsetM]);
    } else {
      const ux = bx / bLen;
      const uz = bz / bLen;
      const dot = Math.max(0.48, ux * nx + uz * nz);
      const miter = Math.min(1.9, 1 / dot);
      out.push([x + ux * offsetM * miter, z + uz * offsetM * miter]);
    }
  }
  return out;
}

/** Subdivide long polyline segments so terrain-hugging strips never dip or float over slopes. */
function subdividePolyline(points: [number, number][], maxSegLenM: number): [number, number][] {
  if (points.length < 2) return points;
  const out: [number, number][] = [points[0]!];
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, z0] = points[i]!;
    const [x1, z1] = points[i + 1]!;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const steps = Math.max(1, Math.ceil(len / maxSegLenM));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
    }
  }
  return out;
}

/** Sample a point, tangent, and right normal at fractional arc length along a road polyline. */
function sampleRoadPoint(road: WorldRoad, fraction: number): RoadSample | null {
  if (road.points.length < 2) return null;
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < road.points.length - 1; i++) {
    const [x0, z0] = road.points[i]!;
    const [x1, z1] = road.points[i + 1]!;
    const len = Math.hypot(x1 - x0, z1 - z0);
    segLens.push(len);
    totalLen += len;
  }
  if (totalLen < 1e-3) return null;

  let target = Math.max(0, Math.min(1, fraction)) * totalLen;
  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i]!;
    if (target <= segLen || i === segLens.length - 1) {
      const u = segLen > 1e-4 ? Math.max(0, Math.min(1, target / segLen)) : 0;
      const [x0, z0] = road.points[i]!;
      const [x1, z1] = road.points[i + 1]!;
      const len = Math.hypot(x1 - x0, z1 - z0) || 1;
      const dirX = (x1 - x0) / len;
      const dirZ = (z1 - z0) / len;
      return {
        x: x0 + (x1 - x0) * u,
        z: z0 + (z1 - z0) * u,
        dirX,
        dirZ,
        rightX: -dirZ,
        rightZ: dirX,
        width: road.width,
      };
    }
    target -= segLen;
  }
  return null;
}

/**
 * Normalize and merge an array of static geometries sharing the same material into a single
 * indexed/non-indexed BufferGeometry, disposing all source geometries afterward.
 */
function mergeStaticGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  const valid: THREE.BufferGeometry[] = [];
  for (const g of geos) {
    const pos = g.getAttribute("position");
    if (!pos || pos.count === 0) {
      g.dispose();
      continue;
    }
    valid.push(g);
  }
  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0]!;

  const hasMixedIndex =
    valid.some((g) => g.index !== null) && valid.some((g) => g.index === null);
  const prepared: THREE.BufferGeometry[] = [];
  const tempToDispose: THREE.BufferGeometry[] = [];

  for (const src of valid) {
    const work = hasMixedIndex && src.index !== null ? src.toNonIndexed() : src;
    if (work !== src) tempToDispose.push(work);

    if (!work.getAttribute("normal")) {
      work.computeVertexNormals();
    }
    if (!work.getAttribute("uv")) {
      const count = work.getAttribute("position").count;
      work.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const attrName of Object.keys(work.attributes)) {
      if (attrName !== "position" && attrName !== "normal" && attrName !== "uv") {
        work.deleteAttribute(attrName);
      }
    }
    prepared.push(work);
  }

  const merged = mergeGeometries(prepared, false);
  for (const g of tempToDispose) g.dispose();
  for (const g of valid) g.dispose();
  return merged ?? null;
}

/** Clone a primitive BufferGeometry and bake a local/world matrix directly into its vertices. */
function cloneTransformedGeo(
  src: THREE.BufferGeometry,
  matrix: THREE.Matrix4
): THREE.BufferGeometry {
  const cloned = src.clone();
  cloned.applyMatrix4(matrix);
  return cloned;
}

/** Compute 2D point-to-segment distance in XZ meters. */
function distanceToSegmentXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const abLenSq = abx * abx + abz * abz;
  if (abLenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / abLenSq));
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

// ---------------------------------------------------------------------------
// Authored Realistic Multi-Tier Branching Tree & Botanical Foliage Builders
// ---------------------------------------------------------------------------

/** Build a tapered curved cylindrical wood limb along a 3D spine with smooth bark UVs. */
function buildTaperedBranchGeometry(
  spine: readonly THREE.Vector3[],
  radii: readonly number[],
  radialSegs: number
): THREE.BufferGeometry {
  const rings = spine.length;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const tangent = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 1, 0);
  const sideA = new THREE.Vector3();
  const sideB = new THREE.Vector3();
  const prevSideA = new THREE.Vector3(1, 0, 0);

  let accumLen = 0;

  for (let i = 0; i < rings; i++) {
    const pt = spine[i]!;
    const radius = radii[i] ?? 0.08;
    if (i > 0) {
      accumLen += pt.distanceTo(spine[i - 1]!);
    }

    if (i === 0) {
      tangent.subVectors(spine[1]!, pt).normalize();
    } else if (i === rings - 1) {
      tangent.subVectors(pt, spine[i - 1]!).normalize();
    } else {
      tangent.subVectors(spine[i + 1]!, spine[i - 1]!).normalize();
    }

    if (i === 0) {
      const ref = Math.abs(tangent.dot(upRef)) > 0.92 ? new THREE.Vector3(1, 0, 0) : upRef;
      sideA.crossVectors(tangent, ref).normalize();
    } else {
      // Parallel transport frame prevents twisting artifacts along curving boughs
      sideA.copy(prevSideA).addScaledVector(tangent, -prevSideA.dot(tangent));
      if (sideA.lengthSq() < 1e-4) {
        sideA.crossVectors(tangent, upRef);
      }
      sideA.normalize();
    }
    prevSideA.copy(sideA);
    sideB.crossVectors(tangent, sideA).normalize();

    const vCoord = accumLen / 2.2;
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const sn = Math.sin(theta);
      const nx = sideA.x * c + sideB.x * sn;
      const ny = sideA.y * c + sideB.y * sn;
      const nz = sideA.z * c + sideB.z * sn;

      pos.push(pt.x + nx * radius, pt.y + ny * radius, pt.z + nz * radius);
      norm.push(nx, ny, nz);
      uv.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < rings - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * stride + s;
      const b = a + 1;
      const c = (i + 1) * stride + s;
      const d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Build a gently arched 3x2 botanical leaf-spray frond card centered on its attachment point
 * with soft bent spherical-crown vertex normals for realistic sunlit canopy wrap.
 */
function buildCurvedFoliageFrond(
  width: number,
  length: number,
  archDrop: number,
  worldMatrix: THREE.Matrix4,
  crownCenter: THREE.Vector3,
  crownRadius: number
): THREE.BufferGeometry {
  const segX = 1;
  const segY = 2;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const vLocal = new THREE.Vector3();
  const vWorld = new THREE.Vector3();
  const nBent = new THREE.Vector3();
  const nCard = new THREE.Vector3(0, 1, 0).transformDirection(worldMatrix).normalize();

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = base near stem, 1 = outer spray tip
    const zLocal = (v - 0.18) * length;
    const archY = Math.sin(v * Math.PI) * (archDrop * 0.38) - v * v * archDrop * 0.55;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const xLocal = (u - 0.5) * width;
      const cupY = -Math.abs(u - 0.5) * width * 0.14;

      vLocal.set(xLocal, archY + cupY, zLocal);
      vWorld.copy(vLocal).applyMatrix4(worldMatrix);
      pos.push(vWorld.x, vWorld.y, vWorld.z);

      // Soft bent spherical canopy normal biased gently upward (+Y) for lush natural light wrap
      nBent.set(
        vWorld.x - crownCenter.x,
        (vWorld.y - crownCenter.y) * 0.85 + crownRadius * 0.52,
        vWorld.z - crownCenter.z
      );
      if (nBent.lengthSq() < 1e-4) nBent.set(0, 1, 0);
      nBent.normalize().lerp(nCard, 0.18).normalize();
      norm.push(nBent.x, nBent.y, nBent.z);

      uv.push(u, v);
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      idx.push(a, c, d, a, d, b);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Author realistic multi-tier branching tree trunk + secondary boughs + layered curved
 * alpha-tested botanical foliage cluster cards for each of the 5 Islamabad tree species.
 */
function buildSpeciesTreeTemplate(species: TreeSpecies): {
  trunkGeo: THREE.BufferGeometry;
  canopyGeo: THREE.BufferGeometry;
} {
  const seedMap: Record<TreeSpecies, number> = {
    chir_pine: 3101,
    eucalyptus: 3202,
    amaltas: 3303,
    kachnar: 3404,
    olive_shade: 3505,
  };
  const rand = mulberry32(seedMap[species]);

  const cfg = {
    chir_pine: {
      height: 10.6,
      baseR: 0.34,
      midR: 0.21,
      crownStart: 3.8,
      crownCenterY: 7.4,
      crownRadius: 3.2,
      tiers: 4,
      boughsPerTier: 5,
      boughLen: 2.75,
      pitchUp: 0.16,
      cardW: 2.55,
      cardL: 2.85,
      archDrop: 0.55,
      trunkSway: 0.16,
    },
    eucalyptus: {
      height: 11.8,
      baseR: 0.32,
      midR: 0.19,
      crownStart: 4.5,
      crownCenterY: 8.6,
      crownRadius: 2.8,
      tiers: 4,
      boughsPerTier: 5,
      boughLen: 2.15,
      pitchUp: 0.52,
      cardW: 2.3,
      cardL: 3.05,
      archDrop: 0.92,
      trunkSway: 0.28,
    },
    amaltas: {
      height: 8.4,
      baseR: 0.3,
      midR: 0.18,
      crownStart: 2.5,
      crownCenterY: 5.7,
      crownRadius: 3.5,
      tiers: 3,
      boughsPerTier: 6,
      boughLen: 3.05,
      pitchUp: 0.38,
      cardW: 2.65,
      cardL: 2.9,
      archDrop: 0.85,
      trunkSway: 0.24,
    },
    kachnar: {
      height: 8.0,
      baseR: 0.28,
      midR: 0.17,
      crownStart: 2.4,
      crownCenterY: 5.4,
      crownRadius: 3.25,
      tiers: 3,
      boughsPerTier: 6,
      boughLen: 2.85,
      pitchUp: 0.42,
      cardW: 2.55,
      cardL: 2.65,
      archDrop: 0.62,
      trunkSway: 0.22,
    },
    olive_shade: {
      height: 9.0,
      baseR: 0.38,
      midR: 0.23,
      crownStart: 2.6,
      crownCenterY: 6.1,
      crownRadius: 3.7,
      tiers: 3,
      boughsPerTier: 6,
      boughLen: 3.3,
      pitchUp: 0.34,
      cardW: 2.75,
      cardL: 2.8,
      archDrop: 0.66,
      trunkSway: 0.3,
    },
  }[species];

  const trunkParts: THREE.BufferGeometry[] = [];
  const canopyParts: THREE.BufferGeometry[] = [];
  const crownCenter = new THREE.Vector3(0, cfg.crownCenterY, 0);

  // 1. Gently curved flared root-to-crown main trunk
  const trunkSpine: THREE.Vector3[] = [];
  const trunkRadii: number[] = [];
  const trunkSteps = 6;
  const swayAngle = rand() * Math.PI * 2;
  for (let i = 0; i <= trunkSteps; i++) {
    const t = i / trunkSteps;
    const y = -0.25 + t * (cfg.height * 0.84 + 0.25);
    const sway = Math.sin(t * Math.PI) * cfg.trunkSway;
    trunkSpine.push(new THREE.Vector3(Math.cos(swayAngle) * sway, y, Math.sin(swayAngle) * sway));
    const rootFlare = i === 0 ? 1.32 : 1.0;
    const rad = THREE.MathUtils.lerp(cfg.baseR, 0.075, Math.pow(t, 0.85)) * rootFlare;
    trunkRadii.push(rad);
  }
  trunkParts.push(buildTaperedBranchGeometry(trunkSpine, trunkRadii, 7));

  const frondMatrix = new THREE.Matrix4();
  const fPos = new THREE.Vector3();
  const fQuat = new THREE.Quaternion();
  const fEuler = new THREE.Euler();
  const fScale = new THREE.Vector3(1, 1, 1);

  const addFoliageClusterAt = (
    origin: THREE.Vector3,
    outDirYaw: number,
    scaleMult: number,
    tiltPitch: number
  ): void => {
    // 2 crossed-angled curved botanical sprays per branch tip eliminate thin edge-on disappearances
    for (let k = 0; k < 2; k++) {
      const yaw = outDirYaw + (k === 0 ? -0.32 : 0.42) + (rand() - 0.5) * 0.35;
      const pitch = tiltPitch + (k === 0 ? -0.18 : 0.24) + (rand() - 0.5) * 0.2;
      const roll = (k === 0 ? -0.38 : 0.44) + (rand() - 0.5) * 0.25;
      fPos.copy(origin);
      fEuler.set(pitch, yaw, roll, "YXZ");
      fQuat.setFromEuler(fEuler);
      frondMatrix.compose(fPos, fQuat, fScale);
      canopyParts.push(
        buildCurvedFoliageFrond(
          cfg.cardW * scaleMult,
          cfg.cardL * scaleMult,
          cfg.archDrop * scaleMult,
          frondMatrix,
          crownCenter,
          cfg.crownRadius
        )
      );
    }
  };

  // 2. Multi-tier spreading primary & secondary boughs + layered botanical foliage clusters
  for (let tier = 0; tier < cfg.tiers; tier++) {
    const tierT = cfg.tiers > 1 ? tier / (cfg.tiers - 1) : 0.5;
    const attachY = THREE.MathUtils.lerp(cfg.crownStart, cfg.height * 0.78, tierT);
    const trunkFrac = Math.max(0, Math.min(1, attachY / (cfg.height * 0.84)));
    const sway = Math.sin(trunkFrac * Math.PI) * cfg.trunkSway;
    const basePt = new THREE.Vector3(Math.cos(swayAngle) * sway, attachY, Math.sin(swayAngle) * sway);

    // Taper bough reach cleanly toward the crown apex (umbrella silhouette for pine/broadleaf)
    const tierReachScale =
      species === "chir_pine"
        ? 1.05 - tierT * 0.46
        : species === "eucalyptus"
          ? 0.92 - tierT * 0.22
          : 1.0 - tierT * 0.28;
    const count = Math.max(4, cfg.boughsPerTier - (tier === cfg.tiers - 1 ? 1 : 0));

    for (let b = 0; b < count; b++) {
      const az = (b / count) * Math.PI * 2 + tier * 0.88 + (rand() - 0.5) * 0.34;
      const len = cfg.boughLen * tierReachScale * (0.85 + rand() * 0.3);
      const pitch = cfg.pitchUp + tierT * 0.24 + (rand() - 0.5) * 0.14;
      const dx = Math.sin(az);
      const dz = Math.cos(az);
      const midPt = new THREE.Vector3(
        basePt.x + dx * len * 0.52,
        basePt.y + len * 0.48 * Math.sin(pitch) + 0.22,
        basePt.z + dz * len * 0.52
      );
      const tipPt = new THREE.Vector3(
        basePt.x + dx * len,
        basePt.y + len * Math.sin(pitch) + (species === "chir_pine" ? 0.15 : 0.38),
        basePt.z + dz * len
      );

      const boughStartR = Math.max(0.065, cfg.midR * (0.76 - tierT * 0.3));
      trunkParts.push(
        buildTaperedBranchGeometry([basePt, midPt, tipPt], [boughStartR, boughStartR * 0.62, 0.036], 5)
      );

      // Secondary lateral fork on lower/mid tiers for lush natural branching silhouette
      if (tier < cfg.tiers - 1) {
        const forkAz = az + (b % 2 === 0 ? 0.58 : -0.58);
        const forkLen = len * 0.56;
        const forkTip = new THREE.Vector3(
          midPt.x + Math.sin(forkAz) * forkLen,
          midPt.y + forkLen * 0.38,
          midPt.z + Math.cos(forkAz) * forkLen
        );
        trunkParts.push(
          buildTaperedBranchGeometry([midPt, forkTip], [boughStartR * 0.54, 0.028], 4)
        );
        addFoliageClusterAt(forkTip, forkAz, 0.84 * (0.95 - tierT * 0.16), -0.14);
      }

      // Main bough tip botanical foliage cluster
      const tipScale = (0.98 - tierT * 0.18) * (0.92 + rand() * 0.16);
      const tipPitch = species === "eucalyptus" ? 0.28 : species === "chir_pine" ? -0.18 : -0.06;
      addFoliageClusterAt(tipPt, az, tipScale, tipPitch);
    }
  }

  // 3. Crown apex finial sprays capping the top of the tree naturally from aerial & ground angles
  const apexPt = new THREE.Vector3(
    Math.cos(swayAngle) * cfg.trunkSway * 0.3,
    cfg.height * 0.85,
    Math.sin(swayAngle) * cfg.trunkSway * 0.3
  );
  for (let a = 0; a < 4; a++) {
    const az = (a / 4) * Math.PI * 2 + 0.4;
    addFoliageClusterAt(
      new THREE.Vector3(apexPt.x + Math.sin(az) * 0.45, apexPt.y, apexPt.z + Math.cos(az) * 0.45),
      az,
      0.86,
      -0.36
    );
  }

  const trunkGeo = mergeStaticGeometries(trunkParts) ?? new THREE.CylinderGeometry(0.18, 0.3, 6, 6);
  const canopyGeo = mergeStaticGeometries(canopyParts) ?? new THREE.PlaneGeometry(2, 2);
  return { trunkGeo, canopyGeo };
}

/** Build a lush alpha-tested botanical ornamental shrub template (zero faceted polygon blobs). */
function buildBotanicalShrubTemplate(): THREE.BufferGeometry {
  const rand = mulberry32(7711);
  const parts: THREE.BufferGeometry[] = [];
  const crownCenter = new THREE.Vector3(0, 0.55, 0);
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const sc = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < 8; i++) {
    const az = (i / 8) * Math.PI * 2 + (rand() - 0.5) * 0.28;
    const r = 0.24 + (i % 2) * 0.18;
    pos.set(Math.sin(az) * r, 0.18 + (i % 2) * 0.16, Math.cos(az) * r);
    eul.set(-0.34 - (rand() - 0.5) * 0.25, az, (rand() - 0.5) * 0.4, "YXZ");
    quat.setFromEuler(eul);
    mat.compose(pos, quat, sc);
    parts.push(buildCurvedFoliageFrond(1.08, 1.16, 0.32, mat, crownCenter, 0.95));
  }
  return mergeStaticGeometries(parts) ?? new THREE.PlaneGeometry(1, 1);
}

/**
 * Build a 360-degree panoramic distant Margalla Hills & Potohar Horizon mountain ring
 * spanning `innerRadiusM..outerRadiusM` (strictly outside the `[-520..520]` playable boundary)
 * with tall bluish-green northern Margalla peaks (-Z) and natural rolling foothills all around.
 */
function buildPanoramicSkylineRing(
  innerRadiusM: number,
  outerRadiusM: number,
  angularSegs: number,
  radialSegs: number,
  peakScale: number,
  isOuterRange: boolean
): THREE.BufferGeometry {
  const pos: number[] = [];
  const cols: number[] = [];
  const idx: number[] = [];

  for (let r = 0; r <= radialSegs; r++) {
    const rt = r / radialSegs; // 0 = inner foot, 1 = outer base
    const radius = THREE.MathUtils.lerp(innerRadiusM, outerRadiusM, rt);
    // Smooth mountain profile envelope peaking around rt = 0.52 and dropping cleanly to ground at both edges
    const radialEnvelope = Math.sin(rt * Math.PI) * Math.pow(Math.sin(rt * Math.PI), 0.35);

    for (let s = 0; s <= angularSegs; s++) {
      const theta = (s / angularSegs) * Math.PI * 2;
      const x = Math.cos(theta) * radius;
      const z = Math.sin(theta) * radius;

      // Northward alignment (-Z = Margalla Hills dramatic mountain range)
      const northness = Math.max(0, -Math.sin(theta));
      const margallaWeight = Math.pow(northness, 1.45);
      const eastWestWeight = Math.abs(Math.cos(theta));

      // Multi-octave organic mountain ridges
      const r1 = Math.sin(theta * 5.0 + 0.7) * 0.42 + Math.cos(theta * 9.0 - 1.2) * 0.28;
      const r2 = Math.sin(theta * 17.0 + rt * 4.2) * 0.18 + Math.cos(theta * 29.0 - rt * 3.1) * 0.1;
      const ridgeNoise = 0.65 + r1 * 0.5 + r2 * 0.45;

      const baseHeight =
        (26 + eastWestWeight * 48 + margallaWeight * 175) * peakScale * Math.max(0.25, ridgeNoise);
      const elev = Math.max(-8, baseHeight * radialEnvelope - 6);
      pos.push(x, elev, z);

      // Atmospheric bluish-green Margalla vegetation transitioning into hazy blue-slate limestone peaks
      const elevNorm = Math.max(0, Math.min(1, elev / (215 * peakScale)));
      if (isOuterRange) {
        const hazeR = 0.32 + elevNorm * 0.19;
        const hazeG = 0.43 + elevNorm * 0.17;
        const hazeB = 0.47 + elevNorm * 0.18;
        cols.push(hazeR, hazeG, hazeB);
      } else {
        const greenShift = margallaWeight * 0.05;
        const fR = 0.25 + elevNorm * 0.16 - greenShift * 0.3;
        const fG = 0.35 + elevNorm * 0.14 + greenShift;
        const fB = 0.31 + elevNorm * 0.18 + margallaWeight * 0.04;
        cols.push(fR, fG, fB);
      }
    }
  }

  const stride = angularSegs + 1;
  for (let r = 0; r < radialSegs; r++) {
    for (let s = 0; s < angularSegs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      // CCW looking down from +Y so (b - a) x (c - a) yields upward +Y outward mountain normals
      idx.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a terrain-conforming circular travertine paver deck with planar [0..1] UVs matching
 * `pbr.travertinePlaza` (16x16 repeat) so sloping roads never slice diagonally through a flat slab.
 */
function buildTerrainConformingPlazaDisc(
  centerX: number,
  centerZ: number,
  radiusM: number,
  yOffsetM: number,
  radialRings: number,
  angularSegs: number
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  pos.push(centerX, sampleTerrainHeight(centerX, centerZ) + yOffsetM, centerZ);
  uv.push(0.5, 0.5);

  for (let r = 1; r <= radialRings; r++) {
    const rad = (r / radialRings) * radiusM;
    for (let s = 0; s < angularSegs; s++) {
      const theta = (s / angularSegs) * Math.PI * 2;
      const dx = Math.cos(theta) * rad;
      const dz = Math.sin(theta) * rad;
      const wx = centerX + dx;
      const wz = centerZ + dz;
      pos.push(wx, sampleTerrainHeight(wx, wz) + yOffsetM, wz);
      uv.push(0.5 + dx / (2 * radiusM), 0.5 + dz / (2 * radiusM));
    }
  }

  for (let s = 0; s < angularSegs; s++) {
    const next = (s + 1) % angularSegs;
    idx.push(0, 1 + next, 1 + s);
  }

  for (let r = 1; r < radialRings; r++) {
    const innerStart = 1 + (r - 1) * angularSegs;
    const outerStart = 1 + r * angularSegs;
    for (let s = 0; s < angularSegs; s++) {
      const next = (s + 1) % angularSegs;
      const i0 = innerStart + s;
      const i1 = innerStart + next;
      const o0 = outerStart + s;
      const o1 = outerStart + next;
      idx.push(i0, i1, o1, i0, o1, o0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a recessed terrain-conforming stone perimeter apron curb ring around the Arrival Plaza,
 * cleanly gapped where the drop-off lane enters/exits so road curbs meet the plaza border flush.
 */
function buildPlazaPerimeterApronCurb(
  centerX: number,
  centerZ: number,
  innerRadiusM: number,
  outerRadiusM: number,
  innerBaseOffsetM: number,
  topOffsetM: number,
  outerSkirtOffsetM: number,
  angularSegs: number,
  shouldSkipMidpoint: (mx: number, mz: number) => boolean
): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let s = 0; s < angularSegs; s++) {
    const t0 = (s / angularSegs) * Math.PI * 2;
    const t1 = ((s + 1) / angularSegs) * Math.PI * 2;
    const tm = (t0 + t1) * 0.5;
    const midR = (innerRadiusM + outerRadiusM) * 0.5;
    const mx = centerX + Math.cos(tm) * midR;
    const mz = centerZ + Math.sin(tm) * midR;
    if (shouldSkipMidpoint(mx, mz)) continue;

    const c0 = Math.cos(t0);
    const s0 = Math.sin(t0);
    const c1 = Math.cos(t1);
    const s1 = Math.sin(t1);

    const i0x = centerX + c0 * innerRadiusM;
    const i0z = centerZ + s0 * innerRadiusM;
    const i1x = centerX + c1 * innerRadiusM;
    const i1z = centerZ + s1 * innerRadiusM;
    const o0x = centerX + c0 * outerRadiusM;
    const o0z = centerZ + s0 * outerRadiusM;
    const o1x = centerX + c1 * outerRadiusM;
    const o1z = centerZ + s1 * outerRadiusM;

    const i0H = sampleTerrainHeight(i0x, i0z);
    const i1H = sampleTerrainHeight(i1x, i1z);
    const o0H = sampleTerrainHeight(o0x, o0z);
    const o1H = sampleTerrainHeight(o1x, o1z);

    const v0 = (s / angularSegs) * 44;
    const v1 = ((s + 1) / angularSegs) * 44;

    const topBase = pos.length / 3;
    pos.push(
      i0x, i0H + topOffsetM, i0z,
      i1x, i1H + topOffsetM, i1z,
      o1x, o1H + topOffsetM, o1z,
      o0x, o0H + topOffsetM, o0z
    );
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(0, v0, 0, v1, 0.4, v1, 0.4, v0);
    idx.push(topBase, topBase + 1, topBase + 2, topBase, topBase + 2, topBase + 3);

    const inNx = -Math.cos(tm);
    const inNz = -Math.sin(tm);
    const inBase = pos.length / 3;
    pos.push(
      i0x, i0H + innerBaseOffsetM, i0z,
      i1x, i1H + innerBaseOffsetM, i1z,
      i1x, i1H + topOffsetM, i1z,
      i0x, i0H + topOffsetM, i0z
    );
    norm.push(inNx, 0, inNz, inNx, 0, inNz, inNx, 0, inNz, inNx, 0, inNz);
    uv.push(v0, 0, v1, 0, v1, 0.15, v0, 0.15);
    idx.push(inBase, inBase + 1, inBase + 2, inBase, inBase + 2, inBase + 3);

    const outNx = Math.cos(tm);
    const outNz = Math.sin(tm);
    const outBase = pos.length / 3;
    pos.push(
      o0x, o0H + outerSkirtOffsetM, o0z,
      o1x, o1H + outerSkirtOffsetM, o1z,
      o1x, o1H + topOffsetM, o1z,
      o0x, o0H + topOffsetM, o0z
    );
    norm.push(outNx, 0, outNz, outNx, 0, outNz, outNx, 0, outNz, outNx, 0, outNz);
    uv.push(v0, 0, v1, 0, v1, 0.25, v0, 0.25);
    idx.push(outBase, outBase + 2, outBase + 1, outBase, outBase + 3, outBase + 2);
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Build a terrain-conforming flat ribbon geometry along a 2D polyline with metric arc-length UVs. */
function buildPolylineRibbon(
  rawPoints: [number, number][],
  width: number,
  yOffset: number,
  uvLengthScale: number
): THREE.BufferGeometry | null {
  if (rawPoints.length < 2) return null;
  const points = subdividePolyline(rawPoints, 10);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfW = width * 0.5;
  let accumDist = 0;

  for (let i = 0; i < points.length; i++) {
    const [px, pz] = points[i]!;
    if (i > 0) {
      const [prevX, prevZ] = points[i - 1]!;
      accumDist += Math.hypot(px - prevX, pz - prevZ);
    }

    let tx = 0;
    let tz = 0;
    if (i > 0) {
      const [ax, az] = points[i - 1]!;
      const dx = px - ax;
      const dz = pz - az;
      const l = Math.hypot(dx, dz) || 1;
      tx += dx / l;
      tz += dz / l;
    }
    if (i < points.length - 1) {
      const [bx, bz] = points[i + 1]!;
      const dx = bx - px;
      const dz = bz - pz;
      const l = Math.hypot(dx, dz) || 1;
      tx += dx / l;
      tz += dz / l;
    }
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;

    const rx = -tz;
    const rz = tx;

    const lx = px - rx * halfW;
    const lz = pz - rz * halfW;
    const rxx = px + rx * halfW;
    const rzz = pz + rz * halfW;

    const ly = sampleTerrainHeight(lx, lz) + yOffset;
    const ry = sampleTerrainHeight(rxx, rzz) + yOffset;

    positions.push(lx, ly, lz, rxx, ry, rzz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, accumDist / uvLengthScale, 1, accumDist / uvLengthScale);

    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Build a 3D raised precast concrete curb strip (`widthM` wide, `heightM` tall) along one road edge
 * with split face normals (top, left vertical, right vertical) and outward CCW triangle winding.
 */
function buildCurbStripGeometry(
  rawPoints: [number, number][],
  lateralOffsetM: number,
  widthM: number,
  heightM: number,
  baseYOffsetM: number
): THREE.BufferGeometry | null {
  const points = subdividePolyline(rawPoints, 14);
  if (points.length < 2) return null;

  const halfW = widthM * 0.5;
  const innerOffset = lateralOffsetM - halfW;
  const outerOffset = lateralOffsetM + halfW;

  const leftPts: Array<[number, number, number, number]> = [];
  const rightPts: Array<[number, number, number, number]> = [];
  const rightVecs: Array<[number, number]> = [];
  const dists: number[] = [];

  let accum = 0;
  for (let i = 0; i < points.length; i++) {
    const [px, pz] = points[i]!;
    if (i > 0) {
      const [ax, az] = points[i - 1]!;
      accum += Math.hypot(px - ax, pz - az);
    }
    dists.push(accum);

    let tx = 0;
    let tz = 0;
    if (i > 0) {
      const [ax, az] = points[i - 1]!;
      const dx = px - ax;
      const dz = pz - az;
      const l = Math.hypot(dx, dz) || 1;
      tx += dx / l;
      tz += dz / l;
    }
    if (i < points.length - 1) {
      const [bx, bz] = points[i + 1]!;
      const dx = bx - px;
      const dz = bz - pz;
      const l = Math.hypot(dx, dz) || 1;
      tx += dx / l;
      tz += dz / l;
    }
    const tLen = Math.hypot(tx, tz) || 1;
    tx /= tLen;
    tz /= tLen;

    const rx = -tz;
    const rz = tx;
    rightVecs.push([rx, rz]);

    const lx = px + rx * innerOffset;
    const lz = pz + rz * innerOffset;
    const lBot = sampleTerrainHeight(lx, lz) + baseYOffsetM;
    leftPts.push([lx, lz, lBot, lBot + heightM]);

    const rxx = px + rx * outerOffset;
    const rzz = pz + rz * outerOffset;
    const rBot = sampleTerrainHeight(rxx, rzz) + baseYOffsetM;
    rightPts.push([rxx, rzz, rBot, rBot + heightM]);
  }

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const l0 = leftPts[i]!;
    const r0 = rightPts[i]!;
    const l1 = leftPts[i + 1]!;
    const r1 = rightPts[i + 1]!;
    const v0 = dists[i]! / 3.0;
    const v1 = dists[i + 1]! / 3.0;

    const base = pos.length / 3;
    pos.push(l0[0], l0[3], l0[1], r0[0], r0[3], r0[1], l1[0], l1[3], l1[1], r1[0], r1[3], r1[1]);
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(0, v0, 0.25, v0, 0, v1, 0.25, v1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const l0 = leftPts[i]!;
    const l1 = leftPts[i + 1]!;
    const dx = l1[0] - l0[0];
    const dz = l1[1] - l0[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.05) continue;
    const [rx, rz] = rightVecs[i]!;
    const nx = -rx;
    const nz = -rz;
    const v0 = dists[i]! / 3.0;
    const v1 = dists[i + 1]! / 3.0;

    const base = pos.length / 3;
    pos.push(l0[0], l0[2], l0[1], l1[0], l1[2], l1[1], l1[0], l1[3], l1[1], l0[0], l0[3], l0[1]);
    norm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    uv.push(v0, 0, v1, 0, v1, 0.2, v0, 0.2);
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const r0 = rightPts[i]!;
    const r1 = rightPts[i + 1]!;
    const dx = r1[0] - r0[0];
    const dz = r1[1] - r0[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.05) continue;
    const [rx, rz] = rightVecs[i]!;
    const v0 = dists[i]! / 3.0;
    const v1 = dists[i + 1]! / 3.0;

    const base = pos.length / 3;
    pos.push(r0[0], r0[2], r0[1], r1[0], r1[2], r1[1], r1[0], r1[3], r1[1], r0[0], r0[3], r0[1]);
    norm.push(rx, 0, rz, rx, 0, rz, rx, 0, rz, rx, 0, rz);
    uv.push(v0, 0, v1, 0, v1, 0.2, v0, 0.2);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  if (pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/** Build crisp white painted pedestrian zebra crosswalk stripes across a road segment. */
function buildZebraCrosswalkGeometry(sample: RoadSample): THREE.BufferGeometry {
  const usableWidth = Math.max(2.6, sample.width - 0.9);
  const stripeWidth = 0.46;
  const stripeSpacing = 0.92;
  const stripeHalfLen = 1.55;
  const yOffset = 0.118;

  const count = Math.max(3, Math.floor(usableWidth / stripeSpacing));
  const span = (count - 1) * stripeSpacing;

  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let s = 0; s < count; s++) {
    const lateralCenter = -span * 0.5 + s * stripeSpacing;
    const latL = lateralCenter - stripeWidth * 0.5;
    const latR = lateralCenter + stripeWidth * 0.5;

    const c0x = sample.x + sample.rightX * latL - sample.dirX * stripeHalfLen;
    const c0z = sample.z + sample.rightZ * latL - sample.dirZ * stripeHalfLen;
    const c1x = sample.x + sample.rightX * latR - sample.dirX * stripeHalfLen;
    const c1z = sample.z + sample.rightZ * latR - sample.dirZ * stripeHalfLen;
    const c2x = sample.x + sample.rightX * latL + sample.dirX * stripeHalfLen;
    const c2z = sample.z + sample.rightZ * latL + sample.dirZ * stripeHalfLen;
    const c3x = sample.x + sample.rightX * latR + sample.dirX * stripeHalfLen;
    const c3z = sample.z + sample.rightZ * latR + sample.dirZ * stripeHalfLen;

    const base = pos.length / 3;
    pos.push(
      c0x, sampleTerrainHeight(c0x, c0z) + yOffset, c0z,
      c1x, sampleTerrainHeight(c1x, c1z) + yOffset, c1z,
      c2x, sampleTerrainHeight(c2x, c2z) + yOffset, c2z,
      c3x, sampleTerrainHeight(c3x, c3z) + yOffset, c3z
    );
    norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    uv.push(0, 0, 1, 0, 0, 1, 1, 1);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Build an authentic Islamabad / NUST H-12 modernist polygon building with:
 * - Outward-facing metric-UV main facade walls
 * - 2.4 m warm sandstone / architectural concrete plinth skirt + water-table ledge cap
 * - Projecting 3D architectural vertical brise-soleil fins & horizontal spandrel belt bands
 * - Overhanging 0.62 m cantilevered roof eaves cornice + raised mechanical parapet rim
 * - Flat triangulated roof deck
 */
function buildBuildingGeometries(b: WorldBuilding): {
  wallGeo: THREE.BufferGeometry;
  plinthGeo: THREE.BufferGeometry;
  briseSoleilGeo: THREE.BufferGeometry | null;
  corniceParapetGeo: THREE.BufferGeometry;
  roofGeo: THREE.BufferGeometry;
} {
  const ring = ensureOutwardRing(b.footprint);
  const n = ring.length;
  const baseTerrainY = sampleTerrainHeight(b.centroid[0], b.centroid[1]);
  const bottomY = baseTerrainY - 2.6;
  const plinthHeight = Math.min(2.4, Math.max(1.4, b.height * 0.34));
  const plinthTopY = baseTerrainY + plinthHeight;
  const topY = baseTerrainY + b.height;

  const plinthRing = offsetPolygonOutward(ring, 0.2);
  const eavesRing = offsetPolygonOutward(ring, 0.64);
  const spandrelRing = offsetPolygonOutward(ring, 0.28);

  // 1. Main upper facade walls (outward CCW winding, exact metric UVs: 13.5 m wide x 7.2 m tall per 2-floor tile)
  const wPos: number[] = [];
  const wNorm: number[] = [];
  const wUv: number[] = [];
  const wIdx: number[] = [];
  const wallStartY = plinthTopY - 0.08;

  // 3D architectural vertical brise-soleil concrete fins & horizontal spandrel cornices
  const finGeos: THREE.BufferGeometry[] = [];
  const finBox = new THREE.BoxGeometry(0.24, Math.max(1.2, topY - wallStartY - 0.4), 0.36);
  const finMat = new THREE.Matrix4();
  const finPos = new THREE.Vector3();
  const finQuat = new THREE.Quaternion();
  const finEuler = new THREE.Euler();
  const finScale = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.1) continue;

    const nx = dz / segLen;
    const nz = -dx / segLen;
    const uEnd = segLen / 13.5;
    const vEnd = Math.max(0.2, (topY - wallStartY) / 7.2);

    const base = wPos.length / 3;
    wPos.push(x0, wallStartY, z0, x1, wallStartY, z1, x1, topY, z1, x0, topY, z0);
    wNorm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wUv.push(0, 0, uEnd, 0, uEnd, vEnd, 0, vEnd);
    wIdx.push(base, base + 2, base + 1, base, base + 3, base + 2);

    // Add real 3D precast vertical brise-soleil concrete sun-shading fins on long walls
    if (segLen >= 9.0 && topY - wallStartY >= 3.2) {
      const finSpacing = 4.5;
      const finCount = Math.min(8, Math.floor((segLen - 2.4) / finSpacing));
      const yaw = Math.atan2(nx, nz);
      finEuler.set(0, yaw, 0);
      finQuat.setFromEuler(finEuler);
      const midY = (wallStartY + topY - 0.3) * 0.5;
      for (let f = 1; f <= finCount; f++) {
        const t = f / (finCount + 1);
        const fx = x0 + dx * t + nx * 0.18;
        const fz = z0 + dz * t + nz * 0.18;
        finPos.set(fx, midY, fz);
        finMat.compose(finPos, finQuat, finScale);
        finGeos.push(cloneTransformedGeo(finBox, finMat));
      }
    }
  }
  finBox.dispose();

  // Horizontal mid-storey concrete spandrel belt bands on taller multi-storey buildings (floors >= 3)
  if (b.height >= 9.5) {
    const bandPos: number[] = [];
    const bandNorm: number[] = [];
    const bandUv: number[] = [];
    const bandIdx: number[] = [];
    const bandElevs: number[] = [];
    for (let yOff = plinthHeight + 3.6; yOff < b.height - 1.6; yOff += 3.6) {
      bandElevs.push(baseTerrainY + yOff);
    }

    for (const by of bandElevs) {
      const botY = by - 0.18;
      const topBandY = by + 0.18;
      for (let i = 0; i < n; i++) {
        const [sx0, sz0] = spandrelRing[i]!;
        const [sx1, sz1] = spandrelRing[(i + 1) % n]!;
        const [ix0, iz0] = ring[i]!;
        const [ix1, iz1] = ring[(i + 1) % n]!;
        const sdx = sx1 - sx0;
        const sdz = sz1 - sz0;
        const sLen = Math.hypot(sdx, sdz);
        if (sLen < 0.2) continue;
        const snx = sdz / sLen;
        const snz = -sdx / sLen;
        const uEnd = sLen / 4.0;

        const fBase = bandPos.length / 3;
        bandPos.push(sx0, botY, sz0, sx1, botY, sz1, sx1, topBandY, sz1, sx0, topBandY, sz0);
        bandNorm.push(snx, 0, snz, snx, 0, snz, snx, 0, snz, snx, 0, snz);
        bandUv.push(0, 0, uEnd, 0, uEnd, 0.12, 0, 0.12);
        bandIdx.push(fBase, fBase + 2, fBase + 1, fBase, fBase + 3, fBase + 2);

        const tBase = bandPos.length / 3;
        bandPos.push(ix0, topBandY, iz0, ix1, topBandY, iz1, sx1, topBandY, sz1, sx0, topBandY, sz0);
        bandNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        bandUv.push(0, 0, uEnd, 0, uEnd, 0.12, 0, 0.12);
        bandIdx.push(tBase, tBase + 1, tBase + 2, tBase, tBase + 2, tBase + 3);
      }
    }

    if (bandPos.length > 0) {
      const bandGeo = new THREE.BufferGeometry();
      bandGeo.setAttribute("position", new THREE.Float32BufferAttribute(bandPos, 3));
      bandGeo.setAttribute("normal", new THREE.Float32BufferAttribute(bandNorm, 3));
      bandGeo.setAttribute("uv", new THREE.Float32BufferAttribute(bandUv, 2));
      bandGeo.setIndex(bandIdx);
      finGeos.push(bandGeo);
    }
  }

  const briseSoleilGeo = mergeStaticGeometries(finGeos);

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
  wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wNorm, 3));
  wallGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wUv, 2));
  wallGeo.setIndex(wIdx);

  // 2. Ground-floor architectural sandstone / concrete plinth skirt (2.4 m tall + top bevel ledge)
  const plPos: number[] = [];
  const plNorm: number[] = [];
  const plUv: number[] = [];
  const plIdx: number[] = [];

  for (let i = 0; i < n; i++) {
    const [ox0, oz0] = plinthRing[i]!;
    const [ox1, oz1] = plinthRing[(i + 1) % n]!;
    const [ix0, iz0] = ring[i]!;
    const [ix1, iz1] = ring[(i + 1) % n]!;
    const dx = ox1 - ox0;
    const dz = oz1 - oz0;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.1) continue;

    const nx = dz / segLen;
    const nz = -dx / segLen;
    const uEnd = segLen / 4.5;
    const vEnd = (plinthTopY - bottomY) / 3.6;

    const faceBase = plPos.length / 3;
    plPos.push(ox0, bottomY, oz0, ox1, bottomY, oz1, ox1, plinthTopY, oz1, ox0, plinthTopY, oz0);
    plNorm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    plUv.push(0, 0, uEnd, 0, uEnd, vEnd, 0, vEnd);
    plIdx.push(faceBase, faceBase + 2, faceBase + 1, faceBase, faceBase + 3, faceBase + 2);

    const capBase = plPos.length / 3;
    plPos.push(ix0, plinthTopY, iz0, ix1, plinthTopY, iz1, ox1, plinthTopY, oz1, ox0, plinthTopY, oz0);
    plNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    plUv.push(0, 0, uEnd, 0, uEnd, 0.14, 0, 0.14);
    plIdx.push(capBase, capBase + 1, capBase + 2, capBase, capBase + 2, capBase + 3);
  }

  const plinthGeo = new THREE.BufferGeometry();
  plinthGeo.setAttribute("position", new THREE.Float32BufferAttribute(plPos, 3));
  plinthGeo.setAttribute("normal", new THREE.Float32BufferAttribute(plNorm, 3));
  plinthGeo.setAttribute("uv", new THREE.Float32BufferAttribute(plUv, 2));
  plinthGeo.setIndex(plIdx);

  // 3. Overhanging cantilevered roof eaves cornice (+0.64 m projection) + raised parapet rim
  const cpPos: number[] = [];
  const cpNorm: number[] = [];
  const cpUv: number[] = [];
  const cpIdx: number[] = [];

  const eavesBotY = topY - 0.34;
  const eavesTopY = topY + 0.26;
  const paraTopY = topY + 0.96;
  const paraInnerRing = offsetPolygonOutward(ring, -0.26);

  for (let i = 0; i < n; i++) {
    const [ix0, iz0] = ring[i]!;
    const [ix1, iz1] = ring[(i + 1) % n]!;
    const [ex0, ez0] = eavesRing[i]!;
    const [ex1, ez1] = eavesRing[(i + 1) % n]!;
    const [px0, pz0] = paraInnerRing[i]!;
    const [px1, pz1] = paraInnerRing[(i + 1) % n]!;

    const edx = ex1 - ex0;
    const edz = ez1 - ez0;
    const eLen = Math.hypot(edx, edz);
    if (eLen < 0.1) continue;

    const enx = edz / eLen;
    const enz = -edx / eLen;
    const uEnd = eLen / 4.0;

    const fBase = cpPos.length / 3;
    cpPos.push(ex0, eavesBotY, ez0, ex1, eavesBotY, ez1, ex1, eavesTopY, ez1, ex0, eavesTopY, ez0);
    cpNorm.push(enx, 0, enz, enx, 0, enz, enx, 0, enz, enx, 0, enz);
    cpUv.push(0, 0, uEnd, 0, uEnd, 0.22, 0, 0.22);
    cpIdx.push(fBase, fBase + 2, fBase + 1, fBase, fBase + 3, fBase + 2);

    const sBase = cpPos.length / 3;
    cpPos.push(ix0, eavesBotY, iz0, ix1, eavesBotY, iz1, ex1, eavesBotY, ez1, ex0, eavesBotY, ez0);
    cpNorm.push(0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0);
    cpUv.push(0, 0, uEnd, 0, uEnd, 0.28, 0, 0.28);
    cpIdx.push(sBase, sBase + 2, sBase + 1, sBase, sBase + 3, sBase + 2);

    const tBase = cpPos.length / 3;
    cpPos.push(ix0, eavesTopY, iz0, ix1, eavesTopY, iz1, ex1, eavesTopY, ez1, ex0, eavesTopY, ez0);
    cpNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    cpUv.push(0, 0, uEnd, 0, uEnd, 0.28, 0, 0.28);
    cpIdx.push(tBase, tBase + 1, tBase + 2, tBase, tBase + 2, tBase + 3);

    const rdx = ix1 - ix0;
    const rdz = iz1 - iz0;
    const rLen = Math.hypot(rdx, rdz);
    if (rLen >= 0.1) {
      const rnx = rdz / rLen;
      const rnz = -rdx / rLen;
      const pBase = cpPos.length / 3;
      cpPos.push(ix0, eavesTopY, iz0, ix1, eavesTopY, iz1, ix1, paraTopY, iz1, ix0, paraTopY, iz0);
      cpNorm.push(rnx, 0, rnz, rnx, 0, rnz, rnx, 0, rnz, rnx, 0, rnz);
      cpUv.push(0, 0, uEnd, 0, uEnd, 0.26, 0, 0.26);
      cpIdx.push(pBase, pBase + 2, pBase + 1, pBase, pBase + 3, pBase + 2);

      const cBase = cpPos.length / 3;
      cpPos.push(px0, paraTopY, pz0, px1, paraTopY, pz1, ix1, paraTopY, iz1, ix0, paraTopY, iz0);
      cpNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      cpUv.push(0, 0, uEnd, 0, uEnd, 0.18, 0, 0.18);
      cpIdx.push(cBase, cBase + 1, cBase + 2, cBase, cBase + 2, cBase + 3);
    }
  }

  const corniceParapetGeo = new THREE.BufferGeometry();
  corniceParapetGeo.setAttribute("position", new THREE.Float32BufferAttribute(cpPos, 3));
  corniceParapetGeo.setAttribute("normal", new THREE.Float32BufferAttribute(cpNorm, 3));
  corniceParapetGeo.setAttribute("uv", new THREE.Float32BufferAttribute(cpUv, 2));
  corniceParapetGeo.setIndex(cpIdx);

  // 4. Flat triangulated roof deck using THREE.ShapeGeometry rotated into XZ (+Y normal)
  const shape = new THREE.Shape();
  for (let i = 0; i < n; i++) {
    const [x, z] = ring[i]!;
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  }
  shape.closePath();

  const roofGeo = new THREE.ShapeGeometry(shape);
  roofGeo.rotateX(-Math.PI / 2);
  roofGeo.translate(0, topY + 0.06, 0);

  return { wallGeo, plinthGeo, briseSoleilGeo, corniceParapetGeo, roofGeo };
}

function materialForStyle(style: BuildingStyle, pbr: PbrMaterialBundle): THREE.Material {
  switch (style) {
    case "brick-academic":
      return pbr.facadeBrick;
    case "glass-pavilion":
      return pbr.facadeGlass;
    case "atelier-cantilever":
      return pbr.facadeAtelier;
    case "civic-colonnade":
      return pbr.facadeCivic;
    case "plaza-cafe":
      return pbr.facadeCafe;
    case "auditorium":
      return pbr.facadeCivic;
    case "courtyard-stone":
      return pbr.sandstoneMasonry;
    default:
      return pbr.facadeModern;
  }
}

function plinthMaterialForStyle(
  style: BuildingStyle,
  pbr: PbrMaterialBundle
): { key: string; material: THREE.Material } {
  switch (style) {
    case "civic-colonnade":
    case "glass-pavilion":
    case "auditorium":
    case "courtyard-stone":
    case "plaza-cafe":
      return { key: "sandstone_masonry", material: pbr.sandstoneMasonry };
    case "brick-academic":
      return { key: "terracotta_brick", material: pbr.terracottaBrick };
    default:
      return { key: "arch_concrete", material: pbr.archConcrete };
  }
}

function isClearOfZones(x: number, z: number, zones: readonly ClearanceZone[], extraPad = 0): boolean {
  for (const zone of zones) {
    const d = Math.hypot(x - zone.x, z - zone.z);
    if (d < zone.radius + extraPad) return false;
  }
  return true;
}

export function buildH12World(
  scene: THREE.Scene,
  worldData: H12WorldData,
  pbr: PbrMaterialBundle
): BuiltWorld {
  const root = new THREE.Group();
  root.name = "H12_WorldRoot";
  scene.add(root);

  let disposed = false;
  let currentVegetationDensity = 1.0;

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];
  const polyHavenLampBulbMats: THREE.MeshStandardMaterial[] = [];
  const shelterLedMats: THREE.MeshStandardMaterial[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposableTexs.push(t);
    return t;
  };

  const createSignCanvasTexture = (
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  ): THREE.CanvasTexture | null => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    draw(ctx, width, height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return trackTex(tex);
  };

  const [sx, , sz] = worldData.spawnPoint;

  // Verified 6 Electric Shuttle Stop Shelters (strictly grounded, outside buildings & clear of arrival corridor [214..220, 295..315])
  const shuttleStopSpecs: ReadonlyArray<{
    id: string;
    name: string;
    routeHint: string;
    x: number;
    z: number;
    faceX: number;
    faceZ: number;
  }> = [
    {
      id: "central_library",
      name: "CENTRAL LIBRARY STOP",
      routeHint: "ROUTE A  |  CENTRAL LIBRARY & MAIN OFFICE",
      x: 239.8,
      z: 289.2,
      faceX: 239.9,
      faceZ: 292.9,
    },
    {
      id: "jinnah_auditorium",
      name: "JINNAH AUDITORIUM STOP",
      routeHint: "ROUTE A  |  JINNAH AUDITORIUM PROMENADE",
      x: 288.6,
      z: 174.0,
      faceX: 292.4,
      faceZ: 174.0,
    },
    {
      id: "sports_medical",
      name: "SPORTS COMPLEX & MEDICAL STOP",
      routeHint: "ROUTE A  |  ATHLETICS & S3H BOULEVARD",
      x: 288.6,
      z: 12.3,
      faceX: 292.4,
      faceZ: 12.1,
    },
    {
      id: "concordia_1",
      name: "CONCORDIA 1 STOP",
      routeHint: "ROUTE B  |  NORTH COMMONS & DINING",
      x: -18.2,
      z: -142.6,
      faceX: -18.1,
      faceZ: -146.4,
    },
    {
      id: "sada_igis",
      name: "SADA & IGIS STOP",
      routeHint: "ROUTE B  |  DESIGN & GEO-SCIENCES",
      x: -139.8,
      z: -46.1,
      faceX: -143.5,
      faceZ: -47.4,
    },
    {
      id: "seecs_concordia_2",
      name: "SEECS & CONCORDIA 2 STOP",
      routeHint: "ROUTE B  |  COMPUTING & WEST COMMONS",
      x: -78.6,
      z: 272.4,
      faceX: -82.4,
      faceZ: 273.5,
    },
  ];

  const protectedZones: ClearanceZone[] = [
    { x: sx, z: sz, radius: 5.5 }, // Spawn
    { x: 221.5, z: 297.0, radius: 6.0 }, // Bilal Qureshi Transit Plaza
    { x: 225.0, z: 303.5, radius: 4.5 }, // Parked Commuter Motorcycle
    { x: 227.5, z: 300.5, radius: 4.8 }, // Parked Touring Motorcycle
    { x: 226.0, z: 294.0, radius: 4.2 }, // Transit Bike Bay North
    { x: 229.5, z: 295.5, radius: 4.5 }, // Transit Bike Bay East
    { x: 218.0, z: 314.0, radius: 3.2 }, // Tariq
    { x: 206.0, z: 294.0, radius: 3.2 }, // Hamza
    { x: 192.0, z: 304.0, radius: 3.2 }, // Amina Rauf (west marker)
    { x: 211.5, z: 304.5, radius: 2.8 }, // Amina Rauf (plaza standing)
    { x: 205.5, z: 324.5, radius: 2.4 }, // Naveed Ansari
    { x: -10.0, z: 266.0, radius: 3.2 }, // Dr. Saima
    { x: -202.0, z: 194.0, radius: 3.2 }, // Zara
    { x: -196.0, z: 198.0, radius: 2.8 }, // Zoya Malik
    { x: 220.4, z: 307.8, radius: 4.8 }, // Parked Touring Sedan
    { x: 216.0, z: 304.0, radius: 4.6 }, // Arrival Bay Drop-off Apron
    { x: 212.0, z: 178.0, radius: 5.0 }, // Parked Electric Shuttle
    { x: -12.0, z: 256.0, radius: 4.4 }, // Parked Sport Hatch
    { x: -128.0, z: -118.0, radius: 3.0 }, // Parked E-Scooter
    { x: sx - 14, z: sz + 11, radius: 3.8 }, // Plaza Planter
    { x: 203.0, z: 326.0, radius: 4.6 }, // Espresso Kiosk
    { x: 262.0, z: 348.0, radius: 5.4 }, // Shop Columns (clear of all traffic lanes, shuttle & buildings)
    { x: 274.0, z: 348.0, radius: 5.4 }, // Shop Balcony (clear of all traffic lanes, shuttle & buildings)
    ...shuttleStopSpecs.map((st) => ({ x: st.x, z: st.z, radius: 3.6 })),
  ];

  // Keep direct pedestrian walkway from spawn (224.43, 311.2) to Bilal (221.5, 297.0) and transit apron 100% clear
  const isInArrivalTransitCorridor = (x: number, z: number): boolean =>
    (x >= 214.0 && x <= 232.0 && z >= 294.0 && z <= 316.0) ||
    distanceToSegmentXZ(x, z, 224.43, 311.2, 221.5, 297.0) < 4.4;

  const isPointInsidePolygon = (px: number, pz: number, poly: [number, number][]): boolean => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i]!;
      const [xj, zj] = poly[j]!;
      const intersect =
        zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  };

  const isInsideAnyBuilding = (px: number, pz: number, pad = 0.8): boolean => {
    for (const b of worldData.buildings) {
      if (
        px < b.bbox.minX - pad ||
        px > b.bbox.maxX + pad ||
        pz < b.bbox.minZ - pad ||
        pz > b.bbox.maxZ + pad
      ) {
        continue;
      }
      if (isPointInsidePolygon(px, pz, b.footprint)) return true;
    }
    return false;
  };

  const isNearAnyRoad = (px: number, pz: number, pad = 2.0): boolean => {
    for (const r of worldData.roads) {
      const limit = r.width * 0.5 + pad;
      if (
        px < r.bbox.minX - limit ||
        px > r.bbox.maxX + limit ||
        pz < r.bbox.minZ - limit ||
        pz > r.bbox.maxZ + limit
      ) {
        continue;
      }
      for (let i = 0; i < r.points.length - 1; i++) {
        const [ax, az] = r.points[i]!;
        const [bx, bz] = r.points[i + 1]!;
        if (distanceToSegmentXZ(px, pz, ax, az, bx, bz) < limit) {
          return true;
        }
      }
    }
    return false;
  };

  // ---------------------------------------------------------------------------
  // 1. Potohar Campus Terrain Mesh (1560 m x 1560 m) — Crisp 1K Lawn
  // ---------------------------------------------------------------------------
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(1560, 1560, 148, 148));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = sampleTerrainHeight(x, z);
    posAttr.setY(i, h);

    const dist = Math.hypot(x, z);
    const outer = Math.max(0, Math.min(1, (dist - 440) / 260));
    const micro = Math.sin(x * 0.04) * Math.cos(z * 0.04) * 0.024;
    const r = Math.max(0.92, Math.min(1.04, 0.95 + outer * 0.07 + micro));
    const g = Math.max(0.92, Math.min(1.04, 1.01 - outer * 0.05 + micro));
    const b = Math.max(0.92, Math.min(1.04, 0.945 - outer * 0.015 + micro * 0.5));
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(terrainGeo, pbr.grassLawn);
  terrainMesh.name = "H12_Terrain";
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // ---------------------------------------------------------------------------
  // 2. Panoramic 360-Degree Margalla Hills & Potohar Horizon Skyline (M11-T03, M17-T03)
  //    Two layered atmospheric mountain rings spanning radius 750..1350 m outside [-520..520]
  // ---------------------------------------------------------------------------
  const innerHillsGeo = trackGeo(buildPanoramicSkylineRing(750, 1030, 128, 12, 1.0, false));
  const innerHillsMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  const innerHillsMesh = new THREE.Mesh(innerHillsGeo, innerHillsMat);
  innerHillsMesh.name = "H12_MargallaFoothills";
  root.add(innerHillsMesh);

  const outerHillsGeo = trackGeo(buildPanoramicSkylineRing(1000, 1350, 128, 12, 1.48, true));
  const outerHillsMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.98,
      metalness: 0.0,
    })
  );
  const outerHillsMesh = new THREE.Mesh(outerHillsGeo, outerHillsMat);
  outerHillsMesh.name = "H12_MargallaHills";
  root.add(outerHillsMesh);

  // ---------------------------------------------------------------------------
  // 3. NUST Central Library & Main Office Travertine Arrival Plaza
  //    Terrain-conforming paver deck + recessed perimeter stone apron border
  // ---------------------------------------------------------------------------
  const plazaCenterX = sx - 6;
  const plazaCenterZ = sz;
  const plazaRadiusM = 22.2;
  const plazaGeo = trackGeo(
    buildTerrainConformingPlazaDisc(plazaCenterX, plazaCenterZ, plazaRadiusM, 0.052, 10, 48)
  );
  const plazaMesh = new THREE.Mesh(plazaGeo, pbr.travertinePlaza);
  plazaMesh.name = "H12_ArrivalPlaza";
  plazaMesh.receiveShadow = true;
  root.add(plazaMesh);

  const planterX = sx - 14;
  const planterZ = sz + 11;
  const planterGeo = trackGeo(new THREE.CylinderGeometry(3.0, 3.4, 0.65, 24));
  const planterMesh = new THREE.Mesh(planterGeo, pbr.sandstoneMasonry);
  planterMesh.position.set(planterX, sampleTerrainHeight(planterX, planterZ) + 0.3, planterZ);
  planterMesh.castShadow = true;
  planterMesh.receiveShadow = true;
  root.add(planterMesh);

  // ---------------------------------------------------------------------------
  // 4. Campus Roads, Footways, Batched Raised Concrete Curbs & Zebra Crosswalks
  // ---------------------------------------------------------------------------
  const roadGroup = new THREE.Group();
  roadGroup.name = "H12_Roads";
  const roadById = new Map<string, WorldRoad>();
  const lampPositions: THREE.Vector3[] = [];
  const curvedLampPlacements: LampPlacement[] = [];
  const doubleLampPlacements: LampPlacement[] = [];
  const mainRoadGeos: THREE.BufferGeometry[] = [];
  const minorRoadGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];

  const arrivalBayRoad = worldData.roads.find((r) => r.id === "road_1213442936") ?? null;
  const plazaApronCurb = buildPlazaPerimeterApronCurb(
    plazaCenterX,
    plazaCenterZ,
    plazaRadiusM - 0.32,
    plazaRadiusM + 0.48,
    0.045,
    0.082,
    -0.14,
    48,
    (mx, mz) => {
      if (!arrivalBayRoad || arrivalBayRoad.points.length < 2) return false;
      const [ax, az] = arrivalBayRoad.points[0]!;
      const [bx, bz] = arrivalBayRoad.points[arrivalBayRoad.points.length - 1]!;
      return distanceToSegmentXZ(mx, mz, ax, az, bx, bz) < arrivalBayRoad.width * 0.5 + 0.42;
    }
  );
  if (plazaApronCurb) curbGeos.push(plazaApronCurb);

  for (const r of worldData.roads) {
    roadById.set(r.id, r);
    const geo = buildPolylineRibbon(r.points, r.width, 0.09, 9.0);
    if (geo) {
      if (r.width >= 7.5 || r.name === "Scholar Avenue") mainRoadGeos.push(geo);
      else minorRoadGeos.push(geo);
    }

    const isPrimary = r.width >= 7.0;
    const isScholarAve = r.name === "Scholar Avenue";
    const hasCurbs = isPrimary || isScholarAve || CURB_ROAD_IDS.has(r.id);

    if (hasCurbs) {
      const curbOffset = r.width * 0.5 + 0.11;
      const leftCurb = buildCurbStripGeometry(r.points, -curbOffset, 0.22, 0.14, 0.06);
      const rightCurb = buildCurbStripGeometry(r.points, curbOffset, 0.22, 0.14, 0.06);
      if (leftCurb) curbGeos.push(leftCurb);
      if (rightCurb) curbGeos.push(rightCurb);
    } else if (r.id === "road_1213442936" && r.points.length >= 2) {
      const apronOffset = r.width * 0.5 + 0.17;
      const leftApron = buildCurbStripGeometry(r.points, -apronOffset, 0.34, 0.056, 0.05);
      const rightApron = buildCurbStripGeometry(r.points, apronOffset, 0.34, 0.056, 0.05);
      if (leftApron) curbGeos.push(leftApron);
      if (rightApron) curbGeos.push(rightApron);

      const [ax, az] = r.points[0]!;
      const [bx, bz] = r.points[1]!;
      const segLen = Math.hypot(bx - ax, bz - az) || 1;
      const dirX = (bx - ax) / segLen;
      const dirZ = (bz - az) / segLen;
      const rightX = -dirZ;
      const rightZ = dirX;
      const capHalfSpan = r.width * 0.5 + 0.34;
      const capPoints: [number, number][] = [
        [ax - rightX * capHalfSpan, az - rightZ * capHalfSpan],
        [ax + rightX * capHalfSpan, az + rightZ * capHalfSpan],
      ];
      const northCap = buildCurbStripGeometry(capPoints, 0.21, 0.42, 0.056, 0.05);
      if (northCap) curbGeos.push(northCap);
    }

    const hasSidewalkLamps = isPrimary || CURB_ROAD_IDS.has(r.id) || r.id === "road_1213442936";
    if (hasSidewalkLamps) {
      const spacingM = isPrimary ? 38 : 34;
      let accum = isPrimary ? 15 : 14;
      for (let i = 0; i < r.points.length - 1; i++) {
        const [x0, z0] = r.points[i]!;
        const [x1, z1] = r.points[i + 1]!;
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1) continue;
        const dx = (x1 - x0) / len;
        const dz = (z1 - z0) / len;
        const rx = -dz;
        const rz = dx;
        while (accum < len) {
          const lx = x0 + dx * accum + rx * (r.width * 0.5 + 1.05);
          const lz = z0 + dz * accum + rz * (r.width * 0.5 + 1.05);
          if (
            lampPositions.length < 168 &&
            !isInsideAnyBuilding(lx, lz, 1.0) &&
            isClearOfZones(lx, lz, protectedZones, 0.6)
          ) {
            const ly = sampleTerrainHeight(lx, lz);
            const rotY = Math.atan2(rx, rz);
            lampPositions.push(new THREE.Vector3(lx, ly, lz));
            curvedLampPlacements.push({ x: lx, y: ly, z: lz, rotY });
          }
          accum += spacingM;
        }
        accum -= len;
      }
    }
  }

  const scholarSouth = roadById.get("road_209668232");
  const scholarNorth = roadById.get("road_209668233");
  if (scholarSouth && scholarNorth) {
    const medianLampCount = 10;
    for (let i = 0; i < medianLampCount; i++) {
      const frac = 0.08 + (i / (medianLampCount - 1)) * 0.84;
      const sPt = sampleRoadPoint(scholarSouth, frac);
      const nPt = sampleRoadPoint(scholarNorth, 1 - frac);
      if (!sPt || !nPt) continue;
      const mx = (sPt.x + nPt.x) * 0.5;
      const mz = (sPt.z + nPt.z) * 0.5;
      if (isInsideAnyBuilding(mx, mz, 1.0)) continue;
      const my = sampleTerrainHeight(mx, mz);
      const rotY = Math.atan2(sPt.rightX, sPt.rightZ);
      lampPositions.push(new THREE.Vector3(mx, my, mz));
      doubleLampPlacements.push({ x: mx, y: my, z: mz, rotY });
    }
  }

  if (mainRoadGeos.length > 0) {
    const mergedMain = mergeGeometries(mainRoadGeos, false);
    for (const g of mainRoadGeos) g.dispose();
    if (mergedMain) {
      trackGeo(mergedMain);
      const mesh = new THREE.Mesh(mergedMain, pbr.asphaltRoad);
      mesh.receiveShadow = true;
      roadGroup.add(mesh);
    }
  }
  if (minorRoadGeos.length > 0) {
    const mergedMinor = mergeGeometries(minorRoadGeos, false);
    for (const g of minorRoadGeos) g.dispose();
    if (mergedMinor) {
      trackGeo(mergedMinor);
      const mesh = new THREE.Mesh(mergedMinor, pbr.asphalt);
      mesh.receiveShadow = true;
      roadGroup.add(mesh);
    }
  }
  if (curbGeos.length > 0) {
    const mergedCurbs = mergeStaticGeometries(curbGeos);
    if (mergedCurbs) {
      trackGeo(mergedCurbs);
      const curbMesh = new THREE.Mesh(mergedCurbs, pbr.archConcrete);
      curbMesh.name = "H12_RaisedCurbs";
      curbMesh.castShadow = false;
      curbMesh.receiveShadow = true;
      roadGroup.add(curbMesh);
    }
  }

  const crosswalkSpecs: ReadonlyArray<[string, number]> = [
    ["road_1213442936", 0.24],
    ["road_1213442936", 0.78],
    ["road_1213442937", 0.28],
    ["road_1213442937", 0.48],
    ["road_260070668", 0.62],
    ["road_260070668", 0.72],
    ["road_209668232", 0.04],
    ["road_209668233", 0.96],
    ["road_209668232", 0.3],
    ["road_209668233", 0.7],
    ["road_209668232", 0.96],
    ["road_209668233", 0.05],
    ["road_273360485", 0.455],
    ["road_273360485", 0.495],
  ];
  const crosswalkGeos: THREE.BufferGeometry[] = [];
  for (const [roadId, frac] of crosswalkSpecs) {
    const road = roadById.get(roadId);
    if (!road) continue;
    const sample = sampleRoadPoint(road, frac);
    if (sample) {
      crosswalkGeos.push(buildZebraCrosswalkGeometry(sample));
    }
  }
  if (crosswalkGeos.length > 0) {
    const mergedCrosswalks = mergeGeometries(crosswalkGeos, false);
    for (const g of crosswalkGeos) g.dispose();
    if (mergedCrosswalks) {
      trackGeo(mergedCrosswalks);
      const crosswalkMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: "#f2efe8",
          roughness: 0.78,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      );
      const crosswalkMesh = new THREE.Mesh(mergedCrosswalks, crosswalkMat);
      crosswalkMesh.name = "H12_ZebraCrosswalks";
      crosswalkMesh.receiveShadow = true;
      roadGroup.add(crosswalkMesh);
    }
  }
  root.add(roadGroup);

  const walkGeos: THREE.BufferGeometry[] = [];
  for (const w of worldData.footways) {
    const geo = buildPolylineRibbon(w.points, w.width, 0.06, 4.0);
    if (geo) walkGeos.push(geo);
  }
  if (walkGeos.length > 0) {
    const mergedWalk = mergeGeometries(walkGeos, false);
    for (const g of walkGeos) g.dispose();
    if (mergedWalk) {
      trackGeo(mergedWalk);
      const walkMesh = new THREE.Mesh(mergedWalk, pbr.travertine);
      walkMesh.name = "H12_Footways";
      walkMesh.receiveShadow = true;
      root.add(walkMesh);
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Sports Pitches (8, batched) & Animated Campus Reflection Pond (1)
  // ---------------------------------------------------------------------------
  const pitchGeos: THREE.BufferGeometry[] = [];
  for (const p of worldData.sportsPitches) {
    const shape = new THREE.Shape();
    p.polygon.forEach(([x, z], idx) => {
      if (idx === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    const y = sampleTerrainHeight(p.centroid[0], p.centroid[1]) + 0.07;
    g.translate(0, y, 0);
    pitchGeos.push(g);
  }
  const mergedPitches = mergeStaticGeometries(pitchGeos);
  if (mergedPitches) {
    trackGeo(mergedPitches);
    const pitchMesh = new THREE.Mesh(mergedPitches, pbr.sportsTurf);
    pitchMesh.name = "H12_SportsPitches";
    pitchMesh.receiveShadow = true;
    root.add(pitchMesh);
  }

  for (const w of worldData.waterBodies) {
    const shape = new THREE.Shape();
    w.polygon.forEach(([x, z], idx) => {
      if (idx === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const g = trackGeo(new THREE.ShapeGeometry(shape));
    g.rotateX(-Math.PI / 2);
    const y = sampleTerrainHeight(w.centroid[0], w.centroid[1]) + 0.06;
    g.translate(0, y, 0);
    const mesh = new THREE.Mesh(g, pbr.water);
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // ---------------------------------------------------------------------------
  // 6. 62 Real-Footprint NUST H-12 Modernist Buildings, Hero Architectural
  //    Landmarks & Crisp Readable 3D Fascia Signage (M15-T01..T04)
  // ---------------------------------------------------------------------------
  const tileGroups = new Map<string, { group: THREE.Group; centerX: number; centerZ: number }>();
  const getTileGroup = (x: number, z: number): THREE.Group => {
    const tx = Math.floor(x / 256);
    const tz = Math.floor(z / 256);
    const id = `tile_${tx}_${tz}`;
    let entry = tileGroups.get(id);
    if (!entry) {
      const g = new THREE.Group();
      g.name = id;
      root.add(g);
      entry = { group: g, centerX: (tx + 0.5) * 256, centerZ: (tz + 0.5) * 256 };
      tileGroups.set(id, entry);
    }
    return entry.group;
  };

  const landmarkBuildingIds = new Set(worldData.landmarks.map((lm) => lm.buildingId));
  const solarPanelGeo = new THREE.BoxGeometry(8.5, 0.25, 4.8);
  const hvacGeo = new THREE.BoxGeometry(3.4, 1.6, 2.8);
  const penthouseGeo = new THREE.BoxGeometry(6.8, 2.1, 4.6);
  const columnTallGeo = new THREE.CylinderGeometry(0.36, 0.42, 6.2, 12);
  const awningSlabGeo = new THREE.BoxGeometry(7.6, 0.34, 3.3);
  const awningTrimGeo = new THREE.BoxGeometry(7.9, 0.16, 3.55);
  const awningPierGeo = new THREE.BoxGeometry(0.32, 4.3, 0.32);
  const stepWideGeo = new THREE.BoxGeometry(7.8, 0.26, 1.3);
  const signBackerFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#1d242b", roughness: 0.52, metalness: 0.48 })
  );

  interface TileStaticBucket {
    material: THREE.Material;
    castShadow: boolean;
    receiveShadow: boolean;
    geos: THREE.BufferGeometry[];
  }
  const tileStaticBuckets = new Map<string, Map<string, TileStaticBucket>>();
  const pushTileStaticGeo = (
    tileId: string,
    bucketKey: string,
    material: THREE.Material,
    geo: THREE.BufferGeometry,
    castShadow: boolean,
    receiveShadow: boolean
  ): void => {
    let perTile = tileStaticBuckets.get(tileId);
    if (!perTile) {
      perTile = new Map();
      tileStaticBuckets.set(tileId, perTile);
    }
    let bucket = perTile.get(bucketKey);
    if (!bucket) {
      const skipDetailShadow =
        bucketKey.includes("glass") ||
        bucketKey.includes("brise_soleil") ||
        bucketKey.includes("trim") ||
        bucketKey.includes("parapet") ||
        bucketKey.includes("step");
      bucket = {
        material,
        castShadow: castShadow && !skipDetailShadow,
        receiveShadow,
        geos: [],
      };
      perTile.set(bucketKey, bucket);
    }
    bucket.geos.push(geo);
  };

  const bakeMatrix = new THREE.Matrix4();
  const bakePos = new THREE.Vector3();
  const bakeQuat = new THREE.Quaternion();
  const bakeEuler = new THREE.Euler();
  const bakeScale = new THREE.Vector3(1, 1, 1);
  const porticoParentMat = new THREE.Matrix4();
  const porticoLocalMat = new THREE.Matrix4();

  const mountArchitecturalFasciaSign = (
    tileGroup: THREE.Group,
    spec: HeroLandmarkSpec,
    worldX: number,
    worldY: number,
    worldZ: number,
    yawRad: number,
    widthM: number,
    heightM: number,
    suffix = ""
  ): void => {
    const signGroup = new THREE.Group();
    signGroup.name = `H12_LandmarkSign_${spec.title.replace(/[^A-Za-z0-9]/g, "_")}${suffix}`;
    signGroup.position.set(worldX, worldY, worldZ);
    signGroup.rotation.y = yawRad;

    // Solid dark architectural aluminum sign cabinet (provides standoff so face NEVER z-fights walls)
    const cabinet = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(widthM + 0.22, heightM + 0.2, 0.18)),
      signBackerFrameMat
    );
    cabinet.castShadow = false;
    cabinet.receiveShadow = true;
    signGroup.add(cabinet);

    // Crisp 1024x256 (exact 4:1 aspect ratio) high-contrast architectural fascia typography
    const signTex = createSignCanvasTexture(1024, 256, (ctx, w, h) => {
      ctx.fillStyle = spec.headerBgHex;
      ctx.fillRect(0, 0, w, h);

      // Architectural top & bottom brass/gold trim bands
      ctx.fillStyle = spec.accentHex;
      ctx.fillRect(0, 0, w, 16);
      ctx.fillRect(0, h - 14, w, 14);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 26, w - 36, h - 52);

      // Bold primary verified public landmark name (auto-constrained to never clip!)
      ctx.fillStyle = "#f9f6ef";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const titleFontSize = spec.title.length > 16 ? 68 : spec.title.length > 10 ? 78 : 92;
      ctx.font = `800 ${titleFontSize}px "Inter", "Segoe UI", sans-serif`;
      ctx.fillText(spec.title, w * 0.5, h * 0.43, w - 92);

      // Crisp subtitle rule & verified campus descriptor
      ctx.fillStyle = spec.accentHex;
      ctx.font = '600 27px "Inter", "Segoe UI", sans-serif';
      ctx.fillText(spec.subtitle, w * 0.5, h * 0.77, w - 108);
    });

    const faceMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: signTex ?? undefined,
        roughness: 0.48,
        metalness: 0.08,
      })
    );
    const facePlane = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(widthM, heightM)), faceMat);
    // Positioned cleanly proud (+0.105 m) in front of the 0.18 m cabinet face (+0.09 m) -> zero z-fighting
    facePlane.position.set(0, 0, 0.105);
    signGroup.add(facePlane);

    tileGroup.add(signGroup);
  };

  interface SelectedEdge {
    mx: number;
    mz: number;
    nx: number;
    nz: number;
    segLen: number;
  }

  const pickBestEntranceEdge = (
    ring: [number, number][],
    b: WorldBuilding,
    preferredIdx?: number
  ): SelectedEdge | null => {
    if (preferredIdx !== undefined && preferredIdx >= 0 && preferredIdx < ring.length) {
      const [x0, z0] = ring[preferredIdx]!;
      const [x1, z1] = ring[(preferredIdx + 1) % ring.length]!;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen >= 5.5) {
        return {
          mx: (x0 + x1) * 0.5,
          mz: (z0 + z1) * 0.5,
          nx: dz / segLen,
          nz: -dx / segLen,
          segLen,
        };
      }
    }

    const targetX = b.centroid[0] > 140 ? sx : 0;
    const targetZ = b.centroid[0] > 140 ? sz : 0;
    let best: (SelectedEdge & { score: number }) | null = null;

    for (let i = 0; i < ring.length; i++) {
      const [x0, z0] = ring[i]!;
      const [x1, z1] = ring[(i + 1) % ring.length]!;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 6.4) continue;

      const nx = dz / segLen;
      const nz = -dx / segLen;
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const projX = mx + nx * 1.8;
      const projZ = mz + nz * 1.8;
      if (!isClearOfZones(projX, projZ, protectedZones, 0.8)) continue;

      const toTargetX = targetX - mx;
      const toTargetZ = targetZ - mz;
      const toTargetLen = Math.hypot(toTargetX, toTargetZ) || 1;
      const facingScore = (nx * toTargetX + nz * toTargetZ) / toTargetLen;
      const score = facingScore * 12 + Math.min(segLen, 18) * 0.4;
      if (!best || score > best.score) {
        best = { mx, mz, nx, nz, segLen, score };
      }
    }
    return best;
  };

  for (const b of worldData.buildings) {
    const tileG = getTileGroup(b.centroid[0], b.centroid[1]);
    const tileId = tileG.name;
    const { wallGeo, plinthGeo, briseSoleilGeo, corniceParapetGeo, roofGeo } =
      buildBuildingGeometries(b);

    pushTileStaticGeo(tileId, `wall_${b.style}`, materialForStyle(b.style, pbr), wallGeo, true, true);
    const plinthChoice = plinthMaterialForStyle(b.style, pbr);
    pushTileStaticGeo(tileId, plinthChoice.key, plinthChoice.material, plinthGeo, true, true);
    if (briseSoleilGeo) {
      pushTileStaticGeo(tileId, "brise_soleil", pbr.briseSoleil, briseSoleilGeo, true, true);
    }
    pushTileStaticGeo(tileId, "roof_gravel", pbr.roofGravel, roofGeo, false, true);
    pushTileStaticGeo(tileId, "cornice_concrete", pbr.plasterWarm, corniceParapetGeo, true, true);

    const baseY = sampleTerrainHeight(b.centroid[0], b.centroid[1]);
    const roofY = baseY + b.height + 0.1;

    // Rooftop solar arrays, mechanical penthouses & HVAC units
    if (b.areaM2 > 450 && isPointInsidePolygon(b.centroid[0], b.centroid[1], b.footprint)) {
      if (b.id !== "bld_209836876") {
        // Skip flat solar panel atop Jinnah Auditorium's sculpted barrel vault
        bakePos.set(b.centroid[0], roofY + 0.45, b.centroid[1]);
        bakeEuler.set(0.22, 0, 0);
        bakeQuat.setFromEuler(bakeEuler);
        bakeMatrix.compose(bakePos, bakeQuat, bakeScale);
        pushTileStaticGeo(
          tileId,
          "roof_solar",
          pbr.roofSolar,
          cloneTransformedGeo(solarPanelGeo, bakeMatrix),
          false,
          true
        );
      }

      if (isPointInsidePolygon(b.centroid[0] + 6, b.centroid[1] - 4, b.footprint)) {
        bakePos.set(b.centroid[0] + 6, roofY + 0.85, b.centroid[1] - 4);
        bakeQuat.identity();
        bakeMatrix.compose(bakePos, bakeQuat, bakeScale);
        pushTileStaticGeo(
          tileId,
          "arch_concrete",
          pbr.archConcrete,
          cloneTransformedGeo(b.areaM2 > 1400 ? penthouseGeo : hvacGeo, bakeMatrix),
          true,
          true
        );
      }
    }

    const heroSpec = HERO_LANDMARK_SPECS[b.id];
    const isHeroOrLandmark = Boolean(heroSpec) || landmarkBuildingIds.has(b.id);
    if (!isHeroOrLandmark) continue;

    const ring = ensureOutwardRing(b.footprint);
    const edge = pickBestEntranceEdge(ring, b, heroSpec?.preferredEdgeIdx);
    if (!edge) continue;

    const edgeGroundY = sampleTerrainHeight(edge.mx, edge.mz);
    const edgeYaw = Math.atan2(edge.nx, edge.nz);
    bakePos.set(edge.mx, edgeGroundY, edge.mz);
    bakeEuler.set(0, edgeYaw, 0);
    bakeQuat.setFromEuler(bakeEuler);
    porticoParentMat.compose(bakePos, bakeQuat, bakeScale);

    const pushPorticoPart = (
      bucketKey: string,
      mat: THREE.Material,
      partGeo: THREE.BufferGeometry,
      lx: number,
      ly: number,
      lz: number
    ): void => {
      porticoLocalMat.makeTranslation(lx, ly, lz);
      bakeMatrix.multiplyMatrices(porticoParentMat, porticoLocalMat);
      pushTileStaticGeo(tileId, bucketKey, mat, cloneTransformedGeo(partGeo, bakeMatrix), true, true);
    };

    if (heroSpec?.heroKind === "library") {
      // NUST CENTRAL LIBRARY: 3-storey cantilevered concrete cornice, recessed triple-height dark
      // glass atrium curtain bay, vertical cream concrete fins, warm sandstone entry steps & bold fascia sign
      const bayW = Math.min(edge.segLen - 0.6, 8.2);
      const atriumH = Math.min(b.height - 2.2, 10.6);

      // Recessed triple-height dark-glass atrium frame protruding cleanly from main wall
      const atriumFrameGeo = new THREE.BoxGeometry(bayW, atriumH, 0.75);
      pushPorticoPart("arch_concrete", pbr.archConcrete, atriumFrameGeo, 0, 1.0 + atriumH * 0.5, 0.28);
      atriumFrameGeo.dispose();

      const atriumGlassGeo = new THREE.BoxGeometry(bayW - 0.9, atriumH - 0.8, 0.16);
      pushPorticoPart("dark_atrium_glass", pbr.darkAtriumGlass, atriumGlassGeo, 0, 1.0 + atriumH * 0.5, 0.64);
      atriumGlassGeo.dispose();

      // Vertical architectural cream brise-soleil fins framing the triple-height glass atrium
      const finGeo = new THREE.BoxGeometry(0.24, atriumH + 0.4, 0.82);
      for (let f = -2; f <= 2; f++) {
        pushPorticoPart("brise_soleil", pbr.briseSoleil, finGeo, f * (bayW * 0.21), 1.0 + atriumH * 0.5, 0.94);
      }
      finGeo.dispose();

      // Signature 3-storey cantilevered concrete cornice slab + warm soffit canopy above entrance
      const cantileverUpperGeo = new THREE.BoxGeometry(bayW + 2.4, 0.72, 3.1);
      pushPorticoPart("plaster_warm", pbr.plasterWarm, cantileverUpperGeo, 0, atriumH + 1.15, 1.55);
      cantileverUpperGeo.dispose();

      const entryCanopyGeo = new THREE.BoxGeometry(bayW + 1.2, 0.44, 3.4);
      pushPorticoPart("brise_soleil", pbr.briseSoleil, entryCanopyGeo, 0, 4.45, 1.72);
      entryCanopyGeo.dispose();

      // Monumental sandstone entry steps descending cleanly onto Arrival Plaza
      for (let st = 0; st < 3; st++) {
        const stepGeo = new THREE.BoxGeometry(bayW + 0.8 + st * 0.7, 0.24, 1.1 + st * 0.85);
        pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, stepGeo, 0, 0.58 - st * 0.22, 1.2 + st * 0.42);
        stepGeo.dispose();
      }

      // Bold readable 3D architectural fascia sign mounted cleanly on the cantilevered canopy
      const signDist = 3.55;
      mountArchitecturalFasciaSign(
        tileG,
        heroSpec,
        edge.mx + edge.nx * signDist,
        edgeGroundY + 5.45,
        edge.mz + edge.nz * signDist,
        edgeYaw,
        6.4,
        1.6
      );
    } else if (heroSpec?.heroKind === "auditorium") {
      // JINNAH AUDITORIUM: Sweeping barrel-vaulted monumental auditorium roof silhouette,
      // grand colonnade portico, wide stepped entrance plaza & bold fascia sign
      const vaultLen = 36.0;
      const vaultRadius = 15.2;
      const vaultGeo = new THREE.CylinderGeometry(
        vaultRadius,
        vaultRadius,
        vaultLen,
        24,
        1,
        false,
        0,
        Math.PI
      );
      // Orient cylinder arch horizontally across roof (+Y crown apex)
      vaultGeo.rotateZ(Math.PI * 0.5);
      vaultGeo.scale(1.0, 0.44, 1.0); // Graceful elliptical sweeping dome arch (~6.7 m rise)
      bakePos.set(b.centroid[0] + 2.0, roofY - 0.55, b.centroid[1]);
      bakeEuler.set(0, 0.42, 0);
      bakeQuat.setFromEuler(bakeEuler);
      bakeMatrix.compose(bakePos, bakeQuat, bakeScale);
      pushTileStaticGeo(tileId, "plaster_warm", pbr.plasterWarm, cloneTransformedGeo(vaultGeo, bakeMatrix), true, true);
      vaultGeo.dispose();

      // Sculpted architectural concrete arch ribs spanning the barrel vault
      const ribGeo = new THREE.CylinderGeometry(
        vaultRadius + 0.34,
        vaultRadius + 0.34,
        0.72,
        24,
        1,
        false,
        0,
        Math.PI
      );
      ribGeo.rotateZ(Math.PI * 0.5);
      ribGeo.scale(1.0, 0.45, 1.0);
      const ribParentMat = bakeMatrix.clone();
      const ribLocal = new THREE.Matrix4();
      for (const rOff of [-14.0, -7.0, 0.0, 7.0, 14.0]) {
        ribLocal.makeTranslation(rOff, 0, 0);
        bakeMatrix.multiplyMatrices(ribParentMat, ribLocal);
        pushTileStaticGeo(tileId, "arch_concrete", pbr.archConcrete, cloneTransformedGeo(ribGeo, bakeMatrix), true, true);
      }
      ribGeo.dispose();

      // Grand monumental colonnade portico & stepped sandstone entrance plaza
      const porticoW = Math.min(edge.segLen - 1.0, 13.6);
      const porticoRoofGeo = new THREE.BoxGeometry(porticoW + 1.6, 0.68, 4.2);
      pushPorticoPart("plaster_warm", pbr.plasterWarm, porticoRoofGeo, 0, 6.4, 2.1);
      porticoRoofGeo.dispose();

      const porticoFriezeGeo = new THREE.BoxGeometry(porticoW + 1.9, 0.28, 4.4);
      pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, porticoFriezeGeo, 0, 6.86, 2.1);
      porticoFriezeGeo.dispose();

      for (let c = -2; c <= 2; c++) {
        pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, columnTallGeo, c * (porticoW * 0.21), 3.1, 3.6);
      }
      for (let st = 0; st < 3; st++) {
        const stepGeo = new THREE.BoxGeometry(porticoW + 1.2 + st * 0.9, 0.26, 1.5 + st * 0.9);
        pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, stepGeo, 0, 0.62 - st * 0.22, 2.2 + st * 0.48);
        stepGeo.dispose();
      }

      mountArchitecturalFasciaSign(
        tileG,
        heroSpec,
        edge.mx + edge.nx * 4.38,
        edgeGroundY + 7.55,
        edge.mz + edge.nz * 4.38,
        edgeYaw,
        6.4,
        1.6
      );
    } else if (heroSpec?.heroKind === "main_office") {
      // NUST MAIN OFFICE: Grand modernist colonnade + recessed brise-soleil sun-screen + fascia signage
      const porticoW = Math.min(edge.segLen - 1.0, 14.0);
      const colonnadeRoofGeo = new THREE.BoxGeometry(porticoW + 1.4, 0.62, 3.8);
      pushPorticoPart("plaster_warm", pbr.plasterWarm, colonnadeRoofGeo, 0, 6.3, 1.9);
      colonnadeRoofGeo.dispose();

      // Recessed dark-glass + cream concrete brise-soleil sun-screen above the colonnade
      const screenH = Math.min(b.height - 7.4, 7.6);
      if (screenH > 2.2) {
        const glassBackGeo = new THREE.BoxGeometry(porticoW - 1.2, screenH, 0.22);
        pushPorticoPart("dark_atrium_glass", pbr.darkAtriumGlass, glassBackGeo, 0, 6.6 + screenH * 0.5, 0.26);
        glassBackGeo.dispose();

        const vFinGeo = new THREE.BoxGeometry(0.22, screenH + 0.2, 0.72);
        for (let f = -4; f <= 4; f++) {
          pushPorticoPart("brise_soleil", pbr.briseSoleil, vFinGeo, f * (porticoW * 0.1), 6.6 + screenH * 0.5, 0.54);
        }
        vFinGeo.dispose();
      }

      for (let c = -2; c <= 2; c++) {
        pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, columnTallGeo, c * (porticoW * 0.21), 3.1, 3.3);
      }
      pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, stepWideGeo, 0, 0.22, 3.2);

      mountArchitecturalFasciaSign(
        tileG,
        heroSpec,
        edge.mx + edge.nx * 3.96,
        edgeGroundY + 7.35,
        edge.mz + edge.nz * 3.96,
        edgeYaw,
        6.4,
        1.6
      );

      // Secondary high fascia sign facing directly onto Arrival Plaza / Scholar Avenue
      if (heroSpec.secondarySignEdgeIdx !== undefined) {
        const secEdge = pickBestEntranceEdge(ring, b, heroSpec.secondarySignEdgeIdx);
        if (secEdge) {
          const secYaw = Math.atan2(secEdge.nx, secEdge.nz);
          const secGroundY = sampleTerrainHeight(secEdge.mx, secEdge.mz);
          mountArchitecturalFasciaSign(
            tileG,
            heroSpec,
            secEdge.mx + secEdge.nx * 0.58,
            secGroundY + 9.2,
            secEdge.mz + secEdge.nz * 0.58,
            secYaw,
            6.0,
            1.5,
            "_Plaza"
          );
        }
      }
    } else {
      // Shaded grand modernist entry portico + distinct accent fascia for SEECS, SADA, S3H, SCME,
      // ASAB, IGIS, SCEE (NICE), NSHS, Concordia 1, Concordia 2, Sports Complex & remaining landmarks
      pushPorticoPart("arch_concrete", pbr.archConcrete, awningSlabGeo, 0, 3.85, 1.55);
      pushPorticoPart("brise_soleil", pbr.briseSoleil, awningTrimGeo, 0, 4.1, 1.55);
      pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, awningPierGeo, -3.25, 1.85, 2.85);
      pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, awningPierGeo, 3.25, 1.85, 2.85);
      pushPorticoPart("sandstone_masonry", pbr.sandstoneMasonry, stepWideGeo, 0, 0.14, 2.2);

      if (heroSpec) {
        // Vertical dark glass entry transom behind canopy
        const entryGlassGeo = new THREE.BoxGeometry(5.6, 3.4, 0.18);
        pushPorticoPart("dark_atrium_glass", pbr.darkAtriumGlass, entryGlassGeo, 0, 1.9, 0.24);
        entryGlassGeo.dispose();

        // Crisp readable 3D architectural fascia sign mounted cleanly atop the entrance canopy front
        mountArchitecturalFasciaSign(
          tileG,
          heroSpec,
          edge.mx + edge.nx * 3.46,
          edgeGroundY + 4.92,
          edge.mz + edge.nz * 3.46,
          edgeYaw,
          5.6,
          1.4
        );
      }
    }
  }

  solarPanelGeo.dispose();
  hvacGeo.dispose();
  penthouseGeo.dispose();
  columnTallGeo.dispose();
  awningSlabGeo.dispose();
  awningTrimGeo.dispose();
  awningPierGeo.dispose();
  stepWideGeo.dispose();

  for (const [tileId, perTile] of tileStaticBuckets) {
    const tileEntry = tileGroups.get(tileId);
    if (!tileEntry) continue;
    for (const [bucketKey, bucket] of perTile) {
      const merged = mergeStaticGeometries(bucket.geos);
      if (!merged) continue;
      trackGeo(merged);
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.name = `${tileId}_${bucketKey}`;
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      tileEntry.group.add(mesh);
    }
  }

  // ---------------------------------------------------------------------------
  // 6b. Vertical Slice Architectural Showcase Shopfronts & Cafe Pavilion (CC0 GLB)
  // ---------------------------------------------------------------------------
  const showcaseBuildings = SHOWCASE_SHOPFRONT_PLACEMENTS;

  for (const sb of showcaseBuildings) {
    const tileG = getTileGroup(sb.x, sb.z);
    const groundY = sampleTerrainHeight(sb.x, sb.z);

    const padGeo = trackGeo(new THREE.BoxGeometry(sb.padW, 0.56, sb.padD));
    const padMesh = new THREE.Mesh(padGeo, pbr.travertinePlaza);
    padMesh.name = `${sb.name}_Terrace`;
    padMesh.position.set(sb.x, groundY - 0.22, sb.z);
    padMesh.rotation.y = sb.rotY;
    padMesh.receiveShadow = true;
    padMesh.castShadow = false;
    tileG.add(padMesh);

    if (typeof window !== "undefined") {
      void cloneNormalizedGlb(sb.url, {
        targetHeightM: sb.targetHeightM,
        anchorBottom: true,
        castShadow: true,
        receiveShadow: true,
      })
        .then((glbGroup) => {
          if (disposed) {
            disposeClonedGroupMaterials(glbGroup);
            return;
          }
          glbGroup.name = sb.name;
          glbGroup.position.set(sb.x, groundY + 0.05, sb.z);
          glbGroup.rotation.y = sb.rotY;
          glbGroup.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return;
            if (Array.isArray(child.material)) {
              for (const m of child.material) {
                if (m) trackMat(m);
              }
            } else if (child.material) {
              trackMat(child.material);
            }
          });
          tileG.add(glbGroup);
        })
        .catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------------------
  // 6c. 6 Realistic Shaded Glass-and-Steel Electric Shuttle Stop Shelters (M16, M27-T02)
  // ---------------------------------------------------------------------------
  const shelterSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#283138", roughness: 0.44, metalness: 0.72 })
  );
  const shelterGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: "#c8e0e8",
      roughness: 0.12,
      metalness: 0.08,
      transparent: true,
      opacity: 0.42,
      clearcoat: 0.9,
      side: THREE.DoubleSide,
    })
  );
  const shelterGreenPoleMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#1c6b43", roughness: 0.42, metalness: 0.45 })
  );
  const shelterTimberMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#8c613e", roughness: 0.76, metalness: 0.04 })
  );

  // Shared crisp double-sided green "NUST E-SHUTTLE STOP" pole blade texture
  const eShuttleBladeTex = createSignCanvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = "#16613b";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#f2efe6";
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = "#e6b348";
    ctx.fillRect(20, 20, w - 40, 46);
    ctx.fillStyle = "#10281b";
    ctx.font = "bold 28px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("NUST", w * 0.5, 44);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("E-SHUTTLE", w * 0.5, 118);
    ctx.font = "bold 36px sans-serif";
    ctx.fillText("STOP", w * 0.5, 168);
    ctx.fillStyle = "#c8ebd6";
    ctx.font = "600 18px sans-serif";
    ctx.fillText("ELECTRIC TRANSIT", w * 0.5, 214);
  });
  const eShuttleBladeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: eShuttleBladeTex ?? undefined,
      roughness: 0.46,
      metalness: 0.08,
    })
  );

  const shelterDeckGeo = trackGeo(new THREE.BoxGeometry(5.0, 0.42, 2.45));
  const shelterRoofGeo = trackGeo(new THREE.BoxGeometry(4.85, 0.16, 2.25));
  const shelterPostGeo = trackGeo(new THREE.BoxGeometry(0.12, 2.7, 0.12));
  const shelterBackGlassGeo = trackGeo(new THREE.PlaneGeometry(4.3, 2.05));
  const shelterSideGlassGeo = trackGeo(new THREE.PlaneGeometry(1.75, 2.05));
  const shelterBenchSeatGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.09, 0.48));
  const shelterBenchBackGeo = trackGeo(new THREE.BoxGeometry(2.6, 0.34, 0.07));
  const shelterPoleGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 3.05, 10));
  const shelterBladeGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.68, 0.06));
  const shelterLedGeo = trackGeo(new THREE.BoxGeometry(4.1, 0.05, 0.14));

  for (const stop of shuttleStopSpecs) {
    const shGroup = new THREE.Group();
    shGroup.name = `H12_ShuttleShelter_${stop.id}`;
    const groundY = sampleTerrainHeight(stop.x, stop.z);
    shGroup.position.set(stop.x, groundY, stop.z);
    shGroup.rotation.y = Math.atan2(stop.faceX - stop.x, stop.faceZ - stop.z);

    // Grounded concrete boarding platform (sinks -0.20 m below grade so slopes never float)
    const deck = new THREE.Mesh(shelterDeckGeo, pbr.archConcrete);
    deck.position.set(0, 0.01, 0);
    deck.receiveShadow = true;
    deck.castShadow = false;
    shGroup.add(deck);

    // 4 charcoal steel columns + cantilevered roof canopy
    for (const [px, pz] of [
      [-2.18, -0.88],
      [2.18, -0.88],
      [-2.18, 0.62],
      [2.18, 0.62],
    ] as const) {
      const post = new THREE.Mesh(shelterPostGeo, shelterSteelMat);
      post.position.set(px, 1.48, pz);
      post.castShadow = true;
      shGroup.add(post);
    }

    const roof = new THREE.Mesh(shelterRoofGeo, shelterSteelMat);
    roof.position.set(0, 2.86, -0.05);
    roof.rotation.x = -0.04;
    roof.castShadow = true;
    roof.receiveShadow = true;
    shGroup.add(roof);

    // Warm under-canopy transit LED strip (illuminates warmly at night/monsoon)
    const ledMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: "#eef8f0",
        emissive: new THREE.Color("#ffd88a"),
        emissiveIntensity: 0.25,
        roughness: 0.25,
      })
    );
    shelterLedMats.push(ledMat);
    const ledStrip = new THREE.Mesh(shelterLedGeo, ledMat);
    ledStrip.position.set(0, 2.75, -0.05);
    shGroup.add(ledStrip);

    // Tempered architectural glass back & side windbreaks
    const backGlass = new THREE.Mesh(shelterBackGlassGeo, shelterGlassMat);
    backGlass.position.set(0, 1.42, -0.86);
    shGroup.add(backGlass);

    const leftGlass = new THREE.Mesh(shelterSideGlassGeo, shelterGlassMat);
    leftGlass.position.set(-2.16, 1.42, 0.0);
    leftGlass.rotation.y = Math.PI * 0.5;
    shGroup.add(leftGlass);

    const rightGlass = new THREE.Mesh(shelterSideGlassGeo, shelterGlassMat);
    rightGlass.position.set(2.16, 1.42, 0.0);
    rightGlass.rotation.y = Math.PI * 0.5;
    shGroup.add(rightGlass);

    // Integrated waiting bench inside shelter
    const seat = new THREE.Mesh(shelterBenchSeatGeo, shelterTimberMat);
    seat.position.set(0, 0.64, -0.45);
    seat.castShadow = false;
    seat.receiveShadow = true;
    const backrest = new THREE.Mesh(shelterBenchBackGeo, shelterTimberMat);
    backrest.position.set(0, 0.96, -0.68);
    backrest.castShadow = false;
    shGroup.add(seat, backrest);

    // Standing green "NUST E-SHUTTLE STOP" sign pole on boarding corner
    const pole = new THREE.Mesh(shelterPoleGeo, shelterGreenPoleMat);
    pole.position.set(2.45, 1.54, 0.92);
    pole.castShadow = false;
    const blade = new THREE.Mesh(shelterBladeGeo, eShuttleBladeMat);
    blade.position.set(2.45, 2.78, 0.92);
    blade.castShadow = false;
    shGroup.add(pole, blade);

    // Stop Name Fascia Board cleanly mounted along front edge of roof canopy
    const stopSignTex = createSignCanvasTexture(768, 160, (ctx, w, h) => {
      ctx.fillStyle = "#124229";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#e6b348";
      ctx.fillRect(0, 0, w, 12);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 40px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(stop.name, w * 0.5, h * 0.44, w - 48);
      ctx.fillStyle = "#cde8d6";
      ctx.font = "600 22px sans-serif";
      ctx.fillText(stop.routeHint, w * 0.5, h * 0.78, w - 60);
    });
    const stopSignMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: stopSignTex ?? undefined,
        roughness: 0.48,
        metalness: 0.06,
      })
    );
    const stopHeaderBoard = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.8, 0.52, 0.08)),
      stopSignMat
    );
    stopHeaderBoard.position.set(0, 2.98, 1.12);
    shGroup.add(stopHeaderBoard);

    root.add(shGroup);
  }

  // ---------------------------------------------------------------------------
  // 7. GPU-Instanced Realistic Multi-Tier Botanical Campus Forest + Perimeter
  //    Tree-Line Turnaround Cues (M18-T01..T03, M11-T03)
  //    ZERO blocky Quaternius low-poly trees! Real Poly Haven bark + 512x512
  //    alpha-tested botanical leaf sprays with soft bent canopy vertex normals!
  // ---------------------------------------------------------------------------
  interface TreeInstancedGroup {
    trunkMesh: THREE.InstancedMesh;
    canopyMesh: THREE.InstancedMesh;
    placements: InstancePlacement[];
  }
  const treeInstancedGroups: TreeInstancedGroup[] = [];
  const instancedVegetationMeshes: Array<{ mesh: THREE.InstancedMesh; totalCount: number }> = [];
  const instDummy = new THREE.Object3D();
  const tintColor = new THREE.Color();

  const speciesBuckets: Record<TreeSpecies, InstancePlacement[]> = {
    chir_pine: [],
    eucalyptus: [],
    amaltas: [],
    kachnar: [],
    olive_shade: [],
  };

  const sortedTrees = [...worldData.trees].sort((a, b) => {
    const da = (a.x - sx) ** 2 + (a.z - sz) ** 2;
    const db = (b.x - sx) ** 2 + (b.z - sz) ** 2;
    return da - db;
  });

  for (let idx = 0; idx < sortedTrees.length; idx++) {
    const tr = sortedTrees[idx]!;
    // Normalize scale variance smoothly around authentic Islamabad tree heights
    const vScale = tr.scale * (0.9 + ((idx * 29) % 21) / 100);
    const vScaleY = tr.scale * (0.92 + ((idx * 43) % 23) / 100);
    speciesBuckets[tr.species].push({
      x: tr.x,
      y: sampleTerrainHeight(tr.x, tr.z) - 0.08,
      z: tr.z,
      rotY: tr.rotationY,
      scale: vScale,
      scaleY: vScaleY,
      tintSeed: idx,
    });
  }

  // Natural perimeter tree-line turnaround cues ringing the finite [-520..520] playable boundary
  const perimRand = mulberry32(8842);
  const perimCount = 176;
  for (let i = 0; i < perimCount; i++) {
    const ang = (i / perimCount) * Math.PI * 2 + (perimRand() - 0.5) * 0.03;
    const rad = 528 + perimRand() * 44;
    const px = Math.cos(ang) * rad;
    const pz = Math.sin(ang) * rad;
    // Keep perimeter clear of South Ring Quarry Arena corridor & roads
    if (px >= -410 && px <= -230 && pz >= 335 && pz <= 490) continue;
    if (isInsideAnyBuilding(px, pz, 2.5) || isNearAnyRoad(px, pz, 4.0)) continue;

    const species: TreeSpecies = i % 3 === 0 ? "eucalyptus" : "chir_pine";
    const sc = 1.05 + perimRand() * 0.42;
    speciesBuckets[species].push({
      x: px,
      y: sampleTerrainHeight(px, pz) - 0.14,
      z: pz,
      rotY: perimRand() * Math.PI * 2,
      scale: sc,
      scaleY: sc * (0.96 + perimRand() * 0.18),
      tintSeed: 700 + i,
    });
  }

  const allTreeSpecies: readonly TreeSpecies[] = [
    "chir_pine",
    "eucalyptus",
    "amaltas",
    "kachnar",
    "olive_shade",
  ];

  for (const species of allTreeSpecies) {
    const placements = speciesBuckets[species];
    if (placements.length === 0) continue;

    const template = buildSpeciesTreeTemplate(species);
    trackGeo(template.trunkGeo);
    trackGeo(template.canopyGeo);

    const trunkMat = species === "eucalyptus" ? pbr.barkPale : pbr.bark;
    const canopyMat = pbr.speciesFoliage[species];

    const trunkInst = new THREE.InstancedMesh(template.trunkGeo, trunkMat, placements.length);
    trunkInst.name = `H12_TreeTrunk_${species}`;
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    const canopyInst = new THREE.InstancedMesh(template.canopyGeo, canopyMat, placements.length);
    canopyInst.name = `H12_TreeCanopy_${species}`;
    canopyInst.castShadow = false;
    canopyInst.receiveShadow = true;

    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      instDummy.position.set(p.x, p.y, p.z);
      instDummy.rotation.set(0, p.rotY, 0);
      instDummy.scale.set(p.scale, p.scaleY ?? p.scale, p.scale);
      instDummy.updateMatrix();
      trunkInst.setMatrixAt(i, instDummy.matrix);
      canopyInst.setMatrixAt(i, instDummy.matrix);

      // Subtle organic leaf tone & sunlit warmth variation per tree
      const seed = p.tintSeed ?? i;
      const v = 0.89 + ((seed * 37) % 21) / 100; // 0.89..1.09
      const warmShift = species === "amaltas" ? 1.03 : species === "kachnar" ? 1.02 : 0.99;
      tintColor.setRGB(
        Math.min(1.12, v * warmShift),
        Math.min(1.12, v * 1.02),
        Math.max(0.84, v * 0.96)
      );
      canopyInst.setColorAt(i, tintColor);
    }

    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingBox();
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingBox();
    canopyInst.computeBoundingSphere();

    root.add(trunkInst, canopyInst);
    treeInstancedGroups.push({ trunkMesh: trunkInst, canopyMesh: canopyInst, placements });
    instancedVegetationMeshes.push(
      { mesh: trunkInst, totalCount: placements.length },
      { mesh: canopyInst, totalCount: placements.length }
    );
  }

  // ---------------------------------------------------------------------------
  // 7b. Instanced Botanical Ornamental Shrubs (Zero low-poly faceted bushes!)
  // ---------------------------------------------------------------------------
  const shrubCoords: ReadonlyArray<[number, number, number]> = [
    // Central Library Plaza outer lawn & park overlook (walkway & transit bay 100% clear)
    [205.5, 320.0, 1.0],
    [209.5, 327.0, 0.92],
    [215.0, 323.5, 1.05],
    [198.5, 328.5, 0.96],
    [207.5, 330.5, 1.08],
    [236.5, 305.0, 1.06],
    [239.0, 314.0, 0.98],
    [238.5, 321.5, 1.04],
    [226.5, 330.0, 0.92],
    [245.5, 301.5, 1.05],
    [247.0, 290.5, 0.96],
    [249.5, 282.5, 1.02],
    [250.0, 270.0, 0.94],
    [237.5, 286.5, 1.08],
    // Scholar Avenue central landscaped median islands
    [98.0, 192.0, 1.06],
    [72.0, 178.0, 0.96],
    [45.0, 163.5, 1.04],
    [18.0, 149.5, 0.98],
    [-10.0, 135.0, 1.08],
    [-38.0, 120.5, 0.95],
    [-66.0, 106.5, 1.04],
    [-95.0, 92.0, 0.96],
    [-125.0, 77.0, 1.06],
    [-156.0, 61.5, 0.94],
    [-190.0, 44.5, 1.02],
    [-225.0, 27.0, 0.98],
    [-265.0, 7.0, 1.05],
    [-310.0, -15.5, 0.96],
    // Concordia 1 courtyard
    [-6.0, -165.0, 1.02],
    [-18.0, -162.0, 0.94],
    [-36.0, -173.0, 1.06],
    [5.0, -178.0, 0.98],
    [3.0, -198.0, 1.04],
    [-21.0, -206.0, 0.95],
    [-42.0, -210.0, 1.02],
    // Concordia 2 courtyard
    [-204.0, 184.0, 1.0],
    [-203.0, 198.0, 0.94],
    [-206.0, 210.0, 1.05],
    [-222.0, 222.0, 0.96],
    [-238.0, 216.0, 1.04],
    [-244.0, 190.0, 0.98],
    [-234.0, 170.0, 1.02],
  ];

  const oliveShrubPlacements: InstancePlacement[] = [];
  const kachnarShrubPlacements: InstancePlacement[] = [];
  shrubCoords.forEach(([x, z, scale], idx) => {
    if (isInArrivalTransitCorridor(x, z) || !isClearOfZones(x, z, protectedZones, 0.5)) {
      return;
    }
    const placement: InstancePlacement = {
      x,
      y: sampleTerrainHeight(x, z) - 0.04,
      z,
      rotY: ((idx * 1.6180339) % 1) * Math.PI * 2,
      scale,
      tintSeed: idx + 11,
    };
    if (idx % 3 === 0) kachnarShrubPlacements.push(placement);
    else oliveShrubPlacements.push(placement);
  });

  const shrubGeo = trackGeo(buildBotanicalShrubTemplate());
  const buildShrubBatch = (
    name: string,
    mat: THREE.MeshStandardMaterial,
    placements: readonly InstancePlacement[]
  ): void => {
    if (placements.length === 0) return;
    const inst = new THREE.InstancedMesh(shrubGeo, mat, placements.length);
    inst.name = name;
    inst.castShadow = false;
    inst.receiveShadow = true;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      instDummy.position.set(p.x, p.y, p.z);
      instDummy.rotation.set(0, p.rotY, 0);
      instDummy.scale.setScalar(p.scale);
      instDummy.updateMatrix();
      inst.setMatrixAt(i, instDummy.matrix);
      const v = 0.9 + (((p.tintSeed ?? i) * 31) % 19) / 100;
      tintColor.setRGB(v, Math.min(1.08, v * 1.03), v * 0.96);
      inst.setColorAt(i, tintColor);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingBox();
    inst.computeBoundingSphere();
    root.add(inst);
    instancedVegetationMeshes.push({ mesh: inst, totalCount: placements.length });
  };

  buildShrubBatch("H12_Shrub_Olive", pbr.speciesFoliage.olive_shade, oliveShrubPlacements);
  buildShrubBatch("H12_Shrub_Kachnar", pbr.speciesFoliage.kachnar, kachnarShrubPlacements);

  // ---------------------------------------------------------------------------
  // 7c. GPU-Instanced Poly Haven 1K CC0 Photogrammetry Props + GLB Street Signs
  // ---------------------------------------------------------------------------
  const spawnInstancedPolyHavenGltf = (
    publicUrl: string,
    targetHeightM: number,
    placements: readonly InstancePlacement[],
    options: { namePrefix: string; castShadow?: boolean; receiveShadow?: boolean }
  ): void => {
    if (placements.length === 0 || typeof window === "undefined") return;

    void loadNormalizedPolyHavenGltf(publicUrl, targetHeightM)
      .then(({ parts, textures }) => {
        if (disposed) {
          for (const part of parts) {
            part.geometry.dispose();
            part.material.dispose();
          }
          for (const tex of textures) tex.dispose();
          return;
        }

        for (const tex of textures) trackTex(tex);

        for (let partIdx = 0; partIdx < parts.length; partIdx++) {
          const part = parts[partIdx]!;
          trackGeo(part.geometry);
          trackMat(part.material);
          if (part.isLampBulb && part.material instanceof THREE.MeshStandardMaterial) {
            polyHavenLampBulbMats.push(part.material);
          }

          const inst = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
          inst.name = `${options.namePrefix}_${partIdx}`;
          inst.castShadow = options.castShadow ?? true;
          inst.receiveShadow = options.receiveShadow ?? true;

          for (let i = 0; i < placements.length; i++) {
            const p = placements[i]!;
            instDummy.position.set(p.x, p.y, p.z);
            instDummy.rotation.set(0, p.rotY, 0);
            instDummy.scale.set(p.scale, p.scaleY ?? p.scale, p.scale);
            instDummy.updateMatrix();
            inst.setMatrixAt(i, instDummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingBox();
          inst.computeBoundingSphere();
          root.add(inst);
        }
      })
      .catch(() => undefined);
  };

  const spawnInstancedGlb = (
    publicUrl: string,
    targetHeightM: number,
    placements: readonly InstancePlacement[],
    options: { namePrefix: string; castShadow?: boolean; receiveShadow?: boolean }
  ): void => {
    if (placements.length === 0 || typeof window === "undefined") return;

    void cloneNormalizedGlb(publicUrl, {
      targetHeightM,
      anchorBottom: true,
      castShadow: options.castShadow ?? true,
      receiveShadow: options.receiveShadow ?? true,
    })
      .then((normalizedGroup) => {
        if (disposed) {
          disposeClonedGroupMaterials(normalizedGroup);
          return;
        }

        normalizedGroup.updateMatrixWorld(true);
        const parts: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[] }> = [];
        normalizedGroup.traverse((child) => {
          if (!(child instanceof THREE.Mesh)) return;
          const bakedGeo = trackGeo(child.geometry.clone());
          bakedGeo.applyMatrix4(child.matrixWorld);
          if (!bakedGeo.getAttribute("normal")) {
            bakedGeo.computeVertexNormals();
          }

          const mat = child.material;
          if (Array.isArray(mat)) {
            for (const m of mat) {
              if (m) trackMat(m);
            }
          } else if (mat) {
            trackMat(mat);
          }
          parts.push({ geometry: bakedGeo, material: mat });
        });

        for (let partIdx = 0; partIdx < parts.length; partIdx++) {
          const part = parts[partIdx]!;
          const inst = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
          inst.name = `${options.namePrefix}_${partIdx}`;
          inst.castShadow = options.castShadow ?? true;
          inst.receiveShadow = options.receiveShadow ?? true;

          for (let i = 0; i < placements.length; i++) {
            const p = placements[i]!;
            instDummy.position.set(p.x, p.y, p.z);
            instDummy.rotation.set(0, p.rotY, 0);
            instDummy.scale.setScalar(p.scale);
            instDummy.updateMatrix();
            inst.setMatrixAt(i, instDummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingBox();
          inst.computeBoundingSphere();
          root.add(inst);
        }
      })
      .catch(() => undefined);
  };

  // 1) Poly Haven `street_lamp_01` across Central Library Plaza, Concordia 1/2 & Scholar Avenue pedestrian gateways
  const polyHavenLampSpecs: ReadonlyArray<[number, number, number]> = [
    [209.0, 314.5, 0.4],
    [209.5, 302.5, 0.9],
    [234.5, 309.5, -1.2],
    [234.5, 315.5, -1.4],
    [218.5, 329.0, 0.2],
    [236.0, 297.5, -0.8],
    [-4.0, -157.5, 0.5],
    [-19.5, -158.0, -0.3],
    [-198.0, 190.5, 1.1],
    [-199.0, 206.5, 1.3],
    [86.0, 184.5, 0.6],
    [22.0, 151.5, 0.6],
  ];
  const polyHavenLampPlacements: InstancePlacement[] = [];
  for (const [lx, lz, rotY] of polyHavenLampSpecs) {
    if (isInArrivalTransitCorridor(lx, lz) || isInsideAnyBuilding(lx, lz, 1.0)) continue;
    const ly = sampleTerrainHeight(lx, lz);
    lampPositions.push(new THREE.Vector3(lx, ly, lz));
    polyHavenLampPlacements.push({ x: lx, y: ly - 0.03, z: lz, rotY, scale: 1.0 });
  }
  spawnInstancedPolyHavenGltf(POLYHAVEN_PROP_PATHS.streetLamp, 4.1, polyHavenLampPlacements, {
    namePrefix: "H12_PH_StreetLamp",
    castShadow: false,
    receiveShadow: true,
  });

  // 2) Poly Haven `painted_wooden_bench` replacing low-poly park benches across Plaza, Scholar Ave, Concordia 1 & 2
  const benchSpecs: ReadonlyArray<{ x: number; z: number; faceX: number; faceZ: number }> = [
    // Central Library Arrival Plaza (walkway from spawn [224.43,311.2] to Bilal [221.5,297.0] strictly clear!)
    { x: 213.5, z: 317.5, faceX: 220.0, faceZ: 311.0 },
    { x: 210.5, z: 309.5, faceX: 222.0, faceZ: 310.0 },
    { x: 211.5, z: 300.5, faceX: 220.0, faceZ: 308.0 },
    { x: 234.8, z: 304.2, faceX: 222.0, faceZ: 306.0 },
    { x: 235.5, z: 316.0, faceX: 220.0, faceZ: 313.0 },
    { x: 222.5, z: 326.5, faceX: 218.0, faceZ: 314.0 },
    // Main Office lawn & Scholar Overlook
    { x: 244.0, z: 297.0, faceX: 252.0, faceZ: 296.0 },
    { x: 247.0, z: 285.5, faceX: 232.0, faceZ: 292.0 },
    { x: 245.5, z: 273.5, faceX: 256.0, faceZ: 276.0 },
    { x: 208.0, z: 267.0, faceX: 218.0, faceZ: 262.0 },
    // Scholar Avenue shaded median walkways
    { x: 80.0, z: 182.0, faceX: 88.0, faceZ: 196.0 },
    { x: 12.0, z: 146.0, faceX: 20.0, faceZ: 160.0 },
    { x: -85.0, z: 97.0, faceX: -77.0, faceZ: 111.0 },
    { x: -185.0, z: 47.0, faceX: -177.0, faceZ: 61.0 },
    // Concordia 1 & Concordia 2 social courtyards
    { x: -2.5, z: -160.5, faceX: -10.0, faceZ: -168.0 },
    { x: -20.0, z: -162.5, faceX: -10.0, faceZ: -168.0 },
    { x: -199.5, z: 186.5, faceX: -206.0, faceZ: 194.0 },
    { x: -202.0, z: 208.5, faceX: -208.0, faceZ: 198.0 },
  ];
  const benchPlacements: InstancePlacement[] = benchSpecs
    .filter((b) => !isInArrivalTransitCorridor(b.x, b.z) && !isInsideAnyBuilding(b.x, b.z, 0.8))
    .map((b) => ({
      x: b.x,
      y: sampleTerrainHeight(b.x, b.z) - 0.02,
      z: b.z,
      // painted_wooden_bench backrest sits on +Z -> seat faces local -Z
      rotY: Math.atan2(-(b.faceX - b.x), -(b.faceZ - b.z)),
      scale: 1.0,
    }));
  spawnInstancedPolyHavenGltf(POLYHAVEN_PROP_PATHS.woodenBench, 1.02, benchPlacements, {
    namePrefix: "H12_PH_PaintedBench",
    castShadow: false,
    receiveShadow: true,
  });

  // 3) Poly Haven `outdoor_table_chair_set_01` outdoor cafe seating at Central Library Plaza & Concordia 1/2
  const cafeSetSpecs: ReadonlyArray<[number, number, number]> = [
    [214.5, 324.5, 0.35],
    [218.0, 326.5, -0.4],
    [206.5, 319.5, 0.8],
    [-6.0, -164.0, 0.25],
    [-10.5, -166.5, 0.9],
    [-16.0, -163.5, -0.35],
    [-200.5, 201.0, 0.5],
    [-204.5, 204.5, -0.2],
    [-203.0, 189.5, 1.05],
  ];
  const cafeSetPlacements: InstancePlacement[] = cafeSetSpecs
    .filter(([x, z]) => !isInArrivalTransitCorridor(x, z) && !isInsideAnyBuilding(x, z, 0.8))
    .map(([x, z, rotY]) => ({
      x,
      y: sampleTerrainHeight(x, z) - 0.01,
      z,
      rotY,
      scale: 1.0,
    }));
  spawnInstancedPolyHavenGltf(POLYHAVEN_PROP_PATHS.cafeTableSet, 0.92, cafeSetPlacements, {
    namePrefix: "H12_PH_CafeTableSet",
    castShadow: false,
    receiveShadow: true,
  });

  // 4) Poly Haven `CoffeeCart_01` at Naveed's Chai Courtyard (Central Library Plaza) + Concordia 1 & 2
  const coffeeCartSpecs: ReadonlyArray<{ x: number; z: number; faceX: number; faceZ: number }> = [
    { x: 208.2, z: 324.8, faceX: 218.0, faceZ: 314.0 },
    { x: -12.0, z: -162.5, faceX: -10.0, faceZ: -152.0 },
    { x: -201.5, z: 193.5, faceX: -194.0, faceZ: 196.0 },
  ];
  const coffeeCartPlacements: InstancePlacement[] = coffeeCartSpecs
    .filter((c) => !isInArrivalTransitCorridor(c.x, c.z) && !isInsideAnyBuilding(c.x, c.z, 0.8))
    .map((c) => ({
      x: c.x,
      y: sampleTerrainHeight(c.x, c.z) - 0.01,
      z: c.z,
      rotY: Math.atan2(c.faceX - c.x, c.faceZ - c.z),
      scale: 1.0,
    }));
  spawnInstancedPolyHavenGltf(POLYHAVEN_PROP_PATHS.coffeeCart, 1.92, coffeeCartPlacements, {
    namePrefix: "H12_PH_CoffeeCart",
    castShadow: false,
    receiveShadow: true,
  });

  // 5) Poly Haven `planter_box_01` framing Central Library Plaza, Concordia 1 & Concordia 2 + greenery insert
  const planterBoxSpecs: ReadonlyArray<[number, number, number]> = [
    [210.8, 312.5, 0.42],
    [209.2, 301.2, 0.42],
    [232.6, 302.0, -0.35],
    [233.2, 316.5, -0.35],
    [220.5, 322.8, 0.15],
    [207.8, 315.8, 0.45],
    [-4.5, -169.0, 0.2],
    [-18.5, -166.5, -0.2],
    [-202.5, 186.0, 1.2],
    [-206.0, 207.5, 1.15],
  ];
  const planterBoxPlacements: InstancePlacement[] = planterBoxSpecs
    .filter(([x, z]) => !isInArrivalTransitCorridor(x, z) && !isInsideAnyBuilding(x, z, 0.7))
    .map(([x, z, rotY]) => ({
      x,
      y: sampleTerrainHeight(x, z) - 0.01,
      z,
      rotY,
      scale: 1.0,
    }));
  spawnInstancedPolyHavenGltf(POLYHAVEN_PROP_PATHS.planterBox, 0.62, planterBoxPlacements, {
    namePrefix: "H12_PH_PlanterBox",
    castShadow: false,
    receiveShadow: true,
  });
  // Nest small botanical foliage tufts inside each planter box so planters bloom with greenery
  const planterFoliagePlacements: InstancePlacement[] = planterBoxPlacements.map((p, i) => ({
    x: p.x,
    y: p.y + 0.44,
    z: p.z,
    rotY: p.rotY + i * 0.7,
    scale: 0.54,
    tintSeed: i + 50,
  }));
  buildShrubBatch("H12_PlanterBoxGreenery", pbr.speciesFoliage.olive_shade, planterFoliagePlacements);

  // 6) Poly Haven `standing_chalkboard_01` outside Naveed's Chai, Society Noticeboard & Concordia 1/2
  const chalkboardSpecs: ReadonlyArray<{ x: number; z: number; faceX: number; faceZ: number }> = [
    { x: 209.6, z: 322.2, faceX: 219.0, faceZ: 313.0 },
    { x: 214.0, z: 316.0, faceX: 222.0, faceZ: 311.0 },
    { x: -13.5, z: -159.5, faceX: -8.0, faceZ: -150.0 },
    { x: -199.5, z: 196.5, faceX: -192.0, faceZ: 198.0 },
  ];
  const chalkboardPlacements: InstancePlacement[] = chalkboardSpecs
    .filter((c) => !isInArrivalTransitCorridor(c.x, c.z) && !isInsideAnyBuilding(c.x, c.z, 0.7))
    .map((c) => ({
      x: c.x,
      y: sampleTerrainHeight(c.x, c.z) - 0.01,
      z: c.z,
      rotY: Math.atan2(c.faceX - c.x, c.faceZ - c.z),
      scale: 1.0,
    }));
  spawnInstancedPolyHavenGltf(POLYHAVEN_PROP_PATHS.chalkboard, 1.48, chalkboardPlacements, {
    namePrefix: "H12_PH_StandingChalkboard",
    castShadow: false,
    receiveShadow: true,
  });

  // ---------------------------------------------------------------------------
  // 8. GPU-Instanced Kenney Boulevard Street Lamps + Glowing Fixtures + Night Lights
  // ---------------------------------------------------------------------------
  if (curvedLampPlacements.length > 0 && typeof window !== "undefined") {
    void loadNormalizedLampGeometries(PROP_ASSET_PATHS.lightCurved, 6.4)
      .then((lampGeos) => {
        if (disposed) {
          for (const g of lampGeos) g.dispose();
          return;
        }
        const mergedLampGeo = mergeStaticGeometries(lampGeos);
        if (mergedLampGeo) {
          const geo = trackGeo(mergedLampGeo);
          const lampInst = new THREE.InstancedMesh(geo, pbr.lampMetal, curvedLampPlacements.length);
          lampInst.name = "H12_StreetLamp_Curved_0";
          lampInst.castShadow = true;
          lampInst.receiveShadow = true;
          for (let i = 0; i < curvedLampPlacements.length; i++) {
            const lp = curvedLampPlacements[i]!;
            instDummy.position.set(lp.x, lp.y - 0.05, lp.z);
            instDummy.rotation.set(0, lp.rotY, 0);
            instDummy.scale.setScalar(1);
            instDummy.updateMatrix();
            lampInst.setMatrixAt(i, instDummy.matrix);
          }
          lampInst.instanceMatrix.needsUpdate = true;
          lampInst.computeBoundingBox();
          lampInst.computeBoundingSphere();
          root.add(lampInst);
        }

        const fixtureGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.08, 0.56));
        const fixtureInst = new THREE.InstancedMesh(fixtureGeo, pbr.lampBulb, curvedLampPlacements.length);
        fixtureInst.name = "H12_StreetLamp_CurvedFixtures";
        for (let i = 0; i < curvedLampPlacements.length; i++) {
          const lp = curvedLampPlacements[i]!;
          const tipX = lp.x - Math.sin(lp.rotY) * 1.66;
          const tipZ = lp.z - Math.cos(lp.rotY) * 1.66;
          instDummy.position.set(tipX, lp.y + 6.11, tipZ);
          instDummy.rotation.set(0, lp.rotY, 0);
          instDummy.scale.setScalar(1);
          instDummy.updateMatrix();
          fixtureInst.setMatrixAt(i, instDummy.matrix);
        }
        fixtureInst.instanceMatrix.needsUpdate = true;
        fixtureInst.computeBoundingBox();
        fixtureInst.computeBoundingSphere();
        root.add(fixtureInst);
      })
      .catch(() => undefined);
  }

  if (doubleLampPlacements.length > 0 && typeof window !== "undefined") {
    void loadNormalizedLampGeometries(PROP_ASSET_PATHS.lightDouble, 6.6)
      .then((lampGeos) => {
        if (disposed) {
          for (const g of lampGeos) g.dispose();
          return;
        }
        const mergedLampGeo = mergeStaticGeometries(lampGeos);
        if (mergedLampGeo) {
          const geo = trackGeo(mergedLampGeo);
          const lampInst = new THREE.InstancedMesh(geo, pbr.lampMetal, doubleLampPlacements.length);
          lampInst.name = "H12_StreetLamp_Double_0";
          lampInst.castShadow = true;
          lampInst.receiveShadow = true;
          for (let i = 0; i < doubleLampPlacements.length; i++) {
            const lp = doubleLampPlacements[i]!;
            instDummy.position.set(lp.x, lp.y - 0.05, lp.z);
            instDummy.rotation.set(0, lp.rotY, 0);
            instDummy.scale.setScalar(1);
            instDummy.updateMatrix();
            lampInst.setMatrixAt(i, instDummy.matrix);
          }
          lampInst.instanceMatrix.needsUpdate = true;
          lampInst.computeBoundingBox();
          lampInst.computeBoundingSphere();
          root.add(lampInst);
        }

        const fixtureGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.08, 0.54));
        const fixtureInst = new THREE.InstancedMesh(
          fixtureGeo,
          pbr.lampBulb,
          doubleLampPlacements.length * 2
        );
        fixtureInst.name = "H12_StreetLamp_DoubleFixtures";
        let outIdx = 0;
        for (const lp of doubleLampPlacements) {
          for (const armSign of [-1, 1]) {
            const tipX = lp.x + Math.sin(lp.rotY) * 1.71 * armSign;
            const tipZ = lp.z + Math.cos(lp.rotY) * 1.71 * armSign;
            instDummy.position.set(tipX, lp.y + 6.3, tipZ);
            instDummy.rotation.set(0, lp.rotY, 0);
            instDummy.scale.setScalar(1);
            instDummy.updateMatrix();
            fixtureInst.setMatrixAt(outIdx++, instDummy.matrix);
          }
        }
        fixtureInst.instanceMatrix.needsUpdate = true;
        fixtureInst.computeBoundingBox();
        fixtureInst.computeBoundingSphere();
        root.add(fixtureInst);
      })
      .catch(() => undefined);
  }

  const pooledLampLights: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const pt = new THREE.PointLight("#ffbc64", 0, 32, 1.65);
    pt.visible = false;
    scene.add(pt);
    pooledLampLights.push(pt);
  }

  // Stop & No-Parking street signs at main Scholar Avenue, Indus Loop & Plaza junctions
  const buildRoadsideSignPlacement = (
    roadId: string,
    fraction: number,
    sideSign: 1 | -1
  ): InstancePlacement | null => {
    const road = roadById.get(roadId);
    if (!road) return null;
    const sample = sampleRoadPoint(road, fraction);
    if (!sample) return null;
    const offset = sample.width * 0.5 + 1.05;
    const x = sample.x + sample.rightX * offset * sideSign;
    const z = sample.z + sample.rightZ * offset * sideSign;
    if (isInsideAnyBuilding(x, z, 0.8) || !isClearOfZones(x, z, protectedZones, 0.6)) return null;
    const faceX = sideSign > 0 ? -sample.dirX : sample.dirX;
    const faceZ = sideSign > 0 ? -sample.dirZ : sample.dirZ;
    return {
      x,
      y: sampleTerrainHeight(x, z) - 0.04,
      z,
      rotY: Math.atan2(-faceZ, faceX),
      scale: 1,
    };
  };

  const stopSignSpecs: ReadonlyArray<[string, number, 1 | -1]> = [
    ["road_209668232", 0.03, 1],
    ["road_209668233", 0.97, 1],
    ["road_209668232", 0.97, 1],
    ["road_209668233", 0.04, 1],
    ["road_273360485", 0.445, 1],
    ["road_1213442937", 0.45, -1],
  ];
  const stopSignPlacements = stopSignSpecs
    .map(([id, frac, side]) => buildRoadsideSignPlacement(id, frac, side))
    .filter((p): p is InstancePlacement => p !== null);

  const noParkingSpecs: ReadonlyArray<[string, number, 1 | -1]> = [
    ["road_1213442936", 0.16, -1],
    ["road_1213442937", 0.24, 1],
    ["road_260070668", 0.66, 1],
    ["road_209668232", 0.28, 1],
    ["road_273360485", 0.485, 1],
    ["road_208963487", 0.08, 1],
  ];
  const noParkingPlacements = noParkingSpecs
    .map(([id, frac, side]) => buildRoadsideSignPlacement(id, frac, side))
    .filter((p): p is InstancePlacement => p !== null);

  spawnInstancedGlb(PROP_ASSET_PATHS.signStop, 2.5, stopSignPlacements, {
    namePrefix: "H12_Sign_Stop",
    castShadow: true,
    receiveShadow: true,
  });
  spawnInstancedGlb(PROP_ASSET_PATHS.signNoParking, 2.5, noParkingPlacements, {
    namePrefix: "H12_Sign_NoParking",
    castShadow: true,
    receiveShadow: true,
  });

  // ---------------------------------------------------------------------------
  // 8c. Focal 200 m Campus Slice: Cafeteria Courtyard Pergola, Noticeboard,
  //     Verified Public Wayfinding Totems & World-Consequence Showcase Props
  // ---------------------------------------------------------------------------
  const timberDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#5e412c", roughness: 0.84, metalness: 0.02 })
  );
  const timberWarmMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#8c6543", roughness: 0.82, metalness: 0.02 })
  );
  const frameSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#2d3338", roughness: 0.56, metalness: 0.65 })
  );
  const canopyFabricMat = trackMat(
    new THREE.MeshStandardMaterial({ color: "#ddd3c0", roughness: 0.9, metalness: 0.0 })
  );
  const cafeLanternMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#fff2d6",
      emissive: new THREE.Color("#ffb552"),
      emissiveIntensity: 0.15,
      roughness: 0.4,
      metalness: 0.0,
    })
  );

  // 1) Naveed Ansari's Chai & Courtyard Canteen Pergola + 3 Cafe Tables (6 seats, batched by material)
  const cafeGroup = new THREE.Group();
  cafeGroup.name = "H12_CafeteriaCourtyard_Pergola";
  const cafeX = 211.5;
  const cafeZ = 330.8;
  const cafeY = sampleTerrainHeight(cafeX, cafeZ);
  cafeGroup.position.set(cafeX, cafeY, cafeZ);
  cafeGroup.rotation.y = Math.atan2(219 - cafeX, 314 - cafeZ);

  const pergolaDeck = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(6.4, 0.12, 4.4)), pbr.travertine);
  pergolaDeck.position.set(0, 0.05, 0);
  pergolaDeck.receiveShadow = true;
  cafeGroup.add(pergolaDeck);

  const cafeSteelGeos: THREE.BufferGeometry[] = [];
  const cafeTimberDarkGeos: THREE.BufferGeometry[] = [];
  const cafeTimberWarmGeos: THREE.BufferGeometry[] = [];
  const cafeLanternGeos: THREE.BufferGeometry[] = [];
  const localMat = new THREE.Matrix4();

  const postGeo = new THREE.BoxGeometry(0.16, 2.95, 0.16);
  for (const [px, pz] of [
    [-2.95, -1.95],
    [2.95, -1.95],
    [-2.95, 1.95],
    [2.95, 1.95],
  ] as const) {
    localMat.makeTranslation(px, 1.52, pz);
    cafeSteelGeos.push(cloneTransformedGeo(postGeo, localMat));
  }
  postGeo.dispose();

  const beamLongGeo = new THREE.BoxGeometry(6.3, 0.16, 0.14);
  for (const bz of [-1.95, 1.95]) {
    localMat.makeTranslation(0, 2.98, bz);
    cafeTimberDarkGeos.push(cloneTransformedGeo(beamLongGeo, localMat));
  }
  beamLongGeo.dispose();

  const slatGeo = new THREE.BoxGeometry(0.14, 0.1, 4.2);
  for (let i = -5; i <= 5; i++) {
    localMat.makeTranslation(i * 0.56, 3.08, 0);
    cafeTimberWarmGeos.push(cloneTransformedGeo(slatGeo, localMat));
  }
  slatGeo.dispose();

  const shadeCloth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(5.9, 0.04, 3.85)), canopyFabricMat);
  shadeCloth.position.set(0, 3.0, 0);
  shadeCloth.receiveShadow = true;
  cafeGroup.add(shadeCloth);

  const lanternGeo = new THREE.SphereGeometry(0.085, 8, 6);
  for (let i = -2; i <= 2; i++) {
    localMat.makeTranslation(i * 1.15, 2.82, 1.78);
    cafeLanternGeos.push(cloneTransformedGeo(lanternGeo, localMat));
  }
  lanternGeo.dispose();

  const cafeSignTex = createSignCanvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = "#202922";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#d4923a";
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = "#f4efe5";
    ctx.font = "bold 30px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CHAI & COURTYARD CANTEEN", w / 2, 56);
    ctx.fillStyle = "#d4923a";
    ctx.font = "600 20px sans-serif";
    ctx.fillText("NAVEED ANSARI  |  CHAI, SAMOSA & BUN KABAB", w / 2, 94);
  });
  const cafeSignMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: cafeSignTex ?? undefined,
      roughness: 0.72,
      metalness: 0.05,
    })
  );
  const cafeSignBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.8, 0.62, 0.09)), cafeSignMat);
  cafeSignBoard.position.set(0, 2.98, 2.16);
  cafeGroup.add(cafeSignBoard);

  const tableTopGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.06, 12);
  const tableLegGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.72, 8);
  const stoolTopGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.05, 10);
  const stoolLegGeo = new THREE.CylinderGeometry(0.03, 0.04, 0.44, 6);
  for (const [tx, tz] of [
    [-1.85, 0.1],
    [0.0, 0.1],
    [1.85, 0.1],
  ] as const) {
    localMat.makeTranslation(tx, 0.84, tz);
    cafeTimberWarmGeos.push(cloneTransformedGeo(tableTopGeo, localMat));
    localMat.makeTranslation(tx, 0.46, tz);
    cafeSteelGeos.push(cloneTransformedGeo(tableLegGeo, localMat));

    for (const szOff of [-0.72, 0.72]) {
      localMat.makeTranslation(tx, 0.54, tz + szOff);
      cafeTimberDarkGeos.push(cloneTransformedGeo(stoolTopGeo, localMat));
      localMat.makeTranslation(tx, 0.3, tz + szOff);
      cafeSteelGeos.push(cloneTransformedGeo(stoolLegGeo, localMat));
    }
  }
  tableTopGeo.dispose();
  tableLegGeo.dispose();
  stoolTopGeo.dispose();
  stoolLegGeo.dispose();

  const mergedCafeSteel = mergeStaticGeometries(cafeSteelGeos);
  if (mergedCafeSteel) {
    trackGeo(mergedCafeSteel);
    const m = new THREE.Mesh(mergedCafeSteel, frameSteelMat);
    m.castShadow = true;
    m.receiveShadow = true;
    cafeGroup.add(m);
  }
  const mergedCafeDark = mergeStaticGeometries(cafeTimberDarkGeos);
  if (mergedCafeDark) {
    trackGeo(mergedCafeDark);
    const m = new THREE.Mesh(mergedCafeDark, timberDarkMat);
    m.castShadow = true;
    m.receiveShadow = true;
    cafeGroup.add(m);
  }
  const mergedCafeWarm = mergeStaticGeometries(cafeTimberWarmGeos);
  if (mergedCafeWarm) {
    trackGeo(mergedCafeWarm);
    const m = new THREE.Mesh(mergedCafeWarm, timberWarmMat);
    m.castShadow = true;
    m.receiveShadow = true;
    cafeGroup.add(m);
  }
  const mergedCafeLanterns = mergeStaticGeometries(cafeLanternGeos);
  if (mergedCafeLanterns) {
    trackGeo(mergedCafeLanterns);
    cafeGroup.add(new THREE.Mesh(mergedCafeLanterns, cafeLanternMat));
  }
  root.add(cafeGroup);

  // 2) Society Plaza Noticeboard
  const noticeGroup = new THREE.Group();
  noticeGroup.name = "H12_SocietyNoticeboard";
  const nbX = 215.6;
  const nbZ = 318.2;
  noticeGroup.position.set(nbX, sampleTerrainHeight(nbX, nbZ), nbZ);
  noticeGroup.rotation.y = Math.atan2(223 - nbX, 311 - nbZ);
  const nbPostSrc = new THREE.BoxGeometry(0.09, 2.25, 0.09);
  localMat.makeTranslation(-1.12, 1.12, 0);
  const nbPostLeftGeo = cloneTransformedGeo(nbPostSrc, localMat);
  localMat.makeTranslation(1.12, 1.12, 0);
  const nbPostRightGeo = cloneTransformedGeo(nbPostSrc, localMat);
  nbPostSrc.dispose();
  const mergedNbPosts = mergeStaticGeometries([nbPostLeftGeo, nbPostRightGeo]);
  if (mergedNbPosts) {
    trackGeo(mergedNbPosts);
    const nbPosts = new THREE.Mesh(mergedNbPosts, frameSteelMat);
    nbPosts.receiveShadow = true;
    noticeGroup.add(nbPosts);
  }
  const nbRoof = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.55, 0.1, 0.56)), timberDarkMat);
  nbRoof.position.set(0, 2.28, 0);
  nbRoof.castShadow = true;

  const noticeTex = createSignCanvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = "#8a6d4b";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#222922";
    ctx.fillRect(0, 0, w, 46);
    ctx.fillStyle = "#f4efe5";
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("NUST H-12 SOCIETY NOTICEBOARD", w / 2, 30);

    const cards: ReadonlyArray<[number, number, number, number, string, string, string]> = [
      [18, 62, 148, 174, "#f3ebd9", "EVENING SHOWCASE", "Library Plaza 18:30\nContact Zoya & Tariq"],
      [182, 62, 148, 174, "#e6efe2", "FUTSAL PICKUP", "Sports Complex 16:00\nAsk Hira Shah"],
      [346, 62, 148, 174, "#f4e6d8", "SADA SKETCH WALK", "Architecture Study\nMeet Amina Rauf"],
    ];
    for (const [cx, cy, cw, ch, bg, head, sub] of cards) {
      ctx.fillStyle = bg;
      ctx.fillRect(cx, cy, cw, ch);
      ctx.fillStyle = "#202420";
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(head, cx + 10, cy + 28);
      ctx.fillStyle = "#4b524b";
      ctx.font = "13px sans-serif";
      const lines = sub.split("\n");
      lines.forEach((line, li) => ctx.fillText(line, cx + 10, cy + 58 + li * 22));
    }
  });
  const noticeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: noticeTex ?? undefined,
      roughness: 0.86,
      metalness: 0.0,
    })
  );
  const nbPanel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.15, 1.15, 0.1)), noticeMat);
  nbPanel.position.set(0, 1.56, 0);
  nbPanel.castShadow = true;
  noticeGroup.add(nbRoof, nbPanel);
  root.add(noticeGroup);

  // 3) Directional Campus Wayfinding Totems with Verified Public NUST H-12 Names (M15-T04)
  const wayfindingTotems: ReadonlyArray<{
    x: number;
    z: number;
    faceX: number;
    faceZ: number;
    heading: string;
    eyebrow: string;
    entries: ReadonlyArray<{ arrow: string; label: string; sub: string }>;
  }> = [
    {
      x: 231.5,
      z: 307.5,
      faceX: 222.0,
      faceZ: 309.5,
      eyebrow: "NUST SECTOR H-12  |  PLAZA",
      heading: "NUST CENTRAL LIBRARY",
      entries: [
        { arrow: "^", label: "JINNAH AUDITORIUM", sub: "NUST Main Office & Spine" },
        { arrow: "<", label: "SEECS / CONCORDIA 1", sub: "Naveed's Chai & Courtyard" },
        { arrow: ">", label: "SPORTS COMPLEX / SHUTTLE", sub: "Central E-Shuttle Stop" },
        { arrow: ">", label: "SADA / IGIS / CONCORDIA 2", sub: "Scholar Avenue West" },
      ],
    },
    {
      x: 219.5,
      z: 260.0,
      faceX: 222.0,
      faceZ: 268.0,
      eyebrow: "NUST SECTOR H-12  |  SPINE",
      heading: "JINNAH AUDITORIUM",
      entries: [
        { arrow: "^", label: "SPORTS COMPLEX / SHUTTLE", sub: "S3H & Athletics Lawn" },
        { arrow: "<", label: "SEECS / CONCORDIA 1", sub: "Engineering & North Hub" },
        { arrow: "<", label: "SADA / ASAB / IGIS", sub: "West Campus Schools" },
        { arrow: "v", label: "NUST CENTRAL LIBRARY", sub: "Main Office & Arrival Plaza" },
      ],
    },
    {
      x: 232.0,
      z: 313.0,
      faceX: 226.0,
      faceZ: 309.0,
      eyebrow: "NUST SECTOR H-12  |  TRANSIT",
      heading: "E-SHUTTLE & MOBILITY",
      entries: [
        { arrow: "^", label: "NUST MAIN OFFICE", sub: "Central Library Shuttle Stop" },
        { arrow: "^", label: "JINNAH AUDITORIUM", sub: "Scholar Avenue North" },
        { arrow: "<", label: "SEECS / CONCORDIA 1", sub: "SCME, SCEE (NICE) & NSHS" },
        { arrow: "v", label: "SOUTH RING ARENA", sub: "Off-Campus Action District" },
      ],
    },
  ];
  const totemBaseGeo = trackGeo(new THREE.BoxGeometry(0.84, 0.24, 0.28));
  const totemBodyGeo = trackGeo(new THREE.BoxGeometry(0.76, 2.08, 0.16));
  const totemFrontPlate = new THREE.PlaneGeometry(0.72, 1.92);
  totemFrontPlate.translate(0, 0, 0.083);
  const totemBackPlate = new THREE.PlaneGeometry(0.72, 1.92);
  totemBackPlate.rotateY(Math.PI);
  totemBackPlate.translate(0, 0, -0.083);
  const totemPlatesGeo = mergeStaticGeometries([totemFrontPlate, totemBackPlate]);
  if (totemPlatesGeo) trackGeo(totemPlatesGeo);

  for (let tIdx = 0; tIdx < wayfindingTotems.length; tIdx++) {
    const tSpec = wayfindingTotems[tIdx]!;
    const tGroup = new THREE.Group();
    tGroup.name = `H12_WayfindingTotem_${tIdx}`;
    tGroup.position.set(tSpec.x, sampleTerrainHeight(tSpec.x, tSpec.z), tSpec.z);
    tGroup.rotation.y = Math.atan2(tSpec.faceX - tSpec.x, tSpec.faceZ - tSpec.z);

    const tTex = createSignCanvasTexture(384, 1024, (ctx, w, h) => {
      ctx.fillStyle = "#15231e";
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = "#dca042";
      ctx.fillRect(0, 0, w, 28);
      ctx.strokeStyle = "rgba(220, 160, 66, 0.45)";
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 42, w - 28, h - 58);

      ctx.fillStyle = "#dca042";
      ctx.font = "600 15px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(tSpec.eyebrow, 28, 78, w - 56);

      ctx.fillStyle = "#f7f3ea";
      ctx.font = "bold 25px sans-serif";
      ctx.fillText(tSpec.heading, 28, 122, w - 56);

      ctx.fillStyle = "#dca042";
      ctx.fillRect(28, 146, w - 56, 4);

      tSpec.entries.forEach((entry, li) => {
        const rowY = 204 + li * 168;
        ctx.fillStyle = "#dca042";
        ctx.fillRect(28, rowY - 26, 42, 42);
        ctx.fillStyle = "#15231e";
        ctx.font = "bold 26px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(entry.arrow, 49, rowY + 4);

        ctx.textAlign = "left";
        ctx.fillStyle = "#f7f3ea";
        ctx.font = "bold 21px sans-serif";
        ctx.fillText(entry.label, 84, rowY - 2, w - 112);

        ctx.fillStyle = "#b5c6b0";
        ctx.font = "16px sans-serif";
        ctx.fillText(entry.sub, 84, rowY + 28, w - 112);

        if (li < tSpec.entries.length - 1) {
          ctx.fillStyle = "rgba(247, 243, 234, 0.14)";
          ctx.fillRect(28, rowY + 70, w - 56, 2);
        }
      });

      ctx.fillStyle = "rgba(220, 160, 66, 0.16)";
      ctx.fillRect(14, h - 104, w - 28, 88);
      ctx.fillStyle = "#dca042";
      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("PEACEFUL CAMPUS CORE", w / 2, h - 62, w - 56);
      ctx.fillStyle = "#cfd9cb";
      ctx.font = "14px sans-serif";
      ctx.fillText("NUST H-12  |  ISLAMABAD", w / 2, h - 36, w - 56);
    });
    const tMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: tTex ?? undefined,
        roughness: 0.62,
        metalness: 0.08,
      })
    );
    const tBase = new THREE.Mesh(totemBaseGeo, pbr.concreteDark);
    tBase.position.set(0, 0.12, 0);
    tBase.receiveShadow = true;
    const tBody = new THREE.Mesh(totemBodyGeo, frameSteelMat);
    tBody.position.set(0, 1.24, 0);
    tBody.castShadow = true;
    tBody.receiveShadow = true;
    tGroup.add(tBase, tBody);
    if (totemPlatesGeo) {
      const tPlates = new THREE.Mesh(totemPlatesGeo, tMat);
      tPlates.position.set(0, 1.24, 0);
      tPlates.receiveShadow = true;
      tGroup.add(tPlates);
    }
    root.add(tGroup);
  }

  // 4) World-Consequence Props (revealed upon completing M02, M03, M06)
  const showcasePropGroup = new THREE.Group();
  showcasePropGroup.name = "H12_WorldConsequence_SocietyShowcase";
  const scX = 215.2;
  const scZ = 313.2;
  showcasePropGroup.position.set(scX, sampleTerrainHeight(scX, scZ), scZ);
  showcasePropGroup.rotation.y = Math.atan2(223 - scX, 311 - scZ);
  const genBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 0.72, 0.62)),
    trackMat(new THREE.MeshStandardMaterial({ color: "#3d6b4c", roughness: 0.55, metalness: 0.35 }))
  );
  genBox.position.set(-0.85, 0.36, 0);
  genBox.castShadow = true;
  const stageStand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.9, 0.85, 0.9)), timberWarmMat);
  stageStand.position.set(0.55, 0.425, 0);
  stageStand.castShadow = true;
  const showcaseBannerTex = createSignCanvasTexture(512, 192, (ctx, w, h) => {
    ctx.fillStyle = "#223026";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#e3a64b";
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = "#f4efe5";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("H-12 EVENING SHOWCASE", w / 2, 88);
    ctx.fillStyle = "#e3a64b";
    ctx.font = "600 22px sans-serif";
    ctx.fillText("STUDENT ENGINEERING & ARTS COLLECTIVE", w / 2, 138);
  });
  const showcaseBanner = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.6, 0.96, 0.08)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: showcaseBannerTex ?? undefined,
        roughness: 0.78,
        metalness: 0.02,
      })
    )
  );
  showcaseBanner.position.set(0.2, 2.0, -0.36);
  showcaseBanner.castShadow = true;
  showcasePropGroup.add(genBox, stageStand, showcaseBanner);
  showcasePropGroup.visible = false;
  root.add(showcasePropGroup);

  const exhibitionPropGroup = new THREE.Group();
  exhibitionPropGroup.name = "H12_WorldConsequence_AminaExhibition";
  const exX = 195.8;
  const exZ = 306.8;
  exhibitionPropGroup.position.set(exX, sampleTerrainHeight(exX, exZ), exZ);
  exhibitionPropGroup.rotation.y = Math.atan2(215 - exX, 308 - exZ);
  const sketchTex = createSignCanvasTexture(256, 320, (ctx, w, h) => {
    ctx.fillStyle = "#f3ecdc";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#323832";
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 14, w - 28, h - 28);
    ctx.beginPath();
    ctx.moveTo(30, 210);
    ctx.lineTo(226, 210);
    for (let x = 44; x <= 212; x += 28) {
      ctx.moveTo(x, 210);
      ctx.lineTo(x, 108);
    }
    ctx.moveTo(36, 108);
    ctx.lineTo(220, 108);
    ctx.moveTo(30, 86);
    ctx.lineTo(128, 52);
    ctx.lineTo(226, 86);
    ctx.stroke();
    ctx.fillStyle = "#2b302b";
    ctx.font = "bold 16px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PUBLIC COURTYARD STUDY", w / 2, 260);
    ctx.font = "13px sans-serif";
    ctx.fillText("Amina Rauf  |  Exhibition", w / 2, 286);
  });
  const sketchMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: sketchTex ?? undefined,
      roughness: 0.88,
      metalness: 0.0,
    })
  );
  const easelBoardGeo = new THREE.BoxGeometry(0.95, 1.22, 0.06);
  const easelLegGeo = new THREE.BoxGeometry(0.06, 1.72, 0.06);
  const easelBoardGeos: THREE.BufferGeometry[] = [];
  const easelLegGeos: THREE.BufferGeometry[] = [];
  const easelParentMat = new THREE.Matrix4();
  const easelPartMat = new THREE.Matrix4();

  for (const xOff of [-1.45, 0, 1.45]) {
    bakePos.set(xOff, 0, Math.abs(xOff) * -0.12);
    bakeEuler.set(0, -xOff * 0.16, 0);
    bakeQuat.setFromEuler(bakeEuler);
    easelParentMat.compose(bakePos, bakeQuat, bakeScale);

    bakePos.set(0, 1.32, 0.04);
    bakeEuler.set(-0.14, 0, 0);
    bakeQuat.setFromEuler(bakeEuler);
    easelPartMat.compose(bakePos, bakeQuat, bakeScale);
    bakeMatrix.multiplyMatrices(easelParentMat, easelPartMat);
    easelBoardGeos.push(cloneTransformedGeo(easelBoardGeo, bakeMatrix));

    for (const legX of [-0.32, 0.32]) {
      easelPartMat.makeTranslation(legX, 0.85, 0);
      bakeMatrix.multiplyMatrices(easelParentMat, easelPartMat);
      easelLegGeos.push(cloneTransformedGeo(easelLegGeo, bakeMatrix));
    }
  }
  easelBoardGeo.dispose();
  easelLegGeo.dispose();

  const mergedEaselBoards = mergeStaticGeometries(easelBoardGeos);
  if (mergedEaselBoards) {
    trackGeo(mergedEaselBoards);
    const boardsMesh = new THREE.Mesh(mergedEaselBoards, sketchMat);
    boardsMesh.castShadow = true;
    exhibitionPropGroup.add(boardsMesh);
  }
  const mergedEaselLegs = mergeStaticGeometries(easelLegGeos);
  if (mergedEaselLegs) {
    trackGeo(mergedEaselLegs);
    exhibitionPropGroup.add(new THREE.Mesh(mergedEaselLegs, timberDarkMat));
  }
  exhibitionPropGroup.visible = false;
  root.add(exhibitionPropGroup);

  // ---------------------------------------------------------------------------
  // 9. Active Mission Objective Grounded Double Ring & Subtle Thin Light Thread
  // ---------------------------------------------------------------------------
  const waypointGroup = new THREE.Group();
  waypointGroup.name = "H12_MissionWaypoint";

  const ringGeo = trackGeo(new THREE.RingGeometry(1.42, 1.56, 40));
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#e8a845",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.name = "H12_WaypointOuterRing";

  const innerRingGeo = trackGeo(new THREE.RingGeometry(0.92, 1.02, 36));
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRingMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#f5d08a",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const innerRingMesh = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRingMesh.name = "H12_WaypointInnerRing";
  innerRingMesh.position.y = 0.005;

  const beamGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.068, 10.5, 10, 1, true));
  beamGeo.translate(0, 5.35, 0);
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#e8a845",
      transparent: true,
      opacity: 0.11,
      side: THREE.FrontSide,
      depthWrite: false,
    })
  );
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.name = "H12_WaypointThread";
  waypointGroup.add(ringMesh, innerRingMesh, beamMesh);
  waypointGroup.visible = false;
  root.add(waypointGroup);

  let beaconPhase = 0;
  let lastTreeLodFocusX = Number.NaN;
  let lastTreeLodFocusZ = Number.NaN;
  let lastTreeLodDist = -1;

  const updateTreeDistanceLod = (focusX: number, focusZ: number, drawDistanceM: number): void => {
    const farDist = Math.max(260, drawDistanceM + 140);
    const fadeStart = farDist * 0.82;
    const fadeSpan = Math.max(40, farDist - fadeStart);

    for (const grp of treeInstancedGroups) {
      const activeCount = Math.max(1, Math.floor(grp.placements.length * currentVegetationDensity));
      grp.trunkMesh.count = activeCount;
      grp.canopyMesh.count = activeCount;

      for (let i = 0; i < activeCount; i++) {
        const p = grp.placements[i]!;
        const dist = Math.hypot(p.x - focusX, p.z - focusZ);
        let lodScale = 1.0;
        if (dist > farDist) {
          lodScale = 0.0001;
        } else if (dist > fadeStart) {
          const t = (dist - fadeStart) / fadeSpan;
          lodScale = 1.0 - t * 0.55;
        }
        instDummy.position.set(p.x, p.y, p.z);
        instDummy.rotation.set(0, p.rotY, 0);
        instDummy.scale.set(p.scale * lodScale, (p.scaleY ?? p.scale) * lodScale, p.scale * lodScale);
        instDummy.updateMatrix();
        grp.trunkMesh.setMatrixAt(i, instDummy.matrix);
        grp.canopyMesh.setMatrixAt(i, instDummy.matrix);
      }
      grp.trunkMesh.instanceMatrix.needsUpdate = true;
      grp.canopyMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    root,
    tileGroups,
    lampPositions,
    pooledLampLights,
    waypointGroup,
    setVegetationDensity(density: number) {
      currentVegetationDensity = Math.max(0.2, Math.min(1, density));
      for (const entry of instancedVegetationMeshes) {
        entry.mesh.count = Math.max(1, Math.floor(entry.totalCount * currentVegetationDensity));
      }
      lastTreeLodDist = -1;
    },
    setWorldConsequenceFlags(flags: ReadonlySet<string>) {
      showcasePropGroup.visible =
        flags.has("tariq_showcase_repaired") || flags.has("evening_showcase_complete");
      exhibitionPropGroup.visible =
        flags.has("amina_exhibition_placed") || flags.has("evening_showcase_complete");
    },
    update(dt, focusPos, drawDistanceM, streetLightsOn, waypointPos) {
      cafeLanternMat.emissiveIntensity = streetLightsOn ? 1.55 : 0.12;
      const bulbIntensity = streetLightsOn ? 2.4 : 0.14;
      for (const bm of polyHavenLampBulbMats) {
        bm.emissiveIntensity = bulbIntensity;
      }
      const ledIntensity = streetLightsOn ? 1.45 : 0.18;
      for (const lm of shelterLedMats) {
        lm.emissiveIntensity = ledIntensity;
      }

      // Smooth throttled distance LOD scaling for GPU-instanced botanical trees (recomputed only on 20 m movement)
      const movedSq =
        (focusPos.x - lastTreeLodFocusX) ** 2 + (focusPos.z - lastTreeLodFocusZ) ** 2;
      if (
        Number.isNaN(lastTreeLodFocusX) ||
        movedSq > 400 ||
        Math.abs(drawDistanceM - lastTreeLodDist) > 1
      ) {
        lastTreeLodFocusX = focusPos.x;
        lastTreeLodFocusZ = focusPos.z;
        lastTreeLodDist = drawDistanceM;
        updateTreeDistanceLod(focusPos.x, focusPos.z, drawDistanceM);
      }

      // Cull entire campus world root when inside the disconnected Fictional Arcade District (4.4+ km away)
      const inDisconnectedArcade = Math.hypot(focusPos.x, focusPos.z) > 1600;
      root.visible = !inDisconnectedArcade;
      if (inDisconnectedArcade) {
        for (const light of pooledLampLights) light.visible = false;
        return 0;
      }

      // Tile-level distance streaming & culling
      let activeTiles = 0;
      const maxDistSq = (drawDistanceM + 192) * (drawDistanceM + 192);
      for (const tile of tileGroups.values()) {
        const dx = tile.centerX - focusPos.x;
        const dz = tile.centerZ - focusPos.z;
        const vis = dx * dx + dz * dz <= maxDistSq;
        tile.group.visible = vis;
        if (vis) activeTiles += 1;
      }

      // Leapfrog 4 dynamic warm street lights to the closest lamp posts at night/monsoon
      if (streetLightsOn && lampPositions.length > 0) {
        const ranked = lampPositions
          .map((p, idx) => ({ idx, d2: (p.x - focusPos.x) ** 2 + (p.z - focusPos.z) ** 2 }))
          .sort((a, b) => a.d2 - b.d2)
          .slice(0, pooledLampLights.length);

        for (let i = 0; i < pooledLampLights.length; i++) {
          const light = pooledLampLights[i]!;
          const target = ranked[i];
          if (target && target.d2 < 85 * 85) {
            const lp = lampPositions[target.idx]!;
            light.position.set(lp.x, lp.y + 5.2, lp.z);
            light.intensity = 22;
            light.visible = true;
          } else {
            light.visible = false;
          }
        }
      } else {
        for (const light of pooledLampLights) {
          light.visible = false;
        }
      }

      // Update active mission objective beacon (grounded double ring + subtle proximity-faded thread)
      if (waypointPos) {
        beaconPhase += dt * 2.4;
        const wy = sampleTerrainHeight(waypointPos[0], waypointPos[2]) + 0.115;
        waypointGroup.position.set(waypointPos[0], wy, waypointPos[2]);
        ringMesh.scale.setScalar(1 + Math.sin(beaconPhase) * 0.04);
        innerRingMesh.scale.setScalar(1 - Math.sin(beaconPhase) * 0.03);
        const distToTarget = Math.hypot(focusPos.x - waypointPos[0], focusPos.z - waypointPos[2]);
        const threadFade = Math.max(0, Math.min(1, (distToTarget - 3.0) / 9.0));
        beamMat.opacity = 0.035 + threadFade * 0.075;
        waypointGroup.visible = true;
      } else {
        waypointGroup.visible = false;
      }

      return activeTiles;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(root);
      for (const l of pooledLampLights) scene.remove(l);
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      for (const t of disposableTexs) t.dispose();
      disposableGeos.length = 0;
      disposableMats.length = 0;
      disposableTexs.length = 0;
      instancedVegetationMeshes.length = 0;
      treeInstancedGroups.length = 0;
      polyHavenLampBulbMats.length = 0;
      shelterLedMats.length = 0;
    },
  };
}
