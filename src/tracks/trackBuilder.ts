import * as THREE from 'three';
import type { TrackData } from './trackData';
import {
  createBarrierTexture,
  createFinishBannerTexture,
  createNeonSignTexture,
  createRadialGlowTexture,
  createRoadTextures,
  createStartFinishTexture,
  createTunnelWallTexture,
} from './textures';
import { buildRealisticCity } from './cityBuilder';
import { createNightSkyShaderMaterial, createVolumetricBeamMaterial } from '../engine/volumetrics';

export interface LampCoord {
  pos: THREE.Vector3;
  warm: boolean;
}

export interface BuiltTrack {
  group: THREE.Group;
  checkpointGates: THREE.Group[];
  lampCoords: LampCoord[];
  tunnelLampCoords: LampCoord[];
  volumetricMaterials: THREE.ShaderMaterial[];
  skyMaterial: THREE.ShaderMaterial;
  roadMaterial: THREE.MeshPhysicalMaterial;
  showroomReflector: THREE.Object3D | null;
  setQualityFlags: (opts: { volumetrics: boolean; planarReflection: boolean }) => void;
  dispose: () => void;
}

/**
 * Generates an atmospheric wet nighttime Japanese expressway district
 * around the closed TrackData spline with PBR normal-mapped asphalt,
 * volumetric streetlight beams, multi-tier skyscrapers, parking structures,
 * overhead expressway gantries, and a planar wet-road showcase reflector.
 */
