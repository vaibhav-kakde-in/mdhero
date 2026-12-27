<script lang="ts">
  import { onMount, onDestroy, tick } from "svelte";
  import { searchQuery, searchActiveIndex, searchTotal } from "$lib/stores/search";
  import { findMatches, buildHighlightHtml } from "$lib/utils/text-search";
  import { gutterHtml as buildGutterHtml, gutterWidth as buildGutterWidth, lineCount as countLines } from "$lib/utils/line-gutter";
  import { highlightMarkdownLines } from "$lib/utils/markdown-highlight";
  import { patchLines } from "$lib/utils/line-patch";
  import { diffText, editKind, historyFor, type HistoryState, type TextSelection } from "$lib/utils/edit-history";
  import { formatForShortcut, type FormatEdit } from "$lib/utils/markdown-format";
  import { isMac } from "$lib/utils/platform";

  let {
    value,
    onChange,
    historyKey,
    diskRevision = 0,
    fontSize = 14,
    lineHeight = 1.6,
    maxWidth = "720px",
    showLineNumbers = false,
    syntaxHighlighting = false,
    split = false,
    previewLeft = false,
  }: {
    value: string;
    onChange: (newValue: string) => void;
    /** Whose undo history this editor uses: the tab id, so it outlives the editor. */
    historyKey: string;
    /** Moves when the file was reloaded from disk into this clean tab (#177). */
    diskRevision?: number;
    fontSize?: number;
    lineHeight?: number;
    maxWidth?: string;
    showLineNumbers?: boolean;
    syntaxHighlighting?: boolean;
    split?: boolean;
    /** In Split, the preview takes the left half and the editor the right (#233). */
    previewLeft?: boolean;
  } = $props();

  let textareaEl: HTMLTextAreaElement | undefined = $state();
  let backdropEl: HTMLDivElement | undefined = $state();
  let syntaxEl: HTMLDivElement | undefined = $state();
  let gutterEl: HTMLDivElement | undefined = $state();

  // Local mirror so cursor doesn't jump on parent state updates
  // svelte-ignore state_referenced_locally
  let localValue = $state(value);

  // svelte-ignore state_referenced_locally
  const editHistory = historyFor(historyKey, value);

  // Keep local in sync if parent value changes from a different source
  // (e.g. external file reload while not editing — though unlikely while editor is mounted)
  $effect(() => {
    if (value !== localValue && document.activeElement !== textareaEl) {
      localValue = value;
      editHistory.recordExternal(value);
    }
  });

  // The file changed on disk and this tab had nothing unsaved (#177): take
  // the new text even while the textarea has focus, which the effect above
  // skips so that the parent catching up with typing can't undo a keystroke.
  // This one moves only on a reload, never on typing. The caret stays where
  // it was, clamped to the new text, instead of jumping to the end.
  // svelte-ignore state_referenced_locally
  let seenRevision = diskRevision;
  $effect(() => {
    if (diskRevision === seenRevision) return;
    seenRevision = diskRevision;
    const ta = textareaEl;
    const caret = ta && document.activeElement === ta ? { start: ta.selectionStart, end: ta.selectionEnd } : null;
    if (value !== localValue) {
      localValue = value;
      editHistory.recordExternal(value);
    }
    if (caret && ta) {
      void tick().then(() => {
        const n = ta.value.length;
        ta.setSelectionRange(Math.min(caret.start, n), Math.min(caret.end, n));
      });
    }
  });

  // Line-number gutter. Rendered as a third transparent mirror that wraps
  // identically to the textarea (same font, width, padding), so each logical
  // line's block has the same height as in the textarea and its number — a CSS
  // counter on the block — lines up with the block's top, even when the line
  // soft-wraps to several rows (continuation rows get no number, like a
  // wrapping code editor). No JS height measuring needed. The raw view (#110)
  // shares the same helpers.
  const lineCount = $derived(countLines(localValue));
  const gutterWidth = $derived(buildGutterWidth(lineCount));

  // --- Find-in-editor highlight backdrop --------------------------------------
  // mark.js can't highlight a <textarea> (its contents aren't markable DOM text),
  // so the find overlay's edit-mode path mirrors the text into an aria-hidden
  // backdrop sitting exactly behind the transparent textarea and paints <mark>s
  // there. The textarea's opaque text renders on top of the (transparent)
  // backdrop text, so only the match backgrounds show through.
  const matches = $derived(findMatches(localValue, $searchQuery));
  // Mirror the text with an appended trailing newline so the pre-wrap backdrop
  // reserves the same final line a <textarea> always keeps. Without it the
  // backdrop is ~1 line shorter, so near the document bottom its scrollTop
  // clamps to a smaller max and the highlights drift ~1 line below the text.
  // `matches` are computed on the un-suffixed `localValue`, so the extra newline
  // sits past every match and can't shift any offset.
  const highlightHtml = $derived(
    $searchQuery ? buildHighlightHtml(localValue + "\n", matches, $searchActiveIndex) : ""
  );

  // Publish the match count so the overlay's "n/total" counter and its
  // Enter / prev / next navigation work while editing.
  $effect(() => {
    searchTotal.set($searchQuery ? matches.length : 0);
  });

  // --- Syntax highlighting (#73) ----------------------------------------------
  // Same mirror technique as the find backdrop: a <textarea> cannot color parts
  // of its text, so the colored copy is painted in a layer just behind it and
  // the textarea's own text is made transparent, leaving its caret and
  // selection on top. The layer sits above the find backdrop so the colored
  // text shows over the match backgrounds.
  //
  // One element per line, patched in place (see line-patch.ts) rather than
  // re-rendered whole, so a keystroke only redraws the lines it changed. No
  // trailing newline needed here, unlike the find backdrop: a final empty line
  // gets its own (one-line-tall) element, just as the textarea keeps it.
  let syntaxLines: string[] = [];
  let syntaxLinesEl: HTMLDivElement | undefined;

  $effect(() => {
    const el = syntaxEl;
    if (!el) return;
    const next = highlightMarkdownLines(localValue);
    // A remounted layer (setting switched off and on) starts out empty.
    const prev = el === syntaxLinesEl ? syntaxLines : [];
    patchLines(el, prev, next, "sl");
    syntaxLines = next;
    syntaxLinesEl = el;
    // Line the layer up once it has rendered: when it mounts on a scrolled
    // textarea, and after an edit that grew the text past the height the
    // layer could scroll to before.
    syncBackdropScroll();
  });

  function syncBackdropScroll() {
    if (backdropEl && textareaEl) {
      backdropEl.scrollTop = textareaEl.scrollTop;
      backdropEl.scrollLeft = textareaEl.scrollLeft;
    }
    if (syntaxEl && textareaEl) {
      syntaxEl.scrollTop = textareaEl.scrollTop;
      syntaxEl.scrollLeft = textareaEl.scrollLeft;
    }
    if (gutterEl && textareaEl) {
      gutterEl.scrollTop = textareaEl.scrollTop;
    }
  }

  // Scroll the active match into view whenever it changes (next/prev/new search).
  $effect(() => {
    const idx = $searchActiveIndex;
    if (!$searchQuery || matches.length === 0) return;
    // Defer until the backdrop has rendered the new active <mark>.
    requestAnimationFrame(() => {
      const ta = textareaEl;
      const mark = backdropEl?.querySelector<HTMLElement>(`mark[data-match-index="${idx}"]`);
      if (!ta || !mark) return;
      const target = mark.offsetTop - ta.clientHeight / 2;
      ta.scrollTop = Math.max(0, target);
      syncBackdropScroll();
    });
  });

  onMount(() => {
    // The native menu on Linux has no built-in Undo/Redo, so its items send
    // this event to the focused element instead (see +page.svelte).
    const onMenuHistory = (e: Event) => {
      e.preventDefault();
      if ((e as CustomEvent).detail === "redo") redo();
      else undo();
    };
    textareaEl?.addEventListener("mdherohistory", onMenuHistory);
    tick().then(() => {
      try {
        textareaEl?.focus({ preventScroll: true });
      } catch {
        textareaEl?.focus();
      }
    });
  });

  onDestroy(() => {
    // Don't leave a stale match count behind when leaving edit mode.
    searchTotal.set(0);
  });

  // Which logical line the caret is on, for the current-line highlight. Read
  // from selectionStart on every caret move (input, click, arrow keys, focus).
  let activeLine = $state(0);

  // Rebuilt on each caret move so the active line can be marked. O(lines) per
  // keystroke — fine for typical docs; switch to a single positioned highlight
  // bar if it ever lags on very large files.
  const gutterHtml = $derived(showLineNumbers ? buildGutterHtml(localValue, activeLine) : "");
  function updateActiveLine() {
    if (!textareaEl) return;
    activeLine = localValue.slice(0, textareaEl.selectionStart).split("\n").length - 1;
  }

  // --- Undo / redo (#182) -----------------------------------------------------
  // Every edit goes into `editHistory`, and Cmd/Ctrl+Z, the Edit menu and the
  // context menu all undo from it instead of from the textarea's own history.
  // The app's own edits go through execCommand so the browser still treats them
  // as editing (it scrolls the caret into view and keeps Undo enabled in the
  // native menus); `applying` keeps them from being recorded twice.
  let selectionBefore: TextSelection = { start: 0, end: 0 };
  let applying = false;

  function currentSelection(): TextSelection {
    return { start: textareaEl?.selectionStart ?? 0, end: textareaEl?.selectionEnd ?? 0 };
  }

  /** Replaces `start`..`end` with `text` as a browser edit, falling back to setRangeText. */
  function replaceRange(ta: HTMLTextAreaElement, start: number, end: number, text: string) {
    applying = true;
    try {
      ta.setSelectionRange(start, end);
      const done = text ? document.execCommand("insertText", false, text) : document.execCommand("delete");
      if (!done) ta.setRangeText(text, start, end, "end");
    } finally {
      applying = false;
    }
  }

  function afterChange() {
    if (!textareaEl) return;
    localValue = textareaEl.value;
    onChange(localValue);
    updateActiveLine();
    syncBackdropScroll();
  }

  function restore(state: HistoryState | null) {
    const ta = textareaEl;
    if (!state || !ta) return;
    ta.focus();
    const { at, removed, inserted } = diffText(ta.value, state.text);
    replaceRange(ta, at, at + removed.length, inserted);
    if (ta.value !== state.text) ta.value = state.text;
    ta.setSelectionRange(state.selection.start, state.selection.end);
    afterChange();
  }

  function undo() {
    restore(editHistory.undo());
  }

  function redo() {
    restore(editHistory.redo());
  }

  function handleBeforeInput(e: InputEvent) {
    // Undo/Redo from the native Edit menu or the right-click menu.
    if (e.inputType === "historyUndo" || e.inputType === "historyRedo") {
      e.preventDefault();
      if (e.inputType === "historyUndo") undo();
      else redo();
      return;
    }
    if (!e.isComposing) selectionBefore = currentSelection();
  }

  function handleInput(e: Event) {
    if (applying) return;
    const ie = e as InputEvent;
    // An IME composition is recorded once, when it ends.
    if (!ie.isComposing) {
      editHistory.record(textareaEl!.value, selectionBefore, currentSelection(), editKind(ie.inputType));
    }
    afterChange();
  }

  function handleCompositionEnd() {
    editHistory.record(textareaEl!.value, selectionBefore, currentSelection(), "type");
  }

  /** The letter a shortcut was typed with, by layout or, on non-Latin layouts, by key position. */
  function shortcutLetter(e: KeyboardEvent): string {
    const key = e.key.toLowerCase();
    if (/^[a-z]$/.test(key)) return key;
    return e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : key;
  }

  /** Applies a formatting shortcut (#208) as one undoable edit. */
  function applyFormat(ta: HTMLTextAreaElement, edit: FormatEdit) {
    const before = currentSelection();
    replaceRange(ta, edit.start, edit.end, edit.text);
    ta.setSelectionRange(edit.selection.start, edit.selection.end);
    editHistory.record(ta.value, before, currentSelection(), "other");
    afterChange();
  }

  function handleKeydown(e: KeyboardEvent) {
    const t = e.target as HTMLTextAreaElement;
    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const letter = shortcutLetter(e);
      // Ctrl+Y is redo on Windows and Linux only; on macOS it's Emacs "yank".
      if (letter === "z" || (letter === "y" && e.ctrlKey && !e.shiftKey && !isMac())) {
        e.preventDefault();
        if (letter === "y" || e.shiftKey) redo();
        else undo();
        return;
      }
      const format = formatForShortcut(letter, e.shiftKey);
      if (format) {
        e.preventDefault();
        applyFormat(t, format(t.value, currentSelection()));
        return;
      }
    }

    // Tab inserts 2 spaces instead of moving focus
    if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const before = currentSelection();
      replaceRange(t, before.start, before.end, "  ");
      editHistory.record(t.value, before, currentSelection(), "other");
      afterChange();
    }
  }
