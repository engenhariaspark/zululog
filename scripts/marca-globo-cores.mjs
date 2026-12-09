// Variações de cor do ícone Globo (Z sobre globo) + folha de comparação.
// node scripts/marca-globo-cores.mjs  → marca/propostas/globo-*.svg/png e globo-cores.png
import { writeFileSync, mkdirSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const OUT = 'marca/propostas';
mkdirSync(OUT, { recursive: true });
const zB = '160,156 352,156 352,204 222,308 352,308 352,356 160,356 160,308 290,204 160,204';

/** f0/f1 = fundo; a0/a1 = aro do globo; linhas = meridiano/equador; z = cor do Z; zc = contorno do Z */
export function globo({ f0, f1, a0, a1, linhas, z, zc }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="fundo" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${f0}"/><stop offset="1" stop-color="${f1}"/></linearGradient>
    <linearGradient id="aro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a0}"/><stop offset="1" stop-color="${a1}"/></linearGradient>
  </defs>
  <rect x="16" y="16" width="480" height="480" rx="112" fill="url(#fundo)"/>
  <g fill="none" stroke="${linhas}" stroke-width="12">
    <ellipse cx="256" cy="256" rx="88" ry="188"/>
    <line x1="68" y1="256" x2="444" y2="256"/>
  </g>
  <circle cx="256" cy="256" r="188" fill="none" stroke="url(#aro)" stroke-width="20"/>
  <polygon points="${zB}" fill="${z}" stroke="${zc}" stroke-width="28" stroke-linejoin="round" paint-order="stroke"/>
</svg>`;
}

export const CORES = {
  '1-ambar': { nome: '1 · Globo âmbar', f0: '#123063', f1: '#071226', a0: '#FDE047', a1: '#F97316', linhas: '#B4621E', z: '#FFFFFF', zc: '#0A1A33' },
  '2-claro': { nome: '2 · Fundo branco', f0: '#FFFFFF', f1: '#E6EEF8', a0: '#22D3EE', a1: '#2563EB', linhas: '#9DC3EE', z: '#0E2347', zc: '#FFFFFF' },
  '3-ciano': { nome: '3 · Fundo ciano', f0: '#22D3EE', f1: '#2563EB', a0: '#FFFFFF', a1: '#E0F2FE', linhas: '#A5E4F7', z: '#0E2347', zc: '#22B5E0' },
  '4-laranja': { nome: '4 · Fundo laranja', f0: '#FB923C', f1: '#EA580C', a0: '#FFFFFF', a1: '#FFEDD5', linhas: '#FDBA74', z: '#0E2347', zc: '#F47A2C' },
};

const png = (svg, w) => new Resvg(svg, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: true } }).render().asPng();
const emb = (svg, x, y, s, id) => {
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/id="(\w+)"/g, `id="$1${id}"`).replace(/url\(#(\w+)\)/g, `url(#$1${id})`);
  return `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 512 512">${inner}</svg>`;
};

if (import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const W = 1600, H = 900, cw = W / 4;
  let body = '', k = 0, i = 0;
  for (const [id, c] of Object.entries(CORES)) {
    const svg = globo(c);
    writeFileSync(`${OUT}/globo-${id}.svg`, svg);
    writeFileSync(`${OUT}/globo-${id}.png`, png(svg, 512));
    const x0 = i++ * cw;
    body += `<text x="${x0 + cw / 2}" y="70" text-anchor="middle" font-size="32" font-weight="600" fill="#E5EDF8">${c.nome}</text>`;
    body += emb(svg, x0 + (cw - 260) / 2, 100, 260, k++);
    for (const [y0] of [[430], [600]]) {
      let x = x0 + 40;
      for (const s of [64, 32, 24, 16]) { body += emb(svg, x, y0 + (64 - s), s, k++); x += s + 28; }
    }
  }
  const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Segoe UI, Arial, sans-serif">
  <rect width="${W}" height="540" fill="#0B1424"/><rect y="540" width="${W}" height="${H - 540}" fill="#F1F3F6"/>
  <text x="40" y="410" font-size="20" fill="#7D8FAB">64 · 32 · 24 · 16 px — barra de tarefas escura</text>
  <text x="40" y="580" font-size="20" fill="#6B7280">fundo claro</text>
  ${body}
  <text x="40" y="860" font-size="22" fill="#374151">ZuluLog — cores do ícone Globo (09/12/2026)</text>
</svg>`;
  writeFileSync(`${OUT}/globo-cores.png`, png(sheet, W));
  console.log('ok');
}
