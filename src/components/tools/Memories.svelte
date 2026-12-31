<script lang="ts">
  import { t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { ask } from '../../lib/ask.svelte';
  import { bandOf, MODES } from '../../lib/bands';
  import { grouped, memFreq, memories, type Memory } from '../../lib/memories.svelte';
  import { rig } from '../../lib/rig.svelte';
  import { tools } from '../../lib/tools.svelte';

  /** Memórias de frequência, em pastas. */
  const blank = () => ({ id: '', name: '', freq: '', mode: 'SSB', group: '', note: '' });
  let f = $state(blank());
  let msg = $state('');
  const groups = $derived(grouped(memories.list));
  const names = $derived(groups.map(([g]) => g).filter(Boolean));
  const fmt = (mhz: number) => mhz.toFixed(6).replace(/0{1,3}$/, '').replace('.', ',');

  /** Preenche com a frequência do rádio (ou do QSO que está sendo digitado). */
  function now() {
    const mhz = rig.live.connected && rig.live.freqHz ? rig.live.freqHz / 1e6 : memFreq(app.draft.freq);
    if (!mhz) return void (msg = t('Sem rádio ligado e sem frequência no QSO: digite a frequência.'));
    f = { ...f, freq: fmt(mhz), mode: app.draft.mode };
    msg = '';
  }
  function save(e: Event) {
    e.preventDefault();
    const mhz = memFreq(f.freq);
    if (!f.name.trim()) return void (msg = t('Dê um nome à memória.'));
    if (!mhz) return void (msg = t('Confira a frequência (ex.: 7,100 ou 7100).'));
    memories.put({ id: f.id || crypto.randomUUID(), name: f.name.trim(), mhz, mode: f.mode, group: f.group.trim(), note: f.note.trim() });
    f = { ...blank(), group: f.group };
    msg = '';
  }
  const edit = (m: Memory) => (f = { ...m, freq: fmt(m.mhz) });
  async function remove(m: Memory) {
    if (!(await ask(t('Apagar a memória "{0}"?', m.name), true))) return;
    memories.remove(m.id);
    if (f.id === m.id) f = blank();
  }
  async function go(m: Memory) {
    const sent = app.tune(m.mhz, m.mode);
    tools.open = null;
    // pelo WSJT-X o Papa Yankee Logger só lê a frequência, não manda
    const res = await sent;
    if (res === 'ok') app.notify(t('Rádio em {0} MHz · {1}', fmt(m.mhz), m.name));
    else if (res === 'falha') app.notify(t('O rádio não aceitou {0} MHz · {1}: confira a conexão do rádio.', fmt(m.mhz), m.name), 'erro');
    else if (bandOf(m.mhz)) app.notify(t('Sem controle do rádio: pus {0} MHz só no QSO · {1}', fmt(m.mhz), m.name));
    else app.notify(t('Sem controle do rádio, e {0} MHz não é banda de radioamador: nada mudou.', fmt(m.mhz)), 'erro');
  }
</script>

<div class="mem">
  <form onsubmit={save}>
    <label class="n">{t('Nome')} <input bind:value={f.name} maxlength="40" /></label>
    <label class="f">{t('Frequência (MHz)')} <input class="mono" bind:value={f.freq} placeholder="7,100" /></label>
    <label class="m">{t('Modo')} <select bind:value={f.mode}>{#each MODES as m (m.mode)}<option value={m.mode}>{m.mode}</option>{/each}</select></label>
    <label class="g">{t('Pasta')} <input bind:value={f.group} list="zl-pastas" maxlength="30" placeholder={t('Rodadas')} /></label>
    <datalist id="zl-pastas">{#each names as g (g)}<option value={g}></option>{/each}</datalist>
    <label class="o">{t('Observação')} <input bind:value={f.note} maxlength="80" /></label>
    <div class="acts">
      <button type="button" class="ghost" onclick={now}>{t('Frequência de agora')}</button>
      <button class="primary" type="submit">{f.id ? t('Salvar') : t('Guardar')}</button>
      {#if f.id}<button type="button" class="ghost" onclick={() => (f = blank())}>{t('Cancelar')}</button>{/if}
      <span class="msg">{msg}</span>
    </div>
  </form>

  <div class="list">
    {#each groups as [g, list] (g)}
      <h4>{g || t('Sem pasta')}</h4>
      {#each list as m (m.id)}
        <div class="row" class:sel={f.id === m.id}>
          <button class="go" onclick={() => go(m)} title={t('Pôr o rádio nesta frequência')}>
            <span class="mono fr">{fmt(m.mhz)}</span>
            <span class="mo">{m.mode}</span>
            <b>{m.name}</b>
            <span class="no">{m.note}</span>
          </button>
          <button class="ghost small" onclick={() => edit(m)}>{t('Editar')}</button>
          <button class="ghost small" onclick={() => remove(m)} aria-label={t('Apagar {0}', m.name)}>✕</button>
        </div>
      {/each}
    {:else}
      <p class="empty">{t('Nenhuma memória ainda. Guarde aqui as frequências das suas rodadas, balizas e redes; depois é só clicar e o rádio vai para lá.')}</p>
    {/each}
  </div>
</div>

<style>
  .mem {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
  }
  form {
    display: grid;
    grid-template-columns: 2fr 1.2fr 1fr 1.4fr;
    gap: 8px 10px;
  }
  .o {
    grid-column: 1 / -1;
  }
  .acts {
    grid-column: 1 / -1;
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .msg {
    color: var(--warn, #f59e0b);
    font-size: 12px;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  h4 {
    margin: 10px 0 4px;
    font-size: 12px;
    color: var(--muted);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-bottom: 1px solid var(--line);
  }
  .row.sel {
    background: var(--panel-2);
  }
  .go {
    flex: 1;
    min-width: 0;
    display: grid;
    grid-template-columns: 110px 60px minmax(120px, 1fr) minmax(0, 1.4fr);
    gap: 8px;
    align-items: baseline;
    text-align: left;
    background: none;
    border: 0;
    padding: 7px 8px;
    color: var(--text);
    cursor: pointer;
  }
  .go:hover {
    background: var(--panel-2);
  }
  .fr {
    color: var(--accent);
    font-weight: 600;
  }
  .mo,
  .no {
    color: var(--muted);
    font-size: 12px;
  }
  .no,
  .go b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .small {
    padding: 2px 8px;
    font-size: 12px;
  }
  .empty {
    color: var(--muted);
    line-height: 1.5;
  }
</style>
