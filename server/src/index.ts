import http from 'http';
import os from 'os';
import express from 'express';
import cors from 'cors';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { RaceRoom, roomCodeDirectory } from './rooms/RaceRoom';

const PORT = Number(process.env.PORT || 2567);

const app = express();
app.use(cors());
app.use(express.json());

// Health check for hosting platforms & frontend status probe
app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    game: 'NIGHT RIDE',
    activeRooms: roomCodeDirectory.size,
    uptimeSec: Math.floor(process.uptime()),
  });
});

// Lookup a Colyseus roomId by its 6-character shareable room code
app.get('/rooms/by-code/:code', (req, res) => {
  const code = String(req.params.code || '').toUpperCase().trim();
  const roomId = roomCodeDirectory.get(code);
  if (!roomId) {
    res.status(404).json({ ok: false, error: 'Room code not found' });
    return;
  }
  res.json({ ok: true, roomCode: code, roomId });
});

const server = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({
    server,
  }),
});

gameServer.define('nightride_race', RaceRoom);

function getLanAddresses(): string[] {
  const ifaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(ifaces)) {
    for (const info of ifaces[name] || []) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n================================================');
  console.log('  NIGHT RIDE Multiplayer Server (Colyseus)');
  console.log('================================================');
  console.log(`  Local:   ws://localhost:${PORT}`);
  const lans = getLanAddresses();
  for (const ip of lans) {
    console.log(`  Wi-Fi:   ws://${ip}:${PORT}`);
  }
  console.log(`  Health:  http://localhost:${PORT}/health`);
  console.log('================================================\n');
});
