import * as THREE from 'three';

export interface CameraTargetState {
  position: THREE.Vector3;
  yaw: number;
  speedKmh: number;
  longAccel?: number;
  lateralSlip: number;
  pitch?: number;
  roll?: number;
  heave?: number;
  throttle: number;
  braking: boolean;
  overdriveActive: boolean;
  overdrivePerfect: boolean;
  shakeEnabled?: boolean;
  eyeOffset?: { x: number; y: number; z: number };
}

/**
 * First-person-only cockpit racing camera with subtle suspension heave,
 * acceleration/braking head response, cornering sway, restrained high-speed
 * vibration, and smooth menu/garage showcase orbits.
 */
export class GameCameraController {
  public readonly camera: THREE.PerspectiveCamera;
  private currentPos = new THREE.Vector3(0, 4, 10);
  private currentLook = new THREE.Vector3(0, 1, 0);
  private menuAngle = 0;
  private garageAngle = 0.72;
  private garageTargetAngle = 0.72;
  private garagePitch = 0.22;
  private garageDistance = 5.9;
  private shakeIntensity = 0;
  private currentRoll = 0;
  private currentHeadZ = 0;
  private currentHeadX = 0;
  private currentBrakeDip = 0;
  private baseFov = 66;
  private desiredPos = new THREE.Vector3();
  private desiredLook = new THREE.Vector3();
  private tmpVec = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(this.baseFov, aspect, 0.14, 900);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.copy(this.currentPos);
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(0.45, this.shakeIntensity + amount);
  }

  public orbitGarage(deltaX: number, deltaY: number): void {
    this.garageTargetAngle -= deltaX * 0.008;
    this.garagePitch = Math.max(0.08, Math.min(0.72, this.garagePitch + deltaY * 0.005));
  }

  public zoomGarage(delta: number): void {
    this.garageDistance = Math.max(4.2, Math.min(9.2, this.garageDistance + delta * 0.004));
  }

  public snapToCar(target: CameraTargetState): void {
    const fwdX = -Math.sin(target.yaw);
    const fwdZ = -Math.cos(target.yaw);
    const rightX = Math.cos(target.yaw);
    const rightZ = -Math.sin(target.yaw);
    const eo = target.eyeOffset ?? { x: -0.35, y: 1.075, z: -0.14 };

    this.currentHeadX = 0;
    this.currentHeadZ = 0;
    this.currentBrakeDip = 0;
    this.currentRoll = 0;

    this.currentPos.set(
      target.position.x + rightX * eo.x + fwdX * eo.z,
      target.position.y + eo.y,
      target.position.z + rightZ * eo.x + fwdZ * eo.z
    );
    this.currentLook.set(
      this.currentPos.x + fwdX * 32,
      this.currentPos.y - 0.15,
      this.currentPos.z + fwdZ * 32
    );
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public updateMenu(dt: number, carPos: THREE.Vector3, carYaw: number): void {
    this.menuAngle += dt * 0.14;
    const orbitYaw = carYaw + Math.PI * 0.78 + Math.sin(this.menuAngle) * 0.42;
    const dist = 7.4 + Math.sin(this.menuAngle * 0.7) * 0.55;
    const height = 2.0 + Math.cos(this.menuAngle * 0.55) * 0.35;

    this.desiredPos.set(
      carPos.x + Math.sin(orbitYaw) * dist,
      carPos.y + height,
      carPos.z + Math.cos(orbitYaw) * dist
    );
    this.desiredLook.set(
      carPos.x - Math.sin(carYaw) * 0.9,
      carPos.y + 0.95,
      carPos.z - Math.cos(carYaw) * 0.9
    );

    const k = 1 - Math.exp(-3.2 * dt);
    this.currentPos.lerp(this.desiredPos, k);
    this.currentLook.lerp(this.desiredLook, k);

    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);

    this.camera.fov += (50 - this.camera.fov) * k;
    this.camera.updateProjectionMatrix();
  }

  public updateGarage(dt: number, carPos: THREE.Vector3, carYaw: number, autoRotate = true): void {
    if (autoRotate) {
      this.garageTargetAngle += dt * 0.2;
    }
    const k = 1 - Math.exp(-6.5 * dt);
    this.garageAngle += (this.garageTargetAngle - this.garageAngle) * k;

    const yaw = carYaw + this.garageAngle;
    const horiz = Math.cos(this.garagePitch) * this.garageDistance;
    const vert = Math.sin(this.garagePitch) * this.garageDistance + 0.62;

    this.desiredPos.set(
      carPos.x + Math.sin(yaw) * horiz,
      carPos.y + vert,
      carPos.z + Math.cos(yaw) * horiz
    );
    this.tmpVec.set(carPos.x, carPos.y + 0.85, carPos.z);

    this.currentPos.lerp(this.desiredPos, k);
    this.currentLook.lerp(this.tmpVec, k);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);

    this.camera.fov += (42 - this.camera.fov) * k;
    this.camera.updateProjectionMatrix();
  }

  public updateRace(dt: number, target: CameraTargetState): void {
    const speedRatio = Math.min(1, target.speedKmh / 280);
    const eo = target.eyeOffset ?? { x: -0.35, y: 1.075, z: -0.14 };

    const forwardX = -Math.sin(target.yaw);
    const forwardZ = -Math.cos(target.yaw);
    const rightX = Math.cos(target.yaw);
    const rightZ = -Math.sin(target.yaw);

    // Smooth driver head inertia: gentle pullback on accel, slight forward dip on braking, lateral sway in turns
    const targetHeadZ = THREE.MathUtils.clamp((target.longAccel ?? 0) * -0.0028, -0.055, 0.045);
    const targetHeadX = THREE.MathUtils.clamp(-target.lateralSlip * 0.0075, -0.048, 0.048);
    const targetBrakeDip = target.braking && target.speedKmh > 18 ? -0.026 : 0;

    const headK = 1 - Math.exp(-9.0 * dt);
    this.currentHeadZ += (targetHeadZ - this.currentHeadZ) * headK;
    this.currentHeadX += (targetHeadX - this.currentHeadX) * headK;
    this.currentBrakeDip += (targetBrakeDip - this.currentBrakeDip) * (1 - Math.exp(-7.5 * dt));

    const eyeForwardOffset = eo.z + this.currentHeadZ;
    const eyeRightOffset = eo.x + this.currentHeadX;
    const eyeHeight = eo.y + (target.heave ?? 0) * 0.65 + this.currentBrakeDip;

    this.currentPos.set(
      target.position.x + rightX * eyeRightOffset + forwardX * eyeForwardOffset,
      target.position.y + eyeHeight,
      target.position.z + rightZ * eyeRightOffset + forwardZ * eyeForwardOffset
    );

    const lookPitch = (target.pitch ?? 0) * 4.4 + this.currentBrakeDip * 2.2;
    this.currentLook.set(
      this.currentPos.x + forwardX * 32,
      this.currentPos.y - 0.14 + lookPitch,
      this.currentPos.z + forwardZ * 32
    );

    // Restrained high-speed vibration, overdrive punch, and collision bump inside cockpit
    let shakeX = 0;
    let shakeY = 0;
    const shakeOn = target.shakeEnabled !== false;
    if (shakeOn) {
      if (target.speedKmh > 120) {
        const vib = Math.min(0.013, ((target.speedKmh - 120) / 145) * 0.013);
        shakeY += (Math.random() - 0.5) * vib;
        shakeX += (Math.random() - 0.5) * vib * 0.55;
      }
      if (target.overdriveActive) {
        const boostShake = target.overdrivePerfect ? 0.024 : 0.014;
        shakeX += (Math.random() - 0.5) * boostShake;
        shakeY += (Math.random() - 0.5) * boostShake;
      }
      if (this.shakeIntensity > 0.002) {
        shakeX += (Math.random() - 0.5) * this.shakeIntensity * 0.24;
        shakeY += (Math.random() - 0.5) * this.shakeIntensity * 0.24;
      }
    }
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 2.4);

    this.camera.position.set(this.currentPos.x + shakeX, this.currentPos.y + shakeY, this.currentPos.z);
    this.camera.lookAt(this.currentLook);

    const targetRoll = THREE.MathUtils.clamp((target.roll ?? 0) * 0.58, -0.042, 0.042);
    this.currentRoll += (targetRoll - this.currentRoll) * (1 - Math.exp(-9 * dt));
    this.camera.rotateZ(this.currentRoll);

    const speedCurve = speedRatio * 0.68 + speedRatio * speedRatio * 0.32;
    const targetFov = 66 + speedCurve * 19 + (target.overdrivePerfect ? 13 : target.overdriveActive ? 8 : 0);
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-7 * dt));
    this.camera.updateProjectionMatrix();
  }
}
