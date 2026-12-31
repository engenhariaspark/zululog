<script lang="ts">
  import { t } from '../lib/i18n';
  import { checkLock, type LockData } from '../lib/lock';
  import { onMount } from 'svelte';

  /** Tela de senha antes de abrir o Papa Yankee Logger. */
  let { lock, onunlock }: { lock: LockData; onunlock: () => void } = $props();
  let pw = $state('');
  let err = $state('');
  let busy = $state(false);
  let help = $state(false);
  let input: HTMLInputElement | undefined = $state();
  onMount(() => input?.focus());

  async function go(e: Event) {
    e.preventDefault();
    busy = true;
    err = '';
    const ok = await checkLock(lock, pw);
    busy = false;
    if (ok) onunlock();
    else {
      err = t('Senha errada.');
      pw = '';
      input?.focus();
    }
  }
</script>

<div class="lock">
  <form onsubmit={go}>
    <img src="/icone.svg" alt="" onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />
    <h2>Papa Yankee Logger</h2>
    <p>{t('Digite a senha para abrir o log.')}</p>
    <input bind:this={input} type="password" bind:value={pw} autocomplete="current-password" aria-label={t('Senha')} />
    <button type="submit" disabled={busy || !pw}>{busy ? t('Conferindo…') : t('Abrir')}</button>
    {#if err}<p class="err">{err}</p>{/if}
    <button type="button" class="ghost small" onclick={() => (help = !help)}>{t('Esqueci a senha')}</button>
    {#if help}<p class="note">{t('Digite no lugar da senha o código de recuperação que o Papa Yankee Logger mostrou quando você criou a senha (XXXX-XXXX-XXXX). Depois troque a senha em Configurações → Banco de dados.')}</p>{/if}
  </form>
</div>

<style>
  .lock {
    position: fixed;
    inset: 0;
    display: grid;
    place-items: center;
    background: var(--bg, #0b1220);
    z-index: 1000;
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 10px;
    align-items: center;
    width: 300px;
  }
  img {
    width: 72px;
    height: 72px;
  }
  h2 {
    margin: 0;
  }
  p {
    margin: 0;
    color: var(--muted);
    text-align: center;
  }
  input,
  button[type='submit'] {
    width: 100%;
  }
  .err {
    color: var(--bad, #ef4444);
  }
  .note {
    font-size: 12px;
  }
  .small {
    font-size: 12px;
  }
</style>
