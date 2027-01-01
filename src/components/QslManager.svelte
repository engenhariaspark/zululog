<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { qsl } from '../lib/qslsync.svelte';
  import { qslSummary, markReceived } from '../lib/qslstats';
  import { markSent, qslDate, qslTime } from '../lib/qslprint';
  import { totals } from '../lib/worked';
  import type { Qso } from '../lib/types';
  import QslSync from './QslSync.svelte';
  import PaperQsl from './PaperQsl.svelte';
  import { tools } from '../lib/tools.svelte';
  import { lotwActivity } from '../lib/lotwact.svelte';
  import { lotwStatus } from '../lib/lotwact';

  /** Tudo de QSL num lugar: resumo, serviços online, cartões/etiquetas e marcação manual. */
  type Tab = 'resumo' | 'online' | 'papel' | 'marcar';
  let tab = $state<Tab>((localStorage.getItem('zululog.qslmgr') as Tab) || 'resumo');
  $effect(() => localStorage.setItem('zululog.qslmgr', tab));
  // o menu Utilitários pode pedir uma aba (ex.: Designer de etiquetas → Cartões e etiquetas)
  $effect(() => {
    const r = tools.qslReq;
    if (!r) return;
    tab = r.tab;
    if (!r.paper) tools.qslReq = null; // pedido atendido (o de papel o PaperQsl termina)
  });

  const TABS: [Tab, string][] = [
    ['resumo', t('Resumo')],
    ['online', t('LoTW · eQSL · ClubLog · QRZ')],
    ['papel', t('Cartões e etiquetas')],
    ['marcar', t('Marcar enviados / recebidos')],
  ];

  const sum = $derived(tab === 'resumo' ? qslSummary(app.log, qsl.lotwHeld, (s, q) => qsl.foreign(s, q)) : []);
  const tot = $derived(totals(app.log, app.cty.entities));
  /** QSOs sem confirmação: o DX envia ao LoTW (esperar) ou não (mandar cartão). */
  const lotwSplit = $derived.by(() => {
    const m = tab === 'resumo' ? lotwActivity.list() : undefined;
    if (!m) return null;
    const now = new Date();
    const calls = { esperar: new Set<string>(), cartao: new Set<string>() };
    let esperar = 0;
    let cartao = 0;
    for (const q of app.log) {
      if (q.lotwRcvd === 'Y' || q.qslRcvd === 'Y') continue;
      const st = lotwStatus(m, q.call, now);
      if (st.level === 'recente' || st.level === 'antigo') {
        esperar++;
        calls.esperar.add(q.call);
      } else {
        cartao++;
        calls.cartao.add(q.call);
      }
    }
    return { esperar, cartao, ce: calls.esperar.size, cc: calls.cartao.size };
  });
  const n = (v: number | undefined) => (v === undefined ? '—' : v.toLocaleString(LOCALE));
  const pct = (a: number | undefined, b: number) => (a === undefined || !b ? '' : `${Math.round((a / b) * 100)}%`);

  // ---- marcar
  let search = $state('');
  const found = $derived.by(() => {
    const s = search.trim().toUpperCase();
    if (s.length < 3) return [] as Qso[];
    return app.log.filter((q) => q.call.includes(s)).slice(-200).reverse();
  });
  let sel = $state<Set<number>>(new Set());
  const chosen = $derived(found.filter((q) => q.id !== undefined && sel.has(q.id)));

  function toggle(q: Qso, on: boolean) {
    const s = new Set(sel);
    if (on) s.add(q.id!);
    else s.delete(q.id!);
    sel = s;
  }
  async function apply(fn: (q: Qso) => Qso, msg: string) {
    if (!chosen.length) return app.notify(t('Marque pelo menos um QSO.'), 'erro');
    try {
      await app.changeMany(chosen, fn);
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
      return;
    }
    app.notify(t(msg, chosen.length));
    sel = new Set();
  }
  const setField = (k: 'qslSent' | 'qslRcvd', v: string) => (q: Qso): Qso => ({ ...q, [k]: v || undefined });
  async function setVia(q: Qso, via: string) {
    try {
      await app.changeMany([q], (cur) => {
        const extra = { ...cur.extra };
        if (via.trim()) extra.QSL_VIA = via.trim().toUpperCase();
        else delete extra.QSL_VIA;
        return { ...cur, extra };
      });
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    }
  }
</script>

