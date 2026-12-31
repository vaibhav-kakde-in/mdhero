<script lang="ts">
  import { pinnedScan } from "$lib/tauri/pinned-files";
  import { pinnedFolders } from "$lib/stores/pinned";
  import { t } from "$lib/i18n";
</script>

{#if $pinnedScan.progress}
  <div class="scan-status">
    <span role="status">{$t('settings.scanProgress', { completed: $pinnedScan.progress.completed, discovered: $pinnedScan.progress.discovered })}</span>
    <button onclick={pinnedScan.cancel}>{$t('common.cancel')}</button>
  </div>
{:else if $pinnedScan.cancelled && $pinnedFolders.length}
  <div class="scan-status">
    <span role="status">{$t('settings.scanCancelled')}</span>
    <button onclick={() => pinnedScan.refresh($pinnedFolders)}>{$t('settings.scanRefresh')}</button>
  </div>
{/if}

<style>
  .scan-status { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; font-size: 0.8rem; color: inherit; margin: 8px 0; }
  .scan-status button { color: inherit; background: transparent; padding: 3px 8px; border: 1px solid currentColor; border-radius: 5px; cursor: pointer; }
</style>
