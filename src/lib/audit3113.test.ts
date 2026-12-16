import { describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const net = vi.hoisted(() => ({ replies: [] as string[] }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async () => new Response(net.replies.shift() ?? 'RESULT=OK') }));

import { qsoToRecord } from './adif';
import { app } from './app.svelte';
import { fieldOk, setField } from './bulkedit';
import { clublogPending, eqslPending, lotwPending, qrzlogPending } from './online';
import { qslSummary } from './qslstats';
import { qsl } from './qslsync.svelte';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });

describe('situação do envio no Gerenciador', () => {
  it('a enviar, enviado e não enviar, nos quatro serviços', () => {
    for (const [f, pend] of [['lotwSent', lotwPending], ['eqslSent', eqslPending], ['QRZCOM_QSO_UPLOAD_STATUS', qrzlogPending], ['CLUBLOG_QSO_UPLOAD_STATUS', clublogPending]] as const) {
      expect(fieldOk(f, 'I') && fieldOk(f, 'Y') && fieldOk(f, '') && !fieldOk(f, 'X')).toBe(true);
      expect(pend(setField(Q('K1ABC'), f, 'I'))).toBe(false);
      expect(pend(setField(Q('K1ABC'), f, 'Y'))).toBe(false);
      expect(pend(setField(setField(Q('K1ABC'), f, 'Y'), f, ''))).toBe(true);
    }
  });
  it('a data do envio antigo sai, e no ADIF "não enviar" é N', () => {
    const q = setField(Q('K1ABC', { extra: { QRZCOM_QSO_UPLOAD_STATUS: 'Y', QRZCOM_QSO_UPLOAD_DATE: '20261201' } }), 'QRZCOM_QSO_UPLOAD_STATUS', 'I');
    expect(q.extra).toEqual({ QRZCOM_QSO_UPLOAD_STATUS: 'I' });
    expect(qsoToRecord(q).QRZCOM_QSO_UPLOAD_STATUS).toBe('N');
    const s = qslSummary([q]).find((l) => l.id === 'qrz')!;
    expect([s.sent, s.pending]).toEqual([0, 0]);
  });
});

describe('recusas', () => {
  it('o QRZ diz quais QSOs recusou, mesmo quando outros entraram', async () => {
    app.log = [Q('K1ABC', { id: 1 }), Q('W1AW', { id: 2 })];
    qsl.cfg.qrzlogKey = 'AAAA-BBBB';
    qsl.log = [];
    (app as unknown as { store: unknown }).store = { updateMany: async () => undefined };
    net.replies = ['RESULT=OK&LOGID=1&COUNT=1', 'RESULT=FAIL&REASON=Unable to add QSO to database: bad date'];
    await qsl.uploadQrz();
    expect(qsl.log[0].kind).toBe('erro');
    expect(qsl.log[0].text).toContain('W1AW 10/12/2026 20m — Unable to add QSO');
    expect(qsl.log[0].text).not.toContain('K1ABC');
    expect(app.log.filter(qrzlogPending).map((q) => q.call)).toEqual(['W1AW']);
  });
});

describe('fora das datas do certificado', () => {
  it('não conta como a enviar e não vai para a fila', () => {
    app.station.call = 'PR8EP';
    app.log = [Q('K1ABC', { id: 1, start: '2019-01-01T00:00:00Z' }), Q('W1AW', { id: 2 })];
    qsl.certs = [{ call: 'PR8EP', from: '2025-01-01', to: '2028-01-01' }];
    expect(qsl.pending('lotw').map((q) => q.call)).toEqual(['W1AW']);
    expect(qslSummary(app.log, qsl.noCert).find((l) => l.id === 'lotw')!.pending).toBe(1);
    qsl.certs = [];
    expect(qsl.pending('lotw')).toHaveLength(2);
  });
});
