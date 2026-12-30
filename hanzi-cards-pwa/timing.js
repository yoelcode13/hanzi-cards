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
// Each day has one learning deck and a fixed list of new words from it. New words from anywhere else are
// optional, and only show up when the user asks for more.
// saved = { day, deck, words, more, reviews }: words holds word keys, in order, and more is how many
// extra words they asked for. The goal is newPerDay + more, whichever decks the words come from.
const firstTs = (c) => c.reviewLog && c.reviewLog.length ? c.reviewLog[0].ts : 0;
const deckOf = (c) => c.deck || 'General';
export const ALL_DECKS = 'All';   // chosen as the learning deck, it takes new words from every deck in turn

function pickLearningDeck(cards){   // when none is chosen yet: the deck they last started a word in
  let best = null;
  const open = new Set(cards.filter(c => isNew(c) && !c.suspended).map(deckOf));
  for(const c of cards) if(firstTs(c) && open.has(deckOf(c)) && (!best || firstTs(c) > firstTs(best))) best = c;
  return best ? deckOf(best) : open.size ? Array.from(open)[0] : cards.length ? deckOf(cards[0]) : '';
}

// New words, each once. Words people typed in themselves come first, then the learning deck.
function newWords(pool, skip, learningDeck){
  const found = new Map();
  const rank = (c) => c.own ? 0 : deckOf(c) === learningDeck ? 1 : 2;
  for(const c of pool.filter(c => isNew(c) && !c.suspended).sort((a, b) => rank(a) - rank(b) || a.due - b.due)){
    const key = wordKey(c);
    if(!skip.has(key) && !found.has(key)) found.set(key, c);
  }
  return found;
}

// One word from each deck in turn, starting with the decks that have waited longest for a new word.
function mixedNewWords(cards, skip){
  const last = new Map();
  for(const c of cards) last.set(deckOf(c), Math.max(last.get(deckOf(c)) || 0, firstTs(c)));
  const piles = Array.from(last.keys()).sort((a, b) => last.get(a) - last.get(b))
    .map(deck => Array.from(newWords(cards.filter(c => deckOf(c) === deck), skip, deck)));
  const mixed = new Map();
  for(let i = 0; piles.some(p => i < p.length); i++) for(const p of piles) if(i < p.length && !mixed.has(p[i][0])) mixed.set(...p[i]);
  return mixed;
}

export function todayPlan(cards, newPerDay, saved, now = Date.now()){
  const today = dayStart(now), same = !!saved && saved.day === today;
  const startedToday = new Map(), reviewedToday = new Set(), waiting = new Set(), unseen = new Set();
  for(const c of cards){
    const log = c.reviewLog || [], n = log.length, key = wordKey(c);
    if(isNew(c) && !c.suspended) unseen.add(key);
    if(n && log[n - 1].ts >= today){ if(log[0].ts >= today) startedToday.set(key, log[0].ts); else reviewedToday.add(key); }
    else if(!c.suspended && !isNew(c) && c.due <= now) waiting.add(key);
  }
  const paused = newPerDay !== Infinity && reviewedToday.size + waiting.size > PAUSE_NEW_AT;
  const deck = saved && (saved.deck === ALL_DECKS || cards.some(c => deckOf(c) === saved.deck)) ? saved.deck : pickLearningDeck(cards);
  const open = deck === ALL_DECKS ? mixedNewWords(cards, new Set()) : newWords(cards.filter(c => deckOf(c) === deck), new Set(), deck);

  // The goal only changes when they ask for more. It's lower only if there aren't that many new words in any deck.
  const more = same ? saved.more || 0 : 0, asked = (paused ? 0 : newPerDay) + more;
  for(const k of startedToday.keys()) unseen.delete(k);
  const goal = startedToday.size + Math.min(unseen.size, Math.max(0, asked - startedToday.size));

  // Words already started keep their place. The rest come from the learning deck, as far as it has them.
  let words = same ? saved.words.filter(k => startedToday.has(k) || open.has(k)) : [];
  const listed = new Set(words);
  for(const k of Array.from(startedToday.keys()).sort((a, b) => startedToday.get(a) - startedToday.get(b))) if(!listed.has(k)){ listed.add(k); words.push(k); }
  let room = goal - startedToday.size;
  words = words.filter(k => startedToday.has(k) || room-- > 0);
  for(const k of open.keys()){ if(words.length >= goal) break; if(!words.includes(k)) words.push(k); }

  const reviews = same ? saved.reviews || 0 : 0;
  const reviewsLeft = Math.max(0, REVIEWS_PER_DAY + reviews - reviewedToday.size);
  return { today, deck, paused, words, goal, left: goal - startedToday.size, unseen: unseen.size, reviewsLeft, startedToday, reviewedToday,
    save: { day: today, deck, words, more, reviews } };
}

