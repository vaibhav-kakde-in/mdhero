<script lang="ts">
  import { Pencil, Trash2, RotateCcw, ChevronDown, ChevronRight } from "@lucide/svelte";
  import {
    aiLookup,
    addProvider,
    removeProvider,
    updateProvider,
    addPrompt,
    removePrompt,
    updatePrompt,
    setDefaultProvider,
    resetToDefaults,
    validateProviderUrl,
    type Provider,
    type Prompt,
  } from "$lib/stores/aiLookup";

  // Bundled favicons for the 5 default providers. Sourced once from
  // DuckDuckGo's favicon service (icons.duckduckgo.com/ip3/...) to avoid
  // bot-detection blocks when fetching directly from Cloudflare-fronted
  // providers (Claude, Perplexity, ChatGPT all return challenge pages or
  // 403s on direct curl). Vite imports give us content-hashed URLs and
  // proper MIME types per extension; no runtime network calls.
  import chatgptIcon from "$lib/assets/favicons/chatgpt.webp";
  import claudeIcon from "$lib/assets/favicons/claude.png";
  import perplexityIcon from "$lib/assets/favicons/perplexity.png";
  import googleIcon from "$lib/assets/favicons/google.ico";
  import wikipediaIcon from "$lib/assets/favicons/wikipedia.ico";
  import { t, translate } from "$lib/i18n";

  const DEFAULT_FAVICONS: Record<string, string> = {
    "default-chatgpt": chatgptIcon,
    "default-claude": claudeIcon,
    "default-perplexity": perplexityIcon,
    "default-google": googleIcon,
    "default-wikipedia": wikipediaIcon,
  };

  // Only one row can be edited or added at a time. Switching rows cancels.
  let editingProviderId = $state<string | null>(null);
  let addingProviderOpen = $state(false);
  let editingPromptKey = $state<string | null>(null); // `${providerId}:${promptId}`
  let addingPromptFor = $state<string | null>(null);

  // Provider edit / add form fields
  let pName = $state("");
  let pUrl = $state("");
  let pError = $state("");

  // Prompt edit / add form fields
  let prName = $state("");
  let prTemplate = $state("");
  let prError = $state("");

  // Collapse/expand state per provider. Providers with no prompts default
  // collapsed (less visual clutter); user can toggle either way.
  let manuallyToggled = $state<Set<string>>(new Set());
  let collapsed = $state<Set<string>>(new Set());

  // Track favicons that failed to load so we can swap to a letter fallback.
  let faviconErrored = $state<Set<string>>(new Set());

  function isExpanded(p: Provider): boolean {
    if (manuallyToggled.has(p.id)) return !collapsed.has(p.id);
    // Default: expanded if it has prompts, collapsed if empty
    return p.prompts.length > 0;
  }

  function toggleProvider(p: Provider) {
    manuallyToggled.add(p.id);
    if (collapsed.has(p.id)) collapsed.delete(p.id);
    else collapsed.add(p.id);
    // Force reactive update on the Set
    manuallyToggled = new Set(manuallyToggled);
    collapsed = new Set(collapsed);
  }

  function startEditProvider(p: Provider) {
    cancelAll();
    editingProviderId = p.id;
    pName = p.name;
    pUrl = p.urlTemplate;
    // Auto-expand when editing
    if (collapsed.has(p.id)) {
      collapsed.delete(p.id);
      manuallyToggled.add(p.id);
      collapsed = new Set(collapsed);
      manuallyToggled = new Set(manuallyToggled);
    }
  }

  function startAddProvider() {
    cancelAll();
    addingProviderOpen = true;
    pName = "";
    pUrl = "https://?q={prompt}";
  }

  function startEditPrompt(providerId: string, pr: Prompt) {
    cancelAll();
    editingPromptKey = `${providerId}:${pr.id}`;
    prName = pr.name;
    prTemplate = pr.template;
  }

  function startAddPrompt(providerId: string) {
    cancelAll();
    addingPromptFor = providerId;
    prName = "";
    prTemplate = "{selection}";
  }

  function cancelAll() {
    editingProviderId = null;
    addingProviderOpen = false;
    editingPromptKey = null;
    addingPromptFor = null;
    pError = "";
    prError = "";
  }

  function saveProviderForm(targetId: string | null) {
    if (!pName.trim()) {
      pError = translate("aiLookup.nameRequired");
      return;
    }
    const urlError = validateProviderUrl(pUrl);
    if (urlError) {
      pError = urlError;
      return;
    }
    if (targetId) {
      updateProvider(targetId, { name: pName.trim(), urlTemplate: pUrl.trim() });
    } else {
      addProvider(pName.trim(), pUrl.trim());
    }
    cancelAll();
  }

  function savePromptForm(providerId: string, promptId: string | null) {
    if (!prName.trim()) {
      prError = translate("aiLookup.nameRequired");
      return;
    }
    if (!prTemplate.trim()) {
      prError = translate("aiLookup.templateRequired");
      return;
    }
    if (promptId) {
      updatePrompt(providerId, promptId, {
        name: prName.trim(),
        template: prTemplate.trim(),
      });
    } else {
      addPrompt(providerId, prName.trim(), prTemplate.trim());
    }
    cancelAll();
  }

  function handleRemoveProvider(p: Provider) {
    const msg =
      p.prompts.length > 0
        ? translate("aiLookup.deleteProviderMsg", { name: p.name, count: p.prompts.length })
        : translate("aiLookup.deleteProviderMsgNoPrompts", { name: p.name });
    if (confirm(msg)) removeProvider(p.id);
  }

  function handleRemovePrompt(providerId: string, pr: Prompt) {
    if (confirm(translate("aiLookup.deletePromptMsg", { name: pr.name }))) removePrompt(providerId, pr.id);
  }

  function handleResetDefaults() {
    if (confirm(translate("aiLookup.resetConfirm"))) {
      resetToDefaults();
      cancelAll();
      manuallyToggled = new Set();
      collapsed = new Set();
      faviconErrored = new Set();
    }
  }

  // Resolve the favicon for a provider:
  // 1. The 5 default providers ship bundled icons (no runtime fetch).
  // 2. Custom providers attempt `${origin}/favicon.ico` directly. The webview
  //    sends a normal browser referrer so most sites serve the icon (the
  //    `referrerpolicy="no-referrer"` attribute is intentionally absent —
  //    omitting it tripped Cloudflare bot-detection on big providers).
  // 3. If neither works, the letter-circle fallback renders.
  function faviconUrl(p: Provider): string {
    if (DEFAULT_FAVICONS[p.id]) return DEFAULT_FAVICONS[p.id];
    try {
      const url = new URL(p.urlTemplate.replace("{prompt}", "x"));
      return `${url.origin}/favicon.ico`;
    } catch {
      return "";
    }
  }

  function onFaviconError(providerId: string) {
    faviconErrored.add(providerId);
    faviconErrored = new Set(faviconErrored);
  }
