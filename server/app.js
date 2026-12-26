import express from 'express';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createDb } from './db.js';
import { createHub } from './hub.js';
import { createCluster } from './cluster.js';
import { createLlm } from './llm.js';
import { createCommentator } from './commentary.js';
import { createSummariser } from './summary.js';
import { createMatch } from './match.js';
import { createLimiter } from './limits.js';
import { isAbusive } from './moderation.js';
import { classify, answer } from './ask.js';
import { scorecard } from './scorecard.js';
import { createPush, isPushEndpoint } from './push.js';

const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role });
const fail = (status, message) => Object.assign(new Error(message), { status });
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

export async function createApp(cfg) {
  const db = await createDb(cfg.databaseUrl);
  const cluster = createCluster(cfg.redisUrl);
  const hub = createHub(cluster);
  const llm = createLlm(cfg);
  let match;
  const summarise = createSummariser({ db, hub, llm, getBalls: () => match.cycleBalls() });
  const push = await createPush(db, cfg.adminEmail ? `mailto:${cfg.adminEmail}` : undefined);
  match = await createMatch({ db, cfg, hub, commentator: createCommentator(cfg, llm), summarise, push, cluster });
  await cluster?.subscribe(({ matchId, message, sync }) => {
    if (sync) match.adopt(sync);
    hub.deliver(matchId, message);
  });

  if (cfg.adminEmail && cfg.adminPassword) {
    await db.query(
      `INSERT INTO users (email,name,password_hash,role) VALUES ($1,'Admin',$2,'admin')
       ON CONFLICT (email) DO UPDATE SET role='admin', password_hash=EXCLUDED.password_hash`,
      [cfg.adminEmail.toLowerCase(), await bcrypt.hash(cfg.adminPassword, 10)],
    );
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10kb' }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY' });
    next();
  });

  const sign = (u) => ({ token: jwt.sign({ sub: String(u.id) }, cfg.jwtSecret, { expiresIn: '7d' }), user: publicUser(u) });
  const auth = wrap(async (req, res) => {
    const token = req.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
    let id;
    try { id = Number(jwt.verify(token, cfg.jwtSecret).sub); } catch { throw fail(401, 'Please log in'); }
    // The role is read from the database on every request, never trusted from the client.
    const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [id]);
    if (!rows[0]) throw fail(401, 'Please log in');
    req.user = rows[0];
    req.next();
  });
  const requireAuth = (req, res, next) => { req.next = next; auth(req, res, next); };
  const requireAdmin = (req, res, next) => (req.user.role === 'admin' ? next() : next(fail(403, 'Admin only')));
  const requireMatch = (req, res, next) => (req.params.id === match.id ? next() : next(fail(404, 'Match not found')));

  let cardCache = null;
  const limiter = (name, max, ms) => (cluster ? cluster.limiter(name, max, ms) : createLimiter(max, ms));
  const loginLimit = limiter('login', 20, 60000);
  const chatLimit = limiter('chat', 5, 10000);
  const askLimit = limiter('ask', 10, 60000);

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.post('/api/auth/signup', wrap(async (req, res) => {
    const { email, password, name } = req.body || {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw fail(400, 'Enter a valid email');
    if (typeof password !== 'string' || password.length < 6 || password.length > 72) throw fail(400, 'Password must be 6 to 72 characters');
    if (typeof name !== 'string' || !name.trim() || name.length > 50) throw fail(400, 'Enter your name (up to 50 characters)');
    const { rows } = await db.query(
      'INSERT INTO users (email,name,password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING *',
      [email.toLowerCase(), name.trim(), await bcrypt.hash(password, 10)],
    );
    if (!rows[0]) throw fail(409, 'That email is already registered');
    res.status(201).json(sign(rows[0]));
  }));

  app.post('/api/auth/login', wrap(async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') throw fail(400, 'Email and password are required');
    if (!(await loginLimit(`${req.ip}:${email.toLowerCase()}`))) throw fail(429, 'Too many attempts, try again in a minute');
    const { rows } = await db.query('SELECT * FROM users WHERE email=$1', [email.toLowerCase()]);
    if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) throw fail(401, 'Wrong email or password');
    res.json(sign(rows[0]));
  }));

  app.get('/api/matches', (req, res) => res.json({ matches: [match.snapshot()] }));
  app.get('/api/matches/:id', requireMatch, (req, res) => res.json(match.snapshot()));

  app.get('/api/matches/:id/balls', requireMatch, wrap(async (req, res) => {
    const since = Number(req.query.since ?? 0);
    if (!Number.isInteger(since) || since < 0) throw fail(400, 'since must be a whole number');
    res.json({ balls: await match.balls(since) });
  }));

  app.post('/api/matches/:id/predictions', requireMatch, requireAuth, wrap(async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (![1, 2].includes(innings) || !Number.isInteger(over) || over < 1 || over > 20) throw fail(400, 'innings must be 1 or 2 and over 1 to 20');
    if (!['0-5', '6-10', '11+'].includes(bucket)) throw fail(400, 'bucket must be 0-5, 6-10 or 11+');
    await match.sync();
    const open = match.nextOver(); // checked against live server state: this is the lock
    if (innings !== open.innings || over !== open.over) {
      throw fail(409, `Predictions are open only for innings ${open.innings}, over ${open.over}`);
    }
    const { rows } = await db.query(
      `INSERT INTO predictions (match_id,user_id,cycle,innings,over_no,bucket) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT DO NOTHING RETURNING id`,
      [match.id, req.user.id, open.cycle, innings, over, bucket],
    );
    if (!rows[0]) throw fail(409, 'You have already predicted this over');
    res.status(201).json({ id: rows[0].id, innings, over, bucket });
  }));

  app.get('/api/matches/:id/predictions/mine', requireMatch, requireAuth, wrap(async (req, res) => {
    const { rows } = await db.query(
      'SELECT innings, over_no AS over, bucket, points, runs FROM predictions WHERE match_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 10',
      [match.id, req.user.id],
    );
    res.json({ predictions: rows });
  }));

  app.get('/api/matches/:id/leaderboard', requireMatch, wrap(async (req, res) => {
    res.json({ leaderboard: await match.leaderboard() });
  }));

  app.get('/api/matches/:id/chat', requireMatch, wrap(async (req, res) => {
    const { rows } = await db.query(
      `SELECT c.id, u.name, c.text, c.created_at AS "createdAt" FROM chat_messages c JOIN users u ON u.id=c.user_id
        WHERE c.match_id=$1 ORDER BY c.id DESC LIMIT 50`, [match.id]);
    res.json({ messages: rows.reverse() });
  }));

  app.post('/api/matches/:id/chat', requireMatch, requireAuth, wrap(async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 300) throw fail(400, 'Message must be 1 to 300 characters');
    if (!(await chatLimit(req.user.id))) throw fail(429, 'Slow down: 5 messages per 10 seconds');
    if (await isAbusive(text, llm)) throw fail(422, 'Message blocked by moderation');
    const { rows } = await db.query(
      'INSERT INTO chat_messages (match_id,user_id,text) VALUES ($1,$2,$3) RETURNING id, created_at AS "createdAt"',
      [match.id, req.user.id, text],
    );
    const message = { ...rows[0], name: req.user.name, text };
    hub.broadcast(match.id, { type: 'chat', ...message });
    res.status(201).json(message);
  }));

  app.post('/api/matches/:id/ask', requireMatch, requireAuth, wrap(async (req, res) => {
    const q = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!q || q.length > 200) throw fail(400, 'Question must be 1 to 200 characters');
    if (!(await askLimit(req.user.id))) throw fail(429, 'Too many questions, try again shortly');
    const intent = await classify(q, llm);
    res.json({ answer: answer(intent, await match.cycleBalls()) });
  }));

  app.get('/api/matches/:id/summaries', requireMatch, wrap(async (req, res) => {
    const { rows } = await db.query(
      'SELECT cycle, innings, summary, highlights FROM summaries WHERE match_id=$1 ORDER BY cycle DESC, innings DESC LIMIT 2', [match.id]);
    res.json({ summaries: rows });
  }));

  app.get('/api/matches/:id/scorecard', requireMatch, wrap(async (req, res) => {
    const { seq } = match.snapshot();
    // Every fan asks for the same table, so build it once per ball.
    if (cardCache?.seq !== seq) cardCache = { seq, data: match.cycleBalls().then(scorecard) };
    const innings = await cardCache.data.catch((e) => { cardCache = null; throw e; });
    res.json({ savedAt: new Date().toISOString(), innings });
  }));

  app.get('/api/push/key', (req, res) => res.json({ publicKey: push.publicKey }));
  app.post('/api/push/subscribe', requireAuth, wrap(async (req, res) => {
    const sub = req.body?.subscription;
    if (!isPushEndpoint(sub?.endpoint) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') {
      throw fail(400, 'Invalid subscription');
    }
    await push.subscribe(req.user.id, sub);
    res.status(201).json({ ok: true });
  }));
  app.post('/api/push/unsubscribe', requireAuth, wrap(async (req, res) => {
    await push.unsubscribe(req.user.id, String(req.body?.endpoint || ''));
    res.json({ ok: true });
  }));

  app.post('/api/matches/:id/simulate', requireMatch, requireAuth, requireAdmin, wrap(async (req, res) => {
    const count = Number(req.body?.count ?? 1);
    if (!Number.isInteger(count) || count < 1 || count > 36) throw fail(400, 'count must be 1 to 36');
    const balls = [];
    for (let i = 0; i < count; i++) balls.push(await match.step());
    res.json({ balls });
  }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  const dist = fileURLToPath(new URL('../client/dist', import.meta.url));
  if (existsSync(dist)) app.use(express.static(dist));
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong' : err.message });
  });

  const server = http.createServer(app);
  hub.attach(server, { hasMatch: (id) => id === match.id, replay: (since) => match.balls(since) });

  return {
    server, match, db, hub,
    listen: (port) => new Promise((ok) => server.listen(port, () => { match.start(); ok(server.address().port); })),
    async close() {
      await match.stop();
      hub.close();
      await new Promise((ok) => server.close(ok));
      await cluster?.close();
      await db.end();
    },
  };
}
