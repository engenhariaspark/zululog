/**
 * Atividade no LoTW: a ARRL publica a data do último envio de cada indicativo
 * (https://lotw.arrl.org/lotw-user-activity.csv: "INDICATIVO,aaaa-mm-dd,hh:mm:ss").
 */
import { baseCall } from './clubs';

export const LOTW_ACTIVITY_URL = 'https://lotw.arrl.org/lotw-user-activity.csv';

export function parseLotwActivity(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z0-9/]+),(\d{4}-\d{2}-\d{2})/i.exec(line.trim());
    if (m) out.push([m[1].toUpperCase(), m[2]]);
  }
  return out;
}

export type LotwLevel = 'recente' | 'antigo' | 'parado' | 'nunca';

export interface LotwStatus {
  level: LotwLevel;
  /** aaaa-mm-dd do último envio */
  date?: string;
  days?: number;
}

/**
 * recente = enviou nos últimos 3 meses (vale esperar a confirmação);
 * antigo = 3 a 12 meses; parado = mais de 1 ano; nunca = não está na lista.
 */
export function lotwStatus(list: Map<string, string>, call: string, today = new Date()): LotwStatus {
  const c = call.trim().toUpperCase();
  const date = list.get(c) ?? list.get(baseCall(c));
  if (!date) return { level: 'nunca' };
  const days = Math.max(0, Math.floor((today.getTime() - Date.parse(date + 'T00:00:00Z')) / 86_400_000));
  return { level: days <= 90 ? 'recente' : days <= 365 ? 'antigo' : 'parado', date, days };
}
