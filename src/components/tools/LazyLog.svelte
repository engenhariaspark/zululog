<script lang="ts">
  import { showDate, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { BANDS, MODES } from '../../lib/bands';
  import { parseLazy } from '../../lib/lazylog';
  import { DupIndex } from '../../lib/adif';
  import { stationExtra } from '../../lib/station';
  import type { Qso } from '../../lib/types';
  import { ask } from '../../lib/ask.svelte';

  /** Digitar um log de papel depressa: o texto vira QSOs na hora, e só grava no fim. */
  const KEY = 'zululog.lazylog';
  let text = $state(localStorage.getItem(KEY) ?? '');
  let date = $state(new Date().toISOString().slice(0, 10));
  let band = $state(app.draft.band || '20m');
  let mode = $state(app.draft.mode || 'SSB');
  let busy = $state(false);
  $effect(() => localStorage.setItem(KEY, text));

  const res = $derived(parseLazy(text, { date, band, mode }));
  const seen = $derived(new DupIndex(app.log));
  const isDup = (q: Qso) => !!seen.find({ ...q, stationCall: app.station.call || undefined });
  const fresh = $derived(res.qsos.filter((q) => !isDup(q)));

  async function save() {
    if (!fresh.length || busy) return;
    // o que se confirma é o que se grava: a tela fica travada até o fim, e só sai do texto o que estava nele agora
    busy = true;
    try {
      await saveList(text, [...fresh], res.errors.length);
    } finally {
      busy = false;
    }
  }

  async function saveList(src: string, list: Qso[], bad: number) {
    if (bad && !(await ask(t('Há {0} linhas com erro, que ficam de fora. Gravar os outros {1} QSOs?', bad, list.length)))) return;
    // a lista inteira é de uma estação só, mesmo que o perfil mude durante a gravação
    const st = app.stationNow();
    try {
      let n = 0;
      for (const q of list) {
        const ok = await app.addQsoIfNew({
          ...q,
          stationCall: st.call || undefined,
          myGrid: st.grid || undefined,
          txPwr: st.txPwr || undefined,
          extra: { ...stationExtra(st), ...q.extra },
        });
        if (ok) n++;
      }
      // com linha errada o texto fica: as que entraram aparecem como "já no log" e não gravam de novo
      if (bad) app.notify(t('{0} QSOs gravados pelo LazyLog', n) + '. ' + t('{0} linhas com erro continuam no texto: corrija e grave de novo.', bad), 'erro');
      else {
        app.notify(t('{0} QSOs gravados pelo LazyLog', n));
        if (text === src) text = '';
      }
    } catch (e) {
      // os que já entraram saem da conta; o texto fica para tentar de novo
      app.notify(t('Não consegui gravar: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    }
  }
</script>

<div class="tool lazy">
  <div class="row">
    <label>{t('Data inicial')}<input type="date" bind:value={date} disabled={busy} /></label>
    <label
      >{t('Banda inicial')}<select bind:value={band} disabled={busy}>{#each BANDS as b (b.band)}<option>{b.band}</option>{/each}</select></label
    >
    <label
      >{t('Modo inicial')}<select bind:value={mode} disabled={busy}>{#each MODES as m (m.mode)}<option>{m.mode}</option>{/each}</select></label
    >
    <p class="hint grow">
      {t('Uma linha por QSO. Banda, modo, frequência, data e hora valem até mudar.')}
      <br /><code>40m cw</code> · <code>1305 py2abc 579 559</code> · <code>07 pu8xyz</code> {t('(só os minutos)')} · <code>7.074 ft8</code> ·
      <code>@{t('Nome')}</code> · <code>#GG66</code> {t('(grid)')} · <code>&lt;{t('comentário')}&gt;</code> · <code>date 2026-12-08</code> · <code>day +</code>
    </p>
  </div>

  <div class="cols">
    <!-- svelte-ignore a11y_autofocus -->
    <textarea class="mono" bind:value={text} readonly={busy} autofocus spellcheck="false" placeholder={'40m ssb\n1305 py2abc 57 59 @João\n07 pu8xyz\n12 lu1aaa 59 55 #GF05'}></textarea>
    <div class="scroll">
      <table class="grid">
        <thead><tr><th>{t('Data')}</th><th>UTC</th><th>{t('Indicativo')}</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>RST</th><th>{t('Nome')}</th><th>Grid</th><th></th></tr></thead>
        <tbody>
          {#each res.qsos as q, i (i)}
            {@const dup = isDup(q)}
            <tr class:dup>
              <td class="mono">{showDate(q.start)}</td>
              <td class="mono">{q.start.slice(11, 16)}</td>
              <td class="c">{q.call}</td>
              <td>{q.band}{q.freq ? ` · ${q.freq}` : ''}</td>
              <td>{q.mode}</td>
              <td class="mono">{q.rstSent}/{q.rstRcvd}</td>
              <td>{q.name ?? ''}</td>
              <td class="mono">{q.grid ?? ''}</td>
              <td class="hint">{dup ? t('já no log') : ''}{q.comment ? ' ' + q.comment : ''}</td>
            </tr>
          {/each}
        </tbody>
      </table>
      {#if res.errors.length}
        <div class="errs">
          {#each res.errors as e (e.line)}<div class="err">{t('Linha {0}: {1}', e.line, e.msg)} — <span class="mono">{e.text}</span></div>{/each}
        </div>
      {/if}
    </div>
  </div>

  <div class="row end">
    <span class="hint grow">{t('{0} QSOs prontos · {1} já estavam no log · {2} linhas com erro', fresh.length, res.qsos.length - fresh.length, res.errors.length)}</span>
    <button class="ghost" onclick={() => (text = '')} disabled={!text || busy}>{t('Limpar')}</button>
    <button class="primary" onclick={save} disabled={busy || !fresh.length}>{t('Gravar {0} QSOs no log', fresh.length)}</button>
  </div>
</div>

<style>
  .cols {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(320px, 0.8fr) minmax(0, 1.2fr);
    gap: 10px;
  }
  textarea {
    resize: none;
    height: 100%;
    font-size: 15px;
    line-height: 1.55;
  }
  tr.dup td {
    opacity: 0.5;
  }
  .errs {
    padding: 8px;
    font-size: 12px;
    border-top: 1px solid var(--line);
  }
  .end {
    align-items: center;
  }
  .hint {
    margin: 0;
  }
</style>
