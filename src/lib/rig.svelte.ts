import { t } from './i18n';
/**
 * Rádio (CAT) e WSJT-X/JTDX do lado da tela.
 * O trabalho pesado (porta COM, UDP) fica no núcleo em Rust; aqui ficam a
 * configuração, o estado ao vivo e a gravação automática dos QSOs de FT8.
 */
import { isTauri } from './store';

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
}

export interface WsjtxSettings {
  enabled: boolean;
  port: number;
  multicast: string;
  autoLog: boolean;
}

export interface RigLive {
  connected: boolean;
  freqHz: number;
  mode: string;
  /** Frequência de TX quando o rádio está em split; 0 = sem split. */
  txHz?: number;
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

/** Modelos prontos: escolher um preenche protocolo e velocidade. */
export const PRESETS: Preset[] = [
  { label: t('Yaesu FT-710'), kind: 'yaesu', baud: 38400, rts: true, hint: t('Porta "Enhanced COM" do cabo USB (a "Standard COM" é a do PTT). No rádio: OPERATION SETTING → GENERAL → CAT-1 RATE = 38400. RTS ligado atende o CAT-1 RTS do rádio.') },
  { label: t('Yaesu FT-991 / FT-991A'), kind: 'yaesu', baud: 38400, rts: true, hint: t('Porta "Enhanced COM". Menu 031 CAT RATE.') },
  { label: t('Yaesu FTDX10 / FTDX101'), kind: 'yaesu', baud: 38400, rts: true, hint: t('Porta "Enhanced COM".') },
  { label: t('Yaesu FT-891'), kind: 'yaesu', baud: 38400, rts: true, hint: t('Porta "Enhanced COM". Menu 05-06 CAT RATE.') },
  { label: t('Yaesu FT-897 / FT-897D'), kind: 'yaesu-old', baud: 4800, stopBits: 2, hint: t('Cabo CAT na tomada CAT/LINEAR (não na DATA). Menu 019 CAT RATE: 4800, 9600 ou 38400 (padrão 4800). 8 bits, 2 de parada.') },
  { label: t('Yaesu FT-857 / FT-857D'), kind: 'yaesu-old', baud: 4800, stopBits: 2, hint: t('Menu 020 CAT RATE (padrão 4800).') },
  { label: t('Yaesu FT-817 / FT-818'), kind: 'yaesu-old', baud: 4800, stopBits: 2, hint: t('Menu 14 CAT RATE (padrão 4800).') },
  { label: t('Icom IC-7300'), kind: 'icom', baud: 115200, civAddr: 0x94, hint: t('Menu CI-V: endereço 94h, USB CI-V Baud Rate.') },
  { label: t('Icom IC-705'), kind: 'icom', baud: 115200, civAddr: 0xa4, hint: t('Endereço CI-V A4h.') },
  { label: t('Icom IC-7610'), kind: 'icom', baud: 115200, civAddr: 0x98, hint: t('Endereço CI-V 98h.') },
  { label: t('Icom IC-9700'), kind: 'icom', baud: 115200, civAddr: 0xa2, hint: t('Endereço CI-V A2h.') },
  { label: t('Icom IC-7100'), kind: 'icom', baud: 19200, civAddr: 0x88, hint: t('Endereço CI-V 88h.') },
  { label: t('Kenwood TS-590 / TS-890'), kind: 'kenwood', baud: 115200, hint: t('Confira a velocidade no menu do rádio.') },
  { label: t('Elecraft K3 / K4 / KX3'), kind: 'kenwood', baud: 38400, hint: t('Protocolo Kenwood.') },
  { label: t('Hamlib (rigctld)'), kind: 'rigctld', baud: 0, hint: t('Qualquer rádio do Hamlib: rode o rigctld e informe endereço e porta (padrão 4532).') },
  { label: t('Pela frequência do WSJT-X / JTDX'), kind: 'wsjtx', baud: 0, hint: t('Quando o WSJT-X controla o rádio: o ZuluLog lê a frequência dele, sem usar a porta COM.') },
];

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

  /** Chamado com cada QSO que o WSJT-X/JTDX mandar gravar. */
  onLogged: ((adif: string | null, qso: Record<string, unknown> | null) => void) | null = null;
  /** Chamado quando o WSJT-X/JTDX passa a trabalhar outro indicativo (DX Call). */
  onDxCall: ((call: string, grid: string) => void) | null = null;

  get active(): RigProfile | undefined {
    return this.rigs.profiles.find((p) => p.id === this.rigs.active);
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
    const { listen } = await import('@tauri-apps/api/event');
    await listen<RigLive>('rig-state', (e) => {
      if (this.active?.kind !== 'wsjtx') this.live = e.payload;
    });
    await listen<WsjtxStatus>('wsjtx-status', (e) => {
      const before = this.wsjtx?.dxCall ?? '';
      this.wsjtx = e.payload;
      const dx = (e.payload.dxCall ?? '').trim().toUpperCase();
      if (dx !== before.trim().toUpperCase()) this.onDxCall?.(dx, (e.payload.dxGrid ?? '').trim());
      this.wsjtxSeen = Date.now();
      if (this.active?.kind === 'wsjtx') {
        this.live = { connected: true, freqHz: e.payload.dialHz, mode: 'DATA-U', error: null };
      }
    });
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
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('rig_disconnect');
    this.live = { connected: false, freqHz: 0, mode: '', error: null };
    const p = this.active;
    if (!p || p.kind === 'wsjtx') return;
    try {
      await invoke('rig_connect', { config: { ...$state.snapshot(p) } });
    } catch (e) {
      this.live = { ...this.live, error: String(e) };
    }
  }

  async applyWsjtx() {
    if (!isTauri()) return;
    const { invoke } = await import('@tauri-apps/api/core');
    this.wsjtxError = null;
    await invoke('wsjtx_stop');
    if (!this.wsjtxCfg.enabled) return;
    try {
      await invoke('wsjtx_start', { config: { port: this.wsjtxCfg.port, multicast: this.wsjtxCfg.multicast } });
    } catch (e) {
      this.wsjtxError = String(e);
    }
  }

  async setFreq(hz: number) {
    if (!isTauri() || !this.live.connected || this.active?.kind === 'wsjtx') return;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('rig_set_freq', { hz: Math.round(hz) }).catch(() => undefined);
  }

  async listPorts(): Promise<PortInfo[]> {
    if (!isTauri()) return [];
    const { invoke } = await import('@tauri-apps/api/core');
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
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      const r = await invoke<RigLive>('rig_test', { config: { ...$state.snapshot(p) } });
      return { ok: true, freqHz: r.freqHz, mode: r.mode };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  /** Religa o rádio em uso se um teste o desligou. */
  async afterTest() {
    if (this.tested) {
      this.tested = false;
      await this.applyRig();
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
