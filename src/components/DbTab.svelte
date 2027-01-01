<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { db, fmtBytes } from '../lib/net.svelte';
  import { isTauri, KEEP_DAYS, type TrashItem } from '../lib/store';
  import { ask } from '../lib/ask.svelte';
  import LockForm from './LockForm.svelte';

  let trash = $state<TrashItem[]>([]);
  let trashAll = $state(false);
  let trashErr = $state('');
  let trashBad = $state(0);
  const loadTrash = async () => {
    try {
      trash = await app.trash();
      trashBad = app.trashSkipped;
      trashErr = '';
    } catch (e) {
      trashErr = e instanceof Error ? e.message : String(e);
    }
  };

  async function restore(id: number | undefined) {
    if (id === undefined) return;
    try {
      if (await app.restoreQso(id)) await loadTrash();
    } catch (e) {
      app.notify(t('O QSO não voltou para o log: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    }
  }

  async function goBack(path: string, name: string) {
    if (!(await ask(t('Trocar o log aberto pelo backup {0}? O log de agora ({1} QSOs) não é apagado: fica guardado na mesma pasta, com outro nome.', name, app.log.length), true))) return;
    await app.restoreBackup(path);
  }
  async function goBackFile() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const f = await open({ title: t('Escolher o backup'), multiple: false, defaultPath: db.dir() || undefined, filters: [{ name: 'Papa Yankee Logger (SQLite)', extensions: ['db'] }] });
    if (typeof f === 'string') await goBack(f, f.split(/[\\/]/).pop() ?? f);
  }

  async function emptyTrash() {
    if (!(await ask(t('Apagar de vez os {0} QSOs da lixeira? Não tem volta (só pelos backups).', trash.length + trashBad), true))) return;
    await app.emptyTrash();
    await loadTrash();
  }

  const fmtIso = (s: string) => new Date(s).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });

  /** Onde está o log, tamanho, backup agora e backup automático. */
  onMount(() => {
    db.refresh().catch(() => undefined);
    db.refreshMirror();
    loadTrash();
    loadClouds();
  });

  // pastas de nuvem sincronizadas deste PC: o backup copiado nelas sobe sozinho
  let clouds = $state<{ name: string; path: string }[]>([]);
  async function loadClouds() {
    if (!isTauri()) return;
    const { invoke } = await import('../lib/native');
    clouds = await invoke<{ name: string; path: string }[]>('cloud_folders').catch(() => []);
  }
  const sep = (p: string) => (p.includes('/') && !p.includes('\\') ? '/' : '\\');
  const norm = (x: string) => x.replace(/[\\/]+$/, '').toLowerCase();
  const mirrorCloud = $derived(clouds.find((c) => db.cfg.mirror && norm(db.cfg.mirror).startsWith(norm(c.path))));
  async function useCloud(c: { name: string; path: string }) {
    const d = [c.path.replace(/[\\/]+$/, ''), 'Papa Yankee Logger', 'backup'].join(sep(c.path));
    const { invoke } = await import('../lib/native');
    try {
      await invoke('ensure_dir', { path: d });
    } catch (e) {
      app.notify(String(e), 'erro');
      return;
    }
    db.cfg.mirror = d;
    db.save();
    await app.backupNow();
    await db.refreshMirror();
  }

  async function pickMirror() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const d = await open({ directory: true, title: t('Pasta da cópia extra (Google Drive, OneDrive, pendrive…)') });
    if (typeof d === 'string') {
      if (norm(d) === norm(db.dir())) {
        app.notify(t('A cópia extra precisa ser outra pasta, de preferência fora deste disco.'), 'erro');
        return;
      }
      db.cfg.mirror = d;
      db.save();
      await db.refreshMirror();
    }
  }

  function clearMirror() {
    db.cfg.mirror = '';
    db.mirrorError = '';
    db.save();
    db.refreshMirror();
  }

  async function pickDir() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const d = await open({ directory: true, title: t('Pasta dos backups'), defaultPath: db.dir() || undefined });
    if (typeof d === 'string') {
      db.cfg.dir = d;
      db.save();
      await db.refresh();
    }
  }

  function resetDir() {
    db.cfg.dir = '';
    db.save();
    db.refresh();
  }

  const fmtTime = (s: number) => new Date(s * 1000).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });
</script>

