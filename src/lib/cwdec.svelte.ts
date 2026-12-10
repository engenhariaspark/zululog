/**
 * Decodificador de CW ligado à placa de som do rádio: ouve o áudio, decodifica vários sinais
 * ao mesmo tempo (cwdecode.ts) e manda os indicativos achados para a lista do cluster.
 * Continua rodando com a janela fechada.
 */
import { CW_DECODE_DEFAULTS, CwDecoder, rfFreqHz, type ChannelInfo, type CwSpot } from './cwdecode';
import { toSpotItem } from './spots';
import { cluster } from './net.svelte';
import { rig } from './rig.svelte';
import { t } from './i18n';
import { isTauri } from './store';

export interface CwDecSettings {
  /** placa de som de entrada (áudio do rádio); '' = a padrão */
  inputId: string;
  /** tom do CW no rádio (Hz): em CW o rádio mostra a frequência que soa neste tom */
  pitch: number;
  lowHz: number;
  highHz: number;
  /** sensibilidade: quanto o sinal precisa passar do ruído (dB) */
  thresholdDb: number;
  /** indicativos achados vão para a lista do cluster */
  toCluster: boolean;
  /** ligar sozinho ao abrir o ZuluLog */
  autoStart: boolean;
}

const KEY = 'zululog.cwdec';
const DEF: CwDecSettings = {
  inputId: '',
  pitch: 700,
  lowHz: CW_DECODE_DEFAULTS.lowHz,
  highHz: CW_DECODE_DEFAULTS.highHz,
  thresholdDb: CW_DECODE_DEFAULTS.thresholdDb,
  toCluster: true,
  autoStart: false,
};

function load(): CwDecSettings {
  try {
    return { ...DEF, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<CwDecSettings>) };
  } catch {
    return { ...DEF };
  }
}

/** Repassa o áudio da placa em blocos (roda na thread de áudio). */
const WORKLET = `
class ZlTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(2048); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.buf = new Float32Array(2048); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('zl-tap', ZlTap);
`;

export interface DecodedSpot extends CwSpot {
  /** frequência no ar (kHz), se o rádio está ligado */
  freqKhz: number | null;
  at: number;
}