</script>

<div class="ail-root">
  {#each $aiLookup.providers as p (p.id)}
    {@const expanded = isExpanded(p)}
    {@const isEditingProvider = editingProviderId === p.id}
    <div class="provider" class:provider-collapsed={!expanded}>
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="provider-row" onclick={() => toggleProvider(p)}>
        <span class="chevron" aria-hidden="true">
          {#if expanded}<ChevronDown size={12} strokeWidth={2.25} />{:else}<ChevronRight size={12} strokeWidth={2.25} />{/if}
        </span>
        <span class="favicon-wrap">
          {#if faviconErrored.has(p.id) || !faviconUrl(p)}
            <span class="favicon-letter">{p.name.charAt(0).toUpperCase()}</span>
          {:else}
            <img
              class="favicon"
              src={faviconUrl(p)}
              alt=""
              onerror={() => onFaviconError(p.id)}
            />
          {/if}
        </span>
        <span class="provider-name">{p.name}</span>
        {#if p.prompts.length > 0}
          <span class="prompt-count">{p.prompts.length}</span>
        {/if}
        <div class="actions">
          <button
            class="icon-btn"
            title={$t('aiLookup.editProvider')}
            aria-label={$t('aiLookup.editProvider')}
            onclick={(e) => { e.stopPropagation(); startEditProvider(p); }}
          >
            <Pencil size={14} />
          </button>
          <button
            class="icon-btn icon-btn-danger"
            title={$t('aiLookup.deleteProvider')}
            aria-label={$t('aiLookup.deleteProvider')}
            onclick={(e) => { e.stopPropagation(); handleRemoveProvider(p); }}
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {#if expanded}
        {#if isEditingProvider}
          <div class="edit-form provider-edit-form">
            <input class="text-input" bind:value={pName} placeholder={$t('aiLookup.providerName')} />
            <input class="text-input mono" bind:value={pUrl} placeholder="https://example.com/?q={`{prompt}`}" />
            {#if pError}<div class="form-error">{pError}</div>{/if}
            <div class="form-actions">
              <button class="form-btn" onclick={cancelAll}>{$t('common.cancel')}</button>
              <button class="form-btn form-btn-primary" onclick={() => saveProviderForm(p.id)}>{$t('common.save')}</button>
            </div>
          </div>
        {/if}

        <div class="prompts">
          {#each p.prompts as pr (pr.id)}
            {@const isEditingThisPrompt = editingPromptKey === `${p.id}:${pr.id}`}
            {#if isEditingThisPrompt}
              <div class="edit-form prompt-edit-form">
                <input class="text-input" bind:value={prName} placeholder={$t('aiLookup.promptName')} />
                <textarea class="textarea-input" bind:value={prTemplate} rows="2" placeholder={$t('aiLookup.templatePlaceholder')}></textarea>
                {#if prError}<div class="form-error">{prError}</div>{/if}
                <div class="form-actions">
                  <button class="form-btn" onclick={cancelAll}>{$t('common.cancel')}</button>
                  <button class="form-btn form-btn-primary" onclick={() => savePromptForm(p.id, pr.id)}>{$t('common.save')}</button>
                </div>
              </div>
            {:else}
              <div class="prompt-row" title={pr.template}>
                <span class="prompt-name">{pr.name}</span>
                <div class="actions">
                  <button
                    class="icon-btn"
                    title={$t('aiLookup.editPrompt')}
                    aria-label={$t('aiLookup.editPrompt')}
                    onclick={() => startEditPrompt(p.id, pr)}
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    class="icon-btn icon-btn-danger"
                    title={$t('aiLookup.deletePrompt')}
                    aria-label={$t('aiLookup.deletePrompt')}
                    onclick={() => handleRemovePrompt(p.id, pr)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            {/if}
          {/each}

          {#if addingPromptFor === p.id}
            <div class="edit-form prompt-edit-form">
              <input class="text-input" bind:value={prName} placeholder={$t('aiLookup.promptName')} />
              <textarea class="textarea-input" bind:value={prTemplate} rows="2" placeholder={$t('aiLookup.templatePlaceholder')}></textarea>
              {#if prError}<div class="form-error">{prError}</div>{/if}
              <div class="form-actions">
                <button class="form-btn" onclick={cancelAll}>{$t('common.cancel')}</button>
                <button class="form-btn form-btn-primary" onclick={() => savePromptForm(p.id, null)}>{$t('aiLookup.add')}</button>
              </div>
            </div>
          {:else}
            <button class="add-prompt-btn" onclick={() => startAddPrompt(p.id)}>{$t('aiLookup.addPrompt')}</button>
          {/if}
        </div>
      {/if}
    </div>
  {/each}

  {#if addingProviderOpen}
    <div class="edit-form add-provider-form">
      <input class="text-input" bind:value={pName} placeholder={$t('aiLookup.providerName')} />
      <input class="text-input mono" bind:value={pUrl} placeholder="https://example.com/?q={`{prompt}`}" />
      {#if pError}<div class="form-error">{pError}</div>{/if}
      <div class="form-actions">
        <button class="form-btn" onclick={cancelAll}>{$t('common.cancel')}</button>
        <button class="form-btn form-btn-primary" onclick={() => saveProviderForm(null)}>{$t('aiLookup.add')}</button>
      </div>
    </div>
  {:else}
    <button class="add-provider-btn" onclick={startAddProvider}>{$t('aiLookup.addProvider')}</button>
  {/if}

  <div class="default-row">
    <span class="default-label">{$t('aiLookup.defaultForCustom')}</span>
    <div class="default-right">
      {#if $aiLookup.providers.length > 0}
        <div class="select-wrap">
          <select
            class="default-select"
            value={$aiLookup.defaultProviderId}
            onchange={(e) => setDefaultProvider(e.currentTarget.value)}
          >
            {#each $aiLookup.providers as p (p.id)}
              <option value={p.id}>{p.name}</option>
            {/each}
          </select>
          <span class="select-chevron" aria-hidden="true">
            <ChevronDown size={12} strokeWidth={2.25} />
          </span>
        </div>
      {/if}
      <button
        class="reset-icon-btn"
        title={$t('aiLookup.resetToDefaults')}
        aria-label={$t('aiLookup.resetAria')}
        onclick={handleResetDefaults}
      >
        <RotateCcw size={14} />
      </button>
    </div>
  </div>
</div>

<style>
  .ail-root {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  /* --- Provider card ---------------------------------------------------- */

  .provider {
    border: 1px solid var(--border-overlay);
    border-radius: var(--radius-md);
    background: transparent;
    overflow: hidden;
  }

  .provider-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    transition: background var(--duration-fast);
  }

  .provider-row:hover {
    background: #f7f7f9;
  }

  :global(html.dark) .provider-row:hover {
    background: #2a2a2c;
  }

  .chevron {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-faint);
    width: 14px;
    flex-shrink: 0;
  }

  .favicon-wrap {
    width: 16px;
    height: 16px;
    border-radius: var(--radius-xs);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    background: var(--bg-overlay-hover);
  }

  .favicon {
    width: 16px;
    height: 16px;
    object-fit: contain;
  }

  .favicon-letter {
    font-size: 10px;
    font-weight: 600;
    color: var(--text-secondary);
    line-height: 1;
  }

  .provider-name {
    font-size: 13px;
    font-weight: 500;
    color: var(--text);
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .prompt-count {
    font-size: 11px;
    color: var(--text-faint);
    font-variant-numeric: tabular-nums;
    background: var(--bg-overlay-hover);
    padding: 1px 6px;
    border-radius: var(--radius-md);
    flex-shrink: 0;
  }

  /* --- Actions (pencil + trash icons) ----------------------------------- */

  .actions {
    display: flex;
    gap: 2px;
    flex-shrink: 0;
    opacity: 0;
    transition: opacity var(--duration-fast);
  }

  .provider-row:hover .actions,
  .provider-row:focus-within .actions,
  .prompt-row:hover .actions,
  .prompt-row:focus-within .actions {
    opacity: 1;
  }

  .icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    padding: 0;
    background: none;
    border: none;
    border-radius: 5px;
    color: var(--text-muted);
    cursor: pointer;
    transition: background var(--duration-fast), color var(--duration-fast);
  }

  .icon-btn:hover {
    background: var(--bg-fill);
    color: var(--text);
  }

  .icon-btn-danger:hover {
    background: #fee;
    color: #c44;
  }

  :global(html.dark) .icon-btn-danger:hover {
    background: #2a1414;
    color: #ff6b6b;
  }

  /* --- Prompts list ----------------------------------------------------- */

  .prompts {
    padding: 0 10px 6px 36px; /* left aligns with provider name (after chevron + favicon + gaps) */
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .prompt-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 6px;
    border-radius: 5px;
    cursor: default;
    transition: background var(--duration-fast);
  }

  .prompt-row:hover {
    background: #f7f7f9;
  }

  :global(html.dark) .prompt-row:hover {
    background: #2a2a2c;
  }

  .prompt-name {
    font-size: 12.5px;
    color: var(--text);
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* --- Add buttons ------------------------------------------------------ */

  .add-prompt-btn,
  .add-provider-btn {
    background: none;
    border: 1px dashed #d1d1d6;
    border-radius: var(--radius-sm);
    padding: 6px 10px;
    font-size: 12px;
    color: var(--text-muted);
    cursor: pointer;
    transition: background var(--duration-fast), color var(--duration-fast), border-color var(--duration-fast);
  }

  :global(html.dark) .add-prompt-btn,
  :global(html.dark) .add-provider-btn {
    border-color: #48484a;
  }

  .add-prompt-btn {
    margin-top: 4px;
    align-self: flex-start;
  }

  .add-provider-btn {
    margin-top: 8px;
    text-align: center;
    width: 100%;
  }

  .add-prompt-btn:hover,
  .add-provider-btn:hover {
    background: var(--bg-hover);
    color: var(--text);
    border-color: #aeaeb2;
  }

  :global(html.dark) .add-prompt-btn:hover,
  :global(html.dark) .add-provider-btn:hover {
    border-color: #636366;
  }

  /* --- Edit forms (inline) --------------------------------------------- */

  .edit-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px;
    background: var(--bg-inset);
    border-top: 1px solid var(--border-overlay);
  }

  .provider-edit-form {
    margin: 0;
  }

  .prompt-edit-form {
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-overlay);
    border-top: 1px solid #e5e5ea;
    margin: 4px 0;
  }

  .add-provider-form {
    border-radius: var(--radius-md);
    border: 1px solid var(--border-overlay);
    margin-top: 8px;
  }

  .text-input,
  .textarea-input {
    background: var(--bg-overlay);
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    padding: 6px 8px;
    font-size: 12px;
    font-family: inherit;
    color: var(--text);
  }

  .text-input.mono,
  .textarea-input {
    font-family: "SF Mono", monospace;
    font-size: 11px;
  }

  .textarea-input {
    resize: vertical;
  }

  :global(html.dark) .text-input,
  :global(html.dark) .textarea-input {
    border-color: #3a3a3c;
  }

  .text-input:focus,
  .textarea-input:focus {
    outline: none;
    border-color: var(--accent-solid);
  }

  .form-error {
    font-size: 11px;
    color: #c44;
  }

  :global(html.dark) .form-error {
    color: #ff6b6b;
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .form-btn {
    padding: 4px 12px;
    background: var(--bg-overlay);
    border: 1px solid var(--border-strong);
    border-radius: 5px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
    cursor: pointer;
  }

  .form-btn-primary {
    background: var(--accent-solid);
    border-color: var(--accent-solid);
    color: var(--on-accent);
  }

  :global(html.dark) .form-btn-primary {
    background: #0891b2;
    border-color: #0891b2;
  }

  .form-btn-primary:hover {
    background: var(--accent-solid-hover);
    border-color: #0e7490;
  }

  /* --- Default-provider row + reset ------------------------------------ */

  .default-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 0 4px;
    border-top: 1px solid var(--border-subtle);
    margin-top: 10px;
  }

  .default-label {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .default-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  /* Custom-styled select to match the dark-mode dialog (avoids the native
     macOS up/down arrows that look out of place against the rest of the UI). */
  .select-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .default-select {
    appearance: none;
    -webkit-appearance: none;
    background: var(--bg-overlay);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    padding: 5px 26px 5px 10px;
    font-size: 12px;
    font-family: inherit;
    color: var(--text);
    cursor: pointer;
  }

  :global(html.dark) .default-select {
    border-color: #3a3a3c;
  }

  .default-select:focus {
    outline: none;
    border-color: var(--accent-solid);
  }

  .select-chevron {
    position: absolute;
    right: 8px;
    top: 50%;
    transform: translateY(-50%);
    display: inline-flex;
    align-items: center;
    color: var(--text-muted);
    pointer-events: none;
  }

  .reset-icon-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    padding: 0;
    background: none;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    cursor: pointer;
    transition: background var(--duration-fast), color var(--duration-fast), border-color var(--duration-fast);
  }

  .reset-icon-btn:hover {
    background: var(--bg-overlay-hover);
    color: var(--text);
    border-color: #d1d1d6;
  }

  :global(html.dark) .reset-icon-btn:hover {
    border-color: #48484a;
  }
</style>
