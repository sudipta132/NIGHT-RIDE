import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { GameSettings } from '../types';
import { resolveGraphicsConfig, type GraphicsConfig } from '../gameplay/settings';
import { createNightCityEnvTexture } from './volumetrics';
import { createRadialGlowTexture } from '../tracks/textures';

interface ParticleItem {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface ExhaustStreakItem {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  dir: THREE.Vector3;
  len: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uMotionBlur: { value: 0.0 },
    uTurnBlur: { value: 0.0 },
    uChromatic: { value: 0.0 },
    uFlash: { value: 0.0 },
    uFlashColor: { value: new THREE.Color(0x00e5ff) },
    uCockpitMask: { value: 1.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uMotionBlur;
    uniform float uTurnBlur;
    uniform float uChromatic;
    uniform float uFlash;
    uniform vec3 uFlashColor;
    uniform float uCockpitMask;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      // Focus mask slightly lowered toward road apex & dashboard so cockpit stays sharp
      vec2 center = vec2(0.5, 0.52);
      vec2 dir = vUv - center;
      float dist = length(dir * vec2(1.0, 1.12));

      // Asymmetric cockpit clarity mask: protects dashboard, steering wheel & instrument cluster
      // in the lower center of the viewport while keeping windshield edges & side windows streaking!
      float dashProtect = smoothstep(0.46, 0.14, vUv.y) * smoothstep(0.44, 0.14, abs(vUv.x - 0.44));
      float wheelProtect = smoothstep(0.32, 0.08, vUv.y) * smoothstep(0.38, 0.12, abs(vUv.x - 0.34));
      float cockpitClarity = 1.0 - max(dashProtect * 0.88, wheelProtect * 0.92) * uCockpitMask;

      vec3 col;
      if (uMotionBlur > 0.006 || abs(uTurnBlur) > 0.004) {
        // 10-tap velocity-based radial + lateral turn blur!
        // Strong peripheral windshield/side-window streaking while keeping cockpit sharp & readable.
        float edgeWeight = smoothstep(0.10, 0.72, dist) * cockpitClarity;
        vec2 radialStep = dir * uMotionBlur * edgeWeight * 0.18;
        vec2 turnStep = vec2(uTurnBlur * edgeWeight * 0.036, 0.0);
        vec2 stepVec = radialStep + turnStep;

        vec3 acc = vec3(0.0);
        acc += texture2D(tDiffuse, clamp(vUv, 0.0, 1.0)).rgb * 0.18;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.18, 0.0, 1.0)).rgb * 0.14;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.36, 0.0, 1.0)).rgb * 0.12;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.55, 0.0, 1.0)).rgb * 0.11;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.75, 0.0, 1.0)).rgb * 0.10;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 0.96, 0.0, 1.0)).rgb * 0.09;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 1.18, 0.0, 1.0)).rgb * 0.08;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 1.42, 0.0, 1.0)).rgb * 0.07;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 1.68, 0.0, 1.0)).rgb * 0.06;
        acc += texture2D(tDiffuse, clamp(vUv - stepVec * 1.98, 0.0, 1.0)).rgb * 0.05;
        col = acc;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle overdrive chromatic fringe at edges only
      if (uChromatic > 0.0004) {
        vec2 ca = dir * uChromatic * smoothstep(0.22, 0.85, dist) * 0.012;
        col.r = mix(col.r, texture2D(tDiffuse, vUv + ca).r, 0.75);
        col.b = mix(col.b, texture2D(tDiffuse, vUv - ca).b, 0.75);
      }

      // Restrained cinematic contrast & cool-shadow / warm-highlight grade (Forza/NFS inspired)
      col = max(col, vec3(0.0));
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col * vec3(0.95, 0.99, 1.05), col * vec3(1.03, 1.01, 0.98), smoothstep(0.15, 0.75, luma));

      // Subtle photographic vignette
      float vig = 1.0 - smoothstep(0.45, 1.02, dist * 1.18);
      col *= mix(0.68, 1.0, vig);

      // Subtle Overdrive activation edge tint ONLY (zero flashing light in the middle of the screen!)
      if (uFlash > 0.001) {
        float edgeMask = smoothstep(0.42, 0.98, dist);
        col += uFlashColor * uFlash * edgeMask * 0.22;
      }

      // Subtle micro film grain
      float grain = (fract(sin(dot(vUv + fract(uTime), vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
      col += grain;

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class GameRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public gfx: GraphicsConfig;

  private readonly dirLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly streetLights: THREE.PointLight[] = [];
  private readonly streetLightTargets = new Float32Array(4);
  private envTexture: THREE.Texture;

  // Post-processing composer (Medium & High)
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private outputPass: OutputPass | null = null;

  // Rain streaks
  private rainLines: THREE.LineSegments | null = null;
  private rainPositions: Float32Array | null = null;
  private rainMat: THREE.LineBasicMaterial | null = null;
  private rainCount = 0;

  // Continuous directional exhaust / nitro energy streak pool
  private exhaustGeo: THREE.BufferGeometry;
  private exhaustLines: THREE.LineSegments;
  private exhaustPositions: Float32Array;
  private exhaustColors: Float32Array;
  private readonly maxExhaust = 96;
  private exhaustPool: ExhaustStreakItem[] = [];
  private exhaustCursor = 0;

  // Textured smoke & spray particle pool
  private smokeGeo: THREE.BufferGeometry;
  private smokePoints: THREE.Points;
  private smokePositions: Float32Array;
  private smokeColors: Float32Array;
  private readonly maxSmoke = 220;
  private smokePool: ParticleItem[] = [];
  private smokeCursor = 0;

  // Bright spark & overdrive ember pool
  private sparkGeo: THREE.BufferGeometry;
  private sparkPoints: THREE.Points;
  private sparkPositions: Float32Array;
  private sparkColors: Float32Array;
  private readonly maxSpark = 200;
  private sparkPool: ParticleItem[] = [];
  private sparkCursor = 0;

  // Persistent tire skid marks ring buffer
  private skidMesh: THREE.InstancedMesh;
  private readonly maxSkids = 960;
  private skidCursor = 0;
  private skidDummy = new THREE.Object3D();

  private overdriveFlash = 0;
  private overdriveFlashColor = new THREE.Color(0x00e5ff);
  private motionBlurCurrent = 0;
  private turnBlurCurrent = 0;
  private userMotionBlurEnabled = true;
  private userAdaptiveRes = true;
  private userFogQuality: 'low' | 'medium' | 'high' = 'high';
  private userRainQuality: 'off' | 'low' | 'high' = 'high';
  private currentFogDensity = 0.0112;
  private weatherFogMult = 1.0;
  private elapsedSec = 0;
  private activeParticleCount = 0;
  private adaptiveScale = 1.0;
  private frameTimesMs = new Float32Array(90);
  private frameTimeIdx = 0;
  private frameTimeFilled = false;
  private lastAdaptiveAdjustMs = 0;
  private estimatedDisplayHz = 60;
  private minObservedDtMs = 16.6;
  private lastOnePercentLowFps = 60;
  private effectivePixelRatio = 1.0;
  private readonly topLampIdx = new Int32Array(6);
  private readonly topLampDist = new Float32Array(6);

  constructor(canvas: HTMLCanvasElement, settings: GameSettings) {
    this.gfx = resolveGraphicsConfig(settings.graphicsQuality, settings.resolutionScale, settings.shadowQuality);
    this.effectivePixelRatio = this.gfx.pixelRatioCap;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.gfx.antialias,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9; // Dark, realistic nocturnal exposure (NFS Heat / Tokyo night)
    this.renderer.shadowMap.enabled = this.gfx.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(this.effectivePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0e182a);
    // Visible dark blue-grey atmospheric nighttime fog (seamless blend into GLSL horizon 0x142034!)
    this.scene.fog = new THREE.FogExp2(0x142034, 0.0112);

    // Restrained dark-city IBL environment map
    this.envTexture = createNightCityEnvTexture(this.renderer);
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = this.gfx.envIntensity * (settings.reflectionQuality === 'low' ? 0.65 : settings.reflectionQuality === 'high' ? 1.15 : 0.9);

    // Coherent dark lighting hierarchy:
    // Primary illumination comes from HEADLIGHTS + STREETLAMPS, NOT flooded ambient!
    this.hemiLight = new THREE.HemisphereLight(0x3a4d78, 0x100c14, 0.22);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0x7ea0cf, 0.48);
    this.dirLight.position.set(55, 95, 42);
    this.dirLight.castShadow = this.gfx.shadowsEnabled;
    this.configureShadowMap(this.gfx.shadowMapSize);
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    // Compact dynamic PointLight pool snapped to nearest streetlamps (max 4 active on HIGH)
    for (let i = 0; i < 4; i++) {
      const col = i % 2 === 0 ? 0xffbf70 : 0x99d6ff;
      const pl = new THREE.PointLight(col, 0, 32, 1.8);
      pl.position.set(0, -100, 0);
      this.scene.add(pl);
      this.streetLights.push(pl);
    }

    // Soft smoke & spray particles (alpha-blended textured puffs!)
    const puffTex = createRadialGlowTexture('rgba(235,240,250,0.9)');
    this.smokePositions = new Float32Array(this.maxSmoke * 3);
    this.smokeColors = new Float32Array(this.maxSmoke * 3);
    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokePool.push({
        alive: false,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        color: new THREE.Color(0.8, 0.84, 0.9),
      });
      this.smokePositions[i * 3 + 1] = -999;
    }
    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    this.smokeGeo.setAttribute('color', new THREE.BufferAttribute(this.smokeColors, 3));
    this.smokePoints = new THREE.Points(
      this.smokeGeo,
      new THREE.PointsMaterial({
        size: 1.65,
        map: puffTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );
    this.smokePoints.frustumCulled = false;
    this.scene.add(this.smokePoints);

    // Bright additive sparks / overdrive plasma embers
    this.sparkPositions = new Float32Array(this.maxSpark * 3);
    this.sparkColors = new Float32Array(this.maxSpark * 3);
    for (let i = 0; i < this.maxSpark; i++) {
      this.sparkPool.push({
        alive: false,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        color: new THREE.Color(1, 1, 1),
      });
      this.sparkPositions[i * 3 + 1] = -999;
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));
    this.sparkPoints = new THREE.Points(
      this.sparkGeo,
      new THREE.PointsMaterial({
        size: 0.58,
        map: puffTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    // Continuous directional exhaust/nitro streaks (clean elongated lines from tailpipes)
    this.exhaustPositions = new Float32Array(this.maxExhaust * 6);
    this.exhaustColors = new Float32Array(this.maxExhaust * 6);
    for (let i = 0; i < this.maxExhaust; i++) {
      this.exhaustPool.push({
        alive: false,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        dir: new THREE.Vector3(0, 0, 1),
        len: 0.9,
        life: 0,
        maxLife: 0.25,
        color: new THREE.Color(0x00e5ff),
      });
      this.exhaustPositions[i * 6 + 1] = -999;
      this.exhaustPositions[i * 6 + 4] = -999;
    }
    this.exhaustGeo = new THREE.BufferGeometry();
    this.exhaustGeo.setAttribute('position', new THREE.BufferAttribute(this.exhaustPositions, 3));
    this.exhaustGeo.setAttribute('color', new THREE.BufferAttribute(this.exhaustColors, 3));
    this.exhaustLines = new THREE.LineSegments(
      this.exhaustGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.exhaustLines.frustumCulled = false;
    this.scene.add(this.exhaustLines);

    // Persistent tire skid marks decal ring buffer
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x050608,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, this.maxSkids);
    this.skidMesh.frustumCulled = false;
    const hideM = new THREE.Matrix4().makeTranslation(0, -500, 0);
    for (let i = 0; i < this.maxSkids; i++) {
      this.skidMesh.setMatrixAt(i, hideM);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.skidMesh);

    this.applySettings(settings);
  }

  private configureShadowMap(size: number): void {
    if (size <= 0) return;
    this.dirLight.shadow.mapSize.set(size, size);
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 230;
    const d = 42;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    this.dirLight.shadow.bias = -0.0004;
    this.dirLight.shadow.normalBias = 0.03;
  }

  public initComposer(camera: THREE.Camera): void {
    if (this.composer) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.19, 0.38, 1.18);
    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(this.outputPass);
    this.syncComposerSettings();
  }

  private syncComposerSettings(): void {
    if (!this.bloomPass || !this.composer) return;
    this.bloomPass.enabled = this.gfx.bloomEnabled;
    this.bloomPass.strength = this.gfx.motionBlurEnabled ? 0.2 : 0.16;
    this.composer.setPixelRatio(this.effectivePixelRatio);
    this.composer.setSize(window.innerWidth, window.innerHeight);
  }

  public applySettings(settings: GameSettings): void {
    this.gfx = resolveGraphicsConfig(settings.graphicsQuality, settings.resolutionScale, settings.shadowQuality);
    this.userMotionBlurEnabled = settings.motionBlurEnabled;
    this.userAdaptiveRes = settings.adaptiveResolution !== false;
    this.adaptiveScale = 1.0;
    this.effectivePixelRatio = this.gfx.pixelRatioCap;
    this.renderer.setPixelRatio(this.effectivePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = this.gfx.shadowsEnabled;
    this.dirLight.castShadow = this.gfx.shadowsEnabled;
    this.scene.environmentIntensity = this.gfx.envIntensity * (settings.reflectionQuality === 'low' ? 0.65 : settings.reflectionQuality === 'high' ? 1.15 : 0.9);
    if (this.gfx.shadowMapSize > 0 && this.dirLight.shadow.mapSize.x !== this.gfx.shadowMapSize) {
      this.configureShadowMap(this.gfx.shadowMapSize);
      this.dirLight.shadow.map?.dispose();
      this.dirLight.shadow.map = null;
    }
    this.syncComposerSettings();

    // Visible atmospheric dark blue-grey fog matching sky shader horizon (0x142034)
    const fogQ = settings.fogQuality || 'high';
    this.userFogQuality = fogQ;
    if (fogQ === 'low') {
      this.currentFogDensity = 0.0082;
      this.scene.fog = new THREE.Fog(0x142034, 16, 120);
    } else if (fogQ === 'medium') {
      this.currentFogDensity = 0.0098;
      this.scene.fog = new THREE.Fog(0x142034, 20, 155);
    } else {
      this.currentFogDensity = 0.0112;
      this.scene.fog = new THREE.FogExp2(0x142034, 0.0112);
    }

    // Rain density respects user Rain Quality setting (weather dynamically modulates active count & opacity)
    const rainQ = settings.rainQuality || (this.gfx.rainEnabled ? 'high' : 'off');
    this.userRainQuality = rainQ;
    const rainOn = rainQ !== 'off';
    const rainTarget = rainQ === 'low' ? 180 : rainQ === 'high' ? 380 : 0;
    if (rainOn && (!this.rainLines || this.rainCount !== rainTarget)) {
      if (this.rainLines) {
        this.scene.remove(this.rainLines);
        this.rainLines.geometry.dispose();
        (this.rainLines.material as THREE.Material).dispose();
        this.rainMat = null;
      }
      this.buildRain(rainTarget);
    } else if (!rainOn && this.rainLines) {
      this.scene.remove(this.rainLines);
      this.rainLines.geometry.dispose();
      (this.rainLines.material as THREE.Material).dispose();
      this.rainLines = null;
      this.rainPositions = null;
      this.rainMat = null;
    }
  }

  private buildRain(count: number): void {
    this.rainCount = count;
    this.rainPositions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * 62;
      const ry = Math.random() * 26;
      const rz = (Math.random() - 0.5) * 62;
      const idx = i * 6;
      this.rainPositions[idx] = rx;
      this.rainPositions[idx + 1] = ry;
      this.rainPositions[idx + 2] = rz;
      this.rainPositions[idx + 3] = rx;
      this.rainPositions[idx + 4] = ry - 1.25;
      this.rainPositions[idx + 5] = rz + 0.35;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    this.rainMat = mat;
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.scene.add(this.rainLines);
  }

  public triggerOverdriveFlash(isPerfect: boolean): void {
    this.overdriveFlash = isPerfect ? 1.0 : 0.62;
    this.overdriveFlashColor.setHex(isPerfect ? 0xff2f8b : 0x00e5ff);
  }

  public clearSkidMarks(): void {
    const hideM = new THREE.Matrix4().makeTranslation(0, -500, 0);
    for (let i = 0; i < this.maxSkids; i++) {
      this.skidMesh.setMatrixAt(i, hideM);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.skidCursor = 0;
  }

  public stampSkidMark(worldPos: THREE.Vector3, yaw: number): void {
    this.skidDummy.position.set(worldPos.x, worldPos.y + 0.032, worldPos.z);
    this.skidDummy.rotation.set(0, yaw, 0);
    this.skidDummy.scale.set(1, 1, 1);
    this.skidDummy.updateMatrix();
    this.skidMesh.setMatrixAt(this.skidCursor, this.skidDummy.matrix);
    this.skidCursor = (this.skidCursor + 1) % this.maxSkids;
    this.skidMesh.instanceMatrix.needsUpdate = true;
  }

  public spawnSmoke(origin: THREE.Vector3, count: number, colorHex: number, speed: number, life: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.smokePool[this.smokeCursor];
      this.smokeCursor = (this.smokeCursor + 1) % this.maxSmoke;
      p.alive = true;
      p.pos.set(
        origin.x + (Math.random() - 0.5) * 0.45,
        origin.y + 0.1 + Math.random() * 0.25,
        origin.z + (Math.random() - 0.5) * 0.45
      );
      p.vel.set(
        (Math.random() - 0.5) * speed,
        0.7 + Math.random() * speed * 0.55,
        (Math.random() - 0.5) * speed
      );
      p.life = life * (0.7 + Math.random() * 0.55);
      p.maxLife = p.life;
      p.color.setHex(colorHex);
    }
  }

  /**
   * Spawns a clean, narrow, directional exhaust/nitro energy streak shooting strictly
   * backward from an exact tailpipe position along the vehicle's rear vector (+Z local).
   */
  public spawnExhaustStream(
    origin: THREE.Vector3,
    backDirX: number,
    backDirZ: number,
    carSpeedMs: number,
    colorHex: number,
    intensity = 1.0
  ): void {
    const item = this.exhaustPool[this.exhaustCursor];
    this.exhaustCursor = (this.exhaustCursor + 1) % this.maxExhaust;

    const jitterSide = (Math.random() - 0.5) * 0.055;
    const jitterY = (Math.random() - 0.5) * 0.04;
    const rightX = -backDirZ;
    const rightZ = backDirX;

    item.alive = true;
    item.pos.set(
      origin.x + rightX * jitterSide,
      origin.y + jitterY,
      origin.z + rightZ * jitterSide
    );
    const jetSpeed = 14 + carSpeedMs * 0.35 + Math.random() * 6 * intensity;
    item.dir.set(backDirX, (Math.random() - 0.35) * 0.04, backDirZ).normalize();
    item.vel.copy(item.dir).multiplyScalar(jetSpeed);
    item.len = (0.65 + intensity * 0.55 + Math.min(0.85, carSpeedMs * 0.015)) * (0.85 + Math.random() * 0.35);
    item.maxLife = 0.14 + Math.random() * 0.09;
    item.life = item.maxLife;
    item.color.setHex(colorHex);
  }

  /**
   * Brief, realistic exhaust backfire micro-burst (orange + blue tips shooting out
   * of exact tailpipe coordinates on upshifts, throttle lift-off, or Overdrive ignition).
   */
  public spawnBackfireBurst(
    origin: THREE.Vector3,
    backDirX: number,
    backDirZ: number,
    carSpeedMs: number
  ): void {
    const colors = [0xff7b22, 0xffaa28, 0x3eb8ff];
    for (let k = 0; k < 3; k++) {
      this.spawnExhaustStream(
        origin,
        backDirX + (Math.random() - 0.5) * 0.12,
        backDirZ + (Math.random() - 0.5) * 0.12,
        carSpeedMs * 0.6,
        colors[k],
        0.52 + Math.random() * 0.25
      );
    }
  }

  public spawnParticles(
    origin: THREE.Vector3,
    count: number,
    colorHex: number,
    speed: number,
    life: number,
    spread = 1.0
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.sparkPool[this.sparkCursor];
      this.sparkCursor = (this.sparkCursor + 1) % this.maxSpark;
      p.alive = true;
      p.pos.set(
        origin.x + (Math.random() - 0.5) * spread * 0.4,
        origin.y + Math.random() * 0.22,
        origin.z + (Math.random() - 0.5) * spread * 0.4
      );
      p.vel.set(
        (Math.random() - 0.5) * speed * spread,
        0.8 + Math.random() * speed * 0.65,
        (Math.random() - 0.5) * speed * spread
      );
      p.life = life * (0.65 + Math.random() * 0.55);
      p.maxLife = p.life;
      p.color.setHex(colorHex);
    }
  }

  public updateNearbyStreetLights(
    focusPos: THREE.Vector3,
    lampCoords: Array<{ pos: THREE.Vector3; warm: boolean }>
  ): void {
    const budget = Math.min(this.gfx.pointLightBudget, this.streetLights.length);
    for (let k = 0; k < budget; k++) {
      this.topLampIdx[k] = -1;
      this.topLampDist[k] = 2600;
    }

    // Zero-GC top-K nearest streetlamp scan
    for (let i = 0; i < lampCoords.length; i++) {
      const lp = lampCoords[i].pos;
      const dx = lp.x - focusPos.x;
      const dz = lp.z - focusPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq >= 2600) continue;

      let worstSlot = -1;
      let worstDist = dSq;
      for (let k = 0; k < budget; k++) {
        if (this.topLampDist[k] > worstDist) {
          worstDist = this.topLampDist[k];
          worstSlot = k;
        }
      }
      if (worstSlot !== -1) {
        this.topLampIdx[worstSlot] = i;
        this.topLampDist[worstSlot] = dSq;
      }
    }

    for (let k = 0; k < this.streetLights.length; k++) {
      const pl = this.streetLights[k];
      const idx = k < budget ? this.topLampIdx[k] : -1;
      if (idx >= 0) {
        const l = lampCoords[idx];
        const dist = Math.sqrt(this.topLampDist[k]);
        pl.position.set(l.pos.x, l.pos.y + 7.2, l.pos.z);
        pl.color.setHex(l.warm ? 0xffbf70 : 0x99d6ff);
        const fade = Math.max(0, 1 - dist / 50);
        this.streetLightTargets[k] = 24 * fade; // Smoothly lerped each frame (zero pop/flicker!)
      } else {
        this.streetLightTargets[k] = 0;
      }
    }
  }

  public recordFrameForAdaptiveScale(dt: number, quality: GameSettings['graphicsQuality']): void {
    if (dt <= 0.001 || dt > 0.25) return;
    const dtMs = dt * 1000;

    // Auto-detect native display refresh rate (supports 60 / 90 / 120 / 144+ Hz displays — NO 60 FPS cap!)
    if (dtMs > 3.2 && dtMs < this.minObservedDtMs) {
      this.minObservedDtMs = dtMs;
      if (dtMs < 7.5) this.estimatedDisplayHz = 144;
      else if (dtMs < 9.2) this.estimatedDisplayHz = 120;
      else if (dtMs < 12.2) this.estimatedDisplayHz = 90;
      else this.estimatedDisplayHz = 60;
    }

    // Store rolling 90-frame history (zero GC allocation!)
    this.frameTimesMs[this.frameTimeIdx] = dtMs;
    this.frameTimeIdx = (this.frameTimeIdx + 1) % this.frameTimesMs.length;
    if (this.frameTimeIdx === 0) this.frameTimeFilled = true;

    const count = this.frameTimeFilled ? this.frameTimesMs.length : this.frameTimeIdx;
    if (count < 30) return;

    let sumMs = 0;
    let worstMs = 0;
    for (let i = 0; i < count; i++) {
      const v = this.frameTimesMs[i];
      sumMs += v;
      if (v > worstMs) worstMs = v;
    }
    const avgMs = sumMs / count;
    const avgFps = 1000 / Math.max(1, avgMs);
    this.lastOnePercentLowFps = 1000 / Math.max(1, worstMs);

    const allowAuto = quality === 'auto' || this.userAdaptiveRes;
    if (!allowAuto) return;

    // Cooldown + hysteresis prevents constant quality oscillation
    const now = performance.now();
    if (now - this.lastAdaptiveAdjustMs < 3500) return;

    // Aim for native refresh rate (60 / 90 / 120+) on capable hardware; floor 30 FPS fallback on low-end
    const targetFps = quality === 'low' ? 45 : Math.min(this.estimatedDisplayHz, 120);
    const lowThresh = Math.max(30, targetFps * 0.86);
    const highThresh = targetFps * 0.96;

    let changed = false;
    if (avgFps < lowThresh && this.adaptiveScale > 0.55) {
      this.adaptiveScale = Math.max(0.55, this.adaptiveScale - 0.06);
      changed = true;
    } else if (avgFps > highThresh && this.adaptiveScale < 1.0) {
      this.adaptiveScale = Math.min(1.0, this.adaptiveScale + 0.04);
      changed = true;
    }

    if (changed) {
      this.lastAdaptiveAdjustMs = now;
      this.effectivePixelRatio = Math.max(0.55, this.gfx.pixelRatioCap * this.adaptiveScale);
      this.renderer.setPixelRatio(this.effectivePixelRatio);
      this.composer?.setPixelRatio(this.effectivePixelRatio);
      if (this.bloomPass) {
        this.bloomPass.enabled = this.gfx.bloomEnabled && this.adaptiveScale >= 0.65;
      }
    }
  }

  public getAdaptiveScale(): number {
    return this.adaptiveScale;
  }

  public getDebugStats(): {
    drawCalls: number;
    triangles: number;
    activeParticles: number;
    pixelRatio: number;
    onePercentLowFps: number;
    targetHz: number;
  } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      activeParticles: this.activeParticleCount,
      pixelRatio: this.effectivePixelRatio,
      onePercentLowFps: this.lastOnePercentLowFps,
      targetHz: this.estimatedDisplayHz,
    };
  }

  public getMotionBlurValue(): number {
    return this.motionBlurCurrent;
  }

  public isPostProcessingActive(): boolean {
    return Boolean(this.gfx.postProcessing && this.composer);
  }

  public updateAtmosphere(
    dt: number,
    focusPos: THREE.Vector3,
    inTunnel: boolean,
    speedKmh: number,
    overdriveActive: boolean,
    overdrivePerfect: boolean,
    carYaw = 0,
    yawRate = 0,
    rainIntensity = 0,
    fogMultiplier = 1.0
  ): void {
    this.elapsedSec += dt;
    this.weatherFogMult = fogMultiplier;

    // Follow shadow frustum tightly around hero vehicle for razor-sharp shadows
    this.dirLight.position.set(focusPos.x + 38, focusPos.y + 72, focusPos.z + 28);
    this.dirLight.target.position.copy(focusPos);

    // Smoothly ramp nearby streetlamp PointLight intensities (zero abrupt pops/flicker)
    const slLerp = Math.min(1, dt * 6.5);
    for (let k = 0; k < this.streetLights.length; k++) {
      this.streetLights[k].intensity += (this.streetLightTargets[k] - this.streetLights[k].intensity) * slLerp;
    }

    // Dynamic weather-modulated dark blue-grey fog (thickens in haze/rain/tunnel)
    if ((this.scene.fog as THREE.FogExp2).isFogExp2) {
      const fog = this.scene.fog as THREE.FogExp2;
      const targetFog = this.currentFogDensity * this.weatherFogMult * (inTunnel ? 1.38 : 1.0);
      fog.density += (targetFog - fog.density) * Math.min(1, dt * 3.5);
    } else if ((this.scene.fog as THREE.Fog).isFog) {
      const fog = this.scene.fog as THREE.Fog;
      const baseFar = this.userFogQuality === 'low' ? 120 : 155;
      const targetFar = (baseFar / Math.max(0.75, this.weatherFogMult)) * (inTunnel ? 0.78 : 1.0);
      fog.far += (targetFar - fog.far) * Math.min(1, dt * 3.5);
    }

    // Actual velocity-based motion blur curve:
    // 0-28 km/h: ~0 | 40-80: subtle | 80-120: noticeable | 120-180: strong | 180+/OD: pronounced!
    const allowBlur = this.gfx.motionBlurEnabled && this.userMotionBlurEnabled;
    const speedNorm = Math.max(0, Math.min(1, (speedKmh - 28) / 165));
    const curved = speedNorm * 0.44 + speedNorm * speedNorm * 0.56;
    const targetBlur = allowBlur
      ? Math.min(
          1.35,
          curved + (overdriveActive ? (overdrivePerfect ? 0.62 : 0.4) : 0)
        )
      : 0;
    const targetTurnBlur = allowBlur ? Math.max(-1, Math.min(1, yawRate * 0.45)) * Math.min(1, speedKmh / 100) : 0;

    this.motionBlurCurrent += (targetBlur - this.motionBlurCurrent) * Math.min(1, dt * 9.0);
    this.turnBlurCurrent += (targetTurnBlur - this.turnBlurCurrent) * Math.min(1, dt * 10.0);
    this.overdriveFlash = Math.max(0, this.overdriveFlash - dt * 2.2);

    if (this.gradePass) {
      this.gradePass.uniforms.uMotionBlur.value = this.motionBlurCurrent;
      this.gradePass.uniforms.uTurnBlur.value = this.turnBlurCurrent;
      this.gradePass.uniforms.uChromatic.value = overdriveActive ? (overdrivePerfect ? 0.85 : 0.38) : Math.max(0, (speedKmh - 190) / 220);
      this.gradePass.uniforms.uFlash.value = this.overdriveFlash;
      this.gradePass.uniforms.uFlashColor.value.copy(this.overdriveFlashColor);
      this.gradePass.uniforms.uTime.value = this.elapsedSec;
    }

    // Weather-driven subtle velocity-reactive 3D rain (0 particles on clear/haze/cloudy nights!)
    if (this.rainLines && this.rainPositions) {
      const showRain = !inTunnel && this.userRainQuality !== 'off' && rainIntensity > 0.04;
      this.rainLines.visible = showRain;
      if (showRain) {
        const activeCount = Math.max(
          24,
          Math.floor(this.rainCount * Math.min(1, 0.25 + rainIntensity * 0.75))
        );
        this.rainLines.geometry.setDrawRange(0, activeCount * 2);
        if (this.rainMat) {
          this.rainMat.opacity = 0.08 + rainIntensity * 0.16;
        }

        const speedMs = speedKmh / 3.6;
        const fwdX = -Math.sin(carYaw);
        const fwdZ = -Math.cos(carYaw);
        const relVx = -fwdX * speedMs * 0.58 + 1.4;
        const relVy = -26.0;
        const relVz = -fwdZ * speedMs * 0.58 + 0.8;
        const streakScale = 0.042 + Math.min(0.052, speedMs * 0.00085);
        const dxStreak = relVx * streakScale;
        const dyStreak = relVy * streakScale;
        const dzStreak = relVz * streakScale;

        for (let i = 0; i < activeCount; i++) {
          const idx = i * 6;
          let x = this.rainPositions[idx] + relVx * dt;
          let y = this.rainPositions[idx + 1] + relVy * dt;
          let z = this.rainPositions[idx + 2] + relVz * dt;

          if (y < focusPos.y - 1.5) {
            x = focusPos.x + (Math.random() - 0.5) * 54 + fwdX * (speedMs * 0.25);
            y = focusPos.y + 14 + Math.random() * 14;
            z = focusPos.z + (Math.random() - 0.5) * 54 + fwdZ * (speedMs * 0.25);
          } else {
            if (x - focusPos.x > 27) x -= 54;
            if (x - focusPos.x < -27) x += 54;
            if (z - focusPos.z > 27) z -= 54;
            if (z - focusPos.z < -27) z += 54;
          }

          this.rainPositions[idx] = x;
          this.rainPositions[idx + 1] = y;
          this.rainPositions[idx + 2] = z;
          this.rainPositions[idx + 3] = x - dxStreak;
          this.rainPositions[idx + 4] = y - dyStreak;
          this.rainPositions[idx + 5] = z - dzStreak;
        }
        this.rainLines.geometry.attributes.position.needsUpdate = true;
      }
    }

    // Update smoke pool & track live particle count
    let smokeDirty = false;
    let aliveCount = 0;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smokePool[i];
      if (!p.alive) continue;
      smokeDirty = true;
      aliveCount++;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        this.smokePositions[i * 3 + 1] = -999;
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - dt * 1.9);
      const fade = p.life / p.maxLife;
      this.smokePositions[i * 3] = p.pos.x;
      this.smokePositions[i * 3 + 1] = p.pos.y;
      this.smokePositions[i * 3 + 2] = p.pos.z;
      this.smokeColors[i * 3] = p.color.r * fade;
      this.smokeColors[i * 3 + 1] = p.color.g * fade;
      this.smokeColors[i * 3 + 2] = p.color.b * fade;
    }
    if (smokeDirty) {
      this.smokeGeo.attributes.position.needsUpdate = true;
      this.smokeGeo.attributes.color.needsUpdate = true;
    }

    // Update spark pool
    let sparkDirty = false;
    for (let i = 0; i < this.maxSpark; i++) {
      const p = this.sparkPool[i];
      if (!p.alive) continue;
      sparkDirty = true;
      aliveCount++;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        this.sparkPositions[i * 3 + 1] = -999;
        continue;
      }
      p.vel.y -= 14 * dt; // Gravity on sparks
      p.pos.addScaledVector(p.vel, dt);
      const fade = p.life / p.maxLife;
      this.sparkPositions[i * 3] = p.pos.x;
      this.sparkPositions[i * 3 + 1] = p.pos.y;
      this.sparkPositions[i * 3 + 2] = p.pos.z;
      this.sparkColors[i * 3] = p.color.r * fade;
      this.sparkColors[i * 3 + 1] = p.color.g * fade;
      this.sparkColors[i * 3 + 2] = p.color.b * fade;
    }
    if (sparkDirty) {
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkGeo.attributes.color.needsUpdate = true;
    }

    // Update continuous directional exhaust/nitro streaks
    let exhaustDirty = false;
    for (let i = 0; i < this.maxExhaust; i++) {
      const e = this.exhaustPool[i];
      if (!e.alive) continue;
      exhaustDirty = true;
      aliveCount++;
      e.life -= dt;
      const idx = i * 6;
      if (e.life <= 0) {
        e.alive = false;
        this.exhaustPositions[idx + 1] = -999;
        this.exhaustPositions[idx + 4] = -999;
        continue;
      }
      e.pos.addScaledVector(e.vel, dt);
      const fade = e.life / e.maxLife;
      const segLen = e.len * (0.45 + fade * 0.65);

      this.exhaustPositions[idx] = e.pos.x;
      this.exhaustPositions[idx + 1] = e.pos.y;
      this.exhaustPositions[idx + 2] = e.pos.z;
      this.exhaustPositions[idx + 3] = e.pos.x + e.dir.x * segLen;
      this.exhaustPositions[idx + 4] = e.pos.y + e.dir.y * segLen;
      this.exhaustPositions[idx + 5] = e.pos.z + e.dir.z * segLen;

      // Hot bright white-tinted head -> colored fading tail
      this.exhaustColors[idx] = (e.color.r * 0.65 + 0.35) * fade;
      this.exhaustColors[idx + 1] = (e.color.g * 0.65 + 0.35) * fade;
      this.exhaustColors[idx + 2] = (e.color.b * 0.65 + 0.35) * fade;
      this.exhaustColors[idx + 3] = e.color.r * fade * 0.2;
      this.exhaustColors[idx + 4] = e.color.g * fade * 0.2;
      this.exhaustColors[idx + 5] = e.color.b * fade * 0.2;
    }
    if (exhaustDirty) {
      this.exhaustGeo.attributes.position.needsUpdate = true;
      this.exhaustGeo.attributes.color.needsUpdate = true;
    }
    this.activeParticleCount = aliveCount;
  }

  public resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.composer?.setSize(width, height);
  }

  public render(camera: THREE.Camera): void {
    if (this.gfx.postProcessing && this.composer) {
      if (this.renderPass) this.renderPass.camera = camera;
      this.composer.render();
    } else {
      this.renderer.render(this.scene, camera);
    }
  }

  public dispose(): void {
    this.envTexture.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
