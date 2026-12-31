/** Confirmações do LoTW e do eQSL: achar o QSO do log que corresponde a cada confirmação. */
import { CtyDb } from './dxcc';
import { satKey } from './satname';
import { t } from './i18n';
import { toAdifMode } from './bands';
import { otherSecond, parseAdif, recordToQso, qsoToRecord, type AdifRecord } from './adif';
import { modeGroup, modesAgree } from './bands';
export { modesAgree };
import { compare, compareMode, differ, ident, type Ident } from './contact';
import { isSat } from './entity';
import { distanceKm, gridToLatLon } from './geo';
import type { Entity, Qso } from './types';

export interface QslSettings {
  lotwUser: string;
  lotwPassword: string;
  tqslPath: string;
  location: string;
  /** última busca de confirmações (AAAA-MM-DD) de cada serviço + conta + arquivo de log */
  since: Record<string, string>;
  eqslUser: string;
  eqslPassword: string;
  eqslNick: string;
  /** token pessoal do Club Log (cl_…), criado em Settings → API */
  clublogToken: string;
  /** indicativo do log no ClubLog (vazio = o da estação) */
  clublogCall: string;
  /** o Club Log recusou o token ou o indicativo: não manda mais até trocar (texto do erro) */
  clublogStop: string;
  /** limite de pedidos: não manda nada antes deste instante (ms) */
  clublogWait: number;
  /** quantos pedidos seguidos ao Club Log ficaram sem resposta */
  clublogDrops: number;
  /** chave de API do logbook do QRZ.com (não é a senha) */
  qrzlogKey: string;
  /** Wavelog/Cloudlog no servidor do próprio radioamador */
  wavelogUrl: string;
  wavelogKey: string;
  wavelogStation: string;
  /** destino usado até a 0.31.5, quando a marca no QSO não dizia para onde foi */
  wavelogFirst?: string;
  /** até a 0.31.20 a marca não distinguia maiúsculas no caminho: a marca antiga e o destino para o qual ela vale */
  wavelogOld?: { target: string; mark: string };
  /** Ham365 (antigo HRDlog.net): indicativo e código de envio (upload code) */
  hrdlogCall: string;
  hrdlogCode: string;
}

export const emptyQsl: QslSettings = {
  lotwUser: '',
  lotwPassword: '',
  tqslPath: '',
  location: '',
  since: {},
  eqslUser: '',
  eqslPassword: '',
  eqslNick: '',
  clublogToken: '',
  clublogCall: '',
  clublogStop: '',
  clublogWait: 0,
  clublogDrops: 0,
  qrzlogKey: '',
  wavelogUrl: '',
  wavelogKey: '',
  wavelogStation: '1',
  hrdlogCall: '',
  hrdlogCode: '',
};

export type QslService = 'lotw' | 'eqsl' | 'qrz';

export interface Confirmation {
  call: string;
  start: string;
  band: string;
  mode: string;
  /** o modo exato dentro da família (JT65B, OLIVIA 8/250) */
  submode?: string;
  /** data da confirmação AAAAMMDD */
  date?: string;
  /** campos que a confirmação traz e o QSO pode não ter */
  fields: Record<string, string>;
  /** dois QSOs do log servem igualmente: fica para o operador decidir */
  ambiguous?: boolean;
  /** satélite (SAT_NAME) quando a confirmação é de QSO por satélite; '' = não disse qual */
  sat?: string;
  /** propagação que a confirmação diz (TR, EME, SAT…) */
  prop?: string;
  /** outra confirmação do mesmo QSO, na mesma busca, diz o contrário desta: nenhuma das duas vale sozinha */
  conflict?: boolean;
  /** o seu indicativo nesse QSO, quando o serviço diz (LoTW, QRZ) */
  own?: string;
  /** o QSO do log que casaria se não fosse o modo, que é outro (FT8 × FT4) */
  otherMode?: string;
  /** o QSO do log que casaria se não fosse o país: o serviço diz outro (fields.DXCC) */
  otherDxcc?: { id?: number; dxcc?: number; country?: string };
}

