// Finds the native recording of a word. Used by the sound button and by Say it.
// Two characters or more: a recording of the whole word. One character: a recording of that syllable, chosen by its pinyin.
let load = null;
export const loadIndex = () => (load ||= fetch('./audio/index.json').then(r => { if(!r.ok) throw new Error('audio index'); return r.json(); })
  .then(j => ({ words: j.words, syllables: new Map(j.syllables.map(s => [s.replace('!', ''), !s.endsWith('!')])) }))
  .catch(err => { load = null; throw err; }));

// "zhàn" -> "zhan4", the name of its recording
export function clipName(p){
  let tone = 5, base = '';
  for(const c of p.normalize('NFD')){
    const t = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 }[c];
    if(t) tone = t; else if(c === '\u0308') base = base.replace(/u$/, 'v'); else base += c;
  }
  return base + tone;
}

// { url, cuts, drawable }, or null when there is no recording.
// `cuts` says where each syllable starts. `drawable` means its pitch is clear enough for a graph.
export function findNative(index, hanzi, pinyin){
  const han = (hanzi.match(/\p{Script=Han}/gu) || []).join('');
  if([...han].length === 1){
    const n = clipName((pinyin || '').trim().toLowerCase());
    return index.syllables.has(n) ? { url: `./audio/s-${n}.mp3`, cuts: null, drawable: index.syllables.get(n) } : null;
  }
  if(!Object.hasOwn(index.words, han)) return null;
  const cuts = index.words[han];
  return { url: `./audio/w-${[...han].map(c => c.codePointAt(0).toString(16)).join('-')}.mp3`, cuts, drawable: Array.isArray(cuts) };
}
