import * as THREE from "three";
import {
  CAMPUS_BICYCLE_SPEC,
  ELECTRIC_SHUTTLE_SPEC,
  SHUTTLE_PASSENGER_SEAT_SOCKETS,
  type AnyVehicleSpec,
  type VehicleSeatSocketSpec,
} from "@h12/content";
import { cloneNormalizedGlb } from "../assets/AssetLoader";
import type { VehiclePhysicsState } from "../physics/PhysicsWorld";

export { THREE };

export interface VehicleSeatRuntimeSocket {
  readonly seatId: "driver";
  readonly spec: VehicleSeatSocketSpec;
  readonly seatAnchor: THREE.Object3D;
  readonly leftGripTarget: THREE.Object3D;
  readonly rightGripTarget: THREE.Object3D;
  readonly leftFootpegTarget: THREE.Object3D;
  readonly rightFootpegTarget: THREE.Object3D;
  readonly passengerAnchor: THREE.Object3D | null;
  ready: boolean;
}

export interface VehicleVisualRig {
  spec: AnyVehicleSpec;
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightSpot: THREE.SpotLight;
  seatSocket: VehicleSeatRuntimeSocket;
  dispose: (scene: THREE.Scene) => void;
}

export interface CampusBicycleVisual {
  group: THREE.Group;
  leanGroup: THREE.Group;
  frontSteerPivot: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  crankGroup: THREE.Group;
  seatAnchor: THREE.Object3D;
  leftGrip: THREE.Object3D;
  rightGrip: THREE.Object3D;
  leftFootPeg: THREE.Object3D;
  rightFootPeg: THREE.Object3D;
  seatSocket: VehicleSeatRuntimeSocket;
  headlightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface ShuttleDestinationSignState {
  stopName: string;
  openSeats: number;
  statusText: string;
}

export interface ShuttlePassengerSeatTargets {
  readonly seatId: string;
  readonly seatAnchor: THREE.Object3D;
  readonly leftGripTarget: THREE.Object3D;
  readonly rightGripTarget: THREE.Object3D;
  readonly leftFootpegTarget: THREE.Object3D;
  readonly rightFootpegTarget: THREE.Object3D;
}

export interface ElectricShuttleVisual {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  driverSeatAnchor: THREE.Object3D;
  leftGripTarget: THREE.Object3D;
  rightGripTarget: THREE.Object3D;
  leftFootpegTarget: THREE.Object3D;
  rightFootpegTarget: THREE.Object3D;
  passengerSeatAnchors: THREE.Object3D[];
  passengerSeatSockets: ShuttlePassengerSeatTargets[];
  headlightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  signboardTexture: THREE.Texture;
  updateDestinationSign: (stopName: string, openSeats: number, statusText: string) => void;
  setWheelMotion: (wheelSpinRad: number, steerAngleRad?: number) => void;
  getLastDestinationSignText: () => ShuttleDestinationSignState;
  dispose: () => void;
}

interface RigRuntimeMeta {
  wheelSpinSign: 1 | -1;
  suspensionScale: number;
  eqCompression: number;
  motorcycleLeanGroup: THREE.Group | null;
  bicycleCrankGroup: THREE.Group | null;
  currentLeanRad: number;
}

interface RgbByte {
  r: number;
  g: number;
  b: number;
}

const rigMetaMap = new WeakMap<VehicleVisualRig, RigRuntimeMeta>();

// Kenney Car Kit GLB palette grid constants (8 columns x 4 rows, flipY = false).
const PALETTE_COLS = 8;
const PALETTE_ROWS = 4;

const licensePlateTextureCache = new Map<string, THREE.Texture>();
let cachedShuttleLiveryTexture: THREE.Texture | null = null;
let cachedSolarPanelTexture: THREE.Texture | null = null;

/** Authentic Islamabad / Pakistani street car paint palette. */
export const PAKISTANI_STREET_CAR_COLORS = {
  pearlWhite: "#ecebe4",
  metallicSilver: "#b8c1c9",
  deepEmerald: "#144a38",
  charcoalGraphite: "#2e343a",
  navyMetallic: "#1b324c",
  islamabadCabGold: "#d99d24",
} as const;

const WHEEL_NODE_SPECS: ReadonlyArray<{ name: string; isFront: boolean }> = [
  { name: "wheel-front-left", isFront: true },
  { name: "wheel-front-right", isFront: true },
  { name: "wheel-back-left", isFront: false },
  { name: "wheel-back-right", isFront: false },
];

const MODEL_DEFAULT_COLORS: ReadonlyArray<{ match: string; body: string; accent: string }> = [
  { match: "taxi", body: PAKISTANI_STREET_CAR_COLORS.islamabadCabGold, accent: "#23282e" },
  { match: "delivery", body: PAKISTANI_STREET_CAR_COLORS.pearlWhite, accent: PAKISTANI_STREET_CAR_COLORS.navyMetallic },
  { match: "suv_luxury", body: PAKISTANI_STREET_CAR_COLORS.deepEmerald, accent: "#242a30" },
  { match: "sedan_sports", body: PAKISTANI_STREET_CAR_COLORS.navyMetallic, accent: "#20252b" },
  { match: "hatchback_sports", body: PAKISTANI_STREET_CAR_COLORS.metallicSilver, accent: "#23282e" },
  { match: "van", body: PAKISTANI_STREET_CAR_COLORS.pearlWhite, accent: PAKISTANI_STREET_CAR_COLORS.deepEmerald },
  { match: "sedan", body: PAKISTANI_STREET_CAR_COLORS.charcoalGraphite, accent: "#22272c" },
];

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function parseHexToSrgbBytes(hex: string, fallback: RgbByte): RgbByte {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6 && /^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  if (clean.length === 3 && /^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = clean.charAt(0);
    const g = clean.charAt(1);
    const b = clean.charAt(2);
    return {
      r: parseInt(r + r, 16),
      g: parseInt(g + g, 16),
      b: parseInt(b + b, 16),
    };
  }
  try {
    const c = new THREE.Color(hex);
    const out = { r: 0, g: 0, b: 0 };
    c.getRGB(out, THREE.SRGBColorSpace);
    return {
      r: clampByte(out.r * 255),
      g: clampByte(out.g * 255),
      b: clampByte(out.b * 255),
    };
  } catch {
    return fallback;
  }
}

function blendRgb(a: RgbByte, b: RgbByte, t: number): RgbByte {
  return {
    r: clampByte(a.r + (b.r - a.r) * t),
    g: clampByte(a.g + (b.g - a.g) * t),
    b: clampByte(a.b + (b.b - a.b) * t),
  };
}

function rgbBytesToHex(rgb: RgbByte): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, "0");
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

function createSolidFallbackTexture(r: number, g: number, b: number, a = 255): THREE.DataTexture {
  const data = new Uint8Array(16 * 4);
  for (let i = 0; i < 16; i++) {
    data[i * 4] = clampByte(r);
    data[i * 4 + 1] = clampByte(g);
    data[i * 4 + 2] = clampByte(b);
    data[i * 4 + 3] = clampByte(a);
  }
  const tex = new THREE.DataTexture(data, 4, 4, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates and caches a crisp Pakistani Islamabad Capital Territory (ICT - H12)
 * license plate texture with emerald header strip, dark border, and bold registration lettering.
 */
function getIslamabadLicensePlateTexture(plateCode = "ICT - H12"): THREE.Texture {
  const key = plateCode.trim().toUpperCase() || "ICT - H12";
  const existing = licensePlateTextureCache.get(key);
  if (existing) return existing;

  if (typeof document === "undefined") {
    const fallback = createSolidFallbackTexture(238, 240, 236);
    licensePlateTextureCache.set(key, fallback);
    return fallback;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const fallback = createSolidFallbackTexture(238, 240, 236);
    licensePlateTextureCache.set(key, fallback);
    return fallback;
  }

  // Reflective pearl-white plate base
  ctx.fillStyle = "#f4f5f0";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Islamabad emerald top band
  ctx.fillStyle = "#0e5a3c";
  ctx.fillRect(4, 4, canvas.width - 8, 20);

  // Outer metallic border
  ctx.strokeStyle = "#182026";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  // Top header text
  ctx.fillStyle = "#f4f6f2";
  ctx.font = "700 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("ISLAMABAD", canvas.width * 0.5, 14.5);

  // Main bold plate registration
  ctx.fillStyle = "#12161a";
  ctx.font = "800 32px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(key, canvas.width * 0.5, 48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  licensePlateTextureCache.set(key, tex);
  return tex;
}

/**
 * Generates and caches a crisp emerald & white side livery texture reading "NUST E-SHUTTLE"
 * for the open-sided Sector H-12 Electric Campus Shuttle body panels.
 */
function getShuttleLiveryTexture(): THREE.Texture {
  if (cachedShuttleLiveryTexture) return cachedShuttleLiveryTexture;

  if (typeof document === "undefined") {
    cachedShuttleLiveryTexture = createSolidFallbackTexture(17, 87, 64);
    return cachedShuttleLiveryTexture;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    cachedShuttleLiveryTexture = createSolidFallbackTexture(17, 87, 64);
    return cachedShuttleLiveryTexture;
  }

  // Deep emerald campus transit stripe with subtle gold accent pinstripe
  ctx.fillStyle = "#115740";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#ecebe4";
  ctx.fillRect(0, 0, canvas.width, 8);
  ctx.fillStyle = "#d4a843";
  ctx.fillRect(0, 8, canvas.width, 5);
  ctx.fillRect(0, canvas.height - 13, canvas.width, 5);
  ctx.fillStyle = "#0b3b2b";
  ctx.fillRect(0, canvas.height - 8, canvas.width, 8);

  // Crisp lightning / transit badge + lettering
  ctx.fillStyle = "#f4f6f2";
  ctx.font = "800 38px ui-sans-serif, system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("NUST E-SHUTTLE", canvas.width * 0.5, canvas.height * 0.52);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedShuttleLiveryTexture = tex;
  return tex;
}

/**
 * Generates and caches a crisp photovoltaic monocrystalline solar roof grid texture.
 */
function getSolarPanelTexture(): THREE.Texture {
  if (cachedSolarPanelTexture) return cachedSolarPanelTexture;

  if (typeof document === "undefined") {
    cachedSolarPanelTexture = createSolidFallbackTexture(18, 35, 58);
    return cachedSolarPanelTexture;
  }

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    cachedSolarPanelTexture = createSolidFallbackTexture(18, 35, 58);
    return cachedSolarPanelTexture;
  }

  ctx.fillStyle = "#102138";
  ctx.fillRect(0, 0, 256, 256);

  // Photovoltaic wafer grid & silver busbars
  ctx.strokeStyle = "#5c7ca0";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    const p = i * 32;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(256, p);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(180, 210, 240, 0.35)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 16; i++) {
    const x = i * 16 + 8;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedSolarPanelTexture = tex;
  return tex;
}

/**
 * Smooths vertex normals across coincident positions wherever adjacent face normals meet
 * within `creaseAngleDeg`, turning faceted Kenney plastic panels & wheels into smoothly shaded
 * curved automotive surfaces while preserving crisp panel lines and window pillars.
 */
function smoothCurvedVertexNormals(geo: THREE.BufferGeometry, creaseAngleDeg = 42): void {
  const posAttr = geo.getAttribute("position");
  if (!posAttr || posAttr.count < 3) return;

  const indexAttr = geo.getIndex();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (triCount <= 0) return;

  const vertCount = posAttr.count;
  const faceNormals = new Float32Array(triCount * 3);
  const vertFaceRef = new Int32Array(vertCount);
  vertFaceRef.fill(-1);

  const posBuckets = new Map<string, number[]>();
  const quantKey = (vi: number): string =>
    `${Math.round(posAttr.getX(vi) * 2000)},${Math.round(posAttr.getY(vi) * 2000)},${Math.round(posAttr.getZ(vi) * 2000)}`;

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    v0.fromBufferAttribute(posAttr, i0);
    v1.fromBufferAttribute(posAttr, i1);
    v2.fromBufferAttribute(posAttr, i2);
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    fn.crossVectors(e1, e2);
    const areaLen = fn.length();
    if (areaLen > 1e-10) {
      fn.divideScalar(areaLen);
    } else {
      fn.set(0, 1, 0);
    }
    faceNormals[t * 3] = fn.x;
    faceNormals[t * 3 + 1] = fn.y;
    faceNormals[t * 3 + 2] = fn.z;

    for (const vi of [i0, i1, i2]) {
      if (vertFaceRef[vi] === -1) {
        vertFaceRef[vi] = t;
      }
      const key = quantKey(vi);
      let bucket = posBuckets.get(key);
      if (!bucket) {
        bucket = [];
        posBuckets.set(key, bucket);
      }
      bucket.push(t);
    }
  }

  const cosCrease = Math.cos(THREE.MathUtils.degToRad(creaseAngleDeg));
  const outNormals = new Float32Array(vertCount * 3);

  for (let vi = 0; vi < vertCount; vi++) {
    const refTri = vertFaceRef[vi] ?? -1;
    if (refTri < 0) {
      outNormals[vi * 3 + 1] = 1;
      continue;
    }
    const rnx = faceNormals[refTri * 3] ?? 0;
    const rny = faceNormals[refTri * 3 + 1] ?? 1;
    const rnz = faceNormals[refTri * 3 + 2] ?? 0;

    let sx = 0;
    let sy = 0;
    let sz = 0;
    const bucket = posBuckets.get(quantKey(vi));
    if (bucket) {
      for (let b = 0; b < bucket.length; b++) {
        const triIdx = bucket[b]!;
        const fnx = faceNormals[triIdx * 3] ?? 0;
        const fny = faceNormals[triIdx * 3 + 1] ?? 1;
        const fnz = faceNormals[triIdx * 3 + 2] ?? 0;
        if (rnx * fnx + rny * fny + rnz * fnz >= cosCrease) {
          sx += fnx;
          sy += fny;
          sz += fnz;
        }
      }
    }

    const len = Math.hypot(sx, sy, sz);
    if (len > 1e-6 && Number.isFinite(len)) {
      outNormals[vi * 3] = sx / len;
      outNormals[vi * 3 + 1] = sy / len;
      outNormals[vi * 3 + 2] = sz / len;
    } else {
      outNormals[vi * 3] = rnx;
      outNormals[vi * 3 + 1] = rny;
      outNormals[vi * 3 + 2] = rnz;
    }
  }

  geo.setAttribute("normal", new THREE.Float32BufferAttribute(outNormals, 3));
}

function resolveDefaultColors(modelUrl: string, tintColor?: string): { body: string; accent: string } {
  const lower = modelUrl.toLowerCase();
  for (const entry of MODEL_DEFAULT_COLORS) {
    if (lower.includes(entry.match)) {
      return { body: tintColor ?? entry.body, accent: entry.accent };
    }
  }
  return { body: tintColor ?? PAKISTANI_STREET_CAR_COLORS.pearlWhite, accent: "#252b31" };
}

function disposeMaterialOrArray(mat: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(mat)) {
    for (const m of mat) m.dispose();
  } else {
    mat.dispose();
  }
}

interface AutomotiveBodyMaterialSet {
  materials: THREE.Material[];
  ownedDisposables: THREE.Material[];
}

interface AutomotiveWheelMaterialSet {
  materials: THREE.Material[];
  ownedDisposables: THREE.Material[];
}

/**
 * Builds realistic multi-surface automotive PBR material slots for Kenney GLB vehicle bodies:
 * [0] clearcoated metallic body paint, [1] dark reflective automotive glass, [2] lower trim/bumpers,
 * [3] polished chrome accents, [4] matte vulcanized rubber wheel wells, [5] emissive headlights,
 * [6] emissive brake/tail lamps.
 */
function createAutomotiveBodyMaterials(
  bodyHex: string,
  accentHex: string,
  headlightMat: THREE.MeshStandardMaterial,
  brakeLightMat: THREE.MeshStandardMaterial
): AutomotiveBodyMaterialSet {
  const accentRgb = parseHexToSrgbBytes(accentHex, { r: 38, g: 44, b: 50 });
  const trimHex = rgbBytesToHex(blendRgb(accentRgb, { r: 44, g: 50, b: 56 }, 0.55));

  const paintMat = new THREE.MeshPhysicalMaterial({
    name: "AutoBodyPaint",
    color: new THREE.Color(bodyHex),
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    metalness: 0.42,
    roughness: 0.24,
    envMapIntensity: 1.35,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    name: "AutoReflectiveGlass",
    color: new THREE.Color(0x16222c),
    roughness: 0.06,
    metalness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.6,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    name: "AutoLowerTrim",
    color: new THREE.Color(trimHex),
    roughness: 0.46,
    metalness: 0.26,
    envMapIntensity: 1.05,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    name: "AutoChromeTrim",
    color: new THREE.Color("#e6ecf2"),
    metalness: 0.92,
    roughness: 0.16,
    envMapIntensity: 1.45,
  });

  const rubberMat = new THREE.MeshStandardMaterial({
    name: "AutoRubberWell",
    color: new THREE.Color("#1b1e22"),
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });

  return {
    materials: [paintMat, glassMat, trimMat, chromeMat, rubberMat, headlightMat, brakeLightMat],
    ownedDisposables: [paintMat, glassMat, trimMat, chromeMat, rubberMat],
  };
}

/**
 * Builds realistic 2-material wheel PBR slots for Kenney GLB wheels:
 * [0] matte vulcanized rubber tire, [1] brushed aluminum rim.
 */
