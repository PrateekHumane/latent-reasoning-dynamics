import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { loadField, loadTraces, sampleField, errRamp, fieldImage, fitCanvas, css, onTheme, phraseMatcher, highlight, reducedMotion } from './util.js';

const PROBLEM = 4;
const H = 0.55;            // vertical exaggeration of E
const STEPS_PER_SEC = 22;  // stride-4 latent steps per second (~90 tokens/s)

/* ── 3D view (WebGL) ─────────────────────────────────────── */
function makeView3D(host, F, T) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); // throws without WebGL
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.appendChild(renderer.domElement);

  const sx = F.x[1] - F.x[0], sy = F.y[1] - F.y[0], S = 2 / Math.max(sx, sy);
  const cx = (F.x[0] + F.x[1]) / 2, cy = (F.y[0] + F.y[1]) / 2;
  const toW = (x, y, e) => new THREE.Vector3((x - cx) * S, e * H, -(y - cy) * S);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 50);
  camera.position.set(1.7, 2.1, 2.6);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.15, 0);
  controls.enableDamping = true; controls.enableZoom = false;
  controls.minPolarAngle = 0.25; controls.maxPolarAngle = 1.35; controls.autoRotateSpeed = 0.35;
  scene.add(new THREE.AmbientLight(0xffffff, 0.85));
  const dl = new THREE.DirectionalLight(0xffffff, 1.1); dl.position.set(2, 4, 3); scene.add(dl);

  // surface: only triangles whose three corners have data
  const g = F.grid, Ev = F.fields.E.values;
  const pos = new Float32Array(g * g * 3), col = new Float32Array(g * g * 3);
  for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
    const k = j * g + i, e = Number.isFinite(Ev[k]) ? Ev[k] : 0;
    const v = toW(F.x[0] + (i / (g - 1)) * sx, F.y[0] + (j / (g - 1)) * sy, e);
    pos.set([v.x, v.y, v.z], k * 3);
  }
  const idx = [], ok = k => Number.isFinite(Ev[k]);
  for (let j = 0; j < g - 1; j++) for (let i = 0; i < g - 1; i++) {
    const a = j * g + i, b = a + 1, c = a + g, d = c + 1;
    if (ok(a) && ok(b) && ok(c)) idx.push(a, c, b);
    if (ok(b) && ok(c) && ok(d)) idx.push(b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ transparent: true, opacity: 0.05 }));
  scene.add(wire);

  // points over masked cells keep the last valid height instead of dropping to the floor
  const lift = 0.012 / H;
  const surfPts = xy => { let last = 0.5; return xy.map(([x, y]) => { const e = sampleField(F, 'E', x, y); if (Number.isFinite(e)) last = e; return toW(x, y, last + lift); }); };

  const ctxMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.35 });
  T.traces.filter(t => !t.featured).slice(0, 36).forEach(t =>
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(surfPts(t.xy)), ctxMat)));
  const trailMat = new THREE.LineBasicMaterial();
  const trail = new THREE.Line(new THREE.BufferGeometry(), trailMat); scene.add(trail);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.03, 24, 16), new THREE.MeshBasicMaterial()); scene.add(ball);
  const marks = new THREE.Group(); scene.add(marks);
  const markGeo = new THREE.SphereGeometry(0.014, 12, 8);
  const mats = { climb: new THREE.MeshBasicMaterial(), descend: new THREE.MeshBasicMaterial() };
  let pts = [];

  return {
    theme() {
      const ramp = errRamp();
      for (let k = 0; k < g * g; k++) { const c = new THREE.Color(ok(k) ? ramp(Ev[k]) : '#000'); col.set([c.r, c.g, c.b], k * 3); }
      geo.attributes.color.needsUpdate = true;
      wire.material.color.set(css('--ink')); ctxMat.color.set(css('--ink-3'));
      trailMat.color.set(css('--accent')); ball.material.color.set(css('--accent'));
      mats.climb.color.set(css('--climb')); mats.descend.color.set(css('--descend'));
    },
    setTrace(xy) { pts = surfPts(xy); marks.clear(); },
    setStep(i) {
      trail.geometry.dispose();
      trail.geometry = new THREE.BufferGeometry().setFromPoints(pts.slice(0, i + 1));
      ball.position.copy(pts[i]);
    },
    mark(i, kind) { const m = new THREE.Mesh(markGeo, mats[kind]); m.position.copy(pts[i]); marks.add(m); },
    spin(on) { controls.autoRotate = on; },
    frame() { controls.update(); renderer.render(scene, camera); },
    resize(w, h) {
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
      camera.aspect = w / h; camera.updateProjectionMatrix();
    },
  };
}

