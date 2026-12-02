import katex from 'katex';
import renderMathInElement from 'katex/contrib/auto-render';

/** render every [data-tex] element under root */
export function renderTex(root = document) {
  root.querySelectorAll('[data-tex]').forEach(el => {
    katex.render(el.dataset.tex, el, { displayMode: el.dataset.display === '1', throwOnError: false });
  });
}

/** render $...$ / $$...$$ inside free text (problem statements) */
export function renderMath(el) {
  renderMathInElement(el, {
    delimiters: [
      { left: '$$', right: '$$', display: false },
      { left: '$', right: '$', display: false },
      { left: '\\(', right: '\\)', display: false },
    ],
    throwOnError: false,
  });
}
