<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { BANDS } from '../lib/bands';
  import { rig } from '../lib/rig.svelte';
  import type { SpotItem } from '../lib/spots';
  import type { Alert } from '../lib/worked';
  import LotwMark from './LotwMark.svelte';

  /** Régua de uma banda com os spots na frequência e a marca do rádio. Sem `only`, segue a banda do QSO. */
  let { spots, alertOf, only = '' }: { spots: SpotItem[]; alertOf: (s: SpotItem) => Alert | undefined; only?: string } = $props();

  const band = $derived(BANDS.find((b) => b.band === (only || app.draft.band)) ?? BANDS[7]);
  const loK = $derived(band.lo * 1000);
  const hiK = $derived(band.hi * 1000);
  /** altura total da régua: ~1100 px em qualquer banda */
  const px = $derived(1100 / (hiK - loK));
  const H = $derived((hiK - loK) * px + 20);
  const y = (khz: number) => (khz - loK) * px + 10;

  const step = $derived.by(() => {
    const span = hiK - loK;
    return span <= 120 ? 5 : span <= 400 ? 10 : span <= 1000 ? 25 : 100;
  });
  const ticks = $derived.by(() => {
    const out: number[] = [];
    for (let f = Math.ceil(loK / step) * step; f <= hiK; f += step) out.push(f);
    return out;
  });

  /** posição das etiquetas sem encavalar (16 px de distância) */
  const placed = $derived.by(() => {
    const list = spots.filter((s) => s.band === band.band).sort((a, b) => a.freqKhz - b.freqKhz);
    let last = -100;
    return list.map((s) => {
      const fy = y(s.freqKhz);
      const ly = Math.max(fy, last + 16);
      last = ly;
      return { s, fy, ly, alert: alertOf(s) };
    });
  });
  const height = $derived(Math.max(H, (placed.at(-1)?.ly ?? 0) + 20));

  const rigK = $derived(
    rig.live.connected && rig.live.freqHz ? rig.live.freqHz / 1000 : Number(app.draft.freq.replace(',', '.')) * 1000 || 0,
  );

  let box = $state<HTMLDivElement>();
  let lastScrolled = '';
  $effect(() => {
    // centraliza no rádio quando muda de banda ou na primeira vez; lado a lado, as outras começam do início (CW)
    const key = band.band;
    if (!box || key === lastScrolled) return;
    lastScrolled = key;
    const target = rigK >= loK && rigK <= hiK ? y(rigK) : only ? 0 : y(band.dial * 1000);
    box.scrollTop = Math.max(0, target - box.clientHeight / 2);
  });
</script>

<div class="bm" bind:this={box}>
  <div class="ruler" style:height="{height}px">
    {#each ticks as f (f)}
      <div class="tick" class:major={f % (step * 2) === 0} style:top="{y(f)}px">
        {#if f % (step * 2) === 0}<span class="mono">{(f / 1000).toFixed(3)}</span>{/if}
      </div>
    {/each}
    {#if rigK >= loK && rigK <= hiK}
      <div class="rig" style:top="{y(rigK)}px"><span class="mono">{(rigK / 1000).toFixed(3)}</span></div>
    {/if}
    {#each placed as p (p.s.call + p.s.freqKhz)}
      <svg class="lead" style:top="{Math.min(p.fy, p.ly)}px" height={Math.abs(p.ly - p.fy) + 1} width="22">
        <line x1="0" y1={p.fy <= p.ly ? 0 : Math.abs(p.ly - p.fy)} x2="22" y2={p.fy <= p.ly ? Math.abs(p.ly - p.fy) : 0} />
      </svg>
      <button class="spot {p.alert ?? ''}" style:top="{p.ly - 8}px" onclick={() => app.takeSpot(p.s)} title={t('{0} · {1} · por {2}{3}', p.s.freqKhz.toFixed(1), p.s.mode, p.s.spotter, p.s.comment ? ' · ' + p.s.comment : '')}>
        <span class="mono c">{p.s.call}</span><LotwMark call={p.s.call} /><span class="m">{p.s.mode}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .bm {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    position: relative;
  }
  .ruler {
    position: relative;
  }
  .tick {
    position: absolute;
    left: 0;
    width: 10px;
    border-top: 1px solid var(--line-2);
  }
  .tick.major {
    width: 16px;
    border-top-color: var(--muted);
  }
  .tick span {
    position: absolute;
    left: 20px;
    top: -8px;
    font-size: 11px;
    color: var(--muted);
  }
  .rig {
    position: absolute;
    left: 0;
    right: 0;
    border-top: 2px solid #f472b6;
    z-index: 2;
    pointer-events: none;
  }
  .rig span {
    position: absolute;
    right: 4px;
    top: -9px;
    font-size: 11px;
    background: #f472b6;
    color: #1e0612;
    padding: 0 4px;
    border-radius: 3px;
    font-weight: 700;
  }
  .lead {
    position: absolute;
    left: 74px;
    overflow: visible;
  }
  .lead line {
    stroke: var(--line-2);
    stroke-width: 1;
  }
  .spot {
    position: absolute;
    left: 96px;
    right: 6px;
    height: 16px;
    display: flex;
    gap: 6px;
    align-items: center;
    padding: 0 6px;
    border: 0;
    border-left: 3px solid var(--dim);
    border-radius: 2px;
    background: var(--panel-2);
    font-size: 12px;
    color: var(--muted);
    cursor: pointer;
  }
  .spot .c {
    color: var(--text);
    font-weight: 600;
  }
  .spot .m {
    margin-left: auto;
    font-size: 10px;
  }
  .spot.NEW_ONE {
    border-left-color: var(--f-bad, #ef4444);
    background: #ef444428;
  }
  .spot.NEW_ONE .c {
    color: var(--t-bad, #fca5a5);
  }
  .spot.NEW_BAND,
  .spot.NEW_MODE,
  .spot.NEW_SLOT {
    border-left-color: var(--f-warn, #f59e0b);
  }
  .spot.WORKED {
    border-left-color: var(--f-info, #3b82f6);
  }
  .spot.CONFIRMED {
    border-left-color: var(--f-ok, #22c55e);
    opacity: 0.6;
  }
</style>
