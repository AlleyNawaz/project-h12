import * as THREE from "three";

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
  ctxCol.strokeStyle = "rgba(55,50,44,0.22)";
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
    const r = Math.max(0, Math.min(255, baseRgb[0] + delta));
    const g = Math.max(0, Math.min(255, baseRgb[1] + delta));
    const b = Math.max(0, Math.min(255, baseRgb[2] + delta));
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
  ctxCol.fillStyle = "#b9ae9c";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(72,72,72)";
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
      const shade = (rand() - 0.5) * 28;
      const r = Math.min(255, Math.max(80, Math.round(162 + shade)));
      const g = Math.min(255, Math.max(55, Math.round(98 + shade * 0.7)));
      const b = Math.min(255, Math.max(40, Math.round(74 + shade * 0.6)));
      ctxCol.fillStyle = `rgb(${r},${g},${b})`;
      ctxCol.fillRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);

      const hv = Math.round(175 + (rand() - 0.5) * 35);
      ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
      ctxH.fillRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);

      const rv = Math.round(188 + (rand() - 0.5) * 32);
      ctxR.fillStyle = `rgb(${rv},${rv},${rv})`;
      ctxR.fillRect(bx + 1.5, by + 1.5, colW - 3, rowH - 3);
    }
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 2.2, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
  };
}

