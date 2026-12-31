<script lang="ts">
  import { tick } from "svelte";
  import { aiLookup, assembleUrl, type Provider } from "$lib/stores/aiLookup";
  import { t, translate } from "$lib/i18n";

  let {
    visible = $bindable(false),
    selection = "",
  }: { visible: boolean; selection?: string } = $props();

  let promptText = $state("");
  let providerId = $state("");
  let error = $state("");
  let sending = $state(false);
  let promptEl: HTMLTextAreaElement | undefined = $state();

  const providers = $derived($aiLookup.providers);
  const defaultProviderId = $derived($aiLookup.defaultProviderId);
  const selectedProvider = $derived<Provider | undefined>(
    providers.find((p) => p.id === providerId),
  );
  const hasSelection = $derived(selection.trim().length > 0);
  const canSend = $derived(
    !!selectedProvider && promptText.trim().length > 0 && !sending,
  );

  // When the modal opens, reset transient state and focus the textarea. We
  // intentionally keep `promptText` blank each time — saved templates exist for
  // the "remember this wrapper" case; this modal is for ad-hoc prompts.
  $effect(() => {
    if (visible) {
      promptText = "";
      providerId = defaultProviderId || providers[0]?.id || "";
      error = "";
      sending = false;
      tick().then(() => promptEl?.focus());
    }
  });

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) visible = false;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      visible = false;
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSend();
    }
  }

  async function handleSend() {
    if (!canSend || !selectedProvider) return;
    sending = true;
    error = "";

    // Compose final prompt: user's wrapper + selection if present.
    // The provider's URL template has `{prompt}` (validated on save); the
    // composed string gets URL-encoded into that slot by assembleUrl.
    const composed = hasSelection ? `${promptText}\n\n${selection}` : promptText;

    try {
      // Reuse the provider's URL template with a synthetic prompt template
      // that's just the composed string. assembleUrl substitutes {selection}
      // first (no-op here, since composed has no token) then URL-encodes
      // into {prompt}.
      const url = assembleUrl(selectedProvider.urlTemplate, composed, "");
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      visible = false;
    } catch (err) {
      error = err instanceof Error ? err.message : translate("customPrompt.errOpenUrl");
      sending = false;
    }
  }
</script>

{#if visible}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="dialog-backdrop" onclick={handleBackdropClick} onkeydown={handleKeydown}>
    <div class="dialog">
      <div class="dialog-header">
        <h2 class="dialog-title">{$t('customPrompt.title')}</h2>
        <button onclick={() => (visible = false)} class="dialog-close" aria-label={$t('common.close')}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <line x1="3" y1="3" x2="11" y2="11"/><line x1="11" y1="3" x2="3" y2="11"/>
          </svg>
        </button>
      </div>

      <div class="dialog-body">
        {#if hasSelection}
          <div class="field">
            <div class="field-label">{$t('customPrompt.selectedText')}</div>
            <div class="selection-box" aria-readonly="true">{selection}</div>
          </div>
        {:else}
          <p class="no-selection-hint">{$t('customPrompt.noSelection')}</p>
        {/if}

        <div class="field">
          <label class="field-label" for="custom-prompt-text">
            {$t('customPrompt.yourPrompt')}
            {#if hasSelection}<span class="field-hint">{$t('customPrompt.selectionAppended')}</span>{/if}
          </label>
          <textarea
            id="custom-prompt-text"
            bind:this={promptEl}
            bind:value={promptText}
            placeholder={hasSelection
              ? $t('customPrompt.placeholderWithSelection')
              : $t('customPrompt.placeholderEmpty')}
            class="prompt-input"
            rows="4"
          ></textarea>
        </div>

        <div class="field field-row">
          <label class="field-label" for="custom-prompt-provider">{$t('customPrompt.provider')}</label>
          {#if providers.length === 0}
            <div class="no-providers">{$t('customPrompt.noProviders')}</div>
          {:else}
            <select
              id="custom-prompt-provider"
              bind:value={providerId}
              class="provider-select"
            >
              {#each providers as p (p.id)}
                <option value={p.id}>{p.name}</option>
              {/each}
            </select>
          {/if}
        </div>

        {#if error}
          <div class="error">{error}</div>
        {/if}
      </div>

      <div class="dialog-footer">
        <button onclick={() => (visible = false)} class="btn btn-secondary">
          {$t('common.cancel')}
        </button>
        <button onclick={handleSend} disabled={!canSend} class="btn btn-primary">
          {sending ? $t('customPrompt.opening') : $t('customPrompt.send')}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .dialog-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 10vh;
    background: var(--backdrop);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
  }

  .dialog {
    width: 520px;
    max-height: 80vh;
    background: var(--bg-overlay);
    border: 1px solid var(--border-overlay);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-dialog);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .dialog-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    border-bottom: 1px solid var(--border-subtle);
  }

  .dialog-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
    margin: 0;
  }

  .dialog-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    background: none;
    color: var(--text-faint);
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background var(--duration-fast);
  }

  .dialog-close:hover {
    background: var(--bg-overlay-hover);
    color: #636366;
  }

  :global(html.dark) .dialog-close:hover {
    color: #e5e5e7;
  }

  .dialog-body {
    padding: 14px 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-row {
    flex-direction: row;
    align-items: center;
    gap: 10px;
  }

  .field-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.3px;
  }

  .field-hint {
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text-faint);
    margin-left: 6px;
  }

  .selection-box {
    background: var(--bg-sunken);
    border: 1px solid var(--border-overlay);
    border-radius: var(--radius-md);
    padding: 10px 12px;
    font-size: 13px;
    color: var(--text);
    max-height: 120px;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .no-selection-hint {
    font-size: 12px;
    color: var(--text-muted);
    margin: 0;
    padding: 6px 0;
  }

  .prompt-input {
    width: 100%;
    background: var(--bg-card);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    padding: 10px 12px;
    font-size: 13px;
    color: var(--text);
    font-family: inherit;
    resize: vertical;
    line-height: 1.45;
  }

  :global(html.dark) .prompt-input {
    border-color: #3a3a3c;
  }

  .prompt-input:focus {
    outline: none;
    border-color: var(--accent-solid);
  }

  .provider-select {
    background: var(--bg-card);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    padding: 5px 8px;
    font-size: 13px;
    color: var(--text);
    font-family: inherit;
  }

  .no-providers {
    font-size: 12px;
    color: #c44;
  }

  :global(html.dark) .no-providers {
    color: #ff6b6b;
  }

  .error {
    font-size: 12px;
    color: #c44;
    padding: 6px 10px;
    background: #fef2f2;
    border-radius: var(--radius-sm);
  }

  :global(html.dark) .error {
    color: #ff6b6b;
    background: #2a1414;
  }

  .dialog-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding: 12px 16px;
    border-top: 1px solid var(--border-subtle);
  }

  .btn {
    padding: 6px 14px;
    border: none;
    border-radius: 7px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: background var(--duration-fast), opacity var(--duration-fast);
  }

  .btn-secondary {
    background: var(--bg-overlay-hover);
    color: var(--text);
  }

  .btn-secondary:hover {
    background: #e5e5ea;
  }

  :global(html.dark) .btn-secondary:hover {
    background: #48484a;
  }

  .btn-primary {
    background: var(--accent-solid);
    color: var(--on-accent);
  }

  .btn-primary:hover:not(:disabled) {
    background: var(--accent-solid-hover);
  }

  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
