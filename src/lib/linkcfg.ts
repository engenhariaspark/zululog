/** Configuração da ligação com outros programas e funções sem estado. */
import { t } from './i18n';

export interface Program {
  name: string;
  path: string;
  args: string;
  /** Abrir junto com o Papa Yankee Logger. */
  auto: boolean;
}

export interface LinkSettings {
  n1mm: boolean;
  n1mmPort: number;
  js8: boolean;
  js8Port: number;
  /** Aceitar QSOs de outro micro da rede (padrão: só deste PC). */
  lan?: boolean;
  /** Seguir indicativo/frequência/modo do FLDigi (XML-RPC). */
  fldigi: boolean;
  fldigiHost: string;
  fldigiPort: number;
  /** Repassar cada QSO gravado (Logged ADIF do WSJT-X) a outro programa. */
  forward: boolean;
  fwdHost: string;
  fwdPort: number;
  programs: Program[];
}

export const emptyLinks: LinkSettings = {
  n1mm: false,
  n1mmPort: 12060,
  js8: false,
  js8Port: 2242,
  fldigi: false,
  fldigiHost: '127.0.0.1',
  fldigiPort: 7362,
  forward: false,
  fwdHost: '127.0.0.1',
  fwdPort: 2238,
  programs: [],
};

/** Nome do modem do FLDigi → modo do Papa Yankee Logger ("BPSK31" → "PSK31"). Vazio se não souber. */
export function fldigiMode(modem: string): string {
  const m = modem.trim().toUpperCase();
  if (!m) return '';
  if (m === 'BPSK31' || m === 'PSK31') return 'PSK31';
  if (m.startsWith('RTTY')) return 'RTTY';
  if (m === 'CW') return 'CW';
  if (m.startsWith('JS8')) return 'JS8';
  return '';
}

/** Portas repetidas entre as escutas (WSJT-X, N1MM, JS8Call). */
export function portClash(c: LinkSettings, wsjtxPort: number | null): string {
  const used: [string, number][] = [];
  if (wsjtxPort) used.push(['WSJT-X', wsjtxPort]);
  if (c.n1mm) used.push(['N1MM/FLDigi', Number(c.n1mmPort)]);
  if (c.js8) used.push(['JS8Call', Number(c.js8Port)]);
  if (c.forward && /^(127\.|localhost$)/.test(c.fwdHost.trim())) used.push([t('o repasse de QSOs'), Number(c.fwdPort)]);
  for (let i = 0; i < used.length; i++) for (let j = i + 1; j < used.length; j++) if (used[i][1] === used[j][1]) return t('{0} e {1} na porta {2}', used[i][0], used[j][0], used[i][1]);
  return '';
}
