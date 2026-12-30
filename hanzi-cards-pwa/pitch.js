// Pitch analysis for "Say it": measures the melody of a recording and compares it with a native one.
// Pure maths on 16 kHz mono samples. No browser APIs, so it can be tested in Node.

import MODEL from './tone-model.js';

export const RATE = 16000;
const HOP = 160;                 // one frame every 10 ms
const FMIN = 55, FMAX = 500;     // range of speaking voices, Hz
const LAG_MIN = Math.floor(RATE / FMAX), LAG_MAX = Math.ceil(RATE / FMIN);
const WIN = 480;

// ---- Loudness ----
function loudness(x){
  const n = Math.max(0, Math.floor((x.length - WIN) / HOP) + 1), out = new Float32Array(n);
  for(let i = 0; i < n; i++){
    let s = 0;
    for(let k = 0; k < WIN; k++){ const v = x[i * HOP + k]; s += v * v; }
    out[i] = 10 * Math.log10(s / WIN + 1e-10);
  }
  return out;
}

// ---- Pitch: candidates per frame, then the smoothest path through them ----
function candidates(x, start){
  let e0 = 0;
  for(let k = 0; k < WIN; k++) e0 += x[start + k] * x[start + k];
  const r = new Float32Array(LAG_MAX + 2);
  let e1 = 0;
  for(let k = 0; k < WIN; k++) e1 += x[start + LAG_MIN - 1 + k] ** 2;
  for(let lag = LAG_MIN - 1; lag <= LAG_MAX + 1; lag++){
    let c = 0;
    for(let k = 0; k < WIN; k += 2) c += x[start + k] * x[start + lag + k];
    r[lag] = 2 * c / Math.sqrt(e0 * e1 + 1e-9);
    e1 += x[start + lag + WIN] ** 2 - x[start + lag] ** 2;
  }
  const out = [];
  for(let lag = LAG_MIN; lag <= LAG_MAX; lag++){
    if(r[lag] > 0.35 && r[lag] >= r[lag - 1] && r[lag] > r[lag + 1]){
      const a = r[lag - 1], b = r[lag], c = r[lag + 1], d = a - 2 * b + c;
      const f = RATE / (lag + (d ? 0.5 * (a - c) / d : 0));
      out.push({ f, s: Math.min(1, b) + 0.04 * Math.log2(f / FMIN) }); // small push against octave-too-low errors
    }
  }
  return out.sort((p, q) => q.s - p.s).slice(0, 5);
}

// One-off estimate for the live trace while recording. Returns Hz, or 0 when there's no clear voice.
export function pitchNow(x){
  if(x.length < WIN + LAG_MAX + 4) return 0;
  let s = 0; for(const v of x) s += v * v;
  if(s / x.length < 1e-5) return 0;
  const c = candidates(x, 0)[0];
  return c && c.s > 0.7 ? c.f : 0;
}

function trackPitch(x, db, peak){
  const n = db.length, cand = [], pad = new Float32Array(x.length + LAG_MAX + WIN + 4);
  pad.set(x);
  for(let i = 0; i < n; i++) cand.push(db[i] > peak - 32 ? candidates(pad, i * HOP) : []);
  // Viterbi; index 0 is always "unvoiced".
  let prev = [0], back = [];
  for(let i = 0; i < n; i++){
    const opts = [null, ...cand[i]], was = i ? [null, ...cand[i - 1]] : [null];
    const cost = [], from = [];
    opts.forEach((o, a) => {
      let best = Infinity, arg = 0;
      was.forEach((w, b) => {
        const t = !o && !w ? 0 : !o || !w ? 0.35 : 3 * Math.abs(Math.log2(o.f / w.f));
        if(prev[b] + t < best){ best = prev[b] + t; arg = b; }
      });
      cost[a] = best + (o ? 1 - o.s : 0.42); from[a] = arg;
    });
    prev = cost; back.push(from);
  }
  const hz = new Float32Array(n);
  let k = prev.indexOf(Math.min(...prev));
  for(let i = n - 1; i >= 0; i--){ hz[i] = k ? cand[i][k - 1].f : 0; k = back[i][k]; }
  // Cut the line wherever it jumps, then drop blips under 40 ms and short stray pieces far from the main voice.
  const parts = [];
  for(let i = 0; i < n;){
    if(!hz[i]){ i++; continue; }
    let j = i + 1; while(j < n && hz[j] && Math.abs(Math.log2(hz[j] / hz[j - 1])) < 0.25) j++;
    parts.push([i, j]); i = j;
  }
  const total = parts.reduce((s, [a, b]) => s + b - a, 0), all = Array.from(hz).filter(Boolean).sort((a, b) => a - b), mid = all[all.length >> 1];
  for(const [a, b] of parts){
    const m = hz[(a + b) >> 1], far = Math.abs(Math.log2(m / mid)) * 12;
    if(b - a < 4 || (far > 8 && b - a < total * 0.3)) hz.fill(0, a, b);
  }
  return hz;
}

