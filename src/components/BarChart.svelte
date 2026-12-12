<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import type { Bar } from '../lib/logstats';

  /** Barras de uma série só: em pé (tempo, banda, hora) ou deitadas (ranking). */
  let {
    data,
    horizontal = false,
    table = false,
    every = 1,
    total,
  }: { data: Bar[]; horizontal?: boolean; table?: boolean; every?: number; total?: number } = $props();

  const max = $derived(Math.max(1, ...data.map((d) => d.value)));
  const sum = $derived(total ?? data.reduce((s, d) => s + d.value, 0));
  const peak = $derived(data.findIndex((d) => d.value === max && d.value > 0));
  const n = (v: number) => v.toLocaleString(LOCALE);
  const pct = (v: number) => (sum ? `${((v / sum) * 100).toLocaleString(LOCALE, { maximumFractionDigits: 1 })}%` : '');

  let tip = $state<{ x: number; y: number; d: Bar } | null>(null);
  let box = $state<HTMLDivElement>();
  function hover(e: MouseEvent, d: Bar) {
    if (!box) return;
    const r = box.getBoundingClientRect();
    tip = { x: e.clientX - r.left, y: e.clientY - r.top, d };
  }
</script>

{#if !data.length || data.every((d) => d.value === 0)}
  <p class="empty">{t('Sem QSOs neste período.')}</p>
{:else if table}
  <table class="tbl">
    <tbody>
      {#each data as d (d.key)}
        <tr><td>{d.label}</td><td class="num">{n(d.value)}</td><td class="num dim">{pct(d.value)}</td></tr>
      {/each}
    </tbody>
  </table>
{:else if horizontal}
  <div class="hbars" bind:this={box} role="list" onmouseleave={() => (tip = null)}>
    {#each data as d (d.key)}
      <div class="hrow" role="listitem" onmousemove={(e) => hover(e, d)} class:on={tip?.d.key === d.key}>
        <span class="lbl" title={d.label}>{d.label}</span>
        <span class="track"><span class="fill" style:width="{(d.value / max) * 100}%"></span></span>
        <span class="val">{n(d.value)}</span>
      </div>
    {/each}
    {#if tip}<div class="tip" style:left="{tip.x + 12}px" style:top="{tip.y - 8}px"><b>{tip.d.label}</b> {n(tip.d.value)} QSOs · {pct(tip.d.value)}</div>{/if}
  </div>
{:else}
  <div class="vbars" bind:this={box} onmouseleave={() => (tip = null)} role="img" aria-label={data.map((d) => `${d.label}: ${d.value}`).join(', ')}>
    <div class="plot">
      <span class="grid top"><em>{n(max)}</em></span>
      <span class="grid mid"><em>{n(Math.round(max / 2))}</em></span>
      {#each data as d, i (d.key)}
        <div class="col" class:on={tip?.d.key === d.key} onmousemove={(e) => hover(e, d)} role="presentation">
          <span class="fill" style:height="{(d.value / max) * 100}%">{#if i === peak}<span class="peak">{n(d.value)}</span>{/if}</span>
        </div>
      {/each}
    </div>
    <div class="axis">
      {#each data as d, i (d.key)}<span>{i % every === 0 ? d.label : ''}</span>{/each}
    </div>
    {#if tip}<div class="tip" style:left="{tip.x + 12}px" style:top="{tip.y - 8}px"><b>{tip.d.label}</b> {n(tip.d.value)} QSOs · {pct(tip.d.value)}</div>{/if}
  </div>
{/if}

<style>
  .empty {
    color: var(--dim);
    font-size: 12px;
    margin: 8px 0;
  }
  .vbars,
  .hbars {
    position: relative;
    --bar: #0ea5c6;
    --bar-hi: #22d3ee;
  }
  .plot {
    position: relative;
    height: 150px;
    display: flex;
    align-items: flex-end;
    gap: 2px;
    border-bottom: 1px solid var(--line-2);
    padding-top: 16px;
  }
  .grid {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px dashed var(--line);
    pointer-events: none;
  }
  .grid em {
    position: absolute;
    right: 0;
    top: -14px;
    font-style: normal;
    font-size: 10px;
    color: var(--dim);
  }
  .grid.top {
    top: 16px;
  }
  .grid.mid {
    top: calc(16px + (100% - 16px) / 2);
  }
  .col {
    flex: 1;
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    position: relative;
    min-width: 0;
  }
  .col .fill {
    width: 100%;
    max-width: 44px;
    background: var(--bar);
    border-radius: 4px 4px 0 0;
    min-height: 0;
  }
  .col.on .fill,
  .hrow.on .fill {
    background: var(--bar-hi);
  }
  .col .fill {
    position: relative;
  }
  .peak {
    position: absolute;
    bottom: 100%;
    left: 50%;
    transform: translateX(-50%);
    font-size: 11px;
    color: var(--text);
    margin-bottom: 2px;
    white-space: nowrap;
  }
  .axis {
    display: flex;
    gap: 2px;
  }
  .axis span {
    flex: 1;
    min-width: 0;
    text-align: center;
    font-size: 10px;
    color: var(--muted);
    white-space: nowrap;
    overflow: visible;
  }
  .hbars {
    display: grid;
    gap: 2px;
  }
  .hrow {
    display: grid;
    grid-template-columns: 150px 1fr 64px;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    padding: 1px 0;
  }
  .lbl {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted);
  }
  .track {
    height: 14px;
    display: block;
  }
  .hrow .fill {
    display: block;
    height: 100%;
    background: var(--bar);
    border-radius: 0 4px 4px 0;
  }
  .val {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .tip {
    position: absolute;
    z-index: 5;
    pointer-events: none;
    background: var(--panel-2);
    border: 1px solid var(--line-2);
    border-radius: 6px;
    padding: 4px 8px;
    font-size: 12px;
    white-space: nowrap;
    box-shadow: 0 4px 14px #0008;
  }
  .tbl {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .tbl td {
    padding: 2px 6px;
    border-bottom: 1px solid var(--line);
  }
  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .dim {
    color: var(--dim);
  }
</style>
