<script lang="ts">
  import { registro } from '../lib/registro.svelte';
  import PrefsForm from './PrefsForm.svelte';
  import GridMap from './GridMap.svelte';
  import { prefs } from '../lib/prefs.svelte';
  import type { Prefs } from '../lib/prefs';
  import { emailOk } from '../lib/registro';
  import { skin, SKINS } from '../lib/skin.svelte';
  import { ask } from '../lib/ask.svelte';
  import { t, lang, LANGS } from '../lib/i18n';
  import { fillFromCall, iaruRegion, withCountry } from '../lib/station';
  import { app, VERSION, type SettingsTab } from '../lib/app.svelte';
  import { cluster, lookup, type ClusterSettings } from '../lib/net.svelte';
  import type { LookupSettings } from '../lib/qrz';
  import ClusterForm from './ClusterForm.svelte';
  import LookupForm from './LookupForm.svelte';
  import DbTab from './DbTab.svelte';
  import { isGrid } from '../lib/geo';
  import { KIND_LABEL, PRESETS, newProfile, rig, type RigProfile, type WsjtxSettings } from '../lib/rig.svelte';
  import { modelGroups } from '../lib/rigmodels';
  import Modal from './Modal.svelte';
  import RigForm from './RigForm.svelte';
  import RotorForm from './RotorForm.svelte';
  import { updater } from '../lib/update.svelte';
  import { tools } from '../lib/tools.svelte';
  import { rotor, isSerialRotor, type RotorSettings } from '../lib/rotor.svelte';
  import { keyer, type KeyerSettings } from '../lib/keyer.svelte';
  import KeyerForm from './KeyerForm.svelte';
  import AlertForm from './AlertForm.svelte';
  import LinksForm from './LinksForm.svelte';
  import ClubForm from './ClubForm.svelte';
  import VoiceForm from './VoiceForm.svelte';
  import { links } from '../lib/links.svelte';
  import { portClash, type LinkSettings } from '../lib/linkcfg';
  import { alerts, type AlertSettings } from '../lib/alerts.svelte';

  const noCells = new Map<string, never>();
  type Tab = SettingsTab;
  const TABS: [Tab, string][] = [
    ['estacao', t('Estação')],
    ['preferencias', t('Preferências')],
    ['radio', t('Rádio')],
    ['rotor', t('Rotor')],
    ['cw', 'CW'],
    ['voz', t('Voz')],
    ['wsjtx', 'WSJT-X'],
    ['cluster', t('DX Cluster')],
    ['alertas', t('Alertas')],
    ['programas', t('Programas')],
    ['clubes', t('Clubes')],
    ['qrz', t('QRZ / HamQTH')],
    ['banco', t('Banco de dados')],
    ['sobre', t('Base de países e versão')],
  ];

  let regEmail = $state(registro.cfg.email);
  let pf = $state<Prefs>({ ...prefs.cfg, bands: [...prefs.cfg.bands], modes: [...prefs.cfg.modes] });
  let tab = $state<Tab>(app.settingsTab);
  let s = $state({ ...app.station });
  let profName = $state(app.profile.name);
  /** Países da base, em ordem; os que só valem no WAE não são países do DXCC. */
  const countries = $derived(app.cty.entities.filter((e) => !e.waeOnly).sort((a, b) => a.name.localeCompare(b.name)));
  const ent = $derived(countries.find((e) => (s.dxcc.trim() ? String(e.dxcc) === s.dxcc.trim() : e.name === s.country)));
  const region = $derived(iaruRegion(ent));
  function pickCountry(name: string) {
    const e = countries.find((x) => x.name === name);
    if (e) s = withCountry(s, e);
  }
  function pickProfile(id: string) {
    app.switchProfile(id);
    s = { ...app.station };
    profName = app.profile.name;
  }
  function addProf() {
    app.newProfile(t('Perfil {0}', app.profiles.list.length + 1), { ...s, txPwr: Number(s.txPwr) || 100 });
    profName = app.profile.name;
  }
  async function delProf() {
    if (!(await ask(t('Apagar o perfil "{0}"? Os QSOs já gravados não mudam.', app.profile.name), true))) return;
    app.deleteProfile(app.profiles.active);
    s = { ...app.station };
    profName = app.profile.name;
  }
  let profiles = $state<RigProfile[]>($state.snapshot(rig.rigs.profiles) as RigProfile[]);
  let active = $state(rig.rigs.active);
  let editId = $state(rig.rigs.active || rig.rigs.profiles[0]?.id || '');
  let w = $state<WsjtxSettings>({ ...rig.wsjtxCfg });
  let presetIdx = $state(0);
  let c = $state<ClusterSettings>({ ...cluster.cfg });
  let l = $state<LookupSettings>({ ...lookup.cfg });
  let ro = $state<RotorSettings>($state.snapshot(rotor.cfg) as RotorSettings);
  let al = $state<AlertSettings>($state.snapshot(alerts.cfg) as AlertSettings);
  let kc = $state<KeyerSettings>($state.snapshot(keyer.cfg) as KeyerSettings);
  let lk = $state<LinkSettings>($state.snapshot(links.cfg) as LinkSettings);
  let error = $state('');

  const editing = $derived(profiles.find((p) => p.id === editId));

  async function close() {
    app.settingsOpen = false;
    await rig.afterTest();
    await rotor.afterTest();
  }

  function openWizard() {
    app.settingsOpen = false;
    app.openWizard(1);
  }

  function addRig() {
    const p = newProfile(PRESETS[presetIdx]);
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
    const oldCall = app.station.call;
    s.call = s.call.trim().toUpperCase();
    s.grid = s.grid.trim();
    if (!/^[A-Z0-9/]{3,}$/.test(s.call)) {
      tab = 'estacao';
      error = t('Informe o seu indicativo.');
      return;
    }
    if (s.grid && !isGrid(s.grid)) {
      tab = 'estacao';
      error = t('Grid inválido (ex.: GI85 ou GI85ma).');
      return;
    }
    const act = profiles.find((p) => p.id === active);
    if (act && isSerial(act) && !act.port) {
      tab = 'radio';
      editId = act.id;
      error = t('Escolha a porta COM do {0}.', act.name);
      return;
    }
    if (ro.enabled && isSerialRotor(ro.kind) && !ro.port) {
      tab = 'rotor';
      error = t('Escolha a porta COM do rotor.');
      return;
    }
    if (ro.enabled && isSerialRotor(ro.kind) && act && isSerial(act) && act.port === ro.port) {
      tab = 'rotor';
      error = t('A {0} já é do rádio; o rotor precisa de outra porta.', ro.port);
      return;
    }
    const clash = portClash(lk, w.enabled ? Number(w.port) || 2237 : null);
    if (clash) {
      tab = 'programas';
      error = t('Duas escutas na mesma porta: {0}. Mude uma delas.', clash);
      return;
    }
    if (ro.enabled && ro.server && ro.kind === 'rotctld' && Number(ro.tcpPort) === Number(ro.serverPort) && /^(127\.|localhost$)/.test(ro.host.trim())) {
      tab = 'rotor';
      error = t('A porta do servidor para o Gpredict ({0}) é a mesma do rotctld do rotor: use outra (ex.: 4535).', ro.serverPort);
      return;
    }
    if ((kc.kind === 'winkeyer' || kc.kind === 'serial') && !kc.port) {
      tab = 'cw';
      error = t('Escolha a porta COM do manipulador de CW.');
      return;
    }
    if ((kc.kind === 'winkeyer' || kc.kind === 'serial') && ((act && isSerial(act) && act.port === kc.port) || (ro.enabled && isSerialRotor(ro.kind) && ro.port === kc.port))) {
      tab = 'cw';
      error = t('A {0} já é do rádio ou do rotor: para chavear pela porta do CAT escolha "Linha DTR/RTS da porta do CAT".', kc.port);
      return;
    }
    if (s.grid.length >= 6) s.grid = s.grid.slice(0, 4).toUpperCase() + s.grid.slice(4).toLowerCase();
    else s.grid = s.grid.toUpperCase();
    s = fillFromCall(s, app.lookup(s.call));
    app.saveStation({ ...s, txPwr: Number(s.txPwr) || 100 });
    app.renameProfile(profName);

    const rigChanged = JSON.stringify(rig.rigs) !== JSON.stringify({ profiles, active });
    rig.rigs = { profiles: $state.snapshot(profiles) as RigProfile[], active };
    rig.saveRigs();
    await rig.afterTest();
    if (rigChanged) await rig.applyRig();

    // direções e descanso são só da tela: mudar uma não derruba o rotor
    const link = () => JSON.stringify({ ...rotor.cfg, dirs: null, park: null });
    const roBefore = link();
    rotor.save({ ...($state.snapshot(ro) as RotorSettings), baud: Number(ro.baud) || 9600, tcpPort: Number(ro.tcpPort) || 4533 });
    await rotor.afterTest();
    if (link() !== roBefore) await rotor.apply();

    const kChanged = JSON.stringify({ ...keyer.cfg, wpm: 0, memories: [] }) !== JSON.stringify({ ...kc, wpm: 0, memories: [] });
    keyer.cfg = { ...(kc as KeyerSettings), wpm: Math.max(5, Math.min(60, Number(kc.wpm) || 22)) };
    keyer.save();
    if (kChanged) await keyer.apply();
    else await keyer.setWpm(keyer.cfg.wpm);

    prefs.save({ ...($state.snapshot(pf) as Prefs), qsyKHz: Math.max(1, Number(pf.qsyKHz) || 10) });

    alerts.cfg = $state.snapshot(al) as AlertSettings;
    alerts.save();

    const lkNew = $state.snapshot(lk) as LinkSettings;
    lkNew.programs = lkNew.programs.filter((p) => p.path.trim());
    const lkChanged = JSON.stringify({ ...links.cfg, programs: [] }) !== JSON.stringify({ ...lkNew, programs: [] });
    links.cfg = lkNew;
    links.save();
    if (lkChanged) await links.apply();

    const wChanged = JSON.stringify(rig.wsjtxCfg) !== JSON.stringify(w);
    rig.wsjtxCfg = { ...w, port: Number(w.port) || 2237 };
    rig.saveWsjtx();
    if (wChanged) await rig.applyWsjtx();

    lookup.save($state.snapshot(l) as LookupSettings);

    // o cluster entra com o indicativo: se ele mudou, reconecta
    const callChanged = oldCall !== s.call;
    const cChanged = JSON.stringify(cluster.cfg) !== JSON.stringify(c) || callChanged;
    cluster.cfg = { ...c, port: Number(c.port) || 23 };
    cluster.save();
    if (cChanged) await cluster.apply();

    app.settingsOpen = false;
  }

  /** Recarrega no idioma novo; se o operador desistir (QSO não gravado), a lista volta ao de agora. */
  async function langPicked(e: Event & { currentTarget: HTMLSelectElement }) {
    const el = e.currentTarget;
    if (!(await app.changeLang(el.value as typeof lang))) el.value = lang;
  }