// ---- Sound colour (MFCC), used to line up two recordings of the same words ----
const NFFT = 512, BANDS = 24, COEFS = 12;
const mel = f => 2595 * Math.log10(1 + f / 700), unmel = m => 700 * (10 ** (m / 2595) - 1);
const hann = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / WIN));
const edges = Array.from({ length: BANDS + 2 }, (_, i) => unmel(mel(100) + (mel(7000) - mel(100)) * i / (BANDS + 1)) * NFFT / RATE);

function fft(re, im){
  const n = re.length;
  for(let i = 1, j = 0; i < n; i++){
    let bit = n >> 1; for(; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if(i < j){ [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for(let len = 2; len <= n; len <<= 1){
    const a = -2 * Math.PI / len;
    for(let k = 0; k < len / 2; k++){
      const wr = Math.cos(a * k), wi = Math.sin(a * k);
      for(let i = k; i < n; i += len){
        const j = i + len / 2, tr = re[j] * wr - im[j] * wi, ti = re[j] * wi + im[j] * wr;
        re[j] = re[i] - tr; im[j] = im[i] - ti; re[i] += tr; im[i] += ti;
      }
    }
  }
}

function colour(x, from, to){
  const rows = [];
  for(let i = from; i < to; i++){
    const re = new Float32Array(NFFT), im = new Float32Array(NFFT);
    for(let k = 0; k < WIN; k++){ const p = i * HOP + k; re[k] = ((x[p] || 0) - 0.95 * (x[p - 1] || 0)) * hann[k]; }
    fft(re, im);
    const e = [];
    for(let b = 0; b < BANDS; b++){
      const [lo, mid, hi] = [edges[b], edges[b + 1], edges[b + 2]];
      let s = 1e-7;
      for(let k = Math.ceil(lo); k <= hi; k++) s += (re[k] ** 2 + im[k] ** 2) * (k < mid ? (k - lo) / (mid - lo) : (hi - k) / (hi - mid));
      e.push(Math.log(s));
    }
    const c = new Float32Array(COEFS + 1);
    for(let q = 0; q <= COEFS; q++) for(let b = 0; b < BANDS; b++) c[q] += e[b] * Math.cos(Math.PI * q * (b + 0.5) / BANDS);
    rows.push(c);
  }
  // Remove what's constant (the speaker's voice, the microphone) and keep what changes.
  for(let q = 0; q <= COEFS; q++){
    let m = 0, v = 0;
    rows.forEach(r => m += r[q]); m /= rows.length || 1;
    rows.forEach(r => v += (r[q] - m) ** 2); v = Math.sqrt(v / (rows.length || 1)) || 1;
    rows.forEach(r => r[q] = (r[q] - m) / v);
  }
  return rows;
}

// ---- Analyse one recording ----
// Returns null when there's no speech in it.
export function analyse(x){
  const db = loudness(x), n = db.length;
  if(n < 12) return null;
  const sorted = Float32Array.from(db).sort(), peak = sorted[Math.floor(n * 0.98)], floor = sorted[Math.floor(n * 0.1)];
  if(peak < -50) return null;
  const hz = trackPitch(x, db, peak);
  const gate = Math.max(peak - 30, Math.min(floor + 8, peak - 12));
  // Speech = the stretch around the voiced frames, allowing short pauses.
  const voiced = []; for(let i = 0; i < n; i++) if(hz[i] && db[i] > gate) voiced.push(i);
  if(voiced.length < 8) return null;
  let runs = [[voiced[0], voiced[0]]];
  for(const i of voiced) if(i - runs[runs.length - 1][1] > 45) runs.push([i, i]); else runs[runs.length - 1][1] = i;
  const len = r => r[1] - r[0], big = Math.max(...runs.map(len));
  runs = runs.filter(r => len(r) >= Math.min(12, big));
  let from = runs[0][0], to = runs[runs.length - 1][1] + 1;
  for(let k = 0; k < 25 && from > 0 && db[from - 1] > gate; k++) from--;
  for(let k = 0; k < 10 && to < n && db[to] > gate; k++) to++;
  const semis = []; for(let i = from; i < to; i++) semis.push(hz[i] ? 12 * Math.log2(hz[i]) : NaN);
  const ok = semis.filter(v => !isNaN(v)).sort((a, b) => a - b), mid = ok[ok.length >> 1];
  return { from, to, length: to - from, startSec: from * HOP / RATE, endSec: to * HOP / RATE,
    pitch: semis.map(v => v - mid), db: Array.from(db.slice(from, to), v => v - peak), mfcc: colour(x, from, to), clipped: x.reduce((c, v) => c + (Math.abs(v) > 0.99), 0) > (to - from) * HOP * 0.01 };
}

// ---- Split into syllables: strongest dips and sound changes, with roughly even lengths ----
export function splitSyllables(a, count){
  const N = a.length;
  if(count <= 1 || N < count * 6) return Array.from({ length: count + 1 }, (_, i) => Math.round(N * i / count));
  const strength = new Float32Array(N);
  for(let i = 4; i < N - 4; i++){
    const near = Math.min(a.db[i - 1], a.db[i], a.db[i + 1]);
    const L = Math.max(...a.db.slice(Math.max(0, i - 14), i)), R = Math.max(...a.db.slice(i, i + 14));
    let change = 0;
    for(let q = 1; q <= COEFS; q++) change += ((a.mfcc[i + 3][q] + a.mfcc[i + 2][q]) - (a.mfcc[i - 3][q] + a.mfcc[i - 2][q])) ** 2;
    strength[i] = Math.min(20, Math.min(L, R) - near) / 6 + Math.sqrt(change / COEFS) / 2 + (isNaN(a.pitch[i]) ? 0.8 : 0);
  }
  const ideal = N / count, cost = d => 2.2 * (Math.log2(d / ideal)) ** 2 * 2, min = 6;
  const best = Array.from({ length: count + 1 }, () => new Float64Array(N + 1).fill(Infinity)), back = best.map(() => new Int32Array(N + 1));
  best[0][0] = 0;
  for(let c = 1; c <= count; c++) for(let j = c * min; j <= N; j++){
    if(c === count && j !== N) continue;
    for(let i = (c - 1) * min; i <= j - min; i++){
      if(best[c - 1][i] === Infinity) continue;
      const v = best[c - 1][i] + cost(j - i) - (j < N ? strength[j] : 0);
      if(v < best[c][j]){ best[c][j] = v; back[c][j] = i; }
    }
  }
  const cuts = [N]; for(let c = count, j = N; c > 0; c--){ j = back[c][j]; cuts.unshift(j); }
  return cuts;
}

// ---- Line the learner up with the native: for each native frame, which learner frame matches? ----
export function align(ref, me){
  const R = ref.length, M = me.length, D = Array.from({ length: R }, () => new Float32Array(M)), B = Array.from({ length: R }, () => new Uint8Array(M));
  for(let i = 0; i < R; i++) for(let j = 0; j < M; j++){
    let d = 0;
    for(let q = 0; q <= COEFS; q++) d += (ref.mfcc[i][q] - me.mfcc[j][q]) ** 2;
    d = Math.sqrt(d / COEFS) + 0.8 * Math.abs(i / R - j / M);
    if(!i && !j){ D[0][0] = d; continue; }
    const a = i && j ? D[i - 1][j - 1] + 2 * d : Infinity, b = i ? D[i - 1][j] + 1.4 * d : Infinity, c = j ? D[i][j - 1] + 1.4 * d : Infinity;
    if(a <= b && a <= c){ D[i][j] = a; B[i][j] = 0; } else if(b <= c){ D[i][j] = b; B[i][j] = 1; } else { D[i][j] = c; B[i][j] = 2; }
  }
  const sum = new Float32Array(R), cnt = new Float32Array(R);
  for(let i = R - 1, j = M - 1;;){
    sum[i] += j; cnt[i]++;
    if(!i && !j) break;
    const b = B[i][j]; if(b !== 2) i--; if(b !== 1) j--;
  }
  return Array.from(sum, (s, i) => s / cnt[i]);
}

const at = (p, t) => { const i = Math.max(0, Math.min(p.length - 1, Math.floor(t))), j = Math.min(p.length - 1, i + 1), f = t - i;
  return isNaN(p[i]) ? (f > 0.5 ? p[j] : NaN) : isNaN(p[j]) ? p[i] : p[i] + (p[j] - p[i]) * f; };

// `POINTS` samples across the voiced part of frames a..b.
export const POINTS = 24;
function sample(p, a, b){
  while(a < b - 1 && isNaN(p[a])) a++;
  while(b > a + 1 && isNaN(p[b - 1])) b--;
  const out = [];
  for(let k = 0; k < POINTS; k++) out.push(at(p, a + (b - 1 - a) * k / (POINTS - 1)));
  return out;
}

// ---- Tones from pinyin ----
const MARK = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };
export function tonesOf(syllables, hanzi = ''){
  const chars = [...hanzi], t = syllables.map(s => { for(const c of s.normalize('NFD')) if(MARK[c]) return MARK[c]; return 5; });
  const said = t.slice();
  const paired = chars.length === t.length;
  for(let i = t.length - 2; i >= 0; i--){
    if(paired && chars[i] === '不' && said[i + 1] === 4) said[i] = 2;
    else if(paired && chars[i] === '一' && t[i] === 1 && chars[i - 1] !== '第') said[i] = said[i + 1] === 4 ? 2 : said[i + 1] < 4 ? 4 : 1;
    else if(t[i] === 3 && t[i + 1] === 3) said[i] = 2;      // 你好 is said ní hǎo
  }
  return said;
}

// Textbook shape of each tone in semitones, for when there is no recording.
export function guideShape(tones){
  const lv = v => (v - 3) * 2.6;
  return tones.map((t, i) => {
    const last = i === tones.length - 1, before = tones[i - 1];
    const pts = t === 1 ? [5, 5] : t === 2 ? [2.8, 2.9, 4.9] : t === 3 ? (last ? [2.2, 1, 1, 2.6] : [2.2, 1.3, 1]) : t === 4 ? (last ? [5, 4.2, 1] : [5, 4.4, 2]) : [({ 1: 2.6, 2: 3, 3: 3.8, 4: 1.6 })[before] || 2.8, ({ 1: 1.8, 2: 2, 3: 3.4, 4: 1 })[before] || 2.4];
    return Array.from({ length: POINTS }, (_, k) => { const x = k / (POINTS - 1) * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(x)); return lv(pts[j] + (pts[j + 1] - pts[j]) * (x - j)); });
  });
}

const mean = a => { const v = a.filter(x => !isNaN(x)); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN; };

// ---- What the trained tone recogniser sees of one syllable (numbers must match how it was trained) ----
export function toneFeatures(a, cuts, i){
  const n = cuts.length - 1, spans = [];
  for(let s = 0; s < n; s++){
    let from = Math.max(0, cuts[s]), to = Math.max(from + 2, Math.min(a.length, cuts[s + 1]));
    const v = []; for(let f = from; f < to; f++) if(!isNaN(a.pitch[f])) v.push([f, a.pitch[f]]);
    spans.push({ from, to, v, mean: v.length ? v.reduce((q, x) => q + x[1], 0) / v.length : NaN });
  }
  const me = spans[i]; if(me.v.length < 5) return null;
  const line = (v, k, of) => {                       // pitch at step k, bridging unvoiced gaps
    const t = v[0][0] + (v[v.length - 1][0] - v[0][0]) * k / (of - 1);
    let j = 0; while(j < v.length - 2 && v[j + 1][0] < t) j++;
    const [f0, p0] = v[j], [f1, p1] = v[j + 1] || v[j];
    return f1 === f0 ? p0 : p0 + (p1 - p0) * Math.max(0, Math.min(1, (t - f0) / (f1 - f0)));
  };
  const out = [];
  // Shape and size are kept apart, because some voices travel much further than others.
  const pts = Array.from({ length: 16 }, (_, k) => line(me.v, k, 16)), mid = pts.reduce((q, v) => q + v, 0) / 16;
  const size = Math.sqrt(pts.reduce((q, v) => q + (v - mid) ** 2, 0) / 16);
  for(const v of pts) out.push((v - mid) / (size + 0.6));
  out.push(Math.log2(size + 0.3));
  // Tones 2 and 3 can both dip and rise. What tells them apart is the rise compared with the dip before it.
  let low = 1, high = 1; for(let k = 1; k < 15; k++){ if(pts[k] < pts[low]) low = k; if(pts[k] > pts[high]) high = k; }
  const drop = Math.max(0, (pts[0] + pts[1]) / 2 - pts[low]), rise = Math.max(0, (pts[14] + pts[15]) / 2 - pts[low]);
  out.push(low / 15, high / 15, drop / (size + 0.6), rise / (size + 0.6), Math.log2((rise + 0.5) / (drop + 0.5)));
  const others = spans.filter((s, k) => k !== i && !isNaN(s.mean));
  out.push(others.length ? (me.mean - others.reduce((q, s) => q + s.mean, 0) / others.length) / 4 : 0);
  const len = me.to - me.from; out.push(Math.log2(len / 25), me.v.length / len);
  let top = -99; for(let f = me.from; f < me.to; f++) top = Math.max(top, a.db[f]);
  for(let k = 0; k < 8; k++){
    const f0 = me.from + Math.floor(len * k / 8), f1 = Math.max(f0 + 1, me.from + Math.floor(len * (k + 1) / 8));
    let e = 0, voiced = 0; for(let f = f0; f < f1; f++){ e += Math.max(-30, a.db[Math.min(a.length - 1, f)] - top); voiced += !isNaN(a.pitch[f]); }
    out.push(e / (f1 - f0) / 10, voiced / (f1 - f0));
  }
  for(const [s, near] of [[spans[i - 1], 1], [spans[i + 1], 0]]){
    if(!s || s.v.length < 4){ out.push(0, 0, 0, s ? 1 : 0); continue; }
    const q = Math.max(2, s.v.length >> 2), edge = near ? s.v.slice(-q) : s.v.slice(0, q);
    out.push((edge.reduce((z, x) => z + x[1], 0) / q - me.mean) / 4, (s.mean - me.mean) / 4, (line(s.v, 3, 4) - line(s.v, 0, 4)) / 4, 1);
  }
  out.push(n > 1 ? 1 : 0);
  return out;
}

// ---- Tone recogniser: three small neural networks that vote ----
const unpack = nets => nets.map(layers => layers.map(([rows, cols, scale, b64]) => {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0)), v = new DataView(bytes.buffer);
  return { rows: rows - 1, cols, w: Float32Array.from({ length: rows * cols }, (_, i) => v.getInt16(i * 2, true) * scale) };   // last row = bias
}));
let nets = unpack(MODEL);
export const useModel = m => { nets = unpack(m); };            // for testing
// Chance of each tone, [tone 1, 2, 3, 4, neutral].
export function recognise(features){
  const total = [0, 0, 0, 0, 0];
  for(const layers of nets){
    let x = features;
    layers.forEach(({ rows, cols, w }, l) => {
      const y = new Array(cols).fill(0);
      for(let c = 0; c < cols; c++){ let q = w[rows * cols + c]; for(let r = 0; r < rows; r++) q += x[r] * w[r * cols + c]; y[c] = l < layers.length - 1 ? Math.max(0, q) : q; }
      x = y;
    });
    const top = Math.max(...x), e = x.map(v => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0);
    e.forEach((v, i) => total[i] += v / sum / nets.length);
  }
  return total;
}
// Where one syllable ends and the next begins is a judgement call, so average over a few splits.
function toneChances(a, cutSets, i){
  const all = cutSets.flatMap(cuts => (cuts.length > 2 ? [0, -4, 4] : [0]).map(d => cuts.map((c, k) => k === 0 || k === cuts.length - 1 ? c : c + d)))
    .map(cuts => toneFeatures(a, cuts, i)).filter(Boolean).map(recognise);
  return all.length ? all[0].map((_, t) => all.reduce((s, p) => s + p[t], 0) / all.length) : null;
}

