import * as THREE from "three";
import type { TreeSpecies } from "@h12/content";
import { loadPbrTextureSet, type PbrTextureSet } from "../assets/AssetLoader";

export interface PbrMaterialBundle {
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  travertine: THREE.MeshStandardMaterial;
  travertinePlaza: THREE.MeshStandardMaterial;
  plasterWarm: THREE.MeshStandardMaterial;
  sandstoneMasonry: THREE.MeshStandardMaterial;
  terracottaBrick: THREE.MeshStandardMaterial;
  archConcrete: THREE.MeshStandardMaterial;
  briseSoleil: THREE.MeshStandardMaterial;
  darkAtriumGlass: THREE.MeshPhysicalMaterial;
  asphalt: THREE.MeshStandardMaterial;
  asphaltRoad: THREE.MeshStandardMaterial;
  curbStone: THREE.MeshStandardMaterial;
  foliageMap: THREE.CanvasTexture;
  foliageNormal: THREE.CanvasTexture;
  speciesFoliage: Record<TreeSpecies, THREE.MeshStandardMaterial>;
  facadeModern: THREE.MeshStandardMaterial;
  facadeBrick: THREE.MeshStandardMaterial;
  facadeGlass: THREE.MeshPhysicalMaterial;
  facadeAtelier: THREE.MeshStandardMaterial;
  facadeCivic: THREE.MeshStandardMaterial;
  facadeCafe: THREE.MeshStandardMaterial;
  roofSolar: THREE.MeshStandardMaterial;
  roofGravel: THREE.MeshStandardMaterial;
  grassLawn: THREE.MeshStandardMaterial;
  sportsTurf: THREE.MeshStandardMaterial;
  water: THREE.MeshPhysicalMaterial;
  bark: THREE.MeshStandardMaterial;
  barkPale: THREE.MeshStandardMaterial;
  lampMetal: THREE.MeshStandardMaterial;
  lampBulb: THREE.MeshStandardMaterial;
  woodBench: THREE.MeshStandardMaterial;
  setWetness: (wetness: number) => void;
  setNightFactor: (nightFactor: number) => void;
  updateWater: (dt: number) => void;
  dispose: () => void;
}

/** Deterministic fast PRNG (Mulberry32) so generated textures never drift across sessions. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function createCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable for procedural PBR generation.");
  }
  return { canvas, ctx };
}

function isDrawableImage(img: unknown): img is CanvasImageSource {
  return (
    img instanceof HTMLImageElement ||
    img instanceof HTMLCanvasElement ||
    (typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap)
  );
}

/** Compute a tangent-space normal map texture from a grayscale height canvas using Sobel gradients. */
function buildNormalFromHeight(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  clampEdge = false
): THREE.CanvasTexture {
  const size = heightCanvas.width;
  const srcCtx = heightCanvas.getContext("2d")!;
  const src = srcCtx.getImageData(0, 0, size, size).data;

  const { canvas, ctx } = createCanvas(size);
  const dstImg = ctx.createImageData(size, size);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const wx = clampEdge ? Math.max(0, Math.min(size - 1, x)) : ((x % size) + size) % size;
    const wy = clampEdge ? Math.max(0, Math.min(size - 1, y)) : ((y % size) + size) % size;
    return (src[(wy * size + wx) * 4] ?? 128) / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  ctx.putImageData(dstImg, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function wrapTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  anisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildConcreteSet(
  seed: number,
  baseRgb: [number, number, number],
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);

  ctxCol.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(148,148,148)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(208,208,208)";
  ctxR.fillRect(0, 0, size, size);

  // Subtle architectural panel grid seams & formwork tie-holes
  ctxCol.strokeStyle = "rgba(65,58,50,0.20)";
  ctxCol.lineWidth = 2;
  ctxH.strokeStyle = "rgb(90,90,90)";
  ctxH.lineWidth = 2;
  for (let i = 0; i < size; i += 64) {
    ctxCol.beginPath();
    ctxCol.moveTo(0, i);
    ctxCol.lineTo(size, i);
    ctxCol.moveTo(i, 0);
    ctxCol.lineTo(i, size);
    ctxCol.stroke();

    ctxH.beginPath();
    ctxH.moveTo(0, i);
    ctxH.lineTo(size, i);
    ctxH.moveTo(i, 0);
    ctxH.lineTo(i, size);
    ctxH.stroke();
  }

  for (let i = 0; i < 4200; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const delta = Math.floor((rand() - 0.5) * 24);
    const r = clampByte(baseRgb[0] + delta);
    const g = clampByte(baseRgb[1] + delta);
    const b = clampByte(baseRgb[2] + delta);
    ctxCol.fillStyle = `rgba(${r},${g},${b},0.45)`;
    ctxCol.fillRect(x, y, 2, 2);

    const hv = 135 + Math.floor((rand() - 0.5) * 35);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(x, y, 2, 2);

    const rv = 195 + Math.floor((rand() - 0.5) * 45);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(x, y, 3, 3);
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.4, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
  };
}

function buildBrickSet(
  seed: number,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);

  ctxCol.fillStyle = "#c7bcab";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(76,76,76)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(235,235,235)";
  ctxR.fillRect(0, 0, size, size);

  const rows = 16;
  const cols = 8;
  const rowH = size / rows;
  const colW = size / cols;

  for (let row = 0; row < rows; row++) {
    const offset = row % 2 === 0 ? 0 : colW * 0.5;
    for (let col = -1; col <= cols; col++) {
      const bx = col * colW + offset;
      const by = row * rowH;
      const shade = (rand() - 0.5) * 26;
      const r = clampByte(174 + shade);
      const g = clampByte(96 + shade * 0.65);
      const b = clampByte(72 + shade * 0.55);
      ctxCol.fillStyle = `rgb(${r},${g},${b})`;
      ctxCol.fillRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);

      const hv = Math.round(178 + (rand() - 0.5) * 32);
      ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
      ctxH.fillRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);

      const rv = Math.round(188 + (rand() - 0.5) * 32);
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);
    }
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 2.1, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
  };
}

interface FacadeRecipe {
  seed: number;
  wallRgb: [number, number, number];
  spandrelRgb: [number, number, number];
  glassTop: string;
  glassMid: string;
  glassLow: string;
  mullionColor: string;
  louverColor: string;
  windowWidthRatio: number;
  louverCount: number;
  brickCourses?: boolean;
}

/**
 * 512x512 authentic Islamabad / NUST H-12 modernist academic facade generator:
 * warm sandstone/cream plaster or terracotta brick piers, crisp precast horizontal spandrel
 * cornices with deep cast shadows, recessed dark smoked-slate architectural curtain glazing
 * (never flat neon-blue boxes), architectural vertical brise-soleil fins, subtle interior
 * shading depth, and warm dusk/night office lighting. Supports optional photographic wall overlay.
 */
