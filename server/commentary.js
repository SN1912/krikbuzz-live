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

export function createCommentator(cfg, llm) {
  const budget = createLimiter(cfg.commentaryPerMinute, 60000);
  return async function line(ball, viewers) {
    const fallback = templateLine(ball);
    if (!llm.enabled || !viewers || !budget('commentary')) return fallback;
    const facts = ballFacts(ball);
    const text = await llm.complete(
      'You are a cricket commentator. Write exactly one short, lively sentence about this delivery. Use only the facts in the JSON. Never add statistics, history, or numbers that are not there.',
      JSON.stringify(facts),
      { timeoutMs: 10000 }, // runs in the background, so a slow reply never delays the score
    );
    const clean = text?.replace(/^["']|["']$/g, '');
    return isGrounded(clean, facts) ? clean : fallback;
  };
}
