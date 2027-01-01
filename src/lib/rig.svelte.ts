import { t } from './i18n';
/**
 * Rádio (CAT) e WSJT-X/JTDX do lado da tela.
 * O trabalho pesado (porta COM, UDP) fica no núcleo em Rust; aqui ficam a
 * configuração, o estado ao vivo e a gravação automática dos QSOs de FT8.
 */
import { isTauri } from './store';
import { MODELS } from './rigmodels';
import { rigHzFor, shiftLive } from './transverter';
import { nextStandby, type Standby } from './standby';
export { rigHzFor, shiftLive };

export type RigKind = 'yaesu' | 'yaesu-old' | 'kenwood' | 'icom' | 'rigctld' | 'wsjtx';

export interface RigProfile {
  id: string;
  name: string;
  kind: RigKind;
  port: string;
  baud: number;
  civAddr: number;
  host: string;
  tcpPort: number;
  dataBits: number;
  stopBits: number;
  parity: 'none' | 'even' | 'odd';
  flow: 'none' | 'hardware' | 'software';
  dtr: boolean;
  rts: boolean;
  pollMs: number;
  /** Transverter: soma esta frequência (kHz, pode ser negativa) à do rádio. Ex.: 144 MHz com o rádio em 28 MHz = 116000. */
  offsetKHz?: number;
  /** Compartilhar com o WSJT-X e outros programas: o Papa Yankee Logger atende como um rigctld nesta porta. */
  share?: boolean;
  sharePort?: number;
  /** Minutos que outro programa pode transmitir sem parar (0 = sem limite); vazio = o padrão. */
  shareMaxMin?: number;
  /** Painel de ajustes na tela (FT-710); vazio = aparece. */
  panel?: boolean;
  /** Potência máxima que o painel manda (W), para quem usa linear; vazio = 100. */
  panelMaxW?: number;
  /** Medidores no painel; vazio = aparecem. */
  meters?: boolean;
  /** Alarme de SWR: 0 = desligado; vazio = 3,0. */
  swrAlarm?: number;
}

export interface WsjtxSettings {
  enabled: boolean;
  port: number;
  multicast: string;
  autoLog: boolean;
  /** Aceitar também de outro micro da rede (padrão: só deste PC). */
  lan?: boolean;
}

export interface RigLive {
  connected: boolean;
  freqHz: number;
  mode: string;
  /** Frequência de TX quando o rádio está em split; 0 = sem split. */
  txHz?: number;
  /** Mostradores separados dos VFOs A e B; 0 = o rádio não informa. */
  vfoAHz?: number;
  vfoBHz?: number;
  /** VFO que recebe / que transmite: 'A' ou 'B'. */
  rxVfo?: string;
  txVfo?: string;
  error: string | null;
}

export interface WsjtxStatus {
  id: string;
  dialHz: number;
  mode: string;
  dxCall: string;
  dxGrid: string;
  deCall: string;
  transmitting: boolean;
}

export interface PortInfo {
  name: string;
  desc: string;
}

export interface TestResult {
  ok: boolean;
  freqHz?: number;
  mode?: string;
  error?: string;
}

export interface Preset {
  label: string;
  kind: RigKind;
  baud: number;
  civAddr?: number;
  stopBits?: number;
  rts?: boolean;
  hint: string;
}

/** Porta padrão do Hamlib (a que o WSJT-X usa em "Hamlib NET rigctl"). */
export const SHARE_PORT = 4532;
/** Porta digitada; vazia ou fora da faixa = a padrão. */
export const sharePortOf = (p: Pick<RigProfile, 'sharePort'>): number => {
  const n = Number(p.sharePort);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : SHARE_PORT;
};

/** Limite padrão de transmissão seguida dos outros programas, em minutos. */
export const SHARE_MAX_MIN = 10;
export const shareMaxOf = (p: Pick<RigProfile, 'shareMaxMin'>): number => {
  const n = p.shareMaxMin;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 120 ? n : SHARE_MAX_MIN;
};

/** Modelos prontos (lista por fabricante em rigmodels.ts): escolher um preenche protocolo e velocidade. */
export const PRESETS: Preset[] = MODELS;

