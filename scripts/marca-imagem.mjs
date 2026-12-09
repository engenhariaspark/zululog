// Gera a imagem de marca do ZuluLog (1920x1080 e 1200x630) a partir do ícone e da torre.
// node scripts/marca-imagem.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const inner = (f) => readFileSync(f, 'utf8').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const icone = inner('marca/zululog-icone.svg');
const torre = inner('marca/torre.svg').replace(/<!--[\s\S]*?-->/g, '');

// grade do globo (meridianos e paralelos de uma esfera vista de frente)
function globo(cx, cy, r) {
  let s = `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
  for (let i = 1; i < 6; i++) {
    const rx = r * Math.cos((i * Math.PI) / 12);
    s += `<ellipse cx="${cx}" cy="${cy}" rx="${rx.toFixed(1)}" ry="${r}"/>`;
  }
  s += `<line x1="${cx}" y1="${cy - r}" x2="${cx}" y2="${cy + r}"/>`;
  for (let i = -5; i <= 5; i++) {
    const y = cy + r * Math.sin((i * Math.PI) / 12);
    const w = r * Math.cos((i * Math.PI) / 12);
    s += `<line x1="${(cx - w).toFixed(1)}" y1="${y.toFixed(1)}" x2="${(cx + w).toFixed(1)}" y2="${y.toFixed(1)}"/>`;
  }
  return s;
}

function imagem(W, H) {
  const k = H / 1080; // escala geral
  const ic = 420 * k;
  const icX = W * 0.07, icY = (H - ic) / 2 - 40 * k;
  const tx = icX + ic + 70 * k;
  const gR = H * 0.62, gX = W - gR * 0.55, gY = H * 0.52;
  const font = 'Segoe UI, Inter, Arial, sans-serif';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <defs>
    <radialGradient id="ceu" cx="0.78" cy="0.35" r="0.9">
      <stop offset="0" stop-color="#14305C"/>
      <stop offset="0.55" stop-color="#0A1A33"/>
      <stop offset="1" stop-color="#050D1C"/>
    </radialGradient>
    <linearGradient id="sub" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#FDE047"/>
      <stop offset="1" stop-color="#FB923C"/>
    </linearGradient>
    <linearGradient id="faixa" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#22D3EE"/>
      <stop offset="1" stop-color="#3B82F6"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#ceu)"/>
  <!-- globo com grade (propagação) -->
  <g fill="none" stroke="#22D3EE" stroke-width="${(1.4 * k).toFixed(2)}" opacity="0.13">${globo(gX, gY, gR)}</g>
  <!-- arcos de propagação -->
  <g fill="none" stroke="#22D3EE" stroke-linecap="round" opacity="0.22" stroke-width="${3 * k}">
    <path d="M ${W * 0.52} ${H * 0.92} Q ${W * 0.70} ${H * 0.18} ${W * 0.92} ${H * 0.62}"/>
    <path d="M ${W * 0.56} ${H * 0.95} Q ${W * 0.78} ${H * 0.30} ${W * 1.02} ${H * 0.50}" stroke-dasharray="${6 * k} ${10 * k}"/>
  </g>
  <!-- torre com antenas -->
  <g transform="translate(${W - 720 * k} ${H - 1000 * k * 0.95}) scale(${0.95 * k})" opacity="0.28" fill="none" stroke="#7dd3fc" stroke-linecap="round" stroke-linejoin="round">${torre}</g>
  <!-- ícone -->
  <g transform="translate(${icX} ${icY}) scale(${ic / 512})">${icone}</g>
  <!-- nome -->
  <text x="${tx}" y="${icY + 250 * k}" font-family="${font}" font-size="${200 * k}" font-weight="700" fill="#FFFFFF" letter-spacing="${-5 * k}">Zulu<tspan fill="#22D3EE">Log</tspan></text>
  <text x="${tx + 8 * k}" y="${icY + 350 * k}" font-family="${font}" font-size="${64 * k}" font-weight="700" fill="url(#sub)" letter-spacing="${9 * k}">HAM RADIO LOGGER</text>
  <rect x="${tx + 8 * k}" y="${icY + 392 * k}" width="${150 * k}" height="${7 * k}" rx="${3.5 * k}" fill="url(#faixa)"/>
  <!-- linha de benefícios -->
  <text x="${icX}" y="${H - 150 * k}" font-family="${font}" font-size="${40 * k}" fill="#9FB3D1" letter-spacing="${1 * k}">Grátis  ·  Código aberto (GPL)  ·  CAT  ·  FT8  ·  LoTW  ·  QRZ  ·  DX Cluster</text>
  <text x="${icX}" y="${H - 90 * k}" font-family="${font}" font-size="${32 * k}" fill="#6F86A8" letter-spacing="${1 * k}">by Edimilson Pereira de Lucena <tspan fill="#22D3EE" font-weight="700">PR8EP</tspan></text>
</svg>`;
}

for (const [W, H, nome] of [[1920, 1080, 'zululog-marca'], [1200, 630, 'zululog-marca-social']]) {
  const svg = imagem(W, H);
  writeFileSync(`marca/${nome}.svg`, svg);
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: W }, font: { loadSystemFonts: true } }).render().asPng();
  writeFileSync(`marca/${nome}.png`, png);
  console.log('ok', nome);
}
