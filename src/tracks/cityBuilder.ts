import * as THREE from 'three';
import type { TrackData } from './trackData';
import {
  createArchitecturalTextureSet,
  createNeonSignTexture,
} from './textures';

export interface BuiltCity {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Modular Realistic Nighttime Urban City Builder.
 * - Replaces bare glowing colored boxes with 6 distinct PBR architectural families:
 *   0: Japanese Apartment Block (balcony ledges, fire escape frame, water tank)
 *   1: Glass Commercial Office Tower (podium, setback crown, vertical fins, spire)
 *   2: Tokyo Commercial Shopfront (awning canopy, side AC units, vertical signage)
 *   3: Industrial Weathered Brick Warehouse (monitor roof ridge, bay overhang, vents)
 *   4: Corrugated Metal Depot (steel trim, roof stacks, fence)
 *   5: Multi-Level Concrete Parking Structure (open slabs, corner pillars, core tower)
 * - Uses THREE.LOD so detailed trims render near the player and simplified silhouettes far away.
 * - Uses InstancedMesh for repeated roadside objects (utility poles, bollards, guardrail posts, skyline).
 * - Shares all PBR materials & unit geometries for minimal draw calls and mobile performance.
 */
export function buildRealisticCity(track: TrackData): BuiltCity {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const trackRes = track.samples;
  const N = trackRes.length;
  const barrierR = track.barrierOffset;

  // Shared PBR material library (6 architectural families!)
  const archSets = [0, 1, 2, 3, 4, 5].map((i) => createArchitecturalTextureSet(i));
  const archMats = archSets.map((set, i) => {
    const isGlassTower = i === 1;
    return new THREE.MeshStandardMaterial({
      map: set.albedo,
      normalMap: set.normal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: set.roughness,
      emissiveMap: set.emissive,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: isGlassTower ? 0.52 : 0.62, // ONLY tiny window panes have emissive > 0!
      roughness: isGlassTower ? 0.45 : 0.88,
      metalness: isGlassTower ? 0.58 : i === 4 ? 0.52 : 0.14,
      envMapIntensity: isGlassTower ? 0.68 : 0.35,
    });
  });

  const concreteTrimMat = new THREE.MeshStandardMaterial({
    color: 0x22252b,
    roughness: 0.86,
    metalness: 0.12,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x161a20,
    roughness: 0.52,
    metalness: 0.72,
  });
  const awningMatA = new THREE.MeshStandardMaterial({
    color: 0x243442,
    roughness: 0.78,
    metalness: 0.1,
  });
  const awningMatB = new THREE.MeshStandardMaterial({
    color: 0x3a2524,
    roughness: 0.78,
    metalness: 0.1,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xcc2238,
    emissive: 0xcc182e,
    emissiveIntensity: 1.6,
  });
  const pSignMat = new THREE.MeshStandardMaterial({
    color: 0x1e4c7a,
    emissive: 0x1f629c,
    emissiveIntensity: 0.85,
  });

  // Shared unit geometries
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  const spireGeo = new THREE.CylinderGeometry(0.06, 0.22, 14, 6);
  const beaconGeo = new THREE.SphereGeometry(0.42, 6, 6);
  const neonVertTexs = [0, 1, 2, 3, 4, 5].map((i) => createNeonSignTexture(i, true));
  const neonVertMats = neonVertTexs.map(
    (tex) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 0.65,
        roughness: 0.4,
        side: THREE.DoubleSide,
      })
  );
  const signVertGeo = new THREE.PlaneGeometry(2.1, 7.2);

  disposables.push(
    ...archSets.flatMap((s) => [s.albedo, s.normal, s.roughness, s.emissive]),
    ...archMats,
    concreteTrimMat,
    darkSteelMat,
    awningMatA,
    awningMatB,
    beaconMat,
    pSignMat,
    boxGeo,
    cylGeo,
    spireGeo,
    beaconGeo,
    ...neonVertTexs,
    ...neonVertMats,
    signVertGeo
  );

  // Deterministic pseudo-random helper so city layout is cohesive across reloads
  let seed = 4207;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const isClearOfTrack = (x: number, z: number, minDist: number): boolean => {
    const minSq = minDist * minDist;
    for (let i = 0; i < N; i += 4) {
      const p = trackRes[i].point;
      if ((x - p.x) ** 2 + (z - p.z) ** 2 < minSq) return false;
    }
    return true;
  };

  const addBox = (
    parent: THREE.Object3D,
    mat: THREE.Material,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number
  ) => {
    const m = new THREE.Mesh(boxGeo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // --- 1. MODULAR ARCHITECTURAL CLUSTERS WITH THREE.LOD ---
  for (let i = 0; i < N; i += 9) {
    const s = trackRes[i];
    if (s.inTunnel) continue;
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);

    for (const side of [-1, 1]) {
      const distOut = 23 + rand() * 14;
      const bx = s.point.x + s.right.x * side * distOut;
      const bz = s.point.z + s.right.z * side * distOut;
      if (!isClearOfTrack(bx, bz, 20.5)) continue;

      const family = Math.floor(rand() * 6);
      const faceX = -side; // points toward road

      const lod = new THREE.LOD();
      lod.position.set(bx, -6.2, bz);
      lod.rotation.y = yaw;

      const hi = new THREE.Group();
      const lo = new THREE.Group();

      if (family === 0) {
        // JAPANESE APARTMENT BLOCK (concrete ledges, balconies, fire escape, rooftop water tank)
        const w = 13 + rand() * 7;
        const d = 14 + rand() * 8;
        const h = 26 + rand() * 24;
        addBox(hi, archMats[0], w, h, d, 0, h * 0.5, 0);
        addBox(lo, archMats[0], w, h, d, 0, h * 0.5, 0);

        // Ground entrance canopy
        addBox(hi, concreteTrimMat, 1.8, 0.45, d * 0.45, faceX * (w * 0.5 + 0.9), 7.8, 0);
        // Projecting balcony ledges facing road
        const floors = Math.min(7, Math.floor((h - 10) / 4.2));
        for (let f = 0; f < floors; f++) {
          addBox(hi, concreteTrimMat, 1.2, 0.35, d * 0.86, faceX * (w * 0.5 + 0.55), 11 + f * 4.2, 0);
          addBox(hi, darkSteelMat, 0.14, 0.95, d * 0.86, faceX * (w * 0.5 + 1.1), 11.6 + f * 4.2, 0);
        }
        // Rooftop parapet & water tank
        addBox(hi, concreteTrimMat, w + 0.5, 1.0, d + 0.5, 0, h + 0.5, 0);
        const tank = new THREE.Mesh(cylGeo, darkSteelMat);
        tank.scale.set(2.8, 3.2, 2.8);
        tank.position.set(w * 0.18, h + 2.6, d * 0.15);
        hi.add(tank);
      } else if (family === 1) {
        // COMMERCIAL GLASS OFFICE TOWER (podium, setback crown, vertical fins, spire)
        const w = 14 + rand() * 9;
        const d = 14 + rand() * 10;
        const h = 44 + rand() * 44;
        addBox(hi, archMats[1], w, h, d, 0, h * 0.5, 0);
        addBox(lo, archMats[1], w, h, d, 0, h * 0.5, 0);

        // Stepped podium base
        addBox(hi, concreteTrimMat, w + 1.6, 10, d + 1.6, 0, 5, 0);
        // Architectural vertical steel fins on road-facing facade
        for (const fz of [-d * 0.32, 0, d * 0.32]) {
          addBox(hi, darkSteelMat, 0.65, h - 10, 0.45, faceX * (w * 0.5 + 0.25), 10 + (h - 10) * 0.5, fz);
        }
        // Setback crown penthouse & antenna spire
        const crownH = 10 + rand() * 12;
        addBox(hi, archMats[1], w * 0.68, crownH, d * 0.68, 0, h + crownH * 0.5, 0);
        addBox(lo, archMats[1], w * 0.68, crownH, d * 0.68, 0, h + crownH * 0.5, 0);
        addBox(hi, concreteTrimMat, w * 0.36, 3.2, d * 0.36, 0, h + crownH + 1.6, 0);
        if (h > 60) {
          const spire = new THREE.Mesh(spireGeo, darkSteelMat);
          spire.position.set(0, h + crownH + 8.5, 0);
          hi.add(spire);
          const beacon = new THREE.Mesh(beaconGeo, beaconMat);
          beacon.position.set(0, h + crownH + 15.6, 0);
          hi.add(beacon);
        }
      } else if (family === 2) {
        // TOKYO SHOPFRONT MID-RISE (awning canopy, AC condenser boxes, tasteful vertical blade sign)
        const w = 11 + rand() * 6;
        const d = 12 + rand() * 8;
        const h = 19 + rand() * 15;
        addBox(hi, archMats[2], w, h, d, 0, h * 0.5, 0);
        addBox(lo, archMats[2], w, h, d, 0, h * 0.5, 0);

        const awning = addBox(
          hi,
          rand() < 0.5 ? awningMatA : awningMatB,
          2.2,
          0.35,
          d * 0.92,
          faceX * (w * 0.5 + 1.05),
          8.4,
          0
        );
        awning.rotation.z = faceX * -0.18;
        // Rooftop AC units & parapet
        addBox(hi, concreteTrimMat, w + 0.4, 0.9, d + 0.4, 0, h + 0.45, 0);
        addBox(hi, darkSteelMat, 2.1, 1.8, 3.2, -faceX * 1.4, h + 1.6, d * 0.16);
        // Compact vertical blade sign (muted, never garish)
        if (rand() < 0.65) {
          const sm = neonVertMats[Math.floor(rand() * neonVertMats.length)];
          const sign = new THREE.Mesh(signVertGeo, sm);
          sign.position.set(faceX * (w * 0.5 + 1.05), Math.max(12, s.point.y + 13), d * 0.25);
          hi.add(sign);
        }
      } else if (family === 3) {
        // INDUSTRIAL BRICK WAREHOUSE (monitor roof ridge, loading bay canopy, exhaust stacks)
        const w = 15 + rand() * 8;
        const d = 18 + rand() * 10;
        const h = 14 + rand() * 8;
        addBox(hi, archMats[3], w, h, d, 0, h * 0.5, 0);
        addBox(lo, archMats[3], w, h, d, 0, h * 0.5, 0);
        // Roof monitor ridge
        addBox(hi, concreteTrimMat, w * 0.45, 2.4, d * 0.88, 0, h + 1.2, 0);
        // Loading bay overhang canopy
        addBox(hi, darkSteelMat, 2.4, 0.35, d * 0.68, faceX * (w * 0.5 + 1.15), 9.2, 0);
        // Vent pipes
        for (const pz of [-d * 0.28, d * 0.24]) {
          const pipe = new THREE.Mesh(cylGeo, darkSteelMat);
          pipe.scale.set(0.85, 4.5, 0.85);
          pipe.position.set(-faceX * 2.2, h + 2.2, pz);
          hi.add(pipe);
        }
      } else if (family === 4) {
        // CORRUGATED METAL INDUSTRIAL DEPOT
        const w = 14 + rand() * 8;
        const d = 16 + rand() * 10;
        const h = 15 + rand() * 9;
        addBox(hi, archMats[4], w, h, d, 0, h * 0.5, 0);
        addBox(lo, archMats[4], w, h, d, 0, h * 0.5, 0);
        // Steel corner pilasters
        for (const px of [-w * 0.5, w * 0.5]) {
          for (const pz of [-d * 0.5, d * 0.5]) {
            addBox(hi, darkSteelMat, 0.7, h + 0.5, 0.7, px, h * 0.5, pz);
          }
        }
        addBox(hi, concreteTrimMat, w + 0.4, 0.8, d + 0.4, 0, h + 0.4, 0);
      } else {
        // MULTI-LEVEL CONCRETE PARKING STRUCTURE
        const w = 16;
        const d = 18;
        const h = 21;
        addBox(hi, archMats[5], w, h, d, 0, h * 0.5, 0);
        addBox(lo, archMats[5], w, h, d, 0, h * 0.5, 0);
        // Projecting floor deck lips
        for (let floor = 0; floor < 4; floor++) {
          addBox(hi, concreteTrimMat, w + 0.9, 0.65, d + 0.9, 0, 7.5 + floor * 4.2, 0);
        }
        // Elevator core stair tower
        addBox(hi, concreteTrimMat, 4.5, h + 4.5, 4.5, -faceX * 3.8, (h + 4.5) * 0.5, d * 0.28);
        // Restrained blue parking "P" beacon panel
        addBox(hi, pSignMat, 0.4, 2.2, 2.2, faceX * (w * 0.5 + 0.35), 11.5, -d * 0.3);
      }

      lod.addLevel(hi, 0);
      lod.addLevel(lo, 155); // Switch to low-draw-call textured silhouette beyond 155m
      group.add(lod);
    }
  }

  // --- 2. INSTANCED ROADSIDE UTILITY POLES & GUARDRAIL H-POSTS ---
  const dummy = new THREE.Object3D();
  const utilPolePositions: Array<{ p: THREE.Vector3; yaw: number; side: number }> = [];
  const guardPostPositions: Array<{ p: THREE.Vector3; yaw: number }> = [];

  for (let i = 0; i < N; i += 6) {
    const s = trackRes[i];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    for (const side of [-1, 1]) {
      guardPostPositions.push({
        p: s.point.clone().addScaledVector(s.right, side * (barrierR + 0.14)),
        yaw,
      });
    }
    if (!s.inTunnel && i % 18 === 0) {
      utilPolePositions.push({
        p: s.point.clone().addScaledVector(s.right, barrierR + 2.8),
        yaw,
        side: 1,
      });
    }
  }

  // Guardrail vertical steel H-posts (1 draw call!)
  const gPostGeo = new THREE.BoxGeometry(0.16, 1.15, 0.18);
  const gPostMesh = new THREE.InstancedMesh(gPostGeo, darkSteelMat, guardPostPositions.length);
  guardPostPositions.forEach((gp, idx) => {
    dummy.position.set(gp.p.x, gp.p.y + 0.56, gp.p.z);
    dummy.rotation.set(0, gp.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    gPostMesh.setMatrixAt(idx, dummy.matrix);
  });
  group.add(gPostMesh);
  disposables.push(gPostGeo);

  // Roadside utility poles & crossarms (2 draw calls!)
  const uPoleGeo = new THREE.CylinderGeometry(0.09, 0.14, 9.2, 6);
  const uArmGeo = new THREE.BoxGeometry(2.4, 0.12, 0.12);
  const uPoles = new THREE.InstancedMesh(uPoleGeo, concreteTrimMat, utilPolePositions.length);
  const uArms = new THREE.InstancedMesh(uArmGeo, darkSteelMat, utilPolePositions.length);
  utilPolePositions.forEach((up, idx) => {
    dummy.position.set(up.p.x, up.p.y + 4.6, up.p.z);
    dummy.rotation.set(0, up.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    uPoles.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(up.p.x, up.p.y + 8.6, up.p.z);
    dummy.updateMatrix();
    uArms.setMatrixAt(idx, dummy.matrix);
  });
  group.add(uPoles, uArms);
  disposables.push(uPoleGeo, uArmGeo);

  // --- 2b. INSTANCED JAPANESE ROADSIDE TREES, BUSHES, FENCES & CONSTRUCTION CONES ---
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x241c17, roughness: 0.92, metalness: 0.04 });
  const foliageMat = new THREE.MeshStandardMaterial({ color: 0x132118, roughness: 0.88, metalness: 0.05 });
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xc2481d, roughness: 0.55, metalness: 0.1 });
  const drainMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.62, metalness: 0.68 });
  disposables.push(trunkMat, foliageMat, coneMat, drainMat);

  const treeCoords: THREE.Vector3[] = [];
  const bushCoords: THREE.Vector3[] = [];
  const coneCoords: THREE.Vector3[] = [];
  const drainCoords: Array<{ p: THREE.Vector3; yaw: number }> = [];

  for (let i = 0; i < N; i += 8) {
    const s = trackRes[i];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    // Curbside storm drain covers (every ~24m)
    if (i % 16 === 0) {
      drainCoords.push({
        p: s.point.clone().addScaledVector(s.right, -(track.roadWidth * 0.5 - 0.55)),
        yaw,
      });
    }
    if (s.inTunnel) continue;
    // Urban trees & bushes set neatly along sidewalk outer edge
    if (i % 16 === 0 && rand() > 0.25) {
      treeCoords.push(s.point.clone().addScaledVector(s.right, -(barrierR + 2.2)));
    }
    if (i % 12 === 0 && rand() > 0.4) {
      bushCoords.push(s.point.clone().addScaledVector(s.right, barrierR + 1.8));
    }
    // Occasional roadside construction cones
    if (i % 48 === 0 && rand() > 0.45) {
      for (let c = 0; c < 3; c++) {
        coneCoords.push(
          s.point
            .clone()
            .addScaledVector(s.right, barrierR - 0.7)
            .addScaledVector(s.tangent, c * 2.2)
        );
      }
    }
  }

  if (treeCoords.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 3.6, 6);
    const canopyGeo = new THREE.DodecahedronGeometry(1.9, 1);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, foliageMat, treeCoords.length);
    treeCoords.forEach((tp, idx) => {
      dummy.position.set(tp.x, tp.y + 1.8, tp.z);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.scale.set(1, 0.88 + (idx % 3) * 0.14, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tp.x, tp.y + 4.3, tp.z);
      dummy.scale.set(0.92 + (idx % 3) * 0.16, 0.78 + (idx % 2) * 0.22, 0.92 + (idx % 3) * 0.12);
      dummy.updateMatrix();
      canopies.setMatrixAt(idx, dummy.matrix);
    });
    group.add(trunks, canopies);
    disposables.push(trunkGeo, canopyGeo);
  }

  if (bushCoords.length > 0) {
    const bushGeo = new THREE.DodecahedronGeometry(0.9, 0);
    const bushes = new THREE.InstancedMesh(bushGeo, foliageMat, bushCoords.length);
    bushCoords.forEach((bp, idx) => {
      dummy.position.set(bp.x, bp.y + 0.55, bp.z);
      dummy.rotation.set(0, idx * 0.9, 0);
      dummy.scale.set(1.2, 0.72, 1.0);
      dummy.updateMatrix();
      bushes.setMatrixAt(idx, dummy.matrix);
    });
    group.add(bushes);
    disposables.push(bushGeo);
  }

  if (coneCoords.length > 0) {
    const coneGeo = new THREE.ConeGeometry(0.24, 0.68, 6);
    const cones = new THREE.InstancedMesh(coneGeo, coneMat, coneCoords.length);
    coneCoords.forEach((cp, idx) => {
      dummy.position.set(cp.x, cp.y + 0.34, cp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cones.setMatrixAt(idx, dummy.matrix);
    });
    group.add(cones);
    disposables.push(coneGeo);
  }

  if (drainCoords.length > 0) {
    const drainGeo = new THREE.PlaneGeometry(0.55, 0.95);
    drainGeo.rotateX(-Math.PI / 2);
    const drains = new THREE.InstancedMesh(drainGeo, drainMat, drainCoords.length);
    drainCoords.forEach((dc, idx) => {
      dummy.position.set(dc.p.x, dc.p.y + 0.028, dc.p.z);
      dummy.rotation.set(0, dc.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      drains.setMatrixAt(idx, dummy.matrix);
    });
    group.add(drains);
    disposables.push(drainGeo);
  }

  // --- 3. DISTANT TOKYO SKYLINE SILHOUETTE RING (1 draw call!) ---
  const ringCount = 56;
  const skylineMat = new THREE.MeshStandardMaterial({
    color: 0x0c0f16,
    emissiveMap: archSets[1].emissive,
    emissive: new THREE.Color(0x9ab0cc),
    emissiveIntensity: 0.22,
    roughness: 0.85,
    metalness: 0.25,
  });
  const skylineRing = new THREE.InstancedMesh(boxGeo, skylineMat, ringCount);
  for (let i = 0; i < ringCount; i++) {
    const angle = (i / ringCount) * Math.PI * 2;
    const radius = 360 + rand() * 115;
    const h = 55 + rand() * 145;
    dummy.position.set(140 + Math.cos(angle) * radius, h * 0.5 - 6.2, -10 + Math.sin(angle) * radius);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(24 + rand() * 28, h, 24 + rand() * 28);
    dummy.updateMatrix();
    skylineRing.setMatrixAt(i, dummy.matrix);
  }
  group.add(skylineRing);
  disposables.push(skylineMat);

  return {
    group,
    dispose: () => {
      for (const d of disposables) {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      }
    },
  };
}
