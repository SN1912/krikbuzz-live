// Pure cricket rules: no I/O, so every rule here is unit-testable.
export const OVERS = 20;
export const MATCH_ID = 'demo';

export const TEAMS = [
  { name: 'Kolkata Kites', players: ['Arjun Sen', 'Rohit Das', 'Vikram Rao', 'Sameer Khan', 'Nikhil Bose', 'Imran Ali', 'Karan Mehta', 'Dev Patil', 'Sohail Mirza', 'Aman Gill', 'Ravi Nair'] },
  { name: 'Mumbai Mariners', players: ['Aditya Shah', 'Farhan Qureshi', 'Manish Iyer', 'Yash Kulkarni', 'Harpreet Singh', 'Joel Thomas', 'Kunal Joshi', 'Naveen Reddy', 'Ishan Verma', 'Tarun Pillai', 'Zaid Ansari'] },
];

const newInnings = (number, batting) => ({
  number, batting, runs: 0, wickets: 0, legalBalls: 0,
  striker: 0, nonStriker: 1, nextBatter: 2, deliveriesInOver: 0, overRuns: 0,
});

export const newMatch = (cycle = 1) => ({ cycle, target: null, result: null, finished: false, inn: newInnings(1, 0) });

export const overNumber = (inn) => Math.floor(inn.legalBalls / 6) + 1;
export const oversText = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;
export const runRate = (runs, legal) => (legal ? Number(((runs * 6) / legal).toFixed(2)) : 0);
// Bowlers are players 7-11 of the fielding side, one per over in rotation.
export const bowlerFor = (inn) => TEAMS[1 - inn.batting].players[6 + ((overNumber(inn) - 1) % 5)];

export function randomDelivery(rng = Math.random) {
  const r = rng();
  if (r < 0.04) return { extraType: 'wide', runsBat: 0, extras: 1, wicket: false };
  if (r < 0.055) return { extraType: 'noball', runsBat: [0, 1, 4][Math.floor(rng() * 3)], extras: 1, wicket: false };
  if (r < 0.07) return { extraType: 'legbye', runsBat: 0, extras: 1, wicket: false };
  if (r < 0.125) return { extraType: null, runsBat: 0, extras: 0, wicket: true };
  const q = rng();
  const runsBat = q < 0.34 ? 0 : q < 0.66 ? 1 : q < 0.76 ? 2 : q < 0.77 ? 3 : q < 0.91 ? 4 : 6;
  return { extraType: null, runsBat, extras: 0, wicket: false };
}

/** Applies one delivery and returns the next state plus the ball record. Never mutates its input. */
export function applyDelivery(prev, d, rng = Math.random) {
  const s = prev.finished ? newMatch(prev.cycle + 1) : structuredClone(prev);
  const inn = s.inn;
  const team = TEAMS[inn.batting];
  const legal = d.extraType !== 'wide' && d.extraType !== 'noball';
  const over = overNumber(inn);
  const total = d.runsBat + d.extras;
  const striker = team.players[inn.striker];
  const nonStriker = team.players[inn.nonStriker];
  const bowler = bowlerFor(inn);
  const overStart = inn.deliveriesInOver === 0;

  inn.runs += total;
  inn.overRuns += total;
  inn.deliveriesInOver += 1;
  if (legal) inn.legalBalls += 1;

  let dismissal = null;
  if (d.wicket) {
    inn.wickets += 1;
    dismissal = ['bowled', 'caught', 'lbw', 'stumped'][Math.floor(rng() * 4)];
    if (inn.nextBatter < team.players.length) inn.striker = inn.nextBatter++;
  }
  // Runs physically run: on a wide or no-ball the penalty run itself is not run.
  const ran = d.extraType === 'legbye' ? d.extras : d.runsBat;
  if (ran % 2 === 1) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];

  const overDone = legal && inn.legalBalls % 6 === 0;
  const chased = s.target !== null && inn.runs >= s.target;
  const inningsOver = inn.wickets >= 10 || inn.legalBalls >= OVERS * 6 || chased;
  const overRuns = inn.overRuns;
  if (overDone) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    inn.deliveriesInOver = 0;
    inn.overRuns = 0;
  }

  const ball = {
    cycle: s.cycle, innings: inn.number, over, ball: legal ? ((inn.legalBalls - 1) % 6) + 1 : (inn.legalBalls % 6) + 1,
    legal, battingTeam: team.name, bowlingTeam: TEAMS[1 - inn.batting].name,
    striker, nonStriker, bowler, runsBat: d.runsBat, extras: d.extras, extraType: d.extraType,
    runs: total, wicket: d.wicket, dismissal, overStart, overEnd: overDone || inningsOver, overRuns,
    inningsEnd: inningsOver,
    score: {
      runs: inn.runs, wickets: inn.wickets, legalBalls: inn.legalBalls, overs: oversText(inn.legalBalls),
      runRate: runRate(inn.runs, inn.legalBalls), target: s.target,
    },
    result: null,
  };

  if (inningsOver) {
    if (inn.number === 1) {
      s.target = inn.runs + 1;
      s.inn = newInnings(2, 1 - inn.batting);
    } else {
      s.finished = true;
      if (chased) s.result = `${team.name} won by ${10 - inn.wickets} wickets`;
      else if (inn.runs === s.target - 1) s.result = 'Match tied';
      else s.result = `${TEAMS[1 - inn.batting].name} won by ${s.target - 1 - inn.runs} runs`;
      ball.result = s.result;
    }
  }
  return { state: s, ball };
}

/** The next over that has not started yet: the only one open for predictions. */
export function nextOver(state) {
  if (state.finished) return { cycle: state.cycle + 1, innings: 1, over: 1 };
  const { inn, cycle } = state;
  const current = overNumber(inn);
  const over = inn.deliveriesInOver === 0 ? current : current + 1;
  if (over <= OVERS) return { cycle, innings: inn.number, over };
  return inn.number === 1 ? { cycle, innings: 2, over: 1 } : { cycle: cycle + 1, innings: 1, over: 1 };
}

export const bucketOf = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');
const ORDER = ['0-5', '6-10', '11+'];
export function scorePrediction(bucket, runs) {
  const gap = Math.abs(ORDER.indexOf(bucket) - ORDER.indexOf(bucketOf(runs)));
  return gap === 0 ? 10 : gap === 1 ? 3 : 0;
}