// For native recordings, where the tones are known: move the splits to where those tones fit best.
// Slow, so it's only run when the recordings are packaged; the results are saved in audio/index.json.
export function fitSplits(a, tones, start){
  const n = tones.length, cuts = start.slice(); if(n < 2) return { cuts, fit: tones.map((t, i) => { const f = toneFeatures(a, cuts, i); return f ? recognise(f)[t - 1] : 0; }) };
  const smooth = f => { let lo = 0; for(let k = Math.max(0, f - 1); k <= Math.min(a.length - 1, f + 1); k++) lo = Math.min(lo, a.db[k]); return Math.min(24, -lo) / 24 + (isNaN(a.pitch[Math.min(a.length - 1, f)]) ? 0.6 : 0); };
  const chance = (c, i) => { const f = toneFeatures(a, c, i); return f ? Math.log(recognise(f)[tones[i] - 1] + 0.02) : -4; };
  const score = (c, b) => { let q = 0.8 * smooth(c[b]); for(let i = Math.max(0, b - 2); i < Math.min(n, b + 2); i++) q += chance(c, i); const l = Math.log2((c[b] - c[b - 1]) / (c[b + 1] - c[b])); return q - 0.5 * l * l; };
  for(let round = 0; round < 3; round++){
    let moved = false;
    for(let b = 1; b < n; b++){
      let best = score(cuts, b), at = cuts[b];
      for(let f = cuts[b - 1] + 8; f <= cuts[b + 1] - 8; f += 2){ const c = cuts.slice(); c[b] = f; const q = score(c, b); if(q > best + 1e-6){ best = q; at = f; } }
      if(at !== cuts[b]){ cuts[b] = at; moved = true; }
    }
    if(!moved) break;
  }
  return { cuts, fit: tones.map((t, i) => Math.exp(chance(cuts, i)) - 0.02) };
}

