<script lang="ts">
  import { t } from '../lib/i18n';
  import { untrack } from 'svelte';
  import Modal from './Modal.svelte';
  import { app } from '../lib/app.svelte';
  import { awardTotals, computeAward } from '../lib/awards';
  import { CUSTOM_FIELDS, customDef, exportCustom, parseRefText, refsToText, type CustomAward } from '../lib/customawards';
  import { customAwards } from '../lib/customawards.svelte';
  import { pickTextFile, saveTextFile } from '../lib/fileio';

  /** Criar ou editar um diploma do usuário. */
  let { award, onclose }: { award: CustomAward; onclose: (savedId?: string) => void } = $props();

  // cópia para editar sem mexer no salvo (a janela abre de novo a cada diploma)
  const start: CustomAward = JSON.parse(JSON.stringify(untrack(() => award)));
  let c = $state<CustomAward>(start);
  const known = CUSTOM_FIELDS.some(([f]) => f === start.field.toUpperCase());
  let fieldSel = $state(known ? start.field.toUpperCase() : '*');
  let fieldFree = $state(known ? '' : start.field);
  let refsText = $state(refsToText(start.refs));
  let dxccText = $state(start.dxcc.join(', '));
  let msg = $state('');

  const current = $derived<CustomAward>({
    ...c,
    field: fieldSel === '*' ? fieldFree.trim().toUpperCase() : fieldSel,
    refs: parseRefText(refsText, fieldSel === '*' ? fieldFree : fieldSel),
    dxcc: dxccText
      .split(/[,;\s]+/)
      .map(Number)
      .filter((n) => n > 0),
  });
  const preview = $derived.by(() => {
    if (!current.field) return null;
    const def = customDef(current);
    return awardTotals(computeAward(def, app.log, def.confirm));
  });

  async function loadRefs() {
    const f = await pickTextFile(t('Lista de referências'), ['txt', 'csv']);
    if (!f) return;
    refsText = f.text;
    msg = t('{0}: {1} referências', f.name, parseRefText(f.text, fieldSel === '*' ? fieldFree : fieldSel).length);
  }

  function save() {
    if (!current.name.trim()) return void (msg = t('Dê um nome ao diploma.'));
    if (!current.field) return void (msg = t('Escolha o campo do QSO que conta.'));
    if (current.match !== 'exact' && !current.refs.length) return void (msg = t('Para "começa com" e "contém" é preciso a lista de referências.'));
    customAwards.put(current);
    onclose(current.id);
  }

  async function exportFile() {
    const name = `${current.name || 'diploma'}.json`.replace(/[\\/:*?"<>|]/g, '-');
    const p = await saveTextFile(t('Salvar diploma'), name, 'json', exportCustom(current));
    if (p) msg = t('Salvo em {0} — mande para quem quiser usar o mesmo diploma.', p);
  }
</script>

<Modal title={customAwards.get(start.id) ? t('Editar diploma') : t('Novo diploma')} onclose={() => onclose()} width="min(760px, 94vw)">
  <div class="form">
    <div class="two">
      <label>{t('Nome')}<input bind:value={c.name} placeholder={t('ex.: Diploma dos Municípios do Maranhão')} /></label>
      <label>{t('Meta (quantos para o diploma)')}<input type="number" min="0" bind:value={c.goal} /></label>
    </div>
    <label>{t('Descrição / regra')}<input bind:value={c.notes} placeholder={t('aparece embaixo da barra de progresso')} /></label>

    <div class="two">
      <label
        >{t('Campo do QSO que conta')}
        <select bind:value={fieldSel}>
          {#each CUSTOM_FIELDS as [f, n] (f)}<option value={f}>{n}</option>{/each}
          <option value="*">{t('Outro campo ADIF…')}</option>
        </select>
      </label>
      {#if fieldSel === '*'}
        <label>{t('Nome do campo ADIF')}<input bind:value={fieldFree} placeholder="MY_CUSTOM, SIG_INFO, DARC_DOK…" /></label>
      {/if}
      <label
        >{t('Como compara')}
        <select bind:value={c.match}>
          <option value="exact">{t('Igual ao código (pode ter vários separados por vírgula)')}</option>
          <option value="prefix">{t('Começa com o código (ex.: indicativo → prefixo)')}</option>
          <option value="contains">{t('Contém o código (ex.: no comentário)')}</option>
        </select>
      </label>
    </div>

    <div class="three">
      <label>{t('Só com SIG igual a')}<input bind:value={c.sig} placeholder={t('vazio = todos')} /></label>
      <label>{t('Só entidades DXCC (números)')}<input bind:value={dxccText} placeholder={t('ex.: 108 (Brasil); vazio = todas')} /></label>
      <label>{t('Só QSOs a partir de')}<input type="date" bind:value={c.from} /></label>
    </div>

    <div class="ck">
      <span>{t('Vale:')}</span>
      <label><input type="checkbox" bind:checked={c.confirm.worked} /> {t('Só o QSO')}</label>
      <label><input type="checkbox" bind:checked={c.confirm.lotw} /> LoTW</label>
      <label><input type="checkbox" bind:checked={c.confirm.qsl} /> QSL</label>
      <label><input type="checkbox" bind:checked={c.confirm.eqsl} /> eQSL</label>
    </div>

    <label
      >{t('Referências — uma por linha: CÓDIGO;Nome. Códigos que valem o mesmo vão juntos com | (PP8|PY8;Área 8). Vazio = conta qualquer valor do campo.')}
      <textarea rows="9" class="mono" bind:value={refsText} placeholder={'MA;Maranhão\nPI;Piauí\nCE|CEARA;Ceará'}></textarea>
    </label>
    <div class="row">
      <button class="ghost" onclick={loadRefs}>{t('Carregar lista de arquivo…')}</button>
      <span class="muted">{t('{0} referências', current.refs.length)}</span>
      {#if preview}<span class="muted grow">{t('Com o seu log agora: {0} trabalhados, {1} confirmados', preview.worked, preview.confirmed)}</span>{/if}
    </div>
    {#if msg}<p class="note">{msg}</p>{/if}
  </div>

  {#snippet footer()}
    <button class="ghost" onclick={exportFile}>{t('Exportar (.json)…')}</button>
    <span class="grow"></span>
    <button class="ghost" onclick={() => onclose()}>{t('Cancelar')}</button>
    <button class="primary" onclick={save}>{t('Salvar')}</button>
  {/snippet}
</Modal>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .two,
  .three {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .three {
    grid-template-columns: 1fr 1fr 1fr;
  }
  .ck,
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 12px;
  }
  .ck label {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ck input {
    width: auto;
  }
  textarea {
    font-size: 12px;
    resize: vertical;
  }
  .grow {
    flex: 1;
  }
  .muted {
    color: var(--muted);
  }
</style>