/** Lê o ADIF de confirmações (LoTW lotwreport.adi ou eQSL inbox). */
export function parseConfirmations(adif: string, which: QslService): Confirmation[] {
  return confirmationsOf(parseAdif(adif, true).records, which);
}

export function confirmationsOf(records: AdifRecord[], which: QslService): Confirmation[] {
  const out: Confirmation[] = [];
  for (const r of records) {
    if (which === 'lotw' && r.QSL_RCVD && r.QSL_RCVD.toUpperCase() !== 'Y') continue;
    const q = recordToQso(r);
    if (!q) continue;
    const own = (r.STATION_CALLSIGN || r.APP_LOTW_OWNCALL || '').trim().toUpperCase();
    const fields: Record<string, string> = {};
    for (const k of ['STATE', 'CNTY', 'IOTA', 'GRIDSQUARE', 'CQZ', 'ITUZ', 'DXCC', 'COUNTRY']) if (r[k]) fields[k] = r[k];
    out.push({
      call: q.call,
      start: q.start,
      band: q.band,
      mode: q.mode,
      ...(q.submode ? { submode: q.submode } : {}),
      date: which === 'lotw' ? r.QSLRDATE : r.QSLRDATE ?? r.RCVD_DATE,
      fields,
      // igual ao do outro lado: o arquivo está contado do ponto de vista dele
      ...(own && base(own) !== base(q.call) ? { own } : {}),
      ...(isSat(q) || r.SAT_NAME ? { sat: satKey(r.SAT_NAME) } : {}),
      ...(r.PROP_MODE?.trim() ? { prop: r.PROP_MODE.trim().toUpperCase() } : {}),
    });
  }
  return out;
}

const base = (c: string) => {
  const parts = c.toUpperCase().split('/');
  return parts.reduce((a, b) => (b.length > a.length ? b : a), '');
};

/**
 * Acha no log o QSO da confirmação: mesmo indicativo (sem /P etc.), mesma banda,
 * modo compatível e horário com diferença de até 30 minutos. Primeiro vale a identidade (o seu indicativo,
 * o satélite, o indicativo e o modo exatamente iguais), depois o mais perto no horário. Pistas que se contradizem, ou
 * empate entre QSOs diferentes, devolvem 'ambiguous': escolher por conta própria confirmaria o QSO errado.
 * Se a confirmação diz qual era o seu indicativo, QSO feito com outro não serve (PR8EP não é PR8EP/P).
 */
export function matchConfirmation(log: Qso[], c: Confirmation, byCall?: Map<string, Qso[]>, modeOk: ModeOk = modeFits, entityOf?: EntityOf): Qso | 'ambiguous' | undefined {
  const same = byCall ? (byCall.get(base(c.call)) ?? []) : log.filter((q) => base(q.call) === base(c.call));
  const me = identOf(c);
  // outro satélite nunca serve; e, havendo QSO do mesmo tipo (satélite ou não), o do outro tipo não disputa.
  // Confirmação que não fala de satélite ainda pode ser de um QSO por satélite (o eQSL às vezes omite)
  const list = same.filter((q) => {
    const r = compare(ident(q), me, true);
    return r.sat !== 'nao' && r.prop !== 'nao' && r.station !== 'nao' && !elsewhere(q, c, entityOf);
  });
  const alike = (q: Qso) => (c.sat !== undefined) === (isSat(q) || !!q.extra?.SAT_NAME);
  const hit = nearest(list.filter(alike), c, modeOk);
  // confirmação por satélite nunca vale para um QSO terrestre: contaria no DXCC errado
  if (hit || c.sat !== undefined) return hit;
  return nearest(list.filter((q) => !alike(q)), c, modeOk);
}

/** A confirmação, na forma em que se comparam contatos. */
const identOf = (c: Confirmation): Ident => ({ mode: c.mode, submode: c.submode, station: c.own ?? '', prop: c.sat !== undefined ? 'SAT' : (c.prop ?? ''), sat: c.sat ?? '', dxcc: Number(c.fields.DXCC) || 0 });

