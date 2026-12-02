import * as d3 from 'd3';
import { PROBLEMS, loadField, loadTraces, errRamp, fieldImage, fitCanvas, css, onTheme, escHtml, phraseMatcher, highlight } from './util.js';
import { renderMath } from './math.js';

const PAD = 34;

export async function initField() {
  const canvas = document.getElementById('fx-canvas');
  const tLabel = document.getElementById('fx-trace-label');
  const card = document.getElementById('fx-state');
  const qEl = document.getElementById('fx-question');
  const M = await phraseMatcher();

  let F, T, img, show = 'all', selected = null, hover = null, view, feats = [], pi = 0;
  // traces are numbered 1..n within a problem (stable under the correct/wrong filter)
  const traceNo = t => feats.indexOf(t) + 1;

  async function setProblem(p) {
    [F, T] = await Promise.all([loadField(p), loadTraces(p)]);
    const pr = T.problem;
    qEl.innerHTML = `<b>Q.</b> ${escHtml(pr.question)} <span class="small">(answer: ${escHtml(String(pr.answer))})</span>`;
    renderMath(qEl, { inline: true });
    feats = T.traces.filter(t => t.featured);
    selected = feats.find(t => t.temp === 0) || feats[0];
    document.getElementById('fx-pcount').textContent = `Problem ${pi + 1} of ${PROBLEMS.length}`;
    hover = null;
    buildList(); paint(); draw(); showState(selected, Math.floor(selected.xy.length * 0.4));
  }

  function buildList() {
    const vis = feats.filter(visible);
    if (!vis.includes(selected)) selected = vis[0] || null;
    if (!selected) { tLabel.textContent = 'no traces'; return; }
    tLabel.innerHTML = `Trace ${traceNo(selected)} of ${feats.length} · ${selected.correct ? '✓ correct' : '✗ wrong'}`;
  }
  function stepTrace(d) {
    const vis = feats.filter(visible);
    if (!vis.length) return;
    selected = vis[(vis.indexOf(selected) + d + vis.length) % vis.length];
    hover = null; buildList(); draw(); showState(selected, selected.xy.length - 1);
  }
  document.getElementById('fx-prev-trace').onclick = () => stepTrace(-1);
  document.getElementById('fx-next-trace').onclick = () => stepTrace(1);
  const visible = t => show === 'all' || (show === 'correct') === t.correct;

  function paint() { img = fieldImage(F, 'E', errRamp(), { lo: 0, hi: 1 }); legend(); }

  function layout(w, h) {
    const sx = F.x[1] - F.x[0], sy = F.y[1] - F.y[0];
    const k = Math.min((w - 2 * PAD) / sx, (h - 2 * PAD) / sy);
    const ox = (w - sx * k) / 2, oy = (h - sy * k) / 2;
    return {
      k, ox, oy, w: sx * k, h: sy * k,
      X: x => ox + (x - F.x[0]) * k, Y: y => oy + (F.y[1] - y) * k,
      ix: px => F.x[0] + (px - ox) / k, iy: py => F.y[1] - (py - oy) / k,
    };
  }

  function draw() {
    if (!F) return;
    const { ctx, w, h } = fitCanvas(canvas);
    view = layout(w, h);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = css('--surface-2'); ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, view.ox, view.oy, view.w, view.h);
    const line = (t, n = t.xy.length) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) { const [x, y] = t.xy[i]; i ? ctx.lineTo(view.X(x), view.Y(y)) : ctx.moveTo(view.X(x), view.Y(y)); }
      ctx.stroke();
    };
    // context traces
    ctx.lineWidth = 0.6; ctx.strokeStyle = css('--ink-3'); ctx.globalAlpha = 0.28;
    T.traces.filter(t => !t.featured && visible(t)).forEach(t => line(t));
    // featured traces
    ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.strokeStyle = css('--ink');
    T.traces.filter(t => t.featured && visible(t) && t !== selected).forEach(t => line(t));
    ctx.globalAlpha = 1;
    if (hover && hover.t !== selected) {
      ctx.lineWidth = 1.6; ctx.strokeStyle = css('--accent'); ctx.globalAlpha = 0.75; line(hover.t); ctx.globalAlpha = 1;
    }
    if (selected && visible(selected)) {
      // surface ring, then the accent line
      ctx.lineWidth = 4.5; ctx.strokeStyle = css('--surface'); line(selected);
      ctx.lineWidth = 2.2; ctx.strokeStyle = css('--accent'); line(selected);
      // start / end markers
      const [x0, y0] = selected.xy[0], [x1, y1] = selected.xy.at(-1);
      dot(ctx, view.X(x0), view.Y(y0), 4.5, css('--surface'), css('--ink'));
      ctx.fillStyle = css('--ink'); ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText('start', view.X(x0) + 7, view.Y(y0) - 6);
      dot(ctx, view.X(x1), view.Y(y1), 5, css('--accent'), css('--surface'));
      ctx.fillText(selected.finished ? 'end' : 'end (cap)', view.X(x1) + 7, view.Y(y1) - 6);
    }
    if (hover) {
      const [x, y] = hover.t.xy[hover.i];
      dot(ctx, view.X(x), view.Y(y), 6.5, css('--accent'), css('--surface'), 2.5);
    }
    // axes labels
    ctx.fillStyle = css('--ink-2'); ctx.font = '12px Inter, sans-serif';
    const ev = T.pca_explained.map(v => Math.round(v * 100));
    ctx.fillText(`PC1 (${ev[0]}%) →`, view.ox, view.oy + view.h + 20);
    ctx.save(); ctx.translate(view.ox - 12, view.oy + view.h); ctx.rotate(-Math.PI / 2);
    ctx.fillText(`PC2 (${ev[1]}%) →`, 0, 0); ctx.restore();
  }
  function dot(ctx, x, y, r, fill, ring, lw = 2) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = lw; ctx.strokeStyle = ring; ctx.stroke();
  }

  function nearest(px, py) {
    let best = null, bd = 18 * 18;
    for (const t of T.traces) {
      if (!t.featured || !visible(t)) continue;
      for (let i = 0; i < t.xy.length; i++) {
        const dx = view.X(t.xy[i][0]) - px, dy = view.Y(t.xy[i][1]) - py, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = { t, i }; }
      }
    }
    return best;
  }

  function showState(t, i) {
    const depth = i * 4;
    const ds = Object.keys(t.probes).map(Number).filter(d => d <= depth);
    const pd = ds.length ? Math.max(...ds) : null;
    const gt = String(T.problem.answer);
    let ans = '<p class="small">No probe yet at this depth.</p>';
    if (pd !== null) {
      const [p, answers] = t.probes[pd];
      const cells = answers.map(a => {
        const cls = a === '' ? 'none' : a === gt ? 'ok' : 'no';
        const label = a === '' ? '–' : a;
        return `<span class="${cls}" title="${a === '' ? 'no boxed answer' : escHtml(a)}${a === gt ? ' (correct)' : ''}">${a === gt ? '✓ ' : ''}${escHtml(label)}</span>`;
      }).join('');
      ans = `<div class="state-head"><span>Forced to answer at t = ${pd}</span><span><b>${Math.round(p * 16)}/16</b> correct · E = ${(1 - p).toFixed(2)}</span></div>
             <div class="answers">${cells}</div>`;
    }
    const before = t.chunks.slice(0, i).join(''), now = t.chunks[i] || '';
    const tail = before.slice(-1400);
    card.innerHTML = `
      <div class="state-head"><span>Trace ${traceNo(t)} · ${t.correct ? '✓ final answer correct' : `✗ final answer ${escHtml(t.answer_pred)}`}</span><span class="mono">t = ${depth}</span></div>
      <div class="state-text">${before.length > 1400 ? '… ' : ''}${highlight(tail, M)}<span class="now">${escHtml(now)}</span></div>
      ${ans}`;
    const st = card.querySelector('.state-text'); st.scrollTop = st.scrollHeight;
  }

  function legend() {
    const ramp = errRamp();
    const stops = d3.range(0, 1.01, 0.1).map(t => `${ramp(t)} ${t * 100}%`).join(',');
    document.getElementById('fx-legend').innerHTML = `
      <span>error E = 0</span><span class="bar" style="background:linear-gradient(90deg,${stops})"></span><span>1</span>
      <span style="margin-left:14px"><span class="sw" style="background:${css('--accent')};height:3px"></span>selected trace</span>
      <span><span class="sw" style="background:${css('--ink')}"></span>other traces with text</span>
      <span><span class="sw" style="background:${css('--ink-3')}"></span>all other samples</span>`;
  }

  canvas.addEventListener('pointermove', e => {
    if (!view) return;
    const r = canvas.getBoundingClientRect();
    const h = nearest(e.clientX - r.left, e.clientY - r.top);
    if (h) { hover = h; showState(h.t, h.i); draw(); }
  });
  canvas.addEventListener('click', () => { if (hover) { selected = hover.t; buildList(); draw(); } });

  document.querySelectorAll('#field [data-show]').forEach(b => b.addEventListener('click', () => {
    show = b.dataset.show;
    document.querySelectorAll('#field [data-show]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const prev = selected; hover = null;
    buildList(); draw();
    if (selected && selected !== prev) showState(selected, selected.xy.length - 1);
  }));
  document.getElementById('fx-next').onclick = () => { pi = (pi + 1) % PROBLEMS.length; setProblem(PROBLEMS[pi]); };
  new ResizeObserver(() => draw()).observe(canvas);
  onTheme(() => { if (F) { paint(); draw(); } });
  await setProblem(PROBLEMS[0]);
}
