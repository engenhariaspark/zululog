/**
 * Idiomas do ZuluLog. O texto em português é a própria chave: t('Gravar QSO') devolve
 * a tradução do idioma escolhido ou o português, se faltar. {0}, {1}... recebem os valores.
 * Trocar o idioma recarrega a tela (os textos são montados uma vez).
 */
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import { singular } from './plural';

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

/**
 * Data de um ISO na tela e no papel: 03/04/2026; em inglês 2026-04-03, porque 03/04 se lê como março ou como abril.
 * `short`: ano com 2 dígitos (em inglês fica inteiro).
 */
export function showDate(iso: string, short = false): string {
  return lang === 'en' ? iso.slice(0, 10) : `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(short ? 2 : 0, 4)}`;
}

export function t(key: string, ...args: unknown[]): string {
  let s = DICTS[lang]?.[key] ?? key;
  const one = (i: number) => args[i] === 1 || args[i] === '1';
  if (args.some((_, i) => one(i))) s = singular(s, lang, one);
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

/**
 * Nome de fábrica guardado no PC (memória de CW e de voz, regra de alerta, perfil): enquanto for o original, em
 * qualquer um dos idiomas, sai no idioma da tela; o que o operador escreveu fica como está.
 */
export function factoryName(saved: string, key: string): string {
  return saved === key || saved === en[key as keyof typeof en] || saved === es[key as keyof typeof es] ? t(key) : saved;
}

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l);
  location.reload();
}
