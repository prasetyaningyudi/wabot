import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cookieParser from 'cookie-parser';
import { WebSocketServer } from 'ws';
import routes from './routes.js';
import { onStatus, getStatus, connect } from './baileys.js';
import { getTokenFromReq, getSessionUser } from './auth.js';
import { getSetting } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '30mb' }));
app.use(cookieParser());

app.use('/api', routes);

const clientDist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

const clients = new Set();

onStatus((payload) => {
  const data = JSON.stringify(payload);
  for (const ws of clients) {
    if (ws.readyState === ws.OPEN) ws.send(data);
  }
});

server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => {});

  const reject = (code, message) => {
    socket.end(
      `HTTP/1.1 ${code} ${message}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
    );
  };

  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname !== '/ws') {
    reject('404', 'Not Found');
    return;
  }
  const user = getSessionUser(getTokenFromReq({ headers: req.headers }));
  if (!user) {
    reject('401', 'Unauthorized');
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req);
  });
});

wss.on('connection', (ws) => {
  clients.add(ws);
  ws.send(JSON.stringify({ type: 'status', ...getStatus() }));
  ws.on('close', () => clients.delete(ws));
  ws.on('error', () => clients.delete(ws));
});

// Mode dev (npm run dev → --dev): backend di 3601 karena UI Vite memakai 3600.
// Mode prod: 3600 (sajikan UI + API + WS). Env PORT tetap dihormati.
const PORT = process.env.PORT || (process.argv.includes('--dev') ? 3601 : 3600);

function lanAddresses() {
  const nets = os.networkInterfaces();
  const out = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

server.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
  const lan = lanAddresses();
  if (lan.length) console.log(`Akses LAN: ${lan.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  if (getSetting('bot_enabled') !== '0') {
    console.log('Auto-connect WhatsApp...');
    connect().catch((err) => console.error('Auto-connect gagal:', err.message));
  } else {
    console.log('Auto-connect dilewati (bot dimatikan manual terakhir).');
  }
});
