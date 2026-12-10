import { describe, expect, it } from 'vitest';
import { latestPerRx, parsePskXml, pskQueryUrl, sumByBand } from './pskreporter';

const XML = `<?xml version="1.0"?><receptionReports currentSeconds="1765400000">
<lastSequenceNumber value="1"/>
<receptionReport receiverCallsign="EA4XYZ" receiverLocator="IN80dk" senderCallsign="PR8EP" senderLocator="GI85" frequency="14075123" flowStartSeconds="1765399000" mode="FT8" isSender="1" receiverDXCC="Spain" sNR="-12" />
<receptionReport receiverCallsign="EA4XYZ" receiverLocator="IN80dk" senderCallsign="PR8EP" frequency="14075150" flowStartSeconds="1765399600" mode="FT8" sNR="-8" />
<receptionReport receiverCallsign="k1abc" receiverLocator="FN42" senderCallsign="PR8EP" frequency="7074500" flowStartSeconds="1765399500" mode="FT8" sNR="-20" />
<receptionReport receiverCallsign="PY2XX" receiverLocator="GG66" senderCallsign="PR8EP" frequency="14075000" flowStartSeconds="1765399100" mode="FT8" />
</receptionReports>`;

describe('PSK Reporter', () => {
  it('lê os relatos', () => {
    const r = parsePskXml(XML);
    expect(r).toHaveLength(4);
    expect(r[0]).toMatchObject({ rx: 'EA4XYZ', rxGrid: 'IN80dk', band: '20m', mode: 'FT8', snr: -12 });
    expect(r[2].rx).toBe('K1ABC');
    expect(r[2].band).toBe('40m');
    expect(r[3].snr).toBeUndefined();
  });
  it('um por estação e banda, e o resumo', () => {
    const l = latestPerRx(parsePskXml(XML));
    expect(l).toHaveLength(3);
    expect(l[0]).toMatchObject({ rx: 'EA4XYZ', snr: -8 });
    const s = sumByBand(l.map((x) => ({ ...x, km: x.rx === 'EA4XYZ' ? 6000 : 3000 })));
    expect(s.map((x) => [x.band, x.n, x.far?.rx])).toEqual([['40m', 1, 'K1ABC'], ['20m', 2, 'EA4XYZ']]);
  });
  it('endereço da consulta', () => {
    expect(pskQueryUrl('pr8ep', 60)).toBe('https://retrieve.pskreporter.info/query?senderCallsign=PR8EP&flowStartSeconds=-3600&rronly=1&noactive=1');
  });
});