/** Número DXCC de um indicativo, pela base de países. */
export type EntityOf = (call: string) => number | undefined;

/** EA8/K1ABC e K1ABC são a mesma pessoa em países diferentes: uma confirmação não serve para o outro. /P, /QRP e /4 não mudam o país. */
function elsewhere(q: Qso, c: Confirmation, entityOf?: EntityOf): boolean {
  // o país que o serviço diz manda: com o indicativo igual ou não, confirmar o outro daria o crédito à entidade errada
  const dxcc = Number(c.fields.DXCC) || 0;
  if (dxcc && q.dxcc) return dxcc !== q.dxcc;
  const [a, b] = [c.call, q.call].map((x) => x.trim().toUpperCase());
  if (a === b) return false;
  const [x, y] = [entityOf?.(a), entityOf?.(b)];
  if (x || y) return x !== y;
  // sem número nenhum: o prefixo antes ou depois da barra
  const place = (s: string) => {
    const p = CtyDb.basePart(s.split('/').filter((z) => !/^\d$/.test(z)).join('/'));
    return p === undefined ? 'MM' : p === base(s) ? '' : p;
  };
  return place(a) !== place(b);
}

type ModeOk = (q: Qso, c: Confirmation) => boolean;
const modeFits: ModeOk = (q, c) => compareMode(q, c) !== 'nao';

function nearest(list: Qso[], c: Confirmation, modeOk: ModeOk): Qso | 'ambiguous' | undefined {
  const t = Date.parse(c.start);
  const me = identOf(c);
  const cand = list
    .filter((q) => q.band === c.band && modeOk(q, c))
    .map((q) => {
      const r = compare(ident(q), me, true);
      return {
        q,
        d: Math.abs(Date.parse(q.start) - t),
        // pistas que batem exatamente
        hits: [
          !!me.station && r.station === 'sim',
          !!me.sat && r.sat === 'sim',
          (me.prop === 'EME' || me.prop === 'SAT') && r.prop === 'sim',
          q.call.toUpperCase() === c.call.toUpperCase(),
          r.mode === 'sim' || (!c.submode && q.mode === c.mode),
        ],
        // e quantas coisas que a confirmação diz o QSO também diz: desempata o mesmo contato gravado duas vezes
        exact: [r.mode === 'sim', !!me.station && r.station === 'sim', !!me.sat && r.sat === 'sim', !!me.prop && r.prop === 'sim', !!me.dxcc && r.dxcc === 'sim'].filter(Boolean).length,
      };
    })
    .filter((x) => x.d <= 30 * 60_000);
  if (!cand.length) return undefined;
  // os que batem em tudo o que algum outro bate; nenhum assim = as pistas se contradizem
  const top = cand.filter((x) => x.hits.every((h, i) => h || !cand.some((y) => y.hits[i])));
  if (!top.length) return 'ambiguous';
  const bestDiff = Math.min(...top.map((x) => x.d));
  // o de identidade certa está longe e há outro bem mais perto no horário: também é contradição
  if (cand.some((x) => x.d < bestDiff - 10 * 60_000)) return 'ambiguous';
  const best = top.filter((x) => x.d === bestDiff).sort((a, b) => b.exact - a.exact);
  if (best.some((x) => x.q.start !== best[0].q.start)) return 'ambiguous';
  // confirmação sem os segundos (12:00) serve para todos os do minuto
  // e o do minuto que ela diz disputa com o do minuto vizinho, mesmo mais longe dos :00 (0.48.7)
  const near = c.start.endsWith(':00Z') ? top.filter((x) => [best[0].q.start, c.start].some((s) => x.q.start.slice(0, 16) === s.slice(0, 16))) : best;
  // dois contatos diferentes que ela não distingue (JT65A e JT65B, dois países): escolher confirmaria o errado.
  // O mesmo QSO gravado duas vezes não é dúvida; dois do mesmo minuto com segundos diferentes são (0.38.2)
  return near.some((x, i) => near.slice(i + 1).some((y) => differ(ident(x.q), ident(y.q)) || otherSecond(x.q.start, y.q.start))) ? 'ambiguous' : best[0].q;
}

