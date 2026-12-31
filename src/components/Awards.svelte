<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { AWARDS, VUCC_BANDS, awardBands, awardProgress, awardTotals, computeAward, gridsWorked, isClosed, isSat, type AwardDef, type ConfirmBy } from '../lib/awards';
  import { REF_SOURCES } from '../lib/reflists';
  import { refLists } from '../lib/reflists.svelte';
  import { customAwards } from '../lib/customawards.svelte';
  import { CUSTOM_TEMPLATES, importCustom, type CustomAward } from '../lib/customawards';
  import { pickTextFile } from '../lib/fileio';
  import { ask } from '../lib/ask.svelte';
  import { fold } from '../lib/text';
  import CustomAwardForm from './CustomAwardForm.svelte';
  import GridMap from './GridMap.svelte';

  /** Diplomas como no Logger32: cada item com as bandas, trabalhado (W) e confirmado (C). */
  const MAX_ROWS = 500;
  const defs = $derived<AwardDef[]>([...AWARDS, ...customAwards.defs]);
  let id = $state('dxcc');
  let show = $state<'todos' | 'faltam' | 'semconf' | 'tenho'>('todos');
  let search = $state('');
  let view = $state<'tabela' | 'mapa'>('tabela');
  const def = $derived(defs.find((a) => a.id === id) ?? AWARDS[0]);
  let by = $state<ConfirmBy>({ ...AWARDS[0].confirm });
  function pick(a: string) {
    id = a;
    const d = defs.find((x) => x.id === a) ?? AWARDS[0];
    by = { ...d.confirm };
    // com a lista oficial (dezenas de milhares) começa pelos que você trabalhou
    show = d.refList && refLists.meta[d.refList] ? 'tenho' : 'todos';
    search = '';
    if (a !== 'vucc' && view === 'mapa') view = 'tabela';
  }

  const refs = $derived(def.refList ? refLists.get(def.refList) : undefined);
  const allBands = $derived(awardBands(def));
  const items = $derived(computeAward(def, app.log, by, app.cty.entities, refs));
  const tot = $derived(awardTotals(items, allBands));
  /** No VUCC as bandas de micro-ondas só aparecem quando há QSO nelas. */
  const bands = $derived(def.bandGoals ? allBands.filter((b) => def.bandGoals![b] >= 25 || tot.perBand[b].w) : allBands);
  const progress = $derived(awardProgress(def, tot));
  const total = $derived(isClosed(def, refs) ? items.length : def.total);
  const filtered = $derived(
    items.filter((it) => {
      if (search && !fold(it.label).includes(fold(search)) && !fold(it.key).includes(fold(search))) return false;
      if (show === 'faltam') return it.status === 'none';
      if (show === 'semconf') return it.status === 'W';
      if (show === 'tenho') return it.status !== 'none';
      return true;
    }),
  );
  const rows = $derived(filtered.length > MAX_ROWS ? filtered.slice(0, MAX_ROWS) : filtered);
  const allTotals = $derived(
    defs.map((a) => {
      const tt = awardTotals(computeAward(a, app.log, a.confirm, app.cty.entities));
      return { id: a.id, w: tt.worked, c: tt.confirmed };
    }),
  );

  // ---------------- mapa de grids
  let mapBand = $state('vucc');
  const MAP_BANDS = ['160m', '80m', '60m', '40m', '30m', '20m', '17m', '15m', '12m', '10m', ...VUCC_BANDS];
  const cells = $derived(
    view === 'mapa'
      ? gridsWorked(app.log, by, (q) =>
          mapBand === 'todas' ? true : mapBand === 'vucc' ? isSat(q) || VUCC_BANDS.includes(q.band) : mapBand === 'SAT' ? isSat(q) : !isSat(q) && q.band === mapBand,
        )
      : new Map(),
  );
  const mapTot = $derived.by(() => {
    let c = 0;
    for (const x of cells.values()) if (x.status === 'C') c++;
    return { w: cells.size, c };
  });

  // ---------------- diplomas do usuário
  let editing = $state<CustomAward | null>(null);
  let newMenu = $state(false);
  function closeEditor(savedId?: string) {
    editing = null;
    if (savedId) pick(savedId);
  }
  async function importFile() {
    newMenu = false;
    const f = await pickTextFile(t('Diploma do Papa Yankee Logger'), ['json']);
    if (!f) return;
    try {
      editing = importCustom(f.text);
    } catch (e) {
      app.notify(t('Não consegui abrir o diploma: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    }
  }
  async function removeCustom() {
    if (!(await ask(t('Apagar o diploma "{0}"? Os QSOs não mudam.', def.name)))) return;
    customAwards.remove(def.id);
    pick('dxcc');
  }
  const groupLabel = (g: 'PHONE' | 'CW' | 'DIGI') => ({ PHONE: t('Fonia'), CW: 'CW', DIGI: t('Dig') })[g];
</script>

<section class="panel awards">
  <div class="panel-title head">
    <div class="tabs">
      {#each defs as a (a.id)}
        {@const tt = allTotals.find((x) => x.id === a.id)}
        <button class:sel={id === a.id} class:mine={a.custom} onclick={() => pick(a.id)} title={a.hint}>
          <b>{a.name}</b>
          <small class="mono">{tt?.c ?? 0}/{tt?.w ?? 0}</small>
        </button>
      {/each}
      <span class="plus">
        <button class="add" onclick={() => (newMenu = !newMenu)} title={t('Criar um diploma seu')}>＋</button>
        {#if newMenu}
          <div class="menu">
            {#each CUSTOM_TEMPLATES as tp (tp.name)}
              <button
                onclick={() => {
                  newMenu = false;
                  editing = tp.make();
                }}>{tp.name}</button
              >
            {/each}
            <button onclick={importFile}>{t('Abrir arquivo de diploma (.json)…')}</button>
          </div>
        {/if}
      </span>
    </div>
  </div>

  <div class="bar">
    <div class="sum">
      <span class="big mono ok">{view === 'mapa' ? mapTot.c : tot.confirmed}</span><span>{t('confirmados')}</span>
      <span class="big mono">{view === 'mapa' ? mapTot.w : tot.worked}</span><span
        >{view === 'mapa' ? t('grids trabalhados') : t('trabalhados{0}', total ? t(' de {0}', total.toLocaleString(LOCALE)) : '')}</span
      >
      <span class="goal" title={def.hint}>
        <span class="track"><span class="fill" style:width="{progress.pct}%"></span></span>
        <small>{progress.band ? `${progress.band === 'SAT' ? t('Satélite') : progress.band}: ${progress.have}/${progress.goal} · ` : ''}{def.hint}</small>
      </span>
    </div>
    <div class="filters">
      {#if id === 'vucc'}
        <span class="seg">
          <button class:sel={view === 'tabela'} onclick={() => (view = 'tabela')}>{t('Tabela')}</button>
          <button class:sel={view === 'mapa'} onclick={() => (view = 'mapa')}>{t('Mapa de grids')}</button>
        </span>
      {/if}
      {#if view === 'mapa'}
        <select bind:value={mapBand} title={t('Quais QSOs entram no mapa')}>
          <option value="vucc">{t('VUCC: 6 m para cima + satélite')}</option>
          <option value="todas">{t('Todas as bandas (HF também)')}</option>
          {#each MAP_BANDS as b (b)}<option value={b}>{b === 'SAT' ? t('Satélite') : b}</option>{/each}
        </select>
      {:else}
        <select bind:value={show}>
          <option value="todos">{t('Todos')}</option>
          <option value="faltam">{t('Faltam')}</option>
          <option value="semconf">{t('Trabalhados sem confirmação')}</option>
          <option value="tenho">{t('Trabalhados')}</option>
        </select>
        <input class="search" placeholder={t('Buscar…')} bind:value={search} />
      {/if}
      <span class="by">{t('Vale:')}</span>
      {#if def.refList || def.custom}<label><input type="checkbox" bind:checked={by.worked} /> {t('Só o QSO')}</label>{/if}
      <label><input type="checkbox" bind:checked={by.lotw} /> {t('LoTW')}</label>
      <label><input type="checkbox" bind:checked={by.qsl} /> QSL</label>
      <label><input type="checkbox" bind:checked={by.eqsl} /> {t('eQSL')}</label>
    </div>
  </div>

  {#if def.refList}
    {@const src = REF_SOURCES[def.refList]}
    {@const meta = refLists.meta[def.refList]}
    <div class="strip">
      {#if meta}
        <span>{t('Lista oficial do {0}: {1} {2}, baixada em {3}', src.name, meta.count.toLocaleString(LOCALE), t(src.unit), meta.date)}</span>
      {:else}
        <span>{t('Sem a lista oficial do {0}: aparecem só os que você trabalhou, sem o nome.', src.name)}</span>
      {/if}
      <button class="ghost" disabled={!!refLists.busy} onclick={() => refLists.download(def.refList!)}
        >{refLists.busy === def.refList ? t('Baixando…') : meta ? t('Atualizar lista') : t('Baixar lista')}</button
      >
      {#if meta}<button class="ghost" onclick={() => refLists.remove(def.refList!)} title={t('Apagar a lista deste computador')}>✕</button>{/if}
      {#if refLists.msg}<span class="muted">{refLists.msg}</span>{/if}
    </div>
  {:else if def.custom}
    <div class="strip">
      <span>{t('Diploma criado por você')}</span>
      <button class="ghost" onclick={() => (editing = JSON.parse(JSON.stringify(customAwards.get(def.id))))}>{t('Editar')}</button>
      <button class="ghost" onclick={removeCustom}>{t('Apagar')}</button>
    </div>
  {/if}

  {#if view === 'mapa' && id === 'vucc'}
    <GridMap {cells} home={app.station.grid} />
  {:else}
    <div class="scroll">
      <table>
        <thead>
          <tr>
            <th class="l">{def.column}</th>
            {#each bands as b (b)}<th>{b.endsWith('cm') || b === 'SAT' ? b : b.replace(/m$/, '')}<br /><small class="mono">{tot.perBand[b].c}/{tot.perBand[b].w}</small></th>{/each}
            {#each ['PHONE', 'CW', 'DIGI'] as const as g (g)}<th>{groupLabel(g)}</th>{/each}
            <th>{t('QSOs')}</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as it (it.key)}
            <tr class={it.status}>
              <td class="l">{it.label}{#if id === 'dxcc'}<small class="mono k"> {it.key}</small>{/if}</td>
              {#each bands as b (b)}<td class={it.bands[b] ?? ''}>{it.bands[b] ?? ''}</td>{/each}
              <td class={it.modes.PHONE ?? ''}>{it.modes.PHONE ?? ''}</td>
              <td class={it.modes.CW ?? ''}>{it.modes.CW ?? ''}</td>
              <td class={it.modes.DIGI ?? ''}>{it.modes.DIGI ?? ''}</td>
              <td class="mono n">{it.qsos || ''}</td>
            </tr>
          {:else}
            <tr><td class="empty" colspan={bands.length + 5}>{search || show !== 'todos' ? t('Nada para mostrar.') : def.empty}</td></tr>
          {/each}
          {#if filtered.length > MAX_ROWS}
            <tr><td class="empty" colspan={bands.length + 5}>{t('Mostrando {0} de {1}. Use a busca (ex.: {2}) para achar o resto.', MAX_ROWS, filtered.length.toLocaleString(LOCALE), def.refList === 'sota' ? 'PY1/' : def.refList === 'wwff' ? 'PYFF' : def.refList === 'pota' ? 'BR-' : def.refList === 'iota' ? 'SA-' : 'MA')}</td></tr>
          {/if}
        </tbody>
      </table>
    </div>
  {/if}
</section>

{#if editing}<CustomAwardForm award={editing} onclose={closeEditor} />{/if}

<style>
  .awards {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .head {
    padding-bottom: 0;
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tabs button.mine b {
    color: var(--t-warn, #fbbf24);
  }
  .plus {
    position: relative;
    align-self: center;
  }
  .plus .add {
    padding: 2px 10px;
    font-size: 16px;
    border-bottom: 0;
  }
  .menu {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: 240px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 4px;
  }
  .menu button {
    flex-direction: row;
    align-items: flex-start;
    text-align: left;
    padding: 6px 10px;
    color: var(--text);
    border-radius: 4px;
  }
  .menu button:hover {
    background: var(--panel-2);
  }
  .strip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 5px 12px;
    font-size: 12px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
  }
  .strip button {
    font-size: 12px;
    padding: 2px 8px;
  }
  .muted {
    color: var(--muted);
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--line);
    border-radius: 5px;
    overflow: hidden;
  }
  .seg button {
    border: 0;
    border-radius: 0;
    padding: 3px 10px;
    font-size: 12px;
    background: transparent;
    color: var(--muted);
  }
  .seg button.sel {
    background: var(--accent);
    color: var(--on-acc, #fff);
  }
  .tabs button {
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 14px;
    background: transparent;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--muted);
  }
  .tabs button small {
    font-size: 11px;
  }
  .tabs button.sel {
    color: var(--text);
    border-bottom-color: var(--accent);
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
  }
  .sum {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
  }
  .big {
    font-size: 22px;
    color: var(--text);
    margin-left: 8px;
  }
  .big.ok {
    color: var(--t-ok, #4ade80);
    margin-left: 0;
  }
  .goal {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-left: 14px;
  }
  .track {
    width: 220px;
    height: 6px;
    border-radius: 3px;
    background: var(--panel-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--f-ok, #22c55e), #22d3ee);
  }
  .filters {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
  }
  .filters select,
  .filters .search {
    width: auto;
    padding: 3px 6px;
    font-size: 12px;
  }
  .filters label {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .filters input[type='checkbox'] {
    width: auto;
  }
  .by {
    color: var(--muted);
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--panel);
    color: var(--muted);
    font-weight: 600;
    padding: 4px;
    border-bottom: 1px solid var(--line);
    z-index: 1;
  }
  th small {
    font-weight: 400;
    font-size: 10px;
  }
  td {
    text-align: center;
    padding: 2px 4px;
    border-bottom: 1px solid var(--s-hair, #ffffff08);
    font-family: var(--mono, monospace);
  }
  .l {
    text-align: left;
    font-family: inherit;
    white-space: nowrap;
  }
  td.W {
    background: #3b82f633;
    color: var(--t-info, #93c5fd);
  }
  td.C {
    background: #22c55e33;
    color: var(--t-ok, #86efac);
  }
  tr.none .l {
    color: var(--t-bad, #fca5a5);
  }
  .k {
    color: var(--dim);
  }
  .n {
    color: var(--muted);
  }
  .empty {
    padding: 20px;
    color: var(--muted);
    font-family: inherit;
  }
</style>
