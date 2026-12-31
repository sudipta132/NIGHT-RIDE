import type {
  AIDebugSnapshot,
  AIDifficulty,
  AIPersonalityId,
  AIStateLabel,
} from '../types';
import type { TrackData } from '../tracks/trackData';
import type { VehicleControlInput, VehicleState } from '../physics/vehiclePhysics';
import { OverdriveSystem } from './overdrive';

interface AIPersonalityProfile {
  id: AIPersonalityId;
  label: string;
  speedScale: number;      // multiplier on cornering & straight target speed
  brakeDecelFactor: number;// >1 = brakes later; <1 = brakes earlier
  overtakeBias: number;    // aggressiveness when passing
  driftTolerance: number;  // allows controlled tail slide in sharp bends
  mistakeChance: number;   // occasional brief wobble / late brake (beginner)
  preferredOffset: number; // default lateral bias relative to optimal racing line
}

export const AI_PROFILES: Record<AIPersonalityId, AIPersonalityProfile> = {
  aggressive: {
    id: 'aggressive',
    label: 'AGGRESSIVE',
    speedScale: 1.03,
    brakeDecelFactor: 1.12,
    overtakeBias: 1.0,
    driftTolerance: 0.72,
    mistakeChance: 0.0,
    preferredOffset: 1.1,
  },
  balanced: {
    id: 'balanced',
    label: 'BALANCED',
    speedScale: 0.96,
    brakeDecelFactor: 1.0,
    overtakeBias: 0.82,
    driftTolerance: 0.45,
    mistakeChance: 0.0,
    preferredOffset: -0.8,
  },
  technical: {
    id: 'technical',
    label: 'TECHNICAL',
    speedScale: 1.0,
    brakeDecelFactor: 0.96,
    overtakeBias: 0.75,
    driftTolerance: 0.88,
    mistakeChance: 0.0,
    preferredOffset: 0.0,
  },
  beginner: {
    id: 'beginner',
    label: 'BEGINNER',
    speedScale: 0.82,
    brakeDecelFactor: 0.76,
    overtakeBias: 0.55,
    driftTolerance: 0.25,
    mistakeChance: 0.14,
    preferredOffset: 1.8,
  },
};

export interface AIControlOutput {
  input: VehicleControlInput;
  overdriveMultiplier: number;
  overdriveActive: boolean;
  overdrivePerfect: boolean;
  debug: AIDebugSnapshot;
}

/**
 * Pure Pursuit Racing AI Controller with:
 * - Precomputed Racing Line waypoint navigation & curvature-based safe speed targets
 * - Real longitudinal braking-distance calculation
 * - Relative-speed vehicle detection, collision avoidance & clean overtaking lane shifts
 * - 4 distinct driving personalities (AGGRESSIVE / BALANCED / TECHNICAL / BEGINNER)
 * - Real OverdriveSystem integration (same energy, cooldown & boost rules as the player!)
 * - Multi-stage stuck / wrong-way / wall-pinned recovery (reverse -> steer out -> last-resort reset)
 * - Full live AIDebugSnapshot telemetry for the developer AI debug overlay & 3D path view
 */
export class AIDriver {
  private readonly track: TrackData;
  public readonly personality: AIPersonalityProfile;
  private readonly overdrive = new OverdriveSystem();
  private readonly aiName: string;
  private readonly id: string;

  private currentWpIdx = 0;
  private dynamicOffset = 0;
  private aiState: AIStateLabel = 'RACING';
  private stuckTimer = 0;
  private totalStuckTimer = 0;
  private recoverTimer = 0;
  private recoverSteer = 0;
  private mistakeTimer = 0;
  private mistakeOffset = 0;
  private lastTargetX = 0;
  private lastTargetY = 0;
  private lastTargetZ = 0;
  private lastTargetSpeedKmh = 0;
  private lastLatFromLine = 0;

  constructor(track: TrackData, id: string, name: string, personalityId: AIPersonalityId) {
    this.track = track;
    this.id = id;
    this.aiName = name;
    this.personality = AI_PROFILES[personalityId];
    this.dynamicOffset = this.personality.preferredOffset;
    this.reset();
  }

  public reset(): void {
    this.overdrive.reset();
    this.currentWpIdx = Math.max(0, this.track.racingLine.length - 2);
    this.dynamicOffset = this.personality.preferredOffset;
    this.aiState = 'RACING';
    this.stuckTimer = 0;
    this.totalStuckTimer = 0;
    this.recoverTimer = 0;
    this.recoverSteer = 0;
    this.mistakeTimer = 0;
    this.mistakeOffset = 0;
  }

