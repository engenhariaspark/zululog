/**
 * Alertas do FT8/FT4, como o JTAlert: cada linha que o WSJT-X/JTDX decodifica chega aqui,
 * é classificada pelo log (país novo, banda nova, grid novo...) e pode tocar um som,
 * piscar a janela, pintar o indicativo no próprio WSJT-X e responder com dois cliques.
 */
import { isTauri } from './store';
import { app } from './app.svelte';
import { rig } from './rig.svelte';
import { bandOf } from './bands';
import { matrixIndex } from './worked';
import { callIndex, hiddenPlace, isNeeded, parseFt8, worthOf, WORTH_ORDER, type Ft8Msg, type HidePlaces, type Worth } from './ft8';
import { t } from './i18n';

/** Como o Rust manda (mensagem 2 do WSJT-X). */
export interface RawDecode {
  id: string;
  isNew: boolean;
  timeMs: number;
  snr: number;
  dt: number;
  df: number;
  mode: string;
  message: string;
  lowConfidence: boolean;
  offAir: boolean;
}

export interface DecodeRow {
  key: number;
  raw: RawDecode;
  msg: Ft8Msg | null;
  band: string;
  mode: string;
  country: string;
  dxcc?: number;
  cont?: string;
  worth?: Worth;
  at: number;
}

export interface Ft8Settings extends HidePlaces {
  sound: boolean;
  /** Em que casos tocar. */
  soundOn: Worth[];
  /** Pintar o indicativo na janela do WSJT-X. */
  highlight: boolean;
  onlyCq: boolean;
  onlyNeeded: boolean;
  hideB4: boolean;
}

const KEY = 'zululog.ft8';
const DEFAULTS: Ft8Settings = {
  sound: true,
  soundOn: ['ME', 'NEW_ONE', 'NEW_BAND', 'NEW_MODE', 'NEW_SLOT'],
  highlight: true,
  onlyCq: false,
  onlyNeeded: false,
  hideB4: false,
  hideMine: false,
  hideConts: [],
};

/** Símbolo do modo na linha do WSJT-X → nome do modo. */
const SYMBOL: Record<string, string> = { '~': 'FT8', '+': 'FT4', '#': 'JT65', '@': 'JT9', '`': 'FST4', ':': 'Q65', '&': 'MSK144' };

/** Cores para o WSJT-X: [fundo, letra]. */
const HL: Partial<Record<Worth, [[number, number, number] | null, [number, number, number] | null]>> = {
  ME: [[220, 38, 38], [255, 255, 255]],
  NEW_ONE: [[255, 64, 129], [255, 255, 255]],
  NEW_BAND: [[255, 165, 0], [0, 0, 0]],
  NEW_MODE: [[255, 165, 0], [0, 0, 0]],
  NEW_SLOT: [[255, 210, 80], [0, 0, 0]],
  NEW_GRID: [[167, 139, 250], [0, 0, 0]],
  B4: [null, [150, 150, 150]],
};

export const WORTH_LABEL: Record<Worth, string> = {
  ME: t('Chamando você'),
  NEW_ONE: t('País novo'),
  NEW_BAND: t('Banda nova'),
  NEW_MODE: t('Modo novo'),
  NEW_SLOT: t('Banda/modo novo'),
  NEW_GRID: t('Grid novo'),
  NEW_CALL: t('Indicativo novo'),
  B4: t('Já trabalhado (B4)'),
  WORKED: t('País trabalhado'),
  CONFIRMED: t('País confirmado'),
};

function load(): Ft8Settings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Ft8Settings>;
    return { ...DEFAULTS, ...v, hideConts: Array.isArray(v.hideConts) ? v.hideConts : [] };
  } catch {
    return { ...DEFAULTS, hideConts: [] };
  }
}

class DecodeStore {
  cfg = $state<Ft8Settings>(load());
  rows = $state<DecodeRow[]>([]);
  /** Último aviso (para mostrar no topo do painel). */
  lastAlert = $state<DecodeRow | null>(null);
  lastAt = $state(0);
  private seq = 0;
  private periodAlert = { time: -1, best: 99, sound: 99 };

  private index = $derived(matrixIndex(app.log));
  private calls = $derived(callIndex(app.log));

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  async init() {
    if (!isTauri()) return;
    const { listen } = await import('./native');
    await listen<RawDecode>('wsjtx-decode', (e) => this.add(e.payload));
    // limpar uma janela não apaga as linhas da outra (0.34.3)
    await listen<string>('wsjtx-clear', (e) => (e.payload ? this.dropWindow(e.payload) : this.clear()));
    // janela fechada: as linhas dela não respondem mais (responder iria para outra janela) (0.34.2)
    await listen<string>('wsjtx-close', (e) => this.dropWindow(e.payload));
  }

  /** Tira as linhas de uma janela que fechou. */
  dropWindow(id: string) {
    this.rows = this.rows.filter((r) => r.raw.id !== id);
    if (this.lastAlert?.raw.id === id) this.lastAlert = null;
  }

  clear() {
    this.rows = [];
    this.lastAlert = null;
  }

