/**
 * Idiomas do Papa Yankee Logger. O texto em português é a própria chave: t('Gravar QSO') devolve
 * a tradução do idioma escolhido ou o português, se faltar. {0}, {1}... recebem os valores.
 * Trocar o idioma recarrega a tela (os textos são montados uma vez).
 */
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import one from '../i18n/one.json';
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
  const is1 = (i: number) => args[i] === 1 || args[i] === '1';
  if (args.some((_, i) => is1(i))) {
    // frase em que o singular muda mais que a palavra ao lado do número: está escrita inteira em one.json
    const full = (one as Record<string, { arg: number } & Record<Lang, string>>)[key];
    if (full && is1(full.arg)) s = full[lang];
    s = singular(s, lang, is1);
  }
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m)) : s;
}

/**
 * Nome de fábrica guardado no PC (memória de CW e de voz, regra de alerta, perfil). `std` diz se o nome ainda é o do
 * programa: só ele acompanha o idioma, e sai assim que o operador escreve outro. Gravado antes de existir a marca
 * (0.34 e anteriores, sempre em português), é de fábrica o que está igual ao original.
 */
export function factoryName(saved: string, key: string, std?: boolean): { name: string; std: boolean } {
  const own = std ?? saved === key;
  return { name: own ? t(key) : saved, std: own };
}

export function setLang(l: Lang) {
  localStorage.setItem(KEY, l);
  location.reload();
}
