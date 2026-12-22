import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { SNAPSHOT_HZ } from '../shared/constants.ts';
import { MESSAGE_BYTES } from './messages.ts';
import { Peer, Rooms } from './room.ts';

const port = Number(process.env.PORT ?? 5173);
const speed = Number(process.env.CANDLEFEN_SPEED ?? 1);
if (!Number.isFinite(speed) || speed <= 0) throw new Error('CANDLEFEN_SPEED must be a positive number.');
const rooms = new Rooms(speed);
const dev = process.argv.includes('--dev');
const dist = fileURLToPath(new URL('../dist', import.meta.url));
const mime = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
}));

async function serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const path = decodeURIComponent(req.url!.split('?')[0]!);
    if (!path.startsWith('/') || path.includes('\0') || path.includes('\\') || path.split('/').includes('..')) {
      res.writeHead(400).end();
      return;
    }
    const file = await realpath(join(dist, path === '/' ? 'index.html' : path));
    if (!file.startsWith(dist + sep)) {
      res.writeHead(403).end();
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': mime.get(extname(file)) ?? 'application/octet-stream',
      'Content-Length': info.size, 'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') res.end();
    else {
      const stream = createReadStream(file);
      stream.once('error', err => res.destroy(err));
      res.once('close', () => stream.destroy());
      stream.pipe(res);
    }
  } catch (err) {
    if (err instanceof URIError) res.writeHead(400).end();
    else if (err instanceof Error && 'code' in err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) res.writeHead(404).end();
    else {
      console.error(err);
      res.writeHead(500).end();
    }
  }
}

const server = createServer();
if (dev) {
  // A production installation with devDependencies omitted has no Vite module.
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    server: { middlewareMode: true, hmr: { server } },
  });
  server.on('request', vite.middlewares);
  server.once('close', () => { void vite.close(); });
} else server.on('request', serve);

const ws = new WebSocketServer({ noServer: true, maxPayload: MESSAGE_BYTES });
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws') {
    if (!dev || req.headers['sec-websocket-protocol'] !== 'vite-hmr') socket.destroy();
    return;
  }
  ws.handleUpgrade(req, socket, head, client => ws.emit('connection', client, req));
});
const now = () => performance.now() / 1000;
const waiting = new WeakSet<WebSocket>();
ws.on('connection', socket => {
  const peer = new Peer(msg => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 1024 * 1024) socket.terminate();
    else socket.send(JSON.stringify(msg));
  });
  socket.on('message', (data, binary) => {
    if (binary) socket.close(1003, 'Text messages only');
    else rooms.receive(peer, data.toString(), now());
  });
  socket.on('pong', () => waiting.delete(socket));
  socket.on('error', () => socket.terminate());
  socket.once('close', () => rooms.disconnect(peer, now()));
});
const heartbeat = setInterval(() => {
  for (const socket of ws.clients) {
    if (waiting.has(socket)) socket.terminate();
    else {
      waiting.add(socket);
      socket.ping();
    }
  }
}, 15000);
const simulation = setInterval(() => rooms.tick(now()), 1000 / SNAPSHOT_HZ);
server.once('close', () => {
  clearInterval(simulation);
  clearInterval(heartbeat);
  ws.close();
});
server.listen(port, '0.0.0.0', () => {
  const address = server.address();
  if (!address || typeof address === 'string') return;
  console.log(`Candlefen local: http://localhost:${address.port}/`);
  for (const entries of Object.values(networkInterfaces())) {
    for (const ip of entries ?? []) {
      if (ip.family === 'IPv4' && !ip.internal) console.log(`Candlefen LAN: http://${ip.address}:${address.port}/`);
    }
  }
});
