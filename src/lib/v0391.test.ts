/** 0.39.1: a caixa de entrada do eQSL sem cartão novo aparecia como erro, com o programa da página no lugar da resposta. */
import { beforeEach, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { page: '', file: '' };
});
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u: string) => new Response(u.includes('DownloadInBox') ? h.page : h.file, { status: 200 }) }));
import { app } from './app.svelte';
import { qsl } from './qslsync.svelte';

/** O cabeçalho da página, como apareceu na tela do operador. */
const PAGE = (body: string) => `<HTML><HEAD><TITLE>Download InBox - eQSL.cc</TITLE>
<script language="JavaScript">
//***** This function pops up a window and loads it with URL, l=left, t=top, w=width, h=height
function popupPrintPage(URL, WindowName, l, t, w, h) { if (l < 0) { Error: 1 } }
</script><style>td { color: red }</style></HEAD><BODY>${body}</BODY></HTML>`;
const last = async (body: string) => {
  h.page = PAGE(body);
  await qsl.downloadEqsl();
  return qsl.log[0];
};
beforeEach(() => {
  Object.assign(qsl.cfg, { eqslUser: 'PR8EP', eqslPassword: 'x', eqslNick: '' });
  app.log = [];
});

it('nada de novo não é erro', async () => {
  expect(await last('<CENTER><H3>You have no log entries</H3></CENTER>')).toMatchObject({ kind: 'ok', text: 'eQSL: nenhuma confirmação nova.' });
});
it('erro de verdade diz o que o eQSL respondeu, sem o programa da página', async () => {
  const a = await last('<H3>Error: No such Username/Password found</H3>');
  expect([a.kind, a.text]).toEqual(['erro', expect.stringContaining('usuário ou senha do eQSL não conferem')]);
  const b = await last('<P>Site busy, come back later</P>');
  expect([b.kind, b.text]).toEqual(['erro', expect.stringContaining('Site busy, come back later')]);
  for (const x of [a, b]) expect(x.text).not.toMatch(/popup|Download InBox/);
  expect((await last('')).text).toContain('não mandou o arquivo');
});
it('com cartões, baixa como antes', async () => {
  (app as unknown as { store: unknown }).store = { all: async () => [], updateMany: async () => [] };
  h.file = '<EOH>\n<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>SSB<EOR>\n';
  expect(await last('Your ADIF log file has been built <A HREF="../downloadedfiles/a1.adi">.ADI file</A>')).toMatchObject({ kind: 'ok', text: expect.stringContaining('1 cartão recebido') });
});
