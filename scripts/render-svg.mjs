// Converte SVG em PNG: node scripts/render-svg.mjs entrada.svg saida.png largura
import { Resvg } from '@resvg/resvg-js';
import { readFileSync, writeFileSync } from 'node:fs';
const [, , inp, out, w = '512'] = process.argv;
const png = new Resvg(readFileSync(inp), { fitTo: { mode: 'width', value: Number(w) }, font: { loadSystemFonts: true } }).render().asPng();
writeFileSync(out, png);
console.log('ok', out);
