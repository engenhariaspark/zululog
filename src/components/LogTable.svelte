<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import type { Qso } from '../lib/types';
  import { fold } from '../lib/text';
  import { fmtMhz } from '../lib/bands';
  import { qrzlogConfirmed } from '../lib/online';

  /** Só os QSOs deste indicativo (aba "Já trabalhado" da tela clássica). */
  let { only = '' }: { only?: string } = $props();
  let search = $state('');
  /** Linhas mostradas: o log pode ter dezenas de milhares de QSOs. */
  let limit = $state(300);

  const filtered = $derived.by(() => {
    const s = fold(search.trim());
    const out: Qso[] = [];
    for (let i = app.log.length - 1; i >= 0; i--) {
      const q = app.log[i];
      if (only && q.call !== only) continue;
      if (
        !s ||
        q.call.includes(s) ||
        q.band.toUpperCase() === s ||
        q.mode === s ||
        fold(q.country).includes(s) ||
        fold(q.name).includes(s)
      )
        out.push(q);
    }
    return out;
  });
  const shown = $derived(filtered.slice(0, limit));

  const fmt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
  const confirmed = (q: Qso) => q.lotwRcvd === 'Y' || q.qslRcvd === 'Y';

  function onScroll(e: Event) {
    const el = e.currentTarget as HTMLElement;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 200 && limit < filtered.length) limit += 300;
  }
</script>

<section class="panel logtable">
  <div class="panel-title">
    Log
    <span class="count">{t('{0} de {1}', filtered.length.toLocaleString(LOCALE), app.log.length.toLocaleString(LOCALE))}</span>
    <input class="search" placeholder={t('Buscar indicativo, país, nome, banda ou modo…')} bind:value={search} oninput={() => (limit = 300)} />
  </div>
  <div class="scroll" onscroll={onScroll}>
    <table>
      <thead>
        <tr>
          <th>{t('Data')}</th>
          <th>UTC</th>
          <th>{t('Indicativo')}</th>
          <th>{t('Banda')}</th>
          <th>{t('Modo')}</th>
          <th>{t('Freq')}</th>
          <th>{t('Env')}</th>
          <th>{t('Rec')}</th>
          <th>{t('Nome')}</th>
          <th>{t('País')}</th>
          <th>{t('Grid')}</th>
          <th title={t('LoTW / QSL / eQSL')}>{t('Confirmação')}</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each shown as q (q.id)}
          <tr ondblclick={() => (app.editing = { ...q })}>
            <td class="mono dim">{fmt(q.start)}</td>
            <td class="mono dim">{q.start.slice(11, 16)}</td>
            <td class="mono call">{q.call}</td>
            <td class="mono">{q.band}</td>
            <td>{q.mode}</td>
            <td class="mono dim">{fmtMhz(q.freq)}</td>
            <td class="mono">{q.rstSent ?? ''}</td>
            <td class="mono">{q.rstRcvd ?? ''}</td>
            <td>{q.name ?? ''}</td>
            <td>{q.country ?? ''}</td>
            <td class="mono dim">{q.grid ?? ''}</td>
            <td class="conf">
              {#if q.lotwRcvd === 'Y'}<span class="tag lotw">{t('LoTW')}</span>{/if}
              {#if q.qslRcvd === 'Y'}<span class="tag qsl">QSL</span>{/if}
              {#if q.eqslRcvd === 'Y'}<span class="tag eqsl">{t('eQSL')}</span>{/if}
              {#if qrzlogConfirmed(q)}<span class="tag eqsl" title={t('Confirmado no QRZ.com Logbook')}>QRZ</span>{/if}
              {#if !confirmed(q) && q.eqslRcvd !== 'Y' && !qrzlogConfirmed(q)}<span class="dim">—</span>{/if}
            </td>
            <td><button class="ghost edit" onclick={() => (app.editing = { ...q })} title={t('Editar')}>{t('Editar')}</button></td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if !app.log.length}
      <p class="empty">{t('O log está vazio.')}</p>
    {/if}
  </div>
</section>

<style>
  .logtable {
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .count {
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    color: var(--dim);
  }
  .search {
    margin-left: auto;
    width: 340px;
    text-transform: none;
    letter-spacing: 0;
    padding: 4px 10px;
  }
  .scroll {
    overflow: auto;
    flex: 1;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  thead th {
    position: sticky;
    top: 0;
    background: var(--panel);
    text-align: left;
    font-weight: 500;
    font-size: 11px;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 7px 10px;
    border-bottom: 1px solid var(--line-2);
    z-index: 1;
  }
  td {
    padding: 5px 10px;
    border-bottom: 1px solid #1a3152;
    white-space: nowrap;
  }
  tbody tr:hover {
    background: var(--panel-2);
  }
  .call {
    font-weight: 700;
    color: var(--accent);
  }
  .dim {
    color: var(--muted);
  }
  .conf {
    display: flex;
    gap: 4px;
  }
  .tag {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 4px;
    font-weight: 600;
  }
  .lotw {
    background: #15803d55;
    color: #86efac;
  }
  .qsl {
    background: #1d4ed855;
    color: #bfdbfe;
  }
  .eqsl {
    background: #6d28d955;
    color: #ddd6fe;
  }
  .edit {
    padding: 2px 8px;
    font-size: 12px;
    opacity: 0;
  }
  tr:hover .edit {
    opacity: 1;
  }
  .empty {
    color: var(--muted);
    padding: 20px;
    margin: 0;
  }
</style>
