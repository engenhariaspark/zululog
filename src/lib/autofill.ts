/**
 * Nome, QTH e grid que o programa preencheu sozinho (QRZ/HamQTH, último QSO, WSJT-X).
 * Ao trocar o indicativo, o que foi preenchido sozinho sai; o que o operador digitou fica.
 * Sem isso o grid do indicativo anterior ficava preso e a ficha mostrava 0 km / 0°.
 */
export const AUTO_FIELDS = ['name', 'qth', 'grid'] as const;
export type AutoField = (typeof AUTO_FIELDS)[number];
export type AutoValues = Partial<Record<AutoField, string>>;
type Fields = Record<AutoField, string>;

/** Preenche só os campos vazios e devolve o registro do que foi posto. */
export function fillEmpty(d: Fields, vals: AutoValues, auto: AutoValues): AutoValues {
  const out = { ...auto };
  for (const k of AUTO_FIELDS) {
    const v = vals[k]?.trim();
    if (!d[k] && v) {
      d[k] = v;
      out[k] = v;
    }
  }
  return out;
}

/** Limpa o que ainda é igual ao preenchido sozinho (o operador não mexeu). */
export function clearAuto(d: Fields, auto: AutoValues): void {
  for (const k of AUTO_FIELDS) if (d[k] && d[k] === auto[k]) d[k] = '';
}