  /** Classifica uma linha (também usado pelo simulador dos testes). */
  classify(raw: RawDecode): DecodeRow {
    const msg = parseFt8(raw.message);
    // da janela que decodificou: com duas abertas, cada uma está numa frequência
    const win = rig.wsjtxOf(raw.id);
    // sem status desta janela e com outra aberta, o rádio na tela pode ser o da outra: melhor sem banda que a banda errada (0.34.2)
    // status com frequência zero ou inválida conta como sem status: não pode herdar a frequência da outra janela (0.34.3)
    const winHz = win && Number.isFinite(win.dialHz) && win.dialHz > 0 ? win.dialHz : 0;
    const outra = !winHz && rig.otherWsjtx(raw.id);
    const dial = winHz || (!outra && rig.live.connected ? rig.live.freqHz : 0);
    const band = (dial ? bandOf((dial + raw.df) / 1e6) : undefined) ?? (outra ? '' : app.draft.band);
    const mode = SYMBOL[raw.mode] ?? (win?.mode || raw.mode || 'FT8').toUpperCase();
    let worth: Worth | undefined;
    let country = '';
    let place: { dxcc?: number; cont?: string } = {};
    if (msg) {
      const info = app.lookup(msg.call);
      country = info?.name ?? '';
      place = { dxcc: info?.dxcc, cont: info?.cont };
      worth = worthOf({
        msg,
        myCall: app.station.call,
        band,
        mode,
        matrix: info ? this.index(info) : undefined,
        workedB4: this.calls.b4.has(`${msg.call}|${band}|${mode}`),
        workedEver: this.calls.ever.has(msg.call),
        gridNew: !!msg.grid && !this.calls.grids.has(`${msg.grid}|${band}`),
      });
    }
    return { key: ++this.seq, raw, msg, band, mode, country, ...place, worth, at: Date.now() };
  }

  /** De um país ou continente que o operador escondeu: fora da lista, sem som e sem cor no WSJT-X. */
  hidden(r: DecodeRow): boolean {
    return !!r.msg && hiddenPlace(r.worth, r, this.cfg, this.myDxcc);
  }
  private myDxcc = $derived(app.lookup(app.station.call)?.dxcc);

  add(raw: RawDecode) {
    const row = this.classify(raw);
    this.lastAt = row.at;
    this.rows = [row, ...this.rows].slice(0, 400);
    if (!raw.isNew || !row.msg || this.hidden(row)) return;
    this.alert(row);
    this.paint(row);
  }

  /** Som e janela piscando: no máximo um aviso por período, o mais importante. */
  private alert(row: DecodeRow) {
    const w = row.worth;
    if (!w || !isNeeded(w)) return;
    // só CQ ou me chamando contam como "dá para trabalhar"
    if (!row.msg!.cq && w !== 'ME') return;
    const rank = WORTH_ORDER.indexOf(w);
    if (this.periodAlert.time !== row.raw.timeMs) this.periodAlert = { time: row.raw.timeMs, best: 99, sound: 99 };
    // o som tem a sua própria vez: um aviso mais importante sem som não cala o seguinte, que tem
    if (this.cfg.sound && this.cfg.soundOn.includes(w) && rank < this.periodAlert.sound) {
      this.periodAlert.sound = rank;
      beep(w);
    }
    if (rank >= this.periodAlert.best) return;
    this.periodAlert.best = rank;
    this.lastAlert = row;
    if (w === 'ME' || w === 'NEW_ONE') {
      app.notify(`${WORTH_LABEL[w]}: ${row.msg!.call}${row.country ? ' · ' + row.country : ''}`);
      void flash();
    }
  }

  /** Pinta o indicativo na janela Band Activity do WSJT-X. A cor só vale no período em curso: vai de novo a cada decodificação. */
  private paint(row: DecodeRow) {
    if (!this.cfg.highlight || !row.worth || !isTauri()) return;
    const c = HL[row.worth];
    if (!c) return;
    void import('./native').then(({ invoke }) =>
      invoke('wsjtx_highlight', { id: row.raw.id, call: row.msg!.call, bg: c[0], fg: c[1] }).catch(() => undefined),
    );
  }

  /** Dois cliques: o WSJT-X passa a chamar a estação. */
  async reply(row: DecodeRow) {
    if (!isTauri()) {
      app.notify(t('Responder só funciona no programa instalado'), 'erro');
      return;
    }
    const { invoke } = await import('./native');
    try {
      await invoke('wsjtx_reply', { decode: row.raw });
      // o pedido saiu; quem confirma que ele está chamando é o próprio WSJT-X (0.34.2)
      app.notify(t('Pedido enviado ao {0} para chamar {1}', row.raw.id, row.msg?.call ?? ''));
    } catch (e) {
      app.notify(t('Não consegui falar com o WSJT-X: {0}', String(e)), 'erro');
    }
  }
}

export const decodes = new DecodeStore();

// ---------------------------------------------------------------- som e aviso

let audio: AudioContext | undefined;

/** Bipes gerados na hora (sem arquivo de som): mais agudo e duplo para os mais importantes. */
export function beep(w: Worth) {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    const tones: [number, number][] =
      w === 'ME' ? [[988, 0], [1319, 0.16], [988, 0.32]] : w === 'NEW_ONE' ? [[880, 0], [1175, 0.18]] : [[660, 0]];
    for (const [f, at] of tones) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t0 = ctx.currentTime + at;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + 0.15);
    }
  } catch {
    /* sem áudio */
  }
}

/** Pisca o Papa Yankee Logger na barra de tarefas quando ele está atrás do WSJT-X. */
export async function flash() {
  if (!isTauri() || document.hasFocus()) return;
  try {
    const { getCurrentWindow, UserAttentionType } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(UserAttentionType.Informational);
  } catch {
    /* sem permissão */
  }
}
