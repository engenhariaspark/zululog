/**
 * NET Control: conduzir uma rodada. Lista de quem entrou (check-in), na ordem, com quem
 * já falou e quem saiu; no fim grava todos no log de uma vez.
 * Fica guardado no localStorage: fechar o programa no meio da rodada não perde nada.
 */
import { app } from './app.svelte';
import { bandOf, defaultRst } from './bands';
import { lookup } from './net.svelte';
import { fillQsoFromLookup } from './qrz';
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
}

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
    this.save();
  }

  start() {
    this.info.started = new Date().toISOString().slice(0, 19) + 'Z';
    if (!this.info.freq && app.draft.freq) this.info.freq = app.draft.freq;
    if (!this.info.mode) this.info.mode = app.draft.mode;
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
      id: Date.now() + Math.random(),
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
      void lookup.lookup(call).then((d) => {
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

  /** QSOs da rodada (quem não saiu sem falar conta igual: entrou na frequência). */
  toQsos(): Qso[] {
    const mhz = Number(this.info.freq.replace(',', '.'));
    const freq = isFinite(mhz) && mhz > 0 ? mhz : undefined;
    const band = bandOf(freq) ?? app.draft.band;
    const mode = this.info.mode || 'SSB';
    const rst = defaultRst(mode);
    return this.list
      .filter((c) => !c.logged)
      .map((c) => ({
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
        stationCall: app.station.call || undefined,
        myGrid: app.station.grid || undefined,
        txPwr: app.station.txPwr || undefined,
        extra: { ...stationExtra(app.station) },
      }));
  }

  async logAll(): Promise<number> {
    const qs = this.toQsos();
    for (const q of qs) await app.addQso(q);
    for (const c of this.list) c.logged = true;
    this.save();
    return qs.length;
  }

  clear() {
    this.list = [];
    this.info = { ...this.info, started: '' };
    this.save();
  }
}

export const net = new NetControl();
