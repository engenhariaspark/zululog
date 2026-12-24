/** A agenda de expedições guardada, e as que o operador pediu para avisar. */
import { ADXO_URL, callsOf, isCall, parseAdxo, type Expedition } from './adxo';
import { app } from './app.svelte';
import { modeGroup } from './bands';
import type { AlertRule } from './clusteralert';
import { t } from './i18n';
import { httpGo } from './nethttp';
import type { SpotItem } from './spots';

const KEY = 'zululog.agenda';
/** O dono da lista a atualiza poucas vezes por dia: mais do que isto é só peso no site dele. */
const FRESH = 12 * 3_600_000;

export interface Watch {
  call: string;
  country: string;
  calls: string[];
  to: string;
}
interface Saved {
  at: number;
  items: Expedition[];
  /** as incluídas à mão: baixar a lista de novo não mexe nelas */
  mine: Expedition[];
  watch: Watch[];
}

function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.items)) return { at: Number(v.at) || 0, items: v.items, mine: Array.isArray(v.mine) ? v.mine : [], watch: Array.isArray(v.watch) ? v.watch : [] };
  } catch {
    /* começa vazia */
  }
  return { at: 0, items: [], mine: [], watch: [] };
}
const today = () => new Date().toISOString().slice(0, 10);
const same = (w: Pick<Watch, 'call' | 'to'>, e: Pick<Expedition, 'call' | 'to'>) => w.call === e.call && w.to === e.to;

class Agenda {
  private saved = $state<Saved>(load());
  busy = $state(false);
  error = $state('');
  readonly items = $derived.by(() => [...this.saved.mine, ...this.saved.items].sort((a, b) => a.from.localeCompare(b.from)));
  get at() {
    return this.saved.at;
  }

  private store() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.saved));
    } catch {
      /* sem espaço: vale até fechar */
    }
  }

  /** Ao abrir a janela só baixa se a guardada estiver velha; o botão baixa sempre. */
  async refresh(force = false) {
    const age = Date.now() - this.saved.at;
    if (this.busy || (!force && this.saved.items.length && age >= 0 && age < FRESH)) return;
    this.busy = true;
    this.error = '';
    try {
      const r = await httpGo(ADXO_URL, {}, 30_000);
      if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
      const items = parseAdxo(r.text);
      if (!items.length) throw new Error(t('a resposta não parece a lista de expedições'));
      const mine = this.saved.mine.filter((e) => e.to >= today());
      const all = [...mine, ...items];
      // a expedição avisada que mudou de data ou ganhou indicativo continua avisada
      const watch = this.saved.watch
        .filter((w) => w.to >= today())
        .map((w) => {
          const e = all.find((x) => same(w, x)) ?? all.find((x) => x.call === w.call && x.country === w.country);
          return e ? this.asWatch(e) : w;
        });
      this.saved = { at: Date.now(), items, mine, watch };
      this.store();
    } catch (e) {
      this.error = t('Não consegui baixar a agenda: ') + (e instanceof Error ? e.message : String(e));
    } finally {
      this.busy = false;
    }
  }

  private asWatch(e: Expedition): Watch {
    return { call: e.call, country: e.country, calls: callsOf(e), to: e.to };
  }
  /** Sem o indicativo inteiro ("VK9") não há o que procurar no cluster. */
  canWatch(e: Expedition): boolean {
    return callsOf(e).length > 0;
  }
  watched(e: Expedition): boolean {
    return this.saved.watch.some((w) => same(w, e));
  }
  toggle(e: Expedition) {
    this.saved.watch = this.watched(e) ? this.saved.watch.filter((w) => !same(w, e)) : [...this.saved.watch, this.asWatch(e)];
    this.store();
  }

  /** Liga o sino de várias de uma vez; devolve quantas ligou. */
  watchAll(list: Expedition[]): number {
    const add = list.filter((e) => this.canWatch(e) && !this.watched(e));
    this.saved.watch = [...this.saved.watch, ...add.map((e) => this.asWatch(e))];
    this.store();
    return add.length;
  }

  /** Inclui uma que não está na lista, já com o sino ligado. Devolve o erro para mostrar, ou ''. */
  add(call: string, from: string, to: string): string {
    const c = call.trim().toUpperCase();
    if (!/^[A-Z0-9/]{3,15}$/.test(c) || !isCall(c)) return t('Escreva o indicativo inteiro, como A33AA.');
    const day = /^\d{4}-\d\d-\d\d$/;
    if (!day.test(from) || !day.test(to)) return t('Preencha as duas datas.');
    if (from > to) return t('A data do fim é antes do começo.');
    if (to < today()) return t('Essa expedição já terminou.');
    if (this.items.some((e) => e.to >= today() && from <= e.to && e.from <= to && callsOf(e).includes(c))) return t('{0} já está na agenda.', c);
    const e: Expedition = { from, to, country: app.lookup(c)?.name ?? '', call: c, qsl: '', info: '', link: 'https://www.qrz.com/db/' + c, mine: true };
    this.saved.mine = [...this.saved.mine, e];
    this.saved.watch = [...this.saved.watch, this.asWatch(e)];
    this.store();
    return '';
  }
  remove(e: Expedition) {
    this.saved.mine = this.saved.mine.filter((x) => !same(x, e));
    this.saved.watch = this.saved.watch.filter((w) => !same(w, e));
    this.store();
  }

  /**
   * A regra de alerta para este spot, se ele é de uma expedição avisada. Depois de trabalhar a estação nesta banda e
   * neste tipo de modo, ela não avisa mais ali.
   */
  ruleFor(s: Pick<SpotItem, 'call' | 'band' | 'mode'>): AlertRule | undefined {
    const w = this.saved.watch.find((x) => x.to >= today() && x.calls.includes(s.call));
    if (!w) return undefined;
    const g = modeGroup(s.mode);
    if (app.log.some((q) => q.call === s.call && q.band === s.band && modeGroup(q.mode) === g)) return undefined;
    return { id: 'agenda', name: t('Expedição'), enabled: true, calls: s.call, levels: ['ANY'], bands: [], groups: [], sound: true, telegram: true };
  }
}

export const agenda = new Agenda();
