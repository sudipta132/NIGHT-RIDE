export type GameScreen =
  | 'loading'
  | 'name_entry'
  | 'menu'
  | 'garage'
  | 'multiplayer'
  | 'settings'
  | 'racing'
  | 'paused'
  | 'results';

export type GameMode = 'quick_race' | 'multiplayer';

export type CarId = 'kaze' | 'kuro' | 'shinigami';

export type SpoilerStyle = 'none' | 'lip' | 'gt_wing';
export type RimStyle = 'split5' | 'mesh' | 'turbofan';
export type PaintFinish = 'metallic' | 'glossy' | 'matte';
export type GraphicsQuality = 'auto' | 'low' | 'medium' | 'high';
export type CameraMode = 'cockpit';
export type AIDifficulty = 'easy' | 'normal' | 'pro';
export type AIPersonalityId = 'aggressive' | 'balanced' | 'technical' | 'beginner';
export type AIStateLabel =
  | 'RACING'
  | 'BRAKING'
  | 'CORNERING'
  | 'DRIFTING'
  | 'OVERTAKING'
  | 'OVERDRIVE'
  | 'RECOVERING'
  | 'RESET';

export interface AIDebugSnapshot {
  id: string;
  name: string;
  personality: AIPersonalityId;
  state: AIStateLabel;
  waypointIndex: number;
  targetSpeedKmh: number;
  currentSpeedKmh: number;
  throttle: number;
  brake: number;
  steer: number;
  lateralDistFromLine: number;
  checkpointIndex: number;
  recoveryTimer: number;
  overdriveEnergy: number;
  targetX: number;
  targetY: number;
  targetZ: number;
}

export interface CarCustomization {
  paintHex: string;
  paintFinish: PaintFinish;
  underglowHex: string;
  underglowEnabled: boolean;
  caliperHex: string;
  spoiler: SpoilerStyle;
  rimStyle: RimStyle;
}

export interface CarPhysicsSpec {
  maxSpeedKmh: number;
  engineForce: number;      // Longitudinal thrust scale
  brakeForce: number;
  reverseSpeedKmh: number;
  steeringRate: number;     // Radians/sec response
  maxSteerAngle: number;
  lateralGrip: number;      // Normal cornering grip
  driftGrip: number;        // Grip while drifting / handbrake
  dragCoeff: number;
  mass: number;
  overdriveBonus: number;   // Car multiplier on overdrive thrust
  gearRatios: number[];     // Speed thresholds in km/h for gears 1..6
}

export interface CarVisualSpec {
  bodyLength: number;
  bodyWidth: number;
  bodyHeight: number;
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
  wheelWidth: number;
  cabinHeight: number;
  cabinLength: number;
  cabinOffsetZ: number;
  hoodSlope: number;
  headlightStyle: 'sharp' | 'dual' | 'wide';
  taillightStyle: 'quad' | 'bar' | 'split';
}

export interface CarConfig {
  id: CarId;
  name: string;
  codename: string;
  classLabel: string;
  description: string;
  drivetrain: 'RWD' | 'AWD';
  modelUrl: string;
  rimFinishHex: string;
  stats: {
    speed: number;        // 1..100
    acceleration: number; // 1..100
    handling: number;     // 1..100
    drift: number;        // 1..100
  };
  defaultCustomization: CarCustomization;
  physics: CarPhysicsSpec;
  visual: CarVisualSpec;
}

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  resolutionScale: number; // 0.65 .. 1.0
  shadowQuality: 'off' | 'low' | 'high';
  fogQuality: 'low' | 'medium' | 'high';
  rainQuality: 'off' | 'low' | 'high';
  reflectionQuality: 'low' | 'medium' | 'high';
  trafficDensity: 'off' | 'low' | 'medium' | 'high';
  masterVolume: number;    // 0 .. 1
  engineVolume: number;    // 0 .. 1
  musicVolume: number;     // 0 .. 1
  sfxVolume: number;       // 0 .. 1
  ambientVolume: number;   // 0 .. 1
  hornVolume: number;      // 0 .. 1
  muted: boolean;
  steerSensitivity: number; // 0.5 .. 1.5
  cameraMode: CameraMode;
  cameraShakeEnabled: boolean;
  showTouchControls: 'auto' | 'on' | 'off';
  unit: 'kmh' | 'mph';
  aiDifficulty: AIDifficulty;
  motionBlurEnabled: boolean;
  adaptiveResolution: boolean;
  ambientTrafficEnabled: boolean;
  showPerfOverlay: boolean;
  showAIDebug: boolean;
  showMotionDebug: boolean;
  playerName: string;
  playerNameConfirmed: boolean;
  mpServerUrl: string;
}