function createAutomotiveWheelMaterials(): AutomotiveWheelMaterialSet {
  const tireMat = new THREE.MeshStandardMaterial({
    name: "AutoVulcanizedTire",
    color: new THREE.Color("#1a1d21"),
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.6,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    name: "AutoBrushedAluminumRim",
    color: new THREE.Color("#d4dce4"),
    metalness: 0.85,
    roughness: 0.25,
    envMapIntensity: 1.35,
  });

  return {
    materials: [tireMat, rimMat],
    ownedDisposables: [tireMat, rimMat],
  };
}

function classifyKenneyUvCell(col: number, row: number, isWheel: boolean): number {
  if (isWheel) {
    if (row === 2 && (col === 5 || col === 3 || col === 6)) {
      return 1; // Brushed aluminum rim / hubcap
    }
    return 0; // Matte vulcanized rubber tire
  }
  if (row === 1) return 0; // Primary clearcoat painted bodywork
  if (row === 3 && col === 0) return 1; // Dark reflective automotive glass
  if (row === 3 && col === 1) return 5; // Glowing headlamp lens
  if (row === 3 && col === 2) return 6; // Glowing brake/tail lamp lens
  if (row === 2 && col === 2) return 4; // Matte rubber wheel well / underbody
  if (row === 2 && (col === 5 || col === 6)) return 3; // Chrome grille / accents
  return 2; // Lower bumper / sill trim
}

/**
 * Clones a Kenney GLB mesh geometry, smooths curved vertex normals, and partitions its triangles
 * into clean material groups matching each UV cell so body paint, reflective glass, matte rubber,
 * brushed aluminum rims, chrome, and lamps render with distinct physically based materials.
 */
function upgradeKenneyMeshGeometryAndMaterials(
  mesh: THREE.Mesh,
  isWheel: boolean,
  materials: THREE.Material[],
  disposables: Array<{ dispose(): void }>
): void {
  const clonedGeo = mesh.geometry.clone();
  disposables.push(clonedGeo);
  smoothCurvedVertexNormals(clonedGeo, isWheel ? 48 : 42);

  const posAttr = clonedGeo.getAttribute("position");
  const uvAttr = clonedGeo.getAttribute("uv");

  if (!posAttr || !uvAttr || posAttr.count < 3) {
    mesh.geometry = clonedGeo;
    mesh.material = materials[0]!;
    return;
  }

  const indexAttr = clonedGeo.getIndex();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  const bucketCount = materials.length;
  const buckets: number[][] = Array.from({ length: bucketCount }, () => []);

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    const u = (uvAttr.getX(i0) + uvAttr.getX(i1) + uvAttr.getX(i2)) / 3;
    const v = (uvAttr.getY(i0) + uvAttr.getY(i1) + uvAttr.getY(i2)) / 3;
    const col = Math.min(PALETTE_COLS - 1, Math.max(0, Math.floor(u * PALETTE_COLS)));
    const row = Math.min(PALETTE_ROWS - 1, Math.max(0, Math.floor(v * PALETTE_ROWS)));
    const slot = classifyKenneyUvCell(col, row, isWheel);
    const bucket = buckets[slot];
    if (bucket) {
      bucket.push(i0, i1, i2);
    }
  }

  const totalIndices = triCount * 3;
  const IndexArrayCtor = posAttr.count > 65535 ? Uint32Array : Uint16Array;
  const reordered = new IndexArrayCtor(totalIndices);
  clonedGeo.clearGroups();

  let cursor = 0;
  for (let slot = 0; slot < bucketCount; slot++) {
    const bucket = buckets[slot]!;
    if (bucket.length === 0) continue;
    reordered.set(bucket, cursor);
    clonedGeo.addGroup(cursor, bucket.length, slot);
    cursor += bucket.length;
  }

  clonedGeo.setIndex(new THREE.BufferAttribute(reordered, 1));
  mesh.geometry = clonedGeo;
  mesh.material = materials;
}

function createLightMaterials(): {
  headlightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
} {
  const headlightMat = new THREE.MeshStandardMaterial({
    color: "#fff8e0",
    emissive: new THREE.Color("#ffe7b0"),
    emissiveIntensity: 0.2,
    roughness: 0.14,
    metalness: 0.12,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: "#9e1c1c",
    emissive: new THREE.Color("#ff2d2d"),
    emissiveIntensity: 0.15,
    roughness: 0.2,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  return { headlightMat, brakeLightMat };
}

/**
 * Extracts exact contoured headlight (col 1, row 3) and taillight (col 2, row 3) triangles
 * from a Kenney Car Kit body mesh so glowing emissive lenses conform seamlessly to the bodywork.
 */
function extractKenneyLightGeometries(bodyMesh: THREE.Mesh): {
  headlightGeo: THREE.BufferGeometry | null;
  brakeLightGeo: THREE.BufferGeometry | null;
} {
  const geo = bodyMesh.geometry;
  const posAttr = geo.getAttribute("position");
  const uvAttr = geo.getAttribute("uv");
  if (!posAttr || !uvAttr) {
    return { headlightGeo: null, brakeLightGeo: null };
  }
  const norAttr = geo.getAttribute("normal");
  const indexAttr = geo.getIndex();
  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);

  const hlPos: number[] = [];
  const hlNor: number[] = [];
  const tlPos: number[] = [];
  const tlNor: number[] = [];

  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const faceN = new THREE.Vector3();
  const vN = new THREE.Vector3();

  const cellOf = (idx: number): number => {
    const u = uvAttr.getX(idx);
    const v = uvAttr.getY(idx);
    const col = Math.min(PALETTE_COLS - 1, Math.max(0, Math.floor(u * PALETTE_COLS)));
    const row = Math.min(PALETTE_ROWS - 1, Math.max(0, Math.floor(v * PALETTE_ROWS)));
    return row * PALETTE_COLS + col;
  };

  const HEADLIGHT_CELL = 3 * PALETTE_COLS + 1;
  const TAILLIGHT_CELL = 3 * PALETTE_COLS + 2;
  const NUDGE = 0.0055;

  const pushTri = (
    targetPos: number[],
    targetNor: number[],
    i0: number,
    i1: number,
    i2: number
  ) => {
    v0.fromBufferAttribute(posAttr, i0);
    v1.fromBufferAttribute(posAttr, i1);
    v2.fromBufferAttribute(posAttr, i2);
    e1.subVectors(v1, v0);
    e2.subVectors(v2, v0);
    faceN.crossVectors(e1, e2);
    if (faceN.lengthSq() > 1e-10) {
      faceN.normalize();
    } else {
      faceN.set(0, 0, 1);
    }

    const indices = [i0, i1, i2] as const;
    for (const vi of indices) {
      const px = posAttr.getX(vi);
      const py = posAttr.getY(vi);
      const pz = posAttr.getZ(vi);
      if (norAttr) {
        vN.fromBufferAttribute(norAttr, vi);
        if (vN.lengthSq() > 1e-8) {
          vN.normalize();
        } else {
          vN.copy(faceN);
        }
      } else {
        vN.copy(faceN);
      }
      targetPos.push(px + vN.x * NUDGE, py + vN.y * NUDGE, pz + vN.z * NUDGE);
      targetNor.push(vN.x, vN.y, vN.z);
    }
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
    const c0 = cellOf(i0);
    if (c0 !== cellOf(i1) || c0 !== cellOf(i2)) continue;
    if (c0 === HEADLIGHT_CELL) {
      pushTri(hlPos, hlNor, i0, i1, i2);
    } else if (c0 === TAILLIGHT_CELL) {
      pushTri(tlPos, tlNor, i0, i1, i2);
    }
  }

  const buildGeo = (pos: number[], nor: number[]): THREE.BufferGeometry | null => {
    if (pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    return g;
  };

  return {
    headlightGeo: buildGeo(hlPos, hlNor),
    brakeLightGeo: buildGeo(tlPos, tlNor),
  };
}

function addFallbackLightOverlays(
  parent: THREE.Group,
  box: THREE.Box3,
  headlightMat: THREE.MeshStandardMaterial,
  brakeLightMat: THREE.MeshStandardMaterial,
  disposables: Array<{ dispose(): void }>
): void {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const lensW = Math.max(0.24, size.x * 0.17);
  const lensH = Math.max(0.11, size.y * 0.1);
  const lensGeo = new THREE.BoxGeometry(lensW, lensH, 0.04);
  disposables.push(lensGeo);

  const yPos = box.min.y + size.y * 0.44;
  const xOff = size.x * 0.32;

  const hlL = new THREE.Mesh(lensGeo, headlightMat);
  hlL.position.set(center.x - xOff, yPos, box.min.z - 0.005);
  const hlR = new THREE.Mesh(lensGeo, headlightMat);
  hlR.position.set(center.x + xOff, yPos, box.min.z - 0.005);

  const tlL = new THREE.Mesh(lensGeo, brakeLightMat);
  tlL.position.set(center.x - xOff, yPos + 0.02, box.max.z + 0.005);
  const tlR = new THREE.Mesh(lensGeo, brakeLightMat);
  tlR.position.set(center.x + xOff, yPos + 0.02, box.max.z + 0.005);

  parent.add(hlL, hlR, tlL, tlR);
}

/**
 * Mounts crisp Pakistani Islamabad-style front and rear license plates (`ICT - H12`)
 * with thin charcoal backing plates cleanly on the bumper fascias of a normalized vehicle.
 */
function addIslamabadLicensePlates(
  parent: THREE.Group,
  box: THREE.Box3,
  disposables: Array<{ dispose(): void }>,
  plateCode = "ICT - H12",
  options?: { widthM?: number; heightM?: number; yOverride?: number }
): void {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const plateW = options?.widthM ?? THREE.MathUtils.clamp(size.x * 0.24, 0.34, 0.48);
  const plateH = options?.heightM ?? plateW * 0.28;
  const plateY = options?.yOverride ?? box.min.y + Math.max(0.24, size.y * 0.24);

  const backingGeo = new THREE.BoxGeometry(plateW + 0.024, plateH + 0.02, 0.012);
  const decalGeo = new THREE.PlaneGeometry(plateW, plateH);
  const backingMat = new THREE.MeshStandardMaterial({
    name: "LicensePlateBacking",
    color: "#1a1e23",
    roughness: 0.55,
    metalness: 0.35,
  });
  const decalMat = new THREE.MeshStandardMaterial({
    name: "IslamabadLicensePlate",
    map: getIslamabadLicensePlateTexture(plateCode),
    roughness: 0.32,
    metalness: 0.14,
  });
  disposables.push(backingGeo, decalGeo, backingMat, decalMat);

  // Front bumper plate (faces -Z)
  const frontGroup = new THREE.Group();
  frontGroup.name = "FrontLicensePlate";
  frontGroup.position.set(center.x, plateY, box.min.z - 0.01);
  const frontBacking = new THREE.Mesh(backingGeo, backingMat);
  const frontDecal = new THREE.Mesh(decalGeo, decalMat);
  frontDecal.position.z = -0.0075;
  frontDecal.rotation.y = Math.PI;
  frontGroup.add(frontBacking, frontDecal);

  // Rear bumper plate (faces +Z)
  const rearGroup = new THREE.Group();
  rearGroup.name = "RearLicensePlate";
  rearGroup.position.set(center.x, plateY + 0.02, box.max.z + 0.01);
  const rearBacking = new THREE.Mesh(backingGeo, backingMat);
  const rearDecal = new THREE.Mesh(decalGeo, decalMat);
  rearDecal.position.z = 0.0075;
  rearGroup.add(rearBacking, rearDecal);

  parent.add(frontGroup, rearGroup);
}

/**
 * Adds crisp recessed dark-metallic lamp housing bezels framing the front headlamps
 * and rear brake/tail lamp clusters so every GLB vehicle displays distinct automotive optics.
 */
function addLampHousingFrames(
  parent: THREE.Group,
  box: THREE.Box3,
  disposables: Array<{ dispose(): void }>
): void {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const housingW = Math.max(0.24, size.x * 0.175);
  const housingH = Math.max(0.11, size.y * 0.105);
  const bezelGeo = new THREE.BoxGeometry(housingW + 0.036, housingH + 0.028, 0.024);
  const bezelMat = new THREE.MeshStandardMaterial({
    name: "LampHousingBezel",
    color: "#1b2026",
    roughness: 0.34,
    metalness: 0.62,
  });
  disposables.push(bezelGeo, bezelMat);

  const yFront = box.min.y + size.y * 0.42;
  const yRear = box.min.y + size.y * 0.44;
  const xOff = size.x * 0.32;

  for (const side of [-1, 1] as const) {
    const hlHousing = new THREE.Mesh(bezelGeo, bezelMat);
    hlHousing.name = side < 0 ? "HeadlightHousing_L" : "HeadlightHousing_R";
    hlHousing.position.set(center.x + side * xOff, yFront, box.min.z + 0.004);
    parent.add(hlHousing);

    const tlHousing = new THREE.Mesh(bezelGeo, bezelMat);
    tlHousing.name = side < 0 ? "BrakeLampHousing_L" : "BrakeLampHousing_R";
    tlHousing.position.set(center.x + side * xOff, yRear, box.max.z - 0.004);
    parent.add(tlHousing);
  }
}

function detectFrontFacingFlip(root: THREE.Object3D): boolean {
  root.updateMatrixWorld(true);
  const frontNode =
    root.getObjectByName("wheel-front-left") ?? root.getObjectByName("wheel-front-right");
  const backNode =
    root.getObjectByName("wheel-back-left") ?? root.getObjectByName("wheel-back-right");
  if (!frontNode || !backNode) {
    // Kenney Car Kit GLBs face +Z by convention; flip to -Z when wheel nodes are absent.
    return true;
  }
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const frontPos = new THREE.Vector3().setFromMatrixPosition(frontNode.matrixWorld).applyMatrix4(invRoot);
  const backPos = new THREE.Vector3().setFromMatrixPosition(backNode.matrixWorld).applyMatrix4(invRoot);
  return frontPos.z > backPos.z;
}

/**
 * Computes the vertical offset inside `rig.group` that lands vehicle tires flush on
 * campus roads/plazas (+0.09m above terrain) matching Rapier's 4-wheel spring equilibrium.
 */
function computeChassisGroundOffsetY(spec: AnyVehicleSpec): number {
  const eqComp = Math.min(0.95, 9.81 / (1.12 * spec.suspensionStiffness));
  const physicsRestY =
    spec.heightM * 0.25 +
    (1 - eqComp) * spec.suspensionRestM +
    spec.wheelRadiusM +
    0.14;
  const roadSurfaceThicknessM = 0.09;
  return -Math.max(spec.heightM * 0.52, physicsRestY - roadSurfaceThicknessM);
}

function prepareNormalizedGlbVehicle(
  glbWrapper: THREE.Group,
  bodyHex: string,
  accentHex: string,
  maxWidthM: number,
  headlightMat: THREE.MeshStandardMaterial,
  brakeLightMat: THREE.MeshStandardMaterial,
  disposables: Array<{ dispose(): void }>
): {
  holder: THREE.Group;
  needsYawFlip: boolean;
  measuredBox: THREE.Box3;
} {
  const holder = new THREE.Group();
  holder.name = "GlbVehicleHolder";

  const needsYawFlip = detectFrontFacingFlip(glbWrapper);
  if (needsYawFlip) {
    glbWrapper.rotation.y = Math.PI;
  }
  glbWrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(glbWrapper);
  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getSize(size);
    // Gentle X-only proportion fit keeps wider stylized GLBs inside campus lanes while keeping YZ wheels 100% round.
    if (maxWidthM > 0 && size.x > maxWidthM) {
      const xFit = Math.max(0.8, maxWidthM / size.x);
      glbWrapper.scale.x *= xFit;
      glbWrapper.updateMatrixWorld(true);
      box.setFromObject(glbWrapper);
    }

    const center = new THREE.Vector3();
    box.getCenter(center);
    glbWrapper.position.x -= center.x;
    glbWrapper.position.z -= center.z;
    glbWrapper.position.y -= box.min.y;
    glbWrapper.updateMatrixWorld(true);
  }

  const bodyMats = createAutomotiveBodyMaterials(bodyHex, accentHex, headlightMat, brakeLightMat);
  const wheelMats = createAutomotiveWheelMaterials();
  disposables.push(...bodyMats.ownedDisposables, ...wheelMats.ownedDisposables);

  let attachedHeadlights = false;
  let attachedBrakelights = false;

  const meshesToUpgrade: THREE.Mesh[] = [];
  glbWrapper.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshesToUpgrade.push(obj);
    }
  });

  for (const mesh of meshesToUpgrade) {
    const isWheelMesh = mesh.name.toLowerCase().includes("wheel");
    if (mesh.material) {
      disposeMaterialOrArray(mesh.material);
    }

    // Extract contoured glowing light overlays prior to re-indexing so lenses conform tightly.
    let extractedLights: {
      headlightGeo: THREE.BufferGeometry | null;
      brakeLightGeo: THREE.BufferGeometry | null;
    } = { headlightGeo: null, brakeLightGeo: null };
    if (!isWheelMesh) {
      extractedLights = extractKenneyLightGeometries(mesh);
    }

    upgradeKenneyMeshGeometryAndMaterials(
      mesh,
      isWheelMesh,
      isWheelMesh ? wheelMats.materials : bodyMats.materials,
      disposables
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    if (!isWheelMesh) {
      if (extractedLights.headlightGeo) {
        disposables.push(extractedLights.headlightGeo);
        const hlOverlay = new THREE.Mesh(extractedLights.headlightGeo, headlightMat);
        hlOverlay.name = "HeadlightLensOverlay";
        hlOverlay.castShadow = false;
        hlOverlay.receiveShadow = false;
        mesh.add(hlOverlay);
        attachedHeadlights = true;
      }
      if (extractedLights.brakeLightGeo) {
        disposables.push(extractedLights.brakeLightGeo);
        const tlOverlay = new THREE.Mesh(extractedLights.brakeLightGeo, brakeLightMat);
        tlOverlay.name = "BrakeLightLensOverlay";
        tlOverlay.castShadow = false;
        tlOverlay.receiveShadow = false;
        mesh.add(tlOverlay);
        attachedBrakelights = true;
      }
    }
  }

  holder.add(glbWrapper);
  holder.updateMatrixWorld(true);

  const measuredBox = new THREE.Box3().setFromObject(holder);
  if (!measuredBox.isEmpty()) {
    addLampHousingFrames(holder, measuredBox, disposables);
    if (!attachedHeadlights || !attachedBrakelights) {
      addFallbackLightOverlays(holder, measuredBox, headlightMat, brakeLightMat, disposables);
    }
    addIslamabadLicensePlates(holder, measuredBox, disposables, "ICT - H12");
  }

  return { holder, needsYawFlip, measuredBox };
}

