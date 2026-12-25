<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { BANDS } from '../lib/bands';
  import { isNeeded } from '../lib/bandmaps';
  import { cluster } from '../lib/net.svelte';
  import { rig } from '../lib/rig.svelte';
  import { LANES, placeSpots, rulerParts, rulerTicks, type RulerCfg } from '../lib/ruler';
  import type { SpotItem } from '../lib/spots';
  import type { Alert } from '../lib/worked';

  /** A banda inteira deitada, com os spots em pé na frequência. Clique no spot = o mesmo do cluster. */
  let { cfg = $bindable(), spots, alertOf, now }: { cfg: RulerCfg; spots: SpotItem[]; alertOf: (s: SpotItem) => Alert | undefined; now: number } = $props();

  const ROW = 18;
  const BASE = LANES * ROW + 8;

  const band = $derived(BANDS.find((b) => b.band === app.draft.band) ?? BANDS[7]);
  const loK = $derived(band.lo * 1000);
  const hiK = $derived(band.hi * 1000);
  let width = $state(0);
  const px = (k: number) => ((k - loK) / (hiK - loK)) * width;

  const all = $derived(spots.filter((s) => s.band === band.band && !(cfg.noFt && /^FT[48]$/.test(s.mode))));
  const placed = $derived(placeSpots(cfg.needed ? all.filter((s) => isNeeded(alertOf(s))) : all, loK, hiK, width, now, alertOf));
  const hidden = $derived(placed.filter((p) => p.lane < 0).length);
  const rigK = $derived(rig.live.connected && rig.live.freqHz ? rig.live.freqHz / 1000 : Number(app.draft.freq.replace(',', '.')) * 1000 || 0);
  const onBand = $derived(rigK >= loK && rigK <= hiK);
  /** Sem os números que ficariam embaixo da frequência do rádio. */
  const ticks = $derived(rulerTicks(loK, hiK).filter((f) => !onBand || Math.abs(px(f) - px(rigK)) > 52));
  const parts = $derived(rulerParts(band.band, loK, hiK));
  const tip = (s: SpotItem, min: number) => `${s.call} · ${t('{0} · {1} · por {2}{3}', s.freqKhz.toFixed(1), s.mode, s.spotter, s.comment ? ' · ' + s.comment : '')} · ${min ? t('há {0} min', min) : t('agora')}`;
</script>

