/**
 * NET Control: conduzir uma rodada. Lista de quem entrou (check-in), na ordem, com quem
 * já falou e quem saiu; no fim grava todos no log de uma vez.
 * Fica guardado no localStorage: fechar o programa no meio da rodada não perde nada.
 */
import { app } from './app.svelte';
import { bandOf, defaultRst } from './bands';
import { lookup } from './net.svelte';
import { fillQsoFromLookup } from './qrz';
import { mhzText, typedMhz } from './qsoentry';
import { stationExtra } from './station';
import { t } from './i18n';
import type { Qso } from './types';

export type CheckStatus = 'espera' | 'vez' | 'falou' | 'saiu';

export interface CheckIn {
  id: number;
  call: string;
  name: string;
  qth: string;
  grid: string;
  /** ISO UTC da entrada */
  time: string;
  status: CheckStatus;
  note: string;
  logged: boolean;
}

export interface NetInfo {
  name: string;
  freq: string;
  mode: string;
  started: string;
  /** A estação como estava ao começar: trocar de perfil depois não muda quem fez a rodada. */
  station?: { call: string; grid: string; txPwr: number; extra: Record<string, string> };
  /** Banda da frequência; se ela não disser, a de quando começou. */
  band?: string;
}

const stationNow = () => ({ call: app.station.call, grid: app.station.grid, txPwr: app.station.txPwr, extra: stationExtra(app.station) });

const KEY = 'zululog.net';

function load(): { info: NetInfo; list: CheckIn[] } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v?.info && Array.isArray(v.list)) return v;
  } catch {
    /* começa do zero */
  }
  return { info: { name: '', freq: '', mode: 'SSB', started: '' }, list: [] };
}

class NetControl {
  info = $state<NetInfo>(load().info);
  list = $state<CheckIn[]>(load().list);

  private save() {
    localStorage.setItem(KEY, JSON.stringify({ info: $state.snapshot(this.info), list: $state.snapshot(this.list) }));
  }
  persist() {
    // 10136,27 é 3 cm em MHz ou 30 m em kHz: quem diz é a banda
    const band = this.info.band ?? app.draft.band;
    this.info.freq = mhzText(this.info.freq, band);
    const typed = bandOf(typedMhz(this.info.freq, band) ?? undefined);
    if (typed) this.info.band = typed;
    this.save();
  }

  start() {
    this.info.started = new Date().toISOString().slice(0, 19) + 'Z';
    // frequência que ficou da rodada anterior: vale a banda dela, não a do rádio agora
    const kept = this.info.freq ? this.info.band : undefined;
    if (!this.info.freq && app.draft.freq) this.info.freq = app.draft.freq;
    if (!this.info.mode) this.info.mode = app.draft.mode;
    this.info.station = stationNow();
    this.info.band = bandOf(typedMhz(this.info.freq, kept ?? app.draft.band) ?? undefined) ?? app.draft.band;
    this.save();
  }

  /** Entra na rodada; busca nome e QTH no QRZ/HamQTH sem travar a digitação. */
  add(callRaw: string, note = '') {
    const call = callRaw.trim().toUpperCase();
    if (!call) return;
    if (this.list.some((c) => c.call === call && c.status !== 'saiu')) {
      app.notify(t('{0} já está na rodada', call), 'erro');
      return;
    }
    if (!this.info.started) this.start();
    const prev = [...app.log].reverse().find((q) => q.call === call);
    const c: CheckIn = {
      // nunca igual ao de outro: com dois números iguais, um dos dois ficava sem gravar (0.36.2)
      id: Math.max(Date.now(), ...this.list.map((x) => Math.floor(x.id) + 1)),
      call,
      name: prev?.name ?? '',
      qth: prev?.qth ?? '',
      grid: prev?.grid ?? '',
      time: new Date().toISOString().slice(0, 19) + 'Z',
      status: 'espera',
      note,
      logged: false,
    };
    this.list.push(c);
    this.save();
    if ((!c.name || !c.qth) && lookup.active) {
      // sem mexer na ficha da tela: a consulta do indicativo digitado continua (0.42.2)
      void lookup.quiet(call).catch(() => undefined).then((d) => {
        const it = this.list.find((x) => x.id === c.id);
        if (!it || !d) return;
        const f = fillQsoFromLookup({ call, name: it.name, qth: it.qth, grid: it.grid }, d);
        it.name = f.name ?? '';
        it.qth = f.qth ?? '';
        it.grid = f.grid ?? '';
        this.save();
      });
    }
  }

  set(id: number, status: CheckStatus) {
    const it = this.list.find((x) => x.id === id);
    if (!it) return;
    if (status === 'vez') for (const o of this.list) if (o.status === 'vez') o.status = 'falou';
    it.status = status;
    this.save();
  }

  /** Passa a vez: quem está com a palavra já falou; o próximo da fila recebe. */
  next() {
    for (const o of this.list) if (o.status === 'vez') o.status = 'falou';
    const n = this.list.find((x) => x.status === 'espera');
    if (n) n.status = 'vez';
    this.save();
    return n;
  }

  move(id: number, d: -1 | 1) {
    const i = this.list.findIndex((x) => x.id === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= this.list.length) return;
    const l = [...this.list];
    [l[i], l[j]] = [l[j], l[i]];
    this.list = l;
    this.save();
  }

  remove(id: number) {
    this.list = this.list.filter((x) => x.id !== id);
    this.save();
  }

  /** O QSO de um participante (quem não saiu sem falar conta igual: entrou na frequência). */
  private toQso(c: CheckIn): Qso {
    const ctx = this.info.band ?? app.draft.band;
    const freq = typedMhz(this.info.freq, ctx) ?? undefined;
    const band = bandOf(freq) ?? ctx;
    const st = this.info.station?.call ? this.info.station : stationNow();
    const mode = this.info.mode || 'SSB';
    const rst = defaultRst(mode);
    return {
      call: c.call,
      start: c.time,
      band,
      mode,
      freq,
      rstSent: rst,
      rstRcvd: rst,
      name: c.name || undefined,
      qth: c.qth || undefined,
      grid: c.grid || undefined,
      comment: [this.info.name ? `NET ${this.info.name}` : 'NET', c.note].filter(Boolean).join(' · '),
      stationCall: st.call || undefined,
      myGrid: st.grid || undefined,
      txPwr: st.txPwr || undefined,
      extra: { ...st.extra },
    };
  }

  private busy = false;

  /**
   * Grava no log quem ainda não foi. Cada um é marcado assim que entra: se parar no meio, a próxima
   * tentativa segue de onde parou, e quem fez check-in durante a gravação fica para a próxima.
   */
  async logAll(): Promise<number> {
    if (this.busy) return 0;
    this.busy = true;
    let n = 0;
    try {
      for (const id of this.list.filter((c) => !c.logged).map((c) => c.id)) {
        const c = this.list.find((x) => x.id === id);
        if (!c || c.logged) continue;
        await app.addQso(this.toQso($state.snapshot(c) as CheckIn));
        const now = this.list.find((x) => x.id === id);
        if (now) now.logged = true;
        this.save();
        n++;
      }
      return n;
    } finally {
      this.busy = false;
    }
  }

  clear() {
    this.list = [];
    this.info = { ...this.info, started: '', station: undefined };
    this.save();
  }
}

export const net = new NetControl();
