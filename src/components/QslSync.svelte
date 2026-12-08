<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { qsl } from '../lib/qslsync.svelte';
  import { clublogSent, qrzlogConfirmed, qrzlogSent } from '../lib/online';

  /** LoTW, eQSL, ClubLog e QRZ: dados de acesso, pendências e botões de enviar/baixar. */
  onMount(() => qsl.findTqsl().catch(() => undefined));

  const lotw = $derived({
    pend: app.log.filter((q) => q.lotwSent !== 'Y' && q.lotwRcvd !== 'Y').length,
    sent: app.log.filter((q) => q.lotwSent === 'Y').length,
    conf: app.log.filter((q) => q.lotwRcvd === 'Y').length,
  });
  const eqsl = $derived({
    pend: app.log.filter((q) => q.eqslSent !== 'Y' && q.eqslRcvd !== 'Y').length,
    sent: app.log.filter((q) => q.eqslSent === 'Y').length,
    conf: app.log.filter((q) => q.eqslRcvd === 'Y').length,
  });

  const club = $derived({
    pend: app.log.filter((q) => !clublogSent(q)).length,
    sent: app.log.filter(clublogSent).length,
  });
  const qrz = $derived({
    pend: app.log.filter((q) => !qrzlogSent(q)).length,
    sent: app.log.filter(qrzlogSent).length,
    conf: app.log.filter(qrzlogConfirmed).length,
  });

  async function pickTqsl() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const f = await open({ title: 'Onde está o tqsl.exe?', filters: [{ name: 'TQSL', extensions: ['exe'] }] });
    if (typeof f === 'string') {
      qsl.cfg.tqslPath = f;
      qsl.save();
      await qsl.findTqsl();
    }
  }
  const fmt = (d: string) => (d ? d.split('-').reverse().join('/') : 'nunca');
</script>

