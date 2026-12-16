import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  });
});

import { app } from './app.svelte';
import { qsl } from './qslsync.svelte';
import { emptyStation } from './settings';

const home = { ...emptyStation, call: 'PR8EP' };

describe('Station Location do LoTW por perfil', () => {
  beforeEach(() => {
    app.profiles = { active: 'casa', list: [{ id: 'casa', name: 'Casa', station: home, lotwLocation: 'Bacabal' }, { id: 'p', name: 'Portátil', station: { ...home, call: 'PR8EP/P' }, lotwLocation: '' }] };
    qsl.cfg.location = 'Bacabal';
    qsl.tqsl = { path: 'tqsl.exe', locations: ['Bacabal', 'Portatil'] };
    app.log = [{ id: 1, call: 'K1ABC', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'CW', extra: {} }];
  });

  it('perfil sem local não herda o do anterior e não envia', async () => {
    app.switchProfile('p');
    expect(qsl.cfg.location).toBe('');
    expect(qsl.ready('lotw')).toBe(false);
    await qsl.uploadLotw();
    expect(qsl.log[0].kind).toBe('erro');
    expect(qsl.log[0].text).toContain('Station Location');
  });

  it('voltar ao perfil traz o local dele', () => {
    app.switchProfile('p');
    qsl.cfg.location = 'Portatil';
    app.switchProfile('casa');
    expect(qsl.cfg.location).toBe('Bacabal');
    app.switchProfile('p');
    expect(qsl.cfg.location).toBe('Portatil');
    expect(qsl.ready('lotw')).toBe(true);
  });

  it('perfil novo começa sem local e o anterior guarda o seu', () => {
    app.newProfile('POTA', { ...home, call: 'PR8EP/P' });
    expect(qsl.cfg.location).toBe('');
    expect(app.profiles.list.find((p) => p.id === 'casa')!.lotwLocation).toBe('Bacabal');
  });
});
