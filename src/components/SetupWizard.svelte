<script lang="ts">
  import { t, lang, LANGS } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { isGrid } from '../lib/geo';
  import { dxccCountries, fillFromCall, followCall, stationEntity, withCountry } from '../lib/station';
  import CountryPick from './CountryPick.svelte';
  import GridMap from './GridMap.svelte';
  import { newProfile, PRESETS, rig, type RigProfile, type WsjtxSettings } from '../lib/rig.svelte';
  import { modelGroups } from '../lib/rigmodels';
  import Modal from './Modal.svelte';
  import RigForm from './RigForm.svelte';
  import ClusterForm from './ClusterForm.svelte';
  import LookupForm from './LookupForm.svelte';
  import { cluster, lookup, type ClusterSettings } from '../lib/net.svelte';
  import type { LookupSettings } from '../lib/qrz';

  const STEPS = [t('Estação'), t('Rádio'), 'WSJT-X / JTDX', t('Internet')];
  let step = $state(app.wizardStep);
  let error = $state('');

  let s = $state({ ...app.station });
  const noCells = new Map<string, never>();
  const ent = $derived(stationEntity(s, dxccCountries(app.cty.entities)));
  /** O país segue o indicativo até o operador escolher um na lista. */
  let picked = false;
  const callDone = () => !picked && (s = followCall(s, app.lookup(s.call.trim().toUpperCase())));
  let profiles = $state<RigProfile[]>($state.snapshot(rig.rigs.profiles) as RigProfile[]);
  let active = $state(rig.rigs.active);
  let presetIdx = $state(0);
  let w = $state<WsjtxSettings>({ ...rig.wsjtxCfg });
  // no primeiro uso já sugere ligar o cluster
  let c = $state<ClusterSettings>({ ...cluster.cfg, enabled: cluster.cfg.enabled || !app.station.call });
  let l = $state<LookupSettings>({ ...lookup.cfg });

  const current = $derived(profiles.find((p) => p.id === active));

  function addRig() {
    const p = newProfile(PRESETS[presetIdx]);
    profiles.push(p);
    active = p.id;
  }

  function checkStation(): boolean {
    s.call = s.call.trim().toUpperCase();
    s.grid = s.grid.trim();
    if (!/^[A-Z0-9/]{3,}$/.test(s.call)) {
      error = t('Informe o seu indicativo.');
      return false;
    }
    if (s.grid && !isGrid(s.grid)) {
      error = t('Grid inválido (ex.: GI75 ou GI75su).');
      return false;
    }
    return true;
  }

  function next() {
    error = '';
    if (step === 0 && !checkStation()) return;
    if (step === 1 && current && ['yaesu', 'yaesu-old', 'kenwood', 'icom'].includes(current.kind) && !current.port) {
      error = t('Escolha a porta COM do rádio (ou "Sem rádio por enquanto").');
      return;
    }
    if (step < STEPS.length - 1) step++;
    else finish();
  }

  async function finish() {
    if (!checkStation()) {
      step = 0;
      return;
    }
    if (s.grid.length >= 6) s.grid = s.grid.slice(0, 4).toUpperCase() + s.grid.slice(4).toLowerCase();
    else s.grid = s.grid.toUpperCase();
    app.saveStation({ ...fillFromCall(s, app.lookup(s.call)), txPwr: Number(s.txPwr) || 100 });
    rig.rigs = { profiles: $state.snapshot(profiles) as RigProfile[], active };
    rig.saveRigs();
    rig.wsjtxCfg = { ...w, port: Number(w.port) || 2237 };
    rig.saveWsjtx();
    lookup.save($state.snapshot(l) as LookupSettings);
    cluster.cfg = { ...c, port: Number(c.port) || 23 };
    cluster.save();
    app.wizardOpen = false;
    await rig.applyRig();
    await rig.applyWsjtx();
    await cluster.apply();
    app.notify(t('Configuração salva'));
  }

  async function close() {
    app.wizardOpen = false;
    await rig.afterTest();
  }

  /** Recarrega no idioma novo; se o operador desistir (QSO não gravado), a lista volta ao de agora. */
  async function langPicked(e: Event & { currentTarget: HTMLSelectElement }) {
    const el = e.currentTarget;
    if (!(await app.changeLang(el.value as typeof lang))) el.value = lang;
  }
