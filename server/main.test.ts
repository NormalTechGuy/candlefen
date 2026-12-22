import { spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { ServerMsg } from '../shared/protocol.ts';

test('one production origin rejects traversal and starts a real websocket game with bots', async ({ signal }) => {
  const app = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./main.ts', import.meta.url))], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, PORT: '0', CANDLEFEN_SPEED: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = once(app, 'close');
  let socket: WebSocket | undefined;
  const stop = () => app.kill();
  signal.addEventListener('abort', stop, { once: true });
  try {
    let port: string | undefined;
    for await (const line of createInterface({ input: app.stdout })) {
      port = /localhost:(\d+)/.exec(line)?.[1];
      if (port) break;
    }
    expect(port).toBeDefined();
    const host = `127.0.0.1:${port}`;
    const response = await fetch(`http://${host}/%2e%2e%2fpackage.json`, { signal });
    expect(response.status).toBe(400);
    socket = new WebSocket(`ws://${host}/ws`);
    await once(socket, 'open', { signal });
    const incoming = on(socket, 'message', { signal });
    socket.send(JSON.stringify({ t: 'join', name: 'Rush', room: '' }));
    let id: string | undefined;
    for await (const [raw] of incoming) {
      const msg = JSON.parse(String(raw)) as ServerMsg;
      if (msg.t === 'welcome') {
        id = msg.id;
        socket.send(JSON.stringify({ t: 'start' }));
      } else if (msg.t === 'view' && msg.phase === 'day') {
        expect(msg.players.filter(p => p.bot)).toHaveLength(4);
        expect(msg.self.id).toBe(id);
        expect(msg.self.errand).not.toBeNull();
        return;
      } else if (msg.t === 'error') throw new Error(msg.text);
    }
    throw new Error('Disconnected before day');
  } finally {
    signal.removeEventListener('abort', stop);
    socket?.terminate();
    app.kill();
    await closed;
  }
}, 8000);
