// @ts-nocheck: os testes entram em campos privados
/** 0.38.3: senhas no Gerenciador de Credenciais do Windows. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import rust from '../../src-tauri/src/cofre.rs?raw';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { ls: m, cofre: {} as Record<string, string>, ler: true, gravar: true, writes: [] as string[], fetch: '' };
});
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string, a: any) => {
    if (c === 'cofre_ler') {
      if (!h.ler) throw 'negado';
      return { ...h.cofre };
    }
    if (c === 'cofre_gravar') {
      h.writes.push(a.nome);
      if (!h.gravar) throw 'negado';
      if (a.valor) h.cofre[a.nome] = a.valor;
      else delete h.cofre[a.nome];
    }
  },
}));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async () => { throw new Error(h.fetch); } }));

/** Abre o programa do zero, como o main.ts. */
async function start() {
  vi.resetModules();
  h.writes = [];
  const { vault } = await import('./vault');
  await vault.open();
  const [{ qsl }, { lookup }, { alerts }] = await Promise.all([import('./qslsync.svelte'), import('./net.svelte'), import('./alerts.svelte')]);
  return { vault, qsl, lookup, alerts };
}
const stored = () => [...h.ls.values()].join('\n');
const OLD = { lotwUser: 'pr8ep', lotwPassword: 'segredo-lotw', eqslPassword: 'segredo-eqsl', clublogToken: 'cl_segredo', qrzlogKey: 'segredo-qrz', wavelogKey: 'segredo-wl', hrdlogCode: 'segredo-hrd' };

beforeEach(() => {
  h.ls.clear();
  Object.assign(h, { cofre: {}, ler: true, gravar: true });
  h.ls.set('zululog.qsl', JSON.stringify(OLD));
  h.ls.set('zululog.lookup', JSON.stringify({ service: 'qrz', user: 'PR8EP', password: 'segredo-xml', fill: true }));
  h.ls.set('zululog.alertas', JSON.stringify({ enabled: true, telegramToken: '123:segredo', telegramChat: '9' }));
});

describe('cofre de senhas', () => {
  it('a lista do Rust é a mesma da tela', async () => {
    const { SECRET_NAMES } = await import('./vault');
    const list = rust.slice(rust.indexOf('const NOMES'), rust.indexOf('];'));
    expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort()).toEqual([...SECRET_NAMES].sort());
  });

  it('leva as antigas para o cofre, e nada se perde', async () => {
    let p = await start();
    expect(Object.keys(h.cofre)).toHaveLength(8);
    expect(stored()).not.toContain('segredo');
    for (let i = 0; i < 2; i++) {
      expect(p.qsl.cfg).toMatchObject(OLD);
      expect([p.lookup.cfg.password, p.alerts.cfg.telegramToken]).toEqual(['segredo-xml', '123:segredo']);
      // abrir de novo: já não grava nada
      p = await start();
      expect(h.writes).toEqual([]);
    }
  });

  it('trocar, apagar e salvar outra coisa', async () => {
    let p = await start();
    h.writes = [];
    p.qsl.cfg.lotwUser = 'outro';
    p.qsl.save();
    await p.vault.settled();
    expect(h.writes).toEqual([]);
    p.qsl.cfg.lotwPassword = 'segredo-novo';
    p.qsl.save();
    p.qsl.cfg.eqslPassword = '';
    p.qsl.save();
    p.lookup.save({ ...p.lookup.cfg, password: 'segredo-xml2' });
    p.alerts.cfg.telegramToken = '9:segredo2';
    p.alerts.save();
    expect(stored()).not.toContain('segredo');
    await p.vault.settled();
    expect(stored()).not.toContain('segredo');
    p = await start();
    expect([p.qsl.cfg.lotwUser, p.qsl.cfg.lotwPassword, p.qsl.cfg.eqslPassword, p.lookup.cfg.password, p.alerts.cfg.telegramToken]).toEqual(['outro', 'segredo-novo', '', 'segredo-xml2', '9:segredo2']);
    expect('qsl.eqslPassword' in h.cofre).toBe(false);
  });

  it('o cofre recusa: a senha fica nas configurações, avisa, e vai para o cofre quando der', async () => {
    h.gravar = false;
    let p = await start();
    expect([p.vault.problem, JSON.parse(h.ls.get('zululog.qsl')!).lotwPassword, p.qsl.cfg.lotwPassword]).toEqual(['gravar', 'segredo-lotw', 'segredo-lotw']);
    p.qsl.cfg.lotwPassword = 'segredo-novo';
    p.qsl.save();
    await p.vault.settled();
    p = await start();
    expect(p.qsl.cfg.lotwPassword).toBe('segredo-novo');
    h.gravar = true;
    p = await start();
    expect([p.vault.problem, p.qsl.cfg.lotwPassword, h.cofre['qsl.lotwPassword']]).toEqual(['', 'segredo-novo', 'segredo-novo']);
    expect(stored()).not.toContain('segredo');
    // recusa só depois de aberto: a digitada volta para as configurações
    h.gravar = false;
    p.qsl.cfg.lotwPassword = 'segredo-3';
    p.qsl.save();
    await p.vault.settled();
    h.gravar = true;
    expect((await start()).qsl.cfg.lotwPassword).toBe('segredo-3');
  });

  it('o cofre não pôde ser lido: salvar outra coisa não apaga as senhas de lá', async () => {
    await start();
    h.ler = false;
    let p = await start();
    expect([p.vault.problem, p.qsl.cfg.lotwPassword]).toEqual(['ler', '']);
    p.qsl.cfg.lotwUser = 'outro';
    p.qsl.save();
    await p.vault.settled();
    h.ler = true;
    p = await start();
    expect([p.qsl.cfg.lotwUser, p.qsl.cfg.lotwPassword]).toEqual(['outro', 'segredo-lotw']);
  });
});

it('erro de rede não mostra a senha que vai no endereço', async () => {
  const { httpGo } = await import('./nethttp');
  for (const url of [
    'https://lotw.arrl.org/lotwuser/lotwreport.adi?login=pr8ep&password=segredo(1)&x=1',
    'https://xmldata.qrz.com/xml/current/?username=pr8ep;password=segredo;agent=Papa Yankee Logger',
    'https://api.telegram.org/bot123:segredo/sendMessage',
  ]) {
    h.fetch = `error sending request for url (${url})`;
    const e = await httpGo(url).catch((x) => x.message);
    expect(e).not.toContain('segredo');
    expect(e).toContain(new URL(url).host);
  }
  const { qsl } = await start();
  h.fetch = 'error sending request for url (https://lotw.arrl.org/lotwuser/lotwreport.adi?login=pr8ep&password=segredo-lotw)';
  await qsl.downloadLotw();
  expect(qsl.log[0].kind).toBe('erro');
  expect(qsl.log.map((x) => x.text).join()).not.toContain('segredo');
});
