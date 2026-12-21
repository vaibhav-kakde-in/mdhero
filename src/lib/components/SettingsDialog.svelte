<script lang="ts">
  import { closeOnEscape } from "$lib/utils/dialog-escape";
  import { X } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { settings, type DiskMode } from "$lib/stores/settings";
  import { themeMode, type ThemeMode } from "$lib/stores/theme";
  import { isMac, MOD } from "$lib/utils/platform";
  import { t, locale, setLocale, SUPPORTED_LOCALES, type Locale } from "$lib/i18n";
  import AILookupSettings from "./AILookupSettings.svelte";

  let { visible = $bindable(false) }: { visible: boolean } = $props();
  let backdrop = $state<HTMLElement>();

  // Not in the settings store: a new launch decides whether to join this
  // window before its webview exists, so Rust owns this one (#71).
  const showWindowMode = !isMac();
  let openInExistingWindow = $state(false);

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
          <h3 class="section-title">{$t('settings.performance')}</h3>
          <label class="setting-row" title={$t('settings.diskModeTooltip')}>
            <div class="setting-text">
              <span class="setting-label">{$t('settings.diskMode')}</span>
            </div>
            <select
              class="setting-select"
              value={$settings.diskMode}
              onchange={(e) => settings.update((s) => ({ ...s, diskMode: e.currentTarget.value as DiskMode }))}
            >
              <option value="auto">{$t('settings.diskAuto')}</option>
              <option value="hdd">{$t('settings.diskHdd')}</option>
              <option value="ssd">{$t('settings.diskSsd')}</option>
            </select>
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
    background: rgba(0, 0, 0, 0.25);
    backdrop-filter: blur(3px);
    -webkit-backdrop-filter: blur(3px);
  }

  .dialog {
    width: 640px;
    max-height: 75vh;
    background: white;
    border: 1px solid #e5e5ea;
    border-radius: 12px;
    box-shadow: 0 20px 60px rgba(0,0,0,0.15), 0 4px 16px rgba(0,0,0,0.08);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  :global(html.dark) .dialog {
    background: #2c2c2e;
    border-color: #3a3a3c;
    box-shadow: 0 20px 60px rgba(0,0,0,0.4);
  }

  .dialog-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    border-bottom: 1px solid #f2f2f7;
  }

  :global(html.dark) .dialog-header {
    border-bottom-color: #3a3a3c;
  }

  .dialog-title {
    font-size: 15px;
    font-weight: 600;
    color: #1c1c1e;
    margin: 0;
  }

  :global(html.dark) .dialog-title {
    color: #e5e5e7;
  }

  .dialog-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: none;
    background: none;
    color: #aeaeb2;
    border-radius: 6px;
    cursor: pointer;
    transition: background 0.12s;
  }

  .dialog-close:hover {
    background: #f2f2f7;
    color: #636366;
  }

  :global(html.dark) .dialog-close:hover {
    background: #3a3a3c;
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
    border-top: 1px solid #f2f2f7;
    margin-top: 16px;
  }

  :global(html.dark) .settings-section + .settings-section {
    border-top-color: #3a3a3c;
  }

  .section-title {
    font-size: 11px;
    font-weight: 600;
    color: #aeaeb2;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin: 0 0 10px;
  }

  .section-hint {
    font-size: 11.5px;
    color: #8e8e93;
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
    color: #1c1c1e;
    font-weight: 500;
  }

  :global(html.dark) .setting-label {
    color: #e5e5e7;
  }

  .setting-hint {
    font-size: 11px;
    color: #8e8e93;
    line-height: 1.4;
  }

  :global(html.dark) .setting-hint {
    color: #8e8e93;
  }

  .setting-switch {
    -webkit-appearance: none;
    appearance: none;
    width: 36px;
    height: 20px;
    background: #e5e5ea;
    border-radius: 10px;
    position: relative;
    cursor: pointer;
    transition: background 0.15s;
    flex-shrink: 0;
    margin: 0;
  }

  .setting-select {
    flex-shrink: 0;
    max-width: 220px;
    padding: 5px 8px;
    font-size: 12px;
    color: #1c1c1e;
    background: #f9f9fb;
    border: 1px solid #e5e5ea;
    border-radius: 7px;
    outline: none;
    cursor: pointer;
  }

  :global(html.dark) .setting-select {
    background: #1c1c1e;
    border-color: #3a3a3c;
    color: #e5e5e7;
  }

  .setting-select:focus {
    border-color: #0891B2;
  }

  :global(html.dark) .setting-switch {
    background: #3a3a3c;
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
    transition: transform 0.15s;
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