export const KIND_LABEL: Record<RigKind, string> = {
  yaesu: t('Yaesu CAT (novo)'),
  'yaesu-old': t('Yaesu CAT antigo (817/857/897)'),
  kenwood: t('Kenwood / Elecraft'),
  icom: t('Icom CI-V'),
  rigctld: t('Hamlib rigctld'),
  wsjtx: 'WSJT-X / JTDX',
};

const RIGS_KEY = 'zululog.rigs';
const WSJTX_KEY = 'zululog.wsjtx';
/** Sem nenhum sinal por este tempo, o WSJT-X não está mais aberto (ele dá sinal a cada 15 s). */
const WSJTX_GONE_MS = 40_000;

export function newProfile(p: Preset): RigProfile {
  return {
    id: Math.random().toString(36).slice(2, 10),
    name: p.label.replace(/ \/.*$/, ''),
    kind: p.kind,
    port: '',
    baud: p.baud,
    civAddr: p.civAddr ?? 0x94,
    host: '127.0.0.1',
    tcpPort: 4532,
    dataBits: 8,
    stopBits: p.stopBits ?? 1,
    parity: 'none',
    flow: 'none',
    dtr: false,
    rts: p.rts ?? false,
    pollMs: 500,
  };
}

function load<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...def, ...JSON.parse(v) } : def;
  } catch {
    return def;
  }
}

/** Modo do rádio → modo do log. DATA fica com o modo digital em uso. */
export function logModeFromRig(rigMode: string, current: string): string | undefined {
  switch (rigMode) {
    case 'LSB':
    case 'USB':
      return 'SSB';
    case 'CW':
    case 'CW-R':
      return 'CW';
    case 'AM':
      return 'AM';
    case 'FM':
      return 'FM';
    case 'RTTY':
    case 'RTTY-R':
      return 'RTTY';
    case 'DV':
      return 'DIGITALVOICE';
    case 'DATA-U':
    case 'DATA-L':
    case 'DATA-FM':
      return ['SSB', 'CW', 'AM', 'FM'].includes(current) ? 'FT8' : undefined;
    default:
      return undefined;
  }
}

class RigStore {
  rigs = $state<{ profiles: RigProfile[]; active: string }>(load(RIGS_KEY, { profiles: [], active: '' }));
  wsjtxCfg = $state<WsjtxSettings>(load(WSJTX_KEY, { enabled: true, port: 2237, multicast: '', autoLog: true }));
  live = $state<RigLive>({ connected: false, freqHz: 0, mode: '', error: null });
  wsjtx = $state<WsjtxStatus | null>(null);
  wsjtxError = $state<string | null>(null);
  /** Hora do último pacote do WSJT-X (para mostrar se está ligado). */
  wsjtxSeen = $state(0);
  /** O estado e a hora do último sinal de cada janela do WSJT-X/JTDX (pode haver mais de uma). */
  private windows = new Map<string, { status?: WsjtxStatus; seen: number }>();
  /** Com um rádio no CAT: seguindo o WSJT-X no lugar dele ('none' = o CAT manda). */
  standby = $state<Standby>('none');
  private catOk = false;
  private catOffAt = Date.now();
  /** Última vez em que o WSJT-X estava aberto, desde que a porta foi solta. */
  private wsjtxOpenAt: number | undefined;
  /** Cada ligar/desligar do CAT: um pedido antigo não abre a porta depois de um novo. */
  private catJob = 0;

  /** Estado da janela `id`. Sem status próprio, null: com duas abertas, a frequência de uma não serve para a outra (0.34.2). */
  wsjtxOf(id: string): WsjtxStatus | null {
    const w = this.windows.get(id);
    // janela muda há mais que o limite: o status dela já não vale (0.34.3)
    return w && Date.now() - w.seen <= WSJTX_GONE_MS ? (w.status ?? null) : null;
  }

  /** Há outra janela do WSJT-X/JTDX viva além de `id` (então a frequência do rádio pode ser a dela). */
  otherWsjtx(id: string): boolean {
    const now = Date.now();
    return [...this.windows].some(([k, w]) => k !== id && now - w.seen <= WSJTX_GONE_MS);
  }