function buildFacadeSet(
  recipe: FacadeRecipe,
  anisotropy: number,
  wallPhoto?: CanvasImageSource | null,
  photoBlendAlpha = 0.52
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const size = 512;
  const rand = mulberry32(recipe.seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);
  const { canvas: cE, ctx: ctxE } = createCanvas(size);

  const { wallRgb, spandrelRgb } = recipe;

  // Warm sunlit architectural plaster / masonry base
  ctxCol.fillStyle = `rgb(${wallRgb[0]},${wallRgb[1]},${wallRgb[2]})`;
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(188,188,188)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(212,212,212)";
  ctxR.fillRect(0, 0, size, size);
  ctxE.fillStyle = "#000000";
  ctxE.fillRect(0, 0, size, size);

  // Blend genuine Poly Haven 1K architectural wall photography into wall piers when loaded
  if (wallPhoto) {
    ctxCol.save();
    ctxCol.globalAlpha = photoBlendAlpha;
    ctxCol.drawImage(wallPhoto, 0, 0, size, size);
    ctxCol.restore();
    // Subtle warm Islamabad daylight unification wash so tones stay harmonious across facades
    ctxCol.fillStyle = `rgba(${wallRgb[0]},${wallRgb[1]},${wallRgb[2]},0.22)`;
    ctxCol.fillRect(0, 0, size, size);
  } else if (recipe.brickCourses) {
    // Crisp terracotta masonry bond fallback before Poly Haven red_brick_03 finishes streaming
    const rows = 32;
    const cols = 16;
    const rh = size / rows;
    const cw = size / cols;
    ctxCol.fillStyle = "rgba(196, 184, 166, 0.72)";
    ctxCol.fillRect(0, 0, size, size);
    for (let r = 0; r < rows; r++) {
      const off = r % 2 === 0 ? 0 : cw * 0.5;
      for (let c = -1; c <= cols; c++) {
        const d = (rand() - 0.5) * 24;
        ctxCol.fillStyle = `rgb(${clampByte(wallRgb[0] + d)},${clampByte(wallRgb[1] + d * 0.65)},${clampByte(wallRgb[2] + d * 0.55)})`;
        ctxCol.fillRect(c * cw + off + 1, r * rh + 1, cw - 2, rh - 2);
      }
    }
  }

  // Fine architectural mineral grain & weathering specks
  for (let i = 0; i < 4200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const d = Math.floor((rand() - 0.48) * 14);
    ctxCol.fillStyle = `rgba(${clampByte(wallRgb[0] + d)},${clampByte(wallRgb[1] + d)},${clampByte(wallRgb[2] + d)},0.24)`;
    ctxCol.fillRect(x, y, 2, 3);
    const rv = clampByte(206 + (rand() - 0.5) * 26);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(x, y, 3, 3);
  }

  // Architectural precast panel expansion seams
  ctxCol.strokeStyle = `rgba(${clampByte(wallRgb[0] - 32)},${clampByte(wallRgb[1] - 30)},${clampByte(wallRgb[2] - 28)},0.38)`;
  ctxCol.lineWidth = 1.5;
  ctxH.strokeStyle = "rgb(142,142,142)";
  ctxH.lineWidth = 2;
  for (let y = 64; y < size; y += 64) {
    ctxCol.beginPath();
    ctxCol.moveTo(0, y);
    ctxCol.lineTo(size, y);
    ctxCol.stroke();

    ctxH.beginPath();
    ctxH.moveTo(0, y);
    ctxH.lineTo(size, y);
    ctxH.stroke();
  }

  // 2 floors x 4 structural bays per 512 tile (1 tile = 13.5 m wide x 7.2 m tall)
  const floors = 2;
  const bays = 4;
  const floorH = size / floors;
  const bayW = size / bays;

  const spandrelTop = `rgb(${clampByte(spandrelRgb[0] + 12)},${clampByte(spandrelRgb[1] + 10)},${clampByte(spandrelRgb[2] + 8)})`;
  const spandrelFace = `rgb(${spandrelRgb[0]},${spandrelRgb[1]},${spandrelRgb[2]})`;
  const spandrelShadow = `rgba(38, 34, 30, 0.42)`;
  const revealDark = `rgb(${clampByte(wallRgb[0] - 58)},${clampByte(wallRgb[1] - 54)},${clampByte(wallRgb[2] - 48)})`;

  for (let fl = 0; fl < floors; fl++) {
    const fy = fl * floorH;

    // Projecting horizontal concrete spandrel & sun-hood band (classic Islamabad academic modernism)
    ctxCol.fillStyle = spandrelTop;
    ctxCol.fillRect(0, fy, size, 6);
    ctxCol.fillStyle = spandrelFace;
    ctxCol.fillRect(0, fy + 6, size, 22);
    // Deep cast shadow directly below overhanging spandrel cornice
    const dropGrad = ctxCol.createLinearGradient(0, fy + 28, 0, fy + 44);
    dropGrad.addColorStop(0, spandrelShadow);
    dropGrad.addColorStop(1, "rgba(38, 34, 30, 0.0)");
    ctxCol.fillStyle = dropGrad;
    ctxCol.fillRect(0, fy + 28, size, 16);

    ctxH.fillStyle = "rgb(250,250,250)";
    ctxH.fillRect(0, fy, size, 28);
    ctxR.fillStyle = "rgb(184,184,184)";
    ctxR.fillRect(0, fy, size, 28);

    // Lower concrete sill belt & subtle stone shadow seam
    ctxCol.fillStyle = spandrelTop;
    ctxCol.fillRect(0, fy + floorH - 26, size, 8);
    ctxCol.fillStyle = "rgba(42, 36, 30, 0.25)";
    ctxCol.fillRect(0, fy + floorH - 18, size, 4);
    ctxH.fillStyle = "rgb(226,226,226)";
    ctxH.fillRect(0, fy + floorH - 26, size, 8);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const padX = bayW * (1 - recipe.windowWidthRatio) * 0.5;
      const wx = bx + padX;
      const wy = fy + 42;
      const ww = bayW * recipe.windowWidthRatio;
      const wh = floorH - 76;

      // Projecting structural concrete pilaster fin separating bays
      ctxCol.fillStyle = spandrelTop;
      ctxCol.fillRect(bx + 1, fy + 28, 8, floorH - 54);
      ctxCol.fillStyle = "rgba(38, 34, 30, 0.22)";
      ctxCol.fillRect(bx + 9, fy + 28, 5, floorH - 54);
      ctxH.fillStyle = "rgb(234,234,234)";
      ctxH.fillRect(bx + 1, fy + 28, 8, floorH - 54);

      // Deep recessed architectural window reveal pocket
      ctxCol.fillStyle = revealDark;
      ctxCol.fillRect(wx - 7, wy - 7, ww + 14, wh + 14);
      ctxH.fillStyle = "rgb(98,98,98)";
      ctxH.fillRect(wx - 7, wy - 7, ww + 14, wh + 14);

      // Dark anodized bronze/charcoal curtain frame
      ctxCol.fillStyle = recipe.mullionColor;
      ctxCol.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      ctxH.fillStyle = "rgb(78,78,78)";
      ctxH.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      ctxR.fillStyle = "rgb(96,96,96)";
      ctxR.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // Deep recessed dark-slate architectural glazing with understated horizon bounce
      const grad = ctxCol.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0.0, recipe.glassTop);
      grad.addColorStop(0.45, recipe.glassMid);
      grad.addColorStop(0.78, recipe.glassLow);
      grad.addColorStop(1.0, recipe.glassTop);
      ctxCol.fillStyle = grad;
      ctxCol.fillRect(wx, wy, ww, wh);

      // Subtle interior architectural depth (recessed ceiling slabs & partial blinds per bay)
      const blindDrop = rand() > 0.45 ? wh * (0.18 + rand() * 0.26) : 0;
      if (blindDrop > 4) {
        ctxCol.fillStyle = "rgba(214, 206, 190, 0.14)";
        ctxCol.fillRect(wx + 2, wy + 2, ww - 4, blindDrop);
      }
      // Subtle top shadow inside glass recess
      ctxCol.fillStyle = "rgba(8, 12, 16, 0.34)";
      ctxCol.fillRect(wx, wy, ww, 14);

      // Subtle crisp diagonal glass sky highlight
      ctxCol.fillStyle = "rgba(218, 234, 245, 0.11)";
      ctxCol.beginPath();
      ctxCol.moveTo(wx, wy);
      ctxCol.lineTo(wx + ww * 0.48, wy);
      ctxCol.lineTo(wx + ww * 0.16, wy + wh);
      ctxCol.lineTo(wx, wy + wh);
      ctxCol.closePath();
      ctxCol.fill();

      // Smooth architectural glass surface (low roughness picks up live HDRI sky reflections)
      ctxH.fillStyle = "rgb(36,36,36)";
      ctxH.fillRect(wx, wy, ww, wh);
      ctxR.fillStyle = "rgb(20,20,20)";
      ctxR.fillRect(wx, wy, ww, wh);

      // Crisp vertical precast concrete brise-soleil shading fins with side shadow
      const louverStep = ww / (recipe.louverCount + 1);
      for (let lv = 1; lv <= recipe.louverCount; lv++) {
        const lx = wx + lv * louverStep - 3;
        // Shadow cast by fin onto glass
        ctxCol.fillStyle = "rgba(12, 16, 20, 0.36)";
        ctxCol.fillRect(lx + 5, wy, 4, wh);
        // Solid concrete brise-soleil fin body
        ctxCol.fillStyle = recipe.louverColor;
        ctxCol.fillRect(lx, wy - 2, 5, wh + 4);
        ctxCol.fillStyle = "rgba(255,250,242,0.28)";
        ctxCol.fillRect(lx, wy - 2, 1.5, wh + 4);

        ctxH.fillStyle = "rgb(210,210,210)";
        ctxH.fillRect(lx, wy - 2, 5, wh + 4);
        ctxR.fillStyle = "rgb(185,185,185)";
        ctxR.fillRect(lx, wy - 2, 5, wh + 4);
      }

      // Crisp anodized horizontal transom bar
      ctxCol.fillStyle = recipe.mullionColor;
      ctxCol.fillRect(wx, wy + wh * 0.34, ww, 4);
      ctxH.fillStyle = "rgb(148,148,148)";
      ctxH.fillRect(wx, wy + wh * 0.34, ww, 4);
      ctxR.fillStyle = "rgb(112,112,112)";
      ctxR.fillRect(wx, wy + wh * 0.34, ww, 4);

      // Projecting architectural sill lip
      ctxCol.fillStyle = spandrelTop;
      ctxCol.fillRect(wx - 7, wy + wh + 3, ww + 14, 7);
      ctxH.fillStyle = "rgb(238,238,238)";
      ctxH.fillRect(wx - 7, wy + wh + 3, ww + 14, 7);

      // Warm dusk/night interior room illumination (~60% of bays lit with soft interior falloff)
      if (rand() > 0.4) {
        const emGrad = ctxE.createLinearGradient(wx, wy, wx, wy + wh);
        const isWarm = rand() > 0.38;
        emGrad.addColorStop(0, isWarm ? "#ffdda0" : "#f5e8cc");
        emGrad.addColorStop(0.55, isWarm ? "#f0b76a" : "#dec9a0");
        emGrad.addColorStop(1, isWarm ? "#ba8246" : "#a8926e");
        ctxE.fillStyle = emGrad;
        ctxE.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Silhouette vertical brise-soleil fins & transom over glowing rooms
        ctxE.fillStyle = "#16120f";
        for (let lv = 1; lv <= recipe.louverCount; lv++) {
          const lx = wx + lv * louverStep - 3;
          ctxE.fillRect(lx, wy, 5, wh);
        }
        ctxE.fillRect(wx, wy + wh * 0.34, ww, 4);
      }
    }
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 2.0, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
    emissiveMap: wrapTexture(cE, true, 1, 1, anisotropy),
  };
}

