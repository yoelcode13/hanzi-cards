// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../hanzi-cards-pwa/flashcards-data.js';

const make = (h, p, m, deck, o = {}) => ({ ...D.newCard(h, p, m, deck), ...o });
const log = (...ts) => ts.map(t => ({ ts: t, rating: 'good' }));

test('there is one animal deck of 17 different words, without the short zodiac names', () => {
  const st = D.STARTER_DECKS.filter(s => /animal/i.test(s.deck));
  assert.deepEqual(st.map(s => s.deck), ['Animals']);
  assert.equal(new Set(st[0].words.map(w => w.hanzi)).size, 17);
  assert.ok(!st[0].words.some(w => ['兔', '虎', '猴'].includes(w.hanzi)));
});
test('zodiac cards move over, shared words join and no answer is lost', () => {
  const p = { interval: 8, reps: 3, gotIt: true, due: 99 };
  const cards = [make('猫', 'māo', 'cat', 'Animals'), make('牛', 'niú', 'cow', 'Animals', { ...p, reviewLog: log(1, 2) }), make('龙', 'lóng', 'dragon', 'HSK 3'),
    make('牛', 'niú', 'ox / cow', 'Zodiac animals', { ...p, reviewLog: log(2, 3) }), make('龙', 'lóng', 'dragon', 'Zodiac animals', { ...p, reviewLog: log(5) })];
  const before = JSON.stringify(cards), next = D.mergeAnimals(cards);
  assert.equal(JSON.stringify(cards), before);
  assert.deepEqual(next.map(c => [c.hanzi, c.deck, c.meaning]), [['猫', 'Animals', 'cat'], ['牛', 'Animals', 'ox / cow'], ['龙', 'HSK 3', 'dragon'], ['龙', 'Animals', 'dragon']]);
  assert.deepEqual(next[1].reviewLog.map(e => e.ts), [1, 2, 3]);
  assert.equal(next[1].interval, 8); assert.equal(next[3].interval, 8);
  assert.equal(D.mergeAnimals(next), null);
});
test('edited cards are kept, whichever deck they were in', () => {
  const run = (a, z) => D.mergeAnimals([make('狗', 'gǒu', a, 'Animals'), make('狗', 'gǒu', z, 'Zodiac animals')]).map(c => c.meaning);
  assert.deepEqual(run('dog', 'dog'), ['dog']);
  assert.deepEqual(run('my dog', 'dog'), ['my dog']);
  assert.deepEqual(run('dog', 'my dog'), ['my dog']);
  assert.deepEqual(run('dog A', 'dog B'), ['dog A', 'dog B']);
});
test('people without the zodiac deck keep what they have and can add the rest', () => {
  const st = D.STARTER_DECKS.find(s => s.deck === 'Animals'), old = [make('猫', 'māo', 'cat', 'Animals')];
  assert.equal(D.mergeAnimals(old), null);
  assert.equal(D.missingFromStarter(st, old).length, 16);
});
test('short zodiac names give way to the everyday words without losing progress', () => {
  const p = { interval: 8, reps: 3, gotIt: true }, Z = 'Zodiac animals';
  const next = D.mergeAnimals([
    make('兔子', 'tù zi', 'rabbit', 'Animals'), make('老虎', 'lǎo hǔ', 'tiger', 'Animals', { ...p, interval: 20, reviewLog: log(4) }),
    make('兔', 'tù', 'rabbit', Z, { ...p, reviewLog: log(1) }), make('虎', 'hǔ', 'tiger', Z, { ...p, reviewLog: log(2) }), make('猴', 'hóu', 'monkey', Z, { ...p, reviewLog: log(3) })]);
  assert.deepEqual(next.map(c => [c.hanzi, c.pinyin, c.deck, c.interval, c.reviewLog[0].ts]),
    [['兔子', 'tù zi', 'Animals', 8, 1], ['老虎', 'lǎo hǔ', 'Animals', 20, 4], ['猴子', 'hóu zi', 'Animals', 8, 3]]);
  assert.deepEqual(D.mergeAnimals([make('虎', 'hǔ', 'my tiger', Z)]).map(c => c.hanzi), ['虎']);
});
