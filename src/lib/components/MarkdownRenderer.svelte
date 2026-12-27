<script lang="ts">
  import { onMount, tick } from "svelte";
  import { get } from "svelte/store";
  import { invoke } from "@tauri-apps/api/core";
  import { settings, fontFamilyMap, getContentMaxWidth } from "$lib/stores/settings";
  import { tocEntries, activeHeadingId, extractToc, isObserverPaused } from "$lib/stores/toc";
  import { aiLookup, setPendingSelection } from "$lib/stores/aiLookup";
  import { document as documentStore } from "$lib/stores/document";
  import { openSections, readOpenSections, applyOpenSections, openAllDetails, revealInDetails } from "$lib/utils/details";
  import { readImageHeights, holdImageHeights, type ImageHeights } from "$lib/utils/image-heights";
  import { t, translate } from "$lib/i18n";
  import mermaid from "mermaid";
  import DOMPurify from "dompurify";
  import { MERMAID_SANITIZE_CONFIG } from "$lib/renderer/mermaid-sanitize";

  let {
    html = "",
    onImageClick = (_src: string, _all: string[], _idx: number) => {},
    onLocalLink,
    onTaskToggle,
  }: {
    html: string;
    onImageClick?: (src: string, allImages: string[], index: number) => void;
    /**
     * Called when a link to a local file (relative or absolute path, no URL
     * scheme) is clicked. The parent resolves it against the current document
     * and opens it in-app or via the OS (issue #30). When omitted, such links
     * fall back to the external opener.
     */
    onLocalLink?: (href: string) => void;
    /**
     * Called when a task-list checkbox is clicked, with the item's line in the
     * document (`data-task-line`) and the state the click asks for. When
     * omitted, the checkboxes stay disabled. The box itself does not change:
     * it shows the new state once the document does.
     */
    onTaskToggle?: (line: number, checked: boolean) => void;
  } = $props();

  /** True for hrefs that are real URLs (browser/mail/etc.), not filesystem paths. */
  function isUrlHref(href: string): boolean {
    // Any explicit scheme except file: — http, https, mailto, tel, data, blob…
    // `file:` is a local file (handled by onLocalLink), so it's excluded here.
    return /^(?!file:)[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//");
  }

  let articleEl: HTMLElement | undefined = $state();
  let shownPath: string | null = null;
  let imageHeights: ImageHeights | undefined;
  let observer: IntersectionObserver | undefined;
  let lastMermaidTheme = "";
  let tooltipEl: HTMLDivElement | undefined;

  function hideTooltip() {
    if (tooltipEl) tooltipEl.style.display = "none";
  }

  function initMermaid() {
    const isDark = document.documentElement.classList.contains("dark");
    const theme = isDark ? "dark" : "default";
    if (theme === lastMermaidTheme) return;
    lastMermaidTheme = theme;
    mermaid.initialize({
      startOnLoad: false,
      theme,
      // #security: strict keeps Mermaid from emitting HTML labels or click-node
      // JS/URL bindings from untrusted diagram source; the SVG is then sanitized
      // again below as defense in depth. (Felipe Boralli disclosure, 2026-08-14.)
      securityLevel: "strict",
      // #security: render labels as SVG <text>, never as HTML inside
      // <foreignObject>. DOMPurify >= 3.4 strips HTML from foreignObject (it is
      // a known XSS vector -- the same class the Mermaid disclosure was about),
      // which would otherwise leave every diagram with empty shapes. Keeping
      // labels in pure SVG means there is no HTML inside the SVG to sanitize.
      // The Quick Look path already carries these (#117); the drift guard in
      // tests/unit/quicklook-bundle.test.ts keeps the two from separating.
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      class: { htmlLabels: false },
      themeVariables: isDark ? {
        primaryColor: "#0A1E2E",
        primaryTextColor: "#e5e5e7",
        primaryBorderColor: "#0891B2",
        lineColor: "#8e8e93",
        secondaryColor: "#1c1c1e",
        tertiaryColor: "#2c2c2e",
        noteBkgColor: "#2c2c2e",
        noteTextColor: "#e5e5e7",
        actorTextColor: "#e5e5e7",
        actorLineColor: "#636366",
        signalColor: "#aeaeb2",
        signalTextColor: "#e5e5e7",
      } : {},
    });
  }

  async function renderMermaidBlocks() {
    if (!articleEl) return;
    const blocks = articleEl.querySelectorAll("code.language-mermaid");
    if (blocks.length === 0) return;

    initMermaid();

    for (const block of blocks) {
      const pre = block.parentElement;
      if (!pre || pre.tagName !== "PRE") continue;
      if (pre.dataset.mermaidRendered) continue;

      const source = block.textContent ?? "";
      const id = `mermaid-${Math.random().toString(36).slice(2, 10)}`;

      try {
        const { svg } = await mermaid.render(id, source);
        const container = document.createElement("div");
        container.className = "mermaid-diagram my-4 flex justify-center";
        // Kept for a redraw when the theme changes (redrawMermaidForTheme): the
        // SVG replaces the code block, so the source can't be read back. Set as
        // a dataset value, never parsed as HTML.
        container.dataset.mermaidSource = source;
        container.dataset.mermaidTheme = lastMermaidTheme;
        // #security: never trust Mermaid's SVG straight into the DOM. Even in
        // strict mode this is the last gate before an <svg> from an untrusted
        // document is live. The allowlist lives in renderer/mermaid-sanitize.ts
        // because the Quick Look extension renders diagrams too and the two
        // paths must not drift apart; see the notes there before changing it.
        container.innerHTML = DOMPurify.sanitize(svg, MERMAID_SANITIZE_CONFIG);
        pre.replaceWith(container);
      } catch {
        // Leave the code block as-is if Mermaid fails
        pre.dataset.mermaidRendered = "failed";
      }
    }
  }

  // The heading being read: the last one at or above the observer's lower edge
  // (30% down the window), or the first when none has got there yet. The
  // observer only reports a heading that crosses its band, so after a tab
  // switch the id stayed the previous document's, which matches nothing here:
  // the contents panel highlighted nothing and the toolbar's heading went
  // blank. Headings in a closed section take no space and are skipped.
  function pickActiveHeading(headings: NodeListOf<Element>) {
    if (isObserverPaused() || !headings[0]?.isConnected) return;
    const line = window.innerHeight * 0.3;
    let current: Element | null = null;
    for (const h of headings) {
      const box = h.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      if (box.top > line) break;
      current = h;
    }
    activeHeadingId.set((current ?? headings[0]).id);
  }

  // A diagram keeps the colours of the theme it was drawn in, and the article is
  // only drawn again when its HTML changes: after a theme switch the diagrams
  // stayed in the old colours until the tab was shown again. Draw the shown
  // ones again, through the same strict Mermaid set-up and the same DOMPurify
  // gate as renderMermaidBlocks. A later switch wins over one still drawing.
  let mermaidRedraw = 0;

  async function redrawMermaidForTheme() {
    if (!articleEl) return;
    const diagrams = articleEl.querySelectorAll<HTMLElement>(".mermaid-diagram[data-mermaid-source]");
    if (diagrams.length === 0) return;
    initMermaid();
    const run = ++mermaidRedraw;
    for (const container of diagrams) {
      if (container.dataset.mermaidTheme === lastMermaidTheme) continue;
      const id = `mermaid-${Math.random().toString(36).slice(2, 10)}`;
      try {
        const { svg } = await mermaid.render(id, container.dataset.mermaidSource ?? "");
        if (run !== mermaidRedraw) return;
        // #security: the same gate as in renderMermaidBlocks.
        container.innerHTML = DOMPurify.sanitize(svg, MERMAID_SANITIZE_CONFIG);
        container.dataset.mermaidTheme = lastMermaidTheme;
      } catch {
        // Keep the diagram as it was drawn.
      }
    }
  }

  // The theme is the `dark` class on <html> (stores/theme.ts).
  $effect(() => {
    const root = document.documentElement;
    let dark = root.classList.contains("dark");
    const watch = new MutationObserver(() => {
      if (root.classList.contains("dark") === dark) return;
      dark = !dark;
      redrawMermaidForTheme();
    });
    watch.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => watch.disconnect();
  });

  function setupTocObserver() {
    if (!articleEl) return;
    if (observer) observer.disconnect();

    const headings = articleEl.querySelectorAll("h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]");
    if (headings.length === 0) {
      activeHeadingId.set(null);
      return;
    }

    observer = new IntersectionObserver(
      (entries) => {
        if (isObserverPaused()) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            activeHeadingId.set(entry.target.id);
            break;
          }
        }
      },
      { rootMargin: "-80px 0px -70% 0px", threshold: 0 }
    );

    headings.forEach((h) => observer!.observe(h));
    // Two frames on: a tab switch puts its scroll position back one frame
    // after the render (+page.svelte), and the pick has to see where it lands.
    requestAnimationFrame(() => requestAnimationFrame(() => pickActiveHeading(headings)));
  }

  // Right-click on the rendered article opens the AI Lookup native context
  // menu. We suppress the default webview menu (Cut/Copy/Paste — they're
  // rebuilt as the first items of our menu) and pass a slim provider payload
  // to Rust (no urlTemplate, no prompt template body — those stay
  // frontend-side; Rust only needs id/name to build the menu).
  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    const selection = window.getSelection()?.toString() ?? "";
    setPendingSelection(selection);

    const providers = get(aiLookup).providers.map((p) => ({
      id: p.id,
      name: p.name,
      prompts: p.prompts.map((pr) => ({ id: pr.id, name: pr.name })),
    }));

    invoke("show_ai_context_menu", {
      providers,
      hasSelection: selection.trim().length > 0,
      // Localized labels — the menu is built in Rust, which has no access to
      // the frontend i18n tables, so we pass the strings across (same pattern
      // as set_menu_language for the menu bar).
      labels: {
        searchGoogle: translate("contextMenu.searchGoogle"),
        ask: translate("contextMenu.ask"),
        noPrompts: translate("contextMenu.noPrompts"),
        customPrompt: translate("contextMenu.customPrompt"),
        cut: translate("menu.cut"),
        copy: translate("menu.copy"),
        paste: translate("menu.paste"),
      },
    }).catch((err) => console.error("show_ai_context_menu failed:", err));
  }

  onMount(() => {
    articleEl?.addEventListener("contextmenu", handleContextMenu);
    return () => {
      articleEl?.removeEventListener("contextmenu", handleContextMenu);
      observer?.disconnect();
      // Remove the body-level tooltip so it can't outlive the component.
      tooltipEl?.remove();
      tooltipEl = undefined;
    };
  });

  // Closed sections are opened for printing, so nothing is missing on paper.
  onMount(() => {
    let closeAgain = () => {};
    const before = () => { if (articleEl) closeAgain = openAllDetails(articleEl); };
    const after = () => { closeAgain(); closeAgain = () => {}; };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  });

  // Sections the reader opened or closed, per document. A reload from disk or a
  // visit to another tab replaces the article, which would close them all.
  function rememberSections() {
    if (articleEl && shownPath) openSections.set(shownPath, readOpenSections(articleEl));
  }

  // While the old article is still there: its images' heights, for the new one.
  $effect.pre(() => {
    html;
    imageHeights = articleEl && readImageHeights(articleEl);
  });

  $effect(() => {
    // Re-run when html changes, or when checkboxes start or stop being clickable
    html;
    onTaskToggle;

    // Before the next paint, so the page keeps its height and its place.
    shownPath = get(documentStore).filePath;
    const sections = shownPath ? openSections.get(shownPath) : undefined;
    if (articleEl && sections) applyOpenSections(articleEl, sections);
    if (articleEl && imageHeights) holdImageHeights(articleEl, imageHeights);

    // A re-render (e.g. opening a linked file in a new tab) replaces the
    // article, so a hover's mouseleave may never fire — clear any stuck tooltip.
    hideTooltip();

    tick().then(() => {
      if (!articleEl) return;

      // Extract TOC entries
      const entries = extractToc(articleEl);
      tocEntries.set(entries);

      // Set up intersection observer for active heading
      setupTocObserver();

      // Add copy buttons to code blocks
      addCodeCopyButtons();

      // Add image click handlers for lightbox
      addImageClickHandlers();

      // Add link hover tooltips
      addLinkTooltips();

      // Open external links in system browser
      addLinkHandlers();

      addTaskToggleHandlers();

      // Render Mermaid diagrams
      renderMermaidBlocks();
    });
  });

  // The copy buttons are plain DOM, so relabel them when the language changes.
  $effect(() => {
    const label = $t("markdown.copy");
    articleEl?.querySelectorAll(".code-copy-btn").forEach((btn) => (btn.textContent = label));
  });

  function addImageClickHandlers() {
    if (!articleEl) return;
    const imgs = articleEl.querySelectorAll("img");
    const allSrcs = Array.from(imgs).map((img) => img.src).filter(Boolean);

    imgs.forEach((img, idx) => {
      if (img.dataset.lightboxBound) return;
      img.dataset.lightboxBound = "true";
      img.style.cursor = "zoom-in";
      img.addEventListener("click", () => {
        onImageClick(img.src, allSrcs, idx);
      });
    });
  }

  function addLinkTooltips() {
    if (!articleEl) return;

    // Create tooltip element once
    // Sweep any orphaned tooltips left by dev HMR reloads so they can't pile up.
    document.querySelectorAll(".link-tooltip").forEach((el) => {
      if (el !== tooltipEl) el.remove();
    });
    if (!tooltipEl || !tooltipEl.isConnected) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "link-tooltip";
      document.body.appendChild(tooltipEl);
    }

    const links = articleEl.querySelectorAll("a[href]");
    links.forEach((link) => {
      if ((link as HTMLElement).dataset.tooltipBound) return;
      (link as HTMLElement).dataset.tooltipBound = "true";

      link.addEventListener("mouseenter", (e) => {
        const href = link.getAttribute("href") ?? "";
        if (!href || href.startsWith("#")) return;
        tooltipEl!.textContent = href;
        tooltipEl!.style.display = "block";
        const rect = (e.target as HTMLElement).getBoundingClientRect();
        tooltipEl!.style.left = `${rect.left}px`;
        tooltipEl!.style.top = `${rect.bottom + 4}px`;
      });

      link.addEventListener("mouseleave", hideTooltip);
    });
  }

  function addLinkHandlers() {
    if (!articleEl) return;
    const links = articleEl.querySelectorAll("a[href]");
    links.forEach((link) => {
      if ((link as HTMLElement).dataset.linkBound) return;
      const href = link.getAttribute("href") ?? "";
      // Anchor links are the browser's own navigation. Current engines open a
      // closed section for it; older ones need it opened first.
      if (href.startsWith("#")) {
        (link as HTMLElement).dataset.linkBound = "true";
        link.addEventListener("click", () => {
          let id = href.slice(1);
          try { id = decodeURIComponent(id); } catch {}
          const target = document.getElementById(id);
          if (target) revealInDetails(target);
        });
        return;
      }
      if (!href) return;
      (link as HTMLElement).dataset.linkBound = "true";
      link.addEventListener("click", async (e) => {
        e.preventDefault();
        hideTooltip();
        // Local file path (no URL scheme, or a file: URL) → let the parent
        // resolve it against the current document and open it (#30).
        if (onLocalLink && !isUrlHref(href)) {
          onLocalLink(href);
          return;
        }
        // Real URL → external opener (browser, mail client, …).
        try {
          const { openUrl } = await import("@tauri-apps/plugin-opener");
          await openUrl(href);
        } catch {
          window.open(href, "_blank");
        }
      });
    });
  }

  function addTaskToggleHandlers() {
    if (!articleEl) return;
    const items = articleEl.querySelectorAll<HTMLElement>("li.task-list-item[data-task-line]");
    for (const item of items) {
      const box = item.querySelector<HTMLInputElement>(":scope > label > input.task-list-item-checkbox, :scope > input.task-list-item-checkbox");
      if (!box) continue;
      box.disabled = !onTaskToggle;
      if (box.dataset.taskBound) continue;
      box.dataset.taskBound = "true";
      const line = Number(item.dataset.taskLine);
      // While a click is dispatched the box already shows the state it asks
      // for; cancelling it puts the old one back once the handlers have run.
      box.addEventListener("click", (e) => {
        e.preventDefault();
        onTaskToggle?.(line, box.checked);
      });
      // The plugin wraps the item's text in the checkbox's <label>, so a click
      // on the text would tick the box too. Only the box itself does. A link
      // in the text is left alone: a label never activates for one.
      const label = box.parentElement;
      if (label?.tagName === "LABEL") {
        label.addEventListener("click", (e) => {
          if (e.target !== box && !(e.target as Element).closest("a")) e.preventDefault();
        });
      }
    }
  }

  function addCodeCopyButtons() {
    if (!articleEl) return;
    const pres = articleEl.querySelectorAll("pre");

    for (const pre of pres) {
      if (pre.querySelector(".code-copy-btn")) continue;
      if (pre.dataset.mermaidRendered) continue;

      // Make pre relative for absolute positioning of the button
      pre.style.position = "relative";

      const btn = document.createElement("button");
      btn.className = "code-copy-btn";
      btn.textContent = translate("markdown.copy");
      btn.addEventListener("click", () => {
        const code = pre.querySelector("code");
        const text = code?.textContent ?? pre.textContent ?? "";
        navigator.clipboard.writeText(text).then(() => {
          btn.textContent = translate("markdown.copied");
          setTimeout(() => (btn.textContent = translate("markdown.copy")), 1500);
        });
      });

      pre.appendChild(btn);
    }
  }
