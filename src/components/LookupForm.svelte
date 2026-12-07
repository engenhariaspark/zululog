<script lang="ts">
  import { lookup } from '../lib/net.svelte';
  import type { LookupSettings } from '../lib/qrz';

  /** Login do QRZ.com ou do HamQTH, com teste. */
  let { l }: { l: LookupSettings } = $props();
  let testing = $state(false);
  let result = $state<{ ok: boolean; text: string } | null>(null);

  async function test() {
    testing = true;
    result = null;
    result = await lookup.test($state.snapshot(l) as LookupSettings);
    testing = false;
  }
</script>

<label
  >Consultar indicativos em
  <select bind:value={l.service} onchange={() => (result = null)}>
    <option value="off">Não consultar</option>
    <option value="qrz">QRZ.com (XML)</option>
    <option value="hamqth">HamQTH (grátis)</option>
  </select>
</label>

{#if l.service !== 'off'}
  <div class="grid">
    <label>Usuário <input class="mono" bind:value={l.user} placeholder={l.service === 'qrz' ? 'seu indicativo' : 'usuário do hamqth.com'} autocomplete="off" /></label>
    <label>Senha <input type="password" bind:value={l.password} autocomplete="off" /></label>
  </div>
  <label class="ck"><input type="checkbox" bind:checked={l.fill} /> Preencher nome, QTH e grid vazios no QSO</label>
  <div class="test">
    <button onclick={test} disabled={testing || !l.user || !l.password}>{testing ? 'Testando…' : 'Testar login'}</button>
    {#if result}<span class:ok={result.ok} class:bad={!result.ok}>{result.ok ? '✔' : '✖'} {result.text}</span>{/if}
  </div>
  {#if l.service === 'qrz'}
    <p class="note">
      O QRZ.com só entrega endereço, grid e foto completos para quem tem a assinatura <b>XML Logbook Data</b>; sem ela vem
      só o nome. O <b>HamQTH</b> é grátis: crie a conta em hamqth.com e use aqui.
    </p>
  {/if}
  <p class="note">A senha fica guardada só neste computador, junto das configurações do ZuluLog.</p>
{/if}

<style>
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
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
  .test {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .ok {
    color: #86efac;
  }
  .bad {
    color: #fca5a5;
    font-size: 13px;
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
</style>