  /**
   * Simulates the AI initiating its real Four-Tap Overdrive using the exact
   * same energy, cooldown & boost multiplier constraints as the human player.
   */
  private updateOverdrive(
    dt: number,
    self: VehicleState,
    upcomingCurv: number,
    isRecovering: boolean,
    isOvertaking: boolean,
    difficulty: AIDifficulty,
    nowMs: number
  ): void {
    this.overdrive.update(dt, self.speedKmh, self.isDrifting, nowMs);
    const od = this.overdrive.getState();

    // Activate only when energy ready, on a straightaway, not recovering
    const straightEnough = Math.abs(upcomingCurv) < 0.0085 && self.speedKmh > 105;
    const goodMoment = straightEnough || (isOvertaking && Math.abs(upcomingCurv) < 0.011);

    if (!isRecovering && goodMoment && od.phase === 'ready' && od.energy >= 72) {
      // Simulate realistic 4-tap interval quality based on personality & difficulty
      const baseInterval =
        difficulty === 'pro'
          ? 140
          : difficulty === 'easy'
          ? 310
          : this.personality.id === 'aggressive'
          ? 175
          : this.personality.id === 'beginner'
          ? 360
          : 235;
      this.overdrive.registerTap(nowMs);
      this.overdrive.registerTap(nowMs + baseInterval);
      this.overdrive.registerTap(nowMs + baseInterval * 2);
      this.overdrive.registerTap(nowMs + baseInterval * 3);
    }
  }