</script>

<Modal title={t('Configurações')} onclose={close} width={tab === 'estacao' ? 'min(980px, 94vw)' : undefined}>
  <div class="tabs" role="tablist">
    {#each TABS as [id, label] (id)}
      <button class="tab" class:sel={tab === id} role="tab" aria-selected={tab === id} onclick={() => (tab = id)}>{label}</button>
    {/each}
  </div>

  {#if tab === 'estacao'}
    <div class="profbar">
      <label
        >{t('Perfil')}
        <select value={app.profiles.active} onchange={(e) => pickProfile(e.currentTarget.value)}>
          {#each app.profiles.list as p (p.id)}<option value={p.id}>{p.name} · {p.station.call || '—'}</option>{/each}
        </select>
      </label>
      <label>{t('Nome do perfil')} <input bind:value={profName} placeholder={t('Casa, Portátil, POTA…')} /></label>
      <button class="small" onclick={addProf} title={t('Novo perfil com os dados abaixo; depois mude o que for diferente')}>+ {t('Novo perfil')}</button>
      <button class="small ghost" onclick={delProf} disabled={app.profiles.list.length < 2}>{t('Apagar')}</button>
    </div>
    <p class="muted hint">{t('Cada perfil tem a sua estação (indicativo, local, grid, equipamento, POTA/SOTA) e lembra o Station Location do LoTW. Trocar de perfil descarta o que não foi salvo nesta aba.')}</p>
    <div class="st2">
      <div class="col">
        <div class="grid">
          <label>{t('Indicativo')} <input class="mono" bind:value={s.call} /></label>
          <label>{t('Operador')} <input class="mono" bind:value={s.operator} placeholder={t('se não for o dono do indicativo')} /></label>
          <label title={t('Só quando a estação é de outra pessoa ou clube (OWNER_CALLSIGN do ADIF)')}>{t('Dono da estação')} <input class="mono" bind:value={s.owner} placeholder={t('se for outro indicativo')} /></label>
          <label>{t('Potência padrão (W)')} <input class="mono" type="number" bind:value={s.txPwr} min="0" /></label>
        </div>

        <h4>{t('Grid locator')}</h4>
        <input class="mono" aria-label={t('Grid locator')} bind:value={s.grid} placeholder="AA00aa" />
        <div class="pickmap">
          <GridMap cells={noCells} home={s.grid.trim()} near={ent} onpick={(g) => (s.grid = g)} />
        </div>
        <p class="muted hint">{t('Roda do mouse aproxima, arrastar move. Clique no seu local: o grid de 6 letras vai para o campo. Quanto mais perto, mais exato.')}</p>

        <h4>
          {t('País e zonas')}
          <button class="small" onclick={() => (s = fillFromCall(s, app.lookup(s.call.trim().toUpperCase()), true))} disabled={!s.call.trim()} title={t('Pega país, DXCC, zonas CQ e ITU e continente da base de países')}>{t('Preencher pelo indicativo')}</button>
        </h4>
        <label
          >{t('País')}
          <select value={s.country} onchange={(e) => pickCountry(e.currentTarget.value)}>
            {#if !countries.some((e) => e.name === s.country)}<option value={s.country}>{s.country || '—'}</option>{/if}
            {#each countries as e (e.name)}<option value={e.name}>{e.name} ({e.prefix})</option>{/each}
          </select>
        </label>
        <div class="grid g5">
          <label>{t('Nº DXCC')} <input class="mono" bind:value={s.dxcc} inputmode="numeric" /></label>
          <label>{t('Zona CQ')} <input class="mono" bind:value={s.cqz} inputmode="numeric" /></label>
          <label>{t('Zona ITU')} <input class="mono" bind:value={s.ituz} inputmode="numeric" /></label>
          <label>{t('Continente')} <input class="mono" bind:value={s.cont} maxlength="2" /></label>
          <label title={t('Calculada pelo país')}>{t('Região IARU')} <input class="mono" value={region ?? '—'} readonly tabindex="-1" /></label>
        </div>
      </div>

      <div class="col">
        <div class="grid">
          <label>{t('Nome')} <input bind:value={s.name} /></label>
          <label>QTH <input bind:value={s.qth} /></label>
          <label class="wide">{t('Rua e número')} <input bind:value={s.street} /></label>
          <label>{t('Cidade')} <input bind:value={s.city} placeholder={s.qth} /></label>
          <label>{t('CEP')} <input class="mono" bind:value={s.zip} /></label>
          <label>{t('Estado / UF')} <input bind:value={s.state} /></label>
          <label>{t('Município / condado')} <input bind:value={s.county} /></label>
          <label class="wide">E-mail <input bind:value={s.email} /></label>
        </div>

        <h4>{t('Equipamento e referências')}</h4>
        <div class="grid">
          <label>{t('Rádio')} <input bind:value={s.rig} /></label>
          <label>{t('Antena')} <input bind:value={s.antenna} /></label>
          <label>IOTA <input class="mono" bind:value={s.iota} placeholder="EU-005" /></label>
          <label>SOTA <input class="mono" bind:value={s.sota} placeholder="G/LD-001" /></label>
          <label>POTA <input class="mono" bind:value={s.pota} placeholder="US-0001" /></label>
          <label>WWFF <input class="mono" bind:value={s.wwff} placeholder="DLFF-0001" /></label>
          <label title={t('Outra atividade ou grupo que não tem campo próprio (MY_SIG do ADIF)')}>{t('Atividade especial')} <input bind:value={s.sig} placeholder="MY_SIG" /></label>
          <label>{t('Referência na atividade')} <input bind:value={s.sigInfo} placeholder="MY_SIG_INFO" /></label>
        </div>
        <p class="muted hint">{t('Esses dados vão em cada QSO novo (campos MY_ do ADIF) e no cartão QSL.')}</p>

        <h4>{t('Programa')}</h4>
        <div class="grid">
          <label
            >{t('Aparência')}
            <select value={skin.id} onchange={(e) => skin.set(e.currentTarget.value)}>
              {#each SKINS as [id, name] (id)}<option value={id}>{t(name)}</option>{/each}
            </select></label
          >
          <label
            >{t('Idioma')}{lang === 'en' ? '' : ' / Language'}
            <select value={lang} onchange={langPicked}>
              {#each LANGS as [code, name] (code)}<option value={code}>{name}</option>{/each}
            </select>
          </label>
        </div>
        <div class="reg">
          <label class="ck"
            ><input type="checkbox" checked={registro.cfg.choice === 'yes'} onchange={(e) => registro.set(e.currentTarget.checked, regEmail)} />
            {t('Avisar o autor (PR8EP) que uso o ZuluLog: indicativo, grid de 4 letras, versão e idioma, uma vez por versão')}</label
          >
          {#if registro.cfg.choice === 'yes'}
            <label
              >{t('E-mail para aviso de versão nova (opcional)')}
              <input type="email" bind:value={regEmail} onchange={() => emailOk(regEmail) && registro.set(true, regEmail)} />
            </label>
          {/if}
        </div>
      </div>
    </div>
  {:else if tab === 'preferencias'}
    <PrefsForm bind:pf />
  {:else if tab === 'radio'}
    <div class="riglist">
      {#each profiles as p (p.id)}
        <div class="rigrow" class:sel={editId === p.id}>
          <label class="use" title={t('Rádio em uso')}>
            <input type="radio" name="active" value={p.id} bind:group={active} />
          </label>
          <button class="ghost rigname" onclick={() => (editId = p.id)}>
            <b>{p.name}</b>
            <small>{KIND_LABEL[p.kind]}{isSerial(p) ? ` · ${p.port || t('sem porta')} · ${p.baud}` : ''}</small>
          </button>
          <button class="ghost danger small" onclick={() => removeRig(p.id)}>{t('Remover')}</button>
        </div>
      {/each}
      <div class="rigrow none">
        <label class="use"><input type="radio" name="active" value="" bind:group={active} /></label>
        <span class="muted">{t('Nenhum rádio (digito a frequência)')}</span>
      </div>
    </div>

    <div class="add">
      <select bind:value={presetIdx}>
        {#each modelGroups() as [mk, list] (mk)}<optgroup label={mk === 'Outros' ? t('Outros') : mk}>{#each list as [i, p] (i)}<option value={i}>{p.label}</option>{/each}</optgroup>{/each}
      </select>
      <button onclick={addRig}>{t('Adicionar rádio')}</button>
    </div>

    <label class="ck"><input type="checkbox" bind:checked={rig.spotMode} onchange={() => rig.saveSpotMode()} /> {t('Ao clicar num spot do cluster, trocar também o modo do rádio (SSB → LSB/USB, CW, FT8/RTTY → DATA-U)')}</label>

    {#if editing}
      <div class="edit">
        {#key editing.id}<RigForm profile={editing} />{/key}
      </div>
    {/if}

    {#if rig.live.error && rig.active}
      <p class="error">{rig.active.name}: {rig.live.error}</p>
    {/if}
  {:else if tab === 'rotor'}
    <RotorForm r={ro} grid={s.grid} />
    {#if rotor.live.error && rotor.cfg.enabled}<p class="error">{t('Rotor: {0}', rotor.live.error)}</p>{/if}
  {:else if tab === 'cw'}
    <KeyerForm k={kc} />
    {#if keyer.error && keyer.on}<p class="error">CW: {keyer.error}</p>{/if}
  {:else if tab === 'wsjtx'}
    <label class="ck big"><input type="checkbox" bind:checked={w.enabled} /> {t('Receber dados do WSJT-X / JTDX')}</label>
    <div class="grid">
      <label>{t('Porta UDP')} <input class="mono" type="number" bind:value={w.port} /></label>
      <label>{t('Multicast (opcional)')} <input class="mono" bind:value={w.multicast} placeholder="224.0.0.1" /></label>
    </div>
    <label class="ck"><input type="checkbox" bind:checked={w.autoLog} /> {t('Gravar sozinho cada QSO que o WSJT-X/JTDX logar')}</label>
    <label class="ck"><input type="checkbox" bind:checked={w.lan} /> {t('Aceitar também de outro micro da rede (WSJT-X/JTDX em outro PC)')}</label>
    <p class="note">
      {t('No WSJT-X:')} <b>{t('File → Settings → Reporting')}</b>{t(', marque')} <b>{t('Accept UDP requests')}</b> {t('e deixe o servidor UDP em')}
      <span class="mono">127.0.0.1</span> {t('porta')} <span class="mono">2237</span>{t('. No JTDX é a mesma tela. Se usa JTAlert ou GridTracker junto, coloque')} <span class="mono">224.0.0.1</span> {t('nos dois lados (multicast) para todos receberem.')}
    </p>
    <p class="note">
      {t('Se o WSJT-X já controla o rádio pela porta COM, escolha o rádio')} <b>{t('"Pela frequência do WSJT-X / JTDX"')}</b> {t('na aba Rádio: a porta COM só abre em um programa por vez.')}
    </p>
    {#if rig.wsjtxError}<p class="error">{rig.wsjtxError}</p>{/if}
  {:else if tab === 'cluster'}
    <ClusterForm {c} />
  {:else if tab === 'alertas'}
    <AlertForm a={al} />
  {:else if tab === 'programas'}
    <LinksForm k={lk} />
  {:else if tab === 'clubes'}
    <ClubForm />
  {:else if tab === 'voz'}
    <VoiceForm />
  {:else if tab === 'qrz'}
    <LookupForm {l} />
  {:else if tab === 'banco'}
    <DbTab />
  {:else}
    <h3>{t('Base de países')}</h3>
    <div class="cty">
      <span><b>{app.cty.size}</b> {t('entidades · base de {0}', app.ctyDate.split('-').reverse().join('/'))}</span>
      <div class="btns">
        <button onclick={() => app.updateCty()} disabled={app.ctyUpdating}>
          {app.ctyUpdating ? t('Atualizando…') : t('Atualizar pela internet')}
        </button>
        <button class="ghost" onclick={() => app.loadCty()}>{t('Abrir arquivo…')}</button>
      </div>
    </div>
    <p class="note">
      {t('Big CTY de Jim Reisert, AD1C (country-files.com). Sai versão nova quando surge país, expedição ou mudança de zona: atualize de vez em quando.')}
    </p>

    <h3>{t('Versão')}</h3>
    <p class="author">By <b>{t('Edimilson Pereira de Lucena')}</b> <span class="mono">{t('PR8EP')}</span> · <button class="ghost" onclick={() => { close(); tools.run('about'); }}>{t('Sobre o ZuluLog, licença e créditos…')}</button></p>
    <p class="note">
      {t('ZuluLog {0} · software livre (GPL-3.0) · log guardado {1}.', VERSION, app.storeKind === 'sqlite'
        ? t('no arquivo zululog.db, na pasta de dados do programa')
        : t('no navegador (modo de teste)'))}<br />{t('Base de países: Jim Reisert, AD1C — country-files.com.')}
    </p>
    <div class="cty">
      <span>
        {#if updater.checking}{t('Procurando…')}{:else if updater.error}{t('Não consegui ver: {0}', updater.error)}{:else if updater.latest}{t('Última versão publicada:')} <b>{updater.latest.version}</b>{updater.available ? t(' — tem versão nova!') : updater.muted ? t(' — tem versão nova; você pediu para não avisar dela.') : t(' — você está em dia.')}{:else}{t('Atualizações vêm do GitHub (github.com/engenhariaspark/zululog).')}{/if}
      </span>
      <div class="btns">
        <button onclick={() => updater.check(true)} disabled={updater.checking || updater.progress !== null}>{t('Procurar atualização')}</button>
        {#if updater.available}<button class="primary" onclick={() => updater.install()} disabled={updater.progress !== null}>{updater.progress !== null ? (updater.progress < 0 ? t('Instalando…') : t('Baixando {0}%', updater.progress)) : updater.automatic ? t('Atualizar agora') : t('Baixar')}</button>{/if}
      </div>
    </div>
  {/if}

  {#if error}<div class="error">{error}</div>{/if}

  {#snippet footer()}
    <button class="ghost" onclick={openWizard}>{t('Assistente…')}</button>
    <span class="sp"></span>
    <button class="ghost" onclick={close}>{t('Cancelar')}</button>
    <button class="primary" onclick={save}>{t('Salvar')}</button>
  {/snippet}
</Modal>

<style>
  .sp {
    flex: 1;
  }
  .tabs {
    display: flex;
    gap: 4px;
    border-bottom: 1px solid var(--line);
    margin: -4px 0 4px;
    flex-wrap: wrap;
  }
  .tab {
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--muted);
    padding: 6px 7px;
    font-size: 13px;
    white-space: nowrap;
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
  .st2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 22px;
  }
  .st2 .col {
    min-width: 0;
  }
  @media (max-width: 860px) {
    .st2 {
      grid-template-columns: 1fr;
      gap: 12px;
    }
  }
  .st2 input[readonly] {
    border-style: dashed;
    color: var(--muted);
  }
  .grid.g5 {
    grid-template-columns: repeat(5, 1fr);
    margin-top: 10px;
  }
  .g5 label {
    justify-content: flex-end;
  }
  .profbar {
    display: flex;
    gap: 10px;
    align-items: flex-end;
    padding: 8px;
    border: 1px solid #f59e0b55;
    border-radius: 8px;
    margin-bottom: 4px;
  }
  .profbar label {
    flex: 1;
  }
  .grid .wide {
    grid-column: 1 / -1;
  }
  h4 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 16px 0 8px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--accent);
  }
  h4 .small {
    padding: 2px 10px;
    font-size: 11px;
    text-transform: none;
    letter-spacing: 0;
  }
  .hint {
    font-size: 12px;
    margin: 10px 0 0;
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
    color: var(--t-bad, #fecaca);
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
    margin: 0;
  }
  .reg {
    margin: 8px 0 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .pickmap {
    display: flex;
    flex-direction: column;
    flex: none;
    height: 210px;
    margin-top: 6px;
    border: 1px solid var(--line);
    border-radius: 6px;
    overflow: hidden;
  }
</style>
