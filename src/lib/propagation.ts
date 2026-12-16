/** Dados de propagação (hamqsl.com, N0NBH) e tempo do lugar do DX (open-meteo.com), sem estado. */

export interface BandCond {
  /** "80m-40m", "30m-20m"... */
  band: string;
  day: string;
  night: string;
}

export interface Solar {
  updated: string;
  sfi?: number;
  a?: number;
  k?: number;
  sunspots?: number;
  xray: string;
  wind?: number;
  geomag: string;
  noise: string;
  muf: string;
  bands: BandCond[];
}

function tag(xml: string, name: string): string {
  const m = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`, 'i'));
  return m ? m[1].trim() : '';
}

function num(s: string): number | undefined {
  const n = Number(s.replace(',', '.'));
  return s !== '' && isFinite(n) ? n : undefined;
}

/** Lê o solarxml.php do hamqsl.com. */
export function parseSolarXml(xml: string): Solar | null {
  // sem o fechamento, a resposta veio cortada: melhor ficar com a leitura anterior
  if (!/<solardata>[\s\S]*<\/solardata>/i.test(xml)) return null;
  const by = new Map<string, BandCond>();
  for (const m of xml.matchAll(/<band name="([^"]+)" time="(day|night)">([^<]*)<\/band>/gi)) {
    const b = by.get(m[1]) ?? { band: m[1], day: '', night: '' };
    b[m[2].toLowerCase() as 'day' | 'night'] = m[3].trim();
    by.set(m[1], b);
  }
  return {
    updated: tag(xml, 'updated'),
    sfi: num(tag(xml, 'solarflux')),
    a: num(tag(xml, 'aindex')),
    k: num(tag(xml, 'kindex')),
    sunspots: num(tag(xml, 'sunspots')),
    xray: tag(xml, 'xray'),
    wind: num(tag(xml, 'solarwind')),
    geomag: tag(xml, 'geomagfield'),
    noise: tag(xml, 'signalnoise'),
    muf: tag(xml, 'muf'),
    bands: [...by.values()],
  };
}

/** Como o Kp está: calmo, instável, ativo ou tempestade. */
export function kpLabel(k: number | undefined): string {
  if (k === undefined) return '';
  if (k < 3) return 'Calmo';
  if (k < 4) return 'Instável';
  if (k < 5) return 'Ativo';
  return 'Tempestade';
}

export interface Weather {
  temp?: number;
  feels?: number;
  humidity?: number;
  wind?: number;
  windDir?: number;
  pressure?: number;
  clouds?: number;
  code?: number;
  isDay: boolean;
  time: string;
}

export function weatherUrl(lat: number, lon: number): string {
  const p = 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure,cloud_cover,weather_code,is_day';
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=${p}&timezone=auto`;
}

export function parseWeather(json: string): Weather | null {
  try {
    const c = (JSON.parse(json) as { current?: Record<string, number | string> }).current;
    if (!c) return null;
    const n = (k: string) => (typeof c[k] === 'number' ? (c[k] as number) : undefined);
    return {
      temp: n('temperature_2m'),
      feels: n('apparent_temperature'),
      humidity: n('relative_humidity_2m'),
      wind: n('wind_speed_10m'),
      windDir: n('wind_direction_10m'),
      pressure: n('surface_pressure'),
      clouds: n('cloud_cover'),
      code: n('weather_code'),
      isDay: c.is_day === 1,
      time: String(c.time ?? ''),
    };
  } catch {
    return null;
  }
}

/** Código WMO do open-meteo em texto curto (chave em português para o t()). */
export function weatherText(code: number | undefined): string {
  if (code === undefined) return '';
  if (code === 0) return 'Céu limpo';
  if (code <= 2) return 'Poucas nuvens';
  if (code === 3) return 'Nublado';
  if (code <= 48) return 'Neblina';
  if (code <= 57) return 'Garoa';
  if (code <= 67) return 'Chuva';
  if (code <= 77) return 'Neve';
  if (code <= 82) return 'Pancadas de chuva';
  if (code <= 86) return 'Neve';
  return 'Trovoada';
}
