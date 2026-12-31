/**
 * Mensagens de voz gravadas (F1–F8 em fonia): grava pelo microfone ou carrega um arquivo,
 * toca na placa de som ligada ao rádio e aperta o PTT (CAT, DTR/RTS ou VOX do rádio).
 */
import { isTauri } from './store';
import { sendPtt } from './pttline';
import { factoryName, t } from './i18n';

export type PttLine = 'cat' | 'dtr' | 'rts' | 'vox';

export interface VoiceSettings {
  enabled: boolean;
  ptt: PttLine;
  /** placa de som de saída (para o rádio); '' = a padrão do Windows */
  outputId: string;
  /** microfone para gravar; '' = o padrão */
  inputId: string;
  /** espera entre apertar o PTT e começar o áudio (ms) */
  leadMs: number;
  /** espera entre o fim do áudio e soltar o PTT (ms) */
  tailMs: number;
  labels: string[];
  /** Quais nomes ainda são os de fábrica (acompanham o idioma). */
  std: boolean[];
}

const KEY = 'zululog.voz';
export const VOICE_SLOTS = 8;
const FACTORY_LABELS = ['CQ', 'Indicativo', '59', 'TU', 'QRZ?', 'AGN', '', ''];
const DEFAULT_LABELS = FACTORY_LABELS.map((l) => l && t(l));

function load(): VoiceSettings {
  const def: VoiceSettings = { enabled: false, ptt: 'cat', outputId: '', inputId: '', leadMs: 200, tailMs: 150, labels: DEFAULT_LABELS, std: FACTORY_LABELS.map(() => true) };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<VoiceSettings>;
    const names = FACTORY_LABELS.map((k, i) => {
      const saved = Array.isArray(v.labels) && typeof v.labels[i] === 'string' ? v.labels[i] : k;
      // o botão sem nome de fábrica fica com o que está nele
      return k ? factoryName(saved, k, v.std?.[i]) : { name: saved, std: !saved };
    });
    return { ...def, ...v, labels: names.map((n) => n.name), std: names.map((n) => n.std) };
  } catch {
    return def;
  }
}

// ---------------------------------------------------------------- áudio guardado (IndexedDB)

interface Clip {
  blob: Blob;
  /** segundos */
  dur: number;
  name: string;
}

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('zululog-voz', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction('clips', mode);
    const req = f(tx.objectStore('clips'));
    // só está gravado quando a transação termina (disco cheio falha aqui)
    tx.oncomplete = () => res(req.result);
    tx.onabort = tx.onerror = () => rej(tx.error ?? req.error ?? new Error('IndexedDB'));
  }).finally(() => db.close()) as Promise<T>;
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('./native');
  return invoke<T>(cmd, args);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function blobDuration(blob: Blob): Promise<number> {
  return new Promise((res) => {
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      // gravação do MediaRecorder às vezes vem com duração "Infinity" até tocar uma vez
      if (isFinite(a.duration)) res(a.duration);
      else {
        a.currentTime = 1e6;
        a.ontimeupdate = () => {
          a.ontimeupdate = null;
          res(isFinite(a.duration) ? a.duration : 0);
        };
      }
    };
    a.onerror = () => res(0);
    a.src = URL.createObjectURL(blob);
  });
}

class Voice {
  cfg = $state<VoiceSettings>(load());
  /** duração de cada gravação (0 = vazia) */
  durs = $state<number[]>(Array(VOICE_SLOTS).fill(0));
  /** tocando agora (índice) */
  playing = $state<number | null>(null);
  /** gravando agora (índice) */
  recording = $state<number | null>(null);
  tx = $state(false);
  error = $state('');
  private audio: HTMLAudioElement | null = null;
  private recorder: MediaRecorder | null = null;
  private opening: { cancel: boolean } | null = null;
  private stopReq = false;
  private loaded = false;

