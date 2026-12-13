import * as THREE from "three";
import { loadPbrTextureSet, type PbrTextureSet } from "../assets/AssetLoader";

export interface PbrMaterialBundle {
  concrete: THREE.MeshStandardMaterial;
  concreteDark: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  travertine: THREE.MeshStandardMaterial;
  travertinePlaza: THREE.MeshStandardMaterial;
  asphalt: THREE.MeshStandardMaterial;
  asphaltRoad: THREE.MeshStandardMaterial;
  curbStone: THREE.MeshStandardMaterial;
  foliageMap: THREE.CanvasTexture;
  foliageNormal: THREE.CanvasTexture;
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

/** Compute a tangent-space normal map texture from a grayscale height canvas using Sobel gradients. */
function buildNormalFromHeight(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  anisotropy: number
): THREE.CanvasTexture {
  const size = heightCanvas.width;
  const srcCtx = heightCanvas.getContext("2d")!;
  const src = srcCtx.getImageData(0, 0, size, size).data;

  const { canvas, ctx } = createCanvas(size);
  const dstImg = ctx.createImageData(size, size);
  const dst = dstImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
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
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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

  // Fine mineral grain & weathering specks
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

  // Warm sand mortar base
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
      const r = clampByte(184 + shade);
      const g = clampByte(116 + shade * 0.7);
      const b = clampByte(88 + shade * 0.6);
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

/**
 * 512x512 crisp bright Islamabad/Potohar architectural facade generator with warm sunlit plaster/terracotta,
 * sky-reflecting tinted curtain glazing, recessed vertical sun-louvers (brise-soleil), warm shadow-readable
 * reveals, and glowing dusk/night interior windows.
 */
function buildFacadeSet(
  seed: number,
  wallRgb: [number, number, number],
  windowSkyTop: string,
  windowMidTint: string,
  windowHorizonReflect: string,
  mullionColor: string,
  louverColor: string,
  windowWidthRatio: number,
  anisotropy: number
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const size = 512;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);
  const { canvas: cE, ctx: ctxE } = createCanvas(size);

  // Warm sunlit architectural plaster/stone base
  ctxCol.fillStyle = `rgb(${wallRgb[0]},${wallRgb[1]},${wallRgb[2]})`;
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(186,186,186)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(206,206,206)";
  ctxR.fillRect(0, 0, size, size);
  ctxE.fillStyle = "#000000";
  ctxE.fillRect(0, 0, size, size);

  // Subtle troweled plaster / precast mineral texture (warm, never muddy)
  for (let i = 0; i < 4800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const d = Math.floor((rand() - 0.45) * 16);
    ctxCol.fillStyle = `rgba(${clampByte(wallRgb[0] + d)},${clampByte(wallRgb[1] + d)},${clampByte(wallRgb[2] + d)},0.34)`;
    ctxCol.fillRect(x, y, 2, 3);
    const rv = clampByte(202 + (rand() - 0.5) * 28);
    ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
    ctxR.fillRect(x, y, 3, 3);
  }

  // Architectural stone panel expansion joints
  ctxCol.strokeStyle = `rgba(${clampByte(wallRgb[0] - 26)},${clampByte(wallRgb[1] - 24)},${clampByte(wallRgb[2] - 22)},0.45)`;
  ctxCol.lineWidth = 1.5;
  ctxH.strokeStyle = "rgb(138,138,138)";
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

  // 2 floors x 4 bays per 512 tile (1 tile = 13.5m wide x 7.2m tall in world UVs)
  const floors = 2;
  const bays = 4;
  const floorH = size / floors;
  const bayW = size / bays;

  const corniceTop = `rgb(${clampByte(wallRgb[0] + 14)},${clampByte(wallRgb[1] + 12)},${clampByte(wallRgb[2] + 10)})`;
  const corniceFace = `rgb(${clampByte(wallRgb[0] - 10)},${clampByte(wallRgb[1] - 11)},${clampByte(wallRgb[2] - 12)})`;
  const corniceShade = `rgba(${clampByte(wallRgb[0] - 34)},${clampByte(wallRgb[1] - 33)},${clampByte(wallRgb[2] - 30)},0.62)`;
  const revealWarm = `rgb(${clampByte(wallRgb[0] - 28)},${clampByte(wallRgb[1] - 26)},${clampByte(wallRgb[2] - 24)})`;

  for (let fl = 0; fl < floors; fl++) {
    const fy = fl * floorH;

    // Projecting horizontal sun-shading cornice ledge (signature Islamabad academic architecture)
    ctxCol.fillStyle = corniceTop;
    ctxCol.fillRect(0, fy, size, 5);
    ctxCol.fillStyle = corniceFace;
    ctxCol.fillRect(0, fy + 5, size, 13);
    ctxCol.fillStyle = corniceShade;
    ctxCol.fillRect(0, fy + 18, size, 6);
    ctxH.fillStyle = "rgb(248,248,248)";
    ctxH.fillRect(0, fy, size, 18);
    ctxR.fillStyle = "rgb(178,178,178)";
    ctxR.fillRect(0, fy, size, 18);

    // Subtle horizontal stone spandrel band below windows
    ctxCol.fillStyle = corniceTop;
    ctxCol.fillRect(0, fy + floorH - 22, size, 6);
    ctxH.fillStyle = "rgb(214,214,214)";
    ctxH.fillRect(0, fy + floorH - 22, size, 6);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const padX = bayW * (1 - windowWidthRatio) * 0.5;
      const wx = bx + padX;
      const wy = fy + 40;
      const ww = bayW * windowWidthRatio;
      const wh = floorH - 76;

      // Vertical architectural pilaster highlight between bays
      ctxCol.fillStyle = corniceTop;
      ctxCol.fillRect(bx + 2, fy + 22, 5, floorH - 44);
      ctxH.fillStyle = "rgb(212,212,212)";
      ctxH.fillRect(bx + 2, fy + 22, 5, floorH - 44);

      // Warm shadow-readable window reveal (avoids crushed black outlines)
      ctxCol.fillStyle = revealWarm;
      ctxCol.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
      ctxH.fillStyle = "rgb(112,112,112)";
      ctxH.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);

      // Outer anodized window frame
      ctxCol.fillStyle = mullionColor;
      ctxCol.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      ctxH.fillStyle = "rgb(92,92,92)";
      ctxH.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);
      ctxR.fillStyle = "rgb(112,112,112)";
      ctxR.fillRect(wx - 3, wy - 3, ww + 6, wh + 6);