/**
 * Synchronously upgrades a parsed Kenney Car Kit GLB group (`sedan`, `hatchback_sports`, `van`,
 * `taxi`, `suv_luxury`, `delivery`, `sedan_sports`) with realistic automotive clearcoat PBR paint,
 * dark reflective glass, matte rubber tires, brushed aluminum rims, smooth curved normals,
 * Islamabad `ICT - H12` license plates, and glowing headlamp / brake lamp optics.
 */
export function upgradeGlbVehicleVisual(
  glbWrapper: THREE.Group,
  options: {
    modelUrl?: string;
    bodyColorHex?: string;
    accentColorHex?: string;
    maxWidthM?: number;
  } = {}
): {
  holder: THREE.Group;
  headlightMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  dispose: () => void;
} {
  const defaults = resolveDefaultColors(options.modelUrl ?? "sedan", options.bodyColorHex);
  const { headlightMat, brakeLightMat } = createLightMaterials();
  const disposables: Array<{ dispose(): void }> = [headlightMat, brakeLightMat];
  const { holder } = prepareNormalizedGlbVehicle(
    glbWrapper,
    defaults.body,
    options.accentColorHex ?? defaults.accent,
    options.maxWidthM ?? 2.2,
    headlightMat,
    brakeLightMat,
    disposables
  );
  return {
    holder,
    headlightMat,
    brakeLightMat,
    dispose() {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}

function rigNamedGlbWheels(
  glbWrapper: THREE.Group,
  wheelsOut: THREE.Object3D[],
  frontPivotsOut: THREE.Object3D[]
): number {
  let detectedScaleY = 1;
  const worldScale = new THREE.Vector3();

  for (const { name, isFront } of WHEEL_NODE_SPECS) {
    const wheelNode = glbWrapper.getObjectByName(name);
    if (!wheelNode || !wheelNode.parent) continue;

    const parent = wheelNode.parent;
    const mountGroup = new THREE.Group();
    mountGroup.name = isFront ? `SteerPivot_${name}` : `WheelMount_${name}`;
    mountGroup.position.copy(wheelNode.position);
    mountGroup.quaternion.copy(wheelNode.quaternion);
    mountGroup.scale.copy(wheelNode.scale);
    parent.add(mountGroup);

    const spinGroup = new THREE.Group();
    spinGroup.name = `WheelSpin_${name}`;
    mountGroup.add(spinGroup);

    wheelNode.position.set(0, 0, 0);
    wheelNode.rotation.set(0, 0, 0);
    wheelNode.scale.set(1, 1, 1);
    spinGroup.add(wheelNode);

    mountGroup.updateMatrixWorld(true);
    mountGroup.getWorldScale(worldScale);
    if (worldScale.y > 0.05) {
      detectedScaleY = worldScale.y;
    }

    wheelsOut.push(spinGroup);
    if (isFront) {
      frontPivotsOut.push(mountGroup);
    }
  }

  return detectedScaleY;
}

/**
 * Builds a sleek, multi-part sculpted touring motorcycle (Margalla Touring Motorcycle)
 * with spoked alloy wheels, torus tires, angled chrome telescopic forks, LatheGeometry fuel tank,
 * curved front fender, windshield visor, stepped touring saddle, twin chrome exhausts,
 * swept handlebars with grips & mirrors, circular LED headlamp, and crimson rear brake lamp.
 */
function buildSculptedTouringMotorcycle(
  group: THREE.Group,
  spec: AnyVehicleSpec,
  headlightMat: THREE.MeshStandardMaterial,
  brakeLightMat: THREE.MeshStandardMaterial,
  wheelsOut: THREE.Object3D[],
  frontPivotsOut: THREE.Object3D[],
  disposables: Array<{ dispose(): void }>
): { leanGroup: THREE.Group; seatSocket: VehicleSeatRuntimeSocket } {
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: spec.bodyColorHex,
      roughness: 0.2,
      metalness: 0.44,
      clearcoat: 0.95,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.3,
      side: THREE.DoubleSide,
    })
  );
  const frameMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: spec.accentColorHex,
      roughness: 0.46,
      metalness: 0.58,
    })
  );
  const engineMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#2a2f35",
      roughness: 0.42,
      metalness: 0.72,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#e6ebf0",
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.35,
    })
  );
  const alloyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#c8cfd8",
      roughness: 0.24,
      metalness: 0.86,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#191c20",
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const leatherMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#231f1d",
      roughness: 0.78,
      metalness: 0.06,
    })
  );
  const visorMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: "#1a2d3d",
      roughness: 0.08,
      metalness: 0.1,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.56,
      side: THREE.DoubleSide,
    })
  );
  const amberSignalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#e69222",
      emissive: new THREE.Color("#ff9d1a"),
      emissiveIntensity: 0.35,
      roughness: 0.22,
    })
  );
  const plateMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      map: getIslamabadLicensePlateTexture("ICT - H12"),
      roughness: 0.36,
      metalness: 0.14,
    })
  );

  const wheelR = spec.wheelRadiusM;
  const halfWB = spec.wheelbaseM * 0.5;
  const ss = spec.seatSocket;

  const motoRoot = new THREE.Group();
  motoRoot.name = "TouringMotorcycleRoot";
  motoRoot.position.y = computeChassisGroundOffsetY(spec);

  const leanGroup = new THREE.Group();
  leanGroup.name = "MotorcycleLeanGroup";
  motoRoot.add(leanGroup);

  // Reusable spoked alloy wheel builder (outer torus radius === wheelR, centered at local 0,0,0)
  const buildSpokedWheel = (tubeRadius: number, widthScaleX: number, hasDualDiscs: boolean): THREE.Group => {
    const spin = new THREE.Group();
    const majorR = Math.max(0.12, wheelR - tubeRadius);

    const tireGeo = trackGeo(new THREE.TorusGeometry(majorR, tubeRadius, 14, 28));
    tireGeo.rotateY(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.scale.x = widthScaleX;
    tire.castShadow = true;
    tire.receiveShadow = true;
    spin.add(tire);

    const rimR = majorR - tubeRadius * 0.55;
    const rimGeo = trackGeo(new THREE.TorusGeometry(rimR, 0.02, 10, 24));
    rimGeo.rotateY(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, alloyMat);
    rim.castShadow = true;
    spin.add(rim);

    const hubW = tubeRadius * 2 * widthScaleX * 0.92;
    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.052, hubW, 14));
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, alloyMat);
    spin.add(hub);

    // 5 twin-spoke alloy Y-spokes (10 radial struts)
    const spokeLen = Math.max(0.06, rimR - 0.045);
    const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.009, 0.012, spokeLen, 6));
    const spokeCount = 5;
    for (let i = 0; i < spokeCount; i++) {
      const baseAng = (i / spokeCount) * Math.PI * 2;
      for (const offsetAng of [-0.14, 0.14]) {
        const ang = baseAng + offsetAng;
        const spoke = new THREE.Mesh(spokeGeo, alloyMat);
        const midR = 0.045 + spokeLen * 0.5;
        spoke.position.set(0, Math.cos(ang) * midR, Math.sin(ang) * midR);
        spoke.rotation.x = ang;
        spin.add(spoke);
      }
    }

    // Ventilated chrome brake disc(s)
    const discGeo = trackGeo(new THREE.CylinderGeometry(rimR * 0.72, rimR * 0.72, 0.012, 20));
    discGeo.rotateZ(Math.PI / 2);
    const discOffset = hubW * 0.42;
    const rightDisc = new THREE.Mesh(discGeo, chromeMat);
    rightDisc.position.x = discOffset;
    spin.add(rightDisc);
    if (hasDualDiscs) {
      const leftDisc = new THREE.Mesh(discGeo, chromeMat);
      leftDisc.position.x = -discOffset;
      spin.add(leftDisc);
    }

    return spin;
  };

  // ---------------------------------------------------------------------------
  // 1. Steerable Front Assembly (forks, fender, front wheel, headlamp, visor, handlebars)
  // ---------------------------------------------------------------------------
  const frontSteerPivot = new THREE.Group();
  frontSteerPivot.name = "MotorcycleFrontSteerPivot";
  frontSteerPivot.position.set(
    ss.steerPivotLocal[0],
    ss.steerPivotLocal[1],
    ss.steerPivotLocal[2]
  );
  leanGroup.add(frontSteerPivot);

  const frontWheelMount = new THREE.Group();
  frontWheelMount.position.set(0, wheelR, 0);
  const frontWheelSpin = buildSpokedWheel(0.068, 1.0, true);
  frontWheelSpin.name = "MotorcycleFrontWheel";
  frontWheelMount.add(frontWheelSpin);
  frontSteerPivot.add(frontWheelMount);

  // Angled telescopic front forks (axle y=wheelR, z=0 -> triple clamp y=0.88, z=0.23, ~22° rake)
  const forkTopY = 0.88;
  const forkTopZ = 0.23;
  const forkDy = forkTopY - wheelR;
  const forkLen = Math.hypot(forkDy, forkTopZ);
  const forkRakeRad = Math.atan2(forkTopZ, forkDy);
  const forkHalfSpacing = 0.105;

  const lowerStanchionGeo = trackGeo(new THREE.CylinderGeometry(0.02, 0.02, forkLen * 0.56, 12));
  const upperSliderGeo = trackGeo(new THREE.CylinderGeometry(0.028, 0.025, forkLen * 0.54, 12));
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.085, 0.06));
  const axleCapGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, forkHalfSpacing * 2.28, 10));
  axleCapGeo.rotateZ(Math.PI / 2);

  const frontAxle = new THREE.Mesh(axleCapGeo, chromeMat);
  frontAxle.position.set(0, wheelR, 0);
  frontSteerPivot.add(frontAxle);

  for (const side of [-1, 1] as const) {
    const x = side * forkHalfSpacing;

    const stanchion = new THREE.Mesh(lowerStanchionGeo, chromeMat);
    stanchion.position.set(x, wheelR + forkDy * 0.28, forkTopZ * 0.28);
    stanchion.rotation.x = forkRakeRad;
    stanchion.castShadow = true;
    frontSteerPivot.add(stanchion);

    const slider = new THREE.Mesh(upperSliderGeo, frameMat);
    slider.position.set(x, wheelR + forkDy * 0.74, forkTopZ * 0.74);
    slider.rotation.x = forkRakeRad;
    slider.castShadow = true;
    frontSteerPivot.add(slider);

    const caliper = new THREE.Mesh(caliperGeo, engineMat);
    caliper.position.set(side * 0.072, wheelR - 0.03, 0.11);
    frontSteerPivot.add(caliper);
  }

  // Upper & lower billet alloy triple clamps
  const clampGeo = trackGeo(new THREE.BoxGeometry(forkHalfSpacing * 2.35, 0.036, 0.09));
  for (const frac of [0.64, 0.97]) {
    const clamp = new THREE.Mesh(clampGeo, alloyMat);
    clamp.position.set(0, wheelR + forkDy * frac, forkTopZ * frac);
    clamp.rotation.x = forkRakeRad;
    frontSteerPivot.add(clamp);
  }

  // Curved front fender hugging the top arc of the front tire (+Y after rotateZ(PI/2) is theta = PI/2)
  const fenderR = wheelR + 0.028;
  const fenderGeo = trackGeo(
    new THREE.CylinderGeometry(fenderR, fenderR, 0.145, 16, 1, true, Math.PI * 0.22, Math.PI * 0.64)
  );
  fenderGeo.rotateZ(Math.PI / 2);
  const frontFender = new THREE.Mesh(fenderGeo, paintMat);
  frontFender.position.set(0, wheelR, 0);
  frontFender.castShadow = true;
  frontSteerPivot.add(frontFender);

  // Sculpted circular LED headlamp + chrome bezel + housing cowl + front turn signals
  const lampY = 0.79;
  const lampZ = 0.03;
  const housingGeo = trackGeo(new THREE.CylinderGeometry(0.096, 0.068, 0.13, 18));
  housingGeo.rotateX(Math.PI / 2);
  const lampHousing = new THREE.Mesh(housingGeo, frameMat);
  lampHousing.position.set(0, lampY, lampZ + 0.04);
  lampHousing.castShadow = true;
  frontSteerPivot.add(lampHousing);

  const bezelGeo = trackGeo(new THREE.TorusGeometry(0.095, 0.013, 10, 22));
  const lampBezel = new THREE.Mesh(bezelGeo, chromeMat);
  lampBezel.position.set(0, lampY, lampZ - 0.024);
  frontSteerPivot.add(lampBezel);

  const lensGeo = trackGeo(new THREE.SphereGeometry(0.091, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.5));
  lensGeo.rotateX(-Math.PI / 2);
  const headLens = new THREE.Mesh(lensGeo, headlightMat);
  headLens.position.set(0, lampY, lampZ - 0.015);
  headLens.scale.z = 0.38;
  frontSteerPivot.add(headLens);

  // Front fairing brow around headlamp + curved smoked windshield visor
  const cowlGeo = trackGeo(
    new THREE.CylinderGeometry(0.16, 0.13, 0.18, 14, 1, true, Math.PI * 0.65, Math.PI * 0.7)
  );
  const headlampCowl = new THREE.Mesh(cowlGeo, paintMat);
  headlampCowl.position.set(0, lampY + 0.03, lampZ + 0.13);
  headlampCowl.rotation.x = 0.25;
  headlampCowl.castShadow = true;
  frontSteerPivot.add(headlampCowl);

  const visorGeo = trackGeo(
    new THREE.CylinderGeometry(0.22, 0.24, 0.34, 16, 1, true, Math.PI * 0.72, Math.PI * 0.56)
  );
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 0.89, 0.28);
  visor.rotation.x = 0.56;
  frontSteerPivot.add(visor);

  // Twin instrument cluster dials behind windshield
  const gaugeGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 0.032, 14));
  for (const gx of [-0.048, 0.048]) {
    const gauge = new THREE.Mesh(gaugeGeo, chromeMat);
    gauge.position.set(gx, 0.91, 0.17);
    gauge.rotation.x = -0.65;
    frontSteerPivot.add(gauge);
  }

  // Front amber turn signal pods
  const signalPodGeo = trackGeo(new THREE.SphereGeometry(0.024, 10, 8));
  for (const side of [-1, 1] as const) {
    const pod = new THREE.Mesh(signalPodGeo, amberSignalMat);
    pod.position.set(side * 0.16, lampY - 0.02, lampZ + 0.04);
    frontSteerPivot.add(pod);
  }

  // Swept twin chrome handlebars + risers + rubber grips + levers + mirrors
  const riserGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.065, 8));
  for (const side of [-1, 1] as const) {
    const riser = new THREE.Mesh(riserGeo, chromeMat);
    riser.position.set(side * 0.055, 0.9, 0.225);
    frontSteerPivot.add(riser);
  }

  const gripX = Math.max(0.22, Math.abs(ss.rightGripLocal[0]));
  const gripY = ss.rightGripLocal[1];
  const gripZ = ss.rightGripLocal[2];

  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-(gripX + 0.045), gripY - 0.005, gripZ + 0.015),
    new THREE.Vector3(-(gripX - 0.095), gripY + 0.01, gripZ - 0.035),
    new THREE.Vector3(-0.07, gripY - 0.015, 0.225),
    new THREE.Vector3(0.07, gripY - 0.015, 0.225),
    new THREE.Vector3(gripX - 0.095, gripY + 0.01, gripZ - 0.035),
    new THREE.Vector3(gripX + 0.045, gripY - 0.005, gripZ + 0.015),
  ]);
  const barGeo = trackGeo(new THREE.TubeGeometry(barCurve, 22, 0.014, 8, false));
  const handlebars = new THREE.Mesh(barGeo, chromeMat);
  handlebars.castShadow = true;
  frontSteerPivot.add(handlebars);

  const gripGeo = trackGeo(new THREE.CylinderGeometry(0.021, 0.021, 0.135, 10));
  gripGeo.rotateZ(Math.PI / 2);
  const leverGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.012, 0.018));
  const mirrorStalkGeo = trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 6));
  const mirrorHeadGeo = trackGeo(new THREE.SphereGeometry(0.048, 12, 10));
  for (const side of [-1, 1] as const) {
    const grip = new THREE.Mesh(gripGeo, leatherMat);
    grip.position.set(side * gripX, gripY, gripZ);
    grip.rotation.y = -side * 0.32;
    frontSteerPivot.add(grip);

    const lever = new THREE.Mesh(leverGeo, alloyMat);
    lever.position.set(side * (gripX - 0.045), gripY - 0.01, gripZ - 0.05);
    lever.rotation.y = -side * 0.32;
    frontSteerPivot.add(lever);

    const stalk = new THREE.Mesh(mirrorStalkGeo, chromeMat);
    stalk.position.set(side * (gripX - 0.055), gripY + 0.07, gripZ - 0.03);
    stalk.rotation.z = -side * 0.38;
    frontSteerPivot.add(stalk);

    const mirror = new THREE.Mesh(mirrorHeadGeo, chromeMat);
    mirror.position.set(side * gripX, gripY + 0.135, gripZ - 0.035);
    mirror.scale.set(1.25, 0.72, 0.35);
    frontSteerPivot.add(mirror);
  }

  // ---------------------------------------------------------------------------
  // 2. Trellis Frame, Twin-Cylinder Engine, LatheGeometry Fuel Tank & Side Shrouds
  // ---------------------------------------------------------------------------
  const addFrameTube = (
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    radius: number,
    mat: THREE.Material
  ) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    if (len < 1e-4) return;
    const g = trackGeo(new THREE.CylinderGeometry(radius, radius, len, 8));
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    leanGroup.add(mesh);
  };

  // Steering head column & twin perimeter spar rails + seat subframe
  addFrameTube(new THREE.Vector3(0, 0.67, -0.56), new THREE.Vector3(0, 0.88, -0.49), 0.036, frameMat);
  for (const side of [-1, 1] as const) {
    const xTop = side * 0.095;
    const xLow = side * 0.115;
    // Upper trellis spars
    addFrameTube(
      new THREE.Vector3(side * 0.04, 0.84, -0.49),
      new THREE.Vector3(xTop, 0.62, 0.14),
      0.022,
      frameMat
    );
    // Down tubes cradling the engine
    addFrameTube(
      new THREE.Vector3(side * 0.035, 0.69, -0.54),
      new THREE.Vector3(xLow, 0.26, -0.22),
      0.02,
      frameMat
    );
    addFrameTube(
      new THREE.Vector3(xLow, 0.26, -0.22),
      new THREE.Vector3(xLow, 0.28, 0.22),
      0.02,
      frameMat
    );
    addFrameTube(
      new THREE.Vector3(xLow, 0.28, 0.22),
      new THREE.Vector3(xTop, 0.62, 0.14),
      0.02,
      frameMat
    );
    // Rear seat subframe rails
    addFrameTube(
      new THREE.Vector3(xTop, 0.62, 0.14),
      new THREE.Vector3(side * 0.09, 0.72, 0.76),
      0.017,
      frameMat
    );
    addFrameTube(
      new THREE.Vector3(xLow, 0.34, 0.24),
      new THREE.Vector3(side * 0.09, 0.69, 0.66),
      0.015,
      frameMat
    );
  }

  // Twin-cylinder engine block + finned cylinders + crankcase + lower chin belly pan
  const crankcaseGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.24, 0.36));
  const crankcase = new THREE.Mesh(crankcaseGeo, engineMat);
  crankcase.position.set(0, 0.37, -0.02);
  crankcase.castShadow = true;
  leanGroup.add(crankcase);

  const sideCoverGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.105, 0.34, 16));
  sideCoverGeo.rotateZ(Math.PI / 2);
  const sideCover = new THREE.Mesh(sideCoverGeo, alloyMat);
  sideCover.position.set(0, 0.34, 0.03);
  leanGroup.add(sideCover);

  // V-twin finned cylinder barrels
  const cylGeo = trackGeo(new THREE.CylinderGeometry(0.078, 0.072, 0.22, 12));
  const finGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.012, 12));
  for (const [cz, tilt] of [
    [-0.1, -0.34],
    [0.08, 0.34],
  ] as const) {
    const cylGroup = new THREE.Group();
    cylGroup.position.set(0, 0.51, cz);
    cylGroup.rotation.x = tilt;
    const barrel = new THREE.Mesh(cylGeo, engineMat);
    barrel.castShadow = true;
    cylGroup.add(barrel);
    for (let f = -2; f <= 2; f++) {
      const fin = new THREE.Mesh(finGeo, alloyMat);
      fin.position.y = f * 0.036;
      cylGroup.add(fin);
    }
    leanGroup.add(cylGroup);
  }

  // Aerodynamic lower chin belly spoiler under crankcase
  const bellyGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.09, 0.42));
  const belly = new THREE.Mesh(bellyGeo, paintMat);
  belly.position.set(0, 0.21, -0.08);
  belly.rotation.x = -0.14;
  belly.castShadow = true;
  leanGroup.add(belly);

  // Sculpted Teardrop Fuel Tank (LatheGeometry revolved profile)
  const tankProfile = [
    new THREE.Vector2(0.001, -0.28),
    new THREE.Vector2(0.075, -0.25),
    new THREE.Vector2(0.145, -0.16),
    new THREE.Vector2(0.178, -0.05),
    new THREE.Vector2(0.172, 0.08),
    new THREE.Vector2(0.138, 0.19),
    new THREE.Vector2(0.088, 0.26),
    new THREE.Vector2(0.001, 0.29),
  ];
  const tankGeo = trackGeo(new THREE.LatheGeometry(tankProfile, 22));
  tankGeo.rotateX(Math.PI / 2);
  const fuelTank = new THREE.Mesh(tankGeo, paintMat);
  fuelTank.position.set(0, 0.77, -0.19);
  fuelTank.scale.set(1.16, 0.84, 1.0);
  fuelTank.rotation.x = 0.1;
  fuelTank.castShadow = true;
  fuelTank.receiveShadow = true;
  leanGroup.add(fuelTank);

  // Recessed chrome filler cap on top of fuel tank
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.042, 0.044, 0.016, 16));
  const fillerCap = new THREE.Mesh(capGeo, chromeMat);
  fillerCap.position.set(0, 0.905, -0.22);
  fillerCap.rotation.x = 0.1;
  leanGroup.add(fillerCap);

  // Sculpted side radiator shrouds / half-fairings framing tank & front cylinders
  const shroudGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.24, 0.32));
  for (const side of [-1, 1] as const) {
    const shroud = new THREE.Mesh(shroudGeo, paintMat);
    shroud.position.set(side * 0.165, 0.64, -0.31);
    shroud.rotation.y = side * 0.24;
    shroud.rotation.x = 0.22;
    shroud.castShadow = true;
    leanGroup.add(shroud);
  }

  // ---------------------------------------------------------------------------
  // 3. Stepped Touring Saddle, Tail Cowl, Rear Swingarm, Shocks & Brake Lamp
  // ---------------------------------------------------------------------------
  // Contoured rider saddle scoop + raised passenger pillion
  const riderSeatGeo = trackGeo(new THREE.CapsuleGeometry(0.115, 0.26, 8, 14));
  riderSeatGeo.rotateX(Math.PI / 2);
  const riderSeat = new THREE.Mesh(riderSeatGeo, leatherMat);
  riderSeat.position.set(ss.pelvisLocal[0], ss.pelvisLocal[1] - 0.085, ss.pelvisLocal[2]);
  riderSeat.scale.set(1.22, 0.62, 1.0);
  riderSeat.rotation.x = -0.05;
  riderSeat.castShadow = true;
  leanGroup.add(riderSeat);

  const pillionSeatGeo = trackGeo(new THREE.CapsuleGeometry(0.105, 0.24, 8, 14));
  pillionSeatGeo.rotateX(Math.PI / 2);
  const pillionSeat = new THREE.Mesh(pillionSeatGeo, leatherMat);
  const pillionAnchorLocal = ss.passengerSeatLocal ?? [0, 0.84, 0.56];
  pillionSeat.position.set(
    pillionAnchorLocal[0],
    pillionAnchorLocal[1] - 0.075,
    pillionAnchorLocal[2]
  );
  pillionSeat.scale.set(1.16, 0.64, 1.0);
  pillionSeat.rotation.x = -0.08;
  pillionSeat.castShadow = true;
  leanGroup.add(pillionSeat);

  // Painted tapered tail cowl sweeping upward under the passenger saddle
  const tailCowlGeo = trackGeo(new THREE.CylinderGeometry(0.105, 0.145, 0.52, 12));
  tailCowlGeo.rotateX(Math.PI / 2);
  const tailCowl = new THREE.Mesh(tailCowlGeo, paintMat);
  tailCowl.position.set(0, 0.695, 0.57);
  tailCowl.scale.set(1.15, 0.64, 1.0);
  tailCowl.rotation.x = -0.12;
  tailCowl.castShadow = true;
  leanGroup.add(tailCowl);

  // Chrome rear passenger grab rail loop
  const grabRailGeo = trackGeo(new THREE.TorusGeometry(0.115, 0.012, 8, 18, Math.PI));
  grabRailGeo.rotateX(Math.PI / 2);
  const grabRail = new THREE.Mesh(grabRailGeo, chromeMat);
  grabRail.position.set(0, 0.79, 0.71);
  leanGroup.add(grabRail);

  // Rear mudguard, license plate, glowing LED brake lamp, rear turn signals
  const rearFenderGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.025, 0.28));
  const rearFender = new THREE.Mesh(rearFenderGeo, frameMat);
  rearFender.position.set(0, 0.64, 0.87);
  rearFender.rotation.x = 0.58;
  leanGroup.add(rearFender);

  const plateGeo = trackGeo(new THREE.BoxGeometry(0.145, 0.095, 0.012));
  const plate = new THREE.Mesh(plateGeo, plateMat);
  plate.position.set(0, 0.57, 0.94);
  plate.rotation.x = -0.35;
  leanGroup.add(plate);

  const tailLampGeo = trackGeo(new THREE.BoxGeometry(0.165, 0.052, 0.048));
  const tailLamp = new THREE.Mesh(tailLampGeo, brakeLightMat);
  tailLamp.position.set(0, 0.725, 0.845);
  leanGroup.add(tailLamp);

  for (const side of [-1, 1] as const) {
    const rearSig = new THREE.Mesh(signalPodGeo, amberSignalMat);
    rearSig.position.set(side * 0.125, 0.71, 0.85);
    leanGroup.add(rearSig);
  }

  // Rear swingarm + dual chrome coilover shock absorbers + rear spoked alloy wheel
  const rearWheelMount = new THREE.Group();
  rearWheelMount.position.set(0, wheelR, halfWB);
  const rearWheelSpin = buildSpokedWheel(0.082, 1.18, false);
  rearWheelSpin.name = "MotorcycleRearWheel";
  rearWheelMount.add(rearWheelSpin);
  leanGroup.add(rearWheelMount);

  for (const side of [-1, 1] as const) {
    // Swingarm side beam
    addFrameTube(
      new THREE.Vector3(side * 0.12, 0.33, 0.2),
      new THREE.Vector3(side * 0.135, wheelR, halfWB),
      0.022,
      frameMat
    );
    // Angled rear chrome coilover shock absorber
    addFrameTube(
      new THREE.Vector3(side * 0.135, 0.34, halfWB - 0.08),
      new THREE.Vector3(side * 0.105, 0.66, 0.44),
      0.022,
      chromeMat
    );
  }

  // ---------------------------------------------------------------------------
  // 4. Twin Swept Chrome Exhaust Headers & Upswept Megaphone Mufflers
  // ---------------------------------------------------------------------------
  const mufflerGeo = trackGeo(new THREE.CylinderGeometry(0.056, 0.04, 0.54, 14));
  mufflerGeo.rotateX(Math.PI / 2);
  const tipGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.03, 12));
  tipGeo.rotateX(Math.PI / 2);

  for (const side of [-1, 1] as const) {
    const headerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.075, 0.49, -0.17),
      new THREE.Vector3(side * 0.155, 0.36, -0.22),
      new THREE.Vector3(side * 0.18, 0.24, -0.02),
      new THREE.Vector3(side * 0.195, 0.26, 0.28),
    ]);
    const headerGeo = trackGeo(new THREE.TubeGeometry(headerCurve, 18, 0.021, 8, false));
    const header = new THREE.Mesh(headerGeo, chromeMat);
    header.castShadow = true;
    leanGroup.add(header);

    const muffler = new THREE.Mesh(mufflerGeo, chromeMat);
    muffler.position.set(side * 0.21, 0.34, 0.53);
    muffler.rotation.x = -0.22;
    muffler.castShadow = true;
    leanGroup.add(muffler);

    const exhaustTip = new THREE.Mesh(tipGeo, engineMat);
    exhaustTip.position.set(side * 0.21, 0.4, 0.795);
    exhaustTip.rotation.x = -0.22;
    leanGroup.add(exhaustTip);

    // Rider footpegs
    const pegGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 8));
    pegGeo.rotateZ(Math.PI / 2);
    const peg = new THREE.Mesh(pegGeo, alloyMat);
    const pegX = Math.max(0.14, Math.abs(ss.rightFootpegLocal[0]));
    peg.position.set(side * pegX, ss.rightFootpegLocal[1] - 0.015, ss.rightFootpegLocal[2]);
    leanGroup.add(peg);
  }

  // Folded side kickstand on left side
  addFrameTube(
    new THREE.Vector3(-0.14, 0.25, 0.08),
    new THREE.Vector3(-0.19, 0.15, 0.32),
    0.01,
    frameMat
  );

  // ---------------------------------------------------------------------------
  // 5. Calibrated 3D Rider Seat, Handlebar Grip & Footpeg Sockets
  // ---------------------------------------------------------------------------
  const seatAnchor = new THREE.Object3D();
  seatAnchor.name = "SeatSocket_driver";
  seatAnchor.position.set(ss.pelvisLocal[0], ss.pelvisLocal[1], ss.pelvisLocal[2]);
  seatAnchor.rotation.y = ss.riderForwardYawOffsetRad;
  leanGroup.add(seatAnchor);

  const leftGripTarget = new THREE.Object3D();
  leftGripTarget.name = "GripTarget_left";
  leftGripTarget.position.set(ss.leftGripLocal[0], ss.leftGripLocal[1], ss.leftGripLocal[2]);
  frontSteerPivot.add(leftGripTarget);

  const rightGripTarget = new THREE.Object3D();
  rightGripTarget.name = "GripTarget_right";
  rightGripTarget.position.set(ss.rightGripLocal[0], ss.rightGripLocal[1], ss.rightGripLocal[2]);
  frontSteerPivot.add(rightGripTarget);

  const leftFootpegTarget = new THREE.Object3D();
  leftFootpegTarget.name = "FootpegTarget_left";
  leftFootpegTarget.position.set(
    ss.leftFootpegLocal[0],
    ss.leftFootpegLocal[1],
    ss.leftFootpegLocal[2]
  );
  leanGroup.add(leftFootpegTarget);

  const rightFootpegTarget = new THREE.Object3D();
  rightFootpegTarget.name = "FootpegTarget_right";
  rightFootpegTarget.position.set(
    ss.rightFootpegLocal[0],
    ss.rightFootpegLocal[1],
    ss.rightFootpegLocal[2]
  );
  leanGroup.add(rightFootpegTarget);

  let passengerAnchor: THREE.Object3D | null = null;
  if (ss.passengerSeatLocal) {
    passengerAnchor = new THREE.Object3D();
    passengerAnchor.name = "SeatSocket_passenger";
    passengerAnchor.position.set(
      ss.passengerSeatLocal[0],
      ss.passengerSeatLocal[1],
      ss.passengerSeatLocal[2]
    );
    passengerAnchor.rotation.y = ss.riderForwardYawOffsetRad;
    leanGroup.add(passengerAnchor);
  }

  const seatSocket: VehicleSeatRuntimeSocket = {
    seatId: ss.seatId,
    spec: ss,
    seatAnchor,
    leftGripTarget,
    rightGripTarget,
    leftFootpegTarget,
    rightFootpegTarget,
    passengerAnchor,
    ready: true,
  };

  group.add(motoRoot);
  wheelsOut.push(frontWheelSpin, rearWheelSpin);
  frontPivotsOut.push(frontSteerPivot);

  return { leanGroup, seatSocket };
}

