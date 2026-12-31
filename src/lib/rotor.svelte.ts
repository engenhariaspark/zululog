/** Rotor de antena do lado da tela: configuração, posição ao vivo e comandos. */
import { isTauri } from './store';
import { lang, t } from './i18n';
import { cleanDirs, cleanOffset, cleanPark, type RotorDir } from './rotordirs';

export type RotorKind = 'gs232' | 'spid' | 'rotctld' | 'pst';

export interface RotorSettings {
  enabled: boolean;
  name: string;
  kind: RotorKind;
  port: string;
  baud: number;
  host: string;
  tcpPort: number;
  dtr: boolean;
  rts: boolean;
  /** Rotor az/el (antena de satélite). */
  elevation: boolean;
  /** Servidor rotctld para o Gpredict e outros programas de satélite. */
  server: boolean;
  serverPort: number;
  /** Graus somados ao que o indicador diz, para bater com o rumo de verdade. */
  offset: number;
  /** Direções prontas; null = as sugeridas pelo grid. */
  dirs: RotorDir[] | null;
  /** Posição de descanso; null = nenhuma. */
  park: number | null;
}

export interface RotorLive {
  connected: boolean;
  az: number;
  target: number | null;
  error: string | null;
  el?: number | null;
  /** Programas ligados no servidor rotctld. */
  clients?: number;
  /** Mandamos parar e não dá para dizer que parou (0.48.1). */
  stopFailed?: boolean;
  /** Número da última ordem de parar (0.48.4). */
  stopOrder?: number;
}

export interface RotorPreset {
  label: string;
  kind: RotorKind;
  baud: number;
  tcpPort?: number;
  hint: string;
}

export const ROTOR_PRESETS: RotorPreset[] = [
  { label: t('Yaesu G-450/G-800/G-1000 + GS-232B'), kind: 'gs232', baud: 9600, hint: t('Interface GS-232B (ou GS-232A) na porta COM. Padrão 9600 8N1.') },
  { label: t('ERC / ARS-USB / RemoteRig (GS-232)'), kind: 'gs232', baud: 9600, hint: t('Escolha a emulação GS-232 no controlador.') },
  { label: t('Controlador K3NG (Arduino)'), kind: 'gs232', baud: 9600, hint: t('O K3NG fala GS-232B pela USB.') },
  { label: t('SPID Rot2Prog'), kind: 'spid', baud: 600, hint: t('Controlador SPID Rot2Prog: 600 baud 8N1.') },
  { label: 'SPID MD-01 / MD-02', kind: 'spid', baud: 460800, hint: t('No MD-01/02 escolha o protocolo SPID (Rot2Prog). Confira a velocidade no menu (USB costuma ser 460800).') },
  { label: t('Hamlib (rotctld)'), kind: 'rotctld', baud: 0, tcpPort: 4533, hint: t('Qualquer rotor do Hamlib: rode o rotctld e informe endereço e porta (padrão 4533).') },
  { label: t('PstRotator'), kind: 'pst', baud: 0, tcpPort: 12000, hint: t('No PstRotator: Setup → UDP Control, porta 12000 ligada. O Papa Yankee Logger recebe a posição na porta 12001.') },
];

export const ROTOR_KIND_LABEL: Record<RotorKind, string> = {
  gs232: t('Yaesu GS-232 (e compatíveis)'),
  spid: t('SPID Rot2Prog / MD'),
  rotctld: t('Hamlib rotctld'),
  pst: t('PstRotator (UDP)'),
};

const KEY = 'zululog.rotor';

export const emptyRotor: RotorSettings = {
  enabled: false,
  name: '',
  kind: 'gs232',
  port: '',
  baud: 9600,
  host: '127.0.0.1',
  tcpPort: 4533,
  dtr: false,
  rts: false,
  elevation: false,
  server: false,
  serverPort: 4535,
  offset: 0,
  dirs: null,
  park: null,
};

/** Os campos digitados à mão, no formato certo. */
const tidy = (c: RotorSettings): RotorSettings => ({ ...c, offset: cleanOffset(c.offset), dirs: cleanDirs(c.dirs), park: cleanPark(c.park) });

function load(): RotorSettings {
  try {
    return tidy({ ...emptyRotor, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') });
  } catch {
    return { ...emptyRotor };
  }
}

export const isSerialRotor = (k: RotorKind) => k === 'gs232' || k === 'spid';

/** Rumo longo a partir do curto. */
export const longPath = (az: number) => (az + 180) % 360;

/** 0–359 sem casas. */
export const fmtAz = (az: number) => String(Math.round(((az % 360) + 360) % 360) % 360).padStart(3, '0');

/** Ponto cardeal em português (N, NE, ENE...). */
export function cardinal(az: number): string {
  const p =
    lang === 'en'
      ? ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
      : lang === 'es'
        ? ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO']
        : ['N', 'NNE', 'NE', 'ENE', 'L', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  return p[Math.round((((az % 360) + 360) % 360) / 22.5) % 16];
}

class RotorStore {
  cfg = $state<RotorSettings>(load());
  live = $state<RotorLive>({ connected: false, az: 0, target: null, error: null });
  /** O painel com a rosa dos ventos está aberto? */
  open = $state(false);
  /** Erro ao abrir o servidor rotctld (porta ocupada…). */
  serverError = $state('');
  private tested = false;

  async init() {
    if (!isTauri()) return;
    const { listen } = await import('./native');
    await listen<RotorLive>('rotor-state', (e) => (this.live = e.payload));
    await listen<string>('rotor-server-error', (e) => (this.serverError = e.payload));
    await this.apply();
  }

  save(c: RotorSettings) {
    this.cfg = tidy(c);
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  async apply() {
    if (!isTauri()) return;
    const { invoke } = await import('./native');
    await invoke('rotor_disconnect');
    this.live = { connected: false, az: 0, target: null, error: null };
    this.serverError = '';
    if (!this.cfg.enabled) return;
    try {
      await invoke('rotor_connect', { config: { ...this.cfg } });
    } catch (e) {
      this.live = { ...this.live, error: String(e) };
    }
  }

  /** Vira a antena. Sem programa instalado (navegador), só mostra. */
  async goto(az: number) {
    az = ((Math.round(az) % 360) + 360) % 360;
    if (!isTauri()) {
      this.live = { ...this.live, target: az };
      return;
    }
    if (!this.live.connected) return;
    const { invoke } = await import('./native');
    this.live = { ...this.live, target: az };
    await invoke('rotor_goto', { az }).catch((e) => (this.live = { ...this.live, error: String(e) }));
  }

  async stop() {
    this.live = { ...this.live, target: null };
    if (!isTauri()) return;
    const { invoke } = await import('./native');
    // a antena pode continuar virando: o erro aparece (0.43.1)
    await invoke('rotor_stop').catch((e) => (this.live = { ...this.live, error: String(e) }));
  }

  async test(c: RotorSettings): Promise<{ ok: boolean; az?: number; error?: string }> {
    if (!isTauri()) return { ok: false, error: t('O teste só funciona no programa instalado') };
    this.tested = true;
    const { invoke } = await import('./native');
    try {
      return { ok: true, az: await invoke<number>('rotor_test', { config: tidy(c) }) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  }

  async afterTest() {
    if (this.tested) {
      this.tested = false;
      await this.apply();
    }
  }
}

export const rotor = new RotorStore();
