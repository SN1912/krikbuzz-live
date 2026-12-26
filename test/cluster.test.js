import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

const redisUrl = process.env.TEST_REDIS_URL;
const databaseUrl = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/krikbuzz_test';
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('two instances share balls and rate limits through Redis', { skip: !redisUrl }, async () => {
  const cfg = loadConfig({ databaseUrl, redisUrl, autoSimulate: false, groqKey: '', geminiKey: '' });
  const [a, b] = [await createApp(cfg), await createApp(cfg)];
  const [portA, portB] = [await a.listen(0), await b.listen(0)];
  const seqs = [];
  const ws = new WebSocket(`ws://127.0.0.1:${portB}/ws?matchId=demo&since=${a.match.snapshot().seq}`);
  ws.on('message', (m) => { const msg = JSON.parse(m); if (msg.type === 'ball') seqs.push(msg.seq); });
  await new Promise((ok) => ws.on('open', ok));
  try {
    const start = a.match.snapshot().seq;
    for (let i = 0; i < 3; i++) await a.match.step();
    await b.match.step(); // the other instance continues from the same state
    await pause(300);
    assert.deepEqual(seqs, [1, 2, 3, 4].map((n) => start + n));
    assert.equal(b.match.snapshot().seq, start + 4);

    const signup = await fetch(`http://127.0.0.1:${portA}/api/auth/signup`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: `c${Date.now()}@test.dev`, password: 'secret123', name: 'C' }),
    }).then((r) => r.json());
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const res = await fetch(`http://127.0.0.1:${i % 2 ? portB : portA}/api/matches/demo/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${signup.token}` },
        body: JSON.stringify({ text: 'nice shot' }),
      });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429]);
  } finally {
    ws.close();
    await a.close();
    await b.close();
  }
});
