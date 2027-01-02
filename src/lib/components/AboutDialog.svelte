<script lang="ts">
  import { closeOnEscape } from "$lib/utils/dialog-escape";
  import { onMount } from "svelte";
  import { X } from "@lucide/svelte";
  import { getVersion } from "@tauri-apps/api/app";
  import appIcon from "$lib/assets/mdhero-icon.png";
  import { t } from "$lib/i18n";

  let { visible = $bindable(false) }: { visible: boolean } = $props();
  let backdrop = $state<HTMLElement>();
  let appVersion = $state("");

  onMount(async () => {
    try {
      appVersion = await getVersion();
    } catch {
      appVersion = "unknown";
    }
  });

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
        <h2 class="dialog-title">{$t('about.title')}</h2>
        <button onclick={() => (visible = false)} class="dialog-close" aria-label={$t('common.close')}>
          <X size={16} />
        </button>
      </div>

      <div class="dialog-body">
        <div class="about-content">
          <img src={appIcon} class="app-icon" alt="MDHero" width="48" height="48" />
          <h3 class="app-name">MDHero</h3>
          <p class="app-version">{$t('about.version', { version: appVersion })}</p>
          <p class="app-description">{$t('about.description')}</p>
          <a
            class="app-link"
            href="https://github.com/vaibhav-kakde-in/mdhero"
            target="_blank"
            rel="noopener noreferrer"
          >
            github.com/vaibhav-kakde-in/mdhero
          </a>
        </div>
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
    width: 360px;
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
    padding: 24px 16px 28px;
  }

  .about-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 6px;
  }

  .app-icon {
    width: 48px;
    height: 48px;
    margin-bottom: 4px;
    border-radius: var(--radius-lg);
  }

  .app-name {
    font-size: 18px;
    font-weight: 700;
    color: var(--text);
    margin: 0;
  }

  .app-version {
    font-size: 13px;
    color: var(--text-muted);
    margin: 0;
  }

  .app-description {
    font-size: 13px;
    color: var(--text-secondary);
    margin: 8px 0 0;
    line-height: 1.4;
  }

  .app-link {
    font-size: 12px;
    color: #0891B2;
    text-decoration: none;
    margin-top: 8px;
    transition: opacity var(--duration-fast);
  }

  .app-link:hover {
    opacity: 0.75;
  }
</style>
