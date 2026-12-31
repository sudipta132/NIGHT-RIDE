# NIGHT RIDE

**THE STREETS ARE YOURS.**

A playable browser-based 3D underground street-racing game built with **Three.js**, **TypeScript**, **Vite**, **Rapier 3D**, **Web Audio**, and **Colyseus**.

---

## Features

- **Signature Mechanic — Four-Tap Overdrive**: Press `Space` (PC) or the dedicated Overdrive touch button (mobile) **four times** to charge and unleash a skill-based boost. Timing between taps controls strength:
  - Slow tapping → ~30% (`LOW`)
  - Moderate tapping → ~50% (`MED`)
  - Fast tapping → ~75% (`FAST`)
  - Rapid tapping → up to 100% (`PERFECT` burst with magenta/cyan shockwave FX & chord shimmer)
- **Arcade-Sim Hybrid Physics (Rapier 3D)**: Real Rapier WASM rigid-body collision world with static expressway barrier colliders, dynamic car hulls, slip-angle drifting, handbrake lock, speed-sensitive steering, automatic 6-speed gearbox, RPM curve, and suspension pitch/roll/heave visuals.
- **Shinjuku Midnight Circuit**: Closed multi-lane wet-asphalt Japanese-inspired expressway featuring sweeping highway bends, elevated overpass sections, a neon-lit underground tunnel, checkpoints, start/finish gantry, skyscraper skyline, instanced streetlamps, wet road puddles, and atmospheric rain.
- **3 Original Sports Cars & Live 3D Garage**:
  - **KAZE RS-7** (RWD Drift Spec)
  - **KURO GT-X** (AWD Street Weapon)
  - **SHINIGAMI V8** (RWD Top Speed Interceptor)
  - Customize paint color, underglow toggle & color, spoiler (`NONE` / `LIP` / `GT WING`), rims (`SPLIT-5` / `MESH` / `TURBOFAN`), and brake calipers.
- **Desktop & Mobile Multitouch Controls**: Full `WASD` / Arrow keys + `Shift` handbrake + `Space` overdrive + `C` camera cycle + `Esc` pause, plus responsive multitouch controls with portrait-mode landscape hint and safe-area inset support.
- **Procedural Web Audio Engine**: Synthesized RPM-reactive engine, shift pops, drift tire squeal, collision crunch, four-tap overdrive pings & turbine surge, countdown beeps, rain ambience, and darkwave background pulse — zero external audio downloads required.
- **Real Colyseus Multiplayer Server (`server/`)**: Authoritative WebSocket room server (2–4 players) with 6-character room codes, ready status, car sync, host-controlled race start, host migration, 20Hz compact state snapshots, client-side interpolation, ping display, and finish results. Designed for both cloud deployment and local Wi-Fi play.

---

## Project Structure

```text
NIGHTSHIFT/
├── public/
│   ├── models/
│   ├── textures/
│   ├── audio/
│   └── fonts/
├── src/
│   ├── engine/         # Three.js renderer, cameras, procedural car builder
│   ├── physics/        # Rapier 3D world + vehicle handling dynamics
│   ├── gameplay/       # Car configs, settings, race manager, AI, Four-Tap Overdrive
│   ├── controls/       # Unified keyboard & mobile multitouch input manager
│   ├── multiplayer/    # Colyseus WebSocket client + interpolation
│   ├── audio/          # Procedural Web Audio synthesizer
│   ├── tracks/         # Spline track data, procedural PBR textures, city builder
│   ├── ui/             # Minimalist racing HUD, menus, garage, MP lobby, CSS
│   ├── types.ts
│   ├── game.ts         # Main fixed-timestep orchestrator
│   └── main.ts         # Entry point & WebGL guard
├── server/             # Standalone deployable Colyseus server
│   ├── src/
│   │   ├── rooms/      # RaceRoom + @colyseus/schema RaceState
│   │   ├── systems/    # Room codes & server-side sanity checks
│   │   └── index.ts
│   ├── package.json
│   └── tsconfig.json
├── .github/workflows/deploy.yml
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## Controls

| Action | Desktop | Mobile |
|---|---|---|
| Accelerate | `W` / `↑` | `GAS` button |
| Brake / Reverse | `S` / `↓` | `BRK` button |
| Steer Left / Right | `A` / `D` or `←` / `→` | `◀` / `▶` buttons |
| Handbrake / Drift | `Shift` | `DRIFT` button |
| Four-Tap Overdrive | `Space` (tap ×4) | `TAP ×4` button (tap ×4) |
| Cycle Camera | `C` | `CAM` icon (top-right) |
| Pause | `Esc` | `II` icon (top-right) |

---

## Local Development

### 1. Frontend (Single-Player & Client)

```bash
cd NIGHTSHIFT
npm install
npm run dev
```

Open the URL printed by Vite (default `http://localhost:5173`).  
Because `host: true` is enabled in `vite.config.ts`, phones on the **same Wi-Fi network** can open `http://<YOUR_PC_LAN_IP>:5173`.

### 2. Build Frontend for Production

```bash
npm run build
npm run preview
```

### 3. Multiplayer Server (Required for Online / Wi-Fi Multiplayer)

The frontend **does not fake multiplayer**. To create or join rooms, start the Colyseus server in a second terminal:

```bash
cd NIGHTSHIFT
npm run server:install
npm run server:dev
```

When started, the server prints:
- Local WebSocket URL: `ws://localhost:2567`
- Local Wi-Fi URL(s): `ws://<YOUR_LAN_IP>:2567`
- Health check endpoint: `http://localhost:2567/health`

In the game's **MULTIPLAYER** menu, enter that WebSocket URL (or click `CHECK` to verify it is online), then click **CREATE PRIVATE ROOM** and share the 6-character code with friends.

---

## Deploying to GitHub Pages

1. **Create a GitHub repository** (for example `NIGHTSHIFT`) and push this folder:

```bash
cd NIGHTSHIFT
git init
git add .
git commit -m "Initial NIGHTSHIFT release"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

2. **Enable GitHub Pages**:
   - Open your repository on GitHub → **Settings** → **Pages**.
   - Under **Build and deployment → Source**, choose **GitHub Actions**.
3. The included workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) automatically sets `VITE_BASE=/<YOUR_REPO>/`, builds `dist/`, and publishes to `https://<YOUR_USERNAME>.github.io/<YOUR_REPO>/`.
4. *(Optional)* After deploying the multiplayer server, add a GitHub **Repository Variable** named `VITE_MP_SERVER_URL` (e.g. `wss://your-nightshift-server.onrender.com`) under **Settings → Secrets and variables → Actions → Variables** so players connect automatically.

Never commit private server secrets to the frontend repository.

---

## Deploying the Multiplayer Server

`server/` is a standalone Node.js/TypeScript Colyseus service that can be deployed to any WebSocket-friendly host (Render, Railway, Fly.io, DigitalOcean, VPS):

- **Root directory**: `server`
- **Build command**: `npm install && npm run build`
- **Start command**: `npm start`
- **Port**: `process.env.PORT` (defaults to `2567`)
- **Health check path**: `/health`

Once live, players on GitHub Pages can connect via `wss://<your-server-host>`.

---

## Troubleshooting

- **PowerShell says `npm.ps1 cannot be loaded`**: Run `npm.cmd` instead of `npm`, or use Command Prompt / Git Bash.
- **Multiplayer shows `SERVER OFFLINE`**: Ensure `npm run server:dev` is running and that your firewall allows port `2567` on local Wi-Fi.
- **Audio does not play immediately**: Browsers require a user click/keypress before unlocking Web Audio. Audio activates on your first menu click or keypress.
