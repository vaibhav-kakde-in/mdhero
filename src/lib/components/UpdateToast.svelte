<script lang="ts">
  import { updateAvailable, updateDismissed, dismissUpdate } from "$lib/stores/updater";
  import { installUpdate, updateInstalling, updateProgress, updateError } from "$lib/stores/autoUpdate";
  import { tabStore, HOME_TAB_ID } from "$lib/stores/tabs";
  import { t } from "$lib/i18n";

  const { activeTabId } = tabStore;

  async function openRelease() {
    const target = $updateAvailable?.download || $updateAvailable?.url;
    if (!target) return;
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(target);
    } catch {
      window.open(target, "_blank");
    }
  }
</script>

<!-- Hide the toast on the home tab — UpdateBanner shows there instead. -->
{#if $updateAvailable && !$updateDismissed && $activeTabId !== HOME_TAB_ID}
  <div class="update-toast">
    <div class="update-content">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M8 2v8M5 7l3 3 3-3" />
        <path d="M3 12v1h10v-1" />
      </svg>
      <span class="update-text">
        {#if $updateInstalling}
          {#if $updateProgress >= 0}{$t('update.downloadingShort', { progress: $updateProgress })}{:else}{$t('update.installingShort')}{/if}
        {:else if $updateError}
          {$t('update.failed')}
        {:else}
          {$t('update.toastAvailable', { version: $updateAvailable.version })}
        {/if}
      </span>
    </div>
    <div class="update-actions">
      {#if $updateInstalling}
        <!-- buttons hidden while installing; progress shows in the text -->
      {:else if $updateError}
        <button class="update-btn download" onclick={openRelease}>{$t('update.downloadManually')}</button>
        <button class="update-btn dismiss" onclick={dismissUpdate}>{$t('update.later')}</button>
      {:else}
        <button class="update-btn download" onclick={installUpdate}>{$t('update.updateNow')}</button>
        <button class="update-btn dismiss" onclick={dismissUpdate}>{$t('update.later')}</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .update-toast {
    position: fixed;
    bottom: 48px;
    right: 16px;
    z-index: 100;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    background: var(--bg-overlay);
    border: 1px solid var(--border-overlay);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-menu);
    font-size: 12px;
    animation: slideUp 0.3s ease-out;
  }

  @keyframes slideUp {
    from { opacity: 0; transform: translateY(10px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .update-content {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text);
  }

  .update-content svg {
    color: #0891B2;
    flex-shrink: 0;
  }

  .update-text {
    white-space: nowrap;
  }

  .update-actions {
    display: flex;
    gap: 4px;
  }

  .update-btn {
    padding: 4px 12px;
    font-size: 11px;
    font-weight: 500;
    border: none;
    border-radius: var(--radius-sm);
    cursor: pointer;
    transition: background var(--duration);
    white-space: nowrap;
  }

  .update-btn.download {
    background: var(--accent-solid);
    color: var(--on-accent);
  }

  .update-btn.download:hover {
    background: var(--accent-solid-hover);
  }

  .update-btn.dismiss {
    background: transparent;
    color: var(--text-muted);
  }

  .update-btn.dismiss:hover {
    background: var(--bg-overlay-hover);
    color: var(--text-secondary);
  }

  @media print {
    .update-toast { display: none !important; }
  }
</style>
