/** Envio automático e agenda (como o Program Scheduler do Log4OM): o que fazer e quando. */

export type UpSvc = 'lotw' | 'eqsl' | 'clublog' | 'qrz' | 'wavelog' | 'hrdlog';
export type DownSvc = 'lotw' | 'eqsl' | 'qrz';

export const UP_LABEL: Record<UpSvc, string> = {
  lotw: 'LoTW',
  eqsl: 'eQSL',
  clublog: 'ClubLog',
  qrz: 'QRZ.com',
  wavelog: 'Wavelog/Cloudlog',
  hrdlog: 'Ham365',
};

export interface AutoSettings {
  /** Mandar logo depois de gravar cada QSO. */
  onSave: UpSvc[];
  /** Mandar o que estiver pendente de tempos em tempos. */
  every: UpSvc[];
  everyMin: number;
  /** Buscar confirmações de tempos em tempos. */
  down: DownSvc[];
  downHours: number;
  /** Só QSOs a partir desta data (AAAA-MM-DD), para o automático não mandar o log antigo inteiro. */
  since: string;
  lastUp: number;
  lastDown: number;
}

export const emptyAuto: AutoSettings = { onSave: [], every: [], everyMin: 30, down: [], downHours: 12, since: '', lastUp: 0, lastDown: 0 };

/** Espera depois de gravar, para juntar QSOs feitos em sequência num envio só. */
export const SAVE_DELAY_MS = 20_000;

/** Hora da última vez; no futuro = gravada com o relógio do PC adiantado, e não vale. */
const past = (last: number, now: number) => (last > now ? 0 : last);

/** Serviços cujo envio periódico venceu agora. */
export function dueUploads(c: AutoSettings, now: number): UpSvc[] {
  if (!c.every.length || !(c.everyMin > 0)) return [];
  return now - past(c.lastUp, now) >= c.everyMin * 60_000 ? [...c.every] : [];
}

/** Serviços cuja busca de confirmações venceu agora. */
export function dueDownloads(c: AutoSettings, now: number): DownSvc[] {
  if (!c.down.length || !(c.downHours > 0)) return [];
  return now - past(c.lastDown, now) >= c.downHours * 3_600_000 ? [...c.down] : [];
}

/** O QSO entra no envio automático? (a partir da data escolhida) */
export function inAutoScope(c: Pick<AutoSettings, 'since'>, start: string): boolean {
  return !c.since || start.slice(0, 10) >= c.since;
}

/** Próximo horário (ms) de alguma tarefa da agenda, ou null se não tem agenda. */
export function nextRun(c: AutoSettings, now = Date.now()): number | null {
  const t: number[] = [];
  if (c.every.length && c.everyMin > 0) t.push(past(c.lastUp, now) + c.everyMin * 60_000);
  if (c.down.length && c.downHours > 0) t.push(past(c.lastDown, now) + c.downHours * 3_600_000);
  return t.length ? Math.min(...t) : null;
}
