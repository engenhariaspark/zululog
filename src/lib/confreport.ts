/**
 * Relatório das confirmações recém-baixadas (LoTW, eQSL, QRZ): quais QSOs confirmaram agora
 * e o que cada um trouxe de novo para o DXCC (país, banda ou modo confirmados pela primeira vez).
 */
import { modeGroup } from './bands';
import type { Confirmation, QslService } from './qsl';
import type { Qso } from './types';
import { isConfirmed } from './worked';

/** O que a confirmação trouxe de novo para o DXCC. */
export type ConfTag = 'dxcc' | 'banda' | 'modo';

export interface ConfRow {
  qso: Qso;
  tags: ConfTag[];
}

export interface ConfReport {
  service: QslService;
  /** quando baixou (ISO) */
  when: string;
  rows: ConfRow[];
  /** confirmações que não acharam QSO no log */
  missing: Confirmation[];
  /** contagem das marcas */
  newDxcc: number;
  newBand: number;
  newMode: number;
}

const entity = (q: Qso): string => (q.dxcc ? `#${q.dxcc}` : (q.country ?? '').trim().toUpperCase());

/**
 * `before`: o log antes do download; `fresh`: os QSOs (já atualizados) que confirmaram agora.
 * Conta como "novo" quando, antes, nenhum QSO daquele país (e banda/grupo de modo) estava
 * confirmado para o DXCC (LoTW ou cartão). Confirmação só do eQSL não conta para o DXCC.
 */
export function confirmationReport(
  service: QslService,
  before: Qso[],
  fresh: Qso[],
  missing: Confirmation[] = [],
  when = new Date().toISOString(),
): ConfReport {
  const ent = new Set<string>();
  const band = new Set<string>();
  const mode = new Set<string>();
  for (const q of before) {
    if (!isConfirmed(q)) continue;
    const e = entity(q);
    if (!e) continue;
    ent.add(e);
    band.add(`${e}|${q.band}`);
    mode.add(`${e}|${modeGroup(q.mode)}`);
  }
  const rows: ConfRow[] = [];
  let newDxcc = 0;
  let newBand = 0;
  let newMode = 0;
  for (const q of [...fresh].sort((a, b) => a.start.localeCompare(b.start))) {
    const tags: ConfTag[] = [];
    const e = entity(q);
    if (e && isConfirmed(q)) {
      const kb = `${e}|${q.band}`;
      const km = `${e}|${modeGroup(q.mode)}`;
      if (!ent.has(e)) {
        tags.push('dxcc');
        ent.add(e);
        newDxcc++;
      }
      if (!band.has(kb)) {
        tags.push('banda');
        band.add(kb);
        newBand++;
      }
      if (!mode.has(km)) {
        tags.push('modo');
        mode.add(km);
        newMode++;
      }
    }
    rows.push({ qso: q, tags });
  }
  return { service, when, rows, missing, newDxcc, newBand, newMode };
}
