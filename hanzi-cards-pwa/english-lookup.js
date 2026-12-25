// English → Chinese lookup for the Add form. Works offline once dictionary.txt is cached.
// Plain ES module, no imports. The dictionary only loads when the Add form is first opened.

let entries = [];          // { hanzi, pinyin, literal, base, meaning, keys:[normalized meanings] }
let exact = new Map();     // normalized meaning -> [{ e, pos, verb, partial }]
let loading = null;

const clean = s => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const isVerb = s => /^\s*to\s+(?!(be|feel|get|become)\s)\S/i.test(s);
const RARE = /\((archaic|literary|old|dialect|obsolete|slang|bound form)\b/;
// "to eat" / "an apple" / "to be jealous of" -> "eat" / "apple" / "jealous"
const normalize = s => clean(s).replace(/^(to be|to feel|to get|to become|to|a|an|the) (?=\S)/, '');
const noParens = s => s.includes('(') ? s.replace(/\([^)]*\)/g, ' ') : s;
const compact = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/gi, '').toLowerCase();

function index(key, hit){
  const list = exact.get(key);
  if(!list) exact.set(key, [hit]);
  else if(!list.some(h => h.e === hit.e)) list.push(hit);
}

function addEntry(hanzi, pinyin, glosses, base, literal){
  const e = { hanzi, pinyin, literal: literal || '', base, meaning: glosses.slice(0, 4).join(' / '), keys: [] };
  entries.push(e);
  glosses.forEach((g, pos) => {
    const bare = noParens(g), verb = isVerb(bare), key = normalize(bare);
    if(!key) return;
    e.keys.push(key);
    index(key, { e, pos, verb, partial: bare !== g, rare: RARE.test(g) });
    // "to be jealous of" should also answer "jealous"; "Beijing, capital of..." should answer "Beijing"
    const short = normalize(bare.split(',')[0]).replace(/ (of|about|for|with|sb|sth|municipality|city|province)$/, '');
    if(short && short !== key) index(short, { e, pos, verb, partial: true, rare: RARE.test(g) });
  });
}

// `appWords` is the app's own vocabulary: those words rank first and keep their saved literal meaning.
// `sentences` ({hanzi, pinyin, meaning}) only match when typed in full.
export function loadLookup(appWords, sentences = []){
  if(loading) return loading;
  loading = (async () => {
    const res = await fetch('./dictionary.txt');
    if(!res.ok) throw new Error('dictionary ' + res.status);
    const text = await res.text();
    entries = []; exact = new Map();
    const app = new Map();
    appWords.forEach(w => { if(!app.has(w.hanzi)) app.set(w.hanzi, w); });
    const readings = new Map();
    const rows = [];
    text.split('\n').forEach(line => {
      if(!line || line[0] === '#') return;
      const row = line.split('\t');
      rows.push(row);
      if(app.has(row[0])){
        if(!readings.has(row[0])) readings.set(row[0], []);
        readings.get(row[0]).push(row[1]);
      }
    });
    app.forEach(w => {
      // Prefer the dictionary's spelling of the same reading, so pinyin is consistent.
      const r = readings.get(w.hanzi) || [];
      const pinyin = r.find(p => p.replace(/\s/g, '') === w.pinyin.replace(/[\s\-']/g, ''))
        || r.find(p => compact(p) === compact(w.pinyin)) || (r.length === 1 ? r[0] : w.pinyin);
      addEntry(w.hanzi, pinyin, w.meaning.split(/\s*[\/,;]\s*/), 14, w.literal);
    });
    sentences.forEach(s => addEntry(s.hanzi, s.pinyin, [s.meaning.replace(/,/g, '')], 0));
    rows.forEach(([hanzi, pinyin, level, freq, meaning]) => {
      // Common words and low HSK levels first; names and places last.
      let base = Math.log10(1 + Math.abs(freq)) * 2;
      if(level) base += 6 - Number(level) * 0.6;
      if(pinyin[0] !== pinyin[0].toLowerCase()) base -= 2;
      if(freq[0] === '-') base -= 5; // a less usual reading of this word
      addEntry(hanzi, pinyin, meaning.split('/'), base);
    });
  })().catch(err => { loading = null; throw err; });
  return loading;
}

// Everyday words where the statistics alone would put a stiffer or narrower word first.
const PREFERRED = {
  'a bit': '一点儿', angry: '生气', chess: '国际象棋', dream: '梦', 'how much': '多少', jealous: '嫉妒', once: '曾经', peace: '和平', see: '看', sick: '生病', teach: '教', will: '会',
};

function rankExact(key, verbQuery){
  const pick = Object.hasOwn(PREFERRED, key) ? PREFERRED[key] : null;
  const hits = (exact.get(key) || []).slice();
  if(pick && !hits.some(m => m.e.hanzi === pick)){
    const e = entries.filter(x => x.hanzi === pick).sort((a, b) => b.base - a.base)[0];
    if(e) hits.push({ e, pos: 0, verb: false, partial: false });
  }
  return hits.map(m => ({
    e: m.e,
    score: (m.e.hanzi === pick ? 30 : 0) + m.e.base - m.pos * 1.5 - (m.rare ? 6 : m.partial ? 2 : 0) + (verbQuery ? (m.verb ? 5 : -5) : 0)
  }));
}

function singulars(key){
  const out = [];
  if(/ies$/.test(key)) out.push(key.slice(0, -3) + 'y');
  if(/es$/.test(key)) out.push(key.slice(0, -2));
  if(/[^s]s$/.test(key)) out.push(key.slice(0, -1));
  return out;
}

// Returns { exact, items }. `exact` is true when items[0] really means the query, so it's safe to auto-fill.
export function lookupEnglish(query, limit = 6){
  const q = noParens(query);
  const keys = [q, ...q.split(/[\/;,]/)].map(normalize).filter((k, i, all) => k && all.indexOf(k) === i);
  if(!keys.length) return { exact: false, items: [] };
  const verb = isVerb(q);

  let hits = keys.flatMap(k => rankExact(k, verb));
  if(!hits.length) hits = keys.flatMap(singulars).flatMap(k => rankExact(k, verb));
  const isExact = hits.length > 0;

  // Nothing means exactly this: offer entries whose meaning contains every word typed.
  if(!isExact && keys[0].length > 1){
    const parts = keys[0].split(' ');
    for(const e of entries){
      let best = Infinity;
      for(const k of e.keys){
        if(!k.includes(parts[0])) continue;
        const words = k.split(' ');
        if(words.length < best && parts.every(p => words.includes(p))) best = words.length;
      }
      if(best < Infinity) hits.push({ e, score: e.base - (best - parts.length) * 2 });
    }
  }

  hits.sort((a, b) => b.score - a.score);
  const seen = new Set(), items = [];
  for(const { e } of hits){
    if(seen.has(e.hanzi)) continue;
    seen.add(e.hanzi);
    items.push({ hanzi: e.hanzi, pinyin: e.pinyin, meaning: e.meaning, literal: e.literal });
    if(items.length === limit) break;
  }
  return { exact: isExact, items };
}
