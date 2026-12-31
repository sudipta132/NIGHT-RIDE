import * as THREE from 'three';

export interface TrackSample {
  t: number;                 // 0..1 normalized along spline
  distance: number;          // meters from start line
  point: THREE.Vector3;
  tangent: THREE.Vector3;    // forward unit vector
  right: THREE.Vector3;      // right unit vector (XZ plane)
  normal: THREE.Vector3;     // up unit vector
  curvature: number;         // signed yaw rate hint
  inTunnel: boolean;
}

export interface CheckpointDef {
  index: number;
  t: number;
  distance: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  width: number;
  isFinishLine: boolean;
}

export interface NearestTrackResult {
  sampleIndex: number;
  sample: TrackSample;
  lateralOffset: number;     // signed distance along right vector (+right, -left)
  distSq: number;
  headingDot: number;
}

export interface RacingWaypoint {
  index: number;
  sampleIndex: number;
  point: THREE.Vector3;       // Optimal racing line XZ + road Y
  centerPoint: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  racingOffset: number;       // Signed lateral offset from centerline (apex cutting)
  curvatureRadPerM: number;   // Real curvature kappa = dTheta / ds (1/m)
  safeSpeedKmh: number;       // Physics-derived cornering speed target
  brakingZone: boolean;       // True where target speed drops sharply ahead
  overtakeClearance: number;  // Safe lateral half-width available for overtaking
  checkpointIndex: number;    // Nearest upcoming checkpoint
}

export class TrackData {
  public readonly name = 'SHINJUKU MIDNIGHT CIRCUIT';
  public readonly roadWidth = 18.0;          // 4-lane expressway
  public readonly sidewalkWidth = 3.2;
  public readonly barrierOffset = 9.4;       // Half-width + curb clearance
  public readonly totalLaps = 3;
  public readonly sampleCount = 640;

  public readonly curve: THREE.CatmullRomCurve3;
  public readonly totalLength: number;
  public readonly samples: TrackSample[] = [];
  public readonly checkpoints: CheckpointDef[] = [];
  public readonly racingLine: RacingWaypoint[] = [];

  // Normalized ranges [startT, endT] that are inside the underground tunnel
  public readonly tunnelRanges: Array<[number, number]> = [[0.46, 0.65]];

  constructor() {
    // Carefully laid out non-intersecting closed Tokyo expressway circuit
    // Clockwise flow with long start straight, sweeping highway bends, tunnel dip, chicane & drift hairpin
    const controlPoints = [
      new THREE.Vector3(0, 0, 0),          // Start/Finish straight
      new THREE.Vector3(0, 0, -110),       // Straightaway (Overdrive zone)
      new THREE.Vector3(14, 1.8, -210),    // Fast entry bend + slight rise
      new THREE.Vector3(78, 3.6, -280),    // Sweeping elevated expressway right
      new THREE.Vector3(178, 3.2, -295),   // Back expressway straight
      new THREE.Vector3(270, 1.4, -255),   // Wide drift corner entry
      new THREE.Vector3(315, -0.5, -172),  // Deep sweeping right
      new THREE.Vector3(290, -2.5, -75),   // Dip into tunnel approach
      new THREE.Vector3(228, -3.4, 8),     // Tunnel straight-curve
      new THREE.Vector3(162, -3.2, 72),    // Tunnel exit curve
      new THREE.Vector3(110, -0.8, 138),   // Technical S-chicane left
      new THREE.Vector3(156, 0.6, 214),    // Technical S-chicane right
      new THREE.Vector3(118, 0.8, 286),    // Final drift hairpin entry
      new THREE.Vector3(28, 0.4, 290),     // Hairpin apex
      new THREE.Vector3(-22, 0.2, 224),    // Exit onto main straight
      new THREE.Vector3(-8, 0, 118),       // Final sprint approach
    ];

    this.curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();

    const worldUp = new THREE.Vector3(0, 1, 0);
    const pts: THREE.Vector3[] = [];
    const tans: THREE.Vector3[] = [];

    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      pts.push(this.curve.getPointAt(t));
      tans.push(this.curve.getTangentAt(t).normalize());
    }

    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      const point = pts[i];
      const tangent = tans[i];
      const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

