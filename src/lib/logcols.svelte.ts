/** As colunas do log escolhidas pelo operador, guardadas no computador. */
import { cleanCols, colsOf, DEFAULT_COLS, moveCol, toggleCol } from './logcols';

const KEY = 'zululog.colunas';

function load(): string[] {
  try {
    return cleanCols(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return [...DEFAULT_COLS];
  }
}

class LogCols {
  ids = $state<string[]>(load());
  list = $derived(colsOf(this.ids));

  private set(ids: string[]) {
    this.ids = ids;
    localStorage.setItem(KEY, JSON.stringify(ids));
  }
  toggle(id: string) {
    this.set(toggleCol(this.ids, id));
  }
  move(id: string, by: -1 | 1) {
    this.set(moveCol(this.ids, id, by));
  }
  reset() {
    this.set([...DEFAULT_COLS]);
  }
}

export const logCols = new LogCols();
