// When each card comes back, and what to study today.
// The gaps follow SM-2 by Piotr Woźniak (SuperMemo), in the style Anki made popular. This code is our own.

export const DAY = 86400000;
const MINUTE = 60000;

export const LEARNED_GAP = 21;      // a word is "learned" once its gap reaches this many days
export const REVIEWS_PER_DAY = 60;  // most reviews shown in a day, so missed days don't turn into a pile
export const PAUSE_NEW_AT = 40;     // no new words on days with more reviews than this
export const NEW_PER_DAY = 10;      // default; people can change it in Stats

// The study day starts at 4 am, so late-night study counts as the same evening.
export function dayStart(ts){
  const d = new Date(ts);
  if(d.getHours() < 4) d.setDate(d.getDate() - 1);
  d.setHours(4, 0, 0, 0);
  return d.getTime();
}
function daysFrom(now, days){
  const d = new Date(dayStart(now));
  d.setDate(d.getDate() + days);
  return Math.max(d.getTime(), now + 4 * 60 * MINUTE);
}

// Updates a card after the user presses a button.
export function schedule(card, rating, now = Date.now()){
  const gap = card.interval >= 1 ? card.interval : 0;                               // days; 0 = not past day one
  let ease = card.ease || 2.5;                                                      // how fast this word's gap grows
  let days = 0;
  if(rating === 'again'){
    if(gap) ease -= 0.2;
    card.reps = 0;
  }else{
    card.reps = (card.reps || 0) + 1;
    if(rating === 'hard'){
      if(gap){ ease -= 0.15; days = Math.max(gap + 1, gap * 1.2); }
    }else if(rating === 'good'){
      days = gap ? Math.max(gap + 1, gap * ease) : 1;
    }else{
      days = gap ? Math.max(gap + 2, gap * ease * 1.3) : 3;
      if(gap) ease += 0.15;
    }
  }
  card.ease = Math.max(1.3, Math.round(ease * 100) / 100);
  card.interval = Math.min(365, Math.round(days));
  card.due = card.interval ? daysFrom(now, card.interval) : now + (rating === 'again' ? 2 : 10) * MINUTE;
  if(rating === 'good' || rating === 'easy') card.gotIt = true;
  if(rating === 'again') card.learned = false;
  else if(card.interval >= LEARNED_GAP && !card.learned){ card.learned = true; card.learnedAt = now; }
  delete card.beforeMark;
}

// Saves the button press, then updates the card.
export function review(card, rating, now = Date.now()){
  schedule(card, rating, now);
  card.reviewLog = (card.reviewLog || []).concat({ rating, ts: now });
}

// Tapping the ✓: "I know this". The app checks again after LEARNED_GAP days. Tapping it again takes that back.
export function toggleKnown(card, now = Date.now()){
  if(!card.learned){
    card.beforeMark = { interval: card.interval, due: card.due, gotIt: !!card.gotIt };
    card.interval = Math.max(card.interval, LEARNED_GAP);
    card.due = Math.max(card.due, daysFrom(now, LEARNED_GAP));
    card.learned = true; card.learnedAt = now; card.gotIt = true;
  }else{
    if(card.beforeMark) Object.assign(card, card.beforeMark);
    else{ card.interval = 7; card.due = now; }
    card.learned = false;
    delete card.beforeMark;
  }
}

export const isNew = (card) => !(card.reviewLog && card.reviewLog.length) && !card.reps && !card.gotIt && !card.learned;
export const isLearning = (card) => !!card.gotIt && !card.learned;

// Brings cards saved by older versions up to date. Text, decks and past answers are kept.
//  - Before 27 December 2026 one Good meant "learned", and gaps were always 1 or 3 days. Those words become "learning".
//  - A word answered only once, over three weeks ago, says little about memory, so it starts fresh.
//  - The first version with growing gaps pushed overdue words much too far ahead. Those answers are worked out again.
const GROWING_GAPS_FROM = Date.UTC(2026, 11, 27, 18, 0);
const OLD_ANSWER = 21 * DAY;

