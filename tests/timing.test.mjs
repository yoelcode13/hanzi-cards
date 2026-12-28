// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../hanzi-cards-pwa/timing.js';

const at = (d, h = 20, m = 0) => new Date(2027, 0, d, h, m).getTime();
let n = 0;
const card = (o = {}) => ({ id: 'c' + n++, hanzi: '字' + n, pinyin: 'zì', meaning: 'x', deck: 'A', ease: 2.5, interval: 0, reps: 0, due: at(1, 8), learned: false, v: 3, ...o });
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
test('being late never makes the gap jump', () => {
  const c = card({ interval: 3, reps: 1, gotIt: true, due: at(1) }); T.schedule(c, 'good', at(1) + 35 * T.DAY); assert.equal(c.interval, 8);
});

// The real dates matter here: growing gaps started on 27 December 2026.
const day = (d, h = 20) => new Date(2026, 11, d, h).getTime(), now = day(27, 22);
const old = (o) => card({ v: undefined, ease: 2.5, reps: 1, ...o });
test('old cards: learned becomes learning, once', () => {
  const c = old({ learned: true, interval: 3, due: day(27), reviewLog: [{ rating: 'easy', ts: day(24) }] }), h = old({ interval: 10 / 1440, reviewLog: [{ rating: 'hard', ts: day(20) }] }), f = old({ reps: 0 }), m = old({ learned: true, reps: 0 });
  for(const x of [c, h, f, m]) assert.ok(T.updateOldCard(x, now) && !T.updateOldCard(x, now));
  assert.ok(T.isLearning(c) && c.interval === 3); assert.ok(!T.isNew(h) && !T.isLearning(h) && h.interval === 0); assert.ok(T.isNew(f)); assert.ok(T.isLearning(m));
});
test('one answer long ago: the word starts fresh, and the answer is kept for Stats', () => {
  const o = { interval: 3, gotIt: true, due: now - 35 * T.DAY, reviewLog: [{ rating: 'easy', ts: now - 38 * T.DAY }] };
  for(const v of [undefined, 2]){
    const a = old({ ...o, v, hanzi: '女儿', pinyin: 'nǚér' }), b = old({ ...o, v, hanzi: '女儿', pinyin: 'nǚ ér', reviewLog: o.reviewLog.slice() });
    for(const c of [a, b]){ T.updateOldCard(c, now); assert.ok(T.isNew(c) && c.due <= now && c.oldLog.length === 1); assert.equal(T.previewInterval(c, 'good', now), '1 day'); }
    assert.ok(!T.linkCopies([a, b]));
  }
  const twice = old({ ...o, v: 2, reviewLog: [{ rating: 'good', ts: now - 41 * T.DAY }, ...o.reviewLog] }); T.updateOldCard(twice, now); assert.ok(!T.isNew(twice)); assert.equal(T.previewInterval(twice, 'good', now), '8 days');
});
test('words that jumped too far are brought back; fine ones and ticked ones are not touched', () => {
  const jumped = old({ v: 2, interval: 50, ease: 2.5, learned: true, gotIt: true, due: now + 50 * T.DAY, reviewLog: [{ rating: 'easy', ts: now - 38 * T.DAY }, { rating: 'good', ts: now - 1e6 }] });
  T.updateOldCard(jumped, now); assert.ok(jumped.interval === 1 && !jumped.learned && T.isLearning(jumped) && jumped.due < now + 2 * T.DAY);
  const two = old({ v: 2, interval: 50, learned: true, gotIt: true, due: now + 50 * T.DAY, reviewLog: [{ rating: 'good', ts: now - 40 * T.DAY }, { rating: 'easy', ts: now - 38 * T.DAY }, { rating: 'good', ts: now - 1e6 }] });
  T.updateOldCard(two, now); assert.ok(two.interval === 8 && !two.learned);
  const fine = old({ v: 2, interval: 8, gotIt: true, due: now + 8 * T.DAY, reviewLog: [{ rating: 'good', ts: day(20) }, { rating: 'easy', ts: day(24) }, { rating: 'good', ts: now - 1e6 }] });
  const d = fine.due; T.updateOldCard(fine, now); assert.ok(fine.interval === 8 && fine.due === d);
  const ticked = old({ v: 2, interval: 21, learned: true, gotIt: true, due: now + 21 * T.DAY, beforeMark: { interval: 0, due: 1, gotIt: false } });
  T.updateOldCard(ticked, now); assert.ok(ticked.learned && ticked.interval === 21);
});

test("today's list stays the same while you work through it", () => {
  const cards = [];
  for(const deck of ['A', 'B', 'C']) for(let i = 0; i < 12; i++) cards.push({ id: deck + i, hanzi: deck + i, pinyin: '', deck, interval: 0, reps: 0, ease: 2.5, due: 1, created: 1, v: 3 });
  const now = Date.UTC(2027, 0, 5, 12), today = (t) => { const p = T.todayPlan(cards, 10, null, t); return { p, r: T.pickCards(cards, p, t) }; };
  const list = (t) => { const { p, r } = today(t); return T.wordsOfToday(cards, p, r.fresh); };
  const first = list(now).map(w => w.card.id);
  assert.equal(first.length, 10);
  for(let i = 0; i < 10; i++){
    T.review(cards.find(c => c.id === first[i]), i % 3 ? 'good' : 'again', now + (i + 1) * 1000);
    assert.deepEqual(list(now + (i + 1) * 1000).map(w => w.card.id), first);
  }
  assert.equal(today(now + 20000).r.newHeld, 26);
});
