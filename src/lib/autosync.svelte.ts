/**
 * Envio automático: depois de gravar um QSO (espera 20 s para juntar os seguintes) e de tempos
 * em tempos; também busca confirmações. Um serviço por vez, nunca junto com um envio manual.
 */
import { app } from './app.svelte';
import { qsl } from './qslsync.svelte';
import { SAVE_DELAY_MS, dueDownloads, dueUploads, emptyAuto, inAutoScope, nextRun, type AutoSettings, type DownSvc, type UpSvc } from './autosync';
import type { Qso } from './types';

const KEY = 'zululog.automatico';

function load(): AutoSettings {
  try {
    return { ...emptyAuto, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AutoSettings>) };
  } catch {
    return { ...emptyAuto };
  }
}

class AutoSync {
  cfg = $state<AutoSettings>(load());
  running = $state(false);
  private queue = new Set<UpSvc>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private started = false;

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  /** Liga o relógio (uma vez) e o gancho de QSO gravado. */
  init() {
    if (this.started) return;
    this.started = true;
    // "só desde" no futuro: foi ligado com o relógio do PC adiantado, e nada seria enviado
    const day = new Date().toISOString().slice(0, 10);
    if (this.cfg.since > day) {
      this.cfg.since = day;
      this.save();
    }
    app.qsoAddedHooks.push((q) => this.qsoAdded(q));
    setInterval(() => void this.tick(), 60_000);
    // primeira verificação um pouco depois de abrir (dá tempo de achar o TQSL)
    setTimeout(() => void qsl.findTqsl().catch(() => undefined).then(() => this.tick()), 30_000);
  }

  qsoAdded(q: Qso) {
    if (!this.cfg.onSave.length || !inAutoScope(this.cfg, q.start)) return;
    for (const s of this.cfg.onSave) this.queue.add(s);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  private async flush() {
    // o que foi desligado nestes 20 s não vai
    const list = [...this.queue].filter((s) => this.cfg.onSave.includes(s));
    this.queue.clear();
    await this.runUploads(list, (s) => this.cfg.onSave.includes(s));
  }

  private async tick() {
    const now = Date.now();
    const up = dueUploads(this.cfg, now);
    const down = dueDownloads(this.cfg, now);
    if (up.length) {
      this.cfg.lastUp = now;
      this.save();
      await this.runUploads(up, (s) => this.cfg.every.includes(s));
    }
    if (down.length) {
      this.cfg.lastDown = now;
      this.save();
      await this.runDownloads(down, (s) => this.cfg.down.includes(s));
    }
  }

  /** Espera o envio manual (ou outro automático) acabar, demore quanto demorar, e já fica com a vez: dois nunca vão juntos. */
  private async take() {
    while (qsl.busy || this.running) await new Promise((r) => setTimeout(r, 1000));
    this.running = true;
  }

  /** `still`: o serviço continua ligado? Perguntado na vez dele: a espera pode ser longa, e o que foi desligado nela não vai (0.38.2). */
  async runUploads(list: UpSvc[], still: (s: UpSvc) => boolean = () => true) {
    await this.take();
    try {
      const only = (q: Qso) => inAutoScope(this.cfg, q.start);
      for (const s of list) {
        if (!still(s)) continue;
        // sem dados de acesso ou sem nada para mandar: fica quieto
        if (!qsl.ready(s) || !qsl.pending(s).some(only)) continue;
        await qsl.upload(s, only);
      }
    } finally {
      this.running = false;
    }
  }

  async runDownloads(list: DownSvc[], still: (s: DownSvc) => boolean = () => true) {
    await this.take();
    try {
      for (const s of list) {
        if (!still(s)) continue;
        if (s === 'lotw' && qsl.ready('lotw-down')) await qsl.downloadLotw();
        if (s === 'eqsl' && qsl.ready('eqsl')) await qsl.downloadEqsl();
        if (s === 'qrz' && qsl.ready('qrz')) await qsl.downloadQrz();
      }
    } finally {
      this.running = false;
    }
  }

  /** Quando roda a próxima tarefa da agenda. */
  get next(): number | null {
    return nextRun(this.cfg);
  }
}

export const autosync = new AutoSync();
