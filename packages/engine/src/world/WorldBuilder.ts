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

const TREE_ASSET_PATHS = {
  pine1: "/assets/models/nature/pine_tree_1.glb",
  pine2: "/assets/models/nature/pine_tree_2.glb",
  birch: "/assets/models/nature/birch_tree_1.glb",
  birchAutumn: "/assets/models/nature/birch_tree_autumn_1.glb",
  common1: "/assets/models/nature/common_tree_1.glb",
  common2: "/assets/models/nature/common_tree_2.glb",
  common3: "/assets/models/nature/common_tree_3.glb",
  bush1: "/assets/models/nature/bush_1.glb",
  bush2: "/assets/models/nature/bush_2.glb",
} as const;

const ARCHITECTURE_ASSET_PATHS = {
  cafeSign: "/assets/models/architecture/cafe_sign.glb",
  shopColumns: "/assets/models/architecture/shop_columns.glb",
  shopBalcony: "/assets/models/architecture/shop_balcony.glb",
} as const;

const PROP_ASSET_PATHS = {
  lightCurved: "/assets/models/props/light_curved.glb",
  lightDouble: "/assets/models/props/light_double.glb",
  bench: "/assets/models/props/bench_1.glb",
  signStop: "/assets/models/props/sign_stop.glb",
  signNoParking: "/assets/models/props/sign_noparking.glb",
} as const;

const CURB_ROAD_IDS = new Set<string>([
  "road_1213442937",
  "road_260070668",
]);

let kenneySafeGltfLoader: GLTFLoader | null = null;

function getKenneySafeGltfLoader(): GLTFLoader {
  if (!kenneySafeGltfLoader) {
    kenneySafeGltfLoader = new GLTFLoader();
  }
  return kenneySafeGltfLoader;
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
  const gltf = await getKenneySafeGltfLoader().loadAsync(publicUrl);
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

function isFoliageMaterialName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.includes("green") ||
    lower.includes("orange") ||
    lower.includes("leaf") ||
    lower.includes("leaves") ||
    lower.includes("foliage")
  );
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

  // Center vertex (index 0)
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

  // Inner fan (CCW looking down from +Y)
  for (let s = 0; s < angularSegs; s++) {
    const next = (s + 1) % angularSegs;
    idx.push(0, 1 + next, 1 + s);
  }

  // Concentric rings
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

    // Top coping face (+Y normal)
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

    // Inner step face (inward normal toward plaza center)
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

    // Outer foundation skirt (outward normal away from plaza center)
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

  const leftPts: Array<[number, number, number, number]> = []; // x, z, botY, topY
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

  // 1. Top horizontal face (+Y normal)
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

  // 2. Left vertical face (-right normal)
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

  // 3. Right vertical face (+right normal)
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
  const stripeHalfLen = 1.55; // 3.1m long crossing bars along road direction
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
 * Build an extruded polygon building with:
 * - Outward-facing metric-UV main facade walls
 * - 2.4 m ground-floor architectural stone base plinth skirt + ledge cap
 * - Overhanging 0.52 m roof eaves cornice + raised parapet rim
 * - Flat triangulated roof deck
 */
