import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import {
  sampleTerrainHeight,
  type H12WorldData,
  type VehicleSpec,
} from "@h12/content";

export interface PlayerPhysicsOutput {
  position: THREE.Vector3;
  yaw: number;
  speedMs: number;
  grounded: boolean;
  crouching: boolean;
  sprinting: boolean;
}

export interface VehiclePhysicsState {
  spec: VehicleSpec;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  speedMs: number;
  steerAngle: number;
  wheelSpinRad: number;
  wheelCompressions: [number, number, number, number];
  braking: boolean;
  throttle: number;
}

export class PhysicsWorld {
  public readonly rapier = RAPIER;
  public readonly world: RAPIER.World;
  private readonly charController: RAPIER.KinematicCharacterController;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private readonly vehicles = new Map<string, VehiclePhysicsState>();
  private readonly buildingColliderHandles = new Set<number>();

  private playerVelX = 0;
  private playerVelY = 0;
  private playerVelZ = 0;
  private playerYaw = Math.PI;
  private playerGrounded = true;
  private playerCrouching = false;
  private playerColliderEnabled = true;

  private constructor(
    world: RAPIER.World,
    charController: RAPIER.KinematicCharacterController,
    playerBody: RAPIER.RigidBody,
    playerCollider: RAPIER.Collider
  ) {
    this.world = world;
    this.charController = charController;
    this.playerBody = playerBody;
    this.playerCollider = playerCollider;
  }

  public static async create(
    worldData: H12WorldData,
    vehicleSpecs: readonly VehicleSpec[]
  ): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    // 1. Static terrain heightfield covering 1280m x 1280m around Sector H-12
    const gridN = 128;
    const extent = 1280;
    const heights = new Float32Array((gridN + 1) * (gridN + 1));
    for (let r = 0; r <= gridN; r++) {
      for (let c = 0; c <= gridN; c++) {
        // Rapier3D heightfield is column-major heights[c * (nrows + 1) + r]:
        // column c varies along world X, row r varies along world Z.
        const x = (c / gridN - 0.5) * extent;
        const z = (r / gridN - 0.5) * extent;
        heights[c * (gridN + 1) + r] = sampleTerrainHeight(x, z);
      }
    }
    const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const hfDesc = RAPIER.ColliderDesc.heightfield(gridN, gridN, heights, {
      x: extent,
      y: 1.0,
      z: extent,
    })
      .setFriction(1.0)
      .setRestitution(0.0);
    world.createCollider(hfDesc, groundBody);

