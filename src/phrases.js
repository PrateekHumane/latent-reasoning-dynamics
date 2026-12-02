import * as d3 from 'd3';
import { PROBLEMS, load, loadTraces, css, onTheme, showTip, hideTip, escHtml } from './util.js';

const DESC = 0.065; // phrases at or above this mean alignment are coloured "descend" (top of the distribution)

export async function initPhrases() {
  const host = document.getElementById('ph-chart');
  const detail = document.getElementById('ph-detail');
  const search = document.getElementById('ph-search');
  const P = await load('phrases.json');
  const ROWS = P.rows.filter(r => r.f); // phrases whose effect has a consistent sign across problems
  const traces = (await Promise.all(PROBLEMS.map(loadTraces))).flatMap(T => T.traces.filter(t => t.featured).map(t => t.chunks.join('')));
  const allMean = d3.mean(ROWS, r => r.a);
  let selected = ROWS.find(r => r.w === 'think again');

  const kind = r => r.a < 0 ? 'climb' : r.a >= DESC ? 'descend' : 'neutral';
  const fill = r => ({ climb: css('--climb'), descend: css('--descend'), neutral: css('--ink-3') })[kind(r)];

  function draw() {
    host.innerHTML = '';
    const rows = ROWS;
    const w = host.clientWidth, m = { l: 16, r: 16, t: 44, b: 40 };
    const histH = 150, LBL = 44, swarmH = 110, h = m.t + histH + LBL + swarmH + m.b;
    const svg = d3.select(host).append('svg').attr('width', w).attr('height', h)
      .attr('role', 'img').attr('aria-label', 'Histogram and beeswarm of per-phrase mean alignment with the descent direction');
    const x = d3.scaleLinear().domain(d3.extent(ROWS, r => r.a)).nice().range([m.l, w - m.r]);
    const bins = d3.bin().domain(x.domain()).thresholds(32).value(r => r.a)(ROWS);
    const y = d3.scaleLinear().domain([0, d3.max(bins, b => b.length)]).range([m.t + histH, m.t + 8]);

    // direction captions
    svg.append('text').attr('class', 'direct-label').attr('x', m.l).attr('y', 14).style('fill', css('--climb')).text('← climbs (explore)');
    svg.append('text').attr('class', 'direct-label').attr('x', w - m.r).attr('y', 14).attr('text-anchor', 'end').style('fill', css('--descend')).text('descends (exploit) →');

    svg.append('g').selectAll('rect').data(bins).join('rect')
      .attr('x', b => x(b.x0) + 1).attr('width', b => Math.max(0, x(b.x1) - x(b.x0) - 2))
      .attr('y', b => y(b.length)).attr('height', b => y(0) - y(b.length))
      .attr('rx', 2).attr('fill', css('--ctx')).attr('opacity', 0.75)
      .on('pointermove', (e, b) => showTip(`<b>${b.length}</b> phrases with mean a<sub>t</sub> in [${b.x0.toFixed(3)}, ${b.x1.toFixed(3)})`, e.clientX, e.clientY))
      .on('pointerleave', hideTip);

    const base = m.t + histH;
    svg.append('line').attr('x1', m.l).attr('x2', w - m.r).attr('y1', base).attr('y2', base).attr('stroke', css('--rule'));
    const zero = svg.append('g');
    zero.append('line').attr('x1', x(0)).attr('x2', x(0)).attr('y1', m.t).attr('y2', h - m.b).attr('stroke', css('--ink')).attr('stroke-width', 1);
    zero.append('text').attr('class', 'chart-label').attr('x', x(0) + 3).attr('y', m.t - 7).attr('text-anchor', 'end').text('0 = orthogonal');
    svg.append('line').attr('x1', x(allMean)).attr('x2', x(allMean)).attr('y1', m.t).attr('y2', h - m.b)
      .attr('stroke', css('--ink-2')).attr('stroke-dasharray', '4 3');
    svg.append('text').attr('class', 'chart-label').attr('x', x(allMean) - 3).attr('y', m.t - 7).text(`${w < 640 ? 'mean' : 'mean of these phrases'} ${allMean.toFixed(3)}`);

    // beeswarm of phrases
    const r = 4.5;
    const sy0 = base + LBL, nodes = rows.map(d => ({ d, x: x(d.a), y: sy0 + swarmH / 2 }));
    const sim = d3.forceSimulation(nodes).force('x', d3.forceX(n => x(n.d.a)).strength(1))
      .force('y', d3.forceY(sy0 + swarmH / 2).strength(0.06)).force('c', d3.forceCollide(r + 0.8)).stop();
    for (let i = 0; i < 160; i++) sim.tick();
    nodes.forEach(n => { n.y = Math.max(sy0 + r + 2, Math.min(sy0 + swarmH - r, n.y)); });
    svg.append('g').selectAll('circle').data(nodes).join('circle')
      .attr('cx', n => n.x).attr('cy', n => n.y).attr('r', n => n.d === selected ? r + 2.5 : r)
      .attr('fill', n => fill(n.d)).attr('stroke', n => n.d === selected ? css('--ink') : css('--surface')).attr('stroke-width', n => n.d === selected ? 2 : 1)
      .style('cursor', 'pointer')
      .on('pointermove', (e, n) => showTip(`<b>${escHtml(n.d.w)}</b><br>mean a<sub>t</sub> = ${n.d.a.toFixed(3)} · climbs on ${(n.d.c * 100).toFixed(0)}% of ${n.d.n.toLocaleString()} steps`, e.clientX, e.clientY))
      .on('pointerleave', hideTip)
      .on('click', (e, n) => { selected = n.d; draw(); });

    // direct labels for a few anchors (selected + extremes among filtered)
    // labels sit in a row just under the histogram baseline, each with a leader line to its dot;
    // rows are staggered so neighbouring labels never overlap
    const fr = rows.filter(r => r.f);
    const lab = [...new Set([fr.reduce((a, b) => (b.a < a.a ? b : a), fr[0]), fr.reduce((a, b) => (b.a > a.a ? b : a), fr[0]), selected])].filter(Boolean);
    const placed = [];
    nodes.filter(n => lab.includes(n.d)).sort((a, b) => a.x - b.x).forEach(n => {
      const est = n.d.w.length * 6.8 + 10;
      const anchor = n.x < m.l + est / 2 ? 'start' : n.x > w - m.r - est / 2 ? 'end' : 'middle';
      const x0 = anchor === 'start' ? n.x - 4 : anchor === 'end' ? n.x - est + 4 : n.x - est / 2;
      let row = 0;
      while (placed.some(p => p.row === row && x0 < p.x1 && x0 + est > p.x0)) row++;
      placed.push({ row, x0, x1: x0 + est });
      const ly = base + 16 + row * 15;
      svg.append('line').attr('x1', n.x).attr('x2', n.x).attr('y1', ly + 3).attr('y2', n.y - (n.d === selected ? 7 : 5))
        .attr('stroke', css('--ink-3')).attr('stroke-width', 1);
      svg.append('text').attr('class', 'direct-label').attr('x', n.x).attr('y', ly).attr('text-anchor', anchor)
        .attr('paint-order', 'stroke').attr('stroke', css('--surface')).attr('stroke-width', 3).text(n.d.w);
    });

    const ax = svg.append('g').attr('class', 'axis').attr('transform', `translate(0,${h - m.b + 4})`).call(d3.axisBottom(x).ticks(w < 640 ? 4 : 7));
    ax.select('.domain').remove();
    svg.append('text').attr('class', 'chart-label').attr('x', w / 2).attr('y', h - 4).attr('text-anchor', 'middle')
      .text('mean cos(u_t, −∇E) over the steps containing the phrase');
    showDetail();
  }

  function showDetail() {
    const r = selected;
    if (!r) { detail.innerHTML = ''; return; }
    const re = new RegExp(`\\b${r.w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const ctx = [];
    for (const t of traces) {
      const m = re.exec(t); if (!m) continue;
      const a = Math.max(0, m.index - 140), b = Math.min(t.length, m.index + m[0].length + 90);
      ctx.push(`${a > 0 ? '…' : ''}${escHtml(t.slice(a, m.index))}<mark style="color:${fill(r)}">${escHtml(m[0])}</mark>${escHtml(t.slice(m.index + m[0].length, b))}…`);
      if (ctx.length >= 3) break;
    }
    const verdict = r.a < 0 ? 'climbs the error gradient (explores)' : r.a >= DESC ? 'descends strongly (exploits)' : r.a > allMean ? 'descends a little more than the average step' : 'descends less than the average step';
    detail.innerHTML = `
      <div>
        <h4 style="color:${fill(r)}">${escHtml(r.w)}</h4>
        <div class="kv">
          ${verdict}<br>
          mean a<sub>t</sub> <b>${r.a >= 0 ? '+' : ''}${r.a.toFixed(3)}</b> (average phrase: ${allMean.toFixed(3)})
        </div>
      </div>
      <div class="contexts">${ctx.length ? ctx.map(c => `<p>${c.replace(/\n+/g, ' ')}</p>`).join('') : '<p>No occurrence in the sample traces shipped with this page.</p>'}</div>`;
  }

  search.addEventListener('change', () => {
    const q = search.value.trim().toLowerCase(); if (!q) return;
    const find = L => L.find(r => r.w === q) || L.find(r => r.w.startsWith(q)) || L.find(r => r.w.includes(q));
    const hit = find(ROWS) || find(P.rows);
    if (hit && hit.f) { selected = hit; draw(); }
    else if (hit) detail.innerHTML = `<div><h4>${escHtml(hit.w)}</h4><div class="kv">Its effect is not consistent across problems, so it is not shown.</div></div>`;
    else detail.innerHTML = `<div class="kv">No phrase matching “${escHtml(q)}”.</div>`;
  });
  let lastW = 0;
  new ResizeObserver(() => { if (host.clientWidth !== lastW) { lastW = host.clientWidth; draw(); } }).observe(host);
  onTheme(draw);
}
