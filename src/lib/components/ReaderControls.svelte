<script lang="ts">
  import { settings, MIN_FONT_SIZE, MAX_FONT_SIZE, MIN_LINE_HEIGHT, MAX_LINE_HEIGHT } from "$lib/stores/settings";
  import { t, type MessageKey } from "$lib/i18n";

  let { visible = false, anchor = null }: { visible: boolean; anchor?: DOMRect | null } = $props();

  // Placed under the button it belongs to (`anchor`), kept inside the window,
  // with the arrow at the button's centre. Without an anchor it keeps the
  // old place at the right edge (the stylesheet's defaults).
  const PANEL_W = 240;
  const EDGE = 8;
  let place = $derived.by(() => {
    if (!anchor || typeof window === "undefined") return null;
    const centre = anchor.left + anchor.width / 2;
    const left = Math.min(Math.max(centre - PANEL_W / 2, EDGE), window.innerWidth - PANEL_W - EDGE);
    const arrow = Math.min(Math.max(centre - left - 5, 12), PANEL_W - 22);
    return { left, arrow };
  });

  const FONT_KEYS: Record<string, MessageKey> = {
    sans: "reader.fontSans",
    serif: "reader.fontSerif",
    mono: "reader.fontMono",
  };
</script>

{#if visible}
  <div class="rc-panel" style={place ? `left: ${place.left}px; right: auto` : undefined}>
    <div class="rc-arrow" style={place ? `left: ${place.arrow}px; right: auto` : undefined}></div>
    <h3 class="rc-title">{$t('reader.title')}</h3>

    <div class="rc-group">
      <span class="rc-label">{$t('reader.font')}</span>
      <div class="rc-segmented">
        {#each ["sans", "serif", "mono"] as font}
          <button
            onclick={() => settings.update((s) => ({ ...s, fontFamily: font as "sans" | "serif" | "mono" }))}
            class="rc-seg-btn"
            class:active={$settings.fontFamily === font}
          >
            {$t(FONT_KEYS[font])}
          </button>
        {/each}
      </div>
    </div>

    <div class="rc-group">
      <span class="rc-label">{$t('reader.textDirection')}</span>
      <div class="rc-segmented">
        {#each [["auto", "reader.dirAuto"], ["rtl", "reader.dirRtl"], ["ltr", "reader.dirLtr"]] as [dir, key]}
          <button
            onclick={() => settings.update((s) => ({ ...s, textDirection: dir as "auto" | "rtl" | "ltr" }))}
            class="rc-seg-btn"
            class:active={$settings.textDirection === dir}
          >
            {$t(key as MessageKey)}
          </button>
        {/each}
      </div>
    </div>

    <div class="rc-group">
      <div class="rc-label-row">
        <span class="rc-label">{$t('reader.textSize')}</span>
        <span class="rc-value">{$settings.fontSize}px</span>
      </div>
      <input
        type="range"
        min={MIN_FONT_SIZE}
        max={MAX_FONT_SIZE}
        step="1"
        value={$settings.fontSize}
        oninput={(e) => settings.update((s) => ({ ...s, fontSize: parseInt(e.currentTarget.value) }))}
        class="rc-range"
      />
    </div>

    <div class="rc-group">
      <div class="rc-label-row">
        <span class="rc-label">{$t('reader.lineSpacing')}</span>
        <span class="rc-value">{$settings.lineHeight.toFixed(1)}</span>
      </div>
      <input
        type="range"
        min={MIN_LINE_HEIGHT}
        max={MAX_LINE_HEIGHT}
        step="0.1"
        value={$settings.lineHeight}
        oninput={(e) => settings.update((s) => ({ ...s, lineHeight: parseFloat(e.currentTarget.value) }))}
        class="rc-range"
      />
    </div>

    <div class="rc-group">
      <span class="rc-label">{$t('reader.longCodeLines')}</span>
      <div class="rc-segmented">
        <button
          onclick={() => settings.update((s) => ({ ...s, wrapCodeBlocks: false }))}
          class="rc-seg-btn"
          class:active={!$settings.wrapCodeBlocks}
        >
          {$t('reader.codeScroll')}
        </button>
        <button
          onclick={() => settings.update((s) => ({ ...s, wrapCodeBlocks: true }))}
          class="rc-seg-btn"
          class:active={$settings.wrapCodeBlocks}
        >
          {$t('reader.codeWrap')}
        </button>
      </div>
    </div>

    <div class="rc-group">
      <span class="rc-label">{$t('reader.widthMode')}</span>
      <div class="rc-segmented">
        <button
          onclick={() => settings.update((s) => ({ ...s, widthMode: "comfortable" }))}
          class="rc-seg-btn"
          class:active={$settings.widthMode === "comfortable"}
        >
          {$t('reader.comfortable')}
        </button>
        <button
          onclick={() => settings.update((s) => ({ ...s, widthMode: "wide" }))}
          class="rc-seg-btn"
          class:active={$settings.widthMode === "wide"}
        >
          {$t('reader.wide')}
        </button>
      </div>
    </div>

    <div class="rc-group" class:disabled={$settings.widthMode === "wide"} style="margin-bottom: 0;">
      <div class="rc-label-row">
        <span class="rc-label">{$t('reader.contentWidth')}</span>
        <span class="rc-value">{$settings.widthMode === "wide" ? $t('reader.wide') : `${$settings.maxWidth}px`}</span>
      </div>
      <input
        type="range"
        min="560"
        max="3840"
        step="80"
        value={$settings.maxWidth}
        disabled={$settings.widthMode === "wide"}
        oninput={(e) => settings.update((s) => ({ ...s, maxWidth: parseInt(e.currentTarget.value) }))}
        class="rc-range"
      />
    </div>
  </div>
{/if}

<style>
  .rc-panel {
    position: fixed;
    right: 12px;
    top: var(--toolbar-h, 44px);
    width: 240px;
    background: var(--bg-overlay);
    border: 1px solid var(--border-overlay);
    border-radius: var(--radius-lg);
    box-shadow: 0 4px 24px rgba(0,0,0,0.08), 0 1px 4px rgba(0,0,0,0.04);
    z-index: 30;
    padding: 14px;
  }

  :global(html.dark) .rc-panel {
    box-shadow: 0 4px 24px rgba(0,0,0,0.3);
  }

  .rc-arrow {
    position: absolute;
    top: -5px;
    right: 60px;
    width: 10px;
    height: 10px;
    background: var(--bg-overlay);
    border-left: 1px solid #e5e5ea;
    border-top: 1px solid #e5e5ea;
    transform: rotate(45deg);
  }

  :global(html.dark) .rc-arrow {
    border-color: #3a3a3c;
  }

  .rc-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-faint);
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin: 0 0 12px;
  }

  .rc-group {
    margin-bottom: 14px;
  }

  /* Content width has no effect while "Wide" is active — dim + block it so the
     dependency is visible rather than a silently dead slider. */
  .rc-group.disabled {
    opacity: 0.4;
  }

  .rc-group.disabled .rc-range {
    cursor: not-allowed;
  }

  .rc-label {
    font-size: 12px;
    color: var(--text-tertiary);
  }

  .rc-label-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 6px;
  }

  .rc-value {
    font-size: 11px;
    font-family: "SF Mono", monospace;
    color: var(--text-faint);
  }

  .rc-segmented {
    display: flex;
    gap: 1px;
    background: var(--bg-fill);
    border-radius: 7px;
    overflow: hidden;
    margin-top: 6px;
  }

  .rc-seg-btn {
    flex: 1;
    padding: 5px 0;
    font-size: 11px;
    font-weight: 500;
    background: var(--bg-sunken);
    color: var(--text-tertiary);
    border: none;
    cursor: pointer;
    transition: background var(--duration), color var(--duration);
  }

  .rc-seg-btn:hover {
    background: var(--bg-sunken-hover);
  }

  .rc-seg-btn.active {
    background: var(--accent-solid);
    color: var(--on-accent);
  }

  .rc-range {
    width: 100%;
    height: 4px;
    -webkit-appearance: none;
    appearance: none;
    background: var(--bg-fill);
    border-radius: 2px;
    outline: none;
  }

  .rc-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--accent-solid);
    cursor: pointer;
    border: 2px solid white;
    box-shadow: 0 1px 3px rgba(0,0,0,0.2);
  }

  :global(html.dark) .rc-range::-webkit-slider-thumb {
    border-color: #2c2c2e;
  }

  @media print {
    .rc-panel { display: none !important; }
  }
</style>
