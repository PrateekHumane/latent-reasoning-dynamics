import * as d3 from 'd3';
import { load, css, onTheme, showTip, hideTip } from './util.js';

const ARMS = [
  ['t1.0', 'Temperature 1.0', 'The model\'s own policy, a little hotter. Keeps descending and stays among normal trajectories.'],
  ['t1.5', 'Temperature 1.5', 'Noisier on-policy tokens. Alignment dips in the window, then recovers; the state returns to the normal region.'],
  ['t20k50', 'Temp 20, top-50', 'Near-random choices restricted to the model\'s top 50 tokens: nonsense, but in-support. The state is barely displaced and returns.'],
  ['t20', 'Temperature 20', 'Essentially random tokens from the full vocabulary. Alignment falls to chance; the cache is polluted and the state stays displaced.'],
  ['xfer', 'Another problem\'s reasoning', 'Fluent reasoning about the wrong problem. The content is absorbed into the state, which moves farthest and does not come back.'],
  ['unif', 'Uniform random tokens', 'Tokens drawn uniformly from the vocabulary.'],
];

export async function initPerturb() {
  const J = await load('perturb.json');
  const host = document.getElementById('pt-chart');
  const btns = document.getElementById('pt-arms');
  const explain = document.getElementById('pt-explain');
  let arm = 'xfer';

  ARMS.forEach(([k, label]) => {
    const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; b.dataset.arm = k;
    b.onclick = () => { arm = k; sync(); draw(); };
    btns.appendChild(b);
  });
  const sync = () => {
    btns.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.arm === arm)));
    const a = ARMS.find(x => x[0] === arm), iw = J.arms[arm].inwin;
    explain.innerHTML = `${a[2]} <span class="small">In-window mean a<sub>t</sub> = ${iw.mean >= 0 ? '+' : ''}${iw.mean.toFixed(3)} [${iw.lo.toFixed(3)}, ${iw.hi.toFixed(3)}] vs control +${J.arms.ctrl.inwin.mean.toFixed(3)}.</span>`;
  };

  function draw() {
    host.innerHTML = '';
    const w = host.clientWidth, narrow = w < 640, m = { l: 52, r: narrow ? 12 : 150, t: 26, b: 44 }, ph = narrow ? 160 : 190, gap = 56;
    const armName = ARMS.find(a => a[0] === arm)[1];
    d3.select(host).append('div').attr('class', 'legend-ramp').html(
      `<span><span class="sw" style="background:${css('--descend')};height:3px"></span>control (T = 0.6)</span>
       <span><span class="sw" style="background:${css('--accent')};height:3px"></span>${armName}</span>
       <span><span class="sw" style="background:${css('--ctx')}"></span>other sources</span>
       <span><span class="sw" style="background:${css('--surface-2')};height:10px;width:14px"></span>injection window</span>`);
    const h = m.t + ph * 2 + gap + m.b;
    const svg = d3.select(host).append('svg').attr('width', w).attr('height', h)
      .attr('role', 'img').attr('aria-label', 'Alignment with the descent direction and distance to unperturbed trajectories, over tokens since the injection began');
    const x = d3.scaleLinear().domain([-128, 1088]).range([m.l, w - m.r]);
    const panels = [
      { key: 'align', top: m.t, title: narrow ? '(a) alignment aₜ with −∇Ê' : '(a) alignment with the descent direction, aₜ = cos(uₜ, −∇Ê)', fmt: d3.format('+.3f'),
        dom: [-0.022, 0.045], ref: 0, refLabel: 'orthogonal (0)' },
      { key: 'cloud', top: m.t + ph + gap, title: narrow ? '(b) distance to normal traces' : '(b) distance to unperturbed trajectories (relative to control)', fmt: d3.format('.2f'),
        dom: [0.94, 1.32], ref: 1, refLabel: '1 = like a normal trace' },
    ];
    const show = ['ctrl', arm];
    const color = k => k === 'ctrl' ? css('--descend') : css('--accent');
    const ys = {};
    for (const P of panels) {
      const y = d3.scaleLinear().domain(P.dom).range([P.top + ph, P.top]);
      ys[P.key] = y;
      const g = svg.append('g');
      g.append('text').attr('class', 'chart-title').attr('x', m.l).attr('y', P.top - 10).text(P.title);
      g.append('g').attr('class', 'gridline').attr('transform', `translate(${m.l},0)`)
        .call(d3.axisLeft(y).ticks(4).tickSize(-(w - m.l - m.r)).tickFormat('')).select('.domain').remove();
      g.append('g').attr('class', 'axis').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(4).tickFormat(P.fmt)).select('.domain').remove();
      // perturbation window
      g.append('rect').attr('x', x(0)).attr('width', x(J.window) - x(0)).attr('y', P.top).attr('height', ph)
        .attr('fill', css('--surface-2'));
      g.append('text').attr('class', 'chart-label').attr('x', x(J.window) + 5).attr('y', P.top + 13).text(`${J.window}-token injection`);
      g.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', y(P.ref)).attr('y2', y(P.ref)).attr('stroke', css('--ink-2')).attr('stroke-width', 1);
      g.append('text').attr('class', 'chart-label').attr('x', m.l + 4).attr('y', y(P.ref) + 14).text(P.refLabel);

      // faint other arms
      for (const k of Object.keys(J.arms)) {
        if (show.includes(k) || (P.key === 'cloud' && k === 'ctrl')) continue;
        const c = J.arms[k][P.key];
        g.append('path').attr('d', line(c, x, y)).attr('fill', 'none').attr('stroke', css('--ctx')).attr('stroke-width', 1);
      }
      for (const k of show) {
        const c = J.arms[k][P.key];
        if (!(P.key === 'cloud' && k === 'ctrl')) {
          g.append('path').attr('d', area(c, x, y)).attr('fill', color(k)).attr('opacity', 0.14);
        }
        g.append('path').attr('d', line(c, x, y)).attr('fill', 'none').attr('stroke', color(k)).attr('stroke-width', 2.2);
        const last = lastPoint(c);
        if (last && !narrow) {
          const name = k === 'ctrl' ? 'control (T = 0.6)' : ARMS.find(a => a[0] === k)[1];
          g.append('text').attr('class', 'direct-label').attr('x', x(last[0]) + 6).attr('y', y(last[1]) + (k === 'ctrl' ? 12 : -2))
            .text(name.length > 22 ? name.slice(0, 21) + '…' : name);
        }
      }
    }
    const ax = svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(narrow ? 4 : 7));
    ax.select('.domain').remove();
    svg.append('text').attr('class', 'chart-label').attr('x', (m.l + w - m.r) / 2).attr('y', h - 8).attr('text-anchor', 'middle').text('tokens since the injection began');

    // crosshair
    const cross = svg.append('line').attr('y1', m.t).attr('y2', h - m.b).attr('stroke', css('--ink-3')).attr('opacity', 0);
    svg.append('rect').attr('x', m.l).attr('width', w - m.l - m.r).attr('y', m.t).attr('height', h - m.t - m.b).attr('fill', 'transparent')
      .on('pointermove', e => {
        const [px] = d3.pointer(e); const xv = x.invert(px);
        cross.attr('x1', px).attr('x2', px).attr('opacity', 1);
        const rows = panels.map(P => {
          const vals = show.map(k => {
            const c = J.arms[k][P.key]; const i = d3.minIndex(c.x, v => Math.abs(v - xv));
            const v = c.mean[i];
            return v == null ? null : `<span style="color:${color(k)}">●</span> ${k === 'ctrl' ? 'control' : ARMS.find(a => a[0] === k)[1]}: <b>${P.fmt(v)}</b>`;
          }).filter(Boolean);
          return vals.length ? `<i>${P.key === 'align' ? 'alignment' : 'distance ratio'}</i><br>${vals.join('<br>')}` : '';
        }).filter(Boolean);
        showTip(`<b>${Math.round(xv)} tokens</b><br>${rows.join('<br>')}`, e.clientX, e.clientY);
      })
      .on('pointerleave', () => { cross.attr('opacity', 0); hideTip(); });
  }

  const pts = c => c.x.map((xv, i) => [xv, c.mean[i], c.lo[i], c.hi[i]]).filter(p => p[1] != null);
  const line = (c, x, y) => d3.line().x(p => x(p[0])).y(p => y(p[1])).curve(d3.curveMonotoneX)(pts(c));
  const area = (c, x, y) => d3.area().x(p => x(p[0])).y0(p => y(p[2])).y1(p => y(p[3])).curve(d3.curveMonotoneX)(pts(c).filter(p => p[2] != null && p[3] != null));
  const lastPoint = c => { const p = pts(c); return p.length ? p.at(-1) : null; };

  sync();
  let lastW = 0;
  new ResizeObserver(() => { if (host.clientWidth !== lastW) { lastW = host.clientWidth; draw(); } }).observe(host);
  onTheme(draw);
}
