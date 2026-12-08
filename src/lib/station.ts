/** Dados da própria estação: o que vai em cada QSO (campos MY_ do ADIF) e o preenchimento pelo indicativo. */
import type { CallInfo, Station } from './types';

/** Campos MY_ do ADIF para gravar junto com o QSO (só os preenchidos). */
export function stationExtra(s: Station): Record<string, string> {
  const x: Record<string, string> = {};
  const put = (k: string, v: string | undefined, up = false) => {
    const t = (v ?? '').trim();
    if (t) x[k] = up ? t.toUpperCase() : t;
  };
  put('MY_NAME', s.name);
  put('OPERATOR', s.operator, true);
  put('MY_STREET', s.street);
  put('MY_CITY', s.city || s.qth);
  put('MY_STATE', s.state, true);
  put('MY_POSTAL_CODE', s.zip);
  put('MY_CNTY', s.county);
  put('MY_COUNTRY', s.country);
  const n = (v: string) => (/^\d+$/.test((v ?? '').trim()) ? String(Number(v)) : '');
  put('MY_DXCC', n(s.dxcc));
  put('MY_CQ_ZONE', n(s.cqz));
  put('MY_ITU_ZONE', n(s.ituz));
  put('MY_IOTA', s.iota, true);
  put('MY_SOTA_REF', s.sota, true);
  put('MY_POTA_REF', s.pota, true);
  put('MY_WWFF_REF', s.wwff, true);
  put('MY_RIG', s.rig);
  put('MY_ANTENNA', s.antenna);
  return x;
}

/** País, DXCC, zonas e continente pelo indicativo (base cty); não apaga o que já foi digitado, a menos que `force`. */
export function fillFromCall(s: Station, info: CallInfo | undefined, force = false): Station {
  if (!info) return s;
  const pick = (cur: string, v: string | number | undefined) => (force || !cur.trim() ? (v === undefined ? cur : String(v)) : cur);
  return {
    ...s,
    country: pick(s.country, info.name),
    dxcc: pick(s.dxcc, info.dxcc),
    cqz: pick(s.cqz, info.cqz),
    ituz: pick(s.ituz, info.ituz),
    cont: pick(s.cont, info.cont),
  };
}

/** Linhas de endereço para o cartão QSL e as etiquetas. */
export function addressLines(s: Station): string[] {
  const cityLine = [s.city || s.qth, s.state].filter((x) => x?.trim()).join(' - ');
  return [s.street, [s.zip, cityLine].filter((x) => x?.trim()).join('  '), s.country].map((x) => (x ?? '').trim()).filter(Boolean);
}
