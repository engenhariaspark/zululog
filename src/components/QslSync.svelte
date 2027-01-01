<script lang="ts">
  import { t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { qsl } from '../lib/qslsync.svelte';
  import { clublogSent, hrdlogSent, lotwPending, qrzlogConfirmed, qrzlogPending, qrzlogSent, weblogOpen } from '../lib/online';
  import { autosync } from '../lib/autosync.svelte';
  import { UP_LABEL, type DownSvc, type UpSvc } from '../lib/autosync';

  const UPS = Object.keys(UP_LABEL) as UpSvc[];
  const DOWNS: [DownSvc, string][] = [['lotw', 'LoTW'], ['eqsl', 'eQSL'], ['qrz', 'QRZ.com']];
  const wl = $derived({ pend: app.log.filter((q) => !qsl.weblogSent(q)).length, sent: app.log.filter((q) => qsl.weblogSent(q)).length });
  const hl = $derived({ pend: qsl.pendingHrdlog().length, sent: app.log.filter(hrdlogSent).length });
  function flip<T>(list: T[], v: T, on: boolean): T[] {
    return on ? [...new Set([...list, v])] : list.filter((x) => x !== v);
  }
  function setAuto(key: 'onSave' | 'every', s: UpSvc, on: boolean) {
    autosync.cfg[key] = flip(autosync.cfg[key], s, on);
    // primeira vez ligando: só QSOs de hoje em diante (não manda o log antigo inteiro sozinho)
    if (on && !autosync.cfg.since) autosync.cfg.since = new Date().toISOString().slice(0, 10);
    if (key === 'every' && on && !autosync.cfg.lastUp) autosync.cfg.lastUp = Date.now();
    autosync.save();
  }
  function setDown(s: DownSvc, on: boolean) {
    autosync.cfg.down = flip(autosync.cfg.down, s, on);
    if (on && !autosync.cfg.lastDown) autosync.cfg.lastDown = Date.now();
    autosync.save();
  }
  const nextTxt = $derived.by(() => {
    const n = autosync.next;
    if (n === null) return '';
    const min = Math.max(0, Math.round((n - Date.now()) / 60000));
    return min < 1 ? t('em instantes') : min < 120 ? t('em {0} min', min) : t('em {0} h', Math.round(min / 60));
  });
  const ready = (s: UpSvc) => qsl.ready(s);

  /** LoTW, eQSL, ClubLog e QRZ: dados de acesso, pendências e botões de enviar/baixar. */
  onMount(() => qsl.findTqsl().catch(() => undefined));

  const lotw = $derived({
    pend: app.log.filter((q) => lotwPending(q) && !qsl.lotwHeld(q)).length,
    noCert: app.log.filter((q) => lotwPending(q) && qsl.noCert(q)),
    noPlace: app.log.filter((q) => lotwPending(q) && !qsl.noCert(q) && qsl.noPlace(q)),
    sent: app.log.filter((q) => q.lotwSent === 'Y').length,
    conf: app.log.filter((q) => q.lotwRcvd === 'Y').length,
  });
  const certDates = $derived(qsl.certs.map((c) => `${c.call}: ${fmt(c.from)} a ${fmt(c.to)}`).join('; '));
  const lotwAgain = $derived(qsl.sentNoConf().length);
  const eqsl = $derived({
    pend: qsl.pendingEqsl().length,
    sent: app.log.filter((q) => q.eqslSent === 'Y').length,
    conf: app.log.filter((q) => q.eqslRcvd === 'Y').length,
  });

  const club = $derived({
    pend: qsl.pendingClublog().length,
    sent: app.log.filter(clublogSent).length,
  });
  const qrz = $derived({
    pend: app.log.filter(qrzlogPending).length,
    sent: app.log.filter(qrzlogSent).length,
    conf: app.log.filter(qrzlogConfirmed).length,
  });

  async function pickTqsl() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const f = await open({ title: t('Onde está o tqsl.exe?'), filters: [{ name: 'TQSL', extensions: ['exe'] }] });
    if (typeof f === 'string') {
      qsl.cfg.tqslPath = f;
      qsl.save();
      await qsl.findTqsl();
    }
  }
  const fmt = (d: string) => (d ? d.split('-').reverse().join('/') : t('nunca'));
</script>

