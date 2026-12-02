import { renderTex } from './math.js';
import { whenVisible } from './util.js';
import { initHero } from './hero.js';
import { initKV } from './kv.js';
import { initField } from './field.js';
import { initPhrases } from './phrases.js';
import { initPerturb } from './perturb.js';
import { initSpeed } from './speed.js';
import { initSeeds } from './seeds.js';

renderTex();

document.getElementById('copy-bib').addEventListener('click', async e => {
  try { await navigator.clipboard.writeText(document.getElementById('bibtex').textContent); e.target.textContent = 'Copied'; }
  catch { e.target.textContent = 'Select & copy'; }
  setTimeout(() => { e.target.textContent = 'Copy'; }, 1600);
});

const guard = (name, fn) => () => fn().catch?.(err => console.error(`[${name}]`, err));
initHero().catch(err => console.error('[hero]', err));
whenVisible(document.getElementById('method'), guard('kv', initKV));
whenVisible(document.getElementById('field'), guard('field', initField));
whenVisible(document.getElementById('phrases'), guard('phrases', initPhrases));
whenVisible(document.getElementById('perturb'), guard('perturb', initPerturb));
whenVisible(document.getElementById('speed'), guard('speed', initSpeed));
whenVisible(document.getElementById('seeds'), guard('seeds', initSeeds));
