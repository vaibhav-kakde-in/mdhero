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
    background: white;
    border: 1px solid #e5e5ea;
    border-radius: 10px;
    box-shadow: 0 4px 24px rgba(0,0,0,0.08), 0 1px 4px rgba(0,0,0,0.04);
    z-index: 30;
    padding: 14px;
  }

  :global(html.dark) .rc-panel {
    background: #2c2c2e;
    border-color: #3a3a3c;
    box-shadow: 0 4px 24px rgba(0,0,0,0.3);
  }

  .rc-arrow {
    position: absolute;
    top: -5px;
    right: 60px;
    width: 10px;
    height: 10px;
    background: white;
    border-left: 1px solid #e5e5ea;
    border-top: 1px solid #e5e5ea;
    transform: rotate(45deg);
  }

  :global(html.dark) .rc-arrow {
    background: #2c2c2e;
    border-color: #3a3a3c;
  }

  .rc-title {
    font-size: 11px;
    font-weight: 600;
    color: #aeaeb2;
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
    color: #636366;
  }

  :global(html.dark) .rc-label {
    color: #8e8e93;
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
    color: #aeaeb2;
  }

  .rc-segmented {
    display: flex;
    gap: 1px;
    background: #e5e5ea;
    border-radius: 7px;
    overflow: hidden;
    margin-top: 6px;
  }

  :global(html.dark) .rc-segmented {
    background: #3a3a3c;
  }

  .rc-seg-btn {
    flex: 1;
    padding: 5px 0;
    font-size: 11px;
    font-weight: 500;
    background: #f2f2f7;
    color: #636366;
    border: none;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
  }

  :global(html.dark) .rc-seg-btn {
    background: #1c1c1e;
    color: #8e8e93;
  }

  .rc-seg-btn:hover {
    background: #e5e5ea;
  }

  :global(html.dark) .rc-seg-btn:hover {
    background: #2c2c2e;
  }

  .rc-seg-btn.active {
    background: #0891B2;
    color: white;
  }

  :global(html.dark) .rc-seg-btn.active {
    background: #0891B2;
    color: white;
  }

  .rc-range {
    width: 100%;
    height: 4px;
    -webkit-appearance: none;
    appearance: none;
    background: #e5e5ea;
    border-radius: 2px;
    outline: none;
  }

  :global(html.dark) .rc-range {
    background: #3a3a3c;
  }

  .rc-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #0891B2;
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