export interface PerfStats {
  fps: number;
  frameTimeMs: number;
  physicsTimeMs: number;
  drawCalls: number;
  triangles: number;
  activeParticles: number;
  preset: GraphicsQuality;
  pixelRatio: number;
  onePercentLowFps?: number;
  targetHz?: number;
}

export type OverdrivePhase = 'ready' | 'charging' | 'active' | 'cooldown' | 'expired';

export interface OverdriveState {
  phase: OverdrivePhase;
  energy: number;           // 0 .. 100
  taps: number;             // 0 .. 4
  windowRemaining: number;  // seconds remaining to complete 4 taps
  windowTotal: number;      // seconds total window
  activeRemaining: number;  // seconds remaining on boost
  activeTotal: number;
  cooldownRemaining: number;
  cooldownTotal: number;
  boostStrength: number;    // 0 .. 1 (0.30..1.00)
  tierLabel: '' | 'LOW' | 'MED' | 'FAST' | 'PERFECT';
  isPerfect: boolean;
  lastTapIntervalMs: number;
  expiredFlash: number;     // >0 while showing expiry message
}

export interface RaceParticipantState {
  id: string;
  name: string;
  carId: CarId;
  paintHex: string;
  isLocal: boolean;
  isAI: boolean;
  lap: number;
  totalLaps: number;
  checkpointIndex: number;
  progress: number;         // Monotonic score for ranking
  position: number;
  finished: boolean;
  finishTimeMs: number;
  bestLapMs: number;
  speedKmh: number;
}

export interface RaceResultEntry {
  id: string;
  name: string;
  carId: CarId;
  paintHex: string;
  isLocal: boolean;
  isAI: boolean;
  position: number;
  finishTimeMs: number;
  bestLapMs: number;
  finished: boolean;
}

export interface HUDData {
  speedKmh: number;
  rpmRatio: number;         // 0 .. 1
  gear: number;             // -1 = R, 0 = N, 1..6
  lap: number;
  totalLaps: number;
  position: number;
  totalRacers: number;
  raceTimeMs: number;
  checkpointIndex: number;
  checkpointCount: number;
  countdown: number;        // 3,2,1,0 (GO!), -1 (racing)
  wrongWay: boolean;
  isDrifting: boolean;
  driftScore: number;
  overdrive: OverdriveState;
  checkpointFlash: number;  // >0 when passing a checkpoint
  lapFlash: number;         // >0 when starting a new lap
  unit: 'kmh' | 'mph';
  cameraMode: CameraMode;
  pingMs: number;
  isMultiplayer: boolean;
  raceFinished: boolean;
  upcomingTurn?: {
    direction: 'LEFT' | 'RIGHT';
    sharp: boolean;
    distanceM: number;
  } | null;
}

export interface MultiplayerPlayerInfo {
  sessionId: string;
  name: string;
  carId: CarId;
  paintHex: string;
  paintFinish: PaintFinish;
  ready: boolean;
  isHost: boolean;
  lap: number;
  position: number;
  finished: boolean;
  finishTimeMs: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  speed: number;
  steering: number;
  overdriveActive: boolean;
  braking: boolean;
}

export interface MultiplayerLobbyState {
  connected: boolean;
  connecting: boolean;
  roomCode: string;
  roomId: string;
  localSessionId: string;
  isHost: boolean;
  phase: 'lobby' | 'countdown' | 'racing' | 'results';
  countdown: number;
  players: MultiplayerPlayerInfo[];
  results: RaceResultEntry[];
  error: string;
  serverUrl: string;
  pingMs: number;
  weather?: string;
}