    // 2. Player kinematic capsule at safe campus plaza spawn
    const [sx, , sz] = worldData.spawnPoint;
    const sy = sampleTerrainHeight(sx, sz) + 1.05;
    const playerBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(sx, sy, sz)
    );
    const playerCollider = world.createCollider(
      RAPIER.ColliderDesc.capsule(0.52, 0.36).setFriction(0.2),
      playerBody
    );

    const charController = world.createCharacterController(0.06);
    charController.enableAutostep(0.42, 0.25, true);
    charController.enableSnapToGround(0.35);
    charController.setMaxSlopeClimbAngle((48 * Math.PI) / 180);
    charController.setMinSlopeSlideAngle((52 * Math.PI) / 180);
    charController.setApplyImpulsesToDynamicBodies(true);

    const instance = new PhysicsWorld(world, charController, playerBody, playerCollider);

    // 3. Building static colliders from OSM footprints
    instance.buildBuildingColliders(worldData);

    // 4. Spawn drivable physics vehicles
    for (const spec of vehicleSpecs) {
      instance.spawnVehicle(spec);
    }

    return instance;
  }

  private buildBuildingColliders(worldData: H12WorldData): void {
    for (const b of worldData.buildings) {
      const [cx, cz] = b.centroid;
      const baseH = sampleTerrainHeight(cx, cz);
      const halfW = Math.max(2.0, (b.bbox.maxX - b.bbox.minX) * 0.48);
      const halfD = Math.max(2.0, (b.bbox.maxZ - b.bbox.minZ) * 0.48);
      const halfH = b.height * 0.5 + 1.5;

      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(cx, baseH + b.height * 0.5 - 1.5, cz)
      );

      // Prefer exact convex hull of extruded OSM footprint where valid; fall back to clean OBB
      let colliderDesc: RAPIER.ColliderDesc | null = null;
      if (b.footprint.length >= 3 && b.footprint.length <= 24) {
        const verts: number[] = [];
        for (const [fx, fz] of b.footprint) {
          verts.push(fx - cx, -halfH, fz - cz);
          verts.push(fx - cx, halfH, fz - cz);
        }
        colliderDesc = RAPIER.ColliderDesc.convexHull(new Float32Array(verts));
      }
      if (!colliderDesc) {
        colliderDesc = RAPIER.ColliderDesc.cuboid(halfW, halfH, halfD);
      }
      colliderDesc.setFriction(0.6).setRestitution(0.05);
      const col = this.world.createCollider(colliderDesc, body);
      this.buildingColliderHandles.add(col.handle);
    }
  }

  private spawnVehicle(spec: VehicleSpec): void {
    const [vx, , vz] = spec.spawnPosition;
    const vy = sampleTerrainHeight(vx, vz) + spec.heightM * 0.5 + spec.suspensionRestM + 0.15;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spec.spawnYawRad);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(vx, vy, vz)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(0.28)
      .setAngularDamping(2.4)
      .setCanSleep(false);

    const body = this.world.createRigidBody(bodyDesc);
    const colDesc = RAPIER.ColliderDesc.cuboid(
      spec.widthM * 0.48,
      spec.heightM * 0.36,
      spec.lengthM * 0.48
    )
      .setDensity(spec.massKg / (spec.widthM * spec.heightM * spec.lengthM))
      .setFriction(0.4)
      .setRestitution(0.08);
    const collider = this.world.createCollider(colDesc, body);

    this.vehicles.set(spec.id, {
      spec,
      body,
      collider,
      position: new THREE.Vector3(vx, vy, vz),
      quaternion: q,
      speedMs: 0,
      steerAngle: 0,
      wheelSpinRad: 0,
      wheelCompressions: [0.5, 0.5, 0.5, 0.5],
      braking: false,
      throttle: 0,
    });
  }

  public getVehicleStates(): Map<string, VehiclePhysicsState> {
    return this.vehicles;
  }

  public getVehicleState(id: string): VehiclePhysicsState | undefined {
    return this.vehicles.get(id);
  }

  public teleportPlayer(x: number, z: number, yaw?: number): void {
    if (!this.playerColliderEnabled) {
      this.playerCollider.setEnabled(true);
      this.playerColliderEnabled = true;
    }
    const y = sampleTerrainHeight(x, z) + 1.05;
    this.playerBody.setNextKinematicTranslation({ x, y, z });
    this.playerBody.setTranslation({ x, y, z }, true);
    this.playerVelX = 0;
    this.playerVelY = 0;
    this.playerVelZ = 0;
    this.playerGrounded = true;
    if (yaw !== undefined) this.playerYaw = yaw;
  }

  public getPlayerPosition(): THREE.Vector3 {
    const t = this.playerBody.translation();
    return new THREE.Vector3(t.x, t.y - 0.88, t.z);
  }

  public getPlayerYaw(): number {
    return this.playerYaw;
  }

  public stepPlayerOnFoot(
    dt: number,
    moveForward: number,
    moveRight: number,
    cameraYaw: number,
    sprint: boolean,
    jump: boolean,
    crouch: boolean
  ): PlayerPhysicsOutput {
    this.playerCrouching = crouch;
    const maxSpeed = crouch ? 2.4 : sprint ? 8.2 : 4.6;

    // Movement vector aligned with camera horizontal orientation
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    let wishX = fwdX * moveForward + rightX * moveRight;
    let wishZ = fwdZ * moveForward + rightZ * moveRight;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 1e-4) {
      wishX /= wishLen;
      wishZ /= wishLen;
      const targetYaw = Math.atan2(wishX, wishZ);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, dt * 11);
    }

    const accel = this.playerGrounded ? 18 : 6;
    const targetVx = wishX * maxSpeed * Math.min(1, wishLen);
    const targetVz = wishZ * maxSpeed * Math.min(1, wishLen);
    const blend = Math.min(1, dt * accel);
    this.playerVelX += (targetVx - this.playerVelX) * blend;
    this.playerVelZ += (targetVz - this.playerVelZ) * blend;

    if (this.playerGrounded) {
      this.playerVelY = jump && !crouch ? 6.2 : -0.8;
    } else {
      this.playerVelY = Math.max(-24, this.playerVelY - 19.6 * dt);
    }

    const desiredMove = {
      x: this.playerVelX * dt,
      y: this.playerVelY * dt,
      z: this.playerVelZ * dt,
    };

    this.charController.computeColliderMovement(this.playerCollider, desiredMove);
    const corrected = this.charController.computedMovement();
    this.playerGrounded = this.charController.computedGrounded();

    const cur = this.playerBody.translation();
    let nx = cur.x + corrected.x;
    let ny = cur.y + corrected.y;
    let nz = cur.z + corrected.z;

    // Keep player inside playable H-12 boundary & snap cleanly to analytical ground height
    nx = Math.max(-505, Math.min(505, nx));
    nz = Math.max(-505, Math.min(505, nz));
    const minGroundY = sampleTerrainHeight(nx, nz) + 0.88;
    if (ny <= minGroundY + 0.04 && this.playerVelY <= 0.1) {
      ny = Math.max(ny, minGroundY);
      this.playerVelY = 0;
      this.playerGrounded = true;
    } else if (ny < minGroundY) {
      ny = minGroundY;
      this.playerVelY = 0;
      this.playerGrounded = true;
    }

    this.playerBody.setNextKinematicTranslation({ x: nx, y: ny, z: nz });

    return {
      position: new THREE.Vector3(nx, ny - 0.88, nz),
      yaw: this.playerYaw,
      speedMs: Math.hypot(this.playerVelX, this.playerVelZ),
      grounded: this.playerGrounded,
      crouching: this.playerCrouching,
      sprinting: sprint && wishLen > 0.1 && !crouch,
    };
  }

  public stepVehicles(
    dt: number,
    activeVehicleId: string | null,
    throttleInput: number,
    steerInput: number,
    handbrake: boolean
  ): void {
    // Disable kinematic player capsule collider while driving so it never collides with
    // or forces the dynamic vehicle chassis beneath the terrain heightfield.
    const shouldEnablePlayerCollider = activeVehicleId === null;
    if (this.playerColliderEnabled !== shouldEnablePlayerCollider) {
      this.playerCollider.setEnabled(shouldEnablePlayerCollider);
      this.playerColliderEnabled = shouldEnablePlayerCollider;
    }

    const upWorld = new THREE.Vector3(0, 1, 0);

    for (const [id, v] of this.vehicles) {
      const isDriven = id === activeVehicleId;
      const spec = v.spec;

      const t = v.body.translation();
      const r = v.body.rotation();
      const pos = new THREE.Vector3(t.x, t.y, t.z);
      const quat = new THREE.Quaternion(r.x, r.y, r.z, r.w);

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quat).normalize();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat).normalize();
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize();

      const linVel = v.body.linvel();
      const vel = new THREE.Vector3(linVel.x, linVel.y, linVel.z);
      const forwardSpeed = vel.dot(forward);
      const lateralSpeed = vel.dot(right);
      const maxSpeedMs = spec.maxSpeedKmh / 3.6;

      // Smooth steering angle with speed-sensitive attenuation
      const speedRatio = Math.min(1, Math.abs(forwardSpeed) / 28);
      const targetSteer = isDriven ? -steerInput * spec.maxSteerRad * (1 - speedRatio * 0.45) : 0;
      v.steerAngle += (targetSteer - v.steerAngle) * Math.min(1, dt * 8.5);
      v.throttle = isDriven ? throttleInput : 0;

      // 4-wheel raycast spring-damper suspension
      const halfWB = spec.wheelbaseM * 0.5;
      const halfTW = spec.trackWidthM * 0.5;
      const wheelLocalOffsets: [number, number, number][] = [
        [-halfTW, -spec.heightM * 0.25, -halfWB], // FL
        [halfTW, -spec.heightM * 0.25, -halfWB], // FR
        [-halfTW, -spec.heightM * 0.25, halfWB], // RL
        [halfTW, -spec.heightM * 0.25, halfWB], // RR
      ];

      let groundedWheels = 0;
      const rayMaxLen = spec.suspensionRestM + spec.wheelRadiusM + 0.14;
      const mass = v.body.mass();

      for (let i = 0; i < 4; i++) {
        const local = wheelLocalOffsets[i]!;
        const worldOrigin = new THREE.Vector3(local[0], local[1], local[2])
          .applyQuaternion(quat)
          .add(pos);
        const groundY = sampleTerrainHeight(worldOrigin.x, worldOrigin.z);
        const distToGround = worldOrigin.y - groundY;

        if (distToGround <= rayMaxLen && up.y > 0.25) {
          groundedWheels += 1;
          const compression = Math.max(0, Math.min(1, (rayMaxLen - distToGround) / spec.suspensionRestM));
          v.wheelCompressions[i] = compression;

          const springForce = compression * spec.suspensionStiffness * (mass * 0.28);
          const dampingForce = -vel.y * spec.suspensionDamping * (mass * 0.25);
          const totalUp = Math.max(0, (springForce + dampingForce) * dt);

          v.body.applyImpulseAtPoint(
            { x: up.x * totalUp, y: up.y * totalUp, z: up.z * totalUp },
            { x: worldOrigin.x, y: worldOrigin.y, z: worldOrigin.z },
            true
          );
        } else {
          v.wheelCompressions[i] = 0;
        }
      }

      if (groundedWheels > 0) {
        let driveForce = 0;
        v.braking = false;

        if (isDriven) {
          if (handbrake) {
            v.braking = true;
            driveForce = -Math.sign(forwardSpeed) * Math.min(Math.abs(forwardSpeed) * mass * 6, spec.maxBrakeForce);
          } else if (throttleInput > 0.05) {
            if (forwardSpeed < -0.5) {
              v.braking = true;
              driveForce = spec.maxBrakeForce;
            } else if (forwardSpeed < maxSpeedMs) {
              driveForce = throttleInput * spec.maxEngineForce;
            }
          } else if (throttleInput < -0.05) {
            if (forwardSpeed > 0.5) {
              v.braking = true;
              driveForce = -spec.maxBrakeForce;
            } else if (forwardSpeed > -maxSpeedMs * 0.38) {
              driveForce = throttleInput * spec.maxEngineForce * 0.65;
            }
          } else {
            // Natural rolling resistance
            driveForce = -forwardSpeed * mass * 0.55;
          }
        } else {
          // Parked vehicles apply gentle holding brake so they never roll away on campus slopes
          driveForce = -forwardSpeed * mass * 4.5;
        }

        // Lateral tire grip (reduced slightly under handbrake for controlled turns)
        const grip = handbrake && isDriven ? spec.lateralGrip * 0.42 : spec.lateralGrip;
        const lateralForce = -lateralSpeed * mass * grip;

        const fx = (forward.x * driveForce + right.x * lateralForce) * dt;
        const fz = (forward.z * driveForce + right.z * lateralForce) * dt;
        v.body.applyImpulse({ x: fx, y: 0, z: fz }, true);

        // Steering yaw torque proportional to forward speed
        if (isDriven && Math.abs(forwardSpeed) > 0.25) {
          const dirSign = forwardSpeed >= 0 ? 1 : -1;
          const speedFactor = Math.min(1, Math.abs(forwardSpeed) / 7.5);
          const desiredYawRate = v.steerAngle * 2.75 * speedFactor * dirSign;
          const angVel = v.body.angvel();
          const yawImpulse = (desiredYawRate - angVel.y) * mass * 0.92 * dt;
          v.body.applyTorqueImpulse({ x: 0, y: yawImpulse, z: 0 }, true);
        }
      }

      // Self-righting stabilization torque so vehicles never get stuck upside-down
      const tiltAxis = new THREE.Vector3().crossVectors(up, upWorld);
      const tiltMag = tiltAxis.length();
      if (tiltMag > 0.02) {
        const stabilize = mass * (up.y < 0.45 ? 14 : 5.5) * dt;
        v.body.applyTorqueImpulse(
          {
            x: tiltAxis.x * stabilize,
            y: tiltAxis.y * stabilize,
            z: tiltAxis.z * stabilize,
          },
          true
        );
      }

      // Soft world boundary containment
      if (Math.abs(pos.x) > 495 || Math.abs(pos.z) > 495) {
        const clampedX = Math.max(-492, Math.min(492, pos.x));
        const clampedZ = Math.max(-492, Math.min(492, pos.z));
        v.body.setTranslation({ x: clampedX, y: sampleTerrainHeight(clampedX, clampedZ) + 1.2, z: clampedZ }, true);
        v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      }

      // Sync cached visual transforms, enforce terrain floor guard & wheel spin
      let t2 = v.body.translation();
      const minVehY = sampleTerrainHeight(t2.x, t2.z) + spec.heightM * 0.42;
      if (t2.y < minVehY) {
        const lv = v.body.linvel();
        v.body.setTranslation({ x: t2.x, y: minVehY + 0.04, z: t2.z }, true);
        if (lv.y < 0) {
          v.body.setLinvel({ x: lv.x, y: 0, z: lv.z }, true);
        }
        t2 = v.body.translation();
      }
      const r2 = v.body.rotation();
      v.position.set(t2.x, t2.y, t2.z);
      v.quaternion.set(r2.x, r2.y, r2.z, r2.w);
      v.speedMs = forwardSpeed;
      v.wheelSpinRad = (v.wheelSpinRad + (forwardSpeed / spec.wheelRadiusM) * dt) % (Math.PI * 2);

      // Keep kinematic player synced to driven vehicle (with player collider disabled)
      if (isDriven) {
        this.playerBody.setNextKinematicTranslation({ x: t2.x, y: t2.y + 0.6, z: t2.z });
      }
    }
  }

  public stepSimulation(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }

  /** Raycast static world colliders (buildings/terrain) to prevent camera clipping. */
  public raycastCameraObstacle(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDistance: number
  ): number | null {
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z }
    );
    const hit = this.world.castRay(
      ray,
      maxDistance,
      true,
      undefined,
      undefined,
      this.playerCollider,
      this.playerBody,
      (col) => this.buildingColliderHandles.has(col.handle)
    );
    return hit ? hit.timeOfImpact : null;
  }

  /** Check whether a candidate exit position beside a vehicle is clear of buildings. */
  public isPositionClearForExit(x: number, z: number): boolean {
    const y = sampleTerrainHeight(x, z) + 1.1;
    const ray = new RAPIER.Ray({ x, y: y + 8, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      10,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (col) => this.buildingColliderHandles.has(col.handle)
    );
    return hit === null;
  }

  public dispose(): void {
    this.world.free();
  }
}
