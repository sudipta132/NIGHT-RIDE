import * as THREE from 'three';
import type {
  AIDebugSnapshot,
  AIPersonalityId,
  CarCustomization,
  CarId,
  GameMode,
  GameScreen,
  GameSettings,
  RaceResultEntry,
} from './types';
import {
  CARS,
  loadGarageCustomizations,
  loadSelectedCarId,
  saveGarageCustomizations,
  saveSelectedCarId,
  type GarageCustomizations,
} from './gameplay/cars';
import { loadSettings, saveSettings } from './gameplay/settings';
import { OverdriveSystem } from './gameplay/overdrive';
import { RaceManager } from './gameplay/raceManager';
import { AIDriver } from './gameplay/aiDriver';
import { TrafficSystem } from './gameplay/trafficSystem';
import { WeatherSystem, type WeatherCondition } from './gameplay/weatherSystem';
import { TrackData } from './tracks/trackData';
import { buildTrackScene, type BuiltTrack } from './tracks/trackBuilder';
import { buildCarMesh, preloadCarModel, type CarMeshRig } from './engine/carBuilder';
import { buildGarageShowroom, type GarageShowroomHandle } from './engine/garageShowroom';
import { createNameLabel, type NameLabelHandle } from './engine/nameLabel';
import { GameCameraController } from './engine/camera';
import { GameRenderer } from './engine/renderer';
import { PhysicsWorld, type VehicleControlInput } from './physics/vehiclePhysics';
import { InputManager } from './controls/inputManager';
import { AudioEngine } from './audio/audioEngine';
import { NetworkClient } from './multiplayer/networkClient';
import { UIManager } from './ui/uiManager';

interface OpponentEntity {
  id: string;
  name: string;
  carId: CarId;
  paintHex: string;
  rig: CarMeshRig;
  nameLabel: NameLabelHandle;
  ai?: AIDriver;
  lastAiInput: VehicleControlInput;
  lastAiDebug: AIDebugSnapshot | null;
  overdriveMultiplier: number;
  overdrivePerfect: boolean;
  isRemote: boolean;
  wheelSpin: number;
  overdriveActive: boolean;
}

