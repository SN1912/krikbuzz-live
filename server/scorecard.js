// Batting and bowling tables, computed from stored balls.
import { oversText } from './engine.js';

export function scorecard(balls) {
  const innings = new Map();
  for (const b of balls) {
    if (!innings.has(b.innings)) innings.set(b.innings, { number: b.innings, team: b.battingTeam, batters: new Map(), bowlers: new Map(), extras: 0 });
    const inn = innings.get(b.innings);
    const bat = inn.batters.get(b.striker) || { name: b.striker, runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
    bat.runs += b.runsBat;
    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.runsBat === 4) bat.fours += 1;
    if (b.runsBat === 6) bat.sixes += 1;
    if (b.wicket) bat.out = `${b.dismissal} (${b.bowler})`;
    inn.batters.set(b.striker, bat);
    const bowl = inn.bowlers.get(b.bowler) || { name: b.bowler, legal: 0, runs: 0, wickets: 0 };
    if (b.legal) bowl.legal += 1;
    if (b.extraType !== 'legbye') bowl.runs += b.runs; // leg byes are not charged to the bowler
    if (b.wicket) bowl.wickets += 1;
    inn.bowlers.set(b.bowler, bowl);
    inn.extras += b.extras;
    Object.assign(inn, { runs: b.score.runs, wickets: b.score.wickets, overs: b.score.overs });
  }
  return [...innings.values()].map((i) => ({
    ...i,
    batters: [...i.batters.values()],
    bowlers: [...i.bowlers.values()].map(({ legal, ...r }) => ({ ...r, overs: oversText(legal) })),
  }));
}