function buildCabinSeatSocket(
  group: THREE.Group,
  spec: AnyVehicleSpec
): VehicleSeatRuntimeSocket {
  const ss = spec.seatSocket;
  const cabinSocketGroup = new THREE.Group();
  cabinSocketGroup.name = "VehicleCabinSocketGroup";
  cabinSocketGroup.position.y = computeChassisGroundOffsetY(spec);
  group.add(cabinSocketGroup);

  const seatAnchor = new THREE.Object3D();
  seatAnchor.name = "SeatSocket_driver";
  seatAnchor.position.set(ss.pelvisLocal[0], ss.pelvisLocal[1], ss.pelvisLocal[2]);
  seatAnchor.rotation.y = ss.riderForwardYawOffsetRad;
  cabinSocketGroup.add(seatAnchor);

  const leftGripTarget = new THREE.Object3D();
  leftGripTarget.name = "GripTarget_left";
  leftGripTarget.position.set(ss.leftGripLocal[0], ss.leftGripLocal[1], ss.leftGripLocal[2]);
  cabinSocketGroup.add(leftGripTarget);

  const rightGripTarget = new THREE.Object3D();
  rightGripTarget.name = "GripTarget_right";
  rightGripTarget.position.set(ss.rightGripLocal[0], ss.rightGripLocal[1], ss.rightGripLocal[2]);
  cabinSocketGroup.add(rightGripTarget);

  const leftFootpegTarget = new THREE.Object3D();
  leftFootpegTarget.name = "FootpegTarget_left";
  leftFootpegTarget.position.set(
    ss.leftFootpegLocal[0],
    ss.leftFootpegLocal[1],
    ss.leftFootpegLocal[2]
  );
  cabinSocketGroup.add(leftFootpegTarget);

  const rightFootpegTarget = new THREE.Object3D();
  rightFootpegTarget.name = "FootpegTarget_right";
  rightFootpegTarget.position.set(
    ss.rightFootpegLocal[0],
    ss.rightFootpegLocal[1],
    ss.rightFootpegLocal[2]
  );
  cabinSocketGroup.add(rightFootpegTarget);

  let passengerAnchor: THREE.Object3D | null = null;
  if (ss.passengerSeatLocal) {
    passengerAnchor = new THREE.Object3D();
    passengerAnchor.name = "SeatSocket_passenger";
    passengerAnchor.position.set(
      ss.passengerSeatLocal[0],
      ss.passengerSeatLocal[1],
      ss.passengerSeatLocal[2]
    );
    passengerAnchor.rotation.y = ss.riderForwardYawOffsetRad;
    cabinSocketGroup.add(passengerAnchor);
  }

  return {
    seatId: ss.seatId,
    spec: ss,
    seatAnchor,
    leftGripTarget,
    rightGripTarget,
    leftFootpegTarget,
    rightFootpegTarget,
    passengerAnchor,
    ready: true,
  };
}

