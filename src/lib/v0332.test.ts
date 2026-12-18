/** 0.33.2: achados da auditoria externa da 0.33.1 que valem no uso real. */
import { describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
vi.mock('./decodes.svelte', () => ({ beep: () => undefined, flash: async () => undefined, decodes: {} }));

import { app } from './app.svelte';
import { sameContact } from './contact';
import { memFreq } from './memories.svelte';
import { hrdlogReply, qrzlogInsertOk, qrzlogNothing, weblogReply } from './online';
import { acceptCountry, applyConfirmations, type Confirmation } from './qsl';
import { readReply } from './reply';
import { rig } from './rig.svelte';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });
const C = (x: Partial<Confirmation> = {}): Confirmation => ({ call: 'K1ABC', start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', fields: {}, ...x });
const rec = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20m<MODE:3>FT8<QSL_RCVD:1>Y<EOR>';

describe('01: LoTW sem <APP_LoTW_EOF> chegou cortado', () => {
  it('com ou sem a contagem', () => {
    expect(readReply('<EOH>' + rec, 'lotw')).toMatchObject({ cut: true, whole: false });
    expect(readReply('<EOH>', 'lotw')).toMatchObject({ cut: true, whole: false });
    expect(readReply('<APP_LoTW_NUMREC:1>1<EOH>' + rec, 'lotw').whole).toBe(false);
  });
  it('o arquivo inteiro continua valendo, também vazio', () => {
    expect(readReply('<EOH>' + rec + '<APP_LoTW_EOF>', 'lotw')).toMatchObject({ cut: false, whole: true });
    expect(readReply('<APP_LoTW_NUMREC:1>0<EOH><APP_LoTW_EOF>', 'lotw')).toMatchObject({ cut: false, whole: true });
  });
});

describe('16: QRZ com COUNT=0 só é "nada novo" quando diz que não há registros', () => {
  it('erro de acesso não anda a data', () => {
    for (const r of ['No permission for this logbook', 'No access', 'Not allowed', 'No such logbook', 'Something went wrong'])
      expect(qrzlogNothing({ RESULT: 'FAIL', COUNT: '0', REASON: r })).toBe(false);
  });
  it('sem registros, sim', () => {
    for (const r of ['', 'no log entries found', 'No matching records', 'No records', 'No QSOs found', 'records not found', 'nothing new'])
      expect(qrzlogNothing({ RESULT: 'FAIL', COUNT: '0', REASON: r })).toBe(true);
  });
});

describe('17: a checagem de duplicata que falhou não é duplicata', () => {
  it('QRZ, Wavelog e Ham365', () => {
    for (const s of ['Duplicate check failed', 'duplicate checking unavailable', 'could not check for duplicates', 'Unable to verify duplicate', 'dupe test error']) {
      expect(qrzlogInsertOk({ RESULT: 'FAIL', REASON: s })).toBe('erro');
      expect(weblogReply(400, JSON.stringify({ status: 'error', reason: s })).res).toBe('erro');
      expect(hrdlogReply(`<error>${s}</error>`).res).toBe('erro');
    }
  });
  it('duplicata de verdade continua contando como enviada', () => {
    for (const s of ['Unable to add QSO to database: duplicate', 'Duplicate: QSO not inserted', 'duplicate QSO'])
      expect(qrzlogInsertOk({ RESULT: 'FAIL', REASON: s })).toBe('dup');
    expect(weblogReply(400, JSON.stringify({ status: 'error', reason: 'Duplicate QSO' })).res).toBe('dup');
  });
});

describe('11: memória em kHz', () => {
  it('630 m e 70 cm em kHz', () => {
    expect(['475', '472,5', '432100', '144300', '7100', '9650', '2400,05', '475,0', '10136', '3500', '10368', '5760', '1296'].map(memFreq)).toEqual([0.475, 0.4725, 432.1, 144.3, 7.1, 9.65, 2400.05, 0.475, 10.136, 3.5, 10368, 5760, 1296]);
  });
  it('fora do alcance continua recusado', () => {
    expect(['0,05', '300000000', 'abc'].map(memFreq)).toEqual([undefined, undefined, undefined]);
  });
});

describe('12: memória salva estragada', () => {
  it('texto, infinito e fora do alcance ficam de fora', async () => {
    localStorage.setItem('zululog.memorias', '[{"id":"a","mhz":"7.1"},{"id":"b","mhz":1e309},{"id":"c","mhz":7.1},{"id":"d","mhz":900000}]');
    vi.resetModules();
    const { memories } = await import('./memories.svelte');
    expect(memories.list.map((m) => m.id)).toEqual(['c']);
  });
});

describe('18 e 13: memória com o rádio que recusa', () => {
  it('diz falha quando o rádio recusa a frequência ou o modo', async () => {
    const f = vi.spyOn(rig, 'setFreq').mockResolvedValue(false);
    const m = vi.spyOn(rig, 'setMode').mockResolvedValue(true);
    expect(await app.tune(7.1, 'SSB')).toBe('falha');
    expect(m).not.toHaveBeenCalled();
    f.mockResolvedValue(true);
    m.mockResolvedValue(false);
    expect(await app.tune(7.1, 'SSB')).toBe('falha');
    m.mockResolvedValue(true);
    expect(await app.tune(7.1, 'SSB')).toBe('ok');
    f.mockResolvedValue(undefined);
    expect(await app.tune(7.1, 'SSB')).toBe('sem');
    vi.restoreAllMocks();
  });
  it('cliques seguidos vão em fila: o último modo é o da última memória', async () => {
    const sent: unknown[] = [];
    let first = true;
    vi.spyOn(rig, 'setFreq').mockImplementation(async (hz) => {
      // a primeira frequência demora mais que a segunda
      if (first) {
        first = false;
        await new Promise((r) => setTimeout(r, 20));
      }
      sent.push(hz);
      return true;
    });
    vi.spyOn(rig, 'setMode').mockImplementation(async (m) => (sent.push(m), true));
    await Promise.all([app.tune(7.1, 'SSB'), app.tune(14.074, 'FT8')]);
    expect(sent).toEqual([7_100_000, 'LSB', 14_074_000, 'DATA-U']);
    vi.restoreAllMocks();
  });
});

describe('07 e 08: país da confirmação', () => {
  it('o código veio da confirmação: o nome também', () => {
    const r = applyConfirmations([Q('K1ABC', { country: 'Canada' })], [C({ fields: { DXCC: '291', COUNTRY: 'United States' } })], 'lotw').changed[0];
    expect([r.dxcc, r.country]).toEqual([291, 'United States']);
    const s = applyConfirmations([Q('K1ABC', { country: 'Canada' })], [C({ fields: { DXCC: '291' } })], 'lotw').changed[0];
    expect([s.dxcc, s.country]).toEqual([291, undefined]);
    // com o código já no log, nada muda
    const t = applyConfirmations([Q('K1ABC', { dxcc: 1, country: 'Canada' })], [C({ fields: { DXCC: '291', COUNTRY: 'United States' } })], 'lotw');
    expect(t.changed.map((x) => [x.dxcc, x.country])).not.toContainEqual([291, 'Canada']);
  });
  it('aceitar país com código fracionário ou fora da faixa não faz nada', () => {
    const q = Q('K1ABC', { id: 1, dxcc: 29 });
    for (const d of ['29.5', '1000', '-5', 'x']) expect(acceptCountry(q, C({ fields: { DXCC: d }, otherDxcc: { id: 1, dxcc: 29 } }), 'lotw', [])).toBeUndefined();
  });
});

describe('06: submodo que aparece ou some muda o contato', () => {
  it('JT65 × JT65B', () => {
    const a = Q('K1ABC', { mode: 'JT65', submode: 'JT65B' });
    expect(sameContact(a, { ...a, submode: undefined })).toBe(false);
    expect(sameContact({ ...a, submode: undefined }, a)).toBe(false);
    expect(sameContact(a, { ...a })).toBe(true);
    expect(sameContact(a, { ...a, submode: ' jt65b ' })).toBe(true);
  });
  it('a banda lateral do SSB não muda', () => {
    const s = Q('K1ABC', { mode: 'SSB' });
    expect(sameContact(s, { ...s, submode: 'USB' })).toBe(true);
    expect(sameContact({ ...s, submode: 'USB' }, { ...s, submode: 'LSB' })).toBe(true);
  });
});
