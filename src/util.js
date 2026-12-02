import * as d3 from 'd3';

export const PROBLEMS = [4, 2, 9, 56];
export const BASE = import.meta.env.BASE_URL;

const cache = new Map();
export function load(name) {
  if (!cache.has(name)) cache.set(name, fetch(`${BASE}data/${name}`).then(r => {
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.json();
  }));
  return cache.get(name);
}
export const pad3 = p => String(p).padStart(3, '0');
export const loadField = p => load(`field_${pad3(p)}.json`).then(decodeField);
export const loadTraces = p => load(`traces_${pad3(p)}.json`);

/** field json -> { grid, x:[x0,x1], y:[y0,y1], fields: {name: {lo,hi,values: Float32Array (NaN masked)}} } */
export function decodeField(doc) {
  if (doc._decoded) return doc._decoded;
  const out = { ...doc, fields: {} };
  for (const [k, f] of Object.entries(doc.fields)) {
    const bytes = Uint8Array.from(atob(f.data), c => c.charCodeAt(0));
    const v = new Float32Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) v[i] = bytes[i] === 255 ? NaN : f.lo + (bytes[i] / 254) * (f.hi - f.lo);
    out.fields[k] = { lo: f.lo, hi: f.hi, values: v };
  }
  doc._decoded = out;
  return out;
}

/** bilinear sample of a decoded field at data coords (x, y); NaN outside / masked */
export function sampleField(F, name, x, y) {
  const g = F.grid, f = F.fields[name].values;
  const fx = (x - F.x[0]) / (F.x[1] - F.x[0]) * (g - 1);
  const fy = (y - F.y[0]) / (F.y[1] - F.y[0]) * (g - 1);
  if (fx < 0 || fy < 0 || fx > g - 1 || fy > g - 1) return NaN;
  const i = Math.floor(fx), j = Math.floor(fy), i1 = Math.min(i + 1, g - 1), j1 = Math.min(j + 1, g - 1);
  const a = fx - i, b = fy - j;
  const v00 = f[j * g + i], v10 = f[j * g + i1], v01 = f[j1 * g + i], v11 = f[j1 * g + i1];
  const vs = [[v00, (1 - a) * (1 - b)], [v10, a * (1 - b)], [v01, (1 - a) * b], [v11, a * b]].filter(([v]) => Number.isFinite(v));
  if (!vs.length) return NaN;
  const w = vs.reduce((s, [, w]) => s + w, 0);
  return w > 0 ? vs.reduce((s, [v, w]) => s + v * w, 0) / w : NaN;
}

/* ── theme ─────────────────────────────────────────────── */
export const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const themeListeners = new Set();
export const onTheme = fn => { themeListeners.add(fn); };
export function emitTheme() { themeListeners.forEach(fn => fn()); }

/** single-hue error ramp (violet): t in [0,1] -> rgb string. */
export function errRamp() {
  const lo = css('--err-lo'), mid = css('--err-mid'), hi = css('--err-hi');
  const s = d3.scaleLinear().domain([0, 0.5, 1]).range([lo, mid, hi]).interpolate(d3.interpolateLab).clamp(true);
  return t => s(t);
}
/** sequential ramp for "other" magnitudes (speed / depth): single-hue blue-grey */
export function seqRamp() {
  const s = d3.scaleLinear().domain([0, 1]).range(['#e8f1fc', '#0e3d7e'])
    .interpolate(d3.interpolateLab).clamp(true);
  return t => s(t);
}

/** paint a decoded field into an offscreen canvas (grid x grid), returns the canvas. */
export function fieldImage(F, name, ramp, { lo, hi } = {}) {
  const f = F.fields[name], g = F.grid;
  lo = lo ?? f.lo; hi = hi ?? f.hi;
  const c = document.createElement('canvas'); c.width = g; c.height = g;
  const ctx = c.getContext('2d'); const img = ctx.createImageData(g, g);
  for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
    const v = f.values[j * g + i];
    const o = ((g - 1 - j) * g + i) * 4; // flip y: row 0 is the bottom
    if (!Number.isFinite(v)) { img.data[o + 3] = 0; continue; }
    const col = d3.color(ramp((v - lo) / (hi - lo))).rgb();
    img.data[o] = col.r; img.data[o + 1] = col.g; img.data[o + 2] = col.b; img.data[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/* ── canvas helpers ────────────────────────────────────── */
export function fitCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

/* ── phrases: which surface forms to colour in streamed text ── */
let phraseRe = null;
export async function phraseMatcher() {
  if (phraseRe) return phraseRe;
  const P = await load('phrases.json');
  // Curated for readability: recognisable steering phrases only, and each must be in the
  // data with the matching sign (climb: mean a_t < 0; descend: top of the distribution).
  const CLIMB = ['think again', 'let me think again', 'wait, perhaps', 'wait, maybe', 'differently',
    'made a mistake', 'let me make sure', 'double-check', 'let me double-check', 'verify', 'let me verify',
    'wait, no', 'confirm', 'hold on', 'make sure', 'maybe i should', 'another approach', 'another way',
    'wait, actually', 'let me check'];
  const DESCEND = ['the answer', 'answer is', 'therefore', 'so, yes', 'yes', 'hence', 'indeed', 'similarly'];
  const by = new Map(P.rows.filter(r => r.f).map(r => [r.w, r]));
  const climb = CLIMB.filter(w => by.get(w)?.a < 0);
  const descend = DESCEND.filter(w => by.get(w)?.a >= 0.05);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alt = list => list.sort((a, b) => b.length - a.length).map(esc).join('|');
  phraseRe = {
    re: new RegExp(`\\b(${alt(climb)})\\b|\\b(${alt(descend)})\\b`, 'gi'),
    climb: new Set(climb), descend: new Set(descend),
  };
  return phraseRe;
}
const escHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
export function highlight(text, m) {
  let out = '', last = 0;
  text.replace(m.re, (match, c, d, idx) => {
    out += escHtml(text.slice(last, idx)) + `<span class="${c ? 'climb' : 'descend'}">${escHtml(match)}</span>`;
    last = idx + match.length;
    return match;
  });
  return out + escHtml(text.slice(last));
}
export { escHtml };

/* ── tooltip ───────────────────────────────────────────── */
const tip = () => document.getElementById('tooltip');
export function showTip(html, x, y) {
  const t = tip(); t.innerHTML = html; t.hidden = false;
  const r = t.getBoundingClientRect();
  const left = Math.min(x + 14, window.innerWidth - r.width - 8);
  const top = y + 14 + r.height > window.innerHeight ? y - r.height - 10 : y + 14;
  t.style.left = `${Math.max(8, left)}px`; t.style.top = `${top}px`;
}
export const hideTip = () => { tip().hidden = true; };

/** run fn once when el first scrolls near the viewport */
export function whenVisible(el, fn) {
  const io = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); }
  }, { rootMargin: '300px' });
  io.observe(el);
}
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
