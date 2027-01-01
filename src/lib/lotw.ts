/** Envio ao LoTW pelo TQSL: o que vai no arquivo e quais QSOs o TQSL aceitou de verdade. */
import { qsoToRecord } from './adif';
import type { Qso } from './types';

/** Período em que um certificado vale para um indicativo (datas AAAA-MM-DD, incluídas). */
export interface LotwCert {
  call: string;
  from: string;
  to: string;
}

/**
 * Só o que identifica o contato. Os campos da sua estação (grid, zonas, IOTA, estado…) ficam de fora: o TQSL compara
 * cada um com o Station Location escolhido e descarta o QSO se algum for diferente. Quem diz onde você estava é o
 * Station Location. O indicativo vai, para um QSO feito com outro não ser assinado como se fosse este.
 */
const FIELDS = ['CALL', 'QSO_DATE', 'TIME_ON', 'BAND', 'MODE', 'SUBMODE', 'FREQ', 'BAND_RX', 'FREQ_RX', 'PROP_MODE', 'SAT_NAME', 'STATION_CALLSIGN'];

export function lotwAdif(qsos: Qso[]): string {
  const f = (k: string, v: string) => `<${k}:${[...v].length}>${v}`;
  const lines = ['Papa Yankee Logger', f('PROGRAMID', 'Papa Yankee Logger'), '<EOH>'];
  for (const q of qsos) {
    const r = qsoToRecord(q);
    lines.push(FIELDS.filter((k) => r[k]).map((k) => f(k, r[k])).join(' ') + ' <EOR>');
  }
  return lines.join('\n') + '\n';
}

/** O QSO é de um dia que nenhum certificado desse indicativo cobre? Sem certificado conhecido, quem decide é o TQSL. */
export function outsideCert(q: Qso, certs: LotwCert[], myCall: string): boolean {
  const call = (q.stationCall || myCall).trim().toUpperCase();
  const list = certs.filter((c) => c.call.toUpperCase() === call);
  const day = q.start.slice(0, 10);
  return list.length > 0 && !list.some((c) => day >= c.from && day <= c.to);
}

/** Um perfil de estação, para achar o Station Location de um QSO. */
export interface LotwPlace {
  call: string;
  grid: string;
  location: string;
  active: boolean;
}

/**
 * O Station Location de cada QSO, pelo indicativo e pelo grid em que ele foi feito (0.49.1). undefined = foi feito em
 * outro lugar e nenhum perfil diz qual: mandar com o local de agora assinaria o contato no lugar errado.
 * Sem o grid da estação no QSO ou no perfil, não há o que comparar, e vale o local de agora.
 */
export function lotwPlacer(places: LotwPlace[]): (q: Qso) => string | undefined {
  const up = (s: string | undefined) => (s ?? '').trim().toUpperCase();
  const isLoc = (g: string) => /^[A-R]{2}\d\d/.test(g);
  const now = places.find((p) => p.active);
  const find = (call: string, grid: string): string | undefined => {
    const own = places.filter((p) => up(p.call) === call);
    // indicativo que não é de perfil nenhum: o TQSL compara com o do certificado e recusa sozinho
    if (!isLoc(grid) || !own.length) return now?.location ?? '';
    const near = own.filter((p) => up(p.grid).slice(0, 4) === grid.slice(0, 4));
    const exact = near.filter((p) => up(p.grid).length >= 6 && grid.length >= 6 && up(p.grid).slice(0, 6) === grid.slice(0, 6));
    const fit = exact.length ? exact : near;
    if (fit.some((p) => p.active)) return now!.location;
    const locs = new Set(fit.map((p) => p.location).filter(Boolean));
    if (locs.size === 1) return [...locs][0];
    return !fit.length && own.some((p) => p.active && !isLoc(up(p.grid))) ? now!.location : undefined;
  };
  const memo = new Map<string, string | undefined>();
  return (q) => {
    const [call, grid] = [up(q.stationCall) || up(now?.call), up(q.myGrid)];
    const k = call + '|' + grid;
    if (!memo.has(k)) memo.set(k, find(call, grid));
    return memo.get(k);
  };
}