// Plain description of a melody: where it starts, turns and ends (semitones).
function movement(m){
  const v = m.filter(x => !isNaN(x)), q = Math.max(1, Math.round(v.length / 6));
  const start = mean(v.slice(0, q * 2)), end = mean(v.slice(-q));
  let lowAt = 0; v.forEach((x, i) => { if(x < v[lowAt]) lowAt = i; });
  const low = v[lowAt], dips = lowAt > v.length * 0.2 && lowAt < v.length * 0.85 && start - low > 1.2 && end - low > 1.2;
  const change = end - start;
  return { move: dips ? 'dip' : change > 1.5 ? 'rise' : change < -1.5 ? 'fall' : 'level', change };
}

const MATCH = 0.5, OFF = 0.12;

// Compare the learner (`me`) with a native recording (`ref`), or with the textbook shape when ref is null.
export function compare(me, ref, tones){
  const n = tones.length;
  let refSyl, mySyl, refCuts = null, myCuts;
  if(ref){
    refCuts = ref.cuts && ref.cuts.length === n + 1 ? ref.cuts.map(c => Math.min(c, ref.length)) : splitSyllables(ref, n);
    refCuts[n] = ref.length;
    const map = align(ref, me);
    const warped = map.map(j => at(me.pitch, j));
    refSyl = []; mySyl = []; myCuts = refCuts.map(c => c >= ref.length ? me.length : Math.round(map[c]));
    for(let i = 0; i < n; i++){ refSyl.push(sample(ref.pitch, refCuts[i], refCuts[i + 1])); mySyl.push(sample(warped, refCuts[i], refCuts[i + 1])); }
  }else{
    myCuts = splitSyllables(me, n);
    refSyl = guideShape(tones);
    mySyl = tones.map((_, i) => sample(me.pitch, myCuts[i], myCuts[i + 1]));
  }
  // Voices differ in height: slide the learner's line so both sit at the same average.
  const diff = []; refSyl.forEach((r, i) => r.forEach((v, k) => { const d = mySyl[i][k] - v; if(!isNaN(d)) diff.push(d); }));
  diff.sort((a, b) => a - b); const shift = diff.length ? diff[diff.length >> 1] : 0;
  mySyl = mySyl.map(s => s.map(v => v - shift));
  const cutSets = [splitSyllables(me, n)]; if(ref && n > 1) cutSets.push(myCuts);
  const syllables = tones.map((tone, i) => {
    const r = refSyl[i], m = mySyl[i], ds = r.map((v, k) => m[k] - v).filter(v => !isNaN(v)), p = toneChances(me, cutSets, i);
    if(ds.length < POINTS * 0.35 || !p) return { tone, ref: r, me: m, heard: false };
    const mine = p[tone - 1], rival = [1, 2, 3, 4].filter(t => t !== tone).sort((a, b) => p[b - 1] - p[a - 1])[0], other = p[rival - 1];
    // Neutral tones are short and vary a lot, so they're never marked wrong.
    const verdict = tone === 5 ? (mine > 0.25 ? 'match' : 'close') : mine >= MATCH ? 'match' : mine < OFF && other > 0.55 ? 'off' : 'close';
    return { tone, ref: r, me: m, heard: true, chance: mine, chances: p, like: verdict !== 'match' && other > 0.55 ? rival : 0, verdict, ...movement(m) };
  });
  return { syllables, refCuts, myCuts, guide: !ref };
}

