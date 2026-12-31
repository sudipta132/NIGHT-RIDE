import type { GameSettings } from '../types';

/**
 * Complete Procedural Web Audio Sound Engine for NIGHT RIDE.
 * - Zero broken external files; unlocks cleanly on first user gesture.
 * - Separate 6-channel mixer: Master, Engine, SFX, Ambient, Music, Mute.
 * - Includes: idle/accel/rev/decel engine + gear shift pops, tire rolling hiss,
 *   brake pad hiss, handbrake drift squeal, high-speed wind rush, rain ambience,
 *   tunnel acoustic depth boost, collision crunch, rising 4-tap overdrive pings,
 *   overdrive ready chime, position-change chime, countdown/race-start/finish cues,
 *   UI click/car-select/lobby-join cues, and a smooth darkwave/synthwave loop with ducking.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineBusGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private hornBusGain: GainNode | null = null;
  private tunnelWetGain: GainNode | null = null;
  private tunnelConvolver: ConvolverNode | null = null;

  // Sustained local horn voice (never restarts while held)
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornVoiceGain: GainNode | null = null;
  private hornPlaying = false;
  private lastHornStartMs = 0;

  // Engine voice
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Tire squeal / brake / wind / rolling road hiss
  private tireFilter: BiquadFilterNode | null = null;
  private tireGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;

  private musicTimer: number | null = null;
  private musicStep = 0;
  private trackIdx = Math.floor(Math.random() * 3);
  private isRacingMusic = false;
  private duckLevel = 1.0;
  private duckTimer = 0;
  private weatherRainTarget = 0;

  private masterVol = 0.8;
  private engineVol = 0.85;
  private musicVol = 0.42;
  private sfxVol = 0.85;
  private ambientVol = 0.65;
  private hornVol = 0.78;
  private muted = false;

  private unlocked = false;
  private lastGear = 1;
  private noiseBuffer: AudioBuffer | null = null;

  public applySettings(s: GameSettings): void {
    this.masterVol = s.masterVolume;
    this.engineVol = s.engineVolume ?? 0.85;
    this.musicVol = s.musicVolume;
    this.sfxVol = s.sfxVolume;
    this.ambientVol = s.ambientVolume ?? 0.65;
    this.hornVol = s.hornVolume ?? 0.78;
    this.muted = Boolean(s.muted);
    this.syncVolumes();
  }

  private syncVolumes(): void {
    if (
      !this.ctx ||
      !this.masterGain ||
      !this.engineBusGain ||
      !this.musicGain ||
      !this.sfxGain ||
      !this.ambientGain ||
      !this.hornBusGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVol, now, 0.04);
    this.engineBusGain.gain.setTargetAtTime(this.engineVol, now, 0.04);
    this.musicGain.gain.setTargetAtTime(this.musicVol * 0.36 * this.duckLevel, now, 0.06);
    this.sfxGain.gain.setTargetAtTime(this.sfxVol, now, 0.04);
    this.ambientGain.gain.setTargetAtTime(this.ambientVol, now, 0.06);
    this.hornBusGain.gain.setTargetAtTime(this.hornVol, now, 0.04);
  }

  public duckMusic(seconds = 0.9, level = 0.38): void {
    this.duckLevel = level;
    this.duckTimer = seconds;
    this.syncVolumes();
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.engineBusGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.hornBusGain = this.ctx.createGain();

      // Procedural concrete tunnel reverb bus (smoothly crossfaded inside tunnels!)
      this.tunnelConvolver = this.ctx.createConvolver();
      this.tunnelConvolver.buffer = this.createTunnelImpulseResponse(1.05);
      this.tunnelWetGain = this.ctx.createGain();
      this.tunnelWetGain.gain.value = 0;

      this.engineBusGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.sfxGain.connect(this.masterGain);
      this.ambientGain.connect(this.masterGain);
      this.hornBusGain.connect(this.masterGain);

      // Send engine, sfx & horn into tunnel reverb
      this.engineBusGain.connect(this.tunnelConvolver);
      this.sfxGain.connect(this.tunnelConvolver);
      this.hornBusGain.connect(this.tunnelConvolver);
      this.tunnelConvolver.connect(this.tunnelWetGain);
      this.tunnelWetGain.connect(this.masterGain);

      this.masterGain.connect(this.ctx.destination);

      this.syncVolumes();
      this.noiseBuffer = this.createNoiseBuffer(2.0);
      this.setupEngine();
      this.setupTireWindAmbience();
      this.startMusicLoop();

      this.unlocked = true;
    } catch {
      // Gracefully disable audio if blocked
    }
  }

  private createNoiseBuffer(seconds: number): AudioBuffer {
    const sampleRate = this.ctx!.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx!.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private createTunnelImpulseResponse(seconds: number): AudioBuffer {
    const rate = this.ctx!.sampleRate;
    const length = Math.floor(rate * seconds);
    const ir = this.ctx!.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.4);
        // Slight early reflection comb for enclosed concrete highway tunnel character
        const slap = i % Math.floor(rate * 0.042) < 60 ? 1.25 : 1.0;
        data[i] = (Math.random() * 2 - 1) * decay * slap * 0.55;
      }
    }
    return ir;
  }

  private setupEngine(): void {
    if (!this.ctx || !this.engineBusGain) return;
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc2.type = 'triangle';

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;
    this.engineFilter.Q.value = 4.6;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.engineBusGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
  }

  private setupTireWindAmbience(): void {
    if (!this.ctx || !this.sfxGain || !this.ambientGain || !this.noiseBuffer) return;

    // Tire squeal / braking hiss
    const tSrc = this.ctx.createBufferSource();
    tSrc.buffer = this.noiseBuffer;
    tSrc.loop = true;
    this.tireFilter = this.ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1420;
    this.tireFilter.Q.value = 6.2;
    this.tireGain = this.ctx.createGain();
    this.tireGain.gain.value = 0;
    tSrc.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.sfxGain);
    tSrc.start();

    // High-speed wind rush + tire rolling road noise
    const wSrc = this.ctx.createBufferSource();
    wSrc.buffer = this.noiseBuffer;
    wSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 380;
    this.windFilter.Q.value = 1.2;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    wSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ambientGain);
    wSrc.start();

    // Rain / distant city night ambience
    const rSrc = this.ctx.createBufferSource();
    rSrc.buffer = this.noiseBuffer;
    rSrc.loop = true;
    this.rainFilter = this.ctx.createBiquadFilter();
    this.rainFilter.type = 'lowpass';
    this.rainFilter.frequency.value = 740;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0; // Dynamically modulated by WeatherSystem!
    rSrc.connect(this.rainFilter);
    this.rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.ambientGain);
    rSrc.start();
  }

  public setRainWeatherLevel(rainIntensity: number): void {
    this.weatherRainTarget = Math.max(0, Math.min(1, rainIntensity));
    if (!this.ctx || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const targetGain = this.weatherRainTarget <= 0.03 ? 0 : this.weatherRainTarget * 0.055;
    this.rainGain.gain.setTargetAtTime(targetGain, now, 0.35);
  }

  public rotateMusicTrack(): void {
    this.trackIdx = (this.trackIdx + 1) % 3;
    this.musicStep = 0;
    if (this.ctx && this.musicGain && !this.muted) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setValueAtTime(Math.max(0.01, this.musicVol * 0.08), now);
      this.musicGain.gain.linearRampToValueAtTime(this.musicVol * 0.36 * this.duckLevel, now + 0.9);
    }
  }

  public setRacingMode(racing: boolean): void {
    this.isRacingMusic = racing;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!racing) {
      this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
      this.tireGain?.gain.setTargetAtTime(0, now, 0.06);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
    }
  }

  public updateVehicleAudio(opts: {
    active: boolean;
    rpmRatio: number;
    throttle: number;
    braking?: boolean;
    speedKmh: number;
    gear: number;
    isDrifting: boolean;
    overdriveActive: boolean;
    inTunnel?: boolean;
    dt?: number;
  }): void {
    if (
      !this.ctx ||
      !this.engineOsc1 ||
      !this.engineOsc2 ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.tireGain ||
      !this.tireFilter ||
      !this.windGain ||
      !this.windFilter ||
      !this.rainFilter
    ) {
      return;
    }

    if (this.duckTimer > 0) {
      this.duckTimer -= opts.dt ?? 0.016;
      if (this.duckTimer <= 0) {
        this.duckLevel = 1.0;
        this.syncVolumes();
      }
    }

    const now = this.ctx.currentTime;
    if (!opts.active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.1);
      this.tireGain.gain.setTargetAtTime(0, now, 0.08);
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const tunnelBoost = opts.inTunnel ? 1.24 : 1.0;
    const baseFreq = 48 + opts.rpmRatio * 156 + (opts.overdriveActive ? 32 : 0);
    this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.035);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.498, now, 0.035);

    // Slightly warmer, muffled cockpit cabin EQ (realistic interior acoustics!)
    const cutoff =
      (195 + opts.rpmRatio * 920 + opts.throttle * 380 + (opts.overdriveActive ? 620 : 0)) *
      (opts.inTunnel ? 1.22 : 1.0);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.045);

    const engVol = (0.046 + opts.throttle * 0.068 + (opts.overdriveActive ? 0.04 : 0)) * tunnelBoost;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.045);

    // Smooth concrete tunnel reverb crossfade (zero abrupt jumps!)
    if (this.tunnelWetGain) {
      this.tunnelWetGain.gain.setTargetAtTime(opts.inTunnel ? 0.32 : 0.0, now, 0.24);
    }

    // Exhaust shift / deceleration pop
    if (opts.gear !== this.lastGear && opts.speedKmh > 30) {
      this.playShiftPop(opts.gear > this.lastGear);
    }
    this.lastGear = opts.gear;

    // Tire squeal (drifting OR hard braking)
    const brakeHiss = opts.braking && opts.speedKmh > 55 ? 0.032 : 0;
    const driftVol = opts.isDrifting
      ? Math.min(0.115, 0.035 + (opts.speedKmh / 220) * 0.08)
      : brakeHiss;
    this.tireGain.gain.setTargetAtTime(driftVol, now, 0.055);
    this.tireFilter.frequency.setTargetAtTime(1180 + (opts.speedKmh / 260) * 620, now, 0.055);

    // High-speed wind rush + road roll hiss
    const windLevel = Math.min(0.085, (opts.speedKmh / 280) * 0.085);
    this.windGain.gain.setTargetAtTime(windLevel * tunnelBoost, now, 0.08);
    this.windFilter.frequency.setTargetAtTime(280 + (opts.speedKmh / 260) * 950, now, 0.08);

    // Muffle outdoor rain inside tunnel
    this.rainFilter.frequency.setTargetAtTime(opts.inTunnel ? 240 : 760, now, 0.12);
  }

  private playShiftPop(upshift: boolean): void {
    if (!this.ctx || !this.engineBusGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = upshift ? 960 : 540;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(upshift ? 0.095 : 0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (upshift ? 0.09 : 0.14));
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.engineBusGain);
    src.start(now);
    src.stop(now + 0.15);
  }

  /**
   * Brief sharp exhaust backfire pop (gunshot-style crack on upshift / lift-off / OD ignition).
   */
  public playBackfirePop(intensity = 0.8): void {
    if (!this.ctx || !this.engineBusGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.25, Math.min(1, intensity));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 460 + Math.random() * 260;
    filter.Q.value = 1.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18 * clamped, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.engineBusGain);
    src.start(now);
    src.stop(now + 0.085);

    const sub = this.ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(52, now + 0.065);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.14 * clamped, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    sub.connect(sg);
    sg.connect(this.engineBusGain);
    sub.start(now);
    sub.stop(now + 0.075);
  }

  /**
   * Subtle suspension thump over curb strikes or hard bumps.
   */
  public playSuspensionThud(intensity = 0.5): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(86, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.22, intensity * 0.16), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /**
   * Dual-tone authentic local car horn (415Hz + 510Hz filtered chord).
   * Sustained cleanly while held; never restarts continuously.
   */
  public startLocalHorn(): void {
    if (!this.ctx || !this.hornBusGain || this.hornPlaying) return;
    const nowMs = performance.now();
    if (nowMs - this.lastHornStartMs < 240) return;
    this.lastHornStartMs = nowMs;
    this.hornPlaying = true;

    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1650;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.025);

    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o1.frequency.value = 415;
    o2.frequency.value = 510;
    o1.connect(filter);
    o2.connect(filter);
    filter.connect(gain);
    gain.connect(this.hornBusGain);
    o1.start(now);
    o2.start(now);

    this.hornOsc1 = o1;
    this.hornOsc2 = o2;
    this.hornVoiceGain = gain;
  }

  public stopLocalHorn(): void {
    if (!this.hornPlaying || !this.ctx) return;
    this.hornPlaying = false;
    const now = this.ctx.currentTime;
    const o1 = this.hornOsc1;
    const o2 = this.hornOsc2;
    const g = this.hornVoiceGain;
    this.hornOsc1 = null;
    this.hornOsc2 = null;
    this.hornVoiceGain = null;
    if (g) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(Math.max(0.001, g.gain.value), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    }
    try {
      o1?.stop(now + 0.07);
      o2?.stop(now + 0.07);
    } catch {
      // ignore
    }
  }

  /**
   * Spatially panned & distance-attenuated horn for nearby multiplayer cars & traffic.
   */
  public playSpatialHorn(pan: number, distanceMeters: number, durationSec = 0.42, pitchScale = 1.0): void {
    if (!this.ctx || !this.hornBusGain || distanceMeters > 88) return;
    const atten = Math.pow(Math.max(0, 1 - distanceMeters / 88), 1.6);
    if (atten < 0.02) return;

    const now = this.ctx.currentTime;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 950 + atten * 900;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.2 * atten, now + 0.02);
    g.gain.setValueAtTime(0.18 * atten, now + Math.max(0.05, durationSec - 0.06));
    g.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

    const o1 = this.ctx.createOscillator();
    const o2 = this.ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'sawtooth';
    o1.frequency.value = 415 * pitchScale;
    o2.frequency.value = 510 * pitchScale;
    o1.connect(filter);
    o2.connect(filter);
    filter.connect(g);
    g.connect(panner);
    panner.connect(this.hornBusGain);
    o1.start(now);
    o2.start(now);
    o1.stop(now + durationSec + 0.03);
    o2.stop(now + durationSec + 0.03);
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const clamped = Math.max(0.15, Math.min(1, intensity));

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.19);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(clamped * 0.28, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(oGain);
    oGain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 640;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(clamped * 0.22, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.17);
  }

  public playOverdriveTap(tapNumber: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = [420, 540, 680, 940];
    const freq = freqs[Math.min(3, Math.max(0, tapNumber - 1))];
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.24, now + 0.08);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playOverdriveActivate(strength: number, isPerfect: boolean): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    this.duckMusic(1.8, 0.34);
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + 0.25);
    filter.frequency.exponentialRampToValueAtTime(720, now + 1.1);
    filter.Q.value = 1.6;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.01, now);
    nGain.gain.linearRampToValueAtTime(0.26 + strength * 0.14, now + 0.1);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 1.2);

    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(isPerfect ? 190 : 145, now);
    sub.frequency.exponentialRampToValueAtTime(40, now + 0.44);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(isPerfect ? 0.36 : 0.24, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    sub.connect(sGain);
    sGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.5);

    if (isPerfect) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        const osc = this.ctx!.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.02);
        const g = this.ctx!.createGain();
        g.gain.setValueAtTime(0.08, now + idx * 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.connect(g);
        g.connect(this.sfxGain!);
        osc.start(now + idx * 0.02);
        osc.stop(now + 0.58);
      });
    }
  }

  public playOverdriveExpire(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(110, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playOverdriveReady(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [587.33, 880].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.07);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.07, now + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.16);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.18);
    });
  }

  public playPositionChange(gained: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const freqs = gained ? [523.25, 698.46] : [392.0, 311.13];
    freqs.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.055);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.085, now + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.055 + 0.18);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now + i * 0.055);
      osc.stop(now + i * 0.055 + 0.2);
    });
  }

  public playRaceFinish(): void {
    if (!this.ctx || !this.sfxGain) return;
    this.duckMusic(2.6, 0.25);
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.09);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.14, now + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.09 + 0.55);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.58);
    });
  }

  public playCountdownBeep(isGo: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    if (isGo) this.duckMusic(0.7, 0.45);
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isGo ? 0.24 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.36 : 0.16));
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.38 : 0.18));
  }

  public playCheckpoint(isLap: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const notes = isLap ? [587.33, 880, 1174.66] : [660, 880];
    notes.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.06);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(isLap ? 0.13 : 0.075, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.24);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.26);
    });
  }

  public playUIClick(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playCarSelect(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playLobbyJoin(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    [440, 659.25].forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + i * 0.06);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.09, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.18);
      osc.connect(g);
      g.connect(this.sfxGain!);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.2);
    });
  }

  private startMusicLoop(): void {
    if (this.musicTimer !== null) return;
    // 3 original instrumental underground rock / synth-rock tracks (rotates each race!)
    // Uses overdriven guitar waveshaping, punchy rock kick/snare/hi-hat, and driving bass.
    const distCurve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      distCurve[i] = ((3 + 18) * x * 20 * (Math.PI / 180)) / (Math.PI + 18 * Math.abs(x));
    }

    const tracks = [
      // Track 0: Hard Driving E-Minor Rock Riff
      { bass: [82.41, 82.41, 98.0, 110.0, 82.41, 82.41, 130.81, 123.47], lead: [329.63, 392, 440, 392, 329.63, 493.88, 440, 392], bpmMs: 205 },
      // Track 1: Atmospheric A-Minor Synth-Rock
      { bass: [55.0, 55.0, 65.41, 73.42, 55.0, 55.0, 87.31, 82.41], lead: [220, 261.63, 329.63, 293.66, 220, 329.63, 392, 329.63], bpmMs: 225 },
      // Track 2: High-Energy D-Minor Electronic Rock
      { bass: [73.42, 73.42, 87.31, 98.0, 73.42, 110.0, 98.0, 87.31], lead: [293.66, 349.23, 440, 523.25, 440, 349.23, 392, 329.63], bpmMs: 195 },
    ];
    const playStep = () => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running' || this.muted || this.musicVol <= 0.01) {
        this.musicTimer = window.setTimeout(playStep, 220);
        return;
      }
      const trk = tracks[this.trackIdx % tracks.length];
      const now = this.ctx.currentTime;
      const step = this.musicStep++;
      const barStep = step % 8;
      if (step > 0 && step % 128 === 0) this.trackIdx = (this.trackIdx + 1) % tracks.length;

      // Overdriven power-chord electric guitar (root + fifth + waveshaper!)
      const root = trk.bass[Math.floor(step / 2) % trk.bass.length];
      if (this.isRacingMusic || barStep % 2 === 0) {
        const shaper = this.ctx.createWaveShaper();
        shaper.curve = distCurve;
        const gFilter = this.ctx.createBiquadFilter();
        gFilter.type = 'lowpass';
        gFilter.frequency.value = this.isRacingMusic ? 1950 : 720;
        const gGain = this.ctx.createGain();
        const vol = this.isRacingMusic ? (barStep % 2 === 0 ? 0.14 : 0.085) : 0.055;
        gGain.gain.setValueAtTime(vol, now);
        gGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);

        const g1 = this.ctx.createOscillator();
        const g2 = this.ctx.createOscillator();
        g1.type = 'sawtooth';
        g2.type = 'sawtooth';
        g1.frequency.value = root * 2;
        g2.frequency.value = root * 3; // power-chord fifth!
        g1.connect(shaper);
        g2.connect(shaper);
        shaper.connect(gFilter);
        gFilter.connect(gGain);
        gGain.connect(this.musicGain);
        g1.start(now); g2.start(now);
        g1.stop(now + 0.2); g2.stop(now + 0.2);
      }

      // Driving rock bass guitar
      const bOsc = this.ctx.createOscillator();
      bOsc.type = 'triangle';
      bOsc.frequency.value = root;
      const bGain = this.ctx.createGain();
      bGain.gain.setValueAtTime(this.isRacingMusic ? 0.26 : 0.14, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      bOsc.connect(bGain);
      bGain.connect(this.musicGain);
      bOsc.start(now);
      bOsc.stop(now + 0.21);

      // Lead synth-guitar line on racing
      if (this.isRacingMusic && step % 2 === 0) {
        const lOsc = this.ctx.createOscillator();
        lOsc.type = 'square';
        lOsc.frequency.value = trk.lead[barStep];
        const lFilter = this.ctx.createBiquadFilter();
        lFilter.type = 'lowpass';
        lFilter.frequency.value = 1400;
        const lGain = this.ctx.createGain();
        lGain.gain.setValueAtTime(0.045, now);
        lGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        lOsc.connect(lFilter);
        lFilter.connect(lGain);
        lGain.connect(this.musicGain);
        lOsc.start(now);
        lOsc.stop(now + 0.25);
      }

      // Punchy rock drums (kick on 0,3,4; snare on 2,6; hi-hat on every 8th)
      if (this.isRacingMusic) {
        if (barStep === 0 || barStep === 3 || barStep === 4) {
          const kick = this.ctx.createOscillator();
          kick.type = 'sine';
          kick.frequency.setValueAtTime(135, now);
          kick.frequency.exponentialRampToValueAtTime(38, now + 0.11);
          const kGain = this.ctx.createGain();
          kGain.gain.setValueAtTime(0.32, now);
          kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
          kick.connect(kGain);
          kGain.connect(this.musicGain);
          kick.start(now);
          kick.stop(now + 0.14);
        }
        if ((barStep === 2 || barStep === 6) && this.noiseBuffer) {
          const sn = this.ctx.createBufferSource();
          sn.buffer = this.noiseBuffer;
          const sf = this.ctx.createBiquadFilter();
          sf.type = 'highpass';
          sf.frequency.value = 1200;
          const sg = this.ctx.createGain();
          sg.gain.setValueAtTime(0.18, now);
          sg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
          sn.connect(sf); sf.connect(sg); sg.connect(this.musicGain);
          sn.start(now); sn.stop(now + 0.13);
        }
        if (this.noiseBuffer) {
          const hh = this.ctx.createBufferSource();
          hh.buffer = this.noiseBuffer;
          const hf = this.ctx.createBiquadFilter();
          hf.type = 'highpass';
          hf.frequency.value = 6500;
          const hg = this.ctx.createGain();
          hg.gain.setValueAtTime(barStep % 2 === 0 ? 0.045 : 0.025, now);
          hg.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
          hh.connect(hf); hf.connect(hg); hg.connect(this.musicGain);
          hh.start(now); hh.stop(now + 0.05);
        }
      }
      this.musicTimer = window.setTimeout(playStep, trk.bpmMs);
    };

    this.musicTimer = window.setTimeout(playStep, 205);
  }

  public dispose(): void {
    if (this.musicTimer !== null) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    this.ctx?.close().catch(() => {});
  }
}
