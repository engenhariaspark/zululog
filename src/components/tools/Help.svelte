<script lang="ts">
  import { t } from '../../lib/i18n';
  import { HELP, searchHelp } from '../../lib/help';

  /** Ajuda: índice por grupo à esquerda, busca e o texto do assunto à direita. */
  let q = $state('');
  let sel = $state(HELP[0].id);
  const found = $derived(searchHelp(q));
  const groups = $derived([...new Set(found.map((h) => h.group))]);
  const topic = $derived(found.find((h) => h.id === sel) ?? found[0]);
  let searchBox: HTMLInputElement;
  $effect(() => searchBox?.focus());
</script>

<div class="help">
  <aside>
    <input bind:this={searchBox} type="search" bind:value={q} placeholder={t('Buscar na ajuda…')} aria-label={t('Buscar na ajuda')} />
    <nav>
      {#each groups as g (g)}
        <div class="g">{g}</div>
        {#each found.filter((h) => h.group === g) as h (h.id)}
          <button class:sel={topic?.id === h.id} onclick={() => (sel = h.id)}>{h.title}</button>
        {/each}
      {/each}
      {#if !found.length}<p class="none">{t('Nada encontrado.')}</p>{/if}
    </nav>
  </aside>
  <article>
    {#if topic}
      <h2>{topic.title}</h2>
      <!-- texto fixo de lib/help.ts, escrito no próprio programa -->
      {@html topic.body}
    {/if}
    <p class="foot">Papa Yankee Logger · {t('código aberto (GPL)')} · github.com/engenhariaspark/zululog</p>
  </article>
</div>

<style>
  .help {
    display: grid;
    grid-template-columns: 250px minmax(0, 1fr);
    gap: 16px;
    height: 100%;
    min-height: 0;
  }
  aside {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    border-right: 1px solid var(--line);
    padding-right: 12px;
  }
  nav {
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .g {
    margin: 10px 0 3px;
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  nav button {
    text-align: left;
    background: none;
    border: 0;
    padding: 5px 8px;
    border-radius: 5px;
    color: var(--text);
    font-size: 13px;
  }
  nav button:hover {
    background: var(--s-head, #13243d);
  }
  nav button.sel {
    background: var(--s-hi, #173a5e);
    color: var(--t-hi, #fff);
  }
  .none {
    color: var(--muted);
    font-size: 13px;
  }
  article {
    overflow: auto;
    padding-right: 8px;
    line-height: 1.55;
    font-size: 14px;
    max-width: 780px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 19px;
  }
  article :global(p),
  article :global(ul),
  article :global(ol) {
    margin: 0 0 10px;
  }
  article :global(li) {
    margin-bottom: 4px;
  }
  article :global(kbd) {
    display: inline-block;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-bottom-width: 2px;
    border-radius: 4px;
    background: var(--s-in, #0b1a2f);
    font-family: var(--mono, monospace);
    font-size: 12px;
  }
  article :global(code),
  article :global(pre) {
    font-family: var(--mono, monospace);
    background: var(--s-in, #0b1a2f);
    border-radius: 4px;
    padding: 1px 5px;
    font-size: 12.5px;
  }
  article :global(pre) {
    padding: 10px 12px;
    white-space: pre-wrap;
  }
  article :global(table) {
    border-collapse: collapse;
  }
  article :global(td) {
    padding: 4px 14px 4px 0;
    border-bottom: 1px solid var(--line);
    vertical-align: top;
  }
  .foot {
    margin-top: 24px;
    color: var(--muted);
    font-size: 12px;
  }
</style>
