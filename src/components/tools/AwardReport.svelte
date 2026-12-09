<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { MATRIX_BANDS, modeGroup } from '../../lib/bands';
  import { AWARDS, type AwardId, type ConfirmBy } from '../../lib/awards';
  import { awardReport, awardReportCsv, awardReportHtml } from '../../lib/reports';
  import { printHtml } from '../../lib/qslprint';
  import { saveTextFile } from '../../lib/fileio';

  /**
   * Relatório de diploma: a lista que se manda para pedir o diploma (ou conferir antes),
   * com o QSO que comprova cada item e por onde foi confirmado.
   */
  let id = $state<AwardId>('dxcc');
  let by = $state<ConfirmBy>({ ...AWARDS[0].confirm });
  let onlyConf = $state(true);
  let band = $state('');
  let group = $state<'' | 'PHONE' | 'CW' | 'DIGI'>('');
  function pick(a: AwardId) {
    id = a;
    by = { ...AWARDS.find((x) => x.id === a)!.confirm };
  }

  const rows = $derived(awardReport(id, app.log, by, onlyConf, band, group ? (q) => modeGroup(q.mode) === group : undefined));
  const conf = $derived(rows.filter((r) => r.confirmed).length);
  const name = $derived(AWARDS.find((a) => a.id === id)!.name);
  const subtitle = $derived(
    [band || t('todas as bandas'), group ? { PHONE: t('fonia'), CW: 'CW', DIGI: t('digitais') }[group] : t('todos os modos'), onlyConf ? t('só confirmados') : t('trabalhados e confirmados')].join(' · '),
  );

  async function csv() {
    const f = `${name}-${app.station.call || 'zululog'}-${new Date().toISOString().slice(0, 10)}.csv`.replace(/[\\/]/g, '-');
    const p = await saveTextFile(t('Salvar relatório'), f, 'csv', awardReportCsv(rows));
    if (p) app.notify(t('Relatório salvo em {0}', p));
  }
</script>

<div class="tool">
  <div class="row">
    <div class="tabs">
      {#each AWARDS as a (a.id)}<button class="small" class:primary={id === a.id} onclick={() => pick(a.id)}>{a.name}</button>{/each}
    </div>
    <label
      >{t('Banda')}<select bind:value={band}
        ><option value="">{t('Todas')}</option>{#each MATRIX_BANDS as b (b)}<option>{b}</option>{/each}</select
      ></label
    >
    <label
      >{t('Modo')}<select bind:value={group}
        ><option value="">{t('Todos')}</option><option value="PHONE">{t('Fonia')}</option><option value="CW">CW</option><option value="DIGI">{t('Digitais')}</option></select
      ></label
    >
    <span class="hint">{t('Vale:')}</span>
    <label class="ck"><input type="checkbox" bind:checked={by.lotw} /> LoTW</label>
    <label class="ck"><input type="checkbox" bind:checked={by.qsl} /> QSL</label>
    <label class="ck"><input type="checkbox" bind:checked={by.eqsl} /> eQSL</label>
    <label class="ck"><input type="checkbox" bind:checked={onlyConf} /> {t('Só confirmados')}</label>
  </div>

  <div class="scroll">
    <table class="grid">
      <thead><tr><th>#</th><th>{t('Item')}</th><th>{t('Código')}</th><th>{t('Indicativo')}</th><th>{t('Data')}</th><th>UTC</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>{t('Confirmação')}</th></tr></thead>
      <tbody>
        {#each rows as r, i (r.key)}
          <tr>
            <td class="hint">{i + 1}</td>
            <td>{r.label}</td>
            <td class="mono">{r.key}</td>
            <td class="c">{r.qso.call}</td>
            <td class="mono">{r.qso.start.slice(0, 10)}</td>
            <td class="mono">{r.qso.start.slice(11, 16)}</td>
            <td>{r.qso.band}</td>
            <td>{r.qso.mode}</td>
            <td class:ok={r.confirmed}>{r.confirmed ? r.via : '—'}</td>
          </tr>
        {:else}
          <tr><td colspan="9" class="hint" style="padding:14px">{t('Nada para este diploma com esses filtros.')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="row">
    <span class="hint grow">{t('{0}: {1} itens · {2} confirmados', name, rows.length.toLocaleString(LOCALE), conf)}</span>
    <button disabled={!rows.length} onclick={csv}>{t('Salvar CSV (Excel)')}</button>
    <button class="primary" disabled={!rows.length} onclick={() => printHtml(awardReportHtml(id, rows, app.station, subtitle), t('ZuluLog — Relatório de diploma'))}>{t('Imprimir / PDF')}</button>
  </div>
</div>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    align-self: center;
  }
</style>
