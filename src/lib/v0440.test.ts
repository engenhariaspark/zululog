// @ts-nocheck: lê os .css pelo node
/** 0.44.0: aparências. */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
// o vitest devolve vazio para .css?raw
const css = readFileSync('src/skins.css', 'utf8');
const base = readFileSync('src/app.css', 'utf8');
const mem = new Map<string, string>();
const root = { dataset: {} as Record<string, string> };
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
vi.stubGlobal('document', { documentElement: root });
const { parseSkin, skin, SKINS, tint } = await import('./skin.svelte');
const files = import.meta.glob<string>('../**/*.svelte', { query: '?raw', import: 'default', eager: true });

const varsOf = (id: string) => Object.fromEntries([...css.slice(css.indexOf(`'${id}'`)).split('}')[0].matchAll(/(--[\w-]+):\s*(#[0-9a-f]+)/g)].map((m) => [m[1], m[2]]));
const lum = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

beforeEach(() => mem.clear());

describe('aparência', () => {
  it('guarda a escolha, dá a volta na lista e lixo vira Clássica', () => {
    expect([null, '', 'x', 'dia'].map(parseSkin)).toEqual(['classica', 'classica', 'classica', 'dia']);
    skin.set('classica');
    const seen = SKINS.map(() => (skin.next(), skin.id));
    expect(seen).toEqual(['espectro', 'dia', 'noite', 'classica']);
    skin.set('noite');
    expect([mem.get('zululog.skin'), root.dataset.skin]).toEqual(['noite', 'noite']);
  });
  it('a Clássica não muda: sem regra própria, sem trocar cor de mapa, e toda variável nova traz a cor original', () => {
    expect(css).not.toContain("'classica'");
    skin.set('classica');
    expect(tint('#0b1d33')).toBe('#0b1d33');
    const own = new Set([...base.matchAll(/^\s+(--[\w-]+):/gm)].map((m) => m[1]));
    const bare = Object.entries({ ...files, 'app.css': base }).flatMap(([f, s]) => [...s.matchAll(/var\((--(?:s|t|f|l|m|on)-[\w-]+)\)/g)].filter((m) => !own.has(m[1])).map((m) => `${f} ${m[1]}`));
    expect(bare).toEqual([]);
  });
  it.each(['espectro', 'dia', 'noite'])('%s: dá para ler', (id) => {
    const v = varsOf(id);
    const pairs: [string, string][] = [['--text', '--panel'], ['--text', '--bg'], ['--text', '--s-in'], ['--text', '--s-head'], ['--text', '--s-hi'], ['--text', '--s-pop'], ['--text', '--panel-2'], ['--muted', '--panel'], ['--muted', '--s-head'], ['--muted', '--s-foot'], ['--t-ok', '--panel'], ['--t-warn', '--panel'], ['--t-bad', '--panel'], ['--t-info', '--panel'], ['--t-call', '--s-call'], ['--on-prim', '--s-prim'], ['--on-acc', '--accent'], ['--accent', '--panel']];
    for (const [a, b] of pairs) expect(contrast(v[a], v[b]), `${a} em ${b}`).toBeGreaterThanOrEqual(4.5);
  });
});
