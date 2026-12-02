import * as d3 from 'd3';
import { load, decodeField, errRamp, fieldImage, fitCanvas, css, reducedMotion } from './util.js';

/* Real runs on one problem (R1-1.5B, MATH-500 "largest x where the graphs intersect", answer 6):
   8 temperature samples (T = 0.6) vs 8 latent seeds (orthogonal offsets, delta = 8, at the start
   of thinking), projected onto the plane of that problem's probed states. See data-export/export_seeds.py. */
const DURATION = 9000;   // ms for the longest trajectory
const SMOOTH = 9;        // display-only moving average over stride-8 points (72 tokens)

// centred moving average whose half-width shrinks to 0 at both ends, so every path still
// begins exactly at its recorded start (and ends at its recorded end)
const smooth = xy => xy.map((_, i) => {
  const h = Math.min(SMOOTH >> 1, i, xy.length - 1 - i);
  const a = i - h, b = i + h + 1, n = b - a;
  let x = 0, y = 0;
  for (let j = a; j < b; j++) { x += xy[j][0]; y += xy[j][1]; }
  return [x / n, y / n];
});

/* ── paper tables: T = 0.6 baseline, best of the 10 other diversity methods, latent seeds ──
   "other" = max over the 10 other methods in the appendix tables (tab:baselines_full / _qwen3 / _nemotron);
   by = which method(s) reach it (all tied methods listed in the tooltip). */
const TABLE = [
  { m: 'Qwen3-4B', ds: 'MATH-500 (32)', t: [0.876, 0.921, 1.15], s: [0.837, 0.953, 1.42],
    o8: [0.945, 'five methods (tie)', 'Early-hot schedule, Arithmetic sampling, DivSampling, CoT-decoding, Prefix branching'], od: [1.44, 'Random soft prompt'] },
  { m: '', ds: 'AMC23 (40)', t: [0.887, 0.981, 1.09], s: [0.830, 0.969, 1.32],
    o8: [0.994, 'T = 0.8 / Early-hot', 'Temperature T = 0.8, Early-hot schedule'], od: [1.49, 'Random soft prompt'] },
  { m: '', ds: 'GSM8K (100)', t: [0.939, 0.958, 1.09], s: [0.919, 0.965, 1.17],
    o8: [0.960, 'Temperature T = 1.0'], od: [1.39, 'Random soft prompt'] },
  { m: 'Nemotron-Nano-4B', ds: 'MATH-500 (32)', t: [0.814, 0.878, 1.09], s: [0.832, 0.938, 1.19],
    o8: [0.914, 'CoT-dec. / Prefix br.', 'CoT-decoding, Prefix branching'], od: [1.12, 'DivSampling'] },
  { m: '', ds: 'AMC23 (40)', t: [0.807, 0.937, 1.00], s: [0.705, 0.931, 1.28],
    o8: [0.950, 'three methods (tie)', 'Arithmetic sampling, Prefix branching, Random soft prompt'], od: [1.11, 'CoT-decoding'] },
  { m: '', ds: 'GSM8K (100)', t: [0.913, 0.956, 1.16], s: [0.907, 0.963, 1.23],
    o8: [0.955, 'DivSampling'], od: [1.22, 'DivSampl. / Soft prompt', 'DivSampling, Random soft prompt'] },
  { m: 'R1-1.5B', ds: 'MATH-500 (500)', t: [0.847, 0.958, 1.45], s: [0.758, 0.962, 2.07],
    o8: [0.962, 'Arithmetic sampling'], od: [1.95, 'CoT-decoding'] },
  { m: '', ds: 'AMC23 (40)', t: [0.680, 0.919, 1.64], s: [0.654, 0.942, 3.02],
    o8: [0.938, 'Prefix branching'], od: [2.25, 'CoT-decoding'] },
  { m: '', ds: 'GSM8K (1,319)', t: [0.800, 0.939, 1.92], s: [0.703, 0.961, 2.79],
    o8: [0.958, 'CoT-decoding'], od: [2.28, 'Random soft prompt'] },
];