</script>

<div class="editor-wrap" class:split class:preview-left={split && previewLeft}>
  <div class="editor-stack" class:with-gutter={showLineNumbers} style="max-width: {maxWidth}; --gutter-w: {gutterWidth};">
    {#if showLineNumbers}
      <!-- Line-number gutter: a transparent mirror wrapping identically to the
           textarea; CSS counters on each line block render the numbers. -->
      <div
        bind:this={gutterEl}
        class="editor-gutter"
        aria-hidden="true"
        style="font-size: {fontSize}px; line-height: {lineHeight};"
      >{@html gutterHtml}</div>
    {/if}
    <!-- Highlight layer: mirrors the textarea text so search matches can be
         painted behind the transparent textarea. -->
    <div
      bind:this={backdropEl}
      class="editor-backdrop"
      class:with-gutter={showLineNumbers}
      aria-hidden="true"
      style="font-size: {fontSize}px; line-height: {lineHeight};"
    >{@html highlightHtml}</div>
    {#if syntaxHighlighting}
      <!-- Syntax layer (#73): the visible, colored copy of the text, one
           div.sl per line, filled by the effect above. -->
      <div
        bind:this={syntaxEl}
        class="editor-backdrop editor-syntax"
        class:with-gutter={showLineNumbers}
        aria-hidden="true"
        style="font-size: {fontSize}px; line-height: {lineHeight};"
      ></div>
    {/if}
    <textarea
      bind:this={textareaEl}
      bind:value={localValue}
      onbeforeinput={handleBeforeInput}
      oninput={handleInput}
      oncompositionstart={() => (selectionBefore = currentSelection())}
      oncompositionend={handleCompositionEnd}
      onkeydown={handleKeydown}
      onkeyup={updateActiveLine}
      onclick={updateActiveLine}
      onfocus={updateActiveLine}
      onscroll={syncBackdropScroll}
      class="editor"
      class:with-gutter={showLineNumbers}
      class:highlighted={syntaxHighlighting}
      style="font-size: {fontSize}px; line-height: {lineHeight};"
      spellcheck="false"
      autocomplete="off"
      autocapitalize="off"
    ></textarea>
  </div>
</div>

<style>
  .editor-wrap {
    /* Fixed positioning so the editor cannot contribute to window scroll height.
       Sits below the sticky toolbar and top tabs (`--chrome-top`), right of
       the side tabs panel when there is one (`--tabs-w`), and fills the
       remaining viewport. This guarantees a single scrollbar (the textarea's). */
    position: fixed;
    top: var(--chrome-top, 88px);
    left: var(--tabs-w, 0px);
    right: 0;
    bottom: 0;
    display: flex;
    justify-content: center;
    background: #fafafa;
    z-index: 1;
  }

  :global(html.dark) .editor-wrap {
    background: #161618;
  }

  /* Split mode (#19): editor occupies the left half; the preview pane (in
     +page) fills the right half. A divider marks the seam. */
  .editor-wrap.split {
    right: calc((100% - var(--tabs-w, 0px)) / 2);
    border-right: 1px solid #e5e5e5;
  }

  :global(html.dark) .editor-wrap.split {
    border-right-color: #2c2c2e;
  }

  /* Preview on the left (#233): the editor takes the right half, and the
     divider moves to its left edge. */
  .editor-wrap.split.preview-left {
    left: calc(var(--tabs-w, 0px) + (100% - var(--tabs-w, 0px)) / 2);
    right: 0;
    border-right: none;
    border-left: 1px solid #e5e5e5;
  }

  :global(html.dark) .editor-wrap.split.preview-left {
    border-left-color: #2c2c2e;
  }

  .editor-stack {
    position: relative;
    flex: 1;
    width: 100%;
    height: 100%;
  }

  /* The textarea, the highlight backdrop, and the line-number gutter MUST share
     identical text metrics and box sizing so their wrapped lines line up. */
  .editor,
  .editor-backdrop,
  .editor-gutter {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 32px;
    border: none;
    font-family: "SF Mono", "JetBrains Mono", "Fira Code", Menlo, monospace;
    tab-size: 2;
    -moz-tab-size: 2;
    white-space: pre-wrap;
    word-wrap: break-word;
    overflow-wrap: break-word;
    box-sizing: border-box;
    /* Both layers MUST reserve an identical scrollbar gutter, otherwise their
       lines wrap at different widths. The textarea is the scroll container, so
       when its vertical scrollbar appears it shrinks the text width by the
       scrollbar's size; the backdrop (no scrollbar) would keep the full width,
       so its lines wrap later and the highlights drift up by one row per
       differently-wrapped line, accumulating down the document. Forcing
       `overflow-y: scroll` on BOTH always reserves the same gutter (zero with
       macOS overlay scrollbars, ~15px with classic ones), keeping them in sync. */
    overflow-x: hidden;
    overflow-y: scroll;
  }

  .editor {
    background: transparent;
    outline: none;
    resize: none;
    color: #1c1c1e;
    z-index: 1;
  }

  :global(html.dark) .editor {
    color: #e5e5e7;
  }

  .editor::placeholder {
    color: #aeaeb2;
  }

  /* With syntax highlighting the text is drawn by the syntax layer below, so
     the textarea only shows its caret and a see-through selection. The caret
     color must be set explicitly: it defaults to the (now transparent) text
     color. */
  .editor.highlighted {
    color: transparent;
    caret-color: #1c1c1e;
  }

  /* Repeats `color: transparent`: the dark `.editor` rule above is more
     specific than `.editor.highlighted` and would paint the plain text back
     over the colored layer. */
  :global(html.dark) .editor.highlighted {
    color: transparent;
    caret-color: #e5e5e7;
  }

  .editor.highlighted::selection {
    color: transparent;
    background: rgba(0, 122, 255, 0.22);
  }

  :global(html.dark) .editor.highlighted::selection {
    background: rgba(10, 132, 255, 0.35);
  }

  .editor-backdrop {
    color: transparent;
    pointer-events: none;
    -webkit-user-select: none;
    user-select: none;
    z-index: 0;
  }

  /* Same base color as the plain textarea. */
  .editor-backdrop.editor-syntax {
    color: #1c1c1e;
  }

  :global(html.dark) .editor-backdrop.editor-syntax {
    color: #e5e5e7;
  }

  /* An empty line's block would collapse to zero height and pull every line
     below it up; a zero-width space keeps it one line tall, as the gutter
     does, without adding a character to the text. */
  .editor-syntax :global(.sl:empty)::before {
    content: "\200b";
  }

  /* Token colors for the spans markdown-highlight.ts emits, light then dark,
     drawn from the GitHub palette the code blocks in the preview already use.
     Color, weight, style and decoration only: anything that changes a glyph's
     width (size, letter spacing, padding) would make this layer wrap
     differently from the textarea and pull the text away from the caret. No
     backgrounds either, or they would hide the find matches painted below. */
  .editor-syntax :global(.md-mark) { color: #8c959f; }
  .editor-syntax :global(.md-heading) { color: #0550ae; font-weight: 700; }
  .editor-syntax :global(.md-strong) { font-weight: 700; }
  .editor-syntax :global(.md-em) { font-style: italic; }
  .editor-syntax :global(.md-strike) { color: #6e7781; text-decoration: line-through; }
  .editor-syntax :global(.md-code) { color: #8250df; }
  .editor-syntax :global(.md-math) { color: #116329; }
  .editor-syntax :global(.md-link) {
    color: #0969da;
    text-decoration: underline;
    text-decoration-color: rgba(9, 105, 218, 0.35);
    text-underline-offset: 2px;
  }
  .editor-syntax :global(.md-url) { color: #6e7781; }
  .editor-syntax :global(.md-list) { color: #bc4c00; }
  .editor-syntax :global(.md-quote) { color: #57606a; }
  .editor-syntax :global(.md-meta) { color: #57606a; }
  .editor-syntax :global(.md-key) { color: #953800; }

  :global(html.dark) .editor-syntax :global(.md-mark) { color: #6e7681; }
  :global(html.dark) .editor-syntax :global(.md-heading) { color: #79c0ff; }
  :global(html.dark) .editor-syntax :global(.md-strike) { color: #8b949e; }
  :global(html.dark) .editor-syntax :global(.md-code) { color: #d2a8ff; }
  :global(html.dark) .editor-syntax :global(.md-math) { color: #7ee787; }
  :global(html.dark) .editor-syntax :global(.md-link) {
    color: #58a6ff;
    text-decoration-color: rgba(88, 166, 255, 0.4);
  }
  :global(html.dark) .editor-syntax :global(.md-url) { color: #8b949e; }
  :global(html.dark) .editor-syntax :global(.md-list) { color: #ffa657; }
  :global(html.dark) .editor-syntax :global(.md-quote) { color: #9198a1; }
  :global(html.dark) .editor-syntax :global(.md-meta) { color: #9198a1; }
  :global(html.dark) .editor-syntax :global(.md-key) { color: #ffa657; }

  /* With the gutter on, both text layers shift right by the gutter width so
     their text starts after the numbers and still wraps at a matching width. */
  .editor.with-gutter,
  .editor-backdrop.with-gutter {
    padding-left: calc(32px + var(--gutter-w));
  }

  /* Line-number gutter. Transparent full-width text mirror (so line blocks wrap
     to the same heights as the textarea); the number is a CSS counter drawn in
     the left strip. overflow:hidden + JS scrollTop sync keeps it aligned.
     ponytail: exact on macOS overlay scrollbars (0px); on classic scrollbars the
     textarea reserves a ~15px gutter this layer doesn't, so long wrapped lines
     can drift — same known trade-off the search backdrop documents above. */
  .editor-gutter {
    padding-left: calc(32px + var(--gutter-w));
    color: transparent;
    pointer-events: none;
    -webkit-user-select: none;
    user-select: none;
    overflow: hidden;
    z-index: 0;
    counter-reset: gl;
  }

  .editor-gutter :global(.gl) {
    counter-increment: gl;
    position: relative;
  }

  .editor-gutter :global(.gl)::before {
    content: counter(gl);
    position: absolute;
    left: calc(-1 * var(--gutter-w));
    width: calc(var(--gutter-w) - 8px);
    text-align: right;
    color: #b0b0b5;
  }

  :global(html.dark) .editor-gutter :global(.gl)::before {
    color: #5a5a5e;
  }

  /* Current line: full-width subtle highlight + a brighter, higher-contrast
     number, the way a code editor marks the caret's line. */
  .editor-gutter :global(.gl.active) {
    background: rgba(0, 0, 0, 0.035);
  }

  :global(html.dark) .editor-gutter :global(.gl.active) {
    background: rgba(255, 255, 255, 0.045);
  }

  .editor-gutter :global(.gl.active)::before {
    color: #3f3f46;
    font-weight: 500;
  }

  :global(html.dark) .editor-gutter :global(.gl.active)::before {
    color: #c8c8cd;
  }

  /* Gutter column: a faint tint + hairline divider separating the numbers from
     the text. Static (doesn't scroll), painted behind the numbers. */
  .editor-stack.with-gutter::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: calc(32px + var(--gutter-w) - 4px);
    border-right: 1px solid rgba(0, 0, 0, 0.06);
    background: rgba(0, 0, 0, 0.015);
    z-index: 0;
    pointer-events: none;
  }

  :global(html.dark) .editor-stack.with-gutter::before {
    border-right-color: rgba(255, 255, 255, 0.07);
    background: rgba(255, 255, 255, 0.02);
  }

  /* In the backdrop only the <mark> backgrounds should be visible; the real,
     opaque textarea text sits on top, so keep the mark text transparent. */
  .editor-backdrop :global(mark.mdv-search-highlight) {
    color: transparent;
    background-color: #fde68a;
    border-radius: 2px;
  }

  :global(html.dark) .editor-backdrop :global(mark.mdv-search-highlight) {
    background-color: #854d0e;
  }

  .editor-backdrop :global(mark.mdv-search-active) {
    color: transparent !important;
    background-color: #f97316 !important;
  }

  :global(html.dark) .editor-backdrop :global(mark.mdv-search-active) {
    background-color: #ea580c !important;
  }
</style>
