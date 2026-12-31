<script lang="ts">
  import { t } from '../lib/i18n';
  import { alerts, type AlertSettings } from '../lib/alerts.svelte';
  import { DEFAULT_RULES, LEVEL_LABEL, type AlertRule, type Group, type Level } from '../lib/clusteralert';
  import { BANDS } from '../lib/bands';
  import { REF_PROGS } from '../lib/spotrefs';
  import { isTauri } from '../lib/store';

  /** Regras de alerta do cluster e o Telegram. */
  let { a }: { a: AlertSettings } = $props();
  const LEVELS = Object.keys(LEVEL_LABEL) as Level[];
  const GROUPS: [Group, string][] = [['PHONE', 'Fonia'], ['CW', 'CW'], ['DIGI', 'Digital']];
  const HF = BANDS.filter((b) => b.lo >= 1.8 && b.hi <= 450 && b.band !== '1.25m').map((b) => b.band);
  let testMsg = $state('');

  function toggle<T>(list: T[], v: T): T[] {
    return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  }
  function add() {
    a.rules.push({ id: Math.random().toString(36).slice(2, 8), name: t('Regra nova'), enabled: true, calls: '', levels: ['NEW_ONE'], bands: [], groups: [], sound: true, telegram: false });
  }
  function remove(r: AlertRule) {
    a.rules = a.rules.filter((x) => x !== r);
  }
  async function testTelegram() {
    if (!a.telegramToken.trim() || !a.telegramChat.trim()) return void (testMsg = '⚠ ' + t('Preencha o token do bot e o id do chat.'));
    if (!isTauri()) return void (testMsg = '⚠ ' + t('O teste só funciona no programa instalado'));
    testMsg = t('Mandando…');
    try {
      // os dados da tela, sem mexer nos que estão em uso
      await alerts.telegram(t('teste dos alertas do cluster'), a);
      testMsg = t('Mandado. Chegou no Telegram?');
    } catch (e) {
      testMsg = '⚠ ' + String(e);
    }
  }
</script>

<label class="ck big"><input type="checkbox" bind:checked={a.enabled} /> {t('Avisar quando o cluster trouxer um spot que bate com uma regra')}</label>
<p class="note">{t('Cada alerta toca um bipe, pisca o Papa Yankee Logger na barra de tarefas, aparece no aviso e na lista 🔔 do painel do cluster. O mesmo indicativo/banda/modo não repete por 30 minutos.')}</p>

<div class="quiet">
  <label class="ck"><input type="checkbox" bind:checked={a.quiet.on} /> {t('Horário de silêncio')}</label>
  <label class="ck">{t('das')} <input class="mono" type="time" bind:value={a.quiet.from} disabled={!a.quiet.on} /></label>
  <label class="ck">{t('às')} <input class="mono" type="time" bind:value={a.quiet.to} disabled={!a.quiet.on} /></label>
  <label class="ck"><input type="checkbox" bind:checked={a.quiet.dx} disabled={!a.quiet.on} /> {t('País novo avisa mesmo assim')}</label>
