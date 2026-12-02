import * as d3 from 'd3';
import { PROBLEMS, loadField, loadTraces, errRamp, seqRamp, fieldImage, fitCanvas, sampleField, css, onTheme } from './util.js';

const PANELS = [
  { key: 'E', title: 'Error field E', ramp: 'err', fmt: v => v.toFixed(2) },
  { key: 'speed', title: 'Latent speed vₜ', ramp: 'seq', fmt: v => v.toFixed(3) },
  { key: 'speed_hidden', title: 'Hidden-state speed', ramp: 'seq', fmt: v => v.toFixed(1) },
  { key: 'depth', title: 'Depth t (tokens)', ramp: 'seq', fmt: v => Math.round(v).toLocaleString() },
];

export async function initSpeed() {
  const sel = document.getElementById('sp-problem');
  const grid = document.getElementById('sp-grid');
  const stats = document.getElementById('sp-stats');
  const metas = await Promise.all(PROBLEMS.map(loadTraces));
  PROBLEMS.forEach((p, i) => {
    const o = document.createElement('option'); o.value = p;
    o.textContent = `MATH-500 #${metas[i].problem.source_idx}`; sel.appendChild(o);
  });

  const cells = PANELS.map(P => {
    const div = document.createElement('div'); div.className = 'sm-cell';
    div.innerHTML = `<h4>${P.title}</h4><canvas aria-label="${P.title} over the latent PCA plane"></canvas><div class="val"></div>`;
    grid.appendChild(div);
    return { P, canvas: div.querySelector('canvas'), val: div.querySelector('.val') };
  });

  let F, imgs = {}, cursor = null;
  async function setProblem(p) {
    F = await loadField(p);
    paint(); drawAll();
    const s = F.stats;
    const f = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);
    stats.innerHTML = `Spearman over ${s.n_states.toLocaleString()} probed states: latent speed vs error ρ = <b>${f(s.rho_latent_speed_vs_E)}</b>, vs depth ρ = <b>${f(s.rho_latent_speed_vs_depth)}</b>;
      hidden-state speed vs error ρ = <b>${f(s.rho_hidden_speed_vs_E)}</b>, vs depth ρ = <b>${f(s.rho_hidden_speed_vs_depth)}</b>.
      Light = low, dark = high in every panel. The hidden-state speed is drawn over the latent's PCA plane, as in the paper.`;
  }
  function paint() {
    const er = errRamp(), sr = seqRamp();
    for (const { P } of cells) imgs[P.key] = fieldImage(F, P.key, P.ramp === 'err' ? er : sr, P.key === 'E' ? { lo: 0, hi: 1 } : {});
  }
  function drawAll() {
    for (const c of cells) {
      const { ctx, w, h } = fitCanvas(c.canvas);
      const sx = F.x[1] - F.x[0], sy = F.y[1] - F.y[0];
      const k = Math.min((w - 8) / sx, (h - 8) / sy), ox = (w - sx * k) / 2, oy = (h - sy * k) / 2;
      c.view = { k, ox, oy, X: x => ox + (x - F.x[0]) * k, Y: y => oy + (F.y[1] - y) * k, ix: px => F.x[0] + (px - ox) / k, iy: py => F.y[1] - (py - oy) / k };
      ctx.fillStyle = css('--surface-2'); ctx.fillRect(0, 0, w, h);
      ctx.drawImage(imgs[c.P.key], ox, oy, sx * k, sy * k);
      if (cursor) {
        const px = c.view.X(cursor[0]), py = c.view.Y(cursor[1]);
        ctx.strokeStyle = css('--ink'); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px - 9, py); ctx.lineTo(px + 9, py); ctx.moveTo(px, py - 9); ctx.lineTo(px, py + 9); ctx.stroke();
        ctx.beginPath(); ctx.arc(px, py, 4, 0, 2 * Math.PI); ctx.fillStyle = css('--surface'); ctx.fill(); ctx.stroke();
        const v = sampleField(F, c.P.key, cursor[0], cursor[1]);
        c.val.textContent = Number.isFinite(v) ? c.P.fmt(v) : 'no data here';
      } else c.val.textContent = '';
    }
  }
  for (const c of cells) {
    c.canvas.addEventListener('pointermove', e => {
      const r = c.canvas.getBoundingClientRect();
      cursor = [c.view.ix(e.clientX - r.left), c.view.iy(e.clientY - r.top)]; drawAll();
    });
    c.canvas.addEventListener('pointerleave', () => { cursor = null; drawAll(); });
  }
  sel.onchange = () => setProblem(+sel.value);
  new ResizeObserver(() => F && drawAll()).observe(grid);
  onTheme(() => { if (F) { paint(); drawAll(); } });
  await setProblem(PROBLEMS[0]);
}
