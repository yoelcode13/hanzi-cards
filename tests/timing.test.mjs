// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../hanzi-cards-pwa/timing.js';

const at = (d, h = 20, m = 0) => new Date(2027, 0, d, h, m).getTime();
let n = 0;
const card = (o = {}) => ({ id: 'c' + n++, hanzi: '字' + n, pinyin: 'zì', meaning: 'x', deck: 'A', ease: 2.5, interval: 0, reps: 0, due: at(1, 8), learned: false, v: 2, ...o });
const onDue = (c) => new Date(c.due).setHours(20);

test('Good every time: 1, 3, 8, 20, 50 days, learned on the fifth', () => {
  const c = card(), gaps = []; let now = at(1);
  for(let i = 0; i < 5; i++){ T.review(c, 'good', now); gaps.push(c.interval); assert.equal(c.learned, i === 4); now = onDue(c); }
  assert.deepEqual(gaps, [1, 3, 8, 20, 50]);
});
test('buttons are always in order, and gaps stay whole and under a year', () => {
  for(const interval of [0, 1, 2, 5, 13, 40, 200, 365]) for(const ease of [1.3, 1.8, 2.5, 3.4]){
    const g = r => { const c = card({ interval, ease, reps: 3 }); T.schedule(c, r, at(2)); assert.ok(Number.isInteger(c.interval) && c.interval <= 365 && c.ease >= 1.3); return c.interval; };
    assert.ok(g('again') <= g('hard') && g('hard') <= g('good') && g('good') <= g('easy'), `${interval} ${ease}`);
  }
});
test('Again starts the gaps over, drops learned and makes the word harder; Hard keeps learned', () => {
  const c = card({ interval: 50, reps: 5, gotIt: true, learned: true, due: at(1) });
  T.review(c, 'hard', at(1)); assert.ok(c.learned && c.interval === 60 && c.ease === 2.35);
  T.review(c, 'again', at(1)); assert.ok(!c.learned && T.isLearning(c) && c.interval === 0 && c.ease === 2.15);
  T.review(c, 'good', at(1, 20, 3)); assert.equal(c.interval, 1);
});
test('due at 4 am, and never within a few hours', () => {
  const c = card(); T.schedule(c, 'good', at(1, 23)); assert.equal(c.due, at(2, 4));
  const d = card(); T.schedule(d, 'good', at(2, 1, 30)); assert.equal(d.due, at(2, 5, 30));
});
test('✓ can be taken back', () => {
  const c = card(); const before = JSON.stringify([c.interval, c.due]);
  T.toggleKnown(c, at(1)); assert.ok(c.learned && c.interval === 21 && c.due === at(22, 4));
  T.toggleKnown(c, at(1)); assert.equal(JSON.stringify([c.interval, c.due]), before); assert.ok(T.isNew(c) && !c.learned);
});
test('10 new words a day across decks, taking turns, own words first', () => {
  const cards = [...Array(30)].map((_, i) => card({ deck: i < 20 ? 'A' : 'B' })); cards.push(card({ deck: 'A', own: true }));
  const go = (now, x) => T.pickCards(cards, T.todayPlan(cards, 10, x, now), now);
  let p = go(at(1)); assert.equal(p.cards.length, 10); assert.ok(p.cards[0].own); assert.equal(p.cards.filter(c => c.deck === 'B').length, 4);
  p.cards.slice(0, 6).forEach(c => T.review(c, 'good', at(1))); assert.equal(go(at(1)).cards.length, 4);
  go(at(1)).cards.forEach(c => T.review(c, 'good', at(1))); assert.equal(go(at(1)).cards.length, 0); assert.equal(go(at(1)).newHeld, 21);
  assert.equal(go(at(1), { day: T.dayStart(at(1)), fresh: 10, reviews: 0 }).cards.length, 10);
  assert.equal(go(at(2), { day: T.dayStart(at(1)), fresh: 10, reviews: 0 }).cards.length, 20);
  assert.equal(T.pickCards(cards, T.todayPlan(cards, Infinity, null, at(1)), at(1)).cards.length, 21);
});
test('after missed days: at most 60 reviews, and new words wait all day', () => {
  const cards = [...Array(100)].map(() => card({ interval: 3, gotIt: true, reps: 1, reviewLog: [{ rating: 'good', ts: at(1) }], due: at(4, 4) })).concat([...Array(5)].map(() => card()));
  const go = () => T.pickCards(cards, T.todayPlan(cards, 10, null, at(12)), at(12));
  let p = go(); assert.equal(p.cards.length, 60); assert.ok(!p.cards.some(T.isNew)); assert.equal(p.reviewsHeld, 40);
  p.cards.forEach(c => T.review(c, 'good', at(12))); p = go(); assert.equal(p.cards.length, 0); assert.equal(p.reviewsHeld, 40);
});
test('hidden cards are skipped and use no new-word places', () => {
  const cards = [...Array(12)].map((_, i) => card({ suspended: i < 5 }));
  assert.equal(T.pickCards(cards, T.todayPlan(cards, 10, null, at(1)), at(1)).cards.length, 7);
});
test('the same word in two decks: shown once, progress shared, hiding is not', () => {
  const a = card({ hanzi: '狗', pinyin: 'gǒu', deck: 'Animals' }), b = card({ hanzi: '狗', pinyin: 'gou', deck: 'Zodiac', suspended: true }), c = card({ hanzi: '只', pinyin: 'zhī' });
  const cards = [a, b, c]; b.suspended = false;
  assert.equal(T.pickCards(cards, T.todayPlan(cards, 10, null, at(1)), at(1)).cards.length, 2);
  b.suspended = true; T.review(a, 'good', at(1)); T.shareProgress(a, cards);
  assert.ok(b.interval === 1 && b.due === a.due && b.gotIt && b.suspended && T.isNew(c));
  const late = card({ hanzi: '狗', pinyin: 'gǒu', deck: 'Mine' }); cards.push(late); assert.ok(T.linkCopies(cards)); assert.equal(late.due, a.due); assert.ok(!T.linkCopies(cards));
});
test('old cards: learned becomes learning, once', () => {
  const c = card({ v: undefined, learned: true, interval: 3, reps: 4, reviewLog: [{ rating: 'easy', ts: at(1) }] }), h = card({ v: undefined, interval: 10 / 1440, reps: 1, reviewLog: [{ rating: 'hard', ts: 1 }] }), f = card({ v: undefined });
  for(const x of [c, h, f]) assert.ok(T.updateOldCard(x) && !T.updateOldCard(x));
  assert.ok(T.isLearning(c) && c.interval === 3); assert.ok(!T.isNew(h) && !T.isLearning(h) && h.interval === 0); assert.ok(T.isNew(f));
});
