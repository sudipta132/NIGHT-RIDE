import { Room, type Client } from 'colyseus';
import { RaceState, PlayerSchema, ResultEntrySchema } from './schema/RaceState';
import {
  generateRoomCode,
  isFiniteNumber,
  sanitizeCarId,
  sanitizeFinish,
  sanitizeHex,
  sanitizeName,
  validateTransformDelta,
} from '../systems/trackCheck';

// Global registry mapping 6-char room code -> Colyseus roomId for instant lookup
export const roomCodeDirectory = new Map<string, string>();

interface StatePayload {
  x: number;
  y: number;
  z: number;
  rotY: number;
  speed: number;
  steering: number;
  overdriveActive: boolean;
  braking: boolean;
  lap: number;
  checkpoint: number;
  progress: number;
  finished?: boolean;
  finishTimeMs?: number;
  bestLapMs?: number;
}

export class RaceRoom extends Room<RaceState> {
  maxClients = 4;
  private lastUpdateAt = new Map<string, number>();
  private lastHornAt = new Map<string, number>();
  private tickIntervalMs = 50; // 20 Hz server authoritative updates
  private raceStartTimestamp = 0;

  onCreate(options: { name?: string; carId?: string; paintHex?: string; paintFinish?: string }) {
    this.setState(new RaceState());

    // Generate unique 6-character code
    let code = generateRoomCode(6);
    while (roomCodeDirectory.has(code)) {
      code = generateRoomCode(6);
    }
    this.state.roomCode = code;
    roomCodeDirectory.set(code, this.roomId);

    this.setMetadata({ roomCode: code, isPrivate: true });
    this.setPatchRate(this.tickIntervalMs);

    console.log(`[NIGHT RIDE] Room created: code=${code} id=${this.roomId}`);

    // Toggle ready state in lobby
    this.onMessage('ready', (client, payload: { ready?: boolean }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== 'lobby') return;
      p.ready = Boolean(payload?.ready);
    });

