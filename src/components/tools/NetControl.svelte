<script lang="ts">
  import { t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { MODES } from '../../lib/bands';
  import { net, type CheckStatus } from '../../lib/netctl.svelte';
  import { ask } from '../../lib/ask.svelte';
  import { esc, page } from '../../lib/qslprint';

  /** Rodada: quem entrou, na ordem; quem está com a palavra; no fim, tudo vai para o log. */
  let call = $state('');
  let note = $state('');
  let input: HTMLInputElement;

  function add(e?: Event) {
    e?.preventDefault();
    net.add(call, note);
    call = '';
    note = '';
    input?.focus();
  }

  const STATUS: Record<CheckStatus, string> = { espera: t('Na fila'), vez: t('Com a palavra'), falou: t('Já falou'), saiu: t('Saiu') };
  const counts = $derived({
    total: net.list.length,
    fila: net.list.filter((c) => c.status === 'espera').length,
    falou: net.list.filter((c) => c.status === 'falou').length,
    pend: net.list.filter((c) => !c.logged).length,
  });
  const now = $derived(net.list.find((c) => c.status === 'vez'));

  async function logAll() {
    if (!counts.pend) return;
    if (!(await ask(t('Gravar {0} QSOs da rodada no log?', counts.pend)))) return;
    try {
      const n = await net.logAll();
      app.notify(t('{0} QSOs da rodada gravados', n));
    } catch (e) {
      app.notify(t('A gravação da rodada parou ({0}). Quem já entrou está marcado; grave de novo os que faltam.', e instanceof Error ? e.message : String(e)), 'erro');
    }
  }
  async function clear() {
    if (counts.pend && !(await ask(t('{0} participantes ainda não foram para o log. Começar uma rodada nova mesmo assim?', counts.pend), true))) return;
    net.clear();
  }

  function print() {
    const rows = net.list
      .map((c, i) => `<tr><td>${i + 1}</td><td>${c.time.slice(11, 16)}</td><td><b>${esc(c.call)}</b></td><td>${esc(c.name)}</td><td>${esc(c.qth)}</td><td>${esc(STATUS[c.status])}</td><td>${esc(c.note)}</td></tr>`)
      .join('');
    void app.print(
      page(
        `@page{size:210mm 297mm;margin:12mm}body{font-family:Arial,sans-serif}h1{font-size:15pt;margin:0}p{margin:1mm 0 4mm;font-size:9pt}
        table{border-collapse:collapse;width:100%;font-size:9pt}th{text-align:left;background:#eee;font-size:7.5pt}td,th{padding:1mm 1.5mm;border-bottom:0.2mm solid #ccc}`,
        `<h1>NET ${esc(net.info.name)} — ${esc(net.info.station?.call || app.station.call)}</h1><p>${esc(net.info.freq)} MHz · ${esc(net.info.mode)} · ${net.info.started.slice(0, 10)} ${net.info.started.slice(11, 16)}Z · ${esc(t('{0} participantes', net.list.length))}</p>` +
          `<table><tr><th>#</th><th>UTC</th><th>${esc(t('INDICATIVO'))}</th><th>${esc(t('NOME'))}</th><th>QTH</th><th>${esc(t('SITUAÇÃO'))}</th><th>${esc(t('OBS.'))}</th></tr>${rows}</table>`,
      ),
      t('Papa Yankee Logger — Rodada'),
    );
  }
</script>

<div class="tool">
  <div class="row">
    <label class="grow">{t('Nome da rodada')}<input bind:value={net.info.name} onchange={() => net.persist()} placeholder={t('Rodada dos amigos do 40 m')} /></label>
    <label>{t('Frequência (MHz)')}<input class="mono" style="width:110px" bind:value={net.info.freq} onchange={() => net.persist()} placeholder={app.draft.freq || '7.090'} /></label>
    <label
      >{t('Modo')}<select bind:value={net.info.mode} onchange={() => net.persist()}>{#each MODES as m (m.mode)}<option>{m.mode}</option>{/each}</select></label
    >
    <span class="hint">{net.info.started ? t('Começou {0}Z', net.info.started.slice(11, 16)) : t('Começa no primeiro check-in')}</span>
  </div>

  <div class="cols">
    <div class="left">
      <form class="row" onsubmit={add}>
        <!-- svelte-ignore a11y_autofocus -->
        <label class="grow">{t('Indicativo (Enter)')}<input bind:this={input} class="mono big" bind:value={call} autofocus oninput={() => (call = call.toUpperCase())} /></label>
        <label class="grow">{t('Observação')}<input bind:value={note} /></label>
        <button class="primary" type="submit" disabled={!call.trim()}>{t('Entrar')}</button>
      </form>
      <div class="now">
        <span class="hint">{t('Com a palavra')}</span>
        <b class="mono">{now?.call ?? '—'}</b>
        <span>{now ? [now.name, now.qth].filter(Boolean).join(' · ') : ''}</span>
        <button class="primary" onclick={() => net.next()} disabled={!counts.fila && !now}>{t('Próximo ▶')}</button>
      </div>
      <div class="stats hint">
        {t('{0} participantes · {1} na fila · {2} já falaram · {3} fora do log', counts.total, counts.fila, counts.falou, counts.pend)}
      </div>
      <div class="row">
        <button onclick={logAll} disabled={!counts.pend}>{t('Gravar {0} no log', counts.pend)}</button>
        <button onclick={print} disabled={!counts.total}>{t('Imprimir lista')}</button>
        <button class="danger" onclick={clear} disabled={!counts.total}>{t('Nova rodada')}</button>
      </div>
    </div>

    <div class="scroll">
      <table class="grid">
        <thead><tr><th>#</th><th>UTC</th><th>{t('Indicativo')}</th><th>{t('Nome')}</th><th>QTH</th><th>{t('Situação')}</th><th>{t('Obs.')}</th><th></th></tr></thead>
        <tbody>
          {#each net.list as c, i (c.id)}
            <tr class={c.status}>
              <td class="hint">{i + 1}</td>
              <td class="mono">{c.time.slice(11, 16)}</td>
              <td class="c">{c.call}{c.logged ? ' ✓' : ''}</td>
              <td><input class="cell" bind:value={c.name} onchange={() => net.persist()} /></td>
              <td><input class="cell" bind:value={c.qth} onchange={() => net.persist()} /></td>
              <td>
                <select class="cell" value={c.status} onchange={(e) => net.set(c.id, e.currentTarget.value as CheckStatus)}>
                  {#each Object.entries(STATUS) as [k, l] (k)}<option value={k}>{l}</option>{/each}
                </select>
              </td>
              <td><input class="cell" bind:value={c.note} onchange={() => net.persist()} /></td>
              <td class="btns">
                <button class="ghost small" onclick={() => net.move(c.id, -1)} title={t('Subir')}>▲</button>
                <button class="ghost small" onclick={() => net.move(c.id, 1)} title={t('Descer')}>▼</button>
                <button class="ghost small" onclick={() => net.remove(c.id)} title={t('Tirar da lista')}>✕</button>
              </td>
            </tr>
          {:else}
            <tr><td colspan="8" class="hint" style="padding:14px">{t('Digite o indicativo de quem entra na rodada e aperte Enter.')}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
</div>

<style>
  .cols {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 340px minmax(0, 1fr);
    gap: 12px;
  }
  .left {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .big {
    font-size: 20px;
    font-weight: 700;
  }
  .now {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 12px;
    border: 1px solid var(--line-2);
    border-radius: 8px;
    background: var(--s-in, #0b1626);
  }
  .now b {
    font-size: 30px;
    color: var(--t-ok, #4ade80);
  }
  .cell {
    padding: 2px 5px;
    font-size: 12.5px;
    border-color: transparent;
    background: transparent;
  }
  .cell:hover,
  .cell:focus {
    border-color: var(--line-2);
    background: var(--s-in, #0b1a2f);
  }
  tr.vez td {
    background: #14532d66;
  }
  tr.falou td {
    opacity: 0.7;
  }
  tr.saiu td {
    opacity: 0.4;
  }
  .btns {
    display: flex;
    gap: 2px;
  }
  .btns button {
    padding: 1px 6px;
  }
</style>
