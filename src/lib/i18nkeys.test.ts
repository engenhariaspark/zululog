/** Todo texto em português da tela tem tradução em inglês e espanhol (texto igual nos dois também fica no arquivo). */
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import { LEVEL_LABEL } from './clusteralert';
import { CW_MACROS } from './cwmacro';
import { kpLabel, weatherText } from './propagation';
import { eqslWarningPt } from './qsl';
import { FIELD_LABEL } from './qsodiff';
import { REF_SOURCES } from './reflists';
import { PROP_MODES } from './sat';

const files = import.meta.glob<string>(['../**/*.svelte', '../**/*.ts', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true });

/** Textos escritos dentro de t(…), inclusive em "cond ? 'a' : 'b'". */
function keysOf(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/(?<![\w.$])t\(/g)) {
    const from = m.index + 2;
    let depth = 0;
    for (let i = from; i < s.length; i++) {
      const c = s[i];
      if (c === "'" || c === '"' || c === '`') {
        const cmp = /(===|!==|==|\[)$/.test(s.slice(from, i).trimEnd());
        let v = '';
        for (i++; s[i] !== c; i++) v += s[i] === '\\' ? (s[++i] === 'n' ? '\n' : s[i]) : s[i];
        if (!cmp) out.push(v);
      } else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) {
        if (!depth--) break;
      } else if (c === ',' && !depth) break;
    }
  }
  return out;
}

const LABELS = [
  ...Object.values(LEVEL_LABEL),
  ...Object.values(FIELD_LABEL),
  ...CW_MACROS.map(([, d]) => d),
  ...PROP_MODES.map(([v, l]) => (v ? l : '')),
  ...Object.values(REF_SOURCES).map((r) => r.unit),
  ...[0, 3.5, 4.5, 6].map(kpLabel),
  ...[0, 1, 3, 45, 51, 61, 71, 80, 85, 95].map(weatherText),
  ...['QSO Date/Time in Future', 'Bad QSO Date', 'Bad QSO Time', 'Bad Callsign', 'Bad Sat_Mode', 'Bad Band/Freq'].map((text) => eqslWarningPt({ text, dup: false })),
  'Fonia', 'Digital',
  // nomes de fábrica (factoryName)
  'Troca', 'Meu', 'Dele', 'Indicativo', 'País novo', 'Banda ou modo novo', 'Indicativos vigiados', 'Principal',
  'Cartão recebido em {0} QSOs', 'Cartão enviado em {0} QSOs', 'Cartão pedido em {0} QSOs', 'Situação do cartão limpa em {0} QSOs',
].filter(Boolean);

describe('traduções', () => {
  const keys = [...new Set([...Object.values(files).flatMap(keysOf), ...LABELS])];
  it.each([['en', en], ['es', es]])('%s não tem texto faltando', (_l, d) => {
    expect(keys.length).toBeGreaterThan(1500);
    expect(keys.filter((k) => !(k in d))).toEqual([]);
  });
  it('inglês e espanhol têm as mesmas chaves', () => {
    expect(Object.keys(en).filter((k) => !(k in es))).toEqual([]);
    expect(Object.keys(es).filter((k) => !(k in en))).toEqual([]);
  });
  it.each([['en', en], ['es', es]])('%s usa os mesmos {0}, {1}…', (_l, d) => {
    // o {1} de "confirmado{1}" é o plural, que o inglês não usa
    const vars = (s: string) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
    expect(Object.entries(d).filter(([k, v]) => !k.startsWith(', {0} confirm') && vars(k) !== vars(v)).map(([k]) => k)).toEqual([]);
  });
});