</div>
{#if a.quiet.on}<p class="note">{t('Nesse horário (hora do PC) os alertas não tocam, não piscam e não vão ao Telegram: ficam só na lista 🔔.')}</p>{/if}

{#each a.rules as r (r.id)}
  <div class="rule" class:off={!r.enabled}>
    <div class="row">
      <input type="checkbox" bind:checked={r.enabled} title={t('Ligada')} />
      <input class="name" bind:value={r.name} oninput={() => (r.std = false)} aria-label={t('Nome da regra')} />
      <label class="ck"><input type="checkbox" bind:checked={r.sound} /> {t('Som')}</label>
      <label class="ck"><input type="checkbox" bind:checked={r.telegram} /> Telegram</label>
      <button class="ghost small" onclick={() => remove(r)} title={t('Apagar a regra')}>✕</button>
    </div>
    <label class="in">{t('Indicativos (vazio = qualquer; * e ? valem)')} <input class="mono" bind:value={r.calls} placeholder="PY0F*, 3Y0J, VP8*" /></label>
    <label class="in">{t('Palavras no comentário do spot, separadas por vírgula (vazio = qualquer)')} <input class="mono" bind:value={r.words} placeholder="IOTA, POTA, SA-*, QRP" /></label>
    <div class="chips">
      <span class="k" title={t('O spot precisa trazer no comentário uma referência que falta no seu log')}>{t('Referência que falta')}</span>
      {#each REF_PROGS as p (p)}<button class="chip" class:sel={r.refs?.includes(p)} aria-pressed={!!r.refs?.includes(p)} onclick={() => (r.refs = toggle(r.refs ?? [], p))}>{p}</button>{/each}
      {#if r.refs?.includes('IOTA')}<label class="ck"><input type="checkbox" bind:checked={r.refUnconf} /> {t('também IOTA trabalhado e sem confirmação')}</label>{/if}
    </div>
    <div class="chips">
      <span class="k">{t('Vale')}</span>
      {#each LEVELS as l (l)}<button class="chip" class:sel={r.levels.includes(l)} onclick={() => (r.levels = toggle(r.levels, l))}>{t(LEVEL_LABEL[l])}</button>{/each}
    </div>
    <div class="chips">
      <span class="k">{t('Modo')}</span>
      {#each GROUPS as [g, label] (g)}<button class="chip" class:sel={r.groups.includes(g)} onclick={() => (r.groups = toggle(r.groups, g))}>{t(label)}</button>{/each}
      <span class="k">{t('Bandas')}</span>
      {#each HF as b (b)}<button class="chip mono" class:sel={r.bands.includes(b)} onclick={() => (r.bands = toggle(r.bands, b))}>{b}</button>{/each}
    </div>
  </div>
{/each}
<div class="acts">
  <button class="small" onclick={add}>+ {t('Regra')}</button>
  <button class="ghost small" onclick={() => (a.rules = DEFAULT_RULES.map((r) => ({ ...r })))}>{t('Voltar às regras padrão')}</button>
</div>
<p class="note">{t('Nada marcado em Referência, Vale, Modo ou Bandas = qualquer um.')}</p>

<h4>Telegram</h4>
<div class="grid">
  <label>{t('Token do bot')} <input class="mono" type="password" autocomplete="off" bind:value={a.telegramToken} placeholder="123456:ABC-DEF…" /></label>
  <label>{t('Id do chat')} <input class="mono" bind:value={a.telegramChat} placeholder="123456789" /></label>
</div>
<div class="acts">
  <button class="small" onclick={testTelegram} disabled={!a.telegramToken || !a.telegramChat}>{t('Mandar um teste')}</button>
  <span class="note">{testMsg}</span>
</div>
<p class="note">
  {t('No Telegram, fale com o')} <b>@BotFather</b> {t('→ /newbot para criar o bot e pegar o token. Mande uma mensagem qualquer para o seu bot e abra')} <span class="mono">api.telegram.org/bot&lt;token&gt;/getUpdates</span> {t('para ver o número do chat ("chat":{"id":…).')}
</p>

<style>
  .quiet {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    align-items: center;
  }
  .quiet input[type='time'] {
    width: auto;
    padding: 2px 6px;
  }
  .rule {
    border: 1px solid var(--line-2);
    border-radius: 6px;
    padding: 8px;
    margin: 8px 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .rule.off {
    opacity: 0.55;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .row > input[type='checkbox'] {
    width: auto;
  }
  .name {
    flex: 1;
    font-weight: 600;
  }
  .in {
    font-size: 12px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
    align-items: center;
  }
  .chip {
    padding: 1px 7px;
    font-size: 11px;
    border-radius: 10px;
    background: transparent;
    border: 1px solid var(--line-2);
    color: var(--muted);
  }
  .chip.sel {
    background: #f59e0b33;
    border-color: var(--f-warn, #f59e0b);
    color: var(--text);
  }
  .k {
    font-size: 11px;
    color: var(--dim);
    margin: 0 4px 0 6px;
  }
  .grid {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: 10px;
  }
  .acts {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ck input {
    width: auto;
  }
  .ck.big {
    font-size: 14px;
    font-weight: 600;
  }
  .note {
    margin: 4px 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .note b {
    color: var(--text);
  }
  h4 {
    margin: 14px 0 6px;
  }
</style>
