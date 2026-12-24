/** Pedido à internet com limite de tempo: um site que aceita a conexão e fica mudo não prende o programa. */
import { isTauri } from './store';
import { t } from './i18n';
import { hideUrl } from './vault';

export interface HttpInit {
  method?: string;
  body?: string | FormData;
  headers?: Record<string, string>;
}
export interface HttpReply {
  ok: boolean;
  status: number;
  text: string;
  headers: Headers;
}

/** O limite passou: diferente de "sem internet", aqui o outro lado atendeu e não respondeu. */
export class HttpTimeout extends Error {}

/** `ms`: tempo para a resposta chegar inteira. `plugin`: sempre pelo plugin do Tauri (o `fetch` da página barra por CORS). */
export async function httpGo(url: string, init: HttpInit = {}, ms = 60_000, plugin = isTauri()): Promise<HttpReply> {
  const f = plugin ? (await import('@tauri-apps/plugin-http')).fetch : fetch;
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new HttpTimeout(t('o site parou de responder. Tente de novo daqui a pouco.'))), ms);
  });
  const job = (async () => {
    const r = await f(url, { ...init, signal: ac.signal });
    return { ok: r.ok, status: r.status, text: await r.text(), headers: r.headers };
  })();
  job.catch(() => undefined); // se o tempo acabar antes, a falha dele não interessa mais
  try {
    return await Promise.race([job, late]);
  } catch (e) {
    if (e instanceof HttpTimeout) throw e;
    throw new Error(hideUrl(e instanceof Error ? e.message : String(e)));
  } finally {
    clearTimeout(timer);
    ac.abort();
  }
}
