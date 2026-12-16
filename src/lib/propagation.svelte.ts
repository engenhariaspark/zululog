/** Busca a propagação (a cada 30 min) e o tempo no lugar do DX (sob pedido). */
import { isTauri } from './store';
import { parseSolarXml, parseWeather, weatherUrl, type Solar, type Weather } from './propagation';

const SOLAR_URL = 'https://www.hamqsl.com/solarxml.php';

async function get(url: string): Promise<string> {
  if (isTauri()) {
    const { fetch } = await import('@tauri-apps/plugin-http');
    const r = await fetch(url, { headers: { 'User-Agent': 'ZuluLog' } });
    if (!r.ok) throw new Error(String(r.status));
    return r.text();
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  return r.text();
}

/** Tempo num lugar fixo (o QTH da estação), buscado no máximo a cada 15 min. */
class WeatherSlot {
  data = $state<Weather | null>(null);
  error = $state('');
  private key = '';
  private time = 0;

  async at(lat: number, lon: number) {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (key === this.key && Date.now() - this.time < 15 * 60_000) return;
    this.key = key;
    this.time = Date.now();
    try {
      const w = parseWeather(await get(weatherUrl(lat, lon)));
      // o QTH mudou (outro perfil) enquanto a resposta vinha
      if (key !== this.key) return;
      this.data = w;
      this.error = w ? '' : 'resposta estranha';
    } catch (e) {
      if (key !== this.key) return;
      this.data = null;
      this.error = String(e instanceof Error ? e.message : e);
    }
  }
}

class PropStore {
  /** Tempo no QTH da estação. */
  my = new WeatherSlot();
  solar = $state<Solar | null>(null);
  solarError = $state('');
  weather = $state<Weather | null>(null);
  weatherKey = $state('');
  weatherError = $state('');
  private timer: ReturnType<typeof setInterval> | undefined;
  private wTime = 0;

  start() {
    if (this.timer) return;
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 30 * 60_000);
  }

  async refresh() {
    try {
      const s = parseSolarXml(await get(SOLAR_URL));
      if (!s) throw new Error('resposta estranha');
      this.solar = s;
      this.solarError = '';
    } catch (e) {
      this.solarError = String(e instanceof Error ? e.message : e);
    }
  }

  /** Tempo agora no ponto (arredondado a 0,5° para não buscar a cada letra). */
  async weatherAt(lat: number, lon: number) {
    const key = `${(Math.round(lat * 2) / 2).toFixed(1)},${(Math.round(lon * 2) / 2).toFixed(1)}`;
    if (key === this.weatherKey && Date.now() - this.wTime < 15 * 60_000) return;
    this.weatherKey = key;
    this.wTime = Date.now();
    try {
      const w = parseWeather(await get(weatherUrl(lat, lon)));
      if (this.weatherKey !== key) return;
      this.weather = w;
      this.weatherError = w ? '' : 'resposta estranha';
    } catch (e) {
      if (this.weatherKey !== key) return;
      this.weather = null;
      this.weatherError = String(e instanceof Error ? e.message : e);
    }
  }
}

export const prop = new PropStore();
