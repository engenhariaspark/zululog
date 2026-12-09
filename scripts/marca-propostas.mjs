// Propostas de ícone novo do ZuluLog (A dipolo, B globo, C faísca) + folha de comparação.
// node scripts/marca-propostas.mjs  → marca/propostas/
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const OUT = 'marca/propostas';
mkdirSync(OUT, { recursive: true });

const fundo = `<linearGradient id="fundo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#123063"/><stop offset="1" stop-color="#071226"/></linearGradient>`;
const tile = `<rect x="16" y="16" width="480" height="480" rx="112" fill="url(#fundo)"/>`;
const Z = (pts) => pts.map((p) => p.join(',')).join(' ');

// A — Z dipolo: Z branco grosso, o canto de cima irradia
const zA = Z([[112,152],[352,152],[352,208],[190,344],[352,344],[352,400],[112,400],[112,344],[274,208],[112,208]]);
const A = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>${fundo}
    <linearGradient id="sinal" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#3B82F6"/></linearGradient>
  </defs>
  ${tile}
  <polygon points="${zA}" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="12" stroke-linejoin="round"/>
  <g fill="none" stroke="url(#sinal)" stroke-width="26" stroke-linecap="round">
    <path d="${arc(352, 152, 62, -78, 8)}"/>
    <path d="${arc(352, 152, 108, -78, 8)}"/>
  </g>
  <circle cx="352" cy="152" r="22" fill="#22D3EE"/>
</svg>`;

// B — Z sobre o globo (Zulu = UTC = mundo)
const zB = Z([[160,156],[352,156],[352,204],[222,308],[352,308],[352,356],[160,356],[160,308],[290,204],[160,204]]);
const B = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>${fundo}
    <linearGradient id="aro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#3B82F6"/></linearGradient>
  </defs>
  ${tile}
  <g fill="none" stroke="#2C5A9A" stroke-width="12">
    <ellipse cx="256" cy="256" rx="88" ry="188"/>
    <line x1="68" y1="256" x2="444" y2="256"/>
  </g>
  <circle cx="256" cy="256" r="188" fill="none" stroke="url(#aro)" stroke-width="20"/>
  <polygon points="${zB}" fill="#FFFFFF" stroke="#0A1A33" stroke-width="28" stroke-linejoin="round" paint-order="stroke"/>
</svg>`;

// C — Z faísca (raio de sinal), âmbar sobre azul
const zC = Z([[128,120],[384,120],[384,176],[296,246],[356,246],[248,336],[384,336],[384,392],[128,392],[128,336],[216,266],[156,266],[264,176],[128,176]]);
const C = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>${fundo}
    <linearGradient id="raio" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FDE047"/><stop offset="1" stop-color="#F97316"/></linearGradient>
  </defs>
  ${tile}
  <polygon points="${zC}" fill="url(#raio)" stroke="url(#raio)" stroke-width="10" stroke-linejoin="round"/>
</svg>`;

function arc(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)].map((v) => v.toFixed(1));
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`;
}

const png = (svg, w) => new Resvg(svg, { fitTo: { mode: 'width', value: w }, font: { loadSystemFonts: true } }).render().asPng();
const props = { 'A-dipolo': A, 'B-globo': B, 'C-faisca': C };
for (const [n, s] of Object.entries(props)) {
  writeFileSync(`${OUT}/${n}.svg`, s);
  writeFileSync(`${OUT}/${n}.png`, png(s, 512));
}

// folha: atual + 3 propostas, grande e pequenos em fundo escuro e claro
const atual = readFileSync('marca/zululog-icone.svg', 'utf8');
const cols = [['Atual', atual], ['A · Dipolo', A], ['B · Globo', B], ['C · Faísca', C]];
const W = 1600, H = 900, cw = W / 4;
const emb = (svg, x, y, s, id) => {
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/id="(\w+)"/g, `id="$1${id}"`).replace(/url\(#(\w+)\)/g, `url(#$1${id})`);
  return `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 512 512">${inner}</svg>`;
};
let body = '', k = 0;
cols.forEach(([nome, svg], i) => {
  const x0 = i * cw;
  body += `<text x="${x0 + cw / 2}" y="70" text-anchor="middle" font-size="34" font-weight="600" fill="#E5EDF8">${nome}</text>`;
  body += emb(svg, x0 + (cw - 260) / 2, 100, 260, k++);
  const sizes = [64, 32, 24, 16];
  let x = x0 + 40;
  for (const s of sizes) { body += emb(svg, x, 430 + (64 - s), s, k++); x += s + 28; }
  x = x0 + 40;
  for (const s of sizes) { body += emb(svg, x, 600 + (64 - s), s, k++); x += s + 28; }
});
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Segoe UI, Arial, sans-serif">
  <rect width="${W}" height="540" fill="#0B1424"/>
  <rect y="540" width="${W}" height="${H - 540}" fill="#F1F3F6"/>
  <text x="40" y="410" font-size="20" fill="#7D8FAB">64 · 32 · 24 · 16 px — barra de tarefas escura</text>
  <text x="40" y="580" font-size="20" fill="#6B7280">fundo claro (área de trabalho / explorador)</text>
  ${body}
  <text x="40" y="860" font-size="22" fill="#374151">ZuluLog — propostas de ícone (09/12/2026)</text>
</svg>`;
writeFileSync(`${OUT}/comparacao.svg`, sheet);
writeFileSync(`${OUT}/comparacao.png`, png(sheet, W));
console.log('ok');
