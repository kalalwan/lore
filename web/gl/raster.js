// Machines and mechanism figures are designed as vector drawings (web/machine, web/figures.js). The
// stage draws them as textures: each frame's SVG is rasterised with its stylesheet and fonts inlined,
// then uploaded. Live playback keeps the newest finished frame; video export waits for every one.
import { STAGE_DEFS } from '../scenes.js';

let styleText = null;
async function styles(base) {
  if (styleText) return styleText;
  const css = await (await fetch(base + 'player.css')).text();
  const b64 = async (f) => {
    const buf = new Uint8Array(await (await fetch(base + 'fonts/' + f)).arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const faces = [['LoreGeist', 'geist-sans-latin-400-normal.woff2', '400'], ['LoreGeist', 'geist-sans-latin-600-normal.woff2', '500 600'], ['LoreGeist', 'geist-sans-latin-700-normal.woff2', '700 900'], ['LoreGeistMono', 'geist-mono-latin-400-normal.woff2', '400'], ['LoreGeistMono', 'geist-mono-latin-500-normal.woff2', '500 900']];
  const ff = (await Promise.all(faces.map(async ([fam, f, w]) => `@font-face{font-family:"${fam}";src:url(data:font/woff2;base64,${await b64(f)}) format("woff2");font-weight:${w};}`))).join('');
  // the theater look's ink, and the dark paper for machines
  const vars = `svg{--ui:"LoreGeist";--mono:"LoreGeistMono";--ink:#EAF0FA;--ink-2:#A3B1CC;--ink-3:#7F8DAA;--hl:#F7C04A;--signal:#5CE1E6;--ok:#5BE49B;--bad:#FF6B9A;
    --fig-metal:#2A3B62;--fig-metal-dark:#18233F;--fig-floor:#0E1730;--fig-slot:#1C2947;--fig-item:#4A6AB3;--fig-req:#5CE1E6;--fig-line:rgba(150,185,245,.38);}`;
  styleText = ff + vars + css;
  return styleText;
}

export class Raster {
  constructor({ base = '', width = 1920, height = 1080 } = {}) {
    this.base = base;
    this.w = width; this.h = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width; this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.busy = false;
    this.key = null;
    this.ready = false;
  }

  /** Rasterise one SVG frame (inner markup in 1280×720 units). Resolves when the texture holds it. */
  async draw(inner, { paper = false, key = inner } = {}) {
    if (key === this.key) return this.tex;
    const css = await styles(this.base);
    // the figures are written as HTML-flavoured SVG; an image must be strict XML (no bare attributes)
    inner = inner.replace(/(<[^>]*?\s)(data-[\w-]+)(?=[\s/>])(?!=)/g, '$1$2=""').replace(/(<[^>]*?\s)(data-[\w-]+)(?=[\s/>])(?!=)/g, '$1$2=""');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 1280 720" class="still${paper ? ' paper' : ''}" data-paper="dark"><style><![CDATA[${css}]]></style><defs>${STAGE_DEFS}</defs>${inner}</svg>`;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      this.ctx.clearRect(0, 0, this.w, this.h);
      this.ctx.drawImage(img, 0, 0, this.w, this.h);
      if (this.tex) this.tex.needsUpdate = true;
      this.key = key;
      this.ready = true;
    } finally { URL.revokeObjectURL(url); }
    return this.tex;
  }

  /** Live playback: start drawing the newest frame unless one is already on its way. */
  request(inner, o = {}) {
    const key = o.key ?? inner;
    if (this.busy || key === this.key) return;
    this.busy = true;
    this.draw(inner, o).catch((e) => console.warn('lore: figure frame failed', e)).finally(() => { this.busy = false; });
  }
}