  get on() {
    return this.cfg.enabled;
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  /** O rádio pode ter ficado transmitindo, ou o Papa Yankee Logger cortou a transmissão de outro programa. */
  onWarn: ((text: string) => void) | undefined;

  async init() {
    if (this.loaded) return;
    this.loaded = true;
    if (isTauri()) {
      const { listen } = await import('./native');
      await listen<{ on: boolean; error: string | null; warn?: boolean }>('rig-ptt', (e) => {
        this.tx = e.payload.on;
        if (e.payload.error) this.error = e.payload.error;
        // ninguém está esperando esta resposta: o operador precisa olhar o rádio
        if (e.payload.error && e.payload.warn) this.onWarn?.(e.payload.error);
      });
    }
    await this.refreshDurs();
  }

  async refreshDurs() {
    const d: number[] = [];
    for (let i = 0; i < VOICE_SLOTS; i++) {
      const c = await idbDo<Clip | undefined>('readonly', (s) => s.get(i)).catch(() => undefined);
      d.push(c?.dur ?? 0);
    }
    this.durs = d;
  }

  private async store(i: number, blob: Blob, name: string) {
    const dur = await blobDuration(blob);
    await idbDo('readwrite', (s) => s.put({ blob, dur, name } satisfies Clip, i));
    this.durs[i] = dur || 0.1;
  }

  async remove(i: number) {
    await idbDo('readwrite', (s) => s.delete(i));
    this.durs[i] = 0;
  }

  /** Carrega um arquivo de áudio (WAV, MP3, OGG…) para a memória i. */
  async loadFile(i: number) {
    this.error = '';
    try {
      let blob: Blob | null = null;
      let name = '';
      if (isTauri()) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const { readFile } = await import('@tauri-apps/plugin-fs');
        const p = await open({ title: t('Arquivo de áudio'), multiple: false, filters: [{ name: t('Áudio'), extensions: ['wav', 'mp3', 'ogg', 'm4a', 'webm', 'flac'] }] });
        if (typeof p !== 'string') return;
        const bytes = await readFile(p);
        name = p.split(/[\\/]/).pop() ?? p;
        const ext = name.split('.').pop()?.toLowerCase() ?? 'wav';
        blob = new Blob([bytes], { type: ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}` });
      } else {
        blob = await new Promise<File | null>((res) => {
          const inp = document.createElement('input');
          inp.type = 'file';
          inp.accept = 'audio/*';
          inp.onchange = () => res(inp.files?.[0] ?? null);
          inp.click();
        });
        name = (blob as File | null)?.name ?? '';
      }
      if (blob) await this.store(i, blob, name);
    } catch (e) {
      this.error = String(e);
    }
  }

  /** Começa a gravar a memória i pelo microfone; chame de novo (ou stopRecording) para parar. */
  async record(i: number) {
    if (this.recording !== null) return this.stopRecording();
    // segundo clique enquanto o microfone abre: desiste, em vez de abrir outro que ficaria ligado
    if (this.opening) {
      this.opening.cancel = true;
      return;
    }
    this.error = '';
    const job = (this.opening = { cancel: false });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: this.cfg.inputId ? { deviceId: { exact: this.cfg.inputId } } : true });
      if (job.cancel) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      const rec = new MediaRecorder(stream);
      const parts: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        this.recording = null;
        this.recorder = null;
        if (parts.length) await this.store(i, new Blob(parts, { type: rec.mimeType }), t('gravação')).catch((e) => (this.error = String(e)));
      };
      this.recorder = rec;
      this.recording = i;
      rec.start();
      // gravação sem fim não: para sozinha em 60 s
      setTimeout(() => this.recorder === rec && rec.state === 'recording' && rec.stop(), 60_000);
    } catch (e) {
      this.recording = null;
      this.error = t('Não consegui abrir o microfone: {0}', String(e));
    } finally {
      this.opening = null;
    }
  }

  stopRecording() {
    if (this.recorder?.state === 'recording') this.recorder.stop();
  }

  private async ptt(on: boolean) {
    if (!isTauri()) return;
    if (on) {
      if (this.cfg.ptt === 'vox') return;
      this.held = this.cfg.ptt;
      return sendPtt(true, this.held);
    }
    // solta a linha que apertou, mesmo que a configuração tenha mudado no meio da mensagem
    const line = this.held;
    if (!line) return;
    try {
      await sendPtt(false, line);
    } finally {
      if (this.held === line) this.held = '';
    }
  }
  /** Linha do PTT apertada por esta mensagem ('' = nenhuma). */
  private held = '';

  /** Toca a memória i: no rádio (com PTT) ou só no alto-falante (`local`, para conferir). */
  async play(i: number, local = false) {
    // apertar a mesma tecla de novo para; outra tecla troca a mensagem (depois de soltar o PTT)
    const job = ++this.job;
    if (this.current) {
      const was = this.playing;
      await this.halt();
      await this.current;
      // enquanto esperava, outra tecla (ou Esc) veio depois: vale a última, nunca duas mensagens juntas
      if (was === i || job !== this.job) return;
    }
    const run = this.run(i, local);
    this.current = run;
    await run;
    if (this.current === run) this.current = null;
  }

  private current: Promise<void> | null = null;
  /** Número do último pedido (tocar ou parar). */
  private job = 0;

  private async run(i: number, local: boolean) {
    // antes de ler a gravação: quem apertar a tecla (ou Esc) nesse instante precisa valer
    this.stopReq = false;
    this.playing = i;
    const clip = await idbDo<Clip | undefined>('readonly', (s) => s.get(i)).catch(() => undefined);
    if (!clip) {
      this.playing = null;
      this.error = t('A memória F{0} está vazia: grave ou carregue um áudio em Configurações → Voz.', i + 1);
      return;
    }
    this.error = '';
    if (this.stopReq) {
      this.playing = null;
      return;
    }
    const url = URL.createObjectURL(clip.blob);
    const a = new Audio(url);
    this.audio = a;
    try {
      if (!local && this.cfg.outputId && 'setSinkId' in a) {
        await (a as HTMLAudioElement & { setSinkId(id: string): Promise<void> }).setSinkId(this.cfg.outputId);
      }
      if (!local) {
        await this.ptt(true);
        await sleep(Math.max(0, Number(this.cfg.leadMs) || 0));
      }
      if (this.stopReq) return;
      await new Promise<void>((res, rej) => {
        a.onended = () => res();
        a.onpause = () => res();
        a.onerror = () => rej(new Error(t('não consegui tocar o áudio')));
        a.play().catch(rej);
        // segurança: nunca segura o PTT mais que a gravação + 2 s (ou 3 min)
        setTimeout(res, Math.min(180, (clip.dur || 170) + 2) * 1000);
      });
      if (!local) await sleep(Math.max(0, Number(this.cfg.tailMs) || 0));
    } catch (e) {
      this.error = String(e instanceof Error ? e.message : e);
    } finally {
      a.pause();
      URL.revokeObjectURL(url);
      if (!local) await this.ptt(false).catch((e) => (this.error = String(e)));
      this.audio = null;
      this.playing = null;
    }
  }

  /** Para o áudio e solta o PTT (Esc). */
  async stop() {
    this.job++;
    await this.halt();
  }

  private async halt() {
    this.stopReq = true;
    this.audio?.pause();
    await this.ptt(false).catch((e) => (this.error = String(e)));
  }
}

export const voice = new Voice();

/** Placas de som (os nomes só aparecem depois de liberar o microfone uma vez). */
export async function audioDevices(): Promise<{ inputs: MediaDeviceInfo[]; outputs: MediaDeviceInfo[] }> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return { inputs: all.filter((d) => d.kind === 'audioinput'), outputs: all.filter((d) => d.kind === 'audiooutput') };
}