/**
 * Builds a sculpted, ground-anchored Sector H-12 Campus Bicycle (`y = 0` tire contact, facing `-Z`)
 * with an authentic diamond steel frame (top tube, down tube, seat tube, chainstays, seatstays),
 * front fork & angled stem, swept handlebars with rubber grips & brass bell, contoured saddle,
 * chainring + crank arms + pedals, front & rear thin-tire spoked wheels, front wire campus basket,
 * rear carrier rack, kickstand, and exact `SeatSocket` anchor nodes matching `CAMPUS_BICYCLE_SPEC`.
 */
export function buildCampusBicycleMesh(
  spec: AnyVehicleSpec = CAMPUS_BICYCLE_SPEC,
  sharedLights?: {
    headlightMat: THREE.MeshStandardMaterial;
    brakeLightMat: THREE.MeshStandardMaterial;
  }
): CampusBicycleVisual {
  const disposables: Array<{ dispose(): void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  let headlightMat: THREE.MeshStandardMaterial;
  let brakeLightMat: THREE.MeshStandardMaterial;
  if (sharedLights) {
    headlightMat = sharedLights.headlightMat;
    brakeLightMat = sharedLights.brakeLightMat;
  } else {
    const created = createLightMaterials();
    headlightMat = trackMat(created.headlightMat);
    brakeLightMat = trackMat(created.brakeLightMat);
  }

  const framePaintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      name: "BicycleSteelFramePaint",
      color: new THREE.Color(spec.bodyColorHex),
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      metalness: 0.42,
      roughness: 0.24,
      envMapIntensity: 1.35,
    })
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleDarkMetal",
      color: new THREE.Color(spec.accentColorHex),
      roughness: 0.44,
      metalness: 0.65,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleChrome",
      color: "#e6ecf2",
      roughness: 0.16,
      metalness: 0.92,
      envMapIntensity: 1.4,
    })
  );
  const alloyMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleBrushedAlloy",
      color: "#d4dce4",
      roughness: 0.25,
      metalness: 0.85,
      envMapIntensity: 1.3,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleVulcanizedTire",
      color: "#1a1d21",
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const saddleGripMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleLeatherGrip",
      color: "#4a3324",
      roughness: 0.76,
      metalness: 0.05,
    })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleBrassBell",
      color: "#d8aa3c",
      roughness: 0.22,
      metalness: 0.9,
      envMapIntensity: 1.4,
    })
  );
  const basketWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicycleBasketWoodBase",
      color: "#9d764d",
      roughness: 0.74,
      metalness: 0.04,
    })
  );
  const amberReflectorMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "BicyclePedalReflector",
      color: "#e69222",
      emissive: new THREE.Color("#ff9d1a"),
      emissiveIntensity: 0.3,
      roughness: 0.24,
    })
  );

  const ss = spec.seatSocket;
  const wheelR = spec.wheelRadiusM;
  const halfWB = spec.wheelbaseM * 0.5;

  const group = new THREE.Group();
  group.name = "CampusBicycleRoot";

  const leanGroup = new THREE.Group();
  leanGroup.name = "BicycleLeanGroup";
  group.add(leanGroup);

  const addTube = (
    parent: THREE.Object3D,
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    radius: number,
    mat: THREE.Material,
    name?: string
  ): THREE.Mesh => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = Math.max(1e-4, dir.length());
    const geo = trackGeo(new THREE.CylinderGeometry(radius, radius, len, 10));
    const mesh = new THREE.Mesh(geo, mat);
    if (name) mesh.name = name;
    mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // Thin-tire spoked 700c wheel builder (outer tire radius === wheelR, rotating cleanly around +X)
  const buildBicycleSpokedWheel = (wheelName: string): THREE.Group => {
    const spin = new THREE.Group();
    spin.name = wheelName;

    const tireTubeR = 0.024;
    const majorR = Math.max(0.14, wheelR - tireTubeR);

    const tireGeo = trackGeo(new THREE.TorusGeometry(majorR, tireTubeR, 12, 32));
    tireGeo.rotateY(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    spin.add(tire);

    const rimR = majorR - tireTubeR * 0.72;
    const rimGeo = trackGeo(new THREE.TorusGeometry(rimR, 0.011, 10, 32));
    rimGeo.rotateY(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, alloyMat);
    rim.castShadow = true;
    spin.add(rim);

    const hubGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 12));
    hubGeo.rotateZ(Math.PI / 2);
    const hub = new THREE.Mesh(hubGeo, chromeMat);
    spin.add(hub);

    // 12 radial stainless steel spokes
    const spokeLen = Math.max(0.08, rimR - 0.02);
    const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.0024, 0.0024, spokeLen, 5));
    const spokeCount = 12;
    for (let i = 0; i < spokeCount; i++) {
      const ang = (i / spokeCount) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, chromeMat);
      const midR = 0.02 + spokeLen * 0.5;
      const sideX = i % 2 === 0 ? 0.012 : -0.012;
      spoke.position.set(sideX, Math.cos(ang) * midR, Math.sin(ang) * midR);
      spoke.rotation.x = ang;
      spin.add(spoke);
    }

    return spin;
  };

  // ---------------------------------------------------------------------------
  // 1. Steerable Front Assembly (fork, angled stem, swept handlebars, grips, bell, wire basket)
  // ---------------------------------------------------------------------------
  const frontSteerPivot = new THREE.Group();
  frontSteerPivot.name = "BicycleFrontSteerPivot";
  frontSteerPivot.position.set(
    ss.steerPivotLocal[0],
    ss.steerPivotLocal[1],
    ss.steerPivotLocal[2]
  );
  leanGroup.add(frontSteerPivot);

  const frontWheelMount = new THREE.Group();
  frontWheelMount.name = "BicycleFrontWheelMount";
  frontWheelMount.position.set(0, wheelR, 0);
  const frontWheelSpin = buildBicycleSpokedWheel("BicycleFrontWheel");
  frontWheelMount.add(frontWheelSpin);
  frontSteerPivot.add(frontWheelMount);

  // Twin tapered front fork blades & fork crown
  const forkCrownZ = 0.115;
  const forkCrownY = 0.65;
  for (const side of [-1, 1] as const) {
    addTube(
      frontSteerPivot,
      new THREE.Vector3(side * 0.052, wheelR, 0),
      new THREE.Vector3(side * 0.032, forkCrownY, forkCrownZ),
      0.013,
      framePaintMat
    );
  }
  const crownGeo = trackGeo(new THREE.BoxGeometry(0.088, 0.026, 0.036));
  const forkCrown = new THREE.Mesh(crownGeo, chromeMat);
  forkCrown.position.set(0, forkCrownY, forkCrownZ);
  frontSteerPivot.add(forkCrown);

  // Curved thin front fender
  const fenderR = wheelR + 0.018;
  const frontFenderGeo = trackGeo(
    new THREE.CylinderGeometry(fenderR, fenderR, 0.058, 16, 1, true, Math.PI * 0.24, Math.PI * 0.56)
  );
  frontFenderGeo.rotateZ(Math.PI / 2);
  const frontFender = new THREE.Mesh(frontFenderGeo, darkMetalMat);
  frontFender.position.set(0, wheelR, 0);
  frontSteerPivot.add(frontFender);

  // Steerer shaft & angled alloy quill stem
  const stemBase = new THREE.Vector3(0, 0.83, 0.185);
  const stemTop = new THREE.Vector3(0, 1.01, 0.22);
  const stemClamp = new THREE.Vector3(0, 1.025, 0.195);
  addTube(frontSteerPivot, new THREE.Vector3(0, forkCrownY, forkCrownZ), stemBase, 0.015, chromeMat);
  addTube(frontSteerPivot, stemBase, stemTop, 0.014, alloyMat, "BicycleStem");
  addTube(frontSteerPivot, stemTop, stemClamp, 0.015, alloyMat);

  // Swept city handlebars reaching exact calibrated grips
  const gripX = Math.max(0.2, Math.abs(ss.rightGripLocal[0]));
  const gripY = ss.rightGripLocal[1];
  const gripZ = ss.rightGripLocal[2];

  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-(gripX + 0.035), gripY - 0.004, gripZ + 0.025),
    new THREE.Vector3(-(gripX - 0.055), gripY + 0.008, gripZ - 0.055),
    new THREE.Vector3(-0.08, stemClamp.y, stemClamp.z),
    new THREE.Vector3(0.08, stemClamp.y, stemClamp.z),
    new THREE.Vector3(gripX - 0.055, gripY + 0.008, gripZ - 0.055),
    new THREE.Vector3(gripX + 0.035, gripY - 0.004, gripZ + 0.025),
  ]);
  const barGeo = trackGeo(new THREE.TubeGeometry(barCurve, 22, 0.011, 8, false));
  const handlebars = new THREE.Mesh(barGeo, chromeMat);
  handlebars.name = "BicycleHandlebars";
  handlebars.castShadow = true;
  frontSteerPivot.add(handlebars);

  // Rubber grips + hand brake levers
  const gripGeo = trackGeo(new THREE.CylinderGeometry(0.0165, 0.0165, 0.115, 10));
  gripGeo.rotateZ(Math.PI / 2);
  const brakeLeverGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.01, 0.016));
  for (const side of [-1, 1] as const) {
    const gripMesh = new THREE.Mesh(gripGeo, saddleGripMat);
    gripMesh.position.set(side * gripX, gripY, gripZ);
    gripMesh.rotation.y = -side * 0.42;
    frontSteerPivot.add(gripMesh);

    const lever = new THREE.Mesh(brakeLeverGeo, alloyMat);
    lever.position.set(side * (gripX - 0.045), gripY - 0.012, gripZ - 0.045);
    lever.rotation.y = -side * 0.42;
    frontSteerPivot.add(lever);
  }

  // Gleaming brass commuter bell mounted beside right grip
  const bellGroup = new THREE.Group();
  bellGroup.name = "BicycleBell";
  bellGroup.position.set(gripX - 0.115, gripY + 0.024, gripZ - 0.045);
  const bellDomeGeo = trackGeo(new THREE.SphereGeometry(0.024, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58));
  const bellDome = new THREE.Mesh(bellDomeGeo, brassMat);
  const bellBaseGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 12));
  const bellBase = new THREE.Mesh(bellBaseGeo, darkMetalMat);
  bellBase.position.y = -0.005;
  bellGroup.add(bellDome, bellBase);
  frontSteerPivot.add(bellGroup);

  // Front wire campus basket + wooden slat deck + support stays to front axle
  const basketGroup = new THREE.Group();
  basketGroup.name = "BicycleFrontBasket";
  const bCenterY = 0.82;
  const bCenterZ = 0.03;
  const bHalfW = 0.165;
  const bHalfD = 0.115;
  const bHalfH = 0.105;

  const basketDeckGeo = trackGeo(new THREE.BoxGeometry(bHalfW * 1.92, 0.012, bHalfD * 1.92));
  const basketDeck = new THREE.Mesh(basketDeckGeo, basketWoodMat);
  basketDeck.position.set(0, bCenterY - bHalfH, bCenterZ);
  basketDeck.castShadow = true;
  basketGroup.add(basketDeck);

  // Perimeter horizontal wire hoops (bottom, mid, top)
  for (const ry of [bCenterY - bHalfH + 0.008, bCenterY, bCenterY + bHalfH]) {
    const scale = ry > bCenterY ? 1.06 : 1.0;
    const hw = bHalfW * scale;
    const hd = bHalfD * scale;
    const cFL = new THREE.Vector3(-hw, ry, bCenterZ - hd);
    const cFR = new THREE.Vector3(hw, ry, bCenterZ - hd);
    const cRL = new THREE.Vector3(-hw, ry, bCenterZ + hd);
    const cRR = new THREE.Vector3(hw, ry, bCenterZ + hd);
    addTube(basketGroup, cFL, cFR, 0.0045, darkMetalMat);
    addTube(basketGroup, cFR, cRR, 0.0045, darkMetalMat);
    addTube(basketGroup, cRR, cRL, 0.0045, darkMetalMat);
    addTube(basketGroup, cRL, cFL, 0.0045, darkMetalMat);
  }
  // Vertical wire lattice bars along front/rear/sides
  for (let i = -2; i <= 2; i++) {
    const fx = (i / 2) * bHalfW;
    addTube(
      basketGroup,
      new THREE.Vector3(fx, bCenterY - bHalfH, bCenterZ - bHalfD),
      new THREE.Vector3(fx * 1.06, bCenterY + bHalfH, bCenterZ - bHalfD * 1.06),
      0.0032,
      darkMetalMat
    );
    addTube(
      basketGroup,
      new THREE.Vector3(fx, bCenterY - bHalfH, bCenterZ + bHalfD),
      new THREE.Vector3(fx * 1.06, bCenterY + bHalfH, bCenterZ + bHalfD * 1.06),
      0.0032,
      darkMetalMat
    );
  }
  for (const side of [-1, 1] as const) {
    for (const fz of [-0.04, 0.04]) {
      addTube(
        basketGroup,
        new THREE.Vector3(side * bHalfW, bCenterY - bHalfH, bCenterZ + fz),
        new THREE.Vector3(side * bHalfW * 1.06, bCenterY + bHalfH, bCenterZ + fz),
        0.0032,
        darkMetalMat
      );
    }
    // Basket mounting stays down to front fork axle
    addTube(
      basketGroup,
      new THREE.Vector3(side * 0.054, wheelR, 0),
      new THREE.Vector3(side * (bHalfW * 0.72), bCenterY - bHalfH, bCenterZ - 0.02),
      0.005,
      chromeMat
    );
  }
  frontSteerPivot.add(basketGroup);

  // Vintage chrome dynamo headlamp below front basket
  const lampHousingGeo = trackGeo(new THREE.CylinderGeometry(0.032, 0.024, 0.062, 14));
  lampHousingGeo.rotateX(Math.PI / 2);
  const bikeLampHousing = new THREE.Mesh(lampHousingGeo, chromeMat);
  bikeLampHousing.position.set(0, 0.675, 0.01);
  const bikeLampLensGeo = trackGeo(new THREE.CylinderGeometry(0.029, 0.029, 0.01, 14));
  bikeLampLensGeo.rotateX(Math.PI / 2);
  const bikeLampLens = new THREE.Mesh(bikeLampLensGeo, headlightMat);
  bikeLampLens.position.set(0, 0.675, -0.024);
  frontSteerPivot.add(bikeLampHousing, bikeLampLens);

  // ---------------------------------------------------------------------------
  // 2. Authentic Steel Diamond Frame (head tube, top tube, down tube, seat tube, stays)
  // ---------------------------------------------------------------------------
  const bbPos = new THREE.Vector3(0, 0.33, 0.06);
  const headBot = new THREE.Vector3(0, 0.635, -0.425);
  const headTop = new THREE.Vector3(0, 0.83, -0.355);
  const seatCluster = new THREE.Vector3(0, 0.79, 0.215);
  const saddlePostTop = new THREE.Vector3(0, 0.855, 0.238);

  addTube(leanGroup, headBot, headTop, 0.02, framePaintMat, "BicycleHeadTube");
  addTube(leanGroup, new THREE.Vector3(0, 0.795, -0.368), seatCluster, 0.016, framePaintMat, "BicycleTopTube");
  addTube(leanGroup, new THREE.Vector3(0, 0.655, -0.418), bbPos, 0.019, framePaintMat, "BicycleDownTube");
  addTube(leanGroup, bbPos, seatCluster, 0.017, framePaintMat, "BicycleSeatTube");
  addTube(leanGroup, seatCluster, saddlePostTop, 0.013, chromeMat, "BicycleSeatPost");

  for (const side of [-1, 1] as const) {
    const rearDrop = new THREE.Vector3(side * 0.058, wheelR, halfWB);
    addTube(
      leanGroup,
      new THREE.Vector3(side * 0.032, bbPos.y, bbPos.z),
      rearDrop,
      0.011,
      framePaintMat,
      side < 0 ? "BicycleChainstay_L" : "BicycleChainstay_R"
    );
    addTube(
      leanGroup,
      new THREE.Vector3(side * 0.024, seatCluster.y - 0.02, seatCluster.z),
      rearDrop,
      0.009,
      framePaintMat,
      side < 0 ? "BicycleSeatstay_L" : "BicycleSeatstay_R"
    );
  }

  // Contoured commuter saddle directly beneath pelvisLocal
  const saddleGroup = new THREE.Group();
  saddleGroup.name = "BicycleSaddle";
  saddleGroup.position.set(ss.pelvisLocal[0], ss.pelvisLocal[1] - 0.025, ss.pelvisLocal[2]);
  const saddleRearGeo = trackGeo(new THREE.SphereGeometry(0.088, 14, 10));
  const saddleRear = new THREE.Mesh(saddleRearGeo, saddleGripMat);
  saddleRear.scale.set(1.1, 0.34, 1.0);
  saddleRear.position.set(0, 0, 0.04);
  const saddleNoseGeo = trackGeo(new THREE.CapsuleGeometry(0.028, 0.14, 6, 10));
  saddleNoseGeo.rotateX(Math.PI / 2);
  const saddleNose = new THREE.Mesh(saddleNoseGeo, saddleGripMat);
  saddleNose.scale.set(1.05, 0.65, 1.0);
  saddleNose.position.set(0, -0.002, -0.055);
  saddleGroup.add(saddleRear, saddleNose);
  leanGroup.add(saddleGroup);

  // ---------------------------------------------------------------------------
  // 3. Drivetrain: Bottom Bracket, Chainring, Crank Arms, Pedals & Chain
  // ---------------------------------------------------------------------------
  const bbShellGeo = trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.082, 12));
  bbShellGeo.rotateZ(Math.PI / 2);
  const bbShell = new THREE.Mesh(bbShellGeo, darkMetalMat);
  bbShell.position.copy(bbPos);
  leanGroup.add(bbShell);

  const crankGroup = new THREE.Group();
  crankGroup.name = "BicycleCrankset";
  crankGroup.position.copy(bbPos);
  leanGroup.add(crankGroup);

  // Toothed alloy chainring on right side (+X)
  const chainringGeo = trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.008, 22));
  chainringGeo.rotateZ(Math.PI / 2);
  const chainring = new THREE.Mesh(chainringGeo, alloyMat);
  chainring.position.set(0.048, 0, 0);
  crankGroup.add(chainring);

  const crankGuardGeo = trackGeo(new THREE.TorusGeometry(0.098, 0.007, 8, 24));
  crankGuardGeo.rotateY(Math.PI / 2);
  const crankGuard = new THREE.Mesh(crankGuardGeo, darkMetalMat);
  crankGuard.position.set(0.055, 0, 0);
  crankGroup.add(crankGuard);

  // Left & Right crank arms (180° opposed) + platform pedals aligned with seatSocket footpeg locals
  const pedalBodyGeo = trackGeo(new THREE.BoxGeometry(0.095, 0.022, 0.072));
  const pedalReflGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.01, 0.076));
  const leftPedalRel = new THREE.Vector3(
    ss.leftFootpegLocal[0],
    ss.leftFootpegLocal[1] - bbPos.y,
    ss.leftFootpegLocal[2] - bbPos.z
  );
  const rightPedalRel = new THREE.Vector3(
    ss.rightFootpegLocal[0],
    ss.rightFootpegLocal[1] - bbPos.y,
    ss.rightFootpegLocal[2] - bbPos.z
  );

  for (const [side, rel] of [
    [-1, leftPedalRel],
    [1, rightPedalRel],
  ] as const) {
    const armX = side * 0.068;
    addTube(
      crankGroup,
      new THREE.Vector3(armX, 0, 0),
      new THREE.Vector3(armX, rel.y, rel.z),
      0.01,
      alloyMat
    );
    addTube(
      crankGroup,
      new THREE.Vector3(armX, rel.y, rel.z),
      new THREE.Vector3(rel.x, rel.y, rel.z),
      0.007,
      chromeMat
    );
    const pedal = new THREE.Mesh(pedalBodyGeo, darkMetalMat);
    pedal.position.set(rel.x, rel.y, rel.z);
    const refl = new THREE.Mesh(pedalReflGeo, amberReflectorMat);
    refl.position.set(rel.x, rel.y, rel.z);
    crankGroup.add(pedal, refl);
  }

  // Upper & lower chain spans from chainring to rear cog
  addTube(
    leanGroup,
    new THREE.Vector3(0.048, bbPos.y + 0.088, bbPos.z),
    new THREE.Vector3(0.048, wheelR + 0.036, halfWB),
    0.0055,
    darkMetalMat
  );
  addTube(
    leanGroup,
    new THREE.Vector3(0.048, bbPos.y - 0.088, bbPos.z),
    new THREE.Vector3(0.048, wheelR - 0.036, halfWB),
    0.0055,
    darkMetalMat
  );

  // ---------------------------------------------------------------------------
  // 4. Rear Spoked Wheel, Rear Fender, Rear Carrier Rack & Kickstand
  // ---------------------------------------------------------------------------
  const rearWheelMount = new THREE.Group();
  rearWheelMount.name = "BicycleRearWheelMount";
  rearWheelMount.position.set(0, wheelR, halfWB);
  const rearWheelSpin = buildBicycleSpokedWheel("BicycleRearWheel");
  rearWheelMount.add(rearWheelSpin);
  leanGroup.add(rearWheelMount);

  const rearFenderGeo = trackGeo(
    new THREE.CylinderGeometry(fenderR, fenderR, 0.058, 16, 1, true, Math.PI * 0.14, Math.PI * 0.68)
  );
  rearFenderGeo.rotateZ(Math.PI / 2);
  const rearFender = new THREE.Mesh(rearFenderGeo, darkMetalMat);
  rearFender.position.set(0, wheelR, halfWB);
  leanGroup.add(rearFender);

  // Rear luggage carrier rack + rear LED tail lamp
  const rackGroup = new THREE.Group();
  rackGroup.name = "BicycleRearRack";
  const rackY = 0.725;
  const rackZ0 = 0.34;
  const rackZ1 = 0.73;
  const rackHW = 0.072;
  for (const side of [-1, 1] as const) {
    addTube(
      rackGroup,
      new THREE.Vector3(side * rackHW, rackY, rackZ0),
      new THREE.Vector3(side * rackHW, rackY, rackZ1),
      0.007,
      darkMetalMat
    );
    // Diagonal stays to rear axle dropouts
    addTube(
      rackGroup,
      new THREE.Vector3(side * rackHW, rackY, rackZ1 - 0.05),
      new THREE.Vector3(side * 0.064, wheelR, halfWB),
      0.006,
      darkMetalMat
    );
    // Forward mount arms to seatstays
    addTube(
      rackGroup,
      new THREE.Vector3(side * rackHW, rackY, rackZ0),
      new THREE.Vector3(side * 0.032, 0.71, 0.25),
      0.006,
      darkMetalMat
    );
  }
  for (const rz of [rackZ0, 0.47, 0.6, rackZ1]) {
    addTube(
      rackGroup,
      new THREE.Vector3(-rackHW, rackY, rz),
      new THREE.Vector3(rackHW, rackY, rz),
      0.006,
      darkMetalMat
    );
  }
  const rearTailGeo = trackGeo(new THREE.BoxGeometry(0.064, 0.026, 0.022));
  const rearTail = new THREE.Mesh(rearTailGeo, brakeLightMat);
  rearTail.name = "BicycleRearLamp";
  rearTail.position.set(0, rackY - 0.005, rackZ1 + 0.012);
  rackGroup.add(rearTail);
  leanGroup.add(rackGroup);

  // Left-side kickstand
  const kickstand = addTube(
    leanGroup,
    new THREE.Vector3(-0.045, 0.31, 0.21),
    new THREE.Vector3(-0.14, 0.03, 0.38),
    0.0075,
    darkMetalMat,
    "BicycleKickstand"
  );
  kickstand.castShadow = true;

  // ---------------------------------------------------------------------------
  // 5. Exact Calibrated SeatSocket Anchor Nodes
  // ---------------------------------------------------------------------------
  const seatAnchor = new THREE.Object3D();
  seatAnchor.name = "seatAnchor";
  seatAnchor.position.set(ss.pelvisLocal[0], ss.pelvisLocal[1], ss.pelvisLocal[2]);
  seatAnchor.rotation.y = ss.riderForwardYawOffsetRad;
  leanGroup.add(seatAnchor);

  const leftGrip = new THREE.Object3D();
  leftGrip.name = "leftGrip";
  leftGrip.position.set(ss.leftGripLocal[0], ss.leftGripLocal[1], ss.leftGripLocal[2]);
  frontSteerPivot.add(leftGrip);

  const rightGrip = new THREE.Object3D();
  rightGrip.name = "rightGrip";
  rightGrip.position.set(ss.rightGripLocal[0], ss.rightGripLocal[1], ss.rightGripLocal[2]);
  frontSteerPivot.add(rightGrip);

  const leftFootPeg = new THREE.Object3D();
  leftFootPeg.name = "leftFootPeg";
  leftFootPeg.position.set(
    ss.leftFootpegLocal[0],
    ss.leftFootpegLocal[1],
    ss.leftFootpegLocal[2]
  );
  leanGroup.add(leftFootPeg);

  const rightFootPeg = new THREE.Object3D();
  rightFootPeg.name = "rightFootPeg";
  rightFootPeg.position.set(
    ss.rightFootpegLocal[0],
    ss.rightFootpegLocal[1],
    ss.rightFootpegLocal[2]
  );
  leanGroup.add(rightFootPeg);

  const seatSocket: VehicleSeatRuntimeSocket = {
    seatId: ss.seatId,
    spec: ss,
    seatAnchor,
    leftGripTarget: leftGrip,
    rightGripTarget: rightGrip,
    leftFootpegTarget: leftFootPeg,
    rightFootpegTarget: rightFootPeg,
    passengerAnchor: null,
    ready: true,
  };

  group.updateMatrixWorld(true);

  return {
    group,
    leanGroup,
    frontSteerPivot,
    wheels: [frontWheelSpin, rearWheelSpin],
    frontWheelPivots: [frontSteerPivot],
    crankGroup,
    seatAnchor,
    leftGrip,
    rightGrip,
    leftFootPeg,
    rightFootPeg,
    seatSocket,
    headlightMat,
    brakeLightMat,
    dispose() {
      seatSocket.ready = false;
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}

/**
 * Builds an unmistakable open-sided Pakistani university NUST Electric Campus Shuttle
 * (`~4.9m` long, `1.78m` wide, `2.18m` tall, grounded at `y = 0`, facing `-Z`) with:
 * - Emerald-green & pearl-white fiberglass lower shell, front/rear bumpers, recessed LED headlamps,
 *   rear brake lamps, side entry steps, Islamabad `ICT - H12` plates, and `"NUST E-SHUTTLE"` livery;
 * - Full curved front windshield with wiper, slim roof pillars, and solar-panel roof canopy;
 * - Live updatable CanvasTexture LED Destination Signboard (`updateDestinationSign`);
 * - Forward RHD driver bench + 3 open passenger rows (6 passenger seats) with padded charcoal
 *   cushions, chrome grab rails, and exact 3D `driverSeatAnchor` + 6 `passengerSeatAnchors`;
 * - 4 articulated alloy wheels with smooth spin & front steer support.
 */
export function buildElectricShuttleVisual(
  labelText = "CENTRAL LIBRARY",
  sharedLights?: {
    headlightMat: THREE.MeshStandardMaterial;
    brakeLightMat: THREE.MeshStandardMaterial;
  }
): ElectricShuttleVisual {
  const disposables: Array<{ dispose(): void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    disposables.push(t);
    return t;
  };

  let headlightMat: THREE.MeshStandardMaterial;
  let brakeLightMat: THREE.MeshStandardMaterial;
  if (sharedLights) {
    headlightMat = sharedLights.headlightMat;
    brakeLightMat = sharedLights.brakeLightMat;
  } else {
    const created = createLightMaterials();
    headlightMat = trackMat(created.headlightMat);
    brakeLightMat = trackMat(created.brakeLightMat);
    headlightMat.emissiveIntensity = 1.65;
    brakeLightMat.emissiveIntensity = 0.85;
  }

  const pearlBodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      name: "ShuttlePearlFiberglass",
      color: "#ecebe4",
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      metalness: 0.24,
      roughness: 0.24,
      envMapIntensity: 1.3,
    })
  );
  const emeraldBodyMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      name: "ShuttleEmeraldFiberglass",
      color: "#115740",
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      metalness: 0.38,
      roughness: 0.24,
      envMapIntensity: 1.35,
    })
  );
  const liveryMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleNustLiveryStripe",
      map: getShuttleLiveryTexture(),
      roughness: 0.34,
      metalness: 0.18,
    })
  );
  const charcoalTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleCharcoalTrim",
      color: "#22272d",
      roughness: 0.56,
      metalness: 0.26,
    })
  );
  const floorDeckMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleNonSlipFloor",
      color: "#2e343b",
      roughness: 0.82,
      metalness: 0.14,
    })
  );
  const cushionMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttlePaddedCushion",
      color: "#2b3037",
      roughness: 0.78,
      metalness: 0.05,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleChromeRail",
      color: "#e6ecf2",
      roughness: 0.15,
      metalness: 0.92,
      envMapIntensity: 1.45,
    })
  );
  const aluminumStepMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleAluminumStep",
      color: "#b7c1ca",
      roughness: 0.32,
      metalness: 0.82,
    })
  );
  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleVulcanizedTire",
      color: "#1a1d21",
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.6,
    })
  );
  const rimMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleBrushedAluminumRim",
      color: "#d4dce4",
      roughness: 0.25,
      metalness: 0.85,
      envMapIntensity: 1.35,
    })
  );
  const windshieldMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      name: "ShuttleCurvedWindshield",
      color: new THREE.Color(0x16222c),
      roughness: 0.06,
      metalness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.44,
      envMapIntensity: 1.6,
      side: THREE.DoubleSide,
    })
  );
  const solarPanelMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      name: "ShuttleSolarCanopyPanel",
      color: "#1a3352",
      map: getSolarPanelTexture(),
      roughness: 0.16,
      metalness: 0.56,
      clearcoat: 0.88,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.45,
    })
  );
  const amberMarkerMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleAmberMarker",
      color: "#e69222",
      emissive: new THREE.Color("#ff9d1a"),
      emissiveIntensity: 0.55,
      roughness: 0.22,
    })
  );

  const group = new THREE.Group();
  group.name = "NustElectricShuttleRoot";

  const addTube = (
    parent: THREE.Object3D,
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    radius: number,
    mat: THREE.Material
  ): THREE.Mesh => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = Math.max(1e-4, dir.length());
    const geo = trackGeo(new THREE.CylinderGeometry(radius, radius, len, 10));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p0).add(p1).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ---------------------------------------------------------------------------
  // 1. Lower Fiberglass Body Shell, Bumpers, Side Entry Steps & "NUST E-SHUTTLE" Livery
  // ---------------------------------------------------------------------------
  // Non-slip cabin floor deck (y = 0.31..0.36, z = -1.78..+1.92)
  const floorGeo = trackGeo(new THREE.BoxGeometry(1.64, 0.08, 3.84));
  const floorMesh = new THREE.Mesh(floorGeo, floorDeckMat);
  floorMesh.position.set(0, 0.32, 0.08);
  floorMesh.castShadow = true;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Underbody battery chassis rail box
  const chassisUnderGeo = trackGeo(new THREE.BoxGeometry(1.36, 0.14, 3.62));
  const chassisUnder = new THREE.Mesh(chassisUnderGeo, charcoalTrimMat);
  chassisUnder.position.set(0, 0.24, 0.06);
  chassisUnder.castShadow = false;
  group.add(chassisUnder);

  // Sculpted front nose lower emerald apron + pearl-white upper hood cowl (z = -2.42..-1.62)
  const frontApronGeo = trackGeo(new THREE.BoxGeometry(1.74, 0.34, 0.84));
  const frontApron = new THREE.Mesh(frontApronGeo, emeraldBodyMat);
  frontApron.position.set(0, 0.48, -2.0);
  frontApron.castShadow = true;
  frontApron.receiveShadow = true;
  group.add(frontApron);

  const frontHoodGeo = trackGeo(new THREE.BoxGeometry(1.7, 0.34, 0.72));
  const frontHood = new THREE.Mesh(frontHoodGeo, pearlBodyMat);
  frontHood.position.set(0, 0.81, -1.94);
  frontHood.rotation.x = 0.16;
  frontHood.castShadow = true;
  frontHood.receiveShadow = true;
  group.add(frontHood);

  // Front charcoal wraparound bumper (z = -2.45)
  const frontBumperGeo = trackGeo(new THREE.BoxGeometry(1.78, 0.18, 0.12));
  const frontBumper = new THREE.Mesh(frontBumperGeo, charcoalTrimMat);
  frontBumper.position.set(0, 0.34, -2.39);
  frontBumper.castShadow = false;
  group.add(frontBumper);

  // Recessed LED headlamps (front fascia)
  const headlampRecessGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.14, 0.06));
  const headlampLensGeo = trackGeo(new THREE.BoxGeometry(0.23, 0.1, 0.03));
  for (const side of [-1, 1] as const) {
    const recess = new THREE.Mesh(headlampRecessGeo, charcoalTrimMat);
    recess.position.set(side * 0.62, 0.62, -2.395);
    const lens = new THREE.Mesh(headlampLensGeo, headlightMat);
    lens.name = side < 0 ? "ShuttleHeadlamp_L" : "ShuttleHeadlamp_R";
    lens.position.set(side * 0.62, 0.62, -2.42);
    group.add(recess, lens);

    const turnInd = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.05, 0.03)), amberMarkerMat);
    turnInd.position.set(side * 0.78, 0.62, -2.41);
    group.add(turnInd);
  }

  // Side lower fiberglass rocker skirts + emerald "NUST E-SHUTTLE" livery stripe panels
  const sideSkirtGeo = trackGeo(new THREE.BoxGeometry(0.09, 0.28, 3.66));
  const liveryPlaneGeo = trackGeo(new THREE.PlaneGeometry(2.85, 0.24));
  for (const side of [-1, 1] as const) {
    const skirt = new THREE.Mesh(sideSkirtGeo, pearlBodyMat);
    skirt.position.set(side * 0.84, 0.44, 0.04);
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    group.add(skirt);

    const liveryStripe = new THREE.Mesh(liveryPlaneGeo, liveryMat);
    liveryStripe.name = side < 0 ? "ShuttleLiveryLeft" : "ShuttleLiveryRight";
    liveryStripe.position.set(side * 0.888, 0.46, 0.06);
    liveryStripe.rotation.y = side < 0 ? -Math.PI / 2 : Math.PI / 2;
    group.add(liveryStripe);

    // Metallic anti-slip side entry step along open passenger boarding zone
    const stepGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.036, 2.38));
    const entryStep = new THREE.Mesh(stepGeo, aluminumStepMat);
    entryStep.name = side < 0 ? "ShuttleSideStep_L" : "ShuttleSideStep_R";
    entryStep.position.set(side * 0.81, 0.21, 0.02);
    entryStep.castShadow = false;
    entryStep.receiveShadow = true;
    group.add(entryStep);
  }

  // Rear battery/motor enclosure shell, rear bumper & crimson LED brake lamps (z = +1.88..+2.45)
  const rearLowerGeo = trackGeo(new THREE.BoxGeometry(1.74, 0.42, 0.56));
  const rearLower = new THREE.Mesh(rearLowerGeo, emeraldBodyMat);
  rearLower.position.set(0, 0.52, 2.13);
  rearLower.castShadow = true;
  rearLower.receiveShadow = true;
  group.add(rearLower);

  const rearUpperGeo = trackGeo(new THREE.BoxGeometry(1.72, 0.44, 0.52));
  const rearUpper = new THREE.Mesh(rearUpperGeo, pearlBodyMat);
  rearUpper.position.set(0, 0.94, 2.12);
  rearUpper.castShadow = true;
  rearUpper.receiveShadow = true;
  group.add(rearUpper);

  const rearBumperGeo = trackGeo(new THREE.BoxGeometry(1.78, 0.18, 0.12));
  const rearBumper = new THREE.Mesh(rearBumperGeo, charcoalTrimMat);
  rearBumper.position.set(0, 0.34, 2.39);
  rearBumper.castShadow = false;
  group.add(rearBumper);

  const brakeHousingGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.05));
  const brakeLensGeo = trackGeo(new THREE.BoxGeometry(0.23, 0.12, 0.03));
  for (const side of [-1, 1] as const) {
    const bHousing = new THREE.Mesh(brakeHousingGeo, charcoalTrimMat);
    bHousing.position.set(side * 0.64, 0.72, 2.39);
    const bLens = new THREE.Mesh(brakeLensGeo, brakeLightMat);
    bLens.name = side < 0 ? "ShuttleBrakeLamp_L" : "ShuttleBrakeLamp_R";
    bLens.position.set(side * 0.64, 0.72, 2.415);
    group.add(bHousing, bLens);
  }

  // Islamabad ICT - H12 front & rear license plates on shuttle bumpers
  const shuttlePlateBox = new THREE.Box3(
    new THREE.Vector3(-0.89, 0, -2.45),
    new THREE.Vector3(0.89, 2.18, 2.45)
  );
  addIslamabadLicensePlates(group, shuttlePlateBox, disposables, "ICT - H12", {
    widthM: 0.42,
    heightM: 0.115,
    yOverride: 0.36,
  });

  // ---------------------------------------------------------------------------
  // 2. Curved Front Windshield, Wiper, Slim Roof Pillars & Solar-Panel Roof Canopy
  // ---------------------------------------------------------------------------
  // Curved automotive front windshield spanning A-pillars (centered at origin before tilting)
  const wsCurveGeo = trackGeo(
    new THREE.CylinderGeometry(2.35, 2.35, 1.08, 18, 1, true, Math.PI * 0.885, Math.PI * 0.23)
  );
  wsCurveGeo.translate(0, 0, 2.35);
  const windshield = new THREE.Mesh(wsCurveGeo, windshieldMat);
  windshield.name = "ShuttleWindshield";
  windshield.position.set(0, 1.49, -1.66);
  windshield.rotation.x = 0.22;
  group.add(windshield);

  // Articulated black windshield wiper arm & rubber blade
  const wiperGroup = new THREE.Group();
  wiperGroup.name = "ShuttleWindshieldWiper";
  wiperGroup.position.set(0.06, 0.99, -1.78);
  const wiperArm = addTube(
    wiperGroup,
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(-0.34, 0.34, 0.09),
    0.009,
    charcoalTrimMat
  );
  wiperArm.castShadow = false;
  const wiperBladeGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.022, 0.022));
  const wiperBlade = new THREE.Mesh(wiperBladeGeo, charcoalTrimMat);
  wiperBlade.position.set(-0.32, 0.34, 0.09);
  wiperBlade.rotation.z = 0.62;
  wiperGroup.add(wiperBlade);
  group.add(wiperGroup);

  // Slim vertical roof pillars (A, B, C, D) leaving wide open sides
  const pillarSpecs: ReadonlyArray<{ zBot: number; yBot: number; zTop: number; yTop: number }> = [
    { zBot: -1.76, yBot: 0.94, zTop: -1.5, yTop: 2.04 }, // Front A-pillars
    { zBot: -0.56, yBot: 0.52, zTop: -0.56, yTop: 2.04 }, // B-pillars behind driver
    { zBot: 0.36, yBot: 0.52, zTop: 0.36, yTop: 2.04 }, // C-pillars between passenger rows
    { zBot: 1.98, yBot: 1.08, zTop: 1.98, yTop: 2.04 }, // Rear D-pillars
  ];
  for (const side of [-1, 1] as const) {
    const px = side * 0.83;
    for (const p of pillarSpecs) {
      addTube(
        group,
        new THREE.Vector3(px, p.yBot, p.zBot),
        new THREE.Vector3(px, p.yTop, p.zTop),
        0.024,
        charcoalTrimMat
      );
    }
    // Side rearview mirrors mounted cleanly inside overall shuttle mirror envelope
    addTube(
      group,
      new THREE.Vector3(px, 1.32, -1.67),
      new THREE.Vector3(side * 0.87, 1.34, -1.72),
      0.01,
      charcoalTrimMat
    );
    const mirrorGeo = trackGeo(new THREE.BoxGeometry(0.04, 0.15, 0.08));
    const mirror = new THREE.Mesh(mirrorGeo, charcoalTrimMat);
    mirror.position.set(side * 0.87, 1.36, -1.72);
    group.add(mirror);
  }

  // Solar-panel roof canopy (y = 2.03..2.18, total height === 2.18m!)
  const roofCanopyGeo = trackGeo(new THREE.BoxGeometry(1.74, 0.1, 3.86));
  const roofCanopy = new THREE.Mesh(roofCanopyGeo, pearlBodyMat);
  roofCanopy.name = "ShuttleRoofCanopy";
  roofCanopy.position.set(0, 2.08, 0.2);
  roofCanopy.castShadow = true;
  roofCanopy.receiveShadow = true;
  group.add(roofCanopy);

  const roofTrimBandGeo = trackGeo(new THREE.BoxGeometry(1.76, 0.036, 3.88));
  const roofTrimBand = new THREE.Mesh(roofTrimBandGeo, emeraldBodyMat);
  roofTrimBand.position.set(0, 2.045, 0.2);
  group.add(roofTrimBand);

  // 3 recessed photovoltaic solar panels on the roof canopy top (top surface at y = 2.18m)
  const solarFrameGeo = trackGeo(new THREE.BoxGeometry(1.52, 0.044, 1.12));
  const solarCellGeo = trackGeo(new THREE.BoxGeometry(1.44, 0.05, 1.04));
  for (let i = 0; i < 3; i++) {
    const sz = -0.98 + i * 1.18;
    const frame = new THREE.Mesh(solarFrameGeo, aluminumStepMat);
    frame.position.set(0, 2.15, sz);
    const cell = new THREE.Mesh(solarCellGeo, solarPanelMat);
    cell.name = `ShuttleSolarPanel_${i}`;
    cell.position.set(0, 2.155, sz);
    group.add(frame, cell);
  }

  // ---------------------------------------------------------------------------
  // 3. Live Updatable CanvasTexture LED Destination Signboard on Front Roof Brow
  // ---------------------------------------------------------------------------
  let signCanvas: HTMLCanvasElement | null = null;
  let signCtx: CanvasRenderingContext2D | null = null;
  let signboardTexture: THREE.Texture;

  if (typeof document !== "undefined") {
    signCanvas = document.createElement("canvas");
    signCanvas.width = 512;
    signCanvas.height = 96;
    signCtx = signCanvas.getContext("2d");
    const cTex = new THREE.CanvasTexture(signCanvas);
    cTex.colorSpace = THREE.SRGBColorSpace;
    cTex.anisotropy = 4;
    signboardTexture = trackTex(cTex);
  } else {
    signboardTexture = trackTex(createSolidFallbackTexture(28, 32, 26));
  }

  let lastSignState: ShuttleDestinationSignState = {
    stopName: labelText,
    openSeats: 6,
    statusText: "CAMPUS LOOP",
  };

  const updateDestinationSign = (stopName: string, openSeats: number, statusText: string): void => {
    const cleanStop = (stopName.trim() || "CENTRAL LIBRARY").toUpperCase();
    const clampedSeats = Math.max(0, Math.min(6, Math.round(Number.isFinite(openSeats) ? openSeats : 0)));
    const cleanStatus = (statusText.trim() || "CAMPUS LOOP").toUpperCase();
    lastSignState = {
      stopName: cleanStop,
      openSeats: clampedSeats,
      statusText: cleanStatus,
    };

    if (signCtx && signCanvas) {
      const w = signCanvas.width;
      const h = signCanvas.height;

      // Deep matte LED matrix backdrop
      signCtx.fillStyle = "#0b1114";
      signCtx.fillRect(0, 0, w, h);

      // Subtle dark LED scanline border
      signCtx.strokeStyle = "#1c3329";
      signCtx.lineWidth = 4;
      signCtx.strokeRect(3, 3, w - 6, h - 6);

      // Top status bar
      signCtx.fillStyle = "#123c2c";
      signCtx.fillRect(8, 8, w - 16, 26);

      signCtx.fillStyle = "#6ff0b2";
      signCtx.font = "700 16px ui-monospace, SFMono-Regular, Menlo, monospace";
      signCtx.textAlign = "left";
      signCtx.textBaseline = "middle";
      signCtx.fillText(`NUST H-12  •  ${cleanStatus}`, 18, 21);

      const seatLabel = clampedSeats > 0 ? `${clampedSeats} SEATS` : "FULL";
      signCtx.fillStyle = clampedSeats > 0 ? "#ffd15c" : "#ff6b6b";
      signCtx.textAlign = "right";
      signCtx.fillText(seatLabel, w - 18, 21);

      // Primary glowing amber LED stop destination text
      signCtx.fillStyle = "#ffb938";
      signCtx.font = "800 34px ui-monospace, SFMono-Regular, Menlo, monospace";
      signCtx.textAlign = "center";
      signCtx.textBaseline = "middle";
      signCtx.fillText(cleanStop.slice(0, 22), w * 0.5, 64);
    }

    signboardTexture.needsUpdate = true;
  };

  updateDestinationSign(labelText, 6, "CAMPUS LOOP");

  const signVisorGeo = trackGeo(new THREE.BoxGeometry(1.26, 0.2, 0.1));
  const signVisor = new THREE.Mesh(signVisorGeo, charcoalTrimMat);
  signVisor.position.set(0, 1.98, -1.72);
  group.add(signVisor);

  const signScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      name: "ShuttleLedDestinationScreen",
      color: "#ffffff",
      map: signboardTexture,
      emissive: new THREE.Color("#ffffff"),
      emissiveMap: signboardTexture,
      emissiveIntensity: 1.15,
      roughness: 0.25,
      metalness: 0.08,
    })
  );
  const signScreenGeo = trackGeo(new THREE.PlaneGeometry(1.18, 0.165));
  const signScreen = new THREE.Mesh(signScreenGeo, signScreenMat);
  signScreen.name = "ShuttleDestinationSignboard";
  signScreen.position.set(0, 1.98, -1.775);
  signScreen.rotation.y = Math.PI;
  group.add(signScreen);

  // ---------------------------------------------------------------------------
  // 4. Dashboard, RHD Steering Wheel, Driver Bench, 3 Passenger Rows & Chrome Grab Rails
  // ---------------------------------------------------------------------------
  const driverSpec = ELECTRIC_SHUTTLE_SPEC.seatSocket;

  // Dashboard console & digital SOC cluster
  const dashGeo = trackGeo(new THREE.BoxGeometry(1.56, 0.32, 0.34));
  const dashMesh = new THREE.Mesh(dashGeo, charcoalTrimMat);
  dashMesh.position.set(0, 0.9, -1.62);
  group.add(dashMesh);

  // Tilted RHD steering column & steering wheel centered on driverSpec.steerPivotLocal
  const steerColBase = new THREE.Vector3(driverSpec.steerPivotLocal[0], 0.42, -1.66);
  const steerCenter = new THREE.Vector3(
    driverSpec.steerPivotLocal[0],
    driverSpec.steerPivotLocal[1],
    driverSpec.steerPivotLocal[2]
  );
  addTube(group, steerColBase, steerCenter, 0.022, charcoalTrimMat);
  const steerRimGeo = trackGeo(new THREE.TorusGeometry(0.165, 0.017, 10, 22));
  const steerWheel = new THREE.Mesh(steerRimGeo, charcoalTrimMat);
  steerWheel.name = "ShuttleSteeringWheel";
  steerWheel.position.copy(steerCenter);
  steerWheel.rotation.x = -0.35;
  group.add(steerWheel);

  // Reusable padded bench builder (cushion + backrest + base frame + chrome side arm/grab rails)
  const benchCushionGeo = trackGeo(new THREE.BoxGeometry(1.48, 0.11, 0.44));
  const benchBackGeo = trackGeo(new THREE.BoxGeometry(1.48, 0.46, 0.1));
  const benchBaseGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.32, 0.38));

  const addShuttleBench = (zSeat: number, benchName: string, withBackGrabRail: boolean): void => {
    const bench = new THREE.Group();
    bench.name = benchName;

    const base = new THREE.Mesh(benchBaseGeo, charcoalTrimMat);
    base.position.set(0, 0.52, zSeat + 0.02);
    base.castShadow = false;
    base.receiveShadow = true;

    const cushion = new THREE.Mesh(benchCushionGeo, cushionMat);
    cushion.position.set(0, 0.72, zSeat);
    cushion.castShadow = false;
    cushion.receiveShadow = true;

    const backrest = new THREE.Mesh(benchBackGeo, cushionMat);
    backrest.position.set(0, 1.02, zSeat + 0.22);
    backrest.rotation.x = -0.1;
    backrest.castShadow = false;
    backrest.receiveShadow = true;

    bench.add(base, cushion, backrest);

    // Chrome side hip-guard armrests
    for (const side of [-1, 1] as const) {
      addTube(
        bench,
        new THREE.Vector3(side * 0.76, 0.72, zSeat - 0.18),
        new THREE.Vector3(side * 0.76, 0.94, zSeat - 0.14),
        0.014,
        chromeMat
      );
      addTube(
        bench,
        new THREE.Vector3(side * 0.76, 0.94, zSeat - 0.14),
        new THREE.Vector3(side * 0.76, 0.94, zSeat + 0.2),
        0.014,
        chromeMat
      );
    }

    if (withBackGrabRail) {
      addTube(
        bench,
        new THREE.Vector3(-0.68, 1.27, zSeat + 0.26),
        new THREE.Vector3(0.68, 1.27, zSeat + 0.26),
        0.014,
        chromeMat
      );
    }

    group.add(bench);
  };

  // Forward driver bench + 3 open passenger bench rows
  addShuttleBench(driverSpec.pelvisLocal[2], "ShuttleDriverBench", true);
  addShuttleBench(-0.14, "ShuttlePassengerBench_Row1", true);
  addShuttleBench(0.74, "ShuttlePassengerBench_Row2", true);
  addShuttleBench(1.62, "ShuttlePassengerBench_Row3", false);

  // Full-length overhead chrome grab rails along both roof rails
  for (const side of [-1, 1] as const) {
    addTube(
      group,
      new THREE.Vector3(side * 0.68, 1.94, -1.2),
      new THREE.Vector3(side * 0.68, 1.94, 1.82),
      0.015,
      chromeMat
    );
  }

  // Exact 3D Driver Seat & Grip/Pedal Anchor Nodes
  const driverSeatAnchor = new THREE.Object3D();
  driverSeatAnchor.name = "ShuttleDriverSeatAnchor";
  driverSeatAnchor.position.set(
    driverSpec.pelvisLocal[0],
    driverSpec.pelvisLocal[1],
    driverSpec.pelvisLocal[2]
  );
  driverSeatAnchor.rotation.y = driverSpec.riderForwardYawOffsetRad;
  group.add(driverSeatAnchor);

  const leftGripTarget = new THREE.Object3D();
  leftGripTarget.name = "ShuttleDriverLeftGrip";
  leftGripTarget.position.set(
    driverSpec.leftGripLocal[0],
    driverSpec.leftGripLocal[1],
    driverSpec.leftGripLocal[2]
  );
  group.add(leftGripTarget);

  const rightGripTarget = new THREE.Object3D();
  rightGripTarget.name = "ShuttleDriverRightGrip";
  rightGripTarget.position.set(
    driverSpec.rightGripLocal[0],
    driverSpec.rightGripLocal[1],
    driverSpec.rightGripLocal[2]
  );
  group.add(rightGripTarget);

  const leftFootpegTarget = new THREE.Object3D();
  leftFootpegTarget.name = "ShuttleDriverLeftFoot";
  leftFootpegTarget.position.set(
    driverSpec.leftFootpegLocal[0],
    driverSpec.leftFootpegLocal[1],
    driverSpec.leftFootpegLocal[2]
  );
  group.add(leftFootpegTarget);

  const rightFootpegTarget = new THREE.Object3D();
  rightFootpegTarget.name = "ShuttleDriverRightFoot";
  rightFootpegTarget.position.set(
    driverSpec.rightFootpegLocal[0],
    driverSpec.rightFootpegLocal[1],
    driverSpec.rightFootpegLocal[2]
  );
  group.add(rightFootpegTarget);

  // Exact 3D Passenger Bench Seat Anchors + Foot & Hand IK Targets (length 6) matching SHUTTLE_PASSENGER_SEAT_SOCKETS
  const passengerSeatAnchors: THREE.Object3D[] = [];
  const passengerSeatSockets: ShuttlePassengerSeatTargets[] = SHUTTLE_PASSENGER_SEAT_SOCKETS.map((sock) => {
    const anchor = new THREE.Object3D();
    anchor.name = `ShuttleSeatAnchor_${sock.seatId}`;
    anchor.position.set(sock.pelvisLocal[0], sock.pelvisLocal[1], sock.pelvisLocal[2]);
    anchor.rotation.y = sock.riderForwardYawOffsetRad;
    group.add(anchor);
    passengerSeatAnchors.push(anchor);

    const leftFootpegTarget = new THREE.Object3D();
    leftFootpegTarget.name = `ShuttleLeftFoot_${sock.seatId}`;
    leftFootpegTarget.position.set(sock.leftFootLocal[0], sock.leftFootLocal[1], sock.leftFootLocal[2]);
    group.add(leftFootpegTarget);

    const rightFootpegTarget = new THREE.Object3D();
    rightFootpegTarget.name = `ShuttleRightFoot_${sock.seatId}`;
    rightFootpegTarget.position.set(sock.rightFootLocal[0], sock.rightFootLocal[1], sock.rightFootLocal[2]);
    group.add(rightFootpegTarget);

    // Relaxed seated bench-rail / lap hand targets positioned forward of the pelvis (shuttle faces -Z)
    const leftGripTarget = new THREE.Object3D();
    leftGripTarget.name = `ShuttleLeftHand_${sock.seatId}`;
    leftGripTarget.position.set(
      sock.pelvisLocal[0] - 0.18,
      sock.pelvisLocal[1] + 0.08,
      sock.pelvisLocal[2] - 0.28
    );
    group.add(leftGripTarget);

    const rightGripTarget = new THREE.Object3D();
    rightGripTarget.name = `ShuttleRightHand_${sock.seatId}`;
    rightGripTarget.position.set(
      sock.pelvisLocal[0] + 0.18,
      sock.pelvisLocal[1] + 0.08,
      sock.pelvisLocal[2] - 0.28
    );
    group.add(rightGripTarget);

    return {
      seatId: sock.seatId,
      seatAnchor: anchor,
      leftGripTarget,
      rightGripTarget,
      leftFootpegTarget,
      rightFootpegTarget,
    };
  });

  // ---------------------------------------------------------------------------
  // 5. Four Articulated Alloy Wheels with Smooth Spin & Front Steer Support
  // ---------------------------------------------------------------------------
  const wheelR = ELECTRIC_SHUTTLE_SPEC.wheelRadiusM;
  const tireTubeR = 0.085;
  const majorR = Math.max(0.14, wheelR - tireTubeR);
  const wheelTireGeo = trackGeo(new THREE.TorusGeometry(majorR, tireTubeR, 14, 28));
  wheelTireGeo.rotateY(Math.PI / 2);
  const wheelRimGeo = trackGeo(new THREE.CylinderGeometry(majorR - 0.02, majorR - 0.02, 0.16, 18));
  wheelRimGeo.rotateZ(Math.PI / 2);
  const wheelHubGeo = trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.19, 12));
  wheelHubGeo.rotateZ(Math.PI / 2);
  const wheelSpokeGeo = trackGeo(new THREE.BoxGeometry(0.175, 0.026, majorR * 1.65));

  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];

  const shuttleWheelDefs: ReadonlyArray<{
    name: string;
    x: number;
    z: number;
    isFront: boolean;
  }> = [
    { name: "shuttle-wheel-front-left", x: -0.78, z: -1.58, isFront: true },
    { name: "shuttle-wheel-front-right", x: 0.78, z: -1.58, isFront: true },
    { name: "shuttle-wheel-back-left", x: -0.78, z: 1.62, isFront: false },
    { name: "shuttle-wheel-back-right", x: 0.78, z: 1.62, isFront: false },
  ];

  for (const def of shuttleWheelDefs) {
    const pivot = new THREE.Group();
    pivot.name = def.isFront ? `SteerPivot_${def.name}` : `WheelMount_${def.name}`;
    pivot.position.set(def.x, wheelR, def.z);
    group.add(pivot);

    const spin = new THREE.Group();
    spin.name = `WheelSpin_${def.name}`;
    pivot.add(spin);

    const tire = new THREE.Mesh(wheelTireGeo, tireMat);
    tire.scale.x = 1.12;
    tire.castShadow = true;
    tire.receiveShadow = true;
    const rim = new THREE.Mesh(wheelRimGeo, rimMat);
    const hub = new THREE.Mesh(wheelHubGeo, charcoalTrimMat);
    spin.add(tire, rim, hub);

    // 6-spoke brushed aluminum pattern (3 crossed bars)
    for (let s = 0; s < 3; s++) {
      const spokeBar = new THREE.Mesh(wheelSpokeGeo, rimMat);
      spokeBar.rotation.x = (s / 3) * Math.PI;
      spin.add(spokeBar);
    }

    wheels.push(spin);
    if (def.isFront) {
      frontWheelPivots.push(pivot);
    }
  }

  group.updateMatrixWorld(true);

  return {
    group,
    wheels,
    frontWheelPivots,
    driverSeatAnchor,
    leftGripTarget,
    rightGripTarget,
    leftFootpegTarget,
    rightFootpegTarget,
    passengerSeatAnchors,
    passengerSeatSockets,
    headlightMat,
    brakeLightMat,
    signboardTexture,
    updateDestinationSign,
    setWheelMotion(wheelSpinRad: number, steerAngleRad = 0) {
      for (const p of frontWheelPivots) {
        p.rotation.y = steerAngleRad;
      }
      for (const w of wheels) {
        w.rotation.x = -wheelSpinRad;
      }
    },
    getLastDestinationSignText() {
      return { ...lastSignState };
    },
    dispose() {
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };
}