export function indexByCall(log: Qso[]): Map<string, Qso[]> {
  const m = new Map<string, Qso[]>();
  for (const q of log) {
    const k = base(q.call);
    const l = m.get(k);
    if (l) l.push(q);
    else m.set(k, [q]);
  }
  return m;
}

/** O QSO já estava confirmado por este serviço? */
export function confirmedBy(q: Qso, which: QslService): boolean {
  if (which === 'lotw') return q.lotwRcvd === 'Y';
  if (which === 'eqsl') return q.eqslRcvd === 'Y';
  return q.extra?.QRZCOM_QSO_DOWNLOAD_STATUS === 'Y';
}

const PLACE = ['STATE', 'CNTY', 'IOTA', 'CQZ', 'ITUZ'];

/**
 * As confirmações que caíram no mesmo QSO, numa só; undefined se elas se contradizem (dois países, dois modos, satélite
 * e terrestre). Concordam no contato e não no lugar (dois estados, dois grids): confirmam, mas o lugar não é gravado,
 * para o QSO não ficar com o estado de uma e o grid da outra. A ordem em que chegaram não muda nada.
 */
function mergeConfirmations(list: Confirmation[]): Confirmation | undefined {
  if (list.length === 1) return list[0];
  const ids = list.map(identOf);
  if (ids.some((a, i) => ids.slice(i + 1).some((b) => differ(a, b, true)))) return undefined;
  const all = (k: string) => [...new Set(list.map((c) => (c.fields[k] ?? '').trim().toUpperCase()).filter(Boolean))].sort((a, b) => b.length - a.length);
  const grids = all('GRIDSQUARE');
  const clash = PLACE.some((k) => all(k).length > 1) || grids.some((g) => !grids[0].startsWith(g));
  const fields: Record<string, string> = {};
  for (const k of ['DXCC', 'COUNTRY', ...(clash ? [] : ['GRIDSQUARE', ...PLACE])]) {
    const v = k === 'GRIDSQUARE' ? list.map((c) => c.fields[k] ?? '').sort((a, b) => b.length - a.length)[0] : list.find((c) => c.fields[k])?.fields[k];
    if (v) fields[k] = v;
  }
  return { ...list[0], date: list.map((c) => c.date ?? '').sort().pop() || undefined, fields };
}

/** O QSO com a confirmação aplicada (cópia nova). */
function confirmWith(orig: Qso, c: Confirmation, which: QslService): Qso {
  const cur: Qso = { ...orig, extra: { ...orig.extra } };
  if (which === 'lotw') {
    cur.lotwRcvd = 'Y';
    cur.lotwSent = 'Y';
    if (c.date) cur.extra.LOTW_QSLRDATE = c.date;
  } else if (which === 'qrz') {
    cur.extra.QRZCOM_QSO_UPLOAD_STATUS = 'Y';
    cur.extra.QRZCOM_QSO_DOWNLOAD_STATUS = 'Y';
    if (c.date) cur.extra.QRZCOM_QSO_DOWNLOAD_DATE = c.date;
  } else {
    // só o recebido: o nosso cartão pode nunca ter sido mandado
    cur.eqslRcvd = 'Y';
    if (c.date) cur.extra.EQSL_QSLRDATE = c.date;
  }
  if (c.fields.STATE && !cur.extra.STATE) cur.extra.STATE = c.fields.STATE;
  if (c.fields.CNTY && !cur.extra.CNTY) cur.extra.CNTY = c.fields.CNTY;
  if (c.fields.IOTA && !cur.extra.IOTA) cur.extra.IOTA = c.fields.IOTA;
  if (c.fields.GRIDSQUARE && !cur.grid) cur.grid = c.fields.GRIDSQUARE;
  const num = (k: string, max: number) => {
    const n = Number(c.fields[k]);
    return Number.isInteger(n) && n > 0 && n <= max ? n : undefined;
  };
  if (!cur.dxcc && num('DXCC', 999)) {
    cur.dxcc = num('DXCC', 999);
    // o nome vem junto com o código: um país escrito sem código (log importado) pode ser de outra entidade
    if (c.fields.COUNTRY) cur.country = c.fields.COUNTRY;
    else if (cur.country) cur.country = undefined;
  }
  cur.cqz ||= num('CQZ', 40);
  cur.ituz ||= num('ITUZ', 90);
  return cur;
}

