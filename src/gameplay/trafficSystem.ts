import * as THREE from 'three';
import type { GraphicsQuality } from '../types';
import type { TrackData } from '../tracks/trackData';

type TrafficKind = 'sedan' | 'hatchback' | 'suv' | 'coupe' | 'van';

interface TrafficCar {
  active: boolean;
  mesh: THREE.Group;
  wheels: THREE.Object3D[];
  kind: TrafficKind;
  distance: number;
  prevDistance: number;
  renderDistance: number;
  laneOffset: number;
  speedMs: number;
  baseSpeedMs: number;
  position: THREE.Vector3;
  yaw: number;
  wheelSpin: number;
  prevWheelSpin: number;
  hitCooldown: number;
  hornCooldown: number;
}

const TRAFFIC_COLORS = [
  { hex: 0x9aa3ae, metal: 0.85, rough: 0.24, coat: 0.9 }, // metallic silver
  { hex: 0x163254, metal: 0.78, rough: 0.22, coat: 1.0 }, // deep metallic blue
  { hex: 0x5c181f, metal: 0.72, rough: 0.24, coat: 1.0 }, // dark red
  { hex: 0xd4d9df, metal: 0.22, rough: 0.18, coat: 1.0 }, // pearl white
  { hex: 0x111318, metal: 0.35, rough: 0.14, coat: 1.0 }, // glossy black
  { hex: 0x3a404a, metal: 0.78, rough: 0.26, coat: 0.85 },// gunmetal grey
  { hex: 0x1c3a2d, metal: 0.76, rough: 0.24, coat: 0.95 },// metallic green
  { hex: 0x2c1d3c, metal: 0.74, rough: 0.24, coat: 1.0 }, // dark purple
  { hex: 0xa69c8e, metal: 0.78, rough: 0.25, coat: 0.9 }, // champagne silver
];

/**
 * Builds a smooth beveled automotive side silhouette via ExtrudeGeometry
 * (local -Z is forward) instead of primitive stacked boxes.
 */
function buildTrafficProfileGeometry(kind: TrafficKind): {
  geo: THREE.ExtrudeGeometry;
  length: number;
  width: number;
  wheelBase: number;
  wheelRadius: number;
  windZ: number;
  windY: number;
  rearZ: number;
  rearY: number;
} {
  const s = new THREE.Shape();
  let length = 4.4;
  let width = 1.78;
  let wheelBase = 2.65;
  let wheelRadius = 0.32;
  let windZ = -0.78;
  let windY = 1.05;
  let rearZ = 0.95;
  let rearY = 1.05;

  if (kind === 'coupe') {
    length = 4.32; width = 1.84; wheelBase = 2.58; wheelRadius = 0.33;
    s.moveTo(-2.16, 0.28);
    s.lineTo(-2.12, 0.62);
    s.quadraticCurveTo(-1.5, 0.82, -0.95, 0.84);
    s.lineTo(-0.22, 1.24);
    s.quadraticCurveTo(0.45, 1.32, 0.98, 1.2);
    s.lineTo(1.78, 0.86);
    s.lineTo(2.14, 0.78);
    s.lineTo(2.12, 0.28);
    windZ = -0.6; windY = 1.02; rearZ = 1.35; rearY = 1.0;
  } else if (kind === 'suv') {
    length = 4.6; width = 1.92; wheelBase = 2.78; wheelRadius = 0.38;
    s.moveTo(-2.3, 0.36);
    s.lineTo(-2.22, 0.86);
    s.quadraticCurveTo(-1.55, 1.02, -0.95, 1.05);
    s.lineTo(-0.35, 1.66);
    s.lineTo(1.55, 1.64);
    s.lineTo(2.15, 1.04);
    s.lineTo(2.26, 0.86);
    s.lineTo(2.24, 0.36);
    windZ = -0.68; windY = 1.34; rearZ = 1.84; rearY = 1.34;
  } else if (kind === 'van') {
    length = 4.15; width = 1.72; wheelBase = 2.6; wheelRadius = 0.32;
    s.moveTo(-2.05, 0.3);
    s.lineTo(-2.0, 0.84);
    s.lineTo(-1.35, 1.02);
    s.lineTo(-0.88, 1.78);
    s.lineTo(1.78, 1.78);
    s.lineTo(2.04, 1.18);
    s.lineTo(2.04, 0.3);
    windZ = -1.14; windY = 1.38; rearZ = 1.92; rearY = 1.44;
  } else if (kind === 'hatchback') {
    length = 3.95; width = 1.76; wheelBase = 2.48; wheelRadius = 0.31;
    s.moveTo(-1.98, 0.28);
    s.lineTo(-1.92, 0.66);
    s.quadraticCurveTo(-1.35, 0.84, -0.82, 0.86);
    s.lineTo(-0.18, 1.38);
    s.lineTo(1.22, 1.36);
    s.lineTo(1.88, 0.84);
    s.lineTo(1.94, 0.28);
    windZ = -0.5; windY = 1.1; rearZ = 1.54; rearY = 1.1;
  } else {
    // sedan
    length = 4.52; width = 1.82; wheelBase = 2.7; wheelRadius = 0.32;
    s.moveTo(-2.26, 0.28);
    s.lineTo(-2.18, 0.66);
    s.quadraticCurveTo(-1.55, 0.84, -0.95, 0.88);
    s.lineTo(-0.28, 1.38);
    s.quadraticCurveTo(0.45, 1.44, 1.05, 1.36);
    s.lineTo(1.62, 0.92);
    s.lineTo(2.22, 0.84);
    s.lineTo(2.22, 0.28);
    windZ = -0.64; windY = 1.12; rearZ = 1.34; rearY = 1.12;
  }
  s.closePath();

  const innerDepth = width * 0.82;
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.06,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(-Math.PI / 2);

  return { geo, length, width, wheelBase, wheelRadius, windZ, windY, rearZ, rearY };
}

