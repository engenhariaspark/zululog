<script lang="ts">
  import { app, VERSION } from '../lib/app.svelte';
  import { isGrid } from '../lib/geo';
  import Modal from './Modal.svelte';

  let s = $state({ ...app.station });
  let error = $state('');

  function save() {
    s.call = s.call.trim().toUpperCase();
    s.grid = s.grid.trim();
    if (!/^[A-Z0-9/]{3,}$/.test(s.call)) {
      error = 'Informe o seu indicativo.';
      return;
    }
    if (s.grid && !isGrid(s.grid)) {
      error = 'Grid inválido (ex.: GI85 ou GI85ma).';
      return;
    }
    if (s.grid.length >= 6) s.grid = s.grid.slice(0, 4).toUpperCase() + s.grid.slice(4).toLowerCase();
    else s.grid = s.grid.toUpperCase();
    app.saveStation({ ...s, txPwr: Number(s.txPwr) || 100 });
    app.settingsOpen = false;
  }
</script>

<Modal title="Configurações" onclose={() => (app.settingsOpen = false)}>
  <h3>Minha estação</h3>
  <div class="grid">
    <label>Indicativo <input class="mono" bind:value={s.call} placeholder="PR8EP" /></label>
    <label>Grid locator <input class="mono" bind:value={s.grid} placeholder="GI85ma" /></label>
    <label>Nome <input bind:value={s.name} /></label>
    <label>QTH <input bind:value={s.qth} /></label>
    <label>Potência padrão (W) <input class="mono" type="number" bind:value={s.txPwr} min="0" /></label>
  </div>

  <h3>Base de países</h3>
  <div class="cty">
    <span><b>{app.cty.size}</b> entidades · base de {app.ctyDate.split('-').reverse().join('/')}</span>
    <div class="btns">
      <button onclick={() => app.updateCty()} disabled={app.ctyUpdating}>
        {app.ctyUpdating ? 'Atualizando…' : 'Atualizar pela internet'}
      </button>
      <button class="ghost" onclick={() => app.loadCty()}>Abrir arquivo…</button>
    </div>
  </div>
  <p class="note">
    Big CTY de Jim Reisert, AD1C (country-files.com). Sai versão nova quando surge país, expedição ou mudança de zona:
    atualize de vez em quando.
  </p>

  <h3>Sobre</h3>
  <p class="author">By <b>Edimilson Pereira de Lucena</b> <span class="mono">PR8EP</span></p>
  <p class="note">
    ZuluLog {VERSION} · software livre (GPL-3.0) · log guardado {app.storeKind === 'sqlite'
      ? 'no arquivo zululog.db, na pasta de dados do programa'
      : 'no navegador (modo de teste)'}.<br />Base de países: Jim Reisert, AD1C — country-files.com.
  </p>

  {#if error}<div class="error">{error}</div>{/if}

  {#snippet footer()}
    <button class="ghost" onclick={() => (app.settingsOpen = false)}>Cancelar</button>
    <button class="primary" onclick={save}>Salvar</button>
  {/snippet}
</Modal>

<style>
  h3 {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .cty {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .btns {
    display: flex;
    gap: 6px;
  }
  .author {
    margin: 0;
    font-size: 14px;
  }
  .author .mono {
    color: var(--accent);
    font-weight: 700;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .error {
    color: #fecaca;
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
  }
</style>