function drawRoadMarkingsOverlay(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.fillStyle = "rgba(24, 26, 30, 0.22)";
  ctx.fillRect(size * 0.17, 0, size * 0.22, size);
  ctx.fillRect(size * 0.61, 0, size * 0.22, size);

  const edgeInset = Math.round(size * 0.032);
  const edgeWidth = Math.max(4, Math.round(size * 0.02));
  ctx.fillStyle = "rgba(238, 234, 224, 0.92)";
  ctx.fillRect(edgeInset, 0, edgeWidth, size);
  ctx.fillRect(size - edgeInset - edgeWidth, 0, edgeWidth, size);

  const dashW = Math.max(5, Math.round(size * 0.024));
  const dashX = Math.round(size * 0.5 - dashW * 0.5);
  ctx.fillStyle = "rgba(242, 206, 118, 0.94)";
  ctx.fillRect(dashX, Math.round(size * 0.07), dashW, Math.round(size * 0.36));
  ctx.fillRect(dashX, Math.round(size * 0.57), dashW, Math.round(size * 0.36));
}

function buildAsphaltRoadSet(
  seed: number,
  withMarkings: boolean,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = withMarkings ? 512 : 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);

  ctxCol.fillStyle = "#3c4046";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(128,128,128)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(200,200,200)";
  ctxR.fillRect(0, 0, size, size);

  ctxR.fillStyle = "rgb(166,166,166)";
  ctxR.fillRect(size * 0.17, 0, size * 0.22, size);
  ctxR.fillRect(size * 0.61, 0, size * 0.22, size);

  const specks = withMarkings ? 14000 : 6500;
  for (let i = 0; i < specks; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 46 + Math.floor(rand() * 38);
    ctxCol.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctxCol.fillRect(x, y, 2, 2);

    const hv = 100 + Math.floor(rand() * 58);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(x, y, 2, 2);
  }

  if (withMarkings) {
    drawRoadMarkingsOverlay(ctxCol, size);
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.8, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
  };
}

function buildCompositedMarkedAsphalt(
  sourceTex: THREE.Texture,
  anisotropy: number
): THREE.CanvasTexture | null {
  const img: unknown = sourceTex.image;
  if (!isDrawableImage(img)) return null;

  const size = 1024;
  const { canvas, ctx } = createCanvas(size);
  ctx.drawImage(img, 0, 0, size, size);

  ctx.fillStyle = "rgba(32, 35, 40, 0.26)";
  ctx.fillRect(0, 0, size, size);

  drawRoadMarkingsOverlay(ctx, size);
  return wrapTexture(canvas, true, 1, 1, anisotropy);
}

function buildTravertineSet(
  seed: number,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);

  ctxCol.fillStyle = "#c0b4a2";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(82,82,82)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(215,215,215)";
  ctxR.fillRect(0, 0, size, size);

  const tiles = 4;
  const step = size / tiles;
  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const shade = Math.floor((rand() - 0.5) * 16);
      const r = 218 + shade;
      const g = 208 + shade;
      const b = 192 + shade;
      ctxCol.fillStyle = `rgb(${r},${g},${b})`;
      ctxCol.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);
      ctxH.fillStyle = "rgb(185,185,185)";
      ctxH.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);
      const rv = 165 + Math.floor((rand() - 0.5) * 30);
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(tx * step + 2, ty * step + 2, step - 4, step - 4);
    }
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.5, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
  };
}

function buildGrassSet(
  seed: number,
  anisotropy: number,
  repeat = 96
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);

  ctxCol.fillStyle = "#6e8a52";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(120,120,120)";
  ctxH.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 88 + Math.floor(rand() * 38);
    const g = 118 + Math.floor(rand() * 44);
    const b = 62 + Math.floor(rand() * 26);
    ctxCol.fillStyle = `rgba(${r},${g},${b},0.62)`;
    ctxCol.fillRect(x, y, 2, 5);
    const hv = 100 + Math.floor(rand() * 75);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(x, y, 2, 4);
  }

  return {
    map: wrapTexture(cCol, true, repeat, repeat, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.2, repeat, repeat, anisotropy),
  };
}

/**
 * Dilate RGB values from opaque leaf pixels outward into transparent background pixels so GPU
 * linear filtering and mipmaps NEVER bleed black fringes onto alpha-tested botanical edges.
 */
