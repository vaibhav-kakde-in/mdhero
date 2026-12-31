<script lang="ts">
  import { onMount } from "svelte";
  import { document } from "../stores/document";
  import { printPage } from "$lib/tauri/print";
  import { MOD } from "$lib/utils/platform";
  import { settings } from "../stores/settings";
  import { tocVisible, tocEntries, toggleToc, activeHeadingId } from "../stores/toc";
  import { openFileDialog } from "../tauri/files";
  import { copyAsRichText, copyAsMarkdown } from "../utils/clipboard";
  import { t, translate } from "$lib/i18n";
  import { showToast } from "$lib/stores/toast";
  import { toolbarHeight } from "$lib/stores/toolbar";
  import { TOOLBAR_HEIGHT } from "$lib/utils/layout";
  import ReaderControls from "./ReaderControls.svelte";
  import brandLogo from "$lib/assets/mdhero-icon.png";

  let {
    onPaste = () => {},
    onOpen = () => {},
    onUrl = () => {},
    rawMode = false,
    onRawToggle = () => {},
    isEditing = false,
    dirty = false,
    canEdit = false,
    editMode = "view",
    onSetMode = (_m: "view" | "split" | "edit") => {},
    onSave = () => {},
    onOpenSettings = () => {},
    canPresent = false,
    presenting = false,
    onTogglePresent = () => {},
  }: {
    onPaste?: () => void;
    onOpen?: () => void;
    onUrl?: () => void;
    rawMode?: boolean;
    onRawToggle?: () => void;
    isEditing?: boolean;
    dirty?: boolean;
    canEdit?: boolean;
    editMode?: "view" | "split" | "edit";
    onSetMode?: (m: "view" | "split" | "edit") => void;
    onSave?: () => void;
    onOpenSettings?: () => void;
    canPresent?: boolean;
    presenting?: boolean;
    onTogglePresent?: () => void;
  } = $props();

  let currentHeading = $derived(
    $activeHeadingId && $tocEntries.length > 0
      ? $tocEntries.find((e) => e.id === $activeHeadingId)?.text ?? null
      : null
  );

  let showReaderControls = $state(false);
  let showCopyMenu = $state(false);
  let showMoreMenu = $state(false);
  let copyFeedback = $state("");
  let copyOk = $state(true);
  // Measured by bind:offsetHeight below. Publishing it lets the tab row and
  // the fixed editor sit under the toolbar even when it wraps to two rows.
  let height = $state(TOOLBAR_HEIGHT);

  $effect(() => {
    if (height > 0) toolbarHeight.set(height);
  });

  function closeAll() {
    showReaderControls = false;
    showCopyMenu = false;
    showMoreMenu = false;
  }

  // Escape closes an open menu or the Aa panel and nothing else. Captured, so
  // the page's own Escape handler doesn't also close the tab.
  function handleMenuKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !(showCopyMenu || showMoreMenu || showReaderControls)) return;
    e.preventDefault();
    e.stopPropagation();
    closeAll();
  }

  // The Aa panel points at the button that opened it: Aa itself, or More at
  // the widths where Aa sits in that menu. It used to sit at a fixed place,
  // with its arrow under Export PDF.
  let aaButton = $state<HTMLButtonElement | null>(null);
  let moreButton = $state<HTMLButtonElement | null>(null);
  let readerOpener: HTMLElement | null = null;
  let readerAnchor = $state<DOMRect | null>(null);

  function measureReaderAnchor() {
    const box = readerOpener?.getBoundingClientRect();
    // Hidden (e.g. Aa after the window narrowed): point at More instead.
    readerAnchor = box && box.width > 0 ? box : moreButton?.getBoundingClientRect() ?? null;
  }

  function toggleReaderControls(opener: HTMLElement | null = aaButton) {
    const next = !showReaderControls;
    closeAll();
    showReaderControls = next;
    readerOpener = opener;
    if (next) measureReaderAnchor();
  }

  function toggleCopyMenu() {
    const next = !showCopyMenu;
    closeAll();
    showCopyMenu = next;
  }

  // Overflow menu for narrow windows: below ~960px the secondary icon buttons
  // fold in here rather than colliding with the centred mode switcher.
  function toggleMoreMenu() {
    const next = !showMoreMenu;
    closeAll();
    showMoreMenu = next;
  }

  // The copy and overflow menus are hidden by the same breakpoint that hides
  // their buttons. Cross it while one is open and the invisible backdrop would
  // otherwise stay over the window and swallow every click.
  onMount(() => {
    const narrow = window.matchMedia("(max-width: 960px)");
    const onChange = () => closeAll();
    narrow.addEventListener("change", onChange);
    return () => narrow.removeEventListener("change", onChange);
  });

  function toggleWidthMode() {
    closeAll();
    settings.update((s) => ({
      ...s,
      widthMode: s.widthMode === "wide" ? "comfortable" : "wide",
    }));
  }

  function handleExportPdf() {
    printPage();
  }

  async function handleCopyRichText() {
    const article = globalThis.document?.querySelector("article.prose");
    if (!article || !$document.content) return;
    const success = await copyAsRichText(article.innerHTML, $document.content);
    copyOk = success;
    copyFeedback = success ? translate("common.copied") : translate("common.copyFailed");
    showCopyMenu = false;
    setTimeout(() => (copyFeedback = ""), 1500);
  }

  async function handleCopyMarkdown() {
    if (!$document.content) return;
    const success = await copyAsMarkdown($document.content);
    copyOk = success;
    copyFeedback = success ? translate("common.copied") : translate("common.copyFailed");
    showCopyMenu = false;
    setTimeout(() => (copyFeedback = ""), 1500);
  }

  /**
   * Copy from the overflow menu. The copy button — and with it the inline
   * "Copied" label — is hidden at the widths where this menu exists, so echo
   * the same feedback as a toast instead of leaving the click silent.
   */
  async function copyFromMore(kind: "rich" | "markdown") {
    closeAll();
    if (kind === "rich") await handleCopyRichText();
    else await handleCopyMarkdown();
    if (copyFeedback) showToast(copyFeedback, 1600, copyOk ? "success" : "error");
  }

