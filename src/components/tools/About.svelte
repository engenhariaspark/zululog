<script lang="ts">
  import { t } from '../../lib/i18n';
  import { VERSION, app } from '../../lib/app.svelte';
  import { updater } from '../../lib/update.svelte';
  import { isTauri } from '../../lib/store';
  import gpl from '../../../COPYING?raw';

  /** Sobre o Papa Yankee Logger: versão, autor, licença em palavras simples e créditos de dados e serviços. */
  const REPO = 'https://github.com/engenhariaspark/zululog';
  let showLicense = $state(false);

  async function open(u: string) {
    if (isTauri()) {
      const { invoke } = await import('../../lib/native');
      await invoke('open_url', { url: u }).catch(() => undefined);
    } else window.open(u, '_blank');
  }

  type Credit = { name: string; what: string; lic?: string; url?: string };
  const DATA: Credit[] = [
    { name: 'Big CTY — Jim Reisert, AD1C', what: t('base de países, prefixos e zonas'), url: 'https://www.country-files.com' },
    { name: 'Natural Earth / world-atlas', what: t('contornos do mapa-múndi'), lic: t('domínio público / ISC'), url: 'https://www.naturalearthdata.com' },
    { name: 'N0NBH — hamqsl.com', what: t('dados solares e de propagação'), url: 'https://www.hamqsl.com' },
    { name: 'POTA, SOTA, WWFF', what: t('listas oficiais de parques, cumes e referências'), url: 'https://pota.app' },
    { name: 'IOTA — iota-world.org', what: t('lista oficial dos grupos de ilhas'), url: 'https://www.iota-world.org' },
    { name: 'Open-Meteo', what: t('tempo no QTH do DX'), lic: 'CC BY 4.0', url: 'https://open-meteo.com' },
  ];
  const SERVICES: Credit[] = [
    { name: 'QRZ.com', what: t('ficha do indicativo e logbook'), url: 'https://www.qrz.com' },
    { name: 'HamQTH', what: t('ficha do indicativo'), url: 'https://www.hamqth.com' },
    { name: 'LoTW / TQSL — ARRL', what: t('confirmações eletrônicas'), url: 'https://lotw.arrl.org' },
    { name: 'eQSL.cc', what: t('cartões QSL eletrônicos'), url: 'https://www.eqsl.cc' },
    { name: 'Club Log', what: t('envio do log'), url: 'https://clublog.org' },
    { name: 'WSJT-X — K1JT e equipe', what: t('FT8/FT4 (conversa pela rede local)'), url: 'https://wsjt.sourceforge.io' },
  ];
  const SOFTWARE: Credit[] = [
    { name: 'Tauri', what: t('janela do programa'), lic: 'MIT / Apache-2.0', url: 'https://tauri.app' },
    { name: 'Svelte', what: t('telas'), lic: 'MIT', url: 'https://svelte.dev' },
    { name: 'SQLite', what: t('banco de dados do log'), lic: t('domínio público'), url: 'https://sqlite.org' },
    { name: 'serialport-rs', what: t('porta COM do rádio e do rotor'), lic: 'MPL-2.0' },
    { name: 'topojson-client', what: t('leitura do mapa'), lic: 'ISC' },
  ];
  const SECTIONS: { title: string; list: Credit[] }[] = [
    { title: t('Dados usados'), list: DATA },
    { title: t('Serviços com que o Papa Yankee Logger conversa'), list: SERVICES },
    { title: t('Software livre usado'), list: SOFTWARE },
  ];
</script>