export function buildTrackScene(track: TrackData): BuiltTrack {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const checkpointGates: THREE.Group[] = [];
  const lampCoords: LampCoord[] = [];
  const tunnelLampCoords: LampCoord[] = [];
  const volumetricMaterials: THREE.ShaderMaterial[] = [];

  const trackRes = track.samples;
  const N = trackRes.length;
  const halfRoad = track.roadWidth / 2;
  const halfSidewalk = halfRoad + track.sidewalkWidth;
  const barrierR = track.barrierOffset;

  // Textures
  const roadTex = createRoadTextures();
  const tunnelTex = createTunnelWallTexture();
  const barrierTex = createBarrierTexture();
  const startTex = createStartFinishTexture();
  const finishBannerTex = createFinishBannerTexture();
  const glowTex = createRadialGlowTexture('rgba(255,255,255,0.95)');
  const neonHorizTexs = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => createNeonSignTexture(i, false));

  disposables.push(
    roadTex.albedo,
    roadTex.roughness,
    roadTex.normal,
    roadTex.clearcoatRoughness,
    tunnelTex,
    barrierTex,
    startTex,
    finishBannerTex,
    glowTex,
    ...neonHorizTexs
  );

  // --- 1. SEAMLESS PROCEDURAL GLSL NIGHT SKY SHADER (zero rectangular seams!) ---
  const skyGeo = new THREE.SphereGeometry(820, 40, 24);
  const skyMat = createNightSkyShaderMaterial();
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);
  volumetricMaterials.push(skyMat); // Reuses uTime tick cleanly!
  disposables.push(skyGeo, skyMat);

  // --- 2. CITY GROUND PLANE ---
  const groundGeo = new THREE.PlaneGeometry(1900, 1900);
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x080b12,
    roughness: 0.72,
    metalness: 0.22,
  });
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(140, -6.2, -10);
  groundMesh.receiveShadow = true;
  group.add(groundMesh);
  disposables.push(groundGeo, groundMat);

  // --- 3. WET ASPHALT PBR ROAD RIBBON ---
  const roadVerts: number[] = [];
  const roadNorms: number[] = [];
  const roadUvs: number[] = [];
  const roadIndices: number[] = [];

  const skirtVerts: number[] = [];
  const skirtNorms: number[] = [];
  const skirtIndices: number[] = [];

  const swVerts: number[] = [];
  const swNorms: number[] = [];
  const swIndices: number[] = [];

  const uvRepeatLen = 28;
  for (let i = 0; i <= N; i++) {
    const s = trackRes[i % N];
    const dist = i === N ? track.totalLength : s.distance;
    const vCoord = dist / uvRepeatLen;

    const pL = s.point.clone().addScaledVector(s.right, -halfRoad);
    const pR = s.point.clone().addScaledVector(s.right, halfRoad);

    roadVerts.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
    roadNorms.push(0, 1, 0, 0, 1, 0);
    roadUvs.push(0, vCoord, 1, vCoord);

    const swL0 = s.point.clone().addScaledVector(s.right, -halfSidewalk);
    const swL1 = s.point.clone().addScaledVector(s.right, -halfRoad);
    const swR0 = s.point.clone().addScaledVector(s.right, halfRoad);
    const swR1 = s.point.clone().addScaledVector(s.right, halfSidewalk);

    swVerts.push(
      swL0.x, swL0.y + 0.18, swL0.z,
      swL1.x, swL1.y + 0.18, swL1.z,
      swR0.x, swR0.y + 0.18, swR0.z,
      swR1.x, swR1.y + 0.18, swR1.z
    );
    swNorms.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);

    skirtVerts.push(
      swL0.x, swL0.y + 0.18, swL0.z,
      swL0.x, -6.5, swL0.z,
      swR1.x, swR1.y + 0.18, swR1.z,
      swR1.x, -6.5, swR1.z
    );
    skirtNorms.push(
      -s.right.x, 0, -s.right.z,
      -s.right.x, 0, -s.right.z,
      s.right.x, 0, s.right.z,
      s.right.x, 0, s.right.z
    );

    if (i < N) {
      const b = i * 2;
      roadIndices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      const sb = i * 4;
      swIndices.push(
        sb, sb + 1, sb + 4, sb + 1, sb + 5, sb + 4,
        sb + 2, sb + 3, sb + 6, sb + 3, sb + 7, sb + 6
      );
      skirtIndices.push(
        sb, sb + 4, sb + 1, sb + 1, sb + 4, sb + 5,
        sb + 2, sb + 3, sb + 6, sb + 3, sb + 7, sb + 6
      );
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roadNorms, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  roadGeo.setIndex(roadIndices);

  // Realistic damp charcoal wet asphalt (small localized sheen/puddles — NO random mirror glare!)
  const roadMat = new THREE.MeshPhysicalMaterial({
    map: roadTex.albedo,
    roughnessMap: roadTex.roughness,
    normalMap: roadTex.normal,
    normalScale: new THREE.Vector2(1.05, 1.05),
    clearcoat: 0.28,
    clearcoatRoughness: 0.58,
    clearcoatRoughnessMap: roadTex.clearcoatRoughness,
    roughness: 0.92,
    metalness: 0.05,
    envMapIntensity: 0.36,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // Planar double-render Reflector removed for dark realistic art direction & ~2x FPS boost.
  const showroomReflector: THREE.Object3D | null = null;

  // Sidewalks
  const swGeo = new THREE.BufferGeometry();
  swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swVerts, 3));
  swGeo.setAttribute('normal', new THREE.Float32BufferAttribute(swNorms, 3));
  swGeo.setIndex(swIndices);
  const swMat = new THREE.MeshStandardMaterial({
    color: 0x1d2129,
    roughness: 0.66,
    metalness: 0.16,
    envMapIntensity: 1.0,
  });
  const swMesh = new THREE.Mesh(swGeo, swMat);
  swMesh.receiveShadow = true;
  group.add(swMesh);
  disposables.push(swGeo, swMat);

  // Bridge skirt
  const skirtGeo = new THREE.BufferGeometry();
  skirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtVerts, 3));
  skirtGeo.setAttribute('normal', new THREE.Float32BufferAttribute(skirtNorms, 3));
  skirtGeo.setIndex(skirtIndices);
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0x11151d,
    roughness: 0.88,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  group.add(new THREE.Mesh(skirtGeo, skirtMat));
  disposables.push(skirtGeo, skirtMat);

  // --- 4. REAL 3D CORRUGATED W-BEAM METAL GUARDRAILS + CONCRETE BASE CURB ---
  // Cross-section profile (x = inward offset from barrierR, y = height above road)
  // Top lip -> upper ridge -> recessed valley -> lower ridge -> bottom lip -> concrete curb
  const wProfile: Array<[number, number]> = [
    [0.14, 0.96],
    [0.02, 0.88],
    [0.11, 0.72],
    [0.02, 0.56],
    [0.14, 0.48],
    [0.18, 0.32],
    [0.24, 0.0],
  ];
  const P = wProfile.length;
  const barVerts: number[] = [];
  const barUvs: number[] = [];
  const barIndices: number[] = [];

  for (const side of [-1, 1]) {
    const baseVertex = barVerts.length / 3;
    for (let i = 0; i <= N; i++) {
      const s = trackRes[i % N];
      const u = (i === N ? track.totalLength : s.distance) / 10;
      for (let j = 0; j < P; j++) {
        const [inwardOff, py] = wProfile[j];
        const lat = side * (barrierR - inwardOff);
        barVerts.push(
          s.point.x + s.right.x * lat,
          s.point.y + py,
          s.point.z + s.right.z * lat
        );
        barUvs.push(u, j / (P - 1));
      }
    }
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < P - 1; j++) {
        const a = baseVertex + i * P + j;
        const b = a + 1;
        const c = a + P;
        const d = c + 1;
        if (side === 1) {
          barIndices.push(a, c, b, b, c, d);
        } else {
          barIndices.push(a, b, c, b, d, c);
        }
      }
    }
  }

  const barGeo = new THREE.BufferGeometry();
  barGeo.setAttribute('position', new THREE.Float32BufferAttribute(barVerts, 3));
  barGeo.setAttribute('uv', new THREE.Float32BufferAttribute(barUvs, 2));
  barGeo.setIndex(barIndices);
  barGeo.computeVertexNormals();
  const barMat = new THREE.MeshStandardMaterial({
    color: 0x4b535e, // weathered galvanized highway steel
    roughness: 0.44,
    metalness: 0.72,
    envMapIntensity: 0.65,
    side: THREE.DoubleSide,
  });
  const barMesh = new THREE.Mesh(barGeo, barMat);
  barMesh.receiveShadow = true;
  barMesh.castShadow = false;
  group.add(barMesh);
  disposables.push(barGeo, barMat);

  // Subtle small highway safety delineators (replaces big glowing rectangles!)
  const reflectorGeo = new THREE.BoxGeometry(0.08, 0.08, 0.24);
  const reflectorMatAmber = new THREE.MeshStandardMaterial({
    color: 0xc98a2e,
    emissive: 0xa66b18,
    emissiveIntensity: 0.65,
  });
  const reflectorMatWhite = new THREE.MeshStandardMaterial({
    color: 0xc4cfdb,
    emissive: 0x8ea4bd,
    emissiveIntensity: 0.55,
  });
  const reflectorStride = 8;
  const reflectorCount = Math.floor(N / reflectorStride);
  const leftReflectors = new THREE.InstancedMesh(reflectorGeo, reflectorMatWhite, reflectorCount);
  const rightReflectors = new THREE.InstancedMesh(reflectorGeo, reflectorMatAmber, reflectorCount);
  const dummy = new THREE.Object3D();

  for (let k = 0; k < reflectorCount; k++) {
    const s = trackRes[k * reflectorStride];
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    dummy.position.copy(s.point).addScaledVector(s.right, -(barrierR - 0.14));
    dummy.position.y += 0.72;
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    leftReflectors.setMatrixAt(k, dummy.matrix);

    dummy.position.copy(s.point).addScaledVector(s.right, barrierR - 0.14);
    dummy.position.y += 0.72;
    dummy.updateMatrix();
    rightReflectors.setMatrixAt(k, dummy.matrix);
  }
  group.add(leftReflectors, rightReflectors);
  disposables.push(reflectorGeo, reflectorMatAmber, reflectorMatWhite);

  // --- 5. UNDERGROUND TUNNEL ARCH ---
  for (const [startT, endT] of track.tunnelRanges) {
    const startIdx = Math.floor(startT * N);
    const endIdx = Math.floor(endT * N);
    const archSteps = 14;
    const archRadius = barrierR + 1.05;
    const archHeight = 8.4;

    const tunVerts: number[] = [];
    const tunUvs: number[] = [];
    const tunIndices: number[] = [];
    const rowStride = archSteps + 1;
    const lenSteps = endIdx - startIdx;

    for (let i = 0; i <= lenSteps; i++) {
      const s = trackRes[(startIdx + i) % N];
      const u = (i * 2.5) / 14;
      for (let j = 0; j <= archSteps; j++) {
        const angle = (j / archSteps) * Math.PI;
        const lateral = Math.cos(angle) * archRadius;
        const height = Math.sin(angle) * archHeight;
        const p = s.point.clone().addScaledVector(s.right, lateral);
        p.y += height;
        tunVerts.push(p.x, p.y, p.z);
        tunUvs.push(u, j / archSteps);
      }
      if (i < lenSteps) {
        for (let j = 0; j < archSteps; j++) {
          const a = i * rowStride + j;
          const b = a + 1;
          const c = a + rowStride;
          const d = c + 1;
          tunIndices.push(a, c, b, b, c, d);
        }
      }
    }

    const tunGeo = new THREE.BufferGeometry();
    tunGeo.setAttribute('position', new THREE.Float32BufferAttribute(tunVerts, 3));
    tunGeo.setAttribute('uv', new THREE.Float32BufferAttribute(tunUvs, 2));
    tunGeo.setIndex(tunIndices);
    tunGeo.computeVertexNormals();
    const tunMat = new THREE.MeshStandardMaterial({
      map: tunnelTex,
      roughness: 0.54,
      metalness: 0.28,
      side: THREE.DoubleSide,
    });
    group.add(new THREE.Mesh(tunGeo, tunMat));
    disposables.push(tunGeo, tunMat);

    // Sodium-amber & cool-white tunnel overhead strips (triggers crisp bloom!)
    const stripGeo = new THREE.BoxGeometry(0.4, 0.14, 5.2);
    const stripMatWarm = new THREE.MeshStandardMaterial({
      color: 0xffdea8,
      emissive: 0xffbe66,
      emissiveIntensity: 2.8,
    });
    const stripMatCool = new THREE.MeshStandardMaterial({
      color: 0xdff5ff,
      emissive: 0x8be2ff,
      emissiveIntensity: 2.6,
    });
    const tunnelLightCount = Math.floor(lenSteps / 4);
    const stripsWarm = new THREE.InstancedMesh(stripGeo, stripMatWarm, tunnelLightCount);
    const stripsCool = new THREE.InstancedMesh(stripGeo, stripMatCool, tunnelLightCount);

    for (let k = 0; k < tunnelLightCount; k++) {
      const s = trackRes[(startIdx + k * 4) % N];
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      // Natural darker entrance & exit transition zones
      const isEdge = k < 2 || k >= tunnelLightCount - 2;
      const scaleY = isEdge ? 0.55 : 1.0;

      const coolPos = s.point.clone().addScaledVector(s.right, -3.5);
      coolPos.y += archHeight - 0.85;
      dummy.position.copy(coolPos);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, scaleY, isEdge ? 0.65 : 1);
      dummy.updateMatrix();
      stripsCool.setMatrixAt(k, dummy.matrix);
      tunnelLampCoords.push({ pos: coolPos, warm: false });

      const warmPos = s.point.clone().addScaledVector(s.right, 3.5);
      warmPos.y += archHeight - 0.85;
      dummy.position.copy(warmPos);
      dummy.updateMatrix();
      stripsWarm.setMatrixAt(k, dummy.matrix);
      tunnelLampCoords.push({ pos: warmPos, warm: true });
    }
    group.add(stripsCool, stripsWarm);
    disposables.push(stripGeo, stripMatWarm, stripMatCool);

    // Heavy concrete tunnel portals
    for (const portalIdx of [startIdx, endIdx]) {
      const s = trackRes[portalIdx % N];
      const pGeo = new THREE.TorusGeometry(archRadius + 0.2, 0.55, 8, 24, Math.PI);
      const pMat = new THREE.MeshStandardMaterial({ color: 0x262b35, roughness: 0.72, metalness: 0.25 });
      const portal = new THREE.Mesh(pGeo, pMat);
      portal.position.copy(s.point);
      portal.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
      portal.scale.set(1, (archHeight + 0.4) / archRadius, 1);
      portal.castShadow = true;
      group.add(portal);
      disposables.push(pGeo, pMat);
    }
  }

  // --- 6. STREETLAMPS + VOLUMETRIC GLSL LIGHT SHAFTS ---
  const lampPositions: Array<{ pos: THREE.Vector3; yaw: number; side: number; warm: boolean }> = [];
  for (let i = 0; i < N; i += 10) {
    const s = trackRes[i];
    if (s.inTunnel) continue;
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    const warm = (i / 10) % 2 === 0;
    const lPos = s.point.clone().addScaledVector(s.right, -(barrierR + 0.9));
    lampPositions.push({ pos: lPos, yaw, side: -1, warm });
    lampCoords.push({ pos: lPos, warm });

    if (i % 20 === 0) {
      const rPos = s.point.clone().addScaledVector(s.right, barrierR + 0.9);
      lampPositions.push({ pos: rPos, yaw, side: 1, warm: !warm });
      lampCoords.push({ pos: rPos, warm: !warm });
    }
  }

  const poleGeo = new THREE.CylinderGeometry(0.1, 0.16, 7.6, 8);
  const armGeo = new THREE.BoxGeometry(2.8, 0.14, 0.16);
  const bulbGeo = new THREE.BoxGeometry(1.15, 0.12, 0.34);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.4, metalness: 0.78 });
  const bulbWarmMat = new THREE.MeshStandardMaterial({
    color: 0xffd79e,
    emissive: 0xffb357,
    emissiveIntensity: 2.1,
  });
  const bulbCoolMat = new THREE.MeshStandardMaterial({
    color: 0xd9eef8,
    emissive: 0x7fd2ff,
    emissiveIntensity: 1.9,
  });

  const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const arms = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
  poles.castShadow = false;

  const volShaftGeo = new THREE.ConeGeometry(4.0, 7.2, 12, 1, true);
  const volWarmMat = createVolumetricBeamMaterial(0xffc97a, 0.055, 2.5);
  const volCoolMat = createVolumetricBeamMaterial(0xaee6ff, 0.048, 2.5);
  volumetricMaterials.push(volWarmMat, volCoolMat);

  // Batch streetlamp bulbs & volumetric shafts into InstancedMesh to cut ~150+ draw calls!
  const warmBulbsIdx: number[] = [];
  const coolBulbsIdx: number[] = [];
  lampPositions.forEach((lp, i) => {
    if (lp.warm) warmBulbsIdx.push(i);
    else coolBulbsIdx.push(i);
  });

  const warmBulbsMesh = new THREE.InstancedMesh(bulbGeo, bulbWarmMat, warmBulbsIdx.length);
  const coolBulbsMesh = new THREE.InstancedMesh(bulbGeo, bulbCoolMat, coolBulbsIdx.length);
  const volWarmCount = warmBulbsIdx.filter((idx) => idx % 2 === 0).length;
  const volCoolCount = coolBulbsIdx.filter((idx) => idx % 2 === 0).length;
  const volWarmMesh = new THREE.InstancedMesh(volShaftGeo, volWarmMat, volWarmCount);
  const volCoolMesh = new THREE.InstancedMesh(volShaftGeo, volCoolMat, volCoolCount);
  let wb = 0, cb = 0, vw = 0, vc = 0;

  lampPositions.forEach((lp, i) => {
    dummy.position.set(lp.pos.x, lp.pos.y + 3.8, lp.pos.z);
    dummy.rotation.set(0, lp.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    const inward = -lp.side;
    const armOffX = Math.cos(lp.yaw) * inward * 1.3;
    const armOffZ = -Math.sin(lp.yaw) * inward * 1.3;
    dummy.position.set(lp.pos.x + armOffX, lp.pos.y + 7.55, lp.pos.z + armOffZ);
    dummy.updateMatrix();
    arms.setMatrixAt(i, dummy.matrix);

    const bulbOffX = Math.cos(lp.yaw) * inward * 2.2;
    const bulbOffZ = -Math.sin(lp.yaw) * inward * 2.2;
    const bx = lp.pos.x + bulbOffX;
    const by = lp.pos.y + 7.42;
    const bz = lp.pos.z + bulbOffZ;

    dummy.position.set(bx, by, bz);
    dummy.rotation.set(0, lp.yaw, 0);
    dummy.updateMatrix();
    if (lp.warm) warmBulbsMesh.setMatrixAt(wb++, dummy.matrix);
    else coolBulbsMesh.setMatrixAt(cb++, dummy.matrix);

    if (i % 2 === 0) {
      dummy.position.set(bx, lp.pos.y + 3.6, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      if (lp.warm) volWarmMesh.setMatrixAt(vw++, dummy.matrix);
      else volCoolMesh.setMatrixAt(vc++, dummy.matrix);
    }
  });
  group.add(poles, arms, warmBulbsMesh, coolBulbsMesh, volWarmMesh, volCoolMesh);
  disposables.push(poleGeo, armGeo, bulbGeo, poleMat, bulbWarmMat, bulbCoolMat, volShaftGeo);

  // --- 7. START / FINISH LINE & GANTRY ---
  const sf = track.checkpoints[0];
  const sfYaw = Math.atan2(-sf.tangent.x, -sf.tangent.z);

  const checkerGeo = new THREE.PlaneGeometry(track.roadWidth - 0.4, 3.8);
  const checkerMat = new THREE.MeshStandardMaterial({
    map: startTex,
    roughness: 0.42,
    metalness: 0.12,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const checkerMesh = new THREE.Mesh(checkerGeo, checkerMat);
  checkerMesh.position.copy(sf.point);
  checkerMesh.position.y += 0.03;
  checkerMesh.rotation.set(-Math.PI / 2, 0, sfYaw);
  checkerMesh.receiveShadow = true;
  group.add(checkerMesh);
  disposables.push(checkerGeo, checkerMat);

  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(sf.point);
  gantryGroup.rotation.y = sfYaw;

  const trussMat = new THREE.MeshStandardMaterial({ color: 0x1b202b, metalness: 0.82, roughness: 0.34 });
  const pillarGeo = new THREE.BoxGeometry(0.95, 10.6, 1.25);
  const beamGeo = new THREE.BoxGeometry(track.roadWidth + 4.4, 0.9, 1.15);
  const bannerGeo = new THREE.PlaneGeometry(track.roadWidth + 1.6, 3.1);
  const bannerMat = new THREE.MeshStandardMaterial({
    map: finishBannerTex,
    emissiveMap: finishBannerTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.45,
    side: THREE.DoubleSide,
  });

  const pLeft = new THREE.Mesh(pillarGeo, trussMat);
  pLeft.position.set(-(halfRoad + 1.8), 5.3, 0);
  pLeft.castShadow = true;
  const pRight = new THREE.Mesh(pillarGeo, trussMat);
  pRight.position.set(halfRoad + 1.8, 5.3, 0);
  pRight.castShadow = true;
  const beam = new THREE.Mesh(beamGeo, trussMat);
  beam.position.set(0, 10.2, 0);
  beam.castShadow = true;
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 8.6, 0.6);
  const bannerBack = new THREE.Mesh(bannerGeo, bannerMat);
  bannerBack.position.set(0, 8.6, -0.6);
  bannerBack.rotation.y = Math.PI;
  gantryGroup.add(pLeft, pRight, beam, banner, bannerBack);
  group.add(gantryGroup);
  disposables.push(trussMat, pillarGeo, beamGeo, bannerGeo, bannerMat);

  // --- 8. YELLOW ROAD CHECKPOINT STRIPES (replaces overhead checkpoint bars!) ---
  const cpStripeGeo = new THREE.PlaneGeometry(track.roadWidth - 0.6, 0.58);
  cpStripeGeo.rotateX(-Math.PI / 2);
  const cpStripeMat = new THREE.MeshStandardMaterial({
    color: 0xe5b822,
    emissive: 0xb88f10,
    emissiveIntensity: 0.24, // Subtle reflective highway paint visible wet or dry
    roughness: 0.56,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposables.push(cpStripeGeo, cpStripeMat);

  track.checkpoints.forEach((cp) => {
    const cg = new THREE.Group();
    cg.position.copy(cp.point);
    cg.rotation.y = Math.atan2(-cp.tangent.x, -cp.tangent.z);
    if (!cp.isFinishLine) {
      // Two crisp parallel yellow road stripes flush with asphalt surface
      const stripeA = new THREE.Mesh(cpStripeGeo, cpStripeMat);
      stripeA.position.set(0, 0.032, -0.78);
      stripeA.receiveShadow = true;
      const stripeB = new THREE.Mesh(cpStripeGeo, cpStripeMat);
      stripeB.position.set(0, 0.032, 0.78);
      stripeB.receiveShadow = true;
      cg.add(stripeA, stripeB);
    }
    group.add(cg);
    checkpointGates.push(cg);
  });

  // --- 8b. PHYSICAL NEON TURN INDICATOR CHEVRONS (correctly facing approaching drivers!) ---
  // Coordinate note: PlaneGeometry front normal is +Z.
  // When rotated by atan2(-tangent.x, -tangent.z), local +Z points along -tangent
  // (directly facing approaching cars traveling along +tangent!).
  // Using FrontSide + dark metal backing ensures signs are NEVER mirrored.
  const createChevronTex = (dir: 'LEFT' | 'RIGHT', sharp: boolean): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0c1016';
    ctx.fillRect(0, 0, 256, 128);
    const arrowCol = sharp ? '#ffaa28' : '#00e5ff';
    ctx.strokeStyle = arrowCol;
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 248, 120);

    ctx.fillStyle = arrowCol;
    ctx.shadowColor = arrowCol;
    ctx.shadowBlur = 12;

    const count = sharp ? 3 : 2;
    const startX = sharp ? 46 : 70;
    const stepX = sharp ? 64 : 84;
    for (let k = 0; k < count; k++) {
      const cx = startX + k * stepX;
      ctx.beginPath();
      if (dir === 'RIGHT') {
        // Points right (+X on sign face = driver's right!)
        ctx.moveTo(cx - 18, 28);
        ctx.lineTo(cx + 12, 64);
        ctx.lineTo(cx - 18, 100);
        ctx.lineTo(cx + 2, 100);
        ctx.lineTo(cx + 30, 64);
        ctx.lineTo(cx + 2, 28);
      } else {
        // Points left (-X on sign face = driver's left!)
        ctx.moveTo(cx + 18, 28);
        ctx.lineTo(cx - 12, 64);
        ctx.lineTo(cx + 18, 100);
        ctx.lineTo(cx - 2, 100);
        ctx.lineTo(cx - 30, 64);
        ctx.lineTo(cx - 2, 28);
      }
      ctx.closePath();
      ctx.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  const chevLTex = createChevronTex('LEFT', false);
  const chevRTex = createChevronTex('RIGHT', false);
  const chevLSharpTex = createChevronTex('LEFT', true);
  const chevRSharpTex = createChevronTex('RIGHT', true);
  const chevGeo = new THREE.PlaneGeometry(2.6, 1.3);
  const chevBackGeo = new THREE.BoxGeometry(2.7, 1.4, 0.08);
  const chevBackMat = new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.7, metalness: 0.6 });
  const chevMats = {
    L: new THREE.MeshStandardMaterial({ map: chevLTex, emissiveMap: chevLTex, emissive: 0xffffff, emissiveIntensity: 1.45, side: THREE.FrontSide }),
    R: new THREE.MeshStandardMaterial({ map: chevRTex, emissiveMap: chevRTex, emissive: 0xffffff, emissiveIntensity: 1.45, side: THREE.FrontSide }),
    LS: new THREE.MeshStandardMaterial({ map: chevLSharpTex, emissiveMap: chevLSharpTex, emissive: 0xffffff, emissiveIntensity: 1.65, side: THREE.FrontSide }),
    RS: new THREE.MeshStandardMaterial({ map: chevRSharpTex, emissiveMap: chevRSharpTex, emissive: 0xffffff, emissiveIntensity: 1.65, side: THREE.FrontSide }),
  };
  disposables.push(chevLTex, chevRTex, chevLSharpTex, chevRSharpTex, chevGeo, chevBackGeo, chevBackMat, chevMats.L, chevMats.R, chevMats.LS, chevMats.RS);

  const rl = track.racingLine;
  const placedTurnSigns = new Set<number>();
  for (let i = 0; i < rl.length; i++) {
    const wp = rl[i];
    const absK = Math.abs(wp.curvatureRadPerM);
    if (absK < 0.011 || i % 3 !== 0) continue;

    // Positive curvature = turning RIGHT -> outer wall is LEFT (-1)
    const dir: 'LEFT' | 'RIGHT' = wp.curvatureRadPerM > 0 ? 'RIGHT' : 'LEFT';
    const sharp = absK > 0.018;
    const outerSide = dir === 'RIGHT' ? -1 : 1;
    const mat = dir === 'RIGHT' ? (sharp ? chevMats.RS : chevMats.R) : (sharp ? chevMats.LS : chevMats.L);

    // Place chevron slightly before corner entry + along curve
    const placeIndices = [i, (i - 2 + rl.length) % rl.length];
    for (const pi of placeIndices) {
      if (placedTurnSigns.has(pi)) continue;
      placedTurnSigns.add(pi);
      const pWp = rl[pi];

      const signGroup = new THREE.Group();
      const pos = pWp.centerPoint.clone().addScaledVector(pWp.right, outerSide * (barrierR + 0.14));
      signGroup.position.set(pos.x, pos.y + 1.85, pos.z);
      // CORRECT ORIENTATION: atan2(-tx, -tz) rotates +Z front normal to -tangent (faces approaching drivers!)
      const faceYaw = Math.atan2(-pWp.tangent.x, -pWp.tangent.z);
      signGroup.rotation.y = faceYaw + (outerSide === -1 ? 0.18 : -0.18);

      const face = new THREE.Mesh(chevGeo, mat);
      face.position.z = 0.05;
      const back = new THREE.Mesh(chevBackGeo, chevBackMat);
      signGroup.add(back, face);
      group.add(signGroup);
    }
  }

  // --- 9. REALISTIC MODULAR URBAN ARCHITECTURE & STREET FURNITURE (LOD + InstancedMesh) ---
  const city = buildRealisticCity(track);
  group.add(city.group);
  disposables.push(city);

  // Overhead highway directional sign gantries
  const overheadMat = new THREE.MeshStandardMaterial({
    map: neonHorizTexs[2],
    emissiveMap: neonHorizTexs[2],
    emissive: 0xffffff,
    emissiveIntensity: 0.62,
    side: THREE.DoubleSide,
  });
  const overheadGeo = new THREE.PlaneGeometry(10.5, 3.0);
  disposables.push(overheadMat, overheadGeo);
  for (const t of [0.16, 0.36, 0.78]) {
    const s = track.sampleAtT(t);
    const gg = new THREE.Group();
    gg.position.copy(s.point);
    gg.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
    const pL = new THREE.Mesh(pillarGeo, trussMat);
    pL.position.set(-(halfRoad + 1.5), 4.6, 0);
    pL.scale.set(0.6, 0.88, 0.6);
    const pR = new THREE.Mesh(pillarGeo, trussMat);
    pR.position.set(halfRoad + 1.5, 4.6, 0);
    pR.scale.set(0.6, 0.88, 0.6);
    const b = new THREE.Mesh(beamGeo, trussMat);
    b.position.set(0, 8.8, 0);
    b.scale.set(1, 0.58, 0.58);
    const board = new THREE.Mesh(overheadGeo, overheadMat);
    board.position.set(0, 8.2, 0.45);
    gg.add(pL, pR, b, board);
    group.add(gg);
  }

  const setQualityFlags: BuiltTrack['setQualityFlags'] = ({ volumetrics }) => {
    volWarmMat.uniforms.uOpacity.value = volumetrics ? 0.055 : 0;
    volCoolMat.uniforms.uOpacity.value = volumetrics ? 0.048 : 0;
    volWarmMesh.visible = volumetrics;
    volCoolMesh.visible = volumetrics;
  };

  return {
    group,
    checkpointGates,
    lampCoords,
    tunnelLampCoords,
    volumetricMaterials,
    skyMaterial: skyMat,
    roadMaterial: roadMat,
    showroomReflector,
    setQualityFlags,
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
