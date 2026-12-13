import * as THREE from "three";
import type { VehicleSeatSocketSpec, VehicleSpec } from "@h12/content";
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
  spec: VehicleSpec;
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightSpot: THREE.SpotLight;
  seatSocket: VehicleSeatRuntimeSocket;
  dispose: (scene: THREE.Scene) => void;
}

interface RigRuntimeMeta {
  wheelSpinSign: 1 | -1;
  suspensionScale: number;
  eqCompression: number;
  motorcycleLeanGroup: THREE.Group | null;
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
const CELL_PX = 32;
const PALETTE_W = PALETTE_COLS * CELL_PX;
const PALETTE_H = PALETTE_ROWS * CELL_PX;

const kenneyAlbedoCache = new Map<string, THREE.DataTexture>();
let cachedBodyOrmTex: THREE.DataTexture | null = null;
let cachedWheelOrmTex: THREE.DataTexture | null = null;

const WHEEL_NODE_SPECS: ReadonlyArray<{ name: string; isFront: boolean }> = [
  { name: "wheel-front-left", isFront: true },
  { name: "wheel-front-right", isFront: true },
  { name: "wheel-back-left", isFront: false },
  { name: "wheel-back-right", isFront: false },
];

const MODEL_DEFAULT_COLORS: ReadonlyArray<{ match: string; body: string; accent: string }> = [
  { match: "taxi", body: "#e0a526", accent: "#25292e" },
  { match: "delivery", body: "#e6e1d6", accent: "#44535c" },
  { match: "suv_luxury", body: "#314252", accent: "#23282e" },
  { match: "sedan_sports", body: "#b84432", accent: "#20252b" },
  { match: "hatchback_sports", body: "#b65336", accent: "#1f2428" },
  { match: "van", body: "#e8e3d9", accent: "#4b6147" },
  { match: "sedan", body: "#c9b89e", accent: "#2d3538" },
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

function fillPaletteCell(
  data: Uint8Array,
  col: number,
  row: number,
  top: RgbByte,
  bottom: RgbByte
): void {
  const x0 = col * CELL_PX;
  const y0 = row * CELL_PX;
  for (let ly = 0; ly < CELL_PX; ly++) {
    const t = ly / (CELL_PX - 1);
    const r = clampByte(top.r + (bottom.r - top.r) * t);
    const g = clampByte(top.g + (bottom.g - top.g) * t);
    const b = clampByte(top.b + (bottom.b - top.b) * t);
    for (let lx = 0; lx < CELL_PX; lx++) {
      const idx = ((y0 + ly) * PALETTE_W + (x0 + lx)) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
}

function shadedRgb(base: RgbByte, factor: number): RgbByte {
  return {
    r: clampByte(base.r * factor),
    g: clampByte(base.g * factor),
    b: clampByte(base.b * factor),
  };
}

function makePaletteTexture(data: Uint8Array, colorSpace: THREE.ColorSpace): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, PALETTE_W, PALETTE_H, THREE.RGBAFormat);
  tex.flipY = false;
  tex.colorSpace = colorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates and caches a crisp 8x4 Kenney Car Kit sRGB palette texture so every GLB renders
 * distinct metallic paint, tinted glass, matte tires, alloy rims, chrome trim, and light housings
 * without relying on missing external Textures/colormap.png files.
 */
function getKenneyAlbedoTexture(
  bodyHex: string,
  accentHex: string,
  isWheel: boolean
): THREE.DataTexture {
  const key = isWheel ? "wheel_shared" : `${bodyHex.toLowerCase()}|${accentHex.toLowerCase()}`;
  const existing = kenneyAlbedoCache.get(key);
  if (existing) return existing;

  const data = new Uint8Array(PALETTE_W * PALETTE_H * 4);
  const bodyRgb = parseHexToSrgbBytes(bodyHex, { r: 201, g: 184, b: 158 });
  const accentRgb = parseHexToSrgbBytes(accentHex, { r: 45, g: 53, b: 56 });
  const slateTrim = blendRgb(accentRgb, { r: 122, g: 132, b: 142 }, 0.56);

  // Fill every cell with a clean neutral base first.
  for (let row = 0; row < PALETTE_ROWS; row++) {
    for (let col = 0; col < PALETTE_COLS; col++) {
      fillPaletteCell(data, col, row, shadedRgb(slateTrim, 1.05), shadedRgb(slateTrim, 0.85));
    }
  }

  // Row 1 (c0..c7): Primary painted bodywork (sedan c6r1, hatch/delivery c3r1, suv/taxi c4r1, van c7r1).
  const paintTop = shadedRgb(bodyRgb, 1.08);
  const paintBot = shadedRgb(bodyRgb, 0.84);
  for (let col = 0; col < PALETTE_COLS; col++) {
    fillPaletteCell(data, col, 1, paintTop, paintBot);
  }

  // Row 2: Rubber/wheel-wells (c2r2), lower bumpers/trim/hubcaps (c3r2), alloy rims (c5r2), chrome (c6r2).
  fillPaletteCell(data, 2, 2, { r: 38, g: 42, b: 48 }, { r: 22, g: 25, b: 29 });
  if (isWheel) {
    // Taxi & delivery wheel hubs sample c3r2 — render them as bright machined alloy on wheel meshes.
    fillPaletteCell(data, 3, 2, { r: 214, g: 220, b: 228 }, { r: 158, g: 166, b: 176 });
  } else {
    fillPaletteCell(data, 3, 2, shadedRgb(slateTrim, 1.12), shadedRgb(slateTrim, 0.78));
  }
  fillPaletteCell(data, 5, 2, { r: 222, g: 228, b: 235 }, { r: 162, g: 170, b: 180 });
  fillPaletteCell(data, 6, 2, { r: 234, g: 238, b: 242 }, { r: 182, g: 190, b: 198 });

  // Row 3: Tinted automotive glass (c0r3), headlamp reflector (c1r3), taillamp reflector (c2r3).
  fillPaletteCell(data, 0, 3, { r: 30, g: 50, b: 68 }, { r: 14, g: 24, b: 34 });
  fillPaletteCell(data, 1, 3, { r: 255, g: 247, b: 224 }, { r: 226, g: 212, b: 178 });
  fillPaletteCell(data, 2, 3, { r: 214, g: 42, b: 42 }, { r: 132, g: 20, b: 20 });

  const tex = makePaletteTexture(data, THREE.SRGBColorSpace);
  kenneyAlbedoCache.set(key, tex);
  return tex;
}

/**
 * Generates a linear packed PBR map (R = clearcoat, G = roughness, B = metalness)
 * matching Kenney's 8x4 UV cell layout so paint gleams with clearcoat, glass reflects HDRI skies,
 * chrome pops metallically, and rubber tires/wheel-wells remain genuinely matte.
 */
function getKenneyOrmTexture(isWheel: boolean): THREE.DataTexture {
  if (isWheel && cachedWheelOrmTex) return cachedWheelOrmTex;
  if (!isWheel && cachedBodyOrmTex) return cachedBodyOrmTex;

  const data = new Uint8Array(PALETTE_W * PALETTE_H * 4);
  const setCellOrm = (col: number, row: number, cc: number, rough: number, metal: number) => {
    const val: RgbByte = {
      r: clampByte(cc * 255),
      g: clampByte(rough * 255),
      b: clampByte(metal * 255),
    };
    fillPaletteCell(data, col, row, val, val);
  };

  for (let row = 0; row < PALETTE_ROWS; row++) {
    for (let col = 0; col < PALETTE_COLS; col++) {
      setCellOrm(col, row, 0.2, 0.55, 0.25);
    }
  }

  // Row 1: Gloss clearcoat metallic automotive paint.
  for (let col = 0; col < PALETTE_COLS; col++) {
    setCellOrm(col, 1, 1.0, 0.22, 0.36);
  }

  // Row 2: Rubber tires / wheel-wells vs bumpers / alloy rims / chrome.
  setCellOrm(2, 2, 0.0, 0.88, 0.03);
  if (isWheel) {
    setCellOrm(3, 2, 0.35, 0.24, 0.84);
  } else {
    setCellOrm(3, 2, 0.25, 0.46, 0.38);
  }
  setCellOrm(5, 2, 0.45, 0.22, 0.86);
  setCellOrm(6, 2, 0.65, 0.16, 0.9);

  // Row 3: Glass & lamp lenses.
  setCellOrm(0, 3, 1.0, 0.06, 0.14);
  setCellOrm(1, 3, 0.9, 0.12, 0.12);
  setCellOrm(2, 3, 0.9, 0.14, 0.12);

  const tex = makePaletteTexture(data, THREE.NoColorSpace);
  if (isWheel) {
    cachedWheelOrmTex = tex;
  } else {
    cachedBodyOrmTex = tex;
  }
  return tex;
}

function resolveDefaultColors(modelUrl: string, tintColor?: string): { body: string; accent: string } {
  const lower = modelUrl.toLowerCase();
  for (const entry of MODEL_DEFAULT_COLORS) {
    if (lower.includes(entry.match)) {
      return { body: tintColor ?? entry.body, accent: entry.accent };
    }
  }
  return { body: tintColor ?? "#c9b89e", accent: "#2d3538" };
}

function disposeMaterialOrArray(mat: THREE.Material | THREE.Material[]): void {
  if (Array.isArray(mat)) {
    for (const m of mat) m.dispose();
  } else {
    mat.dispose();
  }
}

function createGlbBodyMaterial(bodyHex: string, accentHex: string): THREE.MeshPhysicalMaterial {
  const albedo = getKenneyAlbedoTexture(bodyHex, accentHex, false);
  const orm = getKenneyOrmTexture(false);
  return new THREE.MeshPhysicalMaterial({
    color: "#ffffff",
    map: albedo,
    roughness: 1.0,
    roughnessMap: orm,
    metalness: 1.0,
    metalnessMap: orm,
    clearcoat: 0.9,
    clearcoatMap: orm,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.25,
  });
}

function createGlbWheelMaterial(): THREE.MeshStandardMaterial {
  const albedo = getKenneyAlbedoTexture("#ffffff", "#202428", true);
  const orm = getKenneyOrmTexture(true);
  return new THREE.MeshStandardMaterial({
    color: "#ffffff",
    map: albedo,
    roughness: 1.0,
    roughnessMap: orm,
    metalness: 1.0,
    metalnessMap: orm,
    envMapIntensity: 1.05,
  });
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
function computeChassisGroundOffsetY(spec: VehicleSpec): number {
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

  const bodyMat = createGlbBodyMaterial(bodyHex, accentHex);
  const wheelMat = createGlbWheelMaterial();
  disposables.push(bodyMat, wheelMat);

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
    mesh.material = isWheelMesh ? wheelMat : bodyMat;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    if (!isWheelMesh) {
      const { headlightGeo, brakeLightGeo } = extractKenneyLightGeometries(mesh);
      if (headlightGeo) {
        disposables.push(headlightGeo);
        const hlOverlay = new THREE.Mesh(headlightGeo, headlightMat);
        hlOverlay.name = "HeadlightLensOverlay";
        hlOverlay.castShadow = false;
        hlOverlay.receiveShadow = false;
        mesh.add(hlOverlay);
        attachedHeadlights = true;
      }
      if (brakeLightGeo) {
        disposables.push(brakeLightGeo);
        const tlOverlay = new THREE.Mesh(brakeLightGeo, brakeLightMat);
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
  if ((!attachedHeadlights || !attachedBrakelights) && !measuredBox.isEmpty()) {
    addFallbackLightOverlays(holder, measuredBox, headlightMat, brakeLightMat, disposables);
  }

  return { holder, needsYawFlip, measuredBox };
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
  spec: VehicleSpec,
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
      color: "#ece9df",
      roughness: 0.55,
      metalness: 0.1,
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
  spec: VehicleSpec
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

export function createVehicleVisualRig(scene: THREE.Scene, spec: VehicleSpec): VehicleVisualRig {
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
    currentLeanRad: 0,
  };

  let disposed = false;
  let seatSocket: VehicleSeatRuntimeSocket;

  if (spec.modelUrl) {
    // Mount calibrated cabin sockets synchronously so seating/IK work immediately (including headless tests).
    seatSocket = buildCabinSeatSocket(group, spec);

    // Load sculpted CC0 Kenney Car Kit GLB asynchronously with articulated real wheels & clearcoat PBR.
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
      // Motorcycle: average front pair (FL+FR) for front wheel, rear pair (RL+RR) for rear wheel
      const cA = phys.wheelCompressions[idx * 2] ?? eqComp;
      const cB = phys.wheelCompressions[idx * 2 + 1] ?? eqComp;
      comp = (cA + cB) * 0.5;
    } else {
      comp = phys.wheelCompressions[idx] ?? eqComp;
    }

    const deltaWorldM = THREE.MathUtils.clamp((comp - eqComp) * 0.14, -0.07, 0.08);
    w.position.y = deltaWorldM * suspScale;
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
