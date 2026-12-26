import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDelivery, newMatch, nextOver, scorePrediction, randomDelivery } from '../server/engine.js';
import { isAbusiveLocal } from '../server/moderation.js';
import { createLimiter } from '../server/limits.js';
import { isGrounded, createCommentator, templateLine } from '../server/commentary.js';
import { classify, answer, REFUSAL } from '../server/ask.js';

const d = (runsBat = 0, extra = {}) => ({ runsBat, extras: 0, extraType: null, wicket: false, ...extra });
const play = (list, state = newMatch()) => list.reduce((acc, x) => {
  const r = applyDelivery(acc.state, x);
  return { state: r.state, balls: [...acc.balls, r.ball] };
}, { state, balls: [] });
const noLlm = { enabled: false };

test('wides and no-balls add runs but not legal balls', () => {
  const { balls } = play([d(0, { extras: 1, extraType: 'wide' }), d(4, { extras: 1, extraType: 'noball' }), d(1)]);
  assert.deepEqual([balls.at(-1).score.runs, balls.at(-1).score.overs], [7, '0.1']);
});

test('over ends after six legal balls and strike rotates', () => {
  const { balls, state } = play([d(), d(), d(), d(), d(), d()]);
  assert.equal(balls.at(-1).overEnd, true);
  assert.equal(state.inn.striker, 1);
});

test('predictions open only for an over that has not started', () => {
  assert.deepEqual(nextOver(newMatch()), { cycle: 1, innings: 1, over: 1 });
  assert.equal(nextOver(play([d()]).state).over, 2);
});

test('scoring: exact 10, adjacent 3, two away 0', () => {
  assert.deepEqual([scorePrediction('6-10', 6), scorePrediction('0-5', 6), scorePrediction('11+', 5)], [10, 3, 0]);
});

test('a full simulation keeps every scorecard consistent and loops', () => {
  let state = newMatch();
  let runs = {};
  for (let i = 0; i < 2000; i++) {
    const r = applyDelivery(state, randomDelivery());
    const key = `${r.ball.cycle}-${r.ball.innings}`;
    runs[key] = (runs[key] || 0) + r.ball.runs;
    assert.equal(r.ball.score.runs, runs[key]);
    assert.ok(r.ball.score.wickets <= 10 && r.ball.score.legalBalls <= 120);
    state = r.state;
  }
  assert.ok(state.cycle > 3);
});

test('rate limit: 5 per 10 seconds', () => {
  let t = 0;
  const limit = createLimiter(5, 10000, () => t);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(() => limit('u')), [true, true, true, true, true, false]);
  t = 10000;
  assert.equal(limit('u'), true);
});

test('moderation blocks abuse and allows normal talk', () => {
  for (const bad of ['you idiot', 'f u c k this', 'fuuuuck', 'kill yourself', 'Chutiya']) assert.ok(isAbusiveLocal(bad), bad);
  for (const ok of ['what a shot!', 'class batting', 'that was a killer yorker', 'go Kites']) assert.ok(!isAbusiveLocal(ok), ok);
});

test('commentary with invented numbers is rejected', () => {
  const facts = { runsOffBat: 4, over: 3 };
  assert.ok(isGrounded('A crisp 4 through cover.', facts));
  assert.ok(!isGrounded('That brings up his 50!', facts));
  assert.ok(!isGrounded('Another century stand.', facts));
});

test('ask: answers from data and refuses the rest', async () => {
  const { balls } = play([d(4), d(2), d(6)]);
  const ask = async (q) => answer(await classify(q, noLlm), balls);
  assert.match(await ask('Who is the top scorer?'), /Arjun Sen leads with 12 runs/);
  assert.match(await ask('How many runs has Arjun scored?'), /12 runs off 3 balls/);
  for (const q of ['Who will win?', "What is Arjun's career average?", 'Who is the captain?', 'Tell me a joke']) {
    assert.equal(await ask(q), REFUSAL, q);
  }
});

test('ask: a model reply outside the allowed list cannot become an answer', async () => {
  const llm = { enabled: true, complete: async () => 'He scored 999 runs' };
  assert.equal(answer(await classify('Tell me something', llm), play([d(1)]).balls), REFUSAL);
});

test('batched commentary: every ball gets a line, invented numbers are replaced', async () => {
  const llm = { enabled: true, complete: async () => '["A crisp shot.", "That is his 100!", "Nicely done.", "Good ball."]' };
  const line = createCommentator({ commentaryPerMinute: 5 }, llm);
  const { balls } = play([d(4), d(1), d(2), d(0)]);
  const lines = await Promise.all(balls.map((b) => line(b, 1)));
  assert.equal(lines[0], 'A crisp shot.');
  assert.equal(lines[1], templateLine(balls[1]));
  assert.equal(lines[3], 'Good ball.');
});
