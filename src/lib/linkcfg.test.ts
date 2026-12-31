import { describe, expect, it } from 'vitest';
import { emptyLinks, fldigiMode, portClash } from './linkcfg';

describe('outros programas', () => {
  it('modem do FLDigi', () => {
    expect(fldigiMode('BPSK31')).toBe('PSK31');
    expect(fldigiMode('RTTY')).toBe('RTTY');
    expect(fldigiMode('OLIVIA-8-250')).toBe('');
    expect(fldigiMode('')).toBe('');
  });
  it('portas repetidas', () => {
    expect(portClash({ ...emptyLinks, n1mm: true, js8: true }, 2237)).toBe('');
    expect(portClash({ ...emptyLinks, n1mm: true, n1mmPort: 2237 }, 2237)).toBe('WSJT-X e N1MM/FLDigi na porta 2237');
    expect(portClash({ ...emptyLinks, js8: true, js8Port: 12060, n1mm: true }, null)).toBe('N1MM/FLDigi e JS8Call na porta 12060');
  });
});

import { parseAdif, recordToQso } from './adif';

describe('QSO vindo do N1MM', () => {
  it('ADIF montado pelo Papa Yankee Logger a partir do contactinfo', () => {
    const a = '<CALL:6>EA4XYZ <QSO_DATE:8>20261128 <TIME_ON:6>134507 <FREQ:9>14.200500 <MODE:3>SSB <SUBMODE:3>USB <RST_SENT:2>59 <RST_RCVD:2>59 <SRX_STRING:2>14 <TX_PWR:3>100 <CONTEST_ID:7>CQWWSSB <EOR>';
    const q = recordToQso(parseAdif(a).records[0])!;
    expect(q.call).toBe('EA4XYZ');
    expect(q.band).toBe('20m');
    expect(q.mode).toBe('SSB');
    expect(q.start.startsWith('2026-11-28T13:45')).toBe(true);
    expect(q.rstSent).toBe('59');
  });
});

describe('repasse', () => {
  it('não pode mandar para a porta em que o próprio Papa Yankee Logger escuta', () => {
    expect(portClash({ ...emptyLinks, forward: true }, 2237)).toBe('');
    expect(portClash({ ...emptyLinks, forward: true, fwdPort: 2237 }, 2237)).toBe('WSJT-X e o repasse de QSOs na porta 2237');
    expect(portClash({ ...emptyLinks, forward: true, fwdHost: '192.168.0.9', fwdPort: 2237 }, 2237)).toBe('');
  });
});
