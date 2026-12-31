<script lang="ts">
  import { t } from '../lib/i18n';
  import { LOCK_KEY, checkLock, makeLock, newRecoveryCode, readLock } from '../lib/lock';

  /** Criar, trocar ou tirar a senha para abrir o Papa Yankee Logger. */
  let has = $state(!!readLock());
  let current = $state('');
  let pw1 = $state('');
  let pw2 = $state('');
  let msg = $state('');
  let code = $state('');
  let open = $state(false);

  async function okCurrent(): Promise<boolean> {
    const d = readLock();
    if (!d) return true;
    if (await checkLock(d, current)) return true;
    msg = '✖ ' + t('A senha atual não confere.');
    return false;
  }

  async function save() {
    msg = '';
    if (pw1.length < 4) return (msg = '✖ ' + t('Use pelo menos 4 caracteres.'));
    if (pw1 !== pw2) return (msg = '✖ ' + t('As duas senhas não são iguais.'));
    if (!(await okCurrent())) return;
    const c = newRecoveryCode();
    localStorage.setItem(LOCK_KEY, JSON.stringify(await makeLock(pw1, c)));
    code = c;
    has = true;
    current = pw1 = pw2 = '';
    open = false;
    msg = t('Senha gravada. Vale a partir da próxima vez que o Papa Yankee Logger abrir.');
  }

  async function remove() {
    msg = '';
    if (!(await okCurrent())) return;
    localStorage.removeItem(LOCK_KEY);
    has = false;
    current = '';
    code = '';
    open = false;
    msg = t('Senha tirada: o Papa Yankee Logger abre direto.');
  }
</script>

<h3>{t('Senha para abrir')}</h3>
<p class="note">
  {has ? t('O Papa Yankee Logger pede senha ao abrir.') : t('O Papa Yankee Logger abre sem senha.')}
  {t('A senha só impede abrir o programa neste computador; o arquivo do log não é cifrado (proteja também a conta do Windows).')}
</p>
{#if code}
  <p class="code">
    {t('Anote o código de recuperação, em papel, longe do computador. Ele abre o Papa Yankee Logger se você esquecer a senha:')}
    <b class="mono">{code}</b>
  </p>
{/if}
{#if open}
  <div class="grid">
    {#if has}<label>{t('Senha atual')} <input type="password" bind:value={current} autocomplete="current-password" /></label>{/if}
    <label>{t('Senha nova')} <input type="password" bind:value={pw1} autocomplete="new-password" /></label>
    <label>{t('Repita a senha nova')} <input type="password" bind:value={pw2} autocomplete="new-password" /></label>
  </div>
  <div class="acts">
    <button onclick={save}>{has ? t('Trocar a senha') : t('Criar a senha')}</button>
    {#if has}<button class="ghost" onclick={remove}>{t('Tirar a senha')}</button>{/if}
    <button class="ghost" onclick={() => (open = false)}>{t('Cancelar')}</button>
  </div>
{:else}
  <div class="acts"><button class="ghost" onclick={() => ((open = true), (msg = ''))}>{has ? t('Trocar ou tirar a senha…') : t('Pôr senha…')}</button></div>
{/if}
{#if msg}<p class="note">{msg}</p>{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }
  .acts {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }
  .code {
    border: 1px solid var(--f-warn, #f59e0b);
    background: #f59e0b22;
    border-radius: 6px;
    padding: 8px;
    font-size: 13px;
  }
  .code b {
    display: block;
    font-size: 18px;
    letter-spacing: 2px;
    margin-top: 4px;
  }
</style>