export function updateOldCard(card, now = Date.now()){
  if(card.v >= 3) return false;
  const log = card.reviewLog || [];
  if(!(card.v >= 2)){
    card.gotIt = !!card.learned || card.interval >= 1 || log.some(e => e.rating === 'good' || e.rating === 'easy');
    card.interval = card.interval >= 1 ? Math.round(card.interval) : 0;
    card.learned = false;
  }
  card.v = 3;
  if(card.beforeMark) return true;   // the user ticked it as known
  const before = log.filter(e => e.ts < GROWING_GAPS_FROM), since = log.filter(e => e.ts >= GROWING_GAPS_FROM);
  const fresh = before.length === 1 && before[0].ts < (since.length ? since[0].ts : now) - OLD_ANSWER;
  if(fresh){ card.oldLog = before; card.reviewLog = since; }   // still counted in Stats
  if(!since.length){
    if(fresh) Object.assign(card, { interval: 0, reps: 0, ease: 2.5, gotIt: false, learned: false, due: Math.min(card.due, now) });
    return true;
  }
  const last = before.length && !fresh ? before[before.length - 1].rating : '';
  const again = { interval: last === 'easy' ? 3 : last === 'good' ? 1 : 0, ease: 2.5, reps: 0, due: 0, learned: false };
  for(const e of since) schedule(again, e.rating, e.ts);
  if(again.interval < card.interval) Object.assign(card, { interval: again.interval, ease: again.ease, due: again.due, learned: again.learned });
  return true;
}

// ---- The same word in two decks shares its progress ----
const toneless = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
export const wordKey = (card) => card.hanzi + '|' + toneless(card.pinyin || '');
const SHARED = ['interval', 'due', 'ease', 'reps', 'learned', 'learnedAt', 'gotIt', 'beforeMark'];

function copyProgress(from, to){
  for(const k of SHARED){ if(from[k] === undefined) delete to[k]; else to[k] = from[k]; }
}
export function shareProgress(card, cards){
  const key = wordKey(card);
  for(const c of cards){
    if(c === card || c.hanzi !== card.hanzi || wordKey(c) !== key) continue;
    copyProgress(card, c);
    c.reviewLog = (card.reviewLog || []).slice();
  }
}
// Links copies that don't match yet, using the one studied most recently. Returns true if anything changed.
export function linkCopies(cards){
  const groups = new Map();
  for(const c of cards){ const k = wordKey(c); if(groups.has(k)) groups.get(k).push(c); else groups.set(k, [c]); }
  const lastSeen = (c) => c.reviewLog && c.reviewLog.length ? c.reviewLog[c.reviewLog.length - 1].ts : isNew(c) ? -1 : 0;
  let changed = false;
  for(const g of groups.values()){
    if(g.length < 2) continue;
    const best = g.reduce((a, b) => lastSeen(b) > lastSeen(a) ? b : a);
    if(isNew(best)) continue;
    for(const c of g){
      if(c === best || (c.due === best.due && c.interval === best.interval && c.learned === best.learned)) continue;
      copyProgress(best, c);
      if(!(c.reviewLog && c.reviewLog.length)) c.reviewLog = (best.reviewLog || []).slice();
      changed = true;
    }
  }
  return changed;
}