/** Aplica as confirmações; devolve só os QSOs que mudaram (cópias novas). */
export function applyConfirmations(
  log: Qso[],
  confs: Confirmation[],
  which: QslService,
  entityOf?: EntityOf,
): { changed: Qso[]; unmatched: number; fresh: Qso[]; missing: Confirmation[] } {
  const idx = indexByCall(log);
  const of = confs.map((c) => matchConfirmation(log, c, idx, undefined, entityOf));
  const groups = new Map<Qso, Confirmation[]>();
  of.forEach((q, i) => {
    if (!q || q === 'ambiguous') return;
    const g = groups.get(q);
    if (g) g.push(confs[i]);
    else groups.set(q, [confs[i]]);
  });
  const changed = new Map<Qso, Qso>();
  const clash = new Set<Qso>();
  for (const [orig, list] of groups) {
    const c = mergeConfirmations(list);
    if (!c) {
      clash.add(orig);
      continue;
    }
    const cur = confirmWith(orig, c, which);
    const same =
      orig.lotwRcvd === cur.lotwRcvd &&
      orig.eqslRcvd === cur.eqslRcvd &&
      orig.grid === cur.grid &&
      orig.dxcc === cur.dxcc &&
      orig.country === cur.country &&
      orig.cqz === cur.cqz &&
      orig.ituz === cur.ituz &&
      JSON.stringify(orig.extra) === JSON.stringify(cur.extra) &&
      orig.lotwSent === cur.lotwSent &&
      orig.eqslSent === cur.eqslSent;
    if (!same) changed.set(orig, cur);
  }
  const missing: Confirmation[] = [];
  confs.forEach((c, i) => {
    const orig = of[i];
    if (orig && orig !== 'ambiguous') {
      if (clash.has(orig)) missing.push({ ...c, conflict: true });
      return;
    }
    const near = orig ? undefined : matchConfirmation(log, c, idx, (q, x) => modeGroup(q.mode) === modeGroup(x.mode), entityOf);
    const { DXCC, ...fields } = c.fields;
    const abroad = !orig && !near && DXCC ? matchConfirmation(log, { ...c, fields }, idx, undefined, entityOf) : undefined;
    if (abroad && abroad !== 'ambiguous') missing.push({ ...c, otherDxcc: { id: abroad.id, dxcc: abroad.dxcc, country: abroad.country } });
    else missing.push(orig ? { ...c, ambiguous: true } : near && near !== 'ambiguous' ? { ...c, otherMode: near.submode || near.mode } : c);
  });
  const all = [...changed.entries()];
  // confirmados agora: não estavam confirmados por este serviço antes
  const fresh = all.filter(([o]) => !confirmedBy(o, which)).map(([, n]) => n);
  return { changed: all.map(([, n]) => n), unmatched: missing.length, fresh, missing };
}

/**
 * O QSO com o país que o serviço diz, e confirmado; undefined se ele não é mais o QSO do relatório (mudou de país, de
 * hora, de modo…). O que era do país antigo sai: estado, condado, IOTA e zonas, e o grid se ele não cabe no país novo.
 */
