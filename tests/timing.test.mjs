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
// Runs a day the way the app does: the plan it saves is what it starts from next time.
const runner = (cards, n = 10) => { let saved = null; return {
  see: (now, pool = cards) => { const plan = T.todayPlan(cards, n, saved, now); saved = plan.save; return { plan, ...T.pickCards(pool, plan, now) }; },
  set: (o) => { saved = { ...saved, ...o }; } }; };
test('10 new words a day from the learning deck only; others are optional', () => {
  const cards = [...Array(30)].map((_, i) => card({ deck: i < 20 ? 'A' : 'B' })); cards.push(card({ deck: 'A', own: true }));
  const B = cards.filter(c => c.deck === 'B'), app = runner(cards);
  let p = app.see(at(1)); assert.equal(p.plan.deck, 'A'); assert.equal(p.cards.length, 10); assert.ok(p.cards[0].own && p.cards.every(c => c.deck === 'A'));
  assert.equal(app.see(at(1), B).cards.length, 0);
  const list = p.plan.words.slice();
  p.cards.forEach((c, i) => { T.review(c, i % 3 ? 'good' : 'again', at(1, 20, i)); assert.deepEqual(app.see(at(1, 20, i)).plan.words, list); });
  app.set(T.switchLearningDeck(cards, 10, T.learnMore(cards, 10, app.see(at(1, 21)).plan.save, 10, at(1, 21)), 'B', at(1, 21)));
  p = app.see(at(1, 21), B); assert.equal(p.cards.length, 10); assert.equal(p.plan.goal, 20); assert.deepEqual(p.plan.words.slice(0, 10), list);
  p.cards.slice(0, 3).forEach(c => T.review(c, 'good', at(1, 21))); assert.equal(app.see(at(1, 21)).plan.goal, 20); app.set({ deck: 'A' });
  p = app.see(at(2)); assert.equal(p.plan.words.length, 10); assert.equal(p.plan.goal, 10); assert.ok(!p.plan.words.some(k => list.includes(k)));
  const all = runner(cards, Infinity); all.set({ deck: 'A' }); assert.equal(all.see(at(3)).plan.words.length, 11);   // no limit
});
test('changing the learning deck keeps started words and never gives more than 10', () => {
  const cards = [...Array(30)].map((_, i) => card({ deck: i < 15 ? 'A' : 'B' })), app = runner(cards);
  const first = app.see(at(1)).cards.slice(0, 4); first.forEach(c => T.review(c, 'good', at(1)));
  app.set({ deck: 'B' }); let p = app.see(at(1)); assert.equal(p.plan.words.length, 10); assert.deepEqual(p.plan.words.slice(0, 4), first.map(T.wordKey)); assert.ok(p.cards.length === 6 && p.cards.every(c => c.deck === 'B'));
  p.cards.forEach(c => T.review(c, 'good', at(1))); app.set({ deck: 'A' }); assert.equal(app.see(at(1)).cards.length, 0);
  assert.equal(app.see(at(2)).plan.deck, 'A');
});
test('first day on the new version: words already started today count, and the last deck is kept', () => {
  const cards = [...Array(30)].map((_, i) => card({ deck: i < 15 ? 'A' : 'B' }));
  cards.slice(15, 19).forEach(c => T.review(c, 'good', at(1))); const p = runner(cards).see(at(1));
  assert.equal(p.plan.deck, 'B'); assert.equal(p.plan.words.length, 10); assert.equal(p.cards.length, 6);
});
test('hiding or deleting words refills the list', () => {
  const cards = [...Array(15)].map(() => card()), app = runner(cards);
  const p = app.see(at(1)); p.cards[0].suspended = true; cards.splice(cards.indexOf(p.cards[1]), 1);
  assert.equal(app.see(at(1)).cards.length, 10); assert.equal(app.see(at(1)).held.length, 3);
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
  const a = card({ hanzi: '狗', pinyin: 'gǒu', deck: 'Animals' }), b = card({ hanzi: '狗', pinyin: 'gou', deck: 'Zodiac', suspended: true }), c = card({ hanzi: '只', pinyin: 'zhī', deck: 'Animals' });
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

test('All decks: an even mix, a fixed list for the day, and decks that waited longest go first', () => {
  const cards = ['A', 'B', 'C'].flatMap((deck, d) => [...Array(d ? 8 : 2)].map((_, i) => card({ deck, due: at(1, 8) + d * 100 + i })));
  const saved = { day: 0, deck: T.ALL_DECKS, words: [], reviews: 0 }, now = at(1);
  const p = T.todayPlan(cards, 10, saved, now), of = (plan) => T.wordsOfToday(cards, plan).map(w => w.card.deck);
  assert.equal(p.deck, T.ALL_DECKS);
  assert.deepEqual(of(p), ['A', 'B', 'C', 'A', 'B', 'C', 'B', 'C', 'B', 'C']);
  T.review(T.wordsOfToday(cards, p)[0].card, 'good', now + 1000);
  assert.deepEqual(T.todayPlan(cards, 10, p.save, now + 2000).words, p.words);
  const next = T.todayPlan(cards, 3, p.save, at(2));
  assert.equal(of(next)[2], 'A');
  assert.equal(T.pickCards(cards, p, now).held.length, 18 - 10);
  assert.equal(T.todayPlan(cards, 10, { ...saved, deck: 'B' }, now).words.length, 9);   // its 8, plus the one started today
});

test('Study shows one deck: no cards from other decks, and new words only from the learning deck', () => {
  const deck = (name, n) => [...Array(n)].map(() => card({ deck: name })), f = deck('Feelings', 25), h = deck('HSK 1', 25), cards = f.concat(h);
  for(const list of [f, h]) for(let i = 0; i < 3; i++) Object.assign(list[i], { interval: 3, reps: 1, gotIt: true, reviewLog: [{ rating: 'good', ts: at(1) }], due: at(4, 4) });
  let saved = { day: 0, deck: 'Feelings', words: [], reviews: 0 }; const now = at(5);
  const plan = () => { const p = T.todayPlan(cards, 10, saved, now); saved = p.save; return p; }, see = (d) => T.pickForDeck(cards, plan(), d, now);
  assert.equal(see('Feelings').cards.length, 13); assert.ok(see('Feelings').cards.slice(0, 10).every(T.isNew));   // new words first assert.ok(see('Feelings').cards.every(c => c.deck === 'Feelings'));
  assert.deepEqual(see('HSK 1').cards.map(c => c.id), h.slice(0, 3).map(c => c.id));
  assert.equal(see(T.ALL_DECKS).cards.length, 16); assert.ok(see(T.ALL_DECKS).cards.slice(0, 10).every(T.isNew));
  assert.equal(plan().left, 10);
  const todays = see('Feelings').cards.filter(T.isNew);
  todays.slice(0, 9).forEach(c => T.review(c, 'good', now)); T.review(todays[9], 'again', now);
  // A missed word waits behind the reviews, goes to the front once it's due, and comes back early if nothing else is left.
  assert.equal(see('Feelings').cards.length, 4); assert.equal(see('Feelings').cards[3], todays[9]); assert.equal(see(T.ALL_DECKS).cards[6], todays[9]);
  const soon = T.pickForDeck(cards, plan(), 'Feelings', now + 3 * 60000).cards; assert.equal(soon.length, 4); assert.equal(soon[0], todays[9]);
  T.review(todays[9], 'good', now); assert.equal(see('Feelings').cards.length, 3); assert.equal(see(T.ALL_DECKS).cards.length, 6);
  assert.equal(plan().left, 0);
  saved = T.switchLearningDeck(cards, 10, T.learnMore(cards, 10, saved, 10, now), 'HSK 1', now);
  const p = plan(); assert.equal(p.deck, 'HSK 1'); assert.equal(p.goal, 20); assert.equal(p.left, 10);
  assert.equal(see('HSK 1').cards.filter(T.isNew).length, 10); assert.ok(!see('Feelings').cards.some(T.isNew));
  // Tomorrow's ten come from the new learning deck.
  assert.ok(T.wordsOfToday(cards, T.todayPlan(cards, 10, saved, at(6))).every(w => w.card.deck === 'HSK 1'));
});
test('switching when a deck ran out: still ten in total', () => {
  const cards = [...Array(4)].map(() => card({ deck: 'A' })).concat([...Array(30)].map(() => card({ deck: 'B' }))), now = at(1);
  let saved = T.todayPlan(cards, 10, null, now).save; cards.slice(0, 4).forEach(c => T.review(c, 'good', now));
  saved = T.switchLearningDeck(cards, 10, saved, 'B', now);
  assert.equal(T.pickForDeck(cards, T.todayPlan(cards, 10, saved, now), 'B', now).cards.length, 6);
});

test("today's new words can be split between decks", () => {
  const deck = (name, n) => [...Array(n)].map(() => card({ deck: name })), cards = deck('Feelings', 21).concat(deck('Food', 21), deck('Tiny', 2)), now = at(1);
  let saved = { day: 0, deck: 'Feelings', words: [], reviews: 0 };
  const plan = () => { const p = T.todayPlan(cards, 10, saved, now); saved = p.save; return p; };
  const learn = (n) => { const p = plan(), fresh = T.pickForDeck(cards, p, p.deck, now).cards.filter(T.isNew).slice(0, n); assert.equal(fresh.length, n); assert.ok(fresh.every(c => c.deck === p.deck)); fresh.forEach(c => T.review(c, 'good', now)); };
  const go = (d) => { saved = T.switchLearningDeck(cards, 10, saved, d, now); };
  learn(5); go('Food'); assert.equal(plan().left, 5);
  learn(3); go('Feelings'); assert.equal(plan().left, 2);
  learn(2); assert.equal(plan().left, 0); assert.equal(T.wordsOfToday(cards, plan()).length, 10);
  go('Food'); assert.equal(plan().left, 0);   // moving the star alone adds nothing
  saved = T.switchLearningDeck(cards, 10, T.learnMore(cards, 10, saved, 10, now), 'Food', now); learn(4);
  go('Feelings'); assert.equal(plan().left, 6);   // extra words move too
  go('Tiny'); assert.equal(plan().left, 6); assert.equal(plan().goal, 20); learn(2); assert.equal(plan().left, 4);   // a small deck doesn't shrink the goal
  go('Food'); assert.equal(plan().goal, 20); learn(4); assert.equal(plan().left, 0);
  assert.ok(!T.hasNewWords(cards, 'Tiny') && T.hasNewWords(cards, 'Food') && T.hasNewWords(cards, T.ALL_DECKS));
});

test('the reviews button puts reviews before new words, and a missed word still comes back', () => {
  const now = at(5), fresh = [...Array(12)].map(() => card({ deck: 'Feelings' }));
  const old = [...Array(4)].map((_, i) => card({ deck: i % 2 ? 'HSK 1' : 'Food', interval: 3, reps: 2, due: at(4, 8), reviewLog: [{ ts: at(1), rating: 'good' }] }));
  const cards = fresh.concat(old);
  let saved = { day: 0, deck: 'Feelings', words: [], reviews: 0 };
  const see = (first, t = now) => { const p = T.todayPlan(cards, 10, saved, t); saved = p.save; return T.pickForDeck(cards, p, T.ALL_DECKS, t, first).cards; };
  assert.ok(see(false).slice(0, 10).every(T.isNew));
  assert.ok(see(true).slice(0, 4).every(c => !T.isNew(c))); assert.ok(see(true).slice(4).every(T.isNew));
  assert.deepEqual(see(true).map(c => c.id).sort(), see(false).map(c => c.id).sort());   // same cards, other order
  const missed = see(false)[0]; T.review(missed, 'again', now);
  assert.notEqual(see(true)[0], missed); assert.equal(see(true, now + 3 * 60000)[0], missed);
});
