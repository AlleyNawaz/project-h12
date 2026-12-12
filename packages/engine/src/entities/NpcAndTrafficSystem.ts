import * as THREE from "three";
import {
  sampleTerrainHeight,
  STORY_NPCS,
  type H12WorldData,
  type StoryNpc,
} from "@h12/content";

interface AmbientPedestrian {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  path: [number, number][];
  segIdx: number;
  t: number;
  dir: 1 | -1;
  speed: number;
  walkPhase: number;
  pos: THREE.Vector3;
}

interface TrafficAgent {
  group: THREE.Group;
  path: [number, number][];
  segIdx: number;
  t: number;
  speed: number;
  maxSpeed: number;
  pos: THREE.Vector3;
  yaw: number;
  stuckTimer: number;
}

export class NpcAndTrafficSystem {
  private readonly root = new THREE.Group();
  private readonly storyNpcGroups = new Map<string, { npc: StoryNpc; group: THREE.Group; ring: THREE.Mesh }>();
  private readonly pedestrians: AmbientPedestrian[] = [];
  private readonly traffic: TrafficAgent[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private activePedCount: number;
  private activeTrafficCount: number;

  constructor(
    scene: THREE.Scene,
    worldData: H12WorldData,
    pedestrianCount: number,
    trafficCount: number
  ) {
    this.root.name = "H12_NpcAndTraffic";
    this.activePedCount = pedestrianCount;
    this.activeTrafficCount = trafficCount;
    scene.add(this.root);

    const torsoGeo = new THREE.BoxGeometry(0.42, 0.56, 0.24);
    const headGeo = new THREE.SphereGeometry(0.145, 10, 8);
    const legGeo = new THREE.CapsuleGeometry(0.075, 0.48, 4, 6);
    const skinMat = new THREE.MeshStandardMaterial({ color: "#c5926e", roughness: 0.72 });
    const ringGeo = new THREE.RingGeometry(0.75, 0.95, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: "#d99b43",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75,
    });
    this.disposables.push(torsoGeo, headGeo, legGeo, skinMat, ringGeo, ringMat);

    // 1. Named Story NPCs positioned at recognizable campus landmarks
    for (const npc of STORY_NPCS) {
      const g = new THREE.Group();
      const shirtMat = new THREE.MeshStandardMaterial({ color: npc.shirtColor, roughness: 0.8 });
      const pantsMat = new THREE.MeshStandardMaterial({ color: npc.pantsColor, roughness: 0.86 });
      this.disposables.push(shirtMat, pantsMat);

      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = 1.1;
      torso.castShadow = true;
      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.56;
      head.castShadow = true;
      const lLeg = new THREE.Mesh(legGeo, pantsMat);
      lLeg.position.set(-0.11, 0.42, 0);
      const rLeg = new THREE.Mesh(legGeo, pantsMat);
      rLeg.position.set(0.11, 0.42, 0);

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.08;

      g.add(torso, head, lLeg, rLeg, ring);
      const y = sampleTerrainHeight(npc.position[0], npc.position[2]);
      g.position.set(npc.position[0], y, npc.position[2]);
      g.rotation.y = npc.yawRad;
      this.root.add(g);
      this.storyNpcGroups.set(npc.id, { npc, group: g, ring });
    }

    // 2. Ambient Pedestrians walking real OSM campus footways
    const usablePaths = worldData.footways.filter((w) => w.points.length >= 2);
    const shirtPalette = ["#445b6e", "#5b6e52", "#9e6b47", "#6f5349", "#3b434d", "#b59d7a"];
    const pedPantsMat = new THREE.MeshStandardMaterial({ color: "#282c31", roughness: 0.88 });
    this.disposables.push(pedPantsMat);

    const maxPeds = Math.min(36, usablePaths.length);
    for (let i = 0; i < maxPeds; i++) {
      const path = usablePaths[(i * 7) % usablePaths.length]!.points;
      const shirtMat = new THREE.MeshStandardMaterial({
        color: shirtPalette[i % shirtPalette.length],
        roughness: 0.82,
      });
      this.disposables.push(shirtMat);

      const g = new THREE.Group();
      const torso = new THREE.Mesh(torsoGeo, shirtMat);
      torso.position.y = 1.08;
      torso.castShadow = true;
      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 1.54;
      const leftLeg = new THREE.Mesh(legGeo, pedPantsMat);
      leftLeg.position.set(-0.1, 0.42, 0);
      const rightLeg = new THREE.Mesh(legGeo, pedPantsMat);
      rightLeg.position.set(0.1, 0.42, 0);
      g.add(torso, head, leftLeg, rightLeg);

      const start = path[0]!;
      const y = sampleTerrainHeight(start[0], start[1]);
      g.position.set(start[0], y, start[1]);
      g.visible = i < this.activePedCount;
      this.root.add(g);

      this.pedestrians.push({
        group: g,
        leftLeg,
        rightLeg,
        path,
        segIdx: 0,
        t: (i * 0.23) % 1,
        dir: 1,
        speed: 1.2 + (i % 5) * 0.16,
        walkPhase: i * 1.1,
        pos: new THREE.Vector3(start[0], y, start[1]),
      });
    }

    // 3. Autonomous Campus Road Traffic along OSM Roads
    const usableRoads = worldData.roads.filter((r) => r.points.length >= 3);
    const carBodyGeo = new THREE.BoxGeometry(1.78, 0.66, 4.25);
    const carCabinGeo = new THREE.BoxGeometry(1.5, 0.54, 2.2);
    const carGlassMat = new THREE.MeshStandardMaterial({ color: "#1c2732", roughness: 0.2, metalness: 0.2 });
    const carColors = ["#d6d0c4", "#485863", "#7e867c", "#9c563c", "#32383f", "#c2aa84"];
    this.disposables.push(carBodyGeo, carCabinGeo, carGlassMat);

    const maxTraffic = Math.min(14, usableRoads.length);
    for (let i = 0; i < maxTraffic; i++) {
      const road = usableRoads[(i * 5) % usableRoads.length]!;
      const carMat = new THREE.MeshPhysicalMaterial({
        color: carColors[i % carColors.length],
        roughness: 0.3,
        metalness: 0.3,
        clearcoat: 0.7,
      });
      this.disposables.push(carMat);

      const g = new THREE.Group();
      const body = new THREE.Mesh(carBodyGeo, carMat);
      body.position.y = 0.56;
      body.castShadow = true;
      const cabin = new THREE.Mesh(carCabinGeo, carGlassMat);
      cabin.position.set(0, 1.1, 0.15);
      cabin.castShadow = true;
      g.add(body, cabin);

      const p0 = road.points[0]!;
      const y = sampleTerrainHeight(p0[0], p0[1]);
      g.position.set(p0[0], y, p0[1]);
      g.visible = i < this.activeTrafficCount;
      this.root.add(g);

      this.traffic.push({
        group: g,
        path: road.points,
        segIdx: 0,
        t: (i * 0.31) % 1,
        speed: 6.5,
        maxSpeed: 7.2 + (i % 4) * 1.4,
        pos: new THREE.Vector3(p0[0], y, p0[1]),
        yaw: 0,
        stuckTimer: 0,
      });
    }
  }