{#snippet others(s: 'eqsl' | 'clublog' | 'hrdlog')}
  {@const n = qsl.left(s)}
  {#if n.length}
    <p class="note out">
      {t('{0} QSOs ficam de fora: foram feitos com outro indicativo seu ({1}), e esta conta é de {2}. Para mandá-los, use a conta deles.', n.length, [...new Set(n.map((q) => (q.stationCall || app.station.call).toUpperCase()))].slice(0, 4).join(', '), qsl.accountCall(s))}
    </p>
  {/if}
{/snippet}

<section class="panel sync">
  <div class="cols">
    <div class="col">
      <div class="h"><b>{t('LoTW')}</b> <span>{t('Logbook of the World · ARRL')}</span></div>
      <div class="nums">
        <span><b class="mono warn">{lotw.pend}</b>{t('a enviar')}</span>
        <span><b class="mono">{lotw.sent}</b>{t('enviados')}</span>
        <span><b class="mono ok">{lotw.conf}</b>{t('confirmados')}</span>
      </div>
      <div class="grid">
        <label>{t('Usuário do site LoTW')} <input class="mono" bind:value={qsl.cfg.lotwUser} onchange={() => qsl.save()} autocomplete="off" /></label>
        <label>{t('Senha do site')} <input type="password" bind:value={qsl.cfg.lotwPassword} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <div class="grid">
        <label
          >{t('Station Location (TQSL)')}
          <select bind:value={qsl.cfg.location} onchange={() => qsl.save()}>
            {#if qsl.lotwNeedsLocation}<option value="">{t('— escolha —')}</option>{/if}
            {#each qsl.tqsl.locations as l (l)}<option value={l}>{l}</option>{/each}
            {#if !qsl.tqsl.locations.length}<option value="">{t('— nenhum encontrado —')}</option>{/if}
          </select>
        </label>
        <label
          >{t('TQSL')}
          <span class="inline">
            <input class="mono" value={qsl.tqsl.path ?? t('não encontrado')} readonly title={qsl.tqsl.path ?? ''} />
            <button class="ghost small" onclick={pickTqsl}>…</button>
          </span>
        </label>
      </div>
      <div class="btns">
        <button class="primary" onclick={() => qsl.uploadLotw()} disabled={!!qsl.busy || !lotw.pend}>
          {qsl.busy === 'lotw-up' ? t('Enviando…') : t('Enviar {0} QSOs', lotw.pend)}
        </button>
        <button onclick={() => qsl.downloadLotw()} disabled={!!qsl.busy}>{qsl.busy === 'lotw-down' ? t('Baixando…') : t('Baixar confirmações')}</button>
        <button class="ghost small" onclick={() => qsl.downloadLotw(true)} disabled={!!qsl.busy} title={t('Baixa todas as confirmações desde o início')}>{t('Tudo')}</button>
        {#if qsl.cancelDownload}<button class="ghost small" onclick={() => qsl.cancelDownload?.()}>{t('Cancelar')}</button>{/if}
        {#if lotwAgain}<button class="ghost small" onclick={() => qsl.uploadLotw(undefined, true)} disabled={!!qsl.busy} title={t('Manda de novo os QSOs marcados como enviados que não confirmaram. O TQSL separa os que o LoTW já tem; os que ele recusar voltam a pendentes.')}>{t('Reenviar {0} sem confirmação', lotwAgain)}</button>{/if}
      </div>
      {#if lotw.noCert.length}
        <p class="note out" title={lotw.noCert.slice(0, 20).map((q) => `${q.call} ${fmt(q.start.slice(0, 10))}`).join('\n')}>
          {t('{0} QSOs ficam de fora: são de datas que o seu certificado não cobre ({1}). O LoTW não aceita. Se são de antes, peça à ARRL um certificado com início mais antigo.', lotw.noCert.length, certDates)}
        </p>
      {/if}
      {#if lotw.noPlace.length}
        <p class="note out" title={lotw.noPlace.slice(0, 20).map((q) => `${q.call} ${fmt(q.start.slice(0, 10))} ${q.myGrid}`).join('\n')}>
          {t('{0} QSOs esperam: foram feitos em outro grid seu ({1}). Crie um perfil com esse indicativo e grid (Configurações → Estação) e escolha aqui o Station Location dele. Se o grid do QSO está errado, corrija-o no QSO.', lotw.noPlace.length, [...new Set(lotw.noPlace.map((q) => q.myGrid))].slice(0, 4).join(', '))}
        </p>
      {/if}
      {#if qsl.busy === 'lotw-down' && qsl.progress}<p class="note">{qsl.progress}</p>{/if}
      <p class="note">
        {t('Última busca: {0}. O envio usa o', fmt(qsl.since('lotw')))} <b>{t('TQSL')}</b> {t('com o seu certificado. A senha aqui é a do')} <b>{t('site')}</b> {t('do LoTW, para baixar as confirmações.')}
      </p>
    </div>

    <div class="col">
      <div class="h"><b>{t('eQSL')}</b> <span>{t('eQSL.cc')}</span></div>
      <div class="nums">
        <span><b class="mono warn">{eqsl.pend}</b>{t('a enviar')}</span>
        <span><b class="mono">{eqsl.sent}</b>{t('enviados')}</span>
        <span><b class="mono ok">{eqsl.conf}</b>{t('recebidos')}</span>
      </div>
      <div class="grid">
        <label>{t('Usuário eQSL')} <input class="mono" bind:value={qsl.cfg.eqslUser} onchange={() => qsl.save()} autocomplete="off" /></label>
        <label>{t('Senha')} <input type="password" bind:value={qsl.cfg.eqslPassword} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <label
        >{t('Apelido do QTH (opcional, se tem mais de um no eQSL)')}
        <input bind:value={qsl.cfg.eqslNick} onchange={() => qsl.save()} />
      </label>
      <div class="btns">
        <button class="primary" onclick={() => qsl.uploadEqsl()} disabled={!!qsl.busy || !eqsl.pend}>
          {qsl.busy === 'eqsl-up' ? t('Enviando…') : t('Enviar {0} QSOs', eqsl.pend)}
        </button>
        <button onclick={() => qsl.downloadEqsl()} disabled={!!qsl.busy}>{qsl.busy === 'eqsl-down' ? t('Baixando…') : t('Baixar cartões')}</button>
        <button class="ghost small" onclick={() => qsl.downloadEqsl(true)} disabled={!!qsl.busy} title={t('Baixa todos os cartões')}>{t('Tudo')}</button>
      </div>
      {@render others('eqsl')}
      <p class="note">{t('Última busca: {0}. eQSL vale para WAZ, WAC e WPX; para DXCC e WAS só LoTW ou cartão de papel.', fmt(qsl.since('eqsl')))}</p>
    </div>

    <div class="col">
      <div class="h"><b>{t('ClubLog')}</b> <span>{t('clublog.org')}</span></div>
      <div class="nums">
        <span><b class="mono warn">{club.pend}</b>{t('a enviar')}</span>
        <span><b class="mono">{club.sent}</b>{t('enviados')}</span>
      </div>
      <div class="grid">
        <label
          >{t('Token do Club Log')}
          <input type="password" bind:value={qsl.cfg.clublogToken} onchange={() => qsl.clublogChanged()} placeholder="cl_…" autocomplete="off" />
        </label>
        <label
          >{t('Indicativo do log')}
          <input class="mono" bind:value={qsl.cfg.clublogCall} onchange={() => qsl.clublogChanged()} placeholder={app.station.call} autocomplete="off" />
        </label>
      </div>
      <div class="btns">
        {#if qsl.busy === 'clublog-up' && qsl.progress}
          <button class="primary" disabled>{t('Enviando {0}…', qsl.progress)}</button>
        {:else}
          <button class="primary" onclick={() => qsl.uploadClublog()} disabled={!!qsl.busy || !club.pend}>
            {qsl.busy === 'clublog-up' ? t('Enviando…') : t('Enviar {0} QSOs', club.pend)}
          </button>
        {/if}
      </div>
      {@render others('clublog')}
      {#if qsl.cfg.clublogStop}
        <p class="note stop">{t('Parado: {0}. Troque o token ou o indicativo para tentar de novo.', qsl.cfg.clublogStop)}</p>
      {:else if qsl.clublogWaiting}
        <p class="note stop">{t('Esperando o limite do Club Log até {0}Z.', new Date(qsl.cfg.clublogWait).toISOString().slice(11, 16))}</p>
      {/if}
      <p class="note">
        {t('Crie o')} <b>{t('token')}</b> {t('no Club Log em Settings → API → Create token e cole aqui (ele só aparece uma vez). Não é a senha do site nem a senha de aplicativo. O ClubLog serve para OQRS de expedições e para as listas Most Wanted; ele não confirma QSO para diploma.')}
      </p>
    </div>

    <div class="col">
      <div class="h"><b>{t('QRZ.com')}</b> <span>{t('Logbook')}</span></div>
      <div class="nums">
        <span><b class="mono warn">{qrz.pend}</b>{t('a enviar')}</span>
        <span><b class="mono">{qrz.sent}</b>{t('enviados')}</span>
        <span><b class="mono ok">{qrz.conf}</b>{t('confirmados')}</span>
      </div>
      <label
        >{t('Chave de API do logbook')}
        <input class="mono" type="password" bind:value={qsl.cfg.qrzlogKey} onchange={() => qsl.save()} placeholder={t('XXXX-XXXX-XXXX-XXXX')} autocomplete="off" />
      </label>
      <div class="btns">
        {#if qsl.busy === 'qrz-up'}
          <button class="primary" disabled>{t('Enviando {0}…', qsl.progress)}</button>
          <button onclick={() => qsl.cancel()}>{t('Parar')}</button>
        {:else}
          <button class="primary" onclick={() => qsl.uploadQrz()} disabled={!!qsl.busy || !qrz.pend}>{t('Enviar {0} QSOs', qrz.pend)}</button>
        {/if}
        <button onclick={() => qsl.downloadQrz()} disabled={!!qsl.busy}>{qsl.busy === 'qrz-down' ? t('Baixando…') : t('Baixar confirmações')}</button>
        <button class="ghost small" onclick={() => qsl.downloadQrz(true)} disabled={!!qsl.busy} title={t('Lê o logbook inteiro do QRZ')}>{t('Tudo')}</button>
      </div>
      <p class="note">
        {t('Última busca: {0}. A chave fica em qrz.com →', fmt(qsl.since('qrz')))} <b>{t('Logbook')}</b> {t('→ Settings (é diferente da senha e da consulta XML). O QRZ recebe um QSO por vez: um log grande demora alguns minutos.')}
      </p>
    </div>

    <div class="col">
      <div class="h"><b>{t('Wavelog / Cloudlog')}</b> <span>{t('no seu servidor')}</span></div>
      <div class="nums">
        <span><b class="mono warn">{wl.pend}</b>{t('a enviar')}</span>
        <span><b class="mono">{wl.sent}</b>{t('enviados')}</span>
      </div>
      <label>{t('Endereço')} <input class="mono" bind:value={qsl.cfg.wavelogUrl} onchange={() => qsl.save()} placeholder="https://log.exemplo.com" autocomplete="off" /></label>
      {#if weblogOpen(qsl.cfg.wavelogUrl)}<p class="note" role="alert">⚠ {t('Este endereço é http://, sem proteção: a chave de API e os QSOs vão abertos pela internet. Se o servidor aceitar, use https://.')}</p>{/if}
      <div class="grid">
        <label>{t('Chave de API (leitura e escrita)')} <input class="mono" type="password" bind:value={qsl.cfg.wavelogKey} onchange={() => qsl.save()} autocomplete="off" /></label>
        <label>{t('Nº da estação')} <input class="mono" bind:value={qsl.cfg.wavelogStation} onchange={() => qsl.save()} placeholder="1" autocomplete="off" /></label>
      </div>
      <div class="btns">
        {#if qsl.busy === 'wavelog-up'}
          <button class="primary" disabled>{t('Enviando {0}…', qsl.progress)}</button>
          <button onclick={() => qsl.cancel()}>{t('Parar')}</button>
        {:else}
          <button class="primary" onclick={() => qsl.uploadWavelog()} disabled={!!qsl.busy || !wl.pend}>{t('Enviar {0} QSOs', wl.pend)}</button>
        {/if}
      </div>
      <p class="note">{t('A chave fica no Wavelog/Cloudlog em')} <b>{t('Conta → API Keys')}</b>; {t('o número da estação aparece em Station Locations (coluna ID).')}</p>
    </div>

    <div class="col">
      <div class="h"><b>{t('Ham365')}</b> <span>{t('ham365.net · antigo HRDlog')}</span></div>
      <div class="nums">
        <span><b class="mono warn">{hl.pend}</b>{t('a enviar')}</span>
        <span><b class="mono">{hl.sent}</b>{t('enviados')}</span>
      </div>
      <div class="grid">
        <label>{t('Indicativo')} <input class="mono" bind:value={qsl.cfg.hrdlogCall} onchange={() => qsl.save()} placeholder={app.station.call} autocomplete="off" /></label>
        <label>{t('Código de envio')} <input class="mono" type="password" bind:value={qsl.cfg.hrdlogCode} onchange={() => qsl.save()} autocomplete="off" /></label>
      </div>
      <div class="btns">
        {#if qsl.busy === 'hrdlog-up'}
          <button class="primary" disabled>{t('Enviando {0}…', qsl.progress)}</button>
          <button onclick={() => qsl.cancel()}>{t('Parar')}</button>
        {:else}
          <button class="primary" onclick={() => qsl.uploadHrdlog()} disabled={!!qsl.busy || !hl.pend}>{t('Enviar {0} QSOs', hl.pend)}</button>
        {/if}
      </div>
      {@render others('hrdlog')}
      <p class="note">{t('O código de envio (Upload Code) chega por e-mail ao se cadastrar no Ham365 (antigo HRDlog.net). Quem já tinha conta no HRDlog usa o mesmo código.')}</p>
    </div>

    <div class="col auto">
      <div class="h"><b>{t('Envio automático e agenda')}</b> {#if autosync.running}<span class="run">{t('trabalhando…')}</span>{:else if nextTxt}<span>{t('próxima: {0}', nextTxt)}</span>{/if}</div>
      <table>
        <thead><tr><th></th><th title={t('Manda uns 20 segundos depois de gravar o QSO')}>{t('Ao gravar')}</th><th>{t('Na agenda')}</th></tr></thead>
        <tbody>
          {#each UPS as s (s)}
            <tr class:off={!ready(s)}>
              <td>{UP_LABEL[s]}{#if !ready(s)} <i title={t('Faltam os dados de acesso')}>⚠</i>{/if}</td>
              <td><input type="checkbox" checked={autosync.cfg.onSave.includes(s)} onchange={(e) => setAuto('onSave', s, e.currentTarget.checked)} /></td>
              <td><input type="checkbox" checked={autosync.cfg.every.includes(s)} onchange={(e) => setAuto('every', s, e.currentTarget.checked)} /></td>
            </tr>
          {/each}
        </tbody>
      </table>
      <div class="inline">
        <label>{t('Agenda: mandar a cada')}
          <select bind:value={autosync.cfg.everyMin} onchange={() => autosync.save()}>
            {#each [15, 30, 60, 120, 360, 720, 1440] as m (m)}<option value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>{/each}
          </select>
        </label>
        <label>{t('Só QSOs desde')} <input type="date" bind:value={autosync.cfg.since} onchange={() => autosync.save()} /></label>
      </div>
      <div class="inline">
        <span class="lbl">{t('Buscar confirmações:')}</span>
        {#each DOWNS as [s, label] (s)}
          <label class="ck"><input type="checkbox" checked={autosync.cfg.down.includes(s)} onchange={(e) => setDown(s, e.currentTarget.checked)} /> {label}</label>
        {/each}
        <select bind:value={autosync.cfg.downHours} onchange={() => autosync.save()}>
          {#each [1, 3, 6, 12, 24] as h (h)}<option value={h}>{t('a cada {0} h', h)}</option>{/each}
        </select>
      </div>
      <p class="note">{t('Só funciona com o Papa Yankee Logger aberto. Um serviço por vez, e nunca junto com um envio que você mandou. O que der certo ou errado aparece em Atividade. O LoTW precisa do TQSL com o certificado sem senha (ou com a senha guardada no TQSL).')}</p>
    </div>

    <div class="col act">
      <div class="h">
        <b>{t('Atividade')}</b>
        {#if qsl.lastReport}<button class="ghost small" onclick={() => (qsl.report = qsl.lastReport)}>{t('Ver os últimos confirmados ({0})', qsl.lastReport.rows.length)}</button>{/if}
      </div>
      <div class="acts">
        {#each qsl.log as l, i (i)}
          <div class={l.kind}><span class="mono">{l.t}</span> {l.text}</div>
        {:else}
          <p class="note">{t('Nada ainda. Os QSOs que você importou de um ADIF já vêm com o que foi enviado e confirmado.')}</p>
        {/each}
      </div>
      <p class="note">{t('As senhas ficam guardadas só neste computador.')}</p>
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
  .act .h {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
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
    color: var(--t-warn, #fbbf24);
  }
  .nums b.ok {
    color: var(--t-ok, #4ade80);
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
  .auto table {
    border-collapse: collapse;
    font-size: 12px;
  }
  .auto th {
    font-weight: 500;
    color: var(--muted);
    padding: 0 10px;
    font-size: 11px;
  }
  .auto td {
    padding: 1px 10px 1px 0;
  }
  .auto td + td {
    text-align: center;
  }
  .auto tr.off td:first-child {
    color: var(--dim);
  }
  .auto input[type='checkbox'] {
    width: auto;
  }
  .auto .inline {
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    font-size: 12px;
  }
  .auto .ck {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 4px;
    text-transform: none;
    letter-spacing: 0;
  }
  .auto select,
  .auto input[type='date'] {
    width: auto;
  }
  .lbl {
    color: var(--muted);
  }
  .run {
    color: var(--t-warn, #f59e0b) !important;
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
  .note.stop {
    color: var(--t-bad, #fca5a5);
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
  .out {
    color: var(--t-warn, #fcd34d);
  }
  .acts .ok {
    color: var(--t-ok, #86efac);
  }
  .acts .erro {
    color: var(--t-bad, #fca5a5);
  }
  .acts .info {
    color: var(--muted);
  }
</style>
