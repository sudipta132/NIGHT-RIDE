import { Client, type Room } from 'colyseus.js';
import type {
  CarId,
  MultiplayerLobbyState,
  MultiplayerPlayerInfo,
  PaintFinish,
  RaceResultEntry,
} from '../types';

export interface NetworkCallbacks {
  onLobbyChange?: (state: MultiplayerLobbyState) => void;
  onCountdownStart?: (weather?: string) => void;
  onRaceGo?: () => void;
  onResults?: (results: RaceResultEntry[]) => void;
  onPlayerHorn?: (payload: { sessionId: string; x: number; z: number; active: boolean }) => void;
}

interface InterpolatedRemote {
  targetX: number;
  targetY: number;
  targetZ: number;
  targetRotY: number;
  currentX: number;
  currentY: number;
  currentZ: number;
  currentRotY: number;
  speed: number;
  steering: number;
  overdriveActive: boolean;
  braking: boolean;
  initialized: boolean;
}

/**
 * Colyseus WebSocket multiplayer client.
 * Never fakes connectivity — reports real server errors clearly when no server is running.
 */
export class NetworkClient {
  private client: Client | null = null;
  private room: Room | null = null;
  private callbacks: NetworkCallbacks = {};
  private pingTimer: number | null = null;
  private lastSendMs = 0;
  private readonly sendIntervalMs = 50; // 20 Hz compact state snapshots
  private remoteInterp = new Map<string, InterpolatedRemote>();

  public lobbyState: MultiplayerLobbyState = {
    connected: false,
    connecting: false,
    roomCode: '',
    roomId: '',
    localSessionId: '',
    isHost: false,
    phase: 'lobby',
    countdown: 3,
    players: [],
    results: [],
    error: '',
    serverUrl: 'ws://localhost:2567',
    pingMs: 0,
    weather: 'clear',
  };

  public setCallbacks(callbacks: NetworkCallbacks): void {
    this.callbacks = callbacks;
  }

  public getHttpBaseUrl(wsUrl: string): string {
    return wsUrl
      .replace(/^wss:\/\//i, 'https://')
      .replace(/^ws:\/\//i, 'http://')
      .replace(/\/+$/, '');
  }

  public setServerUrl(url: string): void {
    this.lobbyState.serverUrl = url.trim();
  }

  public async checkServerHealth(wsUrl: string): Promise<boolean> {
    const httpUrl = `${this.getHttpBaseUrl(wsUrl)}/health`;
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2400);
      const res = await fetch(httpUrl, { signal: controller.signal });
      clearTimeout(timeout);
      return res.ok;
    } catch {
      return false;
    }
  }

  public async createRoom(
    wsUrl: string,
    opts: { name: string; carId: CarId; paintHex: string; paintFinish: PaintFinish }
  ): Promise<boolean> {
    await this.disconnect();
    this.lobbyState.serverUrl = wsUrl.trim();
    this.lobbyState.connecting = true;
    this.lobbyState.error = '';
    this.emit();

    try {
      this.client = new Client(this.lobbyState.serverUrl);
      const room = await this.client.create('nightride_race', opts);
      this.attachRoom(room);
      return true;
    } catch (err) {
      this.lobbyState.connecting = false;
      this.lobbyState.connected = false;
      this.lobbyState.error =
        `Cannot reach multiplayer server at ${this.lobbyState.serverUrl}. ` +
        `Start the server (npm run server:dev) or enter your LAN/hosted server URL.`;
      this.emit();
      console.warn('[NIGHT RIDE MP] createRoom failed:', err);
      return false;
    }
  }

