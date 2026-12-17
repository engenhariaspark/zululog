<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import BarChart from '../BarChart.svelte';
  import { byBand, byContinent, byCountry, byGroup, byHour, byMode, byMonth, byYear, monthKeys, periodFilter, summary, yearsOf } from '../../lib/logstats';

  /** Estatísticas do log em gráficos: período, banda, modo, hora UTC, países. */
  let period = $state('all');
  let table = $state(false);
  const years = $derived(yearsOf(app.log));
  const log = $derived(periodFilter(app.log, period));
  const sum = $derived(summary(log, app.cty.entities));
  const MONTHS = [t('jan'), t('fev'), t('mar'), t('abr'), t('mai'), t('jun'), t('jul'), t('ago'), t('set'), t('out'), t('nov'), t('dez')];
  const OTHER = t('Outros');
  const CONT: Record<string, string> = { AF: t('África'), AS: t('Ásia'), EU: t('Europa'), NA: t('América do Norte'), OC: t('Oceania'), SA: t('América do Sul'), AN: t('Antártida') };

  const time = $derived(period === 'all' ? byYear(log) : byMonth(log, monthKeys(period), MONTHS));
  const timeTitle = $derived(period === 'all' ? t('QSOs por ano') : t('QSOs por mês'));
  const bands = $derived(byBand(log));
  const modes = $derived(byMode(log, 8, OTHER));
  const groups = $derived(byGroup(log, { PHONE: t('Fonia'), CW: 'CW', DIGI: t('Digital') }));
  const hours = $derived(byHour(log));
  const countries = $derived(byCountry(log, 20, OTHER, app.cty.entities));
  const conts = $derived(byContinent(log, CONT));

  const n = (v: number) => v.toLocaleString(LOCALE);
  const day = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
</script>

<div class="stats">
  <div class="filters">
    <label
      >{t('Período')}
      <select bind:value={period}>
        <option value="all">{t('Todo o log')}</option>
        <option value="12m">{t('Últimos 12 meses')}</option>
        {#each years as y (y)}<option value={y}>{y}</option>{/each}
      </select>
    </label>
    <label class="chk"><input type="checkbox" bind:checked={table} /> {t('Ver como tabela')}</label>
  </div>

  <div class="tiles">
    <div class="tile"><b>{n(sum.qsos)}</b><span>QSOs</span></div>
    <div class="tile"><b>{n(sum.calls)}</b><span>{t('indicativos diferentes')}</span></div>
    <div class="tile"><b>{n(sum.countries)}</b><span>{t('países')}</span></div>
    <div class="tile"><b>{n(sum.days)}</b><span>{t('dias com QSO')}</span></div>
    {#if sum.busiestDay}<div class="tile"><b>{n(sum.busiestDay.n)}</b><span>{t('QSOs no melhor dia ({0})', day(sum.busiestDay.day))}</span></div>{/if}
  </div>

  <div class="grid">
    <section class="wide">
      <h4>{timeTitle}</h4>
      <BarChart data={time} {table} every={time.length > 24 ? 2 : 1} />
    </section>
    <section>
      <h4>{t('Por banda')}</h4>
      <BarChart data={bands} {table} />
    </section>
    <section>
      <h4>{t('Por hora (UTC)')}</h4>
      <BarChart data={hours} {table} every={3} />
    </section>
    <section>
      <h4>{t('Por modo')}</h4>
      <BarChart data={modes} horizontal {table} />
      <h4 class="sub">{t('Fonia, CW e digital')}</h4>
      <BarChart data={groups} horizontal {table} />
    </section>
    <section>
      <h4>{t('Por continente')}</h4>
      <BarChart data={conts} horizontal {table} />
    </section>
    <section class="wide">
      <h4>{t('Os 20 países com mais QSOs')}</h4>
      <BarChart data={countries} horizontal {table} />
    </section>
  </div>
</div>

<style>
  .stats {
    display: grid;
    gap: 12px;
  }
  .filters {
    display: flex;
    gap: 16px;
    align-items: center;
    flex-wrap: wrap;
  }
  .filters {
    align-items: flex-end;
  }
  .filters label.chk {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    padding-bottom: 6px;
    white-space: nowrap;
  }
  .filters label.chk input {
    width: auto;
    margin: 0;
  }
  .tiles {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .tile {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 8px 14px;
    display: grid;
    min-width: 120px;
  }
  .tile b {
    font-size: 22px;
    font-variant-numeric: tabular-nums;
  }
  .tile span {
    font-size: 11px;
    color: var(--muted);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
    gap: 12px;
  }
  section {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 12px;
    min-width: 0;
  }
  section.wide {
    grid-column: 1 / -1;
  }
  h4 {
    margin: 0 0 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }
  h4.sub {
    margin-top: 12px;
  }
</style>
