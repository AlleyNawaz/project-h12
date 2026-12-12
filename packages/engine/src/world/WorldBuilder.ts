import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  sampleTerrainHeight,
  type BuildingStyle,
  type H12WorldData,
  type TreeSpecies,
  type WorldBuilding,
} from "@h12/content";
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
  dispose: () => void;
}

/** Build a terrain-conforming flat ribbon geometry along a 2D polyline with metric arc-length UVs. */
function buildPolylineRibbon(
  points: [number, number][],
  width: number,
  yOffset: number,
  uvLengthScale: number
): THREE.BufferGeometry | null {
  if (points.length < 2) return null;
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

    // Compute smooth tangent direction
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

    // Perpendicular right vector in XZ plane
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

/** Build an extruded polygon building with world-metric wall UVs (no stretched facades!). */
function buildBuildingGeometries(
  b: WorldBuilding
): { wallGeo: THREE.BufferGeometry; roofGeo: THREE.BufferGeometry; parapetGeo: THREE.BufferGeometry } {
  const ring = b.footprint;
  const n = ring.length;
  const baseTerrainY = sampleTerrainHeight(b.centroid[0], b.centroid[1]);
  const bottomY = baseTerrainY - 2.6; // Deep foundation plinth prevents slope gaps
  const topY = baseTerrainY + b.height;

  // 1. Wall quads with exact metric UV coordinates (14m wide x 7.2m tall per 2-floor tile)
  const wPos: number[] = [];
  const wNorm: number[] = [];
  const wUv: number[] = [];
  const wIdx: number[] = [];

  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.1) continue;

    // Outward normal for CCW ring in (x, z)
    const nx = dz / segLen;
    const nz = -dx / segLen;

    const uEnd = segLen / 13.5;
    const vEnd = (topY - bottomY) / 7.2;

    const base = wPos.length / 3;
    wPos.push(x0, bottomY, z0, x1, bottomY, z1, x1, topY, z1, x0, topY, z0);
    wNorm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wUv.push(0, 0, uEnd, 0, uEnd, vEnd, 0, vEnd);
    wIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wPos, 3));
  wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wNorm, 3));
  wallGeo.setAttribute("uv", new THREE.Float32BufferAttribute(wUv, 2));
  wallGeo.setIndex(wIdx);

  // 2. Flat triangulated roof deck using THREE.ShapeGeometry rotated into XZ
  const shape = new THREE.Shape();
  for (let i = 0; i < n; i++) {
    const [x, z] = ring[i]!;
    if (i === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  }
  shape.closePath();

  const roofGeo = new THREE.ShapeGeometry(shape);
  roofGeo.rotateX(-Math.PI / 2);
  roofGeo.translate(0, topY + 0.04, 0);

  // 3. Architectural roof parapet lip (+0.65m raised edge frame)
  const pPos: number[] = [];
  const pNorm: number[] = [];
  const pIdx: number[] = [];
  const paraTop = topY + 0.65;
  for (let i = 0; i < n; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % n]!;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.1) continue;
    const nx = dz / segLen;
    const nz = -dx / segLen;
    const base = pPos.length / 3;
    pPos.push(x0, topY, z0, x1, topY, z1, x1, paraTop, z1, x0, paraTop, z0);
    pNorm.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    pIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const parapetGeo = new THREE.BufferGeometry();
  parapetGeo.setAttribute("position", new THREE.Float32BufferAttribute(pPos, 3));
  parapetGeo.setAttribute("normal", new THREE.Float32BufferAttribute(pNorm, 3));
  parapetGeo.setIndex(pIdx);

  return { wallGeo, roofGeo, parapetGeo };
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

