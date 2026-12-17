/** Números escritos por gente: vírgula ou ponto decimal, separador de milhar e unidade. */

/** "14,074", "1.500,5", "1,500.5", "14.074.000" → número. O que não for número positivo ou zero, undefined. */
export function parseNumber(v: string): number | undefined {
  let s = v.trim();
  // os dois sinais: o último é o decimal; o mesmo sinal repetido é milhar; um só é decimal
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replaceAll('.', '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+\.\d+$/.test(s)) s = s.replaceAll(',', '');
  else if (/^\d{1,3}(\.\d{3}){2,}$|^\d{1,3}(,\d{3}){2,}$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? finite(Number(s)) : undefined;
}

/** Potência em watts: "0,5", "100 W", "1,5 kW", "500 mW", "37 dBm" e "1,500" (mil e quinhentos, como nos EUA). */
export function parsePower(v: string): number | undefined {
  const m = /^(-?[\d.,]+)\s*(k|m)?\s*(w|watts?|dbm)?$/i.exec(v.trim());
  if (!m) return undefined;
  const [unit, dbm] = [m[2]?.toLowerCase(), m[3]?.toLowerCase() === 'dbm'];
  if (dbm && !unit) {
    const n = parseNumber(m[1].replace('-', ''));
    return n === undefined ? undefined : round(10 ** (((m[1].startsWith('-') ? -n : n) - 30) / 10));
  }
  if (dbm || (unit && !m[3])) return undefined;
  const n = !unit && /^[1-9]\d{0,2},\d{3}$/.test(m[1]) ? Number(m[1].replace(',', '')) : parseNumber(m[1]);
  return n === undefined ? undefined : round(unit === 'k' ? n * 1000 : unit === 'm' ? n / 1000 : n);
}
const finite = (n: number) => (Number.isFinite(n) ? n : undefined);
const round = (n: number) => finite(Number(n.toPrecision(9)));
