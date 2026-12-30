// The "Say it" panel: hear the word, say it, hear both. Draws the learner's pitch over a native speaker's,
// but only when there is a native recording with a clear pitch: never a made-up line.
// Plain DOM, separate from the main template. Recordings stay in memory and are never saved or sent.
import { RATE, POINTS, analyse, compare, pitchNow, syllables, tonesOf } from './pitch.js';
import { findNative, loadIndex } from './native.js';

const FULL_FEEDBACK_MAX = 6;   // beyond this many syllables, splitting a recording is too unreliable to grade each one
const GOAL = { 1: 'stay high and level', 2: 'rise, like asking "huh?"', 3: 'go low, then lift a little at the end', 4: 'drop sharply from high to low', 5: 'be short and light' };
const SHOWS = { 1: 'stays high and level', 2: 'climbs', 3: 'goes low, then lifts a little', 4: 'drops sharply', 5: 'is short and light' };   // the same goals, as seen on the graph
const DID = { level: 'stayed fairly level', rise: 'rose', fall: 'fell', dip: 'dipped and came back up' };
const FITS = { 1: ['level'], 2: ['rise', 'dip'], 3: ['dip', 'fall'], 4: ['fall'] };   // only name another tone if it matches the movement described
const VERDICT = { match: ['✓', 'Right'], close: ['~', 'Not sure'], off: ['✕', 'Different'], none: ['?', 'Not heard'] };
const TONE = ['', '1st tone', '2nd tone', '3rd tone', '4th tone', 'light tone'];

let ctx = null;
const audio = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());

async function to16k(buffer){
  const off = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, Math.max(1, Math.ceil(buffer.duration * RATE)), RATE);
  const src = off.createBufferSource(); src.buffer = buffer; src.connect(off.destination); src.start();
  return (await off.startRendering()).getChannelData(0);
}

