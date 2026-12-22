/** Clubes carregados: listas de sócios guardadas no computador. */
import { t } from './i18n';
import { clubExtra, memberships, parseRoster, rosterToText, type Club, type ClubAdif, type Membership } from './clubs';

const KEY = 'zululog.clubes';
const ROSTER = (id: string) => 'zululog.clube.' + id;

function loadList(): Club[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

class Clubs {
  list = $state<Club[]>(loadList());
  /** Mudou alguma lista: força recalcular os selos. */
  version = $state(0);
  private rosters = new Map<string, Map<string, string>>();
  private loaded = false;

  private ensure() {
    if (this.loaded) return;
    this.loaded = true;
    for (const c of this.list) this.rosters.set(c.id, parseRoster(localStorage.getItem(ROSTER(c.id)) ?? ''));
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.list));
    this.version++;
  }

  add(name: string, adif: ClubAdif = ''): Club {
    const c: Club = { id: Math.random().toString(36).slice(2, 9), name, adif, enabled: true, count: 0, loaded: '' };
    this.list = [...this.list, c];
    this.save();
    return c;
  }

  remove(id: string) {
    this.list = this.list.filter((c) => c.id !== id);
    this.rosters.delete(id);
    localStorage.removeItem(ROSTER(id));
    this.save();
  }

  /** Troca a lista de sócios do clube. Devolve quantos entraram. */
  setRoster(id: string, text: string): number {
    this.ensure();
    const m = parseRoster(text);
    try {
      localStorage.setItem(ROSTER(id), rosterToText(m));
    } catch {
      throw new Error(t('lista grande demais para guardar'));
    }
    this.rosters.set(id, m);
    const c = this.list.find((x) => x.id === id);
    if (c) {
      c.count = m.size;
      c.loaded = new Date().toISOString().slice(0, 10);
    }
    this.save();
    return m.size;
  }

  of(call: string): Membership[] {
    void this.version;
    if (!call || !this.list.length) return [];
    this.ensure();
    return memberships(call, this.list, this.rosters);
  }

  /** Campos ADIF do número de sócio, para gravar no QSO. */
  extraFor(call: string): Record<string, string> {
    return clubExtra(this.of(call));
  }
}

export const clubs = new Clubs();