      // Sky-reflecting tinted curtain glazing gradient
      const grad = ctxCol.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0.0, windowSkyTop);
      grad.addColorStop(0.48, windowMidTint);
      grad.addColorStop(0.76, windowHorizonReflect);
      grad.addColorStop(1.0, windowMidTint);
      ctxCol.fillStyle = grad;
      ctxCol.fillRect(wx, wy, ww, wh);

      // Subtle diagonal architectural sky sheen across glass pane
      ctxCol.fillStyle = "rgba(232, 245, 255, 0.16)";
      ctxCol.beginPath();
      ctxCol.moveTo(wx, wy);
      ctxCol.lineTo(wx + ww * 0.56, wy);
      ctxCol.lineTo(wx + ww * 0.22, wy + wh);
      ctxCol.lineTo(wx, wy + wh);
      ctxCol.closePath();
      ctxCol.fill();

      // Recessed smooth curtain glass (low roughness = live HDRI sky reflection)
      ctxH.fillStyle = "rgb(42,42,42)";
      ctxH.fillRect(wx, wy, ww, wh);
      ctxR.fillStyle = "rgb(26,26,26)";
      ctxR.fillRect(wx, wy, ww, wh);

      // Recessed vertical sun-louvers (brise-soleil fins along side edges & transom)
      const louverCount = 3;
      const louverStep = ww / (louverCount + 1);
      for (let lv = 1; lv <= louverCount; lv++) {
        const lx = wx + lv * louverStep - 2;
        ctxCol.fillStyle = louverColor;
        ctxCol.fillRect(lx, wy, 4, wh);
        ctxCol.fillStyle = "rgba(255,248,236,0.22)";
        ctxCol.fillRect(lx, wy, 1.5, wh);
        ctxH.fillStyle = "rgb(176,176,176)";
        ctxH.fillRect(lx, wy, 4, wh);
        ctxR.fillStyle = "rgb(138,138,138)";
        ctxR.fillRect(lx, wy, 4, wh);
      }

      // Crisp horizontal transom bar & architectural stone window sill
      ctxCol.fillStyle = mullionColor;
      ctxCol.fillRect(wx, wy + wh * 0.34, ww, 4);
      ctxH.fillStyle = "rgb(154,154,154)";
      ctxH.fillRect(wx, wy + wh * 0.34, ww, 4);
      ctxR.fillStyle = "rgb(122,122,122)";
      ctxR.fillRect(wx, wy + wh * 0.34, ww, 4);

      ctxCol.fillStyle = corniceTop;
      ctxCol.fillRect(wx - 6, wy + wh + 3, ww + 12, 6);
      ctxH.fillStyle = "rgb(232,232,232)";
      ctxH.fillRect(wx - 6, wy + wh + 3, ww + 12, 6);

      // Warm interior illumination at dusk/night (~64% of bays lit with soft interior falloff)
      if (rand() > 0.36) {
        const emGrad = ctxE.createLinearGradient(wx, wy, wx, wy + wh);
        const isWarm = rand() > 0.42;
        emGrad.addColorStop(0, isWarm ? "#ffe0a6" : "#f7ebd2");
        emGrad.addColorStop(0.55, isWarm ? "#f5be74" : "#e3cfa6");
        emGrad.addColorStop(1, isWarm ? "#c89050" : "#b5a07a");
        ctxE.fillStyle = emGrad;
        ctxE.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

        // Louver & transom silhouettes across glowing windows
        ctxE.fillStyle = "#191512";
        for (let lv = 1; lv <= louverCount; lv++) {
          const lx = wx + lv * louverStep - 2;
          ctxE.fillRect(lx, wy, 4, wh);
        }
        ctxE.fillRect(wx, wy + wh * 0.34, ww, 4);
      }
    }
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.9, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
    emissiveMap: wrapTexture(cE, true, 1, 1, anisotropy),
  };
}

