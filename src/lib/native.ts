/**
 * Chamadas ao núcleo em Rust. As mensagens dele (erros, avisos do TQSL, situação do rádio) chegam como
 * modelo em português + valores (msg.rs) e aqui viram texto no idioma da tela. Todo invoke e listen do
 * programa passa por este arquivo: chamando o Tauri direto, a mensagem apareceria crua.
 */
import type { InvokeArgs } from '@tauri-apps/api/core';
import type { EventCallback, UnlistenFn } from '@tauri-apps/api/event';
import { t } from './i18n';

/** Traduz as mensagens do Rust que houver no texto (também as que vêm dentro de outra). */
export function nativeText(s: string): string {
  if (!s.includes('\u0001')) return s;
  return s.replace(/\u0001([^\u0001\u0002]*)\u0002/g, (all, json: string) => {
    try {
      const [model, ...args] = JSON.parse(json) as string[];
      return t(model, ...args.map(nativeText));
    } catch {
      return all;
    }
  });
}

/** O mesmo para o que o Rust devolve: texto, lista de textos ou os campos de texto de um objeto. */
export function nativeValue<T>(v: T): T {
  if (typeof v === 'string') return nativeText(v) as T;
  if (Array.isArray(v)) return (v.some((x) => typeof x === 'string' && x.includes('\u0001')) ? v.map((x) => nativeValue(x)) : v) as T;
  if (v && typeof v === 'object') {
    const hit = Object.entries(v).filter(([, x]) => typeof x === 'string' && x.includes('\u0001'));
    if (hit.length) return { ...v, ...Object.fromEntries(hit.map(([k, x]) => [k, nativeText(x as string)])) };
  }
  return v;
}

export async function invoke<T>(cmd: string, args?: InvokeArgs): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  try {
    return nativeValue(await core.invoke<T>(cmd, args));
  } catch (e) {
    throw nativeValue(e);
  }
}

export async function listen<T>(event: string, cb: EventCallback<T>): Promise<UnlistenFn> {
  const ev = await import('@tauri-apps/api/event');
  return ev.listen<T>(event, (e) => cb({ ...e, payload: nativeValue(e.payload) }));
}
