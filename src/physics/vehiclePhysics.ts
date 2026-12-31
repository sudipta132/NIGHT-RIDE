import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { CarConfig } from '../types';
import type { TrackData } from '../tracks/trackData';

export interface VehicleControlInput {
  throttle: number;   // 0..1
  brake: number;      // 0..1
  steer: number;      // -1 (left) .. +1 (right)
  handbrake: boolean;
}

export interface VehicleState {
  id: string;
  config: CarConfig;
  body: RAPIER.RigidBody;
  position: THREE.Vector3;
  prevPosition: THREE.Vector3;
  renderPosition: THREE.Vector3;
  yaw: number;
  prevYaw: number;
  renderYaw: number;
  yawRate: number;
  velocity: THREE.Vector3;
  forwardSpeed: number;     // m/s signed
  lateralSpeed: number;     // m/s signed
  speedKmh: number;
  steerAngle: number;       // positive = left (CCW), negative = right (CW)
  wheelSpin: number;
  gear: number;             // -1=R, 0=N, 1..6
  rpmRatio: number;         // 0..1
  isDrifting: boolean;
  isBraking: boolean;
  brakeHeat: number;        // 0..1 thermal rotor glow
  frontLoad: number;        // 0..1 normalized axle weight fraction
  rearLoad: number;         // 0..1 normalized axle weight fraction
  slipIntensity: number;    // 0..1 combined tire slip for skid marks & smoke
  driftScore: number;
  pitch: number;
  pitchVel: number;
  roll: number;
  rollVel: number;
  heave: number;
  nearestSampleIndex: number;
  lateralOffset: number;
  inTunnel: boolean;
  wrongWay: boolean;
  lastImpactStrength: number;
  lastImpactPos: THREE.Vector3;
  prevForwardSpeed: number;
}

/**
 * Rapier 3D Collision Foundation + Weight-Transfer Vehicle Dynamics Layer.
 * - Real Rapier WASM rigid bodies & static barrier colliders handle solid impacts.
 * - Dynamic axle weight transfer shifts grip between front and rear under accel/brake.
 * - Pacejka-inspired lateral slip curve produces progressive, controllable drifting
 *   that recovers smoothly on counter-steer without random spinning.
 * - Spring-damper suspension physics drives realistic pitch, roll, and heave.
 */
export class PhysicsWorld {
  public world!: RAPIER.World;
  private readonly track: TrackData;
  private vehicles: Map<string, VehicleState> = new Map();
  private initialized = false;
  private tempVec = new THREE.Vector3();
  private tempFwd = new THREE.Vector3();
  private simTime = 0;

  constructor(track: TrackData) {
    this.track = track;
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.buildTrackColliders();
    this.initialized = true;
  }

