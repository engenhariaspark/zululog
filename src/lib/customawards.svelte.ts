/** Diplomas criados pelo usuário, guardados no computador (localStorage). */
import { customDef, type CustomAward } from './customawards';
import type { AwardDef } from './awards';

const KEY = 'zululog.diplomas';

function load(): CustomAward[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((c) => c && typeof c.id === 'string') : [];
  } catch {
    return [];
  }
}

class CustomAwards {
  list = $state<CustomAward[]>(load());
  defs = $derived<AwardDef[]>(this.list.map(customDef));

  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.list));
  }

  put(c: CustomAward) {
    const snap = $state.snapshot(c) as CustomAward;
    const i = this.list.findIndex((x) => x.id === snap.id);
    this.list = i >= 0 ? this.list.map((x, j) => (j === i ? snap : x)) : [...this.list, snap];
    this.save();
  }

  remove(id: string) {
    this.list = this.list.filter((c) => c.id !== id);
    this.save();
  }

  get(id: string): CustomAward | undefined {
    return this.list.find((c) => c.id === id);
  }
}

export const customAwards = new CustomAwards();
