import { describe, expect, it } from 'vitest';
import cty from '../data/cty.csv?raw';
import { recordToQso } from './adif';
import { CtyDb } from './dxcc';
import { parseCsv } from './importers';
import { byCountry } from './logstats';
import { entryExtra, mhzText, typedMhz } from './qsoentry';
import type { Qso, Station } from './types';
import { buildWebPage, webOptions } from './webpage';

const db = CtyDb.parse(cty);
const Q = (x: Partial<Qso>): Qso => ({ call: 'K1ABC', start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });

describe('KG4', () => {
  it('só com duas letras é Guantánamo', () => {
    for (const c of ['KG4AA', 'KG4XX/P', 'W1AW/KG4']) expect([c, db.lookup(c)?.dxcc]).toEqual([c, 105]);
    for (const c of ['KG4A', 'KG4ABC', 'KG4QQQ', 'KG4ABC/P', 'KG4ABC/QRP', 'KG4ABC/6', 'KG6AA/4']) expect([c, db.lookup(c)?.dxcc]).toEqual([c, 291]);
    expect(db.lookup('KG4QQQ')?.cqz).toBe(5);
    expect(db.lookup('KH6/KG4ABC')?.dxcc).toBe(110);
  });
});

describe('frequência de micro-ondas', () => {
  it('com a banda de 3 cm escolhida, 10136 é MHz; sem ela, kHz', () => {
    expect([typedMhz('10136.27', '3cm'), typedMhz('10136.27'), typedMhz('10136', '20m'), typedMhz('14074', '20m')]).toEqual([10136.27, 10.13627, 10.136, 14.074]);
    // Editar QSO: salvar sem mexer não muda a frequência
    expect([mhzText('10136.27', '3cm'), mhzText('10136', '30m')]).toEqual(['10136.27', '10.136']);
    expect(entryExtra('', '10136', '3cm')).toEqual({ FREQ_RX: '10136', BAND_RX: '3cm' });
  });
  it('CSV: a coluna da banda decide, em qualquer ordem', () => {
    const q = parseCsv('call;date;time;freq;band;mode\nPY2AA;2026-12-10;1200;10136.27;3cm;CW\nPY2AA;2026-12-10;1201;10136;30m;CW\nPY2AA;2026-12-10;1202;10136;;CW').records.map((r) => recordToQso(r)!);
    expect(q.map((x) => [x.band, x.freq])).toEqual([['3cm', 10136.27], ['30m', 10.136], ['30m', 10.136]]);
  });
});

describe('página web', () => {
  const st = { call: 'PR8EP', name: '', qth: '', grid: '' } as Station;
  const log = Array.from({ length: 1234 }, (_, i) => Q({ call: 'PY2AA', band: i ? '20m' : '<img src=x onerror=alert(1)>' }));
  it('números no formato da língua', () => {
    const [pt, en] = (['pt', 'en'] as const).map((l) => buildWebPage(log, st, webOptions(null, l)));
    expect([pt.includes('<b>1.234</b>'), en.includes('<b>1,234</b>'), en.includes('1.234')]).toEqual([true, true, false]);
    expect([pt.includes('>1.233<'), en.includes('>1,233<')]).toEqual([true, true]);
  });
  it('código escondido na banda não roda na busca', () => {
    const js = /<script>([\s\S]*?)<\/script>/.exec(buildWebPage(log, st, webOptions(null, 'pt')))![1];
    const el: Record<string, { value: string; innerHTML: string; addEventListener: (e: string, f: () => void) => void }> = {};
    let run = () => {};
    for (const id of ['q', 'r']) el[id] = { value: '', innerHTML: '', addEventListener: (_e, f) => (run = f) };
    new Function('document', js)({ getElementById: (id: string) => el[id] });
    el.q.value = 'py2aa';
    run();
    expect([el.r.innerHTML.includes('<img'), el.r.innerHTML.includes('&#60;img'), el.r.innerHTML.includes('<b>1.234</b>')]).toEqual([false, true, true]);
  });
});

it('gráfico: o mesmo país com nomes diferentes é uma barra só', () => {
  const l = [Q({ country: 'Brazil', dxcc: 108 }), Q({ country: 'BRAZIL', dxcc: 108 }), Q({ country: 'Brazil' }), Q({ country: 'brazil' }), Q({ country: 'Japan', dxcc: 339 }), Q({ dxcc: 6 }), Q({})];
  expect(byCountry(l, 9, 'Outros').map((b) => [b.label, b.value])).toEqual([['Brazil', 4], ['DXCC 6', 1], ['Japan', 1]]);
});