  /** Alguma janela deu sinal há pouco (status ou só o sinal de vida). */
  private wsjtxPresent(now = Date.now()): boolean {
    return [...this.windows.values()].some((w) => now - w.seen <= WSJTX_GONE_MS);
  }

  /** O status mais recente que ainda vale: o da tela ou o da última janela que falou. */
  private latestWsjtx(): WsjtxStatus | null {
    if (this.wsjtx) return this.wsjtx;
    const now = Date.now();
    const vivas = [...this.windows.values()].filter((w) => w.status && now - w.seen <= WSJTX_GONE_MS).sort((a, b) => b.seen - a.seen);
    return vivas[0]?.status ?? null;
  }

  private showWsjtx(s: WsjtxStatus | null) {
    this.wsjtx = s;
    if (!this.followsWsjtx) return;
    // o programa aberto não é o mesmo que um rádio com frequência: sem frequência válida, não está "conectado" (0.34.2)
    const hz = s && Number.isFinite(s.dialHz) && s.dialHz > 0 ? s.dialHz : 0;
    this.live = hz ? { connected: true, freqHz: hz, mode: 'DATA-U', error: null } : { connected: false, freqHz: 0, mode: '', error: null };
  }

  /** Uma janela mudou de estado. A tela fica numa só, e passa para a outra quando o operador mexe nela. */
  wsjtxStatus(s: WsjtxStatus) {
    const now = Date.now();
    const prev = this.windows.get(s.id)?.status;
    this.windows.set(s.id, { status: s, seen: now });
    this.wsjtxSeen = now;
    const norm = (x: WsjtxStatus | undefined) => (x?.dxCall ?? '').trim().toUpperCase();
    const dx = norm(s);
    const newDx = dx !== norm(prev);
    const cur = this.wsjtx;
    const quiet = !cur || now - (this.windows.get(cur.id)?.seen ?? 0) > WSJTX_GONE_MS;
    if (quiet || cur.id === s.id || s.transmitting || newDx || (prev && prev.dialHz !== s.dialHz)) this.showWsjtx(s);
    if (newDx) this.onDxCall?.(dx, (s.dxGrid ?? '').trim());
  }

  /** Sinal de vida: ele está aberto, mesmo sem nada mudar. */
  wsjtxAlive(id: string) {
    const w = this.windows.get(id);
    this.wsjtxSeen = Date.now();
    this.windows.set(id, { status: w?.status, seen: this.wsjtxSeen });
    if (!this.wsjtx && w?.status) this.showWsjtx(w.status);
  }

  /** Fechou (`id`) ou ficou mudo: fica a outra janela, se houver. */
  wsjtxGone(id?: string) {
    if (id !== undefined) this.windows.delete(id);
    // a muda continua na tabela (se voltar, o status dela volta junto), mas wsjtxOf/otherWsjtx já não a contam (0.34.3)
    const alive = [...this.windows.values()].filter((w) => Date.now() - w.seen <= WSJTX_GONE_MS);
    if (!alive.length) this.wsjtxSeen = 0;
    const cur = this.wsjtx;
    if (cur && !alive.some((w) => w.status?.id === cur.id)) this.showWsjtx(alive.find((w) => w.status)?.status ?? null);
  }

  /** Chamado com cada QSO que o WSJT-X/JTDX mandar gravar. */
  onLogged: ((adif: string | null, qso: Record<string, unknown> | null) => void) | null = null;
  /** Chamado quando o WSJT-X/JTDX passa a trabalhar outro indicativo (DX Call). */
  onDxCall: ((call: string, grid: string) => void) | null = null;

  get active(): RigProfile | undefined {
    return this.rigs.profiles.find((p) => p.id === this.rigs.active);
  }

  /** A frequência vem do WSJT-X, e não há CAT para receber comando. */
  get followsWsjtx(): boolean {
    return this.active?.kind === 'wsjtx' || this.standby !== 'none';
  }

