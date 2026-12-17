import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
  localStorage.setItem('zululog.qsl', JSON.stringify({ lotwUser: 'pr8ep', lotwSince: '2026-12-01', wavelogUrl: 'log.a.com', wavelogStation: '1' }));
  localStorage.setItem('zululog.cw', JSON.stringify({ kind: 'cat', wpm: 25, lesson: 9, mode: 'qso' }));
});

import { app } from './app.svelte';
import { morseText, score, toElements, trainerSettings } from './cw';
import { keyer } from './keyer.svelte';
import { hrdlogReply, qrzlogFatal, weblogMark, weblogReply, weblogSent, weblogTarget } from './online';
import { loadProfiles } from './profiles';
import { qsl } from './qslsync.svelte';
import { emptyStation } from './settings';
import { readLatest } from './update.svelte';
import type { Qso } from './types';

const q = (x: Record<string, string> = {}): Qso => ({ call: 'W1AW', start: '2026-12-01T12:00:00Z', band: '20m', mode: 'CW', extra: x });

describe('Wavelog por servidor e perfil', () => {
  const a = weblogTarget('https://log.a.com/', '1');
  const b = weblogTarget('log.a.com', '2');
  it('o mesmo endereço dá o mesmo destino, sem mostrar o endereço', () => {
    expect(weblogTarget('log.a.com/index.php/dashboard', '')).toBe(a);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9A-Z]{3,8}$/);
    expect(weblogTarget('', '1')).toBe('');
  });
  it('marca de um não vale para o outro; a antiga vale para o destino daquele tempo', () => {
    const one = q({ APP_ZULULOG_WAVELOG: a });
    expect([weblogSent(one, a), weblogSent(one, b)]).toEqual([true, false]);
    const old = q({ APP_ZULULOG_WAVELOG: 'Y' });
    expect([weblogSent(old, a, a), weblogSent(old, b, a)]).toEqual([true, false]);
    expect(weblogMark(old, b)).toBe(`Y,${b}`);
    expect(qsl.weblogSent(old)).toBe(true);
    qsl.cfg.wavelogStation = '2';
    expect(qsl.weblogSent(old)).toBe(false);
  });
});

it('recusa de acesso não vira "já estava lá" e para o envio em qualquer idioma', () => {
  expect(weblogReply(401, '{"reason":"API key already revoked"}')).toMatchObject({ res: 'erro', fatal: true });
  expect(weblogReply(200, '{"status":"abort","messages":["Bad band"]}').fatal).toBeUndefined();
  expect(hrdlogReply('<error>Invalid code</error>').fatal).toBe(true);
  expect(hrdlogReply('<error>Bad date</error>').fatal).toBe(false);
  expect([qrzlogFatal({ REASON: 'invalid api key' }), qrzlogFatal({ REASON: 'bad QSO date' })]).toEqual([true, false]);
});

it('data da última busca é da conta; a antiga, sem conta, não vale', () => {
  expect(qsl.since('lotw')).toBe('');
  (qsl as unknown as { setSince(k: string, day: string): void; sinceKey(s: string): string }).setSince('lotw|PR8EP|', '2026-12-17');
  expect(qsl.since('lotw')).not.toBe('');
  qsl.cfg.lotwUser = 'py2xx';
  expect(qsl.since('lotw')).toBe('');
});

describe('CW', () => {
  it('acento não é erro de quem copiou', () => {
    expect(morseText('São João!')).toBe('SAO JOAO');
    expect(score('São João', 'SAO JOAO').pct).toBe(100);
    expect(toElements('Ã')).toEqual(toElements('A'));
  });
  it('treino e manipulador não se misturam', () => {
    expect(keyer.cfg).toMatchObject({ kind: 'cat', wpm: 25 });
    expect('lesson' in keyer.cfg).toBe(false);
    expect(trainerSettings({ mode: 'koch', lesson: 2 }, '{"mode":"qso","lesson":9,"kind":"cat"}')).toEqual({ mode: 'qso', lesson: 9 });
    expect(trainerSettings({ lesson: 2 }, '{"lesson":')).toEqual({ lesson: 2 });
  });
  it('{LOG} grava o QSO de quando a mensagem começou, e só ele', async () => {
    vi.useFakeTimers();
    const run = async (after: string) => {
      app.draft.call = 'W1AW';
      const n = app.saveSignal;
      await keyer.send('TU {LOG}');
      app.draft.call = after;
      vi.advanceTimersByTime(900);
      return app.saveSignal - n;
    };
    expect(await run('W1AW')).toBe(1);
    expect(await run('K1ABC')).toBe(0);
    vi.useRealTimers();
  });
});

it('perfil antigo não herda o endereço do ativo', () => {
  const cur = { ...emptyStation, call: 'PR8EP', street: 'Rua A' };
  const raw = JSON.stringify({ active: 'a', list: [{ id: 'a', name: 'Casa', station: { call: 'PR8EP' } }, { id: 'b', name: 'Praia', station: { call: 'PR8EP/P' } }] });
  expect(loadProfiles(raw, cur).list.map((p) => [p.station.call, p.station.street])).toEqual([['PR8EP', 'Rua A'], ['PR8EP/P', '']]);
});

it('resposta guardada do atualizador estragada', () => {
  expect(readLatest('{"version":"0.3')).toBeNull();
  expect(readLatest('{}')).toBeNull();
  expect(readLatest('{"version":"0.32.0","url":"u","auto":true}')).toMatchObject({ version: '0.32.0', auto: false });
});
