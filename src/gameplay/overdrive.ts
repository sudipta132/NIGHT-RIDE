import type { OverdriveState } from '../types';

export interface OverdriveCallbacks {
  onTap?: (tapNumber: number, avgIntervalMs: number) => void;
  onActivate?: (strength: number, tier: OverdriveState['tierLabel'], isPerfect: boolean) => void;
  onExpire?: () => void;
  onEnd?: () => void;
}

/**
 * FOUR-TAP OVERDRIVE
 * Signature skill-based boost mechanic:
 * 1. Tap Overdrive (Space / Touch button) to begin charging (Tap 1/4).
 * 2. Tap 3 more times before the window expires.
 * 3. Average interval between taps 1->2->3->4 determines boost strength:
 *    - Slow (>340ms avg):      ~30% boost (LOW)
 *    - Moderate (220..340ms):  ~50% boost (MED)
 *    - Fast (145..220ms):      ~75% boost (FAST)
 *    - Extremely fast (<145ms): up to 100% boost (PERFECT)
 * 4. Frame-rate independent timing using performance.now().
 */
export class OverdriveSystem {
  private readonly requiredEnergy = 65;
  private readonly windowDurationMs = 2400;
  private readonly minTapDebounceMs = 45; // Prevents accidental double-fire bounce
  private readonly cooldownDurationSec = 4.2;
  private readonly lockoutAfterActivateMs = 450;

  private state: OverdriveState = this.createInitialState();
  private tapTimestamps: number[] = [];
  private lastActivateMs = -10000;
  private callbacks: OverdriveCallbacks = {};

  constructor(callbacks?: OverdriveCallbacks) {
    if (callbacks) this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: OverdriveCallbacks): void {
    this.callbacks = callbacks;
  }

  public reset(): void {
    this.state = this.createInitialState();
    this.tapTimestamps = [];
    this.lastActivateMs = -10000;
  }

  private createInitialState(): OverdriveState {
    return {
      phase: 'ready',
      energy: 100, // Start ready so player can immediately enjoy Four-Tap Overdrive
      taps: 0,
      windowRemaining: 0,
      windowTotal: this.windowDurationMs / 1000,
      activeRemaining: 0,
      activeTotal: 0,
      cooldownRemaining: 0,
      cooldownTotal: this.cooldownDurationSec,
      boostStrength: 0,
      tierLabel: '',
      isPerfect: false,
      lastTapIntervalMs: 0,
      expiredFlash: 0,
    };
  }

  public getState(): OverdriveState {
    return { ...this.state };
  }

  public getBoostMultiplier(): number {
    if (this.state.phase !== 'active') return 1.0;
    // Smooth ramp-out on final 0.5s so boost feels punchy and natural
    const tail = Math.min(1, this.state.activeRemaining / 0.5);
    return 1.0 + this.state.boostStrength * 0.58 * tail;
  }

  public isBoostActive(): boolean {
    return this.state.phase === 'active';
  }

  public isPerfectActive(): boolean {
    return this.state.phase === 'active' && this.state.isPerfect;
  }

  /**
   * Called strictly on a fresh press event (Space keydown without repeat, or button pointerdown).
   */
  public registerTap(nowMs: number = performance.now()): boolean {
    // Prevent accidental immediate re-trigger after activation
    if (nowMs - this.lastActivateMs < this.lockoutAfterActivateMs) {
      return false;
    }

    if (this.state.phase === 'active' || this.state.phase === 'cooldown') {
      return false;
    }

    if (this.state.energy < this.requiredEnergy && this.state.phase === 'ready') {
      return false;
    }

    if (this.state.phase === 'expired') {
      // Allow restarting once brief flash fades
      if (this.state.expiredFlash > 0.35) return false;
      this.state.phase = 'ready';
      this.state.expiredFlash = 0;
    }

    // Start new sequence
    if (this.state.phase === 'ready') {
      this.state.phase = 'charging';
      this.state.taps = 1;
      this.tapTimestamps = [nowMs];
      this.state.windowRemaining = this.windowDurationMs / 1000;
      this.state.lastTapIntervalMs = 0;
      this.state.tierLabel = '';
      this.state.isPerfect = false;
      this.callbacks.onTap?.(1, 0);
      return true;
    }

    // Continuing charging sequence
    if (this.state.phase === 'charging') {
      const lastTs = this.tapTimestamps[this.tapTimestamps.length - 1] ?? 0;
      const interval = nowMs - lastTs;
      if (interval < this.minTapDebounceMs) {
        return false; // Debounce accidental switch bounce
      }

      this.tapTimestamps.push(nowMs);
      this.state.taps = this.tapTimestamps.length;
      this.state.lastTapIntervalMs = interval;

      // Compute average interval so far
      const totalElapsed = nowMs - this.tapTimestamps[0];
      const avgInterval = totalElapsed / Math.max(1, this.tapTimestamps.length - 1);

      this.callbacks.onTap?.(this.state.taps, avgInterval);

      if (this.state.taps >= 4) {
        this.activateBoost(avgInterval, nowMs);
      }
      return true;
    }

    return false;
  }

