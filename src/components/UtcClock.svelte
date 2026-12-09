<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy } from 'svelte';

  /** Relógio grande: UTC em destaque, hora local e data. Usado na janelinha "relogio". */
  let { window: own = false }: { window?: boolean } = $props();
  let now = $state(new Date());
  const tk = setInterval(() => (now = new Date()), 250);
  onDestroy(() => clearInterval(tk));
  const utc = $derived(now.toISOString().slice(11, 19));
  const day = $derived(now.toISOString().slice(0, 10).split('-').reverse().join('/'));
  const local = $derived(now.toLocaleTimeString(LOCALE, { hour12: false }));
  const off = $derived(-now.getTimezoneOffset() / 60);
</script>

<div class="clock" class:own>
  <div class="utc mono">{utc}<small>UTC</small></div>
  <div class="sub mono">
    <span>{day}</span>
    <span>{t('Local')} {local} (UTC{off >= 0 ? '+' : ''}{off})</span>
  </div>
</div>

<style>
  .clock {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 100%;
    background: #050505;
    border-radius: 6px;
    border: 1px solid #333;
    box-shadow: inset 0 0 18px #000;
    user-select: none;
  }
  .clock.own {
    border-radius: 0;
    border: none;
    height: 100vh;
  }
  .utc {
    font-size: 64px;
    font-weight: 700;
    color: #ffa726;
    line-height: 1;
    text-shadow: 0 0 12px #ffa72655;
    font-variant-numeric: tabular-nums;
  }
  .utc small {
    font-size: 16px;
    margin-left: 8px;
    color: #c98b2b;
  }
  .sub {
    display: flex;
    gap: 18px;
    font-size: 14px;
    color: #9aa4b2;
  }
</style>
