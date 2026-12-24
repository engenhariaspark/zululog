<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { LOCALE, t } from '../../lib/i18n';
  import { ADXO_PAGE, callsOf, daysTo, entityOf, whenOf } from '../../lib/adxo';
  import { agenda } from '../../lib/agenda.svelte';
  import { app } from '../../lib/app.svelte';
  import { entityKey, neededEntities } from '../../lib/needed';
  import { cluster } from '../../lib/net.svelte';
  import { isTauri } from '../../lib/store';
  import type { SpotItem } from '../../lib/spots';

  /** Quem está em expedição, quem vai chegar, e quais valem país novo para este log. */
  let only = $state(localStorage.getItem('zululog.agenda.falta') === '1');
  $effect(() => localStorage.setItem('zululog.agenda.falta', only ? '1' : '0'));
  let nowMs = $state(Date.now());
  const tick = setInterval(() => (nowMs = Date.now()), 30_000);
  onDestroy(() => clearInterval(tick));
  onMount(() => void agenda.refresh());
  const today = $derived(new Date(nowMs).toISOString().slice(0, 10));

  const keys = (kind: 'unworked' | 'unconfirmed') => new Set(neededEntities(app.log, app.cty.entities, kind).map((r) => r.key));
  const fresh = $derived(keys('unworked'));
  const unconf = $derived(keys('unconfirmed'));
  /** O spot mais novo de cada indicativo na última meia hora. */
  const live = $derived.by(() => {
    const m = new Map<string, SpotItem>();
    for (const s of cluster.spots) if (nowMs - s.at < 30 * 60_000 && !m.has(s.call)) m.set(s.call, s);
    return m;
  });

  const all = $derived(
    agenda.items
      .map((e) => {
        const ent = entityOf(e, app.cty.entities, (c) => app.lookup(c));
        const k = ent && entityKey(ent);
        const calls = callsOf(e);
        const need = k && fresh.has(k) ? 'new' : k && unconf.has(k) ? 'conf' : '';
        return { e, name: ent?.name ?? e.country, calls, need, when: whenOf(e, today), spot: calls.map((c) => live.get(c)).find(Boolean) };
      })
      .filter((r) => r.when !== 'past'),
  );
  const rows = $derived(all.filter((r) => !only || r.need));
  const news = $derived(all.filter((r) => r.need === 'new'));
  const newCount = $derived(new Set(news.map((r) => r.name)).size);

  /** As que valem para o DXCC e ainda estão sem aviso. */
  const quiet = $derived(all.filter((r) => r.need && agenda.canWatch(r.e) && !agenda.watched(r.e)).map((r) => r.e));
  let form = $state(false);
  let nw = $state({ call: '', from: '', to: '' });
  let bad = $state('');
  const where = $derived(nw.call.trim().length > 1 ? app.lookup(nw.call.trim().toUpperCase())?.name : '');
  function toggleForm() {
    form = !form;
    bad = '';
    if (form && !nw.from) nw.from = today;
  }
  function include(e: SubmitEvent) {
    e.preventDefault();
    bad = agenda.add(nw.call, nw.from, nw.to);
    if (bad) return;
    nw = { call: '', from: today, to: '' };
    form = false;
  }

  const day = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString(LOCALE, { day: '2-digit', month: 'short', timeZone: 'UTC' }).replace('.', '').replace(' de ', ' ');
  const status = (r: (typeof rows)[number]) =>
    r.when === 'now' ? t('No ar até {0}', day(r.e.to)) : ((n) => (n === 1 ? t('Começa amanhã') : t('Em {0} dias', n)))(daysTo(r.e.from, today));

  async function open(url: string) {
    if (isTauri()) {
      const { invoke } = await import('../../lib/native');
      await invoke('open_url', { url }).catch(() => undefined);
    } else window.open(url, '_blank');
  }
</script>

