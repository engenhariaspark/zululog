/** 0.38.0: painel do rádio (FT-710): larguras, botões do usuário e o limite de potência. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { m, calls: [] as [string, any][], refuse: '', heard: undefined as undefined | ((e: any) => void) };
});
vi.mock('./native', () => ({
  invoke: async (cmd: string, args: any) => {
    h.calls.push([cmd, args]);
    if (h.refuse && args?.knob === h.refuse) throw 'recusado';
  },
  listen: async (name: string, f: (e: any) => void) => {
    if (name === 'rig-panel') h.heard = f;
    return () => undefined;
  },
}));
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
import { rig } from './rig.svelte';
import { cleanButtons, maxPowerOf, planButton, widthCode, widthHz, widthsFor } from './rigpanel';
import { rigPanel as p } from './rigpanel.svelte';

const sent = () => h.calls.filter(([c]) => c === 'rig_panel_set').map(([, a]) => [a.knob, a.value]);
const one = (p: object) => ({ profiles: [{ id: 'r', ...p } as never], active: 'r' });
const btn = (set: object, name = 'DX') => cleanButtons([{ id: 'x', name, set }])[0];

describe('larguras do manual do FT-710', () => {
  it('código e Hz, por modo', () => {
    expect([widthHz('USB', 13), widthHz('LSB', 23), widthHz('CW', 10), widthHz('DATA-U', 18), widthHz('RTTY', 20)]).toEqual([2400, 4000, 500, 3000, 4000]);
    expect([widthHz('USB', 0), widthHz('USB', 24), widthHz('FM', 5)]).toEqual([0, undefined, undefined]);
    expect([widthsFor('AM'), widthsFor('DATA-FM'), widthsFor('')]).toEqual([[], [], []]);
  });
  it('Hz para código, o mais próximo que o modo tem', () => {
    expect([widthCode('USB', 2400), widthCode('CW', 2400), widthCode('CW-R', 2700), widthCode('USB', 0), widthCode('AM', 2400)]).toEqual([13, 17, 17, 0, undefined]);
    for (const m of ['USB', 'CW']) widthsFor(m).forEach((hz, i) => expect(widthCode(m, hz)).toBe(i + 1));
  });
});

describe('botões do usuário', () => {
  it('só entra o que serve', () => {
    expect(cleanButtons([{ id: 1, name: '  Contest SSB  ', set: { power: 100, tuner: 2, agc: 9, nb: 1, foo: 3, att: 1.5 } }, { name: '', set: { nb: 1 } }, { name: 'vazio', set: {} }, null, 7])).toEqual([{ id: '1', name: 'Contest SSB', set: { power: 100, nb: 1 } }]);
    expect(cleanButtons('x')).toEqual([]);
  });
  it('manda só o que muda; a largura segue o modo', () => {
    const b = btn({ power: 50, width: 2400, nb: 1 });
    expect(planButton(b, { power: 50, width: 0, nb: 0 }, 'USB', 100)).toEqual({ steps: [['width', 13], ['nb', 1]], over: false });
    expect(planButton(b, { power: 50, width: 0, nb: 0 }, 'CW', 100).steps).toEqual([['width', 17], ['nb', 1]]);
    expect(planButton(b, { power: 50, width: 0, nb: 1 }, 'FM', 100).steps).toEqual([]);
    expect(planButton(b, {}, 'USB', 40)).toEqual({ steps: [], over: true });
  });
  it('limite de potência', () => {
    expect([maxPowerOf(undefined), maxPowerOf({}), maxPowerOf({ panelMaxW: 30 }), maxPowerOf({ panelMaxW: 0 }), maxPowerOf({ panelMaxW: 500 })]).toEqual([100, 100, 30, 100, 100]);
  });
});

describe('a barra', () => {
  const errs: string[] = [];
  beforeEach(async () => {
    h.calls.length = errs.length = 0;
    h.refuse = '';
    p.onError = (t) => void errs.push(t);
    rig.rigs = one({ name: 'FT-710', kind: 'yaesu' });
    rig.live = { connected: true, freqHz: 14_200_000, mode: 'USB', error: null };
    p.buttons = [];
    await p.init();
    h.heard!({ payload: { supported: true, values: { power: 50, width: 13, nb: 0, nr: 0, tuner: 1 } } });
  });
  it('aparece só com o FT-710 ligado e sem ter sido escondida', () => {
    expect(p.show).toBe(true);
    h.heard!({ payload: { supported: false, values: {} } });
    expect(p.show).toBe(false);
    h.heard!({ payload: { supported: true, values: {} } });
    p.hide();
    expect([p.show, rig.active?.panel]).toEqual([false, false]);
    rig.rigs = one({ name: 'IC-7300', kind: 'icom' });
    expect(p.wanted).toBe(false);
  });
  it('muda um ajuste; recusado, fica o que o rádio tem e avisa', async () => {
    expect(await p.set('power', 20)).toBe(true);
    expect([sent(), p.values.power]).toEqual([[['power', 20]], 20]);
    h.refuse = 'nb';
    expect(await p.set('nb', 1)).toBe(false);
    expect([p.values.nb, errs.length, p.busy]).toEqual([0, 1, false]);
  });
  it('o limite vale para a lista e para os botões: nada é mandado', async () => {
    rig.rigs = one({ kind: 'yaesu', panelMaxW: 30 });
    expect(await p.set('power', 40)).toBe(false);
    expect(await p.press(btn({ power: 100, nb: 1 }))).toBe(false);
    expect([sent(), errs.length]).toEqual([[], 2]);
  });
  it('guarda, aperta, acende e apaga um botão', async () => {
    expect(p.addButton('Fonia', ['width', 'nb', 'att'])).toBe(true); // o ATT o rádio não informou
    const b = p.buttons[0];
    expect([b.set, JSON.parse(h.m.get('zululog.painel')!).length]).toEqual([{ width: 2400, nb: 0 }, 1]);
    expect(p.isOn(b)).toBe(true);
    h.heard!({ payload: { supported: true, values: { power: 50, width: 20, nb: 1 } } });
    expect(p.isOn(b)).toBe(false);
    expect(await p.press(b)).toBe(true);
    expect([sent(), p.isOn(b)]).toEqual([[['width', 13], ['nb', 0]], true]);
    p.removeButton(b.id);
    expect([p.buttons.length, h.m.get('zululog.painel')]).toEqual([0, '[]']);
    expect([p.addButton('  ', ['nb']), p.addButton('x', ['att'])]).toEqual([false, false]);
  });
  it('para no primeiro que o rádio recusar', async () => {
    h.refuse = 'nb';
    expect(await p.press(btn({ width: 3000, nb: 1, nr: 1 }))).toBe(false);
    expect([sent(), p.values.nr]).toEqual([[['width', 20], ['nb', 1]], 0]);
  });
  it('a barra nova entra antes de a velha sair (troca de layout): o rádio continua sendo lido', async () => {
    const [a, b] = [{}, {}];
    await p.watch(a, true);
    await Promise.all([p.watch(b, true), p.watch(a, false)]);
    expect([h.calls.at(-1), p.values.power]).toEqual([['rig_panel_watch', { on: true, meters: true }], 50]);
    // sai e volta no mesmo instante: não apaga os valores (0.38.1: a barra piscava a cada 5 s)
    const both = [p.watch(b, false), p.watch(b, true)];
    expect(p.show).toBe(true);
    await Promise.all(both);
    expect([p.show, p.values.power, h.calls.at(-1)]).toEqual([true, 50, ['rig_panel_watch', { on: true, meters: true }]]);
    await p.watch(b, false);
    expect([h.calls.at(-1), p.show]).toEqual([['rig_panel_watch', { on: false, meters: true }], false]);
  });
});