<section class="ruler" aria-label={t('Régua da banda {0}', band.band)}>
  <div class="ctl">
    <b class="mono">{band.band}</b>
    <label><input type="checkbox" bind:checked={cfg.needed} />{t('Só os que preciso')}</label>
    <label><input type="checkbox" bind:checked={cfg.noFt} />{t('Sem FT8/FT4')}</label>
  </div>
  <div class="scale" bind:clientWidth={width} style:height="{BASE + 24}px">
    {#each parts as p (p.kind + p.from)}
      <i class="part {p.kind}" style:left="{p.from * 100}%" style:width="{(p.to - p.from) * 100}%" style:top="{BASE}px"></i>
    {/each}
    <i class="axis" style:top="{BASE}px"></i>
    {#each ticks as f (f)}
      {@const x = px(f)}
      <span class="tick mono" class:first={x < 24} class:last={x > width - 24} style:left="{x}px" style:top="{BASE + 7}px">{(f / 1000).toFixed(3)}</span>
    {/each}
    {#if onBand}
      <i class="rig" style:left="{px(rigK)}px" style:height="{BASE + 6}px"></i>
      <span class="rigf mono" style:left="{Math.max(0, Math.min(width - 56, px(rigK) - 28))}px" style:top="{BASE + 7}px">{(rigK / 1000).toFixed(3)}</span>
    {/if}
    {#each placed as p (p.s.call + p.s.freqKhz)}
      <i class="stem {p.alert ?? ''}" style:left="{p.x}px" style:top="{p.lane < 0 ? BASE - 9 : p.lane * ROW + 16}px" style:height="{p.lane < 0 ? 9 : BASE - p.lane * ROW - 16}px"></i>
    {/each}
    {#each placed as p (p.s.call + p.s.freqKhz)}
      {#if p.lane < 0}
        <button class="dot" style:left="{p.x - 4}px" style:top="{BASE - 11}px" onclick={() => app.takeSpot(p.s)} title={tip(p.s, p.min)} aria-label={p.s.call}></button>
      {:else}
        <button class="tag mono {p.alert ?? ''}" class:cur={p.s.call === app.draft.call} style:left="{p.left}px" style:top="{p.lane * ROW}px" style:width="{p.w}px" onclick={() => app.takeSpot(p.s)} title={tip(p.s, p.min)}>{p.s.call}</button>
      {/if}
    {/each}
    {#if !placed.length}
      <span class="none">{cluster.state.connected ? t('Nenhum spot nesta banda agora.') : t('Cluster desconectado')}</span>
    {/if}
    {#if hidden}<span class="more" title={t('Mais {0} spots sem espaço para o indicativo: passe o mouse no traço', hidden)}>+{hidden}</span>{/if}
  </div>
</section>

<style>
  .ruler {
    flex: none;
    display: flex;
    gap: 14px;
    padding: 6px 14px 4px 10px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 4px;
  }
  .ctl {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .ctl b {
    font-size: 20px;
    line-height: 1.1;
    color: var(--accent);
  }
  .ctl label {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    white-space: nowrap;
  }
  .ctl input {
    width: auto;
    margin: 0;
  }
  .scale {
    flex: 1;
    min-width: 0;
    position: relative;
    overflow: hidden;
  }
  .scale > * {
    position: absolute;
  }
  .axis {
    left: 0;
    right: 0;
    height: 1px;
    background: var(--muted);
  }
  .part {
    height: 5px;
    min-width: 2px;
    background: var(--line-2);
  }
  .part.DIGI {
    background: var(--muted);
  }
  .tick {
    transform: translateX(-50%);
    font-size: 11px;
    line-height: 16px;
    color: var(--muted);
  }
  .tick.first {
    transform: none;
  }
  .tick.last {
    transform: translateX(-100%);
  }
  .stem {
    --c: var(--dim);
    width: 1px;
    background: var(--c);
    pointer-events: none;
  }
  .tag {
    --c: var(--dim);
    height: 16px;
    padding: 0;
    border: 1px solid var(--c);
    border-radius: 3px;
    background: var(--panel-2);
    color: var(--text);
    font-size: 12px;
    font-weight: 600;
    line-height: 14px;
    text-align: center;
  }
  .NEW_ONE {
    --c: var(--f-bad, #ef4444);
  }
  .NEW_BAND,
  .NEW_MODE,
  .NEW_SLOT {
    --c: var(--f-warn, #f59e0b);
  }
  .WORKED {
    --c: var(--f-info, #3b82f6);
  }
  .CONFIRMED {
    --c: var(--f-ok, #22c55e);
  }
  /* país novo salta aos olhos sem depender só da cor: borda dupla e letra mais forte */
  .tag.NEW_ONE {
    font-weight: 800;
    color: var(--t-bad, #fca5a5);
    box-shadow: 0 0 0 1px var(--c);
  }
  .tag.CONFIRMED:not(:hover, :focus-visible, .cur),
  .tag.WORKED:not(:hover, :focus-visible, .cur) {
    color: var(--muted);
  }
  .tag:hover,
  .tag:focus-visible {
    z-index: 3;
    background: var(--s-hi, #1d3a63);
  }
  .tag.cur {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-acc, #04121f);
  }
  .dot {
    width: 9px;
    height: 13px;
    padding: 0;
    border: 0;
    background: transparent;
  }
  .rig {
    top: 0;
    width: 2px;
    margin-left: -1px;
    background: #f472b6;
    pointer-events: none;
  }
  .rigf {
    width: 56px;
    text-align: center;
    font-size: 11px;
    font-weight: 700;
    line-height: 16px;
    border-radius: 3px;
    background: #f472b6;
    color: #1e0612;
  }
  .none {
    top: 18px;
    left: 0;
    right: 0;
    text-align: center;
    font-size: 12px;
    color: var(--muted);
  }
  .more {
    right: 0;
    top: 0;
    padding: 0 5px;
    font-size: 11px;
    line-height: 16px;
    border-radius: 3px;
    background: var(--line);
    color: var(--text);
  }
</style>