// The cards to show now from a pool (one deck or all), in order: reviews first, then today's new words.
export function pickCards(pool, plan, now = Date.now()){
  const used = new Set(), again = [], reviews = [], fresh = new Map();
  const place = new Map(plan.words.map((k, i) => [k, i]));
  const byDue = pool.filter(c => !c.suspended && c.due <= now).sort((a, b) => a.due - b.due);
  for(const c of byDue){
    const key = wordKey(c);
    if(used.has(key)) continue;
    used.add(key);
    if(isNew(c)){ if(place.has(key)) fresh.set(key, c); }
    else if(plan.startedToday.has(key) || plan.reviewedToday.has(key)) again.push(c);
    else reviews.push(c);
  }
  const next = Array.from(fresh.keys()).sort((a, b) => place.get(a) - place.get(b)).map(k => fresh.get(k));
  return {
    cards: again.concat(reviews.slice(0, plan.reviewsLeft), next),
    reviewsHeld: Math.max(0, reviews.length - plan.reviewsLeft),
    held: Array.from((plan.deck === ALL_DECKS ? mixedNewWords(pool, place) : newWords(pool, place, plan.deck)).keys())   // new words they could still ask for
  };
}

// Study shows one deck at a time (or all of them). New words only ever come from the learning deck.
// They come first whenever one is ready. A word marked Again or Hard waits its few minutes while other
// cards fill the gap, then goes to the front. If nothing else is left, it comes back early.
// With reviewsFirst (the reviews button), reviews come before words not started yet.
export function pickForDeck(cards, plan, deck, now = Date.now(), reviewsFirst = false){
  const inDeck = deck === ALL_DECKS ? cards : cards.filter(c => deckOf(c) === deck);
  const home = deck === ALL_DECKS || plan.deck === ALL_DECKS || deck === plan.deck;
  const picked = pickCards(home ? inDeck : inDeck.filter(c => !isNew(c)), plan, now);
  const source = deck === ALL_DECKS && plan.deck !== ALL_DECKS ? cards.filter(c => deckOf(c) === plan.deck) : inDeck;
  const begun = (c) => plan.startedToday.has(wordKey(c)), old = picked.cards.filter(c => !isNew(c));
  const fresh = picked.cards.filter(isNew), reviews = old.filter(c => !begun(c));
  const used = new Set(), waiting = [];
  for(const c of inDeck){
    if(c.suspended || isNew(c) || c.interval > 0 || c.due <= now || used.has(wordKey(c))) continue;
    used.add(wordKey(c)); waiting.push(c);
  }
  return { ...picked, held: pickCards(source, plan, now).held,
    cards: old.filter(begun).concat(reviewsFirst ? reviews : fresh, reviewsFirst ? fresh : reviews, waiting.sort((a, b) => a.due - b.due)) };
}

// A deck can only be the learning deck if it has words that haven't been started.
export function hasNewWords(cards, deck){
  return cards.some(c => (deck === ALL_DECKS || deckOf(c) === deck) && !c.suspended && isNew(c));
}

// Takes the new words left for today from another deck. The goal stays the same.
export function switchLearningDeck(cards, newPerDay, saved, deck, now = Date.now()){
  const before = todayPlan(cards, newPerDay, saved, now);
  return todayPlan(cards, newPerDay, { ...before.save, deck, words: before.words.filter(k => before.startedToday.has(k)) }, now).save;
}

// "Learn 10 more": the only thing that raises the goal.
export function learnMore(cards, newPerDay, saved, count = 10, now = Date.now()){
  const plan = todayPlan(cards, newPerDay, saved, now), base = plan.paused ? 0 : newPerDay;
  return { ...plan.save, more: Math.max(base + plan.save.more, plan.startedToday.size) + count - base };
}

// Today's list with how each word is going.
export function wordsOfToday(cards, plan){
  const byKey = new Map();
  for(const c of cards){ const k = wordKey(c); if(!byKey.has(k) || deckOf(c) === plan.deck) byKey.set(k, c); }
  return plan.words.filter(k => byKey.has(k)).map(k => {
    const card = byKey.get(k);
    return { key: k, card, state: !plan.startedToday.has(k) ? 'next' : card.interval > 0 ? 'done' : 'again' };
  });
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
