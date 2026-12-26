// The live match: ticks the simulator, persists each ball, then broadcasts it.
import { MATCH_ID, TEAMS, applyDelivery, newMatch, nextOver, randomDelivery, scorePrediction, bowlerFor, oversText, runRate } from './engine.js';
import { templateLine } from './commentary.js';

export async function createMatch({ db, cfg, hub, commentator, summarise, push, cluster = null }) {
  let state = newMatch();
  let seq = 0;
  let timer = null;
  let stopped = false;
  let queue = Promise.resolve();
  const background = new Set();
  const later = (p) => {
    const job = p.catch((e) => console.error('background', e.message)).finally(() => background.delete(job));
    background.add(job);
  };

  async function load() {
    const { rows } = await db.query('SELECT seq, state FROM match_state WHERE match_id=$1', [MATCH_ID]);
    if (rows[0]) ({ seq, state } = rows[0]);
  }
  await load();
  // Followers keep their copy of the match current from the leader's messages or the database.
  const adopt = (sync) => { if (sync.seq > seq) ({ seq, state } = sync); };
  let leading = !cluster;

  async function leaderboard() {
    const { rows } = await db.query(
      `SELECT u.id AS "userId", u.name, COALESCE(SUM(p.points),0)::int AS points,
              COUNT(p.points)::int AS scored
         FROM predictions p JOIN users u ON u.id=p.user_id
        WHERE p.match_id=$1 GROUP BY u.id, u.name ORDER BY points DESC, scored ASC, u.id LIMIT 50`,
      [MATCH_ID],
    );
    return rows.map((r, i) => ({ rank: i + 1, ...r }));
  }

  async function scoreOver(b) {
    const { rows } = await db.query(
      'SELECT id, bucket FROM predictions WHERE match_id=$1 AND cycle=$2 AND innings=$3 AND over_no=$4 AND points IS NULL',
      [MATCH_ID, b.cycle, b.innings, b.over],
    );
    if (!rows.length) return;
    await db.query(
      `UPDATE predictions p SET points=v.points, runs=$3 FROM unnest($1::int[], $2::int[]) AS v(id, points)
        WHERE p.id=v.id AND p.points IS NULL`,
      [rows.map((r) => r.id), rows.map((r) => scorePrediction(r.bucket, b.overRuns)), b.overRuns],
    );
    hub.broadcast(MATCH_ID, { type: 'leaderboard', leaderboard: await leaderboard() });
  }

  async function comment(ball) {
    const viewers = hub.count(MATCH_ID) || (cluster && (await cluster.watched()) ? 1 : 0);
    const text = await commentator(ball, viewers);
    await db.query('UPDATE balls SET commentary=$3 WHERE match_id=$1 AND seq=$2', [MATCH_ID, ball.seq, text]);
    hub.broadcast(MATCH_ID, { type: 'commentary', seq: ball.seq, commentary: text });
  }

  async function bowl(delivery = randomDelivery()) {
    const next = applyDelivery(state, delivery);
    const ball = { seq: seq + 1, ...next.ball };
    // One statement, so the ball and the match state are saved together or not at all.
    await db.query(
      `WITH b AS (INSERT INTO balls (match_id, seq, cycle, innings, over_no, data) VALUES ($1,$2,$3,$4,$5,$6))
       INSERT INTO match_state (match_id, seq, state) VALUES ($1,$2,$7)
       ON CONFLICT (match_id) DO UPDATE SET seq=EXCLUDED.seq, state=EXCLUDED.state`,
      [MATCH_ID, ball.seq, ball.cycle, ball.innings, ball.over, ball, next.state],
    );
    state = next.state;
    seq = ball.seq;
    hub.broadcast(MATCH_ID, { type: 'ball', ...ball, commentary: null }, { seq, state });
    later(comment(ball));
    if (ball.overEnd) later(scoreOver(ball));
    if (ball.wicket) later(push.wicket(ball));
    if (ball.inningsEnd) later(summarise(ball));
    if (seq % 500 === 0) later(db.query('DELETE FROM balls WHERE match_id=$1 AND seq <= $2', [MATCH_ID, seq - cfg.ballRetention]));
    return ball;
  }

  // Ticks and admin simulate calls share one queue so two balls are never built from the same state.
  const step = (delivery) => {
    const run = queue.then(async () => {
      if (!leading) await load();
      try { return await bowl(delivery); } catch (e) {
        if (e.code !== '23505') throw e; // another instance bowled this seq first
        await load();
        return bowl(delivery);
      }
    });
    queue = run.catch(() => {});
    return run;
  };

  function schedule() {
    if (stopped || !cfg.autoSimulate) return;
    timer = setTimeout(async () => {
      try {
        const lead = !cluster || (await cluster.lead(cfg.ballIntervalMs * 3));
        if (lead && !leading) await load();
        leading = lead;
        if (lead) await step();
      } catch (e) {
        console.error('tick failed', e.message);
        await load().catch(() => {});
      }
      schedule();
    }, cfg.ballIntervalMs);
  }

  const balls = async (since = 0) => {
    const { rows } = await db.query(
      'SELECT data, commentary, created_at FROM balls WHERE match_id=$1 AND seq>$2 ORDER BY seq',
      [MATCH_ID, since],
    );
    // jsonb does not keep key order, so put seq back first. Old rows without commentary get the template.
    return rows.map((r) => ({ seq: r.data.seq, ...r.data, commentary: r.commentary ?? templateLine(r.data), createdAt: r.created_at }));
  };

  const cycleBalls = async () => {
    const { rows } = await db.query('SELECT data FROM balls WHERE match_id=$1 AND cycle=$2 ORDER BY seq', [MATCH_ID, state.cycle]);
    return rows.map((r) => r.data);
  };

  function snapshot() {
    const { inn } = state;
    const team = TEAMS[inn.batting];
    return {
      id: MATCH_ID, title: `${TEAMS[0].name} vs ${TEAMS[1].name}`, format: 'T20', status: 'live',
      teams: TEAMS.map((t) => t.name), seq, cycle: state.cycle, innings: inn.number, battingTeam: team.name,
      score: {
        runs: inn.runs, wickets: inn.wickets, legalBalls: inn.legalBalls, overs: oversText(inn.legalBalls),
        runRate: runRate(inn.runs, inn.legalBalls), target: state.target,
      },
      striker: team.players[inn.striker], nonStriker: team.players[inn.nonStriker], bowler: bowlerFor(inn),
      result: state.result, nextOver: nextOver(state),
    };
  }

  return {
    id: MATCH_ID, adopt, sync: async () => { if (!leading) await load(); }, balls, cycleBalls, snapshot, leaderboard, step,
    nextOver: () => nextOver(state),
    start: schedule,
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await queue;
      await Promise.all(background);
    },
    settle: () => Promise.all(background),
  };
}
