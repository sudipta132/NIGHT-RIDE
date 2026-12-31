import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import type { CarConfig, CarCustomization, PaintFinish, SpoilerStyle } from '../types';
import { createRadialGlowTexture } from '../tracks/textures';
import { createVolumetricBeamMaterial } from './volumetrics';

export interface CarMeshRig {
  root: THREE.Group;
  chassis: THREE.Group;
  wheels: THREE.Object3D[];
  steerPivots: THREE.Object3D[];
  brakeMaterials: THREE.MeshBasicMaterial[];
  tailMaterials: THREE.MeshBasicMaterial[];
  exhaustFlames: THREE.Mesh[];
  underglowMeshes: THREE.Mesh[];
  underglowLight: THREE.PointLight;
  headlightSpots: THREE.SpotLight[];
  volumetricBeams: THREE.ShaderMaterial[];
  bodyMaterial: THREE.MeshPhysicalMaterial;
  caliperMaterial: THREE.MeshStandardMaterial;
  spoilerGroup: THREE.Group;
  rimGroups: THREE.Group[];
  steeringWheel: THREE.Object3D | null;
  rearWheelLocals: [THREE.Vector3, THREE.Vector3];
  exhaustLocals: THREE.Vector3[];
  cockpitEyeOffset: { x: number; y: number; z: number };
  updateCockpitDisplay: (opts: {
    speedKmh: number;
    gear: number;
    rpmRatio: number;
    overdriveReady: boolean;
    overdriveActive: boolean;
    overdrivePerfect: boolean;
    braking: boolean;
    hornActive: boolean;
  }) => void;
  setCockpitSweepLight: (colorHex: number, intensity: number) => void;
  setBackfireFlash: (intensity: number) => void;
  setCustomization: (c: CarCustomization) => void;
  setVisualState: (opts: {
    steerAngle: number;
    wheelSpin: number;
    braking: boolean;
    brakeHeat: number;
    overdriveActive: boolean;
    overdrivePerfect: boolean;
    pitch: number;
    roll: number;
    heave: number;
    timeSec: number;
    volumetricsEnabled: boolean;
    headlightsEnabled: boolean;
  }) => void;
  dispose: () => void;
}

// Singleton GLTF + Draco cache so hero, AI, and multiplayer racers share parsed geometry
const glbCache = new Map<string, Promise<THREE.Group>>();
let dracoLoader: DRACOLoader | null = null;
let sharedGlowTex: THREE.CanvasTexture | null = null;
let sharedContactShadowTex: THREE.CanvasTexture | null = null;

function getGlowTexture(): THREE.CanvasTexture {
  if (!sharedGlowTex) {
    sharedGlowTex = createRadialGlowTexture('rgba(255,255,255,1)');
  }
  return sharedGlowTex;
}

function getContactShadowTexture(): THREE.CanvasTexture {
  if (!sharedContactShadowTex) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 256, 20, 128, 256, 220);
    g.addColorStop(0, 'rgba(0,0,0,0.92)');
    g.addColorStop(0.58, 'rgba(0,0,0,0.62)');
    g.addColorStop(0.84, 'rgba(0,0,0,0.2)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 512);
    sharedContactShadowTex = new THREE.CanvasTexture(c);
  }
  return sharedContactShadowTex;
}

export function preloadCarModel(relativeUrl: string): Promise<THREE.Group> {
  const baseUrl = import.meta.env.BASE_URL || './';
  const fullUrl = relativeUrl.startsWith('http')
    ? relativeUrl
    : `${baseUrl.replace(/\/?$/, '/')}${relativeUrl.replace(/^\//, '')}`;

  if (glbCache.has(fullUrl)) {
    return glbCache.get(fullUrl)!;
  }

  const p = new Promise<THREE.Group>((resolve, reject) => {
    if (!dracoLoader) {
      dracoLoader = new DRACOLoader();
      dracoLoader.setDecoderPath(`${baseUrl.replace(/\/?$/, '/')}draco/`);
    }
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    loader.load(
      fullUrl,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => {
        console.error(`[NIGHT RIDE] Failed to load GLB model ${fullUrl}:`, err);
        reject(err);
      }
    );
  });

  glbCache.set(fullUrl, p);
  return p;
}

