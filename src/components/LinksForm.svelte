<script lang="ts">
  import { t } from '../lib/i18n';
  import { links } from '../lib/links.svelte';
  import type { LinkSettings } from '../lib/linkcfg';
  import { isTauri } from '../lib/store';

  /** Ligação com N1MM, FLDigi, JS8Call, repasse dos QSOs e programas que abrem junto. */
  let { k }: { k: LinkSettings } = $props();

  async function pick(i: number) {
    if (!isTauri()) return;
    const { open } = await import('@tauri-apps/plugin-dialog');
    const f = await open({ multiple: false, filters: [{ name: t('Programa'), extensions: ['exe', 'bat', 'cmd', 'lnk'] }] });
    if (typeof f === 'string') {
      k.programs[i].path = f;
      if (!k.programs[i].name) k.programs[i].name = (f.split(/[\\/]/).pop() ?? '').replace(/\.(exe|bat|cmd|lnk)$/i, '');
    }
  }
  function add() {
    k.programs.push({ name: '', path: '', args: '', auto: true });
  }
</script>

<h4>{t('Receber QSOs de outros programas')}</h4>
<div class="row">
  <label class="ck"><input type="checkbox" bind:checked={k.n1mm} /> {t('N1MM Logger+ e FLDigi')}</label>
  <label class="port">{t('Porta UDP')} <input class="mono" type="number" bind:value={k.n1mmPort} /></label>
</div>
<p class="note">
  {t('No N1MM: Config → Configure Ports… → Broadcast Data: marque')} <b>Contact</b> {t('e coloque')} <span class="mono">127.0.0.1:{k.n1mmPort}</span>.
  {t('No FLDigi: Configure → Logging → N1MM: marque')} <b>{t('Enable UDP')}</b>, {t('endereço')} <span class="mono">127.0.0.1</span> {t('porta')} <span class="mono">{k.n1mmPort}</span>.
  {t('Cada QSO gravado lá entra no Papa Yankee Logger na hora (o QSO repetido não entra de novo).')}
</p>
<div class="row">
  <label class="ck"><input type="checkbox" bind:checked={k.js8} /> JS8Call</label>
  <label class="port">{t('Porta UDP')} <input class="mono" type="number" bind:value={k.js8Port} /></label>
</div>
<p class="note">{t('No JS8Call: File → Settings → Reporting: marque')} <b>{t('Enable UDP Server API')}</b>, {t('endereço')} <span class="mono">127.0.0.1</span> {t('porta')} <span class="mono">{k.js8Port}</span>.</p>
<label class="ck"><input type="checkbox" bind:checked={k.lan} /> {t('Aceitar também de outro micro da rede (programa em outro PC)')}</label>
<p class="note">{t('Desligado, só vale o que vem deste PC: ninguém da rede consegue pôr QSO no seu log.')}</p>
{#each links.errors as e}<p class="error">✖ {e}</p>{/each}

<h4>{t('Seguir o FLDigi')}</h4>
<div class="row">
  <label class="ck"><input type="checkbox" bind:checked={k.fldigi} /> {t('Trazer indicativo, frequência e modo da tela do FLDigi')}</label>
  <label class="port">{t('Porta')} <input class="mono" type="number" bind:value={k.fldigiPort} /></label>
</div>
<p class="note">
  {t('O FLDigi já deixa a porta 7362 aberta (XML-RPC). O indicativo que você clicar lá aparece no QSO do Papa Yankee Logger. A frequência só vem do FLDigi quando o Papa Yankee Logger não está ligado no rádio.')}
  {#if links.cfg.fldigi}<br />{links.fldigi.ok ? t('✔ FLDigi respondendo') + (links.fldigi.modem ? ` (${links.fldigi.modem})` : '') : links.fldigi.error ? '✖ ' + links.fldigi.error : ''}{/if}
</p>

<h4>{t('Mandar cada QSO para outro programa')}</h4>
<div class="row">
  <label class="ck"><input type="checkbox" bind:checked={k.forward} /> {t('Repassar o QSO gravado')}</label>
  <label class="host">{t('Endereço')} <input class="mono" bind:value={k.fwdHost} /></label>
  <label class="port">{t('Porta UDP')} <input class="mono" type="number" bind:value={k.fwdPort} /></label>
</div>
<p class="note">{t('Vai no formato do WSJT-X (Logged ADIF), que o GridTracker, o JTAlert e outros entendem. No outro programa, abra uma escuta UDP nessa mesma porta. Não use a porta em que o Papa Yankee Logger escuta o WSJT-X (2237), senão o QSO volta para o próprio Papa Yankee Logger.')}</p>

<h4>{t('Abrir programas junto com o Papa Yankee Logger')}</h4>
{#each k.programs as p, i}
  <div class="prog">
    <input type="checkbox" bind:checked={p.auto} title={t('Abrir junto com o Papa Yankee Logger')} />
    <input class="name" placeholder={t('Nome')} bind:value={p.name} />
    <input class="mono path" placeholder={t('C:\\…\\programa.exe')} bind:value={p.path} />
    <button class="ghost" onclick={() => pick(i)}>{t('Procurar…')}</button>
    <input class="mono args" placeholder={t('parâmetros')} bind:value={p.args} />
    <button class="ghost" onclick={() => k.programs.splice(i, 1)} title={t('Tirar da lista')}>✕</button>
  </div>
{/each}
<div class="acts">
  <button class="ghost" onclick={add}>+ {t('Programa')}</button>
  {#if k.programs.length}<button class="ghost" onclick={() => links.launchAll(true)}>{t('Abrir todos agora')}</button>{/if}
</div>
<p class="note">{t('Ex.: WSJT-X, JS8Call, FLDigi, PstRotator, TQSL. Se o programa já estiver aberto, não abre de novo. Os marcados abrem sozinhos quando o Papa Yankee Logger abre.')}</p>

<style>
  h4 {
    margin: 10px 0 4px;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    padding-bottom: 7px;
  }
  .ck input {
    width: auto;
  }
  .row {
    align-items: flex-end;
  }
  .row,
  .prog,
  .acts {
    display: flex;
    gap: 10px;
    align-items: center;
  }
  .row .ck {
    flex: 1;
  }
  .port {
    width: 110px;
  }
  .host {
    width: 150px;
  }
  .prog {
    gap: 6px;
    margin: 4px 0;
  }
  .prog input[type='checkbox'] {
    width: auto;
  }
  .prog .name {
    width: 110px;
  }
  .prog .path {
    flex: 1;
  }
  .prog .args {
    width: 110px;
  }
  .error {
    color: var(--bad, #ef4444);
    margin: 2px 0;
  }
</style>
