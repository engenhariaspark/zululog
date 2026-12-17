/** O mesmo satélite com nomes diferentes: o do LoTW primeiro, depois os outros que os programas usam. */
const ALIASES = [
  ['AO-7', 'OSCAR-7', 'AMSAT-OSCAR 7'], ['AO-27', 'EYESAT-1'], ['AO-73', 'FUNCUBE-1'], ['AO-85', 'FOX-1A'], ['AO-91', 'RADFXSAT', 'FOX-1B'],
  ['AO-92', 'FOX-1D'], ['AO-95', 'FOX-1CLIFF'], ['AO-109', 'RADFXSAT-2', 'FOX-1E'], ['AO-123', 'ASRTU-1'], ['ARISS', 'ISS', 'ZARYA'], ['CAS-4A', 'ZHUHAI-1 01'], ['CAS-4B', 'ZHUHAI-1 02'],
  ['EO-88', 'NAYIF-1'], ['FO-29', 'JAS-2'], ['HO-113', 'CAS-9', 'XW-3'], ['IO-117', 'GREENCUBE'], ['JO-97', 'JY1SAT'], ['LO-90', 'LILACSAT-1'],
  ['PO-101', 'DIWATA-2', 'DIWATA-2B'], ['QO-100', 'ESHAIL-2', "ES'HAIL-2", 'ES-HAIL-2'], ['RS-44', 'DOSAAF-85'], ['SO-50', 'SAUDISAT-1C'], ['TO-108', 'CAS-6'],
];
const plain = (s: string | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const MAIN = new Map(ALIASES.flatMap((l) => l.map((x) => [plain(x), plain(l[0])] as const)));

/** Chave do satélite: "ao 91", "AO-91" e "RADFXSAT" dão a mesma. Vazio = não diz qual. */
export const satKey = (s: string | undefined): string => MAIN.get(plain(s)) ?? plain(s);