<section class="panel mgr">
  <div class="panel-title head">
    <b>QSL Manager</b>
    <nav class="tabs">
      {#each TABS as [id, label] (id)}<button class:sel={tab === id} onclick={() => (tab = id)}>{label}</button>{/each}
    </nav>
  </div>

  <div class="body">
    {#if tab === 'resumo'}
      <div class="resumo">
        <div class="cards">
          <div class="card"><b class="mono">{n(tot.qsos)}</b><span>{t('QSOs no log')}</span></div>
          <div class="card"><b class="mono ok">{tot.dxccConfirmed}</b><span>{t('DXCC confirmados (LoTW ou cartão)')}</span></div>
          <div class="card"><b class="mono">{tot.dxccWorked}</b><span>{t('DXCC trabalhados')}</span></div>
        </div>
        <table class="sum">
          <thead><tr><th></th><th>{t('Enviados')}</th><th>{t('Falta enviar')}</th><th>{t('Confirmados')}</th><th></th></tr></thead>
          <tbody>
            {#each sum as l (l.id)}
              <tr>
                <td class="nm">{l.id === 'papel' ? t('Cartão de papel') : l.name}</td>
                <td class="mono">{n(l.sent)}</td>
                <td class="mono warn">{n(l.pending)}{#if l.id === 'papel'}<small> {t('(pedidos ou sem resposta)')}</small>{/if}</td>
                <td class="mono ok">{n(l.confirmed)} <small>{pct(l.confirmed, tot.qsos)}</small></td>
                <td>
                  {#if l.id === 'papel'}<button class="small" onclick={() => (tab = 'papel')}>{t('Imprimir')}</button>
                  {:else}<button class="small" onclick={() => (tab = 'online')}>{t('Enviar / baixar')}</button>{/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
        <div class="lotwbox">
          <div class="lh">
            <b>{t('Quem usa o LoTW')}</b>
            {#if lotwActivity.meta}<span class="muted">{t('lista da ARRL de {0} ({1} indicativos; atualiza sozinha a cada 7 dias)', lotwActivity.meta.date.split('-').reverse().join('/'), n(lotwActivity.meta.count))}</span>{/if}
            <button class="small" disabled={lotwActivity.busy} onclick={() => lotwActivity.download()}>{lotwActivity.busy ? t('Baixando…') : lotwActivity.meta ? t('Atualizar agora') : t('Baixar a lista da ARRL')}</button>
            {#if lotwActivity.msg}<span class="muted">{lotwActivity.msg}</span>{/if}
          </div>
          {#if lotwSplit}
            <div class="cards">
              <div class="card"><b class="mono ok">{n(lotwSplit.esperar)}</b><span>{t('QSOs sem confirmação com quem enviou ao LoTW no último ano ({0} indicativos): vale esperar', n(lotwSplit.ce))}</span></div>
              <div class="card"><b class="mono warn">{n(lotwSplit.cartao)}</b><span>{t('QSOs sem confirmação com quem não usa o LoTW ou parou há mais de 1 ano ({0} indicativos): cartão ou eQSL', n(lotwSplit.cc))}</span></div>
            </div>
          {:else if !lotwActivity.meta}
            <p class="muted">{t('Com a lista, a ficha do indicativo mostra quando ele enviou o log ao LoTW pela última vez, e aqui você vê quais QSOs vale esperar e quais pedem cartão. O Gerenciador de QSOs também filtra por isso.')}</p>
          {/if}
        </div>
        <p class="tip">{t('Cartão recebido pelo correio? Use "Marcar enviados / recebidos". Etiquetas e cartões saem em "Cartões e etiquetas".')}</p>
      </div>
    {:else if tab === 'online'}
      <div class="fill"><QslSync /></div>
    {:else if tab === 'papel'}
      <div class="fill"><PaperQsl /></div>
    {:else}
      <div class="marcar">
        <div class="bar">
          <input class="mono" placeholder={t('Indicativo (3 letras ou mais)')} bind:value={search} oninput={() => (sel = new Set())} />
          <span class="muted">{t('{0} marcados', chosen.length)}</span>
          <span class="sp"></span>
          <button onclick={() => apply(markReceived, 'Cartão recebido em {0} QSOs')}>{t('Recebi o cartão')}</button>
          <button onclick={() => apply((q) => markSent(q), 'Cartão enviado em {0} QSOs')}>{t('Enviei o cartão')}</button>
          <button onclick={() => apply(setField('qslSent', 'R'), 'Cartão pedido em {0} QSOs')} title={t('QSL_SENT = R: quer o cartão')}>{t('Pedido')}</button>
          <button class="ghost" onclick={() => apply((q) => ({ ...setField('qslSent', '')(setField('qslRcvd', '')(q)) }), 'Situação do cartão limpa em {0} QSOs')}>{t('Limpar')}</button>
        </div>
        <div class="list">
          <table>
            <thead><tr><th><input type="checkbox" checked={!!found.length && chosen.length === found.length} onchange={(e) => (sel = e.currentTarget.checked ? new Set(found.map((q) => q.id!)) : new Set())} /></th><th>{t('Indicativo')}</th><th>{t('Data')}</th><th>UTC</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>{t('Enviado')}</th><th>{t('Recebido')}</th><th>LoTW</th><th>eQSL</th><th>QSL via</th></tr></thead>
            <tbody>
              {#each found as q (q.id)}
                <tr>
                  <td><input type="checkbox" checked={sel.has(q.id!)} onchange={(e) => toggle(q, e.currentTarget.checked)} /></td>
                  <td class="mono b">{q.call}</td>
                  <td class="mono">{qslDate(q.start)}</td>
                  <td class="mono">{qslTime(q.start)}</td>
                  <td>{q.band}</td>
                  <td>{q.mode}</td>
                  <td class="mono" class:ok={q.qslSent === 'Y'}>{q.qslSent ?? '-'}</td>
                  <td class="mono" class:ok={q.qslRcvd === 'Y'}>{q.qslRcvd ?? '-'}</td>
                  <td class="mono" class:ok={q.lotwRcvd === 'Y'}>{q.lotwSent ?? '-'}/{q.lotwRcvd ?? '-'}</td>
                  <td class="mono" class:ok={q.eqslRcvd === 'Y'}>{q.eqslSent ?? '-'}/{q.eqslRcvd ?? '-'}</td>
                  <td><input class="mono via" value={q.extra.QSL_VIA ?? ''} onchange={(e) => setVia(q, e.currentTarget.value)} /></td>
                </tr>
              {:else}
                <tr><td colspan="11" class="empty">{search.trim().length < 3 ? t('Digite o indicativo para achar os QSOs.') : t('Nenhum QSO com esse indicativo.')}</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .lotwbox {
    margin-top: 14px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .lotwbox .lh {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12px;
  }
  .lotwbox .muted,
  .lotwbox p.muted {
    color: var(--muted);
    font-size: 12px;
    margin: 0;
  }
  .mgr {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .head {
    gap: 14px;
  }
  .tabs {
    display: flex;
    gap: 4px;
  }
  .tabs button {
    padding: 3px 12px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    background: transparent;
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .tabs button.sel {
    color: var(--text);
    border-color: var(--accent);
    background: var(--s-acc, #22d3ee14);
  }
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .body > * {
    flex: 1;
    min-width: 0;
  }
  .fill {
    display: flex;
    min-height: 0;
  }
  .fill > :global(*) {
    flex: 1;
    border: none;
  }
  .resumo {
    padding: 14px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .cards {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
  }
  .card {
    display: flex;
    flex-direction: column;
    padding: 8px 14px;
    background: var(--s-in, #0b1626);
    border: 1px solid var(--line);
    border-radius: 6px;
    min-width: 150px;
  }
  .card b {
    font-size: 24px;
  }
  .card span {
    font-size: 11px;
    color: var(--muted);
  }
  .sum {
    border-collapse: collapse;
    max-width: 760px;
  }
  .sum th,
  .sum td {
    padding: 6px 12px;
    border-bottom: 1px solid var(--line);
    text-align: left;
  }
  .sum th {
    font-size: 11px;
    color: var(--muted);
    font-weight: 600;
  }
  .nm {
    font-weight: 700;
  }
  small {
    color: var(--muted);
    font-size: 11px;
  }
  .ok {
    color: var(--t-ok, #4ade80);
  }
  .warn {
    color: var(--t-warn, #fbbf24);
  }
  .small {
    padding: 2px 10px;
    font-size: 12px;
  }
  .tip,
  .muted {
    color: var(--muted);
    font-size: 12px;
  }
  .marcar {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .bar {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    flex-wrap: wrap;
  }
  .bar input {
    width: 220px;
    text-transform: uppercase;
  }
  .bar button {
    padding: 4px 12px;
  }
  .sp {
    flex: 1;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  .list table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .list th,
  .list td {
    padding: 3px 8px;
    border-bottom: 1px solid var(--s-hair, #ffffff0d);
    text-align: left;
  }
  .list th {
    position: sticky;
    top: 0;
    background: var(--panel);
    color: var(--muted);
    font-weight: 600;
  }
  .list input[type='checkbox'] {
    width: auto;
  }
  .b {
    font-weight: 700;
  }
  .via {
    width: 100px;
    padding: 1px 4px;
    font-size: 12px;
  }
  .empty {
    color: var(--muted);
    padding: 14px !important;
  }
</style>
