<script lang="ts">
  /** Janela que abre depois de baixar confirmações: quais QSOs confirmaram agora. */
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { qsl } from '../lib/qslsync.svelte';
  import type { ConfTag } from '../lib/confreport';
  import type { Confirmation } from '../lib/qsl';
  import Modal from './Modal.svelte';

  const NAMES = { lotw: 'LoTW', eqsl: 'eQSL', qrz: 'QRZ.com' } as const;
  const TAG: Record<ConfTag, string> = { dxcc: t('PAÍS NOVO'), banda: t('banda nova'), modo: t('modo novo') };

  /** Na primeira busca vêm milhares de uma vez: montar tudo travaria a janela. */
  const MAX = 500;

  let onlyNew = $state(false);
  let showMissing = $state(false);

  const r = $derived(qsl.report);
  const rows = $derived(r ? (onlyNew && r.service !== 'eqsl' ? r.rows.filter((x) => x.tags.length) : r.rows) : []);
  const close = () => (qsl.report = null);
  const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(LOCALE, { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit' });

  const entityName = (c: Confirmation) => app.cty.entities.find((e) => e.dxcc === Number(c.fields.DXCC) && !e.waeOnly)?.name ?? (c.fields.COUNTRY || `DXCC ${c.fields.DXCC}`);
  const accept = (c: Confirmation) => qsl.acceptEntity(c).catch((e) => app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro'));

  function edit(id: number | undefined) {
    const q = app.log.find((x) => x.id === id);
    if (q) app.editing = q;
  }
</script>

{#if r}
  <Modal title={t('Confirmações recebidas — {0}', NAMES[r.service])} onclose={close} width="min(920px, 94vw)">
    <div class="sum">
      <span class="big"><b>{r.rows.length}</b> {r.rows.length === 1 ? t('QSO confirmado agora') : t('QSOs confirmados agora')}</span>
      {#if r.service !== 'eqsl'}
        <span class="pill dxcc" class:zero={!r.newDxcc}>{t('{0} países novos', r.newDxcc)}</span>
        <span class="pill banda" class:zero={!r.newBand}>{t('{0} bandas novas', r.newBand)}</span>
        <span class="pill modo" class:zero={!r.newMode}>{t('{0} modos novos', r.newMode)}</span>
      {:else}
        <span class="note">{t('O eQSL não vale para o DXCC: aqui não há marcação de país novo.')}</span>
      {/if}
    </div>

    {#if r.rows.length}
      {#if r.service !== 'eqsl'}
        <label class="ck"><input type="checkbox" bind:checked={onlyNew} /> {t('Só os que trouxeram algo novo')}</label>
      {/if}
      <div class="wrap">
        <table>
          <thead>
            <tr>
              <th>{t('Data')}</th><th>UTC</th><th>{t('Indicativo')}</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>{t('País')}</th><th>{t('Novo para o DXCC')}</th>
            </tr>
          </thead>
          <tbody>
            {#each rows.slice(0, MAX) as row (row.qso.id)}
              <tr class:hit={row.tags.includes('dxcc')} ondblclick={() => edit(row.qso.id)} title={t('Duplo clique abre o QSO')}>
                <td class="mono">{fmtDate(row.qso.start)}</td>
                <td class="mono">{row.qso.start.slice(11, 16)}</td>
                <td class="mono call">{row.qso.call}</td>
                <td class="mono">{row.qso.band}</td>
                <td class="mono">{row.qso.mode}</td>
                <td>{row.qso.country ?? ''}</td>
                <td>{#each row.tags as tg (tg)}<span class="tag {tg}">{TAG[tg]}</span>{/each}</td>
              </tr>
            {:else}
              <tr><td colspan="7" class="note">{t('Nenhum trouxe país, banda ou modo novo.')}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if rows.length > MAX}<p class="note">{t('Mostrando {0} de {1}.', MAX, rows.length)}</p>{/if}
    {/if}

    {#if r.missing.length}
      <div class="miss">
        <button class="ghost small" onclick={() => (showMissing = !showMissing)}
          >{showMissing ? t('Esconder') : r.missing.length === 1 ? t('1 confirmação sem QSO certo no log') : t('{0} confirmações sem QSO certo no log', r.missing.length)}</button
        >
        {#if showMissing}
          <p class="note">{t('O serviço confirmou, mas o Papa Yankee Logger não achou o QSO (indicativo, banda, modo e horário até 30 min). Confira se ele está no log com outro horário ou indicativo.')}</p>
          {#if r.missing.some((c) => c.ambiguous)}
            <p class="note">{t('“Dois QSOs possíveis”: há mais de um QSO no log que combina com a confirmação, e ela não diz o que os separa (horário, modo, país ou satélite). Veja qual é o certo e marque a confirmação nele (editar o QSO).')}</p>
          {/if}
          {#if r.missing.some((c) => c.conflict)}
            <p class="note">{t('“Confirmações que se contradizem”: o serviço mandou mais de uma para o mesmo QSO, com país, modo ou satélite diferentes. Não marquei nenhuma; veja no site qual é a certa.')}</p>
          {/if}
          {#if r.missing.some((c) => c.otherDxcc)}
            <p class="note">{t('País diferente: o serviço confirmou o contato em outro país, e o Papa Yankee Logger não confirmou o que está no log. Se o serviço tem razão, use o botão; se não, deixe como está.')}</p>
          {/if}
          <div class="wrap small">
            <table>
              <tbody>
                {#each r.missing.slice(0, MAX) as c, i (i)}
                  <tr>
                    <td class="mono">{fmtDate(c.start)}</td>
                    <td class="mono">{c.start.slice(11, 16)}</td>
                    <td class="mono call">{c.call}</td>
                    <td class="mono">{c.band}</td>
                    <td class="mono">{c.submode || c.mode}</td>
                    <td>{[c.ambiguous ? t('Dois QSOs possíveis') : '', c.conflict ? t('Confirmações que se contradizem') : '', c.sat !== undefined ? `${t('Satélite')} ${c.sat}`.trim() : '', c.own && c.own !== app.station.call.trim().toUpperCase() ? t('seu indicativo: {0}', c.own) : '', c.otherMode ? t('no log está como {0}', c.otherMode) : '', c.otherDxcc ? t('no log está como {0}', c.otherDxcc.country || `DXCC ${c.otherDxcc.dxcc}`) : ''].filter(Boolean).join(' · ')}
                      {#if c.otherDxcc}<button class="ghost small" onclick={() => accept(c)}>{t('Usar {0} e confirmar', entityName(c))}</button>{/if}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if r.missing.length > MAX}<p class="note">{t('Mostrando {0} de {1}.', MAX, r.missing.length)}</p>{/if}
        {/if}
      </div>
    {/if}

    {#snippet footer()}
      <span class="sp"></span>
      <button class="primary" onclick={close}>{t('Fechar')}</button>
    {/snippet}
  </Modal>
{/if}

<style>
  .sum {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .big {
    font-size: 15px;
    margin-right: 8px;
  }
  .big b {
    font-size: 22px;
    color: var(--accent);
  }
  .pill {
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid currentColor;
  }
  .pill.zero {
    opacity: 0.4;
  }
  .dxcc {
    color: var(--t-warn, #f5b942);
  }
  .banda {
    color: var(--t-ok, #4cc38a);
  }
  .modo {
    color: var(--t-info, #6cb6ff);
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    font-size: 13px;
  }
  .ck input {
    width: auto;
  }
  .wrap {
    max-height: 52vh;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .wrap.small {
    max-height: 24vh;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--panel, #0f1e33);
    text-align: left;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    padding: 6px 8px;
  }
  td {
    padding: 4px 8px;
    border-top: 1px solid var(--line);
  }
  tbody tr {
    cursor: default;
  }
  tr.hit td {
    background: #f5b94214;
  }
  .call {
    font-weight: 700;
    color: var(--accent);
  }
  .tag {
    display: inline-block;
    margin-right: 4px;
    padding: 1px 7px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 700;
    background: currentColor;
  }
  .tag.dxcc {
    background: #f5b942;
    color: #1a1200;
  }
  .tag.banda {
    background: #4cc38a;
    color: #04170d;
  }
  .tag.modo {
    background: #6cb6ff;
    color: #021426;
  }
  .note {
    margin: 4px 0;
    color: var(--muted);
    font-size: 12px;
  }
  .miss {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: flex-start;
  }
  .sp {
    flex: 1;
  }
</style>