// ---- Pinyin into syllables ----
const SYL = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ueng|ang|eng|ing|ong|ian|iao|uai|uan|van|ai|ei|ao|ou|an|en|in|un|vn|ia|ie|iu|ua|uo|ui|ue|ve|a|o|e|i|u|v)|er|n|ng|m)r?$/;
const plain = s => s.normalize('NFD').replace(/u\u0308/g, 'v').replace(/[\u0300-\u036f]/g, '');

// Splits "huǒchēzhàn" or "huǒ chē zhàn" to match the characters.
// Returns [{ hanzi, pinyin }], or null if the pinyin can't be read. 儿 joins the character before it when it's only an "r" sound.
export function syllables(hanzi, pinyin){
  const chars = hanzi.match(/\p{Script=Han}/gu) || [];
  const words = pinyin.toLowerCase().normalize('NFC').split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  const erhua = chars.includes('儿');                       // without 儿, yángròu is yáng ròu and not yángr òu
  const cut = (w, n) => {                                   // w into exactly n syllables
    if(n === 1) return SYL.test(plain(w)) ? [w] : null;
    const cs = [...w];
    for(let k = Math.min(7, cs.length - 1); k > 0; k--){
      const head = cs.slice(0, k).join(''); if(!SYL.test(plain(head)) || (!erhua && /[^e]r$/.test(plain(head)))) continue;
      const rest = cut(cs.slice(k).join(''), n - 1); if(rest) return [head, ...rest];
    }
    return null;
  };
  const fit = (i, n) => {
    if(i === words.length) return n === 0 ? [] : null;
    for(let k = 1; k <= Math.min(6, n - (words.length - i - 1)); k++){
      const a = cut(words[i], k), b = a && fit(i + 1, n - k);
      if(b) return [...a, ...b];
    }
    return null;
  };
  let out = fit(0, chars.length);
  if(out) return out.map((p, i) => ({ hanzi: chars[i], pinyin: p }));
  const merged = [];
  for(const c of chars) if(c === '儿' && merged.length) merged[merged.length - 1] += c; else merged.push(c);
  if(merged.length < chars.length) out = fit(0, merged.length);
  return out ? out.map((p, i) => ({ hanzi: merged[i], pinyin: p })) : null;
}
