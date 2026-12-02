import * as d3 from 'd3';
import { errRamp, fieldImage, loadField, loadTraces, reducedMotion } from './util.js';

/* A real excerpt: R1-1.5B on MATH-500 #35 (problem 56 in our set), sampled trace #72,
   first 128 reasoning tokens. Latents are recorded every 4 tokens, so each step appends 4 tokens. */
const PROBLEM = 56, SAMPLE = 72, N_STEPS = 32, STRIDE = 4;
const PROMPT_TOKENS = 45; // cache entries before the first reasoning token (chat template + question + <think>)

const W = 1000, H = 500;
const CX0 = 60, CACHE_W = 560;
const PROMPT_W = 70;                       // collapsed prompt block (not to scale)
const CY = 128, CELL = 13, CGAP = 2, ROWS = 8, KV_SPLIT = 6;
const CACHE_H = ROWS * (CELL + CGAP) + KV_SPLIT;
const MAX_CW = 24;                         // widest a reasoning column gets before the cache must shrink
const ZX = 250, ZY = 440, ZN = 8, ZC = 24;
const PX = 660, PY = 34, PS = 320;

export async function initKV() {
  const host = document.getElementById('kv-anim');
  const [T, F] = await Promise.all([loadTraces(PROBLEM), loadField(PROBLEM)]);
  const tr = T.traces.find(t => t.featured && t.sample === SAMPLE && t.temp === 0.6);
  const chunks = tr.chunks.slice(1, N_STEPS + 1).map(c => c.replace(/\s+/g, ' '));
  const xy = tr.xy.slice(0, N_STEPS + 1);
  const probes = Object.entries(tr.probes).map(([d, v]) => ({ d: +d, k: Math.round(v[0] * 16) }))
    .filter(p => p.d <= N_STEPS * STRIDE && p.d % STRIDE === 0);

  const svg = d3.select(host).append('svg').attr('viewBox', `0 0 ${W} ${H}`)
    .attr('aria-label', 'Real example: each step appends 4 tokens to the KV cache, which keeps growing; the encoder maps the whole cache to a fixed-size vector, one point on the error landscape.');
  const defs = svg.append('defs');
  defs.append('marker').attr('id', 'kv-arrow').attr('viewBox', '0 0 10 10').attr('refX', 8).attr('refY', 5)
    .attr('markerWidth', 7).attr('markerHeight', 7).attr('orient', 'auto')
    .append('path').attr('d', 'M0,0 L10,5 L0,10 z').attr('class', 'kv-arrowhead');
  defs.append('clipPath').attr('id', 'kv-plane-clip').append('rect').attr('width', PS).attr('height', PS);

  const stage = (g, n, text, x, y) => {
    const s = g.append('g').attr('transform', `translate(${x},${y})`);
    s.append('circle').attr('r', 10).attr('class', 'stage-dot');
    s.append('text').attr('class', 'stage-num').attr('text-anchor', 'middle').attr('y', 4).text(n);
    s.append('text').attr('class', 'stage-text').attr('x', 18).attr('y', 4.5).text(text);
  };
  stage(svg, 1, 'The model writes tokens (4 per step)', 24, 22);
  stage(svg, 2, 'Their keys and values are appended to the KV cache Sₜ', 24, 106);
  stage(svg, 4, 'zₜ is one point on this problem\'s error landscape', PX - 6, 22);
  const stage3 = svg.append('g');

  // ① running text with the newest 4-token chunk highlighted
  const said = svg.append('text').attr('class', 'kv-sentence').attr('x', CX0).attr('y', 61);
  const newG = svg.append('g');
  const newRect = newG.append('rect').attr('height', 24).attr('rx', 5).attr('y', 44).attr('class', 'kv-newpill');
  const newTxt = newG.append('text').attr('class', 'kv-newtxt').attr('y', 61).attr('text-anchor', 'middle');
  const tick = svg.append('line').attr('class', 'tok-tick');

  // ② cache: collapsed prompt block + one column per reasoning token
  svg.append('text').attr('class', 'chart-label').attr('x', CX0 - 10).attr('y', CY + 2 * (CELL + CGAP) + 4).attr('text-anchor', 'end').text('K');
  svg.append('text').attr('class', 'chart-label').attr('x', CX0 - 10).attr('y', CY + 6 * (CELL + CGAP) + KV_SPLIT + 4).attr('text-anchor', 'end').text('V');
  svg.append('rect').attr('x', CX0).attr('y', CY).attr('width', PROMPT_W - 4).attr('height', CACHE_H).attr('rx', 3).attr('class', 'kv-prompt');
  svg.append('text').attr('class', 'kv-prompt-lab').attr('x', CX0 + (PROMPT_W - 4) / 2).attr('y', CY + CACHE_H / 2 - 4).attr('text-anchor', 'middle').text('prompt');
  svg.append('text').attr('class', 'kv-prompt-lab').attr('x', CX0 + (PROMPT_W - 4) / 2).attr('y', CY + CACHE_H / 2 + 12).attr('text-anchor', 'middle').text(`${PROMPT_TOKENS} tokens`);
  const gCache = svg.append('g'), gBracket = svg.append('g');

  // ③ encoder + fixed-size z
  const funnel = svg.append('path').attr('class', 'kv-funnel');
  const funnelLab = svg.append('text').attr('class', 'chart-label').attr('text-anchor', 'middle').text('Encoder');
  const gZ = svg.append('g').attr('transform', `translate(${ZX},${ZY})`);
  const zLab = svg.append('text').attr('class', 'stage-text').attr('x', ZX - 12).attr('y', ZY + 17).attr('text-anchor', 'end');
  svg.append('text').attr('class', 'chart-label').attr('x', ZX + ZN * ZC / 2).attr('y', ZY + 42).attr('text-anchor', 'middle')
    .text('same size at every step (1,024 numbers; cells are schematic)');
  const link = svg.append('path').attr('class', 'kv-link').attr('fill', 'none').attr('marker-end', 'url(#kv-arrow)');

  // ④ the problem's real error field, zoomed to the excerpt's path
  const [xs0, xs1] = d3.extent(xy, p => p[0]), [ys0, ys1] = d3.extent(xy, p => p[1]);
  const span = Math.max(xs1 - xs0, ys1 - ys0) * 1.35, cx = (xs0 + xs1) / 2, cy = (ys0 + ys1) / 2;
  const px = d3.scaleLinear().domain([cx - span / 2, cx + span / 2]).range([0, PS]);
  const py = d3.scaleLinear().domain([cy - span / 2, cy + span / 2]).range([PS, 0]);
  const gP = svg.append('g').attr('transform', `translate(${PX},${PY + 10})`);
  gP.append('rect').attr('width', PS).attr('height', PS).attr('class', 'kv-plane-bg');
  gP.append('g').attr('clip-path', 'url(#kv-plane-clip)').append('image').attr('preserveAspectRatio', 'none')
    .attr('x', px(F.x[0])).attr('y', py(F.y[1])).attr('width', px(F.x[1]) - px(F.x[0])).attr('height', py(F.y[0]) - py(F.y[1]))
    .attr('href', fieldImage(F, 'E', errRamp(), { lo: 0, hi: 1 }).toDataURL());
  gP.append('rect').attr('width', PS).attr('height', PS).attr('fill', 'none').attr('class', 'kv-frame');
  const gPath = gP.append('g'), gProbe = gP.append('g');
  const head = gP.append('circle').attr('r', 6.5).attr('class', 'kv-head');
  const readout = gP.append('g').attr('transform', 'translate(10,10)');
  const roBg = readout.append('rect').attr('rx', 6).attr('width', 168).attr('height', 42).attr('class', 'kv-readout');
  const ro1 = readout.append('text').attr('class', 'chart-label').attr('x', 10).attr('y', 16);
  const ro2 = readout.append('text').attr('class', 'stage-text').attr('x', 10).attr('y', 34);

  // legend under the plane
  const ramp = errRamp(), lgX = PX, lgY = PY + PS + 30;
  const grad = defs.append('linearGradient').attr('id', 'kv-err-grad');
  d3.range(0, 1.01, 0.1).forEach(t => grad.append('stop').attr('offset', `${t * 100}%`).attr('stop-color', ramp(t)));
  svg.append('text').attr('class', 'chart-label').attr('x', lgX).attr('y', lgY + 9).text('error E = 0');
  svg.append('rect').attr('x', lgX + 68).attr('y', lgY).attr('width', 110).attr('height', 10).attr('rx', 3).attr('fill', 'url(#kv-err-grad)');
  svg.append('text').attr('class', 'chart-label').attr('x', lgX + 184).attr('y', lgY + 9).text('1');
  svg.append('circle').attr('cx', lgX + 5).attr('cy', lgY + 26).attr('r', 4.5).attr('class', 'kv-probe');
  svg.append('text').attr('class', 'chart-label').attr('x', lgX + 16).attr('y', lgY + 30).text('forced-answer probe: correct out of 16');

  let step = 0, timer = null, playing = !reducedMotion();

  function render(animate = true) {
    const dur = animate && !reducedMotion() ? 380 : 0;
    const nTok = step * STRIDE;
    const cw = nTok ? Math.min(MAX_CW, (CACHE_W - PROMPT_W) / nTok) : MAX_CW;
    const cellW = Math.max(1, cw - Math.min(2.5, cw * 0.15));
    const x0 = CX0 + PROMPT_W, cacheW = PROMPT_W + nTok * cw;
    const newest0 = nTok - STRIDE;

    // ① text so far; the newest chunk is a pill over its 4 columns (kept inside the cache width)
    const chunk = step ? (chunks[step - 1].trim() || '⏎') : '';
    const shown = chunk.length > 28 ? chunk.slice(0, 27) + '…' : chunk;
    const pillW = shown ? shown.length * 7.5 + 16 : 0;
    const colMid = x0 + (newest0 + STRIDE / 2) * cw;
    const pillX = Math.max(CX0, Math.min(colMid - pillW / 2, CX0 + CACHE_W - pillW));
    newG.attr('opacity', step ? 1 : 0);
    newRect.attr('x', pillX).attr('width', pillW);
    newTxt.attr('x', pillX + pillW / 2).text(shown);
    const before = chunks.slice(0, Math.max(0, step - 1)).join('').trim();
    const room = Math.max(0, Math.floor((pillX - CX0 - 10) / 7.6));
    said.text(!step ? 'the model has not written anything yet' : before.length > room ? '…' + before.slice(-(room - 1)) : before);
    tick.attr('opacity', step ? 1 : 0).attr('x1', colMid).attr('x2', colMid).attr('y1', 70).attr('y2', CY - 4);

    // ② one column per reasoning token
    const cells = d3.range(nTok).flatMap(c => d3.range(ROWS).map(r => ({ c, r, key: `${c}-${r}` })));
    gCache.selectAll('rect').data(cells, d => d.key).join(
      enter => enter.append('rect').attr('rx', 1.5).attr('height', CELL)
        .attr('y', d => CY + d.r * (CELL + CGAP) + (d.r >= 4 ? KV_SPLIT : 0))
        .attr('x', d => x0 + d.c * cw).attr('width', cellW).attr('opacity', 0),
    ).attr('class', d => d.c >= newest0 ? 'kv-cell new' : 'kv-cell')
      .attr('fill-opacity', d => d.c >= newest0 ? 1 : 0.35 + 0.5 * (((d.r * 7 + d.c * 13) % 10) / 10))
      .transition().duration(dur).attr('opacity', 1).attr('x', d => x0 + d.c * cw).attr('width', cellW);

    const by = CY + CACHE_H + 10;
    const shrinking = nTok * MAX_CW > CACHE_W - PROMPT_W;
    gBracket.selectAll('*').remove();
    gBracket.append('path').attr('class', 'kv-bracket').attr('fill', 'none')
      .attr('d', `M${CX0},${by - 5} V${by} H${CX0 + cacheW - 2} V${by - 5}`);
    gBracket.append('text').attr('class', 'stage-text').attr('x', CX0).attr('y', by + 18)
      .text(`length ${PROMPT_TOKENS} + ${nTok} = ${PROMPT_TOKENS + nTok} tokens`);
    gBracket.append('text').attr('class', 'chart-label').attr('x', CX0).attr('y', by + 35)
      .text(shrinking ? `still growing: columns shrink to fit; this trace ends at ${(PROMPT_TOKENS + tr.n_reason).toLocaleString()} tokens`
        : 'grows by one column per token');

    // ③ encoder: top edge spans the whole cache, bottom edge is fixed
    stage3.selectAll('*').remove();
    stage(stage3, 3, 'An encoder compresses the whole cache to a fixed-size vector zₜ', 24, by + 62);
    const fTop = by + 80, fBot = ZY - 10;
    funnel.transition().duration(dur).attr('d', `M${CX0},${fTop} L${CX0 + cacheW},${fTop} L${ZX + ZN * ZC},${fBot} L${ZX},${fBot} Z`);
    funnelLab.transition().duration(dur).attr('x', (ZX + ZN * ZC / 2 + (CX0 + cacheW / 2)) / 2).attr('y', (fTop + fBot) / 2 + 4);
    const rnd = d3.randomLcg(step * 9301 + 49297), zs = d3.range(ZN).map(() => rnd());
    gZ.selectAll('rect').data(zs).join('rect').attr('class', 'z-cell').attr('x', (_, i) => i * ZC).attr('width', ZC - 3)
      .attr('height', 24).attr('rx', 3).transition().duration(dur).attr('fill-opacity', v => 0.25 + 0.75 * v);
    zLab.text(`z at t = ${nTok}`);

    // ④ real path and the probes it has passed
    const pts = xy.slice(0, step + 1);
    gPath.selectAll('path').data([pts]).join('path').attr('class', 'kv-path').attr('fill', 'none')
      .attr('d', d3.line().x(p => px(p[0])).y(p => py(p[1])));
    const seen = probes.filter(p => p.d <= nTok);
    const at = p => xy[p.d / STRIDE];
    gProbe.selectAll('circle').data(seen, p => p.d).join('circle').attr('class', 'kv-probe').attr('r', 4.5)
      .attr('cx', p => px(at(p)[0])).attr('cy', p => py(at(p)[1]));
    // labels: place each above-right of its probe; if that collides with an earlier label, try below
    const placed = [];
    const lab = seen.map(p => {
      const x = px(at(p)[0]) + 7;
      let y = py(at(p)[1]) - 7;
      for (const dy of [0, 22, -16, 36]) {
        if (!placed.some(q => Math.abs(q.x - x) < 34 && Math.abs(q.y - (y + dy)) < 13)) { y += dy; break; }
      }
      placed.push({ x, y });
      return { p, x, y };
    });
    gProbe.selectAll('text').data(lab, l => l.p.d).join('text').attr('class', 'plane-ann')
      .attr('x', l => l.x).attr('y', l => l.y).text(l => `${l.p.k}/16`);
    const cur = pts.at(-1);
    head.transition().duration(dur).attr('cx', px(cur[0])).attr('cy', py(cur[1]));
    const lp = seen.at(-1);
    ro1.text(lp ? `forced to answer at t = ${lp.d}` : '');
    ro2.text(lp ? `${lp.k}/16 correct` : '');
    roBg.attr('opacity', lp ? 0.92 : 0);
    // z (right edge of the vector, mid-height) -> current point in the plane
    const zx = ZX + ZN * ZC + 4, zy = ZY + 12, tx = PX + px(cur[0]) - 11, ty = PY + 10 + py(cur[1]);
    // elbow: right along the bottom, up through the gap left of the plane, then into the point
    const ex = PX - 14, r = 10, up = ty < zy;
    link.raise().transition().duration(dur).attr('d',
      `M${zx},${zy} H${ex - r} Q${ex},${zy} ${ex},${zy + (up ? -r : r)} V${ty + (up ? r : -r)} Q${ex},${ty} ${ex + r},${ty} H${tx}`);

    document.getElementById('kv-step').textContent = step ? `step ${step} of ${N_STEPS} · ${nTok} reasoning tokens` : 'prompt only';
  }

  const btnPlay = document.getElementById('kv-play');
  const advance = () => { if (step < N_STEPS) { step++; render(); } else { step = 0; render(false); } };
  const schedule = () => {
    clearTimeout(timer);
    if (!playing) return;
    timer = setTimeout(() => { advance(); schedule(); }, step === N_STEPS ? 3500 : 800);
  };
  const setPlay = v => { playing = v; btnPlay.textContent = v ? 'Pause' : 'Play'; btnPlay.setAttribute('aria-pressed', String(v)); schedule(); };
  btnPlay.onclick = () => setPlay(!playing);
  document.getElementById('kv-stepbtn').onclick = () => { setPlay(false); if (step < N_STEPS) { step++; render(); } };
  document.getElementById('kv-restart').onclick = () => { step = 0; render(false); schedule(); };

  if (reducedMotion()) { step = N_STEPS; playing = false; }
  render(false);
  new IntersectionObserver(([e]) => { if (e.isIntersecting) setPlay(playing); else clearTimeout(timer); }, { threshold: 0.3 }).observe(host);
  setPlay(playing);
}
