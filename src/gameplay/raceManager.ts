import type { CarId, RaceParticipantState, RaceResultEntry } from '../types';
import type { TrackData } from '../tracks/trackData';

export interface RaceManagerCallbacks {
  onCountdownTick?: (value: number) => void;
  onRaceStart?: () => void;
  onCheckpoint?: (index: number, isFinishLine: boolean) => void;
  onLapComplete?: (newLap: number, lapTimeMs: number) => void;
  onFinish?: (results: RaceResultEntry[]) => void;
}

interface InternalRacer {
  state: RaceParticipantState;
  nextCheckpoint: number;
  lastSampleIdx: number;
  lapStartMs: number;
  lastRawT: number;
  accumulatedT: number;
}

export class RaceManager {
  private readonly track: TrackData;
  private racers: Map<string, InternalRacer> = new Map();
  private callbacks: RaceManagerCallbacks = {};

  public phase: 'idle' | 'countdown' | 'racing' | 'finished' = 'idle';
  public countdownTimer = 3.6;
  public lastCountdownInt = 4;
  public raceTimeMs = 0;
  public checkpointFlash = 0;
  public lapFlash = 0;
  public totalLaps: number;

  constructor(track: TrackData, callbacks?: RaceManagerCallbacks) {
    this.track = track;
    this.totalLaps = track.totalLaps;
    if (callbacks) this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: RaceManagerCallbacks): void {
    this.callbacks = callbacks;
  }

  public setupRace(
    entries: Array<{
      id: string;
      name: string;
      carId: CarId;
      paintHex: string;
      isLocal: boolean;
      isAI: boolean;
    }>,
    skipCountdown = false
  ): void {
    this.racers.clear();
    this.raceTimeMs = 0;
    this.checkpointFlash = 0;
    this.lapFlash = 0;

    entries.forEach((entry, idx) => {
      this.racers.set(entry.id, {
        state: {
          id: entry.id,
          name: entry.name,
          carId: entry.carId,
          paintHex: entry.paintHex,
          isLocal: entry.isLocal,
          isAI: entry.isAI,
          lap: 1,
          totalLaps: this.totalLaps,
          checkpointIndex: 0,
          progress: 0,
          position: idx + 1,
          finished: false,
          finishTimeMs: 0,
          bestLapMs: 0,
          speedKmh: 0,
        },
        nextCheckpoint: 1,
        lastSampleIdx: this.track.sampleCount - 4,
        lapStartMs: 0,
        lastRawT: 0.99,
        accumulatedT: -0.01,
      });
    });

    if (skipCountdown) {
      this.phase = 'racing';
      this.countdownTimer = -1;
      this.lastCountdownInt = -1;
      this.callbacks.onRaceStart?.();
    } else {
      this.phase = 'countdown';
      this.countdownTimer = 3.2;
      this.lastCountdownInt = 4;
    }
  }

  public getCountdownDisplay(): number {
    if (this.phase === 'countdown') {
      return Math.max(1, Math.ceil(this.countdownTimer));
    }
    if (this.phase === 'racing' && this.raceTimeMs < 750) {
      return 0; // GO!
    }
    return -1;
  }

  public canDrive(): boolean {
    return this.phase === 'racing';
  }

  public update(dt: number): void {
    if (this.checkpointFlash > 0) this.checkpointFlash = Math.max(0, this.checkpointFlash - dt);
    if (this.lapFlash > 0) this.lapFlash = Math.max(0, this.lapFlash - dt);

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const ceilVal = Math.max(0, Math.ceil(this.countdownTimer));
      if (ceilVal !== this.lastCountdownInt && ceilVal >= 1) {
        this.lastCountdownInt = ceilVal;
        this.callbacks.onCountdownTick?.(ceilVal);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        this.raceTimeMs = 0;
        for (const r of this.racers.values()) {
          r.lapStartMs = 0;
        }
        this.callbacks.onCountdownTick?.(0);
        this.callbacks.onRaceStart?.();
      }
      return;
    }

