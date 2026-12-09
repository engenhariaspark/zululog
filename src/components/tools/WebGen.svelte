<script lang="ts">
  import { lang, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { buildWebPage, type WebOptions } from '../../lib/webpage';
  import { saveTextFile } from '../../lib/fileio';

  /** Gera um index.html para o site da estação: números, bandas, modos, últimos QSOs e a busca "fizemos QSO?". */
  const KEY = 'zululog.web';
  let o = $state<WebOptions>({
    title: '',
    recent: 50,
    search: true,
    hideTime: false,
    lang: lang === 'pt' ? 'pt' : 'en',
    ...JSON.parse(localStorage.getItem(KEY) ?? '{}'),
  });
  $effect(() => localStorage.setItem(KEY, JSON.stringify(o)));

  // a prévia não leva a busca com o log inteiro (pesado); o arquivo salvo leva
  const preview = $derived(buildWebPage(app.log, app.station, { ...o, search: o.search && app.log.length < 3000 }));
  const sizeKb = $derived(Math.round(new Blob([buildWebPage(app.log, app.station, o)]).size / 1024));

  async function save() {
    const p = await saveTextFile(t('Salvar página'), 'index.html', 'html', buildWebPage(app.log, app.station, o));
    if (p) app.notify(t('Página salva em {0}. Envie o arquivo para o seu site (FTP ou painel da hospedagem).', p));
  }
</script>

<div class="tool">
  <div class="row">
    <label class="grow">{t('Título da página')}<input bind:value={o.title} placeholder={app.station.call} /></label>
    <label>{t('Últimos QSOs na página')}<input type="number" min="0" max="1000" style="width:90px" bind:value={o.recent} /></label>
    <label>{t('Idioma')}<select bind:value={o.lang}><option value="pt">Português</option><option value="en">English</option></select></label>
    <label class="ck"><input type="checkbox" bind:checked={o.search} /> {t('Busca "fizemos QSO?" com o log inteiro')}</label>
    <label class="ck"><input type="checkbox" bind:checked={o.hideTime} /> {t('Esconder a hora')}</label>
  </div>
  <iframe class="scroll" title={t('Prévia')} srcdoc={preview}></iframe>
  <div class="row">
    <span class="hint grow">{t('Um arquivo só (index.html, {0} KB), sem nada externo. A busca procura só indicativo, data, banda e modo.', sizeKb)}</span>
    <button class="primary" onclick={save} disabled={!app.log.length}>{t('Salvar index.html')}</button>
  </div>
</div>

<style>
  iframe {
    width: 100%;
    border: 1px solid var(--line);
  }
</style>
