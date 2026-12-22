/** Memórias e macros do manipulador de CW (como as do Log4OM/N1MM). */
import { factoryName, t } from './i18n';

export interface CwMemory {
  label: string;
  /** O nome ainda é o de fábrica (acompanha o idioma). */
  std?: boolean;
  text: string;
}

export interface CwContext {
  myCall: string;
  myName: string;
  myQth: string;
  myGrid: string;
  call: string;
  name: string;
  rst: string;
  /** Número de série do concurso (quando houver). */
  nr?: number;
}

/** Macros aceitas nas memórias. */
export const CW_MACROS: [string, string][] = [
  ['{MYCALL}', 'seu indicativo'],
  ['{CALL}', 'indicativo do QSO'],
  ['{RST}', 'RST enviado (9 vira N, 0 vira T se marcado)'],
  ['{NAME}', 'nome do colega'],
  ['{MYNAME}', 'seu nome'],
  ['{MYQTH}', 'sua cidade'],
  ['{MYGRID}', 'seu grid'],
  ['{NR}', 'número de série'],
  ['{LOG}', 'grava o QSO depois de mandar'],
];

const FACTORY: CwMemory[] = [
  { label: 'CQ', text: 'CQ CQ DE {MYCALL} {MYCALL} K' },
  { label: 'Troca', text: '{CALL} DE {MYCALL} GM UR RST {RST} {RST} NAME {MYNAME} QTH {MYQTH} HW? {CALL} DE {MYCALL} KN' },
  { label: 'TU 73', text: '{CALL} TNX QSO 73 DE {MYCALL} <SK> {LOG}' },
  { label: 'Meu', text: '{MYCALL}' },
  { label: 'Dele', text: '{CALL}' },
  { label: 'RST', text: '{RST} {RST}' },
  { label: 'AGN?', text: 'AGN?' },
  { label: 'QRZ?', text: 'QRZ? DE {MYCALL}' },
];

/** Memórias de fábrica, com o nome do botão no idioma da tela (o texto do CW é o mesmo em todos). */
export const DEFAULT_MEMORIES: CwMemory[] = FACTORY.map((m) => ({ ...m, label: t(m.label), std: true }));

/** Memórias guardadas sobre as de fábrica: nome que ninguém mudou acompanha o idioma. */
export const localMemories = (saved: Partial<CwMemory>[]): CwMemory[] =>
  FACTORY.map((d, i) => {
    const m = { ...d, ...(saved[i] ?? {}) };
    const f = factoryName(m.label, d.label, m.std);
    return { ...m, label: f.name, std: f.std };
  });

/** "599" → "5NN" (números cortados, como no concurso). */
export function cutNumbers(s: string): string {
  return s.replace(/9/g, 'N').replace(/0/g, 'T');
}

/** Troca as macros pelo texto. Devolve também se pediu para gravar o QSO ({LOG}). */
export function expandCw(text: string, c: CwContext, cut = false): { text: string; log: boolean } {
  let log = false;
  const first = (s: string) => s.trim().split(/\s+/)[0] ?? '';
  const out = text.replace(/\{(\w+)\}/g, (m, k: string) => {
    switch (k.toUpperCase()) {
      case 'MYCALL':
        return c.myCall;
      case 'CALL':
        return c.call;
      case 'RST':
        return cut ? cutNumbers(c.rst || '599') : c.rst || '599';
      case 'NAME':
        return first(c.name);
      case 'MYNAME':
        return first(c.myName);
      case 'MYQTH':
        return c.myQth;
      case 'MYGRID':
        return c.myGrid.slice(0, 4);
      case 'NR': {
        const n = String(c.nr ?? 1).padStart(3, '0');
        return cut ? cutNumbers(n) : n;
      }
      case 'LOG':
        log = true;
        return '';
      default:
        return m;
    }
  });
  return { text: out.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase(), log };
}