// ---- What to study today ----
// extra = { day, fresh, reviews }: what the user asked for on top, with "Learn 10 more" or "Keep reviewing".
// newPerDay can be Infinity (no limit).
export function todayPlan(cards, newPerDay, extra, now = Date.now()){
  const today = dayStart(now);
  const more = extra && extra.day === today ? extra : { fresh: 0, reviews: 0 };
  const startedToday = new Set(), reviewedToday = new Set(), waiting = new Map();
  for(const c of cards){
    const log = c.reviewLog || [], n = log.length;
    if(n && log[n - 1].ts >= today) (log[0].ts >= today ? startedToday : reviewedToday).add(wordKey(c));
    else if(!c.suspended && !isNew(c) && c.due <= now) waiting.set(wordKey(c), c.due);
  }
  const paused = newPerDay !== Infinity && reviewedToday.size + waiting.size > PAUSE_NEW_AT;
  const newLeft = Math.max(0, (paused ? 0 : newPerDay) + more.fresh - startedToday.size);
  const reviewsLeft = Math.max(0, REVIEWS_PER_DAY + more.reviews - reviewedToday.size);
  return { today, paused, newLeft, reviewsLeft, startedToday, reviewedToday, waiting };
}

// The cards to show now from a pool (one deck or all), in order: reviews first, then new words.
export function pickCards(pool, plan, now = Date.now()){
  const used = new Set(), again = [], reviews = [], fresh = [];
  const byDue = pool.filter(c => !c.suspended && c.due <= now).sort((a, b) => a.due - b.due);
  for(const c of byDue){
    const key = wordKey(c);
    if(used.has(key)) continue;
    used.add(key);
    if(isNew(c)) fresh.push(c);
    else if(plan.startedToday.has(key) || plan.reviewedToday.has(key)) again.push(c);
    else reviews.push(c);
  }
  // Words people typed in themselves come first. After that, decks take turns. Words already started
  // today count as a deck's turn, so the rest of today's list stays the same as you work through it.
  const own = fresh.filter(c => c.own), deckOf = (c) => c.deck || 'General';
  const order = Array.from(new Set(pool.map(deckOf))), turn = new Map(), seen = new Set();
  for(const c of pool){
    const key = wordKey(c);
    if(c.own || seen.has(key) || !plan.startedToday.has(key)) continue;
    seen.add(key);
    turn.set(deckOf(c), (turn.get(deckOf(c)) || 0) + 1);
  }
  const turns = fresh.filter(c => !c.own).map(c => {
    const deck = deckOf(c), round = turn.get(deck) || 0;
    turn.set(deck, round + 1);
    return { c, round, place: order.indexOf(deck) };
  }).sort((a, b) => a.round - b.round || a.place - b.place).map(x => x.c);
  const next = own.concat(turns).slice(0, plan.newLeft);
  return {
    cards: again.concat(reviews.slice(0, plan.reviewsLeft), next),
    fresh: next,
    reviewsHeld: Math.max(0, reviews.length - plan.reviewsLeft),
    newHeld: Math.max(0, fresh.length - plan.newLeft)
  };
}

// Today's new words, in order: the ones already started (from any deck), then the ones still to come.
export function wordsOfToday(cards, plan, next){
  const started = new Map();
  for(const c of cards){
    const key = wordKey(c), log = c.reviewLog || [];
    if(log.length && plan.startedToday.has(key) && !started.has(key)) started.set(key, c);
  }
  return Array.from(started.values()).sort((a, b) => a.reviewLog[0].ts - b.reviewLog[0].ts)
    .map(c => ({ card: c, state: c.interval > 0 ? 'done' : 'again' }))
    .concat(next.map(c => ({ card: c, state: 'next' })));
}

// ---- Labels ----
export function gapText(days){
  if(days === 1) return '1 day';
  if(days < 30) return days + ' days';
  if(days < 365) return Math.round(days / 30) + ' mo';
  return '1 yr';
}
export function previewInterval(card, rating, now = Date.now()){
  const clone = JSON.parse(JSON.stringify(card));
  schedule(clone, rating, now);
  return clone.interval ? gapText(clone.interval) : Math.round((clone.due - now) / MINUTE) + ' min';
}
export function dueIn(ms){
  if(ms <= 0) return 'due now';
  if(ms < 60 * MINUTE) return 'in ' + Math.ceil(ms / MINUTE) + ' min';
  return 'in ' + gapText(Math.ceil(ms / DAY));
}