{#if !isTauri()}
  <p class="note">{t('No modo navegador o log fica no próprio navegador. Use Exportar ADIF para guardar uma cópia.')}</p>
{:else}
  <h3>Log</h3>
  <div class="facts">
    <span><i>{t('Arquivo')}</i><b class="mono path">{db.info?.path ?? '…'}</b></span>
    <span><i>{t('Tamanho')}</i><b class="mono">{db.info ? fmtBytes(db.info.size) : '…'}</b></span>
    <span><i>{t('QSOs')}</i><b class="mono">{app.log.length.toLocaleString(LOCALE)}</b></span>
  </div>
  <div class="btns">
    <button class="ghost" onclick={() => db.info && db.openFolder(db.info.dir)}>{t('Abrir pasta do log')}</button>
    <button class="ghost" onclick={() => app.exportAdif()}>{t('Exportar ADIF…')}</button>
    <button class="ghost" onclick={() => app.exportKml()} disabled={!app.log.length}>{t('Google Earth (KML)…')}</button>
  </div>

  <h3>{t('Outro arquivo de log')}</h3>
  <p class="note">
    {#if app.logFile}{t('Aberto agora: {0}. O backup dele vai numa subpasta só dele.', app.logLabel)}
    {:else}{t('Aberto agora: o log principal (zululog.db).')}{/if}
    {t('Um log separado serve para expedição, concurso ou outro indicativo sem misturar com o principal. O Papa Yankee Logger recarrega ao trocar.')}
  </p>
  <div class="btns">
    <button class="ghost" onclick={() => app.openLogFile()}>{t('Abrir outro log…')}</button>
    <button class="ghost" onclick={() => app.newLogFile()}>{t('Novo log…')}</button>
    {#if app.logFile}<button class="primary" onclick={() => app.switchLog('')}>{t('Voltar ao log principal')}</button>{/if}
  </div>
  {#if app.recentLogs.filter((p) => p !== app.logFile).length}
    <div class="recent">
      <i>{t('Recentes:')}</i>
      {#each app.recentLogs.filter((p) => p !== app.logFile) as p (p)}
        <button class="ghost small mono" onclick={() => app.switchLog(p)} title={p}>{p.split(/[\\/]/).pop()}</button>
      {/each}
    </div>
  {/if}

  <h3>{t('Backup')}</h3>
  <label class="ck big"
    ><input type="checkbox" bind:checked={db.cfg.auto} onchange={() => db.save()} /> {t('Backup automático uma vez por dia, ao abrir o programa')}</label
  >
  <div class="row">
    <label class="grow"
      >{t('Pasta dos backups')}
      <input class="mono" value={db.dir()} readonly />
    </label>
    <button class="ghost" onclick={pickDir}>{t('Escolher…')}</button>
    {#if db.cfg.dir}<button class="ghost" onclick={resetDir} title={t('Voltar para Documentos\\Papa Yankee Logger\\backup')}>{t('Padrão')}</button>{/if}
    <label class="keep"
      >{t('Guardar os últimos')}
      <input class="mono" type="number" min="1" max="999" bind:value={db.cfg.keep} onchange={() => db.save()} />
    </label>
  </div>
  <div class="row">
    <label class="grow"
      >{t('Cópia extra em outra pasta (nuvem ou pendrive)')}
      <input class="mono" value={db.cfg.mirror ?? ''} placeholder={t('nenhuma — escolha uma pasta do Google Drive, OneDrive ou pendrive')} readonly />
    </label>
    <button class="ghost" onclick={pickMirror}>{t('Escolher…')}</button>
    {#if db.cfg.mirror}<button class="ghost" onclick={clearMirror}>{t('Tirar')}</button>{/if}
  </div>
  {#if clouds.length && !mirrorCloud}
    <div class="clouds">
      <span>{t('Nuvem neste PC:')}</span>
      {#each clouds as c (c.path)}
        <button class="small" onclick={() => useCloud(c)} title={t('Copiar cada backup para {0}', c.path)}>☁ {t('Usar o {0}', c.name)}</button>
      {/each}
    </div>
  {:else if !clouds.length && isTauri() && !db.cfg.mirror}
    <p class="note">{t('Nenhuma pasta do OneDrive, Google Drive ou Dropbox neste PC. Com o programa da nuvem instalado, a pasta aparece aqui para escolher com um clique.')}</p>
  {/if}
  {#if mirrorCloud}<p class="note ok">☁ {t('Cada backup vai também para o {0}, que manda para a nuvem sozinho. Se o PC queimar, o log está lá.', mirrorCloud.name)}</p>{/if}
  {#if db.pruneError}<p class="note err">{t('Pasta dos backups: {0}', db.pruneError)}</p>{/if}
  {#if db.cfg.mirror}
    {#if db.mirrorError}
      <p class="note err">{t('A última cópia extra falhou: {0}', db.mirrorError)}</p>
    {:else}
      <p class="note">{db.mirrorFiles.length ? t('{0} backups na cópia extra; o mais novo é {1}.', db.mirrorFiles.length, db.mirrorFiles[0].name) : t('Nenhum backup na cópia extra ainda: clique em Fazer backup agora.')}</p>
    {/if}
  {/if}
  <div class="btns">
    <button class="primary" onclick={() => app.backupNow()} disabled={db.busy}>{db.busy ? t('Copiando…') : t('Fazer backup agora')}</button>
    <button class="ghost" onclick={() => db.openFolder(db.dir())}>{t('Abrir pasta dos backups')}</button>
    <button class="ghost" onclick={goBackFile}>{t('Voltar um backup…')}</button>
  </div>

  {#if db.files.length}
    <table class="list">
      <tbody>
        {#each db.files.slice(0, 6) as f (f.path)}
          <tr><td class="mono">{f.name}</td><td>{fmtTime(f.modified)}</td><td class="mono r">{fmtBytes(f.size)}</td><td class="r"><button class="ghost small" onclick={() => goBack(f.path, f.name)}>{t('Voltar este')}</button></td></tr>
        {/each}
      </tbody>
    </table>
    {#if db.files.length > 6}<p class="note">{t('e mais {0} backups.', db.files.length - 6)}</p>{/if}
    <p class="note">{t('Os backups feitos antes de apagar, importar ou atualizar (zululog-antes-…) contam à parte: não tiram o lugar dos diários.')}</p>
  {:else}
    <p class="note">{t('Nenhum backup ainda.')}</p>
  {/if}
  <p class="note">
    {t('Para voltar um backup use o botão Voltar este (ou Voltar um backup…): ele troca o log com segurança e guarda o de agora. Não copie o arquivo por cima à mão: se o programa não fechou direito, sobra um arquivo auxiliar (zululog.db-wal) que estraga o log. Guarde também uma cópia dos backups fora deste computador (pendrive ou nuvem).')}
  </p>
{/if}

<LockForm />

<h3>{t('Lixeira')}</h3>
{#if trashErr}<p class="error">{t('Não consegui ler a lixeira: {0}', trashErr)}</p>{/if}
{#if trashBad}<p class="hint">{t('{0} itens da lixeira não puderam ser lidos (dado estragado no banco); os outros aparecem normalmente.', trashBad)}</p>{/if}
{#if trash.length}
  <p class="note">{t('QSOs apagados ficam aqui por {0} dias e podem voltar para o log.', KEEP_DAYS)}</p>
  <table class="list">
    <tbody>
      {#each trashAll ? trash : trash.slice(0, 8) as it (it.qso.id)}
        <tr>
          <td class="mono call">{it.qso.call}</td>
          <td class="mono">{it.qso.start.slice(0, 16).replace('T', ' ')}</td>
          <td class="mono">{it.qso.band} {it.qso.mode}</td>
          <td>{t('apagado {0}', fmtIso(it.deletedAt))}</td>
          <td class="r"><button class="ghost small" onclick={() => restore(it.qso.id)}>{t('Restaurar')}</button></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <div class="btns">
    {#if trash.length > 8}<button class="ghost" onclick={() => (trashAll = !trashAll)}>{trashAll ? t('Mostrar menos') : t('Mostrar todos ({0})', trash.length)}</button>{/if}
    <button class="ghost danger" onclick={emptyTrash}>{t('Esvaziar lixeira')}</button>
  </div>
{:else}
  <p class="note">{t('Lixeira vazia. QSO apagado vem para cá e pode voltar para o log.')}</p>
{/if}

<style>
  .call {
    color: var(--text);
    font-weight: 600;
  }
  h3 {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
  }
  .recent {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
    font-size: 12px;
    margin-top: 6px;
  }
  .recent i {
    color: var(--muted);
  }
  .facts {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
  }
  .facts span {
    display: flex;
    gap: 10px;
  }
  .facts i {
    font-style: normal;
    color: var(--muted);
    width: 70px;
    flex: none;
  }
  .path {
    word-break: break-all;
    font-weight: 400;
  }
  .btns {
    display: flex;
    gap: 6px;
  }
  .row {
    display: flex;
    gap: 6px;
    align-items: end;
  }
  .grow {
    flex: 1;
  }
  .keep {
    width: 130px;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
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
  .list {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .list td {
    padding: 3px 6px;
    border-bottom: 1px solid var(--line);
    color: var(--muted);
  }
  .r {
    text-align: right;
  }
  .clouds {
    display: flex;
    gap: 6px;
    align-items: center;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--muted);
  }
  .note.ok {
    color: var(--ok);
  }
  .note.err {
    color: var(--danger, #e5484d);
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
</style>