function buildSpoiler(
  style: SpoilerStyle,
  carbonMat: THREE.Material,
  paintMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const rearZ = 1.94;
  const deckY = 0.88;

  if (style === 'lip') {
    const lipGeo = new THREE.BoxGeometry(1.52, 0.055, 0.2);
    const lip = new THREE.Mesh(lipGeo, carbonMat);
    lip.position.set(0, deckY + 0.04, rearZ + 0.06);
    lip.rotation.x = 0.28;
    lip.castShadow = true;
    g.add(lip);
  } else if (style === 'gt_wing') {
    const strutGeo = new THREE.BoxGeometry(0.05, 0.34, 0.22);
    for (const sx of [-0.46, 0.46]) {
      const strut = new THREE.Mesh(strutGeo, carbonMat);
      strut.position.set(sx, deckY + 0.16, rearZ - 0.06);
      strut.rotation.x = -0.18;
      strut.castShadow = true;
      g.add(strut);
    }

    // Airfoil-curved main wing plane
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.quadraticCurveTo(0.16, 0.05, 0.34, 0.01);
    wingShape.lineTo(0.34, -0.02);
    wingShape.quadraticCurveTo(0.16, 0.01, 0, -0.02);
    wingShape.closePath();

    const bladeGeo = new THREE.ExtrudeGeometry(wingShape, {
      depth: 1.98,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.008,
      bevelSegments: 2,
    });
    bladeGeo.translate(-0.17, 0, -0.99);
    bladeGeo.rotateY(Math.PI / 2);

    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0, deckY + 0.33, rearZ + 0.02);
    blade.rotation.x = 0.12;
    blade.castShadow = true;
    g.add(blade);

    const endPlateGeo = new THREE.BoxGeometry(0.03, 0.24, 0.44);
    for (const ex of [-1.01, 1.01]) {
      const ep = new THREE.Mesh(endPlateGeo, paintMat);
      ep.position.set(ex, deckY + 0.32, rearZ + 0.02);
      ep.castShadow = true;
      g.add(ep);
    }
  }
  return g;
}

function applyPaintFinish(mat: THREE.MeshPhysicalMaterial, finish: PaintFinish): void {
  if (finish === 'matte') {
    mat.metalness = 0.25;
    mat.roughness = 0.68;
    mat.clearcoat = 0.08;
    mat.clearcoatRoughness = 0.6;
    mat.envMapIntensity = 0.6;
  } else if (finish === 'glossy') {
    mat.metalness = 0.18;
    mat.roughness = 0.16;
    mat.clearcoat = 1.0;
    mat.clearcoatRoughness = 0.04;
    mat.envMapIntensity = 1.25;
  } else {
    // metallic (default)
    mat.metalness = 0.82;
    mat.roughness = 0.22;
    mat.clearcoat = 1.0;
    mat.clearcoatRoughness = 0.07;
    mat.envMapIntensity = 1.2;
  }
}

/**
 * Builds a realistic GLB-backed sports car rig with PBR clearcoat paint,
 * neutralized manufacturer emblems, articulated steering wheels & interior
 * steering wheel, real SpotLight headlights, GLSL volumetric beams,
 * brake thermal glow, custom spoilers, and overdrive exhaust flames.
 */