    // Select car, paint color & finish in lobby
    this.onMessage('car', (client, payload: { carId?: string; paintHex?: string; paintFinish?: string }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== 'lobby') return;
      if (payload?.carId) p.carId = sanitizeCarId(payload.carId);
      if (payload?.paintHex) p.paintHex = sanitizeHex(payload.paintHex);
      if (payload?.paintFinish) p.paintFinish = sanitizeFinish(payload.paintFinish);
    });

    // Host-controlled race start
    this.onMessage('start', (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !p.isHost || this.state.phase !== 'lobby') return;
      if (this.state.players.size < 1) return;
      this.beginCountdown();
    });

    // Host returns room to lobby after results
    this.onMessage('rematch', (client) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !p.isHost || this.state.phase !== 'results') return;
      this.resetToLobby();
    });

    // Compact vehicle state snapshot from client
    this.onMessage('state', (client, data: StatePayload) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (this.state.phase !== 'racing' && this.state.phase !== 'countdown') return;
      if (!isFiniteNumber(data?.x) || !isFiniteNumber(data?.y) || !isFiniteNumber(data?.z)) return;

      const now = Date.now();
      const prevTime = this.lastUpdateAt.get(client.sessionId) ?? now;
      const elapsedSec = Math.max(0.02, (now - prevTime) / 1000);

      if (this.state.phase === 'racing') {
        if (!validateTransformDelta(p.x, p.z, data.x, data.z, elapsedSec)) {
          // Reject impossible teleport jump
          return;
        }
      }

      p.x = data.x;
      p.y = data.y;
      p.z = data.z;
      p.rotY = isFiniteNumber(data.rotY) ? data.rotY : p.rotY;
      p.speed = isFiniteNumber(data.speed) ? Math.max(0, Math.min(420, data.speed)) : 0;
      p.steering = isFiniteNumber(data.steering) ? Math.max(-1, Math.min(1, data.steering)) : 0;
      p.overdriveActive = Boolean(data.overdriveActive);
      p.braking = Boolean(data.braking);

      if (isFiniteNumber(data.lap)) p.lap = Math.max(1, Math.min(this.state.totalLaps, data.lap));
      if (isFiniteNumber(data.checkpoint)) p.checkpoint = Math.max(0, Math.min(20, data.checkpoint));
      if (isFiniteNumber(data.progress)) p.progress = Math.max(p.progress, data.progress);

      if (data.finished && !p.finished && this.state.phase === 'racing') {
        p.finished = true;
        p.finishTimeMs = Math.max(1000, Date.now() - this.raceStartTimestamp);
        if (isFiniteNumber(data.bestLapMs) && data.bestLapMs > 0) {
          p.bestLapMs = Math.floor(data.bestLapMs);
        }
        this.checkRaceCompletion();
      }

      this.lastUpdateAt.set(client.sessionId, now);
    });

    // Spatial car horn broadcast (rate-limited, forwarded to other clients with sender coords)
    this.onMessage('horn', (client, payload: { active?: boolean }) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || this.state.phase !== 'racing') return;
      const active = Boolean(payload?.active);
      if (active) {
        const now = Date.now();
        const last = this.lastHornAt.get(client.sessionId) ?? 0;
        if (now - last < 180) return;
        this.lastHornAt.set(client.sessionId, now);
      }
      this.broadcast(
        'player_horn',
        { sessionId: client.sessionId, x: p.x, z: p.z, active },
        { except: client }
      );
    });

    // Latency ping/pong
    this.onMessage('ping', (client, payload: { ts?: number }) => {
      client.send('pong', { ts: payload?.ts ?? Date.now() });
    });

    // Authoritative 20Hz simulation loop
    this.setSimulationInterval((dtMs) => {
      this.tick(dtMs / 1000);
    }, this.tickIntervalMs);
  }

  onJoin(client: Client, options: { name?: string; carId?: string; paintHex?: string; paintFinish?: string }) {
    const p = new PlayerSchema();
    p.sessionId = client.sessionId;
    p.name = sanitizeName(options?.name);
    p.carId = sanitizeCarId(options?.carId);
    p.paintHex = sanitizeHex(options?.paintHex);
    p.paintFinish = sanitizeFinish(options?.paintFinish);
    p.isHost = this.state.players.size === 0;
    p.ready = p.isHost;
    p.position = this.state.players.size + 1;

    this.state.players.set(client.sessionId, p);
    this.lastUpdateAt.set(client.sessionId, Date.now());
    console.log(`[NIGHT RIDE] Player joined ${this.state.roomCode}: ${p.name} (${p.sessionId})`);
  }

  onLeave(client: Client) {
    const leaving = this.state.players.get(client.sessionId);
    const wasHost = leaving?.isHost ?? false;
    this.state.players.delete(client.sessionId);
    this.lastUpdateAt.delete(client.sessionId);
    this.lastHornAt.delete(client.sessionId);

    // Promote next remaining player to host
    if (wasHost && this.state.players.size > 0) {
      const next = this.state.players.values().next().value as PlayerSchema | undefined;
      if (next) {
        next.isHost = true;
        next.ready = true;
      }
    }

    if (this.state.phase === 'racing') {
      this.checkRaceCompletion();
    }
  }

  onDispose() {
    if (this.state.roomCode) {
      roomCodeDirectory.delete(this.state.roomCode);
    }
    console.log(`[NIGHT RIDE] Room disposed: code=${this.state.roomCode}`);
  }

  private beginCountdown(): void {
    // Match client ~10% rain rate (1 in 10 races on average)
    const r = Math.random();
    this.state.weather =
      r < 0.45
        ? 'clear'
        : r < 0.7
        ? 'haze'
        : r < 0.9
        ? 'cloudy'
        : r < 0.97
        ? 'light_rain'
        : 'heavy_rain';
    this.state.phase = 'countdown';
    this.state.countdown = 3.2;
    this.state.raceTimeMs = 0;
    this.state.results.clear();

    let slot = 0;
    this.state.players.forEach((p) => {
      p.lap = 1;
      p.checkpoint = 0;
      p.progress = 0;
      p.position = ++slot;
      p.finished = false;
      p.finishTimeMs = 0;
      p.bestLapMs = 0;
      p.speed = 0;
      p.overdriveActive = false;
      p.braking = false;
      this.lastUpdateAt.set(p.sessionId, Date.now());
    });

    this.broadcast('countdown_start', { countdown: 3.2, weather: this.state.weather });
  }

  private resetToLobby(): void {
    this.state.phase = 'lobby';
    this.state.countdown = 3;
    this.state.raceTimeMs = 0;
    this.state.results.clear();
    this.state.players.forEach((p) => {
      p.ready = p.isHost;
      p.lap = 1;
      p.checkpoint = 0;
      p.progress = 0;
      p.finished = false;
      p.finishTimeMs = 0;
      p.overdriveActive = false;
    });
  }

  private tick(dt: number): void {
    if (this.state.phase === 'countdown') {
      this.state.countdown -= dt;
      if (this.state.countdown <= 0) {
        this.state.countdown = 0;
        this.state.phase = 'racing';
        this.raceStartTimestamp = Date.now();
        this.broadcast('race_go', { startedAt: this.raceStartTimestamp });
      }
      return;
    }

    if (this.state.phase === 'racing') {
      this.state.raceTimeMs = Date.now() - this.raceStartTimestamp;
      this.updatePositions();
    }
  }

  private updatePositions(): void {
    const arr = Array.from(this.state.players.values());
    arr.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    arr.forEach((p, idx) => {
      p.position = idx + 1;
    });
  }

  private checkRaceCompletion(): void {
    const players = Array.from(this.state.players.values());
    if (players.length === 0) return;
    const allFinished = players.every((p) => p.finished);
    if (allFinished) {
      this.updatePositions();
      this.state.results.clear();
      players
        .sort((a, b) => a.position - b.position)
        .forEach((p) => {
          const r = new ResultEntrySchema();
          r.sessionId = p.sessionId;
          r.name = p.name;
          r.carId = p.carId;
          r.paintHex = p.paintHex;
          r.position = p.position;
          r.finishTimeMs = p.finishTimeMs;
          r.bestLapMs = p.bestLapMs;
          r.finished = p.finished;
          this.state.results.push(r);
        });
      this.state.phase = 'results';
      this.broadcast('race_results', {});
    }
  }
}
