/** Mandar spot para o cluster: "DX <kHz> <indicativo> <comentário>". */

/** Monta o comando; devolve '' se faltar algo. */
export function spotCommand(freqMhz: number, call: string, comment: string): string {
  const c = call.trim().toUpperCase();
  if (!isFinite(freqMhz) || freqMhz <= 0 || !/^[A-Z0-9/]{3,}$/.test(c) || !/\d/.test(c)) return '';
  const khz = Math.round(freqMhz * 10000) / 10;
  // o DX Spider corta o comentário em 30 letras; tira acentos que alguns nós não aceitam
  const txt = comment
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, 30);
  return `DX ${khz.toFixed(1)} ${c}${txt ? ' ' + txt : ''}`;
}
