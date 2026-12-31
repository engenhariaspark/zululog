<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { stationFor } from '../../lib/profiles';
  import { app } from '../../lib/app.svelte';
  import { BANDS } from '../../lib/bands';
  import { fromStation, ownCalls } from '../../lib/entity';
  import { logbookHtml, type LogbookOptions } from '../../lib/reports';

  /** Logbook em papel (ou PDF): filtra por período, banda e indicativo e imprime. */
  let from = $state('');
  let to = $state('');
  let band = $state('');
  let call = $state('');
  let own = $state('');
  const owns = $derived(ownCalls(app.log));
  const st = $derived(stationFor(app.station, own, app.profiles.list.map((p) => p.station)));
  let o = $state<LogbookOptions>({ paper: 'a4l', title: '', wide: true });

  const list = $derived.by(() => {
    const c = call.trim().toUpperCase();
    return fromStation(app.log, own).filter((q) => {
      const d = q.start.slice(0, 10);
      return (!from || d >= from) && (!to || d <= to) && (!band || q.band === band) && (!c || q.call.includes(c));
    });
  });
  const pages = $derived(Math.max(1, Math.ceil(list.length / (o.paper === 'a4p' ? 46 : 30))));
  const preview = $derived(logbookHtml(list.slice(0, o.paper === 'a4p' ? 46 : 30), st, o));

  let fw = $state(800);
  const pw = $derived((o.paper === 'a4p' ? 210 : 297) * 3.78);
  const ph = $derived((o.paper === 'a4p' ? 297 : 210) * 3.78);
  const scale = $derived(Math.min(1, (fw - 14) / pw));
</script>

<div class="tool">
  <div class="row">
    <label>{t('De')}<input type="date" bind:value={from} /></label>
    <label>{t('Até')}<input type="date" bind:value={to} /></label>
    <label
      >{t('Banda')}<select bind:value={band}
        ><option value="">{t('Todas')}</option>{#each BANDS as b (b.band)}<option>{b.band}</option>{/each}</select
      ></label
    >
    <label>{t('Indicativo')}<input class="mono" style="width:130px" bind:value={call} /></label>
    {#if owns.length > 1}<label>{t('Estação')}<select bind:value={own}><option value="">{t('Todas')}</option>{#each owns as c (c)}<option>{c}</option>{/each}</select></label>{/if}
    <label
      >{t('Papel')}<select bind:value={o.paper}
        ><option value="a4l">{t('A4 deitada')}</option><option value="a4p">{t('A4 em pé')}</option></select
      ></label
    >
    {#if o.paper === 'a4l'}<label class="ck"><input type="checkbox" bind:checked={o.wide} /> {t('Nome, QTH e observação')}</label>{/if}
    <label class="grow">{t('Título')}<input bind:value={o.title} placeholder={`Logbook ${st.call}`} /></label>
  </div>

  <div class="prev scroll" bind:clientWidth={fw}>
    <div class="sizer" style="width:{pw * scale}px;height:{ph * scale}px">
      <iframe title={t('Prévia')} srcdoc={preview} style="width:{pw}px;height:{ph}px;transform:scale({scale})"></iframe>
    </div>
  </div>

  <div class="row">
    <span class="hint grow">{t('{0} QSOs · {1} páginas · a prévia mostra a primeira', list.length.toLocaleString(LOCALE), pages)}</span>
    <button class="primary" disabled={!list.length} onclick={() => app.print(logbookHtml(list, st, o), t('Papa Yankee Logger — Logbook'))}>{t('Imprimir / PDF')}</button>
  </div>
</div>

<style>
  .prev {
    background: #5b6472;
    padding: 6px;
  }
  .sizer {
    overflow: hidden;
    margin: 0 auto;
    box-shadow: 0 4px 18px #0007;
  }
  iframe {
    border: 0;
    background: #fff;
    transform-origin: 0 0;
  }
</style>
