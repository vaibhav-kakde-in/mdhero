<script lang="ts">
  import { closeOnEscape } from "$lib/utils/dialog-escape";
  import { X } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { settings } from "$lib/stores/settings";
  import { themeMode, type ThemeMode } from "$lib/stores/theme";
  import { isMac, MOD } from "$lib/utils/platform";
  import { t, locale, setLocale, SUPPORTED_LOCALES, type Locale } from "$lib/i18n";
  import AILookupSettings from "./AILookupSettings.svelte";

  let { visible = $bindable(false) }: { visible: boolean } = $props();
  let backdrop = $state<HTMLElement>();

  // Not in the settings store: a new launch decides whether to join this
  // window before its webview exists, so Rust owns this one (#71).
  const showWindowMode = !isMac();
  let openInExistingWindow = $state(true);

  $effect(() => {
    if (visible && showWindowMode) {
      invoke<boolean>("get_open_in_existing_window")
        .then((enabled) => (openInExistingWindow = enabled))
        .catch(() => {});
    }
  });

  function setOpenInExistingWindow(enabled: boolean) {
    openInExistingWindow = enabled;
    invoke("set_open_in_existing_window", { enabled }).catch(() => {
      openInExistingWindow = !enabled;
    });
  }

  function handleBackdropClick(e: MouseEvent) {
    if (e.target === e.currentTarget) visible = false;
  }
</script>

<svelte:window onkeydowncapture={(e) => closeOnEscape(e, backdrop, () => (visible = false))} />