/* ── 2D fallback (no WebGL) ──────────────────────────────── */
function makeView2D(host, F, T) {
  const canvas = document.createElement('canvas'); canvas.style.width = '100%'; canvas.style.height = '100%';
  host.appendChild(canvas); host.style.cursor = 'default';
  let img, xy = [], step = 0, marks = [];
  const ctxTraces = T.traces.filter(t => !t.featured).slice(0, 36);
  return {
    theme() { img = fieldImage(F, 'E', errRamp(), { lo: 0, hi: 1 }); },
    setTrace(p) { xy = p; marks = []; },
    setStep(i) { step = i; },
    mark(i, kind) { marks.push([i, kind]); },
    spin() {},
    resize() {},
    frame() {
      const { ctx, w, h } = fitCanvas(canvas);
      const sx = F.x[1] - F.x[0], sy = F.y[1] - F.y[0], k = Math.min((w - 40) / sx, (h - 40) / sy);
      const ox = (w - sx * k) / 2, oy = (h - sy * k) / 2, X = x => ox + (x - F.x[0]) * k, Y = y => oy + (F.y[1] - y) * k;
      ctx.clearRect(0, 0, w, h); ctx.drawImage(img, ox, oy, sx * k, sy * k);
      const line = (p, n = p.length) => { ctx.beginPath(); for (let i = 0; i < n; i++) i ? ctx.lineTo(X(p[i][0]), Y(p[i][1])) : ctx.moveTo(X(p[i][0]), Y(p[i][1])); ctx.stroke(); };
      ctx.globalAlpha = 0.3; ctx.lineWidth = 0.7; ctx.strokeStyle = css('--ink-3'); ctxTraces.forEach(t => line(t.xy));
      ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = css('--accent'); if (xy.length) line(xy, step + 1);
      for (const [i, kind] of marks) { ctx.beginPath(); ctx.arc(X(xy[i][0]), Y(xy[i][1]), 3.5, 0, 7); ctx.fillStyle = css(`--${kind}`); ctx.fill(); }
      if (xy.length) { ctx.beginPath(); ctx.arc(X(xy[step][0]), Y(xy[step][1]), 6, 0, 7); ctx.fillStyle = css('--accent'); ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = css('--surface'); ctx.stroke(); }
    },
  };
}

export async function initHero() {
  const host = document.getElementById('hero-canvas');
  const [F, T, M] = await Promise.all([loadField(PROBLEM), loadTraces(PROBLEM), phraseMatcher()]);
  let view;
  try { view = makeView3D(host, F, T); }
  catch (err) {
    console.warn('[hero] WebGL unavailable, using 2D view', err);
    host.innerHTML = ''; view = makeView2D(host, F, T);
  }
  view.theme(); onTheme(() => view.theme());

  const featured = T.traces.filter(t => t.featured && t.correct).sort((a, b) => (b.temp === 0) - (a.temp === 0));
  const textEl = document.getElementById('hero-text');
  const depthEl = document.getElementById('hero-depth'), errEl = document.getElementById('hero-err');
  let ti = 0, tr, step, text, scanned, markedTo, acc = 0, endWait = 0, playing = !reducedMotion(), raf = 0;

  function start(k) {
    tr = featured[k % featured.length];
    view.setTrace(tr.xy);
    step = 0; text = ''; scanned = 0; markedTo = 0; acc = 0; endWait = 0;
    if (reducedMotion()) { step = tr.xy.length - 1; text = tr.chunks.join(''); }
    scanMarks(); render();
  }
  // drop a marker on the trail where a steering phrase ends (search only new text, with a small overlap)
  function scanMarks() {
    const re = new RegExp(M.re.source, 'gi'); re.lastIndex = scanned;
    let m;
    while ((m = re.exec(text))) {
      const end = m.index + m[0].length;
      let cum = 0, ci = 0;
      while (ci < tr.chunks.length - 1 && cum + tr.chunks[ci].length < end) cum += tr.chunks[ci++].length;
      if (end > markedTo) { view.mark(Math.min(ci, step), m[1] ? 'climb' : 'descend'); markedTo = end; }
    }
    scanned = Math.max(scanned, text.length - 24);
  }
  function render() {
    view.setStep(step);
    const t = step * 4;
    depthEl.textContent = `t = ${t} tokens`;
    const ds = Object.keys(tr.probes).map(Number).filter(d => d <= t);
    if (ds.length) { const d = Math.max(...ds); errEl.textContent = `forced answer: ${Math.round(tr.probes[d][0] * 16)}/16 correct`; }
    else errEl.textContent = 'forced answer: –';
    textEl.innerHTML = highlight(text.slice(-6000), M);
    textEl.scrollTop = textEl.scrollHeight;
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing && tr) {
      acc += dt * STEPS_PER_SEC;
      let moved = false;
      while (acc >= 1 && step < tr.xy.length - 1) { step++; text += tr.chunks[step] || ''; acc -= 1; moved = true; }
      if (moved) { scanMarks(); render(); }
      if (step >= tr.xy.length - 1 && (endWait += dt) > 4) start(++ti);
    }
    view.frame();
    raf = requestAnimationFrame(frame);
  }
  const resize = () => { const r = host.getBoundingClientRect(); view.resize(r.width, r.height); };
  new ResizeObserver(resize).observe(host); resize();
  new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf); raf = 0;
    if (e.isIntersecting) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }).observe(host);

  const playBtn = document.getElementById('hero-play');
  const setPlay = v => {
    playing = v; playBtn.textContent = v ? 'Pause' : 'Play'; playBtn.setAttribute('aria-pressed', String(v));
    view.spin(v && !reducedMotion());
  };
  playBtn.onclick = () => setPlay(!playing);
  document.getElementById('hero-next').onclick = () => start(++ti);
  setPlay(playing);
  start(0);
}
