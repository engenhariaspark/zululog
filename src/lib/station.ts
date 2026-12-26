/** Dados da própria estação: o que vai em cada QSO (campos MY_ do ADIF) e o preenchimento pelo indicativo. */
import type { CallInfo, Entity, Station } from './types';

/** Campos MY_ do ADIF para gravar junto com o QSO (só os preenchidos). */
export function stationExtra(s: Station): Record<string, string> {
  const x: Record<string, string> = {};
  const put = (k: string, v: string | undefined, up = false) => {
    const t = (v ?? '').trim();
    if (t) x[k] = up ? t.toUpperCase() : t;
  };
  put('MY_NAME', s.name);
  put('OPERATOR', s.operator, true);
  put('OWNER_CALLSIGN', s.owner, true);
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
  put('MY_SIG', s.sig);
  put('MY_SIG_INFO', s.sigInfo);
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
    // base sem o número: fica vazio, e não com o do país anterior (0.47.1)
    dxcc: pick(s.dxcc, info.dxcc ?? (s.country.trim() && s.country.trim() !== info.name ? '' : undefined)),
    cqz: pick(s.cqz, info.cqz),
    ituz: pick(s.ituz, info.ituz),
    cont: pick(s.cont, info.cont),
  };
}

/** Países do DXCC em ordem de nome (os que só valem no WAE não são países do DXCC). */
export function dxccCountries(entities: Entity[]): Entity[] {
  return entities.filter((e) => !e.waeOnly).sort((a, b) => a.name.localeCompare(b.name));
}

/** O país da estação na base: pelo número; sem número (na estação ou na base), pelo nome. */
export function stationEntity(s: Pick<Station, 'dxcc' | 'country'>, countries: Entity[]): Entity | undefined {
  const n = s.dxcc.trim();
  return countries.find((e) => (n && e.dxcc ? String(e.dxcc) === n : e.name === s.country));
}

/**
 * Indicativo mudou no assistente: outro país troca tudo; o mesmo país só completa o que falta, para não apagar a
 * zona que o operador acertou à mão.
 */
export function followCall(s: Station, info: CallInfo | undefined): Station {
  return fillFromCall(s, info, !!info && s.country.trim() !== info.name);
}

/** País escolhido na lista: nome, DXCC, continente e zonas vêm juntos, para nenhum ficar do país anterior. */
export function withCountry(s: Station, e: Entity): Station {
  return { ...s, country: e.name, dxcc: e.dxcc ? String(e.dxcc) : '', cont: e.cont, cqz: String(e.cqz), ituz: String(e.ituz) };
}

/** Ásia que é da Região 1: ex-URSS, Mongólia, Turquia, Chipre e o Oriente Médio até a Península Arábica (o Irã é da 3). */
const ASIA_R1 = new Set([14, 15, 18, 75, 130, 135, 215, 262, 280, 283, 292, 304, 333, 336, 342, 348, 354, 363, 370, 376, 378, 384, 390, 391, 492, 510]);
/** Pacífico que é da Região 2: Havaí, Johnston, Kure e Midway. */
const OCEANIA_R2 = new Set([110, 123, 138, 174]);

/** Região da IARU (a mesma da UIT) da entidade. A Antártida passa pelas três: fica sem; e sem o número DXCC não se adivinha a exceção (0.47.1). */
export function iaruRegion(e: Pick<Entity, 'dxcc' | 'cont' | 'lon'> | undefined): 1 | 2 | 3 | undefined {
  if (!e || e.dxcc === 13) return undefined;
  const n = e.dxcc ?? 0;
  if (!n && ['AS', 'OC', 'SA'].includes(e.cont)) return undefined;
  switch (e.cont) {
    case 'EU':
      return 1;
    case 'AF':
      // a divisa no Índico é o meridiano 60° E
      return e.lon > 60 ? 3 : 1;
    case 'AS':
      return ASIA_R1.has(n) ? 1 : 3;
    case 'OC':
      return OCEANIA_R2.has(n) ? 2 : 3;
    case 'NA':
    case 'SA':
      return 2;
    default:
      return undefined;
  }
}

/** Linhas de endereço para o cartão QSL e as etiquetas. */
export function addressLines(s: Station): string[] {
  const cityLine = [s.city || s.qth, s.state].filter((x) => x?.trim()).join(' - ');
  return [s.street, [s.zip, cityLine].filter((x) => x?.trim()).join('  '), s.country].map((x) => (x ?? '').trim()).filter(Boolean);
}