async function loadNative(card, syl){
  const found = findNative(await loadIndex(), card.hanzi, syl.length === 1 ? syl[0].pinyin : card.pinyin); if(!found) return null;
  const { url, cuts, drawable } = found, res = await fetch(url);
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

export function openPronounce({ hanzi, pinyin, meaning, theme: t, speak, stopVoice = () => {}, player = new Audio() }){
  const card = { hanzi, pinyin }, syl = syllables(hanzi, pinyin);
  const mono = 'font-family:inherit; font-weight:700;', serif = "font-family:'Noto Serif SC','PingFang SC','Microsoft YaHei',serif;";
  const pill = `${mono} font-size:13px; padding:10px 16px; min-height:42px; border-radius:22px; cursor:pointer; background:none; border:1px solid ${t.rule}; color:${t.ink};`;
  const dlg = el('dialog', `width:min(560px, calc(100vw - 20px)); max-width:none; max-height:calc(100dvh - 20px); overflow:auto; box-sizing:border-box; padding:20px; border:1px solid ${t.rule}; border-radius:18px; background:${t.card}; color:${t.ink}; font-family:Nunito,system-ui,sans-serif;`);
  dlg.setAttribute('aria-label', `Say ${hanzi}`);
  const opener = document.activeElement;
  let closed = false, native = null, mine = null, result = null, picked = -1, rec = null, playUrl = '', turn = 0;
  let playing = [], ticking = 0, place = null;   // what is playing, so a dot can follow it along the graph

  // Header
  const head = el('div', 'display:flex; justify-content:space-between; align-items:flex-start; gap:12px;');
  const title = el('div', 'min-width:0;');
  title.append(el('div', `${serif} font-weight:700; font-size:${hanzi.length > 6 ? 20 : 30}px; line-height:1.3;`, hanzi), el('div', `color:${t.seal}; font-size:16px;`, pinyin), el('div', `color:${t.inkSoft}; font-size:14px;`, meaning));
  const x = el('button', `background:none; border:none; color:${t.inkSoft}; font-size:20px; width:42px; height:42px; margin:-8px -8px 0 0; cursor:pointer;`, '✕');
  x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = () => dlg.close();
  head.append(title, x);
  const chartBox = el('div', 'overflow-x:auto; margin:14px 0 6px;');
  const legend = el('div', 'display:flex; flex-wrap:wrap; gap:8px; margin:12px 0;');
  const detail = el('div', `min-height:44px; font-size:14.5px; line-height:1.5; color:${t.ink}; margin:10px 0 14px;`); detail.setAttribute('role', 'status');
  const big = 'flex:1; min-height:52px; border-radius:16px; font-family:inherit; font-weight:800; font-size:16px; cursor:pointer;';
  const go = el('button', `${big} border:2px solid ${t.seal}; background:${t.seal}; color:${t.card};`, 'Record');
  const done = el('button', `${big} border:2px solid ${t.seal}; background:none; color:${t.seal};`, 'Done'); done.type = 'button'; done.style.display = 'none'; done.onclick = () => dlg.close();
  const actions = el('div', 'display:flex; gap:10px;'); actions.append(go, done);
  go.type = 'button';
  const foot = el('div', `font-size:13px; line-height:1.5; color:${t.inkSoft}; margin-top:12px;`);
  dlg.append(head, chartBox, legend, detail, actions, foot);
  dlg.addEventListener('keydown', e => e.stopPropagation());   // keep the card shortcuts from firing underneath
  dlg.addEventListener('click', e => { e.stopPropagation(); if(e.target === dlg){ const b = dlg.getBoundingClientRect(); if(e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) dlg.close(); } });
  dlg.addEventListener('close', () => { closed = true; stopSound(); stopVoice(); if(rec) rec.cancel(); dlg.remove(); if(opener && opener.focus) opener.focus(); });
  document.body.append(dlg); dlg.showModal(); go.focus();

  if(!syl){
    detail.textContent = "I can't match this card's pinyin to its characters, so there's nothing to compare with. Edit the card so it has one pinyin syllable, with its tone mark, for each character.";
    actions.remove(); return;
  }
  const tones = tonesOf(syl.map(s => s.pinyin), syl.map(s => s.hanzi).join('')), n = syl.length, graded = n <= FULL_FEEDBACK_MAX;

  // ---- Sound ----
  // Played through an ordinary audio element: iPhones mute Web Audio when the ringer switch is on silent.
  function stopSound(){ turn++; cancelAnimationFrame(ticking); playing = []; dot(); player.pause(); if(playUrl){ URL.revokeObjectURL(playUrl); playUrl = ''; } }
  function play(list, auto){       // [{ buffer, from, to }] one after another
    stopSound(); stopVoice(); audioMode('playback');
    let at = 0; playing = list.map(q => { const from = Math.max(0, q.from || 0), len = Math.min(q.buffer.duration, q.to || q.buffer.duration) - from, p = { mine: !!mine && q.buffer === mine.buffer, from, at, len }; at += len + 0.25; return p; });
    playUrl = URL.createObjectURL(toWav(list)); player.src = playUrl;
    player.play().then(follow, err => {
      if(closed || err.name === 'AbortError') return;
      say(auto ? 'Tap ▶ to listen, then tap Record and say it.' : "Your browser wouldn't play the sound. Tap the button again, and check that your volume is up.");
    });
  }
  const model = () => native ? { ...native, from: 0 } : null;
  // The native (or computer) voice, then theirs.
  function playBoth(auto){
    if(native) return play([model(), voiceOnly()], auto);
    stopSound(); audioMode('playback');
    const mineTurn = turn, next = () => { if(!closed && mine && turn === mineTurn) play([voiceOnly()], auto); };
    speak(hanzi, next); setTimeout(next, 3500);   // in case the computer voice never says that it ended
  }
  function follow(){
    const p = playing.find(q => player.currentTime >= q.at && player.currentTime <= q.at + q.len);
    dot(p && !player.ended ? { mine: p.mine, frame: (p.from + player.currentTime - p.at) * 100 } : null);
    if(!player.paused && !player.ended && playing.length) ticking = requestAnimationFrame(follow);
  }
  const voiceOnly = () => ({ buffer: mine.buffer, from: mine.pitch.startSec - 0.15, to: mine.pitch.endSec + 0.25 });   // skip the silence around it
  const piece = (rec, cuts, i) => ({ buffer: rec.buffer, from: (rec.pitch.from + cuts[i]) / 100 - 0.03, to: (rec.pitch.from + cuts[i + 1]) / 100 + 0.04 });

  // ---- Chart ----
  // A column for each syllable: the graph on top, its tone and mark below.
  const H = 150, PAD = 14, hasGraph = () => !!(native && native.pitch);
  // Your line and column follow the mark: green once the tone is right, a red column when it was a different tone.
  const verdictOf = i => { const q = graded && result && result.syllables[i]; return !q ? null : q.heard ? q.verdict : 'none'; };
  const myColor = i => verdictOf(i) === 'match' ? t.jade : t.seal;
  const RED = `color-mix(in srgb, ${t.seal} 13%, transparent)`;
  const shade = i => verdictOf(i) === 'off' ? RED : picked === i ? `color-mix(in srgb, ${t.ink} 7%, transparent)` : 'none';
  function draw(live){
    const colW = Math.max(84, Math.floor((chartBox.clientWidth || 320) / n)), W = colW * n, box = el('div', `width:${W}px; margin:0 auto;`);
    place = null;
    if(hasGraph()) box.append(graph(live, colW, W));
    const row = el('div', 'display:flex;');
    syl.forEach((sy, i) => {
      const v = verdictOf(i);
      const b = el('button', `flex:0 0 ${colW}px; box-sizing:border-box; min-height:64px; padding:6px 2px; border:none; border-radius:${hasGraph() ? '0 0 12px 12px' : '12px'}; background:${shade(i)}; color:${t.ink}; font-family:inherit; line-height:1.35; cursor:pointer;`);
      b.type = 'button'; b.setAttribute('aria-pressed', picked === i);
      b.setAttribute('aria-label', `${sy.hanzi} ${shown(i)}, ${TONE[tones[i]]}${v ? ', ' + VERDICT[v][1] : ''}. Play this part`);
      b.append(el('div', 'font-size:16px; font-weight:700;', shown(i)), el('div', `font-size:13px; color:${t.inkSoft};`, TONE[tones[i]]));
      if(v) b.append(el('div', `font-size:14px; font-weight:800; color:${v === 'match' ? t.jade : v === 'off' ? t.seal : t.inkSoft};`, VERDICT[v].join(' ')));
      b.onclick = () => { choose(i); chartBox.querySelectorAll('button')[i].focus(); };
      row.append(b);
    });
    box.append(row);
    const keep = chartBox.scrollLeft; chartBox.replaceChildren(box); chartBox.scrollLeft = keep;
  }
  function graph(live, colW, W){
    const refs = result ? result.syllables.map(s => s.ref) : nativeShape(), mes = result ? result.syllables.map(s => s.heard ? s.me : []) : [];
    const vals = [...refs, ...(live ? [live.map(p => p[1])] : mes)].flat().filter(v => !isNaN(v)).sort((a, b) => a - b);
    let lo = vals[Math.floor(vals.length * 0.01)] - 1.5, hi = vals[Math.ceil(vals.length * 0.99) - 1] + 1.5;
    if(hi - lo < 11){ const c = (hi + lo) / 2; lo = c - 5.5; hi = c + 5.5; }
    const Y = v => PAD + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo) * (H - PAD * 2);
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Pitch of a native speaker' + (result ? ', with yours on top' : '') });
    s.style.cssText = 'display:block; touch-action:manipulation;';
    syl.forEach((_, i) => { if(shade(i) === 'none') return; const b = svg('path', { d: `M${i * colW} ${H}V12a12 12 0 0 1 12 -12H${(i + 1) * colW - 12}a12 12 0 0 1 12 12V${H}Z` }); b.style.fill = shade(i); s.append(b); });
    const line = (pts, color, width, opacity) => {
      let d = '', pen = false;
      pts.forEach(([px, v]) => { if(isNaN(v)){ pen = false; return; } d += `${pen ? 'L' : 'M'}${px.toFixed(1)} ${Y(v).toFixed(1)}`; pen = true; });
      if(d) s.append(svg('path', { d, fill: 'none', stroke: color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity }));
    };
    const colX = (i, k) => i * colW + colW * (0.07 + 0.86 * k / (POINTS - 1));
    refs.forEach((q, i) => line(q.map((v, k) => [colX(i, k), v]), t.jade, 9, live ? 0.25 : 0.4));
    if(live) line(live.map(([f, v]) => [W * (0.03 + 0.94 * f), v]), t.seal, 3, 1);
    else mes.forEach((m, i) => line(m.map((v, k) => [colX(i, k), v]), myColor(i), 3.5, 1));
    const spot = svg('circle', { r: 7, stroke: t.card, 'stroke-width': 2, visibility: 'hidden' }); s.append(spot);
    place = q => {   // from a moment in a recording to a point on the graph
      const who = q && (q.mine ? mine : native), cuts = q && (q.mine ? result && result.myCuts : result && result.refCuts || nativeCuts()), rows = q && q.mine ? mes : refs;
      let y = NaN, x = 0, at = 0;
      if(who && cuts){
        const f = q.frame - who.pitch.from, i = cuts.findIndex((c, k) => k < n && f >= c && f < cuts[k + 1]);
        if(i >= 0 && rows[i] && rows[i].length){
          let a = Math.max(0, Math.round(cuts[i])), b = Math.min(who.pitch.length, Math.round(cuts[i + 1])); const hz = who.pitch.pitch;
          while(a < b - 1 && isNaN(hz[a])) a++; while(b > a + 1 && isNaN(hz[b - 1])) b--;
          const k = (f - a) / Math.max(1, b - 1 - a) * (POINTS - 1);
          if(k >= 0 && k <= POINTS - 1){ x = colX(i, k); y = rows[i][Math.round(k)]; at = i; }
        }
      }
      spot.setAttribute('visibility', isNaN(y) ? 'hidden' : 'visible');
      if(!isNaN(y)){ spot.setAttribute('cx', x); spot.setAttribute('cy', Y(y)); spot.setAttribute('fill', q.mine ? myColor(at) : t.jade); }
    };
    s.addEventListener('click', e => { const b = s.getBoundingClientRect(); choose(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - b.left) / b.width * n)))); });
    return s;
  }
  function dot(q){ if(place) place(q); }
  // Tone changes are shown as written -> said, because the line follows how it's said.
  const shown = i => { const p = syl[i].pinyin; return tonesOf([p])[0] === tones[i] ? p : `${p} → ${withTone(p, tones[i])}`; };
  let shapeCache = null, cutCache = null;
  const nativeCuts = () => (cutCache ||= compare(native.pitch, native.pitch, tones).refCuts);
  const nativeShape = () => (shapeCache ||= compare(native.pitch, native.pitch, tones).syllables.map(s => s.ref));

  // ---- Words under the chart ----
  function key(color, w, label, onclick, hint){
    const b = el(onclick ? 'button' : 'span', `${pill} display:inline-flex; align-items:center; gap:8px; ${onclick ? '' : 'cursor:default; border-color:transparent; padding-left:4px;'}`);
    if(onclick){ b.type = 'button'; b.onclick = onclick; b.setAttribute('aria-label', hint); }
    if(color) b.append(el('span', `width:20px; height:${w}px; border-radius:5px; background:${color}; opacity:${w > 5 ? 0.5 : 1};`));
    b.append(document.createTextNode(label));
    return b;
  }
  function drawLegend(){
    legend.replaceChildren();
    const graphed = hasGraph();
    if(native) legend.append(key(graphed && t.jade, 8, '▶ Native', () => play([model()]), 'Play the native speaker'));
    else legend.append(key('', 0, '▶ Computer voice', () => { stopSound(); audioMode('playback'); speak(hanzi); }, 'Play the computer voice'));
    if(mine) legend.append(key(graphed && (graded && syl.every((_, i) => verdictOf(i) === 'match') ? t.jade : t.seal), 3, '▶ You', () => play([voiceOnly()]), 'Play your recording'), key('', 0, '▶ Both', () => playBoth(), 'Play both, one after the other'));
    foot.textContent = (graphed ? 'The wide line is a native speaker. The thin line is you, moved and stretched to line up. '
      : native ? "This recording's pitch isn't clear enough for a graph. " : 'No native speaker has recorded this one yet, so there is no graph. ')
      + (graded ? `✓ means your tone was right${graphed ? ', even if the lines differ' : ''}. It doesn't check the other sounds. ` : '') + 'Your recording is never saved or sent.';
    if(native){
      const a = el('a', 'color:inherit;', 'Audio-CMN'); a.href = 'https://github.com/hugolpz/audio-cmn'; a.target = '_blank'; a.rel = 'noopener';
      const l = el('a', 'color:inherit;', 'CC BY-SA 4.0'); l.href = 'https://creativecommons.org/licenses/by-sa/4.0/'; l.target = '_blank'; l.rel = 'noopener';
      foot.append(' Native audio: ', a, ' by Chen Wang, Yue Tan, Nicolas Vion and Hugo Pierre Lopez (', l, ').');
    }
  }
  const say = msg => { detail.textContent = msg; };
  const said = i => withTone(syl[i].pinyin, tones[i]);
  function explain(i){
    const s = syl[i], k = tones[i], goal = k === 3 && i < n - 1 ? 'stay low' : GOAL[k];
    const out = tonesOf([s.pinyin])[0] !== k ? `${s.hanzi} is written ${s.pinyin} but said ${said(i)} here, so it should ${goal}.` : `${s.pinyin} should ${goal}.`;
    const q = result && result.syllables[i];
    if(!q || !graded) return out;
    if(!q.heard) return `I couldn't hear ${s.pinyin} clearly. Try a little louder.`;
    if(q.verdict === 'match') return out + ' Yours did.';
    if(q.verdict === 'close') return out + " I'm not sure about yours, so listen to both.";
    if(hasGraph() && q.like && FITS[q.like].includes(q.move)) return `The native voice ${k === 3 && i < n - 1 ? 'stays low' : SHOWS[k]} on ${said(i)}. Yours ${DID[q.move]}.`;
    if(k === 4 && q.move === 'fall') return out + ' Start higher and drop faster.';
    if(k === 2 && q.move === 'rise') return out + ' Keep climbing right to the end.';
    if(k === 3 && q.move === 'fall') return out + ' Fall less, and settle low.';
    return out + (q.like && FITS[q.like].includes(q.move) ? ` Yours ${DID[q.move]}.` : '');
  }
  function choose(i){
    if(rec) return;
    stopSound(); picked = i; draw(); say(explain(i));
    const parts = [];
    if(hasGraph()) parts.push(piece(native, result && result.refCuts || nativeCuts(), i));
    if(result && graded) parts.push(piece(mine, result.myCuts, i));
    if(parts.length) play(parts);
  }
  // One tip, and only when a tone was clearly off.
  function summary(){
    if(!graded) return 'Listen to both and compare.';
    const v = result.syllables.map(s => s.heard ? s.verdict : 'none'), off = v.indexOf('off'), missed = v.indexOf('none');
    if(off >= 0) return explain(off);
    if(missed >= 0) return explain(missed);
    if(v.every(q => q === 'match')) return n === 1 ? 'Your tone came across.' : 'Every tone came across.';
    return 'Listen to both. Do they sound alike?';
  }

  // ---- Recording ----
  async function record(){
    stopSound(); stopVoice();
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
    result = null; mine = null; picked = -1; drawLegend(); draw(); done.style.display = 'none';
    go.disabled = false; go.textContent = '■ Stop'; go.setAttribute('aria-label', 'Stop recording'); say(`Listening… say ${hanzi}`);
    const src = a.createMediaStreamSource(stream), tap = a.createScriptProcessor(2048, 1, 1), mute = a.createGain(); mute.gain.value = 0;
    const chunks = [], step = a.sampleRate / RATE, trail = [], limit = 4 + n * 0.8, expect = 0.5 + n * 0.32;
    let total = 0, first = 0, last = 0, tail = new Float32Array(0), heard = 0;
    const finish = async (keep) => {
      if(!rec) return; rec = null;
      tap.onaudioprocess = null; src.disconnect(); tap.disconnect(); mute.disconnect(); stream.getTracks().forEach(k => k.stop()); a.suspend(); audioMode('playback');
      go.textContent = 'Try again'; go.removeAttribute('aria-label'); done.style.display = '';
      if(!keep || closed) return;
      if(!total){ draw(); return say("I didn't get any sound. Tap Record and try again."); }
      const buffer = a.createBuffer(1, total, a.sampleRate), out = buffer.getChannelData(0); let p = 0; chunks.forEach(c => { out.set(c, p); p += c.length; });
      const pitch = analyse(await to16k(buffer)); if(closed) return;
      if(!pitch || pitch.length < 6 * n){ draw(); return say("I couldn't hear a clear voice. Move closer to the microphone and try again."); }
      mine = { buffer, pitch }; result = compare(pitch, native && native.pitch, tones);
      drawLegend(); draw(); playBoth(true); say(summary() + (pitch.clipped ? ' (The recording was very loud, so try from a little further away.)' : ''));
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
  draw(); drawLegend(); say('Loading…'); go.disabled = true;
  loadNative(card, syl).then(r => { native = r; }, () => {}).then(() => {
    if(closed) return;
    go.disabled = false; draw(); drawLegend();
    say('Listen, then tap Record and say it. It stops by itself when you finish.'); go.focus();
    if(native) play([model()], true); else { audioMode('playback'); speak(hanzi); }
  });
}