  /** O rádio em uso ocupa uma porta COM (rigctld é pela rede e pode ser dividido). */
  get usesPort(): boolean {
    const k = this.active?.kind;
    return !!k && k !== 'wsjtx' && k !== 'rigctld';
  }

  /** O rádio em uso está compartilhado: o WSJT-X fala com ele pelo Papa Yankee Logger, e a porta não pode ser solta. */
  get shared(): boolean {
    return this.usesPort && !!this.active?.share;
  }
  /** Programas ligados no rádio compartilhado, ou por que a porta não abriu. */
  /** A última troca pedida por outro programa (WSJT-X): quanto demorou no rádio (0.49.1). */
  lastChange = $state<{ hz: number; queueMs: number; ms: number; again: number; ok: boolean } | null>(null);
  shareState = $state<{ clients: number; error: string | null }>({ clients: 0, error: null });

  /** Estado que chega do CAT. */
  catState(s: RigLive) {
    if (!this.active || this.active.kind === 'wsjtx') return;
    // porta já solta: é o aviso atrasado da leitura que parou
    if (this.standby !== 'none' && (this.usesPort || !s.connected)) return;
    if (this.catOk && !s.connected) this.catOffAt = Date.now();
    this.catOk = s.connected;
    this.standby = 'none';
    this.live = shiftLive(s, this.offsetHz);
  }

  /** De tempos em tempos: o CAT sumiu com o WSJT-X aberto, ou o WSJT-X fechou? */
  async checkStandby() {
    // compartilhado: soltar a porta desligaria o próprio WSJT-X
    if (!this.active || this.active.kind === 'wsjtx' || this.tested || this.shared) return;
    const now = Date.now();
    // aberto = deu sinal, mesmo que só o sinal de vida (sem status ainda): assim o fechamento também é notado (0.34.2)
    const open = !!this.wsjtx || this.wsjtxPresent(now);
    if (open) this.wsjtxOpenAt = now;
    const next = nextStandby({
      now: this.standby,
      catOk: this.catOk,
      catOffMs: now - this.catOffAt,
      wsjtxOpen: open,
      wsjtxHz: this.wsjtx?.dialHz ?? 0,
      wsjtxGoneMs: this.wsjtxOpenAt === undefined ? undefined : now - this.wsjtxOpenAt,
    });
    if (next === this.standby) return;
    if (next === 'none') await this.applyRig();
    else await this.enterStandby(next);
  }

  /** Solta a porta COM para o WSJT-X e segue a frequência dele; volta ao CAT quando ele fechar. */
  async releasePort() {
    if (this.usesPort && !this.shared) await this.enterStandby('manual');
  }

  private async enterStandby(s: Standby) {
    this.standby = s;
    this.catOk = false;
    this.wsjtxOpenAt = this.wsjtx || this.wsjtxPresent() ? Date.now() : undefined;
    this.showWsjtx(this.wsjtx);
    // sem isto o CAT tentaria abrir a porta sem parar e a tomaria do WSJT-X
    if (!this.usesPort || !isTauri()) return;
    this.catJob++;
    const { invoke } = await import('./native');
    await invoke('rig_disconnect');
  }

  constructor() {
    // perfis da 0.2.0 não tinham bits/paridade/fluxo
    for (const p of this.rigs.profiles) {
      p.dataBits ??= 8;
      p.stopBits ??= p.kind === 'yaesu-old' ? 2 : 1;
      p.parity ??= 'none';
      p.flow ??= 'none';
    }
  }

