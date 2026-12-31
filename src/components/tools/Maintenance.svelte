<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { app, fmtSize } from '../../lib/app.svelte';
  import { lookup } from '../../lib/net.svelte';
  import { lotwActivity } from '../../lib/lotwact.svelte';
  import { prop } from '../../lib/propagation.svelte';
  import { refLists } from '../../lib/reflists.svelte';
  import { REF_SOURCES, type RefListId } from '../../lib/reflists';
  import { tools } from '../../lib/tools.svelte';
  import type { DbCheck } from '../../lib/store';

  /** Manutenção do log e atualização das listas baixadas da internet, tudo num lugar. */
  const REFS: RefListId[] = ['pota', 'sota', 'wwff', 'iota'];
  const dmy = (d: string | undefined) => (d ? d.split('-').reverse().join('/') : '');

  let all = $state(false);
  let solarBusy = $state(false);
  let dbBusy = $state(false);
  let dbResult = $state<DbCheck | undefined>(undefined);
  let cacheMsg = $state('');

  const busy = $derived(all || app.ctyUpdating || lotwActivity.busy || !!refLists.busy || solarBusy);

  async function solar() {
    solarBusy = true;
    try {
      await prop.refresh();
    } finally {
      solarBusy = false;
    }
  }

  /** Uma de cada vez, para não pesar na internet nem nos sites. */
  async function updateAll() {
    all = true;
    try {
      await app.updateCty();
      await lotwActivity.download();
      for (const id of REFS) await refLists.download(id);
      await solar();
    } finally {
      all = false;
    }
  }

  async function maintain() {
    dbBusy = true;
    dbResult = undefined;
    try {
      dbResult = await app.maintainDb();
    } finally {
      dbBusy = false;
    }
  }

  function clearCache() {
    const n = lookup.clearCache();
    cacheMsg = t('{0} fichas esquecidas. A próxima consulta busca tudo de novo.', n);
  }

  function open(id: 'qsomgr' | 'check') {
    tools.run(id);
  }
</script>