  public async joinRoomByCode(
    wsUrl: string,
    codeRaw: string,
    opts: { name: string; carId: CarId; paintHex: string; paintFinish: PaintFinish }
  ): Promise<boolean> {
    const code = codeRaw.trim().toUpperCase();
    if (code.length !== 6) {
      this.lobbyState.error = 'Enter a valid 6-character room code.';
      this.emit();
      return false;
    }

    await this.disconnect();
    this.lobbyState.serverUrl = wsUrl.trim();
    this.lobbyState.connecting = true;
    this.lobbyState.error = '';
    this.emit();

    try {
      // Look up roomId from server code directory
      const lookupRes = await fetch(`${this.getHttpBaseUrl(this.lobbyState.serverUrl)}/rooms/by-code/${code}`);
      if (!lookupRes.ok) {
        this.lobbyState.connecting = false;
        this.lobbyState.error = `Room "${code}" not found on server.`;
        this.emit();
        return false;
      }
      const lookup = (await lookupRes.json()) as { ok: boolean; roomId?: string };
      if (!lookup.roomId) {
        this.lobbyState.connecting = false;
        this.lobbyState.error = `Room "${code}" is unavailable.`;
        this.emit();
        return false;
      }

      this.client = new Client(this.lobbyState.serverUrl);
      const room = await this.client.joinById(lookup.roomId, opts);
      this.attachRoom(room);
      return true;
    } catch (err) {
      this.lobbyState.connecting = false;
      this.lobbyState.connected = false;
      this.lobbyState.error = `Could not join room "${code}". Verify server is running at ${this.lobbyState.serverUrl}.`;
      this.emit();
      console.warn('[NIGHT RIDE MP] joinRoom failed:', err);
      return false;
    }
  }

  private attachRoom(room: Room): void {
    this.room = room;
    this.lobbyState.connected = true;
    this.lobbyState.connecting = false;
    this.lobbyState.roomId = room.roomId;
    this.lobbyState.localSessionId = room.sessionId;
    this.lobbyState.error = '';
    this.remoteInterp.clear();

    room.onStateChange((state: Record<string, unknown>) => {
      this.syncFromSchema(state);
    });

    room.onMessage('countdown_start', (payload?: { weather?: string }) => {
      if (payload?.weather) {
        this.lobbyState.weather = payload.weather;
      }
      this.callbacks.onCountdownStart?.(payload?.weather || this.lobbyState.weather);
    });

    room.onMessage('race_go', () => {
      this.callbacks.onRaceGo?.();
    });

    room.onMessage('race_results', () => {
      this.callbacks.onResults?.(this.lobbyState.results);
    });

    room.onMessage('player_horn', (payload: { sessionId?: string; x?: number; z?: number; active?: boolean }) => {
      if (payload?.sessionId && typeof payload.x === 'number' && typeof payload.z === 'number') {
        this.callbacks.onPlayerHorn?.({
          sessionId: payload.sessionId,
          x: payload.x,
          z: payload.z,
          active: Boolean(payload.active),
        });
      }
    });

    room.onMessage('pong', (payload: { ts?: number }) => {
      if (typeof payload?.ts === 'number') {
        this.lobbyState.pingMs = Math.max(1, Date.now() - payload.ts);
      }
    });

    room.onLeave(() => {
      this.stopPing();
      this.room = null;
      this.lobbyState.connected = false;
      this.lobbyState.connecting = false;
      this.lobbyState.roomCode = '';
      this.lobbyState.players = [];
      this.remoteInterp.clear();
      this.emit();
    });

    room.onError((code, message) => {
      this.lobbyState.error = `Server error (${code}): ${message || 'Connection lost'}`;
      this.emit();
    });

    this.startPing();
    this.emit();
  }

