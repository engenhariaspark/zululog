/** PSK Reporter: quem ouviu o meu sinal (receptionReport da consulta XML pública). */
import { bandOf } from './bands';

export interface Reception {
  rx: string;
  rxGrid: string;
  /** MHz */
  freq: number;
  band: string;
  mode: string;
  snr?: number;
  /** segundos desde 1970 */
  at: number;
}

/** Consulta pública. Pedem no máximo uma a cada 5 minutos. */
export function pskQueryUrl(call: string, minutes: number): string {
  const c = encodeURIComponent(call.trim().toUpperCase());
  return `https://retrieve.pskreporter.info/query?senderCallsign=${c}&flowStartSeconds=-${Math.round(minutes * 60)}&rronly=1&noactive=1`;
}

export const PSK_MIN_INTERVAL_MS = 5 * 60_000;

function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`[\\s]${name}="([^"]*)"`));
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"') : '';
}

export function parsePskXml(xml: string): Reception[] {
  const out: Reception[] = [];
  for (const m of xml.matchAll(/<receptionReport\b[^>]*>/g)) {
    const tag = m[0];
    const hz = Number(attr(tag, 'frequency'));
    const freq = hz > 0 ? hz / 1e6 : 0;
    const snr = attr(tag, 'sNR');
    const rx = attr(tag, 'receiverCallsign').toUpperCase();
    if (!rx) continue;
    out.push({
      rx,
      rxGrid: attr(tag, 'receiverLocator'),
      freq,
      band: bandOf(freq) ?? '',
      mode: attr(tag, 'mode').toUpperCase(),
      snr: snr === '' ? undefined : Number(snr),
      at: Number(attr(tag, 'flowStartSeconds')) || 0,
    });
  }
  return out;
}

/** Fica só o relato mais novo de cada estação por banda. */
export function latestPerRx(list: Reception[]): Reception[] {
  const m = new Map<string, Reception>();
  for (const r of list) {
    const k = r.rx + '|' + r.band;
    const old = m.get(k);
    if (!old || r.at > old.at) m.set(k, r);
  }
  return [...m.values()].sort((a, b) => b.at - a.at);
}

export interface BandSum {
  band: string;
  n: number;
  /** a estação mais longe (km) */
  far?: { rx: string; km: number };
}

export function sumByBand(list: (Reception & { km?: number })[]): BandSum[] {
  const m = new Map<string, BandSum>();
  for (const r of list) {
    if (!r.band) continue;
    const s = m.get(r.band) ?? { band: r.band, n: 0 };
    s.n++;
    if (r.km !== undefined && (!s.far || r.km > s.far.km)) s.far = { rx: r.rx, km: r.km };
    m.set(r.band, s);
  }
  return [...m.values()].sort((a, b) => parseFloat(b.band) * (b.band.endsWith('cm') ? 0.01 : 1) - parseFloat(a.band) * (a.band.endsWith('cm') ? 0.01 : 1));
}
