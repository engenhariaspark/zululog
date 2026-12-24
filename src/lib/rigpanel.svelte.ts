/** Estado do painel do rádio: o que ele leu, os botões do usuário e os pedidos ao panel.rs. */
import { t } from './i18n';
import { SwrAlarm, swr, swrLimitOf, SWR_MIN_PO, watts, type MeterView } from './meters';
import { rig } from './rig.svelte';
import { cleanButtons, KNOB_IDS, MAX_BUTTONS, maxPowerOf, planButton, buttonApplies, widthHz, type KnobId, type PanelButton, type PanelValues } from './rigpanel';
import { isTauri } from './store';

const NO_METER: MeterView = { tx: false, s: null, po: null, swr: null, alc: null };

const KEY = 'zululog.painel';

function load(): PanelButton[] {
  try {
    return cleanButtons(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}

class RigPanel {
  supported = $state<boolean | null>(null);
  values = $state<PanelValues>({});
  buttons = $state<PanelButton[]>(load());
  /** Um pedido por vez: clicar duas vezes não embaralha os ajustes de dois botões. */
  busy = $state(false);
  onError: ((text: string) => void) | undefined;
  /** O que os medidores mostram: a potência é o pico do último segundo, e os de TX guardam a última marcação. */
  meter = $state<MeterView>({ ...NO_METER });
  onSwr: ((ratio: number, w: number) => void) | undefined;
  private alarm = new SwrAlarm();
  private peakAt = 0;

  /** Vale a pena perguntar ao rádio? */
  get wanted(): boolean {
    const p = rig.active;
    return p?.kind === 'yaesu' && p.panel !== false && rig.live.connected && !rig.followsWsjtx;
  }
  get show(): boolean {
    return this.wanted && this.supported === true;
  }
  get maxW(): number {
    return maxPowerOf(rig.active);
  }

  get metersOn(): boolean {
    return rig.active?.meters !== false;
  }
  get swrLimit(): number {
    return swrLimitOf(rig.active?.swrAlarm);
  }
  toggleMeters() {
    if (!rig.active) return;
    rig.active.meters = !this.metersOn;
    rig.saveRigs();
    this.meter = { ...NO_METER };
    void this.tell();
  }
  setSwrLimit(v: number) {
    if (!rig.active) return;
    rig.active.swrAlarm = swrLimitOf(v);
    rig.saveRigs();
  }
  feed(v: MeterView, now = Date.now()) {
    if (!this.metersOn || !this.bars.size) return;
    const m = { ...this.meter, tx: v.tx };
    if (!v.tx) {
      if (v.s !== null) m.s = v.s;
    } else {
      if (v.po !== null && (m.po === null || v.po >= m.po || now - this.peakAt > 1000)) {
        m.po = v.po;
        this.peakAt = now;
      }
      if (v.swr !== null && v.po !== null && v.po >= SWR_MIN_PO) m.swr = v.swr;
      if (v.alc !== null) m.alc = v.alc;
    }
    this.meter = m;
    if (this.alarm.feed(v, this.swrLimit, now)) this.onSwr?.(swr(v.swr!), watts(v.po!));
  }

  private ready: Promise<void> = Promise.resolve();
  init(): Promise<void> {
    return (this.ready = this.start());
  }
  private async start() {
    if (!isTauri()) return;
    const { listen } = await import('./native');
    await listen<{ supported: boolean | null; values: PanelValues }>('rig-panel', (e) => {
      this.supported = e.payload.supported;
      this.values = e.payload.values;
    });
    await listen<MeterView>('rig-meter', (e) => this.feed(e.payload));
  }

  private bars = new Set<object>();
  /**
   * Uma barra entrou na tela (o rádio passa a ser lido) ou saiu dela. Ao trocar de layout a barra nova pode entrar
   * antes de a velha sair, por isso cada uma se identifica.
   */
  async watch(bar: object, want: boolean) {
    if (want) this.bars.add(bar);
    else this.bars.delete(bar);
    // saiu e voltou no mesmo instante: a barra não pisca
    await Promise.resolve();
    if (!this.bars.size) {
      this.supported = null;
      this.values = {};
      this.meter = { ...NO_METER };
    }
    await this.tell();
  }
  private async tell() {
    if (!isTauri()) return;
    await this.ready;
    const on = this.bars.size > 0;
    const { invoke } = await import('./native');
    await invoke('rig_panel_watch', { on, meters: this.metersOn }).catch(() => undefined);
  }

  hide() {
    if (!rig.active) return;
    rig.active.panel = false;
    rig.saveRigs();
  }

  private async send(knob: KnobId, value: number) {
    const { invoke } = await import('./native');
    await invoke('rig_panel_set', { knob, value });
    this.values = { ...this.values, [knob]: value };
  }

  /** Faz os pedidos em ordem e para no primeiro que o rádio recusar. */
  private async run(steps: [KnobId, number][]): Promise<boolean> {
    if (this.busy || !steps.length) return !this.busy;
    this.busy = true;
    try {
      for (const [k, v] of steps) await this.send(k, v);
      return true;
    } catch (e) {
      this.onError?.(t('Painel do rádio: {0}', String(e)));
      return false;
    } finally {
      this.busy = false;
    }
  }

  set(knob: KnobId, value: number): Promise<boolean> {
    if (knob === 'power' && value > this.maxW) {
      this.onError?.(t('O limite do painel é {0} W (Configurações → Rádio).', this.maxW));
      return Promise.resolve(false);
    }
    return this.run([[knob, value]]);
  }

  press(b: PanelButton): Promise<boolean> {
    const p = planButton(b, this.values, rig.live.mode, this.maxW);
    if (p.over) {
      this.onError?.(t('O botão {0} pede {1} W e o limite do painel é {2} W: nada foi mudado.', b.name, b.set.power ?? 0, this.maxW));
      return Promise.resolve(false);
    }
    if (!buttonApplies(b, rig.live.mode)) {
      this.onError?.(t('O botão {0} não tem nada para mudar no modo {1}.', b.name, rig.live.mode));
      return Promise.resolve(false);
    }
    return this.run(p.steps);
  }

  /** O rádio está como o botão manda? */
  isOn(b: PanelButton): boolean {
    const p = planButton(b, this.values, rig.live.mode, this.maxW);
    return !p.over && !p.steps.length && buttonApplies(b, rig.live.mode);
  }

  /** Guarda como botão os ajustes escolhidos, com os valores de agora. */
  addButton(name: string, knobs: KnobId[]): boolean {
    const set: PanelValues = {};
    for (const k of KNOB_IDS) {
      const v = this.values[k];
      if (!knobs.includes(k) || v === undefined) continue;
      const x = k === 'width' ? widthHz(rig.live.mode, v) : v;
      if (x !== undefined) set[k] = x;
    }
    const [b] = cleanButtons([{ id: Math.random().toString(36).slice(2, 8), name, set }]);
    if (!b || this.buttons.length >= MAX_BUTTONS) return false;
    this.buttons = [...this.buttons, b];
    this.save();
    return true;
  }
  removeButton(id: string) {
    this.buttons = this.buttons.filter((b) => b.id !== id);
    this.save();
  }
  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.buttons));
  }
}

export const rigPanel = new RigPanel();