export function acceptCountry(q: Qso | undefined, c: Confirmation, which: QslService, entities: Entity[]): Qso | undefined {
  const n = Number(c.fields.DXCC);
  const dxcc = Number.isInteger(n) && n > 0 && n <= 999 ? n : 0;
  if (!q || !dxcc || !c.otherDxcc || q.id !== c.otherDxcc.id || q.dxcc !== c.otherDxcc.dxcc) return undefined;
  const of = (n: number | undefined) => entities.find((x) => x.dxcc === n && !x.waeOnly);
  const [was, now] = [of(q.dxcc), of(dxcc)];
  const at = gridToLatLon(q.grid ?? '');
  const gridFits = !!at && !!was && !!now && distanceKm(at, now) <= distanceKm(at, was);
  const { STATE: _s, CNTY: _c, IOTA: _i, ...extra } = q.extra;
  if (!gridFits) for (const k of ['LAT', 'LON', 'GRIDSQUARE_EXT', 'VUCC_GRIDS']) delete extra[k];
  const fixed: Qso = {
    ...q, dxcc, country: now?.name ?? c.fields.COUNTRY, cont: now?.cont, cqz: undefined, ituz: undefined,
    grid: c.fields.GRIDSQUARE || (gridFits ? q.grid : undefined), extra,
  };
  return matchConfirmation([fixed], c) === fixed ? confirmWith(fixed, c, which) : undefined;
}

/** ADIF enxuto para o eQSL (só o que ele usa). */
export function eqslAdif(qsos: Qso[], nick: string): string {
  const f = (k: string, v: string) => `<${k}:${[...v].length}>${v}`;
  const keep = ['CALL', 'QSO_DATE', 'TIME_ON', 'BAND', 'MODE', 'SUBMODE', 'RST_SENT', 'FREQ', 'PROP_MODE', 'SAT_NAME', 'COMMENT'];
  const lines = [f('PROGRAMID', 'Papa Yankee Logger'), '<EOH>'];
  for (const q of qsos) {
    const r = qsoToRecord(q);
    const parts = keep.filter((k) => r[k]).map((k) => f(k === 'COMMENT' ? 'QSLMSG' : k, r[k]));
    if (nick) parts.push(f('APP_EQSL_QTH_NICKNAME', nick));
    lines.push(parts.join(' ') + ' <EOR>');
  }
  return lines.join('\n');
}

/** Lê a resposta do eQSL: quantos entraram e se houve erro. */
export function eqslResult(html: string): { added: number; dups: number; error?: string } {
  const r = eqslReply(html);
  if (r.error) return { added: r.added, dups: r.dups, error: r.error };
  if (r.total !== null) return { added: r.added, dups: r.dups };
  return { added: 0, dups: r.dups, error: r.text.slice(0, 160) || 'resposta vazia' };
}

/** Um aviso do eQSL sobre um QSO ("Warning: Y=2026 M=12 D=01 PY1ZZ 20M SSB Bad Mode: XXX"). */
export interface EqslWarning {
  text: string;
  /** AAAAMMDD, quando o aviso diz */
  date?: string;
  /** HHMM, quando o aviso diz */
  time?: string;
  call?: string;
  dup: boolean;
}

/** Resposta do ImportADIF.cfm lida por inteiro. */
export interface EqslReply {
  added: number;
  /** "out of N": null quando a resposta não trouxe a linha Result */
  total: number | null;
  dups: number;
  warnings: EqslWarning[];
  /** erro que parou o envio (texto original do eQSL, sem o "Error:") */
  error?: string;
  /** data e hora do QSO em que o erro parou ("for date 20261201 12:34") */
  errorAt?: { date: string; time: string };
  /** a resposta sem HTML, para mostrar quando não der para entender */
  text: string;
}

/** A caixa de entrada não tem cartão novo desde a data pedida: "You have no log entries". Não é erro. */
export const eqslEmpty = (html: string): boolean => /\bno\s+(log\s+entries|records|QSLs|eQSLs)\b/i.test(eqslReply(html).text);

