// The "Say it" panel: records the learner and draws their pitch over a native speaker's.
// Plain DOM, separate from the main template. Recordings stay in memory and are never saved or sent.
import { RATE, POINTS, analyse, compare, guideShape, pitchNow, syllables, tonesOf } from './pitch.js';

const FULL_FEEDBACK_MAX = 6;   // beyond this many syllables, splitting a recording is too unreliable to grade each one
const GOAL = { 1: 'stay high and level', 2: 'rise, like asking "huh?"', 3: 'go low, then lift a little at the end', 4: 'drop sharply from high to low', 5: 'be short and light' };
const DID = { level: 'stayed fairly level', rise: 'rose', fall: 'fell', dip: 'dipped and came back up' };
const FITS = { 1: ['level'], 2: ['rise', 'dip'], 3: ['dip', 'fall'], 4: ['fall'] };   // only name another tone if it matches the movement described
const VERDICT = { match: ['✓', 'Good match'], close: ['~', 'Close'], off: ['✕', 'Different'], none: ['?', 'Not heard'] };

let ctx = null, indexLoad = null;
const audio = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
const loadIndex = () => (indexLoad ||= fetch('./audio/index.json').then(r => { if(!r.ok) throw new Error('audio index'); return r.json(); })
  .then(j => ({ words: j.words, syllables: new Map(j.syllables.map(s => [s.replace('!', ''), !s.endsWith('!')])) }))
  .catch(err => { indexLoad = null; throw err; }));

async function to16k(buffer){
  const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.max(1, Math.ceil(buffer.duration * RATE)), RATE);
  const src = off.createBufferSource(); src.buffer = buffer; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

// "zhàn" -> "zhan4", the name of its recording
function clipName(p){
  let tone = 5, base = '';
  for(const c of p.normalize('NFD')){
    const t = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 }[c];
    if(t) tone = t; else if(c === '\u0308') base = base.replace(/u$/, 'v'); else base += c;
  }
  return base + tone;
}

async function loadNative(card, syl){
  const idx = await loadIndex(), han = (card.hanzi.match(/\p{Script=Han}/gu) || []).join('');
  let file = '', drawable = false, cuts = null;
  if([...han].length === 1){
    const n = clipName(syl[0].pinyin);
    if(idx.syllables.has(n)){ file = `s-${n}`; drawable = idx.syllables.get(n); }
  }else if(Object.hasOwn(idx.words, han)){
    file = 'w-' + [...han].map(c => c.codePointAt(0).toString(16)).join('-'); cuts = idx.words[han]; drawable = Array.isArray(cuts);
  }
  if(!file) return null;
  const res = await fetch(`./audio/${file}.mp3`);
  if(!res.ok) return null;
  const bytes = await res.arrayBuffer();
  const buffer = await new Promise((ok, no) => audio().decodeAudioData(bytes, ok, no));   // callback form: older Safari
  const pitch = drawable ? analyse(await to16k(buffer)) : null;
  if(pitch && cuts) pitch.cuts = [0, ...cuts, pitch.length];   // where each syllable starts, worked out in advance
  return { buffer, pitch };
}

// iPhones keep sound quiet or in the earpiece while the page is in recording mode, so say which mode we're in.
const audioMode = type => { try{ if(navigator.audioSession) navigator.audioSession.type = type; }catch(e){} };

// Joins pieces of recordings, evened out in volume, into one WAV file.
function toWav(list){
  const rate = 24000, gap = Math.round(rate * 0.25), parts = list.map(({ buffer, from = 0, to = buffer.duration }) => {
    const x = buffer.getChannelData(0), a = Math.max(0, from), n = Math.max(1, Math.floor((Math.min(buffer.duration, to) - a) * rate)), step = buffer.sampleRate / rate, out = new Float32Array(n);
    let peak = 0.02;
    for(let i = 0; i < n; i++){ const t = a * buffer.sampleRate + i * step, k = Math.floor(t), v = x[k] || 0; out[i] = v + ((x[k + 1] || 0) - v) * (t - k); peak = Math.max(peak, Math.abs(out[i])); }
    const fade = Math.min(120, n >> 1);
    for(let i = 0; i < n; i++) out[i] *= 0.85 / peak * Math.min(1, i / fade, (n - 1 - i) / fade);
    return out;
  });
  const total = parts.reduce((s, q) => s + q.length + gap, 0), v = new DataView(new ArrayBuffer(44 + total * 2));
  const word = (at, str) => [...str].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + total * 2, true); word(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); word(36, 'data'); v.setUint32(40, total * 2, true);
  let at = 44; for(const q of parts){ for(const x of q){ v.setInt16(at, x * 32767, true); at += 2; } at += gap * 2; }
  return new Blob([v], { type: 'audio/wav' });
}

