<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { dx } from '../../lib/dxpath.svelte';
  import { bearing, distanceKm, gridToLatLon } from '../../lib/geo';
  import { BEACON_BANDS, BEACONS, bandOfBeacon, beaconAt, slotLeft, waitFor } from '../../lib/ncdxf';
  import { fmtAz, rotor } from '../../lib/rotor.svelte';

  /** Faróis NCDXF/IARU: quem está no ar em cada banda, agora. */
  let now = $state(Date.now());
  const timer = setInterval(() => (now = Date.now()), 200);
  onDestroy(() => clearInterval(timer));

  const rows = $derived(
    BEACONS.map((b) => {
      const p = gridToLatLon(b.grid)!;
      return { ...b, az: dx.myPos && bearing(dx.myPos, p), km: dx.myPos && distanceKm(dx.myPos, p) };
    }),
  );
  /** Banda em que o operador pôs o rádio por aqui: a coluna dela fica marcada. */
  let picked = $state(-1);
  /** Para cima: 0:01 no último segundo, nunca 0:00 com o farol ainda calado. */
  const mmss = (ms: number) => ((s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)(Math.ceil(ms / 1000));
  const mhz = (f: number) => f.toFixed(3);

  async function tune(i: number) {
    const f = BEACON_BANDS[i];
    picked = i;
    const res = await app.tune(f.mhz, 'CW');
    if (res === 'falha') app.notify(t('O rádio não aceitou {0} MHz · {1}: confira a conexão do rádio.', mhz(f.mhz), f.band), 'erro');
    else if (res === 'sem') app.notify(t('Sem controle do rádio: pus {0} MHz só no QSO · {1}', mhz(f.mhz), f.band));
  }
</script>

<div class="bc">
  <div class="now">
    {#each BEACON_BANDS as f, i (f.band)}
      {@const b = rows[beaconAt(now, i)]}
      <button class="card" class:sel={picked === i} onclick={() => tune(i)} title={t('Pôr o rádio nesta frequência')}>
        <span class="bd">{f.band} <i class="mono">{mhz(f.mhz)}</i></span>
        <b class="mono">{b.call}</b>
        <span class="pl">{b.place}</span>
        <span class="mono az">{b.az !== undefined ? `${fmtAz(b.az)}° · ${Math.round(b.km!)} km` : '—'}</span>
      </button>
    {/each}
  </div>
  <div class="bar" role="progressbar" aria-label={t('Até a próxima troca')} aria-valuemin="0" aria-valuemax="10" aria-valuenow={Math.round(10 - slotLeft(now) / 1000)}>
    <i style:width="{100 - slotLeft(now) / 100}%"></i>
  </div>
  <div class="list">
    <table>
      <thead>
        <tr>
          <th>{t('Farol')}</th><th>{t('Lugar')}</th><th>{t('Rumo')}</th><th>{t('Distância')}</th>
          {#each BEACON_BANDS as f, i (f.band)}<th class="c" class:sel={picked === i}>{f.band}</th>{/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as b, k (b.call)}
          <tr class:on={bandOfBeacon(now, k) !== undefined}>
            <td class="mono call">{b.call}</td>
            <td>{b.place}</td>
            <td class="mono">
              {#if b.az !== undefined}
                {#if rotor.cfg.enabled}<button class="ghost turn" disabled={!rotor.live.connected} onclick={() => rotor.goto(b.az!)} title={t('Virar a antena')}>{fmtAz(b.az)}°</button>{:else}{fmtAz(b.az)}°{/if}
              {/if}
            </td>
            <td class="mono dim">{b.km !== undefined ? `${Math.round(b.km)} km` : ''}</td>
            {#each BEACON_BANDS as f, i (f.band)}
              {@const w = waitFor(now, k, i)}
              <td class="mono c" class:live={!w} class:sel={picked === i}>{w ? mmss(w) : '●'}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">
    {t('Clique numa banda e escute: ouviu o farol, a banda está aberta para lá. Cada um manda o indicativo em CW e quatro traços: 100 W, 10 W, 1 W e 0,1 W. O relógio do PC precisa estar certo, e alguns faróis passam um tempo fora do ar.')}
    {#if !dx.myPos}<b>{t('Preencha o grid da estação para ver o rumo e a distância.')}</b>{/if}
  </p>
</div>

<style>
  .bc {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
  }
  .now {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 8px;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-align: left;
    padding: 8px 10px;
    min-width: 0;
  }
  .card.sel {
    border-color: var(--accent);
  }
  .bd {
    font-size: 12px;
    font-weight: 600;
  }
  .bd i {
    font-style: normal;
    font-weight: 400;
    color: var(--muted);
  }
  .card b {
    font-size: 20px;
    color: var(--accent);
  }
  .pl,
  .az {
    font-size: 12px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bar {
    height: 4px;
    background: var(--line);
    border-radius: 2px;
    overflow: hidden;
    flex: none;
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--panel);
    text-align: left;
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
    padding: 5px 8px;
    border-bottom: 1px solid var(--line-2);
  }
  td {
    padding: 4px 8px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  .c {
    text-align: center;
  }
  td.c {
    color: var(--muted);
  }
  th.sel {
    color: var(--accent);
  }
  td.sel {
    background: var(--s-acc, #22d3ee14);
  }
  td.live {
    color: var(--ok);
    font-size: 15px;
  }
  .call {
    font-weight: 700;
  }
  tr.on .call {
    color: var(--accent);
  }
  .dim {
    color: var(--muted);
  }
  .turn {
    padding: 0 6px;
    color: var(--text);
  }
  .note {
    flex: none;
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
  .note b {
    color: var(--warn);
  }
</style>
