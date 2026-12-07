<script lang="ts">
  import { onMount } from 'svelte';
  import { app, VERSION } from '../lib/app.svelte';
  import { isGrid } from '../lib/geo';
  import { KIND_LABEL, PRESETS, newProfile, rig, type RigProfile, type WsjtxSettings } from '../lib/rig.svelte';
  import Modal from './Modal.svelte';

  type Tab = 'estacao' | 'radio' | 'wsjtx' | 'sobre';
  const TABS: [Tab, string][] = [
    ['estacao', 'Estação'],
    ['radio', 'Rádio'],
    ['wsjtx', 'WSJT-X / JTDX'],
    ['sobre', 'Base e sobre'],
  ];

  let tab = $state<Tab>(app.settingsTab);
  let s = $state({ ...app.station });
  let profiles = $state<RigProfile[]>($state.snapshot(rig.rigs.profiles) as RigProfile[]);
  let active = $state(rig.rigs.active);
  let editId = $state(rig.rigs.active || rig.rigs.profiles[0]?.id || '');
  let w = $state<WsjtxSettings>({ ...rig.wsjtxCfg });
  let ports = $state<string[]>([]);
  let presetIdx = $state(0);
  let error = $state('');

  const editing = $derived(profiles.find((p) => p.id === editId));
  const hint = $derived(editing ? PRESETS.find((p) => p.kind === editing.kind && editing.name && p.label.startsWith(editing.name))?.hint : '');

  onMount(refreshPorts);
  async function refreshPorts() {
    ports = await rig.listPorts();
  }

  function addRig() {
    const p = newProfile(PRESETS[presetIdx]);
    if (ports.length === 1) p.port = ports[0];
    profiles.push(p);
    editId = p.id;
    if (!active) active = p.id;
  }

  function removeRig(id: string) {
    profiles = profiles.filter((p) => p.id !== id);
    if (active === id) active = '';
    if (editId === id) editId = profiles[0]?.id ?? '';
  }

  const isSerial = (p: RigProfile) => ['yaesu', 'yaesu-old', 'kenwood', 'icom'].includes(p.kind);

  async function save() {
    s.call = s.call.trim().toUpperCase();
    s.grid = s.grid.trim();
    if (!/^[A-Z0-9/]{3,}$/.test(s.call)) {
      tab = 'estacao';
      error = 'Informe o seu indicativo.';
      return;
    }
    if (s.grid && !isGrid(s.grid)) {
      tab = 'estacao';
      error = 'Grid inválido (ex.: GI85 ou GI85ma).';
      return;
    }
    const act = profiles.find((p) => p.id === active);
    if (act && isSerial(act) && !act.port) {
      tab = 'radio';
      editId = act.id;
      error = `Escolha a porta COM do ${act.name}.`;
      return;
    }
    if (s.grid.length >= 6) s.grid = s.grid.slice(0, 4).toUpperCase() + s.grid.slice(4).toLowerCase();
    else s.grid = s.grid.toUpperCase();
    app.saveStation({ ...s, txPwr: Number(s.txPwr) || 100 });

    const rigChanged = JSON.stringify(rig.rigs) !== JSON.stringify({ profiles, active });
    rig.rigs = { profiles: $state.snapshot(profiles) as RigProfile[], active };
    rig.saveRigs();
    if (rigChanged) await rig.applyRig();

    const wChanged = JSON.stringify(rig.wsjtxCfg) !== JSON.stringify(w);
    rig.wsjtxCfg = { ...w, port: Number(w.port) || 2237 };
    rig.saveWsjtx();
    if (wChanged) await rig.applyWsjtx();

    app.settingsOpen = false;
  }
</script>

