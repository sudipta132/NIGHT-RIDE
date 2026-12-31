import type {
  AIDebugSnapshot,
  CarCustomization,
  CarId,
  GameScreen,
  GameSettings,
  HUDData,
  MultiplayerLobbyState,
  PaintFinish,
  PerfStats,
  RaceResultEntry,
  RimStyle,
  SpoilerStyle,
} from '../types';
import {
  CALIPER_SWATCHES,
  CAR_LIST,
  CARS,
  PAINT_SWATCHES,
  UNDERGLOW_SWATCHES,
} from '../gameplay/cars';
import { isLikelyMobileDevice } from '../gameplay/settings';

export interface UIActions {
  onQuickRace: () => void;
  onOpenMultiplayer: () => void;
  onOpenGarage: () => void;
  onOpenSettings: () => void;
  onBackToMenu: () => void;
  onResume: () => void;
  onRestartRace: () => void;
  onPauseClick: () => void;
  onConfirmName: (name: string) => void;
  onSelectCar: (id: CarId) => void;
  onUpdateCustomization: (id: CarId, patch: Partial<CarCustomization>) => void;
  onGarageOrbit: (dx: number, dy: number) => void;
  onGarageZoom: (delta: number) => void;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onToggleFullscreen: () => void;
  onTouchControl: (c: 'gas' | 'brake' | 'left' | 'right' | 'handbrake' | 'horn', pressed: boolean) => void;
  onOverdriveTap: () => void;
  onMpCheckHealth: (url: string) => Promise<boolean>;
  onMpCreateRoom: (url: string) => void;
  onMpJoinRoom: (url: string, code: string) => void;
  onMpToggleReady: () => void;
  onMpStartRace: () => void;
  onMpLeaveRoom: () => void;
  onMpRematch: () => void;
  onUIClick: () => void;
}