function drawRoadMarkingsOverlay(ctx: CanvasRenderingContext2D, size: number): void {
  // Subtle wheel-track wear lanes
  ctx.fillStyle = "rgba(24, 26, 30, 0.22)";
  ctx.fillRect(size * 0.17, 0, size * 0.22, size);
  ctx.fillRect(size * 0.61, 0, size * 0.22, size);

  // Crisp reflective shoulder edge lines
  const edgeInset = Math.round(size * 0.032);
  const edgeWidth = Math.max(4, Math.round(size * 0.02));
  ctx.fillStyle = "rgba(238, 234, 224, 0.92)";
  ctx.fillRect(edgeInset, 0, edgeWidth, size);
  ctx.fillRect(size - edgeInset - edgeWidth, 0, edgeWidth, size);

  // Crisp Islamabad boulevard warm-amber dashed centerline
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

  // Tire wear roughness variation
  ctxR.fillStyle = "rgb(166,166,166)";
  ctxR.fillRect(size * 0.17, 0, size * 0.22, size);
  ctxR.fillRect(size * 0.61, 0, size * 0.22, size);

  // Aggregate mineral grit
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

/**
 * Composite high-res lane markings & subtle wheel tracks onto the real Poly Haven 1K
 * `asphalt_02` diffuse image so primary avenues show photographic aggregate + crisp markings.
 */
function buildCompositedMarkedAsphalt(
  sourceTex: THREE.Texture,
  anisotropy: number
): THREE.CanvasTexture | null {
  const img: unknown = sourceTex.image;
  const isDrawable =
    img instanceof HTMLImageElement ||
    img instanceof HTMLCanvasElement ||
    (typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap);
  if (!isDrawable) return null;

  const size = 1024;
  const { canvas, ctx } = createCanvas(size);
  ctx.drawImage(img, 0, 0, size, size);

  // Slight cool-charcoal aggregate grade so white/amber lane lines pop cleanly in bright daylight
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

function cloneForBundle(tex: THREE.Texture | null, trackTex: <T extends THREE.Texture>(t: T) => T): THREE.Texture | null {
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

  // Upgraded 512x512 warm Islamabad architectural facades with sky-reflecting curtain glass & sun-louvers
  const fMod = buildFacadeSet(
    601,
    [236, 229, 217],
    "#6899b8",
    "#3f647d",
    "#8cb3c8",
    "#495058",
    "#c8bfa8",
    0.68,
    anisotropy
  );
  const fBrick = buildFacadeSet(
    602,
    [202, 136, 102],
    "#5c8ba8",
    "#3a5b70",
    "#84a9bf",
    "#47413c",
    "#c49c82",
    0.6,
    anisotropy
  );
  const fGlass = buildFacadeSet(
    603,
    [214, 222, 228],
    "#78b0d4",
    "#487796",
    "#a2cade",
    "#38444f",
    "#9eb0bc",
    0.84,
    anisotropy
  );
  const fAtelier = buildFacadeSet(
    604,
    [226, 210, 188],
    "#6492ad",
    "#3e6073",
    "#8db2c4",
    "#4e463e",
    "#bfa98e",
    0.74,
    anisotropy
  );
  const fCivic = buildFacadeSet(
    605,
    [242, 236, 224],
    "#6796b5",
    "#3f657e",
    "#93b8cc",
    "#5b5347",
    "#d4cab6",
    0.64,
    anisotropy
  );
  const fCafe = buildFacadeSet(
    606,
    [230, 206, 176],
    "#6a98a8",
    "#436875",
    "#98bcc4",
    "#4e443a",
    "#c9ad8a",
    0.78,
    anisotropy
  );

  for (const s of [conc, concDark, brickSet, travSet, travPlazaSet, asphaltPlain, asphaltMarked]) {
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
      roughness: 0.72,
      metalness: 0.12,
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
      roughness: 0.78,
      metalness: 0.08,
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
      roughness: 0.28,
      metalness: 0.28,
      clearcoat: 0.75,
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
      roughness: 0.74,
      metalness: 0.1,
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
      roughness: 0.7,
      metalness: 0.1,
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
      roughness: 0.68,
      metalness: 0.1,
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
      color: new THREE.Color("#b9c9a6"),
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
      color: "#a89d8b",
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

  // Non-blocking progressive upgrade with verified Poly Haven 1K CC0 PBR textures in browser environments
  if (typeof window !== "undefined") {
    void loadPbrTextureSet("grass_ground", 96, 96, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(grassLawn, set, "#b9c9a6");
      grassLawn.roughness = 0.94;
    });

    void loadPbrTextureSet("asphalt_02", 1, 1, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(asphalt, set, "#d4d8de");

      // Upgrade main avenues with composited Poly Haven aggregate + crisp lane markings + real nor_gl & rough maps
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
      applyPbrSetToMaterial(travertine, set, "#fff8ee");
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("concrete_pavers_02", 16, 16, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(travertinePlaza, set, "#fff8ee");
      applyWetnessState(currentWetness);
    });

    void loadPbrTextureSet("brushed_concrete_04", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(concrete, set, "#f4efe6");
      applyPbrSetToMaterial(concreteDark, set, "#96928b");
    });

    void loadPbrTextureSet("brick_wall_005", 2, 2, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(brick, set, "#f5ece6");
    });

    void loadPbrTextureSet("bark_brown_01", 1, 3, anisotropy).then((set) => {
      if (disposed) return;
      applyPbrSetToMaterial(bark, set, "#e8dfd5");
      bark.roughness = 0.96;
    });
  }

  return {
    concrete,
    concreteDark,
    brick,
    travertine,
    travertinePlaza,
    asphalt,
    asphaltRoad,
    curbStone,
    foliageMap: foliageSet.map,
    foliageNormal: foliageSet.normalMap,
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
      const intensity = n * 1.25;
      for (const m of emissiveFacades) {
        m.emissiveIntensity = intensity;
      }
      lampBulb.emissiveIntensity = 0.14 + n * 2.8;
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