<div class="ag">
  <div class="top">
    <div class="tot"><b>{newCount}</b><span>{t('países novos para você na agenda')}</span></div>
    <label class="chk"><input type="checkbox" bind:checked={only} /> {t('Só o que falta no meu DXCC')}</label>
    <button class="small" onclick={() => agenda.watchAll(quiet)} disabled={!quiet.length} title={t('Liga o sino de todas as que valem país novo ou falta confirmar')}>🔔 {t('Avisar todas as que faltam')}{quiet.length ? ` (${quiet.length})` : ''}</button>
    <button class="small" onclick={toggleForm} aria-expanded={form}>{t('+ Incluir à mão')}</button>
    <button class="small" onclick={() => agenda.refresh(true)} disabled={agenda.busy}>{agenda.busy ? t('Baixando…') : t('Atualizar')}</button>
    {#if agenda.at}<span class="dim">{t('Baixada em {0}', new Date(agenda.at).toLocaleString(LOCALE, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</span>{/if}
  </div>
  {#if form}
    <form class="add" onsubmit={include}>
      <label>{t('Indicativo')}<!-- svelte-ignore a11y_autofocus --><input class="mono up" bind:value={nw.call} placeholder="A33AA" maxlength="15" autofocus /></label>
      <label>{t('Começa em')}<input type="date" bind:value={nw.from} /></label>
      <label>{t('Termina em')}<input type="date" bind:value={nw.to} min={nw.from} /></label>
      <button class="primary small" type="submit">{t('Incluir')}</button>
      {#if bad}<span class="err">{bad}</span>{:else if where}<span class="dim">{where}</span>{/if}
    </form>
  {/if}
  {#if agenda.error}<p class="err">{agenda.error}</p>{/if}
  <div class="scroll">
    <table>
      <thead>
        <tr><th></th><th>{t('Datas')}</th><th>{t('Situação')}</th><th>{t('País')}</th><th>{t('Vale')}</th><th>{t('Indicativo')}</th><th>QSL</th><th>{t('Informações')}</th></tr>
      </thead>
      <tbody>
        {#each rows as r, i (r.e.call + r.e.from + r.e.country + i)}
          <tr class={r.when}>
            <td>
              <button
                class="ghost bell"
                class:on={agenda.watched(r.e)}
                disabled={!agenda.canWatch(r.e)}
                aria-pressed={agenda.watched(r.e)}
                aria-label={t('Avisar quando {0} aparecer no cluster', r.calls[0] ?? r.e.call)}
                title={agenda.canWatch(r.e) ? t('Avisar quando {0} aparecer no cluster', r.calls.join(', ')) : t('A lista ainda não diz o indicativo completo')}
                onclick={() => agenda.toggle(r.e)}>🔔</button
              >
            </td>
            <td class="mono dt">{day(r.e.from)} – {day(r.e.to)}</td>
            <td class="st">{status(r)}</td>
            <td>{r.name}</td>
            <td>{#if r.need === 'new'}<span class="tag new">{t('País novo')}</span>{:else if r.need === 'conf'}<span class="tag">{t('Falta confirmar')}</span>{/if}</td>
            <td class="cl">
              <button class="ghost link mono" onclick={() => open(r.e.link)} title={r.e.link}>{r.calls.length ? r.calls.slice(0, 3).join(' ') : r.e.call}</button>
              {#if r.spot}{@const s = r.spot}<button class="air mono" onclick={() => app.takeSpot(s)} title={t('No cluster agora: clique para sintonizar')}>● {(s.freqKhz / 1000).toFixed(3)} {s.mode}</button>{/if}
            </td>
            <td class="q">{r.e.qsl}</td>
            <td class="info" title={r.e.info}>{#if r.e.mine}{t('Incluída por você')} <button class="ghost link" onclick={() => agenda.remove(r.e)}>{t('Remover')}</button>{:else}{r.e.info}{/if}</td>
          </tr>
        {:else}
          <tr><td colspan="8" class="empty">{agenda.busy ? t('Baixando…') : only && all.length ? t('Nenhuma expedição da agenda falta no seu DXCC.') : t('Nada na agenda. Clique em Atualizar.')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">
    {t('O sino avisa com som (e no Telegram, se estiver configurado) quando a expedição aparecer no cluster. Datas e indicativos são anunciados pelos operadores e podem mudar.')}
    {t('Lista: Announced DX Operations, de Bill Feidt, NG3K.')} <button class="ghost link" onclick={() => open(ADXO_PAGE)}>ng3k.com</button>
  </p>
</div>

<style>
  .ag {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
  }
  .top {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 14px;
  }
  .tot {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 13px;
    color: var(--muted);
  }
  .tot b {
    font-size: 24px;
    color: var(--accent);
  }
  .chk {
    text-transform: none;
    letter-spacing: normal;
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--text);
  }
  .chk input {
    width: auto;
  }
  .add {
    display: flex;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 10px;
  }
  .add input {
    width: 150px;
  }
  .add .err,
  .add .dim {
    align-self: center;
  }
  .up {
    text-transform: uppercase;
  }
  .small {
    padding: 4px 12px;
    font-size: 12px;
  }
  .dim {
    font-size: 12px;
    color: var(--muted);
  }
  .err {
    margin: 0;
    color: var(--bad, #f87171);
    font-size: 13px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--panel);
    text-align: left;
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
    padding: 5px 8px;
    border-bottom: 1px solid var(--line-2);
  }
  td {
    padding: 4px 8px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  .st {
    color: var(--muted);
  }
  tr.now .st {
    color: var(--ok);
  }
  tr.later .dt,
  tr.later .st {
    opacity: 0.75;
  }
  .tag {
    padding: 1px 8px;
    border-radius: 9px;
    border: 1px solid var(--line-2);
    font-size: 12px;
    color: var(--muted);
  }
  .tag.new {
    border-color: transparent;
    background: var(--accent);
    color: #04121f;
    font-weight: 600;
  }
  .bell {
    padding: 0 6px;
    filter: grayscale(1);
    opacity: 0.45;
  }
  .bell.on {
    filter: none;
    opacity: 1;
  }
  .bell:disabled {
    opacity: 0.12;
  }
  .link {
    padding: 0 2px;
    color: var(--accent);
  }
  .air {
    margin-left: 6px;
    padding: 1px 8px;
    font-size: 12px;
    color: var(--ok);
  }
  .q {
    max-width: 130px;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--muted);
  }
  .info {
    max-width: 340px;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--muted);
  }
  .empty {
    padding: 24px;
    text-align: center;
    color: var(--muted);
  }
  .note {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
</style>
