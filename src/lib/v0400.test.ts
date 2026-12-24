// @ts-nocheck: os testes entram em campos privados
/** 0.40.0: agenda de expedições e indicativos parecidos. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import csv from '../data/cty.csv?raw';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { ls: m, text: '', status: 200, asked: 0 };
});
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('./decodes.svelte', () => ({ beep: () => undefined, flash: async () => undefined, decodes: {} }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async () => (h.asked++, new Response(h.text, { status: h.status })) }));
import { callsOf, daysTo, entityByName, entityOf, parseAdxo, parseDates, whenOf } from './adxo';
import { agenda } from './agenda.svelte';
import { alerts } from './alerts.svelte';
import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import { oneOff, similarCalls } from './similar';

const cty = CtyDb.parse(csv);
const item = (when: string, country: string, call: string, info: string, link = 'http://www.ng3k.com/Misc/adxo.html') =>
  `<item>\n<title>${country}: ${when} -- ${call} -- QSL via: LoTW</title>\n<description> ${when} -- ${country} -- ${call} -- QSL: LoTW -- Source: TDDX (Dec 7, 2026) -- ${info} </description>\n<link>${link}</link>\n</item>`;
const feed = (...i: string[]) => `<?xml version="1.0"?><rss version="2.0"><channel><title>ADXO</title><link>x</link>${i.join('\n')}</channel></rss>`;

describe('leitura da lista', () => {
  it('as formas de data do feed', () => {
    const d = (s: string) => ((x) => x && `${x.from} ${x.to}`)(parseDates(s));
    expect(['Dec 17-26, 2026', 'Nov 8-Dec 29, 2026', 'Nov 26, 2026-Jan 6, 2027', 'Jan 15, 2027', 'Dec 30-Jan 3, 2027'].map(d)).toEqual([
      '2026-12-17 2026-12-26', '2026-11-08 2026-12-29', '2026-11-26 2027-01-06', '2027-01-15 2027-01-15', '2026-12-30 2027-01-03',
    ]);
    expect(['', 'TBA', 'Foo 3-9, 2027', 'Feb 30, 2027', 'Dec 17-26', 'Mar 9-2, 2027'].map(d)).toEqual(Array(6).fill(undefined));
  });
  it('item inteiro, texto escapado e item estragado', () => {
    const [b, a, ...rest] = parseAdxo(feed(
      item('Jan 10-20, 2027', 'Barbados', '8P9CB', 'By WA7RAR &amp; X; SSB -- CW &#233;', 'https://www.qrz.com/db/8P9CB'),
      item('Dec 14, 2026-Jan 1, 2027', 'St Helena', 'ZD7LC', 'By ZR6LC', 'javascript:alert(1)'),
      item('sometime', 'Nowhere', 'X1X', ''), '<item><title>só título</title></item>',
    ));
    expect(b).toEqual({ from: '2026-12-14', to: '2027-01-01', country: 'St Helena', call: 'ZD7LC', qsl: 'LoTW', info: 'By ZR6LC', link: 'https://www.ng3k.com/Misc/adxo.html' });
    expect([a.info, a.link, rest.length]).toEqual(['By WA7RAR & X; SSB -- CW é', 'https://www.qrz.com/db/8P9CB', 0]);
    expect(parseAdxo('<html>Not found</html>')).toEqual([]);
  });
  it('indicativos que vão ao ar, sem os dos operadores em casa', () => {
    const c = (call: string, info: string) => callsOf({ call, info });
    expect(c('5X7W', 'By SM0HPL; also using 5X1Q when running QRP; 80-10m')).toEqual(['5X7W', '5X1Q']);
    expect(c('VK9', 'By OE3GEA as VK9/OE3GEA fm IOTA OC-003; HF')).toEqual(['VK9/OE3GEA']);
    expect(c('T8', 'By HL1BRU as T88RU, also JA6EGL (T88SM) and JA6KYU (T88HS); 160-6m')).toEqual(['T88RU', 'T88SM', 'T88HS']);
    expect(c('V4', 'By K0YA as V47YA and W5RCX as V47RCX fm St Kitts I')).toEqual(['V47YA', 'V47RCX']);
    expect(c('S79', 'By OK2ZA OK6DJ as S79/OL1T; 160-10m')).toEqual(['S79/OL1T']);
    expect(c('4S6', 'By OE3GEA as TBA; HF; CW')).toEqual([]);
    expect(c('C5H', 'By F4GJE fm Kotu West (IK13ok); 40-6m')).toEqual(['C5H']);
    expect(c('3A', 'By WE9G as 3A/WE9G; using 100W; also using FT8')).toEqual(['3A/WE9G']);
    expect(c('JD1', 'By DS1TUE as JJ0XMT/JD1, JK1MGC JM1WIJ JF4IQS JO4FDA as JD1 portable stations')).toEqual(['JJ0XMT/JD1']);
    expect(c('H44MS', 'By DL2GAC; QSL via DL2GAC (B/d)')).toEqual(['H44MS']);
  });
  it('acha o país DXCC de cada item', () => {
    const name = (country: string, call: string, info = '') => entityOf({ country, call, info } as any, cty.entities, (c) => cty.lookup(c))?.name;
    const by = (n: string) => entityByName(n, cty.entities)?.prefix;
    expect(['Falkland Is', 'St Helena', 'St Kitts and Nevis', 'Wallis and Futuna', 'Cayman Is', 'Canary Is', 'Christmas I', 'Peter I', 'Cocos Keeling', 'Andaman Is', 'Minami Torishima', 'Guinea'].map(by)).toEqual(
      ['VP8', 'ZD7', 'V4', 'FW', 'ZF', 'EA8', 'VK9X', '3Y/P', 'VK9C', 'VU4', 'JD/M', '3X'].map((p) => cty.entities.find((e) => e.prefix.toUpperCase() === p)?.prefix),
    );
    // o prefixo sozinho não diz qual VK9
    expect(name('Christmas I', 'VK9', 'By OE3GEA as VK9/OE3GEA')).toMatch(/Christmas/);
    expect(name('French Guiana', 'TO2FY')).toMatch(/French Guiana/);
    expect(name('Cyprus SBA', 'ZC4A')).toMatch(/Cyprus/);
    // erro da própria lista: JD1 não é Palau
    expect(name('Palau', 'JD1', 'By JI1IZS as JD1/JI1IZS fm Chichijima')).toMatch(/Ogasawara/);
  });
  it('situação pelo dia em UTC', () => {
    const w = (from: string, to: string) => whenOf({ from, to }, '2026-12-24');
    expect([w('2026-12-01', '2026-12-23'), w('2026-12-01', '2026-12-24'), w('2026-12-24', '2027-01-01'), w('2027-01-07', '2027-01-08'), w('2027-01-08', '2027-01-08')]).toEqual(['past', 'now', 'now', 'soon', 'later']);
    expect(daysTo('2027-01-02', '2026-12-24')).toBe(9);
  });
});

describe('agenda guardada e aviso', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 12), toFake: ['Date'] });
    Object.assign(h, { status: 200, asked: 0 });
    app.log = [];
  });
  const one = (when = 'Dec 14, 2026-Jan 1, 2027') => feed(item(when, 'St Helena', 'ZD7LC', 'By ZR6LC'));
  const S = (x = {}): any => ({ call: 'ZD7LC', band: '20m', mode: 'CW', freqKhz: 14_025, spotter: 'PY2AA', comment: '', time: '1200', at: Date.now(), ...x });
  it('não baixa de novo antes de 12 horas, e uma falha não apaga o que havia', async () => {
    h.text = one();
    await agenda.refresh();
    await agenda.refresh();
    expect([h.asked, agenda.items.length]).toEqual([1, 1]);
    vi.setSystemTime(Date.UTC(2026, 11, 25, 1));
    h.text = '<html>erro</html>';
    await agenda.refresh();
    expect([h.asked, agenda.items.length, agenda.error]).toEqual([2, 1, expect.stringContaining('não parece')]);
    h.status = 503;
    await agenda.refresh(true);
    expect([agenda.items.length, agenda.error]).toEqual([1, expect.stringContaining('503')]);
  });
  it('avisa a expedição marcada, até trabalhar naquela banda e modo, e até o fim dela', async () => {
    h.text = one();
    await agenda.refresh(true);
    expect(agenda.ruleFor(S())).toBeUndefined();
    agenda.toggle(agenda.items[0]);
    expect(agenda.ruleFor(S())?.telegram).toBe(true);
    expect(agenda.ruleFor(S({ call: 'ZD7XX' }))).toBeUndefined();
    app.cty = cty;
    const n = vi.spyOn(app, 'notify').mockReturnValue(undefined);
    alerts.cfg.rules = [];
    alerts.check(S());
    alerts.check(S());
    expect(n.mock.calls.map((c) => c[0])).toEqual([expect.stringContaining('Expedição: ZD7LC')]);
    app.log = [{ call: 'ZD7LC', start: '2026-12-24T11:00:00Z', band: '20m', mode: 'CW' }] as any;
    expect([!!agenda.ruleFor(S()), !!agenda.ruleFor(S({ band: '15m' })), !!agenda.ruleFor(S({ mode: 'FT8' }))]).toEqual([false, true, true]);
    // esticaram a data: continua avisada
    h.text = one('Dec 14, 2026-Jan 10, 2027');
    await agenda.refresh(true);
    expect(agenda.watched(agenda.items[0])).toBe(true);
    expect(JSON.parse(h.ls.get('zululog.agenda')!).watch[0].to).toBe('2027-01-10');
    vi.setSystemTime(Date.UTC(2027, 0, 11));
    expect(agenda.ruleFor(S({ band: '15m' }))).toBeUndefined();
    agenda.toggle(agenda.items[0]);
    expect(agenda.watched(agenda.items[0])).toBe(false);
    vi.useRealTimers();
  });
});

describe('indicativos parecidos', () => {
  it('uma letra de diferença', () => {
    expect([oneOff('PY2AB', 'PY2AC'), oneOff('PY2AB', 'PY2A'), oneOff('PY2A', 'PY2AB'), oneOff('PY2AB', 'PX2AB'), oneOff('Y2AB', 'PY2AB')]).toEqual(Array(5).fill(true));
    expect([oneOff('PY2AB', 'PY2AB'), oneOff('PY2AB', 'PY2BA'), oneOff('PY2AB', 'PY2'), oneOff('PY2AB', 'PX3AB')]).toEqual(Array(4).fill(false));
  });
  it('ordem, limite e texto curto', () => {
    const m = new Map([['PY2ABC', 1], ['PY2ABD', 9], ['PY2AB', 3], ['XPY2AB', 1], ['PY2AX', 50], ['K1ABC', 99]]);
    expect(similarCalls('PY2AB', m)).toEqual(['PY2ABD', 'PY2ABC', 'XPY2AB', 'PY2AX']);
    expect(similarCalls('PY2AB', m, 2)).toHaveLength(2);
    expect(similarCalls('PY', m)).toEqual([]);
  });
});