// "nǐ" said as tone 2 -> "ní"
const MARKS = ['', '\u0304', '\u0301', '\u030c', '\u0300'];
const withTone = (p, tone) => p.normalize('NFD').replace(/[\u0304\u0301\u030c\u0300]/, MARKS[tone]).normalize('NFC');

const el = (tag, style, text) => { const e = document.createElement(tag); if(style) e.style.cssText = style; if(text != null) e.textContent = text; return e; };
const svg = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for(const k in attrs) e.setAttribute(k, attrs[k]); return e; };

export function openPronounce({ hanzi, pinyin, meaning, theme: t, speak }){
  const card = { hanzi, pinyin }, syl = syllables(hanzi, pinyin);
  const mono = "font-family:'JetBrains Mono',monospace;", serif = "font-family:'Noto Serif SC','PingFang SC','Microsoft YaHei',serif;";
  const pill = `${mono} font-size:12px; padding:10px 16px; min-height:42px; border-radius:22px; cursor:pointer; background:none; border:1px solid ${t.rule}; color:${t.ink};`;
  const dlg = el('dialog', `width:min(560px, calc(100vw - 20px)); max-width:none; max-height:calc(100dvh - 20px); overflow:auto; box-sizing:border-box; padding:20px; border:1px solid ${t.rule}; border-radius:18px; background:${t.card}; color:${t.ink}; font-family:'Source Serif 4',serif;`);
  dlg.setAttribute('aria-label', `Say ${hanzi}`);
  const opener = document.activeElement;
  let closed = false, native = null, mine = null, result = null, picked = -1, rec = null, playUrl = '';
  const player = new Audio();

  // Header
  const head = el('div', 'display:flex; justify-content:space-between; align-items:flex-start; gap:12px;');
  const title = el('div', 'min-width:0;');
  title.append(el('div', `${serif} font-weight:700; font-size:${hanzi.length > 6 ? 20 : 30}px; line-height:1.3;`, hanzi), el('div', `color:${t.seal}; font-style:italic; font-size:16px;`, pinyin), el('div', `color:${t.inkSoft}; font-size:14px;`, meaning));
  const x = el('button', `background:none; border:none; color:${t.inkSoft}; font-size:20px; width:42px; height:42px; margin:-8px -8px 0 0; cursor:pointer;`, '✕');
  x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => dlg.close();
  head.append(title, x);
  const chartBox = el('div', 'overflow-x:auto; margin:14px 0 6px;');
  const legend = el('div', 'display:flex; flex-wrap:wrap; gap:8px; margin:8px 0;');
  const detail = el('div', `min-height:44px; font-size:14.5px; line-height:1.5; color:${t.ink}; margin:10px 0 14px;`); detail.setAttribute('role', 'status');
  const go = el('button', `${mono} display:block; width:100%; min-height:50px; border-radius:25px; border:1px solid ${t.seal}; background:${t.seal}; color:${t.card}; font-size:14px; cursor:pointer;`, 'Record');
  go.type = 'button';
  const foot = el('div', `font-size:11.5px; line-height:1.5; color:${t.inkSoft}; margin-top:12px;`);
  const sure = el('div', 'margin:0 0 16px;');
  dlg.append(head, chartBox, legend, detail, sure, go, foot);
  dlg.addEventListener('keydown', e => e.stopPropagation());   // keep the card shortcuts from firing underneath
  dlg.addEventListener('click', e => { e.stopPropagation(); if(e.target === dlg){ const b = dlg.getBoundingClientRect(); if(e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dlg.close(); } });
  dlg.addEventListener('close', () => { closed = true; stopSound(); if(rec) rec.cancel(); dlg.remove(); if(opener && opener.focus) opener.focus(); });
  document.body.append(dlg); dlg.showModal(); go.focus();

  if(!syl){
    detail.textContent = "I can't match this card's pinyin to its characters, so there's nothing to compare with. Edit the card so it has one pinyin syllable, with its tone mark, for each character.";
    go.remove(); return;
  }
  const tones = tonesOf(syl.map(s => s.pinyin), syl.map(s => s.hanzi).join('')), n = syl.length, graded = n <= FULL_FEEDBACK_MAX;

  // ---- Sound ----
  // Played through an ordinary audio element: iPhones mute Web Audio when the ringer switch is on silent.
  function stopSound(){ player.pause(); if(playUrl){ URL.revokeObjectURL(playUrl); playUrl = ''; } }
  function play(list){       // [{ buffer, from, to }] one after another
    stopSound(); audioMode('playback');
    playUrl = URL.createObjectURL(toWav(list)); player.src = playUrl;
    player.play().catch(err => { if(!closed && err.name !== 'AbortError') say("Your browser wouldn't play the sound. Tap the button again, and check that your volume is up."); });
  }
  const voiceOnly = () => ({ buffer: mine.buffer, from: mine.pitch.startSec - 0.15, to: mine.pitch.endSec + 0.25 });   // skip the silence around it
  const piece = (rec, cuts, i) => ({ buffer: rec.buffer, from: (rec.pitch.from + cuts[i]) / 100 - 0.03, to: (rec.pitch.from + cuts[i + 1]) / 100 + 0.04 });

  // ---- Chart ----
  const H = 210, TOP = 14, BOTTOM = 62;
  function draw(live){
    const colW = Math.max(76, Math.floor((chartBox.clientWidth || 320) / n)), W = colW * n;
    const refs = result ? result.syllables.map(s => s.ref) : nativeShape(), mes = result ? result.syllables.map(s => s.heard ? s.me : []) : [];
    const vals = [...refs, ...(live ? [live.map(p => p[1])] : mes)].flat().filter(v => !isNaN(v)).sort((a, b) => a - b);
    let lo = vals[Math.floor(vals.length * 0.01)] - 1.5, hi = vals[Math.ceil(vals.length * 0.99) - 1] + 1.5;
    if(hi - lo < 11){ const c = (hi + lo) / 2; lo = c - 5.5; hi = c + 5.5; }
    const Y = v => TOP + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo) * (H - TOP - BOTTOM);
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'group', 'aria-label': 'Pitch of each syllable, native and yours' });
    s.style.cssText = 'display:block; touch-action:manipulation;';
    const marks = svg('g', { 'pointer-events': 'none' });
    const line = (pts, color, width, opacity) => {
      let d = '', pen = false;
      pts.forEach(([px, v]) => { if(isNaN(v)){ pen = false; return; } d += `${pen ? 'L' : 'M'}${px.toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
      marks.append(svg('path', { d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity }));
    };
    const colX = (i, k) => i * colW + colW * (0.12 + 0.76 * k / (POINTS - 1));
    syl.forEach((sy, i) => {
      const r = result && result.syllables[i], v = !graded || !r ? null : r.heard ? r.verdict : 'none';
      const g = svg('g', { role: 'button', tabindex: 0, 'aria-label': `${sy.hanzi} ${sy.pinyin}, tone ${tones[i] === 5 ? 'neutral' : tones[i]}${v ? ', ' + VERDICT[v][1] : ''}`, 'aria-pressed': picked === i });
      g.style.cursor = 'pointer';
      g.append(svg('rect', { x: i * colW + 2, y: 2, width: colW - 4, height: H - 4, rx: 10, fill: picked === i ? t.jadeLight : 'transparent', stroke: picked === i ? t.jade : t.ruleLight }));
      const text = (str, y, size, fill, font, weight) => { const e = svg('text', { x: (i + 0.5) * colW, y, 'text-anchor': 'middle', 'font-size': size, fill, 'font-weight': weight || 400 }); e.style.fontFamily = font; e.textContent = str; g.append(e); };
      text(sy.hanzi, H - 40, 18, t.ink, "'Noto Serif SC','PingFang SC','Microsoft YaHei',serif", 700);
      text(shown(i), H - 24, 12.5, t.seal, "'Source Serif 4',serif");
      if(v) text(VERDICT[v].join(' '), H - 8, 11, v === 'match' ? t.jade : v === 'off' ? t.seal : t.inkSoft, "'JetBrains Mono',monospace", 600);
      const pick = () => choose(i);
      g.addEventListener('click', pick);
      g.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); pick(); chartBox.querySelectorAll('g[role=button]')[i].focus(); } });
      s.append(g);
    });
    refs.forEach((r, i) => line(r.map((v, k) => [colX(i, k), v]), t.jade, 9, live ? 0.25 : 0.4));
    if(live) line(live.map(([f, v]) => [W * (0.03 + 0.94 * f), v]), t.seal, 3, 1);
    else mes.forEach((m, i) => line(m.map((v, k) => [colX(i, k), v]), t.seal, 3.5, 1));
    s.append(marks);
    const keep = chartBox.scrollLeft; chartBox.replaceChildren(s); chartBox.scrollLeft = keep;
  }
  // Tone changes are shown as written -> said, because the line follows how it's said.
  const shown = i => { const p = syl[i].pinyin; return tonesOf([p])[0] === tones[i] ? p : `${p} → ${withTone(p, tones[i])}`; };
  const nativeCuts = () => compare(native.pitch, native.pitch, tones).refCuts;
  let shapeCache = null;
  function nativeShape(){
    if(!native || !native.pitch) return guideShape(tones);
    return (shapeCache ||= compare(native.pitch, native.pitch, tones).syllables.map(s => s.ref));
  }

  // ---- Words under the chart ----
  function key(color, w, label, onclick, hint){
    const b = el(onclick ? 'button' : 'span', `${pill} display:inline-flex; align-items:center; gap:8px; ${onclick ? '' : 'cursor:default; border-color:transparent; padding-left:4px;'}`);
    if(onclick){ b.type = 'button'; b.onclick = onclick; b.setAttribute('aria-label', hint); }
    if(color) b.append(el('span', `width:20px; height:${w}px; border-radius:5px; background:${color}; opacity:${w > 5 ? 0.5 : 1};`));
    b.append(document.createTextNode(label));
    return b;
  }
  function drawLegend(){
    const real = native && native.pitch;
    legend.replaceChildren();
    if(native) legend.append(key(t.jade, 8, real ? '▶ Native' : '▶ Native voice', () => play([native]), 'Play the native speaker'));
    else legend.append(key(t.jade, 8, '▶ Computer voice', () => { stopSound(); speak(hanzi); }, 'Play the computer voice'));
    if(mine) legend.append(key(t.seal, 3, '▶ You', () => play([voiceOnly()]), 'Play your recording'));
    if(mine && native) legend.append(key('', 0, '▶ Both', () => play([native, voiceOnly()]), 'Play the native speaker, then your recording'));
    foot.textContent = (real ? 'Green is a native speaker. ' : 'Green is the standard shape of each tone' + (native ? '' : ", because there's no native recording of this one") + '. ')
      + 'It compares tones only, not consonants or vowels. Your recording stays on this device and is gone when you close this.';
    if(native){
      const a = el('a', 'color:inherit;', 'Audio-CMN'); a.href = 'https://github.com/hugolpz/audio-cmn'; a.target = '_blank'; a.rel = 'noopener';
      const l = el('a', 'color:inherit;', 'CC BY-SA 4.0'); l.href = 'https://creativecommons.org/licenses/by-sa/4.0/'; l.target = '_blank'; l.rel = 'noopener';
      foot.append(' Native audio: ', a, ' by Chen Wang, Yue Tan, Nicolas Vion and Hugo Pierre Lopez (', l, ').');
    }
  }
  const say = msg => { detail.textContent = msg; };
  // How sure the tone recogniser was, as one bar per tone. `i` is the syllable, or -1 for none.
  function drawSure(i){
    sure.replaceChildren();
    const r = graded && result && i >= 0 && result.syllables[i];
    if(!r || !r.heard) return;
    sure.append(el('div', `${mono} font-size:11px; color:${t.inkSoft}; margin-bottom:8px;`, `What it heard in your ${syl[i].hanzi}`));
    r.chances.forEach((p, k) => {
      const goal = k + 1 === tones[i], pct = Math.round(p * 100);
      if(k === 4 && !goal && pct < 5) return;
      const row = el('div', 'display:flex; align-items:center; gap:10px; margin-bottom:6px; font-size:13.5px;');
      const track = el('div', `flex:1; height:12px; border-radius:6px; overflow:hidden; background:${t.ruleLight};`);
      track.append(el('div', `height:100%; width:${pct}%; border-radius:6px; background:${goal ? t.jade : t.inkFaint};`));
      row.append(el('span', `width:112px; ${goal ? `font-weight:600; color:${t.jade};` : ''}`, (k === 4 ? 'Neutral' : `Tone ${k + 1}`) + (goal ? ' (goal)' : '')), track, el('span', 'width:40px; text-align:right;', pct + '%'));
      sure.append(row);
    });
  }
  const toneName = k => k === 5 ? 'Neutral tone' : `Tone ${k}`;
  function explain(i){
    const s = syl[i], k = tones[i], goal = k === 3 && i < n - 1 ? 'stay low' : GOAL[k];
    const marked = tonesOf([s.pinyin])[0], changed = marked !== k;
    let out = changed ? `${s.hanzi} is written ${s.pinyin} but said ${withTone(s.pinyin, k)} (tone ${k}) before the next syllable, so it should ${goal}.` : `${s.hanzi} ${s.pinyin}: ${toneName(k)} should ${goal}.`;
    const r = result && result.syllables[i];
    if(!r || !graded) return out;
    if(!r.heard) return out + " I couldn't hear a clear pitch here. Try a little louder.";
    if(r.verdict === 'match') return out + ' Yours matches well.';
    out += ` Yours ${DID[r.move]}${r.like && FITS[r.like].includes(r.move) ? `, so it sounded more like tone ${r.like}` : ''}.`;
    if(k === 4 && r.move === 'fall') out += ' Start higher and drop faster.';
    if(k === 2 && r.move === 'rise') out += ' Keep climbing right to the end.';
    if(k === 3 && r.move === 'fall') out += ' Fall less, and settle low.';
    return out;
  }
  function choose(i){
    picked = i; draw(); say(explain(i)); drawSure(i);
    const parts = [];
    if(result && result.refCuts && native) parts.push(piece(native, result.refCuts, i));
    else if(native && native.pitch) parts.push(piece(native, nativeCuts(), i));
    if(result && graded) parts.push(piece(mine, result.myCuts, i));
    if(parts.length) play(parts);
  }
  function summary(){
    if(!graded) return "Here's your melody over the standard tones. In long sentences the lines are only a rough match, so I don't mark each syllable. Tap one to see its tone.";
    const v = result.syllables.map(s => s.heard ? s.verdict : 'none'), good = v.filter(q => q === 'match').length;
    if(good === n) return n === 1 ? 'Good match! ' + explain(0) : 'Every tone matches well. Tap a syllable to see how sure it was.';
    const worst = ['off', 'none', 'close'].map(q => v.indexOf(q)).find(q => q >= 0);
    return (n > 1 ? `${good} of ${n} tones match well. ` : '') + explain(worst) + (n > 1 ? ' Tap a syllable to hear that part and see what it heard.' : '');
  }

  // ---- Recording ----
  async function record(){
    stopSound(); if('speechSynthesis' in window) speechSynthesis.cancel();
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return say("This browser can't record sound here. Try Chrome or Safari, using the https address.");
    let cancelled = false, stream; audioMode('play-and-record'); const a = audio(); a.resume();
    rec = { cancel(){ cancelled = true; }, stop(){ cancelled = true; } };
    go.textContent = 'Waiting for the microphone…'; go.disabled = true;
    try{
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
      await a.resume();
    }catch(err){
      if(stream) stream.getTracks().forEach(k => k.stop());
      rec = null; go.disabled = false; go.textContent = 'Record';
      return say(err.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it for this site in your browser settings, then tap Record again.'
        : err.name === 'NotFoundError' ? 'No microphone found. Connect one, then tap Record again.' : "Couldn't start the microphone. Close other apps that may be using it, then try again.");
    }
    if(cancelled || closed){ stream.getTracks().forEach(k => k.stop()); rec = null; return; }
    result = null; mine = null; picked = -1; drawLegend(); draw(); drawSure(-1);
    go.disabled = false; go.textContent = '■ Stop'; go.setAttribute('aria-label', 'Stop recording'); say(`Listening… say ${hanzi}`);
    const src = a.createMediaStreamSource(stream), tap = a.createScriptProcessor(2048, 1, 1), mute = a.createGain(); mute.gain.value = 0;
    const chunks = [], step = a.sampleRate / RATE, trail = [], limit = 4 + n * 0.8, expect = 0.5 + n * 0.32;
    let total = 0, first = 0, last = 0, tail = new Float32Array(0), heard = 0;
    const finish = async (keep) => {
      if(!rec) return; rec = null;
      tap.onaudioprocess = null; src.disconnect(); tap.disconnect(); mute.disconnect(); stream.getTracks().forEach(k => k.stop()); a.suspend(); audioMode('playback');
      go.textContent = 'Record again'; go.removeAttribute('aria-label');
      if(!keep || closed) return;
      if(!total){ draw(); return say("I didn't get any sound. Tap Record and try again."); }
      const buffer = a.createBuffer(1, total, a.sampleRate), out = buffer.getChannelData(0); let p = 0; chunks.forEach(c => { out.set(c, p); p += c.length; });
      const pitch = analyse(await to16k(buffer)); if(closed) return;
      if(!pitch || pitch.length < 6 * n){ draw(); return say("I couldn't hear a clear voice. Move closer to the microphone and try again."); }
      mine = { buffer, pitch }; result = compare(pitch, native && native.pitch, tones);
      drawLegend(); draw(); drawSure(n === 1 ? 0 : -1); say(summary() + (pitch.clipped ? ' (The recording was very loud, so try from a little further away.)' : ''));
    };
    rec = { cancel: () => finish(false), stop: () => finish(true) };
    tap.onaudioprocess = e => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0)); chunks.push(d); total += d.length;
      const now = total / a.sampleRate, joined = new Float32Array(tail.length + d.length); joined.set(tail); joined.set(d, tail.length);
      const need = Math.ceil(780 * step); tail = joined.slice(-need);
      if(tail.length >= need){
        const low = new Float32Array(Math.floor(tail.length / step));
        for(let i = 0; i < low.length; i++){ const from = Math.floor(i * step), to = Math.max(from + 1, Math.floor((i + 1) * step)); let s = 0; for(let k = from; k < to; k++) s += tail[k]; low[i] = s / (to - from); }
        const hz = pitchNow(low);
        if(hz){ heard++; if(heard === 2) first = now; if(heard > 1) last = now; }
        if(first) trail.push([now - first, hz ? 12 * Math.log2(hz) : NaN]);
        const v = trail.map(q => q[1]).filter(q => !isNaN(q)).sort((p, q) => p - q);
        if(v.length > 1){ const mid = v[v.length >> 1], span = Math.max(expect, now - first); draw(trail.map(([s, q]) => [s / span, Math.abs(q - mid) > 11 ? NaN : q - mid])); }
      }
      if((first && now - last > (n > 4 ? 1.3 : 0.9)) || now > limit + (first || 0) || (!first && now > 6)) finish(true);
    };
    src.connect(tap); tap.connect(mute); mute.connect(a.destination);
  }
  go.onclick = () => rec ? rec.stop() : record();

  // ---- Start ----
  draw(); drawLegend(); say('Loading the native recording…'); go.disabled = true;
  loadNative(card, syl).then(r => { native = r; }, () => {}).then(() => {
    if(closed) return;
    go.disabled = false; draw(); drawLegend();
    say('Listen first, then tap Record and say it at a normal pace. It stops by itself when you finish.'); go.focus();
  });
}
