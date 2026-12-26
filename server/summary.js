import { isGrounded } from './commentary.js';

/** Three highlights computed from stored balls; the model only rewrites them as a paragraph. */
export function highlights(balls) {
  const top = (key, value) => {
    const m = new Map();
    for (const b of balls) m.set(b[key], (m.get(b[key]) || 0) + value(b));
    return [...m].sort((a, b) => b[1] - a[1])[0];
  };
  const [batter, runs] = top('striker', (b) => b.runsBat);
  const [bowler, wkts] = top('bowler', (b) => (b.wicket ? 1 : 0));
  const [over, overRuns] = top('over', (b) => b.runs);
  return [
    `${batter} top-scored with ${runs} runs.`,
    wkts ? `${bowler} took the most wickets: ${wkts}.` : 'No wickets fell.',
    `Over ${over} was the biggest, with ${overRuns} runs.`,
  ];
}

export function createSummariser({ db, hub, llm, getBalls }) {
  return async function summarise(last) {
    const balls = (await getBalls()).filter((b) => b.cycle === last.cycle && b.innings === last.innings);
    if (!balls.length) return;
    const points = highlights(balls);
    const head = `${last.battingTeam} finished on ${last.score.runs}/${last.score.wickets} in ${last.score.overs} overs.`;
    const facts = { head, points };
    const text = llm.enabled
      ? await llm.complete('Write a two-sentence cricket innings summary using only these facts. Add no other numbers or claims.', JSON.stringify(facts))
      : null;
    const clean = text?.replace(/\s+/g, ' ');
    const summary = isGrounded(clean, facts) ? clean : head;
    await db.query(
      'INSERT INTO summaries (match_id, cycle, innings, summary, highlights) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',
      ['demo', last.cycle, last.innings, summary, JSON.stringify(points)],
    );
    hub.broadcast('demo', { type: 'summary', innings: last.innings, summary, highlights: points });
  };
}
