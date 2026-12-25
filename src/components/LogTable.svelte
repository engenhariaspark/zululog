<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import type { Qso } from '../lib/types';
  import { fold } from '../lib/text';
  import { qrzlogConfirmed } from '../lib/online';
  import { LOG_COLS } from '../lib/logcols';
  import { logCols } from '../lib/logcols.svelte';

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

  const confirmed = (q: Qso) => q.lotwRcvd === 'Y' || q.qslRcvd === 'Y';

  /** O menu das colunas: as escolhidas na ordem delas, depois as outras. */
  let picking = $state(false);
  let picker = $state<HTMLElement>();
  /** Preso à janela, não ao painel: na tela clássica o painel é baixo e cortaria o menu. */
  let at = $state('');
  function openCols(e: MouseEvent) {
    picking = !picking;
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const [up, down] = [b.top - 8, innerHeight - b.bottom - 8];
    at = `right:${innerWidth - b.right}px;` + (down >= 300 || down >= up ? `top:${b.bottom + 4}px;max-height:${Math.min(down, 460)}px` : `bottom:${innerHeight - b.top + 4}px;max-height:${Math.min(up, 460)}px`);
  }
  const rest = $derived(LOG_COLS.filter((c) => !logCols.ids.includes(c.id)));
  function outside(e: MouseEvent) {
    // o clique pode ter trocado o próprio botão de lugar: vale o caminho de quando ele aconteceu
    if (picking && picker && !e.composedPath().includes(picker)) picking = false;
  }

  function onScroll(e: Event) {
    const el = e.currentTarget as HTMLElement;
    if (el.scrollTop + el.clientHeight > el.scrollHeight - 200 && limit < filtered.length) limit += 300;
  }
</script>

<svelte:window onclick={outside} onkeydown={(e) => e.key === 'Escape' && (picking = false)} />

<section class="panel logtable">
  <div class="panel-title">
    Log
    <span class="count">{t('{0} de {1}', filtered.length.toLocaleString(LOCALE), app.log.length.toLocaleString(LOCALE))}</span>
    <input class="search" placeholder={t('Buscar indicativo, país, nome, banda ou modo…')} bind:value={search} oninput={() => (limit = 300)} />
    <div class="cols" bind:this={picker}>
      <button class="ghost colbtn" class:sel={picking} onclick={openCols} aria-haspopup="true" aria-expanded={picking} title={t('Escolher as colunas do log')}>{t('Colunas')} ▾</button>
      {#if picking}
        <div class="drop" style={at}>
          {#each logCols.list as c, i (c.id)}
            <div class="opt">
              <label><input type="checkbox" checked disabled={c.id === 'call'} onchange={() => logCols.toggle(c.id)} /> {c.label}</label>
              <button class="ghost mv" disabled={i === 0} onclick={() => logCols.move(c.id, -1)} title={t('Subir')} aria-label={t('Subir')}>↑</button>
              <button class="ghost mv" disabled={i === logCols.ids.length - 1} onclick={() => logCols.move(c.id, 1)} title={t('Descer')} aria-label={t('Descer')}>↓</button>
            </div>
          {/each}
          <hr />
          {#each rest as c (c.id)}
            <div class="opt"><label><input type="checkbox" checked={false} onchange={() => logCols.toggle(c.id)} /> {c.label}</label></div>
          {/each}
          <button class="small" onclick={() => logCols.reset()}>{t('Voltar ao padrão')}</button>
        </div>
      {/if}
    </div>
  </div>
  <div class="scroll" onscroll={onScroll}>
    <table>
      <thead>
        <tr>
          {#each logCols.list as c (c.id)}<th title={c.id === 'conf' ? t('LoTW / QSL / eQSL') : undefined}>{c.label}</th>{/each}
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each shown as q (q.id)}
          <tr ondblclick={() => (app.editing = { ...q })}>
            {#each logCols.list as c (c.id)}
              {#if c.id === 'conf'}
                <td>
                  <span class="conf">
                    {#if q.lotwRcvd === 'Y'}<span class="tag lotw">{t('LoTW')}</span>{/if}
                    {#if q.qslRcvd === 'Y'}<span class="tag qsl">QSL</span>{/if}
                    {#if q.eqslRcvd === 'Y'}<span class="tag eqsl">{t('eQSL')}</span>{/if}
                    {#if qrzlogConfirmed(q)}<span class="tag eqsl" title={t('Confirmado no QRZ.com Logbook')}>QRZ</span>{/if}
                    {#if !confirmed(q) && q.eqslRcvd !== 'Y' && !qrzlogConfirmed(q)}<span class="dim">—</span>{/if}
                  </span>
                </td>
              {:else}
                {@const v = c.text(q)}
                <td class={c.cls} title={c.cls === 'wide' ? v : undefined}>{v}</td>
              {/if}
            {/each}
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
  .cols {
    position: relative;
    text-transform: none;
    letter-spacing: 0;
    font-weight: 400;
  }
  .colbtn {
    padding: 4px 8px;
    font-size: 12px;
  }
  .colbtn.sel {
    color: var(--text);
    border-color: var(--line-2);
  }
  .drop {
    position: fixed;
    z-index: 45;
    width: 230px;
    overflow-y: auto;
    padding: 6px;
    background: var(--s-pop, #0f1d33);
    border: 1px solid var(--line-2);
    border-radius: 6px;
    box-shadow: 0 10px 30px #000a;
  }
  .opt {
    display: flex;
    align-items: center;
    border-radius: 4px;
  }
  .opt:hover {
    background: var(--s-hi, #1d3a63);
  }
  .opt label {
    flex: 1;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
    padding: 4px 6px;
    font-size: 13px;
    color: var(--text);
    cursor: pointer;
  }
  .opt input {
    width: auto;
  }
  .mv {
    padding: 0 7px;
  }
  .mv:disabled {
    opacity: 0.25;
  }
  .drop hr {
    border: none;
    border-top: 1px solid var(--line);
    margin: 4px;
  }
  .drop .small {
    width: 100%;
    margin-top: 6px;
    padding: 4px 8px;
    font-size: 12px;
  }
  .wide {
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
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
    border-bottom: 1px solid var(--l-cell, #1a3152);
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
    color: var(--t-ok, #86efac);
  }
  .qsl {
    background: #1d4ed855;
    color: var(--t-info, #bfdbfe);
  }
  .eqsl {
    background: #6d28d955;
    color: var(--t-vio, #ddd6fe);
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
