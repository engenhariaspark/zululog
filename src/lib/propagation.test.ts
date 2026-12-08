import { describe, expect, it } from 'vitest';
import { kpLabel, parseSolarXml, parseWeather, weatherText } from './propagation';
import { fmtMinutes, sunTimes } from './sun';

const XML = `<?xml version="1.0"?><solar><solardata><source url="http://www.hamqsl.com/solar.html">N0NBH</source>
<updated> 08 Dec 2026 1800 GMT</updated><solarflux>125</solarflux><aindex> 9</aindex><kindex>1</kindex>
<xray>B5.0</xray><sunspots>96</sunspots><solarwind>410.2</solarwind><geomagfield>QUIET</geomagfield><signalnoise>S0-S1</signalnoise><muf>NoRpt</muf>
<calculatedconditions><band name="80m-40m" time="day">Fair</band><band name="30m-20m" time="day">Good</band>
<band name="80m-40m" time="night">Good</band><band name="30m-20m" time="night">Good</band></calculatedconditions></solardata></solar>`;

describe('propagação', () => {
  it('lê o XML do hamqsl', () => {
    const s = parseSolarXml(XML)!;
    expect(s.sfi).toBe(125);
    expect(s.a).toBe(9);
    expect(s.k).toBe(1);
    expect(s.sunspots).toBe(96);
    expect(s.xray).toBe('B5.0');
    expect(s.bands).toEqual([
      { band: '80m-40m', day: 'Fair', night: 'Good' },
      { band: '30m-20m', day: 'Good', night: 'Good' },
    ]);
    expect(kpLabel(s.k)).toBe('Calmo');
  });
  it('recusa o que não é o XML', () => {
    expect(parseSolarXml('<html>erro</html>')).toBeNull();
  });
  it('lê o tempo do open-meteo', () => {
    const w = parseWeather('{"current":{"time":"2026-12-08T15:00","temperature_2m":31.2,"relative_humidity_2m":60,"weather_code":2,"is_day":1}}')!;
    expect(w.temp).toBe(31.2);
    expect(w.isDay).toBe(true);
    expect(weatherText(w.code)).toBe('Poucas nuvens');
    expect(parseWeather('lixo')).toBeNull();
  });
});

describe('nascer e pôr do Sol', () => {
  it('Bacabal no equinócio: ~06h local (09Z) e ~18h local (21Z)', () => {
    const t = sunTimes(-4.2, -44.8, new Date(Date.UTC(2026, 2, 20)))!;
    expect(Math.abs(t.rise - 8 * 60 - 55)).toBeLessThan(15);
    expect(Math.abs(t.set - 21 * 60 - 2)).toBeLessThan(15);
    expect(fmtMinutes(t.rise)).toMatch(/^0[89]:\d\d$/);
  });
  it('noite polar devolve null', () => {
    expect(sunTimes(80, 0, new Date(Date.UTC(2026, 11, 21)))).toBeNull();
  });
});