function buildDilatedAlphaDataTexture(
  colorCanvas: HTMLCanvasElement,
  fallbackRgb: [number, number, number],
  anisotropy: number
): THREE.DataTexture {
  const size = colorCanvas.width;
  const ctx = colorCanvas.getContext("2d")!;
  const raw = ctx.getImageData(0, 0, size, size).data;
  const bufA = new Uint8Array(raw.length);
  bufA.set(raw);

  // Preserve original alpha separately; dilate RGB across 4 neighborhood passes
  const alphaOrig = new Uint8Array(size * size);
  const hasColor = new Uint8Array(size * size);
  for (let p = 0; p < size * size; p++) {
    const a = bufA[p * 4 + 3] ?? 0;
    alphaOrig[p] = a;
    if (a >= 36) {
      hasColor[p] = 1;
    }
  }

  let src = bufA;
  let dst = new Uint8Array(bufA);
  let maskSrc = hasColor;
  let maskDst = new Uint8Array(hasColor);

  for (let pass = 0; pass < 5; pass++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const p = y * size + x;
        if (maskSrc[p] === 1) continue;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let count = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= size) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            if (nx < 0 || nx >= size) continue;
            const np = ny * size + nx;
            if (maskSrc[np] === 1) {
              sumR += src[np * 4] ?? 0;
              sumG += src[np * 4 + 1] ?? 0;
              sumB += src[np * 4 + 2] ?? 0;
              count += 1;
            }
          }
        }
        if (count > 0) {
          dst[p * 4] = Math.round(sumR / count);
          dst[p * 4 + 1] = Math.round(sumG / count);
          dst[p * 4 + 2] = Math.round(sumB / count);
          maskDst[p] = 1;
        }
      }
    }
    const tmp = src;
    src = dst;
    dst = tmp;
    dst.set(src);
    const mTmp = maskSrc;
    maskSrc = maskDst;
    maskDst = mTmp;
    maskDst.set(maskSrc);
  }

  for (let p = 0; p < size * size; p++) {
    if (maskSrc[p] === 0) {
      src[p * 4] = fallbackRgb[0];
      src[p * 4 + 1] = fallbackRgb[1];
      src[p * 4 + 2] = fallbackRgb[2];
    }
    src[p * 4 + 3] = alphaOrig[p] ?? 0;
  }

  const tex = new THREE.DataTexture(src, size, size, THREE.RGBAFormat);
  tex.flipY = true;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawWoodyTwig(
  ctxCol: CanvasRenderingContext2D,
  ctxH: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  width: number,
  color: string
): void {
  ctxCol.save();
  ctxCol.strokeStyle = color;
  ctxCol.lineWidth = width;
  ctxCol.lineCap = "round";
  ctxCol.beginPath();
  ctxCol.moveTo(x0, y0);
  ctxCol.quadraticCurveTo(cx, cy, x1, y1);
  ctxCol.stroke();
  ctxCol.restore();

  ctxH.save();
  ctxH.strokeStyle = "rgb(148,148,148)";
  ctxH.lineWidth = width;
  ctxH.lineCap = "round";
  ctxH.beginPath();
  ctxH.moveTo(x0, y0);
  ctxH.quadraticCurveTo(cx, cy, x1, y1);
  ctxH.stroke();
  ctxH.restore();
}

function drawLeafBlade(
  ctxCol: CanvasRenderingContext2D,
  ctxH: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  fillBase: string,
  fillTip: string,
  veinColor: string,
  heightVal: number
): void {
  ctxCol.save();
  ctxCol.translate(x, y);
  ctxCol.rotate(angle);
  const grad = ctxCol.createLinearGradient(0, 0, length, 0);
  grad.addColorStop(0, fillBase);
  grad.addColorStop(1, fillTip);
  ctxCol.fillStyle = grad;
  ctxCol.beginPath();
  ctxCol.moveTo(0, 0);
  ctxCol.quadraticCurveTo(length * 0.38, -width, length, 0);
  ctxCol.quadraticCurveTo(length * 0.38, width, 0, 0);
  ctxCol.closePath();
  ctxCol.fill();

  ctxCol.strokeStyle = veinColor;
  ctxCol.lineWidth = Math.max(1, width * 0.14);
  ctxCol.beginPath();
  ctxCol.moveTo(length * 0.08, 0);
  ctxCol.lineTo(length * 0.86, 0);
  ctxCol.stroke();
  ctxCol.restore();

  ctxH.save();
  ctxH.translate(x, y);
  ctxH.rotate(angle);
  const hv = clampByte(heightVal);
  ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
  ctxH.beginPath();
  ctxH.moveTo(0, 0);
  ctxH.quadraticCurveTo(length * 0.38, -width, length, 0);
  ctxH.quadraticCurveTo(length * 0.38, width, 0, 0);
  ctxH.closePath();
  ctxH.fill();
  ctxH.restore();
}

function drawBauhiniaLeaf(
  ctxCol: CanvasRenderingContext2D,
  ctxH: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  radius: number,
  fillBase: string,
  fillTip: string,
  heightVal: number
): void {
  // Distinctive twin-lobed Kachnar (Bauhinia variegata) leaf silhouette
  for (const lobeSign of [-1, 1]) {
    drawLeafBlade(
      ctxCol,
      ctxH,
      x,
      y,
      angle + lobeSign * 0.42,
      radius * 1.05,
      radius * 0.56,
      fillBase,
      fillTip,
      "rgba(155, 198, 122, 0.38)",
      heightVal
    );
  }
}

function drawFivePetalBlossom(
  ctxCol: CanvasRenderingContext2D,
  ctxH: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  petalOuter: string,
  petalInner: string,
  centerColor: string,
  heightVal: number
): void {
  ctxCol.save();
  ctxCol.translate(cx, cy);
  ctxCol.rotate(rot);
  for (let p = 0; p < 5; p++) {
    const a = (p / 5) * Math.PI * 2;
    ctxCol.save();
    ctxCol.rotate(a);
    const grad = ctxCol.createLinearGradient(0, 0, radius, 0);
    grad.addColorStop(0, petalInner);
    grad.addColorStop(1, petalOuter);
    ctxCol.fillStyle = grad;
    ctxCol.beginPath();
    ctxCol.ellipse(radius * 0.56, 0, radius * 0.52, radius * 0.34, 0, 0, Math.PI * 2);
    ctxCol.fill();
    ctxCol.restore();
  }
  ctxCol.fillStyle = centerColor;
  ctxCol.beginPath();
  ctxCol.arc(0, 0, radius * 0.2, 0, Math.PI * 2);
  ctxCol.fill();
  ctxCol.restore();

  ctxH.save();
  ctxH.translate(cx, cy);
  const hv = clampByte(heightVal);
  ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
  ctxH.beginPath();
  ctxH.arc(0, 0, radius * 0.92, 0, Math.PI * 2);
  ctxH.fill();
  ctxH.restore();
}

/**
 * Generate crisp 512x512 alpha-masked botanical branch-spray albedo + Sobel normal map
 * tailored to each of the 5 authentic Islamabad / NUST H-12 campus tree species.
 */
