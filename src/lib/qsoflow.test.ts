import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';

vi.hoisted(() => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  });
});

import { app } from './app.svelte';
import { fieldOk, setField } from './bulkedit';
import { net } from './netctl.svelte';
import { clearStatus, diffQso, hasStatus } from './qsodiff';
import { fold } from './text';

const q = (p: Partial<Qso> = {}): Qso => ({ id: 1, call: 'PY2AA', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...p });

let fail = 0;
const fake = () => {
  const rows = new Map<number, Qso>();
  let id = 0;
  return {
    rows,
    add: async (x: Qso) => {
      if (fail && rows.size >= fail) throw new Error('disco cheio');
      const n = { ...x, id: ++id };
      rows.set(n.id, n);
      return n;
    },
    update: async (x: Qso) => void rows.set(x.id!, x),
  };
};
let st: ReturnType<typeof fake>;
beforeEach(() => {
  fail = 0;
  st = fake();
  (app as unknown as { store: unknown }).store = st;
  app.log = [];
  app.station = { ...app.station, call: 'PR8EP', grid: 'GI85' };
});

describe('WSJT-X manda o QSO duas vezes', () => {
  const log = (a: string | null, raw: Record<string, unknown> | null) => (app as unknown as { logFromWsjtx(a: string | null, r: unknown): Promise<void> }).logFromWsjtx(a, raw);
  const raw = { dxCall: 'K1ABC', timeOn: '2026-12-01T12:00:15Z', timeOff: '2026-12-01T12:01:00Z', txFreqHz: 14_075_000, mode: 'FT8', reportSent: '-10', reportRcvd: '-12', dxGrid: 'FN42', name: '', comments: '' };
  const adif = '<call:5>K1ABC <gridsquare:4>FN42 <mode:3>FT8 <rst_sent:3>-10 <rst_rcvd:3>-12 <qso_date:8>20261201 <time_on:6>120015 <band:3>20m <freq:9>14.075000 <prop_mode:3>SAT <sat_name:6>QO-100 <contest_id:7>WW-DIGI <srx_string:4>FN42 <comment:2>oi <eor>';
  it('a segunda completa, sem repetir nem trocar o que já está', async () => {
    await log(null, raw);
    await log(adif, null);
    expect(app.log).toHaveLength(1);
    expect(app.log[0]).toMatchObject({ call: 'K1ABC', rstSent: '-10', comment: 'oi', extra: { PROP_MODE: 'SAT', SAT_NAME: 'QO-100', CONTEST_ID: 'WW-DIGI', SRX_STRING: 'FN42' } });
    expect(st.rows.get(1)!.extra.CONTEST_ID).toBe('WW-DIGI');
  });
  it('QSO digitado à mão no mesmo minuto não é mexido', async () => {
    app.log = [q({ call: 'K1ABD', mode: 'FT8', start: '2026-12-01T12:00:40Z' })];
    await log(adif.replace('K1ABC', 'K1ABD'), null);
    expect(app.log).toHaveLength(1);
    expect(app.log[0].extra).toEqual({});
  });
});

describe('rodada', () => {
  beforeEach(() => net.clear());
  it('para no meio: só grava os que faltam, e com a estação de quando começou', async () => {
    net.info.freq = '7.090';
    for (const c of ['PY1AA', 'PY2BB', 'PY3CC']) net.add(c);
    app.station = { ...app.station, call: 'PR8XYZ' };
    fail = 2;
    await expect(net.logAll()).rejects.toThrow('disco cheio');
    expect(net.list.map((c) => c.logged)).toEqual([true, true, false]);
    fail = 0;
    expect(await net.logAll()).toBe(1);
    expect(app.log.map((x) => [x.call, x.stationCall, x.band])).toEqual([['PY1AA', 'PR8EP', '40m'], ['PY2BB', 'PR8EP', '40m'], ['PY3CC', 'PR8EP', '40m']]);
  });
  it('quem entra durante a gravação não é dado como gravado', async () => {
    net.add('PY1AA');
    const p = net.logAll();
    net.add('PY2BB');
    expect(await p).toBe(1);
    expect(net.list.map((c) => c.logged)).toEqual([true, false]);
  });
});

describe('trocar campo em lote', () => {
  it('recusa o que não serve', () => {
    expect(['abc', '-20', '0', '100', '1,5', ''].map((v) => fieldOk('txPwr', v))).toEqual([false, false, false, true, true, true]);
    expect([fieldOk('lotwSent', 'S'), fieldOk('lotwSent', 'y'), fieldOk('myGrid', 'XX'), fieldOk('mode', ''), fieldOk('stationCall', 'PR8EP/P')]).toEqual([false, true, false, false, true]);
  });
  it('modo novo tira o submodo; banda nova tira a frequência da outra', () => {
    expect(setField(q({ submode: 'USB' }), 'mode', 'CW')).toMatchObject({ mode: 'CW', submode: undefined });
    expect(setField(q({ submode: 'USB' }), 'mode', 'SSB').submode).toBe('USB');
    expect(setField(q({ freq: 14.2 }), 'band', '40m')).toMatchObject({ band: '40m', freq: undefined });
    expect(setField(q({ freq: 14.2 }), 'band', '20m').freq).toBe(14.2);
  });
});

describe('histórico e troca de indicativo', () => {
  it('traço de verdade aparece; ordem dos campos não é mudança', () => {
    expect(diffQso(q({ comment: '—' }), q())).toEqual([{ field: 'comment', before: '—', after: '—' }]);
    expect(diffQso(q({ extra: { A: '1', B: '2' } }), q({ extra: { B: '2', A: '1' } }))).toEqual([]);
    expect(diffQso(q({ extra: { A: '1' } }), q({ extra: { A: '2', B: '3' } }))).toEqual([{ field: 'A', before: '1', after: '2' }, { field: 'B', before: '—', after: '3' }]);
  });
  it('tira confirmações e envios, e guarda o resto', () => {
    const a = q({ lotwRcvd: 'Y', eqslSent: 'Y', qslSent: 'Y', extra: { CLUBLOG_QSO_UPLOAD_STATUS: 'Y', QRZCOM_QSO_DOWNLOAD_STATUS: 'Y', LOTW_QSLRDATE: '20261201', CONTEST_ID: 'X', QSL_VIA: 'K1Z' } });
    expect(hasStatus(a)).toBe(true);
    const b = clearStatus(a);
    expect(hasStatus(b)).toBe(false);
    expect(b).toMatchObject({ qslSent: 'Y', extra: { CONTEST_ID: 'X', QSL_VIA: 'K1Z' } });
  });
  it('busca sem acento', () => expect(fold('João Conceição')).toBe('JOAO CONCEICAO'));
});
