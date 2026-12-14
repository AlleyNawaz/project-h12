import * as THREE from "three";
import { sampleTerrainHeight } from "@h12/content";
import {
  ACTION_ARENA_BOUNDS,
  ACTION_ARENA_CENTER,
  ACTION_ARENA_ENTRY,
  ACTION_ARENA_STUNT_RAMPS,
  type ArenaRival,
  type ArenaRivalState,
  type ArenaSnapshot,
} from "@h12/gameplay";
import { cloneNormalizedGlb, loadPbrTextureSet } from "../assets/AssetLoader";
import {
  CHARACTER_MODEL_URLS,
  RiggedCharacter,
  type CharacterActionState,
  type CharacterModelKey,
} from "../entities/RiggedCharacter";

export interface StuntRampDef {
  readonly id: string;
  readonly label: string;
  readonly position: readonly [number, number, number];
  readonly yawRad: number;
  readonly widthM: number;
  readonly lengthM: number;
  readonly heightM: number;
  readonly slopeAngleRad: number;
}

interface RivalVisualEntry {
  readonly id: string;
  readonly root: THREE.Group;
  readonly character: RiggedCharacter;
  readonly telegraphRing: THREE.Mesh;
  readonly telegraphMat: THREE.MeshBasicMaterial;
  readonly healthBarGroup: THREE.Group;
  readonly healthFillMesh: THREE.Mesh;
  readonly healthFillMat: THREE.MeshBasicMaterial;
  lastState: ArenaRivalState | null;
  telegraphPhase: number;
}

interface PursuitChaserRig {
  readonly root: THREE.Group;
  readonly tiltGroup: THREE.Group;
  readonly beaconMat: THREE.MeshStandardMaterial;
  readonly headlightMat: THREE.MeshStandardMaterial;
  readonly taillightMat: THREE.MeshStandardMaterial;
  readonly wheels: THREE.Object3D[];
  readonly clonedGlbMaterials: THREE.Material[];
  x: number;
  z: number;
  yaw: number;
  speedMs: number;
  rollRad: number;
  orbitPhase: number;
  beaconPhase: number;
  parked: boolean;
}

// ---------------------------------------------------------------------------
// Spatial Constants (strictly inside ACTION_ARENA_BOUNDS: X [-390..-250], Z [350..470])
// ---------------------------------------------------------------------------
const ARENA_CENTER_X = ACTION_ARENA_CENTER[0]; // -320
const ARENA_CENTER_Z = ACTION_ARENA_CENTER[2]; // 412
const ARENA_ENTRY_X = ACTION_ARENA_ENTRY[0]; // -318

const DECK_WIDTH_M = 130; // X: [-385..-255]
const DECK_DEPTH_M = 110; // Z: [357..467]
const DECK_HALF_W = DECK_WIDTH_M * 0.5;
const DECK_HALF_D = DECK_DEPTH_M * 0.5;
const DECK_MIN_X = ARENA_CENTER_X - DECK_HALF_W; // -385
const DECK_MAX_X = ARENA_CENTER_X + DECK_HALF_W; // -255
const DECK_MIN_Z = ARENA_CENTER_Z - DECK_HALF_D; // 357
const DECK_MAX_Z = ARENA_CENTER_Z + DECK_HALF_D; // 467
const DECK_SURFACE_OFFSET_M = 0.055;

const ENTRY_GATE_HALF_WIDTH_M = 9.0; // 18 m clear drive-in gate centered on ARENA_ENTRY_X (-318)
const SPARRING_RING_RADIUS_M = 7.0; // 14 m diameter octagonal fighting mat
const SPARRING_RING_TOP_OFFSET_M = 0.16;

const CHASER_PARK_X = ARENA_CENTER_X + 20;
const CHASER_PARK_Z = ARENA_CENTER_Z - 43;
const CHASER_PARK_YAW = -Math.PI * 0.25;
const CHASER_VEHICLE_URL = "/assets/models/vehicles/sedan_sports.glb";
const CHASER_CLAMP_MARGIN_M = 10;

const RIVAL_HEALTH_BAR_WIDTH_M = 0.96;
const RIVAL_HEALTH_BAR_HEIGHT_M = 0.085;
const RIVAL_HEALTH_BAR_Y_M = 2.15;

const RIVAL_MODEL_BY_ID: Readonly<Record<string, { key: CharacterModelKey; heightM: number }>> = {
  rival_vex: { key: "man_punk", heightM: 1.82 },
  rival_kael: { key: "man_worker", heightM: 1.8 },
  rival_nadia_v: { key: "woman_adventurer", heightM: 1.72 },
};

const FALLBACK_RIVAL_MODELS: readonly { key: CharacterModelKey; heightM: number }[] = [
  { key: "man_punk", heightM: 1.82 },
  { key: "man_worker", heightM: 1.8 },
  { key: "woman_adventurer", heightM: 1.72 },
];

const DEFAULT_RIVAL_IDS: readonly string[] = ["rival_vex", "rival_kael", "rival_nadia_v"];

interface RawRampLayout {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly yawRad: number;
  readonly widthM: number;
  readonly lengthM: number;
  readonly heightM: number;
}

const RAW_STUNT_RAMPS: readonly RawRampLayout[] = ACTION_ARENA_STUNT_RAMPS.map((ramp) => ({
  id: ramp.id,
  label: ramp.label,
  x: ramp.x,
  z: ramp.z,
  yawRad: ramp.yawRad,
  widthM: ramp.widthM,
  lengthM: ramp.lengthM,
  heightM: ramp.heightM,
}));

// Pre-allocated scratch math objects (zero per-frame heap allocations)
const scratchColor = new THREE.Color();

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeAngleDelta(deltaRad: number): number {
  let d = deltaRad;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function createCanvas2D(
  width: number,
  height: number
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  return { canvas, ctx };
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  anisotropy = 8
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeatX === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = repeatY === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic PRNG for procedural concrete grit fallback so visuals never shimmer across sessions. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildFallbackDeckTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(512, 512);
  if (!surface) return null;
  const { canvas, ctx } = surface;
  const rand = mulberry32(4120320);

  ctx.fillStyle = "#3c4147";
  ctx.fillRect(0, 0, 512, 512);

  // Expansion joint concrete slabs
  ctx.strokeStyle = "rgba(22, 25, 29, 0.45)";
  ctx.lineWidth = 3;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
  }

  // Industrial aggregate grain & tire rubber patina
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * 512);
    const y = Math.floor(rand() * 512);
    const tone = 44 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgba(${tone},${tone + 2},${tone + 5},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  return makeCanvasTexture(canvas, 18, 15, 8);
}

function buildHazardStripeTexture(repeatX: number, repeatY: number): THREE.CanvasTexture | null {
  const surface = createCanvas2D(256, 256);
  if (!surface) return null;
  const { canvas, ctx } = surface;

  ctx.fillStyle = "#1e2226";
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = "#e89a20";
  const stripeW = 42;
  for (let offset = -256; offset < 512; offset += stripeW * 2) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + stripeW, 0);
    ctx.lineTo(offset + stripeW + 256, 256);
    ctx.lineTo(offset + 256, 256);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle industrial asphalt grit wear so stripes look painted on concrete
  const rand = mulberry32(99173);
  for (let i = 0; i < 1200; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    ctx.fillStyle = "rgba(32, 36, 40, 0.28)";
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = makeCanvasTexture(canvas, repeatX, repeatY, 8);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildFloorStencilBannerTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(1024, 256);
  if (!surface) return null;
  const { canvas, ctx } = surface;

  ctx.clearRect(0, 0, 1024, 256);

  // Dark tarmac stencil backing strip
  ctx.fillStyle = "rgba(24, 28, 33, 0.88)";
  ctx.fillRect(0, 18, 1024, 220);

  // Top & bottom painted amber hazard rails
  ctx.fillStyle = "#f09f24";
  ctx.fillRect(0, 18, 1024, 16);
  ctx.fillRect(0, 222, 1024, 16);

  // Diagonal hazard corner tabs
  ctx.fillStyle = "#1b1f24";
  for (let x = -16; x < 1024; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 18);
    ctx.lineTo(x + 16, 18);
    ctx.lineTo(x + 26, 34);
    ctx.lineTo(x + 10, 34);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(x, 222);
    ctx.lineTo(x + 16, 222);
    ctx.lineTo(x + 26, 238);
    ctx.lineTo(x + 10, 238);
    ctx.closePath();
    ctx.fill();
  }

  // Main industrial stencil typography
  ctx.fillStyle = "#f7c252";
  ctx.font = "900 38px 'Arial Black', Impact, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SOUTH RING PROVING GROUNDS — FICTIONAL ARENA", 512, 108);

  ctx.fillStyle = "#d5dce2";
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.fillText("NON-LETHAL ARCADE SPARRING RING  •  STUNT & PURSUIT CIRCUIT", 512, 168);

  return makeCanvasTexture(canvas, 1, 1, 8);
}

function buildEntryArchwaySignTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(1024, 256);
  if (!surface) return null;
  const { canvas, ctx } = surface;

  // Brushed industrial charcoal steel signboard
  const bgGrad = ctx.createLinearGradient(0, 0, 0, 256);
  bgGrad.addColorStop(0, "#1c2229");
  bgGrad.addColorStop(0.5, "#252c35");
  bgGrad.addColorStop(1, "#181d23");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 1024, 256);

  // Amber industrial frame & corner hazard bars
  ctx.strokeStyle = "#f4a127";
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 1004, 236);

  // Left & right hazard chevrons
  ctx.fillStyle = "#f4a127";
  for (let i = 0; i < 4; i++) {
    const y = 36 + i * 48;
    ctx.fillRect(28, y, 42, 24);
    ctx.fillRect(954, y, 42, 24);
  }

  // Main title
  ctx.fillStyle = "#ffb93f";
  ctx.font = "900 76px 'Arial Black', Impact, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SOUTH RING ARENA", 512, 102);

  // Subtitle
  ctx.fillStyle = "#dce3ea";
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("FICTIONAL QUARRY PROVING GROUNDS  •  OFF-CAMPUS DISTRICT", 512, 186);

  return makeCanvasTexture(canvas, 1, 1, 8);
}

function buildSparringMatTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(512, 512);
  if (!surface) return null;
  const { canvas, ctx } = surface;

  // Heavy charcoal vulcanized rubber / composite mat
  ctx.fillStyle = "#252a30";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle interlocking panel lines
  ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 64) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
  }

  // Concentric amber combat-ring markings
  ctx.strokeStyle = "#f09d24";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(256, 256, 226, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(240, 157, 36, 0.55)";
  ctx.lineWidth = 5;
  ctx.setLineDash([20, 14]);
  ctx.beginPath();
  ctx.arc(256, 256, 150, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center sparring emblem (purely fictional proving grounds ring)
  ctx.strokeStyle = "#f7b944";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 256, 62, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "rgba(247, 185, 68, 0.9)";
  ctx.font = "900 28px 'Arial Black', Impact, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SPARRING", 256, 240);
  ctx.fillText("RING", 256, 274);

  return makeCanvasTexture(canvas, 1, 1, 8);
}

function buildRampChevronTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(512, 512);
  if (!surface) return null;
  const { canvas, ctx } = surface;

  // Ribbed industrial steel deck base
  ctx.fillStyle = "#2b3036";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle metallic tread ribs
  ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
  for (let y = 0; y < 512; y += 16) {
    ctx.fillRect(0, y, 512, 4);
  }

  // Left & right solid amber guide rails
  ctx.fillStyle = "#f4a124";
  ctx.fillRect(14, 0, 26, 512);
  ctx.fillRect(472, 0, 26, 512);

  // Four bold upward-pointing launch chevrons (canvas top = v=1 = +Z launch lip)
  ctx.strokeStyle = "#ffae2b";
  ctx.lineWidth = 34;
  ctx.lineCap = "square";
  ctx.lineJoin = "miter";
  for (let i = 0; i < 4; i++) {
    const tipY = 74 + i * 112;
    ctx.beginPath();
    ctx.moveTo(96, tipY + 64);
    ctx.lineTo(256, tipY);
    ctx.lineTo(416, tipY + 64);
    ctx.stroke();
  }

  // High-contrast launch lip stripe at very top
  ctx.fillStyle = "#ffd15c";
  ctx.fillRect(40, 0, 432, 18);

  return makeCanvasTexture(canvas, 1, 1, 8);
}

function buildBeaconChevronBandTexture(): THREE.CanvasTexture | null {
  const surface = createCanvas2D(512, 128);
  if (!surface) return null;
  const { canvas, ctx } = surface;

  ctx.clearRect(0, 0, 512, 128);

  // Luminous amber horizontal bands + directional chevrons
  ctx.fillStyle = "rgba(255, 174, 42, 0.28)";
  ctx.fillRect(0, 8, 512, 112);

  ctx.fillStyle = "#ffb838";
  ctx.fillRect(0, 8, 512, 10);
  ctx.fillRect(0, 110, 512, 10);

  ctx.strokeStyle = "#ffd266";
  ctx.lineWidth = 14;
  for (let x = 24; x < 512; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x - 16, 32);
    ctx.lineTo(x + 14, 64);
    ctx.lineTo(x - 16, 96);
    ctx.stroke();
  }

  const tex = makeCanvasTexture(canvas, 2, 1, 4);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Builds a subdivided horizontal patch whose vertices conform directly to
 * `sampleTerrainHeight(wx, wz)` relative to `anchorBaseY` so the industrial concrete deck
 * and painted markings never float or sink beneath quarry terrain slopes.
 */
function createTerrainConformingPatch(
  centerX: number,
  centerZ: number,
  width: number,
  depth: number,
  segX: number,
  segZ: number,
  anchorBaseY: number,
  yOffset: number,
  yawRad = 0
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI * 0.5);
  if (yawRad !== 0) {
    geo.rotateY(yawRad);
  }

  const posAttr = geo.getAttribute("position");
  for (let i = 0; i < posAttr.count; i++) {
    const lx = posAttr.getX(i);
    const lz = posAttr.getZ(i);
    const wx = centerX + lx;
    const wz = centerZ + lz;
    const terrainY = sampleTerrainHeight(wx, wz);
    posAttr.setY(i, terrainY - anchorBaseY + yOffset);
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an angled triangular-prism stunt ramp geometry split into a sloped chevron top deck
 * and a solid grounded steel structural body extending slightly below y = 0.
 * Launch direction is local +Z.
 */
function buildRampWedgeGeometries(
  widthM: number,
  lengthM: number,
  heightM: number
): { deckGeo: THREE.BufferGeometry; bodyGeo: THREE.BufferGeometry } {
  const hw = widthM * 0.5;
  const hl = lengthM * 0.5;
  const lipY = 0.04;
  const skirtY = -0.6;

  // 1. Sloped top driving deck (single outward-facing quad with exact launch UVs)
  const deckPositions = new Float32Array([
    -hw, lipY, -hl, // 0: entry-left
    hw, lipY, -hl, // 1: entry-right
    hw, heightM, hl, // 2: launch-right
    -hw, heightM, hl, // 3: launch-left
  ]);
  const deckUvs = new Float32Array([
    0, 0,
    1, 0,
    1, 1,
    0, 1,
  ]);
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute("position", new THREE.BufferAttribute(deckPositions, 3));
  deckGeo.setAttribute("uv", new THREE.BufferAttribute(deckUvs, 2));
  deckGeo.setIndex([0, 3, 2, 0, 2, 1]);
  deckGeo.computeVertexNormals();

  // 2. Industrial steel side walls, rear vertical wall, and grounded entry threshold
  const bodyPositions = new Float32Array([
    // Left wall (normal -X)
    -hw, skirtY, -hl, // 0
    -hw, skirtY, hl, // 1
    -hw, heightM, hl, // 2
    -hw, lipY, -hl, // 3

    // Right wall (normal +X)
    hw, skirtY, -hl, // 4
    hw, lipY, -hl, // 5
    hw, heightM, hl, // 6
    hw, skirtY, hl, // 7

    // Rear wall (normal +Z)
    -hw, skirtY, hl, // 8
    hw, skirtY, hl, // 9
    hw, heightM, hl, // 10
    -hw, heightM, hl, // 11

    // Entry toe wall (normal -Z)
    hw, skirtY, -hl, // 12
    -hw, skirtY, -hl, // 13
    -hw, lipY, -hl, // 14
    hw, lipY, -hl, // 15
  ]);
  const bodyUvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 0.1,
    0, 0, 0, 0.1, 1, 1, 1, 0,
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 0.2, 0, 0.2,
  ]);
  const bodyGeo = new THREE.BufferGeometry();
  bodyGeo.setAttribute("position", new THREE.BufferAttribute(bodyPositions, 3));
  bodyGeo.setAttribute("uv", new THREE.BufferAttribute(bodyUvs, 2));
  bodyGeo.setIndex([
    0, 1, 2, 0, 2, 3,
    4, 5, 6, 4, 6, 7,
    8, 9, 10, 8, 10, 11,
    12, 13, 14, 12, 14, 15,
  ]);
  bodyGeo.computeVertexNormals();

  return { deckGeo, bodyGeo };
}

function mapRivalStateToAnimation(state: ArenaRivalState): {
  action: CharacterActionState;
  speedMs: number;
} {
  switch (state) {
    case "idle":
      return { action: "idle", speedMs: 0 };
    case "circling":
      return { action: "walk", speedMs: 2.4 };
    case "telegraph":
      return { action: "dodge", speedMs: 0 };
    case "attacking":
      return { action: "punch", speedMs: 0 };
    case "stunned":
      return { action: "dodge", speedMs: 0 };
    case "down":
      return { action: "down", speedMs: 0 };
  }
}

/**
 * Spatially isolated fictional South Ring Quarry Arena 3D environment, stunt circuit,
 * rigged sparring rivals (`RiggedCharacter`), and arcade pursuit chaser rig.
 *
 * Strictly confined inside `ACTION_ARENA_BOUNDS` (`X: [-390..-250], Z: [350..470]`)
 * so the sunlit travertine H-12 campus core remains 100% peaceful and visually distinct.
 * Uses standard Three.js materials only for full WebGPU + WebGL 2 compatibility.
 */
export class ActionArenaSystem {
  public readonly root = new THREE.Group();

  private readonly arenaGroup = new THREE.Group();
  private readonly baseY: number;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private readonly stuntRampDefs: StuntRampDef[] = [];
  private readonly arenaPointLights: THREE.PointLight[] = [];
  private readonly floodlightLampMat: THREE.MeshStandardMaterial;
  private readonly archwaySignMat: THREE.MeshStandardMaterial;
  private readonly sparringBorderMat: THREE.MeshStandardMaterial;
  private readonly bollardCapMat: THREE.MeshStandardMaterial;

  // Pursuit checkpoint gate beacon
  private readonly checkpointGroup = new THREE.Group();
  private readonly checkpointSpinRing: THREE.Mesh;
  private readonly checkpointUpperRing: THREE.Mesh;
  private readonly checkpointGroundRing: THREE.Mesh;
  private readonly checkpointBeamMat: THREE.MeshBasicMaterial;
  private beaconPhase = 0;

  // Sculpted CC0 GLB street-runner accent / active pursuit chaser
  private readonly chaser: PursuitChaserRig;

  // Rigged sparring rivals + shared floating health bar geometry
  private readonly rivals = new Map<string, RivalVisualEntry>();
  private readonly activeRivalIds = new Set<string>();
  private readonly telegraphRingGeo: THREE.RingGeometry;
  private readonly healthBarBgGeo: THREE.PlaneGeometry;
  private readonly healthBarFillGeo: THREE.PlaneGeometry;
  private readonly healthBarBgMat: THREE.MeshBasicMaterial;

  private ringPulsePhase = 0;
  private disposed = false;