function buildFacadeSet(
  seed: number,
  wallRgb: [number, number, number],
  windowTint: string,
  mullionColor: string,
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

  // Wall spandrel base
  ctxCol.fillStyle = `rgb(${wallRgb[0]},${wallRgb[1]},${wallRgb[2]})`;
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(185,185,185)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(212,212,212)";
  ctxR.fillRect(0, 0, size, size);
  ctxE.fillStyle = "#000000";
  ctxE.fillRect(0, 0, size, size);

  // Subtle vertical architectural grain
  for (let i = 0; i < 3200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const d = Math.floor((rand() - 0.5) * 18);
    ctxCol.fillStyle = `rgba(${wallRgb[0] + d},${wallRgb[1] + d},${wallRgb[2] + d},0.35)`;
    ctxCol.fillRect(x, y, 2, 3);
  }

  // 2 floors x 4 bays per 512 tile (scaled in world-space UVs: 1 tile = 14m wide x 7.2m tall)
  const floors = 2;
  const bays = 4;
  const floorH = size / floors;
  const bayW = size / bays;

  for (let fl = 0; fl < floors; fl++) {
    const fy = fl * floorH;

    // Horizontal sun-shading cornice ledge (signature Islamabad architectural detail)
    ctxCol.fillStyle = `rgb(${Math.max(0, wallRgb[0] - 22)},${Math.max(0, wallRgb[1] - 20)},${Math.max(0, wallRgb[2] - 18)})`;
    ctxCol.fillRect(0, fy, size, 18);
    ctxH.fillStyle = "rgb(245,245,245)";
    ctxH.fillRect(0, fy, size, 16);

    for (let b = 0; b < bays; b++) {
      const bx = b * bayW;
      const padX = bayW * (1 - windowWidthRatio) * 0.5;
      const wx = bx + padX;
      const wy = fy + 44;
      const ww = bayW * windowWidthRatio;
      const wh = floorH - 84;

      // Deep recessed frame shadow
      ctxCol.fillStyle = mullionColor;
      ctxCol.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      ctxH.fillStyle = "rgb(95,95,95)";
      ctxH.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);

      // Tinted glazing gradient
      const grad = ctxCol.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, windowTint);
      grad.addColorStop(0.65, "#23323e");
      grad.addColorStop(1, "#3d4e5b");
      ctxCol.fillStyle = grad;
      ctxCol.fillRect(wx, wy, ww, wh);

      // Glass is deeply recessed and very smooth (low roughness = crisp sky reflection)
      ctxH.fillStyle = "rgb(45,45,45)";
      ctxH.fillRect(wx, wy, ww, wh);
      ctxR.fillStyle = "rgb(36,36,36)";
      ctxR.fillRect(wx, wy, ww, wh);

      // Center vertical mullion & transom bar
      ctxCol.fillStyle = mullionColor;
      ctxCol.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      ctxCol.fillRect(wx, wy + wh * 0.34, ww, 3);
      ctxH.fillStyle = "rgb(145,145,145)";
      ctxH.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
      ctxH.fillRect(wx, wy + wh * 0.34, ww, 3);

      // Warm interior illumination at dusk/night for ~60% of bays
      if (rand() > 0.36) {
        const warmth = rand() > 0.5 ? "#ffcf8c" : "#f2e1bc";
        ctxE.fillStyle = warmth;
        ctxE.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
        ctxE.fillStyle = "#181410";
        ctxE.fillRect(wx + ww * 0.5 - 2, wy, 4, wh);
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

function buildAsphaltRoadSet(
  seed: number,
  withMarkings: boolean,
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);
  const { canvas: cR, ctx: ctxR } = createCanvas(size);

  ctxCol.fillStyle = "#323539";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(128,128,128)";
  ctxH.fillRect(0, 0, size, size);
  ctxR.fillStyle = "rgb(202,202,202)";
  ctxR.fillRect(0, 0, size, size);

  // Tire wear lanes (slightly darker & smoother)
  ctxCol.fillStyle = "rgba(22,24,27,0.34)";
  ctxCol.fillRect(size * 0.18, 0, size * 0.22, size);
  ctxCol.fillRect(size * 0.6, 0, size * 0.22, size);
  ctxR.fillStyle = "rgb(168,168,168)";
  ctxR.fillRect(size * 0.18, 0, size * 0.22, size);
  ctxR.fillRect(size * 0.6, 0, size * 0.22, size);

  // Aggregate mineral grit
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(rand() * size);
    const y = Math.floor(rand() * size);
    const v = 38 + Math.floor(rand() * 34);
    ctxCol.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctxCol.fillRect(x, y, 2, 2);

    const hv = 100 + Math.floor(rand() * 58);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(x, y, 2, 2);
  }

  if (withMarkings) {
    // Crisp curb shoulder lines
    ctxCol.fillStyle = "rgba(228,224,212,0.85)";
    ctxCol.fillRect(8, 0, 5, size);
    ctxCol.fillRect(size - 13, 0, 5, size);

    // Warm amber/white dashed centerline
    ctxCol.fillStyle = "rgba(235,198,108,0.88)";
    ctxCol.fillRect(size * 0.5 - 3, 18, 6, 94);
    ctxCol.fillRect(size * 0.5 - 3, 146, 6, 94);
  }

  return {
    map: wrapTexture(cCol, true, 1, 1, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.9, 1, 1, anisotropy),
    roughnessMap: wrapTexture(cR, false, 1, 1, anisotropy),
  };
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

  ctxCol.fillStyle = "#b7ab98";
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
      const r = 212 + shade;
      const g = 202 + shade;
      const b = 185 + shade;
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
  anisotropy: number
): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed);
  const { canvas: cCol, ctx: ctxCol } = createCanvas(size);
  const { canvas: cH, ctx: ctxH } = createCanvas(size);

  ctxCol.fillStyle = "#526a3c";
  ctxCol.fillRect(0, 0, size, size);
  ctxH.fillStyle = "rgb(120,120,120)";
  ctxH.fillRect(0, 0, size, size);

  for (let i = 0; i < 9000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 68 + Math.floor(rand() * 34);
    const g = 92 + Math.floor(rand() * 44);
    const b = 46 + Math.floor(rand() * 24);
    ctxCol.fillStyle = `rgba(${r},${g},${b},0.62)`;
    ctxCol.fillRect(x, y, 2, 5);
    const hv = 100 + Math.floor(rand() * 75);
    ctxH.fillStyle = `rgb(${hv},${hv},${hv})`;
    ctxH.fillRect(x, y, 2, 4);
  }

  return {
    map: wrapTexture(cCol, true, 16, 16, anisotropy),
    normalMap: buildNormalFromHeight(cH, 1.2, 16, 16, anisotropy),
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
  ctx.fillStyle = "#1a283d";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "#9fb3c8";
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

export function createProceduralPbrBundle(maxAnisotropy = 8): PbrMaterialBundle {
  const anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  const trackedTextures: THREE.Texture[] = [];
  const trackedMaterials: THREE.Material[] = [];

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    trackedTextures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    trackedMaterials.push(m);
    return m;
  };

  const conc = buildConcreteSet(101, [206, 198, 186], anisotropy);
  const concDark = buildConcreteSet(102, [132, 128, 122], anisotropy);
  const brickSet = buildBrickSet(203, anisotropy);
  const travSet = buildTravertineSet(304, anisotropy);
  const travPlazaSet = buildTravertineSet(309, anisotropy);
  travPlazaSet.map.repeat.set(14, 14);
  travPlazaSet.normalMap.repeat.set(14, 14);
  travPlazaSet.roughnessMap.repeat.set(14, 14);
  const asphaltPlain = buildAsphaltRoadSet(405, false, anisotropy);
  const asphaltMarked = buildAsphaltRoadSet(406, true, anisotropy);
  const grassSet = buildGrassSet(507, anisotropy);
  const foliageSet = buildGrassSet(519, anisotropy);
  foliageSet.map.repeat.set(3, 3);
  foliageSet.normalMap.repeat.set(3, 3);
  const waterNormal = trackTex(buildWaterNormal(anisotropy));
  const solarTex = trackTex(buildSolarRoofTexture(anisotropy));

  const fMod = buildFacadeSet(601, [218, 210, 198], "#39566b", "#3a4047", 0.68, anisotropy);
  const fBrick = buildFacadeSet(602, [170, 108, 82], "#314a5c", "#30343a", 0.6, anisotropy);
  const fGlass = buildFacadeSet(603, [186, 194, 200], "#446d87", "#2a333b", 0.84, anisotropy);
  const fAtelier = buildFacadeSet(604, [198, 184, 166], "#354957", "#302c28", 0.74, anisotropy);
  const fCivic = buildFacadeSet(605, [232, 224, 210], "#38556a", "#474138", 0.62, anisotropy);
  const fCafe = buildFacadeSet(606, [206, 182, 154], "#415b66", "#3b342d", 0.78, anisotropy);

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
      roughness: 0.86,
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
      roughness: 0.84,
      metalness: 0.04,
    })
  );

  const travertine = trackMat(
    new THREE.MeshStandardMaterial({
      map: travSet.map,
      normalMap: travSet.normalMap,
      roughnessMap: travSet.roughnessMap,
      roughness: 0.76,
      metalness: 0.05,
    })
  );

  const travertinePlaza = trackMat(
    new THREE.MeshStandardMaterial({
      map: travPlazaSet.map,
      normalMap: travPlazaSet.normalMap,
      roughnessMap: travPlazaSet.roughnessMap,
      roughness: 0.74,
      metalness: 0.04,
    })
  );

  const asphalt = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltPlain.map,
      normalMap: asphaltPlain.normalMap,
      roughnessMap: asphaltPlain.roughnessMap,
      roughness: 0.88,
      metalness: 0.05,
    })
  );

  const asphaltRoad = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltMarked.map,
      normalMap: asphaltMarked.normalMap,
      roughnessMap: asphaltMarked.roughnessMap,
      roughness: 0.86,
      metalness: 0.05,
    })
  );

  const curbStone = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#c8c0b2",
      roughness: 0.88,
      metalness: 0.03,
    })
  );

  const facadeModern = trackMat(
    new THREE.MeshStandardMaterial({
      map: fMod.map,
      normalMap: fMod.normalMap,
      roughnessMap: fMod.roughnessMap,
      emissive: new THREE.Color("#ffd394"),
      emissiveMap: fMod.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.75,
      metalness: 0.14,
    })
  );

  const facadeBrick = trackMat(
    new THREE.MeshStandardMaterial({
      map: fBrick.map,
      normalMap: fBrick.normalMap,
      roughnessMap: fBrick.roughnessMap,
      emissive: new THREE.Color("#ffca82"),
      emissiveMap: fBrick.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.8,
      metalness: 0.1,
    })
  );

  const facadeGlass = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: fGlass.map,
      normalMap: fGlass.normalMap,
      roughnessMap: fGlass.roughnessMap,
      emissive: new THREE.Color("#ffe0a8"),
      emissiveMap: fGlass.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.34,
      metalness: 0.25,
      clearcoat: 0.6,
      clearcoatRoughness: 0.18,
    })
  );

  const facadeAtelier = trackMat(
    new THREE.MeshStandardMaterial({
      map: fAtelier.map,
      normalMap: fAtelier.normalMap,
      roughnessMap: fAtelier.roughnessMap,
      emissive: new THREE.Color("#ffd494"),
      emissiveMap: fAtelier.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.78,
      metalness: 0.12,
    })
  );

  const facadeCivic = trackMat(
    new THREE.MeshStandardMaterial({
      map: fCivic.map,
      normalMap: fCivic.normalMap,
      roughnessMap: fCivic.roughnessMap,
      emissive: new THREE.Color("#ffdfaa"),
      emissiveMap: fCivic.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.72,
      metalness: 0.14,
    })
  );

  const facadeCafe = trackMat(
    new THREE.MeshStandardMaterial({
      map: fCafe.map,
      normalMap: fCafe.normalMap,
      roughnessMap: fCafe.roughnessMap,
      emissive: new THREE.Color("#ffc978"),
      emissiveMap: fCafe.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.68,
      metalness: 0.12,
    })
  );

  const roofSolar = trackMat(
    new THREE.MeshStandardMaterial({
      map: solarTex,
      roughness: 0.26,
      metalness: 0.68,
    })
  );

  const roofGravel = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#8c877f",
      roughness: 0.94,
      metalness: 0.04,
    })
  );

  const grassLawn = trackMat(
    new THREE.MeshStandardMaterial({
      map: grassSet.map,
      normalMap: grassSet.normalMap,
      roughness: 0.92,
      metalness: 0.0,
      vertexColors: true,
    })
  );

  const sportsTurf = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#437538",
      roughness: 0.88,
      metalness: 0.0,
    })
  );

  const water = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: "#225368",
      normalMap: waterNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.1,
      metalness: 0.15,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.9,
    })
  );

  const bark = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#574434",
      roughness: 0.95,
      metalness: 0.0,
    })
  );

  const barkPale = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#998f7e",
      roughness: 0.9,
      metalness: 0.0,
    })
  );

  const lampMetal = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#333940",
      roughness: 0.42,
      metalness: 0.78,
    })
  );

  const lampBulb = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#f5e3be",
      emissive: new THREE.Color("#ffb857"),
      emissiveIntensity: 0.15,
      roughness: 0.2,
    })
  );

  const woodBench = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#7b563a",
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
      const w = Math.max(0, Math.min(1, wetness));
      asphaltRoad.roughness = 0.86 - w * 0.64;
      asphaltRoad.metalness = 0.05 + w * 0.22;
      asphalt.roughness = 0.88 - w * 0.64;
      travertine.roughness = 0.76 - w * 0.52;
      travertinePlaza.roughness = 0.74 - w * 0.5;
    },
    setNightFactor(nightFactor: number) {
      const n = Math.max(0, Math.min(1, nightFactor));
      const intensity = n * 1.15;
      for (const m of emissiveFacades) {
        m.emissiveIntensity = intensity;
      }
      lampBulb.emissiveIntensity = 0.12 + n * 2.6;
    },
    updateWater(dt: number) {
      waterNormal.offset.x = (waterNormal.offset.x + dt * 0.035) % 1;
      waterNormal.offset.y = (waterNormal.offset.y + dt * 0.022) % 1;
    },
    dispose() {
      for (const m of trackedMaterials) {
        m.dispose();
      }
      for (const t of trackedTextures) {
        t.dispose();
      }
    },
  };
}
