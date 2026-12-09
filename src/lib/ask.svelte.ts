/** Pergunta de sim/não dentro da tela (no lugar do confirm() do navegador). */
class Ask {
  text = $state<string | null>(null);
  danger = $state(false);
  private done: ((v: boolean) => void) | null = null;

  ask(text: string, danger = false): Promise<boolean> {
    this.done?.(false);
    this.text = text;
    this.danger = danger;
    return new Promise((r) => (this.done = r));
  }
  answer(v: boolean) {
    const d = this.done;
    this.done = null;
    this.text = null;
    d?.(v);
  }
}

export const asker = new Ask();
export const ask = (text: string, danger = false) => asker.ask(text, danger);
