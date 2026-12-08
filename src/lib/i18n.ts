/**
 * Idiomas do ZuluLog. O texto em português é a própria chave: t('Gravar QSO') devolve
 * a tradução do idioma escolhido ou o português, se faltar. {0}, {1}... recebem os valores.
 * Trocar o idioma recarrega a tela (os textos são montados uma vez).
 */
import en from '../i18n/en.json';
import es from '../i18n/es.json';

export type Lang = 'pt' | 'en' | 'es';
export const LANGS: [Lang, string][] = [
  ['pt', 'Português'],
  ['en', 'English'],
  ['es', 'Español'],
];

const KEY = 'zululog.lang';
const DICTS: Record<Lang, Record<string, string> | null> = { pt: null, en, es };

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY) as Lang | null;
    if (saved && saved in DICTS) return saved;
  } catch {
    /* sem localStorage (testes) */
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'pt';
  if (nav.startsWith('pt')) return 'pt';
  if (nav.startsWith('es')) return 'es';
  return 'en';
}

export const lang: Lang = detect();

/** Para números e datas: 'pt-BR', 'en-US' ou 'es-ES'. */
export const LOCALE = lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es-ES' : 'en-US';

export function t(key: string, ...args: unknown[]): string {
  const s = DICTS[lang]?.[key] ?? key;
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l);
  location.reload();
}
