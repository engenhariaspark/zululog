/** Busca a propagação (a cada 30 min) e o tempo no lugar do DX (sob pedido). */
import { httpGo } from './nethttp';
import { isTauri } from './store';
import { parseSolarXml, parseWeather, weatherUrl, type Solar, type Weather } from './propagation';

const SOLAR_URL = 'https://www.hamqsl.com/solarxml.php';

async function get(url: string): Promise<string> {
  const r = await httpGo(url, isTauri() ? { headers: { 'User-Agent': 'PapaYankeeLogger' } } : {}, 30_000);
  if (!r.ok) throw new Error(String(r.status));
  return r.text;
}

/** Não deu (o PC liga antes da internet): tenta de novo em 1 min, 2, 4… até `maxMin`. */
class Again {
  private n = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private maxMin: number) {}
  ok() {
    clearTimeout(this.timer);
    this.n = 0;
  }
  fail(job: () => void) {
    clearTimeout(this.timer);
    this.timer = setTimeout(job, Math.min(this.maxMin, 2 ** this.n++) * 60_000);
  }
}

/** Tempo num lugar fixo (o QTH da estação), buscado no máximo a cada 15 min. */
class WeatherSlot {
  data = $state<Weather | null>(null);
  error = $state('');
  private key = '';
  private time = 0;
  private again = new Again(15);

  async at(lat: number, lon: number) {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (key === this.key && Math.abs(Date.now() - this.time) < 15 * 60_000) return;
    if (key !== this.key) this.again.ok();
    this.key = key;
    this.time = Date.now();
    try {
      const w = parseWeather(await get(weatherUrl(lat, lon)));
      // o QTH mudou (outro perfil) enquanto a resposta vinha
      if (key !== this.key) return;
      this.data = w;
      this.error = w ? '' : 'resposta estranha';
      this.again.ok();
    } catch (e) {
      if (key !== this.key) return;
      this.data = null;
      this.error = String(e instanceof Error ? e.message : e);
      this.again.fail(() => {
        if (key !== this.key) return;
        this.time = 0;
        void this.at(lat, lon);
      });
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
  private solarAgain = new Again(30);
  private wAgain = new Again(15);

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
      this.solarAgain.ok();
    } catch (e) {
      this.solarError = String(e instanceof Error ? e.message : e);
      this.solarAgain.fail(() => void this.refresh());
    }
  }

  /** Tempo agora no ponto (arredondado a 0,5° para não buscar a cada letra). */
  async weatherAt(lat: number, lon: number) {
    const key = `${(Math.round(lat * 2) / 2).toFixed(1)},${(Math.round(lon * 2) / 2).toFixed(1)}`;
    if (key === this.weatherKey && Math.abs(Date.now() - this.wTime) < 15 * 60_000) return;
    if (key !== this.weatherKey) this.wAgain.ok();
    this.weatherKey = key;
    this.wTime = Date.now();
    try {
      const w = parseWeather(await get(weatherUrl(lat, lon)));
      if (this.weatherKey !== key) return;
      this.weather = w;
      this.weatherError = w ? '' : 'resposta estranha';
      this.wAgain.ok();
    } catch (e) {
      if (this.weatherKey !== key) return;
      this.weather = null;
      this.weatherError = String(e instanceof Error ? e.message : e);
      this.wAgain.fail(() => {
        if (key !== this.weatherKey) return;
        this.wTime = 0;
        void this.weatherAt(lat, lon);
      });
    }
  }
}

export const prop = new PropStore();
