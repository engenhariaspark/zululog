/** Aviso, uma vez só, a quem já usava o programa com o nome antigo (ZuluLog, até a 0.48). */
const KEY = 'zululog.nomenovo';

/** Quem está começando agora (sem estação configurada) nunca viu o nome antigo: não precisa do aviso. */
export const avisarNome = (visto: string | null, call: string): boolean => visto !== '1' && call.trim() !== '';

export const nomeVisto = (): string | null => localStorage.getItem(KEY);
export const marcarNomeVisto = (): void => localStorage.setItem(KEY, '1');