function buildBuildingGeometries(b: WorldBuilding): {
  wallGeo: THREE.BufferGeometry;
  plinthGeo: THREE.BufferGeometry;
  corniceParapetGeo: THREE.BufferGeometry;
  roofGeo: THREE.BufferGeometry;
} {
  const ring = ensureOutwardRing(b.footprint);
  const n = ring.length;
  const baseTerrainY = sampleTerrainHeight(b.centroid[0], b.centroid[1]);
  const bottomY = baseTerrainY - 2.6; // Deep foundation skirt prevents slope gaps
  const plinthHeight = Math.min(2.4, Math.max(1.4, b.height * 0.34));
  const plinthTopY = baseTerrainY + plinthHeight;
  const topY = baseTerrainY + b.height;

  const plinthRing = offsetPolygonOutward(ring, 0.16);
  const eavesRing = offsetPolygonOutward(ring, 0.52);

  // 1. Main upper facade walls (outward CCW winding, exact metric UVs: 13.5 m wide x 7.2 m tall per 2-floor tile)
  const wPos: number[] = [];
  const wNorm: number[] = [];
  const wUv: number[] = [];
  const wIdx: number[] = [];
  const wallStartY = plinthTopY - 0.08;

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
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
  wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wNorm, 3));
  wallGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wUv, 2));
  wallGeo.setIndex(wIdx);

  // 2. Ground-floor architectural stone base plinth skirt (2.4 m tall above datum + top bevel ledge)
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

    // Outer plinth face
    const faceBase = plPos.length / 3;
    plPos.push(ox0, bottomY, oz0, ox1, bottomY, oz1, ox1, plinthTopY, oz1, ox0, plinthTopY, oz0);
    plNorm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    plUv.push(0, 0, uEnd, 0, uEnd, vEnd, 0, vEnd);
    plIdx.push(faceBase, faceBase + 2, faceBase + 1, faceBase, faceBase + 3, faceBase + 2);

    // Top horizontal plinth cap ledge (+Y normal)
    const capBase = plPos.length / 3;
    plPos.push(ix0, plinthTopY, iz0, ix1, plinthTopY, iz1, ox1, plinthTopY, oz1, ox0, plinthTopY, oz0);
    plNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    plUv.push(0, 0, uEnd, 0, uEnd, 0.12, 0, 0.12);
    plIdx.push(capBase, capBase + 1, capBase + 2, capBase, capBase + 2, capBase + 3);
  }

  const plinthGeo = new THREE.BufferGeometry();
  plinthGeo.setAttribute("position", new THREE.Float32BufferAttribute(plPos, 3));
  plinthGeo.setAttribute("normal", new THREE.Float32BufferAttribute(plNorm, 3));
  plinthGeo.setAttribute("uv", new THREE.Float32BufferAttribute(plUv, 2));
  plinthGeo.setIndex(plIdx);

  // 3. Overhanging roof eaves cornice (+0.52 m projection, underside soffit + fascia + top ledge) + roof parapet
  const cpPos: number[] = [];
  const cpNorm: number[] = [];
  const cpUv: number[] = [];
  const cpIdx: number[] = [];

  const eavesBotY = topY - 0.3;
  const eavesTopY = topY + 0.24;
  const paraTopY = topY + 0.78;
  const paraInnerRing = offsetPolygonOutward(ring, -0.22);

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

    // 3a. Outer eaves fascia face (outward normal)
    const fBase = cpPos.length / 3;
    cpPos.push(ex0, eavesBotY, ez0, ex1, eavesBotY, ez1, ex1, eavesTopY, ez1, ex0, eavesTopY, ez0);
    cpNorm.push(enx, 0, enz, enx, 0, enz, enx, 0, enz, enx, 0, enz);
    cpUv.push(0, 0, uEnd, 0, uEnd, 0.2, 0, 0.2);
    cpIdx.push(fBase, fBase + 2, fBase + 1, fBase, fBase + 3, fBase + 2);

    // 3b. Eaves underside soffit (-Y normal, visible looking up from street!)
    const sBase = cpPos.length / 3;
    cpPos.push(ix0, eavesBotY, iz0, ix1, eavesBotY, iz1, ex1, eavesBotY, ez1, ex0, eavesBotY, ez0);
    cpNorm.push(0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0);
    cpUv.push(0, 0, uEnd, 0, uEnd, 0.25, 0, 0.25);
    cpIdx.push(sBase, sBase + 2, sBase + 1, sBase, sBase + 3, sBase + 2);

    // 3c. Eaves top drip ledge (+Y normal)
    const tBase = cpPos.length / 3;
    cpPos.push(ix0, eavesTopY, iz0, ix1, eavesTopY, iz1, ex1, eavesTopY, ez1, ex0, eavesTopY, ez0);
    cpNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    cpUv.push(0, 0, uEnd, 0, uEnd, 0.25, 0, 0.25);
    cpIdx.push(tBase, tBase + 1, tBase + 2, tBase, tBase + 2, tBase + 3);

    // 3d. Raised parapet outer band (outward normal)
    const rdx = ix1 - ix0;
    const rdz = iz1 - iz0;
    const rLen = Math.hypot(rdx, rdz);
    if (rLen >= 0.1) {
      const rnx = rdz / rLen;
      const rnz = -rdx / rLen;
      const pBase = cpPos.length / 3;
      cpPos.push(ix0, eavesTopY, iz0, ix1, eavesTopY, iz1, ix1, paraTopY, iz1, ix0, paraTopY, iz0);
      cpNorm.push(rnx, 0, rnz, rnx, 0, rnz, rnx, 0, rnz, rnx, 0, rnz);
      cpUv.push(0, 0, uEnd, 0, uEnd, 0.22, 0, 0.22);
      cpIdx.push(pBase, pBase + 2, pBase + 1, pBase, pBase + 3, pBase + 2);

      // Parapet top coping (+Y normal)
      const cBase = cpPos.length / 3;
      cpPos.push(px0, paraTopY, pz0, px1, paraTopY, pz1, ix1, paraTopY, iz1, ix0, paraTopY, iz0);
      cpNorm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      cpUv.push(0, 0, uEnd, 0, uEnd, 0.15, 0, 0.15);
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

  return { wallGeo, plinthGeo, corniceParapetGeo, roofGeo };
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
      return pbr.travertine;
    default:
      return pbr.facadeModern;
  }
}