</script>

<article
  bind:this={articleEl}
  class="md-content prose prose-slate dark:prose-invert max-w-none mx-auto px-8 py-8 transition-all"
  class:wrap-code={$settings.wrapCodeBlocks}
  ontogglecapture={rememberSections}
  class:dir-rtl={$settings.textDirection === "rtl"}
  class:dir-ltr={$settings.textDirection === "ltr"}
  style="
    max-width: {getContentMaxWidth($settings)};
    font-size: {$settings.fontSize}px;
    line-height: {$settings.lineHeight};
    font-family: {fontFamilyMap[$settings.fontFamily]};
  "
>
  {@html html}
</article>

<style>
  .md-content {
    color: #1c1c1e;
  }

  :global(html.dark) .md-content {
    color: #d1d1d6;
    background: transparent;
  }

  /* Override any Tailwind prose white backgrounds in dark mode */
  :global(html.dark) article.prose {
    --tw-prose-body: #d1d1d6;
    --tw-prose-headings: #f2f2f7;
    --tw-prose-bold: #e5e5e7;
    --tw-prose-counters: #8e8e93;
    --tw-prose-bullets: #636366;
    --tw-prose-quotes: #8e8e93;
    --tw-prose-code: #67E8F9;
    --tw-prose-pre-bg: #1c1c1e;
    --tw-prose-th-borders: #3a3a3c;
    --tw-prose-td-borders: #2c2c2e;
  }

  /* Typography refinement */
  article :global(h1) {
    font-size: 1.75em;
    font-weight: 700;
    letter-spacing: -0.02em;
    margin-top: 1.5em;
    color: #1c1c1e;
  }

  :global(html.dark) article :global(h1) {
    color: #f2f2f7;
  }

  article :global(h2) {
    font-size: 1.4em;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: #1c1c1e;
  }

  :global(html.dark) article :global(h2) {
    color: #e5e5e7;
  }

  article :global(h3) {
    font-size: 1.15em;
    font-weight: 600;
    color: #1c1c1e;
  }

  :global(html.dark) article :global(h3) {
    color: #e5e5e7;
  }

  /* Code */
  article :global(pre) {
    border-radius: 10px;
    padding: 1em 1.2em;
    overflow-x: auto;
    font-size: 0.8em;
    border: 1px solid #e5e5ea;
    background: #f6f8fa !important;
    color: #24292f !important;
  }

  :global(html.dark) article :global(pre) {
    border-color: #2c2c2e;
  }

  /* overflow-wrap breaks a URL or hash longer than the block, which would
     otherwise still force a scrollbar. */
  article.wrap-code :global(pre) {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  article :global(code) {
    font-family: "SF Mono", "JetBrains Mono", "Fira Code", Menlo, monospace;
  }

  article :global(:not(pre) > code) {
    background: #f2f2f7;
    padding: 0.15em 0.4em;
    border-radius: 5px;
    font-size: 0.85em;
    color: #0E7490;
  }

  :global(html.dark) article :global(:not(pre) > code) {
    background: #2c2c2e;
    color: #67E8F9;
  }

  /* Strip the literal backticks @tailwindcss/typography adds around inline
     code via ::before/::after — every other markdown renderer omits them. */
  article :global(:not(pre) > code)::before,
  article :global(:not(pre) > code)::after {
    content: none;
  }

  /* Tables */
  article :global(table) {
    border-collapse: collapse;
    width: 100%;
    overflow-x: auto;
    display: block;
    font-size: 0.9em;
  }

  article :global(th),
  article :global(td) {
    border: 1px solid #e5e5ea;
    padding: 0.5em 0.75em;
    text-align: start;
  }

  :global(html.dark) article :global(th),
  :global(html.dark) article :global(td) {
    border-color: #3a3a3c;
  }

  article :global(th) {
    background: #f2f2f7;
    font-weight: 600;
    font-size: 0.9em;
    color: #636366;
  }

  :global(html.dark) article :global(th) {
    background: #1c1c1e;
    color: #aeaeb2;
  }

  /* Blockquotes */
  article :global(blockquote) {
    border-inline-start: 3px solid #0891B2;
    padding-inline-start: 1em;
    margin-inline-start: 0;
    color: #636366;
  }

  :global(html.dark) article :global(blockquote) {
    border-inline-start-color: rgba(8, 145, 178, 0.6);
    color: #8e8e93;
  }

  /* Images */
  article :global(img) {
    max-width: 100%;
    height: auto;
    border-radius: 8px;
  }

  /* Horizontal rules — subtle divider, not a slab */
  article :global(hr) {
    border: none;
    border-top: 1px solid #ededf0;
    margin: 2.5em 0;
  }

  :global(html.dark) article :global(hr) {
    border-top-color: #242426;
  }

  /* Lists (#220). Each item has its own direction, so the room for its bullet
     or number belongs to the item, not the list: on the list it stayed on the
     left and a right-to-left item's bullet hung outside the text. And browsers
     align an item to its list's side (`text-align: match-parent`), which left
     right-to-left text on the left; `start` is the item's own side. */
  article :global(ul),
  article :global(ol) {
    padding-inline-start: 0;
  }

  article :global(li) {
    margin-inline-start: 1.625em;
    text-align: start;
  }

  /* Task lists */
  article :global(.task-list-item) {
    list-style: none;
    margin-inline-start: 0.125em;
  }

  /* The plugin renders these as disabled inputs, and Chromium paints a disabled
     checkbox flat grey whatever `accent-color` says, so the box is drawn here. */
  article :global(.task-list-item input[type="checkbox"]) {
    appearance: none;
    -webkit-appearance: none;
    width: 1em;
    height: 1em;
    margin-inline-end: 0.5em;
    vertical-align: -0.125em;
    border: 1.5px solid #c1c1c4;
    border-radius: 4px;
    background-color: transparent;
    background-position: center;
    background-repeat: no-repeat;
    background-size: 0.75em;
    opacity: 1;
    /* Printing leaves backgrounds out, which would print a checked box empty. */
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
    transition: background-color 120ms ease, border-color 120ms ease;
  }

  article :global(.task-list-item input[type="checkbox"]:checked) {
    border-color: #0891B2;
    background-color: #0891B2;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M3.5 8.5l3 3 6-7' fill='none' stroke='%23fff' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  }

  :global(html.dark) article :global(.task-list-item input[type="checkbox"]) {
    border-color: #636366;
  }

  article :global(.task-list-item input[type="checkbox"]:enabled) {
    cursor: pointer;
  }

  article :global(.task-list-item input[type="checkbox"]:enabled:not(:checked):hover) {
    border-color: #0891B2;
  }

  article :global(.task-list-item input[type="checkbox"]:focus-visible) {
    outline: 2px solid #0891B2;
    outline-offset: 2px;
  }

  :global(html.dark) article :global(.task-list-item input[type="checkbox"]:checked) {
    border-color: #0891B2;
    background-color: #0891B2;
  }

  /* Collapsible sections */
  article :global(details) {
    margin: 1em 0;
    padding: 0.5em 1em;
    border: 1px solid #e5e5ea;
    border-radius: 8px;
  }

  article :global(summary) {
    cursor: pointer;
    font-weight: 600;
  }

  article :global(summary strong) {
    font-weight: 700;
  }

  article :global(details > :nth-child(2)) {
    margin-top: 0.75em;
  }

  article :global(details > :last-child:not(summary)) {
    margin-bottom: 0.25em;
  }

  :global(html.dark) article :global(details) {
    border-color: #3a3a3c;
  }

  /* Footnotes */
  article :global(.footnote-ref a) {
    text-decoration: none;
    font-weight: 600;
  }

  article :global(.footnotes) {
    font-size: 0.875em;
    color: #636366;
  }

  :global(html.dark) article :global(.footnotes) {
    color: #8e8e93;
  }

  article :global(hr.footnotes-sep) {
    margin: 2.5em 0 1em;
  }

  article :global(.footnote-backref) {
    text-decoration: none;
  }

  article :global(.footnote-item:target) {
    background: rgba(8, 145, 178, 0.08);
    border-radius: 4px;
  }

  /* Links */
  article :global(a) {
    color: #0891B2;
    text-decoration: none;
  }

  article :global(a:hover) {
    text-decoration: underline;
  }

  :global(html.dark) article :global(a) {
    color: #22D3EE;
  }

  /* Code copy button */
  article :global(.code-copy-btn) {
    position: absolute;
    top: 8px;
    right: 8px;
    padding: 3px 10px;
    font-size: 11px;
    font-weight: 500;
    font-family: -apple-system, sans-serif;
    color: #8e8e93;
    background: rgba(255,255,255,0.8);
    border: 1px solid #e5e5ea;
    border-radius: 5px;
    cursor: pointer;
    opacity: 0;
    transition: opacity 0.15s, background 0.15s;
    z-index: 2;
    backdrop-filter: blur(4px);
  }

  :global(html.dark) article :global(.code-copy-btn) {
    background: rgba(44,44,46,0.8);
    border-color: #3a3a3c;
    color: #aeaeb2;
  }

  article :global(pre:hover .code-copy-btn) {
    opacity: 1;
  }

  article :global(.code-copy-btn:hover) {
    background: rgba(255,255,255,0.95);
    color: #1c1c1e;
  }

  :global(html.dark) article :global(.code-copy-btn:hover) {
    background: rgba(58,58,60,0.95);
    color: #e5e5e7;
  }

  /* Link tooltip */
  :global(.link-tooltip) {
    display: none;
    position: fixed;
    z-index: 50;
    max-width: 400px;
    padding: 4px 8px;
    font-size: 11px;
    font-family: "SF Mono", monospace;
    color: #636366;
    background: white;
    border: 1px solid #e5e5ea;
    border-radius: 6px;
    box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
  }

  :global(html.dark .link-tooltip) {
    background: #2c2c2e;
    border-color: #3a3a3c;
    color: #aeaeb2;
    box-shadow: 0 2px 8px rgba(0,0,0,0.3);
  }

  /* Code block dark mode override for highlight.js.
   *
   * This mirrors highlight.js's own `github-dark` theme, selector group for
   * selector group, against the `github` (light) theme imported in app.css.
   * It deliberately covers EVERY class the light theme colours — not a
   * hand-picked subset.
   *
   * The subset approach was the bug in #67: any class the light theme styled
   * but the dark override missed kept its light colour against #0d1117.
   * `.hljs-subst`, `.hljs-emphasis` and `.hljs-strong` are #24292e — near-black
   * on a near-black background, i.e. invisible — and `.hljs-bullet` (#735c0f),
   * `.hljs-literal`/`.hljs-operator` (#005cc5) and friends were barely legible.
   * Fixing only the tokens in the bug report would have left the rest invisible.
   *
   * Source: node_modules/highlight.js/styles/github-dark.min.css
   * `tests/unit/hljs-dark-coverage.test.ts` fails if the two ever drift apart,
   * so a highlight.js upgrade that adds a class can't silently reintroduce this.
   */
  :global(html.dark) article :global(pre) {
    background: #0d1117 !important;
    color: #c9d1d9 !important;
  }
  :global(html.dark) article :global(.hljs) { color: #c9d1d9 !important; background: #0d1117 !important; }

  :global(html.dark) article :global(.hljs-doctag),
  :global(html.dark) article :global(.hljs-keyword),
  :global(html.dark) article :global(.hljs-meta .hljs-keyword),
  :global(html.dark) article :global(.hljs-template-tag),
  :global(html.dark) article :global(.hljs-template-variable),
  :global(html.dark) article :global(.hljs-type),
  :global(html.dark) article :global(.hljs-variable.language_) { color: #ff7b72 !important; }

  :global(html.dark) article :global(.hljs-title),
  :global(html.dark) article :global(.hljs-title.class_),
  :global(html.dark) article :global(.hljs-title.class_.inherited__),
  :global(html.dark) article :global(.hljs-title.function_) { color: #d2a8ff !important; }

  :global(html.dark) article :global(.hljs-attr),
  :global(html.dark) article :global(.hljs-attribute),
  :global(html.dark) article :global(.hljs-literal),
  :global(html.dark) article :global(.hljs-meta),
  :global(html.dark) article :global(.hljs-number),
  :global(html.dark) article :global(.hljs-operator),
  :global(html.dark) article :global(.hljs-selector-attr),
  :global(html.dark) article :global(.hljs-selector-class),
  :global(html.dark) article :global(.hljs-selector-id),
  :global(html.dark) article :global(.hljs-variable) { color: #79c0ff !important; }

  :global(html.dark) article :global(.hljs-meta .hljs-string),
  :global(html.dark) article :global(.hljs-regexp),
  :global(html.dark) article :global(.hljs-string) { color: #a5d6ff !important; }

  :global(html.dark) article :global(.hljs-built_in),
  :global(html.dark) article :global(.hljs-symbol) { color: #ffa657 !important; }

  :global(html.dark) article :global(.hljs-code),
  :global(html.dark) article :global(.hljs-comment),
  :global(html.dark) article :global(.hljs-formula) { color: #8b949e !important; }

  :global(html.dark) article :global(.hljs-name),
  :global(html.dark) article :global(.hljs-quote),
  :global(html.dark) article :global(.hljs-selector-pseudo),
  :global(html.dark) article :global(.hljs-selector-tag) { color: #7ee787 !important; }

  :global(html.dark) article :global(.hljs-subst) { color: #c9d1d9 !important; }
  /* The one deliberate deviation from upstream github-dark: its #1f6feb scores
   * 4.08:1 against #0d1117, under the 4.5:1 WCAG AA floor the test enforces.
   * #58a6ff is GitHub's own dark-mode blue and scores 7.49:1. */
  :global(html.dark) article :global(.hljs-section) { color: #58a6ff !important; font-weight: 700; }
  :global(html.dark) article :global(.hljs-bullet) { color: #f2cc60 !important; }
  :global(html.dark) article :global(.hljs-emphasis) { color: #c9d1d9 !important; font-style: italic; }
  :global(html.dark) article :global(.hljs-strong) { color: #c9d1d9 !important; font-weight: 700; }
  :global(html.dark) article :global(.hljs-addition) { color: #aff5b4 !important; background-color: #033a16 !important; }
  :global(html.dark) article :global(.hljs-deletion) { color: #ffdcd7 !important; background-color: #67060c !important; }

  /* Mermaid */
  article :global(.mermaid-diagram) {
    overflow-x: auto;
  }

  article :global(.mermaid-diagram svg) {
    max-width: 100%;
    height: auto;
  }


  /* KaTeX */
  article :global(.katex-display) {
    overflow-x: auto;
    padding: 0.5em 0;
  }

  article :global(.katex) {
    font-size: 1.1em;
  }
</style>