export function buildH12World(
  scene: THREE.Scene,
  worldData: H12WorldData,
  pbr: PbrMaterialBundle
): BuiltWorld {
  const root = new THREE.Group();
  root.name = "H12_WorldRoot";
  scene.add(root);

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // ---------------------------------------------------------------------------
  // 1. Potohar Campus Terrain Mesh (1360 m x 1360 m) with vertex color nuance
  // ---------------------------------------------------------------------------
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(1360, 1360, 140, 140));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.getAttribute("position") as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = sampleTerrainHeight(x, z);
    posAttr.setY(i, h);

    // Rich irrigated green in central campus transitioning to warm Potohar earth on outer slopes
    const dist = Math.hypot(x, z);
    const outer = Math.max(0, Math.min(1, (dist - 440) / 240));
    const micro = Math.sin(x * 0.04) * Math.cos(z * 0.04) * 0.05;
    tmpColor.setRGB(
      0.86 + outer * 0.14 + micro,
      0.92 - outer * 0.12 + micro,
      0.82 - outer * 0.14
    );
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(terrainGeo, pbr.grassLawn);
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
    const zLocal = hPos.getZ(i); // [-475, +475]
    const northT = Math.max(0, (475 - zLocal) / 950); // 0 at south foot, 1 at deep north ridge
    const ridge1 = Math.sin(x * 0.0028 + 0.6) * 0.45 + Math.cos(x * 0.0063 - 1.1) * 0.32;
    const ridge2 = Math.sin(x * 0.015 + zLocal * 0.009) * 0.22;
    const peakEnvelope = Math.sin(northT * Math.PI) * Math.pow(northT, 0.72);
    const elev = Math.max(0, (180 + ridge1 * 110 + ridge2 * 45) * peakEnvelope);
    hPos.setY(i, elev - 4);

    // Sub-Himalayan dusty limestone-olive shading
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
  hillsMesh.position.set(0, 0, -1120);
  root.add(hillsMesh);

  // ---------------------------------------------------------------------------
  // 3. Central Knowledge Commons & Civic Hall Travertine Arrival Plaza
  // ---------------------------------------------------------------------------
  const [sx, , sz] = worldData.spawnPoint;
  const plazaY = sampleTerrainHeight(sx, sz) + 0.05;
  const plazaGeo = trackGeo(new THREE.CylinderGeometry(22, 23, 0.35, 32));
  const plazaMesh = new THREE.Mesh(plazaGeo, pbr.travertinePlaza);
  plazaMesh.position.set(sx - 6, plazaY - 0.12, sz);
  plazaMesh.receiveShadow = true;
  root.add(plazaMesh);

  // Subtle architectural stone planter centerpiece on the south side of the arrival plaza (clear of parked sedan)
  const planterGeo = trackGeo(new THREE.CylinderGeometry(3.0, 3.4, 0.65, 24));
  const planterMesh = new THREE.Mesh(planterGeo, pbr.concrete);
  planterMesh.position.set(sx - 14, plazaY + 0.28, sz + 11);
  planterMesh.castShadow = true;
  planterMesh.receiveShadow = true;
  root.add(planterMesh);

  // ---------------------------------------------------------------------------
  // 4. Campus Roads (115) & Travertine Footways (150) — Batched into 3 Draw Calls
  // ---------------------------------------------------------------------------
  const roadGroup = new THREE.Group();
  roadGroup.name = "H12_Roads";
  const lampPositions: THREE.Vector3[] = [];
  const mainRoadGeos: THREE.BufferGeometry[] = [];
  const minorRoadGeos: THREE.BufferGeometry[] = [];

  for (const r of worldData.roads) {
    const geo = buildPolylineRibbon(r.points, r.width, 0.09, 9.0);
    if (geo) {
      if (r.width >= 7.5) mainRoadGeos.push(geo);
      else minorRoadGeos.push(geo);
    }

    // Place street lamp coordinates every ~38 m along primary campus roads
    if (r.width >= 7.0) {
      let accum = 15;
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
          const lx = x0 + dx * accum + rx * (r.width * 0.5 + 1.15);
          const lz = z0 + dz * accum + rz * (r.width * 0.5 + 1.15);
          if (lampPositions.length < 180) {
            lampPositions.push(new THREE.Vector3(lx, sampleTerrainHeight(lx, lz), lz));
          }
          accum += 38;
        }
        accum -= len;
      }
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
  // 5. Sports Pitches (8) & Animated Campus Reflection Pond (1)
  // ---------------------------------------------------------------------------
  for (const p of worldData.sportsPitches) {
    const shape = new THREE.Shape();
    p.polygon.forEach(([x, z], idx) => {
      if (idx === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });
    shape.closePath();
    const g = trackGeo(new THREE.ShapeGeometry(shape));
    g.rotateX(-Math.PI / 2);
    const y = sampleTerrainHeight(p.centroid[0], p.centroid[1]) + 0.07;
    g.translate(0, y, 0);
    const mesh = new THREE.Mesh(g, pbr.sportsTurf);
    mesh.receiveShadow = true;
    root.add(mesh);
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
  // 6. 62 Real-Footprint Modular H-12 Buildings Grouped by Spatial 128 m Tile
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

  const solarPanelGeo = trackGeo(new THREE.BoxGeometry(8.5, 0.25, 4.8));
  const hvacGeo = trackGeo(new THREE.BoxGeometry(3.4, 1.5, 2.8));
  const columnGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.46, 5.2, 10));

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

  for (const b of worldData.buildings) {
    const tileG = getTileGroup(b.centroid[0], b.centroid[1]);
    const { wallGeo, roofGeo, parapetGeo } = buildBuildingGeometries(b);
    trackGeo(wallGeo);
    trackGeo(roofGeo);
    trackGeo(parapetGeo);

    const wallMesh = new THREE.Mesh(wallGeo, materialForStyle(b.style, pbr));
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    tileG.add(wallMesh);

    const roofMesh = new THREE.Mesh(roofGeo, pbr.roofGravel);
    roofMesh.receiveShadow = true;
    tileG.add(roofMesh);

    const paraMesh = new THREE.Mesh(parapetGeo, pbr.concrete);
    paraMesh.castShadow = true;
    paraMesh.receiveShadow = true;
    tileG.add(paraMesh);

    // Authentic NUST H-12 rooftop solar arrays & HVAC penthouses only when centroid sits on solid roof
    const baseY = sampleTerrainHeight(b.centroid[0], b.centroid[1]);
    const roofY = baseY + b.height + 0.1;
    if (b.areaM2 > 450 && isPointInsidePolygon(b.centroid[0], b.centroid[1], b.footprint)) {
      const solar = new THREE.Mesh(solarPanelGeo, pbr.roofSolar);
      solar.position.set(b.centroid[0], roofY + 0.45, b.centroid[1]);
      solar.rotation.x = 0.22;
      solar.castShadow = true;
      tileG.add(solar);

      if (isPointInsidePolygon(b.centroid[0] + 6, b.centroid[1] - 4, b.footprint)) {
        const hvac = new THREE.Mesh(hvacGeo, pbr.concreteDark);
        hvac.position.set(b.centroid[0] + 6, roofY + 0.75, b.centroid[1] - 4);
        hvac.castShadow = true;
        tileG.add(hvac);
      }
    }

    // Colonnade portico accents on Civic Hall & Knowledge Commons
    if (b.style === "civic-colonnade" || b.role === "library") {
      for (let c = -2; c <= 2; c++) {
        const col = new THREE.Mesh(columnGeo, pbr.travertine);
        col.position.set(b.bbox.maxX + 1.4, baseY + 2.6, b.centroid[1] + c * 4.8);
        col.castShadow = true;
        col.receiveShadow = true;
        tileG.add(col);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Instanced Native Islamabad Urban Forest (566 Trees, 5 Species)
  // ---------------------------------------------------------------------------
  const speciesBuckets: Record<TreeSpecies, typeof worldData.trees> = {
    chir_pine: [],
    eucalyptus: [],
    amaltas: [],
    kachnar: [],
    olive_shade: [],
  };
  for (const t of worldData.trees) {
    speciesBuckets[t.species].push(t);
  }

  const instancedTreeMeshes: Array<{ mesh: THREE.InstancedMesh; totalCount: number }> = [];
  const dummy = new THREE.Object3D();

  const buildSpeciesInstances = (
    species: TreeSpecies,
    trunkH: number,
    trunkR: number,
    crownGeo: THREE.BufferGeometry,
    crownY: number,
    crownColor: string,
    paleBark: boolean
  ) => {
    const list = speciesBuckets[species];
    if (list.length === 0) return;

    const trunkGeo = trackGeo(new THREE.CylinderGeometry(trunkR * 0.62, trunkR, trunkH, 7));
    trunkGeo.translate(0, trunkH * 0.5, 0);
    trackGeo(crownGeo);

    const crownMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: crownColor,
        map: pbr.foliageMap,
        normalMap: pbr.foliageNormal,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.84,
        metalness: 0.0,
      })
    );

    const trunkInst = new THREE.InstancedMesh(
      trunkGeo,
      paleBark ? pbr.barkPale : pbr.bark,
      list.length
    );
    trunkInst.castShadow = true;
    trunkInst.receiveShadow = true;

    const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
    crownInst.castShadow = true;
    crownInst.receiveShadow = true;

    const tint = new THREE.Color();
    list.forEach((tr, i) => {
      const y = sampleTerrainHeight(tr.x, tr.z) - 0.15;
      dummy.position.set(tr.x, y, tr.z);
      dummy.rotation.set(0, tr.rotationY, 0);
      dummy.scale.setScalar(tr.scale);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(tr.x, y + crownY * tr.scale, tr.z);
      dummy.updateMatrix();
      crownInst.setMatrixAt(i, dummy.matrix);

      // Subtle botanical hue variation per tree
      const v = 0.88 + ((i * 37) % 24) / 100;
      tint.set(crownColor).multiplyScalar(v);
      crownInst.setColorAt(i, tint);
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;

    root.add(trunkInst);
    root.add(crownInst);
    instancedTreeMeshes.push(
      { mesh: trunkInst, totalCount: list.length },
      { mesh: crownInst, totalCount: list.length }
    );
  };

  const buildClusteredCanopy = (radius: number, spread: number): THREE.BufferGeometry => {
    const parts = [
      new THREE.IcosahedronGeometry(radius, 1),
      new THREE.IcosahedronGeometry(radius * 0.78, 1).translate(spread, -radius * 0.25, spread * 0.4),
      new THREE.IcosahedronGeometry(radius * 0.74, 1).translate(-spread * 0.9, -radius * 0.2, spread * 0.6),
      new THREE.IcosahedronGeometry(radius * 0.72, 1).translate(spread * 0.3, -radius * 0.15, -spread * 0.95),
      new THREE.IcosahedronGeometry(radius * 0.65, 1).translate(-spread * 0.4, radius * 0.52, -spread * 0.25),
    ];
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return merged ?? new THREE.IcosahedronGeometry(radius, 1);
  };

  const buildTieredPine = (): THREE.BufferGeometry => {
    const parts = [
      new THREE.ConeGeometry(2.7, 3.8, 8).translate(0, -1.6, 0),
      new THREE.ConeGeometry(2.15, 3.6, 8).translate(0, 0.4, 0),
      new THREE.ConeGeometry(1.45, 3.2, 8).translate(0, 2.2, 0),
    ];
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    return merged ?? new THREE.ConeGeometry(2.5, 7.6, 8);
  };

  buildSpeciesInstances("chir_pine", 5.8, 0.26, buildTieredPine(), 6.8, "#4c724d", false);
  buildSpeciesInstances("eucalyptus", 7.4, 0.22, buildClusteredCanopy(2.1, 1.4), 8.6, "#698f71", true);
  buildSpeciesInstances("amaltas", 3.6, 0.24, buildClusteredCanopy(2.3, 1.7), 5.3, "#d9b44a", false);
  buildSpeciesInstances("kachnar", 3.4, 0.22, buildClusteredCanopy(2.1, 1.5), 4.9, "#7d9663", false);
  buildSpeciesInstances("olive_shade", 3.8, 0.28, buildClusteredCanopy(2.5, 1.8), 5.5, "#5a7c50", false);

  // ---------------------------------------------------------------------------
  // 8. Instanced Campus Street Lamps + Pooled Night PointLights
  // ---------------------------------------------------------------------------
  if (lampPositions.length > 0) {
    const poleGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 6.4, 6));
    poleGeo.translate(0, 3.2, 0);
    const bulbGeo = trackGeo(new THREE.BoxGeometry(0.75, 0.16, 0.32));

    const poleInst = new THREE.InstancedMesh(poleGeo, pbr.lampMetal, lampPositions.length);
    const bulbInst = new THREE.InstancedMesh(bulbGeo, pbr.lampBulb, lampPositions.length);

    lampPositions.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x, p.y + 6.35, p.z);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(idx, dummy.matrix);
    });
    poleInst.instanceMatrix.needsUpdate = true;
    bulbInst.instanceMatrix.needsUpdate = true;
    root.add(poleInst, bulbInst);
  }

  const pooledLampLights: THREE.PointLight[] = [];
  for (let i = 0; i < 4; i++) {
    const pt = new THREE.PointLight("#ffb65c", 0, 28, 1.7);
    pt.visible = false;
    scene.add(pt);
    pooledLampLights.push(pt);
  }

  // ---------------------------------------------------------------------------
  // 9. Active Mission Objective Ring & Subtle Beacon
  // ---------------------------------------------------------------------------
  const waypointGroup = new THREE.Group();
  const ringGeo = trackGeo(new THREE.RingGeometry(2.4, 3.0, 32));
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#e8a845",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);

  const beamGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.6, 28, 12, 1, true));
  beamGeo.translate(0, 14, 0);
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: "#e8a845",
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  waypointGroup.add(ringMesh, beamMesh);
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
      const clamped = Math.max(0.2, Math.min(1, density));
      for (const entry of instancedTreeMeshes) {
        entry.mesh.count = Math.max(1, Math.floor(entry.totalCount * clamped));
      }
    },
    update(dt, focusPos, drawDistanceM, streetLightsOn, waypointPos) {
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

      // Update active mission objective beacon
      if (waypointPos) {
        beaconPhase += dt * 2.4;
        const wy = sampleTerrainHeight(waypointPos[0], waypointPos[2]) + 0.18;
        waypointGroup.position.set(waypointPos[0], wy, waypointPos[2]);
        ringMesh.scale.setScalar(1 + Math.sin(beaconPhase) * 0.08);
        waypointGroup.visible = true;
      } else {
        waypointGroup.visible = false;
      }

      return activeTiles;
    },
    dispose() {
      scene.remove(root);
      for (const l of pooledLampLights) scene.remove(l);
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
    },
  };
}