/**
 * Pooled Ambient Civilian Traffic System with sculpted vehicle profiles
 * and smooth sub-tick distance/rotation interpolation (eliminates ALL jitter!).
 */
export class TrafficSystem {
  public readonly group = new THREE.Group();
  private readonly track: TrackData;
  private maxPool = 14;
  private pool: TrafficCar[] = [];
  private activeTarget = 8;
  private baseDensityTarget = 8;

  private sharedGeos: THREE.BufferGeometry[] = [];
  private sharedMats: THREE.Material[] = [];
  private tmpPt = new THREE.Vector3();
  private tmpTan = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();

  constructor(track: TrackData) {
    this.track = track;
    this.buildPool();
  }

  private buildPool(): void {
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x131519, roughness: 0.82 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xb0b8c4, metalness: 0.88, roughness: 0.26 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090d14,
      roughness: 0.08,
      metalness: 0.18,
      clearcoat: 0.9,
      envMapIntensity: 0.9,
    });
    const bumperMat = new THREE.MeshStandardMaterial({ color: 0x14171d, roughness: 0.65, metalness: 0.25 });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xfff4df,
      emissive: 0xffdeb0,
      emissiveIntensity: 2.0,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0xa6101e,
      emissive: 0xff182e,
      emissiveIntensity: 1.75,
    });

    this.sharedMats.push(tireMat, rimMat, glassMat, bumperMat, headMat, tailMat);

    const kinds: TrafficKind[] = ['sedan', 'hatchback', 'suv', 'coupe', 'van'];
    const lanes = [-5.8, 5.8, -5.8, 5.8, 5.6, -5.6];

    // Prebuild 1 sculpted profile geometry per vehicle class (reused across pool!)
    const profileMap: Record<TrafficKind, ReturnType<typeof buildTrafficProfileGeometry>> = {
      sedan: buildTrafficProfileGeometry('sedan'),
      hatchback: buildTrafficProfileGeometry('hatchback'),
      suv: buildTrafficProfileGeometry('suv'),
      coupe: buildTrafficProfileGeometry('coupe'),
      van: buildTrafficProfileGeometry('van'),
    };
    Object.values(profileMap).forEach((p) => this.sharedGeos.push(p.geo));

    const hlGeo = new THREE.BoxGeometry(0.32, 0.11, 0.08);
    const tlGeo = new THREE.BoxGeometry(0.36, 0.11, 0.08);
    const mirrorGeo = new THREE.BoxGeometry(0.18, 0.09, 0.14);
    this.sharedGeos.push(hlGeo, tlGeo, mirrorGeo);

    for (let i = 0; i < this.maxPool; i++) {
      const kind = kinds[i % kinds.length];
      const spec = profileMap[kind];
      const paintSpec = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];

      const bodyMat = new THREE.MeshPhysicalMaterial({
        color: paintSpec.hex,
        metalness: paintSpec.metal,
        roughness: paintSpec.rough,
        clearcoat: paintSpec.coat,
        clearcoatRoughness: 0.1,
        envMapIntensity: 0.95,
      });
      this.sharedMats.push(bodyMat);

      const root = new THREE.Group();

      // Sculpted beveled body
      const body = new THREE.Mesh(spec.geo, bodyMat);
      root.add(body);

      // Side window recess band + angled windshield + rear glass
      const winSideGeo = new THREE.BoxGeometry(spec.width * 0.92, 0.28, kind === 'van' ? 2.4 : kind === 'suv' ? 2.1 : 1.5);
      const winSide = new THREE.Mesh(winSideGeo, glassMat);
      winSide.position.set(0, spec.windY + 0.06, (spec.windZ + spec.rearZ) * 0.5);
      root.add(winSide);
      this.sharedGeos.push(winSideGeo);

      const frontGlassGeo = new THREE.PlaneGeometry(spec.width * 0.78, 0.56);
      const frontGlass = new THREE.Mesh(frontGlassGeo, glassMat);
      frontGlass.position.set(0, spec.windY, spec.windZ);
      frontGlass.rotation.x = kind === 'van' ? -0.45 : -0.95;
      root.add(frontGlass);
      this.sharedGeos.push(frontGlassGeo);

      // Front & rear dark bumpers + grille + license plate recess + SUV roof rails
      const bumpGeo = new THREE.BoxGeometry(spec.width * 0.94, 0.18, 0.22);
      const fBumper = new THREE.Mesh(bumpGeo, bumperMat);
      fBumper.position.set(0, 0.36, -spec.length * 0.5 + 0.04);
      const rBumper = new THREE.Mesh(bumpGeo, bumperMat);
      rBumper.position.set(0, 0.36, spec.length * 0.5 - 0.04);
      const grilleGeo = new THREE.BoxGeometry(spec.width * 0.44, 0.16, 0.06);
      const grille = new THREE.Mesh(grilleGeo, bumperMat);
      grille.position.set(0, 0.52, -spec.length * 0.5 - 0.01);
      const plateGeo = new THREE.BoxGeometry(0.36, 0.14, 0.04);
      const plate = new THREE.Mesh(plateGeo, rimMat);
      plate.position.set(0, 0.48, spec.length * 0.5 + 0.03);
      root.add(fBumper, rBumper, grille, plate);
      this.sharedGeos.push(bumpGeo, grilleGeo, plateGeo);

      if (kind === 'suv') {
        const railGeo = new THREE.BoxGeometry(0.06, 0.06, 1.85);
        for (const rx of [-0.62, 0.62]) {
          const rail = new THREE.Mesh(railGeo, bumperMat);
          rail.position.set(rx, 1.69, 0.55);
          root.add(rail);
        }
        this.sharedGeos.push(railGeo);
      }

      // Headlights, taillights & wing mirrors
      for (const sx of [-1, 1]) {
        const hl = new THREE.Mesh(hlGeo, headMat);
        hl.position.set(sx * spec.width * 0.33, 0.62, -spec.length * 0.5 - 0.01);
        root.add(hl);

        const tl = new THREE.Mesh(tlGeo, tailMat);
        tl.position.set(sx * spec.width * 0.33, 0.72, spec.length * 0.5 + 0.01);
        root.add(tl);

        const mirror = new THREE.Mesh(mirrorGeo, bodyMat);
        mirror.position.set(sx * (spec.width * 0.5 + 0.06), spec.windY - 0.14, spec.windZ - 0.06);
        root.add(mirror);
      }

      // Soft headlight road projection (subtle warm pool, no harsh blob!)
      const poolGeo = new THREE.PlaneGeometry(2.6, 8.2);
      poolGeo.rotateX(-Math.PI / 2);
      const poolMat = new THREE.MeshBasicMaterial({
        color: 0xffebd0,
        transparent: true,
        opacity: 0.055,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.set(0, 0.035, -spec.length * 0.5 - 4.1);
      root.add(pool);
      this.sharedGeos.push(poolGeo);
      this.sharedMats.push(poolMat);

      // 4 detailed wheels (tire + alloy hub rim)
      const tireGeo = new THREE.CylinderGeometry(spec.wheelRadius, spec.wheelRadius, 0.24, 16);
      tireGeo.rotateZ(Math.PI / 2);
      const rimGeo = new THREE.CylinderGeometry(spec.wheelRadius * 0.62, spec.wheelRadius * 0.62, 0.26, 10);
      rimGeo.rotateZ(Math.PI / 2);
      this.sharedGeos.push(tireGeo, rimGeo);

      const wheels: THREE.Object3D[] = [];
      const wzF = -spec.wheelBase * 0.5;
      const wzR = spec.wheelBase * 0.5;
      for (const wx of [-spec.width * 0.46, spec.width * 0.46]) {
        for (const wz of [wzF, wzR]) {
          const pivot = new THREE.Group();
          pivot.position.set(wx, spec.wheelRadius, wz);
          pivot.add(new THREE.Mesh(tireGeo, tireMat), new THREE.Mesh(rimGeo, rimMat));
          root.add(pivot);
          wheels.push(pivot);
        }
      }

      const startDist = 115 + (i / this.maxPool) * (this.track.totalLength - 140);
      const laneOffset = lanes[i % lanes.length];
      const baseSpeedMs = 15.5 + (i % 5) * 2.0;

      const car: TrafficCar = {
        active: false,
        mesh: root,
        wheels,
        kind,
        distance: startDist % this.track.totalLength,
        prevDistance: startDist % this.track.totalLength,
        renderDistance: startDist % this.track.totalLength,
        laneOffset,
        speedMs: baseSpeedMs,
        baseSpeedMs,
        position: new THREE.Vector3(),
        yaw: 0,
        wheelSpin: 0,
        prevWheelSpin: 0,
        hitCooldown: 0,
        hornCooldown: 0,
      };
      this.applyPoseFromDistance(car, car.distance, 0);
      this.group.add(root);
      this.pool.push(car);
    }
  }

  public setDensityByQuality(quality: GraphicsQuality): void {
    this.baseDensityTarget = quality === 'low' ? 4 : quality === 'medium' ? 8 : quality === 'auto' ? 12 : 14;
    this.applyActiveTarget(this.baseDensityTarget);
  }

  public setAdaptiveScale(scale: number): void {
    const target = Math.max(2, Math.round(this.baseDensityTarget * Math.max(0.4, Math.min(1, scale))));
    if (target !== this.activeTarget) {
      this.applyActiveTarget(target);
    }
  }

  private applyActiveTarget(count: number): void {
    this.activeTarget = Math.min(this.pool.length, Math.max(0, count));
    for (let i = 0; i < this.pool.length; i++) {
      this.pool[i].active = i < this.activeTarget;
      this.pool[i].mesh.visible = this.pool[i].active;
    }
  }

  public setEnabled(enabled: boolean): void {
    this.group.visible = enabled;
  }

  public getActiveCount(): number {
    return this.activeTarget;
  }

  private applyPoseFromDistance(car: TrafficCar, distMeters: number, spin: number): void {
    const t = (((distMeters / this.track.totalLength) % 1) + 1) % 1;
    this.track.sampleSmoothAtT(t, this.tmpPt, this.tmpTan, this.tmpRight);
    car.position.set(
      this.tmpPt.x + this.tmpRight.x * car.laneOffset,
      this.tmpPt.y,
      this.tmpPt.z + this.tmpRight.z * car.laneOffset
    );
    car.yaw = Math.atan2(-this.tmpTan.x, -this.tmpTan.z);
    car.mesh.position.copy(car.position);
    car.mesh.rotation.y = car.yaw;
    for (const w of car.wheels) {
      w.rotation.x = spin;
    }
  }

  /**
   * Advances ambient traffic simulation on the fixed 60Hz timestep.
   * Visual rendering uses applyInterpolation(alpha) for butter-smooth motion!
   */
  public step(
    dt: number,
    playerPos: THREE.Vector3,
    playerForwardSpeedMs: number,
    onPlayerBump?: (impactPos: THREE.Vector3, strength: number) => void,
    onTrafficHorn?: (pos: THREE.Vector3, pitchScale: number) => void
  ): void {
    if (!this.group.visible) return;
    const L = this.track.totalLength;

    for (let i = 0; i < this.pool.length; i++) {
      const car = this.pool[i];
      if (!car.active) continue;
      if (car.hitCooldown > 0) car.hitCooldown -= dt;
      if (car.hornCooldown > 0) car.hornCooldown -= dt;

      car.prevDistance = car.distance;
      car.prevWheelSpin = car.wheelSpin;

      // Maintain safe lane spacing
      let targetSpeed = car.baseSpeedMs;
      for (let j = 0; j < this.pool.length; j++) {
        if (i === j || !this.pool[j].active) continue;
        const other = this.pool[j];
        if (Math.abs(other.laneOffset - car.laneOffset) > 2.2) continue;
        let ahead = other.distance - car.distance;
        if (ahead < 0) ahead += L;
        if (ahead > 0 && ahead < 26) {
          targetSpeed = Math.min(targetSpeed, ahead < 13 ? 4.0 : other.speedMs * 0.86);
        }
      }

      // Smooth curve slowing
      const t = (((car.distance / L) % 1) + 1) % 1;
      const sample = this.track.sampleAtT(t);
      if (Math.abs(sample.curvature) > 0.08) {
        targetSpeed = Math.min(targetSpeed, 13.0);
      }

      car.speedMs += (targetSpeed - car.speedMs) * (1 - Math.exp(-3.4 * dt));
      car.distance = (car.distance + car.speedMs * dt) % L;
      car.wheelSpin -= (car.speedMs / 0.32) * dt;

      // Check player bumper bump against current physics pose
      const curSample = this.track.sampleAtT((((car.distance / L) % 1) + 1) % 1);
      const cx = curSample.point.x + curSample.right.x * car.laneOffset;
      const cz = curSample.point.z + curSample.right.z * car.laneOffset;
      if (car.hitCooldown <= 0) {
        const dx = playerPos.x - cx;
        const dz = playerPos.z - cz;
        const distSq = dx * dx + dz * dz;
        if (distSq < 11.8) {
          car.hitCooldown = 0.9;
          const strength = Math.min(1, 0.35 + Math.abs(playerForwardSpeedMs - car.speedMs) / 40);
          car.position.set(cx, curSample.point.y, cz);
          onPlayerBump?.(car.position, strength);
          if (car.hornCooldown <= 0 && onTrafficHorn) {
            car.hornCooldown = 6.5;
            onTrafficHorn(car.position, 0.88 + (i % 4) * 0.08);
          }
        } else if (distSq < 56 && Math.abs(playerForwardSpeedMs) > 30 && car.hornCooldown <= 0 && onTrafficHorn) {
          // Rare startled horn when player buzzes very close at high speed
          if (Math.random() < 0.08) {
            car.hornCooldown = 9.0;
            car.position.set(cx, curSample.point.y, cz);
            onTrafficHorn(car.position, 0.9 + (i % 3) * 0.07);
          }
        }
      }
    }
  }

  /**
   * Interpolates traffic car positions & wheel rotation smoothly between
   * previous and current 60Hz ticks (fixes ALL traffic jitter on 60/120/144Hz!).
   */
  public applyInterpolation(alpha: number): void {
    if (!this.group.visible) return;
    const L = this.track.totalLength;
    const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;

    for (let i = 0; i < this.pool.length; i++) {
      const car = this.pool[i];
      if (!car.active) continue;

      let dDelta = car.distance - car.prevDistance;
      if (dDelta < -L * 0.5) dDelta += L;
      if (dDelta > L * 0.5) dDelta -= L;
      const interpDist = ((car.prevDistance + dDelta * a) % L + L) % L;
      const interpSpin = car.prevWheelSpin + (car.wheelSpin - car.prevWheelSpin) * a;
      car.renderDistance = interpDist;
      this.applyPoseFromDistance(car, interpDist, interpSpin);
    }
  }

  public dispose(): void {
    this.sharedGeos.forEach((g) => g.dispose());
    this.sharedMats.forEach((m) => m.dispose());
  }
}