    if (this.phase === 'racing') {
      this.raceTimeMs += dt * 1000;
    }
  }

  public updateRacerProgress(
    id: string,
    sampleIndex: number,
    speedKmh: number
  ): { lap: number; checkpointIndex: number; finished: boolean } | null {
    const r = this.racers.get(id);
    if (!r) return null;

    r.state.speedKmh = speedKmh;
    if (this.phase !== 'racing' || r.state.finished) {
      return {
        lap: r.state.lap,
        checkpointIndex: r.state.checkpointIndex,
        finished: r.state.finished,
      };
    }

    const rawT = sampleIndex / this.track.sampleCount;
    let deltaT = rawT - r.lastRawT;
    // Handle wrap-around across start/finish line
    if (deltaT < -0.5) deltaT += 1.0;
    if (deltaT > 0.5) deltaT -= 1.0;

    r.lastRawT = rawT;
    r.accumulatedT += deltaT;
    r.lastSampleIdx = sampleIndex;
    r.state.progress = r.accumulatedT;

    // Validate sequential checkpoints (generous half-gate tolerance so wide drifts always register)
    const cpCount = this.track.checkpoints.length;
    const targetCp = this.track.checkpoints[r.nextCheckpoint];
    const distToCp = Math.min(
      Math.abs(rawT - targetCp.t),
      1 - Math.abs(rawT - targetCp.t)
    );

    if (distToCp < 0.045) {
      r.state.checkpointIndex = r.nextCheckpoint;
      const isFinish = r.nextCheckpoint === 0;

      if (r.state.isLocal) {
        this.checkpointFlash = 1.0;
        this.callbacks.onCheckpoint?.(r.nextCheckpoint, isFinish);
      }

      if (isFinish) {
        const lapTimeMs = this.raceTimeMs - r.lapStartMs;
        r.lapStartMs = this.raceTimeMs;
        if (lapTimeMs > 5000 && (r.state.bestLapMs === 0 || lapTimeMs < r.state.bestLapMs)) {
          r.state.bestLapMs = lapTimeMs;
        }

        if (r.state.lap >= this.totalLaps) {
          r.state.finished = true;
          r.state.finishTimeMs = this.raceTimeMs;
          if (r.state.isLocal) {
            this.phase = 'finished';
            this.updateStandings();
            this.callbacks.onFinish?.(this.getResults());
          }
        } else {
          r.state.lap += 1;
          if (r.state.isLocal) {
            this.lapFlash = 1.0;
            this.callbacks.onLapComplete?.(r.state.lap, lapTimeMs);
          }
        }
      }

      r.nextCheckpoint = (r.nextCheckpoint + 1) % cpCount;
    }

    this.updateStandings();

    return {
      lap: r.state.lap,
      checkpointIndex: r.state.checkpointIndex,
      finished: r.state.finished,
    };
  }

  public updateStandings(): void {
    const sorted = Array.from(this.racers.values()).sort((a, b) => {
      if (a.state.finished && b.state.finished) {
        return a.state.finishTimeMs - b.state.finishTimeMs;
      }
      if (a.state.finished) return -1;
      if (b.state.finished) return 1;
      return b.state.progress - a.state.progress;
    });
    sorted.forEach((r, idx) => {
      r.state.position = idx + 1;
    });
  }

  public getParticipant(id: string): RaceParticipantState | undefined {
    return this.racers.get(id)?.state;
  }

  public getTotalRacers(): number {
    return this.racers.size;
  }

  public getResults(): RaceResultEntry[] {
    this.updateStandings();
    return Array.from(this.racers.values())
      .sort((a, b) => a.state.position - b.state.position)
      .map((r) => {
        const s = r.state;
        // Estimate remaining finish time for unfinished AI racers on result screen
        let estimatedTime = s.finishTimeMs;
        if (!s.finished) {
          const totalRaceDist = this.totalLaps;
          const remaining = Math.max(0.02, totalRaceDist - Math.max(0.05, s.progress));
          const paceMs = this.raceTimeMs / Math.max(0.15, s.progress);
          estimatedTime = this.raceTimeMs + remaining * Math.min(paceMs, 65000);
        }
        return {
          id: s.id,
          name: s.name,
          carId: s.carId,
          paintHex: s.paintHex,
          isLocal: s.isLocal,
          isAI: s.isAI,
          position: s.position,
          finishTimeMs: estimatedTime,
          bestLapMs: s.bestLapMs,
          finished: s.finished,
        };
      });
  }
}