export function createVehicleVisualRig(scene: THREE.Scene, spec: AnyVehicleSpec): VehicleVisualRig {
  const group = new THREE.Group();
  group.name = `Vehicle_${spec.id}`;
  const disposables: Array<{ dispose(): void }> = [];
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];

  const { headlightMat, brakeLightMat } = createLightMaterials();
  disposables.push(headlightMat, brakeLightMat);

  // Real vehicle headlight spotlight illuminated at night/monsoon when driven
  const headlightSpot = new THREE.SpotLight("#fff2d2", 0, 52, Math.PI * 0.26, 0.55, 1.4);
  headlightSpot.position.set(0, 0.1, -spec.lengthM * 0.48);
  headlightSpot.target.position.set(0, -0.35, -20);
  group.add(headlightSpot, headlightSpot.target);

  const eqCompression = Math.min(0.95, 9.81 / (1.12 * spec.suspensionStiffness));
  const meta: RigRuntimeMeta = {
    wheelSpinSign: -1,
    suspensionScale: 1,
    eqCompression,
    motorcycleLeanGroup: null,
    bicycleCrankGroup: null,
    currentLeanRad: 0,
  };

  let disposed = false;
  let seatSocket: VehicleSeatRuntimeSocket;

  if (spec.modelUrl) {
    // Mount calibrated cabin sockets synchronously so seating/IK work immediately (including headless tests).
    seatSocket = buildCabinSeatSocket(group, spec);

    // Load sculpted CC0 Kenney Car Kit GLB asynchronously with articulated real wheels & automotive PBR.
    const modelUrl = spec.modelUrl;
    if (typeof window !== "undefined") {
      void cloneNormalizedGlb(modelUrl, {
        targetLengthM: spec.lengthM,
        anchorBottom: true,
        castShadow: true,
        receiveShadow: true,
      })
        .then((glbWrapper) => {
          const localDisposables: Array<{ dispose(): void }> = [];
          const { holder, needsYawFlip, measuredBox } = prepareNormalizedGlbVehicle(
            glbWrapper,
            spec.bodyColorHex,
            spec.accentColorHex,
            spec.widthM * 1.18,
            headlightMat,
            brakeLightMat,
            localDisposables
          );

          if (disposed) {
            for (const d of localDisposables) d.dispose();
            return;
          }

          for (const d of localDisposables) {
            disposables.push(d);
          }

          const cabProfileScaleY = spec.vehicleClass === "shuttle" ? 0.88 : 0.78;
          holder.scale.y = cabProfileScaleY;
          holder.position.y = computeChassisGroundOffsetY(spec);
          group.add(holder);

          const scaleY = rigNamedGlbWheels(glbWrapper, wheels, frontWheelPivots);
          meta.wheelSpinSign = needsYawFlip ? 1 : -1;
          meta.suspensionScale = 1 / Math.max(0.1, scaleY);

          if (!measuredBox.isEmpty()) {
            const h = measuredBox.max.y - measuredBox.min.y;
            const lampWorldY = holder.position.y + measuredBox.min.y + h * 0.42;
            const frontZ = measuredBox.min.z + 0.08;
            headlightSpot.position.set(0, lampWorldY, frontZ);
            headlightSpot.target.position.set(0, holder.position.y + 0.15, frontZ - 22);
          }
          group.updateMatrixWorld(true);
        })
        .catch(() => {
          // Non-fatal in offline/headless contexts; rig remains valid and safely disposable.
        });
    }
  } else if (spec.vehicleClass === "bicycle") {
    // Sculpted diamond-frame Campus Bicycle with wire basket, brass bell, rear rack & kickstand
    const built = buildCampusBicycleMesh(spec, { headlightMat, brakeLightMat });
    disposables.push({ dispose: () => built.dispose() });

    const groundY = computeChassisGroundOffsetY(spec);
    built.group.position.y = groundY;
    group.add(built.group);

    wheels.push(...built.wheels);
    frontWheelPivots.push(...built.frontWheelPivots);
    meta.motorcycleLeanGroup = built.leanGroup;
    meta.bicycleCrankGroup = built.crankGroup;
    meta.wheelSpinSign = -1;
    meta.suspensionScale = 1;
    seatSocket = built.seatSocket;

    headlightSpot.position.set(0, groundY + 0.68, -spec.wheelbaseM * 0.5 - 0.04);
    headlightSpot.target.position.set(0, groundY + 0.16, -16);
  } else if (spec.vehicleClass === "electric_shuttle") {
    // Sculpted open-sided NUST Electric Campus Shuttle with solar canopy & LED destination signboard
    const built = buildElectricShuttleVisual("CENTRAL LIBRARY", { headlightMat, brakeLightMat });
    disposables.push({ dispose: () => built.dispose() });

    const groundY = computeChassisGroundOffsetY(spec);
    built.group.position.y = groundY;
    group.add(built.group);

    wheels.push(...built.wheels);
    frontWheelPivots.push(...built.frontWheelPivots);
    meta.wheelSpinSign = -1;
    meta.suspensionScale = 1;

    seatSocket = {
      seatId: spec.seatSocket.seatId,
      spec: spec.seatSocket,
      seatAnchor: built.driverSeatAnchor,
      leftGripTarget: built.leftGripTarget,
      rightGripTarget: built.rightGripTarget,
      leftFootpegTarget: built.leftFootpegTarget,
      rightFootpegTarget: built.rightFootpegTarget,
      passengerAnchor: built.passengerSeatAnchors[0] ?? null,
      ready: true,
    };

    headlightSpot.position.set(0, groundY + 0.62, -2.42);
    headlightSpot.target.position.set(0, groundY + 0.18, -24);
  } else {
    // Sculpted multi-part Touring / Commuter Motorcycle (motorcycle class without GLB)
    const built = buildSculptedTouringMotorcycle(
      group,
      spec,
      headlightMat,
      brakeLightMat,
      wheels,
      frontWheelPivots,
      disposables
    );
    meta.motorcycleLeanGroup = built.leanGroup;
    seatSocket = built.seatSocket;
    meta.wheelSpinSign = -1;
    meta.suspensionScale = 1;

    const groundY = computeChassisGroundOffsetY(spec);
    headlightSpot.position.set(0, groundY + 0.79, -spec.wheelbaseM * 0.5 - 0.05);
    headlightSpot.target.position.set(0, groundY + 0.18, -22);
  }

  scene.add(group);
  group.updateMatrixWorld(true);

  const rig: VehicleVisualRig = {
    spec,
    group,
    wheels,
    frontWheelPivots,
    brakeLightMat,
    headlightMat,
    headlightSpot,
    seatSocket,
    dispose(s: THREE.Scene) {
      disposed = true;
      seatSocket.ready = false;
      s.remove(group);
      for (const d of disposables) d.dispose();
      disposables.length = 0;
    },
  };

  rigMetaMap.set(rig, meta);
  return rig;
}

