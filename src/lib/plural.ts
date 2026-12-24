/**
 * Singular nas frases com contagem: "{0} QSOs importados" com 1 vira "1 QSO importado", em português, inglês e
 * espanhol, sem uma segunda versão de cada frase. A partir do {n} que vale 1, as palavras da tabela vão para o
 * singular; a primeira palavra desconhecida encerra. Depois de "os", "dos"… a frase fica como está.
 */
type Words = Record<string, string>;

const list = (s: string): Words => Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split('>') as [string, string]).map(([a, b]) => [a, b ?? a]));

/** "plural>singular"; sozinha = não muda, mas deixa seguir adiante. */
const PLURAL: Record<'pt' | 'en' | 'es', { words: Words; skip: RegExp }> = {
  pt: {
    skip: /\b(os|as|dos|das|aos|nos|nas|outros|outras)\s$/i,
    words: list(`QSOs>QSO confirmações>confirmação cartões>cartão etiquetas>etiqueta entidades>entidade países>país bandas>banda modos>modo
      novos>novo novas>nova indicativos>indicativo referências>referência backups>backup anos>ano dias>dia minutos>minuto segundos>segundo spots>spot sócios>sócio
      participantes>participante linhas>linha páginas>página frequências>frequência fichas>ficha estações>estação alterações>alteração
      avisos>aviso itens>item registros>registro bons>bom importados>importado exportados>exportado enviados>enviado recebidos>recebido
      recebidas>recebida atualizados>atualizado lidos>lido confirmados>confirmado trabalhados>trabalhado recusados>recusado aceitos>aceito
      marcados>marcado escolhidos>escolhido excluídos>excluído completados>completado corrigidos>corrigido alterados>alterado
      gravados>gravado carregados>carregado prontos>pronto repetidos>repetido entregues>entregue esquecidas>esquecida achados>achado
      mantidos>mantido foram>foi ficaram>ficou ficam>fica continuam>continua estavam>estava estão>está tinham>tinha falaram>falou
      ouviram>ouviu puderam>pôde vão>vai deles já ainda não sido ser com sem erro de da do fora mais que no log ou`),
  },
  en: {
    skip: /\bother\s$/i,
    words: list(`QSOs>QSO confirmations>confirmation cards>card labels>label entities>entity countries>country bands>band modes>mode
      callsigns>callsign references>reference backups>backup years>year days>day minutes>minute seconds>second spots>spot members>member participants>participant
      lines>line pages>page frequencies>frequency lookups>lookup stations>station changes>change warnings>warning items>item records>record
      copies>copy are>is were>was have>has remain>remains stay>stays go>goes more new good net trash of them already not with still which
      left out been could`),
  },
  es: {
    skip: /\b(los|las|otros|otras|primeros)\s$/i,
    words: list(`QSOs>QSO confirmaciones>confirmación tarjetas>tarjeta etiquetas>etiqueta entidades>entidad países>país bandas>banda modos>modo
      nuevos>nuevo nuevas>nueva indicativos>indicativo referencias>referencia copias>copia años>año días>día minutos>minuto segundos>segundo spots>spot socios>socio
      participantes>participante líneas>línea páginas>página frecuencias>frecuencia fichas>ficha estaciones>estación cambios>cambio
      avisos>aviso ítems>ítem elementos>elemento registros>registro buenos>bueno importados>importado exportados>exportado enviados>enviado
      recibidas>recibida actualizados>actualizado leídos>leído leídas>leída confirmados>confirmado trabajados>trabajado rechazados>rechazado
      aceptados>aceptado marcados>marcado elegidos>elegido borrados>borrado completados>completado corregidos>corregido cambiados>cambiado
      guardados>guardado cargados>cargado listos>listo repetidos>repetido entregados>entregado olvidadas>olvidada encontrados>encontrado
      fueron>fue quedaron>quedó quedan>queda siguen>sigue estaban>estaba están>está habían>había hablaron>habló oyeron>oyó pudieron>pudo
      van>va ellos ya aún no se sin con error de la en el log fuera más que o`),
  },
};

/** `s`: a frase já no idioma, ainda com {0}, {1}…; `isOne(i)`: o valor {i} é 1. */
export function singular(s: string, l: 'pt' | 'en' | 'es', isOne: (i: number) => boolean): string {
  const { words, skip } = PLURAL[l];
  return s.replace(/\{(\d)\}((?:(?: |, (?=que |which ))\p{L}+)+)/gu, (all, i: string, tail: string, at: number) => {
    if (!isOne(Number(i)) || skip.test(s.slice(0, at))) return all;
    let on = true;
    const fixed = tail.replace(/\p{L}+/gu, (w) => {
      if (!on || !Object.hasOwn(words, w)) {
        on = false;
        return w;
      }
      return words[w];
    });
    return `{${i}}${fixed}`;
  });
}