function buildSpeciesBotanicalMaps(
  species: TreeSpecies,
  anisotropy: number
): { map: THREE.DataTexture; normalMap: THREE.CanvasTexture } {
  const size = 512;
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);

  ctxCol.clearRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(112,112,112)";
  ctxH.fillRect(0, 0, size, size);

  const seedMap: Record<TreeSpecies, number> = {
    chir_pine: 9101,
    eucalyptus: 9202,
    amaltas: 9303,
    kachnar: 9404,
    olive_shade: 9505,
  };
  const fallbackRgbMap: Record<TreeSpecies, [number, number, number]> = {
    chir_pine: [62, 102, 56],
    eucalyptus: [92, 130, 102],
    amaltas: [176, 162, 56],
    kachnar: [110, 128, 86],
    olive_shade: [74, 110, 58],
  };

  const rand = mulberry32(seedMap[species]);

  // 1. Woody branching twig skeleton radiating upward & outward from lower center (margin-safe)
  const twigColor =
    species === "eucalyptus"
      ? "#7d6452"
      : species === "chir_pine"
        ? "#5c4330"
        : "#5b4634";
  drawWoodyTwig(ctxCol, ctxH, 256, 476, 254, 340, 256, 108, 10, twigColor);
  const subBranches: ReadonlyArray<[number, number, number, number, number, number, number]> = [
    [256, 412, 178, 362, 102, 294, 6.5],
    [256, 404, 334, 356, 412, 286, 6.5],
    [256, 318, 174, 254, 88, 184, 5.5],
    [256, 310, 338, 248, 424, 178, 5.5],
    [256, 224, 198, 164, 138, 98, 4.5],
    [256, 218, 316, 158, 376, 96, 4.5],
  ];
  for (const [x0, y0, cx, cy, x1, y1, w] of subBranches) {
    drawWoodyTwig(ctxCol, ctxH, x0, y0, cx, cy, x1, y1, w, twigColor);
  }

  if (species === "chir_pine") {
    // Feathery whorls of Margalla Chir Pine long needle fascicles
    const tuftAnchors: Array<[number, number, number]> = [];
    for (let i = 0; i < 42; i++) {
      const t = i / 41;
      const ringAngle = i * 2.39996; // Golden-angle phyllotaxis
      const rad = 28 + Math.sqrt(t) * 182;
      const ax = 256 + Math.cos(ringAngle) * rad * 0.94;
      const ay = 266 + Math.sin(ringAngle) * rad * 0.88 - 10;
      if (ax < 58 || ax > 454 || ay < 58 || ay > 448) continue;
      tuftAnchors.push([ax, ay, 48 + rand() * 32]);
    }
    // Back layer (deeper shadow needles) then sunlit upper needles
    for (let layer = 0; layer < 2; layer++) {
      for (const [ax, ay, rLen] of tuftAnchors) {
        const needleCount = layer === 0 ? 18 : 16;
        for (let n = 0; n < needleCount; n++) {
          const ang = (n / needleCount) * Math.PI * 2 + (rand() - 0.5) * 0.28;
          const len = rLen * (0.65 + rand() * 0.45);
          const nx = ax + Math.cos(ang) * len;
          const ny = ay + Math.sin(ang) * len;
          const baseCol = layer === 0 ? "#244729" : "#3a6936";
          const tipCol = layer === 0 ? "#3c6838" : "#6b994c";
          const grad = ctxCol.createLinearGradient(ax, ay, nx, ny);
          grad.addColorStop(0, baseCol);
          grad.addColorStop(1, tipCol);
          ctxCol.strokeStyle = grad;
          ctxCol.lineWidth = layer === 0 ? 4.4 : 3.2;
          ctxCol.lineCap = "round";
          ctxCol.beginPath();
          ctxCol.moveTo(ax, ay);
          ctxCol.lineTo(nx, ny);
          ctxCol.stroke();

          const hv = layer === 0 ? 148 : 210;
          ctxH.strokeStyle = `rgb(${hv},${hv},${hv})`;
          ctxH.lineWidth = 3.6;
          ctxH.beginPath();
          ctxH.moveTo(ax, ay);
          ctxH.lineTo(nx, ny);
          ctxH.stroke();
        }
      }
    }
  } else if (species === "eucalyptus") {
    // Silvery-sage arching lance leaves hanging gracefully in weeping clusters
    for (let i = 0; i < 165; i++) {
      const t = i / 164;
      const phi = i * 2.39996;
      const rad = 18 + Math.sqrt(t) * 195;
      const lx = 256 + Math.cos(phi) * rad * 0.92;
      const ly = 248 + Math.sin(phi) * rad * 0.92;
      if (lx < 48 || lx > 464 || ly < 46 || ly > 452) continue;

      // Drooping orientation biased slightly downward + outward from center
      const outAng = Math.atan2(ly - 220, lx - 256);
      const droopAng = Math.PI * 0.5 + (outAng - Math.PI * 0.5) * 0.48 + (rand() - 0.5) * 0.7;
      const len = 34 + rand() * 30;
      const wid = 7.5 + rand() * 5.0;
      const isSilver = rand() > 0.48;
      const base = isSilver ? "#4d755c" : "#3a6045";
      const tip = isSilver ? "#8cb096" : "#6d9674";
      drawLeafBlade(
        ctxCol,
        ctxH,
        lx,
        ly,
        droopAng,
        len,
        wid,
        base,
        tip,
        "rgba(205, 224, 206, 0.42)",
        142 + t * 88
      );
    }
  } else if (species === "amaltas") {
    // Rich green pinnate leaflets behind cascading golden-yellow Amaltas flower showers
    for (let i = 0; i < 135; i++) {
      const t = i / 134;
      const phi = i * 2.39996;
      const rad = 16 + Math.sqrt(t) * 188;
      const lx = 256 + Math.cos(phi) * rad * 0.95;
      const ly = 236 + Math.sin(phi) * rad * 0.85;
      if (lx < 50 || lx > 462 || ly < 48 || ly > 432) continue;
      const ang = Math.atan2(ly - 270, lx - 256) + (rand() - 0.5) * 0.9;
      drawLeafBlade(
        ctxCol,
        ctxH,
        lx,
        ly,
        ang,
        30 + rand() * 20,
        10.5 + rand() * 5,
        "#36642f",
        "#689947",
        "rgba(176, 212, 126, 0.35)",
        136 + t * 64
      );
    }
    // 10 lush pendulous golden Amaltas racemes hanging across the spray
    const racemeTops: ReadonlyArray<[number, number, number]> = [
      [136, 152, 155],
      [190, 114, 185],
      [256, 98, 210],
      [322, 116, 185],
      [376, 158, 150],
      [112, 236, 145],
      [172, 228, 165],
      [252, 220, 180],
      [338, 226, 165],
      [396, 240, 138],
    ];
    for (const [rx, ry, dropLen] of racemeTops) {
      drawWoodyTwig(ctxCol, ctxH, rx, ry, rx + (rand() - 0.5) * 12, ry + dropLen * 0.5, rx, ry + dropLen, 2.6, "#697a3a");
      const blossoms = 12;
      for (let b = 0; b < blossoms; b++) {
        const u = b / (blossoms - 1);
        const bx = rx + (rand() - 0.5) * (24 * (1 - u * 0.45));
        const by = ry + u * dropLen;
        const br = (11 + rand() * 5) * (1.05 - u * 0.36);
        drawFivePetalBlossom(
          ctxCol,
          ctxH,
          bx,
          by,
          br,
          rand() * Math.PI * 2,
          u > 0.72 ? "#e5a61a" : "#ffe05c",
          "#cf8c12",
          "#8a5308",
          208 + (1 - u) * 32
        );
      }
    }
  } else if (species === "kachnar") {
    // Lush twin-lobed Kachnar leaves paired with Islamabad spring orchid-pink blossoms
    for (let i = 0; i < 110; i++) {
      const t = i / 109;
      const phi = i * 2.39996;
      const rad = 16 + Math.sqrt(t) * 184;
      const lx = 256 + Math.cos(phi) * rad * 0.94;
      const ly = 252 + Math.sin(phi) * rad * 0.9;
      if (lx < 54 || lx > 458 || ly < 52 || ly > 448) continue;
      const ang = Math.atan2(ly - 270, lx - 256) + (rand() - 0.5) * 0.85;
      drawBauhiniaLeaf(
        ctxCol,
        ctxH,
        lx,
        ly,
        ang,
        21 + rand() * 11,
        "#325d32",
        "#5e8f4b",
        142 + t * 66
      );
    }
    // 26 crisp orchid-pink & blush-rose 5-petal Kachnar blooms clustered toward outer tips
    for (let b = 0; b < 26; b++) {
      const phi = b * 2.39996 + 0.7;
      const rad = 36 + Math.sqrt((b + 1) / 26) * 164;
      const bx = 256 + Math.cos(phi) * rad * 0.92;
      const by = 248 + Math.sin(phi) * rad * 0.88;
      if (bx < 62 || bx > 450 || by < 62 || by > 438) continue;
      const isDeepRose = b % 3 === 0;
      drawFivePetalBlossom(
        ctxCol,
        ctxH,
        bx,
        by,
        14 + rand() * 7,
        rand() * Math.PI * 2,
        isDeepRose ? "#e686aa" : "#f7c2d6",
        isDeepRose ? "#a63964" : "#cf668e",
        "#f7e186",
        220
      );
    }
  } else {
    // `olive_shade`: Dense layered Potohar Mediterranean olive & shade canopy rosettes
    for (let i = 0; i < 210; i++) {
      const t = i / 209;
      const phi = i * 2.39996;
      const rad = 14 + Math.sqrt(t) * 194;
      const lx = 256 + Math.cos(phi) * rad * 0.95;
      const ly = 252 + Math.sin(phi) * rad * 0.91;
      if (lx < 46 || lx > 466 || ly < 46 || ly > 452) continue;
      const ang = Math.atan2(ly - 270, lx - 256) + (rand() - 0.5) * 1.1;
      const paletteRoll = rand();
      const base = paletteRoll < 0.34 ? "#2e4e2a" : paletteRoll < 0.7 ? "#416836" : "#567844";
      const tip = paletteRoll < 0.34 ? "#4b713d" : paletteRoll < 0.7 ? "#6e944e" : "#89a566";
      drawLeafBlade(
        ctxCol,
        ctxH,
        lx,
        ly,
        ang,
        24 + rand() * 18,
        10 + rand() * 6,
        base,
        tip,
        "rgba(195, 214, 165, 0.32)",
        134 + t * 92
      );
    }
  }

  return {
    map: buildDilatedAlphaDataTexture(cCol, fallbackRgbMap[species], anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.45, 1, 1, anisotropy, true),
  };
}