class CwDec {
  cfg = $state<CwDecSettings>(load());
  running = $state(false);
  /** decodificando um arquivo de áudio */
  fileBusy = $state(false);
  error = $state('');
  channels = $state<ChannelInfo[]>([]);
  found = $state<DecodedSpot[]>([]);
  /** placas de som de entrada (com nome depois de liberar o áudio uma vez) */
  inputs = $state<{ id: string; label: string; named: boolean }[]>([]);
  /** cascata: chamado com cada linha de espectro */
  onSpectrum: ((db: Float32Array, binHz: number, firstHz: number) => void) | null = null;
  private dec: CwDecoder | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private myCall: () => string = () => '';
  private valid: (c: string) => boolean = () => true;

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
    if (this.dec) Object.assign(this.dec.opts, { lowHz: this.cfg.lowHz, highHz: this.cfg.highHz, thresholdDb: this.cfg.thresholdDb });
  }

  /** chamado uma vez pelo app: quem sou eu e como conferir um prefixo */
  init(myCall: () => string, valid: (c: string) => boolean) {
    this.myCall = myCall;
    this.valid = valid;
    if (this.cfg.autoStart) void this.start();
  }

  private makeDecoder(rate: number) {
    const d = new CwDecoder(rate, { lowHz: this.cfg.lowHz, highHz: this.cfg.highHz, thresholdDb: this.cfg.thresholdDb });
    d.myCall = this.myCall();
    d.validCall = this.valid;
    d.onSpectrum = (db, bin, first) => this.onSpectrum?.(db, bin, first);
    d.onSpot = (s) => this.spot(s);
    this.dec = d;
    this.found = [];
    this.channels = [];
    this.timer ??= setInterval(() => {
      if (this.dec) this.channels = this.dec.info();
    }, 250);
    return d;
  }

  /** frequência no ar de um tom do áudio (Hz → kHz), ou null sem rádio */
  freqKhzOf(hz: number): number | null {
    if (!rig.live.connected || !rig.live.freqHz) return null;
    return rfFreqHz(rig.live.freqHz, rig.live.mode, hz, this.cfg.pitch) / 1000;
  }

  private spot(s: CwSpot) {
    const freqKhz = this.fileBusy ? null : this.freqKhzOf(s.hz);
    this.found = [{ ...s, freqKhz, at: Date.now() }, ...this.found].slice(0, 200);
    if (!this.cfg.toCluster || freqKhz === null) return;
    const now = new Date();
    const item = toSpotItem({
      spotter: (this.myCall() || 'ZULULOG') + '-#',
      freqKhz: Math.round(freqKhz * 10) / 10,
      call: s.call,
      comment: `CW ${s.snr} dB ${s.wpm} WPM${s.cq ? ' CQ' : ''}`,
      time: `${String(now.getUTCHours()).padStart(2, '0')}${String(now.getUTCMinutes()).padStart(2, '0')}Z`,
    });
    if (!item) return;
    item.source = 'cwdec';
    cluster.takeSpot(item);
  }

  /** No programa instalado o áudio vem direto do Windows (WASAPI), sem o navegador interno. */
  private async startNative() {
    const { invoke, Channel } = await import('@tauri-apps/api/core');
    let dec: CwDecoder | null = null;
    const ch = new Channel<ArrayBuffer | Uint8Array | number[]>();
    ch.onmessage = (m) => {
      if (!dec) return;
      if (m instanceof ArrayBuffer) dec.feed(new Float32Array(m));
      else if (m instanceof Uint8Array) dec.feed(new Float32Array(m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength)));
      else if (Array.isArray(m)) dec.feed(new Float32Array(new Uint8Array(m).buffer));
    };
    const rate = await invoke<number>('audio_start', { name: this.cfg.inputId, onData: ch });
    dec = this.makeDecoder(rate);
    this.running = true;
  }

  async start() {
    if (this.running) return;
    this.error = '';
    if (isTauri()) {
      try {
        await this.startNative();
      } catch (e) {
        this.error = t('Não consegui abrir a placa de som: {0}', e instanceof Error ? e.message : String(e));
      }
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(this.cfg.inputId ? { deviceId: { exact: this.cfg.inputId } } : {}),
          // nada de "melhorar" o áudio: isso estraga o CW
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
      const ctx = new AudioContext();
      this.ctx = ctx;
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const src = ctx.createMediaStreamSource(this.stream);
      const tap = new AudioWorkletNode(ctx, 'zl-tap', { numberOfOutputs: 0 });
      const dec = this.makeDecoder(ctx.sampleRate);
      tap.port.onmessage = (e: MessageEvent<Float32Array>) => dec.feed(e.data);
      src.connect(tap);
      this.running = true;
      void this.refreshDevices();
    } catch (e) {
      await this.stop();
      this.error = t('Não consegui abrir a placa de som: {0}', e instanceof Error ? e.message : String(e));
    }
  }

  async stop() {
    this.running = false;
    if (isTauri()) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('audio_stop').catch(() => undefined);
      return;
    }
    this.stream?.getTracks().forEach((tr) => tr.stop());
    this.stream = null;
    await this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  /**
   * Lista as entradas de áudio. O Windows só dá o nome (e o id) das placas depois que o
   * programa pede o áudio uma vez: com `ask`, pede e já solta.
   */
  async refreshDevices(ask = false) {
    if (isTauri()) {
      // nomes iguais aos de Som → Gravação do Windows; o id é o próprio nome
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const list = await invoke<{ name: string; default: boolean }[]>('audio_inputs');
        this.inputs = list.map((d) => ({ id: d.name, label: d.default ? t('{0} (padrão)', d.name) : d.name, named: true }));
        // escolha antiga da 0.23.0/0.23.1 (id do navegador, não o nome): volta para a padrão
        if (/^[0-9a-f]{40,}$/i.test(this.cfg.inputId)) {
          this.cfg.inputId = '';
          this.save();
        }
      } catch (e) {
        this.error = t('Não consegui listar as placas de som: {0}', e instanceof Error ? e.message : String(e));
      }
      return;
    }
    try {
      let list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      if (ask && !list.some((d) => d.label)) {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        s.getTracks().forEach((tr) => tr.stop());
        list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
      }
      this.inputs = list
        .filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
        .map((d, i) => ({ id: d.deviceId, label: d.label || t('Entrada de áudio {0}', i + 1), named: !!d.label }));
    } catch (e) {
      this.error = t('Não consegui listar as placas de som: {0}', e instanceof Error ? e.message : String(e));
    }
  }

  /** troca a placa (se estiver ouvindo, reinicia nela) */
  async setInput(id: string) {
    this.cfg.inputId = id;
    this.save();
    if (this.running) {
      await this.stop();
      await this.start();
    }
  }

  /** Decodifica um arquivo de áudio gravado (WAV, MP3…), para testar sem o rádio. */
  async decodeFile(file: File) {
    await this.stop();
    this.error = '';
    this.fileBusy = true;
    try {
      const ctx = new AudioContext();
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      await ctx.close();
      const data = buf.getChannelData(0);
      const dec = this.makeDecoder(buf.sampleRate);
      // em pedaços de 0,25 s, deixando a tela respirar (vai mais rápido que o tempo real)
      const step = Math.round(buf.sampleRate / 4);
      for (let i = 0; i < data.length && this.fileBusy; i += step) {
        dec.feed(data.subarray(i, i + step));
        if ((i / step) % 4 === 3) await new Promise((r) => setTimeout(r, 0));
      }
      // 1,5 s de silêncio no fim fecha a última letra/palavra
      if (this.fileBusy) dec.feed(new Float32Array(Math.round(buf.sampleRate * 1.5)));
      this.channels = dec.info();
    } catch (e) {
      this.error = t('Não consegui ler o arquivo de áudio: {0}', e instanceof Error ? e.message : String(e));
    } finally {
      this.fileBusy = false;
    }
  }

  cancelFile() {
    this.fileBusy = false;
  }

  clear() {
    this.dec?.reset();
    this.found = [];
    this.channels = [];
  }
}

export const cwdec = new CwDec();