      const prevTan = tans[(i - 2 + this.sampleCount) % this.sampleCount];
      const nextTan = tans[(i + 2) % this.sampleCount];
      const deltaTan = new THREE.Vector3().subVectors(nextTan, prevTan);
      const curvature = deltaTan.dot(right);

      const inTunnel = this.tunnelRanges.some(([a, b]) => t >= a && t <= b);

      this.samples.push({
        t,
        distance: t * this.totalLength,
        point,
        tangent,
        right,
        normal,
        curvature,
        inTunnel,
      });
    }

    // Build 10 evenly spaced checkpoints around the circuit (index 0 = Start/Finish)
    const checkpointCount = 10;
    for (let i = 0; i < checkpointCount; i++) {
      const t = i / checkpointCount;
      const s = this.sampleAtT(t);
      this.checkpoints.push({
        index: i,
        t,
        distance: s.distance,
        point: s.point.clone(),
        tangent: s.tangent.clone(),
        right: s.right.clone(),
        width: this.roadWidth,
        isFinishLine: i === 0,
      });
    }

    // Build continuous smoothed Racing Line (every 4 track samples -> 160 waypoints, ~9.8m spacing)
    this.buildRacingLine();
  }

  private buildRacingLine(): void {
    const stride = 4;
    const wpCount = Math.floor(this.sampleCount / stride);
    const segLen = this.totalLength / wpCount;
    const rawOffsets: number[] = [];
    const kappas: number[] = [];

    for (let i = 0; i < wpCount; i++) {
      const si = i * stride;
      const sPrev = this.samples[(si - 10 + this.sampleCount) % this.sampleCount];
      const sNext = this.samples[(si + 10) % this.sampleCount];
      const arcDist = (20 / this.sampleCount) * this.totalLength;
      const dYaw = Math.atan2(
        sPrev.tangent.x * sNext.tangent.z - sPrev.tangent.z * sNext.tangent.x,
        sPrev.tangent.x * sNext.tangent.x + sPrev.tangent.z * sNext.tangent.z
      );
      // Signed curvature kappa = dTheta / ds (positive = turning RIGHT, negative = turning LEFT)
      const kappa = dYaw / Math.max(1, arcDist);
      kappas.push(kappa);

      // Apex-cutting lateral offset (stay safely well inside barriers)
      const apex = THREE.MathUtils.clamp(kappa * 135, -3.6, 3.6);
      rawOffsets.push(apex);
    }

    // 2-pass smoothing filter on racing offsets so line arcs flow naturally
    const offsets = [...rawOffsets];
    for (let pass = 0; pass < 2; pass++) {
      const prev = [...offsets];
      for (let i = 0; i < wpCount; i++) {
        offsets[i] =
          prev[(i - 2 + wpCount) % wpCount] * 0.12 +
          prev[(i - 1 + wpCount) % wpCount] * 0.22 +
          prev[i] * 0.32 +
          prev[(i + 1) % wpCount] * 0.22 +
          prev[(i + 2) % wpCount] * 0.12;
      }
    }

    // Physics-derived safe cornering speed: v = sqrt(mu_eff * g / |kappa|)
    const muEff = 1.48; // Arcade-sim wet street racing lateral grip envelope
    const g = 9.81;
    const speedsMs: number[] = kappas.map((k) => {
      const absK = Math.abs(k);
      if (absK < 0.004) return 82; // ~295 km/h straight
      const v = Math.sqrt((muEff * g) / absK);
      return Math.max(24, Math.min(82, v)); // 86 .. 295 km/h
    });

    // Backward braking propagation pass: v_i <= sqrt(v_{i+1}^2 + 2 * a_brake * ds)
    const brakeDecel = 14.5;
    for (let pass = 0; pass < 3; pass++) {
      for (let i = wpCount - 1; i >= 0; i--) {
        const nextSpeed = speedsMs[(i + 1) % wpCount];
        const maxEntry = Math.sqrt(nextSpeed * nextSpeed + 2 * brakeDecel * segLen);
        if (speedsMs[i] > maxEntry) speedsMs[i] = maxEntry;
      }
    }

    for (let i = 0; i < wpCount; i++) {
      const si = i * stride;
      const s = this.samples[si];
      const pt = s.point.clone().addScaledVector(s.right, offsets[i]);
      const nextSpd = speedsMs[(i + 2) % wpCount];
      const brakingZone = speedsMs[i] - nextSpd > 4.2 || Math.abs(kappas[i]) > 0.015;
      const cpIdx = Math.floor((s.t * this.checkpoints.length) % this.checkpoints.length);

      this.racingLine.push({
        index: i,
        sampleIndex: si,
        point: pt,
        centerPoint: s.point.clone(),
        tangent: s.tangent.clone(),
        right: s.right.clone(),
        racingOffset: offsets[i],
        curvatureRadPerM: kappas[i],
        safeSpeedKmh: speedsMs[i] * 3.6,
        brakingZone,
        overtakeClearance: this.barrierOffset - 2.8,
        checkpointIndex: cpIdx,
      });
    }
  }

  public isInTunnel(t: number): boolean {
    const wrapped = ((t % 1) + 1) % 1;
    return this.tunnelRanges.some(([a, b]) => wrapped >= a && wrapped <= b);
  }

  public sampleAtT(t: number): TrackSample {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * this.sampleCount) % this.sampleCount;
    return this.samples[idx];
  }

  /**
   * Smoothly interpolates track position, tangent, and right vector between
   * adjacent samples (eliminates discrete 2.45m stepping/jitter for traffic!).
   */
  public sampleSmoothAtT(
    t: number,
    outPoint: THREE.Vector3,
    outTangent: THREE.Vector3,
    outRight: THREE.Vector3
  ): void {
    const wrapped = ((t % 1) + 1) % 1;
    const f = wrapped * this.sampleCount;
    const idx0 = Math.floor(f) % this.sampleCount;
    const idx1 = (idx0 + 1) % this.sampleCount;
    const frac = f - Math.floor(f);

    const a = this.samples[idx0];
    const b = this.samples[idx1];
    outPoint.lerpVectors(a.point, b.point, frac);
    outTangent.lerpVectors(a.tangent, b.tangent, frac).normalize();
    outRight.lerpVectors(a.right, b.right, frac).normalize();
  }

  public getGridPose(slotIndex: number): { position: THREE.Vector3; yaw: number } {
    // 2x2 staggered grid just behind start/finish line
    const row = Math.floor(slotIndex / 2);
    const col = slotIndex % 2;
    const behindMeters = 9 + row * 8.5;
    const t = (((this.totalLength - behindMeters) / this.totalLength) % 1 + 1) % 1;
    const s = this.sampleAtT(t);
    const lateral = col === 0 ? -3.4 : 3.4;

    const position = s.point.clone().addScaledVector(s.right, lateral);
    // Vehicle local -Z is forward; yaw = atan2(-tangent.x, -tangent.z)
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    return { position, yaw };
  }

  public getNearestTrackPoint(
    worldPos: THREE.Vector3,
    headingForward?: THREE.Vector3,
    hintIndex?: number
  ): NearestTrackResult {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < this.sampleCount) {
      // Search local window first for O(1) performance
      const window = 26;
      for (let offset = -window; offset <= window; offset++) {
        const idx = (hintIndex + offset + this.sampleCount) % this.sampleCount;
        const p = this.samples[idx].point;
        const dx = worldPos.x - p.x;
        const dz = worldPos.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      // Fall back to global search if far away (e.g., teleport/reset)
      if (bestDistSq > 900) {
        bestDistSq = Infinity;
        for (let i = 0; i < this.sampleCount; i++) {
          const p = this.samples[i].point;
          const dx = worldPos.x - p.x;
          const dz = worldPos.z - p.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < this.sampleCount; i++) {
        const p = this.samples[i].point;
        const dx = worldPos.x - p.x;
        const dz = worldPos.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const sample = this.samples[bestIdx];
    const relX = worldPos.x - sample.point.x;
    const relZ = worldPos.z - sample.point.z;
    const lateralOffset = relX * sample.right.x + relZ * sample.right.z;

    let headingDot = 1;
    if (headingForward) {
      headingDot = headingForward.x * sample.tangent.x + headingForward.z * sample.tangent.z;
    }

    return {
      sampleIndex: bestIdx,
      sample,
      lateralOffset,
      distSq: bestDistSq,
      headingDot,
    };
  }
}
