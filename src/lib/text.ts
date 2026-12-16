/** Texto para comparar na busca: sem acento e em maiúsculas ("João" → "JOAO"). */
export const fold = (s: string | undefined): string =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