  public constructor(scene: THREE.Scene) {
    this.root.name = "H12_SouthRingQuarryArena";
    this.baseY = sampleTerrainHeight(ARENA_CENTER_X, ARENA_CENTER_Z);

    this.arenaGroup.name = "SouthRingArenaDeckAnchor";
    this.arenaGroup.position.set(ARENA_CENTER_X, this.baseY, ARENA_CENTER_Z);
    this.root.add(this.arenaGroup);

    // Shared reactive emissive materials
    this.floodlightLampMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#fff0cf",
        emissive: new THREE.Color("#ff9f2e"),
        emissiveIntensity: 0.45,
        roughness: 0.25,
        metalness: 0.1,
      })
    );

    const signTex = buildEntryArchwaySignTexture();
    if (signTex) this.ownedTextures.push(signTex);
    this.archwaySignMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: signTex,
        emissive: new THREE.Color("#ffb038"),
        emissiveMap: signTex,
        emissiveIntensity: 0.28,
        roughness: 0.45,
        metalness: 0.25,
      })
    );

    this.sparringBorderMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffaa2b",
        emissive: new THREE.Color("#ff8e1a"),
        emissiveIntensity: 0.85,
        roughness: 0.3,
        metalness: 0.35,
      })
    );

    this.bollardCapMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffd375",
        emissive: new THREE.Color("#ff9a24"),
        emissiveIntensity: 0.75,
        roughness: 0.25,
        metalness: 0.2,
      })
    );

    // Shared rival telegraph & health bar resources
    this.telegraphRingGeo = this.trackGeometry(new THREE.RingGeometry(0.66, 1.04, 28));
    this.telegraphRingGeo.rotateX(-Math.PI * 0.5);

    this.healthBarBgGeo = this.trackGeometry(
      new THREE.PlaneGeometry(RIVAL_HEALTH_BAR_WIDTH_M + 0.08, RIVAL_HEALTH_BAR_HEIGHT_M + 0.05)
    );
    this.healthBarFillGeo = this.trackGeometry(
      new THREE.PlaneGeometry(RIVAL_HEALTH_BAR_WIDTH_M, RIVAL_HEALTH_BAR_HEIGHT_M)
    );
    // Anchor fill strip at its left edge so scaling X shrinks cleanly right-to-left
    this.healthBarFillGeo.translate(RIVAL_HEALTH_BAR_WIDTH_M * 0.5, 0, 0);

    this.healthBarBgMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: "#15191f",
        transparent: true,
        opacity: 0.86,
        side: THREE.DoubleSide,
      })
    );

    // Build all arena landmarks strictly inside ACTION_ARENA_BOUNDS
    this.buildConcreteDeckAndMarkings();
    this.buildPerimeterGuardrails();
    this.buildEntryArchway();
    this.buildFloodlightPylonsAndLights();
    this.buildCentralSparringRing();
    this.buildStuntRamps();

    const beaconParts = this.buildPursuitCheckpointBeacon();
    this.checkpointSpinRing = beaconParts.spinRing;
    this.checkpointUpperRing = beaconParts.upperRing;
    this.checkpointGroundRing = beaconParts.groundRing;
    this.checkpointBeamMat = beaconParts.beamMat;

    this.chaser = this.buildStuntPursuitVehicle();

    // Pre-warm rigged rival GLBs in browser environments so Wave 1 spawns with zero pop-in
    if (typeof window !== "undefined") {
      for (const rivalId of DEFAULT_RIVAL_IDS) {
        this.getOrCreateRivalVisual(rivalId);
      }
    }

    scene.add(this.root);
  }

  public getStuntRamps(): readonly StuntRampDef[] {
    return this.stuntRampDefs;
  }

  public update(
    dt: number,
    snapshot: ArenaSnapshot,
    playerPos: THREE.Vector3,
    lightsOn: boolean
  ): void {
    if (this.disposed) return;
    const distSqToArena =
      (playerPos.x - ARENA_CENTER_X) ** 2 + (playerPos.z - ARENA_CENTER_Z) ** 2;
    const shouldRenderArena = snapshot.inArena || distSqToArena < 420 * 420;
    this.root.visible = shouldRenderArena;
    if (!shouldRenderArena) return;
    const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;

    this.updateLightingAndRingVisuals(safeDt, snapshot, lightsOn);
    this.updatePursuitCheckpointBeacon(safeDt, snapshot);
    this.updatePursuitChaser(safeDt, snapshot, playerPos, lightsOn);
    this.updateRivals(safeDt, snapshot, playerPos);
  }

  public dispose(scene: THREE.Scene): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const light of this.arenaPointLights) {
      light.intensity = 0;
      light.visible = false;
    }

    for (const entry of this.rivals.values()) {
      entry.character.dispose();
      entry.telegraphMat.dispose();
      entry.healthFillMat.dispose();
      this.root.remove(entry.root);
    }
    this.rivals.clear();

    // Dispose only per-instance cloned materials on the cached GLB chaser vehicle
    for (const mat of this.chaser.clonedGlbMaterials) {
      mat.dispose();
    }
    this.chaser.clonedGlbMaterials.length = 0;

    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    this.ownedGeometries.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;

    scene.remove(this.root);
  }

  private trackGeometry<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeometries.push(geo);
    return geo;
  }

  private trackMaterial<T extends THREE.Material>(mat: T): T {
    this.ownedMaterials.push(mat);
    return mat;
  }

  private trackTexture<T extends THREE.Texture>(tex: T): T {
    this.ownedTextures.push(tex);
    return tex;
  }

  // -------------------------------------------------------------------------
  // 1. Industrial Concrete Arena Deck & Painted Amber Hazard Markings
  // -------------------------------------------------------------------------
  private buildConcreteDeckAndMarkings(): void {
    const fallbackDeckTex = buildFallbackDeckTexture();
    if (fallbackDeckTex) this.trackTexture(fallbackDeckTex);

    const deckMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#6b7076",
        map: fallbackDeckTex,
        roughness: 0.88,
        metalness: 0.06,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );

    const deckGeo = this.trackGeometry(
      createTerrainConformingPatch(
        ARENA_CENTER_X,
        ARENA_CENTER_Z,
        DECK_WIDTH_M,
        DECK_DEPTH_M,
        26,
        22,
        this.baseY,
        DECK_SURFACE_OFFSET_M
      )
    );
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.name = "ArenaConcreteDeck";
    deckMesh.receiveShadow = true;
    this.arenaGroup.add(deckMesh);

    // Wide surrounding desert-gravel proving-ground apron so the disconnected arcade has solid horizon ground
    const apronGeo = this.trackGeometry(new THREE.PlaneGeometry(520, 520));
    apronGeo.rotateX(-Math.PI * 0.5);
    const apronMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#6c6557",
        roughness: 0.94,
        metalness: 0.02,
      })
    );
    const apronMesh = new THREE.Mesh(apronGeo, apronMat);
    apronMesh.name = "ArenaHorizonApron";
    apronMesh.position.set(0, -0.14, 0);
    apronMesh.receiveShadow = true;
    this.arenaGroup.add(apronMesh);

    // Upgrade deck surface cleanly with real 1K Poly Haven CC0 PBR asphalt maps
    void loadPbrTextureSet("asphalt_02", 18, 15, 8).then((pbrSet) => {
      if (this.disposed) return;
      if (pbrSet.map) {
        deckMat.map = pbrSet.map;
        deckMat.color.set("#8f949b");
      }
      if (pbrSet.normalMap) {
        deckMat.normalMap = pbrSet.normalMap;
        deckMat.normalScale.set(0.85, 0.85);
      }
      if (pbrSet.roughnessMap) {
        deckMat.roughnessMap = pbrSet.roughnessMap;
        deckMat.roughness = 0.92;
      }
      deckMat.needsUpdate = true;
    });

    // Painted perimeter amber boundary hazard stripes hugging the deck edges
    const stripeWidth = 2.4;
    const hazardTexLong = buildHazardStripeTexture(22, 1);
    const hazardTexSide = buildHazardStripeTexture(1, 18);
    if (hazardTexLong) this.trackTexture(hazardTexLong);
    if (hazardTexSide) this.trackTexture(hazardTexSide);

    const hazardLongMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: hazardTexLong,
        roughness: 0.78,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const hazardSideMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: hazardTexSide,
        roughness: 0.78,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );

    const addDeckStripe = (
      cx: number,
      cz: number,
      w: number,
      d: number,
      segX: number,
      segZ: number,
      mat: THREE.Material
    ): void => {
      const geo = this.trackGeometry(
        createTerrainConformingPatch(cx, cz, w, d, segX, segZ, this.baseY, DECK_SURFACE_OFFSET_M + 0.02)
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx - ARENA_CENTER_X, 0, cz - ARENA_CENTER_Z);
      mesh.receiveShadow = true;
      this.arenaGroup.add(mesh);
    };

    // North edge (split cleanly around the 18 m entry gate)
    const northLeftMaxX = ARENA_ENTRY_X - ENTRY_GATE_HALF_WIDTH_M;
    const northLeftW = northLeftMaxX - DECK_MIN_X;
    addDeckStripe(
      DECK_MIN_X + northLeftW * 0.5,
      DECK_MIN_Z + stripeWidth * 0.5 + 0.6,
      northLeftW,
      stripeWidth,
      10,
      1,
      hazardLongMat
    );

    const northRightMinX = ARENA_ENTRY_X + ENTRY_GATE_HALF_WIDTH_M;
    const northRightW = DECK_MAX_X - northRightMinX;
    addDeckStripe(
      northRightMinX + northRightW * 0.5,
      DECK_MIN_Z + stripeWidth * 0.5 + 0.6,
      northRightW,
      stripeWidth,
      10,
      1,
      hazardLongMat
    );

    // South, West, and East perimeter hazard stripes
    addDeckStripe(
      ARENA_CENTER_X,
      DECK_MAX_Z - stripeWidth * 0.5 - 0.6,
      DECK_WIDTH_M,
      stripeWidth,
      20,
      1,
      hazardLongMat
    );
    addDeckStripe(
      DECK_MIN_X + stripeWidth * 0.5 + 0.6,
      ARENA_CENTER_Z,
      stripeWidth,
      DECK_DEPTH_M - 6.0,
      1,
      18,
      hazardSideMat
    );
    addDeckStripe(
      DECK_MAX_X - stripeWidth * 0.5 - 0.6,
      ARENA_CENTER_Z,
      stripeWidth,
      DECK_DEPTH_M - 6.0,
      1,
      18,
      hazardSideMat
    );

    // Stenciled tarmac apron immediately inside the North Entry Archway
    const stencilTex = buildFloorStencilBannerTexture();
    if (stencilTex) this.trackTexture(stencilTex);
    const stencilMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: stencilTex,
        transparent: true,
        roughness: 0.82,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const stencilCenterX = ARENA_ENTRY_X;
    const stencilCenterZ = 372;
    const stencilGeo = this.trackGeometry(
      createTerrainConformingPatch(
        stencilCenterX,
        stencilCenterZ,
        24,
        5.2,
        8,
        2,
        this.baseY,
        DECK_SURFACE_OFFSET_M + 0.03,
        Math.PI // Readable right-side-up when entering South from the North gateway
      )
    );
    const stencilMesh = new THREE.Mesh(stencilGeo, stencilMat);
    stencilMesh.name = "ArenaEntryFloorStencil";
    stencilMesh.position.set(stencilCenterX - ARENA_CENTER_X, 0, stencilCenterZ - ARENA_CENTER_Z);
    stencilMesh.receiveShadow = true;
    this.arenaGroup.add(stencilMesh);

    // Subtle painted pit-bay frame for the parked stunt street-runner vehicle
    const pitMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#e69a24",
        roughness: 0.72,
        metalness: 0.08,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    const pitOutlineGeo = this.trackGeometry(
      createTerrainConformingPatch(
        CHASER_PARK_X,
        CHASER_PARK_Z,
        3.6,
        6.2,
        2,
        2,
        this.baseY,
        DECK_SURFACE_OFFSET_M + 0.025,
        CHASER_PARK_YAW
      )
    );
    const pitInnerGeo = this.trackGeometry(
      createTerrainConformingPatch(
        CHASER_PARK_X,
        CHASER_PARK_Z,
        3.0,
        5.6,
        2,
        2,
        this.baseY,
        DECK_SURFACE_OFFSET_M + 0.032,
        CHASER_PARK_YAW
      )
    );
    const pitInnerMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#22262b",
        roughness: 0.88,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    const pitOuter = new THREE.Mesh(pitOutlineGeo, pitMat);
    pitOuter.position.set(CHASER_PARK_X - ARENA_CENTER_X, 0, CHASER_PARK_Z - ARENA_CENTER_Z);
    pitOuter.receiveShadow = true;
    const pitInner = new THREE.Mesh(pitInnerGeo, pitInnerMat);
    pitInner.position.set(CHASER_PARK_X - ARENA_CENTER_X, 0, CHASER_PARK_Z - ARENA_CENTER_Z);
    pitInner.receiveShadow = true;
    this.arenaGroup.add(pitOuter, pitInner);
  }

  // -------------------------------------------------------------------------
  // 2. Perimeter Industrial Steel Guardrails (InstancedMesh)
  // -------------------------------------------------------------------------
  private buildPerimeterGuardrails(): void {
    const steelMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#434b54",
        roughness: 0.48,
        metalness: 0.72,
      })
    );
    const darkPostMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#282e35",
        roughness: 0.52,
        metalness: 0.68,
      })
    );
    const reflectorMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffb22e",
        emissive: new THREE.Color("#e88c17"),
        emissiveIntensity: 0.5,
        roughness: 0.3,
        metalness: 0.2,
      })
    );

    const fenceMinX = DECK_MIN_X + 0.6; // -384.4
    const fenceMaxX = DECK_MAX_X - 0.6; // -255.6
    const fenceMinZ = DECK_MIN_Z + 0.6; // 357.6
    const fenceMaxZ = DECK_MAX_Z - 0.6; // 466.4
    const gateMinX = ARENA_ENTRY_X - ENTRY_GATE_HALF_WIDTH_M; // -327
    const gateMaxX = ARENA_ENTRY_X + ENTRY_GATE_HALF_WIDTH_M; // -309

    interface FenceSegment {
      x1: number;
      z1: number;
      x2: number;
      z2: number;
    }

    const fenceRuns: FenceSegment[] = [
      { x1: fenceMinX, z1: fenceMinZ, x2: gateMinX, z2: fenceMinZ }, // North-West
      { x1: gateMaxX, z1: fenceMinZ, x2: fenceMaxX, z2: fenceMinZ }, // North-East
      { x1: fenceMaxX, z1: fenceMinZ, x2: fenceMaxX, z2: fenceMaxZ }, // East
      { x1: fenceMaxX, z1: fenceMaxZ, x2: fenceMinX, z2: fenceMaxZ }, // South
      { x1: fenceMinX, z1: fenceMaxZ, x2: fenceMinX, z2: fenceMinZ }, // West
    ];

    const postPositions: Array<[number, number, number]> = [];
    const railTransforms: Array<{
      mx: number;
      my: number;
      mz: number;
      len: number;
      yaw: number;
      pitch: number;
    }> = [];

    const maxSpanM = 6.2;
    for (const run of fenceRuns) {
      const dx = run.x2 - run.x1;
      const dz = run.z2 - run.z1;
      const totalLen = Math.hypot(dx, dz);
      const count = Math.max(1, Math.round(totalLen / maxSpanM));

      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const px = run.x1 + dx * t;
        const pz = run.z1 + dz * t;
        const py = sampleTerrainHeight(px, pz) + DECK_SURFACE_OFFSET_M;
        postPositions.push([px, py, pz]);
      }

      for (let i = 0; i < count; i++) {
        const t0 = i / count;
        const t1 = (i + 1) / count;
        const ax = run.x1 + dx * t0;
        const az = run.z1 + dz * t0;
        const ay = sampleTerrainHeight(ax, az) + DECK_SURFACE_OFFSET_M;
        const bx = run.x1 + dx * t1;
        const bz = run.z1 + dz * t1;
        const by = sampleTerrainHeight(bx, bz) + DECK_SURFACE_OFFSET_M;

        const segDx = bx - ax;
        const segDy = by - ay;
        const segDz = bz - az;
        const horizLen = Math.hypot(segDx, segDz);
        const fullLen = Math.hypot(horizLen, segDy);
        const yaw = Math.atan2(segDx, segDz);
        const pitch = -Math.atan2(segDy, horizLen);

        railTransforms.push({
          mx: (ax + bx) * 0.5,
          my: (ay + by) * 0.5,
          mz: (az + bz) * 0.5,
          len: fullLen + 0.08,
          yaw,
          pitch,
        });
      }
    }

    const postGeo = this.trackGeometry(new THREE.BoxGeometry(0.18, 1.55, 0.18));
    postGeo.translate(0, 0.62, 0); // Extends 0.155 m into concrete deck for grounded footing
    const postInst = new THREE.InstancedMesh(postGeo, darkPostMat, postPositions.length);
    postInst.castShadow = true;
    postInst.receiveShadow = true;

    const reflectorGeo = this.trackGeometry(new THREE.BoxGeometry(0.22, 0.12, 0.22));
    const reflectorInst = new THREE.InstancedMesh(reflectorGeo, reflectorMat, postPositions.length);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < postPositions.length; i++) {
      const p = postPositions[i];
      if (!p) continue;
      dummy.position.set(p[0], p[1], p[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p[0], p[1] + 1.32, p[2]);
      dummy.updateMatrix();
      reflectorInst.setMatrixAt(i, dummy.matrix);
    }
    postInst.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingBox();
    postInst.computeBoundingSphere();
    reflectorInst.instanceMatrix.needsUpdate = true;
    reflectorInst.computeBoundingBox();
    reflectorInst.computeBoundingSphere();

    // Two horizontal corrugated industrial steel rails per span (lower crash-beam + top guardrail)
    const railGeo = this.trackGeometry(new THREE.BoxGeometry(0.14, 0.24, 1.0));
    const railInst = new THREE.InstancedMesh(railGeo, steelMat, railTransforms.length * 2);
    railInst.castShadow = true;
    railInst.receiveShadow = true;

    let railIdx = 0;
    for (const seg of railTransforms) {
      for (const railHeight of [0.56, 1.12]) {
        dummy.position.set(seg.mx, seg.my + railHeight, seg.mz);
        dummy.rotation.set(seg.pitch, seg.yaw, 0, "YXZ");
        dummy.scale.set(1, 1, seg.len);
        dummy.updateMatrix();
        railInst.setMatrixAt(railIdx, dummy.matrix);
        railIdx += 1;
      }
    }
    railInst.instanceMatrix.needsUpdate = true;
    railInst.computeBoundingBox();
    railInst.computeBoundingSphere();

    this.root.add(postInst, reflectorInst, railInst);
  }

  // -------------------------------------------------------------------------
  // 3. Fictional "SOUTH RING ARENA" Industrial Steel Entry Archway
  // -------------------------------------------------------------------------
  private buildEntryArchway(): void {
    const archGroup = new THREE.Group();
    archGroup.name = "SouthRingEntryArchway";

    const archZ = DECK_MIN_Z + 0.7; // 357.7
    const leftX = ARENA_ENTRY_X - ENTRY_GATE_HALF_WIDTH_M; // -327
    const rightX = ARENA_ENTRY_X + ENTRY_GATE_HALF_WIDTH_M; // -309
    const leftY = sampleTerrainHeight(leftX, archZ) + DECK_SURFACE_OFFSET_M;
    const rightY = sampleTerrainHeight(rightX, archZ) + DECK_SURFACE_OFFSET_M;
    const spanCenterY = Math.max(leftY, rightY);
    const archHeightM = 7.4;

    const steelFrameMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#2b323b",
        roughness: 0.42,
        metalness: 0.78,
      })
    );
    const concreteFootingMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#575c63",
        roughness: 0.9,
        metalness: 0.06,
      })
    );
    const amberAccentMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#f2a024",
        roughness: 0.45,
        metalness: 0.3,
      })
    );

    const footingGeo = this.trackGeometry(new THREE.BoxGeometry(1.75, 1.4, 1.75));
    const columnGeo = this.trackGeometry(new THREE.BoxGeometry(0.85, archHeightM, 0.85));
    const bandGeo = this.trackGeometry(new THREE.BoxGeometry(0.94, 0.65, 0.94));
    const capLampGeo = this.trackGeometry(new THREE.CylinderGeometry(0.32, 0.36, 0.45, 12));

    for (const [px, py] of [
      [leftX, leftY],
      [rightX, rightY],
    ] as const) {
      const footing = new THREE.Mesh(footingGeo, concreteFootingMat);
      footing.position.set(px, py + 0.25, archZ);
      footing.castShadow = true;
      footing.receiveShadow = true;

      const col = new THREE.Mesh(columnGeo, steelFrameMat);
      col.position.set(px, spanCenterY + archHeightM * 0.5 - 0.1, archZ);
      col.castShadow = true;
      col.receiveShadow = true;

      // Amber safety band wrapped around pier base
      const band = new THREE.Mesh(bandGeo, amberAccentMat);
      band.position.set(px, py + 1.5, archZ);

      const beaconCap = new THREE.Mesh(capLampGeo, this.floodlightLampMat);
      beaconCap.position.set(px, spanCenterY + archHeightM + 0.15, archZ);

      archGroup.add(footing, col, band, beaconCap);
    }

    // Overhead structural steel gantry box-truss
    const spanWidth = rightX - leftX + 1.2;
    const beamY = spanCenterY + archHeightM - 0.55;
    const topBeamGeo = this.trackGeometry(new THREE.BoxGeometry(spanWidth, 0.42, 1.1));
    const topBeam = new THREE.Mesh(topBeamGeo, steelFrameMat);
    topBeam.position.set(ARENA_ENTRY_X, beamY + 1.1, archZ);
    topBeam.castShadow = true;

    const botBeam = new THREE.Mesh(topBeamGeo, steelFrameMat);
    botBeam.position.set(ARENA_ENTRY_X, beamY - 1.1, archZ);
    botBeam.castShadow = true;

    // Backing signboard steel housing
    const housingGeo = this.trackGeometry(new THREE.BoxGeometry(15.4, 2.0, 0.36));
    const housing = new THREE.Mesh(housingGeo, steelFrameMat);
    housing.position.set(ARENA_ENTRY_X, beamY, archZ);
    housing.castShadow = true;

    // Double-sided readable fictional "SOUTH RING ARENA" sign faces (North approach + South interior)
    const signFaceGeo = this.trackGeometry(new THREE.PlaneGeometry(15.0, 1.85));
    const northFace = new THREE.Mesh(signFaceGeo, this.archwaySignMat);
    northFace.position.set(ARENA_ENTRY_X, beamY, archZ - 0.19);
    northFace.rotation.y = Math.PI; // Faces -Z (campus approach) reading cleanly left-to-right

    const southFace = new THREE.Mesh(signFaceGeo, this.archwaySignMat);
    southFace.position.set(ARENA_ENTRY_X, beamY, archZ + 0.19); // Faces +Z (arena interior)

    archGroup.add(topBeam, botBeam, housing, northFace, southFace);
    this.root.add(archGroup);
  }

  // -------------------------------------------------------------------------
  // 4. Four Corner Floodlight Pylons + 2 Dynamic Arena PointLights
  // -------------------------------------------------------------------------
  private buildFloodlightPylonsAndLights(): void {
    const pylonGroup = new THREE.Group();
    pylonGroup.name = "SouthRingFloodlightPylons";

    const mastMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#2d343d",
        roughness: 0.44,
        metalness: 0.78,
      })
    );
    const pedestalMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#545960",
        roughness: 0.9,
        metalness: 0.05,
      })
    );

    const pedestalGeo = this.trackGeometry(new THREE.CylinderGeometry(0.72, 0.95, 1.8, 8));
    const mastGeo = this.trackGeometry(new THREE.CylinderGeometry(0.18, 0.38, 15.2, 8));
    const headBarGeo = this.trackGeometry(new THREE.BoxGeometry(3.4, 0.55, 0.65));
    const hoodGeo = this.trackGeometry(new THREE.BoxGeometry(3.55, 0.14, 0.85));
    const lampLensGeo = this.trackGeometry(new THREE.BoxGeometry(0.85, 0.42, 0.16));

    const corners: readonly [number, number][] = [
      [-381, 361], // NW
      [-259, 361], // NE
      [-259, 463], // SE
      [-381, 463], // SW
    ];

    for (const [cx, cz] of corners) {
      const cy = sampleTerrainHeight(cx, cz) + DECK_SURFACE_OFFSET_M;
      const pylon = new THREE.Group();
      pylon.position.set(cx, cy, cz);
      // Aim floodlight head bank directly toward arena center (-320, 412)
      pylon.rotation.y = Math.atan2(ARENA_CENTER_X - cx, ARENA_CENTER_Z - cz);

      const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat);
      pedestal.position.y = 0.45; // Extends 0.45 m underground so slopes never reveal gaps
      pedestal.castShadow = true;
      pedestal.receiveShadow = true;

      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.y = 8.4;
      mast.castShadow = true;

      const headRig = new THREE.Group();
      headRig.position.set(0, 15.8, 0.25);
      headRig.rotation.x = 0.36; // Angled downward toward the quarry floor

      const headBar = new THREE.Mesh(headBarGeo, mastMat);
      headBar.castShadow = true;
      const hood = new THREE.Mesh(hoodGeo, mastMat);
      hood.position.set(0, 0.34, 0.12);
      headRig.add(headBar, hood);

      for (const lx of [-1.05, 0, 1.05]) {
        const lens = new THREE.Mesh(lampLensGeo, this.floodlightLampMat);
        lens.position.set(lx, -0.02, 0.34);
        headRig.add(lens);
      }

      pylon.add(pedestal, mast, headRig);
      pylonGroup.add(pylon);
    }

    this.root.add(pylonGroup);

    // 2 Arena PointLights illuminated cleanly only when player is inside ACTION_ARENA_BOUNDS
    const ringLight = new THREE.PointLight("#ffbc62", 0, 92, 1.45);
    ringLight.position.set(ARENA_CENTER_X, this.baseY + 12.0, ARENA_CENTER_Z);
    ringLight.visible = false;

    const circuitLight = new THREE.PointLight("#ffaa44", 0, 88, 1.45);
    circuitLight.position.set(
      ARENA_ENTRY_X,
      sampleTerrainHeight(ARENA_ENTRY_X, 378) + 11.0,
      378
    );
    circuitLight.visible = false;

    this.arenaPointLights.push(ringLight, circuitLight);
    this.root.add(ringLight, circuitLight);
  }

  // -------------------------------------------------------------------------
  // 5. Dedicated Central Sparring Ring (14 m diameter octagonal raised mat)
  // -------------------------------------------------------------------------
  private buildCentralSparringRing(): void {
    const ringGroup = new THREE.Group();
    ringGroup.name = "SouthRingCentralSparringRing";
    ringGroup.position.set(ARENA_CENTER_X, this.baseY, ARENA_CENTER_Z);

    const matTex = buildSparringMatTexture();
    if (matTex) this.trackTexture(matTex);

    const matSideMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#333942",
        roughness: 0.7,
        metalness: 0.35,
      })
    );
    const matTopMaterial = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: matTex,
        roughness: 0.84,
        metalness: 0.08,
      })
    );

    // Raised octagonal platform: top sits at baseY + 0.16 m, skirt extends down to baseY - 0.18 m
    const matHeight = 0.34;
    const matGeo = this.trackGeometry(
      new THREE.CylinderGeometry(SPARRING_RING_RADIUS_M, SPARRING_RING_RADIUS_M + 0.45, matHeight, 8)
    );
    // Align octagonal vertices with bollards & flat North/South walk-in faces
    matGeo.rotateY(Math.PI / 8);
    const matMesh = new THREE.Mesh(matGeo, [matSideMaterial, matTopMaterial, matSideMaterial]);
    matMesh.position.y = SPARRING_RING_TOP_OFFSET_M - matHeight * 0.5;
    matMesh.receiveShadow = true;
    matMesh.castShadow = true;
    ringGroup.add(matMesh);

    // Glowing amber octagonal perimeter ring border flush on mat edge
    const borderGeo = this.trackGeometry(
      new THREE.TorusGeometry(SPARRING_RING_RADIUS_M - 0.06, 0.09, 8, 8)
    );
    borderGeo.rotateX(Math.PI * 0.5);
    borderGeo.rotateY(Math.PI / 8); // Align torus vertices exactly with the octagonal mat vertices
    const borderMesh = new THREE.Mesh(borderGeo, this.sparringBorderMat);
    borderMesh.position.y = SPARRING_RING_TOP_OFFSET_M + 0.03;
    ringGroup.add(borderMesh);

    // 8 Industrial corner bollards with glowing amber LED caps
    const bollardMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#292f37",
        roughness: 0.45,
        metalness: 0.72,
      })
    );
    const bollardGeo = this.trackGeometry(new THREE.CylinderGeometry(0.11, 0.14, 1.05, 8));
    const capGeo = this.trackGeometry(new THREE.CylinderGeometry(0.12, 0.12, 0.14, 8));
    const cableMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#e69a24",
        roughness: 0.45,
        metalness: 0.45,
      })
    );

    const bollardRadius = SPARRING_RING_RADIUS_M + 0.18;
    const corners: Array<[number, number]> = [];
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const bx = Math.cos(angle) * bollardRadius;
      const bz = Math.sin(angle) * bollardRadius;
      corners.push([bx, bz]);

      const post = new THREE.Mesh(bollardGeo, bollardMat);
      post.position.set(bx, SPARRING_RING_TOP_OFFSET_M + 0.48, bz);
      post.castShadow = true;

      const cap = new THREE.Mesh(capGeo, this.bollardCapMat);
      cap.position.set(bx, SPARRING_RING_TOP_OFFSET_M + 1.04, bz);
      ringGroup.add(post, cap);
    }

    // Double industrial sparring cables on East/West flanks, leaving wide North & South entrances open
    const openEntranceSides = new Set([1, 5]); // South & North octagonal faces stay walk-in open
    const octagonEdgeLen = 2 * bollardRadius * Math.sin(Math.PI / 8);
    const cableGeo = this.trackGeometry(new THREE.CylinderGeometry(0.025, 0.025, octagonEdgeLen, 6));
    cableGeo.rotateX(Math.PI * 0.5);

    for (let i = 0; i < 8; i++) {
      if (openEntranceSides.has(i)) continue;
      const a = corners[i];
      const b = corners[(i + 1) % 8];
      if (!a || !b) continue;

      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const yaw = Math.atan2(dx, dz);

      for (const cableY of [0.46, 0.84]) {
        const cable = new THREE.Mesh(cableGeo, cableMat);
        cable.position.set(
          (a[0] + b[0]) * 0.5,
          SPARRING_RING_TOP_OFFSET_M + cableY,
          (a[1] + b[1]) * 0.5
        );
        cable.rotation.y = yaw;
        ringGroup.add(cable);
      }
    }

    this.root.add(ringGroup);
  }

  // -------------------------------------------------------------------------
  // 6. Three Driveable Stunt Jump Ramps along the Outer Quarry Circuit
  // -------------------------------------------------------------------------
  private buildStuntRamps(): void {
    const rampsGroup = new THREE.Group();
    rampsGroup.name = "SouthRingStuntRamps";

    const chevronTex = buildRampChevronTexture();
    if (chevronTex) this.trackTexture(chevronTex);

    const deckMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffffff",
        map: chevronTex,
        roughness: 0.72,
        metalness: 0.24,
      })
    );
    const bodyMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#323840",
        roughness: 0.56,
        metalness: 0.65,
      })
    );
    const curbMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#f29f24",
        emissive: new THREE.Color("#b86c0c"),
        emissiveIntensity: 0.28,
        roughness: 0.42,
        metalness: 0.35,
      })
    );

    for (const cfg of RAW_STUNT_RAMPS) {
      const groundY = sampleTerrainHeight(cfg.x, cfg.z) + DECK_SURFACE_OFFSET_M;
      const slopeAngleRad = Math.atan2(cfg.heightM - 0.04, cfg.lengthM);

      this.stuntRampDefs.push({
        id: cfg.id,
        label: cfg.label,
        position: [cfg.x, groundY, cfg.z],
        yawRad: cfg.yawRad,
        widthM: cfg.widthM,
        lengthM: cfg.lengthM,
        heightM: cfg.heightM,
        slopeAngleRad,
      });

      const { deckGeo, bodyGeo } = buildRampWedgeGeometries(cfg.widthM, cfg.lengthM, cfg.heightM);
      this.trackGeometry(deckGeo);
      this.trackGeometry(bodyGeo);

      const rampGroup = new THREE.Group();
      rampGroup.name = `StuntRamp_${cfg.id}`;
      rampGroup.position.set(cfg.x, groundY, cfg.z);
      rampGroup.rotation.y = cfg.yawRad;

      const deckMesh = new THREE.Mesh(deckGeo, deckMat);
      deckMesh.receiveShadow = true;
      deckMesh.castShadow = true;

      const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
      bodyMesh.receiveShadow = true;
      bodyMesh.castShadow = true;

      // Angled amber safety curb beams along left & right edges of the launch deck
      const slopeLen = Math.hypot(cfg.lengthM, cfg.heightM - 0.04);
      const curbGeo = this.trackGeometry(new THREE.BoxGeometry(0.24, 0.24, slopeLen));
      for (const side of [-1, 1] as const) {
        const curb = new THREE.Mesh(curbGeo, curbMat);
        curb.position.set(
          side * (cfg.widthM * 0.5 - 0.12),
          (cfg.heightM + 0.04) * 0.5 + 0.08,
          0
        );
        curb.rotation.x = -slopeAngleRad;
        curb.castShadow = true;
        rampGroup.add(curb);
      }

      // Twin rear steel support struts framing the high launch edge
      const strutGeo = this.trackGeometry(new THREE.BoxGeometry(0.32, cfg.heightM + 0.5, 0.36));
      for (const sx of [-cfg.widthM * 0.34, cfg.widthM * 0.34]) {
        const strut = new THREE.Mesh(strutGeo, bodyMat);
        strut.position.set(sx, (cfg.heightM - 0.5) * 0.5, cfg.lengthM * 0.5 + 0.14);
        strut.castShadow = true;
        rampGroup.add(strut);
      }

      rampGroup.add(deckMesh, bodyMesh);
      rampsGroup.add(rampGroup);
    }

    this.root.add(rampsGroup);
  }

  // -------------------------------------------------------------------------
  // 7. Pursuit Checkpoint Gate Beacon (Rotating Chevron Ring + Light Pillar)
  // -------------------------------------------------------------------------
  private buildPursuitCheckpointBeacon(): {
    spinRing: THREE.Mesh;
    upperRing: THREE.Mesh;
    groundRing: THREE.Mesh;
    beamMat: THREE.MeshBasicMaterial;
  } {
    this.checkpointGroup.name = "SouthRingPursuitCheckpointBeacon";

    const chevronBandTex = buildBeaconChevronBandTexture();
    if (chevronBandTex) this.trackTexture(chevronBandTex);

    const groundRingGeo = this.trackGeometry(new THREE.RingGeometry(4.4, 5.4, 36));
    groundRingGeo.rotateX(-Math.PI * 0.5);
    const groundRingMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: "#ffaa29",
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
    groundRing.position.y = 0.08;

    const spinRingGeo = this.trackGeometry(new THREE.CylinderGeometry(4.45, 4.45, 1.35, 32, 1, true));
    const spinRingMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: "#ffbb42",
        map: chevronBandTex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const spinRing = new THREE.Mesh(spinRingGeo, spinRingMat);
    spinRing.position.y = 1.65;

    const upperRingGeo = this.trackGeometry(new THREE.TorusGeometry(3.8, 0.14, 8, 28));
    upperRingGeo.rotateX(Math.PI * 0.5);
    const upperRingMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: "#ffd166",
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    const upperRing = new THREE.Mesh(upperRingGeo, upperRingMat);
    upperRing.position.y = 4.2;

    const beamGeo = this.trackGeometry(new THREE.CylinderGeometry(0.85, 2.75, 34, 20, 1, true));
    beamGeo.translate(0, 17, 0);
    const beamMat = this.trackMaterial(
      new THREE.MeshBasicMaterial({
        color: "#ff9e22",
        transparent: true,
        opacity: 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const beam = new THREE.Mesh(beamGeo, beamMat);

    this.checkpointGroup.add(groundRing, spinRing, upperRing, beam);
    this.checkpointGroup.position.set(ARENA_CENTER_X, this.baseY + DECK_SURFACE_OFFSET_M, ARENA_CENTER_Z);
    this.checkpointGroup.visible = false;
    this.root.add(this.checkpointGroup);

    return { spinRing, upperRing, groundRing, beamMat };
  }

  // -------------------------------------------------------------------------
  // 8. Sculpted CC0 GLB Street-Runner Accent / Active Pursuit Chaser Car
  // -------------------------------------------------------------------------
  private buildStuntPursuitVehicle(): PursuitChaserRig {
    const chaserRoot = new THREE.Group();
    chaserRoot.name = "SouthRingPursuitChaser";

    const tiltGroup = new THREE.Group();
    chaserRoot.add(tiltGroup);

    const parkY = sampleTerrainHeight(CHASER_PARK_X, CHASER_PARK_Z) + DECK_SURFACE_OFFSET_M;
    chaserRoot.position.set(CHASER_PARK_X, parkY, CHASER_PARK_Z);
    chaserRoot.rotation.y = CHASER_PARK_YAW;

    // Industrial amber proving-grounds pace/chaser roof beacon (fictional amber only, zero emergency replicas)
    const barMountMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#20252b",
        roughness: 0.4,
        metalness: 0.75,
      })
    );
    const beaconMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#ffc046",
        emissive: new THREE.Color("#ff9518"),
        emissiveIntensity: 0.4,
        roughness: 0.2,
        metalness: 0.15,
      })
    );
    const headlightMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#fff5d6",
        emissive: new THREE.Color("#ffe099"),
        emissiveIntensity: 0.3,
        roughness: 0.2,
      })
    );
    const taillightMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: "#8f2218",
        emissive: new THREE.Color("#ff3a1f"),
        emissiveIntensity: 0.3,
        roughness: 0.3,
      })
    );

    const mountGeo = this.trackGeometry(new THREE.BoxGeometry(1.12, 0.08, 0.28));
    const mountMesh = new THREE.Mesh(mountGeo, barMountMat);
    mountMesh.position.set(0, 1.38, -0.05);

    const lensGeo = this.trackGeometry(new THREE.BoxGeometry(0.98, 0.11, 0.2));
    const lensMesh = new THREE.Mesh(lensGeo, beaconMat);
    lensMesh.position.set(0, 1.44, -0.05);

    // Subtle front headlights (+Z) & rear taillights (-Z) matching sedan_sports.glb orientation
    const lampGeo = this.trackGeometry(new THREE.BoxGeometry(0.32, 0.12, 0.06));
    const hlLeft = new THREE.Mesh(lampGeo, headlightMat);
    hlLeft.position.set(0.56, 0.56, 2.22);
    const hlRight = new THREE.Mesh(lampGeo, headlightMat);
    hlRight.position.set(-0.56, 0.56, 2.22);

    const tlLeft = new THREE.Mesh(lampGeo, taillightMat);
    tlLeft.position.set(0.56, 0.62, -2.2);
    const tlRight = new THREE.Mesh(lampGeo, taillightMat);
    tlRight.position.set(-0.56, 0.62, -2.2);

    tiltGroup.add(mountMesh, lensMesh, hlLeft, hlRight, tlLeft, tlRight);
    this.root.add(chaserRoot);

    const rig: PursuitChaserRig = {
      root: chaserRoot,
      tiltGroup,
      beaconMat,
      headlightMat,
      taillightMat,
      wheels: [],
      clonedGlbMaterials: [],
      x: CHASER_PARK_X,
      z: CHASER_PARK_Z,
      yaw: CHASER_PARK_YAW,
      speedMs: 0,
      rollRad: 0,
      orbitPhase: 0,
      beaconPhase: 0,
      parked: true,
    };

    if (typeof window !== "undefined") {
      void cloneNormalizedGlb(CHASER_VEHICLE_URL, {
        targetLengthM: 4.5,
        anchorBottom: true,
        castShadow: true,
        receiveShadow: true,
      })
        .then((glbRoot) => {
          if (this.disposed) {
            glbRoot.traverse((obj) => {
              if (!(obj instanceof THREE.Mesh)) return;
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) {
                if (m) m.dispose();
              }
            });
            return;
          }

          glbRoot.traverse((obj) => {
            if (obj.name.toLowerCase().includes("wheel")) {
              rig.wheels.push(obj);
            }
            if (obj instanceof THREE.Mesh) {
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) {
                if (!m) continue;
                rig.clonedGlbMaterials.push(m);
                if (m instanceof THREE.MeshStandardMaterial) {
                  m.roughness = Math.min(m.roughness, 0.34);
                  m.metalness = Math.max(m.metalness, 0.25);
                  m.envMapIntensity = 1.1;
                }
              }
            }
          });

          // Center horizontally on pivot and snap roof beacon cleanly above measured car roof
          glbRoot.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(glbRoot);
          if (!box.isEmpty()) {
            const centerX = (box.min.x + box.max.x) * 0.5;
            const centerZ = (box.min.z + box.max.z) * 0.5;
            glbRoot.position.x -= centerX;
            glbRoot.position.z -= centerZ;

            const roofY = box.max.y;
            const halfW = (box.max.x - box.min.x) * 0.32;
            const frontZ = (box.max.z - box.min.z) * 0.49;
            mountMesh.position.set(0, roofY + 0.03, -0.08);
            lensMesh.position.set(0, roofY + 0.09, -0.08);
            hlLeft.position.set(halfW, roofY * 0.42, frontZ);
            hlRight.position.set(-halfW, roofY * 0.42, frontZ);
            tlLeft.position.set(halfW, roofY * 0.48, -frontZ);
            tlRight.position.set(-halfW, roofY * 0.48, -frontZ);
          }

          tiltGroup.add(glbRoot);
        })
        .catch((error: unknown) => {
          if (!this.disposed) {
            console.warn(`[ActionArenaSystem] Failed to load "${CHASER_VEHICLE_URL}":`, error);
          }
        });
    }

    return rig;
  }

  // -------------------------------------------------------------------------
  // 9. Rigged Fictional Sparring Rivals (RiggedCharacter)
  // -------------------------------------------------------------------------
  private resolveRivalModel(rivalId: string): { key: CharacterModelKey; heightM: number } {
    const exact = RIVAL_MODEL_BY_ID[rivalId];
    if (exact) return exact;
    const idx = this.rivals.size % FALLBACK_RIVAL_MODELS.length;
    return FALLBACK_RIVAL_MODELS[idx] ?? { key: "man_punk", heightM: 1.8 };
  }

  private getOrCreateRivalVisual(rivalId: string): RivalVisualEntry {
    const existing = this.rivals.get(rivalId);
    if (existing) return existing;

    const spec = this.resolveRivalModel(rivalId);
    const modelUrl = CHARACTER_MODEL_URLS[spec.key];
    const character = new RiggedCharacter(modelUrl, spec.heightM);

    const rivalRoot = new THREE.Group();
    rivalRoot.name = `ArenaRival_${rivalId}`;
    rivalRoot.position.set(ARENA_CENTER_X, this.baseY + SPARRING_RING_TOP_OFFSET_M, ARENA_CENTER_Z);
    rivalRoot.visible = false;
    rivalRoot.add(character.root);

    // Glowing amber ground telegraph ring warns player to dodge wind-up attacks
    const telegraphMat = new THREE.MeshBasicMaterial({
      color: "#ffa024",
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const telegraphRing = new THREE.Mesh(this.telegraphRingGeo, telegraphMat);
    telegraphRing.position.y = 0.05;
    telegraphRing.visible = false;
    rivalRoot.add(telegraphRing);

    // Floating crisp health bar strip above active standing rivals (y = 2.15 m)
    const healthBarGroup = new THREE.Group();
    healthBarGroup.position.set(0, RIVAL_HEALTH_BAR_Y_M, 0);

    const bgMesh = new THREE.Mesh(this.healthBarBgGeo, this.healthBarBgMat);
    const healthFillMat = new THREE.MeshBasicMaterial({
      color: "#45d47b",
      side: THREE.DoubleSide,
    });
    const healthFillMesh = new THREE.Mesh(this.healthBarFillGeo, healthFillMat);
    healthFillMesh.position.set(-RIVAL_HEALTH_BAR_WIDTH_M * 0.5, 0, 0.008);

    healthBarGroup.add(bgMesh, healthFillMesh);
    healthBarGroup.visible = false;
    rivalRoot.add(healthBarGroup);

    this.root.add(rivalRoot);

    const entry: RivalVisualEntry = {
      id: rivalId,
      root: rivalRoot,
      character,
      telegraphRing,
      telegraphMat,
      healthBarGroup,
      healthFillMesh,
      healthFillMat,
      lastState: null,
      telegraphPhase: 0,
    };
    this.rivals.set(rivalId, entry);
    return entry;
  }

  // -------------------------------------------------------------------------
  // Per-Frame Update Subsystems
  // -------------------------------------------------------------------------
  private updateLightingAndRingVisuals(
    dt: number,
    snapshot: ArenaSnapshot,
    lightsOn: boolean
  ): void {
    this.ringPulsePhase = (this.ringPulsePhase + dt * (snapshot.mode === "sparring" ? 4.2 : 1.6)) % (Math.PI * 2);
    const pulse = 0.5 + 0.5 * Math.sin(this.ringPulsePhase);

    // Emissive floodlights & signage intensify cleanly at night/monsoon or active arena modes
    const activeFactor = snapshot.inArena ? 1.0 : 0.35;
    this.floodlightLampMat.emissiveIntensity = lightsOn
      ? 2.2 * activeFactor + 0.4
      : 0.4 + 0.25 * activeFactor;
    this.archwaySignMat.emissiveIntensity = lightsOn ? 1.05 : 0.32;

    if (snapshot.mode === "sparring") {
      this.sparringBorderMat.emissiveIntensity = 1.15 + pulse * 0.95;
      this.bollardCapMat.emissiveIntensity = 1.0 + pulse * 0.8;
    } else if (snapshot.mode === "pursuit") {
      this.sparringBorderMat.emissiveIntensity = 0.6 + pulse * 0.45;
      this.bollardCapMat.emissiveIntensity = 0.7 + pulse * 0.4;
    } else {
      this.sparringBorderMat.emissiveIntensity = lightsOn ? 0.95 : 0.55;
      this.bollardCapMat.emissiveIntensity = lightsOn ? 0.9 : 0.45;
    }

    // Illuminate the 2 arena PointLights cleanly only when player is inside the arena
    const ringLight = this.arenaPointLights[0];
    const circuitLight = this.arenaPointLights[1];
    if (snapshot.inArena) {
      const targetIntensity = lightsOn ? 38 : 14;
      if (ringLight) {
        ringLight.visible = true;
        ringLight.intensity = targetIntensity * (snapshot.mode === "sparring" ? 1.15 : 1.0);
      }
      if (circuitLight) {
        circuitLight.visible = true;
        circuitLight.intensity = targetIntensity;
        if (snapshot.mode === "pursuit" && snapshot.activeCheckpointPos) {
          const [cx, , cz] = snapshot.activeCheckpointPos;
          const cy = sampleTerrainHeight(cx, cz);
          circuitLight.position.set(cx, cy + 10.5, cz);
        } else {
          const entryY = sampleTerrainHeight(ARENA_ENTRY_X, 378);
          circuitLight.position.set(ARENA_ENTRY_X, entryY + 11.0, 378);
        }
      }
    } else {
      if (ringLight) {
        ringLight.visible = false;
        ringLight.intensity = 0;
      }
      if (circuitLight) {
        circuitLight.visible = false;
        circuitLight.intensity = 0;
      }
    }
  }

  private updatePursuitCheckpointBeacon(dt: number, snapshot: ArenaSnapshot): void {
    const cp = snapshot.mode === "pursuit" ? snapshot.activeCheckpointPos : null;
    if (!cp) {
      this.checkpointGroup.visible = false;
      return;
    }

    const heatMult = 1 + Math.max(0, snapshot.pursuitHeat - 1) * 0.35;
    this.beaconPhase = (this.beaconPhase + dt * 2.2 * heatMult) % (Math.PI * 2);

    const cx = clamp(cp[0], ACTION_ARENA_BOUNDS.minX + 5, ACTION_ARENA_BOUNDS.maxX - 5);
    const cz = clamp(cp[2], ACTION_ARENA_BOUNDS.minZ + 5, ACTION_ARENA_BOUNDS.maxZ - 5);
    const cy = sampleTerrainHeight(cx, cz) + DECK_SURFACE_OFFSET_M;

    this.checkpointGroup.position.set(cx, cy, cz);
    this.checkpointGroup.visible = true;

    this.checkpointSpinRing.rotation.y += dt * 1.65 * heatMult;
    this.checkpointUpperRing.rotation.y -= dt * 1.15 * heatMult;
    this.checkpointUpperRing.position.y = 4.15 + Math.sin(this.beaconPhase * 2) * 0.25;

    const pulseScale = 1 + Math.sin(this.beaconPhase * 2) * 0.07;
    this.checkpointGroundRing.scale.setScalar(pulseScale);
    this.checkpointBeamMat.opacity = 0.16 + 0.08 * (0.5 + 0.5 * Math.sin(this.beaconPhase * 2));
  }

  private updatePursuitChaser(
    dt: number,
    snapshot: ArenaSnapshot,
    playerPos: THREE.Vector3,
    lightsOn: boolean
  ): void {
    const chaser = this.chaser;
    const pursuitActive =
      snapshot.inArena && snapshot.mode === "pursuit" && snapshot.pursuitHeat >= 1;

    const minX = ACTION_ARENA_BOUNDS.minX + CHASER_CLAMP_MARGIN_M; // -380
    const maxX = ACTION_ARENA_BOUNDS.maxX - CHASER_CLAMP_MARGIN_M; // -260
    const minZ = ACTION_ARENA_BOUNDS.minZ + CHASER_CLAMP_MARGIN_M; // 360
    const maxZ = ACTION_ARENA_BOUNDS.maxZ - CHASER_CLAMP_MARGIN_M; // 460

    if (pursuitActive) {
      chaser.parked = false;
      chaser.orbitPhase = (chaser.orbitPhase + dt * (0.75 + snapshot.pursuitHeat * 0.2)) % (Math.PI * 2);
      chaser.beaconPhase = (chaser.beaconPhase + dt * (7.5 + snapshot.pursuitHeat * 2.5)) % (Math.PI * 2);

      // Orbit & flank around player's quarry position cleanly without colliding into camera
      const orbitRadiusM = Math.max(7.5, 11.5 - snapshot.pursuitHeat * 1.1);
      let targetX = clamp(playerPos.x + Math.cos(chaser.orbitPhase) * orbitRadiusM, minX, maxX);
      let targetZ = clamp(playerPos.z + Math.sin(chaser.orbitPhase) * orbitRadiusM, minZ, maxZ);

      // Keep chaser steering cleanly around the raised central sparring ring
      const tdxRing = targetX - ARENA_CENTER_X;
      const tdzRing = targetZ - ARENA_CENTER_Z;
      const tDistRing = Math.hypot(tdxRing, tdzRing);
      const ringAvoidRadius = SPARRING_RING_RADIUS_M + 4.0;
      if (tDistRing < ringAvoidRadius) {
        const inv = tDistRing > 0.01 ? 1 / tDistRing : 1;
        targetX = clamp(ARENA_CENTER_X + (tDistRing > 0.01 ? tdxRing * inv : 1) * ringAvoidRadius, minX, maxX);
        targetZ = clamp(ARENA_CENTER_Z + (tDistRing > 0.01 ? tdzRing * inv : 0) * ringAvoidRadius, minZ, maxZ);
      }

      const dx = targetX - chaser.x;
      const dz = targetZ - chaser.z;
      const distToTarget = Math.hypot(dx, dz);

      const desiredYaw = distToTarget > 0.25 ? Math.atan2(dx, dz) : chaser.yaw;
      const yawDiff = normalizeAngleDelta(desiredYaw - chaser.yaw);
      const maxTurnRate = 2.6 + snapshot.pursuitHeat * 0.35;
      const appliedTurn = clamp(yawDiff, -maxTurnRate * dt, maxTurnRate * dt);
      chaser.yaw += appliedTurn;

      const cruiseSpeed = 13.5 + snapshot.pursuitHeat * 2.8;
      const targetSpeed = clamp(distToTarget * 1.45, 7.5, cruiseSpeed);
      chaser.speedMs += (targetSpeed - chaser.speedMs) * (1 - Math.exp(-5.0 * dt));

      let nextX = chaser.x + Math.sin(chaser.yaw) * chaser.speedMs * dt;
      let nextZ = chaser.z + Math.cos(chaser.yaw) * chaser.speedMs * dt;

      // Hard bounce-free perimeter & sparring-ring containment inside ACTION_ARENA_BOUNDS
      const rdx = nextX - ARENA_CENTER_X;
      const rdz = nextZ - ARENA_CENTER_Z;
      const rDist = Math.hypot(rdx, rdz);
      if (rDist < SPARRING_RING_RADIUS_M + 2.4 && rDist > 0.001) {
        const push = (SPARRING_RING_RADIUS_M + 2.4) / rDist;
        nextX = ARENA_CENTER_X + rdx * push;
        nextZ = ARENA_CENTER_Z + rdz * push;
      }

      chaser.x = clamp(nextX, minX, maxX);
      chaser.z = clamp(nextZ, minZ, maxZ);

      // Dynamic suspension roll into corners & spinning wheels
      const targetRoll = clamp(-yawDiff * 0.14, -0.1, 0.1);
      chaser.rollRad += (targetRoll - chaser.rollRad) * (1 - Math.exp(-8 * dt));

      const wheelRadiusM = 0.34;
      const wheelDeltaRad = (chaser.speedMs * dt) / wheelRadiusM;
      for (const wheel of chaser.wheels) {
        wheel.rotation.x += wheelDeltaRad;
      }

      const strobe = 0.5 + 0.5 * Math.sin(chaser.beaconPhase);
      chaser.beaconMat.emissiveIntensity = 0.8 + strobe * 2.6;
      chaser.headlightMat.emissiveIntensity = lightsOn ? 2.4 : 1.1;
      chaser.taillightMat.emissiveIntensity = 1.4;
    } else {
      // Smoothly park back into the marked North-East proving grounds stunt pit bay
      const dx = CHASER_PARK_X - chaser.x;
      const dz = CHASER_PARK_Z - chaser.z;
      const distHome = Math.hypot(dx, dz);

      if (!snapshot.inArena || distHome < 0.35) {
        chaser.x = CHASER_PARK_X;
        chaser.z = CHASER_PARK_Z;
        chaser.yaw = CHASER_PARK_YAW;
        chaser.speedMs = 0;
        chaser.parked = true;
      } else {
        const desiredYaw = Math.atan2(dx, dz);
        const yawDiff = normalizeAngleDelta(desiredYaw - chaser.yaw);
        chaser.yaw += clamp(yawDiff, -2.5 * dt, 2.5 * dt);
        chaser.speedMs = Math.min(10.0, distHome * 1.4);
        chaser.x = clamp(chaser.x + Math.sin(chaser.yaw) * chaser.speedMs * dt, minX, maxX);
        chaser.z = clamp(chaser.z + Math.cos(chaser.yaw) * chaser.speedMs * dt, minZ, maxZ);
        const wheelDeltaRad = (chaser.speedMs * dt) / 0.34;
        for (const wheel of chaser.wheels) {
          wheel.rotation.x += wheelDeltaRad;
        }
      }

      chaser.rollRad += (0 - chaser.rollRad) * (1 - Math.exp(-8 * dt));
      chaser.beaconMat.emissiveIntensity = lightsOn ? 0.9 : 0.35;
      chaser.headlightMat.emissiveIntensity = lightsOn ? 1.2 : 0.25;
      chaser.taillightMat.emissiveIntensity = lightsOn ? 0.7 : 0.2;
    }

    const groundY = sampleTerrainHeight(chaser.x, chaser.z) + DECK_SURFACE_OFFSET_M;
    chaser.root.position.set(chaser.x, groundY, chaser.z);
    chaser.root.rotation.y = chaser.yaw;
    chaser.tiltGroup.rotation.z = chaser.rollRad;
  }

  private sampleRivalGroundY(x: number, z: number): number {
    const deckY = sampleTerrainHeight(x, z) + DECK_SURFACE_OFFSET_M;
    const distFromRing = Math.hypot(x - ARENA_CENTER_X, z - ARENA_CENTER_Z);
    if (distFromRing <= SPARRING_RING_RADIUS_M + 0.15) {
      return Math.max(deckY, this.baseY + SPARRING_RING_TOP_OFFSET_M);
    }
    return deckY;
  }

  private updateRivals(dt: number, snapshot: ArenaSnapshot, playerPos: THREE.Vector3): void {
    this.activeRivalIds.clear();

    for (const rival of snapshot.rivals) {
      this.activeRivalIds.add(rival.id);
      this.syncSingleRival(dt, rival, playerPos);
    }

    // Hide pooled rival rigs not currently active in snapshot (e.g. during free/pursuit modes)
    for (const [id, entry] of this.rivals) {
      if (!this.activeRivalIds.has(id)) {
        entry.root.visible = false;
        entry.telegraphRing.visible = false;
        entry.healthBarGroup.visible = false;
        entry.lastState = null;
      }
    }
  }

  private syncSingleRival(dt: number, rival: ArenaRival, playerPos: THREE.Vector3): void {
    const entry = this.getOrCreateRivalVisual(rival.id);

    const rx = clamp(rival.x, ACTION_ARENA_BOUNDS.minX + 4, ACTION_ARENA_BOUNDS.maxX - 4);
    const rz = clamp(rival.z, ACTION_ARENA_BOUNDS.minZ + 4, ACTION_ARENA_BOUNDS.maxZ - 4);
    const ry = this.sampleRivalGroundY(rx, rz);

    entry.root.visible = true;
    entry.root.position.set(rx, ry, rz);
    entry.root.rotation.y = rival.yaw;

    // Reset action timer cleanly on combat state transitions so punch/dodge windups play crisply
    if (entry.lastState !== rival.state) {
      if (
        rival.state === "telegraph" ||
        rival.state === "attacking" ||
        rival.state === "stunned"
      ) {
        entry.character.resetActionTimer();
      }
      entry.telegraphPhase = 0;
      entry.lastState = rival.state;
    }

    const mapped = mapRivalStateToAnimation(rival.state);
    entry.character.update(dt, mapped.speedMs, true, false, mapped.action);

    // Glowing amber ground warning ring during telegraph wind-up & active strike
    if (rival.state === "telegraph") {
      entry.telegraphPhase += dt * 11;
      const pulse = 0.5 + 0.5 * Math.sin(entry.telegraphPhase);
      entry.telegraphRing.visible = true;
      entry.telegraphRing.scale.setScalar(1.0 + pulse * 0.28);
      entry.telegraphMat.color.set("#ffaa22");
      entry.telegraphMat.opacity = 0.7 + pulse * 0.28;
    } else if (rival.state === "attacking") {
      entry.telegraphRing.visible = true;
      entry.telegraphRing.scale.setScalar(1.32);
      entry.telegraphMat.color.set("#ff5a22");
      entry.telegraphMat.opacity = 0.92;
    } else {
      entry.telegraphRing.visible = false;
    }

    // Floating health bar strip above active standing rivals (y = 2.15 m)
    const showHealthBar = !rival.knockedOut && rival.state !== "down" && rival.health > 0;
    entry.healthBarGroup.visible = showHealthBar;
    if (showHealthBar) {
      const hpRatio = rival.maxHealth > 0 ? clamp(rival.health / rival.maxHealth, 0.001, 1) : 0.001;
      entry.healthFillMesh.scale.x = hpRatio;

      if (hpRatio > 0.55) {
        scratchColor.set("#45d47b");
      } else if (hpRatio > 0.25) {
        scratchColor.set("#f4a938");
      } else {
        scratchColor.set("#ef5b44");
      }
      entry.healthFillMat.color.copy(scratchColor);

      // Billboard cleanly toward player viewpoint without needing an external camera reference
      const toPlayerYaw = Math.atan2(playerPos.x - rx, playerPos.z - rz);
      entry.healthBarGroup.rotation.y = toPlayerYaw - rival.yaw;
    }
  }
}
