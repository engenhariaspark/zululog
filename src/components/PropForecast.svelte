<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { prop } from '../lib/propagation.svelte';
  import { PRED_BANDS, bestHours, predict } from '../lib/hfpred';
  import { bearing, distanceKm } from '../lib/geo';
  import { dxccEntities } from '../lib/needed';
  import type { Entity } from '../lib/types';

  /**
   * Previsão por hora (UTC) e banda até o DX que está sendo digitado, ou até um país escolhido
   * (na caixa, ou pelo painel "O que falta", que passa `target`).
   */
  let { target }: { target?: Entity } = $props();
  const ents = $derived(dxccEntities(app.cty.entities).slice().sort((a, b) => a.name.localeCompare(b.name)));
  let pick = $state('');
  const chosen = $derived(target ?? (pick ? ents.find((e) => e.name.toLowerCase() === pick.trim().toLowerCase()) : undefined));
  const toPos = $derived(chosen ? { lat: chosen.lat, lon: chosen.lon } : dx.dxPos);
  const toPath = $derived(chosen && dx.myPos ? { km: distanceKm(dx.myPos, chosen), az: bearing(dx.myPos, chosen) } : dx.path);
  let now = $state(new Date().getUTCHours());
  $effect(() => {
    const id = setInterval(() => (now = new Date().getUTCHours()), 60_000);
    return () => clearInterval(id);
  });
  const sfi = $derived(prop.solar?.sfi ?? 120);
  const k = $derived(prop.solar?.k ?? 2);
  const rows = $derived(dx.myPos && toPos ? predict(dx.myPos, toPos, sfi, k) : null);
  const bands = PRED_BANDS.map((b) => b[0]);
  const cur = $derived(app.draft.band);
  const cls = (v: number) => (v >= 0.75 ? 'g3' : v >= 0.5 ? 'g2' : v >= 0.2 ? 'g1' : '');
</script>

<div class="fc">
  <div class="h">
    <b>{t('Previsão por hora e banda')}</b>
    {#if chosen}<span>{t('até {0}', chosen.name)}{#if toPath}{` · ${Math.round(toPath.km).toLocaleString(LOCALE)} km · ${Math.round(toPath.az)}°`}{/if}</span>
    {:else if dx.call && dx.info}<span>{t('até {0} · {1}', dx.call, dx.info.name)}{#if dx.path}{` · ${Math.round(dx.path.km).toLocaleString(LOCALE)} km · ${Math.round(dx.path.az)}°`}{/if}</span>{/if}
    {#if !target}
      <span class="pick">
        <input list="zl-pred-paises" bind:value={pick} placeholder={t('ou escolha um país…')} title={t('Previsão até um país, sem precisar de indicativo')} />
        {#if pick}<button class="ghost small" onclick={() => (pick = '')} title={t('Voltar ao indicativo digitado')}>✕</button>{/if}
        <datalist id="zl-pred-paises">{#each ents as e (e.dxcc)}<option value={e.name}></option>{/each}</datalist>
      </span>
    {/if}
  </div>
  {#if !dx.myPos}
    <div class="note">{t('Coloque o grid da estação em Configurações → Estação.')}</div>
  {:else if !rows}
    <div class="note">{t('Digite um indicativo ou escolha um país para ver a previsão.')}</div>
  {:else}
    <div class="wrap">
      <table>
        <thead>
          <tr>
            <th>UTC</th>
            {#each rows as r (r.hour)}<th class="mono" class:now={r.hour === now}>{String(r.hour).padStart(2, '0')}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each bands.slice().reverse() as b (b)}
            <tr class:cur={b === cur}>
              <td class="mono b">{b}</td>
              {#each rows as r (r.hour)}<td class="{cls(r.bands[b])}" class:now={r.hour === now} title="{b} {String(r.hour).padStart(2, '0')}Z: {Math.round(r.bands[b] * 100)}% · MUF {r.muf} MHz"></td>{/each}
              <td class="best mono">{bestHours(rows, b) || '—'}</td>
            </tr>
          {/each}
          <tr class="muf">
            <td class="mono b">MUF</td>
            {#each rows as r (r.hour)}<td class="mono" class:now={r.hour === now}>{Math.round(r.muf)}</td>{/each}
            <td></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="note">
      <span class="k g3"></span>{t('provável')} <span class="k g2"></span>{t('possível')} <span class="k g1"></span>{t('difícil')} ·
      {t('SFI {0}, K {1}. Estimativa simplificada (não é o VOACAP): mostra qual banda e a que hora, não números exatos. À direita, as melhores horas UTC.', sfi, k)}
    </div>
  {/if}
</div>

<style>
  .fc {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .h {
    display: flex;
    gap: 10px;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .h span {
    color: var(--muted);
    font-size: 12px;
  }
  .h .pick {
    margin-left: auto;
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .h .pick input {
    width: 210px;
    padding: 3px 8px;
    font-size: 12px;
  }
  .wrap {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    font-size: 11px;
  }
  th {
    font-weight: 500;
    color: var(--dim);
    padding: 0 1px;
    min-width: 18px;
  }
  th.now {
    color: var(--t-warn, #fbbf24);
  }
  td {
    height: 15px;
    min-width: 18px;
    border: 1px solid var(--line);
    padding: 0;
  }
  td.b {
    border: none;
    padding-right: 6px;
    text-align: right;
    color: var(--muted);
  }
  tr.cur td.b {
    color: var(--t-warn, #fbbf24);
    font-weight: 700;
  }
  td.now {
    outline: 1px solid #fbbf24;
  }
  td.best {
    border: none;
    padding-left: 8px;
    color: var(--muted);
    white-space: nowrap;
  }
  .g1 {
    background: #ca8a0466;
  }
  .g2 {
    background: #65a30d99;
  }
  .g3 {
    background: var(--f-ok, #16a34a);
  }
  tr.muf td {
    border: none;
    text-align: center;
    color: var(--dim);
    font-size: 10px;
  }
  .k {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin: 0 3px 0 8px;
    vertical-align: middle;
  }
  .note {
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
</style>
