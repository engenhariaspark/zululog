/** 0.33.1: a luz CONFIRMADO é da estação digitada, não do país dela. */
import { expect, it } from 'vitest';
import type { Qso } from './types';
import { alertFor, callConfirmations, entityMatrix } from './worked';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', dxcc: 108, country: 'Brazil', extra: {}, ...x });

it('país confirmado por outra estação não acende a luz de quem nunca confirmou', () => {
  const log = [Q('PY2AAA', { lotwRcvd: 'Y' }), Q('PY2BBB')];
  // o país está mesmo confirmado nessa banda e modo…
  expect(alertFor(entityMatrix(log, { dxcc: 108, name: 'Brazil' }), '20m', 'SSB')).toBe('CONFIRMED');
  // …mas só a PY2AAA confirmou
  expect(callConfirmations(log, 'PY2BBB')).toEqual([]);
  expect(callConfirmations(log, 'PY2AAA')).toEqual(['LoTW 20m SSB']);
});
it('vale qualquer serviço; enviado ou pedido não é confirmado', () => {
  expect(callConfirmations([Q('K1A', { eqslRcvd: 'Y' }), Q('K1A', { band: '40m', extra: { QRZCOM_QSO_DOWNLOAD_STATUS: 'Y' } })], 'K1A')).toEqual(['eQSL 20m SSB', 'QRZ 40m SSB']);
  expect(callConfirmations([Q('K1A', { lotwSent: 'Y', eqslSent: 'Y', qslRcvd: 'R', lotwRcvd: 'N' })], 'K1A')).toEqual([]);
});
