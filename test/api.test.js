import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { loadConfig } from '../server/config.js';
import { createApp } from '../server/app.js';

const url = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/krikbuzz_test';
let app, base, port;

const call = async (path, { token, body } = {}) => {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

test.before(async () => {
  app = await createApp(loadConfig({
    databaseUrl: url, autoSimulate: false, adminEmail: 'admin@test.dev', adminPassword: 'admin-pass',
    groqKey: '', geminiKey: '',
  }));
  await app.db.query('TRUNCATE users, balls, match_state, predictions, chat_messages, summaries RESTART IDENTITY CASCADE');
  await app.close();
  app = await createApp(loadConfig({
    databaseUrl: url, autoSimulate: false, adminEmail: 'admin@test.dev', adminPassword: 'admin-pass',
    groqKey: '', geminiKey: '',
  }));
  port = await app.listen(0);
  base = `http://127.0.0.1:${port}`;
});
test.after(() => app.close());

let fan, admin;
const signup = (email) => call('/api/auth/signup', { body: { email, password: 'secret123', name: 'Fan' } });

test('health', async () => assert.deepEqual((await call('/api/health')).body, { status: 'ok' }));

test('auth and roles', async () => {
  fan = (await signup('fan@test.dev')).body.token;
  assert.ok(fan);
  assert.equal((await signup('fan@test.dev')).status, 409);
  admin = (await call('/api/auth/login', { body: { email: 'admin@test.dev', password: 'admin-pass' } })).body.token;
  assert.equal((await call('/api/matches/demo/simulate', { body: {} })).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', { token: fan, body: {} })).status, 403);
  assert.equal((await call('/api/matches/demo/simulate', { token: admin, body: {} })).status, 200);
});

test('predictions: one per over, locked once started, scored after the over', async () => {
  const locked = await call('/api/matches/demo/predictions', { token: fan, body: { innings: 1, over: 1, bucket: '6-10' } });
  assert.equal(locked.status, 409);
  const open = { innings: 1, over: 2, bucket: '6-10' };
  assert.equal((await call('/api/matches/demo/predictions', { token: fan, body: open })).status, 201);
  assert.equal((await call('/api/matches/demo/predictions', { token: fan, body: open })).status, 409);
  await call('/api/matches/demo/simulate', { token: admin, body: { count: 30 } });
  await app.match.settle();
  const board = (await call('/api/matches/demo/leaderboard')).body.leaderboard;
  assert.equal(board[0].scored, 1);
});

test('chat: moderation 422, rate limit 429', async () => {
  const send = (text) => call('/api/matches/demo/chat', { token: fan, body: { text } });
  assert.equal((await send('you idiot')).status, 422);
  for (let i = 0; i < 4; i++) assert.equal((await send('nice shot')).status, 201);
  assert.equal((await send('one more')).status, 429);
});

test('balls since seq, and ask', async () => {
  const { balls } = (await call('/api/matches/demo/balls?since=5')).body;
  assert.equal(balls[0].seq, 6);
  assert.ok(balls.every((b, i) => b.seq === 6 + i));
  assert.match((await call('/api/matches/demo/ask', { token: fan, body: { question: 'What is the score?' } })).body.answer, /overs/);
});

test('websocket replays missed balls in order, then live ones, without gaps', async () => {
  const seqs = [];
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=3`);
  ws.on('message', (m) => { const msg = JSON.parse(m); if (msg.type === 'ball') seqs.push(msg.seq); });
  const live = new Promise((ok) => ws.on('open', ok)).then(async () => {
    for (let i = 0; i < 10; i++) await app.match.step();
  });
  await live;
  await new Promise((ok) => setTimeout(ok, 300));
  ws.close();
  assert.equal(seqs[0], 4);
  assert.ok(seqs.every((s, i) => s === 4 + i), seqs.join());
  assert.equal(seqs.at(-1), app.match.snapshot().seq);
});

test('scorecard adds up to the live score', async () => {
  const { innings } = (await call('/api/matches/demo/scorecard')).body;
  const current = innings.at(-1);
  assert.equal(current.batters.reduce((a, b) => a + b.runs, 0) + current.extras, current.runs);
});

test('push accepts only real push services', async () => {
  const subscribe = (endpoint) => call('/api/push/subscribe', { token: fan, body: { subscription: { endpoint, keys: { p256dh: 'a', auth: 'b' } } } });
  assert.equal((await subscribe('https://169.254.169.254/latest')).status, 400);
  assert.equal((await subscribe('https://fcm.googleapis.com/fcm/send/abc')).status, 201);
  assert.ok((await call('/api/push/key')).body.publicKey);
});