<section class="panel sync">
  <div class="cols">
    <div class="col">
      <div class="h"><b>LoTW</b> <span>Logbook of the World · ARRL</span></div>
      <div class="nums">
        <span><b class="mono warn">{lotw.pend}</b>a enviar</span>
        <span><b class="mono">{lotw.sent}</b>enviados</span>
        <span><b class="mono ok">{lotw.conf}</b>confirmados</span>
      </div>
      <div class="grid">
        <label>Usuário do site LoTW <input class="mono" bind:value={qsl.cfg.lotwUser} onchange={() => qsl.save()} autocomplete="off" /></label>
        <label>Senha do site <input type="password" bind:value={qsl.cfg.lotwPassword} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <div class="grid">
        <label
          >Station Location (TQSL)
          <select bind:value={qsl.cfg.location} onchange={() => qsl.save()}>
            {#each qsl.tqsl.locations as l (l)}<option value={l}>{l}</option>{/each}
            {#if !qsl.tqsl.locations.length}<option value="">— nenhum encontrado —</option>{/if}
          </select>
        </label>
        <label
          >TQSL
          <span class="inline">
            <input class="mono" value={qsl.tqsl.path ?? 'não encontrado'} readonly title={qsl.tqsl.path ?? ''} />
            <button class="ghost small" onclick={pickTqsl}>…</button>
          </span>
        </label>
      </div>
      <div class="btns">
        <button class="primary" onclick={() => qsl.uploadLotw()} disabled={!!qsl.busy || !lotw.pend}>
          {qsl.busy === 'lotw-up' ? 'Enviando…' : `Enviar ${lotw.pend} QSOs`}
        </button>
        <button onclick={() => qsl.downloadLotw()} disabled={!!qsl.busy}>{qsl.busy === 'lotw-down' ? 'Baixando…' : 'Baixar confirmações'}</button>
        <button class="ghost small" onclick={() => qsl.downloadLotw(true)} disabled={!!qsl.busy} title="Baixa todas as confirmações desde o início">Tudo</button>
      </div>
      <p class="note">
        Última busca: {fmt(qsl.cfg.lotwSince)}. O envio usa o <b>TQSL</b> com o seu certificado (o mesmo do Log4OM). A senha
        aqui é a do <b>site</b> do LoTW, para baixar as confirmações.
      </p>
    </div>

    <div class="col">
      <div class="h"><b>eQSL</b> <span>eQSL.cc</span></div>
      <div class="nums">
        <span><b class="mono warn">{eqsl.pend}</b>a enviar</span>
        <span><b class="mono">{eqsl.sent}</b>enviados</span>
        <span><b class="mono ok">{eqsl.conf}</b>recebidos</span>
      </div>
      <div class="grid">
        <label>Usuário eQSL <input class="mono" bind:value={qsl.cfg.eqslUser} onchange={() => qsl.save()} autocomplete="off" /></label>
        <label>Senha <input type="password" bind:value={qsl.cfg.eqslPassword} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <label
        >Apelido do QTH (opcional, se tem mais de um no eQSL)
        <input bind:value={qsl.cfg.eqslNick} onchange={() => qsl.save()} />
      </label>
      <div class="btns">
        <button class="primary" onclick={() => qsl.uploadEqsl()} disabled={!!qsl.busy || !eqsl.pend}>
          {qsl.busy === 'eqsl-up' ? 'Enviando…' : `Enviar ${eqsl.pend} QSOs`}
        </button>
        <button onclick={() => qsl.downloadEqsl()} disabled={!!qsl.busy}>{qsl.busy === 'eqsl-down' ? 'Baixando…' : 'Baixar cartões'}</button>
        <button class="ghost small" onclick={() => qsl.downloadEqsl(true)} disabled={!!qsl.busy} title="Baixa todos os cartões">Tudo</button>
      </div>
      <p class="note">Última busca: {fmt(qsl.cfg.eqslSince)}. eQSL vale para WAZ, WAC e WPX; para DXCC e WAS só LoTW ou cartão de papel.</p>
    </div>

    <div class="col">
      <div class="h"><b>ClubLog</b> <span>clublog.org</span></div>
      <div class="nums">
        <span><b class="mono warn">{club.pend}</b>a enviar</span>
        <span><b class="mono">{club.sent}</b>enviados</span>
      </div>
      <div class="grid">
        <label>E-mail <input bind:value={qsl.cfg.clublogEmail} onchange={() => qsl.save()} autocomplete="off" /></label>
        <label>Senha de aplicativo <input type="password" bind:value={qsl.cfg.clublogPassword} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <div class="grid">
        <label
          >Indicativo do log
          <input class="mono" bind:value={qsl.cfg.clublogCall} onchange={() => qsl.save()} placeholder={app.station.call} autocomplete="off" />
        </label>
        <label>Chave de API <input type="password" bind:value={qsl.cfg.clublogApiKey} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <div class="btns">
        <button class="primary" onclick={() => qsl.uploadClublog()} disabled={!!qsl.busy || !club.pend}>
          {qsl.busy === 'clublog-up' ? 'Enviando…' : `Enviar ${club.pend} QSOs`}
        </button>
      </div>
      <p class="note">
        Use a <b>senha de aplicativo</b> criada no ClubLog (Settings → App Passwords), não a senha de entrar no site. O ClubLog
        serve para OQRS de expedições e para as listas Most Wanted; ele não confirma QSO para diploma.
      </p>
    </div>

    <div class="col">
      <div class="h"><b>QRZ.com</b> <span>Logbook</span></div>
      <div class="nums">
        <span><b class="mono warn">{qrz.pend}</b>a enviar</span>
        <span><b class="mono">{qrz.sent}</b>enviados</span>
        <span><b class="mono ok">{qrz.conf}</b>confirmados</span>
      </div>
      <label
        >Chave de API do logbook
        <input class="mono" type="password" bind:value={qsl.cfg.qrzlogKey} onchange={() => qsl.save()} placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" />
      </label>
      <div class="btns">
        {#if qsl.busy === 'qrz-up'}
          <button class="primary" disabled>Enviando {qsl.progress}…</button>
          <button onclick={() => qsl.cancel()}>Parar</button>
        {:else}
          <button class="primary" onclick={() => qsl.uploadQrz()} disabled={!!qsl.busy || !qrz.pend}>Enviar {qrz.pend} QSOs</button>
        {/if}
        <button onclick={() => qsl.downloadQrz()} disabled={!!qsl.busy}>{qsl.busy === 'qrz-down' ? 'Baixando…' : 'Baixar confirmações'}</button>
        <button class="ghost small" onclick={() => qsl.downloadQrz(true)} disabled={!!qsl.busy} title="Lê o logbook inteiro do QRZ">Tudo</button>
      </div>
      <p class="note">
        Última busca: {fmt(qsl.cfg.qrzlogSince)}. A chave fica em qrz.com → <b>Logbook</b> → Settings (é diferente da senha e da
        consulta XML). O QRZ recebe um QSO por vez: um log grande demora alguns minutos.
      </p>
    </div>

    <div class="col act">
      <div class="h"><b>Atividade</b></div>
      <div class="acts">
        {#each qsl.log as l, i (i)}
          <div class={l.kind}><span class="mono">{l.t}</span> {l.text}</div>
        {:else}
          <p class="note">Nada ainda. Os QSOs que você importou do Log4OM já vêm com o que foi enviado e confirmado lá.</p>
        {/each}
      </div>
      <p class="note">As senhas ficam guardadas só neste computador.</p>
    </div>
  </div>
</section>

<style>
  .sync {
    min-height: 0;
    overflow: auto;
  }
  .cols {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
    gap: 14px;
    padding: 12px;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--panel-2);
  }
  .h b {
    font-size: 16px;
  }
  .h span {
    color: var(--muted);
    font-size: 12px;
    margin-left: 6px;
  }
  .nums {
    display: flex;
    gap: 18px;
    font-size: 12px;
    color: var(--muted);
  }
  .nums span {
    display: flex;
    flex-direction: column;
  }
  .nums b {
    font-size: 22px;
    color: var(--text);
  }
  .nums b.warn {
    color: #fbbf24;
  }
  .nums b.ok {
    color: #4ade80;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .inline {
    display: flex;
    gap: 4px;
  }
  .btns {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .small {
    padding: 3px 8px;
    font-size: 12px;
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
  .acts {
    flex: 1;
    min-height: 100px;
    max-height: 260px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
  }
  .acts .ok {
    color: #86efac;
  }
  .acts .erro {
    color: #fca5a5;
  }
  .acts .info {
    color: var(--muted);
  }
</style>
