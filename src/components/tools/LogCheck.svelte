<script lang="ts">
  import { LOCALE, showDate, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { ask } from '../../lib/ask.svelte';
  import { ISSUE_LABEL, stillDups, checkLog, countByKind, bandFix, bandFixCount, type IssueKind } from '../../lib/logcheck';
  import type { Qso } from '../../lib/types';
  import { fmtMhz } from '../../lib/bands';

  /** Conferir o log: repetidos e QSOs com cara de erro, com a correção de cada tipo. */
  let minutes = $state(10);
  const issues = $derived(checkLog(app.log, { dupMinutes: Math.max(1, Number(minutes) || 10) }));
  const counts = $derived(countByKind(issues));
  const KINDS = Object.keys(ISSUE_LABEL) as IssueKind[];
  let kind = $state<IssueKind>('dup');
  const rows = $derived(issues.filter((i) => i.kind === kind));
  const shown = $derived(rows.slice(0, 1000));
  let busy = $state(false);

  const HELP: Record<IssueKind, string> = {
    dup: t('Mesmo indicativo, banda, modo e satélite a poucos minutos do primeiro (acontece ao importar o mesmo ADIF duas vezes). De cada grupo fica o mais confirmado; na dúvida, ficam os dois.'),
    freq: t('A frequência gravada não cai na banda do QSO. Em geral a banda está certa e a frequência veio errada do rádio, ou o contrário. A banda que não existe (ex.: "2OM", com a letra O) também aparece aqui.'),
    future: t('A data ou a hora é depois de agora: relógio do PC errado no dia do QSO ou data digitada errada.'),
    old: t('Data vazia ou muito antiga: erro de importação.'),
    call: t('O indicativo não tem cara de indicativo (falta o número, tem espaço ou letra demais).'),
    grid: t('O grid não está no formato Maidenhead (ex.: GI75 ou GI75os).'),
    end: t('A hora do fim é antes da hora do início.'),
    country: t('O QSO não tem país: use "Recalcular país" para achar pela base de países.'),
  };

  const fmt = (q: Qso) => `${showDate(q.start)} ${q.start.slice(11, 16)}`;

  async function deleteDups() {
    const ms = Math.max(1, Number(minutes) || 10) * 60_000;
    const extra = rows.filter((i) => !i.keep).map((i) => i.qso);
    if (!extra.length) return;
    if (!(await ask(t('Apagar {0} QSOs repetidos e deixar o mais confirmado de cada grupo? Vão para a lixeira, e antes é feito um backup.', extra.length), true))) return;
    busy = true;
    try {
      await app.deleteMany(extra, (log) => stillDups(log, extra, ms));
    } finally {
      busy = false;
    }
  }

  async function fixBands() {
    const seen = rows.map((i) => i.qso);
    let fix = bandFixCount(seen, app.log);
    const asked = fix.total;
    for (;;) {
      const { total, marked } = fix;
      if (!total) return;
      const warn = marked ? ' ' + t('{0} deles já foram enviados ou confirmados, e essas marcas continuam: confira depois.', marked) : '';
      if (!(await ask(t('Trocar a banda de {0} QSOs pela banda da frequência gravada?', total) + warn))) return;
      // o log pode ter mudado com a pergunta aberta (envio automático, por exemplo): refaz, e avisa se há marca nova
      fix = bandFixCount(seen, app.log);
      if (fix.marked <= marked) break;
    }
    busy = true;
    try {
      const n = (await app.changeMany(seen, bandFix)).done.length;
      app.notify(t('{0} QSOs corrigidos', n) + (n < asked ? ' · ' + t('{0} mudaram enquanto isso e ficaram como estão', asked - n) : ''));
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      busy = false;
    }
  }

  async function fixCountries() {
    busy = true;
    try {
      const { done } = await app.changeMany(rows.map((i) => i.qso), (cur) => app.refreshEntity(cur));
      if (!done.length) return app.notify(t('A base de países não reconheceu nenhum desses indicativos.'), 'erro');
      app.notify(t('{0} QSOs corrigidos', done.length));
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      busy = false;
    }
  }

  async function del(q: Qso) {
    if (!(await ask(t('Excluir o QSO com {0} de {1}? Vai para a lixeira.', q.call, fmt(q)), true))) return;
    try {
      await app.deleteQso(q);
    } catch (e) {
      app.notify(t('Não consegui excluir: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    }
  }
</script>

<div class="tool">
  <div class="row kinds">
    {#each KINDS as k (k)}
      <button class="small" class:primary={kind === k} class:zero={!counts[k]} onclick={() => (kind = k)}>
        {ISSUE_LABEL[k]} <b class="mono">{counts[k].toLocaleString(LOCALE)}</b>
      </button>
    {/each}
  </div>

  <div class="row">
    <span class="hint grow">{HELP[kind]}</span>
    {#if kind === 'dup'}
      <label>{t('Minutos')}<input type="number" min="1" max="120" style="width:70px" bind:value={minutes} /></label>
      <button class="danger" disabled={busy || !rows.some((i) => !i.keep)} onclick={deleteDups}>{t('Apagar os repetidos ({0})', rows.filter((i) => !i.keep).length)}</button>
    {:else if kind === 'freq'}
      <button disabled={busy || !rows.length} onclick={fixBands}>{t('Corrigir a banda pela frequência')}</button>
    {:else if kind === 'country'}
      <button disabled={busy || !rows.length} onclick={fixCountries}>{t('Recalcular país')}</button>
    {/if}
  </div>

  <div class="scroll">
    <table class="grid">
      <thead>
        <tr>{#if kind === 'dup'}<th>{t('Grupo')}</th>{/if}<th>{t('Data / UTC')}</th><th>{t('Indicativo')}</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>MHz</th><th>{t('País')}</th><th>QSL</th><th>{t('Problema')}</th><th></th></tr>
      </thead>
      <tbody>
        {#each shown as i, n (n)}
          <tr class:keep={i.keep} class:first={kind === 'dup' && i.keep}>
            {#if kind === 'dup'}<td class="mono">{i.group}</td>{/if}
            <td class="mono">{fmt(i.qso)}</td>
            <td class="c">{i.qso.call}</td>
            <td>{i.qso.band}</td>
            <td>{i.qso.mode}</td>
            <td class="mono">{fmtMhz(i.qso.freq)}</td>
            <td>{i.qso.country ?? ''}</td>
            <td class="mono">{[i.qso.lotwRcvd === 'Y' ? 'L' : '', i.qso.qslRcvd === 'Y' ? 'Q' : '', i.qso.eqslRcvd === 'Y' ? 'E' : ''].join('') || '—'}</td>
            <td class:ok={i.keep}>{i.why}</td>
            <td class="act">
              <button class="ghost small" onclick={() => (app.editing = { ...i.qso })}>{t('Editar')}</button>
              <button class="ghost small" onclick={() => del(i.qso)} title={t('Excluir')}>✕</button>
            </td>
          </tr>
        {:else}
          <tr><td colspan="10" class="hint" style="padding:14px">{t('Nada deste tipo no log. ✔')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="row"><span class="hint">{t('{0} QSOs no log · {1} avisos ao todo', app.log.length.toLocaleString(LOCALE), issues.length.toLocaleString(LOCALE))}{#if rows.length > shown.length} · {t('a tabela mostra os {0} primeiros', shown.length)}{/if}</span></div>
</div>

<style>
  .kinds {
    flex-wrap: wrap;
  }
  .kinds button.zero {
    opacity: 0.55;
  }
  tr.first td {
    border-top: 1px solid var(--line);
  }
  .act {
    white-space: nowrap;
  }
</style>