{#if visible}
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="dialog-backdrop" bind:this={backdrop} onclick={handleBackdropClick}>
    <div class="dialog">
      <div class="dialog-header">
        <h2 class="dialog-title">{$t('settings.title')}</h2>
        <button onclick={() => (visible = false)} class="dialog-close" aria-label={$t('common.close')}>
          <X size={16} />
        </button>
      </div>

      <div class="dialog-body">
        <section class="settings-section">
          <h3 class="section-title">{$t('settings.behavior')}</h3>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.theme')}</span>
              <span class="setting-hint">{$t('settings.themeHint')}</span>
            </div>
            <select
              class="setting-select"
              value={$themeMode}
              onchange={(e) => themeMode.set(e.currentTarget.value as ThemeMode)}
            >
              <option value="system">{$t('settings.themeSystem')}</option>
              <option value="light">{$t('settings.themeLight')}</option>
              <option value="dark">{$t('settings.themeDark')}</option>
            </select>
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.language')}</span>
              <span class="setting-hint">{$t('settings.languageHint')}</span>
            </div>
            <select
              class="setting-select"
              value={$locale}
              onchange={(e) => setLocale(e.currentTarget.value as Locale)}
            >
              {#each SUPPORTED_LOCALES as l (l.code)}
                <option value={l.code}>{l.nativeName} · {l.label}</option>
              {/each}
            </select>
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.closeOnEscape')}</span>
              <span class="setting-hint">{$t('settings.closeOnEscapeHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.closeOnEscape}
              onchange={(e) => settings.update((s) => ({ ...s, closeOnEscape: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.restoreTabs')}</span>
              <span class="setting-hint">{$t('settings.restoreTabsHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.restoreTabsOnLaunch}
              onchange={(e) => settings.update((s) => ({ ...s, restoreTabsOnLaunch: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          {#if showWindowMode}
            <label class="setting-row">
              <div class="setting-text">
                <span class="setting-label">{$t('settings.openInExistingWindow')}</span>
                <span class="setting-hint">{$t('settings.openInExistingWindowHint')}</span>
              </div>
              <input
                type="checkbox"
                checked={openInExistingWindow}
                onchange={(e) => setOpenInExistingWindow(e.currentTarget.checked)}
                class="setting-switch"
              />
            </label>
          {/if}

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.tabsOnSide')}</span>
              <span class="setting-hint">{$t('settings.tabsOnSideHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.tabsPosition === "side"}
              onchange={(e) => settings.update((s) => ({ ...s, tabsPosition: e.currentTarget.checked ? "side" : "top" }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.autoPresentMarp')}</span>
              <span class="setting-hint">{#each $t('settings.autoPresentMarpHint').split('{code}') as part, i}{#if i > 0}<code>marp: true</code>{/if}{part}{/each}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.autoPresentMarp}
              onchange={(e) => settings.update((s) => ({ ...s, autoPresentMarp: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.hardLineBreaks')}</span>
              <span class="setting-hint">{$t('settings.hardLineBreaksHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.hardLineBreaks}
              onchange={(e) => settings.update((s) => ({ ...s, hardLineBreaks: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.clickableTasks')}</span>
              <span class="setting-hint">{$t('settings.clickableTasksHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.clickableTasks}
              onchange={(e) => settings.update((s) => ({ ...s, clickableTasks: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.zenMode')}</span>
              <span class="setting-hint">{$t('settings.zenModeHint', { mod: MOD })}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.zenMode}
              onchange={(e) => settings.update((s) => ({ ...s, zenMode: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.autoCheckUpdates')}</span>
              <span class="setting-hint">{$t('settings.autoCheckUpdatesHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.autoCheckUpdates}
              onchange={(e) => settings.update((s) => ({ ...s, autoCheckUpdates: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>
        </section>

        <section class="settings-section">
          <h3 class="section-title">{$t('settings.editor')}</h3>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.lineNumbers')}</span>
              <span class="setting-hint">{$t('settings.lineNumbersHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.showLineNumbers}
              onchange={(e) => settings.update((s) => ({ ...s, showLineNumbers: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.syntaxHighlighting')}</span>
              <span class="setting-hint">{$t('settings.syntaxHighlightingHint')}</span>
            </div>
            <input
              type="checkbox"
              checked={$settings.syntaxHighlighting}
              onchange={(e) => settings.update((s) => ({ ...s, syntaxHighlighting: e.currentTarget.checked }))}
              class="setting-switch"
            />
          </label>

          <label class="setting-row">
            <div class="setting-text">
              <span class="setting-label">{$t('settings.splitPreviewSide')}</span>
              <span class="setting-hint">{$t('settings.splitPreviewSideHint')}</span>
            </div>
            <select
              class="setting-select"
              value={$settings.splitPreviewSide}
              onchange={(e) => settings.update((s) => ({ ...s, splitPreviewSide: e.currentTarget.value === "left" ? "left" : "right" }))}
            >
              <option value="right">{$t('settings.splitPreviewRight')}</option>
              <option value="left">{$t('settings.splitPreviewLeft')}</option>
            </select>
          </label>
        </section>

        <section class="settings-section">
          <h3 class="section-title">{$t('settings.aiLookup')}</h3>
          <p class="section-hint">{$t('settings.aiLookupHint')}</p>
          <AILookupSettings />
        </section>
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
    width: 640px;
    max-height: 75vh;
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
    padding: 8px 16px 16px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  .settings-section {
    padding-top: 12px;
  }

  .settings-section + .settings-section {
    border-top: 1px solid var(--border-subtle);
    margin-top: 16px;
  }

  .section-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-faint);
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin: 0 0 10px;
  }

  .section-hint {
    font-size: 11.5px;
    color: var(--text-muted);
    margin: -6px 0 12px;
    line-height: 1.4;
    max-width: 52ch;
  }

  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 8px 0;
    cursor: pointer;
  }

  .setting-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1;
    min-width: 0;
  }

  .setting-label {
    font-size: 13px;
    color: var(--text);
    font-weight: 500;
  }

  .setting-hint {
    font-size: 11px;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .setting-switch {
    -webkit-appearance: none;
    appearance: none;
    width: 36px;
    height: 20px;
    background: var(--bg-fill);
    border-radius: var(--radius-lg);
    position: relative;
    cursor: pointer;
    transition: background var(--duration);
    flex-shrink: 0;
    margin: 0;
  }

  .setting-select {
    flex-shrink: 0;
    max-width: 220px;
    padding: 5px 8px;
    font-size: 12px;
    color: var(--text);
    background: var(--bg-inset);
    border: 1px solid var(--border-overlay);
    border-radius: 7px;
    outline: none;
    cursor: pointer;
  }

  :global(html.dark) .setting-select {
    border-color: #3a3a3c;
  }

  .setting-select:focus {
    border-color: var(--accent-solid);
  }

  .setting-switch::before {
    content: "";
    position: absolute;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: white;
    top: 2px;
    left: 2px;
    transition: transform var(--duration);
    box-shadow: 0 1px 2px rgba(0,0,0,0.15);
  }

  .setting-switch:checked,
  :global(html.dark) .setting-switch:checked {
    background: #0891B2;
  }

  .setting-switch:checked::before {
    transform: translateX(16px);
  }
</style>