</script>

<svelte:window onkeydowncapture={handleMenuKeydown} onresize={() => showReaderControls && measureReaderAnchor()} />

<header class="toolbar" bind:offsetHeight={height}>
  <div class="toolbar-left">
    <img src={brandLogo} alt="MDHero" width="26" height="26" class="toolbar-logo" />
    <span class="toolbar-wordmark">MDHero</span>
    <div class="btn-group">
      <button onclick={onOpen} class="btn btn-primary" title={$t('toolbar.openTitle', { mod: MOD })}>
        {$t('toolbar.open')}
      </button>
      <button onclick={onPaste} class="btn btn-ghost" title={$t('toolbar.pasteTitle', { mod: MOD })}>
        {$t('toolbar.paste')}
      </button>
      <button onclick={onUrl} class="btn btn-ghost opt-url" title={$t('toolbar.openUrlTitle')}>
        <svg width="18" height="18" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="5.5"/><ellipse cx="7" cy="7" rx="2.5" ry="5.5"/><line x1="1.5" y1="7" x2="12.5" y2="7"/></svg>
      </button>
    </div>

    {#if $document.fileName && currentHeading}
      <span class="current-heading">{currentHeading}</span>
    {/if}
  </div>

  <!-- View / Split / Edit segmented control, centered in the toolbar. Split &
       Edit need an editable local file; when there isn't one they disable with
       an explaining tip. -->
  <div class="toolbar-center">
    <div
      class="mode-segmented"
      role="group"
      aria-label={$t('toolbar.viewModeAria')}
      title={!$document.filePath
        ? $t('toolbar.modeTitleNoFile')
        : !canEdit
        ? $t('toolbar.modeTitleNoEdit')
        : $t('toolbar.modeTitle')}
    >
      <button
        class="mode-seg"
        class:active={editMode === 'view'}
        onclick={() => onSetMode('view')}
        disabled={!$document.filePath}
      >{$t('toolbar.view')}</button>
      <button
        class="mode-seg"
        class:active={editMode === 'split'}
        onclick={() => onSetMode('split')}
        disabled={!canEdit}
      >{$t('toolbar.split')}</button>
      <button
        class="mode-seg"
        class:active={editMode === 'edit'}
        onclick={() => onSetMode('edit')}
        disabled={!canEdit}
      >{$t('toolbar.edit')}</button>
    </div>
  </div>

  <div class="toolbar-right">
    <button
      onclick={toggleToc}
      class="btn btn-icon"
      class:active={$tocVisible}
      disabled={!$document.renderedHtml || $tocEntries.length === 0 || isEditing}
      title={!$document.renderedHtml
        ? $t('toolbar.tocTitleNoHtml')
        : isEditing
        ? $t('toolbar.tocTitleEditing')
        : $tocEntries.length === 0
        ? $t('toolbar.tocTitleNoHeadings')
        : $t('toolbar.tocTitle')}
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="2" y1="4" x2="14" y2="4"/><line x1="2" y1="8" x2="10" y2="8"/><line x1="2" y1="12" x2="12" y2="12"/></svg>
    </button>

    <button
      bind:this={aaButton}
      onclick={() => toggleReaderControls(aaButton)}
      class="btn btn-icon icon-secondary"
      class:active={showReaderControls}
      disabled={!$document.renderedHtml}
      title={$document.renderedHtml ? $t('toolbar.readerTitle') : $t('toolbar.readerTitleNoFile')}
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><text x="1" y="12" font-size="12" font-weight="700" stroke="none" fill="currentColor" font-family="-apple-system, BlinkMacSystemFont, sans-serif">Aa</text></svg>
    </button>

    <button
      onclick={toggleWidthMode}
      class="btn btn-icon icon-secondary"
      class:active={$settings.widthMode === "wide"}
      disabled={!$document.renderedHtml}
      title={!$document.renderedHtml
        ? $t('toolbar.widthTitleNoFile')
        : $settings.widthMode === "wide"
        ? $t('toolbar.useComfortable')
        : $t('toolbar.useWide')}
      aria-label={$settings.widthMode === "wide" ? $t('toolbar.useComfortable') : $t('toolbar.useWide')}
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2.5 5.5V3.5h2" />
        <path d="M13.5 5.5V3.5h-2" />
        <path d="M2.5 10.5v2h2" />
        <path d="M13.5 10.5v2h-2" />
        <path d="M5.5 8h5" />
        <path d="M4 8l1.5-1.5" />
        <path d="M4 8l1.5 1.5" />
        <path d="M12 8l-1.5-1.5" />
        <path d="M12 8l-1.5 1.5" />
      </svg>
    </button>

    <button
      onclick={onRawToggle}
      class="btn btn-icon icon-secondary"
      class:active={rawMode}
      disabled={!$document.renderedHtml || isEditing}
      title={!$document.renderedHtml
        ? $t('toolbar.rawTitleNoFile')
        : isEditing
        ? $t('toolbar.rawTitleEditing')
        : $t('toolbar.rawTitle', { mod: MOD })}
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="6,5 2,8 6,11"/>
        <polyline points="10,5 14,8 10,11"/>
        <line x1="9" y1="3" x2="7" y2="13"/>
      </svg>
    </button>

    {#if canPresent}
      <button
        onclick={onTogglePresent}
        class="btn btn-icon icon-secondary"
        class:active={presenting}
        title={presenting ? $t('toolbar.exitPresentTitle') : $t('toolbar.presentTitle')}
        aria-label={presenting ? $t('toolbar.exitPresentAria') : $t('toolbar.presentTitle')}
      >
        <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <rect x="1.5" y="2.5" width="13" height="9" rx="1"/>
          <line x1="6" y1="14" x2="10" y2="14"/>
          <line x1="8" y1="11.5" x2="8" y2="14"/>
        </svg>
      </button>
    {/if}

    <button
      onclick={onSave}
      class="btn btn-icon save-btn"
      class:dirty
      disabled={!dirty}
      title={dirty ? $t('toolbar.saveDirty', { mod: MOD }) : $t('toolbar.saveClean')}
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 3h8l2 2v8H3z"/>
        <path d="M5 3v4h6V3"/>
        <rect x="5" y="9" width="6" height="4"/>
      </svg>
      {#if dirty}
        <span class="dirty-dot"></span>
      {/if}
    </button>

    <div class="relative more-wrap">
      <button
        bind:this={moreButton}
        onclick={toggleMoreMenu}
        class="btn btn-icon"
        class:active={showMoreMenu}
        title={$t('toolbar.more')}
        aria-label={$t('toolbar.more')}
        aria-expanded={showMoreMenu}
      >
        <svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.4"/><circle cx="8" cy="8" r="1.4"/><circle cx="13" cy="8" r="1.4"/></svg>
      </button>

      {#if showMoreMenu}
        <div class="dropdown more-dropdown">
          <button class="dropdown-item more-url" onclick={() => { closeAll(); onUrl(); }}>
            <span>{$t('toolbar.openUrlTitle')}</span>
          </button>
          <button class="dropdown-item" disabled={!$document.renderedHtml} onclick={() => toggleReaderControls(moreButton)}>
            <span>{$t('toolbar.readerTitle')}</span>
          </button>
          <button class="dropdown-item" disabled={!$document.renderedHtml} onclick={toggleWidthMode}>
            <span>{$settings.widthMode === "wide" ? $t('toolbar.useComfortable') : $t('toolbar.useWide')}</span>
          </button>
          <button class="dropdown-item" disabled={!$document.renderedHtml || isEditing} onclick={() => { closeAll(); onRawToggle(); }}>
            <span>{$t('toolbar.rawTitle', { mod: MOD })}</span>
          </button>
          <button class="dropdown-item" disabled={!$document.renderedHtml || isEditing} onclick={() => copyFromMore("rich")}>
            <span>{$t('toolbar.copyAsRichText')}</span>
          </button>
          <button class="dropdown-item" disabled={!$document.renderedHtml || isEditing} onclick={() => copyFromMore("markdown")}>
            <span>{$t('toolbar.copyAsMarkdown')}</span>
          </button>
          <button class="dropdown-item" disabled={!$document.renderedHtml || isEditing} onclick={() => { closeAll(); handleExportPdf(); }}>
            <span>{$t('toolbar.pdfTitle')}</span>
          </button>
          {#if canPresent}
            <button class="dropdown-item" onclick={() => { closeAll(); onTogglePresent(); }}>
              <span>{presenting ? $t('toolbar.exitPresentTitle') : $t('toolbar.presentTitle')}</span>
            </button>
          {/if}
        </div>
      {/if}
    </div>

    <div class="relative icon-secondary">
      <button
        onclick={toggleCopyMenu}
        class="btn btn-icon"
        disabled={!$document.renderedHtml || isEditing}
        title={!$document.renderedHtml
          ? $t('toolbar.copyTitleNoFile')
          : isEditing
          ? $t('toolbar.copyTitleEditing')
          : $t('toolbar.copyTitle')}
      >
        {#if copyFeedback}
          <span style="font-size:11px">{copyFeedback}</span>
        {:else}
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3h8"/></svg>
        {/if}
      </button>

      {#if showCopyMenu}
        <div class="dropdown">
          <button onclick={handleCopyRichText} class="dropdown-item">
            <span>{$t('toolbar.copyRichText')}</span>
            <span class="dropdown-hint">{$t('toolbar.copyRichTextHint')}</span>
          </button>
          <button onclick={handleCopyMarkdown} class="dropdown-item">
            <span>{$t('toolbar.copyMarkdown')}</span>
            <span class="dropdown-hint">{$t('toolbar.copyMarkdownHint')}</span>
          </button>
        </div>
      {/if}
    </div>

    <button
      onclick={handleExportPdf}
      class="btn btn-icon icon-secondary"
      disabled={!$document.renderedHtml || isEditing}
      title={!$document.renderedHtml
        ? $t('toolbar.pdfTitleNoFile')
        : isEditing
        ? $t('toolbar.pdfTitleEditing')
        : $t('toolbar.pdfTitle')}
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 2h6l3 3v9H4z"/>
        <path d="M10 2v3h3"/>
        <polyline points="6,9 8,11 10,9"/>
        <line x1="8" y1="7" x2="8" y2="11"/>
      </svg>
    </button>

    <div class="separator"></div>

    <button
      onclick={() => { closeAll(); onOpenSettings(); }}
      class="btn btn-icon"
      title={$t('toolbar.settings', { mod: MOD })}
      aria-label={$t('toolbar.settingsAria')}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
    </button>

  </div>
</header>

{#if showCopyMenu || showReaderControls || showMoreMenu}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-[9]" onclick={closeAll} onkeydown={() => {}}></div>
{/if}

<ReaderControls visible={showReaderControls} anchor={readerAnchor} />

<style>
  /* Three columns with equal side tracks keep the mode switcher dead-centre
     without taking it out of flow; the previous absolutely-positioned centre
     overlapped the left/right groups once the window got narrow. */
  .toolbar {
    position: sticky;
    top: 0;
    z-index: 20;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    background: rgba(250, 250, 250, 0.85);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border-bottom: 1px solid #e5e5e5;
  }

  :global(html.dark) .toolbar {
    background: rgba(22, 22, 24, 0.85);
    border-bottom-color: #2c2c2e;
  }

  .toolbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    overflow: hidden;
  }

  .toolbar-logo {
    flex-shrink: 0;
    border-radius: 6px;
    display: block;
  }

  .toolbar-wordmark {
    flex-shrink: 0;
    font-size: 17px;
    font-weight: 600;
    color: #1c1c1e;
    letter-spacing: -0.01em;
    margin-left: -3px;
  }

  :global(html.dark) .toolbar-wordmark {
    color: #e5e5e7;
  }

  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 2px;
    justify-self: end;
  }

  /* The grid's middle track sizes to the switcher and centres it. */
  .toolbar-center {
    display: flex;
    align-items: center;
  }

  .btn-group {
    display: flex;
    flex-shrink: 0;
    gap: 1px;
    background: #e5e5e5;
    border-radius: 7px;
    overflow: hidden;
  }

  :global(html.dark) .btn-group {
    background: #2c2c2e;
  }

  .btn {
    font-size: 12px;
    font-weight: 500;
    border: none;
    cursor: pointer;
    transition: background 0.15s, color 0.15s;
    white-space: nowrap;
  }

  .btn-primary {
    padding: 5px 14px;
    background: #0891B2;
    color: white;
    border-radius: 0;
  }

  .btn-primary:hover {
    background: #0E7490;
  }

  .btn-ghost {
    padding: 5px 14px;
    background: #f2f2f7;
    color: #3a3a3c;
  }

  :global(html.dark) .btn-ghost {
    background: #1c1c1e;
    color: #aeaeb2;
  }

  .btn-ghost:hover {
    background: #e5e5ea;
  }

  :global(html.dark) .btn-ghost:hover {
    background: #2c2c2e;
  }

  .btn-icon {
    padding: 5px 10px;
    background: transparent;
    color: #1c1c1e;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 500;
  }

  :global(html.dark) .btn-icon {
    color: #e5e5e7;
  }

  .btn-icon:hover:not(:disabled):not(.active) {
    background: #f2f2f7;
    color: #000000;
  }

  :global(html.dark) .btn-icon:hover:not(:disabled):not(.active) {
    background: #2c2c2e;
    color: #ffffff;
  }

  .btn-icon.active:hover:not(:disabled) {
    background: #d4eef3;
  }

  :global(html.dark) .btn-icon.active:hover:not(:disabled) {
    background: #14304a;
  }

  .btn-icon:disabled {
    opacity: 0.22;
    cursor: not-allowed;
  }

  :global(html.dark) .btn-icon:disabled {
    opacity: 0.28;
  }

  .btn-icon.active {
    background: #E5F5F8;
    color: #0891B2;
  }

  :global(html.dark) .btn-icon.active {
    background: #0A1E2E;
    color: #22D3EE;
  }

  .current-heading {
    font-size: 11px;
    color: #aeaeb2;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 200px;
  }

  .separator {
    width: 1px;
    height: 18px;
    background: #d1d1d6;
    margin: 0 4px;
  }

  :global(html.dark) .separator {
    background: #3a3a3c;
  }

  /* View / Split / Edit segmented control */
  .mode-segmented {
    display: inline-flex;
    align-items: stretch;
    height: 28px;
    padding: 2px;
    gap: 2px;
    background: #e8e8ed;
    border-radius: 7px;
  }

  :global(html.dark) .mode-segmented {
    background: #2c2c2e;
  }

  .mode-seg {
    border: none;
    background: transparent;
    color: #5f6368;
    font-size: 12px;
    font-weight: 500;
    padding: 0 10px;
    border-radius: 5px;
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }

  .mode-seg:hover:not(:disabled):not(.active) {
    color: #1c1c1e;
  }

  :global(html.dark) .mode-seg:hover:not(:disabled):not(.active) {
    color: #e5e5e7;
  }

  .mode-seg.active {
    background: #ffffff;
    color: #0891b2;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  :global(html.dark) .mode-seg.active {
    background: #48484a;
    color: #22d3ee;
  }

  .mode-seg:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .dropdown {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    width: 200px;
    background: white;
    border: 1px solid #e5e5e5;
    border-radius: 8px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.08), 0 1px 3px rgba(0,0,0,0.06);
    z-index: 50;
    padding: 4px;
    overflow: hidden;
  }

  :global(html.dark) .dropdown {
    background: #2c2c2e;
    border-color: #3a3a3c;
    box-shadow: 0 4px 20px rgba(0,0,0,0.3);
  }

  .dropdown-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    padding: 7px 10px;
    font-size: 12px;
    color: #1c1c1e;
    background: none;
    border: none;
    border-radius: 5px;
    cursor: pointer;
    text-align: left;
  }

  :global(html.dark) .dropdown-item {
    color: #e5e5e7;
  }

  .dropdown-item:hover {
    background: #f2f2f7;
  }

  :global(html.dark) .dropdown-item:hover {
    background: #3a3a3c;
  }

  .dropdown-hint {
    font-size: 11px;
    color: #aeaeb2;
  }

  .dropdown-item:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .dropdown-item:disabled:hover {
    background: none;
  }

  :global(html.dark) .dropdown-item:disabled:hover {
    background: none;
  }

  /* Overflow menu: hidden while every control fits, shown from the breakpoint
     below where the secondary icons fold into it. */
  .more-wrap {
    display: none;
    position: relative;
  }

  .more-dropdown {
    width: 240px;
  }

  .save-btn {
    position: relative;
  }

  .save-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .save-btn.dirty {
    color: #0891B2;
  }

  :global(html.dark) .save-btn.dirty {
    color: #22D3EE;
  }

  .dirty-dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #0891B2;
  }

  :global(html.dark) .dirty-dot {
    background: #22D3EE;
  }

  /* Narrow windows: shed the widest, least-used pieces first so the centred
     switcher keeps its room instead of colliding with either side. The
     secondary icons fold into `.more-wrap`; below 580px the rest wraps to a
     second row rather than pushing anything off-screen. */
  @media (max-width: 960px) {
    .icon-secondary { display: none; }
    .more-wrap { display: block; }
  }

  /* The heading keeps shrinking with its ellipsis until here; below this both
     it and the wordmark give way to the action buttons. These widths fit the
     longest labels (German), not only the English ones. */
  @media (max-width: 860px) {
    .current-heading { display: none; }
    .toolbar-wordmark { display: none; }
  }

  @media (max-width: 720px) {
    .opt-url { display: none; }
  }

  @media (max-width: 640px) {
    .toolbar { gap: 6px; padding: 6px 8px; }
    .btn-icon { padding: 5px 5px; }
    .mode-seg { padding: 0 6px; font-size: 11px; }
  }

  /* The URL button is still on the toolbar down to 720px, so the overflow
     menu only offers it once that button is gone. */
  @media (min-width: 721px) {
    .more-url { display: none; }
  }

  /* Too narrow for three columns: let the right group wrap under the rest.
     The toolbar then grows past one row, and the tab row, editor and panels
     follow it through --toolbar-h / --chrome-top above. */
  @media (max-width: 580px) {
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      padding: 6px 8px;
      row-gap: 2px;
    }
    .toolbar-left {
      flex: 0 1 auto;
    }
    .toolbar-right {
      margin-left: auto;
    }
  }

  @media print {
    .toolbar { display: none !important; }
  }
</style>