  private syncFromSchema(raw: Record<string, unknown>): void {
    const state = raw as {
      roomCode?: string;
      phase?: 'lobby' | 'countdown' | 'racing' | 'results';
      countdown?: number;
      weather?: string;
      players?: Map<string, MultiplayerPlayerInfo> | { forEach: (fn: (v: MultiplayerPlayerInfo, k: string) => void) => void };
      results?: Array<{
        sessionId: string;
        name: string;
        carId: CarId;
        paintHex: string;
        position: number;
        finishTimeMs: number;
        bestLapMs: number;
        finished: boolean;
      }>;
    };

    this.lobbyState.roomCode = state.roomCode ?? this.lobbyState.roomCode;
    this.lobbyState.phase = state.phase ?? 'lobby';
    this.lobbyState.countdown = state.countdown ?? 3;
    if (typeof state.weather === 'string' && state.weather) {
      this.lobbyState.weather = state.weather;
    }

    const list: MultiplayerPlayerInfo[] = [];
    const seen = new Set<string>();
    if (state.players && typeof state.players.forEach === 'function') {
      state.players.forEach((p: MultiplayerPlayerInfo, key: string) => {
        const sid = p.sessionId || key;
        seen.add(sid);
        const info: MultiplayerPlayerInfo = {
          sessionId: sid,
          name: p.name,
          carId: p.carId,
          paintHex: p.paintHex,
          paintFinish: p.paintFinish === 'matte' || p.paintFinish === 'glossy' ? p.paintFinish : 'metallic',
          ready: Boolean(p.ready),
          isHost: Boolean(p.isHost),
          lap: p.lap ?? 1,
          position: p.position ?? 1,
          finished: Boolean(p.finished),
          finishTimeMs: p.finishTimeMs ?? 0,
          x: p.x ?? 0,
          y: p.y ?? 0,
          z: p.z ?? 0,
          rotY: p.rotY ?? 0,
          speed: p.speed ?? 0,
          steering: p.steering ?? 0,
          overdriveActive: Boolean(p.overdriveActive),
          braking: Boolean(p.braking),
        };
        list.push(info);
        if (sid === this.lobbyState.localSessionId) {
          this.lobbyState.isHost = info.isHost;
        } else {
          const existing = this.remoteInterp.get(sid);
          if (!existing) {
            this.remoteInterp.set(sid, {
              targetX: info.x,
              targetY: info.y,
              targetZ: info.z,
              targetRotY: info.rotY,
              currentX: info.x,
              currentY: info.y,
              currentZ: info.z,
              currentRotY: info.rotY,
              speed: info.speed,
              steering: info.steering,
              overdriveActive: info.overdriveActive,
              braking: info.braking,
              initialized: true,
            });
          } else {
            existing.targetX = info.x;
            existing.targetY = info.y;
            existing.targetZ = info.z;
            existing.targetRotY = info.rotY;
            existing.speed = info.speed;
            existing.steering = info.steering;
            existing.overdriveActive = info.overdriveActive;
            existing.braking = info.braking;
          }
        }
      });
    }

    for (const sid of this.remoteInterp.keys()) {
      if (!seen.has(sid)) this.remoteInterp.delete(sid);
    }

    this.lobbyState.players = list.sort((a, b) => a.position - b.position);

    if (state.results && typeof (state.results as { length?: number }).length === 'number') {
      this.lobbyState.results = Array.from(state.results).map((r) => ({
        id: r.sessionId,
        name: r.name,
        carId: r.carId,
        paintHex: r.paintHex,
        isLocal: r.sessionId === this.lobbyState.localSessionId,
        isAI: false,
        position: r.position,
        finishTimeMs: r.finishTimeMs,
        bestLapMs: r.bestLapMs,
        finished: r.finished,
      }));
    }

    this.emit();
  }

  public getInterpolatedRemotes(dt: number): Map<string, InterpolatedRemote> {
    const k = 1 - Math.exp(-12 * dt);
    for (const r of this.remoteInterp.values()) {
      r.currentX += (r.targetX - r.currentX) * k;
      r.currentY += (r.targetY - r.currentY) * k;
      r.currentZ += (r.targetZ - r.currentZ) * k;
      let yawDiff = r.targetRotY - r.currentRotY;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      r.currentRotY += yawDiff * k;
    }
    return this.remoteInterp;
  }

  public sendReady(ready: boolean): void {
    this.room?.send('ready', { ready });
  }

  public sendCar(carId: CarId, paintHex: string, paintFinish: PaintFinish = 'metallic'): void {
    this.room?.send('car', { carId, paintHex, paintFinish });
  }

  public sendStart(): void {
    this.room?.send('start', {});
  }

  public sendRematch(): void {
    this.room?.send('rematch', {});
  }

  public sendHorn(active: boolean): void {
    this.room?.send('horn', { active });
  }

  public sendLocalState(payload: {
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
  }, force = false): void {
    if (!this.room) return;
    const now = performance.now();
    if (!force && now - this.lastSendMs < this.sendIntervalMs) return;
    this.lastSendMs = now;
    this.room.send('state', payload);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      this.room?.send('ping', { ts: Date.now() });
    }, 2500);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public async disconnect(): Promise<void> {
    this.stopPing();
    if (this.room) {
      try {
        await this.room.leave();
      } catch {
        // ignore
      }
      this.room = null;
    }
    this.client = null;
    this.lobbyState.connected = false;
    this.lobbyState.connecting = false;
    this.lobbyState.roomCode = '';
    this.lobbyState.roomId = '';
    this.lobbyState.players = [];
    this.lobbyState.results = [];
    this.remoteInterp.clear();
  }

  private emit(): void {
    this.callbacks.onLobbyChange?.({
      ...this.lobbyState,
      players: [...this.lobbyState.players],
      results: [...this.lobbyState.results],
    });
  }
}