export async function initSeeds() {
  const S = decodeField(await load('seeds_007.json'));
  const GT = S.problem.answer;
  const arms = { temp: S.arms.temperature, seed: S.arms.seeds };
  const paths = Object.fromEntries(Object.entries(arms).map(([k, A]) => [k, A.map(t => smooth(t.xy))]));
  const maxLen = Math.max(...Object.values(paths).flat().map(p => p.length));
  // the clean prompt state: where every temperature sample starts (they share the prompt), and the
  // point each seed's shift is taken from
  const tempStarts = paths.temp.map(p => p[0]);
  const S0 = [d3.mean(tempStarts, p => p[0]), d3.mean(tempStarts, p => p[1])];
  const img = fieldImage(S, 'E', errRamp(), { lo: 0, hi: 1 });
  const panels = ['temp', 'seed'].map(arm => ({
    arm, canvas: document.querySelector(`#seeds canvas[data-arm="${arm}"]`)
  }));
  let t0 = 0, raf;

  function drawPanel({ arm, canvas }, n, done) {
    const { ctx, w, h } = fitCanvas(canvas);
    const sx = S.x[1] - S.x[0], sy = S.y[1] - S.y[0], pad = 8;
    const k = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sy), ox = (w - sx * k) / 2, oy = (h - sy * k) / 2;
    const X = x => ox + (x - S.x[0]) * k, Y = y => oy + (S.y[1] - y) * k;
    ctx.fillStyle = css('--surface-2'); ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, ox, oy, sx * k, sy * k);
    const P = paths[arm], A = arms[arm];
    ctx.lineJoin = 'round';
    // trails: faded, so the endpoints carry the comparison
    for (const p of P) {
      const m = Math.min(n, p.length - 1);
      ctx.beginPath();
      for (let i = 0; i <= m; i++) i ? ctx.lineTo(X(p[i][0]), Y(p[i][1])) : ctx.moveTo(X(p[i][0]), Y(p[i][1]));
      ctx.lineWidth = 1.3; ctx.strokeStyle = css('--accent'); ctx.globalAlpha = 0.42; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // start: temperature samples share the prompt state; each latent seed starts from that state
    // shifted along its own direction (the replayed, encoded shifted state = the path's first point)
    const cx = X(S0[0]), cy = Y(S0[1]);
    ctx.font = '600 11.5px Inter, sans-serif';
    let label;
    if (arm === 'seed') {
      for (let i = 0; i < A.length; i++) {
        const px = X(P[i][0][0]), py = Y(P[i][0][1]);
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(px, py); ctx.lineWidth = 1.5; ctx.strokeStyle = css('--ink'); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(px, py, 4.2, 0, 2 * Math.PI); ctx.fillStyle = css('--surface'); ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = css('--ink'); ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 2 * Math.PI); ctx.fillStyle = css('--ink'); ctx.fill();
      label = '8 shifted starts';
    } else {
      ctx.beginPath(); ctx.arc(cx, cy, 5, 0, 2 * Math.PI); ctx.fillStyle = css('--ink'); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = css('--surface'); ctx.stroke();
      label = '8 × same start';
    }
    const lw = ctx.measureText(label).width, lx = cx + 22 + lw > w - 4 ? cx - 22 - lw : cx + 22;
    ctx.lineWidth = 3; ctx.strokeStyle = css('--surface'); ctx.strokeText(label, lx, cy - 18);
    ctx.fillStyle = css('--ink'); ctx.fillText(label, lx, cy - 18);
    // current heads / endpoints
    P.forEach((p, i) => {
      const [x, y] = p[Math.min(n, p.length - 1)];
      ctx.beginPath(); ctx.arc(X(x), Y(y), 5.5, 0, 2 * Math.PI); ctx.fillStyle = css('--accent'); ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = css('--surface'); ctx.stroke();
      if (done && A[i].answer !== GT) {
        const lab = A[i].answer.length > 7 ? A[i].answer.slice(0, 6) + '…' : A[i].answer;
        ctx.font = '600 11.5px Inter, sans-serif';
        const lw = ctx.measureText(lab).width, lx = X(x) + 8 + lw > w - 4 ? X(x) - 8 - lw : X(x) + 8;
        ctx.lineWidth = 3; ctx.strokeStyle = css('--surface'); ctx.strokeText(lab, lx, Y(y) - 7);
        ctx.fillStyle = css('--ink'); ctx.fillText(lab, lx, Y(y) - 7);
      }
    });
    ctx.font = '11.5px Inter, sans-serif'; ctx.fillStyle = css('--ink-2');
    ctx.fillText(`t = ${(n * 8).toLocaleString()} tokens`, ox + 8, oy + sy * k - 8);
    if (done) {
      const d = new Set(A.map(t => t.answer)).size;
      const label = `${d} distinct ${d === 1 ? 'answer' : 'answers'}`;
      ctx.font = '600 12.5px Inter, sans-serif';
      const tw = ctx.measureText(label).width + 20;
      ctx.fillStyle = css('--surface'); ctx.globalAlpha = 0.92; ctx.fillRect(ox + 6, oy + 6, tw, 26); ctx.globalAlpha = 1;
      ctx.fillStyle = css('--ink'); ctx.fillText(label, ox + 16, oy + 23);
    }
  }

  function frame(now) {
    // rAF timestamps can precede t0 (set via performance.now()), so clamp at 0 as well
    const prog = reducedMotion() ? 1 : Math.max(0, Math.min(1, (now - t0) / DURATION));
    const n = Math.floor(prog * (maxLen - 1));
    panels.forEach(pn => drawPanel(pn, n, prog >= 1));
    if (prog < 1) raf = requestAnimationFrame(frame);
  }
  const replay = () => { cancelAnimationFrame(raf); t0 = performance.now(); raf = requestAnimationFrame(frame); };
  document.getElementById('toy-replay').onclick = replay;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); });
  panels.forEach(p => ro.observe(p.canvas));
  new IntersectionObserver(([e]) => { if (e.isIntersecting) replay(); }, { threshold: 0.4 }).observe(panels[0].canvas);

  // table: bold = the higher of latent seeds and the best other method (both when tied)
  const f3 = d3.format('.3f'), f2 = d3.format('.2f');
  const other = ([v, short, full], f) => `${f(v)}<span class="by" title="${full || short}">${short}</span>`;
  const b = (mine, theirs) => (mine >= theirs ? 'best' : '');
  document.getElementById('seeds-table').innerHTML = `
    <thead>
      <tr class="group"><th></th><th></th><th colspan="3">Temperature (T = 0.6)</th><th colspan="2" class="other">Best other method</th><th colspan="3">Latent seeds</th></tr>
      <tr><th>Model</th><th>Dataset (n)</th><th>pass@1</th><th>pass@8</th><th>distinct</th>
        <th class="other">pass@8</th><th class="other">distinct</th><th>pass@1</th><th>pass@8</th><th>distinct</th></tr>
    </thead>
    <tbody>${TABLE.map(r => `<tr>
      <td>${r.m}</td><td>${r.ds}</td>
      <td>${f3(r.t[0])}</td><td>${f3(r.t[1])}</td><td>${f2(r.t[2])}</td>
      <td class="other ${b(r.o8[0], r.s[1])}">${other(r.o8, f3)}</td><td class="other ${b(r.od[0], r.s[2])}">${other(r.od, f2)}</td>
      <td>${f3(r.s[0])}</td><td class="${b(r.s[1], r.o8[0])}">${f3(r.s[1])}</td><td class="${b(r.s[2], r.od[0])}">${f2(r.s[2])}</td>
    </tr>`).join('')}</tbody>`;
}

