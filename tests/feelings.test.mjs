// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../hanzi-cards-pwa/flashcards-data.js';

const make = (h, m, deck = 'Feelings', o = {}) => ({ ...D.newCard(h, 'x', m, deck), ...o });

test('a saved Feelings deck is brought up to date without touching progress or edits', () => {
  const regret = make('后悔', 'to regret', 'Feelings', { interval: 8, reps: 3, reviewLog: [{ ts: 1, rating: 'good' }] });
  const relaxed = make('放松', 'chill (my note)'), other = make('想你', 'miss you', 'My own'), happy = make('开心', 'happy');
  const next = D.updateFeelings([happy, regret, make('想你', 'miss you'), relaxed, other]);
  assert.deepEqual(next.map(c => [c.hanzi, c.meaning]), [['开心', 'happy'], ['后悔', 'regret'], ['希望', 'hope'], ['放松', 'chill (my note)'], ['想你', 'miss you']]);
  assert.equal(next[1].interval, 8); assert.equal(next[1].reviewLog.length, 1); assert.ok(D.isNew(next[2]));
  assert.equal(D.updateFeelings(next), null);
});
test('希望 is not added twice, and no other deck changes', () => {
  assert.equal(D.updateFeelings([make('希望', 'hope'), make('想你', 'miss you')]).length, 1);
  assert.equal(D.updateFeelings([make('后悔', 'to regret', 'HSK 3')]), null);
});
