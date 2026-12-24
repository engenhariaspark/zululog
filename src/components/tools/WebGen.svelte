<script lang="ts">
  import { lang, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { buildWebPage, MAX_RECENT, webOptions, type WebOptions } from '../../lib/webpage';
  import { fromStation, ownCalls } from '../../lib/entity';

  /** Gera um index.html para o site da estação: números, bandas, modos, últimos QSOs e a busca "fizemos QSO?". */
  const KEY = 'zululog.web';
  let o = $state<WebOptions>(webOptions(localStorage.getItem(KEY), lang));
  const owns = $derived(ownCalls(app.log).filter((c) => c !== app.station.call));
  const count = $derived(o.station === '*' ? app.log.length : fromStation(app.log, o.station || app.station.call).length);
  const build = (x: WebOptions) => buildWebPage(app.log, app.station, x, new Date(), app.cty.entities, app.profiles.list.map((p) => p.station));
  $effect(() => localStorage.setItem(KEY, JSON.stringify(o)));

  // a prévia não leva a busca com o log inteiro (pesado); o arquivo salvo leva
  const preview = $derived(build({ ...o, search: o.search && app.log.length < 3000 }));
  const sizeKb = $derived(Math.round(new Blob([build(o)]).size / 1024));

  async function save() {
    const p = await app.saveText(t('Salvar página'), 'index.html', 'html', build(o));
    if (p) app.notify(t('Página salva em {0}. Envie o arquivo para o seu site (FTP ou painel da hospedagem).', p));
  }
</script>

<div class="tool">
  <div class="row">
    <label class="grow">{t('Título da página')}<input bind:value={o.title} placeholder={app.station.call} /></label>
    <label>{t('Últimos QSOs na página')}<input type="number" min="0" max={MAX_RECENT} style="width:90px" bind:value={o.recent} onchange={() => (o.recent = Math.min(MAX_RECENT, Math.max(0, Math.floor(Number(o.recent)) || 0)))} /></label>
    {#if owns.length}
      <label
        >{t('QSOs da estação')}<select bind:value={o.station}
          ><option value="">{app.station.call || '—'}</option>{#each owns as c (c)}<option value={c}>{c}</option>{/each}<option value="*">{t('Todas')}</option></select
        ></label
      >
    {/if}
    <label>{t('Idioma')}<select bind:value={o.lang}><option value="pt">Português</option><option value="en">English</option><option value="es">Español</option></select></label>
    <label class="ck"><input type="checkbox" bind:checked={o.search} /> {t('Busca "fizemos QSO?" com o log inteiro')}</label>
    <label class="ck"><input type="checkbox" bind:checked={o.hideTime} /> {t('Esconder a hora')}</label>
  </div>
  {#if o.search}<span class="hint">{t('Na prévia a busca fica parada; no arquivo salvo ela funciona.')}</span>{/if}
  <iframe class="scroll" title={t('Prévia')} sandbox="" srcdoc={preview}></iframe>
  <div class="row">
    <span class="hint grow">{t('Um arquivo só (index.html, {0} KB), sem nada externo. A busca procura só indicativo, data, banda e modo.', sizeKb)}</span>
    <button class="primary" onclick={save} disabled={!count}>{t('Salvar index.html')}</button>
  </div>
</div>

<style>
  iframe {
    width: 100%;
    border: 1px solid var(--line);
  }
</style>