  async init() {
    if (!isTauri()) return;
    const { listen } = await import('./native');
    await listen<RigLive>('rig-state', (e) => this.catState(e.payload));
    await listen<{ clients: number; error: string | null }>('rig-share', (e) => (this.shareState = e.payload));
    await listen<NonNullable<typeof this.lastChange>>('rig-change', (e) => (this.lastChange = e.payload));
    await listen<WsjtxStatus>('wsjtx-status', (e) => {
      this.wsjtxStatus(e.payload);
    });
    await listen<string>('wsjtx-seen', (e) => this.wsjtxAlive(e.payload));
    await listen<string>('wsjtx-close', (e) => this.wsjtxGone(e.payload));
    // travou ou a rede caiu: ninguém avisa que saiu
    setInterval(() => this.wsjtxGone(), 5000);
    setInterval(() => void this.checkStandby(), 1000);
    await listen<{ adif: string }>('wsjtx-adif', (e) => {
      this.wsjtxSeen = Date.now();
      if (this.wsjtxCfg.autoLog) this.onLogged?.(e.payload.adif, null);
    });
    await listen<Record<string, unknown>>('wsjtx-qso', (e) => {
      this.wsjtxSeen = Date.now();
      if (this.wsjtxCfg.autoLog) this.onLogged?.(null, e.payload);
    });
    await this.applyRig();
    await this.applyWsjtx();
  }

  saveRigs() {
    localStorage.setItem(RIGS_KEY, JSON.stringify(this.rigs));
  }

  saveWsjtx() {
    localStorage.setItem(WSJTX_KEY, JSON.stringify(this.wsjtxCfg));
  }

  /** Liga o rádio ativo (ou desliga, se nenhum). */
  async applyRig() {
    if (!isTauri()) return;
    const job = ++this.catJob;
    this.standby = 'none';
    this.catOk = false;
    this.catOffAt = Date.now();
    const { invoke } = await import('./native');
    await invoke('rig_disconnect');
    if (job !== this.catJob) return;
    this.live = { connected: false, freqHz: 0, mode: '', error: null };
    this.shareState = { clients: 0, error: null };
    const p = this.active;
    if (!p) return;
    // perfil WSJT-X: o núcleo só repete o status quando ele muda; usa o que já chegou em vez de esperar (0.34.2)
    if (p.kind === 'wsjtx') return this.showWsjtx(this.latestWsjtx());
    try {
      await invoke('rig_connect', { config: { ...$state.snapshot(p), share: this.shared, sharePort: sharePortOf(p), shareMaxMin: shareMaxOf(p) } });
    } catch (e) {
      this.live = { ...this.live, error: String(e) };
    }
  }

  async applyWsjtx() {
    if (!isTauri()) return;
    const { invoke } = await import('./native');
    this.wsjtxError = null;
    await invoke('wsjtx_stop');
    this.windows.clear();
    this.wsjtxGone();
    if (!this.wsjtxCfg.enabled) return;
    try {
      await invoke('wsjtx_start', { config: { port: this.wsjtxCfg.port, multicast: this.wsjtxCfg.multicast, lan: !!this.wsjtxCfg.lan } });
    } catch (e) {
      this.wsjtxError = String(e);
    }
  }

  /** Deslocamento do transverter do rádio em uso, em Hz. */
  get offsetHz(): number {
    return Math.round((Number(this.active?.offsetKHz) || 0) * 1000);
  }

  /** true: o rádio aceitou; false: recusou (porta, cabo, fora do alcance); undefined: não há rádio para mandar. */
  async setFreq(hz: number): Promise<boolean | undefined> {
    if (!isTauri() || !this.live.connected || this.followsWsjtx) return undefined;
    const r = rigHzFor(hz, this.offsetHz);
    if (r === undefined) return false;
    const { invoke } = await import('./native');
    const before = this.live.freqHz;
    return invoke('rig_set_freq', { hz: r }).then(
      () => {
        this.watchFreq(hz, before);
        return true;
      },
      () => false,
    );
  }

  /** O rádio aceitou a ordem e não a cumpriu: pedido e onde ele está, em Hz. `moved`: saiu do lugar e parou noutra frequência. */
  onFreqStuck: ((asked: number, now: number, moved: boolean) => void) | undefined;
  private freqTimer: ReturnType<typeof setInterval> | undefined;

