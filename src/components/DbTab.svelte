<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { db, fmtBytes } from '../lib/net.svelte';
  import { isTauri } from '../lib/store';

  /** Onde está o log, tamanho, backup agora e backup automático. */
  onMount(() => db.refresh().catch(() => undefined));

  async function pickDir() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const d = await open({ directory: true, title: 'Pasta dos backups', defaultPath: db.dir() || undefined });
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

  const fmtTime = (s: number) => new Date(s * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
</script>

{#if !isTauri()}
  <p class="note">No modo navegador o log fica no próprio navegador. Use Exportar ADIF para guardar uma cópia.</p>
{:else}
  <h3>Log</h3>
  <div class="facts">
    <span><i>Arquivo</i><b class="mono path">{db.info?.path ?? '…'}</b></span>
    <span><i>Tamanho</i><b class="mono">{db.info ? fmtBytes(db.info.size) : '…'}</b></span>
    <span><i>QSOs</i><b class="mono">{app.log.length.toLocaleString('pt-BR')}</b></span>
  </div>
  <div class="btns">
    <button class="ghost" onclick={() => db.info && db.openFolder(db.info.dir)}>Abrir pasta do log</button>
    <button class="ghost" onclick={() => app.exportAdif()}>Exportar ADIF…</button>
  </div>

  <h3>Backup</h3>
  <label class="ck big"
    ><input type="checkbox" bind:checked={db.cfg.auto} onchange={() => db.save()} /> Backup automático uma vez por dia, ao abrir o programa</label
  >
  <div class="row">
    <label class="grow"
      >Pasta dos backups
      <input class="mono" value={db.dir()} readonly />
    </label>
    <button class="ghost" onclick={pickDir}>Escolher…</button>
    {#if db.cfg.dir}<button class="ghost" onclick={resetDir} title="Voltar para Documentos\ZuluLog\backup">Padrão</button>{/if}
    <label class="keep"
      >Guardar os últimos
      <input class="mono" type="number" min="1" max="999" bind:value={db.cfg.keep} onchange={() => db.save()} />
    </label>
  </div>
  <div class="btns">
    <button class="primary" onclick={() => app.backupNow()} disabled={db.busy}>{db.busy ? 'Copiando…' : 'Fazer backup agora'}</button>
    <button class="ghost" onclick={() => db.openFolder(db.dir())}>Abrir pasta dos backups</button>
  </div>

  {#if db.files.length}
    <table class="list">
      <tbody>
        {#each db.files.slice(0, 6) as f (f.path)}
          <tr><td class="mono">{f.name}</td><td>{fmtTime(f.modified)}</td><td class="mono r">{fmtBytes(f.size)}</td></tr>
        {/each}
      </tbody>
    </table>
    {#if db.files.length > 6}<p class="note">e mais {db.files.length - 6} backups.</p>{/if}
  {:else}
    <p class="note">Nenhum backup ainda.</p>
  {/if}
  <p class="note">
    Para voltar um backup: feche o ZuluLog, copie o arquivo <span class="mono">zululog-….db</span> para a pasta do log e renomeie
    para <span class="mono">zululog.db</span>. Guarde também uma cópia fora deste computador (pendrive ou nuvem).
  </p>
{/if}

<style>
  h3 {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--accent);
    font-weight: 600;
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
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
</style>
