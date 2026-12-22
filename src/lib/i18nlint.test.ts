/**
 * Texto em português escrito direto no código, sem passar pelo t(): nas telas (texto, title, placeholder,
 * aria-label…), nos HTML que o programa monta e nas mensagens. Lê a árvore do código, não por regex.
 * Acusou um texto novo? Ponha em t('…') e traduza em en.json e es.json. Só o que não é texto de tela
 * (nome próprio, palavra que o programa lê num arquivo) entra em OK, com o motivo.
 */
import { parse } from 'svelte/compiler';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';

const files = import.meta.glob<string>(['../**/*.svelte', '../**/*.ts', '!../**/*.test.ts', '!../lib/help*.ts', '!../test-setup.ts'], { query: '?raw', import: 'default', eager: true });

/** Acento português ou palavra que só o português tem. */
const PT = /[ãõçáéíóúâêôà]|\b(não|nao|sem|para|com|uma|dos|das|pelo|pela|você|seu|sua|ainda|arquivo|erro|porta|lista|gravado|gravar|nenhum|escolha|indicativo|modo|banda|nome|data|hora)\b/i;
const WORDY = /\p{L}{3,}.*\s.*\p{L}{2,}/u;

const OK: Record<string, RegExp> = {
  'ConfReport.svelte': /^pill /, // classe de estilo
  'CustomAwardForm.svelte': /Maranhão/, // exemplo de lista: nomes de estados
  'KeyerForm.svelte': /^Standard COM$/, // nome da porta no driver
  'About.svelte': /hamqsl\.com/,
  'LazyLog.svelte': /^40m ssb/, // exemplo digitado
  'WebGen.svelte': /^Português$/, // cada idioma no próprio idioma
  'i18n.ts': /^Português$/,
  'plural.ts': /./, // tabela de palavras dos três idiomas
  'clubs.ts': /^skccgroup\.com/, // caminho no site do clube
  'customawards.ts': /^\p{L}+( \p{L}+)?$/u, // estados do Brasil
  'lotw.ts': /signé/, // respostas do TQSL em outros idiomas
  'store.ts': /SELECT|INSERT|CREATE TABLE|CASE WHEN|^sem indicativo\/data$|^indicativo ou data inválidos$/, // SQL e erros que não saem do arquivo
  'webpage.ts': /./, // dicionário próprio da página gerada
};

/** `shown`: vai direto para a tela. Num literal solto, o que é chave do dicionário passa: alguém traduz ao mostrar. */
const isPt = (s: string, shown = /<\w/.test(s)) => {
  const v = s.replace(/<[^>]*>/g, ' ').trim();
  if (!v || (!shown && v in en)) return false;
  // sem acento, só acusa frase: uma palavra solta ("lista", "erro") costuma ser nome interno
  return /[ãõçáéíóúâêôà]/i.test(v) || (PT.test(v) && WORDY.test(v) && !/^[\w./:#-]+$/.test(v) && !/[{};=]/.test(v));
};

function fromTs(src: string): string[] {
  const out: string[] = [];
  const visit = (n: ts.Node, inT: boolean) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 't') inT = true;
    if (ts.isCallExpression(n) && /^(console\.|localStorage\.)/.test(n.expression.getText())) return;
    if (!inT && (ts.isStringLiteralLike(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n))) if (isPt(n.text)) out.push(n.text.trim().slice(0, 120));
    ts.forEachChild(n, (c) => visit(c, inT));
  };
  visit(ts.createSourceFile('x.ts', src, ts.ScriptTarget.Latest, true), false);
  return out;
}

function fromSvelte(src: string): string[] {
  const out: string[] = [];
  const push = (s: unknown, shown?: boolean) => typeof s === 'string' && isPt(s, shown) && out.push(s.trim().slice(0, 120));
  const visit = (n: unknown, inT: boolean) => {
    if (Array.isArray(n)) return n.forEach((c) => visit(c, inT));
    if (!n || typeof n !== 'object') return;
    const o = n as Record<string, any>;
    if (o.type === 'StyleSheet' || o.type === 'Comment') return;
    if (o.type === 'CallExpression') {
      if (o.callee?.name === 't') inT = true;
      if (['console', 'localStorage'].includes(o.callee?.object?.name)) return;
    }
    if (!inT) {
      if (o.type === 'Literal') push(o.value);
      if (o.type === 'TemplateElement') push(o.value?.cooked);
      if (o.type === 'Text') push(o.data, true);
    }
    for (const [k, v] of Object.entries(o)) if (k !== 'leadingComments' && k !== 'trailingComments' && k !== 'comments') visit(v, inT);
  };
  visit(parse(src, { modern: true }), false);
  return out;
}

describe('texto fixo em português', () => {
  it('nada fora do t()', () => {
    const bad: string[] = [];
    for (const [path, src] of Object.entries(files)) {
      const name = path.replace(/^.*\//, '');
      for (const s of path.endsWith('.svelte') ? fromSvelte(src) : fromTs(src)) if (!OK[name]?.test(s)) bad.push(`${name}: ${s}`);
    }
    expect(bad).toEqual([]);
  });

  it('acha o que tem de achar', () => {
    expect(fromTs("const a = 'não gravei'; const b = t('não gravei isso'); const c = `<th>ESTAÇÃO</th>${a}`;")).toEqual(['não gravei', '<th>ESTAÇÃO</th>']);
    expect(fromSvelte('<p title="Próximo">Estação <b>{t("Não achei")}</b>{"ação"}</p>')).toEqual(['Próximo', 'Estação', 'ação']);
  });
});