export function eqslReply(html: string): EqslReply {
  const text = html
    // o programa e o título da página não são resposta: apareciam no lugar dela (0.39.1)
    .replace(/<(script|style|title)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = text.split(/(?=\b(?:Result|Information|Warning|Caution|Error):)/);
  const r: EqslReply = { added: 0, total: null, dups: 0, warnings: [], text };
  for (const raw of parts) {
    const p = raw.trim();
    const res = /^Result:\s*(\d+)\s+out of\s+(\d+)/i.exec(p);
    if (res) {
      r.added = Number(res[1]);
      r.total = Number(res[2]);
    } else if (/^Error:/i.test(p)) {
      if (r.error) continue;
      r.error = p.replace(/^Error:\s*/i, '').trim();
      const at = /for date (\d{8})\s+(\d{1,2}):?(\d{2})/i.exec(r.error);
      if (at) r.errorAt = { date: at[1], time: at[2].padStart(2, '0') + at[3] };
    } else if (/^Warning:/i.test(p)) {
      const w: EqslWarning = { text: p.replace(/^Warning:\s*/i, '').trim(), dup: /Duplicate/i.test(p) };
      const ymd = /Y=(\d{4})\s+M=(\d{1,2})\s+D=(\d{1,2})(?:\s+([A-Z0-9/]+))?/i.exec(p);
      if (ymd) {
        w.date = ymd[1] + ymd[2].padStart(2, '0') + ymd[3].padStart(2, '0');
        if (ymd[4] && !/^Time$/i.test(ymd[4])) w.call = ymd[4].toUpperCase();
      } else {
        const d = /\b(\d{8})\b/.exec(p);
        if (d) w.date = d[1];
      }
      const tm = /Time:\s*(\d{4})/i.exec(p);
      if (tm) w.time = tm[1];
      if (w.dup) r.dups++;
      r.warnings.push(w);
    }
  }
  return r;
}

/** Data AAAAMMDD e hora HHMM do QSO, como o eQSL escreve. */
export function eqslWhen(q: Qso): { date: string; time: string } {
  return { date: q.start.slice(0, 10).replace(/-/g, ''), time: q.start.slice(11, 16).replace(':', '') };
}

function warnMatches(w: EqslWarning, q: Qso): boolean {
  const { date, time } = eqslWhen(q);
  if (!w.date || w.date !== date) return false;
  if (w.call && w.call !== q.call.toUpperCase()) return false;
  if (w.time && w.time !== time) return false;
  return true;
}

/** O QSO tem o modo e a banda que o aviso cita? */
function warnSays(w: EqslWarning): (q: Qso) => boolean {
  const mode = /\bMode:\s*([A-Z0-9-]+)/i.exec(w.text)?.[1].toUpperCase();
  const band = /\b(\d+(?:\.\d+)?(?:CM|MM|M))\b/i.exec(w.text)?.[1].toLowerCase();
  return (q) => {
    const m = toAdifMode(q.mode, q.submode);
    return (!mode || [q.mode, q.submode, m.mode, m.submode].some((x) => x?.toUpperCase() === mode)) && (!band || q.band.toLowerCase() === band);
  };
}

/** Motivo do aviso em português (o texto do eQSL vai junto). */
export function eqslWarningPt(w: EqslWarning): string {
  const s = w.text;
  let m: RegExpExecArray | null;
  if (w.dup) return t('já estava no eQSL');
  if ((m = /Bad Mode:\s*(\S*)/i.exec(s))) return t('modo não aceito pelo eQSL ({0})', m[1] || t('vazio'));
  if (/Bad Band\/Freq/i.test(s)) return t('banda ou frequência não aceita pelo eQSL');
  if (/in Future/i.test(s)) return t('data/hora no futuro (confira o relógio do PC em UTC)');
  if (/Bad QSO Date/i.test(s)) return t('data inválida');
  if (/Bad QSO Time/i.test(s)) return t('hora inválida');
  if (/Bad Callsign/i.test(s)) return t('indicativo inválido');
  if (/Bad Sat_Mode/i.test(s)) return t('modo de satélite não aceito');
  return s;
}

/** Erro do eQSL em português, com o texto original no fim. */
export function eqslErrorPt(error: string): string {
  let m: RegExpExecArray | null;
  let pt = '';
  if ((m = /No match on APP_EQSL_QTH_NICKNAME:?\s*(.*)/i.exec(error)))
    pt = t('o apelido do QTH "{0}" não existe na sua conta do eQSL. Copie o QTH Nickname exato do eQSL (My Profile) ou deixe o campo em branco.', m[1].trim());
  else if ((m = /No match on eQSL_User\/eQSL_Pswd for date (\d{4})(\d\d)(\d\d)\s+(\S+)/i.exec(error)))
    pt = t('o eQSL não achou conta com esse usuário e senha para {0} UTC. Confira usuário e senha; se estiverem certos, o QTH cadastrado no eQSL (My Profile) não cobre essa data.', `${m[3]}/${m[2]}/${m[1]} ${m[4]}`);
  else if (/No match on eQSL_User\/eQSL_Pswd/i.test(error)) pt = t('usuário ou senha do eQSL não conferem.');
  else if (/No such (Callsign|User ?name)/i.test(error)) pt = t('usuário ou senha do eQSL não conferem.');
  else if (/Multiple accounts match/i.test(error))
    pt = t('você tem mais de um QTH no eQSL para essa data: preencha o Apelido do QTH com o QTH Nickname certo.');
  else if (/Missing eQSL_(User|Pswd)/i.test(error)) pt = t('faltou o usuário ou a senha do eQSL.');
  else if (/Missing ADIFData|did not contain a file/i.test(error)) pt = t('o eQSL não recebeu os QSOs.');
  else if (/\bdown\b/i.test(error)) pt = t('o eQSL está fora do ar agora; tente mais tarde.');
  return pt ? `${pt} (eQSL: "${error}")` : t('o eQSL respondeu: "{0}"', error);
}

/**
 * Depois de um lote aceito sem erro: quais QSOs dar como enviados e quais o eQSL recusou.
 * Só marca o lote todo quando as contas fecham (aceitos + duplicados + recusados = enviados);
 * se não der para saber quem foi recusado, marca só os duplicados e o resto vai de novo
 * no próximo envio (o que já entrou volta como duplicado e aí é marcado).
 */
export function eqslSettle(part: Qso[], r: EqslReply): { sent: Qso[]; rejected: { q: Qso; why: string; text: string }[]; sure: boolean } {
  const rejected = new Map<Qso, EqslWarning>();
  const dupOf = new Set<Qso>();
  let unmapped = 0;
  for (const w of r.warnings) {
    const hit = part.filter((q) => warnMatches(w, q));
    // dois do mesmo minuto: o modo ou a banda do aviso dizem qual; se não dizem, nenhum leva a culpa do outro (0.48.7)
    if (!w.dup && hit.length > 1) {
      const said = warnSays(w);
      const own = hit.filter((q) => said(q));
      const one = own.length ? own : hit;
      hit.length = 0;
      if (one.every((q) => q.band === one[0].band && q.mode === one[0].mode && q.submode === one[0].submode)) hit.push(...one);
    }
    if (w.dup) {
      if (hit.length === 1) dupOf.add(hit[0]);
      continue;
    }
    if (!hit.length) unmapped++;
    for (const q of hit) if (!rejected.has(q)) rejected.set(q, w);
  }
  const rej = [...rejected].map(([q, w]) => ({ q, why: eqslWarningPt(w), text: w.text }));
  const sure = r.total === part.length && !unmapped && r.added + r.dups + rejected.size === part.length;
  if (sure) return { sent: part.filter((q) => !rejected.has(q)), rejected: rej, sure };
  return { sent: part.filter((q) => dupOf.has(q) && !rejected.has(q)), rejected: rej, sure };
}

/** Link do arquivo .adi na página de download do eQSL. */
export function eqslDownloadLink(html: string): string | undefined {
  const m = /downloadedfiles[\\/]+([^"'\s>]+\.adi)/i.exec(html);
  return m ? `https://www.eqsl.cc/downloadedfiles/${m[1]}` : undefined;
}