// o TQSL fala o idioma do Windows: "N QSO records were outside the selected date range"
const OUTSIDE = /outside|außerhalb|fuera del rango|ulkopuolella|en dehors|al di fuori|範囲外|fora do intervalo|вне выбранного|超出/i;
// "Duplicate QSO detected" (repetido no arquivo) e "Previously Signed QSO detected" (já foi antes), nos idiomas do TQSL 2.8
const DUP = new RegExp(
  [
    'dupli[ckq]|doublon|doppelt|yinelenen|डुप्लिकेट|重複|重复|повтор|already uploaded',
    'previously signed|previamente assinad|assinad[oa]s? anteriormente',
    'firmad[oa]s? anterior?mente|previamente firmad|signats? prèviament|prèviament signat',
    '(?:précédemment|déjà) signé|precedentemente firmat|bereits (?:hochgeladen|signiert)',
    'aiemmin allekirjoitet|wcześniej podpisan|tidigare signera|daha önce [iİ]mzalan',
    'पहले से हस्ताक्षरित|ранее подписан|以前に署名|先前签名|之前已签名|以前簽名',
  ].join('|'),
  'i',
);

/** Linha que fala de erro, nos idiomas do TQSL, ou que conta uma falha. */
const FAILED = /^\s*(?:\d\d:\d\d:\d\d:?\s*)?(?:Errors?|Erro|Erreur|Errore|Fehler|Virhe|Fel|Błąd|Hata|Ошибка|त्रुटि|エラー|错误|錯誤)\s*[:：]|\b(?:unexpected|fail(?:ed|ure)|aborted|exception|unable to|cannot|could not|can't|falha|falhou|não foi possível)\b/i;

/** Lê a saída do TQSL. `unsure`: ficou gente de fora e não deu para saber quem. */
export function lotwSettle(part: Qso[], code: number, output: string): { sent: Qso[]; rejected: { q: Qso; why: string }[]; unsure: Qso[] } {
  if (code === 0) return { sent: part, rejected: [], unsure: [] };
  // o TQSL sempre escreve pelo menos a situação final: sem nada, não dá para saber
  if ((code !== 8 && code !== 9) || !output.trim()) return { sent: [], rejected: [], unsure: part };
  const recs: { why: string; r: Record<string, string> }[] = [];
  let why = '';
  let cur: Record<string, string> | null = null;
  let outside = 0;
  /** O TQSL falou de um erro que não é de um QSO nem é repetido: não dá para saber o que ele deixou de fora. */
  let unexplained = false;
  let open = false;
  const close = () => {
    if (open) unexplained = true;
    open = false;
  };
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z_]+): (.*)$/.exec(line);
    if (m && FIELDS.includes(m[1])) {
      if (!cur || m[1] in cur) recs.push({ why, r: (cur = {}) });
      cur[m[1]] = m[2].trim();
      open = false;
      continue;
    }
    cur = null;
    if (!line.trim()) continue;
    close();
    open = FAILED.test(line) && !DUP.test(line) && !OUTSIDE.test(line) && !/Final Status/i.test(line);
    why = line
      .replace(/^\s*\d\d:\d\d:\d\d:?\s*/, '')
      .replace(/^(Error|Erro):\s*/i, '')
      .trim();
    const n = OUTSIDE.test(line) ? /:\s*(\d+)\s/.exec(line) : null;
    if (n) outside += Number(n[1]);
  }
  close();
  const key = (r: Record<string, string>) => [r.CALL, r.QSO_DATE, (r.TIME_ON ?? '').slice(0, 4), r.BAND, r.MODE].map((v) => (v ?? '').toUpperCase()).join('|');
  const bad = new Map(recs.filter((x) => !DUP.test(x.why)).map((x) => [key(x.r), x.why]));
  const rejected: { q: Qso; why: string }[] = [];
  const rest: Qso[] = [];
  const found = new Set<string>();
  for (const q of part) {
    const k = key(qsoToRecord(q));
    const w = bad.get(k);
    if (w === undefined) rest.push(q);
    else {
      found.add(k);
      rejected.push({ q, why: w });
    }
  }
  // recusou alguém que não achei na lista, ou deixou gente de fora pela data: não marcar às cegas
  return outside || unexplained || found.size < bad.size ? { sent: [], rejected, unsure: rest } : { sent: rest, rejected, unsure: [] };
}