  /** Yaesu e Kenwood não respondem à troca de frequência: só a leitura seguinte diz se ela aconteceu (0.36.2). */
  private watchFreq(asked: number, before: number) {
    clearInterval(this.freqTimer);
    // até 1 kHz é arredondamento do rádio ou o tom do CW
    const near = (hz: number) => Math.abs(asked - hz) < 1000;
    if (near(before) || near(this.live.freqHz)) return;
    const poll = Number(this.active?.pollMs) || 1000;
    const start = Date.now();
    const end = start + 2 * poll + 1500;
    let last = this.live.freqHz;
    let changed = start;
    this.freqTimer = setInterval(() => {
      const { connected, freqHz } = this.live;
      // chegou: daqui em diante, quem muda é o operador ou outro programa (0.48.0)
      if (!connected || near(freqHz)) return clearInterval(this.freqTimer);
      const now = Date.now();
      if (freqHz !== last) [last, changed] = [freqHz, now];
      if (now < end) return;
      clearInterval(this.freqTimer);
      // ainda mudando: é o operador girando o VFO
      if (now - changed > poll) this.onFreqStuck?.(asked, freqHz, freqHz !== before);
    }, 200);
  }

  /** Clicar num spot troca também o modo do rádio (SSB → LSB/USB, CW, digitais → DATA-U). */
  spotMode = $state(localStorage.getItem('zululog.rig.spotmode') !== '0');
  saveSpotMode() {
    localStorage.setItem('zululog.rig.spotmode', this.spotMode ? '1' : '0');
  }

  /** Manda o modo ao rádio (nome do CAT: LSB, USB, CW, AM, FM, RTTY, DATA-U, DATA-L). */
  async setMode(mode: string | undefined): Promise<boolean | undefined> {
    if (!mode || !isTauri() || !this.live.connected || this.followsWsjtx) return undefined;
    // manda sempre: Icom e Kenwood leem "USB" mesmo em USB-DATA, então comparar com o lido engana
    const { invoke } = await import('./native');
    return invoke('rig_set_mode', { mode }).then(
      () => true,
      () => false,
    );
  }

  async listPorts(): Promise<PortInfo[]> {
    if (!isTauri()) return [];
    const { invoke } = await import('./native');
    return invoke<PortInfo[]>('list_serial_ports');
  }

  /** O teste desliga o rádio em uso; isto lembra de religar depois. */
  private tested = false;

  async test(p: RigProfile): Promise<TestResult> {
    if (!isTauri()) return { ok: false, error: t('O teste só funciona no programa instalado') };
    if (p.kind === 'wsjtx') {
      const ok = Date.now() - this.wsjtxSeen < 30_000 && !!this.wsjtx;
      return ok
        ? { ok: true, freqHz: this.wsjtx!.dialHz, mode: this.wsjtx!.mode }
        : { ok: false, error: t('Nenhum sinal do WSJT-X/JTDX. Ele está aberto e com o UDP ligado?') };
    }
    this.tested = true;
    const { invoke } = await import('./native');
    try {
      const r = await invoke<RigLive>('rig_test', { config: { ...$state.snapshot(p), share: false, sharePort: sharePortOf(p), shareMaxMin: shareMaxOf(p) } });
      return { ok: true, freqHz: r.freqHz, mode: r.mode };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  /** Religa o rádio em uso se um teste o desligou. */
  async afterTest() {
    if (this.tested) {
      this.tested = false;
      // porta solta de propósito para o WSJT-X: continua solta
      if (this.standby !== 'manual') await this.applyRig();
    }
  }

  /** Porta mais provável para o modelo (ex.: "Enhanced COM" nos Yaesu novos). */
  guessPort(ports: PortInfo[], kind: RigKind): string {
    if (!ports.length) return '';
    const find = (re: RegExp) => ports.find((p) => re.test(p.desc))?.name;
    if (kind === 'yaesu') return find(/enhanced/i) ?? find(/cp210|silicon/i) ?? ports[0].name;
    if (kind === 'icom') return find(/icom|cp210|silicon/i) ?? ports[0].name;
    return find(/usb|ftdi|prolific|ch34|cp210/i) ?? ports[0].name;
  }
}

export const rig = new RigStore();

/** 14074000 → "14.074.000" */
export function fmtHz(hz: number): string {
  const khz = Math.floor(hz / 1000);
  const mhz = Math.floor(khz / 1000);
  return `${mhz}.${String(khz % 1000).padStart(3, '0')}.${String(hz % 1000).padStart(3, '0')}`;
}