<div class="about">
  {#if showLicense}
    <div class="lic">
      <button class="ghost back" onclick={() => (showLicense = false)}>← {t('Voltar')}</button>
      <pre>{gpl}</pre>
    </div>
  {:else}
    <header>
      <img src="/icone.svg" alt="" width="84" height="84" />
      <div>
        <h1>Papa Yankee <span>Logger</span></h1>
        <div class="sub">HAM RADIO LOG · MADE IN BRAZIL</div>
        <div class="br"><img src="/bandeira-br.svg" alt="" width="30" height="21" /> {t('Sistema brasileiro · feito no Brasil')}</div>
        <div class="ver">{t('Versão {0}', VERSION)} · {app.storeKind === 'sqlite' ? 'Windows' : t('modo navegador')}</div>
        <div class="ver">{t('Até a versão 0.48 o nome era ZuluLog.')}</div>
      </div>
    </header>

    <section class="author">
      <div>{t('Criado por')}</div>
      <b>Edimilson Pereira de Lucena</b> <span class="call">PR8EP</span>
      <p>{t('Feito por um radioamador para a comunidade, grátis e de código aberto.')}</p>
      <div class="btns">
        <button onclick={() => open(REPO)}>{t('Código no GitHub')}</button>
        <button onclick={() => open(REPO + '/issues')}>{t('Relatar um problema')}</button>
        <button onclick={() => updater.check(true)} disabled={updater.checking || updater.progress !== null}>{updater.checking ? t('Procurando…') : t('Procurar atualização')}</button>
        {#if updater.available}<button class="primary" onclick={() => updater.install()} disabled={updater.progress !== null}>{t('Atualizar para {0}', updater.latest?.version ?? '')}</button>{/if}
      </div>
      {#if !updater.checking && updater.latest && !updater.available}<p class="ok">{updater.muted ? t('A versão {0} já saiu; você pediu para não avisar dela.', updater.latest.version) : t('Você está na versão mais nova.')}</p>{/if}
      {#if updater.error}<p class="err">{t('Não consegui ver: {0}', updater.error)}</p>{/if}
    </section>

    <section>
      <h2>{t('Licença: GNU GPL versão 3 ou posterior')}</h2>
      <ul class="plain">
        <li>✔ {t('É grátis: pode usar em quantos computadores quiser, inclusive em clube e concurso.')}</li>
        <li>✔ {t('Pode copiar e repassar para outros radioamadores.')}</li>
        <li>✔ {t('Pode estudar e modificar o código.')}</li>
        <li>⚠ {t('Quem distribuir uma versão modificada precisa manter a mesma licença, abrir o código e manter os créditos.')}</li>
        <li>⚠ {t('Vem sem nenhuma garantia: faça backup do seu log.')}</li>
      </ul>
      <p class="copy">Copyright © 2026 Edimilson Pereira de Lucena, PR8EP, {t('e colaboradores do Papa Yankee Logger')}.</p>
      <button onclick={() => (showLicense = true)}>{t('Ver a licença completa')}</button>
    </section>

    {#each SECTIONS as { title, list } (title)}
      <section>
        <h2>{title}</h2>
        <table>
          <tbody>
            {#each list as c (c.name)}
              <tr>
                <td>{#if c.url}<button class="link" onclick={() => open(c.url!)}>{c.name}</button>{:else}{c.name}{/if}</td>
                <td class="what">{c.what}</td>
                <td class="licc">{c.lic ?? ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/each}
    <p class="note">{t('QRZ.com, LoTW, eQSL, Club Log, HamQTH e WSJT-X são marcas e serviços dos seus donos. O Papa Yankee Logger não é ligado a eles: só usa o que cada um oferece, com a sua conta.')}</p>
  {/if}
</div>

<style>
  .about {
    height: 100%;
    overflow: auto;
    padding: 18px 26px;
    max-width: 860px;
    margin: 0 auto;
  }
  header {
    display: flex;
    gap: 20px;
    align-items: center;
    margin-bottom: 14px;
  }
  h1 {
    margin: 0;
    font-size: 40px;
    line-height: 1;
    color: #fff;
  }
  h1 span {
    color: #ffdf00;
  }
  .sub {
    font-weight: 700;
    letter-spacing: 5px;
    font-size: 13px;
    margin-top: 6px;
    background: linear-gradient(90deg, #fde047, #fb923c);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .ver {
    color: var(--muted);
    font-size: 13px;
    margin-top: 6px;
  }
  section {
    border-top: 1px solid var(--line);
    padding: 12px 0;
  }
  h2 {
    font-size: 14px;
    margin: 0 0 8px;
    color: var(--t-info, #22d3ee);
  }
  .author b {
    font-size: 17px;
  }
  .br {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 6px 0 2px;
    font-weight: 700;
    color: #ffdf00;
  }
  .br img {
    border-radius: 2px;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.15);
  }
  .call {
    color: var(--t-info, #22d3ee);
    font-weight: 700;
    font-family: var(--mono, monospace);
  }
  .author p {
    margin: 6px 0;
    color: var(--muted);
  }
  .btns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .ok {
    color: var(--t-ok, #4ade80);
    font-size: 13px;
  }
  .err {
    color: var(--t-bad, #f87171);
    font-size: 13px;
  }
  .plain {
    list-style: none;
    padding: 0;
    margin: 0 0 8px;
    line-height: 1.7;
  }
  .copy,
  .note {
    font-size: 12px;
    color: var(--muted);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  td {
    padding: 3px 6px;
    border-bottom: 1px solid var(--line);
  }
  .what {
    color: var(--muted);
  }
  .licc {
    text-align: right;
    color: var(--muted);
    white-space: nowrap;
  }
  .link {
    background: none;
    border: none;
    padding: 0;
    color: var(--text);
    text-decoration: underline dotted;
    cursor: pointer;
    font: inherit;
  }
  .link:hover {
    color: var(--t-info, #22d3ee);
  }
  .lic {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .back {
    align-self: flex-start;
  }
  pre {
    flex: 1;
    overflow: auto;
    margin: 0;
    padding: 12px;
    background: var(--s-in, #0a1426);
    border: 1px solid var(--line);
    border-radius: 6px;
    font-size: 12px;
    white-space: pre-wrap;
  }
</style>