export function syncVehicleRig(
  rig: VehicleVisualRig,
  phys: VehiclePhysicsState,
  lightsOn: boolean,
  isDriven: boolean,
  dt = 1 / 60
): void {
  rig.group.position.copy(phys.position);
  rig.group.quaternion.copy(phys.quaternion);

  const meta = rigMetaMap.get(rig);
  const spinSign = meta?.wheelSpinSign ?? -1;
  const suspScale = meta?.suspensionScale ?? 1;
  const eqComp = meta?.eqCompression ?? 0.35;

  for (const pivot of rig.frontWheelPivots) {
    pivot.rotation.y = phys.steerAngle;
  }

  const wheelCount = rig.wheels.length;
  for (let idx = 0; idx < wheelCount; idx++) {
    const w = rig.wheels[idx];
    if (!w) continue;
    w.rotation.x = spinSign * phys.wheelSpinRad;

    let comp: number;
    if (wheelCount === 2) {
      // Motorcycle / Bicycle: average front pair (FL+FR) for front wheel, rear pair (RL+RR) for rear wheel
      const cA = phys.wheelCompressions[idx * 2] ?? eqComp;
      const cB = phys.wheelCompressions[idx * 2 + 1] ?? eqComp;
      comp = (cA + cB) * 0.5;
    } else {
      comp = phys.wheelCompressions[idx] ?? eqComp;
    }

    const deltaWorldM = THREE.MathUtils.clamp((comp - eqComp) * 0.14, -0.07, 0.08);
    w.position.y = deltaWorldM * suspScale;
  }

  if (meta?.bicycleCrankGroup) {
    meta.bicycleCrankGroup.rotation.x = spinSign * phys.wheelSpinRad * 0.48;
  }

  // Smooth authentic banking lean on motorcycles: upright at standstill while driven, kickstand tilt only when parked
  if (meta?.motorcycleLeanGroup) {
    const absSpeed = Math.abs(phys.speedMs);
    let targetLean = 0;
    if (isDriven) {
      if (absSpeed >= 0.35) {
        const speedFactor = Math.min(1, (absSpeed - 0.35) / 13.65);
        const leanScale = rig.seatSocket.spec.leanFactor;
        targetLean = THREE.MathUtils.clamp(
          phys.steerAngle * speedFactor * 0.58 * leanScale,
          -0.34,
          0.34
        );
      } else {
        targetLean = 0;
      }
    } else if (absSpeed < 0.25) {
      targetLean = 0.075;
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    const leanAlpha = 1 - Math.exp(-10.5 * safeDt);
    meta.currentLeanRad += (targetLean - meta.currentLeanRad) * leanAlpha;
    if (Math.abs(targetLean) < 1e-4 && Math.abs(meta.currentLeanRad) < 1e-4) {
      meta.currentLeanRad = 0;
    }
    meta.motorcycleLeanGroup.rotation.z = meta.currentLeanRad;
  }

  rig.brakeLightMat.emissiveIntensity = phys.braking ? 2.4 : lightsOn ? 0.65 : 0.12;
  rig.headlightMat.emissiveIntensity = lightsOn || isDriven ? 2.0 : 0.2;
  rig.headlightSpot.intensity = lightsOn && isDriven ? 32 : 0;
  rig.group.updateMatrixWorld(true);
}

/**
 * Instantiates a sculpted Kenney CC0 GLB traffic vehicle oriented cleanly along local `-Z`
 * with grounded tires (`y = 0`), clearcoated automotive PBR paint reflecting the HDRI sky,
 * and glowing headlight + taillight overlays for NpcAndTrafficSystem / Arena traffic.
 */
export async function createTrafficVehicleVisual(
  modelUrl: string,
  targetLengthM: number,
  tintColor?: string
): Promise<THREE.Group> {
  const glbWrapper = await cloneNormalizedGlb(modelUrl, {
    targetLengthM,
    anchorBottom: true,
    castShadow: true,
    receiveShadow: true,
  });

  const { body, accent } = resolveDefaultColors(modelUrl, tintColor);
  const { headlightMat, brakeLightMat } = createLightMaterials();
  headlightMat.emissiveIntensity = 1.65;
  brakeLightMat.emissiveIntensity = 0.85;

  const disposables: Array<{ dispose(): void }> = [headlightMat, brakeLightMat];
  const maxWidthM = targetLengthM * 0.48;
  const { holder } = prepareNormalizedGlbVehicle(
    glbWrapper,
    body,
    accent,
    maxWidthM,
    headlightMat,
    brakeLightMat,
    disposables
  );

  const root = new THREE.Group();
  const baseName = modelUrl.split("/").pop()?.replace(/\.glb$/i, "") ?? "vehicle";
  root.name = `Traffic_${baseName}`;
  root.add(holder);
  return root;
}
