/** Lista mundial de DX Clusters e regras para os spots. */
import { t } from './i18n';
import { bandOf } from './bands';

export interface ClusterNode {
  id: string;
  label: string;
  host: string;
  port: number;
  /** Região, para agrupar na lista. */
  region: string;
}

/** Clusters testados no ar em 07/12/2026. */
export const CLUSTERS: ClusterNode[] = [
  { id: 've7cc', label: `VE7CC — CC Cluster (${t('Canadá')})`, host: 'dxc.ve7cc.net', port: 23, region: t('América do Norte') },
  { id: 'w3lpl', label: `W3LPL (${t('EUA')})`, host: 'w3lpl.net', port: 7373, region: t('América do Norte') },
  { id: 'k3lr', label: `K3LR (${t('EUA')})`, host: 'dx.k3lr.com', port: 23, region: t('América do Norte') },
  { id: 'k1ttt', label: `K1TTT (${t('EUA')})`, host: 'k1ttt.net', port: 7373, region: t('América do Norte') },
  { id: 'nc7j', label: `NC7J — AR-Cluster (${t('EUA')})`, host: 'dxc.nc7j.com', port: 7373, region: t('América do Norte') },
  { id: 'wa9pie', label: `WA9PIE — DXSpider (${t('EUA')})`, host: 'dxc.wa9pie.net', port: 8000, region: t('América do Norte') },
  { id: 'k0xm', label: `K0XM (${t('EUA')})`, host: 'dxc.k0xm.net', port: 7300, region: t('América do Norte') },
  { id: 'dxfun', label: `DXFun (${t('EUA')})`, host: 'dxfun.com', port: 8000, region: t('América do Norte') },
  { id: 'gb7djk', label: `GB7DJK — DXSpider (${t('Inglaterra')})`, host: 'gb7djk.dxcluster.net', port: 7300, region: t('Europa') },
  { id: 'dxspideruk', label: `DXSpider UK (${t('Inglaterra')})`, host: 'dxspider.co.uk', port: 7300, region: t('Europa') },
  { id: 'db0sue', label: `DB0SUE (${t('Alemanha')})`, host: 'db0sue.de', port: 8000, region: t('Europa') },
  { id: 'on0dxk', label: `ON0DXK (${t('Bélgica')})`, host: 'on0dxk.dyndns.org', port: 8000, region: t('Europa') },
  { id: 'hamqth', label: `HamQTH (${t('Rep. Tcheca')})`, host: 'hamqth.com', port: 7300, region: t('Europa') },
  { id: 'rbn', label: 'RBN — Skimmers CW/RTTY', host: 'telnet.reversebeacon.net', port: 7000, region: 'Reverse Beacon Network' },
  { id: 'rbn-ft', label: 'RBN — FT8/FT4', host: 'telnet.reversebeacon.net', port: 7001, region: 'Reverse Beacon Network' },
  // programa de decodificação/cluster rodando neste PC (porta telnet mais comum)
  { id: 'local', label: t('Neste computador (outro programa)'), host: '127.0.0.1', port: 7300, region: t('Local') },
];

export interface SpotItem {
  spotter: string;
  freqKhz: number;
  call: string;
  comment: string;
  time: string;
  /** Quando chegou (ms), para envelhecer. */
  at: number;
  band: string;
  mode: string;
  /** Fonte do Super Cluster ("main" = o cluster principal). */
  source?: string;
}

/**
 * Faixas digitais mais comuns (kHz): FT8, FT4 e similares. Em 80 m as duas se encostam: 3575 é o
 * mostrador do FT4, então o FT8 vai até ali.
 */
export const DIGI: [number, number, string][] = [
  [1840, 1843, 'FT8'], [3573, 3575, 'FT8'], [3575, 3578, 'FT4'], [5357, 5358, 'FT8'], [7074, 7077, 'FT8'],
  [7047, 7050, 'FT4'], [10136, 10139, 'FT8'], [10140, 10143, 'FT4'], [14074, 14077, 'FT8'], [14080, 14083, 'FT4'],
  [18100, 18103, 'FT8'], [18104, 18107, 'FT4'], [21074, 21077, 'FT8'], [21140, 21143, 'FT4'], [24915, 24918, 'FT8'],
  [24919, 24922, 'FT4'], [28074, 28077, 'FT8'], [28180, 28183, 'FT4'], [50313, 50316, 'FT8'], [50318, 50321, 'FT4'],
];

/** Fim do segmento de CW por banda (kHz), plano da IARU Região 2 simplificado. */
export const CW_TOP: Record<string, number> = {
  '160m': 1840, '80m': 3570, '60m': 5355, '40m': 7040, '30m': 10150, '20m': 14070, '17m': 18095,
  '15m': 21070, '12m': 24915, '10m': 28070, '6m': 50100, '2m': 144150,
};

/** Modo do spot: primeiro o que está escrito no comentário, senão pela frequência. */
export function spotMode(freqKhz: number, comment: string): string {
  const c = comment.toUpperCase();
  for (const m of ['FT8', 'FT4', 'RTTY', 'PSK31', 'PSK', 'JT65', 'MSK144', 'Q65', 'SSTV', 'CW', 'SSB', 'USB', 'LSB', 'FM', 'AM']) {
    if (new RegExp(`\\b${m}\\b`).test(c)) return m === 'USB' || m === 'LSB' ? 'SSB' : m === 'PSK' ? 'PSK31' : m;
  }
  for (const [a, b, m] of DIGI) if (freqKhz >= a && freqKhz < b) return m;
  const band = bandOf(freqKhz / 1000);
  if (band && CW_TOP[band] && freqKhz < CW_TOP[band]) return 'CW';
  return 'SSB';
}

export function toSpotItem(s: { spotter: string; freqKhz: number; call: string; comment: string; time: string }, at = Date.now()): SpotItem | undefined {
  const band = bandOf(s.freqKhz / 1000);
  if (!band) return undefined;
  return { ...s, call: s.call.toUpperCase(), at, band, mode: spotMode(s.freqKhz, s.comment) };
}

/** Mesmo indicativo na mesma banda/frequência (±1 kHz) é o mesmo spot: fica só o mais novo. */
export function addSpot(list: SpotItem[], s: SpotItem, max = 300): SpotItem[] {
  const rest = list.filter((x) => !(x.call === s.call && x.band === s.band && Math.abs(x.freqKhz - s.freqKhz) <= 1));
  return [s, ...rest].slice(0, max);
}
