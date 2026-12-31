<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { registro } from '../lib/registro.svelte';
  import { emailOk, grid4, normCall } from '../lib/registro';
  import Modal from './Modal.svelte';

  let email = $state('');
  const bad = $derived(!emailOk(email));
</script>

<Modal title={t('Você usa o Papa Yankee Logger?')} onclose={() => registro.answer(false)} width="520px">
  <p class="lead">{t('O Papa Yankee Logger é grátis. Ajude o autor (PR8EP) a saber quantas estações usam o programa: com a sua permissão, ele avisa uma vez por versão.')}</p>
  <div class="box">
    <b>{t('O que vai:')}</b>
    {t('indicativo')} <span class="mono">{normCall(app.station.call)}</span>,
    {t('grid')} <span class="mono">{grid4(app.station.grid) || '—'}</span>,
    {t('versão do Papa Yankee Logger e idioma.')}
    <br /><b>{t('O que não vai:')}</b> {t('nenhum QSO, senha ou outro dado do seu log.')}
  </div>
  <label class="em"
    >{t('E-mail para aviso de versão nova (opcional)')}
    <input type="email" bind:value={email} placeholder="you@example.com" class:bad />
  </label>
  <p class="muted">{t('Dá para mudar a qualquer hora em Configurações → Estação.')}</p>

  {#snippet footer()}
    <button class="ghost" onclick={() => registro.answer(false)}>{t('Não, obrigado')}</button>
    <span class="sp"></span>
    <button class="primary" disabled={bad} onclick={() => registro.answer(true, email)}>{t('Sim, avisar o PR8EP')}</button>
  {/snippet}
</Modal>

<style>
  .lead {
    margin: 0 0 10px;
  }
  .box {
    border: 1px solid var(--line, #2a3a55);
    border-radius: 8px;
    padding: 8px 10px;
    margin-bottom: 10px;
    line-height: 1.6;
  }
  .em {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .bad {
    border-color: #e5484d;
  }
  .sp {
    flex: 1;
  }
</style>