function plinthMaterialForStyle(style: BuildingStyle, pbr: PbrMaterialBundle): THREE.Material {
  switch (style) {
    case "civic-colonnade":
    case "glass-pavilion":
    case "auditorium":
    case "courtyard-stone":
    case "plaza-cafe":
      return pbr.travertine;
    default:
      return pbr.concreteDark;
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
  const protectedZones: ClearanceZone[] = [
    { x: sx, z: sz, radius: 5.5 }, // Spawn
    { x: 221.5, z: 297.0, radius: 6.5 }, // Bilal Qureshi Transit Plaza
    { x: 225.0, z: 303.5, radius: 4.5 }, // Parked Commuter Motorcycle
    { x: 227.5, z: 300.5, radius: 4.8 }, // Parked Touring Motorcycle
    { x: 226.0, z: 294.0, radius: 4.8 }, // Transit Bike Bay North
    { x: 229.5, z: 295.5, radius: 4.5 }, // Transit Bike Bay East
    { x: 218.0, z: 314.0, radius: 3.2 }, // Tariq
    { x: 206.0, z: 294.0, radius: 3.2 }, // Hamza
    { x: 192.0, z: 304.0, radius: 3.2 }, // Amina Rauf
    { x: 205.5, z: 324.5, radius: 3.5 }, // Naveed Ansari
    { x: -10.0, z: 266.0, radius: 3.2 }, // Dr. Saima
    { x: -202.0, z: 194.0, radius: 3.2 }, // Zara
    { x: 220.4, z: 307.8, radius: 4.8 }, // Parked Touring Sedan
    { x: 216.0, z: 304.0, radius: 4.6 }, // Arrival Bay Drop-off Apron
    { x: 212.0, z: 178.0, radius: 5.0 }, // Parked Electric Shuttle
    { x: -12.0, z: 256.0, radius: 4.4 }, // Parked Sport Hatch
    { x: -128.0, z: -118.0, radius: 3.0 }, // Parked E-Scooter
    { x: sx - 14, z: sz + 11, radius: 3.8 }, // Plaza Planter
    { x: 203.0, z: 326.0, radius: 4.6 }, // Espresso Kiosk
    { x: 252.0, z: 296.0, radius: 5.4 }, // Shop Columns
    { x: 256.0, z: 276.0, radius: 5.4 }, // Shop Balcony
  ];

  // Generous pedestrian plaza corridor covering spawn, opening sightline, Bilal's Transit Plaza & motorcycles
  const isInArrivalTransitCorridor = (x: number, z: number): boolean =>
    x >= 214.0 && x <= 234.0 && z >= 288.0 && z <= 316.0;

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

  // ---------------------------------------------------------------------------
  // 1. Potohar Campus Terrain Mesh (1360 m x 1360 m) — Crisp Bright 1K Lawn
  // ---------------------------------------------------------------------------
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(1360, 1360, 140, 140));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = sampleTerrainHeight(x, z);
    posAttr.setY(i, h);

    // Bright natural 0.94..1.05 subtle lawn/earth tinting so Poly Haven 1K grass_ground stays crisp
    const dist = Math.hypot(x, z);
    const outer = Math.max(0, Math.min(1, (dist - 440) / 240));
    const micro = Math.sin(x * 0.04) * Math.cos(z * 0.04) * 0.024;
    const r = Math.max(0.94, Math.min(1.05, 0.96 + outer * 0.075 + micro));
    const g = Math.max(0.94, Math.min(1.05, 1.02 - outer * 0.045 + micro));
    const b = Math.max(0.94, Math.min(1.05, 0.955 - outer * 0.012 + micro * 0.5));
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
  // 2. Sculpted Northern Margalla Hills Range Silhouette (-Z Horizon Backdrop)
  // ---------------------------------------------------------------------------
  const hillsGeo = trackGeo(new THREE.PlaneGeometry(3400, 950, 96, 28));
  hillsGeo.rotateX(-Math.PI / 2);
  const hPos = hillsGeo.getAttribute("position") as THREE.BufferAttribute;
  const hCols = new Float32Array(hPos.count * 3);
  for (let i = 0; i < hPos.count; i++) {
    const x = hPos.getX(i);
    const zLocal = hPos.getZ(i);
    const northT = Math.max(0, (475 - zLocal) / 950);
    const ridge1 = Math.sin(x * 0.0028 + 0.6) * 0.45 + Math.cos(x * 0.0063 - 1.1) * 0.32;
    const ridge2 = Math.sin(x * 0.015 + zLocal * 0.009) * 0.22;
    const peakEnvelope = Math.sin(northT * Math.PI) * Math.pow(northT, 0.72);
    const elev = Math.max(0, (180 + ridge1 * 110 + ridge2 * 45) * peakEnvelope);
    hPos.setY(i, elev - 4);

    const snowMist = Math.min(1, elev / 230);
    hCols[i * 3] = 0.27 + snowMist * 0.18;
    hCols[i * 3 + 1] = 0.34 + snowMist * 0.16;
    hCols[i * 3 + 2] = 0.31 + snowMist * 0.2;
  }
  hillsGeo.setAttribute("color", new THREE.BufferAttribute(hCols, 3));
  hillsGeo.computeVertexNormals();
  const hillsMat = trackMat(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.0,
    })
  );
  const hillsMesh = new THREE.Mesh(hillsGeo, hillsMat);
  hillsMesh.name = "H12_MargallaHills";
  hillsMesh.position.set(0, 0, -1120);
  root.add(hillsMesh);

  // ---------------------------------------------------------------------------
  // 3. Central Knowledge Commons & Civic Hall Travertine Arrival Plaza
  //    Terrain-conforming paver deck + recessed perimeter stone apron border (ART-04)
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

  // Architectural stone planter centerpiece on the south side of the arrival plaza (clear of parked sedan)
  const planterX = sx - 14;
  const planterZ = sz + 11;
  const planterGeo = trackGeo(new THREE.CylinderGeometry(3.0, 3.4, 0.65, 24));
  const planterMesh = new THREE.Mesh(planterGeo, pbr.concrete);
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

    // Batched raised concrete curbs (0.22 m wide, 0.14 m tall) along both edges of primary & boulevard roads
    if (hasCurbs) {
      const curbOffset = r.width * 0.5 + 0.11;
      const leftCurb = buildCurbStripGeometry(r.points, -curbOffset, 0.22, 0.14, 0.06);
      const rightCurb = buildCurbStripGeometry(r.points, curbOffset, 0.22, 0.14, 0.06);
      if (leftCurb) curbGeos.push(leftCurb);
      if (rightCurb) curbGeos.push(rightCurb);
    } else if (r.id === "road_1213442936" && r.points.length >= 2) {
      // Recessed stone transit apron border & north drop-off bay cap along Knowledge Commons arrival lane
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

    // Place curved street lamp coordinates along primary avenues & vertical slice collectors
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
            // light_curved.glb arm extends along local -Z -> yaw = atan2(rx, rz) aims -Z inward over road (-rx, -rz)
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

  // Double boulevard street lamps down the central landscaped median of Scholar Avenue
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
      // light_double.glb arms span -Z and +Z -> align +/-Z perpendicular to boulevard axis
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
      const curbMesh = new THREE.Mesh(mergedCurbs, pbr.concrete);
      curbMesh.name = "H12_RaisedCurbs";
      curbMesh.castShadow = false;
      curbMesh.receiveShadow = true;
      roadGroup.add(curbMesh);
    }
  }

  // Painted crisp white zebra crosswalk stripes near Knowledge Commons Plaza, Civic Hall Plaza & Scholar Ave junctions
  const crosswalkSpecs: ReadonlyArray<[string, number]> = [
    ["road_1213442936", 0.24], // Knowledge Commons Plaza north pedestrian crossing
    ["road_1213442936", 0.78], // Knowledge Commons Plaza south pedestrian crossing
    ["road_1213442937", 0.28], // East Commercial Avenue overlook crossing
    ["road_1213442937", 0.48], // Knowledge Commons south junction crossing
    ["road_260070668", 0.62], // Civic Hall Plaza west crossing
    ["road_260070668", 0.72], // Civic Hall southwest plaza crossing
    ["road_209668232", 0.04], // Scholar Avenue east junction (southbound)
    ["road_209668233", 0.96], // Scholar Avenue east junction (northbound)
    ["road_209668232", 0.3], // Scholar Avenue central boulevard crossing (southbound)
    ["road_209668233", 0.7], // Scholar Avenue central boulevard crossing (northbound)
    ["road_209668232", 0.96], // Scholar Avenue / Indus Loop west junction (southbound)
    ["road_209668233", 0.05], // Scholar Avenue / Indus Loop west junction (northbound)
    ["road_273360485", 0.455], // Indus Loop east civic crossing
    ["road_273360485", 0.495], // Indus Loop Knowledge Commons east approach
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
  // 6. 62 Real-Footprint Modular H-12 Buildings with Plinths, Eaves & Awnings
  // ---------------------------------------------------------------------------
  const tileGroups = new Map<string, { group: THREE.Group; centerX: number; centerZ: number }>();
  const getTileGroup = (x: number, z: number): THREE.Group => {
    const tx = Math.floor(x / 128);
    const tz = Math.floor(z / 128);
    const id = `tile_${tx}_${tz}`;
    let entry = tileGroups.get(id);
    if (!entry) {
      const g = new THREE.Group();
      g.name = id;
      root.add(g);
      entry = { group: g, centerX: (tx + 0.5) * 128, centerZ: (tz + 0.5) * 128 };
      tileGroups.set(id, entry);
    }
    return entry.group;
  };

  const landmarkBuildingIds = new Set(worldData.landmarks.map((lm) => lm.buildingId));
  const solarPanelGeo = new THREE.BoxGeometry(8.5, 0.25, 4.8);
  const hvacGeo = new THREE.BoxGeometry(3.4, 1.5, 2.8);
  const columnGeo = new THREE.CylinderGeometry(0.42, 0.46, 5.2, 10);
  const awningSlabGeo = new THREE.BoxGeometry(7.4, 0.28, 3.2);
  const awningTrimGeo = new THREE.BoxGeometry(7.6, 0.14, 3.36);
  const awningPierGeo = new THREE.BoxGeometry(0.26, 4.1, 0.26);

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
      bucket = { material, castShadow, receiveShadow, geos: [] };
      perTile.set(bucketKey, bucket);
    }
    bucket.geos.push(geo);
  };

  const bakeMatrix = new THREE.Matrix4();
  const bakePos = new THREE.Vector3();
  const bakeQuat = new THREE.Quaternion();
  const bakeEuler = new THREE.Euler();
  const bakeScale = new THREE.Vector3(1, 1, 1);
  const awningParentMatrix = new THREE.Matrix4();
  const awningLocalMatrix = new THREE.Matrix4();

  for (const b of worldData.buildings) {
    const tileG = getTileGroup(b.centroid[0], b.centroid[1]);
    const tileId = tileG.name;
    const { wallGeo, plinthGeo, corniceParapetGeo, roofGeo } = buildBuildingGeometries(b);

    pushTileStaticGeo(tileId, `wall_${b.style}`, materialForStyle(b.style, pbr), wallGeo, true, true);
    const plinthMat = plinthMaterialForStyle(b.style, pbr);
    const plinthKey = plinthMat === pbr.travertine ? "travertine_solid" : "concreteDark_solid";
    pushTileStaticGeo(tileId, plinthKey, plinthMat, plinthGeo, true, true);
    pushTileStaticGeo(tileId, "roof_gravel", pbr.roofGravel, roofGeo, false, true);
    pushTileStaticGeo(tileId, "cornice_concrete", pbr.concrete, corniceParapetGeo, true, true);

    // Authentic NUST H-12 rooftop solar arrays & HVAC penthouses when centroid sits on solid roof
    const baseY = sampleTerrainHeight(b.centroid[0], b.centroid[1]);
    const roofY = baseY + b.height + 0.1;
    if (b.areaM2 > 450 && isPointInsidePolygon(b.centroid[0], b.centroid[1], b.footprint)) {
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

      if (isPointInsidePolygon(b.centroid[0] + 6, b.centroid[1] - 4, b.footprint)) {
        bakePos.set(b.centroid[0] + 6, roofY + 0.75, b.centroid[1] - 4);
        bakeQuat.identity();
        bakeMatrix.compose(bakePos, bakeQuat, bakeScale);
        pushTileStaticGeo(
          tileId,
          "concreteDark_solid",
          pbr.concreteDark,
          cloneTransformedGeo(hvacGeo, bakeMatrix),
          true,
          true
        );
      }
    }

    // Colonnade portico accents on Civic Hall & Knowledge Commons
    if (b.style === "civic-colonnade" || b.role === "library") {
      bakeQuat.identity();
      for (let c = -2; c <= 2; c++) {
        bakePos.set(b.bbox.maxX + 1.4, baseY + 2.6, b.centroid[1] + c * 4.8);
        bakeMatrix.compose(bakePos, bakeQuat, bakeScale);
        pushTileStaticGeo(
          tileId,
          "travertine_solid",
          pbr.travertine,
          cloneTransformedGeo(columnGeo, bakeMatrix),
          true,
          true
        );
      }
    }

    // Architectural cantilevered entrance awnings on all 10 campus landmarks
    if (landmarkBuildingIds.has(b.id)) {
      const ring = ensureOutwardRing(b.footprint);
      const targetX = b.centroid[0] > 140 ? sx : 0;
      const targetZ = b.centroid[0] > 140 ? sz : 0;

      let bestEdge: { mx: number; mz: number; nx: number; nz: number; score: number } | null = null;
      for (let i = 0; i < ring.length; i++) {
        const [x0, z0] = ring[i]!;
        const [x1, z1] = ring[(i + 1) % ring.length]!;
        const dx = x1 - x0;
        const dz = z1 - z0;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 6.8) continue;

        const nx = dz / segLen;
        const nz = -dx / segLen;
        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        const projX = mx + nx * 1.65;
        const projZ = mz + nz * 1.65;
        if (!isClearOfZones(projX, projZ, protectedZones, 1.0)) continue;

        const toTargetX = targetX - mx;
        const toTargetZ = targetZ - mz;
        const toTargetLen = Math.hypot(toTargetX, toTargetZ) || 1;
        const facingScore = (nx * toTargetX + nz * toTargetZ) / toTargetLen;
        const score = facingScore * 12 + Math.min(segLen, 16) * 0.35;
        if (!bestEdge || score > bestEdge.score) {
          bestEdge = { mx, mz, nx, nz, score };
        }
      }

      if (bestEdge) {
        const awningY = sampleTerrainHeight(bestEdge.mx, bestEdge.mz);
        bakePos.set(bestEdge.mx + bestEdge.nx * 1.45, awningY, bestEdge.mz + bestEdge.nz * 1.45);
        bakeEuler.set(0, Math.atan2(bestEdge.nx, bestEdge.nz), 0);
        bakeQuat.setFromEuler(bakeEuler);
        awningParentMatrix.compose(bakePos, bakeQuat, bakeScale);

        const pushAwningPart = (
          bucketKey: string,
          mat: THREE.Material,
          partGeo: THREE.BufferGeometry,
          lx: number,
          ly: number,
          lz: number
        ): void => {
          awningLocalMatrix.makeTranslation(lx, ly, lz);
          bakeMatrix.multiplyMatrices(awningParentMatrix, awningLocalMatrix);
          pushTileStaticGeo(tileId, bucketKey, mat, cloneTransformedGeo(partGeo, bakeMatrix), true, true);
        };

        pushAwningPart("concreteDark_solid", pbr.concreteDark, awningSlabGeo, 0, 3.65, 0);
        pushAwningPart("travertine_solid", pbr.travertine, awningTrimGeo, 0, 3.84, 0);
        pushAwningPart("travertine_solid", pbr.travertine, awningPierGeo, -3.1, 1.55, 1.25);
        pushAwningPart("travertine_solid", pbr.travertine, awningPierGeo, 3.1, 1.55, 1.25);
      }
    }
  }

  solarPanelGeo.dispose();
  hvacGeo.dispose();
  columnGeo.dispose();
  awningSlabGeo.dispose();
  awningTrimGeo.dispose();
  awningPierGeo.dispose();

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
  const showcaseBuildings: ReadonlyArray<{
    name: string;
    url: string;
    x: number;
    z: number;
    targetHeightM: number;
    rotY: number;
    padW: number;
    padD: number;
  }> = [
    {
      name: "KnowledgeCommons_EspressoKiosk",
      url: ARCHITECTURE_ASSET_PATHS.cafeSign,
      x: 203.0,
      z: 326.0,
      targetHeightM: 5.2,
      // +Z front face aimed northeast directly into Knowledge Commons Arrival Plaza
      rotY: Math.atan2(219.0 - 203.0, 311.0 - 326.0),
      padW: 7.4,
      padD: 7.4,
    },
    {
      name: "ScholarOverlook_ShopColumns",
      url: ARCHITECTURE_ASSET_PATHS.shopColumns,
      x: 252.0,
      z: 296.0,
      targetHeightM: 9.5,
      // +Z front face aimed west-southwest toward Knowledge Commons Plaza & park overlook
      rotY: Math.atan2(222.0 - 252.0, 308.0 - 296.0),
      padW: 8.8,
      padD: 9.8,
    },
    {
      name: "ScholarOverlook_ShopBalcony",
      url: ARCHITECTURE_ASSET_PATHS.shopBalcony,
      x: 256.0,
      z: 276.0,
      targetHeightM: 9.5,
      // Cohesive streetfront alignment with ShopColumns overlooking the plaza park
      rotY: Math.atan2(222.0 - 252.0, 308.0 - 296.0),
      padW: 8.6,
      padD: 9.4,
    },
  ];

  for (const sb of showcaseBuildings) {
    const tileG = getTileGroup(sb.x, sb.z);
    const groundY = sampleTerrainHeight(sb.x, sb.z);

    // Level architectural travertine plinth terrace prevents corner floating on Potohar slopes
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
  // 7. GPU-Instanced CC0 GLB Helper (Trees, Shrubs, Street Lamps, Benches, Signs)
  // ---------------------------------------------------------------------------
  const instancedVegetationMeshes: Array<{ mesh: THREE.InstancedMesh; totalCount: number }> = [];
  const instDummy = new THREE.Object3D();
  const tintColor = new THREE.Color();

  const spawnInstancedGlb = (
    publicUrl: string,
    targetHeightM: number,
    placements: readonly InstancePlacement[],
    options: {
      namePrefix: string;
      castShadow?: boolean;
      receiveShadow?: boolean;
      isVegetation?: boolean;
      tintFoliage?: boolean;
    }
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
          // Clone geometry & bake normalized node transform so template cache stays immutable on dispose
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

          const applyBotanicalTint =
            Boolean(options.tintFoliage) &&
            !Array.isArray(part.material) &&
            isFoliageMaterialName(part.material.name ?? "");

          for (let i = 0; i < placements.length; i++) {
            const p = placements[i]!;
            instDummy.position.set(p.x, p.y, p.z);
            instDummy.rotation.set(0, p.rotY, 0);
            instDummy.scale.setScalar(p.scale);
            instDummy.updateMatrix();
            inst.setMatrixAt(i, instDummy.matrix);

            if (applyBotanicalTint) {
              const seed = p.tintSeed ?? i;
              const v = 0.91 + ((seed * 37) % 19) / 100; // 0.91..1.09 organic foliage variance
              tintColor.setRGB(v, Math.min(1.1, v * 1.02), Math.max(0.86, v * 0.96));
              inst.setColorAt(i, tintColor);
            }
          }

          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.computeBoundingBox();
          inst.computeBoundingSphere();

          if (options.isVegetation) {
            inst.count = Math.max(1, Math.floor(placements.length * currentVegetationDensity));
            instancedVegetationMeshes.push({ mesh: inst, totalCount: placements.length });
          }

          root.add(inst);
        }
      })
      .catch(() => undefined);
  };

  // ---------------------------------------------------------------------------
  // 7a. Instanced Native Islamabad Urban Forest (566 Real CC0 GLB Trees)
  // ---------------------------------------------------------------------------
  const speciesBuckets: Record<TreeSpecies, typeof worldData.trees> = {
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
  for (const t of sortedTrees) {
    speciesBuckets[t.species].push(t);
  }

  const toTreePlacement = (tr: H12WorldData["trees"][number], idx: number): InstancePlacement => ({
    x: tr.x,
    y: sampleTerrainHeight(tr.x, tr.z) - 0.12,
    z: tr.z,
    rotY: tr.rotationY,
    scale: tr.scale,
    tintSeed: idx,
  });

  const pine1List: InstancePlacement[] = [];
  const pine2List: InstancePlacement[] = [];
  speciesBuckets.chir_pine.forEach((tr, idx) => {
    if (idx % 2 === 0) pine1List.push(toTreePlacement(tr, idx));
    else pine2List.push(toTreePlacement(tr, idx));
  });

  const olive1List: InstancePlacement[] = [];
  const olive3List: InstancePlacement[] = [];
  speciesBuckets.olive_shade.forEach((tr, idx) => {
    if (idx % 2 === 0) olive1List.push(toTreePlacement(tr, idx));
    else olive3List.push(toTreePlacement(tr, idx));
  });

  const eucalyptusList = speciesBuckets.eucalyptus.map(toTreePlacement);
  const amaltasList = speciesBuckets.amaltas.map(toTreePlacement);
  const kachnarList = speciesBuckets.kachnar.map(toTreePlacement);

  spawnInstancedGlb(TREE_ASSET_PATHS.pine1, 10.5, pine1List, {
    namePrefix: "H12_Tree_ChirPineA",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.pine2, 10.5, pine2List, {
    namePrefix: "H12_Tree_ChirPineB",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.birch, 11.5, eucalyptusList, {
    namePrefix: "H12_Tree_Eucalyptus",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.birchAutumn, 8.5, amaltasList, {
    namePrefix: "H12_Tree_Amaltas",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.common2, 8.0, kachnarList, {
    namePrefix: "H12_Tree_Kachnar",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.common1, 9.0, olive1List, {
    namePrefix: "H12_Tree_OliveShadeA",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.common3, 9.0, olive3List, {
    namePrefix: "H12_Tree_OliveShadeB",
    isVegetation: true,
    tintFoliage: true,
  });

  // ---------------------------------------------------------------------------
  // 7b. Instanced Ornamental GLB Shrubs (~42 Framing Plazas, Medians & Courtyards)
  //     Arrival Plaza, Bilal's Transit Plaza, parked motorcycles & opening sightline kept clear (PLAY-01)
  // ---------------------------------------------------------------------------
  const shrubCoords: ReadonlyArray<[number, number, number]> = [
    // Knowledge Commons Plaza outer lawn & vertical slice park overlook (14; walkway & transit bay clear)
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
    // Scholar Avenue central landscaped median islands (14)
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
    // Concordia Commons East courtyard (7)
    [-6.0, -165.0, 1.02],
    [-18.0, -162.0, 0.94],
    [-36.0, -173.0, 1.06],
    [5.0, -178.0, 0.98],
    [3.0, -198.0, 1.04],
    [-21.0, -206.0, 0.95],
    [-42.0, -210.0, 1.02],
    // Concordia Pavilion West courtyard (7)
    [-204.0, 184.0, 1.0],
    [-203.0, 198.0, 0.94],
    [-206.0, 210.0, 1.05],
    [-222.0, 222.0, 0.96],
    [-238.0, 216.0, 1.04],
    [-244.0, 190.0, 0.98],
    [-234.0, 170.0, 1.02],
  ];

  const bush1Placements: InstancePlacement[] = [];
  const bush2Placements: InstancePlacement[] = [];
  shrubCoords.forEach(([x, z, scale], idx) => {
    if (isInArrivalTransitCorridor(x, z) || !isClearOfZones(x, z, protectedZones, 0.5)) {
      return;
    }
    const placement: InstancePlacement = {
      x,
      y: sampleTerrainHeight(x, z) - 0.06,
      z,
      rotY: ((idx * 1.6180339) % 1) * Math.PI * 2,
      scale,
      tintSeed: idx + 11,
    };
    if (idx % 2 === 0) bush1Placements.push(placement);
    else bush2Placements.push(placement);
  });

  spawnInstancedGlb(TREE_ASSET_PATHS.bush1, 1.4, bush1Placements, {
    namePrefix: "H12_Shrub_A",
    isVegetation: true,
    tintFoliage: true,
  });
  spawnInstancedGlb(TREE_ASSET_PATHS.bush2, 1.4, bush2Placements, {
    namePrefix: "H12_Shrub_B",
    isVegetation: true,
    tintFoliage: true,
  });

  // ---------------------------------------------------------------------------
  // 8. GPU-Instanced Kenney Curved Street Lamps + Glowing Fixtures + Night Lights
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
          // light_curved.glb normalized to 6.4 m places its luminaire head underside at local (0, 6.16, -1.66)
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
    const pt = new THREE.PointLight("#ffb65c", 0, 28, 1.7);
    pt.visible = false;
    scene.add(pt);
    pooledLampLights.push(pt);
  }

  // ---------------------------------------------------------------------------
  // 8b. GPU-Instanced Quaternius Timber Park Benches (14) & Street Signs
  // ---------------------------------------------------------------------------
  // bench_1.glb backrest sits on +Z -> seat faces local -Z -> yaw = atan2(-(tx - x), -(tz - z))
  const benchSpecs: ReadonlyArray<{ x: number; z: number; faceX: number; faceZ: number }> = [
    // Knowledge Commons Arrival Plaza (6; east bench clear of H12_WayfindingTotem_0 at [231.5, 307.5])
    { x: 213.5, z: 317.5, faceX: 220.0, faceZ: 311.0 },
    { x: 210.5, z: 309.5, faceX: 222.0, faceZ: 310.0 },
    { x: 211.5, z: 300.5, faceX: 220.0, faceZ: 308.0 },
    { x: 234.8, z: 304.2, faceX: 222.0, faceZ: 306.0 },
    { x: 235.5, z: 316.0, faceX: 220.0, faceZ: 313.0 },
    { x: 222.5, z: 326.5, faceX: 218.0, faceZ: 314.0 },
    // Civic Hall lawn & East Shopfront overlook (4)
    { x: 244.0, z: 297.0, faceX: 252.0, faceZ: 296.0 },
    { x: 247.0, z: 285.5, faceX: 232.0, faceZ: 292.0 },
    { x: 245.5, z: 273.5, faceX: 256.0, faceZ: 276.0 },
    { x: 208.0, z: 267.0, faceX: 218.0, faceZ: 262.0 },
    // Scholar Avenue shaded median walkways (4)
    { x: 80.0, z: 182.0, faceX: 88.0, faceZ: 196.0 },
    { x: 12.0, z: 146.0, faceX: 20.0, faceZ: 160.0 },
    { x: -85.0, z: 97.0, faceX: -77.0, faceZ: 111.0 },
    { x: -185.0, z: 47.0, faceX: -177.0, faceZ: 61.0 },
  ];

  const benchPlacements: InstancePlacement[] = benchSpecs.map((b) => ({
    x: b.x,
    y: sampleTerrainHeight(b.x, b.z) - 0.02,
    z: b.z,
    rotY: Math.atan2(-(b.faceX - b.x), -(b.faceZ - b.z)),
    scale: 1,
  }));

  spawnInstancedGlb(PROP_ASSET_PATHS.bench, 0.95, benchPlacements, {
    namePrefix: "H12_ParkBench",
    castShadow: true,
    receiveShadow: true,
  });

  // Stop & No-Parking street signs at main Scholar Avenue, Indus Loop & Plaza junctions
  // Both sign_stop.glb and sign_noparking.glb sign faces point along local +X -> yaw = atan2(-fz, fx)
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
    // Face oncoming traffic along the carriageway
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
    ["road_209668232", 0.03, 1], // Scholar Avenue East junction
    ["road_209668233", 0.97, 1], // Scholar Avenue East junction (opposing)
    ["road_209668232", 0.97, 1], // Scholar Avenue / Indus Loop West junction
    ["road_209668233", 0.04, 1], // Scholar Avenue / Indus Loop West junction (opposing)
    ["road_273360485", 0.445, 1], // Indus Loop East / Campus Avenue junction
    ["road_1213442937", 0.45, -1], // Knowledge Commons Plaza south collector junction
  ];
  const stopSignPlacements = stopSignSpecs
    .map(([id, frac, side]) => buildRoadsideSignPlacement(id, frac, side))
    .filter((p): p is InstancePlacement => p !== null);

  const noParkingSpecs: ReadonlyArray<[string, number, 1 | -1]> = [
    ["road_1213442936", 0.16, -1], // Knowledge Commons Plaza north curb approach
    ["road_1213442937", 0.24, 1], // Scholar Overlook east avenue
    ["road_260070668", 0.66, 1], // Civic Hall west boulevard
    ["road_209668232", 0.28, 1], // Scholar Avenue mid corridor
    ["road_273360485", 0.485, 1], // Indus Loop Civic approach
    ["road_208963487", 0.08, 1], // Campus Avenue / Indus Loop junction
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
  //     Directional Wayfinding Totems & World-Consequence Showcase Props (AR-01, WO-01..WO-09)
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
  // Positioned cleanly south of the stone planter (210.4, 322.2) and outside Knowledge Commons colonnade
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

  // Cafeteria fascia signboard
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

  // 3 Cafe tables + 6 stools under the pergola (merged into pergola material buckets)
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

  // 2) Society Plaza Noticeboard (WO-03)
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
    ctx.fillText("H-12 SOCIETY NOTICEBOARD", w / 2, 30);

    const cards: ReadonlyArray<[number, number, number, number, string, string, string]> = [
      [18, 62, 148, 174, "#f3ebd9", "EVENING SHOWCASE", "Society Plaza 18:30\nContact Zoya & Tariq"],
      [182, 62, 148, 174, "#e6efe2", "FUTSAL PICKUP", "Sports Lawn 16:00\nAsk Hira Shah"],
      [346, 62, 148, 174, "#f4e6d8", "PUBLIC SPACE WALK", "Architecture Sketch\nMeet Amina Rauf"],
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

  // 3) Directional Campus Wayfinding Totems (WO-09, ART-08)
  //    Matched 384x1024 canvas aspect (0.375) onto 0.72x1.92 m front/back plates -> zero squishing/clipping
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
      eyebrow: "SECTOR H-12  |  ARRIVAL PLAZA",
      heading: "KNOWLEDGE COMMONS",
      entries: [
        { arrow: "^", label: "Civic Hall Plaza", sub: "Academic Spine North" },
        { arrow: "<", label: "Chai & Canteen", sub: "Naveed's Courtyard" },
        { arrow: ">", label: "Scholar Avenue", sub: "Central Campus Boulevard" },
        { arrow: ">", label: "Transit & Bike Bay", sub: "Practice Loop Access" },
      ],
    },
    {
      x: 219.5,
      z: 260.0,
      faceX: 222.0,
      faceZ: 268.0,
      eyebrow: "SECTOR H-12  |  NORTH SPINE",
      heading: "SCHOLAR AVENUE",
      entries: [
        { arrow: "^", label: "Concordia Commons", sub: "East & West Lawns" },
        { arrow: ">", label: "Sports Lawn", sub: "Athletics & Futsal Pitch" },
        { arrow: "<", label: "Design Atelier", sub: "Architecture Studio" },
        { arrow: "<", label: "Mehr Bazaar Road", sub: "West Campus Gate" },
      ],
    },
    {
      x: 232.0,
      z: 313.0,
      faceX: 226.0,
      faceZ: 309.0,
      eyebrow: "SECTOR H-12  |  MOBILITY",
      heading: "TRANSIT & BIKES",
      entries: [
        { arrow: "^", label: "Practice Loop", sub: "Bilal Qureshi Briefing" },
        { arrow: "<", label: "Society Plaza", sub: "Noticeboard & Showcase" },
        { arrow: ">", label: "Indus Loop Road", sub: "Campus Perimeter Ring" },
        { arrow: "v", label: "South Ring Arena", sub: "Off-Campus Action Zone" },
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
      // Deep architectural slate-emerald monolith panel
      ctx.fillStyle = "#17201c";
      ctx.fillRect(0, 0, w, h);

      // Gold header band & crisp hairline frame
      ctx.fillStyle = "#dca042";
      ctx.fillRect(0, 0, w, 28);
      ctx.strokeStyle = "rgba(220, 160, 66, 0.45)";
      ctx.lineWidth = 3;
      ctx.strokeRect(14, 42, w - 28, h - 58);

      // Eyebrow label
      ctx.fillStyle = "#dca042";
      ctx.font = "600 15px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(tSpec.eyebrow, 28, 78, w - 56);

      // Crisp unclipped heading
      ctx.fillStyle = "#f7f3ea";
      ctx.font = "bold 26px sans-serif";
      ctx.fillText(tSpec.heading, 28, 122, w - 56);

      // Gold accent rule beneath heading
      ctx.fillStyle = "#dca042";
      ctx.fillRect(28, 146, w - 56, 4);

      // Directional rows with arrow badges & high-contrast typography
      tSpec.entries.forEach((entry, li) => {
        const rowY = 204 + li * 168;
        // Arrow badge
        ctx.fillStyle = "#dca042";
        ctx.fillRect(28, rowY - 26, 42, 42);
        ctx.fillStyle = "#17201c";
        ctx.font = "bold 26px sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(entry.arrow, 49, rowY + 4);

        // Destination title & subtitle
        ctx.textAlign = "left";
        ctx.fillStyle = "#f7f3ea";
        ctx.font = "bold 24px sans-serif";
        ctx.fillText(entry.label, 84, rowY - 2, w - 112);

        ctx.fillStyle = "#b5c6b0";
        ctx.font = "17px sans-serif";
        ctx.fillText(entry.sub, 84, rowY + 28, w - 112);

        // Subtle row separator
        if (li < tSpec.entries.length - 1) {
          ctx.fillStyle = "rgba(247, 243, 234, 0.14)";
          ctx.fillRect(28, rowY + 70, w - 56, 2);
        }
      });

      // Footer emblem bar
      ctx.fillStyle = "rgba(220, 160, 66, 0.16)";
      ctx.fillRect(14, h - 104, w - 28, 88);
      ctx.fillStyle = "#dca042";
      ctx.font = "bold 16px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("PEACEFUL CAMPUS CORE", w / 2, h - 62, w - 56);
      ctx.fillStyle = "#cfd9cb";
      ctx.font = "14px sans-serif";
      ctx.fillText("PROJECT H-12  |  ISLAMABAD", w / 2, h - 36, w - 56);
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

  // 4) World-Consequence Props (revealed upon completing M02, M03, M06 per WO-06)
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
    // Minimal architectural elevation linework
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
  // 9. Active Mission Objective Grounded Double Ring & Subtle Thin Light Thread (ART-01, ART-06)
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
    },
    setWorldConsequenceFlags(flags: ReadonlySet<string>) {
      showcasePropGroup.visible =
        flags.has("tariq_showcase_repaired") || flags.has("evening_showcase_complete");
      exhibitionPropGroup.visible =
        flags.has("amina_exhibition_placed") || flags.has("evening_showcase_complete");
    },
    update(dt, focusPos, drawDistanceM, streetLightsOn, waypointPos) {
      cafeLanternMat.emissiveIntensity = streetLightsOn ? 1.5 : 0.12;
      // Tile-level distance streaming & culling
      let activeTiles = 0;
      const maxDistSq = (drawDistanceM + 96) * (drawDistanceM + 96);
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
            light.position.set(lp.x, lp.y + 6.0, lp.z);
            light.intensity = 18;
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
        beamMat.opacity = 0.035 + threadFade * 0.075; // 0.035 close-up .. 0.11 at range (always <= 0.14)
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
    },
  };
}