function buildWaterNormal(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const img = ctxH.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const w =
        Math.sin(u * 4 + v * 2) * 0.35 +
        Math.cos(u * 3 - v * 5) * 0.3 +
        Math.sin(u * 8 + v * 6) * 0.2 +
        Math.cos(v * 9 - u * 2) * 0.15;
      const val = Math.round((w * 0.5 + 0.5) * 255);
      const idx = (y * size + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  ctxH.putImageData(img, 0, 0);
  return buildNormalFromHeight(cH, 1.6, 6, 6, anisotropy);
}

function buildSolarRoofTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createCanvas(size);
  ctx.fillStyle = "#1c2d45";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "#a8bdd2";
  ctx.lineWidth = 3;
  for (let x = 0; x <= size; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  for (let y = 0; y <= size; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  return wrapTexture(canvas, true, 4, 4, anisotropy);
}

function cloneForBundle(
  tex: THREE.Texture | null,
  trackTex: <T extends THREE.Texture>(t: T) => T
): THREE.Texture | null {
  if (!tex) return null;
  const copy = tex.clone();
  copy.needsUpdate = true;
  return trackTex(copy);
}

export function createProceduralPbrBundle(maxAnisotropy = 8): PbrMaterialBundle {
  const anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  const trackedTextures: THREE.Texture[] = [];
  const trackedMaterials: THREE.Material[] = [];
  let disposed = false;
  let currentWetness = 0;

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    trackedTextures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMaterials.push(m);
    return m;
  };

  const conc = buildConcreteSet(101, [218, 210, 198], anisotropy);
  const concDark = buildConcreteSet(102, [144, 140, 134], anisotropy);
  const plasterSet = buildConcreteSet(108, [232, 223, 208], anisotropy);
  const sandstoneSet = buildTravertineSet(114, anisotropy);
  const brickSet = buildBrickSet(203, anisotropy);
  const travSet = buildTravertineSet(304, anisotropy);
  const travPlazaSet = buildTravertineSet(309, anisotropy);
  travPlazaSet.map.repeat.set(16, 16);
  travPlazaSet.normalMap.repeat.set(16, 16);
  travPlazaSet.roughnessMap.repeat.set(16, 16);
  const asphaltPlain = buildAsphaltRoadSet(405, false, anisotropy);
  const asphaltMarked = buildAsphaltRoadSet(406, true, anisotropy);
  const grassSet = buildGrassSet(507, anisotropy, 96);
  const foliageSet = buildGrassSet(519, anisotropy, 3);
  const waterNormal = trackTex(buildWaterNormal(anisotropy));
  const solarTex = trackTex(buildSolarRoofTexture(anisotropy));

  // Authentic NUST H-12 Islamabad modernist facade recipes (recessed dark smoked glazing + brise-soleil fins)
  const facadeRecipes = {
    modern: {
      seed: 601,
      wallRgb: [228, 219, 204] as [number, number, number],
      spandrelRgb: [214, 205, 190] as [number, number, number],
      glassTop: "#1f2e38",
      glassMid: "#2c404d",
      glassLow: "#425968",
      mullionColor: "#32373d",
      louverColor: "#cdc2ae",
      windowWidthRatio: 0.66,
      louverCount: 3,
    },
    brick: {
      seed: 602,
      wallRgb: [182, 108, 82] as [number, number, number],
      spandrelRgb: [218, 208, 192] as [number, number, number],
      glassTop: "#1d2a33",
      glassMid: "#2a3c47",
      glassLow: "#3d5360",
      mullionColor: "#332e2a",
      louverColor: "#c8b9a3",
      windowWidthRatio: 0.58,
      louverCount: 2,
      brickCourses: true,
    },
    glass: {
      seed: 603,
      wallRgb: [222, 216, 205] as [number, number, number],
      spandrelRgb: [204, 198, 188] as [number, number, number],
      glassTop: "#1c2d3a",
      glassMid: "#2c4557",
      glassLow: "#48687d",
      mullionColor: "#283038",
      louverColor: "#bcb6aa",
      windowWidthRatio: 0.82,
      louverCount: 4,
    },
    atelier: {
      seed: 604,
      wallRgb: [212, 200, 182] as [number, number, number],
      spandrelRgb: [184, 174, 160] as [number, number, number],
      glassTop: "#202d34",
      glassMid: "#2e414a",
      glassLow: "#445c66",
      mullionColor: "#34302c",
      louverColor: "#baa992",
      windowWidthRatio: 0.72,
      louverCount: 3,
    },
    civic: {
      seed: 605,
      wallRgb: [236, 228, 214] as [number, number, number],
      spandrelRgb: [224, 214, 196] as [number, number, number],
      glassTop: "#1e2c36",
      glassMid: "#2b3f4c",
      glassLow: "#415969",
      mullionColor: "#3b352d",
      louverColor: "#d6cab5",
      windowWidthRatio: 0.62,
      louverCount: 3,
    },
    cafe: {
      seed: 606,
      wallRgb: [222, 198, 168] as [number, number, number],
      spandrelRgb: [204, 184, 158] as [number, number, number],
      glassTop: "#243033",
      glassMid: "#34464b",
      glassLow: "#4c6266",
      mullionColor: "#3a322a",
      louverColor: "#c5a986",
      windowWidthRatio: 0.76,
      louverCount: 2,
    },
  };

  const fMod = buildFacadeSet(facadeRecipes.modern, anisotropy);
  const fBrick = buildFacadeSet(facadeRecipes.brick, anisotropy);
  const fGlass = buildFacadeSet(facadeRecipes.glass, anisotropy);
  const fAtelier = buildFacadeSet(facadeRecipes.atelier, anisotropy);
  const fCivic = buildFacadeSet(facadeRecipes.civic, anisotropy);
  const fCafe = buildFacadeSet(facadeRecipes.cafe, anisotropy);

  for (const s of [
    conc,
    concDark,
    plasterSet,
    sandstoneSet,
    brickSet,
    travSet,
    travPlazaSet,
    asphaltPlain,
    asphaltMarked,
  ]) {
    trackTex(s.map);
    trackTex(s.normalMap);
    trackTex(s.roughnessMap);
  }
  for (const f of [fMod, fBrick, fGlass, fAtelier, fCivic, fCafe]) {
    trackTex(f.map);
    trackTex(f.normalMap);
    trackTex(f.roughnessMap);
    trackTex(f.emissiveMap);
  }
  trackTex(grassSet.map);
  trackTex(grassSet.normalMap);
  trackTex(foliageSet.map);
  trackTex(foliageSet.normalMap);

  // Build crisp 512x512 alpha-masked botanical foliage materials for all 5 Islamabad tree species
  const speciesList: readonly TreeSpecies[] = [
    "chir_pine",
    "eucalyptus",
    "amaltas",
    "kachnar",
    "olive_shade",
  ];
  const speciesFoliage = {} as Record<TreeSpecies, THREE.MeshStandardMaterial>;
  for (const sp of speciesList) {
    const maps = buildSpeciesBotanicalMaps(sp, anisotropy);
    trackTex(maps.map);
    trackTex(maps.normalMap);
    speciesFoliage[sp] = trackMat(
      new THREE.MeshStandardMaterial({
        map: maps.map,
        normalMap: maps.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: sp === "eucalyptus" ? 0.68 : sp === "amaltas" ? 0.78 : 0.74,
        metalness: 0.0,
      })
    );
  }

  const concrete = trackMat(
    new THREE.MeshStandardMaterial({
      map: conc.map,
      normalMap: conc.normalMap,
      roughnessMap: conc.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
    })
  );

  const concreteDark = trackMat(
    new THREE.MeshStandardMaterial({
      map: concDark.map,
      normalMap: concDark.normalMap,
      roughnessMap: concDark.roughnessMap,
      roughness: 0.9,
      metalness: 0.06,
    })
  );

  const plasterWarm = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#f2ebe0",
      map: plasterSet.map,
      normalMap: plasterSet.normalMap,
      roughnessMap: plasterSet.roughnessMap,
      roughness: 0.88,
      metalness: 0.02,
    })
  );

  const sandstoneMasonry = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#e8dac4",
      map: sandstoneSet.map,
      normalMap: sandstoneSet.normalMap,
      roughnessMap: sandstoneSet.roughnessMap,
      roughness: 0.9,
      metalness: 0.02,
    })
  );

  const terracottaBrick = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#ede0d6",
      map: brickSet.map,
      normalMap: brickSet.normalMap,
      roughnessMap: brickSet.roughnessMap,
      roughness: 0.89,
      metalness: 0.03,
    })
  );

  const archConcrete = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#e6e0d6",
      map: conc.map,
      normalMap: conc.normalMap,
      roughnessMap: conc.roughnessMap,
      roughness: 0.86,
      metalness: 0.04,
    })
  );

  const briseSoleil = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#dfd4c2",
      map: plasterSet.map,
      normalMap: plasterSet.normalMap,
      roughnessMap: plasterSet.roughnessMap,
      roughness: 0.84,
      metalness: 0.03,
    })
  );

  const darkAtriumGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: "#223644",
      emissive: new THREE.Color("#f5cb86"),
      emissiveIntensity: 0.0,
      roughness: 0.14,
      metalness: 0.24,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    })
  );

  const brick = trackMat(
    new THREE.MeshStandardMaterial({
      map: brickSet.map,
      normalMap: brickSet.normalMap,
      roughnessMap: brickSet.roughnessMap,
      roughness: 0.9,
      metalness: 0.04,
    })
  );

  const travertine = trackMat(
    new THREE.MeshStandardMaterial({
      map: travSet.map,
      normalMap: travSet.normalMap,
      roughnessMap: travSet.roughnessMap,
      roughness: 0.84,
      metalness: 0.04,
    })
  );

  const travertinePlaza = trackMat(
    new THREE.MeshStandardMaterial({
      map: travPlazaSet.map,
      normalMap: travPlazaSet.normalMap,
      roughnessMap: travPlazaSet.roughnessMap,
      roughness: 0.82,
      metalness: 0.04,
    })
  );

  const asphalt = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltPlain.map,
      normalMap: asphaltPlain.normalMap,
      roughnessMap: asphaltPlain.roughnessMap,
      roughness: 0.94,
      metalness: 0.05,
    })
  );

  const asphaltRoad = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltMarked.map,
      normalMap: asphaltMarked.normalMap,
      roughnessMap: asphaltMarked.roughnessMap,
      roughness: 0.92,
      metalness: 0.05,
    })
  );

  const curbStone = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#d4ccc0",
      roughness: 0.86,
      metalness: 0.03,
    })
  );

  const facadeModern = trackMat(
    new THREE.MeshStandardMaterial({
      map: fMod.map,
      normalMap: fMod.normalMap,
      roughnessMap: fMod.roughnessMap,
      emissive: new THREE.Color("#ffd89e"),
      emissiveMap: fMod.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.76,
      metalness: 0.1,
    })
  );

  const facadeBrick = trackMat(
    new THREE.MeshStandardMaterial({
      map: fBrick.map,
      normalMap: fBrick.normalMap,
      roughnessMap: fBrick.roughnessMap,
      emissive: new THREE.Color("#ffd08c"),
      emissiveMap: fBrick.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.8,
      metalness: 0.07,
    })
  );

  const facadeGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: fGlass.map,
      normalMap: fGlass.normalMap,
      roughnessMap: fGlass.roughnessMap,
      emissive: new THREE.Color("#ffe4b2"),
      emissiveMap: fGlass.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.34,
      metalness: 0.24,
      clearcoat: 0.72,
      clearcoatRoughness: 0.14,
    })
  );

  const facadeAtelier = trackMat(
    new THREE.MeshStandardMaterial({
      map: fAtelier.map,
      normalMap: fAtelier.normalMap,
      roughnessMap: fAtelier.roughnessMap,
      emissive: new THREE.Color("#ffd99c"),
      emissiveMap: fAtelier.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.78,
      metalness: 0.08,
    })
  );

  const facadeCivic = trackMat(
    new THREE.MeshStandardMaterial({
      map: fCivic.map,
      normalMap: fCivic.normalMap,
      roughnessMap: fCivic.roughnessMap,
      emissive: new THREE.Color("#ffe2b0"),
      emissiveMap: fCivic.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.74,
      metalness: 0.08,
    })
  );

  const facadeCafe = trackMat(
    new THREE.MeshStandardMaterial({
      map: fCafe.map,
      normalMap: fCafe.normalMap,
      roughnessMap: fCafe.roughnessMap,
      emissive: new THREE.Color("#ffd084"),
      emissiveMap: fCafe.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.72,
      metalness: 0.08,
    })
  );

  const roofSolar = trackMat(
    new THREE.MeshStandardMaterial({
      map: solarTex,
      roughness: 0.24,
      metalness: 0.68,
    })
  );

  const roofGravel = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#9a958c",
      roughness: 0.94,
      metalness: 0.04,
    })
  );

  const grassLawn = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color("#b4c49f"),
      map: grassSet.map,
      normalMap: grassSet.normalMap,
      roughness: 0.94,
      metalness: 0.0,
      vertexColors: true,
    })
  );

  const sportsTurf = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#4a823f",
      roughness: 0.88,
      metalness: 0.0,
    })
  );

  const water = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: "#22586e",
      normalMap: waterNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.08,
      metalness: 0.18,
      clearcoat: 0.92,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.9,
    })
  );

  const bark = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#6b5542",
      roughness: 0.95,
      metalness: 0.0,
    })
  );

  const barkPale = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#b8ac99",
      roughness: 0.9,
      metalness: 0.0,
    })
  );

  const lampMetal = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#363d45",
      roughness: 0.4,
      metalness: 0.78,
    })
  );

  const lampBulb = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#f7e6c4",
      emissive: new THREE.Color("#ffb857"),
      emissiveIntensity: 0.15,
      roughness: 0.2,
    })
  );

  const woodBench = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#8a6242",
      roughness: 0.78,
      metalness: 0.04,
    })
  );

  const emissiveFacades = [
    facadeModern,
    facadeBrick,
    facadeGlass,
    facadeAtelier,
    facadeCivic,
    facadeCafe,
  ];

  const applyWetnessState = (wetness: number): void => {
    const w = Math.max(0, Math.min(1, wetness));
    asphaltRoad.roughness = 0.94 - w * 0.68;
    asphaltRoad.metalness = 0.05 + w * 0.24;
    asphalt.roughness = 0.96 - w * 0.68;
    asphalt.metalness = 0.05 + w * 0.22;
    travertine.roughness = 0.86 - w * 0.56;
    travertinePlaza.roughness = 0.84 - w * 0.54;
    sandstoneMasonry.roughness = 0.9 - w * 0.36;
    plasterWarm.roughness = 0.88 - w * 0.24;
  };

  const applyPbrSetToMaterial = (
    mat: THREE.MeshStandardMaterial,
    set: PbrTextureSet,
    colorHex?: string
  ): void => {
    if (disposed) return;
    let changed = false;

    const mapClone = cloneForBundle(set.map, trackTex);
    const norClone = cloneForBundle(set.normalMap, trackTex);
    const roughClone = cloneForBundle(set.roughnessMap, trackTex);

    if (mapClone) {
      mat.map = mapClone;
      changed = true;
    }
    if (norClone) {
      mat.normalMap = norClone;
      changed = true;
    }
    if (roughClone) {
      mat.roughnessMap = roughClone;
      changed = true;
    }
    if (colorHex && mapClone) {
      mat.color.set(colorHex);
    }
    if (changed) {
      mat.needsUpdate = true;
    }
  };

  const upgradeFacadeWithWallPhoto = (
    mat: THREE.MeshStandardMaterial,
    recipe: FacadeRecipe,
    tex: THREE.Texture | null,
    blendAlpha: number
  ): void => {
    if (disposed || !tex) return;
    const img: unknown = tex.image;
    if (!isDrawableImage(img)) return;
    const next = buildFacadeSet(recipe, anisotropy, img, blendAlpha);
    trackTex(next.map);
    trackTex(next.normalMap);
    trackTex(next.roughnessMap);
    trackTex(next.emissiveMap);
    mat.map = next.map;
    mat.normalMap = next.normalMap;
    mat.roughnessMap = next.roughnessMap;
    mat.emissiveMap = next.emissiveMap;
    mat.needsUpdate = true;
  };

  // Non-blocking progressive upgrade with verified Poly Haven 1K CC0 PBR textures in browser environments
  if (typeof window !== "undefined") {
    void loadPbrTextureSet("grass_ground", 96, 96, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(grassLawn, set, "#b4c49f");
      grassLawn.roughness = 0.94;
    });

    void loadPbrTextureSet("asphalt_02", 1, 1, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(asphalt, set, "#d4d8de");

      let roadChanged = false;
      if (set.map) {
        const composited = buildCompositedMarkedAsphalt(set.map, anisotropy);
        if (composited) {
          asphaltRoad.map = trackTex(composited);
          roadChanged = true;
        }
      }
      const norClone = cloneForBundle(set.normalMap, trackTex);
      const roughClone = cloneForBundle(set.roughnessMap, trackTex);
      if (norClone) {
        asphaltRoad.normalMap = norClone;
        roadChanged = true;
      }
      if (roughClone) {
        asphaltRoad.roughnessMap = roughClone;
        roadChanged = true;
      }
      if (roadChanged) {
        asphaltRoad.needsUpdate = true;
      }
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("concrete_pavers_02", 1, 1, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(travertine, set, "#f7efe2");
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("concrete_pavers_02", 16, 16, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(travertinePlaza, set, "#f7efe2");
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("brushed_concrete_04", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(concrete, set, "#eee8de");
      applyPbrSetToMaterial(concreteDark, set, "#96928b");
    });

    void loadPbrTextureSet("brick_wall_005", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(brick, set, "#f2e7e0");
    });

    void loadPbrTextureSet("bark_brown_01", 1, 3, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(bark, set, "#e6dcd2");
      bark.roughness = 0.96;
      applyPbrSetToMaterial(barkPale, set, "#e5ddd0");
      barkPale.roughness = 0.9;
    });

    // Newly downloaded Poly Haven 1K NUST H-12 architectural PBR materials
    void loadPbrTextureSet("polyhaven/beige_wall_001", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(plasterWarm, set, "#f5eee2");
      applyPbrSetToMaterial(briseSoleil, set, "#e6dbc8");
      upgradeFacadeWithWallPhoto(facadeModern, facadeRecipes.modern, set.map, 0.52);
      upgradeFacadeWithWallPhoto(facadeCivic, facadeRecipes.civic, set.map, 0.48);
      upgradeFacadeWithWallPhoto(facadeCafe, facadeRecipes.cafe, set.map, 0.44);
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("polyhaven/sandstone_blocks_05", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(sandstoneMasonry, set, "#f2e6d4");
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("polyhaven/red_brick_03", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(terracottaBrick, set, "#f4e8e2");
      upgradeFacadeWithWallPhoto(facadeBrick, facadeRecipes.brick, set.map, 0.68);
    });

    void loadPbrTextureSet("polyhaven/concrete_wall_006", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(archConcrete, set, "#e8e3da");
      upgradeFacadeWithWallPhoto(facadeAtelier, facadeRecipes.atelier, set.map, 0.56);
      upgradeFacadeWithWallPhoto(facadeGlass, facadeRecipes.glass, set.map, 0.44);
    });
  }

  return {
    concrete,
    concreteDark,
    brick,
    travertine,
    travertinePlaza,
    plasterWarm,
    sandstoneMasonry,
    terracottaBrick,
    archConcrete,
    briseSoleil,
    darkAtriumGlass,
    asphalt,
    asphaltRoad,
    curbStone,
    foliageMap: foliageSet.map,
    foliageNormal: foliageSet.normalMap,
    speciesFoliage,
    facadeModern,
    facadeBrick,
    facadeGlass,
    facadeAtelier,
    facadeCivic,
    facadeCafe,
    roofSolar,
    roofGravel,
    grassLawn,
    sportsTurf,
    water,
    bark,
    barkPale,
    lampMetal,
    lampBulb,
    woodBench,
    setWetness(wetness: number) {
      currentWetness = wetness;
      applyWetnessState(wetness);
    },
    setNightFactor(nightFactor: number) {
      const n = Math.max(0, Math.min(1, nightFactor));
      const intensity = n * 1.18;
      for (const m of emissiveFacades) {
        m.emissiveIntensity = intensity;
      }
      darkAtriumGlass.emissiveIntensity = n * 0.42;
      lampBulb.emissiveIntensity = 0.14 + n * 2.85;
    },
    updateWater(dt: number) {
      waterNormal.offset.x = (waterNormal.offset.x + dt * 0.035) % 1;
      waterNormal.offset.y = (waterNormal.offset.y + dt * 0.022) % 1;
    },
    dispose() {
      disposed = true;
      for (const m of trackedMaterials) {
        m.dispose();
      }
      for (const t of trackedTextures) {
        t.dispose();
      }
    },
  };
}