export class NightshiftGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly uiRoot: HTMLElement;

  private settings: GameSettings;
  private garageCustomizations: GarageCustomizations;
  private selectedCarId: CarId;

  private renderer!: GameRenderer;
  private cameraCtrl!: GameCameraController;
  private track!: TrackData;
  private builtTrack!: BuiltTrack;
  private garageShowroom!: GarageShowroomHandle;
  private traffic!: TrafficSystem;
  private minimapPoints: Array<{ x: number; z: number }> = [];
  private physics!: PhysicsWorld;
  private input!: InputManager;
  private audio!: AudioEngine;
  private overdrive!: OverdriveSystem;
  private raceMgr!: RaceManager;
  private weather!: WeatherSystem;
  private network!: NetworkClient;
  private ui!: UIManager;

  private heroRig: CarMeshRig | null = null;
  private heroBuildGen = 0;
  private heroId = 'local_player';
  private opponents: Map<string, OpponentEntity> = new Map();

  private screen: GameScreen = 'loading';
  private settingsReturnScreen: GameScreen = 'menu';
  private mode: GameMode = 'quick_race';

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private accumulator = 0;
  private readonly fixedDt = 1 / 60;
  private physicsStepCounter = 0;
  private lastPhysicsTimeMs = 0;
  private lastHudPushMs = 0;
  private lastPerfPushMs = 0;
  private lastStreetLightUpdateMs = 0;
  private disposed = false;
  private scratchWheelPos = new THREE.Vector3();
  private scratchExhaustPos = new THREE.Vector3();
  private lastKnownPosition = 1;
  private lastOdReady = true;
  private autoFullscreenAttempted = false;
  private hornActive = false;
  private prevHeroGear = 1;
  private prevHeroThrottle = 0;
  private backfireCooldown = 0;
  private backfireFlash = 0;
  private prevCamPos = new THREE.Vector3();
  private aiDebugGroup: THREE.Group | null = null;
  private aiTargetLines: THREE.LineSegments | null = null;
  private aiTargetPositions: Float32Array | null = null;

  private heroShowcasePos = new THREE.Vector3();
  private heroShowcaseYaw = 0;
  private garageInteracting = false;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.settings = loadSettings();
    this.garageCustomizations = loadGarageCustomizations();
    this.selectedCarId = loadSelectedCarId();
  }

  public async init(): Promise<void> {
    this.ui = new UIManager(this.uiRoot, {
      onQuickRace: () => {
        this.startQuickRace().catch((err) => console.error('[NIGHTSHIFT] QuickRace error:', err));
      },
      onOpenMultiplayer: () => this.openMultiplayer(),
      onOpenGarage: () => this.openGarage(),
      onOpenSettings: () => this.openSettings(),
      onBackToMenu: () => this.returnToMenu(),
      onResume: () => this.resumeRace(),
      onRestartRace: () => {
        this.startQuickRace().catch((err) => console.error('[NIGHT RIDE] Restart error:', err));
      },
      onPauseClick: () => this.togglePause(),
      onConfirmName: (name) => {
        this.requestFullscreenAndLandscape();
        this.updateSettings({ playerName: name, playerNameConfirmed: true });
        this.setScreen('menu');
      },
      onSelectCar: (id) => {
        this.selectCar(id).catch((err) => console.error('[NIGHT RIDE] SelectCar error:', err));
      },
      onUpdateCustomization: (id, patch) => this.updateCustomization(id, patch),
      onGarageOrbit: (dx, dy) => {
        this.garageInteracting = true;
        this.cameraCtrl.orbitGarage(dx, dy);
      },
      onGarageZoom: (delta) => this.cameraCtrl.zoomGarage(delta),
      onUpdateSettings: (patch) => this.updateSettings(patch),
      onToggleFullscreen: () => this.toggleFullscreen(),
      onTouchControl: (c, pressed) => this.input.setTouchControl(c, pressed),
      onOverdriveTap: () => this.input.triggerOverdriveTap(),
      onMpCheckHealth: (url) => this.network.checkServerHealth(url),
      onMpCreateRoom: (url) =>
        this.network.createRoom(url, {
          name: this.settings.playerName || 'RACER',
          carId: this.selectedCarId,
          paintHex: this.garageCustomizations[this.selectedCarId].paintHex,
          paintFinish: this.garageCustomizations[this.selectedCarId].paintFinish || 'metallic',
        }).then((ok) => { if (ok) this.audio.playLobbyJoin(); return ok; }),
      onMpJoinRoom: (url, code) =>
        this.network.joinRoomByCode(url, code, {
          name: this.settings.playerName || 'RACER',
          carId: this.selectedCarId,
          paintHex: this.garageCustomizations[this.selectedCarId].paintHex,
          paintFinish: this.garageCustomizations[this.selectedCarId].paintFinish || 'metallic',
        }).then((ok) => { if (ok) this.audio.playLobbyJoin(); return ok; }),
      onMpToggleReady: () => {
        const me = this.network.lobbyState.players.find(
          (p) => p.sessionId === this.network.lobbyState.localSessionId
        );
        this.network.sendReady(!(me?.ready ?? false));
      },
      onMpStartRace: () => this.network.sendStart(),
      onMpLeaveRoom: () => {
        this.network.disconnect().then(() => {
          this.ui.renderMultiplayer(
            this.network.lobbyState,
            this.settings,
            this.selectedCarId,
            this.garageCustomizations[this.selectedCarId]
          );
        });
      },
      onMpRematch: () => {
        this.network.sendRematch();
        this.openMultiplayer();
      },
      onUIClick: () => {
        this.audio.unlock();
        this.audio.playUIClick();
        if (!this.autoFullscreenAttempted) {
          this.autoFullscreenAttempted = true;
          this.requestFullscreenAndLandscape();
        }
      },
    });

    this.ui.setLoadingStatus('Building wet Shinjuku Midnight Circuit…');
    this.renderer = new GameRenderer(this.canvas, this.settings);
    this.cameraCtrl = new GameCameraController(window.innerWidth / Math.max(1, window.innerHeight));
    this.renderer.initComposer(this.cameraCtrl.camera);

    this.track = new TrackData();
    this.builtTrack = buildTrackScene(this.track);
    this.renderer.scene.add(this.builtTrack.group);
    this.builtTrack.setQualityFlags({
      volumetrics: this.renderer.gfx.volumetricsEnabled,
      planarReflection: this.renderer.gfx.planarReflection,
    });

    // Dedicated off-circuit dark studio garage showroom (zero race FPS cost!)
    this.garageShowroom = buildGarageShowroom();
    this.renderer.scene.add(this.garageShowroom.group);

    // Pooled ambient civilian traffic (strictly separate from race opponents!)
    this.traffic = new TrafficSystem(this.track);
    this.traffic.setDensityByQuality(this.settings.graphicsQuality);
    this.traffic.setEnabled(this.settings.ambientTrafficEnabled);
    this.renderer.scene.add(this.traffic.group);

    // Precompute lightweight minimap polyline
    for (let i = 0; i < this.track.samples.length; i += 4) {
      const p = this.track.samples[i].point;
      this.minimapPoints.push({ x: p.x, z: p.z });
    }

    // Build toggleable 3D AI debug path & Pure Pursuit target-vector lines
    this.buildAIDebugVisuals();

    this.ui.setLoadingStatus('Loading high-detail 3D sports car model…');
    await preloadCarModel(CARS[this.selectedCarId].modelUrl);

    this.ui.setLoadingStatus('Initializing Rapier 3D physics engine…');
    this.physics = new PhysicsWorld(this.track);
    await this.physics.init();

    this.audio = new AudioEngine();
    this.audio.applySettings(this.settings);
    this.weather = new WeatherSystem();
    this.weather.rollForNewRace();

    this.overdrive = new OverdriveSystem({
      onTap: (tapNum) => {
        this.audio.playOverdriveTap(tapNum);
        // Subtle exhaust micro-pop on each tap (NEVER spawn additive spheres at car center inside cockpit!)
        const v = this.physics.getVehicle(this.heroId);
        if (v && this.heroRig && tapNum >= 2) {
          this.triggerHeroBackfire(v.position, v.yaw, v.speedKmh, 0.35 + tapNum * 0.08, false);
        }
      },
      onActivate: (strength, _tier, isPerfect) => {
        this.audio.playOverdriveActivate(strength, isPerfect);
        this.cameraCtrl.addShake(isPerfect ? 0.32 : 0.18);
        this.renderer.triggerOverdriveFlash(isPerfect);
        // Emit overdrive blast strictly behind tailpipes (eliminates centre-screen flashing completely!)
        const v = this.physics.getVehicle(this.heroId);
        if (v) {
          this.triggerHeroBackfire(v.position, v.yaw, v.speedKmh, isPerfect ? 1.0 : 0.72, false);
        }
      },
      onExpire: () => {
        this.audio.playOverdriveExpire();
      },
    });

    this.raceMgr = new RaceManager(this.track, {
      onCountdownTick: (val) => {
        this.audio.playCountdownBeep(val === 0);
      },
      onCheckpoint: () => {
        this.audio.playCheckpoint(false);
      },
      onLapComplete: () => {
        this.audio.playCheckpoint(true);
      },
      onFinish: (results) => {
        this.audio.playRaceFinish();
        this.onLocalFinish(results);
      },
    });

    this.input = new InputManager({
      onAnyInteraction: () => this.audio.unlock(),
      onOverdriveTap: (nowMs) => {
        if (this.screen === 'racing' && this.raceMgr.canDrive()) {
          this.overdrive.registerTap(nowMs);
        }
      },
      onPauseToggle: () => {
        if (this.screen === 'racing' || this.screen === 'paused') {
          this.togglePause();
        }
      },
      onHornChange: (active) => {
        this.hornActive = active;
        if (active) {
          this.audio.startLocalHorn();
        } else {
          this.audio.stopLocalHorn();
        }
        if (this.mode === 'multiplayer' && this.screen === 'racing') {
          this.network.sendHorn(active);
        }
      },
      onPerfToggle: () => {
        this.updateSettings({ showPerfOverlay: !this.settings.showPerfOverlay });
      },
      onAIDebugToggle: () => {
        this.updateSettings({ showAIDebug: !this.settings.showAIDebug });
        if (this.aiDebugGroup) this.aiDebugGroup.visible = this.settings.showAIDebug;
      },
      onMotionDebugToggle: () => {
        this.updateSettings({ showMotionDebug: !this.settings.showMotionDebug });
      },
    });

    this.network = new NetworkClient();
    this.network.setServerUrl(this.settings.mpServerUrl);
    this.network.setCallbacks({
      onLobbyChange: (lobby) => {
        if (this.screen === 'multiplayer') {
          this.ui.renderMultiplayer(
            lobby,
            this.settings,
            this.selectedCarId,
            this.garageCustomizations[this.selectedCarId]
          );
        }
        if (this.screen === 'results' && this.mode === 'multiplayer' && lobby.phase === 'lobby') {
          this.openMultiplayer();
        }
      },
      onCountdownStart: (weather) => {
        this.startMultiplayerRace(weather).catch((err) => console.error('[NIGHT RIDE] MP Start error:', err));
      },
      onRaceGo: () => {
        if (this.mode === 'multiplayer' && this.raceMgr.phase === 'countdown') {
          this.raceMgr.phase = 'racing';
          this.raceMgr.countdownTimer = 0;
          this.audio.playCountdownBeep(true);
        }
      },
      onResults: (results) => {
        if (this.mode === 'multiplayer' && results.length > 0) {
          this.ui.renderResults(results, true, this.network.lobbyState.isHost);
          this.setScreen('results');
        }
      },
      onPlayerHorn: ({ x, z, active }) => {
        if (!active || this.screen !== 'racing') return;
        this.playWorldSpatialHorn(x, z, 0.44, 0.96);
      },
    });

    // Place hero car on the main wet neon straight (with real planar mirror reflector!)
    const menuPose = this.track.getGridPose(0);
    this.heroShowcasePos.copy(menuPose.position);
    this.heroShowcaseYaw = menuPose.yaw;
    await this.rebuildHeroCar();
    this.renderer.updateNearbyStreetLights(this.heroShowcasePos, this.builtTrack.lampCoords);
    this.ui.setTouchControlsVisibility(this.settings.showTouchControls);

    window.addEventListener('resize', this.handleResize);

    // Show stylish first-run Name Entry screen before Main Menu if player hasn't confirmed a name
    if (!this.settings.playerNameConfirmed || !this.settings.playerName.trim()) {
      this.setScreen('name_entry');
    } else {
      this.setScreen('menu');
    }

    // Attempt fullscreen + landscape lock automatically on first user gesture (required by browsers!)
    const onFirstGesture = () => {
      if (!this.autoFullscreenAttempted) {
        this.autoFullscreenAttempted = true;
        this.requestFullscreenAndLandscape();
      }
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true });
    // Best-effort attempt immediately (succeeds when launched as installed fullscreen PWA)
    this.requestFullscreenAndLandscape();

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.cameraCtrl.resize(w, h);
    this.renderer.resize(w, h);
    this.ui.setTouchControlsVisibility(this.settings.showTouchControls);
  };

  private setScreen(screen: GameScreen): void {
    this.screen = screen;
    this.ui.showScreen(screen);
    this.input.setEnabled(screen === 'racing');
    this.audio.setRacingMode(screen === 'racing');
    if (screen !== 'racing') {
      this.audio.stopLocalHorn();
      this.hornActive = false;
    }
    this.garageShowroom?.setVisible(screen === 'garage');
    if (screen === 'garage' && this.heroRig) {
      this.heroRig.root.position.copy(this.garageShowroom.carOrigin);
      this.heroRig.root.rotation.y = 0.25;
    } else if (screen === 'menu' && this.heroRig) {
      this.heroRig.root.position.copy(this.heroShowcasePos);
      this.heroRig.root.rotation.y = this.heroShowcaseYaw;
    }
  }

  private async rebuildHeroCar(): Promise<void> {
    const gen = ++this.heroBuildGen;
    const cfg = CARS[this.selectedCarId];
    const custom = this.garageCustomizations[this.selectedCarId];
    const freshRig = await buildCarMesh(cfg, custom, { castShadows: true, isHero: true });
    if (gen !== this.heroBuildGen) {
      freshRig.dispose();
      return;
    }
    if (this.heroRig) {
      this.renderer.scene.remove(this.heroRig.root);
      this.heroRig.dispose();
    }
    this.heroRig = freshRig;
    if (this.screen === 'garage') {
      this.heroRig.root.position.copy(this.garageShowroom.carOrigin);
      this.heroRig.root.rotation.y = 0.25;
    } else {
      this.heroRig.root.position.copy(this.heroShowcasePos);
      this.heroRig.root.rotation.y = this.heroShowcaseYaw;
    }
    this.renderer.scene.add(this.heroRig.root);
  }

  private clearOpponents(): void {
    for (const opp of this.opponents.values()) {
      this.renderer.scene.remove(opp.rig.root);
      opp.nameLabel.dispose();
      opp.rig.dispose();
      if (!opp.isRemote) {
        this.physics.removeVehicle(opp.id);
      }
    }
    this.opponents.clear();
  }

  private async selectCar(id: CarId): Promise<void> {
    this.audio.unlock();
    this.audio.playCarSelect();
    this.selectedCarId = id;
    saveSelectedCarId(id);
    if (this.screen === 'garage') {
      this.ui.renderGarage(id, this.garageCustomizations[id]);
    }
    await this.rebuildHeroCar();
    if (this.network.lobbyState.connected) {
      this.network.sendCar(
        id,
        this.garageCustomizations[id].paintHex,
        this.garageCustomizations[id].paintFinish || 'metallic'
      );
    }
  }

  private updateCustomization(id: CarId, patch: Partial<CarCustomization>): void {
    this.garageCustomizations[id] = { ...this.garageCustomizations[id], ...patch };
    saveGarageCustomizations(this.garageCustomizations);
    if (id === this.selectedCarId && this.heroRig) {
      this.heroRig.setCustomization(this.garageCustomizations[id]);
    }
    if (this.screen === 'garage') {
      this.ui.renderGarage(id, this.garageCustomizations[id]);
    }
    if (this.screen === 'multiplayer') {
      this.ui.renderMultiplayer(
        this.network.lobbyState,
        this.settings,
        this.selectedCarId,
        this.garageCustomizations[this.selectedCarId]
      );
    }
    if (this.network.lobbyState.connected && (patch.paintHex || patch.paintFinish)) {
      const c = this.garageCustomizations[id];
      this.network.sendCar(id, c.paintHex, c.paintFinish || 'metallic');
    }
  }

  private buildAIDebugVisuals(): void {
    const group = new THREE.Group();
    const line = this.track.racingLine;
    const pts: number[] = [];
    const cols: number[] = [];

    for (let i = 0; i <= line.length; i++) {
      const wp = line[i % line.length];
      pts.push(wp.point.x, wp.point.y + 0.35, wp.point.z);
      if (wp.brakingZone) {
        cols.push(1.0, 0.25, 0.25); // Braking zone = red
      } else {
        cols.push(0.0, 0.9, 1.0);   // Racing line = cyan
      }
    }

    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    rGeo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const rMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 });
    group.add(new THREE.Line(rGeo, rMat));

    // Per-AI target vector lines (up to 4 AI cars)
    this.aiTargetPositions = new Float32Array(4 * 6);
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(this.aiTargetPositions, 3));
    const tMat = new THREE.LineBasicMaterial({ color: 0xffaa28 });
    this.aiTargetLines = new THREE.LineSegments(tGeo, tMat);
    this.aiTargetLines.frustumCulled = false;
    group.add(this.aiTargetLines);

    group.visible = this.settings.showAIDebug;
    this.aiDebugGroup = group;
    this.renderer.scene.add(group);
  }

  private updateSettings(patch: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    this.renderer.applySettings(this.settings);
    this.builtTrack.setQualityFlags({
      volumetrics: this.renderer.gfx.volumetricsEnabled,
      planarReflection: this.renderer.gfx.planarReflection,
    });
    this.traffic?.setDensityByQuality(this.settings.trafficDensity === 'off' ? 'low' : this.settings.trafficDensity || this.settings.graphicsQuality);
    this.traffic?.setEnabled(this.settings.ambientTrafficEnabled && this.settings.trafficDensity !== 'off');
    if (this.aiDebugGroup) this.aiDebugGroup.visible = this.settings.showAIDebug;
    this.audio.applySettings(this.settings);
    this.ui.setTouchControlsVisibility(this.settings.showTouchControls);
  }

  private playWorldSpatialHorn(wx: number, wz: number, durationSec: number, pitchScale: number): void {
    const hv = this.physics.getVehicle(this.heroId);
    if (!hv) return;
    const dx = wx - hv.position.x;
    const dz = wz - hv.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.5 || dist > 88) return;
    const rightX = Math.cos(hv.yaw);
    const rightZ = -Math.sin(hv.yaw);
    const pan = (dx * rightX + dz * rightZ) / dist;
    this.audio.playSpatialHorn(pan, dist, durationSec, pitchScale);
  }

  private triggerHeroBackfire(
    pos: THREE.Vector3,
    yaw: number,
    speedKmh: number,
    intensity: number,
    playSound = true
  ): void {
    if (!this.heroRig) return;
    this.backfireCooldown = 0.28;
    this.backfireFlash = Math.max(this.backfireFlash, 4.5 * intensity);
    if (playSound) {
      this.audio.playBackfirePop(intensity);
    }
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const carSpeedMs = speedKmh / 3.6;
    for (const localPipe of this.heroRig.exhaustLocals) {
      const px = pos.x + localPipe.x * cosY + localPipe.z * sinY;
      const pz = pos.z - localPipe.x * sinY + localPipe.z * cosY;
      this.scratchExhaustPos.set(px, pos.y + localPipe.y, pz);
      this.renderer.spawnBackfireBurst(this.scratchExhaustPos, sinY, cosY, carSpeedMs);
    }
  }

  private requestFullscreenAndLandscape(): void {
    const docEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const isFs = Boolean(
      document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
    );
    const lockLandscape = () => {
      try {
        const ori = screen.orientation as ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
        };
        if (ori?.lock) {
          ori.lock('landscape').catch(() => {
            // Gracefully ignored on desktop / iOS Safari where orientation lock is unsupported
          });
        }
      } catch {
        // ignore
      }
    };

    if (!isFs) {
      if (docEl.requestFullscreen) {
        docEl
          .requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)
          .then(lockLandscape)
          .catch(() => lockLandscape());
      } else if (docEl.webkitRequestFullscreen) {
        try {
          docEl.webkitRequestFullscreen();
        } catch {
          // ignore
        }
        lockLandscape();
      } else {
        lockLandscape();
      }
    } else {
      lockLandscape();
    }
  }

  private toggleFullscreen(): void {
    if (!document.fullscreenElement) {
      this.requestFullscreenAndLandscape();
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  private openGarage(): void {
    this.garageInteracting = false;
    this.clearOpponents();
    this.ui.renderGarage(this.selectedCarId, this.garageCustomizations[this.selectedCarId]);
    this.setScreen('garage');
  }

  private openMultiplayer(): void {
    this.clearOpponents();
    this.setScreen('multiplayer');
    this.ui.renderMultiplayer(
      this.network.lobbyState,
      this.settings,
      this.selectedCarId,
      this.garageCustomizations[this.selectedCarId]
    );
    this.network.checkServerHealth(this.settings.mpServerUrl).then((ok) => {
      this.ui.setMpHealthStatus(ok);
      if (this.screen === 'multiplayer') {
        this.ui.renderMultiplayer(
          this.network.lobbyState,
          this.settings,
          this.selectedCarId,
          this.garageCustomizations[this.selectedCarId]
        );
      }
    });
  }

  private openSettings(): void {
    this.settingsReturnScreen = this.screen === 'paused' ? 'paused' : 'menu';
    const label = this.settingsReturnScreen === 'paused' ? '← PAUSE' : '← MENU';
    this.ui.renderSettings(this.settings, label, () => {
      this.setScreen(this.settingsReturnScreen);
    });
    this.setScreen('settings');
  }

  private returnToMenu(): void {
    if (this.mode === 'multiplayer' && this.network.lobbyState.connected) {
      this.network.disconnect().catch(() => {});
    }
    this.clearOpponents();
    this.physics.removeVehicle(this.heroId);
    this.rebuildHeroCar().catch(() => {});
    this.raceMgr.phase = 'idle';
    this.setScreen('menu');
  }

  private togglePause(): void {
    if (this.screen === 'racing') {
      this.setScreen('paused');
    } else if (this.screen === 'paused') {
      this.resumeRace();
    }
  }

  private resumeRace(): void {
    this.lastFrameMs = performance.now();
    this.setScreen('racing');
  }

  private async startQuickRace(): Promise<void> {
    this.audio.unlock();
    this.requestFullscreenAndLandscape();
    this.mode = 'quick_race';
    this.weather.setMultiplayerControlled(false);
    this.weather.rollForNewRace();
    this.audio.rotateMusicTrack();
    this.clearOpponents();
    this.renderer.clearSkidMarks();
    this.overdrive.reset();

    const heroPose = this.track.getGridPose(0);
    await this.rebuildHeroCar();
    this.physics.addVehicle(this.heroId, CARS[this.selectedCarId], heroPose.position, heroPose.yaw);
    this.physics.resetVehiclePose(this.heroId, heroPose.position, heroPose.yaw);

    const aiDefs: Array<{
      id: string;
      name: string;
      carId: CarId;
      paint: string;
      glow: string;
      personality: AIPersonalityId;
    }> = [
      { id: 'ai_1', name: 'KENJI', carId: 'kaze', paint: '#d92638', glow: '#ff2f8b', personality: 'aggressive' },
      { id: 'ai_2', name: 'SORA', carId: 'kuro', paint: '#00c9e0', glow: '#00e5ff', personality: 'technical' },
      { id: 'ai_3', name: 'REN', carId: 'shinigami', paint: '#e59a1c', glow: '#ffaa28', personality: 'balanced' },
      { id: 'ai_4', name: 'KAI', carId: 'kaze', paint: '#b8c4d4', glow: '#7c4dff', personality: 'beginner' },
    ];

    const participants = [
      {
        id: this.heroId,
        name: this.settings.playerName,
        carId: this.selectedCarId,
        paintHex: this.garageCustomizations[this.selectedCarId].paintHex,
        isLocal: true,
        isAI: false,
      },
    ];

    for (let i = 0; i < aiDefs.length; i++) {
      const ai = aiDefs[i];
      const pose = this.track.getGridPose(i + 1);
      const custom: CarCustomization = {
        ...CARS[ai.carId].defaultCustomization,
        paintHex: ai.paint,
        underglowHex: ai.glow,
      };
      const rig = await buildCarMesh(CARS[ai.carId], custom, {
        castShadows: this.renderer.gfx.shadowsEnabled,
        isHero: false,
      });
      rig.root.position.copy(pose.position);
      rig.root.rotation.y = pose.yaw;
      const nameLabel = createNameLabel(ai.name, ai.paint);
      rig.root.add(nameLabel.sprite);
      this.renderer.scene.add(rig.root);

      this.physics.addVehicle(ai.id, CARS[ai.carId], pose.position, pose.yaw);
      this.physics.resetVehiclePose(ai.id, pose.position, pose.yaw);

      this.opponents.set(ai.id, {
        id: ai.id,
        name: ai.name,
        carId: ai.carId,
        paintHex: ai.paint,
        rig,
        nameLabel,
        ai: new AIDriver(this.track, ai.id, ai.name, ai.personality),
        lastAiInput: { throttle: 0, brake: 0, steer: 0, handbrake: false },
        lastAiDebug: null,
        overdriveMultiplier: 1.0,
        overdrivePerfect: false,
        isRemote: false,
        wheelSpin: 0,
        overdriveActive: false,
      });

      participants.push({
        id: ai.id,
        name: ai.name,
        carId: ai.carId,
        paintHex: ai.paint,
        isLocal: false,
        isAI: true,
      });
    }

    this.raceMgr.setupRace(participants);
    const hv = this.physics.getVehicle(this.heroId)!;
    this.cameraCtrl.snapToCar({
      position: hv.position,
      yaw: hv.yaw,
      speedKmh: 0,
      lateralSlip: 0,
      throttle: 0,
      braking: false,
      overdriveActive: false,
      overdrivePerfect: false,
      eyeOffset: this.heroRig?.cockpitEyeOffset,
    });

    this.setScreen('racing');
  }

  private async startMultiplayerRace(serverWeather?: string): Promise<void> {
    this.audio.unlock();
    this.requestFullscreenAndLandscape();
    this.mode = 'multiplayer';
    this.weather.setMultiplayerControlled(true);
    const wx = (serverWeather || this.network.lobbyState.weather || 'clear') as WeatherCondition;
    this.weather.setConditionImmediate(wx);
    this.audio.rotateMusicTrack();
    this.clearOpponents();
    this.renderer.clearSkidMarks();
    this.overdrive.reset();

    const players = this.network.lobbyState.players;
    const localSid = this.network.lobbyState.localSessionId;
    const localIdx = Math.max(
      0,
      players.findIndex((p) => p.sessionId === localSid)
    );

    const heroPose = this.track.getGridPose(localIdx);
    await this.rebuildHeroCar();
    this.physics.addVehicle(this.heroId, CARS[this.selectedCarId], heroPose.position, heroPose.yaw);
    this.physics.resetVehiclePose(this.heroId, heroPose.position, heroPose.yaw);

    const participants: Array<{
      id: string;
      name: string;
      carId: CarId;
      paintHex: string;
      isLocal: boolean;
      isAI: boolean;
    }> = [];

    for (let idx = 0; idx < players.length; idx++) {
      const p = players[idx];
      const isLocal = p.sessionId === localSid;
      participants.push({
        id: isLocal ? this.heroId : p.sessionId,
        name: p.name,
        carId: p.carId,
        paintHex: p.paintHex,
        isLocal,
        isAI: false,
      });

      if (!isLocal) {
        const pose = this.track.getGridPose(idx);
        const custom: CarCustomization = {
          ...CARS[p.carId].defaultCustomization,
          paintHex: p.paintHex,
          paintFinish: p.paintFinish || 'metallic',
        };
        const rig = await buildCarMesh(CARS[p.carId], custom, { castShadows: false, isHero: false });
        rig.root.position.copy(pose.position);
        rig.root.rotation.y = pose.yaw;
        const nameLabel = createNameLabel(p.name, p.paintHex);
        rig.root.add(nameLabel.sprite);
        this.renderer.scene.add(rig.root);

        this.opponents.set(p.sessionId, {
          id: p.sessionId,
          name: p.name,
          carId: p.carId,
          paintHex: p.paintHex,
          rig,
          nameLabel,
          lastAiInput: { throttle: 0, brake: 0, steer: 0, handbrake: false },
          lastAiDebug: null,
          overdriveMultiplier: 1.0,
          overdrivePerfect: false,
          isRemote: true,
          wheelSpin: 0,
          overdriveActive: false,
        });
      }
    }

    this.raceMgr.setupRace(participants);
    const hv = this.physics.getVehicle(this.heroId)!;
    this.cameraCtrl.snapToCar({
      position: hv.position,
      yaw: hv.yaw,
      speedKmh: 0,
      lateralSlip: 0,
      throttle: 0,
      braking: false,
      overdriveActive: false,
      overdrivePerfect: false,
      eyeOffset: this.heroRig?.cockpitEyeOffset,
    });

    this.setScreen('racing');
  }

  private onLocalFinish(results: RaceResultEntry[]): void {
    const local = results.find((r) => r.isLocal);
    if (this.mode === 'multiplayer' && local) {
      const hv = this.physics.getVehicle(this.heroId);
      if (hv) {
        this.network.sendLocalState(
          {
            x: hv.position.x,
            y: hv.position.y,
            z: hv.position.z,
            rotY: hv.yaw,
            speed: hv.speedKmh,
            steering: hv.steerAngle,
            overdriveActive: this.overdrive.isBoostActive(),
            braking: hv.isBraking,
            lap: this.raceMgr.totalLaps,
            checkpoint: 0,
            progress: this.raceMgr.totalLaps + 1,
            finished: true,
            finishTimeMs: local.finishTimeMs,
            bestLapMs: local.bestLapMs,
          },
          true
        );
      }
      this.ui.renderResults(results, true, this.network.lobbyState.isHost);
    } else {
      this.ui.renderResults(results, false, false);
    }
    this.setScreen('results');
  }

  private emitRearWheelEffects(
    rig: CarMeshRig,
    pos: THREE.Vector3,
    yaw: number,
    speedKmh: number,
    slipIntensity: number,
    inTunnel: boolean
  ): void {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    for (const localWheel of rig.rearWheelLocals) {
      const wx = pos.x + localWheel.x * cosY + localWheel.z * sinY;
      const wz = pos.z - localWheel.x * sinY + localWheel.z * cosY;
      this.scratchWheelPos.set(wx, pos.y, wz);

      // Stamp persistent dark tire skid marks when drifting/slipping hard
      if (slipIntensity > 0.28 && speedKmh > 32) {
        this.renderer.stampSkidMark(this.scratchWheelPos, yaw);
        if (Math.random() < 0.72) {
          this.renderer.spawnSmoke(this.scratchWheelPos, 1, 0xc8d2de, 1.8, 0.72);
        }
      }

      // Wet road spray mist billowing off rear tires when roads are actually wet/raining
      if (!inTunnel && this.weather.roadWetness > 0.45 && speedKmh > 85 && Math.random() < 0.35 * this.weather.roadWetness) {
        this.renderer.spawnSmoke(this.scratchWheelPos, 1, 0x8ba2bf, 1.9, 0.38);
      }
    }
  }

  private stepSimulation(dt: number, nowMs: number): void {
    const hv = this.physics.getVehicle(this.heroId);
    if (!hv || !this.heroRig) return;

    const t0 = performance.now();
    this.physicsStepCounter++;
    this.raceMgr.update(dt);
    const canDrive = this.raceMgr.canDrive();

    if (canDrive) {
      this.overdrive.update(dt, hv.speedKmh, hv.isDrifting, nowMs);
    }

    const input = this.input.getVehicleInput();
    this.physics.stepVehicle(
      this.heroId,
      input,
      dt,
      this.overdrive.getBoostMultiplier(),
      this.settings.steerSensitivity,
      canDrive
    );

    // Step AI decisions at ~20Hz (every 3rd fixed 60Hz tick) while running physics at full 60Hz!
    const refreshAi = this.physicsStepCounter % 3 === 0;
    const allVehicles = refreshAi ? this.physics.getAllVehicles() : [];
    const heroProg = this.raceMgr.getParticipant(this.heroId)?.progress ?? 0;
    for (const opp of this.opponents.values()) {
      if (opp.isRemote || !opp.ai) continue;
      const ov = this.physics.getVehicle(opp.id);
      if (!ov) continue;
      if (refreshAi) {
        const oppProg = this.raceMgr.getParticipant(opp.id)?.progress ?? 0;
        const aiOut = opp.ai.computeInput(
          dt * 3,
          ov,
          allVehicles,
          heroProg,
          oppProg,
          this.settings.aiDifficulty,
          nowMs
        );
        opp.lastAiInput = aiOut.input;
        opp.lastAiDebug = aiOut.debug;
        opp.overdriveActive = aiOut.overdriveActive;
        opp.overdrivePerfect = aiOut.overdrivePerfect;
        opp.overdriveMultiplier = aiOut.overdriveMultiplier;
      }
      this.physics.stepVehicle(
        opp.id,
        opp.lastAiInput,
        dt,
        opp.overdriveMultiplier,
        1.0,
        canDrive
      );
    }

    // Step Rapier 3D collision world
    this.physics.stepWorld(dt);

    // Step ambient civilian traffic on fixed 60Hz tick (visual interpolation runs per render frame!)
    this.traffic.step(
      dt,
      hv.position,
      hv.forwardSpeed,
      (impactPos, strength) => {
        this.audio.playCollision(strength);
        this.audio.playSuspensionThud(strength);
        this.cameraCtrl.addShake(strength * 0.36);
        this.renderer.spawnParticles(impactPos, 14, 0xffaa28, 7.5, 0.4, 1.2);
        const lv = hv.body.linvel();
        hv.body.setLinvel({ x: lv.x * 0.62, y: 0, z: lv.z * 0.62 }, true);
      },
      (hornPos, pitchScale) => {
        this.playWorldSpatialHorn(hornPos.x, hornPos.z, 0.34, pitchScale);
      }
    );

    // Hero progress & VFX
    const prog = this.raceMgr.updateRacerProgress(this.heroId, hv.nearestSampleIndex, hv.speedKmh);
    if (hv.lastImpactStrength > 0.14) {
      this.audio.playCollision(hv.lastImpactStrength);
      this.audio.playSuspensionThud(hv.lastImpactStrength * 0.9);
      this.cameraCtrl.addShake(hv.lastImpactStrength * 0.32);
      this.renderer.spawnParticles(hv.lastImpactPos, 14, 0xffb347, 8.2, 0.42, 1.3);
    }

    // Realistic exhaust backfire triggers (high-RPM upshift, sharp throttle lift-off, rare overrun)
    if (this.backfireCooldown > 0) this.backfireCooldown -= dt;
    if (canDrive && this.backfireCooldown <= 0) {
      const aggressiveUpshift = hv.gear > this.prevHeroGear && hv.rpmRatio > 0.6 && hv.speedKmh > 42;
      const throttleLiftOff = this.prevHeroThrottle > 0.68 && input.throttle < 0.14 && hv.speedKmh > 65;
      const rareOverrun = hv.rpmRatio > 0.89 && Math.random() < 0.015;
      if (aggressiveUpshift || throttleLiftOff || rareOverrun) {
        this.triggerHeroBackfire(
          hv.position,
          hv.yaw,
          hv.speedKmh,
          aggressiveUpshift ? 0.85 : throttleLiftOff ? 0.68 : 0.48
        );
      }
    }
    this.prevHeroGear = hv.gear;
    this.prevHeroThrottle = input.throttle;

    this.emitRearWheelEffects(
      this.heroRig,
      hv.position,
      hv.yaw,
      hv.speedKmh,
      hv.slipIntensity,
      hv.inTunnel
    );

    if (this.overdrive.isBoostActive()) {
      const cosY = Math.cos(hv.yaw);
      const sinY = Math.sin(hv.yaw);
      // Car local +Z is rear; rotated by yaw around Y: world rear = (sinY, 0, cosY)
      const backX = sinY;
      const backZ = cosY;
      const isPerf = this.overdrive.isPerfectActive();
      const colorHex = isPerf ? 0xff2f8b : 0x00e5ff;
      const intensity = isPerf ? 1.45 : 1.0;
      const carSpeedMs = hv.speedKmh / 3.6;
      for (const localPipe of this.heroRig.exhaustLocals) {
        const px = hv.position.x + localPipe.x * cosY + localPipe.z * sinY;
        const pz = hv.position.z - localPipe.x * sinY + localPipe.z * cosY;
        this.scratchExhaustPos.set(px, hv.position.y + localPipe.y + hv.heave, pz);
        this.renderer.spawnExhaustStream(this.scratchExhaustPos, backX, backZ, carSpeedMs, colorHex, intensity);
      }
    }

    // Update AI race progress & drift skid marks / exhaust streams (visual transforms applied via interpolation in loop!)
    for (const opp of this.opponents.values()) {
      if (opp.isRemote) continue;
      const ov = this.physics.getVehicle(opp.id);
      if (!ov) continue;
      this.raceMgr.updateRacerProgress(opp.id, ov.nearestSampleIndex, ov.speedKmh);
      if (ov.slipIntensity > 0.38 && ov.speedKmh > 42 && Math.random() < 0.4) {
        this.emitRearWheelEffects(opp.rig, ov.position, ov.yaw, ov.speedKmh, ov.slipIntensity, ov.inTunnel);
      }
      if (opp.overdriveActive && Math.random() < 0.65) {
        const cosY = Math.cos(ov.yaw);
        const sinY = Math.sin(ov.yaw);
        const colorHex = opp.overdrivePerfect ? 0xff2f8b : 0x00e5ff;
        const carSpeedMs = ov.speedKmh / 3.6;
        for (const localPipe of opp.rig.exhaustLocals) {
          const px = ov.position.x + localPipe.x * cosY + localPipe.z * sinY;
          const pz = ov.position.z - localPipe.x * sinY + localPipe.z * cosY;
          this.scratchExhaustPos.set(px, ov.position.y + localPipe.y + ov.heave, pz);
          this.renderer.spawnExhaustStream(this.scratchExhaustPos, sinY, cosY, carSpeedMs, colorHex, 0.85);
        }
      }
    }

    this.lastPhysicsTimeMs = performance.now() - t0;

    // Publish compact multiplayer snapshot (20Hz throttled)
    if (this.mode === 'multiplayer' && prog) {
      this.network.sendLocalState({
        x: hv.position.x,
        y: hv.position.y,
        z: hv.position.z,
        rotY: hv.yaw,
        speed: hv.speedKmh,
        steering: hv.steerAngle,
        overdriveActive: this.overdrive.isBoostActive(),
        braking: hv.isBraking,
        lap: prog.lap,
        checkpoint: prog.checkpointIndex,
        progress: this.raceMgr.getParticipant(this.heroId)?.progress ?? 0,
      });
    }

    // Dynamic engine / drift / wind / tunnel audio
    const isCountdownRev = this.raceMgr.phase === 'countdown';
    this.audio.updateVehicleAudio({
      active: this.screen === 'racing',
      rpmRatio: isCountdownRev ? 0.48 + Math.abs(Math.sin(this.elapsedSec * 7.5)) * 0.28 : hv.rpmRatio,
      throttle: isCountdownRev ? 0.75 : input.throttle,
      braking: hv.isBraking,
      speedKmh: hv.speedKmh,
      gear: hv.gear,
      isDrifting: hv.isDrifting,
      overdriveActive: this.overdrive.isBoostActive(),
      inTunnel: hv.inTunnel,
      dt,
    });

    // Overdrive ready cue
    const odState = this.overdrive.getState();
    const isOdReady = odState.phase === 'ready' && odState.energy >= 65;
    if (isOdReady && !this.lastOdReady && canDrive) {
      this.audio.playOverdriveReady();
    }
    this.lastOdReady = isOdReady;
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    this.elapsedSec += rawDt;

    // Animate streetlamp volumetric mist shaders & dynamic night sky shader
    for (const vm of this.builtTrack.volumetricMaterials) {
      vm.uniforms.uTime.value = this.elapsedSec;
    }

    // Update dynamic weather & sync sky clouds/moon, road wetness, and rain audio
    this.weather.update(this.screen === 'paused' ? 0 : rawDt);
    const skyU = this.builtTrack.skyMaterial.uniforms;
    skyU.uTime.value = this.elapsedSec;
    skyU.uCloudCover.value = this.weather.cloudCover;
    skyU.uMoonVis.value = this.weather.moonVisibility;
    skyU.uSkyDarken.value = this.weather.skyDarken;

    const rm = this.builtTrack.roadMaterial;
    rm.clearcoat = 0.14 + this.weather.roadWetness * 0.34;
    rm.clearcoatRoughness = 0.72 - this.weather.roadWetness * 0.28;

    this.audio.setRainWeatherLevel(this.weather.rainIntensity);

    if (this.screen === 'racing') {
      this.accumulator += rawDt;
      // Guard against spiral of death on slow mobile tabs
      if (this.accumulator > this.fixedDt * 5) {
        this.accumulator = this.fixedDt * 5;
      }
      while (this.accumulator >= this.fixedDt) {
        this.stepSimulation(this.fixedDt, nowMs);
        this.accumulator -= this.fixedDt;
      }

      // Compute smooth sub-tick interpolated transforms for player, AI & traffic!
      const alpha = this.accumulator / this.fixedDt;
      this.physics.computeInterpolatedTransforms(alpha);
      this.traffic.applyInterpolation(alpha);

      const hv = this.physics.getVehicle(this.heroId);
      if (hv && this.heroRig) {
        this.heroRig.root.position.copy(hv.renderPosition);
        this.heroRig.root.rotation.y = hv.renderYaw;
        this.heroRig.setVisualState({
          steerAngle: hv.steerAngle,
          wheelSpin: hv.wheelSpin,
          braking: hv.isBraking,
          brakeHeat: hv.brakeHeat,
          overdriveActive: this.overdrive.isBoostActive(),
          overdrivePerfect: this.overdrive.isPerfectActive(),
          pitch: hv.pitch,
          roll: hv.roll,
          heave: hv.heave,
          timeSec: this.elapsedSec,
          volumetricsEnabled: this.renderer.gfx.volumetricsEnabled,
          headlightsEnabled: this.renderer.gfx.headlightSpotLights,
        });
      }

      // Apply interpolated transforms for AI vehicles
      for (const opp of this.opponents.values()) {
        if (opp.isRemote) continue;
        const ov = this.physics.getVehicle(opp.id);
        if (!ov) continue;
        opp.rig.root.position.copy(ov.renderPosition);
        opp.rig.root.rotation.y = ov.renderYaw;
        opp.nameLabel.updateDistance(this.cameraCtrl.camera.position, ov.renderPosition);
        opp.rig.setVisualState({
          steerAngle: ov.steerAngle,
          wheelSpin: ov.wheelSpin,
          braking: ov.isBraking,
          brakeHeat: ov.brakeHeat,
          overdriveActive: opp.overdriveActive,
          overdrivePerfect: opp.overdrivePerfect,
          pitch: ov.pitch,
          roll: ov.roll,
          heave: ov.heave,
          timeSec: this.elapsedSec,
          volumetricsEnabled: this.renderer.gfx.volumetricsEnabled,
          headlightsEnabled: false,
        });
      }

      if (this.mode === 'multiplayer') {
        const remotes = this.network.getInterpolatedRemotes(rawDt);
        for (const [sid, r] of remotes.entries()) {
          const opp = this.opponents.get(sid);
          if (!opp) continue;
          opp.wheelSpin -= (r.speed / 3.6 / 0.35) * rawDt;
          opp.rig.root.position.set(r.currentX, r.currentY, r.currentZ);
          opp.rig.root.rotation.y = r.currentRotY;
          opp.nameLabel.updateDistance(this.cameraCtrl.camera.position, opp.rig.root.position);
          opp.rig.setVisualState({
            steerAngle: r.steering,
            wheelSpin: opp.wheelSpin,
            braking: r.braking,
            brakeHeat: r.braking ? 0.6 : 0,
            overdriveActive: r.overdriveActive,
            overdrivePerfect: false,
            pitch: 0,
            roll: -r.steering * 0.05,
            heave: 0,
            timeSec: this.elapsedSec,
            volumetricsEnabled: this.renderer.gfx.volumetricsEnabled,
            headlightsEnabled: false,
          });
        }
      }

      if (hv) {
        // Decay rear exhaust backfire light pulse smoothly
        this.backfireFlash = Math.max(0, this.backfireFlash - rawDt * 24);
        this.heroRig?.setBackfireFlash(this.backfireFlash);

        // Drive live in-cockpit digital instrument cluster (~20Hz internal throttle)
        const odState = this.overdrive.getState();
        this.heroRig?.updateCockpitDisplay({
          speedKmh: hv.speedKmh,
          gear: hv.gear,
          rpmRatio: hv.rpmRatio,
          overdriveReady: odState.phase === 'ready' && odState.energy >= 65,
          overdriveActive: this.overdrive.isBoostActive(),
          overdrivePerfect: this.overdrive.isPerfectActive(),
          braking: hv.isBraking,
          hornActive: this.hornActive,
        });

        // Overhead tunnel light sequence & passing streetlamp sweep across dashboard/windshield!
        if (this.heroRig) {
          const lamps = hv.inTunnel ? this.builtTrack.tunnelLampCoords : this.builtTrack.lampCoords;
          let bestDistSq = 99999;
          let bestWarm = false;
          for (let i = 0; i < lamps.length; i++) {
            const lp = lamps[i].pos;
            const dx = lp.x - hv.renderPosition.x;
            const dz = lp.z - hv.renderPosition.z;
            const dSq = dx * dx + dz * dz;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestWarm = lamps[i].warm;
            }
          }
          const radius = hv.inTunnel ? 14 : 24;
          const pulse = Math.max(0, 1 - Math.sqrt(bestDistSq) / radius);
          const sweepIntensity = hv.inTunnel ? 0.08 + pulse * pulse * 0.48 : 0.05 + pulse * pulse * 0.22;
          const sweepColor = bestWarm ? 0xffcb88 : hv.inTunnel ? 0xb4ecff : 0x7ea6d8;
          this.heroRig.setCockpitSweepLight(sweepColor, sweepIntensity);
        }

        const input = this.input.getVehicleInput();
        const longAccel = (hv.forwardSpeed - hv.prevForwardSpeed) / this.fixedDt;
        // First-person cockpit camera tracks INTERPOLATED hero transform!
        this.cameraCtrl.updateRace(rawDt, {
          position: hv.renderPosition,
          yaw: hv.renderYaw,
          speedKmh: hv.speedKmh,
          longAccel,
          lateralSlip: hv.lateralSpeed,
          pitch: hv.pitch,
          roll: hv.roll,
          heave: hv.heave,
          throttle: input.throttle,
          braking: hv.isBraking,
          overdriveActive: this.overdrive.isBoostActive(),
          overdrivePerfect: this.overdrive.isPerfectActive(),
          shakeEnabled: this.settings.cameraShakeEnabled,
          eyeOffset: this.heroRig?.cockpitEyeOffset,
        });
        const camVel = this.cameraCtrl.camera.position.distanceTo(this.prevCamPos) / Math.max(0.001, rawDt);
        this.prevCamPos.copy(this.cameraCtrl.camera.position);

        this.renderer.updateAtmosphere(
          rawDt,
          hv.renderPosition,
          hv.inTunnel,
          hv.speedKmh,
          this.overdrive.isBoostActive(),
          this.overdrive.isPerfectActive(),
          hv.renderYaw,
          hv.yawRate,
          this.weather.rainIntensity,
          this.weather.fogMultiplier
        );

        // Refresh nearby streetlamp PointLights at ~6Hz
        if (nowMs - this.lastStreetLightUpdateMs > 160) {
          this.lastStreetLightUpdateMs = nowMs;
          this.renderer.updateNearbyStreetLights(hv.position, this.builtTrack.lampCoords);
        }

        // Update HUD & live circuit minimap at ~24Hz
        if (nowMs - this.lastHudPushMs > 40) {
          this.lastHudPushMs = nowMs;
          const me = this.raceMgr.getParticipant(this.heroId);
          // Position change chime
          if (me && me.position !== this.lastKnownPosition && this.raceMgr.canDrive()) {
            this.audio.playPositionChange(me.position < this.lastKnownPosition);
            this.lastKnownPosition = me.position;
          }

          this.ui.updateHUD({
            speedKmh: hv.speedKmh,
            rpmRatio: hv.rpmRatio,
            gear: hv.gear,
            lap: me?.lap ?? 1,
            totalLaps: this.raceMgr.totalLaps,
            position: me?.position ?? 1,
            totalRacers: this.raceMgr.getTotalRacers(),
            raceTimeMs: this.raceMgr.raceTimeMs,
            checkpointIndex: me?.checkpointIndex ?? 0,
            checkpointCount: this.track.checkpoints.length,
            countdown: this.raceMgr.getCountdownDisplay(),
            wrongWay: hv.wrongWay,
            isDrifting: hv.isDrifting,
            driftScore: hv.driftScore,
            overdrive: this.overdrive.getState(),
            checkpointFlash: this.raceMgr.checkpointFlash,
            lapFlash: this.raceMgr.lapFlash,
            unit: this.settings.unit,
            cameraMode: this.settings.cameraMode,
            pingMs: this.network.lobbyState.pingMs,
            isMultiplayer: this.mode === 'multiplayer',
            raceFinished: me?.finished ?? false,
            upcomingTurn: null,
          });

          this.ui.updateMotionDebugOverlay(this.settings.showMotionDebug, {
            speedKmh: hv.speedKmh,
            blur: this.renderer.getMotionBlurValue(),
            fov: this.cameraCtrl.camera.fov,
            camVel,
            accel: longAccel,
            weather: this.weather.condition,
            postActive: this.renderer.isPostProcessingActive(),
          });

          const mmRacers: Array<{ x: number; z: number; color: string; isLocal: boolean }> = [
            { x: hv.position.x, z: hv.position.z, color: '#00e5ff', isLocal: true },
          ];
          for (const opp of this.opponents.values()) {
            const opPos = opp.rig.root.position;
            mmRacers.push({ x: opPos.x, z: opPos.z, color: opp.paintHex, isLocal: false });
          }
          this.ui.updateMinimap(this.minimapPoints, mmRacers);

          // AI Debug Overlay & 3D Pure Pursuit target vectors
          if (this.settings.showAIDebug) {
            const snaps: AIDebugSnapshot[] = [];
            let lineIdx = 0;
            for (const opp of this.opponents.values()) {
              if (!opp.lastAiDebug || opp.isRemote) continue;
              snaps.push(opp.lastAiDebug);
              if (this.aiTargetPositions && lineIdx < 4) {
                const base = lineIdx * 6;
                this.aiTargetPositions[base] = opp.rig.root.position.x;
                this.aiTargetPositions[base + 1] = opp.rig.root.position.y + 1.0;
                this.aiTargetPositions[base + 2] = opp.rig.root.position.z;
                this.aiTargetPositions[base + 3] = opp.lastAiDebug.targetX;
                this.aiTargetPositions[base + 4] = opp.lastAiDebug.targetY + 0.5;
                this.aiTargetPositions[base + 5] = opp.lastAiDebug.targetZ;
                lineIdx++;
              }
            }
            if (this.aiTargetLines) {
              this.aiTargetLines.geometry.attributes.position.needsUpdate = true;
            }
            this.ui.updateAIDebugOverlay(true, snaps);
          } else {
            this.ui.updateAIDebugOverlay(false, []);
          }
        }
      }
    } else if (this.screen === 'garage') {
      const origin = this.garageShowroom.carOrigin;
      if (this.heroRig) {
        this.heroRig.root.position.copy(origin);
        this.heroRig.root.rotation.y = 0.25;
      }
      this.cameraCtrl.updateGarage(rawDt, origin, 0.25, !this.garageInteracting);
      this.heroRig?.setCockpitSweepLight(0xffffff, 0.22);
      this.heroRig?.setBackfireFlash(0);
      this.heroRig?.setVisualState({
        steerAngle: 0.22, // Heroic slight front-wheel turn on showroom turntable!
        wheelSpin: 0,
        braking: false,
        brakeHeat: 0,
        overdriveActive: false,
        overdrivePerfect: false,
        pitch: 0,
        roll: 0,
        heave: 0,
        timeSec: this.elapsedSec,
        volumetricsEnabled: false,
        headlightsEnabled: true,
      });
      this.renderer.updateAtmosphere(
        rawDt,
        origin,
        false,
        0,
        false,
        false,
        0,
        0,
        0,
        0.5
      );
    } else {
      if (this.screen !== 'paused') {
        this.cameraCtrl.updateMenu(rawDt, this.heroShowcasePos, this.heroShowcaseYaw);
      }
      this.heroRig?.setVisualState({
        steerAngle: 0.14,
        wheelSpin: 0,
        braking: false,
        brakeHeat: 0,
        overdriveActive: false,
        overdrivePerfect: false,
        pitch: 0,
        roll: 0,
        heave: 0,
        timeSec: this.elapsedSec,
        volumetricsEnabled: this.renderer.gfx.volumetricsEnabled,
        headlightsEnabled: this.renderer.gfx.headlightSpotLights,
      });
      this.renderer.updateAtmosphere(
        this.screen === 'paused' ? 0 : rawDt,
        this.heroRig?.root.position ?? this.heroShowcasePos,
        false,
        0,
        false,
        false,
        0,
        0,
        this.weather.rainIntensity,
        this.weather.fogMultiplier
      );
    }

    this.renderer.recordFrameForAdaptiveScale(rawDt, this.settings.graphicsQuality);
    if (this.screen === 'racing' && (this.settings.graphicsQuality === 'auto' || this.settings.adaptiveResolution)) {
      this.traffic?.setAdaptiveScale(this.renderer.getAdaptiveScale());
    }
    this.renderer.render(this.cameraCtrl.camera);

    // Developer Performance Overlay update (~5Hz)
    if (nowMs - this.lastPerfPushMs > 180) {
      this.lastPerfPushMs = nowMs;
      const dbg = this.renderer.getDebugStats();
      this.ui.updatePerfOverlay(this.settings.showPerfOverlay, {
        fps: 1 / rawDt,
        frameTimeMs: rawDt * 1000,
        physicsTimeMs: this.lastPhysicsTimeMs,
        drawCalls: dbg.drawCalls,
        triangles: dbg.triangles,
        activeParticles: dbg.activeParticles,
        preset: this.settings.graphicsQuality,
        pixelRatio: dbg.pixelRatio,
        onePercentLowFps: dbg.onePercentLowFps,
        targetHz: dbg.targetHz,
      });
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input?.dispose();
    this.audio?.dispose();
    this.physics?.dispose();
    this.builtTrack?.dispose();
    this.garageShowroom?.dispose();
    this.traffic?.dispose();
    this.heroRig?.dispose();
    this.clearOpponents();
    this.renderer?.dispose();
  }
}