export async function buildCarMesh(
  config: CarConfig,
  initialCustomization: CarCustomization,
  options?: { castShadows?: boolean; isHero?: boolean }
): Promise<CarMeshRig> {
  const castShadows = options?.castShadows ?? true;
  const isHero = options?.isHero ?? false;

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // Shared customizable automotive PBR materials (calibrated for dark nocturnal lighting)
  const bodyMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(initialCustomization.paintHex),
  });
  applyPaintFinish(bodyMaterial, initialCustomization.paintFinish || 'metallic');

  const carbonMat = new THREE.MeshPhysicalMaterial({
    color: 0x11141a,
    metalness: 0.35,
    roughness: 0.38,
    clearcoat: 0.65,
    clearcoatRoughness: 0.2,
    envMapIntensity: 0.78,
  });

  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x14171e,
    metalness: 0.3,
    roughness: 0.55,
    envMapIntensity: 0.65,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x162234,
    metalness: 0.08,
    roughness: 0.05,
    transparent: true,
    opacity: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.05,
    envMapIntensity: 0.7,
    depthWrite: false,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(config.rimFinishHex),
    metalness: 0.92,
    roughness: 0.22,
    envMapIntensity: 1.2,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x121418,
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.45,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(initialCustomization.caliperHex),
    metalness: 0.55,
    roughness: 0.28,
    envMapIntensity: 1.3,
  });

  const discMat = new THREE.MeshStandardMaterial({
    color: 0x6f7784,
    emissive: new THREE.Color(0xff2e00),
    emissiveIntensity: 0,
    metalness: 0.92,
    roughness: 0.3,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf4fbff,
    emissive: new THREE.Color(0xdcf2ff),
    emissiveIntensity: 3.4,
    roughness: 0.08,
    metalness: 0.2,
  });

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(0x9beaff),
    emissiveIntensity: 2.8,
    roughness: 0.1,
  });

  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x990b19,
    emissive: new THREE.Color(0xff142c),
    emissiveIntensity: 1.4,
    roughness: 0.12,
    metalness: 0.2,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd8e1ec,
    metalness: 0.98,
    roughness: 0.1,
    envMapIntensity: 2.3,
  });

  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x1c1d22,
    roughness: 0.72,
    metalness: 0.05,
  });

  const brakeMaterials: THREE.MeshBasicMaterial[] = [];
  const tailMaterials: THREE.MeshBasicMaterial[] = [];
  const wheels: THREE.Object3D[] = [];
  const steerPivots: THREE.Object3D[] = [];
  const rimGroups: THREE.Group[] = [];
  let steeringWheel: THREE.Object3D | null = null;
  let steeringBaseQuat = new THREE.Quaternion();

  const rearWheelLocals: [THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(-0.84, 0.08, 1.5),
    new THREE.Vector3(0.84, 0.08, 1.5),
  ];

  // Load & clone GLB asset
  const template = await preloadCarModel(config.modelUrl);
  const model = template.clone(true);

  // Subtle per-car stance scaling to differentiate KAZE / KURO / SHINIGAMI
  const scaleX = config.id === 'shinigami' ? 1.05 : config.id === 'kaze' ? 0.98 : 1.02;
  const scaleY = config.id === 'shinigami' ? 0.96 : 1.0;
  const scaleZ = config.id === 'shinigami' ? 1.04 : config.id === 'kaze' ? 0.97 : 1.01;
  model.scale.set(scaleX, scaleY, scaleZ);

  // Collect articulated wheels & steering wheel BEFORE reparenting
  const wheelNodes: Record<'fl' | 'fr' | 'rl' | 'rr', THREE.Object3D | null> = {
    fl: null,
    fr: null,
    rl: null,
    rr: null,
  };

  model.traverse((obj) => {
    const n = obj.name.toLowerCase();

    if (n === 'wheel_fl') wheelNodes.fl = obj;
    else if (n === 'wheel_fr') wheelNodes.fr = obj;
    else if (n === 'wheel_rl') wheelNodes.rl = obj;
    else if (n === 'wheel_rr') wheelNodes.rr = obj;
    else if (n === 'steering_wheel') {
      steeringWheel = obj;
      steeringBaseQuat.copy(obj.quaternion);
    }

    // Neutralize copyrighted manufacturer badge/logo meshes cleanly
    if (n === 'yellow_trim' || n === 'centre' || n === 'blue') {
      obj.visible = false;
      return;
    }

    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = castShadows;
      m.receiveShadow = true;

      const matName = ((m.material as THREE.Material)?.name || '').toLowerCase();

      if (matName.includes('ferrari_yellow') || matName.includes('dodgerblue')) {
        m.material = darkTrimMat;
      } else if (matName.includes('body_color') || n === 'body') {
        m.material = bodyMaterial;
      } else if (matName.includes('glass_gray') || n === 'glass') {
        m.material = glassMat;
        m.castShadow = false;
      } else if (matName.includes('carbon')) {
        m.material = carbonMat;
      } else if (matName.includes('taillight') || n === 'lights_red') {
        m.material = tailMat;
      } else if (matName.includes('projector') || n === 'lights') {
        m.material = headlightMat;
      } else if (matName.includes('turn_signal') || n === 'leds') {
        m.material = ledMat;
      } else if (matName.includes('tire') || n === 'tire') {
        m.material = tireMat;
      } else if (matName.includes('chrome')) {
        m.material = chromeMat;
      } else if (n.startsWith('rim_')) {
        m.material = rimMat;
      } else if (n === 'brake' || n === 'brakes') {
        m.material = caliperMaterial;
      } else if (n === 'wheel' || matName.includes('metal_gray')) {
        m.material = discMat;
      } else if (matName.includes('leather') || matName.includes('carpet') || matName.includes('interior')) {
        m.material = leatherMat;
      } else {
        m.material = darkTrimMat;
      }
    }
  });

  // Reparent wheels cleanly into SteerPivot -> SpinPivot -> WheelNode
  // so steering rotates around world Y and spinning rotates around local X cleanly!
  const wheelKeys: Array<'fl' | 'fr' | 'rl' | 'rr'> = ['fl', 'fr', 'rl', 'rr'];
  for (const wk of wheelKeys) {
    const wn = wheelNodes[wk];
    if (!wn || !wn.parent) continue;

    const isFront = wk === 'fl' || wk === 'fr';
    const pos = wn.position.clone();
    // Apply parent model scale for rear wheel decal tracking
    if (wk === 'rl') rearWheelLocals[0].set(pos.x * scaleX, 0.05, pos.z * scaleZ);
    if (wk === 'rr') rearWheelLocals[1].set(pos.x * scaleX, 0.05, pos.z * scaleZ);

    const steerPivot = new THREE.Group();
    steerPivot.position.copy(pos);
    const spinPivot = new THREE.Group();
    wn.parent.add(steerPivot);
    steerPivot.add(spinPivot);

    wn.position.set(0, 0, 0);
    spinPivot.add(wn);

    wheels.push(spinPivot);
    if (isFront) steerPivots.push(steerPivot);
  }

  chassis.add(model);

  // --- CUSTOMIZABLE SPOILER ---
  const spoilerGroup = new THREE.Group();
  spoilerGroup.scale.set(scaleX, scaleY, scaleZ);
  spoilerGroup.add(buildSpoiler(initialCustomization.spoiler, carbonMat, bodyMaterial));
  chassis.add(spoilerGroup);

  // --- CONTACT SHADOW DECAL (grounds the car solidly on wet asphalt!) ---
  const shadowDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55 * scaleX, 5.2 * scaleZ),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  shadowDecal.rotation.x = -Math.PI / 2;
  shadowDecal.position.set(0, 0.025, 0.12);
  root.add(shadowDecal);

  // --- EXHAUST OVERDRIVE FLAMES (dual-layer plasma core + outer halo) ---
  const flameGeo = new THREE.ConeGeometry(0.085, 0.95, 10);
  flameGeo.rotateX(Math.PI / 2);
  const flameMatOuter = new THREE.MeshBasicMaterial({
    color: 0x00e5ff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameMatCore = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const exhaustFlames: THREE.Mesh[] = [];
  const exhaustLocals: THREE.Vector3[] = [];
  const pipeOffsets = config.id === 'kaze' ? [-0.28, 0.28] : [-0.36, -0.22, 0.22, 0.36];
  for (const px of pipeOffsets) {
    const outer = new THREE.Mesh(flameGeo, flameMatOuter);
    outer.position.set(px * scaleX, 0.32, 2.52 * scaleZ);
    outer.visible = false;
    chassis.add(outer);
    exhaustLocals.push(new THREE.Vector3(px * scaleX, 0.32, 2.48 * scaleZ));

    const core = new THREE.Mesh(flameGeo, flameMatCore);
    core.position.set(0, 0, -0.08);
    core.scale.set(0.55, 0.55, 0.75);
    outer.add(core);
    exhaustFlames.push(outer);
  }

  // --- REAL HEADLIGHT SPOTLIGHTS + GLSL VOLUMETRIC BEAMS ---
  const headlightSpots: THREE.SpotLight[] = [];
  const volumetricBeams: THREE.ShaderMaterial[] = [];

  for (const side of [-1, 1]) {
    const hlX = side * 0.68 * scaleX;
    const hlY = 0.62 * scaleY;
    const hlZ = -2.02 * scaleZ;

    // Volumetric light beam (subtle Fresnel mist shimmer in dark night air)
    const beamMat = createVolumetricBeamMaterial(0xdcf0ff, isHero ? 0.065 : 0.035, 2.6);
    const beamGeo = new THREE.CylinderGeometry(0.11, 2.05, 13.0, 14, 1, true);
    // Point open wide end forward along -Z
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, -6.5);
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.position.set(hlX, hlY - 0.06, hlZ);
    beamMesh.rotation.x = -0.075;
    chassis.add(beamMesh);
    volumetricBeams.push(beamMat);

    if (isHero) {
      // Strong, focused headlight SpotLight cutting through the dark charcoal night!
      const spot = new THREE.SpotLight(0xeef5ff, 135, 68, Math.PI / 5.4, 0.56, 1.45);
      spot.position.set(hlX, hlY, hlZ);
      spot.target.position.set(hlX * 0.35, -0.5, -28);
      chassis.add(spot);
      chassis.add(spot.target);
      headlightSpots.push(spot);
    }
  }

  // Subtle rear brake bounce light onto wet asphalt for hero car (no random red road smear!)
  const rearBrakeLight = new THREE.PointLight(0xff1828, 0, 6.2, 2.0);
  rearBrakeLight.position.set(0, 0.58, 2.45 * scaleZ);
  if (isHero) chassis.add(rearBrakeLight);

  // Brief orange-blue exhaust backfire bounce light at tailpipes
  const backfireLight = new THREE.PointLight(0xff7a22, 0, 5.2, 2.0);
  backfireLight.position.set(0, 0.36, 2.65 * scaleZ);
  if (isHero) chassis.add(backfireLight);

  // Cockpit overhead sweep light positioned slightly behind/above driver head
  // (avoids glaring off the center windshield!) with smooth RGB transitions.
  const cockpitSweepLight = new THREE.PointLight(0x88b4e8, 0, 2.8, 2.0);
  cockpitSweepLight.position.set(-0.35 * scaleX, 1.16 * scaleY, 0.04 * scaleZ);
  const sweepTargetColor = new THREE.Color(0x88b4e8);
  if (isHero) chassis.add(cockpitSweepLight);

  // Per-car calibrated driver eye coordinates (frames hood, windshield & live steering wheel cleanly)
  const cockpitEyeOffset = {
    x: -0.35 * scaleX,
    y: 1.075 * scaleY,
    z: -0.14 * scaleZ,
  };

  // --- SLEEK IN-COCKPIT DIGITAL INSTRUMENT CLUSTER (hero car only, zero race clutter!) ---
  let dashCanvas: HTMLCanvasElement | null = null;
  let dashCtx: CanvasRenderingContext2D | null = null;
  let dashTex: THREE.CanvasTexture | null = null;
  let dashMat: THREE.MeshBasicMaterial | null = null;
  let dashGeo: THREE.PlaneGeometry | null = null;
  let lastDashDrawMs = 0;

  if (isHero) {
    dashCanvas = document.createElement('canvas');
    dashCanvas.width = 256;
    dashCanvas.height = 96;
    dashCtx = dashCanvas.getContext('2d')!;
    dashTex = new THREE.CanvasTexture(dashCanvas);
    dashTex.colorSpace = THREE.SRGBColorSpace;
    dashMat = new THREE.MeshBasicMaterial({ map: dashTex, transparent: true, opacity: 0.96 });
    dashGeo = new THREE.PlaneGeometry(0.32, 0.115);
    const dashScreen = new THREE.Mesh(dashGeo, dashMat);
    dashScreen.position.set(-0.35 * scaleX, 0.875 * scaleY, -0.64 * scaleZ);
    dashScreen.rotation.x = -0.22;
    chassis.add(dashScreen);

    // Subtle dark bezel backing separated cleanly to guarantee zero z-fighting on 16-bit mobile depth buffers
    const bezel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.132),
      new THREE.MeshBasicMaterial({ color: 0x05070c })
    );
    bezel.position.set(0, 0, -0.008);
    dashScreen.add(bezel);
  }

  const updateCockpitDisplay: CarMeshRig['updateCockpitDisplay'] = ({
    speedKmh,
    gear,
    rpmRatio,
    overdriveReady,
    overdriveActive,
    overdrivePerfect,
    braking,
    hornActive,
  }) => {
    if (!dashCtx || !dashTex || !dashCanvas) return;
    const now = performance.now();
    if (now - lastDashDrawMs < 50) return; // Cap canvas redraw to ~20Hz for 60 FPS headroom!
    lastDashDrawMs = now;

    const w = dashCanvas.width;
    const h = dashCanvas.height;
    dashCtx.fillStyle = '#070a10';
    dashCtx.fillRect(0, 0, w, h);

    // Top RPM shift bar (12 segments)
    const lit = Math.round(Math.max(0, Math.min(1, rpmRatio)) * 12);
    for (let i = 0; i < 12; i++) {
      dashCtx.fillStyle =
        i < lit
          ? i >= 10
            ? '#ff3b52'
            : i >= 7
            ? '#ffaa28'
            : '#00e5ff'
          : 'rgba(255,255,255,0.12)';
      dashCtx.fillRect(10 + i * 20, 8, 16, 10);
    }

    // Speed readout
    dashCtx.fillStyle = '#eef5ff';
    dashCtx.font = 'bold 46px "Chakra Petch", sans-serif';
    dashCtx.textAlign = 'left';
    dashCtx.fillText(String(Math.round(speedKmh)).padStart(3, ' '), 12, 68);
    dashCtx.font = 'bold 12px Inter, sans-serif';
    dashCtx.fillStyle = 'rgba(170,195,220,0.75)';
    dashCtx.fillText('KM/H', 16, 86);

    // Gear box
    const gTxt = gear === -1 ? 'R' : gear === 0 ? 'N' : String(gear);
    dashCtx.strokeStyle = overdrivePerfect ? '#ff2f8b' : overdriveActive ? '#00e5ff' : 'rgba(0,229,255,0.45)';
    dashCtx.lineWidth = 2;
    dashCtx.strokeRect(184, 30, 56, 52);
    dashCtx.fillStyle = overdrivePerfect ? '#ff2f8b' : '#00e5ff';
    dashCtx.font = 'bold 38px "Chakra Petch", sans-serif';
    dashCtx.textAlign = 'center';
    dashCtx.fillText(gTxt, 212, 69);

    // Status indicators (OD / BRK / HORN)
    dashCtx.font = 'bold 11px Inter, sans-serif';
    dashCtx.textAlign = 'left';
    dashCtx.fillStyle = overdriveActive
      ? overdrivePerfect ? '#ff2f8b' : '#00e5ff'
      : overdriveReady ? '#28ff9d' : 'rgba(255,255,255,0.22)';
    dashCtx.fillText('OD', 118, 46);
    dashCtx.fillStyle = braking ? '#ff3b52' : 'rgba(255,255,255,0.2)';
    dashCtx.fillText('BRK', 118, 64);
    dashCtx.fillStyle = hornActive ? '#ffaa28' : 'rgba(255,255,255,0.18)';
    dashCtx.fillText('HRN', 118, 82);

    dashTex.needsUpdate = true;
  };

  const setCockpitSweepLight = (colorHex: number, intensity: number) => {
    sweepTargetColor.setHex(colorHex);
    cockpitSweepLight.color.lerp(sweepTargetColor, 0.08);
    cockpitSweepLight.intensity += (intensity - cockpitSweepLight.intensity) * 0.12;
  };

  const setBackfireFlash = (intensity: number) => {
    backfireLight.intensity = intensity;
  };

  // --- UNDERGLOW (OFF by default — zero weird glowing blob under the car! Only subtle side-skirt tubes when enabled) ---
  const underglowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(initialCustomization.underglowHex),
    transparent: true,
    opacity: initialCustomization.underglowEnabled ? 0.72 : 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sideTubeGeo = new THREE.BoxGeometry(0.05, 0.035, 2.3 * scaleZ);
  const tubeL = new THREE.Mesh(sideTubeGeo, underglowMat);
  tubeL.position.set(-0.88 * scaleX, 0.16, 0.15);
  const tubeR = new THREE.Mesh(sideTubeGeo, underglowMat);
  tubeR.position.set(0.88 * scaleX, 0.16, 0.15);
  tubeL.visible = initialCustomization.underglowEnabled;
  tubeR.visible = initialCustomization.underglowEnabled;
  chassis.add(tubeL, tubeR);

  const underglowLight = new THREE.PointLight(
    new THREE.Color(initialCustomization.underglowHex),
    initialCustomization.underglowEnabled && isHero ? 1.8 : 0,
    6.2,
    2.2
  );
  underglowLight.position.set(0, 0.24, 0.15);
  root.add(underglowLight);

  const underglowMeshes: THREE.Mesh[] = [tubeL, tubeR];

  let currentSpoiler = initialCustomization.spoiler;

  const setCustomization = (c: CarCustomization) => {
    bodyMaterial.color.set(c.paintHex);
    applyPaintFinish(bodyMaterial, c.paintFinish || 'metallic');
    caliperMaterial.color.set(c.caliperHex);
    underglowMat.color.set(c.underglowHex);
    underglowMat.opacity = c.underglowEnabled ? 0.72 : 0;
    tubeL.visible = c.underglowEnabled;
    tubeR.visible = c.underglowEnabled;
    underglowLight.color.set(c.underglowHex);
    underglowLight.intensity = c.underglowEnabled && isHero ? 1.8 : 0;

    // Subtle rim finish shift based on selected rim style
    if (c.rimStyle === 'turbofan') {
      rimMat.color.set('#22262e');
      rimMat.roughness = 0.26;
    } else if (c.rimStyle === 'mesh') {
      rimMat.color.set('#c4a45a');
      rimMat.roughness = 0.18;
    } else {
      rimMat.color.set(config.rimFinishHex);
      rimMat.roughness = 0.17;
    }

    if (c.spoiler !== currentSpoiler) {
      currentSpoiler = c.spoiler;
      spoilerGroup.clear();
      spoilerGroup.add(buildSpoiler(c.spoiler, carbonMat, bodyMaterial));
    }
  };

  const setVisualState: CarMeshRig['setVisualState'] = ({
    steerAngle,
    wheelSpin,
    braking,
    brakeHeat,
    overdriveActive,
    overdrivePerfect,
    pitch,
    roll,
    heave,
    timeSec,
    volumetricsEnabled,
    headlightsEnabled,
  }) => {
    steerPivots.forEach((p) => {
      p.rotation.y = steerAngle;
    });
    wheels.forEach((w) => {
      w.rotation.x = wheelSpin;
    });

    // Live steering wheel turn inside cockpit!
    if (steeringWheel) {
      const turnQuat = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        -steerAngle * 2.1
      );
      steeringWheel.quaternion.copy(steeringBaseQuat).multiply(turnQuat);
    }

    chassis.rotation.x = pitch;
    chassis.rotation.z = roll;
    chassis.position.y = heave;

    // Dynamic brake light flare & restrained wet asphalt red bounce
    tailMat.emissiveIntensity = braking ? 4.4 : 1.35;
    rearBrakeLight.intensity = braking ? 3.2 : 0.48;

    // Thermal glowing brake discs under hard braking
    discMat.emissiveIntensity = Math.min(3.5, brakeHeat * 3.5);

    // Volumetric beam animation & quality toggle
    volumetricBeams.forEach((bm) => {
      bm.uniforms.uTime.value = timeSec;
      bm.uniforms.uOpacity.value = volumetricsEnabled ? (isHero ? 0.065 : 0.035) : 0.0;
    });

    headlightSpots.forEach((sp) => {
      sp.intensity = headlightsEnabled ? 135 : 0;
    });

    // Dual-layer plasma overdrive exhaust flames
    const flicker = 0.8 + Math.random() * 0.55;
    exhaustFlames.forEach((f) => {
      f.visible = overdriveActive;
      if (overdriveActive) {
        flameMatOuter.color.setHex(overdrivePerfect ? 0xff2f8b : 0x00e5ff);
        const lenScale = (overdrivePerfect ? 1.95 : 1.3) * flicker;
        f.scale.set(overdrivePerfect ? 1.35 : 1.0, overdrivePerfect ? 1.35 : 1.0, lenScale);
      }
    });
  };

  const dispose = () => {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (!Array.isArray(m.material)) {
          // Only dispose uniquely created per-rig materials
          if (
            m.material === underglowMat ||
            m.material === flameMatOuter ||
            m.material === flameMatCore
          ) {
            m.material.dispose();
          }
        }
      }
    });
    volumetricBeams.forEach((bm) => bm.dispose());
    bodyMaterial.dispose();
    carbonMat.dispose();
    darkTrimMat.dispose();
    glassMat.dispose();
    rimMat.dispose();
    tireMat.dispose();
    caliperMaterial.dispose();
    discMat.dispose();
    headlightMat.dispose();
    ledMat.dispose();
    tailMat.dispose();
    chromeMat.dispose();
    leatherMat.dispose();
    dashTex?.dispose();
    dashMat?.dispose();
    dashGeo?.dispose();
  };

  return {
    root,
    chassis,
    wheels,
    steerPivots,
    brakeMaterials,
    tailMaterials,
    exhaustFlames,
    underglowMeshes,
    underglowLight,
    headlightSpots,
    volumetricBeams,
    bodyMaterial,
    caliperMaterial,
    spoilerGroup,
    rimGroups,
    steeringWheel,
    rearWheelLocals,
    exhaustLocals,
    cockpitEyeOffset,
    updateCockpitDisplay,
    setCockpitSweepLight,
    setBackfireFlash,
    setCustomization,
    setVisualState,
    dispose,
  };
}
