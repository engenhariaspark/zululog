<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { MATRIX_BANDS } from '../lib/bands';
  import { flipBand, isNeeded, mapSpots, MAX_MAPS, parseMaps } from '../lib/bandmaps';
  import { cluster } from '../lib/net.svelte';
  import type { SpotItem } from '../lib/spots';
  import { alertFor, matrixIndex } from '../lib/worked';
  import BandMap from './BandMap.svelte';

  /** Várias bandas ao mesmo tempo: dá para ver qual abriu sem trocar de banda. */
  const KEY = 'zululog.mapasbanda';
  let cfg = $state(parseMaps(localStorage.getItem(KEY)));
  $effect(() => localStorage.setItem(KEY, JSON.stringify(cfg)));

  const index = $derived(matrixIndex(app.log));
  const alertOf = (s: SpotItem) => {
    const info = app.lookup(s.call);
    return info ? alertFor(index(info), s.band, s.mode) : undefined;
  };
  const spots = $derived(mapSpots(cluster.spots, cfg, alertOf));
  const cols = $derived(
    cfg.bands.map((band) => {
      const list = spots.filter((s) => s.band === band);
      return { band, n: list.length, need: list.filter((s) => isNeeded(alertOf(s))).length };
    }),
  );
</script>

<section class="panel maps">
  <div class="bar">
    <span class="chips" role="group" aria-label={t('Bandas')}>
      {#each MATRIX_BANDS as b (b)}
        {@const on = cfg.bands.includes(b)}
        <button class="chip" class:on aria-pressed={on} disabled={on ? cfg.bands.length === 1 : cfg.bands.length >= MAX_MAPS} onclick={() => (cfg.bands = flipBand(cfg.bands, b))}>{b}</button>
      {/each}
    </span>
    <label class="ck"><input type="checkbox" bind:checked={cfg.needed} /> {t('Só os que preciso')}</label>
    <label class="ck"><input type="checkbox" bind:checked={cfg.noFt} /> {t('Sem FT8/FT4')}</label>
    {#if !cluster.state.connected}<span class="off">{t('Cluster desconectado')}</span>{/if}
  </div>
  <div class="cols">
    {#each cols as c (c.band)}
      <div class="col" class:cur={c.band === app.draft.band}>
        <div class="h"><b class="mono">{c.band}</b><span>{t('{0} spots', c.n)}</span>{#if c.need}<i>{t('{0} que faltam', c.need)}</i>{/if}</div>
        <BandMap {spots} {alertOf} only={c.band} />
      </div>
    {/each}
  </div>
</section>

<style>
  .maps {
    height: 100%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 12px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
  }
  .chips {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    padding: 2px 8px;
    font-size: 12px;
    background: transparent;
    border: 1px solid var(--line-2);
    color: var(--muted);
  }
  .chip.on {
    background: var(--panel-2);
    border-color: var(--accent, #3b82f6);
    color: var(--text);
    font-weight: 600;
  }
  .ck {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    white-space: nowrap;
    color: var(--text);
  }
  .ck input {
    width: auto;
    flex: none;
  }
  .off {
    font-size: 12px;
    color: var(--muted);
  }
  .cols {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow-x: auto;
  }
  .col {
    flex: 1 0 210px;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--line);
  }
  .col:last-child {
    border-right: 0;
  }
  .h {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 4px 10px;
    font-size: 12px;
    color: var(--muted);
    border-bottom: 1px solid var(--line);
  }
  .h b {
    font-size: 14px;
    color: var(--text);
  }
  .h i {
    margin-left: auto;
    font-style: normal;
    font-weight: 600;
    color: var(--t-warn, #f59e0b);
  }
  .col.cur .h {
    background: var(--panel-2);
    box-shadow: inset 0 -2px #f472b6;
  }
</style>
