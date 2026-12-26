import { createLimiter } from './limits.js';

export function templateLine(b) {
  const who = `${b.bowler} to ${b.striker}`;
  if (b.wicket) return `${who}: OUT, ${b.dismissal}! ${b.battingTeam} lose a wicket.`;
  if (b.extraType === 'wide') return `${who}: wide, one extra.`;
  if (b.extraType === 'noball') return `${who}: no-ball, ${b.runs} run${b.runs === 1 ? '' : 's'} from it.`;
  if (b.extraType === 'legbye') return `${who}: off the pads, a leg bye.`;
  if (b.runsBat === 6) return `${who}: SIX! That is all the way over the rope.`;
  if (b.runsBat === 4) return `${who}: FOUR! Beats the field to the boundary.`;
  if (b.runsBat === 0) return `${who}: no run, tidy delivery.`;
  return `${who}: ${b.runsBat} run${b.runsBat === 1 ? '' : 's'}.`;
}

const ballFacts = (b) => ({
  bowler: b.bowler, batter: b.striker, runsOffBat: b.runsBat, extras: b.extras, extraType: b.extraType,
  wicket: b.wicket, dismissal: b.dismissal, over: b.over, ball: b.ball,
  teamScore: `${b.score.runs}/${b.score.wickets}`,
});

/** Rejects a model line that mentions any number (digits or words) not supported by the ball. */
export function isGrounded(line, facts) {
  if (!line || line.length > 180 || line.includes('\n')) return false;
  const allowed = new Set((JSON.stringify(facts).match(/\d+/g) || []));
  if ((line.match(/\d+/g) || []).some((n) => !allowed.has(n))) return false;
  // Claims that one ball cannot support.
  return !/\b(hundred|century|fifty|half[- ]century|hat[- ]?trick|record|career|season|twice|thrice|consecutive|another|again)\b/i.test(line);
}

const BATCH_WAIT_MS = 6000;
const BATCH_SIZE = 4;

const parseList = (text) => {
  try {
    const list = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
};

/**
 * Every watched ball gets its own AI line. A few balls share one request, which keeps the
 * number of calls inside free-tier limits. Anything missing or ungrounded uses the template.
 */
export function createCommentator(cfg, llm) {
  const budget = createLimiter(cfg.commentaryPerMinute, 60000);
  let batch = [];
  let timer = null;

  async function flush() {
    clearTimeout(timer);
    timer = null;
    const jobs = batch;
    batch = [];
    if (!jobs.length) return;
    let lines = [];
    if (budget('commentary')) {
      const text = await llm.complete(
        'You are a cricket commentator. The input is a JSON array of deliveries. Reply with only a JSON array of strings: one short, lively sentence for each delivery, in the same order. Use only the facts of that delivery. Never add statistics, history, or numbers that are not there.',
        JSON.stringify(jobs.map((j) => j.facts)),
        { timeoutMs: 10000, maxTokens: 900 },
      );
      if (text) lines = parseList(text);
    }
    jobs.forEach((j, i) => {
      const line = typeof lines[i] === 'string' ? lines[i].trim() : '';
      j.done(isGrounded(line, j.facts) ? line : j.fallback);
    });
  }

  return function line(ball, viewers) {
    const fallback = templateLine(ball);
    if (!llm.enabled || !viewers) return Promise.resolve(fallback);
    return new Promise((done) => {
      batch.push({ facts: ballFacts(ball), fallback, done });
      if (batch.length >= BATCH_SIZE) flush();
      else timer ??= setTimeout(flush, BATCH_WAIT_MS);
    });
  };
}
