<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { clubs } from '../lib/clubs.svelte';
  import { CLUB_ADIF, CLUB_PRESETS } from '../lib/clubs';
  import { pickTextFile } from '../lib/fileio';

  /** Clubes: listas de sócios (vale na hora, sem precisar de Salvar). */
  let msg = $state('');
  let paste = $state<Record<string, string>>({});
  const ADIF_LABEL: Record<string, string> = { '': t('nenhum'), SKCC: 'SKCC', FISTS: 'FISTS', TEN_TEN: 'TEN_TEN (10-10)', UKSMG: 'UKSMG' };
  const missing = $derived(CLUB_PRESETS.filter((p) => !clubs.list.some((c) => c.name.toUpperCase() === p.name.toUpperCase())));

  async function load(id: string) {
    const f = await pickTextFile(t('Lista de sócios'), ['txt', 'csv']);
    if (!f) return;
    try {
      msg = t('{0}: {1} sócios carregados', f.name, clubs.setRoster(id, f.text));
    } catch (e) {
      msg = '✖ ' + (e instanceof Error ? e.message : String(e));
    }
  }
  function usePaste(id: string) {
    msg = t('{0} sócios carregados', clubs.setRoster(id, paste[id] ?? ''));
    paste[id] = '';
  }
</script>

<p class="note">
  {t('Carregue a lista de sócios de cada clube (texto ou CSV com o indicativo e o número). Quando você digitar o indicativo de um sócio, aparece o selo do clube; se o clube tem campo no ADIF (SKCC, FISTS, 10-10), o número vai junto no QSO.')}
</p>

{#each clubs.list as c (c.id)}
  <div class="club">
    <div class="row">
      <input type="checkbox" bind:checked={c.enabled} onchange={() => clubs.save()} title={t('Usar este clube')} />
      <input class="name" bind:value={c.name} onchange={() => clubs.save()} />
      <label class="adif">{t('Campo ADIF')}
        <select bind:value={c.adif} onchange={() => clubs.save()}>
          {#each CLUB_ADIF as a}<option value={a}>{ADIF_LABEL[a]}</option>{/each}
        </select>
      </label>
      <span class="muted">{c.count ? t('{0} sócios · {1}', c.count.toLocaleString(LOCALE), c.loaded) : t('sem lista')}</span>
      <button class="ghost" onclick={() => load(c.id)}>{t('Carregar lista…')}</button>
      <button class="ghost" onclick={() => clubs.remove(c.id)} title={t('Tirar o clube')}>✕</button>
    </div>
    {#if CLUB_PRESETS.find((p) => p.name === c.name)}<div class="where">{t('Onde baixar: {0}', CLUB_PRESETS.find((p) => p.name === c.name)!.where)}</div>{/if}
    <div class="row">
      <textarea rows="1" placeholder={t('…ou cole aqui os indicativos (um por linha, com o número se tiver)')} bind:value={paste[c.id]}></textarea>
      {#if paste[c.id]?.trim()}<button class="ghost" onclick={() => usePaste(c.id)}>{t('Usar a lista colada')}</button>{/if}
    </div>
  </div>
{/each}

<div class="add">
  {#each missing as p (p.name)}<button class="ghost" onclick={() => clubs.add(p.name, p.adif)}>+ {p.name}</button>{/each}
  <button class="ghost" onclick={() => clubs.add(t('Meu clube'))}>+ {t('Outro clube')}</button>
</div>
{#if msg}<p class="note">{msg}</p>{/if}

<style>
  .club {
    border: 1px solid var(--line-2);
    border-radius: 6px;
    padding: 8px;
    margin: 8px 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .row,
  .add {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .row input[type='checkbox'] {
    width: auto;
  }
  .name {
    width: 100px;
    font-weight: 600;
  }
  .adif {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    text-transform: none;
    letter-spacing: 0;
  }
  .adif select {
    width: auto;
  }
  .muted {
    flex: 1;
    font-size: 12px;
    white-space: nowrap;
  }
  .where {
    font-size: 11px;
    color: var(--dim);
  }
  textarea {
    flex: 1;
    font-size: 12px;
    resize: vertical;
  }
</style>