</script>

<Modal title={t('Assistente de configuração')} onclose={close}>
  <ol class="steps">
    {#each STEPS as label, i (label)}
      <li class:done={i < step} class:cur={i === step}>
        <button class="ghost" onclick={() => (step = i)}><span class="n">{i + 1}</span>{label}</button>
      </li>
    {/each}
  </ol>

  {#if step === 0}
    <p class="lead">{t('Seus dados de estação. Vão em cada QSO e servem para calcular distância e rumo.')}</p>
    <div class="langrow">
      <label
        >{t('Idioma')}{lang === 'en' ? '' : ' / Language'}
        <select value={lang} onchange={langPicked}>
          {#each LANGS as [code, name] (code)}<option value={code}>{name}</option>{/each}
        </select>
      </label>
    </div>
    <div class="grid">
      <label>{t('Indicativo')} <input class="mono" bind:value={s.call} onchange={callDone} /></label>
      <label
        >{t('País')}
        <CountryPick
          value={s.country}
          onpick={(e) => {
            picked = true;
            s = withCountry(s, e);
          }}
        />
      </label>
      <label>{t('Nome')} <input bind:value={s.name} /></label>
      <label>QTH <input bind:value={s.qth} /></label>
      <label>{t('Grid locator')} <input class="mono" bind:value={s.grid} placeholder="AA00aa" /></label>
      <label>{t('Potência padrão (W)')} <input class="mono" type="number" bind:value={s.txPwr} min="0" /></label>
    </div>
    <div class="pickmap">
      <GridMap cells={noCells} home={s.grid.trim()} near={ent} onpick={(g) => (s.grid = g)} />
    </div>
    <p class="note">{t('Roda do mouse aproxima, arrastar move. Clique no seu local: o grid de 6 letras vai para o campo. Quanto mais perto, mais exato.')}</p>
  {:else if step === 1}
    <p class="lead">{t('Qual rádio o Papa Yankee Logger vai ler? Escolha o modelo: protocolo CAT e velocidade vêm prontos. Depois confira a porta e clique em')} <b>{t('Testar conexão')}</b>.</p>

    {#if profiles.length}
      <div class="rigs">
        {#each profiles as p (p.id)}
          <label class="pick" class:sel={active === p.id}>
            <input type="radio" name="wrig" value={p.id} bind:group={active} />
            <b>{p.name}</b>
          </label>
        {/each}
        <label class="pick" class:sel={!active}>
          <input type="radio" name="wrig" value="" bind:group={active} /> {t('Sem rádio por enquanto')}
        </label>
      </div>
    {/if}

    <div class="add">
      <select bind:value={presetIdx}>
        {#each modelGroups() as [mk, list] (mk)}<optgroup label={mk === 'Outros' ? t('Outros') : mk}>{#each list as [i, p] (i)}<option value={i}>{p.label}</option>{/each}</optgroup>{/each}
      </select>
      <button onclick={addRig}>{profiles.length ? t('Adicionar outro rádio') : t('Usar este rádio')}</button>
    </div>

    {#if current}
      {#key current.id}<RigForm profile={current} />{/key}
    {:else if !profiles.length}
      <p class="note">{t('Sem rádio, você digita a frequência à mão. Dá para configurar depois.')}</p>
    {/if}
  {:else if step === 3}
    <p class="lead">{t('Spots ao vivo do')} <b>{t('DX Cluster')}</b> {t('e consulta de indicativos no')} <b>{t('QRZ.com')}</b> ou <b>{t('HamQTH')}</b>{t('. Os dois são opcionais.')}</p>
    <h4>{t('DX Cluster')}</h4>
    <ClusterForm {c} />
    <h4>{t('Consulta de indicativos')}</h4>
    <LookupForm {l} />
  {:else}
    <p class="lead">{t('Se você usa FT8/FT4, o Papa Yankee Logger recebe os QSOs do WSJT-X ou do JTDX e grava sozinho.')}</p>
    <label class="ck big"><input type="checkbox" bind:checked={w.enabled} /> {t('Receber dados do WSJT-X / JTDX')}</label>
    <div class="grid">
      <label>{t('Porta UDP')} <input class="mono" type="number" bind:value={w.port} /></label>
      <label>{t('Multicast (opcional)')} <input class="mono" bind:value={w.multicast} placeholder="224.0.0.1" /></label>
    </div>
    <label class="ck"><input type="checkbox" bind:checked={w.autoLog} /> {t('Gravar sozinho cada QSO logado no WSJT-X/JTDX')}</label>
    <div class="box">
      <b>{t('No WSJT-X ou JTDX:')}</b> {t('File → Settings →')} <b>{t('Reporting')}</b> {t('→ marque')} <b>{t('Accept UDP requests')}</b>{t(', servidor')}
      <span class="mono">127.0.0.1</span>{t(', porta')} <span class="mono">{w.port}</span>.
      <br />{t('Se o WSJT-X controla o rádio pela porta COM, volte ao passo 2 e escolha o modelo')}
      <b>{t('"Pela frequência do WSJT-X / JTDX"')}</b>{t(': a porta COM só abre em um programa por vez.')}
    </div>
  {/if}

  {#if error}<div class="error">{error}</div>{/if}

  {#snippet footer()}
    {#if step > 0}<button class="ghost" onclick={() => (step -= 1)}>{t('Voltar')}</button>{/if}
    <span class="sp"></span>
    <button class="primary" onclick={next}>{step < STEPS.length - 1 ? t('Próximo') : t('Concluir')}</button>
  {/snippet}
</Modal>

<style>
  .steps {
    display: flex;
    gap: 6px;
    list-style: none;
    padding: 0;
    margin: 0 0 4px;
  }
  .steps li {
    flex: 1;
  }
  .steps button {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    justify-content: center;
    border-bottom: 2px solid var(--line);
    border-radius: 0;
    color: var(--muted);
  }
  .n {
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--panel-2);
    border: 1px solid var(--line-2);
    font-size: 12px;
  }
  .cur button {
    color: var(--text);
    border-bottom-color: var(--accent);
  }
  .cur .n {
    background: var(--accent-2);
    border-color: var(--accent);
  }
  .done .n {
    background: var(--f-ok, #15803d);
    border-color: var(--f-ok, #22c55e);
  }
  h4 {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
  }
  .lead {
    margin: 0;
    color: var(--muted);
    line-height: 1.5;
  }
  .lead b {
    color: var(--text);
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .rigs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .pick {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border: 1px solid var(--line-2);
    border-radius: 8px;
    font-size: 13px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    cursor: pointer;
  }
  .pick.sel {
    border-color: var(--accent);
    background: var(--s-acc, #22d3ee14);
  }
  .pick input {
    width: auto;
  }
  .add {
    display: flex;
    gap: 8px;
  }
  .add select {
    flex: 1;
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
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
  }
  .box {
    border: 1px solid var(--line-2);
    background: var(--panel-2);
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--muted);
  }
  .box b {
    color: var(--text);
  }
  .error {
    color: var(--t-bad, #fecaca);
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
  }
  .sp {
    flex: 1;
  }
  .pickmap {
    display: flex;
    flex-direction: column;
    flex: none;
    height: 200px;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
  }
  .langrow {
    max-width: 260px;
    margin-bottom: 8px;
  }
</style>
