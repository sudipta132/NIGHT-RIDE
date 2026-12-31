import type { GameSettings, GraphicsQuality } from '../types';

const SETTINGS_KEY = 'nightshift_settings_v1';

export function isLikelyMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touch && window.innerWidth < 1024);
}

export function detectRecommendedQuality(): 'low' | 'medium' | 'high' {
  if (typeof window === 'undefined') return 'medium';
  const mobile = isLikelyMobileDevice();
  const cores = navigator.hardwareConcurrency || 4;
  if (mobile) {
    return cores >= 6 && Math.min(window.innerWidth, window.innerHeight) >= 400 ? 'medium' : 'low';
  }
  return cores >= 6 ? 'high' : 'medium';
}

export function getDefaultMpServerUrl(): string {
  const envUrl = import.meta.env?.VITE_MP_SERVER_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) return envUrl.trim();
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const host = window.location.hostname || 'localhost';
    // When served from localhost or a LAN IP (e.g. 192.168.x.x), assume server runs on port 2567
    if (host === 'localhost' || host === '127.0.0.1' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      return `${proto}://${host}:2567`;
    }
  }
  return 'ws://localhost:2567';
}

export function getDefaultSettings(): GameSettings {
  const recommended = detectRecommendedQuality();
  return {
    graphicsQuality: 'auto',
    resolutionScale: recommended === 'low' ? 0.8 : recommended === 'medium' ? 0.9 : 1.0,
    shadowQuality: recommended === 'low' ? 'off' : recommended === 'medium' ? 'low' : 'high',
    fogQuality: recommended,
    rainQuality: recommended === 'low' ? 'low' : 'high',
    reflectionQuality: recommended,
    trafficDensity: recommended,
    masterVolume: 0.8,
    engineVolume: 0.85,
    musicVolume: 0.42,
    sfxVolume: 0.85,
    ambientVolume: 0.65,
    hornVolume: 0.78,
    muted: false,
    steerSensitivity: 1.0,
    cameraMode: 'cockpit', // FIRST-PERSON COCKPIT ONLY
    cameraShakeEnabled: true,
    showTouchControls: 'auto',
    unit: 'kmh',
    aiDifficulty: 'normal',
    motionBlurEnabled: true,
    adaptiveResolution: true,
    ambientTrafficEnabled: true,
    showPerfOverlay: false,
    showAIDebug: false,
    showMotionDebug: false,
    playerName: '',
    playerNameConfirmed: false,
    mpServerUrl: getDefaultMpServerUrl(),
  };
}

export function loadSettings(): GameSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...defaults,
      ...parsed,
      cameraMode: 'cockpit', // First-person cockpit only
      hornVolume: typeof parsed.hornVolume === 'number' ? parsed.hornVolume : defaults.hornVolume,
      adaptiveResolution:
        typeof parsed.adaptiveResolution === 'boolean'
          ? parsed.adaptiveResolution
          : defaults.adaptiveResolution,
      mpServerUrl:
        parsed.mpServerUrl && parsed.mpServerUrl.trim().length > 0
          ? parsed.mpServerUrl
          : defaults.mpServerUrl,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export interface GraphicsConfig {
  pixelRatioCap: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  fogFar: number;
  particleCount: number;
  rainEnabled: boolean;
  envIntensity: number;
  pointLightBudget: number;
  antialias: boolean;
  postProcessing: boolean;
  bloomEnabled: boolean;
  motionBlurEnabled: boolean;
  volumetricsEnabled: boolean;
  planarReflection: boolean;
  headlightSpotLights: boolean;
}

export function resolveGraphicsConfig(
  quality: GraphicsQuality,
  resolutionScale: number,
  shadowQuality: GameSettings['shadowQuality']
): GraphicsConfig {
  const effectiveQuality = quality === 'auto' ? detectRecommendedQuality() : quality;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const clampedScale = Math.max(0.55, Math.min(1.0, resolutionScale));
  if (effectiveQuality === 'low') {
    return {
      pixelRatioCap: Math.min(dpr, 1.0) * clampedScale,
      shadowMapSize: shadowQuality === 'off' ? 0 : 512,
      shadowsEnabled: shadowQuality !== 'off',
      fogFar: 210,
      particleCount: 160,
      rainEnabled: false,
      envIntensity: 0.32,
      pointLightBudget: 1,
      antialias: false,
      postProcessing: false,
      bloomEnabled: false,
      motionBlurEnabled: false,
      volumetricsEnabled: false,
      planarReflection: false,
      headlightSpotLights: false,
    };
  }
  if (effectiveQuality === 'medium') {
    return {
      pixelRatioCap: Math.min(dpr, 1.35) * clampedScale,
      shadowMapSize: shadowQuality === 'off' ? 0 : shadowQuality === 'high' ? 1024 : 512,
      shadowsEnabled: shadowQuality !== 'off',
      fogFar: 300,
      particleCount: 440,
      rainEnabled: true,
      envIntensity: 0.42,
      pointLightBudget: 2,
      antialias: true,
      postProcessing: true,
      bloomEnabled: true,
      motionBlurEnabled: true, // Lightweight velocity blur active on Medium too!
      volumetricsEnabled: false,
      planarReflection: false,
      headlightSpotLights: true,
    };
  }
  return {
    pixelRatioCap: Math.min(dpr, 1.75) * clampedScale,
    shadowMapSize: shadowQuality === 'off' ? 0 : shadowQuality === 'high' ? 1024 : 512,
    shadowsEnabled: shadowQuality !== 'off',
    fogFar: 420,
    particleCount: 780,
    rainEnabled: true,
    envIntensity: 0.56,
    pointLightBudget: 4,
    antialias: true,
    postProcessing: true,
    bloomEnabled: true,
    motionBlurEnabled: true,
    volumetricsEnabled: true,
    planarReflection: false, // Removed costly double-render planar mirror
    headlightSpotLights: true,
  };
}