<div class="manut">
  <section>
    <div class="head">
      <h4>{t('Listas da internet')}</h4>
      <button onclick={updateAll} disabled={busy}>{all ? t('Atualizando…') : t('Atualizar tudo')}</button>
    </div>
    <table>
      <thead>
        <tr><th>{t('Lista')}</th><th>{t('Para quê')}</th><th>{t('Itens')}</th><th>{t('Atualizada em')}</th><th></th></tr>
      </thead>
      <tbody>
        <tr>
          <td><b>Big CTY</b></td>
          <td class="what">{t('países, prefixos e zonas')}</td>
          <td class="n">{app.cty.size.toLocaleString(LOCALE)}</td>
          <td>{dmy(app.ctyDate)}</td>
          <td><button class="ghost" disabled={busy} onclick={() => app.updateCty()}>{app.ctyUpdating ? t('Baixando…') : t('Atualizar')}</button></td>
        </tr>
        <tr>
          <td><b>LoTW</b></td>
          <td class="what">{t('quem usa o LoTW e quando enviou por último')}</td>
          <td class="n">{lotwActivity.meta ? lotwActivity.meta.count.toLocaleString(LOCALE) : '—'}</td>
          <td>{lotwActivity.meta ? dmy(lotwActivity.meta.date) : t('nunca')}</td>
          <td><button class="ghost" disabled={busy} onclick={() => lotwActivity.download()}>{lotwActivity.busy ? t('Baixando…') : lotwActivity.meta ? t('Atualizar') : t('Baixar')}</button></td>
        </tr>
        {#each REFS as id (id)}
          {@const m = refLists.meta[id]}
          <tr>
            <td><b>{REF_SOURCES[id].name}</b></td>
            <td class="what">{t('nomes das referências e as que faltam no diploma')}</td>
            <td class="n">{m ? m.count.toLocaleString(LOCALE) : '—'}</td>
            <td>{m ? dmy(m.date) : t('nunca')}</td>
            <td><button class="ghost" disabled={busy} onclick={() => refLists.download(id)}>{refLists.busy === id ? t('Baixando…') : m ? t('Atualizar') : t('Baixar')}</button></td>
          </tr>
        {/each}
        <tr>
          <td><b>{t('Dados solares')}</b></td>
          <td class="what">{t('SFI, A, K e condição das bandas (hamqsl.com)')}</td>
          <td class="n">{prop.solar?.sfi != null ? 'SFI ' + prop.solar.sfi : '—'}</td>
          <td>{prop.solar?.updated ?? (prop.solarError ? t('erro') : '')}</td>
          <td><button class="ghost" disabled={busy} onclick={solar}>{solarBusy ? t('Buscando…') : t('Recarregar')}</button></td>
        </tr>
      </tbody>
    </table>
    {#if lotwActivity.msg || refLists.msg}
      <p class="muted">{[lotwActivity.msg, refLists.msg].filter(Boolean).join(' · ')}</p>
    {/if}
    <p class="muted">{t('A lista do LoTW se atualiza sozinha a cada 7 dias depois da primeira vez. As outras ficam como estão até você atualizar.')}</p>
  </section>

  <section>
    <h4>{t('Manutenção do log')}</h4>
    <div class="item">
      <div>
        <b>{t('Conferir e compactar o banco')}</b>
        <p class="muted">{t('Faz um backup, confere se o arquivo do log está inteiro e, se estiver, compacta e otimiza. Pode levar alguns segundos em logs grandes.')}</p>
        {#if dbResult}
          {#if dbResult.ok}
            <p class="ok">{t('Arquivo inteiro. Tamanho: {0} → {1}', fmtSize(dbResult.before), fmtSize(dbResult.after))}</p>
          {:else}
            <p class="err">{t('O SQLite achou defeito no arquivo do log. Nada foi mexido; na aba Banco de dados, use Voltar um backup… se faltar QSO.')}</p>
            <pre>{dbResult.problems.join('\n')}</pre>
          {/if}
        {/if}
      </div>
      <button onclick={maintain} disabled={dbBusy}>{dbBusy ? t('Conferindo…') : t('Conferir e compactar')}</button>
    </div>
    <div class="item">
      <div>
        <b>{t('Limpar o cache das consultas')}</b>
        <p class="muted">{t('Esquece as fichas do QRZ.com/HamQTH já buscadas nesta sessão, para pegar dados novos (nome, grid, QSL via).')}</p>
        {#if cacheMsg}<p class="ok">{cacheMsg}</p>{/if}
      </div>
      <button class="ghost" onclick={clearCache}>{t('Limpar')}</button>
    </div>
    <div class="item">
      <div>
        <b>{t('Recalcular país e zonas dos QSOs')}</b>
        <p class="muted">{t('Depois de atualizar a Big CTY: no Gerenciador de QSOs, selecione os QSOs e use Recalcular país.')}</p>
      </div>
      <button class="ghost" onclick={() => open('qsomgr')}>{t('Abrir o Gerenciador')}</button>
    </div>
    <div class="item">
      <div>
        <b>{t('Conferir o log (repetidos e erros)')}</b>
        <p class="muted">{t('Acha QSOs repetidos e datas, frequências, indicativos e grids com cara de erro.')}</p>
      </div>
      <button class="ghost" onclick={() => open('check')}>{t('Abrir')}</button>
    </div>
    <p class="muted">{t('Estatísticas e diplomas não precisam ser reconstruídos: o Papa Yankee Logger calcula tudo na hora, a partir do log.')}</p>
  </section>
</div>

<style>
  .manut {
    display: flex;
    flex-direction: column;
    gap: 18px;
    overflow-y: auto;
    min-height: 0;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  h4 {
    margin: 0 0 8px;
    font-size: 13px;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: var(--muted);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th,
  td {
    text-align: left;
    padding: 5px 8px;
    border-bottom: 1px solid var(--line);
  }
  th {
    font-weight: 600;
    color: var(--muted);
    font-size: 12px;
  }
  .what {
    color: var(--muted);
  }
  .n {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  td:last-child {
    text-align: right;
    width: 1%;
    white-space: nowrap;
  }
  .item {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);
  }
  .item p {
    margin: 2px 0 0;
  }
  .item > button {
    flex: none;
  }
  .muted {
    color: var(--muted);
    font-size: 12px;
    margin: 6px 0 0;
  }
  .ok {
    color: var(--t-ok, #22c55e);
    font-size: 12px;
  }
  .err {
    color: var(--t-bad, #ef4444);
    font-size: 12px;
  }
  pre {
    font-size: 11px;
    max-height: 120px;
    overflow: auto;
    background: var(--panel-2);
    padding: 6px;
    border-radius: 4px;
  }
</style>