function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((totalSec * 100) % 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class UIManager {
  private root: HTMLElement;
  private actions: UIActions;
  private screens: Record<GameScreen, HTMLElement>;
  private screenFx!: HTMLElement;
  private speedStreaksEl!: HTMLElement;
  private touchControlsEl!: HTMLElement;
  private touchOdBtn!: HTMLElement;
  private rpmSegs: HTMLElement[] = [];
  private odPips: HTMLElement[] = [];
  private currentScreen: GameScreen = 'loading';
  private mpServerOnline: boolean | null = null;
  private isGarageDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;

  constructor(root: HTMLElement, actions: UIActions) {
    this.root = root;
    this.actions = actions;
    this.buildDOM();
    this.screens = {
      loading: this.q('#screen-loading'),
      name_entry: this.q('#screen-name_entry'),
      menu: this.q('#screen-menu'),
      garage: this.q('#screen-garage'),
      multiplayer: this.q('#screen-multiplayer'),
      settings: this.q('#screen-settings'),
      racing: this.q('#screen-racing'),
      paused: this.q('#screen-paused'),
      results: this.q('#screen-results'),
    };
    this.wireStaticEvents();
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string): T {
    const el = this.root.querySelector<T>(sel);
    if (!el) throw new Error(`Missing UI element: ${sel}`);
    return el;
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div id="speed-streaks"></div>
      <div id="screen-fx"></div>
      <div id="perf-overlay" aria-live="off"></div>
      <div id="ai-debug-overlay" aria-live="off"></div>
      <div id="motion-debug-overlay" aria-live="off"></div>

      <!-- LOADING -->
      <section id="screen-loading" class="screen active">
        <div class="loader-brand">NIGHT RIDE</div>
        <div class="loader-tag">THE STREETS ARE YOURS.</div>
        <div class="loader-bar"><div class="loader-bar-fill"></div></div>
        <div class="loader-status" id="loader-status">Initializing 3D engine & physics…</div>
      </section>

      <!-- FIRST-RUN NAME ENTRY -->
      <section id="screen-name_entry" class="screen">
        <div class="panel name-card interactive">
          <div class="brand-eyebrow" style="justify-content:center;">DRIVER IDENTITY</div>
          <div class="loader-brand" style="font-size:2.4rem;">NIGHT RIDE</div>
          <p style="font-size:0.8rem;color:var(--text-muted);letter-spacing:0.12em;">
            ENTER YOUR DISPLAY NAME
          </p>
          <input
            type="text"
            id="name-entry-input"
            class="name-input-lg"
            maxlength="14"
            placeholder="DRIFTER_07"
            autocomplete="off"
          />
          <div id="name-entry-error" style="font-size:0.76rem;color:var(--red);min-height:16px;"></div>
          <button class="btn accent" id="btn-name-confirm" style="padding:14px;">
            ENTER THE STREETS
          </button>
        </div>
      </section>

      <!-- MAIN MENU -->
      <section id="screen-menu" class="screen">
        <button class="hud-icon-btn menu-fs-btn interactive" id="btn-menu-fs" title="Toggle Fullscreen" aria-label="Toggle Fullscreen">⛶</button>
        <div class="menu-container interactive">
          <div>
            <div class="brand-eyebrow">SHINJUKU LOOP // SECTOR 07</div>
            <h1 class="brand-title">NIGHT RIDE</h1>
            <p class="brand-tagline">THE STREETS ARE YOURS.</p>
          </div>
          <nav class="menu-nav" aria-label="Main Menu">
            <button class="menu-btn primary" id="btn-menu-quick">
              <span>QUICK RACE</span>
              <span class="btn-sub">SOLO + 3 AI</span>
            </button>
            <button class="menu-btn" id="btn-menu-mp">
              <span>MULTIPLAYER</span>
              <span class="btn-sub">2–4 PLAYERS</span>
            </button>
            <button class="menu-btn" id="btn-menu-garage">
              <span>GARAGE</span>
              <span class="btn-sub">3 CARS & TUNING</span>
            </button>
            <button class="menu-btn" id="btn-menu-settings">
              <span>SETTINGS</span>
              <span class="btn-sub">GRAPHICS & AUDIO</span>
            </button>
          </nav>
          <div class="menu-footer-note">
            <span>WASD / ARROWS DRIVE</span>
            <span>•</span>
            <span>SHIFT DRIFT</span>
            <span>•</span>
            <span>SPACE ×4 OVERDRIVE</span>
          </div>
        </div>
      </section>

      <!-- GARAGE -->
      <section id="screen-garage" class="screen">
        <div class="garage-drag-area" id="garage-drag-area"></div>
        <div class="garage-top-left interactive">
          <button class="btn" id="btn-garage-back">← MENU</button>
          <div class="garage-hint">DRAG TO ORBIT • SCROLL TO ZOOM</div>
        </div>
        <aside class="panel garage-sidebar interactive" id="garage-panel"></aside>
      </section>

      <!-- MULTIPLAYER -->
      <section id="screen-multiplayer" class="screen">
        <div class="panel modal-panel interactive" id="mp-panel"></div>
      </section>

      <!-- SETTINGS -->
      <section id="screen-settings" class="screen">
        <div class="panel modal-panel interactive" id="settings-panel"></div>
      </section>

      <!-- IN-GAME RACING HUD -->
      <section id="screen-racing" class="screen">
        <div id="rotate-banner" class="${isLikelyMobileDevice() ? 'show-mobile' : ''}">
          ROTATE DEVICE TO LANDSCAPE FOR BEST RACING VIEW
        </div>

        <div class="hud-top">
          <div class="hud-cluster">
            <div class="hud-card">
              <div class="hud-card-label">POS</div>
              <div class="hud-card-val" id="hud-pos">1<small>/4</small></div>
            </div>
            <div class="hud-card">
              <div class="hud-card-label">LAP</div>
              <div class="hud-card-val" id="hud-lap">1<small>/3</small></div>
            </div>
            <div class="hud-card">
              <div class="hud-card-label">TIME</div>
              <div class="hud-card-val" id="hud-time">00:00.00</div>
            </div>
            <div class="hud-card">
              <div class="hud-card-label">CP</div>
              <div class="hud-card-val" id="hud-cp">0<small>/10</small></div>
            </div>
            <div class="hud-card" id="hud-ping-card" style="display:none;">
              <div class="hud-card-label">PING</div>
              <div class="hud-card-val" id="hud-ping">0<small>ms</small></div>
            </div>
          </div>

          <div class="hud-cluster">
            <button class="hud-icon-btn" id="btn-hud-fs" title="Toggle Fullscreen" aria-label="Toggle Fullscreen">⛶</button>
            <button class="hud-icon-btn" id="btn-hud-pause" title="Pause (Esc)">II</button>
          </div>
        </div>

        <canvas id="hud-minimap" width="140" height="140"></canvas>

        <div class="hud-center-alerts" id="hud-alerts"></div>

        <div class="hud-bottom">
          <div class="hud-controls-hint">
            W/A/S/D DRIVE &nbsp;•&nbsp; SHIFT DRIFT &nbsp;•&nbsp; H HORN<br />
            SPACE ×4 OVERDRIVE &nbsp;•&nbsp; ESC PAUSE
          </div>

          <div class="od-widget" id="od-widget">
            <div class="od-header">
              <span>FOUR-TAP OVERDRIVE</span>
              <span id="od-status-label">READY</span>
            </div>
            <div class="od-pips">
              <div class="od-pip"></div>
              <div class="od-pip"></div>
              <div class="od-pip"></div>
              <div class="od-pip"></div>
            </div>
            <div class="od-bar-track">
              <div class="od-bar-fill" id="od-bar-fill"></div>
            </div>
          </div>

          <div class="hud-speedo">
            <div class="rpm-bar" id="rpm-bar"></div>
            <div class="speedo-main">
              <div>
                <div class="speed-num" id="hud-speed">0</div>
                <div class="speed-unit" id="hud-unit">KM/H</div>
              </div>
              <div class="gear-badge" id="hud-gear">1</div>
            </div>
          </div>
        </div>

        <!-- Mobile Multitouch Controls -->
        <div id="touch-controls">
          <button class="touch-btn touch-left" data-touch="left" aria-label="Steer Left">◀</button>
          <button class="touch-btn touch-right" data-touch="right" aria-label="Steer Right">▶</button>
          <button class="touch-btn touch-horn" data-touch="horn" aria-label="Horn">HORN</button>
          <button class="touch-btn touch-brake" data-touch="brake" aria-label="Brake">BRK</button>
          <button class="touch-btn touch-drift" data-touch="handbrake" aria-label="Handbrake">DRIFT</button>
          <button class="touch-btn touch-gas" data-touch="gas" aria-label="Accelerate">GAS</button>
          <button class="touch-btn touch-overdrive" id="touch-overdrive" aria-label="Four-Tap Overdrive">
            <span>TAP ×4<br/>BOOST</span>
          </button>
        </div>
      </section>

      <!-- PAUSE -->
      <section id="screen-paused" class="screen">
        <div class="panel modal-panel interactive" style="max-width:360px;">
          <div class="panel-header">
            <div class="panel-title">PAUSED</div>
          </div>
          <div class="menu-nav">
            <button class="menu-btn primary" id="btn-pause-resume"><span>RESUME</span></button>
            <button class="menu-btn" id="btn-pause-restart"><span>RESTART RACE</span></button>
            <button class="menu-btn" id="btn-pause-settings"><span>SETTINGS</span></button>
            <button class="menu-btn" id="btn-pause-menu"><span>QUIT TO MENU</span></button>
          </div>
        </div>
      </section>

      <!-- RESULTS -->
      <section id="screen-results" class="screen">
        <div class="panel modal-panel interactive" id="results-panel"></div>
      </section>
    `;

    this.screenFx = this.q('#screen-fx');
    this.speedStreaksEl = this.q('#speed-streaks');
    this.touchControlsEl = this.q('#touch-controls');
    this.touchOdBtn = this.q('#touch-overdrive');

    // Build 14 RPM segments
    const rpmBar = this.q('#rpm-bar');
    for (let i = 0; i < 14; i++) {
      const seg = document.createElement('div');
      seg.className = 'rpm-seg';
      rpmBar.appendChild(seg);
      this.rpmSegs.push(seg);
    }

    this.odPips = Array.from(this.root.querySelectorAll('.od-pip'));
  }

  private wireStaticEvents(): void {
    const bind = (sel: string, fn: () => void) => {
      this.q(sel).addEventListener('click', () => {
        this.actions.onUIClick();
        fn();
      });
    };

    bind('#btn-menu-quick', () => this.actions.onQuickRace());
    bind('#btn-menu-mp', () => this.actions.onOpenMultiplayer());
    bind('#btn-menu-garage', () => this.actions.onOpenGarage());
    bind('#btn-menu-settings', () => this.actions.onOpenSettings());
    bind('#btn-garage-back', () => this.actions.onBackToMenu());
    bind('#btn-menu-fs', () => this.actions.onToggleFullscreen());
    bind('#btn-hud-fs', () => this.actions.onToggleFullscreen());
    bind('#btn-hud-pause', () => this.actions.onPauseClick());

    const syncFsButtons = () => {
      const active = Boolean(
        document.fullscreenElement ||
          (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement
      );
      for (const sel of ['#btn-menu-fs', '#btn-hud-fs']) {
        const el = this.root.querySelector(sel);
        if (!el) continue;
        el.textContent = active ? '⤢' : '⛶';
        el.setAttribute('aria-pressed', String(active));
        el.setAttribute('title', active ? 'Exit Fullscreen' : 'Enter Fullscreen');
        el.classList.toggle('fs-active', active);
      }
    };
    document.addEventListener('fullscreenchange', syncFsButtons);
    document.addEventListener('webkitfullscreenchange', syncFsButtons);
    syncFsButtons();
    bind('#btn-pause-resume', () => this.actions.onResume());
    bind('#btn-pause-restart', () => this.actions.onRestartRace());
    bind('#btn-pause-settings', () => this.actions.onOpenSettings());
    bind('#btn-pause-menu', () => this.actions.onBackToMenu());

    // First-run Name Entry validation & confirm
    const nameInput = this.q<HTMLInputElement>('#name-entry-input');
    const nameErr = this.q('#name-entry-error');
    const confirmName = () => {
      const cleaned = nameInput.value.replace(/[^\w\s-]/g, '').trim().toUpperCase();
      if (cleaned.length < 2) {
        nameErr.textContent = 'Name must be at least 2 characters.';
        return;
      }
      nameErr.textContent = '';
      this.actions.onUIClick();
      this.actions.onConfirmName(cleaned.slice(0, 14));
    };
    this.q('#btn-name-confirm').addEventListener('click', confirmName);
    nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') confirmName();
    });

    // Garage orbit drag & zoom
    const drag = this.q('#garage-drag-area');
    drag.addEventListener('pointerdown', (e) => {
      this.isGarageDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      drag.setPointerCapture(e.pointerId);
    });
    drag.addEventListener('pointermove', (e) => {
      if (!this.isGarageDragging) return;
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.actions.onGarageOrbit(dx, dy);
    });
    const endDrag = () => {
      this.isGarageDragging = false;
    };
    drag.addEventListener('pointerup', endDrag);
    drag.addEventListener('pointercancel', endDrag);
    drag.addEventListener('wheel', (e) => {
      this.actions.onGarageZoom(e.deltaY);
    }, { passive: true });

    // Multitouch driving controls
    const touchBtns = this.root.querySelectorAll<HTMLElement>('[data-touch]');
    touchBtns.forEach((btn) => {
      const ctrl = btn.dataset.touch as 'gas' | 'brake' | 'left' | 'right' | 'handbrake' | 'horn';
      const setPressed = (on: boolean) => {
        btn.classList.toggle('pressed', on);
        this.actions.onTouchControl(ctrl, on);
      };
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        setPressed(true);
      });
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        setPressed(false);
      });
      btn.addEventListener('pointercancel', () => setPressed(false));
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    // Dedicated Four-Tap Overdrive touch button
    this.touchOdBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.touchOdBtn.classList.add('pressed');
      this.actions.onOverdriveTap();
    });
    const relOd = () => this.touchOdBtn.classList.remove('pressed');
    this.touchOdBtn.addEventListener('pointerup', relOd);
    this.touchOdBtn.addEventListener('pointercancel', relOd);
    this.touchOdBtn.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  public setLoadingStatus(msg: string): void {
    const el = this.root.querySelector('#loader-status');
    if (el) el.textContent = msg;
  }

  public showScreen(screen: GameScreen): void {
    this.currentScreen = screen;
    (Object.keys(this.screens) as GameScreen[]).forEach((k) => {
      this.screens[k].classList.toggle('active', k === screen);
    });
    if (screen !== 'racing') {
      this.screenFx.className = '';
      this.speedStreaksEl.style.opacity = '0';
      this.root.querySelector('#ai-debug-overlay')?.classList.remove('visible');
      this.root.querySelector('#motion-debug-overlay')?.classList.remove('visible');
    }
  }

  public getCurrentScreen(): GameScreen {
    return this.currentScreen;
  }

  public setTouchControlsVisibility(mode: GameSettings['showTouchControls']): void {
    const show = mode === 'on' || (mode === 'auto' && isLikelyMobileDevice());
    this.touchControlsEl.classList.toggle('visible', show);
  }

  public updateHUD(hud: HUDData): void {
    const speedDisplay = hud.unit === 'mph' ? Math.round(hud.speedKmh * 0.621371) : Math.round(hud.speedKmh);
    this.q('#hud-speed').textContent = String(speedDisplay);
    this.q('#hud-unit').textContent = hud.unit === 'mph' ? 'MPH' : 'KM/H';
    this.q('#hud-gear').textContent = hud.gear === -1 ? 'R' : hud.gear === 0 ? 'N' : String(hud.gear);
    this.q('#hud-pos').innerHTML = `${hud.position}<small>/${hud.totalRacers}</small>`;
    this.q('#hud-lap').innerHTML = `${hud.lap}<small>/${hud.totalLaps}</small>`;
    this.q('#hud-time').textContent = formatTimeMs(hud.raceTimeMs);
    this.q('#hud-cp').innerHTML = `${hud.checkpointIndex}<small>/${hud.checkpointCount}</small>`;

    const pingCard = this.q('#hud-ping-card');
    pingCard.style.display = hud.isMultiplayer ? 'block' : 'none';
    if (hud.isMultiplayer) {
      this.q('#hud-ping').innerHTML = `${hud.pingMs}<small>ms</small>`;
    }

    // RPM bar segments
    const litCount = Math.round(hud.rpmRatio * this.rpmSegs.length);
    for (let i = 0; i < this.rpmSegs.length; i++) {
      const seg = this.rpmSegs[i];
      const on = i < litCount;
      seg.className = 'rpm-seg' + (on ? (i >= 11 ? ' on redline' : i >= 8 ? ' on high' : ' on') : '');
    }

    // Alerts (countdown, wrong-way, checkpoint, lap)
    const alerts: string[] = [];
    if (hud.countdown > 0) {
      alerts.push(`<div class="countdown-num">${hud.countdown}</div>`);
    } else if (hud.countdown === 0) {
      alerts.push(`<div class="countdown-num go">GO!</div>`);
    }
    if (hud.wrongWay) {
      alerts.push(`<div class="alert-pill warn">WRONG WAY</div>`);
    } else if (hud.lapFlash > 0.05) {
      alerts.push(`<div class="alert-pill">LAP ${hud.lap} / ${hud.totalLaps}</div>`);
    } else if (hud.checkpointFlash > 0.1) {
      alerts.push(`<div class="alert-pill">CHECKPOINT</div>`);
    }
    if (hud.isDrifting && hud.speedKmh > 55) {
      alerts.push(`<div class="alert-pill" style="border-color:var(--amber);color:var(--amber);">DRIFT ${Math.floor(hud.driftScore)}</div>`);
    }
    this.q('#hud-alerts').innerHTML = alerts.join('');

    // Four-Tap Overdrive Widget
    const od = hud.overdrive;
    const odWidget = this.q('#od-widget');
    const odLabel = this.q('#od-status-label');
    const odFill = this.q('#od-bar-fill');

    odWidget.className = 'od-widget';
    this.touchOdBtn.className = 'touch-btn touch-overdrive';
    this.screenFx.className = '';

    let barPct = od.energy;
    odFill.className = 'od-bar-fill';

    if (od.phase === 'charging') {
      odWidget.classList.add('charging');
      this.touchOdBtn.classList.add('charging');
      odLabel.textContent = `TAP ${od.taps}/4`;
      odFill.classList.add('timer');
      barPct = (od.windowRemaining / Math.max(0.1, od.windowTotal)) * 100;
      this.touchOdBtn.innerHTML = `<span>${od.taps}/4<br/>TAP!</span>`;
    } else if (od.phase === 'active') {
      odWidget.classList.add(od.isPerfect ? 'perfect' : 'active');
      this.touchOdBtn.classList.add(od.isPerfect ? 'perfect' : 'charging');
      this.screenFx.className = od.isPerfect ? 'od-perfect' : 'od-active';
      odLabel.textContent = `${od.tierLabel} ${Math.round(od.boostStrength * 100)}%`;
      odFill.classList.add('boost');
      barPct = (od.activeRemaining / Math.max(0.1, od.activeTotal)) * 100;
      this.touchOdBtn.innerHTML = `<span>${od.tierLabel}<br/>${Math.round(od.boostStrength * 100)}%</span>`;
    } else if (od.phase === 'cooldown') {
      odLabel.textContent = `COOL ${od.cooldownRemaining.toFixed(1)}s`;
      odFill.classList.add('cooldown');
      barPct = (1 - od.cooldownRemaining / Math.max(0.1, od.cooldownTotal)) * 100;
      this.touchOdBtn.innerHTML = `<span>COOL<br/>${od.cooldownRemaining.toFixed(1)}s</span>`;
    } else if (od.phase === 'expired') {
      odWidget.classList.add('expired');
      odLabel.textContent = 'EXPIRED!';
      barPct = od.energy;
      this.touchOdBtn.innerHTML = `<span>MISS<br/>RETRY</span>`;
    } else {
      odLabel.textContent = od.energy >= 65 ? 'TAP ×4' : `${Math.round(od.energy)}%`;
      this.touchOdBtn.innerHTML = od.energy >= 65 ? `<span>TAP ×4<br/>BOOST</span>` : `<span>${Math.round(od.energy)}%<br/>CHARGE</span>`;
    }

    odFill.style.width = `${Math.max(0, Math.min(100, barPct))}%`;

    // Subtle peripheral speed streaks starting smoothly past ~95 km/h (never blocks view!)
    const streakBase = Math.max(0, (hud.speedKmh - 95) / 165) * 0.45;
    const streakOd = od.phase === 'active' ? (od.isPerfect ? 0.56 : 0.36) : 0;
    this.speedStreaksEl.style.opacity = String(Math.min(0.85, streakBase + streakOd));

    this.odPips.forEach((pip, idx) => {
      pip.className = 'od-pip';
      if (od.phase === 'active') {
        pip.classList.add(od.isPerfect ? 'perfect' : 'active');
      } else if (idx < od.taps) {
        pip.classList.add('lit');
      }
    });
  }

  public renderGarage(carId: CarId, customization: CarCustomization): void {
    const car = CARS[carId];
    const panel = this.q('#garage-panel');
    panel.innerHTML = `
      <div class="panel-header">
        <div class="panel-title">GARAGE</div>
        <span class="mp-status-badge online">${car.drivetrain}</span>
      </div>

      <div class="car-tabs">
        ${CAR_LIST.map(
          (c) =>
            `<button class="btn sm ${c.id === carId ? 'active-pill' : ''}" data-car="${c.id}">${c.name.split(' ')[0]}</button>`
        ).join('')}
      </div>

      <div class="car-meta">
        <h3>${car.name}</h3>
        <div class="car-sub">${car.codename} • ${car.classLabel}</div>
        <p>${car.description}</p>
      </div>

      <div class="stat-list">
        ${this.renderStatRow('TOP SPEED', car.stats.speed)}
        ${this.renderStatRow('ACCEL', car.stats.acceleration)}
        ${this.renderStatRow('HANDLING', car.stats.handling)}
        ${this.renderStatRow('DRIFT', car.stats.drift)}
      </div>

      <div class="custom-group">
        <div class="custom-label">
          <span>PAINT</span>
          <label class="color-picker-wrap">
            <span>CUSTOM</span>
            <input type="color" id="garage-color-picker" value="${customization.paintHex}" />
          </label>
        </div>
        <div class="swatch-row">
          ${PAINT_SWATCHES.map(
            (s) =>
              `<button class="swatch ${customization.paintHex.toLowerCase() === s.hex.toLowerCase() ? 'selected' : ''}" style="background:${s.hex}" title="${s.name}" data-paint="${s.hex}"></button>`
          ).join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label"><span>PAINT FINISH</span></div>
        <div class="pill-row">
          ${(['metallic', 'glossy', 'matte'] as PaintFinish[])
            .map(
              (f) =>
                `<button class="btn sm ${(customization.paintFinish || 'metallic') === f ? 'active-pill' : ''}" data-finish="${f}">${f.toUpperCase()}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label">
          <span>UNDERGLOW</span>
          <button class="btn sm ${customization.underglowEnabled ? 'active-pill' : ''}" id="btn-toggle-underglow">
            ${customization.underglowEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
        <div class="swatch-row">
          ${UNDERGLOW_SWATCHES.map(
            (s) =>
              `<button class="swatch ${customization.underglowHex.toLowerCase() === s.hex.toLowerCase() ? 'selected' : ''}" style="background:${s.hex}" title="${s.name}" data-glow="${s.hex}"></button>`
          ).join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label"><span>SPOILER</span></div>
        <div class="pill-row">
          ${(['none', 'lip', 'gt_wing'] as SpoilerStyle[])
            .map(
              (st) =>
                `<button class="btn sm ${customization.spoiler === st ? 'active-pill' : ''}" data-spoiler="${st}">${st === 'gt_wing' ? 'GT WING' : st.toUpperCase()}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label"><span>RIMS</span></div>
        <div class="pill-row">
          ${(['split5', 'mesh', 'turbofan'] as RimStyle[])
            .map(
              (r) =>
                `<button class="btn sm ${customization.rimStyle === r ? 'active-pill' : ''}" data-rim="${r}">${r.toUpperCase()}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label"><span>CALIPERS</span></div>
        <div class="swatch-row">
          ${CALIPER_SWATCHES.map(
            (s) =>
              `<button class="swatch ${customization.caliperHex.toLowerCase() === s.hex.toLowerCase() ? 'selected' : ''}" style="background:${s.hex}" title="${s.name}" data-caliper="${s.hex}"></button>`
          ).join('')}
        </div>
      </div>

      <button class="btn accent" id="btn-garage-race">RACE WITH THIS CAR</button>
    `;

    panel.querySelectorAll<HTMLElement>('[data-car]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onSelectCar(b.dataset.car as CarId);
      })
    );
    panel.querySelectorAll<HTMLElement>('[data-paint]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(carId, { paintHex: b.dataset.paint! });
      })
    );
    panel.querySelector<HTMLInputElement>('#garage-color-picker')?.addEventListener('input', (e) => {
      this.actions.onUpdateCustomization(carId, { paintHex: (e.target as HTMLInputElement).value });
    });
    panel.querySelectorAll<HTMLElement>('[data-finish]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(carId, { paintFinish: b.dataset.finish as PaintFinish });
      })
    );
    panel.querySelectorAll<HTMLElement>('[data-glow]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(carId, { underglowHex: b.dataset.glow!, underglowEnabled: true });
      })
    );
    panel.querySelector('#btn-toggle-underglow')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onUpdateCustomization(carId, { underglowEnabled: !customization.underglowEnabled });
    });
    panel.querySelectorAll<HTMLElement>('[data-spoiler]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(carId, { spoiler: b.dataset.spoiler as SpoilerStyle });
      })
    );
    panel.querySelectorAll<HTMLElement>('[data-rim]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(carId, { rimStyle: b.dataset.rim as RimStyle });
      })
    );
    panel.querySelectorAll<HTMLElement>('[data-caliper]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(carId, { caliperHex: b.dataset.caliper! });
      })
    );
    panel.querySelector('#btn-garage-race')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onQuickRace();
    });
  }

  private renderStatRow(label: string, val: number): string {
    return `
      <div class="stat-row">
        <span>${label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${val}%"></div></div>
        <span style="text-align:right;font-family:var(--font-display)">${val}</span>
      </div>
    `;
  }

  public renderSettings(settings: GameSettings, returnLabel: string, onBack: () => void): void {
    const panel = this.q('#settings-panel');
    panel.innerHTML = `
      <div class="panel-header">
        <div class="panel-title">SETTINGS</div>
        <button class="btn sm" id="btn-settings-back">${returnLabel}</button>
      </div>

      <div class="setting-row">
        <label for="set-name">Driver Name</label>
        <input class="text-input" id="set-name" maxlength="14" value="${settings.playerName}" style="max-width:170px;" />
      </div>

      <div class="setting-row">
        <label for="set-gfx">Graphics Quality</label>
        <select id="set-gfx">
          <option value="auto" ${settings.graphicsQuality === 'auto' ? 'selected' : ''}>Auto (Adaptive 30–120+ FPS)</option>
          <option value="low" ${settings.graphicsQuality === 'low' ? 'selected' : ''}>Low (Battery / Mobile)</option>
          <option value="medium" ${settings.graphicsQuality === 'medium' ? 'selected' : ''}>Medium (Balanced)</option>
          <option value="high" ${settings.graphicsQuality === 'high' ? 'selected' : ''}>High (Desktop)</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-res">Render Resolution (${Math.round(settings.resolutionScale * 100)}%)</label>
        <input type="range" id="set-res" min="0.65" max="1" step="0.05" value="${settings.resolutionScale}" />
      </div>

      <div class="setting-row">
        <label for="set-adaptive">Adaptive Resolution (30–120+ FPS)</label>
        <select id="set-adaptive">
          <option value="on" ${settings.adaptiveResolution !== false ? 'selected' : ''}>On</option>
          <option value="off" ${settings.adaptiveResolution === false ? 'selected' : ''}>Off</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-shadow">Shadow Quality</label>
        <select id="set-shadow">
          <option value="off" ${settings.shadowQuality === 'off' ? 'selected' : ''}>Off</option>
          <option value="low" ${settings.shadowQuality === 'low' ? 'selected' : ''}>Low</option>
          <option value="high" ${settings.shadowQuality === 'high' ? 'selected' : ''}>High</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-fog">Fog Quality</label>
        <select id="set-fog">
          <option value="low" ${settings.fogQuality === 'low' ? 'selected' : ''}>Low</option>
          <option value="medium" ${settings.fogQuality === 'medium' ? 'selected' : ''}>Medium</option>
          <option value="high" ${settings.fogQuality === 'high' ? 'selected' : ''}>High</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-rain">Rain Quality</label>
        <select id="set-rain">
          <option value="off" ${settings.rainQuality === 'off' ? 'selected' : ''}>Off</option>
          <option value="low" ${settings.rainQuality === 'low' ? 'selected' : ''}>Low</option>
          <option value="high" ${settings.rainQuality === 'high' ? 'selected' : ''}>High</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-refl">Reflection Quality</label>
        <select id="set-refl">
          <option value="low" ${settings.reflectionQuality === 'low' ? 'selected' : ''}>Low</option>
          <option value="medium" ${settings.reflectionQuality === 'medium' ? 'selected' : ''}>Medium</option>
          <option value="high" ${settings.reflectionQuality === 'high' ? 'selected' : ''}>High</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-shake">Camera Shake</label>
        <select id="set-shake">
          <option value="on" ${settings.cameraShakeEnabled ? 'selected' : ''}>On</option>
          <option value="off" ${!settings.cameraShakeEnabled ? 'selected' : ''}>Off</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-unit">Speed Units</label>
        <select id="set-unit">
          <option value="kmh" ${settings.unit === 'kmh' ? 'selected' : ''}>KM/H</option>
          <option value="mph" ${settings.unit === 'mph' ? 'selected' : ''}>MPH</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-ai">AI Difficulty</label>
        <select id="set-ai">
          <option value="easy" ${settings.aiDifficulty === 'easy' ? 'selected' : ''}>Easy</option>
          <option value="normal" ${settings.aiDifficulty === 'normal' ? 'selected' : ''}>Normal</option>
          <option value="pro" ${settings.aiDifficulty === 'pro' ? 'selected' : ''}>Pro</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-touch">Touch Controls</label>
        <select id="set-touch">
          <option value="auto" ${settings.showTouchControls === 'auto' ? 'selected' : ''}>Auto</option>
          <option value="on" ${settings.showTouchControls === 'on' ? 'selected' : ''}>Always On</option>
          <option value="off" ${settings.showTouchControls === 'off' ? 'selected' : ''}>Off</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-sens">Steering Sensitivity (${settings.steerSensitivity.toFixed(2)}×)</label>
        <input type="range" id="set-sens" min="0.55" max="1.45" step="0.05" value="${settings.steerSensitivity}" />
      </div>

      <div class="setting-row">
        <label for="set-mute">Audio Mute</label>
        <select id="set-mute">
          <option value="off" ${!settings.muted ? 'selected' : ''}>Unmuted</option>
          <option value="on" ${settings.muted ? 'selected' : ''}>Muted</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-master">Master Volume (${Math.round(settings.masterVolume * 100)}%)</label>
        <input type="range" id="set-master" min="0" max="1" step="0.05" value="${settings.masterVolume}" />
      </div>

      <div class="setting-row">
        <label for="set-engine">Engine Volume (${Math.round((settings.engineVolume ?? 0.85) * 100)}%)</label>
        <input type="range" id="set-engine" min="0" max="1" step="0.05" value="${settings.engineVolume ?? 0.85}" />
      </div>

      <div class="setting-row">
        <label for="set-sfx">Effects Volume (${Math.round(settings.sfxVolume * 100)}%)</label>
        <input type="range" id="set-sfx" min="0" max="1" step="0.05" value="${settings.sfxVolume}" />
      </div>

      <div class="setting-row">
        <label for="set-ambient">Ambient Volume (${Math.round((settings.ambientVolume ?? 0.65) * 100)}%)</label>
        <input type="range" id="set-ambient" min="0" max="1" step="0.05" value="${settings.ambientVolume ?? 0.65}" />
      </div>

      <div class="setting-row">
        <label for="set-horn">Horn Volume (${Math.round((settings.hornVolume ?? 0.78) * 100)}%)</label>
        <input type="range" id="set-horn" min="0" max="1" step="0.05" value="${settings.hornVolume ?? 0.78}" />
      </div>

      <div class="setting-row">
        <label for="set-music">Music Volume (${Math.round(settings.musicVolume * 100)}%)</label>
        <input type="range" id="set-music" min="0" max="1" step="0.05" value="${settings.musicVolume}" />
      </div>

      <div class="setting-row">
        <label for="set-mblur">Motion Blur (High Preset)</label>
        <select id="set-mblur">
          <option value="on" ${settings.motionBlurEnabled ? 'selected' : ''}>On</option>
          <option value="off" ${!settings.motionBlurEnabled ? 'selected' : ''}>Off</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-traffic">Ambient City Traffic</label>
        <select id="set-traffic">
          <option value="on" ${settings.ambientTrafficEnabled ? 'selected' : ''}>On</option>
          <option value="off" ${!settings.ambientTrafficEnabled ? 'selected' : ''}>Off</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-perf">Performance Overlay (P)</label>
        <select id="set-perf">
          <option value="off" ${!settings.showPerfOverlay ? 'selected' : ''}>Off</option>
          <option value="on" ${settings.showPerfOverlay ? 'selected' : ''}>On</option>
        </select>
      </div>

      <div class="setting-row">
        <label for="set-aidebug">AI Debug & Path View (O)</label>
        <select id="set-aidebug">
          <option value="off" ${!settings.showAIDebug ? 'selected' : ''}>Off</option>
          <option value="on" ${settings.showAIDebug ? 'selected' : ''}>On</option>
        </select>
      </div>

      <div class="row-actions">
        <button class="btn" id="btn-fullscreen">TOGGLE FULLSCREEN</button>
      </div>
    `;

    panel.querySelector('#btn-settings-back')?.addEventListener('click', () => {
      this.actions.onUIClick();
      onBack();
    });
    panel.querySelector('#btn-fullscreen')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onToggleFullscreen();
    });

    panel.querySelector<HTMLInputElement>('#set-name')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ playerName: (e.target as HTMLInputElement).value.toUpperCase().slice(0, 14) || 'RACER' });
    });
    panel.querySelector<HTMLSelectElement>('#set-gfx')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ graphicsQuality: (e.target as HTMLSelectElement).value as GameSettings['graphicsQuality'] });
    });
    panel.querySelector<HTMLInputElement>('#set-res')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ resolutionScale: val });
      panel.querySelector('label[for="set-res"]')!.textContent = `Render Resolution (${Math.round(val * 100)}%)`;
    });
    panel.querySelector<HTMLSelectElement>('#set-shadow')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ shadowQuality: (e.target as HTMLSelectElement).value as GameSettings['shadowQuality'] });
    });
    panel.querySelector<HTMLSelectElement>('#set-adaptive')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ adaptiveResolution: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLSelectElement>('#set-fog')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ fogQuality: (e.target as HTMLSelectElement).value as GameSettings['fogQuality'] });
    });
    panel.querySelector<HTMLSelectElement>('#set-rain')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ rainQuality: (e.target as HTMLSelectElement).value as GameSettings['rainQuality'] });
    });
    panel.querySelector<HTMLSelectElement>('#set-refl')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ reflectionQuality: (e.target as HTMLSelectElement).value as GameSettings['reflectionQuality'] });
    });
    panel.querySelector<HTMLSelectElement>('#set-shake')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ cameraShakeEnabled: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLSelectElement>('#set-mute')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ muted: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLInputElement>('#set-engine')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ engineVolume: val });
      panel.querySelector('label[for="set-engine"]')!.textContent = `Engine Volume (${Math.round(val * 100)}%)`;
    });
    panel.querySelector<HTMLInputElement>('#set-ambient')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ ambientVolume: val });
      panel.querySelector('label[for="set-ambient"]')!.textContent = `Ambient Volume (${Math.round(val * 100)}%)`;
    });
    panel.querySelector<HTMLInputElement>('#set-horn')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ hornVolume: val });
      panel.querySelector('label[for="set-horn"]')!.textContent = `Horn Volume (${Math.round(val * 100)}%)`;
    });
    panel.querySelector<HTMLSelectElement>('#set-unit')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ unit: (e.target as HTMLSelectElement).value as GameSettings['unit'] });
    });
    panel.querySelector<HTMLSelectElement>('#set-ai')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ aiDifficulty: (e.target as HTMLSelectElement).value as GameSettings['aiDifficulty'] });
    });
    panel.querySelector<HTMLSelectElement>('#set-mblur')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ motionBlurEnabled: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLSelectElement>('#set-traffic')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ ambientTrafficEnabled: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLSelectElement>('#set-perf')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ showPerfOverlay: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLSelectElement>('#set-aidebug')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ showAIDebug: (e.target as HTMLSelectElement).value === 'on' });
    });
    panel.querySelector<HTMLSelectElement>('#set-touch')?.addEventListener('change', (e) => {
      this.actions.onUpdateSettings({ showTouchControls: (e.target as HTMLSelectElement).value as GameSettings['showTouchControls'] });
    });
    panel.querySelector<HTMLInputElement>('#set-sens')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ steerSensitivity: val });
      panel.querySelector('label[for="set-sens"]')!.textContent = `Steering Sensitivity (${val.toFixed(2)}×)`;
    });
    panel.querySelector<HTMLInputElement>('#set-master')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ masterVolume: val });
      panel.querySelector('label[for="set-master"]')!.textContent = `Master Volume (${Math.round(val * 100)}%)`;
    });
    panel.querySelector<HTMLInputElement>('#set-music')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ musicVolume: val });
      panel.querySelector('label[for="set-music"]')!.textContent = `Music Volume (${Math.round(val * 100)}%)`;
    });
    panel.querySelector<HTMLInputElement>('#set-sfx')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value);
      this.actions.onUpdateSettings({ sfxVolume: val });
      panel.querySelector('label[for="set-sfx"]')!.textContent = `SFX Volume (${Math.round(val * 100)}%)`;
    });
  }

  public setMpHealthStatus(online: boolean | null): void {
    this.mpServerOnline = online;
  }

  public updateMotionDebugOverlay(
    visible: boolean,
    info: {
      speedKmh: number;
      blur: number;
      fov: number;
      camVel: number;
      accel: number;
      weather?: string;
      postActive?: boolean;
    }
  ): void {
    const el = this.root.querySelector<HTMLElement>('#motion-debug-overlay');
    if (!el) return;
    el.classList.toggle('visible', visible);
    if (!visible) return;
    el.innerHTML =
      `<strong>MOTION DEBUG [B]</strong><br/>` +
      `SPD ${Math.round(info.speedKmh)} km/h | BLUR ${(info.blur * 100).toFixed(0)}%<br/>` +
      `FOV ${info.fov.toFixed(1)}° | CAM ${info.camVel.toFixed(1)} m/s<br/>` +
      `ACCEL ${info.accel.toFixed(1)} m/s²<br/>` +
      `WX ${(info.weather || 'clear').toUpperCase()} | POST ${info.postActive ? 'ON' : 'OFF'}`;
  }

  public updatePerfOverlay(visible: boolean, stats: PerfStats): void {
    const el = this.root.querySelector<HTMLElement>('#perf-overlay');
    if (!el) return;
    el.classList.toggle('visible', visible);
    if (!visible) return;
    el.innerHTML =
      `<span>FPS <strong>${Math.round(stats.fps)}</strong>${stats.targetHz ? `/${stats.targetHz}Hz` : ''}</span>` +
      (stats.onePercentLowFps ? `<span>1%L ${Math.round(stats.onePercentLowFps)}</span>` : '') +
      `<span>FT ${stats.frameTimeMs.toFixed(1)}ms</span>` +
      `<span>PHYS ${stats.physicsTimeMs.toFixed(2)}ms</span>` +
      `<span>DC ${stats.drawCalls}</span>` +
      `<span>TRI ${Math.round(stats.triangles / 1000)}k</span>` +
      `<span>PT ${stats.activeParticles}</span>` +
      `<span>${stats.preset.toUpperCase()} @${stats.pixelRatio.toFixed(2)}x</span>`;
  }

  public updateAIDebugOverlay(visible: boolean, snapshots: AIDebugSnapshot[]): void {
    const el = this.root.querySelector<HTMLElement>('#ai-debug-overlay');
    if (!el) return;
    el.classList.toggle('visible', visible && snapshots.length > 0);
    if (!visible || snapshots.length === 0) return;

    const header = `<div><strong>AI DEBUG [O]</strong> • Active: ${snapshots.length} • Pure Pursuit + Real Overdrive</div>`;
    const rows = snapshots
      .map(
        (s) =>
          `<div class="ai-dbg-row">` +
          `<strong>${s.name}</strong> [${s.personality.toUpperCase()}] <span style="color:var(--amber)">${s.state}</span><br/>` +
          `WP:${s.waypointIndex} CP:${s.checkpointIndex} • SPD:${s.currentSpeedKmh}/${s.targetSpeedKmh}km/h • OD:${s.overdriveEnergy}%<br/>` +
          `T:${s.throttle.toFixed(2)} B:${s.brake.toFixed(2)} S:${s.steer.toFixed(2)} • LAT:${s.lateralDistFromLine.toFixed(2)}m • REC:${s.recoveryTimer.toFixed(1)}s` +
          `</div>`
      )
      .join('');
    el.innerHTML = header + rows;
  }

  public updateMinimap(
    trackPoints: Array<{ x: number; z: number }>,
    racers: Array<{ x: number; z: number; color: string; isLocal: boolean }>
  ): void {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#hud-minimap');
    if (!canvas || trackPoints.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of trackPoints) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const pad = 16;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((W - pad * 2) / spanX, (H - pad * 2) / spanZ);
    const offX = (W - spanX * scale) * 0.5;
    const offZ = (H - spanZ * scale) * 0.5;

    const mapX = (x: number) => offX + (x - minX) * scale;
    const mapZ = (z: number) => offZ + (z - minZ) * scale;

    ctx.strokeStyle = 'rgba(200,220,245,0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    trackPoints.forEach((p, i) => {
      if (i === 0) ctx.moveTo(mapX(p.x), mapZ(p.z));
      else ctx.lineTo(mapX(p.x), mapZ(p.z));
    });
    ctx.closePath();
    ctx.stroke();

    // Start/Finish marker
    const sf = trackPoints[0];
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mapX(sf.x) - 3, mapZ(sf.z) - 3, 6, 6);

    // Draw opponent dots first, local player dot on top
    const ordered = [...racers].sort((a, b) => Number(a.isLocal) - Number(b.isLocal));
    for (const r of ordered) {
      ctx.beginPath();
      ctx.arc(mapX(r.x), mapZ(r.z), r.isLocal ? 4.8 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = r.isLocal ? '#00e5ff' : r.color;
      ctx.fill();
      if (r.isLocal) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  public renderMultiplayer(
    state: MultiplayerLobbyState,
    settings: GameSettings,
    selectedCarId: CarId,
    selectedCustom: CarCustomization
  ): void {
    const panel = this.q('#mp-panel');
    const statusBadge =
      this.mpServerOnline === true
        ? `<span class="mp-status-badge online">SERVER ONLINE</span>`
        : this.mpServerOnline === false
        ? `<span class="mp-status-badge offline">SERVER OFFLINE</span>`
        : `<span class="mp-status-badge">COLYSEUS WS</span>`;

    if (!state.connected) {
      panel.innerHTML = `
        <div class="panel-header">
          <div class="panel-title">MULTIPLAYER</div>
          <div style="display:flex;gap:8px;align-items:center;">
            ${statusBadge}
            <button class="btn sm" id="btn-mp-back">← MENU</button>
          </div>
        </div>

        ${state.error ? `<div class="mp-error">${state.error}</div>` : ''}

        <div class="custom-group">
          <div class="custom-label"><span>SERVER WEBSOCKET URL (LOCAL / WI-FI / CLOUD)</span></div>
          <div style="display:flex;gap:8px;">
            <input class="text-input" id="mp-url-input" value="${settings.mpServerUrl}" placeholder="ws://localhost:2567" />
            <button class="btn sm" id="btn-mp-probe">CHECK</button>
          </div>
        </div>

        <div class="row-actions">
          <button class="btn accent" id="btn-mp-create" ${state.connecting ? 'disabled' : ''}>
            ${state.connecting ? 'CONNECTING…' : 'CREATE PRIVATE ROOM'}
          </button>
        </div>

        <div class="custom-group">
          <div class="custom-label"><span>JOIN WITH 6-CHARACTER ROOM CODE</span></div>
          <div style="display:flex;gap:8px;">
            <input class="text-input" id="mp-code-input" maxlength="6" placeholder="ABC123" style="text-transform:uppercase;letter-spacing:0.2em;font-family:var(--font-display);font-size:1.1rem;" />
            <button class="btn magenta" id="btn-mp-join" ${state.connecting ? 'disabled' : ''}>JOIN</button>
          </div>
        </div>

        <div class="mp-help">
          Real Colyseus WebSocket multiplayer (2–4 players). Start the local server with <code>npm run server:dev</code> in the project folder. For local Wi-Fi play, replace <code>localhost</code> with the host PC's LAN IP printed by the server.
        </div>
      `;

      const urlInput = panel.querySelector<HTMLInputElement>('#mp-url-input')!;
      panel.querySelector('#btn-mp-back')?.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onBackToMenu();
      });
      panel.querySelector('#btn-mp-probe')?.addEventListener('click', async () => {
        this.actions.onUIClick();
        this.actions.onUpdateSettings({ mpServerUrl: urlInput.value.trim() });
        const ok = await this.actions.onMpCheckHealth(urlInput.value.trim());
        this.mpServerOnline = ok;
        this.renderMultiplayer(state, { ...settings, mpServerUrl: urlInput.value.trim() }, selectedCarId, selectedCustom);
      });
      panel.querySelector('#btn-mp-create')?.addEventListener('click', () => {
        this.actions.onUIClick();
        const url = urlInput.value.trim();
        this.actions.onUpdateSettings({ mpServerUrl: url });
        this.actions.onMpCreateRoom(url);
      });
      panel.querySelector('#btn-mp-join')?.addEventListener('click', () => {
        this.actions.onUIClick();
        const url = urlInput.value.trim();
        const code = panel.querySelector<HTMLInputElement>('#mp-code-input')!.value;
        this.actions.onUpdateSettings({ mpServerUrl: url });
        this.actions.onMpJoinRoom(url, code);
      });
      return;
    }

    // Connected inside a room lobby
    const localPlayer = state.players.find((p) => p.sessionId === state.localSessionId);
    const allReady = state.players.length > 0 && state.players.every((p) => p.ready || p.isHost);

    panel.innerHTML = `
      <div class="panel-header">
        <div class="panel-title">ROOM LOBBY</div>
        <button class="btn sm" id="btn-mp-leave">LEAVE</button>
      </div>

      <div class="mp-code-box">
        <div>
          <div class="hud-card-label">SHARE ROOM CODE</div>
          <div class="mp-code-val">${state.roomCode || '------'}</div>
        </div>
        <button class="btn sm accent" id="btn-mp-copy">COPY</button>
      </div>

      <div class="custom-group">
        <div class="custom-label"><span>YOUR CAR</span></div>
        <div class="car-tabs">
          ${CAR_LIST.map(
            (c) =>
              `<button class="btn sm ${c.id === selectedCarId ? 'active-pill' : ''}" data-mp-car="${c.id}">${c.name.split(' ')[0]}</button>`
          ).join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label">
          <span>PAINT & FINISH (SYNCED)</span>
          <label class="color-picker-wrap">
            <span>CUSTOM</span>
            <input type="color" id="mp-color-picker" value="${selectedCustom.paintHex}" />
          </label>
        </div>
        <div class="swatch-row">
          ${PAINT_SWATCHES.map(
            (s) =>
              `<button class="swatch ${selectedCustom.paintHex.toLowerCase() === s.hex.toLowerCase() ? 'selected' : ''}" style="background:${s.hex}" data-mp-paint="${s.hex}"></button>`
          ).join('')}
        </div>
        <div class="pill-row">
          ${(['metallic', 'glossy', 'matte'] as PaintFinish[])
            .map(
              (f) =>
                `<button class="btn sm ${(selectedCustom.paintFinish || 'metallic') === f ? 'active-pill' : ''}" data-mp-finish="${f}">${f.toUpperCase()}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="custom-group">
        <div class="custom-label"><span>DRIVERS (${state.players.length}/4)</span><span>PING ${state.pingMs}ms</span></div>
        <div class="player-list">
          ${state.players
            .map(
              (p) => `
            <div class="player-row">
              <div>
                <span class="player-dot" style="background:${p.paintHex}"></span>
                <strong>${p.name}</strong>
                ${p.isHost ? ' <span style="color:var(--amber);font-size:0.7rem;">HOST</span>' : ''}
                ${p.sessionId === state.localSessionId ? ' <span style="color:var(--cyan);font-size:0.7rem;">YOU</span>' : ''}
                <div style="font-size:0.7rem;color:var(--text-muted);margin-left:19px;">${CARS[p.carId].name}</div>
              </div>
              <span style="font-family:var(--font-display);font-size:0.74rem;color:${p.ready ? 'var(--mint)' : 'var(--text-muted)'}">
                ${p.ready ? 'READY' : 'WAITING'}
              </span>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="row-actions">
        ${
          !state.isHost
            ? `<button class="btn ${localPlayer?.ready ? 'accent' : ''}" id="btn-mp-ready">${localPlayer?.ready ? 'UNREADY' : 'READY UP'}</button>`
            : `<button class="btn accent" id="btn-mp-start" ${!allReady ? 'disabled' : ''}>START RACE</button>`
        }
      </div>
    `;

    panel.querySelector('#btn-mp-leave')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onMpLeaveRoom();
    });
    panel.querySelector('#btn-mp-copy')?.addEventListener('click', () => {
      navigator.clipboard?.writeText(state.roomCode).catch(() => {});
      const btn = panel.querySelector('#btn-mp-copy')!;
      btn.textContent = 'COPIED';
      setTimeout(() => (btn.textContent = 'COPY'), 1200);
    });
    panel.querySelectorAll<HTMLElement>('[data-mp-car]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onSelectCar(b.dataset.mpCar as CarId);
      })
    );
    panel.querySelectorAll<HTMLElement>('[data-mp-paint]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(selectedCarId, { paintHex: b.dataset.mpPaint! });
      })
    );
    panel.querySelector<HTMLInputElement>('#mp-color-picker')?.addEventListener('input', (e) => {
      this.actions.onUpdateCustomization(selectedCarId, { paintHex: (e.target as HTMLInputElement).value });
    });
    panel.querySelectorAll<HTMLElement>('[data-mp-finish]').forEach((b) =>
      b.addEventListener('click', () => {
        this.actions.onUIClick();
        this.actions.onUpdateCustomization(selectedCarId, { paintFinish: b.dataset.mpFinish as PaintFinish });
      })
    );
    panel.querySelector('#btn-mp-ready')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onMpToggleReady();
    });
    panel.querySelector('#btn-mp-start')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onMpStartRace();
    });
  }

  public renderResults(
    results: RaceResultEntry[],
    isMultiplayer: boolean,
    isMpHost: boolean
  ): void {
    const local = results.find((r) => r.isLocal);
    const panel = this.q('#results-panel');
    panel.innerHTML = `
      <div class="panel-header">
        <div>
          <div class="hud-card-label">RACE COMPLETE</div>
          <div class="panel-title">FINISH — P${local?.position ?? 1}</div>
        </div>
        <div style="font-family:var(--font-display);color:var(--cyan);font-size:1.15rem;">
          ${formatTimeMs(local?.finishTimeMs ?? 0)}
        </div>
      </div>

      <div class="results-table">
        ${results
          .map(
            (r) => `
          <div class="result-row ${r.isLocal ? 'local' : ''}">
            <div class="result-pos">P${r.position}</div>
            <div>
              <span class="player-dot" style="background:${r.paintHex}"></span>
              <strong>${r.name}</strong>
              <span style="font-size:0.7rem;color:var(--text-muted);margin-left:6px;">${CARS[r.carId].name}</span>
            </div>
            <div style="font-family:var(--font-display);font-size:0.84rem;text-align:right;">
              ${r.finished ? formatTimeMs(r.finishTimeMs) : 'RUNNING'}
            </div>
            <div style="font-size:0.72rem;color:var(--text-muted);text-align:right;">
              ${r.bestLapMs > 0 ? formatTimeMs(r.bestLapMs) : '--:--.--'}
            </div>
          </div>`
          )
          .join('')}
      </div>

      <div class="row-actions">
        ${
          isMultiplayer
            ? isMpHost
              ? `<button class="btn accent" id="btn-res-rematch">RETURN TO LOBBY</button>`
              : `<button class="btn" disabled>WAITING FOR HOST…</button>`
            : `<button class="btn accent" id="btn-res-retry">RACE AGAIN</button>`
        }
        <button class="btn" id="btn-res-menu">MAIN MENU</button>
      </div>
    `;

    panel.querySelector('#btn-res-retry')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onRestartRace();
    });
    panel.querySelector('#btn-res-rematch')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onMpRematch();
    });
    panel.querySelector('#btn-res-menu')?.addEventListener('click', () => {
      this.actions.onUIClick();
      this.actions.onBackToMenu();
    });
  }
}
