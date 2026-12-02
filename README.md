# Characterizing Latent Reasoning Dynamics in LLMs

Project page for the paper [*Characterizing Latent Reasoning Dynamics in LLMs*](https://arxiv.org/abs/2612.02425)
(Humane, Chakraborty, Naphade, Sahu, Rish).

The page is a static site (Vite, D3, Three.js, KaTeX). The data it shows in `public/data/` was exported
from the paper's analysis runs on DeepSeek-R1-Distill-Qwen-1.5B.

```bash
npm install
npm run dev      # local preview at http://localhost:5173
npm run build    # static build in dist/
```

Pushing to `main` builds and deploys the site to GitHub Pages (`.github/workflows/deploy.yml`).

## Citation

```bibtex
@misc{humane2026characterizinglatentreasoningdynamics,
      title={Characterizing Latent Reasoning Dynamics in LLMs},
      author={Prateek Humane and Supriyo Chakraborty and Atharv Naphade and Sabmit Sahu and Irina Rish},
      year={2026},
      eprint={2612.02425},
      archivePrefix={arXiv},
      primaryClass={cs.LG},
      url={https://arxiv.org/abs/2612.02425},
}
```
