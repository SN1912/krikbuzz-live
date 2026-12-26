// WebSocket fan-out with gap-free replay.
import { WebSocketServer, WebSocket } from 'ws';

const MAX_BUFFERED = 8 * 1024 * 1024;

export function createHub() {
  const rooms = new Map();
  let wss;

  const sendRaw = (ws, data) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    // A client that cannot keep up is dropped; it reconnects with its last seq and loses nothing.
    if (ws.bufferedAmount > MAX_BUFFERED) return ws.terminate();
    ws.send(data);
  };

  function broadcast(matchId, message) {
    const data = JSON.stringify(message); // serialise once for everyone
    for (const c of rooms.get(matchId) || []) {
      if (c.pending) c.pending.push([message, data]);
      else sendRaw(c.ws, data);
    }
  }

  function attach(server, { hasMatch, replay }) {
    wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });
    wss.on('connection', async (ws, req) => {
      const url = new URL(req.url, 'http://x');
      const matchId = url.searchParams.get('matchId');
      if (!hasMatch(matchId)) return ws.close(1008, 'unknown match');
      const raw = url.searchParams.get('since');
      const since = raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;

      // Join the room BEFORE reading history, holding live messages, so no ball can fall in between.
      const client = { ws, pending: since === null ? null : [] };
      if (!rooms.has(matchId)) rooms.set(matchId, new Set());
      rooms.get(matchId).add(client);
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      ws.on('error', () => {});
      ws.on('close', () => rooms.get(matchId)?.delete(client));
      if (since === null) return;

      try {
        let lastSent = since;
        for (const ball of await replay(since)) {
          sendRaw(ws, JSON.stringify({ type: 'ball', ...ball }));
          lastSent = ball.seq;
        }
        for (const [msg, data] of client.pending) {
          if (msg.type !== 'ball' || msg.seq > lastSent) sendRaw(ws, data);
        }
        client.pending = null;
      } catch (e) {
        console.error('replay failed', e.message);
        ws.close(1011, 'replay failed');
      }
    });

    const beat = setInterval(() => {
      for (const ws of wss.clients) {
        if (!ws.alive) { ws.terminate(); continue; }
        ws.alive = false;
        ws.ping();
      }
    }, 30000);
    wss.on('close', () => clearInterval(beat));
  }

  return {
    attach, broadcast,
    count: (id) => rooms.get(id)?.size || 0,
    close: () => { for (const ws of wss?.clients || []) ws.terminate(); wss?.close(); },
  };
}
