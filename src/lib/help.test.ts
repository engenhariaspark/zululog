import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import { HELP, HELP_PT, helpFor, searchHelp } from './help';
import { GROUPS_EN, HELP_EN } from './help.en';
import { GROUPS_ES, HELP_ES } from './help.es';

const tags = (s: string) => (s.match(/<[^>]+>/g) ?? []).sort().join('');
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('ajuda', () => {
  it('ids únicos e todo assunto com texto', () => {
    expect(new Set(HELP.map((h) => h.id)).size).toBe(HELP.length);
    for (const h of HELP) expect(h.body.length).toBeGreaterThan(40);
  });
  it('busca sem acento e sem maiúscula', () => {
    expect(searchHelp('radio').some((h) => h.id === 'radio')).toBe(true);
    expect(searchHelp('ETIQUETA').some((h) => h.id === 'papel')).toBe(true);
    expect(searchHelp('xyzqwe')).toEqual([]);
    expect(searchHelp('')).toHaveLength(HELP.length);
  });
});

describe.each([
  ['en', HELP_EN, GROUPS_EN, en],
  ['es', HELP_ES, GROUPS_ES, es],
] as const)('ajuda em %s', (l, texts, groups, dict) => {
  const topics = helpFor(l);

  it('tem os mesmos assuntos e grupos do português', () => {
    expect(Object.keys(texts).sort()).toEqual(HELP_PT.map((h) => h.id).sort());
    expect(Object.keys(groups).sort()).toEqual([...new Set(HELP_PT.map((h) => h.group))].sort());
  });

  it.each(HELP_PT.map((h) => [h.id, h] as const))('%s: mesmas marcas, setas e números', (id, pt) => {
    const b = texts[id].body;
    expect(tags(b)).toBe(tags(pt.body));
    expect(count(b, /→/g)).toBe(count(pt.body, /→/g));
    // portas, endereços, medidas: número trocado na tradução manda o usuário para o lugar errado
    const nums = (s: string) => (s.replace(/[.,](?=\d)/g, '').match(/\d{3,}/g) ?? []).sort();
    expect(nums(b)).toEqual(nums(pt.body));
  });

  it('chama abas e botões pelo nome que está na tela', () => {
    const names = ['Configurações', 'Importar log', 'Exportar ADIF', 'Gerenciador de QSOs', 'Banco de dados', 'Restaurar', 'Voltar este', 'Atualizar agora', 'Procurar atualização', 'Novo log…', 'Abrir outro log…', 'Voltar ao log principal', 'Testar conexão', 'Soltar o CAT para o WSJT-X', 'Alertas FT8', 'Quem usa o LoTW', 'Imprimir / PDF', 'Baixar confirmações', 'Recalcular país', 'Preferências', 'Manutenção e listas', 'Atualizar tudo', 'O que falta', 'Memórias de frequência'];
    const all = topics.map((h) => h.title + ' ' + h.body).join(' ').toLowerCase();
    expect(names.filter((n) => !all.includes((dict as Record<string, string>)[n].toLowerCase()))).toEqual([]);
  });

  it('busca no idioma', () => {
    expect(searchHelp(l === 'en' ? 'first steps' : 'primeros pasos', topics)[0].id).toBe('inicio');
    expect(searchHelp('backup', topics).some((h) => h.id === 'backup')).toBe(true);
    expect(searchHelp('primeiros passos', topics)).toEqual([]);
  });
});
