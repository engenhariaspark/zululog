import { describe, expect, it } from 'vitest';
import { CallLookup, hamqthCallsign, qrzCallsign, qrzSession } from './qrz';

const QRZ_LOGIN = `<?xml version="1.0" ?><QRZDatabase version="1.34"><Session><Key>abc123</Key><Count>12</Count><SubExp>Wed Jan 1 2027</SubExp></Session></QRZDatabase>`;
const QRZ_CALL = `<?xml version="1.0" ?>
<QRZDatabase version="1.34">
  <Callsign>
    <call>PR8EP</call><fname>Edimilson</fname><name>Lucena</name>
    <addr2>Bacabal</addr2><state>MA</state><country>Brazil</country>
    <lat>-4.2</lat><lon>-44.8</lon><grid>GI75su</grid>
    <qslmgr>LoTW &amp; direct</qslmgr><lotw>1</lotw><eqsl>0</eqsl>
    <image>https://cdn-xml.qrz.com/x/pr8ep.jpg</image>
  </Callsign>
  <Session><Key>abc123</Key></Session>
</QRZDatabase>`;
const QRZ_NOT_FOUND = `<QRZDatabase><Session><Error>Not found: XX9XX</Error><Key>abc123</Key></Session></QRZDatabase>`;
const QRZ_EXPIRED = `<QRZDatabase><Session><Error>Session Timeout</Error></Session></QRZDatabase>`;

const HAMQTH_CALL = `<?xml version="1.0"?>
<HamQTH version="2.8" xmlns="https://www.hamqth.com">
<search>
<callsign>ok1rr</callsign><nick>Petr</nick><qth>Neratovice</qth><country>Czech Republic</country>
<grid>JO70gg</grid><qsl_via>direct</qsl_via><lotw>Y</lotw><eqsl>N</eqsl><adr_name>Petr Hlozek</adr_name>
<latitude>50.26</latitude><longitude>14.51</longitude>
</search>
</HamQTH>`;

describe('QRZ.com', () => {
  it('lê a chave da sessão', () => {
    expect(qrzSession(QRZ_LOGIN)).toEqual({ key: 'abc123', error: undefined, subExp: 'Wed Jan 1 2027' });
  });
  it('lê os dados do indicativo', () => {
    const d = qrzCallsign(QRZ_CALL)!;
    expect(d.call).toBe('PR8EP');
    expect(d.name).toBe('Edimilson Lucena');
    expect(d.qth).toBe('Bacabal');
    expect(d.grid).toBe('GI75su');
    expect(d.lat).toBe(-4.2);
    expect(d.qslVia).toBe('LoTW & direct');
    expect(d.lotw).toBe(true);
    expect(d.eqsl).toBe(false);
  });
  it('sem Callsign não devolve nada', () => {
    expect(qrzCallsign(QRZ_NOT_FOUND)).toBeUndefined();
  });
});

describe('HamQTH', () => {
  it('lê os dados do indicativo', () => {
    const d = hamqthCallsign(HAMQTH_CALL)!;
    expect(d.call).toBe('OK1RR');
    expect(d.name).toBe('Petr Hlozek');
    expect(d.grid).toBe('JO70gg');
    expect(d.lotw).toBe(true);
    expect(d.source).toBe('HamQTH');
  });
});

describe('CallLookup', () => {
  it('entra, consulta, guarda em cache e entra de novo quando a sessão vence', async () => {
    const urls: string[] = [];
    let expired = true;
    const get = async (u: string) => {
      urls.push(u);
      if (u.includes('username=')) return QRZ_LOGIN;
      if (u.includes('XX9XX')) return QRZ_NOT_FOUND;
      if (expired) {
        expired = false;
        return QRZ_EXPIRED;
      }
      return QRZ_CALL;
    };
    const l = new CallLookup({ service: 'qrz', user: 'pr8ep', password: 'x;y', fill: true }, get);
    const d = await l.lookup('pr8ep');
    expect(d?.name).toBe('Edimilson Lucena');
    expect(urls.filter((u) => u.includes('username=')).length).toBe(2);
    expect(urls[0]).toContain('password=x%3By');
    await l.lookup('PR8EP');
    expect(urls.filter((u) => u.includes('callsign=PR8EP')).length).toBe(2);
    expect(await l.lookup('XX9XX')).toBeUndefined();
  });
});

import { fillQsoFromLookup, type CallData } from './qrz';

describe('QSO do FT8 completado pelo QRZ', () => {
  const d = { call: 'K1ABC', name: 'John Smith', qth: 'Boston', grid: 'FN42', source: 'qrz' } as CallData;
  it('preenche o que falta, com o primeiro nome', () => {
    expect(fillQsoFromLookup({ call: 'K1ABC', grid: 'FN42aa' }, d)).toEqual({ call: 'K1ABC', name: 'John', qth: 'Boston', grid: 'FN42aa' });
  });
  it('não troca o que já veio nem usa ficha de outro indicativo', () => {
    expect(fillQsoFromLookup({ call: 'K1ABC', name: 'Joe' }, d).name).toBe('Joe');
    expect(fillQsoFromLookup({ call: 'W1XYZ' }, d)).toEqual({ call: 'W1XYZ' });
    expect(fillQsoFromLookup({ call: 'K1ABC' }, undefined)).toEqual({ call: 'K1ABC' });
  });
});