  private buildTrackColliders(): void {
    const stride = 6;
    const N = this.track.samples.length;
    const halfBarrier = 0.55;
    const barrierR = this.track.barrierOffset + 0.35;

    for (let i = 0; i < N; i += stride) {
      const a = this.track.samples[i];
      const b = this.track.samples[(i + stride) % N];

      for (const side of [-1, 1]) {
        const ax = a.point.x + a.right.x * side * barrierR;
        const az = a.point.z + a.right.z * side * barrierR;
        const bx = b.point.x + b.right.x * side * barrierR;
        const bz = b.point.z + b.right.z * side * barrierR;

        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        const my = (a.point.y + b.point.y) * 0.5 + 1.0;
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz);

        const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(mx, my, mz);
        const body = this.world.createRigidBody(bodyDesc);
        body.setRotation(
          { x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) },
          false
        );
        const colDesc = RAPIER.ColliderDesc.cuboid(halfBarrier, 1.8, segLen * 0.52)
          .setRestitution(0.28)
          .setFriction(0.02);
        this.world.createCollider(colDesc, body);
      }
    }
  }

  public addVehicle(id: string, config: CarConfig, position: THREE.Vector3, yaw: number): VehicleState {
    this.removeVehicle(id);

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y + 0.7, position.z)
      .setLinearDamping(0.2)
      .setAngularDamping(2.8)
      .lockRotations();

    const body = this.world.createRigidBody(bodyDesc);
    const halfW = config.visual.bodyWidth * 0.44;
    const halfL = config.visual.bodyLength * 0.46;
    const colDesc = RAPIER.ColliderDesc.cuboid(halfW, 0.55, halfL)
      .setDensity(config.physics.mass / (halfW * halfL * 4.4))
      .setRestitution(0.26)
      .setFriction(0.04);
    this.world.createCollider(colDesc, body);

    const state: VehicleState = {
      id,
      config,
      body,
      position: position.clone(),
      prevPosition: position.clone(),
      renderPosition: position.clone(),
      yaw,
      prevYaw: yaw,
      renderYaw: yaw,
      yawRate: 0,
      velocity: new THREE.Vector3(),
      forwardSpeed: 0,
      lateralSpeed: 0,
      speedKmh: 0,
      steerAngle: 0,
      wheelSpin: 0,
      gear: 1,
      rpmRatio: 0.16,
      isDrifting: false,
      isBraking: false,
      brakeHeat: 0,
      frontLoad: 0.5,
      rearLoad: 0.5,
      slipIntensity: 0,
      driftScore: 0,
      pitch: 0,
      pitchVel: 0,
      roll: 0,
      rollVel: 0,
      heave: 0,
      nearestSampleIndex: this.track.sampleCount - 5,
      lateralOffset: 0,
      inTunnel: false,
      wrongWay: false,
      lastImpactStrength: 0,
      lastImpactPos: new THREE.Vector3(),
      prevForwardSpeed: 0,
    };

    this.vehicles.set(id, state);
    return state;
  }

  public removeVehicle(id: string): void {
    const existing = this.vehicles.get(id);
    if (existing) {
      try {
        this.world.removeRigidBody(existing.body);
      } catch {
        // ignore
      }
      this.vehicles.delete(id);
    }
  }

  public getVehicle(id: string): VehicleState | undefined {
    return this.vehicles.get(id);
  }

  public getAllVehicles(): VehicleState[] {
    return Array.from(this.vehicles.values());
  }

  public resetVehiclePose(id: string, position: THREE.Vector3, yaw: number): void {
    const v = this.vehicles.get(id);
    if (!v) return;
    v.body.setTranslation({ x: position.x, y: position.y + 0.7, z: position.z }, true);
    v.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    v.body.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
    v.position.copy(position);
    v.prevPosition.copy(position);
    v.renderPosition.copy(position);
    v.yaw = yaw;
    v.prevYaw = yaw;
    v.renderYaw = yaw;
    v.yawRate = 0;
    v.velocity.set(0, 0, 0);
    v.forwardSpeed = 0;
    v.lateralSpeed = 0;
    v.speedKmh = 0;
    v.steerAngle = 0;
    v.gear = 1;
    v.rpmRatio = 0.16;
    v.isDrifting = false;
    v.isBraking = false;
    v.brakeHeat = 0;
    v.frontLoad = 0.5;
    v.rearLoad = 0.5;
    v.slipIntensity = 0;
    v.driftScore = 0;
    v.pitch = 0;
    v.pitchVel = 0;
    v.roll = 0;
    v.rollVel = 0;
    v.heave = 0;
    v.wrongWay = false;
    v.lastImpactStrength = 0;
    v.prevForwardSpeed = 0;
    const nearest = this.track.getNearestTrackPoint(position);
    v.nearestSampleIndex = nearest.sampleIndex;
  }

  public stepVehicle(
    id: string,
    input: VehicleControlInput,
    dt: number,
    overdriveMultiplier: number,
    steerSensitivity = 1.0,
    canDrive = true
  ): void {
    const v = this.vehicles.get(id);
    if (!v) return;

    // Capture previous physics transform strictly before advancing fixed step
    v.prevPosition.copy(v.position);
    v.prevYaw = v.yaw;

    const p = v.config.physics;
    const lin = v.body.linvel();
    v.velocity.set(lin.x, 0, lin.z);

    // Local forward (-Z rotated by yaw) and right (+X rotated by yaw)
    const fwdX = -Math.sin(v.yaw);
    const fwdZ = -Math.cos(v.yaw);
    const rightX = Math.cos(v.yaw);
    const rightZ = -Math.sin(v.yaw);

    let forwardSpeed = v.velocity.x * fwdX + v.velocity.z * fwdZ;
    let lateralSpeed = v.velocity.x * rightX + v.velocity.z * rightZ;

    v.prevForwardSpeed = v.forwardSpeed;
    v.lastImpactStrength = 0;

    // Detect collision impulse deceleration
    const speedDrop = v.prevForwardSpeed - forwardSpeed;
    if (speedDrop > 8.0) {
      v.lastImpactStrength = Math.min(1, (speedDrop - 6.5) / 24);
      v.lastImpactPos.copy(v.position).add(new THREE.Vector3(fwdX * 1.6, 0.52, fwdZ * 1.6));
    }

    const absFwdKmh = Math.abs(forwardSpeed) * 3.6;

    // Speed-sensitive steering (positive = left, negative = right)
    const speedSteerFactor = 1.0 - Math.min(0.48, (absFwdKmh / 295) * 0.48);
    const targetSteer = canDrive
      ? -input.steer * p.maxSteerAngle * speedSteerFactor * steerSensitivity
      : 0;
    v.steerAngle += (targetSteer - v.steerAngle) * (1 - Math.exp(-p.steeringRate * 4.2 * dt));

    const maxSpeedMs =
      (p.maxSpeedKmh / 3.6) * (overdriveMultiplier > 1 ? 1 + (overdriveMultiplier - 1) * 0.78 : 1);
    const revMaxMs = p.reverseSpeedKmh / 3.6;

    let isBraking = false;
    let longForceAccel = 0;

    if (!canDrive) {
      forwardSpeed *= Math.max(0, 1 - 7.0 * dt);
      lateralSpeed *= Math.max(0, 1 - 9.5 * dt);
      v.yawRate *= Math.max(0, 1 - 10 * dt);
    } else {
      // Engine torque curve
      if (input.throttle > 0.02) {
        if (forwardSpeed < -0.5) {
          const decel = p.brakeForce * input.throttle;
          forwardSpeed += decel * dt;
          longForceAccel += decel;
          isBraking = true;
        } else {
          const speedRatio = Math.max(0, Math.min(1, forwardSpeed / maxSpeedMs));
          // Stronger mid-range pull + realistic top-end taper
          const torqueCurve = 1.15 - 0.58 * speedRatio * speedRatio;
          const odBoost = overdriveMultiplier > 1 ? overdriveMultiplier * p.overdriveBonus : 1.0;
          const accel = p.engineForce * torqueCurve * odBoost * input.throttle;
          forwardSpeed += accel * dt;
          longForceAccel += accel;
        }
      }

      // Brake & Reverse
      if (input.brake > 0.02) {
        if (forwardSpeed > 0.7) {
          const decel = p.brakeForce * input.brake;
          forwardSpeed -= decel * dt;
          longForceAccel -= decel;
          isBraking = true;
        } else {
          const rev = p.engineForce * 0.58 * input.brake;
          forwardSpeed -= rev * dt;
          longForceAccel -= rev;
          isBraking = forwardSpeed > -0.2;
        }
      }

      // Handbrake scrubs modest speed while unloading rear grip
      if (input.handbrake) {
        forwardSpeed *= Math.max(0, 1 - 0.85 * dt);
        longForceAccel -= Math.abs(forwardSpeed) * 0.55;
        isBraking = true;
      }

      // Rolling resistance + aerodynamic drag
      const drag = p.dragCoeff * forwardSpeed * Math.abs(forwardSpeed) * 3.6;
      forwardSpeed -= drag * dt;
      if (input.throttle < 0.02 && input.brake < 0.02) {
        forwardSpeed *= Math.max(0, 1 - 1.05 * dt);
      }
      forwardSpeed = Math.max(-revMaxMs, Math.min(maxSpeedMs, forwardSpeed));

      // --- 4-WHEEL DYNAMIC LONGITUDINAL WEIGHT TRANSFER ---
      // ΔFz / W = (a_x * h_cg) / (L * g)
      const hCg = 0.48;
      const g = 9.81;
      const transfer = THREE.MathUtils.clamp(
        (-longForceAccel * hCg) / (v.config.visual.wheelbase * g * 2.4),
        -0.22,
        0.22
      );
      v.frontLoad = 0.5 + transfer;
      v.rearLoad = 0.5 - transfer;

      // Slip angle estimation (front vs rear)
      const speedSafe = Math.max(4.5, Math.abs(forwardSpeed));
      const slipAngle = Math.atan2(lateralSpeed, speedSafe);
      const absSlip = Math.abs(slipAngle);

      // Front bite benefits from brake weight transfer; rear grip drops on handbrake or high slip
      const isRwd = v.config.drivetrain === 'RWD';
      const frontGrip = p.lateralGrip * (0.88 + v.frontLoad * 0.34);
      const rearGripBase = input.handbrake
        ? p.driftGrip * 0.58
        : absSlip > 0.16 && (isRwd || input.throttle > 0.5)
        ? p.driftGrip
        : p.lateralGrip * (0.85 + v.rearLoad * 0.32);

      // Desired yaw rate from bicycle kinematics + gentle tail-out oversteer moment
      const moveSign = forwardSpeed >= -0.3 ? 1 : -1;
      const speedTurnRamp = Math.min(1, Math.abs(forwardSpeed) / 6.5);
      const oversteerBonus =
        input.handbrake || (rearGripBase < p.lateralGrip * 0.65 && Math.abs(v.steerAngle) > 0.08)
          ? 1.44
          : 1.06;
      const targetYawRate =
        v.steerAngle *
        oversteerBonus *
        speedTurnRamp *
        moveSign *
        (2.55 + Math.min(0.6, Math.abs(forwardSpeed) / 70));

      // Smooth yaw inertia so vehicle rotates with believable mass
      const yawResp = input.handbrake ? 8.5 : 10.5;
      v.yawRate += (targetYawRate - v.yawRate) * (1 - Math.exp(-yawResp * dt));
      v.yaw += v.yawRate * dt;

      // Centripetal velocity slip when turning hard (real momentum carries car outward!)
      const turnLateralPush = v.yawRate * forwardSpeed * (input.handbrake ? 0.34 : 0.2);
      lateralSpeed += turnLateralPush * dt;

      // Pacejka-inspired lateral friction damping (smooth breakaway & recovery!)
      const effectiveGrip = 0.42 * frontGrip + 0.58 * rearGripBase;
      const pacejkaCurve = Math.sin(1.42 * Math.atan(2.8 * Math.max(0.08, absSlip))) / Math.max(0.18, absSlip);
      const dampRate = effectiveGrip * Math.min(1.15, Math.max(0.42, pacejkaCurve * 0.62));
      lateralSpeed *= Math.exp(-dampRate * dt);
      lateralSpeed = Math.max(-20, Math.min(20, lateralSpeed));

      // Slip intensity for persistent skid marks, tire smoke, and squeal audio
      const rawSlip =
        (Math.abs(lateralSpeed) - 2.3) / 6.5 + (input.handbrake && absFwdKmh > 30 ? 0.55 : 0);
      v.slipIntensity = Math.max(0, Math.min(1, rawSlip));
    }

    // Reconstruct world velocity
    const newFwdX = -Math.sin(v.yaw);
    const newFwdZ = -Math.cos(v.yaw);
    const newRightX = Math.cos(v.yaw);
    const newRightZ = -Math.sin(v.yaw);

    const worldVx = newFwdX * forwardSpeed + newRightX * lateralSpeed;
    const worldVz = newFwdZ * forwardSpeed + newRightZ * lateralSpeed;

    v.body.setLinvel({ x: worldVx, y: 0, z: worldVz }, true);
    v.body.setRotation(
      { x: 0, y: Math.sin(v.yaw * 0.5), z: 0, w: Math.cos(v.yaw * 0.5) },
      true
    );

    v.forwardSpeed = forwardSpeed;
    v.lateralSpeed = lateralSpeed;
    v.speedKmh = Math.abs(forwardSpeed) * 3.6;
    v.isBraking = isBraking;
    v.isDrifting = v.slipIntensity > 0.25 && v.speedKmh > 38;

    // Thermal brake disc heating & airflow cooling
    if (isBraking && v.speedKmh > 40) {
      v.brakeHeat = Math.min(1, v.brakeHeat + dt * 1.45 * (v.speedKmh / 180));
    } else {
      v.brakeHeat = Math.max(0, v.brakeHeat - dt * (0.38 + v.speedKmh * 0.002));
    }

    if (v.isDrifting) {
      v.driftScore += Math.abs(lateralSpeed) * v.speedKmh * 0.09 * dt;
    }

    v.wheelSpin -= (forwardSpeed / v.config.visual.wheelRadius) * dt;

    // Automatic 6-speed gearbox & RPM curve (deterministic simTime, zero wall-clock jitter)
    if (forwardSpeed < -1.0) {
      v.gear = -1;
      v.rpmRatio = Math.min(0.95, 0.25 + (absFwdKmh / p.reverseSpeedKmh) * 0.7);
    } else if (v.speedKmh < 1.5 && input.throttle < 0.05) {
      v.gear = 1;
      v.rpmRatio = 0.14 + Math.sin(this.simTime * 14) * 0.01;
    } else {
      const ratios = p.gearRatios;
      let g = 1;
      for (let i = 1; i < ratios.length - 1; i++) {
        if (v.speedKmh >= ratios[i]) g = i + 1;
      }
      v.gear = Math.min(6, g);
      const low = ratios[v.gear - 1];
      const high = ratios[v.gear];
      const rawRpm = (v.speedKmh - low) / Math.max(10, high - low);
      v.rpmRatio = Math.max(0.22, Math.min(0.99, 0.26 + rawRpm * 0.72));
    }

    // Spring-damper suspension physics (pitch dive/squat + cornering roll; no noisy high-freq heave!)
    const targetPitch = THREE.MathUtils.clamp(
      -longForceAccel * 0.0014 - (overdriveMultiplier > 1 ? 0.02 : 0),
      -0.05,
      0.055
    );
    const targetRoll = THREE.MathUtils.clamp(
      v.yawRate * Math.min(1, v.speedKmh / 140) * 0.04,
      -0.068,
      0.068
    );

    const kSpring = 44;
    const cDamp = 9.8;
    v.pitchVel += ((targetPitch - v.pitch) * kSpring - v.pitchVel * cDamp) * dt;
    v.pitch += v.pitchVel * dt;
    v.rollVel += ((targetRoll - v.roll) * kSpring - v.rollVel * cDamp) * dt;
    v.roll += v.rollVel * dt;

    // Gentle speed-tied suspension settle instead of jittery sine vibration
    const targetHeave = v.speedKmh > 12 ? Math.sin(this.simTime * 4.5 + v.position.x * 0.08) * 0.003 : 0;
    v.heave += (targetHeave - v.heave) * (1 - Math.exp(-8 * dt));
  }

  public stepWorld(dt: number): void {
    if (!this.initialized) return;
    this.simTime += dt;
    this.world.timestep = dt;
    this.world.step();

    const maxOffset = this.track.barrierOffset - 1.15;
    for (const v of this.vehicles.values()) {
      const t = v.body.translation();
      this.tempVec.set(t.x, t.y, t.z);
      this.tempFwd.set(-Math.sin(v.yaw), 0, -Math.cos(v.yaw));
      const nearest = this.track.getNearestTrackPoint(this.tempVec, this.tempFwd, v.nearestSampleIndex);

      v.nearestSampleIndex = nearest.sampleIndex;
      v.lateralOffset = nearest.lateralOffset;
      v.inTunnel = nearest.sample.inTunnel;
      v.wrongWay = nearest.headingDot < -0.35 && v.speedKmh > 18;

      let px = t.x;
      let pz = t.z;

      if (Math.abs(nearest.lateralOffset) > maxOffset) {
        const clampedLat = Math.sign(nearest.lateralOffset) * maxOffset;
        px = nearest.sample.point.x + nearest.sample.right.x * clampedLat;
        pz = nearest.sample.point.z + nearest.sample.right.z * clampedLat;

        const lv = v.body.linvel();
        const dotRight = lv.x * nearest.sample.right.x + lv.z * nearest.sample.right.z;
        if (Math.sign(dotRight) === Math.sign(nearest.lateralOffset)) {
          const bounceNx = lv.x - nearest.sample.right.x * dotRight * 1.24;
          const bounceNz = lv.z - nearest.sample.right.z * dotRight * 1.24;
          v.body.setLinvel({ x: bounceNx * 0.86, y: 0, z: bounceNz * 0.86 }, true);
          if (Math.abs(dotRight) > 3.2) {
            v.lastImpactStrength = Math.max(v.lastImpactStrength, Math.min(0.95, Math.abs(dotRight) / 18));
            v.lastImpactPos.set(px, nearest.sample.point.y + 0.52, pz);
          }
        }
        v.body.setTranslation({ x: px, y: nearest.sample.point.y + 0.7, z: pz }, true);
      } else if (Math.abs(t.y - (nearest.sample.point.y + 0.7)) > 0.01) {
        // Silent Y correction without waking/fighting solver
        v.body.setTranslation({ x: px, y: nearest.sample.point.y + 0.7, z: pz }, false);
      }

      v.position.set(px, nearest.sample.point.y, pz);
    }
  }

  /**
   * Interpolates between previous and current fixed-timestep physics transforms.
   * Eliminates visual jitter completely across 60Hz / 120Hz / 144Hz / variable displays.
   */
  public computeInterpolatedTransforms(alpha: number): void {
    const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    for (const v of this.vehicles.values()) {
      v.renderPosition.lerpVectors(v.prevPosition, v.position, a);
      let dYaw = v.yaw - v.prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      v.renderYaw = v.prevYaw + dYaw * a;
    }
  }

  public dispose(): void {
    if (this.initialized) {
      try {
        this.world.free();
      } catch {
        // ignore
      }
      this.initialized = false;
    }
  }
}
