import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';

vi.hoisted(() => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  });
});

import { app } from './app.svelte';
import { rebaseQso } from './qsodiff';
import { qsl } from './qslsync.svelte';

const qso = (id: number, p: Partial<Qso> = {}): Qso => ({ id, call: `PY2A${id}`, start: `2026-12-01T12:0${id}:00Z`, band: '20m', mode: 'CW', comment: 'antigo', extra: {}, ...p });
const mark = (qs: Qso[]) => (qsl as unknown as { markSent(q: Qso[], w: string): Promise<void> }).markSent(qs, 'eqsl');

describe('gravar sem desfazer o que mudou no meio', () => {
  const saved = new Map<number, Qso>();
  /** solta a próxima gravação presa (simula o banco demorando) */
  let gate: Promise<void> | null = null;
  let broken = false;
  beforeEach(() => {
    saved.clear();
    gate = null;
    broken = false;
    (app as unknown as { store: unknown }).store = {
      update: async (q: Qso) => {
        const g = gate;
        gate = null;
        if (g) await g;
        saved.set(q.id!, JSON.parse(JSON.stringify(q)) as Qso);
      },
      updateMany: async (qs: Qso[]) => {
        const g = gate;
        gate = null;
        if (g) await g;
        if (broken) throw new Error('disco cheio');
        for (const q of qs) saved.set(q.id!, JSON.parse(JSON.stringify(q)) as Qso);
      },
      remove: async () => undefined,
      removeMany: async () => {
        if (broken) throw new Error('disco cheio');
      },
    };
    app.log = [qso(1), qso(2), qso(3)];
  });
  const inLog = (id: number) => app.log.find((q) => q.id === id)!;

  it('edição feita durante o envio ao eQSL continua valendo', async () => {
    const sent = [...app.log];
    await app.updateQso({ ...qso(1), comment: 'novo' }, qso(1));
    await mark(sent);
    for (const q of [inLog(1), saved.get(1)!]) {
      expect(q.comment).toBe('novo');
      expect(q.eqslSent).toBe('Y');
      expect(q.extra.EQSL_QSLSDATE).toMatch(/^\d{8}$/);
    }
  });

  it('edição no meio da gravação das marcas não se perde, no log nem no banco', async () => {
    let open = () => {};
    gate = new Promise((r) => (open = r));
    const run = mark([...app.log]);
    const edits = [1, 3].map((id) => app.updateQso({ ...qso(id), comment: 'novo' }, qso(id)));
    open();
    await Promise.all([run, ...edits]);
    for (const id of [1, 3])
      for (const q of [inLog(id), saved.get(id)!]) {
        expect(q.comment).toBe('novo');
        expect(q.eqslSent).toBe('Y');
      }
    expect(inLog(2).eqslSent).toBe('Y');
  });

  it('salvar uma edição aberta antes do envio não apaga a marca de enviado', async () => {
    const opened = qso(2);
    await mark([...app.log]);
    await app.updateQso({ ...opened, name: 'Ana' }, opened);
    expect(inLog(2)).toMatchObject({ name: 'Ana', eqslSent: 'Y' });
    expect(saved.get(2)).toMatchObject({ name: 'Ana', eqslSent: 'Y' });
  });

  it('QSO apagado durante o envio não volta', async () => {
    const sent = [...app.log];
    await app.deleteQso(inLog(2));
    await mark(sent);
    expect(app.log.map((q) => q.id)).toEqual([1, 3]);
    expect(saved.has(2)).toBe(false);
  });

  it('lote que falha não altera nem apaga nada', async () => {
    broken = true;
    const log = app.log;
    await expect(app.updateMany(log.map((q) => ({ ...q, comment: 'x' })))).rejects.toThrow('disco cheio');
    expect(app.log).toBe(log);
    expect(await app.deleteMany([...log])).toBe(false);
    expect(app.log).toHaveLength(3);
  });

  it('campo limpo na edição fica limpo', () => {
    const b = qso(1, { name: 'Ana', extra: { QSL_VIA: 'X' } });
    const out = rebaseQso(b, { ...b, name: undefined, extra: {} }, { ...b, lotwRcvd: 'Y', extra: { QSL_VIA: 'X', STATE: 'MA' } });
    expect(out.name).toBeUndefined();
    expect(out.lotwRcvd).toBe('Y');
    expect(out.extra).toEqual({ STATE: 'MA' });
  });
});