<Modal title="Configurações" onclose={() => (app.settingsOpen = false)}>
  <div class="tabs" role="tablist">
    {#each TABS as [id, label] (id)}
      <button class="tab" class:sel={tab === id} role="tab" aria-selected={tab === id} onclick={() => (tab = id)}>{label}</button>
    {/each}
  </div>

  {#if tab === 'estacao'}
    <div class="grid">
      <label>Indicativo <input class="mono" bind:value={s.call} placeholder="PR8EP" /></label>
      <label>Grid locator <input class="mono" bind:value={s.grid} placeholder="GI85ma" /></label>
      <label>Nome <input bind:value={s.name} /></label>
      <label>QTH <input bind:value={s.qth} /></label>
      <label>Potência padrão (W) <input class="mono" type="number" bind:value={s.txPwr} min="0" /></label>
    </div>
  {:else if tab === 'radio'}
    <div class="riglist">
      {#each profiles as p (p.id)}
        <div class="rigrow" class:sel={editId === p.id}>
          <label class="use" title="Rádio em uso">
            <input type="radio" name="active" value={p.id} bind:group={active} />
          </label>
          <button class="ghost rigname" onclick={() => (editId = p.id)}>
            <b>{p.name}</b>
            <small>{KIND_LABEL[p.kind]}{isSerial(p) ? ` · ${p.port || 'sem porta'} · ${p.baud}` : ''}</small>
          </button>
          <button class="ghost danger small" onclick={() => removeRig(p.id)}>Remover</button>
        </div>
      {/each}
      <div class="rigrow none">
        <label class="use"><input type="radio" name="active" value="" bind:group={active} /></label>
        <span class="muted">Nenhum rádio (digito a frequência)</span>
      </div>
    </div>

    <div class="add">
      <select bind:value={presetIdx}>
        {#each PRESETS as p, i (p.label)}<option value={i}>{p.label}</option>{/each}
      </select>
      <button onclick={addRig}>Adicionar rádio</button>
    </div>

    {#if editing}
      <div class="edit">
        <div class="grid">
          <label>Nome <input bind:value={editing.name} /></label>
          <label
            >Protocolo
            <select bind:value={editing.kind}>
              {#each Object.entries(KIND_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
            </select>
          </label>
          {#if isSerial(editing)}
            <label
              >Porta COM
              <span class="inline">
                <select bind:value={editing.port}>
                  <option value="">— escolha —</option>
                  {#each ports as port (port)}<option value={port}>{port}</option>{/each}
                  {#if editing.port && !ports.includes(editing.port)}<option value={editing.port}>{editing.port} (não achada)</option>{/if}
                </select>
                <button class="ghost small" onclick={refreshPorts} title="Procurar portas de novo">↻</button>
              </span>
            </label>
            <label
              >Velocidade
              <select bind:value={editing.baud}>
                {#each [4800, 9600, 19200, 38400, 57600, 115200] as b (b)}<option value={b}>{b}</option>{/each}
              </select>
            </label>
            {#if editing.kind === 'icom'}
              <label
                >Endereço CI-V (hex)
                <input
                  class="mono"
                  value={editing.civAddr.toString(16).toUpperCase()}
                  onchange={(e) => editing && (editing.civAddr = parseInt(e.currentTarget.value, 16) || 0x94)}
                />
              </label>
            {/if}
            <label
              >Leitura a cada (ms)
              <input class="mono" type="number" min="200" max="5000" step="100" bind:value={editing.pollMs} />
            </label>
            <div class="checks">
              <label class="ck"><input type="checkbox" bind:checked={editing.dtr} /> DTR ligado</label>
              <label class="ck"><input type="checkbox" bind:checked={editing.rts} /> RTS ligado</label>
            </div>
          {:else if editing.kind === 'rigctld'}
            <label>Endereço <input class="mono" bind:value={editing.host} /></label>
            <label>Porta TCP <input class="mono" type="number" bind:value={editing.tcpPort} /></label>
          {/if}
        </div>
        {#if hint}<p class="note">💡 {hint}</p>{/if}
        {#if isSerial(editing)}
          <p class="note">
            DTR e RTS ficam desligados: em vários rádios eles acionam PTT ou CW. Só ligue se a sua interface precisar.
            {#if !ports.length}<br /><b class="warn">Nenhuma porta COM encontrada. O cabo está ligado e o driver instalado?</b>{/if}
          </p>
        {/if}
      </div>
    {/if}

    {#if rig.live.error && rig.active}
      <p class="error">{rig.active.name}: {rig.live.error}</p>
    {/if}
  {:else if tab === 'wsjtx'}
    <label class="ck big"><input type="checkbox" bind:checked={w.enabled} /> Receber dados do WSJT-X / JTDX</label>
    <div class="grid">
      <label>Porta UDP <input class="mono" type="number" bind:value={w.port} /></label>
      <label>Multicast (opcional) <input class="mono" bind:value={w.multicast} placeholder="224.0.0.1" /></label>
    </div>
    <label class="ck"><input type="checkbox" bind:checked={w.autoLog} /> Gravar sozinho cada QSO que o WSJT-X/JTDX logar</label>
    <p class="note">
      No WSJT-X: <b>File → Settings → Reporting</b>, marque <b>Accept UDP requests</b> e deixe o servidor UDP em
      <span class="mono">127.0.0.1</span> porta <span class="mono">2237</span>. No JTDX é a mesma tela. Se usa JTAlert ou
      GridTracker junto, coloque <span class="mono">224.0.0.1</span> nos dois lados (multicast) para todos receberem.
    </p>
    <p class="note">
      Se o WSJT-X já controla o rádio pela porta COM, escolha o rádio <b>"Pela frequência do WSJT-X / JTDX"</b> na aba Rádio:
      a porta COM só abre em um programa por vez.
    </p>
    {#if rig.wsjtxError}<p class="error">{rig.wsjtxError}</p>{/if}
  {:else}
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
  {/if}

  {#if error}<div class="error">{error}</div>{/if}

  {#snippet footer()}
    <button class="ghost" onclick={() => (app.settingsOpen = false)}>Cancelar</button>
    <button class="primary" onclick={save}>Salvar</button>
  {/snippet}
</Modal>

<style>
  .tabs {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid var(--line);
    margin: -4px 0 4px;
  }
  .tab {
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--muted);
    padding: 6px 12px;
  }
  .tab.sel {
    color: var(--text);
    border-bottom-color: var(--accent);
  }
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
  .riglist {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .rigrow {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .rigrow.sel {
    border-color: var(--accent);
  }
  .rigrow.none {
    border-style: dashed;
  }
  .use {
    flex-direction: row;
  }
  .use input {
    width: auto;
  }
  .rigname {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    text-align: left;
    padding: 4px;
  }
  .rigname small {
    color: var(--muted);
    font-size: 11px;
  }
  .small {
    padding: 3px 8px;
    font-size: 12px;
  }
  .add {
    display: flex;
    gap: 8px;
  }
  .add select {
    flex: 1;
  }
  .edit {
    border-top: 1px solid var(--line);
    padding-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .inline {
    display: flex;
    gap: 4px;
  }
  .checks {
    display: flex;
    gap: 16px;
    align-items: flex-end;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: 13px;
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
  .muted {
    color: var(--muted);
    font-size: 13px;
  }
  .warn {
    color: var(--warn);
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
  .note b {
    color: var(--text);
  }
  .error {
    color: #fecaca;
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
    margin: 0;
  }
</style>
