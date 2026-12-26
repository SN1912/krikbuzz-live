// Usage: npm run loadtest -- https://your-app.onrender.com [clients] [seconds]
import { WebSocket } from 'ws';

const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const n = Number(process.argv[3] || 50);
const seconds = Number(process.argv[4] || 30);
const wsUrl = base.replace(/^http/, 'ws');

const arrivals = new Map(); // seq -> arrival time at each client
const clients = Array.from({ length: n }, () => {
  const c = { last: null, gaps: 0 };
  c.ws = new WebSocket(`${wsUrl}/ws?matchId=demo`);
  c.ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type !== 'ball') return;
    if (c.last !== null && m.seq !== c.last + 1) c.gaps++;
    c.last = m.seq;
    if (!arrivals.has(m.seq)) arrivals.set(m.seq, []);
    arrivals.get(m.seq).push(Date.now());
  });
  c.ws.on('error', (e) => console.error(e.message));
  return c;
});

setTimeout(() => {
  const complete = [...arrivals.values()].slice(1, -1);
  const spread = complete.map((t) => Math.max(...t) - Math.min(...t));
  const missing = complete.filter((t) => t.length !== n).length;
  const gaps = clients.reduce((a, c) => a + c.gaps, 0);
  console.log(`clients=${n} balls=${complete.length} incomplete=${missing} gaps=${gaps} worstSpreadMs=${Math.max(0, ...spread)}`);
  clients.forEach((c) => c.ws.close());
  process.exitCode = complete.length && !missing && !gaps && Math.max(...spread) < 1000 ? 0 : 1;
}, seconds * 1000);