  public computeInput(
    dt: number,
    self: VehicleState,
    allVehicles: VehicleState[],
    playerProgress: number,
    selfProgress: number,
    difficulty: AIDifficulty,
    nowMs: number = performance.now()
  ): AIControlOutput {
    const line = this.track.racingLine;
    const N = line.length;

    const diffMult = difficulty === 'easy' ? 0.85 : difficulty === 'pro' ? 1.04 : 0.96;

    // 1. Track nearest racing-line waypoint using local window search
    let bestWp = this.currentWpIdx;
    let bestDistSq = Infinity;
    for (let offset = -10; offset <= 16; offset++) {
      const idx = (this.currentWpIdx + offset + N) % N;
      const wp = line[idx];
      const dx = self.position.x - wp.centerPoint.x;
      const dz = self.position.z - wp.centerPoint.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestWp = idx;
      }
    }
    if (bestDistSq > 1600) {
      // Global fallback if far off track
      for (let i = 0; i < N; i++) {
        const wp = line[i];
        const dx = self.position.x - wp.centerPoint.x;
        const dz = self.position.z - wp.centerPoint.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestWp = i;
        }
      }
    }
    this.currentWpIdx = bestWp;
    const currentWp = line[bestWp];

    const relX = self.position.x - currentWp.point.x;
    const relZ = self.position.z - currentWp.point.z;
    const latFromLine = relX * currentWp.right.x + relZ * currentWp.right.z;
    this.lastLatFromLine = latFromLine;

    const fwdX = -Math.sin(self.yaw);
    const fwdZ = -Math.cos(self.yaw);
    const rightX = Math.cos(self.yaw);
    const rightZ = -Math.sin(self.yaw);
    const headingDot = fwdX * currentWp.tangent.x + fwdZ * currentWp.tangent.z;

    // --- 2. MULTI-STAGE STUCK / WRONG-WAY / WALL-PINNED RECOVERY ---
    if (this.recoverTimer > 0) {
      this.recoverTimer -= dt;
      this.aiState = 'RECOVERING';
      this.overdrive.update(dt, self.speedKmh, false, nowMs);
      const out: VehicleControlInput = {
        throttle: 0,
        brake: 0.9, // Reverse smoothly off the wall
        steer: this.recoverSteer,
        handbrake: false,
      };
      return this.packOutput(self, currentWp, out, false, false, 1.0);
    }

    const huggingWallSlow =
      Math.abs(self.lateralOffset) > this.track.barrierOffset - 2.2 &&
      self.speedKmh < 52;
    if (self.speedKmh < 22 || headingDot < -0.35 || huggingWallSlow) {
      this.stuckTimer += dt;
      this.totalStuckTimer += dt;

      // Last-resort hard reset ONLY if genuinely trapped for > 3.8s
      if (this.totalStuckTimer > 3.8) {
        this.totalStuckTimer = 0;
        this.stuckTimer = 0;
        const resetYaw = Math.atan2(-currentWp.tangent.x, -currentWp.tangent.z);
        self.body.setTranslation(
          { x: currentWp.centerPoint.x, y: currentWp.centerPoint.y + 0.7, z: currentWp.centerPoint.z },
          true
        );
        self.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        self.body.setRotation(
          { x: 0, y: Math.sin(resetYaw * 0.5), z: 0, w: Math.cos(resetYaw * 0.5) },
          true
        );
        self.position.copy(currentWp.centerPoint);
        self.yaw = resetYaw;
        self.yawRate = 0;
        this.aiState = 'RESET';
      } else if (this.stuckTimer > 0.55) {
        this.stuckTimer = 0;
        this.recoverTimer = 0.72;
        this.recoverSteer = self.lateralOffset >= 0 ? -0.92 : 0.92;
        this.dynamicOffset = 0;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2.5);
      this.totalStuckTimer = Math.max(0, this.totalStuckTimer - dt * 1.5);
    }

    // --- 3. BEGINNER OCCASIONAL MISTAKE (subtle wobble / slightly wide line) ---
    if (this.personality.mistakeChance > 0) {
      if (this.mistakeTimer > 0) {
        this.mistakeTimer -= dt;
      } else if (Math.random() < this.personality.mistakeChance * dt * 0.4) {
        this.mistakeTimer = 1.4 + Math.random() * 1.0;
        this.mistakeOffset = (Math.random() < 0.5 ? -1 : 1) * (1.8 + Math.random() * 1.6);
      }
    }

    // --- 4. OVERTAKING & COLLISION AVOIDANCE ---
    let isOvertaking = false;
    let blockingTooClose = false;
    let desiredOffset =
      this.personality.preferredOffset + (this.mistakeTimer > 0 ? this.mistakeOffset : 0);

    // Pull gently toward road center when close to guardrails
    const maxSafeLane = currentWp.overtakeClearance;
    if (Math.abs(self.lateralOffset) > maxSafeLane - 1.2) {
      desiredOffset = -Math.sign(self.lateralOffset) * 1.8 - currentWp.racingOffset;
    }

    let closestForward = 999;
    for (const other of allVehicles) {
      if (other.id === self.id) continue;
      const dx = other.position.x - self.position.x;
      const dz = other.position.z - self.position.z;
      const fwdDist = dx * fwdX + dz * fwdZ;
      if (fwdDist < 1.2 || fwdDist > 28) continue;

      const relLat = dx * rightX + dz * rightZ;
      const closingSpeedMs = self.forwardSpeed - other.forwardSpeed;
      if (Math.abs(relLat) < 3.4 && fwdDist < closestForward) {
        closestForward = fwdDist;
        const shouldPass =
          closingSpeedMs > -2.5 || fwdDist < 15 || this.personality.overtakeBias > 0.7;
        if (shouldPass) {
          isOvertaking = true;
          const roomRight = maxSafeLane - other.lateralOffset;
          const roomLeft = maxSafeLane + other.lateralOffset;
          const passDir = roomRight >= roomLeft ? 1 : -1;
          const targetRoadLat = THREE.MathUtilsClamp(
            other.lateralOffset + passDir * 4.2,
            -maxSafeLane,
            maxSafeLane
          );
          desiredOffset = targetRoadLat - currentWp.racingOffset;
          if (fwdDist < 8.5 && Math.abs(relLat) < 2.2) {
            blockingTooClose = true;
          }
        }
      }
    }

    this.dynamicOffset += (desiredOffset - this.dynamicOffset) * (1 - Math.exp(-3.8 * dt));

    // --- 5. PURE PURSUIT STEERING CONTROLLER ---
    // Speed-scaled lookahead distance Ld (~11m slow -> ~28m fast)
    const speedMs = Math.max(0, self.forwardSpeed);
    const lookaheadM = Math.max(11, Math.min(28, 9.5 + speedMs * 0.34));
    const wpStepDist = this.track.totalLength / N;
    const stepsAhead = Math.max(1, Math.round(lookaheadM / wpStepDist));
    const targetWp = line[(bestWp + stepsAhead) % N];

    const finalRoadLat = THREE.MathUtilsClamp(
      targetWp.racingOffset + this.dynamicOffset,
      -maxSafeLane,
      maxSafeLane
    );
    const tx = targetWp.centerPoint.x + targetWp.right.x * finalRoadLat;
    const tz = targetWp.centerPoint.z + targetWp.right.z * finalRoadLat;
    this.lastTargetX = tx;
    this.lastTargetY = targetWp.centerPoint.y;
    this.lastTargetZ = tz;

    // Angle alpha from vehicle forward heading to lookahead target point
    const dx = tx - self.position.x;
    const dz = tz - self.position.z;
    const actualLd = Math.max(4, Math.hypot(dx, dz));
    const targetYaw = Math.atan2(-dx, -dz);
    let alpha = targetYaw - self.yaw;
    while (alpha > Math.PI) alpha -= Math.PI * 2;
    while (alpha < -Math.PI) alpha += Math.PI * 2;

    // Pure pursuit curvature: kappa = 2*sin(alpha)/Ld
    // steerAngle = atan(wheelbase * kappa)
    // NOTE: vehiclePhysics.ts maps input.steer = -1 -> LEFT (+yaw), +1 -> RIGHT (-yaw).
    const wheelbase = self.config.visual.wheelbase;
    const desiredSteerAngle = Math.atan((wheelbase * 2.0 * Math.sin(alpha)) / actualLd);
    const normalizedSteer = THREE.MathUtilsClamp(
      -desiredSteerAngle / (self.config.physics.maxSteerAngle * 0.78),
      -1,
      1
    );

    // --- 6. INTELLIGENT SPEED & BRAKING CONTROL ---
    const gap = playerProgress - selfProgress;
    const rubberBand = Math.max(-0.06, Math.min(0.11, gap * 0.35));
    const paceFactor = this.personality.speedScale * diffMult + rubberBand;

    // Look ahead along racing line for minimum safe speed
    let upcomingMinKmh = 300;
    let maxAbsCurv = 0;
    for (let s = 0; s <= 7; s++) {
      const wp = line[(bestWp + s) % N];
      if (wp.safeSpeedKmh < upcomingMinKmh) upcomingMinKmh = wp.safeSpeedKmh;
      if (Math.abs(wp.curvatureRadPerM) > maxAbsCurv) maxAbsCurv = Math.abs(wp.curvatureRadPerM);
    }

    const targetSpeedKmh = Math.max(
      78,
      Math.min(self.config.physics.maxSpeedKmh * paceFactor, upcomingMinKmh * paceFactor * this.personality.brakeDecelFactor)
    );
    this.lastTargetSpeedKmh = targetSpeedKmh;

    const speedErrKmh = targetSpeedKmh - self.speedKmh;
    let throttle = 0;
    let brake = 0;
    let handbrake = false;

    if (blockingTooClose) {
      throttle = 0.0;
      brake = 0.65;
      this.aiState = 'BRAKING';
    } else if (speedErrKmh < -22 || Math.abs(alpha) > 0.72) {
      throttle = 0.0;
      brake = THREE.MathUtilsClamp((-speedErrKmh) / 60 + 0.35, 0.35, 0.95);
      this.aiState = 'BRAKING';
    } else if (speedErrKmh < -6) {
      throttle = 0.25;
      brake = 0.38;
      this.aiState = 'CORNERING';
    } else {
      throttle = THREE.MathUtilsClamp(0.65 + (speedErrKmh / 45) * 0.35, 0.55, 1.0);
      brake = 0;
      this.aiState = isOvertaking ? 'OVERTAKING' : Math.abs(maxAbsCurv) > 0.01 ? 'CORNERING' : 'RACING';
    }

    // Controlled drift entry on tight hairpins for TECHNICAL / AGGRESSIVE personalities
    if (
      this.personality.driftTolerance > 0.65 &&
      Math.abs(alpha) > 0.42 &&
      self.speedKmh > 92 &&
      self.speedKmh < 165
    ) {
      handbrake = true;
      this.aiState = 'DRIFTING';
    }

    // --- 7. REAL OVERDRIVE INTEGRATION ---
    this.updateOverdrive(
      dt,
      self,
      maxAbsCurv,
      false,
      isOvertaking,
      difficulty,
      nowMs
    );

    const odActive = this.overdrive.isBoostActive();
    const odPerfect = this.overdrive.isPerfectActive();
    if (odActive) {
      this.aiState = 'OVERDRIVE';
    }

    return this.packOutput(
      self,
      currentWp,
      { throttle, brake, steer: normalizedSteer, handbrake },
      odActive,
      odPerfect,
      this.overdrive.getBoostMultiplier()
    );
  }

  private packOutput(
    self: VehicleState,
    currentWp: { index: number; checkpointIndex: number },
    input: VehicleControlInput,
    overdriveActive: boolean,
    overdrivePerfect: boolean,
    overdriveMultiplier: number
  ): AIControlOutput {
    return {
      input,
      overdriveMultiplier,
      overdriveActive,
      overdrivePerfect,
      debug: {
        id: this.id,
        name: this.aiName,
        personality: this.personality.id,
        state: this.aiState,
        waypointIndex: currentWp.index,
        targetSpeedKmh: Math.round(this.lastTargetSpeedKmh),
        currentSpeedKmh: Math.round(self.speedKmh),
        throttle: Number(input.throttle.toFixed(2)),
        brake: Number(input.brake.toFixed(2)),
        steer: Number(input.steer.toFixed(2)),
        lateralDistFromLine: Number(this.lastLatFromLine.toFixed(2)),
        checkpointIndex: currentWp.checkpointIndex,
        recoveryTimer: Number(Math.max(0, this.recoverTimer).toFixed(2)),
        overdriveEnergy: Math.round(this.overdrive.getState().energy),
        targetX: this.lastTargetX,
        targetY: this.lastTargetY,
        targetZ: this.lastTargetZ,
      },
    };
  }
}

function THREE_MathUtilsClamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
// Tiny local helper avoiding extra import overhead in headless Node tests
const THREE = { MathUtilsClamp: THREE_MathUtilsClamp };
