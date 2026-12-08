<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { MATRIX_BANDS } from '../lib/bands';
  import { AWARDS, awardTotals, computeAward, type AwardId, type ConfirmBy } from '../lib/awards';

  /** Diplomas como no Logger32: cada item com as bandas, trabalhado (W) e confirmado (C). */
  let id = $state<AwardId>('dxcc');
  let show = $state<'todos' | 'faltam' | 'semconf' | 'tenho'>('todos');
  let search = $state('');
  const def = $derived(AWARDS.find((a) => a.id === id)!);
  let by = $state<ConfirmBy>({ ...AWARDS[0].confirm });
  function pick(a: AwardId) {
    id = a;
    by = { ...AWARDS.find((x) => x.id === a)!.confirm };
  }

  const items = $derived(computeAward(id, app.log, by, app.cty.entities));
  const tot = $derived(awardTotals(items));
  const total = $derived(items.length);
  const rows = $derived(
    items.filter((it) => {
      if (search && !it.label.toUpperCase().includes(search.toUpperCase()) && !it.key.includes(search.toUpperCase())) return false;
      if (show === 'faltam') return it.status === 'none';
      if (show === 'semconf') return it.status === 'W';
      if (show === 'tenho') return it.status !== 'none';
      return true;
    }),
  );
  const allTotals = $derived(
    AWARDS.map((a) => {
      const its = computeAward(a.id, app.log, a.confirm, app.cty.entities);
      const tt = awardTotals(its);
      return { id: a.id, w: tt.worked, c: tt.confirmed };
    }),
  );
</script>

<section class="panel awards">
  <div class="panel-title head">
    <div class="tabs">
      {#each AWARDS as a (a.id)}
        {@const tt = allTotals.find((x) => x.id === a.id)}
        <button class:sel={id === a.id} onclick={() => pick(a.id)}>
          <b>{a.name}</b>
          <small class="mono">{tt?.c ?? 0}/{tt?.w ?? 0}</small>
        </button>
      {/each}
    </div>
  </div>

  <div class="bar">
    <div class="sum">
      <span class="big mono ok">{tot.confirmed}</span><span>{t('confirmados')}</span>
      <span class="big mono">{tot.worked}</span><span>{t('trabalhados{0}', def.total ? t(' de {0}', total) : '')}</span>
      <span class="goal" title={def.hint}>
        <span class="track"><span class="fill" style:width="{Math.min(100, (tot.confirmed / def.goal) * 100)}%"></span></span>
        <small>{def.hint}</small>
      </span>
    </div>
    <div class="filters">
      <select bind:value={show}>
        <option value="todos">{t('Todos')}</option>
        <option value="faltam">{t('Faltam')}</option>
        <option value="semconf">{t('Trabalhados sem confirmação')}</option>
        <option value="tenho">{t('Trabalhados')}</option>
      </select>
      <input class="search" placeholder={t('Buscar…')} bind:value={search} />
      <span class="by">{t('Vale:')}</span>
      <label><input type="checkbox" bind:checked={by.lotw} /> {t('LoTW')}</label>
      <label><input type="checkbox" bind:checked={by.qsl} /> QSL</label>
      <label><input type="checkbox" bind:checked={by.eqsl} /> {t('eQSL')}</label>
    </div>
  </div>

  <div class="scroll">
    <table>
      <thead>
        <tr>
          <th class="l">{id === 'dxcc' ? t('Entidade') : id === 'waz' ? t('Zona') : id === 'was' ? t('Estado') : id === 'wac' ? t('Continente') : id === 'wpx' ? t('Prefixo') : t('Grupo')}</th>
          {#each MATRIX_BANDS as b (b)}<th>{b.replace('m', '')}<br /><small class="mono">{tot.perBand[b].c}/{tot.perBand[b].w}</small></th>{/each}
          <th>{t('Fonia')}</th>
          <th>CW</th>
          <th>{t('Dig')}</th>
          <th>{t('QSOs')}</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as it (it.key)}
          <tr class={it.status}>
            <td class="l">{it.label}{#if id === 'dxcc'}<small class="mono k"> {it.key}</small>{/if}</td>
            {#each MATRIX_BANDS as b (b)}<td class={it.bands[b] ?? ''}>{it.bands[b] ?? ''}</td>{/each}
            <td class={it.modes.PHONE ?? ''}>{it.modes.PHONE ?? ''}</td>
            <td class={it.modes.CW ?? ''}>{it.modes.CW ?? ''}</td>
            <td class={it.modes.DIGI ?? ''}>{it.modes.DIGI ?? ''}</td>
            <td class="mono n">{it.qsos || ''}</td>
          </tr>
        {:else}
          <tr><td class="empty" colspan={MATRIX_BANDS.length + 5}>
            {id === 'was' ? t('Nenhum QSO com estado dos EUA. O estado vem do ADIF (campo STATE) ou do QRZ.com ao gravar.') : id === 'iota' ? t('Nenhum QSO com o campo IOTA.') : t('Nada para mostrar.')}
          </td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .awards {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .head {
    padding-bottom: 0;
  }
  .tabs {
    display: flex;
    gap: 4px;
  }
  .tabs button {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 14px;
    background: transparent;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--muted);
  }
  .tabs button small {
    font-size: 11px;
  }
  .tabs button.sel {
    color: var(--text);
    border-bottom-color: var(--accent);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
  }
  .sum {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .big {
    font-size: 22px;
    color: var(--text);
    margin-left: 8px;
  }
  .big.ok {
    color: #4ade80;
    margin-left: 0;
  }
  .goal {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-left: 14px;
  }
  .track {
    width: 220px;
    height: 6px;
    border-radius: 3px;
    background: var(--panel-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, #22c55e, #22d3ee);
  }
  .filters {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }
  .filters select,
  .filters .search {
    width: auto;
    padding: 3px 6px;
    font-size: 12px;
  }
  .filters label {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .filters input[type='checkbox'] {
    width: auto;
  }
  .by {
    color: var(--muted);
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--panel);
    color: var(--muted);
    font-weight: 600;
    padding: 4px;
    border-bottom: 1px solid var(--line);
    z-index: 1;
  }
  th small {
    font-weight: 400;
    font-size: 10px;
  }
  td {
    text-align: center;
    padding: 2px 4px;
    border-bottom: 1px solid #ffffff08;
    font-family: var(--mono, monospace);
  }
  .l {
    text-align: left;
    font-family: inherit;
    white-space: nowrap;
  }
  td.W {
    background: #3b82f633;
    color: #93c5fd;
  }
  td.C {
    background: #22c55e33;
    color: #86efac;
  }
  tr.none .l {
    color: #fca5a5;
  }
  .k {
    color: var(--dim);
  }
  .n {
    color: var(--muted);
  }
  .empty {
    padding: 20px;
    color: var(--muted);
    font-family: inherit;
  }
</style>