  private activateBoost(avgIntervalMs: number, nowMs: number): void {
    // Score the 3 intervals between the 4 taps cleanly
    let strength: number;
    let tier: OverdriveState['tierLabel'];
    let isPerfect = false;

    if (avgIntervalMs <= 145) {
      // Map 145ms -> 0.88, 95ms -> 1.00
      const t = Math.max(0, Math.min(1, (145 - avgIntervalMs) / 50));
      strength = 0.88 + t * 0.12;
      tier = 'PERFECT';
      isPerfect = true;
    } else if (avgIntervalMs <= 220) {
      // Fast tapping: ~75% boost
      const t = Math.max(0, Math.min(1, (220 - avgIntervalMs) / 75));
      strength = 0.68 + t * 0.14;
      tier = 'FAST';
    } else if (avgIntervalMs <= 340) {
      // Moderate tapping: ~50% boost
      const t = Math.max(0, Math.min(1, (340 - avgIntervalMs) / 120));
      strength = 0.44 + t * 0.16;
      tier = 'MED';
    } else {
      // Slow tapping: ~30% boost
      const t = Math.max(0, Math.min(1, (580 - avgIntervalMs) / 240));
      strength = 0.28 + t * 0.1;
      tier = 'LOW';
    }

    const durationSec = 2.0 + strength * 1.85; // 2.5s (LOW) .. 3.85s (PERFECT)
    this.state.phase = 'active';
    this.state.boostStrength = strength;
    this.state.tierLabel = tier;
    this.state.isPerfect = isPerfect;
    this.state.activeTotal = durationSec;
    this.state.activeRemaining = durationSec;
    this.state.windowRemaining = 0;
    this.state.energy = Math.max(0, this.state.energy - (58 + strength * 22));
    this.lastActivateMs = nowMs;

    this.callbacks.onActivate?.(strength, tier, isPerfect);
  }

  public update(dt: number, speedKmh: number, isDrifting: boolean, nowMs: number = performance.now()): void {
    // Passive energy recharge (faster at high speed and while drifting)
    if (this.state.phase !== 'active') {
      const baseRate = 3.2;
      const speedBonus = Math.min(6.0, (speedKmh / 240) * 6.0);
      const driftBonus = isDrifting && speedKmh > 45 ? 11.5 : 0;
      this.state.energy = Math.min(100, this.state.energy + (baseRate + speedBonus + driftBonus) * dt);
    }

    if (this.state.expiredFlash > 0) {
      this.state.expiredFlash = Math.max(0, this.state.expiredFlash - dt);
      if (this.state.expiredFlash === 0 && this.state.phase === 'expired') {
        this.state.phase = 'ready';
        this.state.taps = 0;
      }
    }

    if (this.state.phase === 'charging') {
      const elapsedSec = (nowMs - (this.tapTimestamps[0] ?? nowMs)) / 1000;
      const remaining = this.windowDurationMs / 1000 - elapsedSec;
      this.state.windowRemaining = Math.max(0, remaining);

      if (remaining <= 0) {
        // Sequence expired
        this.state.phase = 'expired';
        this.state.taps = 0;
        this.tapTimestamps = [];
        this.state.expiredFlash = 1.15;
        this.state.windowRemaining = 0;
        this.state.energy = Math.max(0, this.state.energy - 8); // Small penalty
        this.callbacks.onExpire?.();
      }
      return;
    }

    if (this.state.phase === 'active') {
      this.state.activeRemaining -= dt;
      if (this.state.activeRemaining <= 0) {
        this.state.activeRemaining = 0;
        this.state.phase = 'cooldown';
        this.state.cooldownRemaining = this.cooldownDurationSec;
        this.state.taps = 0;
        this.tapTimestamps = [];
        this.callbacks.onEnd?.();
      }
      return;
    }

    if (this.state.phase === 'cooldown') {
      this.state.cooldownRemaining -= dt;
      if (this.state.cooldownRemaining <= 0) {
        this.state.cooldownRemaining = 0;
        this.state.phase = 'ready';
        this.state.boostStrength = 0;
        this.state.tierLabel = '';
        this.state.isPerfect = false;
      }
    }
  }
}