  public setCounts(pedestrianCount: number, trafficCount: number): void {
    this.activePedCount = pedestrianCount;
    this.activeTrafficCount = trafficCount;
    this.pedestrians.forEach((p, idx) => {
      p.group.visible = idx < pedestrianCount;
    });
    this.traffic.forEach((tr, idx) => {
      tr.group.visible = idx < trafficCount;
    });
  }

  public findNearestStoryNpc(pos: THREE.Vector3, maxRangeM = 5.5): StoryNpc | null {
    let best: StoryNpc | null = null;
    let bestD2 = maxRangeM * maxRangeM;
    for (const { npc, group } of this.storyNpcGroups.values()) {
      const dx = group.position.x - pos.x;
      const dz = group.position.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = npc;
      }
    }
    return best;
  }

  public update(dt: number, playerPos: THREE.Vector3, daylightFactor: number): void {
    // Subtle greeting ring pulse on Story NPCs when player approaches
    for (const { group, ring } of this.storyNpcGroups.values()) {
      const dist = Math.hypot(group.position.x - playerPos.x, group.position.z - playerPos.z);
      ring.visible = dist < 24;
      if (dist < 8) {
        const targetYaw = Math.atan2(playerPos.x - group.position.x, playerPos.z - group.position.z);
        group.rotation.y += (targetYaw - group.rotation.y) * Math.min(1, dt * 4);
      }
    }

    // Time-of-day density scaling: quieter footpaths late at night
    const effectivePeds = daylightFactor < 0.2 ? Math.max(4, Math.floor(this.activePedCount * 0.45)) : this.activePedCount;

    for (let i = 0; i < this.pedestrians.length; i++) {
      const ped = this.pedestrians[i]!;
      const visible = i < effectivePeds;
      ped.group.visible = visible;
      if (!visible) continue;

      const a = ped.path[ped.segIdx]!;
      const nextIdx = ped.segIdx + ped.dir;
      if (nextIdx < 0 || nextIdx >= ped.path.length) {
        ped.dir = ped.dir === 1 ? -1 : 1;
        continue;
      }
      const b = ped.path[nextIdx]!;
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 0.2) {
        ped.segIdx = nextIdx;
        continue;
      }

      // Yield gently if player is right in front
      const distToPlayer = Math.hypot(ped.pos.x - playerPos.x, ped.pos.z - playerPos.z);
      const speedMul = distToPlayer < 2.6 ? 0.15 : 1.0;

      ped.t += (ped.speed * speedMul * dt) / segLen;
      if (ped.t >= 1) {
        ped.t = 0;
        ped.segIdx = nextIdx;
        if (ped.segIdx === 0 || ped.segIdx === ped.path.length - 1) {
          ped.dir = ped.dir === 1 ? -1 : 1;
        }
      }

      const px = a[0] + (b[0] - a[0]) * ped.t;
      const pz = a[1] + (b[1] - a[1]) * ped.t;
      const py = sampleTerrainHeight(px, pz);
      ped.pos.set(px, py, pz);
      ped.group.position.copy(ped.pos);
      ped.group.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);

      ped.walkPhase += dt * ped.speed * speedMul * 4.5;
      const swing = Math.sin(ped.walkPhase) * 0.4 * speedMul;
      ped.leftLeg.rotation.x = swing;
      ped.rightLeg.rotation.x = -swing;
    }

    // Road traffic simulation with crosswalk/player yield & deadlock recovery
    for (let i = 0; i < this.traffic.length; i++) {
      const car = this.traffic[i]!;
      if (i >= this.activeTrafficCount) {
        car.group.visible = false;
        continue;
      }
      car.group.visible = true;

      const a = car.path[car.segIdx]!;
      const b = car.path[(car.segIdx + 1) % car.path.length]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.5) {
        car.segIdx = (car.segIdx + 1) % Math.max(1, car.path.length - 1);
        car.t = 0;
        continue;
      }

      // Check safe distance to player so campus traffic yields peacefully
      const toPlayerX = playerPos.x - car.pos.x;
      const toPlayerZ = playerPos.z - car.pos.z;
      const distPlayer = Math.hypot(toPlayerX, toPlayerZ);
      const fwdX = dx / segLen;
      const fwdZ = dz / segLen;
      const aheadDot = distPlayer > 0.01 ? (toPlayerX * fwdX + toPlayerZ * fwdZ) / distPlayer : 0;

      const blockedByPlayer = distPlayer < 11.5 && aheadDot > 0.55;
      if (blockedByPlayer) {
        car.speed = Math.max(0, car.speed - 14 * dt);
        car.stuckTimer += dt;
      } else {
        car.speed = Math.min(car.maxSpeed, car.speed + 4.5 * dt);
        car.stuckTimer = 0;
      }

      // Deadlock recovery if blocked longer than 8 seconds
      if (car.stuckTimer > 8.0) {
        car.segIdx = (car.segIdx + 1) % Math.max(1, car.path.length - 1);
        car.t = 0;
        car.stuckTimer = 0;
      }

      car.t += (car.speed * dt) / segLen;
      if (car.t >= 1) {
        car.t = 0;
        car.segIdx = (car.segIdx + 1) % Math.max(1, car.path.length - 1);
      }

      // Keep car in left-hand Pakistani driving lane offset (+1.6m perpendicular)
      const laneOffsetX = dz / segLen * 1.6;
      const laneOffsetZ = -dx / segLen * 1.6;
      const cx = a[0] + dx * car.t + laneOffsetX;
      const cz = a[1] + dz * car.t + laneOffsetZ;
      const cy = sampleTerrainHeight(cx, cz);
      car.pos.set(cx, cy, cz);
      car.yaw = Math.atan2(dx, dz);

      car.group.position.copy(car.pos);
      car.group.rotation.y = car.yaw;
    }
  }

  public getTrafficPositions(): Array<[number, number]> {
    return this.traffic.slice(0, this.activeTrafficCount).map((t) => [t.pos.x, t.pos.z]);
  }

  public dispose(scene: THREE.Scene): void {
    scene.remove(this.root);
    for (const d of this.disposables) d.dispose();
  }
}
