<script lang="ts">
  import { tick } from "svelte";
  import { get } from "svelte/store";
  import { ChevronRight, PanelLeft, PanelTop } from "@lucide/svelte";
  import { tabStore, HOME_TAB_ID, type Tab } from "$lib/stores/tabs";
  import {
    settings,
    clampTabsWidth,
    maxTabsWidthFor,
    DEFAULT_TABS_WIDTH,
    MIN_TABS_WIDTH,
  } from "$lib/stores/settings";
  import { tocVisible, tocEntries } from "$lib/stores/toc";
  import { newDocument, revealInFileManager } from "$lib/tauri/files";
  import { copyFileName, copyPath } from "$lib/utils/clipboard";
  import { createDelayedCall } from "$lib/utils/delayed-call";
  import { tabsToClose, type CloseScope } from "$lib/utils/close-tabs";
  import { stripVerbatimPrefix, tabFolderLabel, tabsNeedingFolder } from "$lib/utils/path";
  import { GROUP_COLORS, groupLabel, isGroupEdge, moveGroup, moveTab, tabRuns, type GroupColor, type TabGroup } from "$lib/utils/tab-groups";
  import PanelResizer from "./PanelResizer.svelte";
  import { translate, t, type MessageKey } from "$lib/i18n";

  let {
    onCloseTab = (id: string) => tabStore.closeTab(id),
    onCloseTabs = (ids: string[]) => ids.forEach((id) => tabStore.closeTab(id)),
  }: {
    /** Returns `false` when the user chose to keep the tab (unsaved changes). */
    onCloseTab?: (id: string) => void | boolean | Promise<void | boolean>;
    /** Closes these tabs one after the other, asking about unsaved changes. */
    onCloseTabs?: (ids: string[]) => void;
  } = $props();

  const { tabs, activeTabId, groups } = tabStore;
  // While a tab or group is dragged: the order the bar shows, and the tab or
  // group whose slot is held open for it (see "Live drag" below).
  let preview = $state<Tab[] | null>(null);
  let draggingId = $state<string | null>(null);
  let contextMenuTab = $state<Tab | null>(null);
  let contextMenuPos = $state({ x: 0, y: 0 });
  let contextMenuEl = $state<HTMLElement | null>(null);
  // Result of the last copy (or failed reveal), shown in place of the label of
  // the entry clicked.
  let copyFeedback = $state<{ item: "path" | "name" | "reveal"; text: string } | null>(null);

  // Tabs in a row across the top, or in a resizable panel on the left.
  let side = $derived($settings.tabsPosition === "side");
  // Side tabs whose folder goes under their name, to tell same-named files apart.
  let withFolder = $derived(tabsNeedingFolder($tabs));
  // What the bar draws: tab groups, and the loose tabs between them.
  let runs = $derived(tabRuns(preview ?? $tabs, $groups));
  // The group whose editor (name, colour, actions) is open, from a right-click
  // on its chip or right after it was created.
  let groupMenuId = $state<string | null>(null);
  let menuGroup = $derived(groupMenuId ? $groups.find((g) => g.id === groupMenuId) ?? null : null);
  let groupNameInput = $state<HTMLInputElement | null>(null);

  const COLOR_NAMES: Record<GroupColor, MessageKey> = {
    blue: "tabbar.groupColors.blue",
    red: "tabbar.groupColors.red",
    yellow: "tabbar.groupColors.yellow",
    green: "tabbar.groupColors.green",
    pink: "tabbar.groupColors.pink",
    purple: "tabbar.groupColors.purple",
    cyan: "tabbar.groupColors.cyan",
    orange: "tabbar.groupColors.orange",
    grey: "tabbar.groupColors.grey",
  };

  function toggleTabsPosition() {
    settings.update((s) => ({ ...s, tabsPosition: s.tabsPosition === "side" ? "top" : "side" }));
  }

  /** The width the side panel shares with the document: the window, less the
   *  table of contents when it is showing. */
  function availableWidth(): number {
    const toc = get(tocVisible) && get(tocEntries).length > 0 ? get(settings).tocWidth : 0;
    return window.innerWidth - toc;
  }

  function handleClose(e: MouseEvent, id: string) {
    e.stopPropagation();
    onCloseTab(id);
  }

  // Middle-click anywhere on a tab closes it, matching browsers/VS Code (#46).
  // Only clean tabs: a dirty tab needs the unsaved-changes dialog, and opening
  // that native modal from an auxclick handler wedges it in WKWebView (the modal
  // becomes unresponsive). So middle-click skips dirty tabs — the X button (a
  // plain click) still closes them with the prompt.
  function handleAuxClick(e: MouseEvent, id: string) {
    if (e.button !== 1) return;
    e.preventDefault();
    if ($tabs.find((t) => t.id === id)?.dirty) return;
    onCloseTab(id);
  }

  function handleMouseDown(e: MouseEvent) {
    // Suppress the middle-button default (autoscroll) so the tab close on
    // auxclick fires cleanly on the first click (#46) — but don't close here;
    // closing on mousedown mis-fires as the row re-renders. Don't start a drag.
    if (e.button === 1) {
      e.preventDefault();
      return;
    }
    // The left button may start a drag (handlePointerDown). No text selection
    // or focus change from it.
    if (e.button === 0 && !(e.target as HTMLElement).closest(".tab-close")) e.preventDefault();
  }

  // ── Live drag ─────────────────────────────────────────────────────────────
  // A tab (or a whole group, by its chip) follows the pointer once it has moved
  // 4px. It is lifted into a floating copy, and the row shows the order it
  // would have if dropped now: the other tabs slide aside to open its slot.
  // On drop the copy glides into that slot. Where it lands still comes from
  // `moveTab` / `moveGroup` and the group-edge rules; only the gesture and what
  // it shows are new.

  // Where a dragged tab would land, as `moveTab` takes it: `to` is the tab it
  // goes next to (after it moving right or down, before it moving left or up),
  // `pastEdge` whether it goes past the edge of that tab's group.
  type TabTarget = { to: number; pastEdge: boolean };

  // One item of the row as it was when the drag started, along the bar.
  type Item =
    | { kind: "tab"; index: number; groupId: string | null; start: number; end: number }
    | { kind: "chip"; groupId: string; collapsed: boolean; start: number; end: number }
    | { kind: "group"; groupId: string; start: number; end: number };

  type Drag = {
    what: "tab" | "group";
    id: string; // the tab's id, or the group's
    from: number; // the tab's place, or the group's first tab's
    start: Tab[]; // the tabs when the drag began
    groups: TabGroup[]; // and the groups
    items: Item[]; // the other items, in order along the bar
    groupEnd: Map<string, number>; // where each open group ends along the bar
    origin: DOMRect; // the dragged element when the drag began
    press: number; // the pointer along the bar at the press
    pointer: number; // and now
    scroll: number; // the bar's scroll when the drag began
    filesEnd: number; // where the row of tabs ends along the bar
    min: number; // how far the copy may go back, and forward
    max: number;
    ghost: HTMLElement;
    target: TabTarget | number | null; // a tab's target, or the tab a group goes to
  };

  const DRAG_THRESHOLD = 4;
  const SLIDE_MS = 150;
  const EASE = "cubic-bezier(0.2, 0, 0, 1)";
  let drag: Drag | null = null;
  let stopGesture: (() => void) | null = null;
  // Set for the click that ends a drag, so that it neither switches tabs nor
  // folds a group.
  let swallowClick = false;

  const motionMs = () => (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : SLIDE_MS);
  const along = (r: DOMRect) => (side ? { start: r.top, end: r.bottom } : { start: r.left, end: r.right });
  const axis = (ev: PointerEvent) => (side ? ev.clientY : ev.clientX);

  function handlePointerDown(e: PointerEvent, what: "tab" | "group", id: string) {
    if (e.button !== 0 || !e.isPrimary) return;
    if ((e.target as HTMLElement).closest(".tab-close")) return;
    const pressX = e.clientX;
    const pressY = e.clientY;
    const pointerId = e.pointerId;

    function onMove(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      if (!drag) {
        if (Math.hypot(ev.clientX - pressX, ev.clientY - pressY) < DRAG_THRESHOLD) return;
        if (!beginDrag(what, id, side ? pressY : pressX)) return finish();
        barEl?.setPointerCapture?.(pointerId);
      }
      moveDrag(ev);
    }
    function onUp(ev: PointerEvent) {
      if (ev.pointerId === pointerId) finish();
    }
    // The system took the pointer, or the window lost focus: no drop.
    function onCancel(ev?: PointerEvent) {
      if (ev && ev.pointerId !== pointerId) return;
      if (drag) drag.target = null;
      finish();
    }
    // The bar scrolled under the copy (a wheel or trackpad): aim again.
    function onScroll() {
      if (drag) aim(drag);
    }
    // Escape puts it back where it was.
    function onKey(ev: KeyboardEvent) {
      if (ev.key !== "Escape" || !drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      drag.target = null;
      finish();
    }
    function finish() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onBlur);
      bar?.removeEventListener("scroll", onScroll);
      stopGesture = null;
      if (barEl?.hasPointerCapture?.(pointerId)) barEl.releasePointerCapture(pointerId);
      if (drag) {
        swallowClick = true;
        setTimeout(() => (swallowClick = false));
        void endDrag();
      }
      (window as any).__mdhero_tab_dragging = false;
    }

    const onBlur = () => onCancel();
    const bar = barEl;
    stopGesture = onCancel;
    (window as any).__mdhero_tab_dragging = true;
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onBlur);
    bar?.addEventListener("scroll", onScroll, { passive: true });
  }

  function draggedElement(what: "tab" | "group", id: string): HTMLElement | null {
    return barEl?.querySelector<HTMLElement>(what === "tab" ? `.tab[data-tab-id="${CSS.escape(id)}"]` : `.tab-group[data-group-id="${CSS.escape(id)}"]`) ?? null;
  }

  /** Ends every slide still running in the row, so that it can be measured at rest. */
  function settle() {
    barEl?.querySelectorAll<HTMLElement>(".tabbar-files .tab, .tabbar-files .tab-group").forEach((n) => {
      n.getAnimations?.().forEach((an) => an.cancel());
    });
  }

  /** Lifts the tab or group: measures the row, makes the floating copy. */
  function beginDrag(what: "tab" | "group", id: string, press: number): boolean {
    const el = draggedElement(what, id);
    const files = barEl?.querySelector<HTMLElement>(".tabbar-files");
    if (!el || !files || !barEl) return false;
    settle();
    const start = get(tabs);
    const from = what === "tab" ? start.findIndex((t) => t.id === id) : start.findIndex((t) => t.groupId === id);
    if (from < 0) return false;

    const items: Item[] = [];
    const groupEnd = new Map<string, number>();
    for (const node of files.querySelectorAll<HTMLElement>(".tab[data-tab-id], .group-chip[data-group-chip], .tab-group[data-group-id]")) {
      const { start: s, end: e } = along(node.getBoundingClientRect());
      if (node.classList.contains("tab-group")) {
        const gid = node.dataset.groupId!;
        groupEnd.set(gid, e);
        if (what === "group" && gid !== id) items.push({ kind: "group", groupId: gid, start: s, end: e });
        continue;
      }
      if (what === "group") {
        // A group drags as a block: it aims at loose tabs and at whole groups.
        if (node.dataset.tabId && !start.find((t) => t.id === node.dataset.tabId)?.groupId) {
          items.push({ kind: "tab", index: start.findIndex((t) => t.id === node.dataset.tabId), groupId: null, start: s, end: e });
        }
        continue;
      }
      if (node.dataset.groupChip) {
        const g = get(groups).find((x) => x.id === node.dataset.groupChip);
        items.push({ kind: "chip", groupId: node.dataset.groupChip, collapsed: !!g?.collapsed, start: s, end: e });
      } else if (node.dataset.tabId !== id) {
        const index = start.findIndex((t) => t.id === node.dataset.tabId);
        items.push({ kind: "tab", index, groupId: start[index]?.groupId ?? null, start: s, end: e });
      }
    }
    items.sort((a, b) => a.start - b.start);

    const origin = el.getBoundingClientRect();
    const span = along(barEl.getBoundingClientRect());
    const o = along(origin);
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.classList.add("tab-drag-ghost");
    ghost.classList.remove("placeholder");
    for (const n of [ghost, ...ghost.querySelectorAll("[data-index], [data-tab-id], [data-group-chip], [data-group-id]")]) {
      for (const a of ["data-index", "data-tab-id", "data-group-chip", "data-group-id"]) n.removeAttribute(a);
    }
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      left: `${origin.left}px`,
      top: `${origin.top}px`,
      width: `${origin.width}px`,
      height: `${origin.height}px`,
    });
    barEl.appendChild(ghost);

    drag = {
      what, id, from, start, groups: get(groups), items, groupEnd, origin, press, ghost,
      pointer: press,
      scroll: side ? barEl.scrollTop : barEl.scrollLeft,
      filesEnd: along(files.getBoundingClientRect()).end,
      min: Math.min(0, span.start - o.start),
      max: Math.max(0, span.end - o.end),
      target: null,
    };
    draggingId = id;
    return true;
  }

  function moveDrag(ev: PointerEvent) {
    const d = drag;
    if (!d) return;
    d.pointer = axis(ev);
    aim(d);
  }

  /** Moves the copy to the pointer and shows the slot it is over. */
  function aim(d: Drag) {
    const shift = Math.min(d.max, Math.max(d.min, d.pointer - d.press));
    d.ghost.style.transform = side ? `translateY(${shift}px)` : `translateX(${shift}px)`;
    // The copy's place in the row as measured: a scroll of the bar since the
    // drag began moved the row, not the copy.
    const scrolled = barEl ? (side ? barEl.scrollTop : barEl.scrollLeft) - d.scroll : 0;
    const reach = shift + scrolled;
    const o = along(d.origin);
    const moving = reach >= 0 ? 1 : -1;
    const lead = (moving > 0 ? o.end : o.start) + reach;

    if (d.what === "tab") {
      const t = tabTarget(d, lead, moving);
      const same = d.target !== null && typeof d.target === "object" && d.target.to === t.to && d.target.pastEdge === t.pastEdge;
      if (same || (d.target === null && t.to === d.from && !t.pastEdge)) return;
      d.target = t;
    } else {
      const to = groupTarget(d, lead, moving);
      if (to === d.target) return;
      d.target = to;
    }
    showOrder(planned(d));
  }

  /** The order of the tabs if the drag were dropped now. */
  function planned(d: Drag): Tab[] {
    if (d.what === "tab" && d.target !== null && typeof d.target === "object") {
      return moveTab(d.start, d.from, d.target.to, d.target.pastEdge);
    }
    if (d.what === "group" && typeof d.target === "number") return moveGroup(d.start, d.id, d.target);
    return d.start;
  }

  /** The same tabs in the same order and groups: what a drag measured still holds. */
  function sameShape(a: Tab[], b: Tab[]): boolean {
    return a.length === b.length && a.every((t, i) => t.id === b[i].id && t.groupId === b[i].groupId);
  }

  /**
   * The slot for a dragged tab whose leading edge is at `lead`. It moves past a
   * tab when that edge crosses the tab's middle, so the row always shows the
   * slot nearest the copy, which is where it lands. Moving right (down), a tab
   * joins a group past the middle of its first tab, and leaves it past the
   * group's end; the group's own last tab leaves it once its edge is half its
   * length (32px at most) past that end. Moving left (up), a tab joins a group
   * past the middle of its last tab, and goes before the group past its chip.
   * A folded group is passed whole.
   */
  function tabTarget(d: Drag, lead: number, moving: 1 | -1): TabTarget {
    const o = along(d.origin);
    let best: TabTarget = { to: d.from, pastEdge: false };
    const first = (g: string) => d.start.findIndex((t) => t.groupId === g);
    const last = (g: string) => d.start.findLastIndex((t) => t.groupId === g);
    if (moving > 0) {
      const own = d.start[d.from].groupId;
      const ownEnd = own ? d.groupEnd.get(own) : undefined;
      if (own && ownEnd !== undefined && last(own) === d.from && lead >= ownEnd + Math.min((o.end - o.start) / 2, 32)) {
        best = { to: d.from, pastEdge: true };
      }
      for (const it of d.items) {
        if (it.start < o.start) continue;
        const mid = (it.start + it.end) / 2;
        if (it.kind === "tab") {
          if (lead < mid) break;
          best = { to: it.index, pastEdge: false };
          const end = it.groupId ? d.groupEnd.get(it.groupId) : undefined;
          if (end !== undefined && isGroupEdge(d.start, d.from, it.index) && lead >= end) best = { to: it.index, pastEdge: true };
        } else if (it.kind === "chip" && it.collapsed) {
          if (lead < mid) break;
          best = { to: last(it.groupId), pastEdge: true };
        }
      }
    } else {
      for (let i = d.items.length - 1; i >= 0; i--) {
        const it = d.items[i];
        if (it.end > o.end) continue;
        const mid = (it.start + it.end) / 2;
        if (lead > mid) break;
        if (it.kind === "tab") best = { to: it.index, pastEdge: false };
        else if (it.kind === "chip") best = { to: first(it.groupId), pastEdge: true };
      }
    }
    return best;
  }

  /** The tab a dragged group goes next to (`moveGroup`), or null to stay. */
  function groupTarget(d: Drag, lead: number, moving: 1 | -1): number | null {
    const o = along(d.origin);
    let best: number | null = null;
    const ordered = moving > 0 ? d.items : [...d.items].reverse();
    for (const it of ordered) {
      if (moving > 0 ? it.start < o.start : it.end > o.end) continue;
      const mid = (it.start + it.end) / 2;
      if (moving > 0 ? lead < mid : lead > mid) break;
      best = it.kind === "tab" ? it.index : d.start.findIndex((t) => t.groupId === it.groupId);
    }
    return best;
  }

  // ── The row while dragging, and its slide ─────────────────────────────────

  type Place = { x: number; y: number };

  /** Where each tab and group is now: groups on the page, their tabs within them. */
  function places(): Map<string, Place> {
    const out = new Map<string, Place>();
    const files = barEl?.querySelector<HTMLElement>(".tabbar-files");
    if (!files) return out;
    for (const node of files.querySelectorAll<HTMLElement>(".tab[data-tab-id], .tab-group[data-group-id]")) {
      const r = node.getBoundingClientRect();
      const box = node.classList.contains("tab") ? node.parentElement?.closest<HTMLElement>(".tab-group[data-group-id]") : null;
      const p = box?.getBoundingClientRect();
      const key = node.dataset.tabId ? `t:${node.dataset.tabId}` : `g:${node.dataset.groupId}`;
      out.set(key, { x: r.left - (p?.left ?? 0), y: r.top - (p?.top ?? 0) });
    }
    return out;
  }

  /** Shows `next` as the row's order, sliding every tab and group from where it was. */
  async function showOrder(next: Tab[]) {
    const before = places();
    preview = next;
    await tick();
    const ms = motionMs();
    if (!ms || !barEl) return;
    settle();
    const after = places();
    for (const [key, a] of after) {
      const b = before.get(key);
      if (!b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const sel = key.startsWith("t:") ? `.tab[data-tab-id="${CSS.escape(key.slice(2))}"]` : `.tab-group[data-group-id="${CSS.escape(key.slice(2))}"]`;
      const node = barEl.querySelector<HTMLElement>(`.tabbar-files ${sel}`);
      if (!node || !node.animate) continue;
      node.getAnimations().forEach((an) => an.cancel());
      node.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }], { duration: ms, easing: EASE });
    }
  }

  /** Drops: moves the tab or group for real, and glides its copy into the slot. */
  async function endDrag() {
    const d = drag;
    drag = null;
    if (!d) return;
    // A tab opened or closed during the drag: the plan no longer fits the row.
    const unchanged = get(tabs) === d.start;
    if (unchanged && d.target !== null) {
      if (d.what === "tab" && typeof d.target === "object") tabStore.reorderTabs(d.from, d.target.to, d.target.pastEdge);
      else if (d.what === "group" && typeof d.target === "number") tabStore.reorderGroup(d.id, d.target);
    } else if (unchanged) {
      await showOrder(d.start); // cancelled: the others slide back
    }
    preview = null;
    await tick();
    const el = draggedElement(d.what, d.id);
    const ms = motionMs();
    if (el && ms && d.ghost.animate) {
      const r = el.getBoundingClientRect();
      const from = d.ghost.style.transform || "translate(0, 0)";
      const to = `translate(${r.left - d.origin.left}px, ${r.top - d.origin.top}px)`;
      await d.ghost.animate([{ transform: from }, { transform: to }], { duration: ms, easing: EASE, fill: "forwards" }).finished.catch(() => {});
    }
    d.ghost.remove();
    if (draggingId === d.id && !drag) draggingId = null;
  }

  // The tabs changed under a drag. If only what they show changed (a document
  // finished rendering, a file was saved), the drag goes on with the new tabs.
  // If one opened, closed, moved or changed group, or a group folded, the drag's
  // measurements no longer fit, so it ends where it started.
  $effect(() => {
    void side;
    stopGesture?.();
  });

  $effect(() => () => stopGesture?.());

  $effect(() => {
    const now = $tabs;
    const nowGroups = $groups;
    const d = drag;
    if (!d || (now === d.start && nowGroups === d.groups)) return;
    if (nowGroups !== d.groups || !sameShape(now, d.start)) {
      stopGesture?.();
      return;
    }
    d.start = now;
    preview = planned(d);
  });

  function handleTabClick(id: string) {
    if (swallowClick) return;
    tabStore.switchTab(id);
  }

  function handleGroupChipClick(groupId: string) {
    if (swallowClick) return;
    tabStore.toggleGroup(groupId);
  }

  function handleNewTab() {
    newDocument();
  }

  // The bar scrolls (sideways at the top, down the panel on the side) once its
  // tabs don't fit. Keep the active tab in view: after a switch (a click,
  // Cmd+1…9, Ctrl+Tab), when a file opens in a new tab, when a group folds or
  // unfolds, when the tabs move between the top and the side, and when the
  // window is resized. Only the bar scrolls, never the page.
  let barEl = $state<HTMLElement | null>(null);
  const REVEAL_MARGIN = 8;

  function revealActiveTab() {
    const bar = barEl;
    const files = bar?.querySelector<HTMLElement>(".tabbar-files");
    const tab = files?.querySelector<HTMLElement>(".tab.active");
    if (!bar || !files || !tab) return;
    const b = bar.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    // Scrolling back to within the Home tab's length goes all the way to the
    // start, so that Home shows too.
    const back = (to: number, home: number) => (to <= home ? 0 : to);
    if (side) {
      if (r.top < b.top) bar.scrollTop = back(bar.scrollTop - (b.top - r.top) - REVEAL_MARGIN, files.offsetTop);
      else if (r.bottom > b.bottom) bar.scrollTop += r.bottom - b.bottom + REVEAL_MARGIN;
    } else if (r.left < b.left) {
      bar.scrollLeft = back(bar.scrollLeft - (b.left - r.left) - REVEAL_MARGIN, files.offsetLeft);
    } else if (r.right > b.right) {
      bar.scrollLeft += r.right - b.right + REVEAL_MARGIN;
    }
  }

  $effect(() => {
    void [$activeTabId, $tabs.length, $groups, side];
    tick().then(revealActiveTab);
  });

  // A tab backed by a real file has a canonical absolute path to copy; paste://,
  // url://, and not-yet-saved new:// tabs don't.
  function isFileTab(tab: Tab): boolean {
    return !!tab.filePath
      && !tab.filePath.startsWith("paste://")
      && !tab.filePath.startsWith("url://")
      && !tab.filePath.startsWith("new://");
  }

  // Every document tab gets the menu, since any of them can be closed and the
  // tabs can be moved from any of them; the copy entries only show for tabs
  // backed by a file.
  async function handleContextMenu(e: MouseEvent, tab: Tab) {
    e.preventDefault();
    groupMenuId = null;
    contextMenuTab = tab;
    copyFeedback = null;
    // The previous menu may still be showing its feedback: its close must not
    // shut this one.
    closeAfterFeedback.cancel();
    await placeMenu(e.currentTarget as HTMLElement);
  }

  // Shared by the tab menu and the group editor: only one is open at a time.
  async function placeMenu(anchor: HTMLElement) {
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 160;
    const maxX = window.innerWidth - menuWidth - 8;
    // Beside a side tab rather than under it, where the menu would cover the
    // next tab down.
    contextMenuPos = side
      ? { x: Math.min(rect.right + 4, maxX), y: rect.top }
      : { x: Math.min(rect.left, maxX), y: rect.bottom + 4 };
    // Beside a side tab near the bottom of the window, the menu would run past
    // the bottom edge, and a translated menu wider than 160px can run past the
    // right edge: move it back inside.
    await tick();
    if (!contextMenuEl) return;
    const box = contextMenuEl.getBoundingClientRect();
    const overflowX = box.right - (window.innerWidth - 8);
    const overflowY = box.bottom - (window.innerHeight - 8);
    if (overflowX > 0 || overflowY > 0) {
      contextMenuPos = {
        x: Math.max(8, contextMenuPos.x - Math.max(0, overflowX)),
        y: Math.max(8, contextMenuPos.y - Math.max(0, overflowY)),
      };
    }
  }

  function closeContextMenu() {
    contextMenuTab = null;
    copyFeedback = null;
    groupMenuId = null;
  }

  // The group editor opens with its name field focused, as in Chrome, so a
  // new group can be named right away.
  async function openGroupMenu(anchor: HTMLElement, groupId: string) {
    contextMenuTab = null;
    copyFeedback = null;
    groupMenuId = groupId;
    // As for the tab menu: a copy's pending close must not shut the editor.
    closeAfterFeedback.cancel();
    await placeMenu(anchor);
    groupNameInput?.focus();
    groupNameInput?.select();
  }

  function handleGroupContextMenu(e: MouseEvent, groupId: string) {
    e.preventDefault();
    openGroupMenu(e.currentTarget as HTMLElement, groupId);
  }

  function handleGroupChipKeydown(e: KeyboardEvent, groupId: string) {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    tabStore.toggleGroup(groupId);
  }

  async function handleNewGroupFromMenu() {
    if (!contextMenuTab) return;
    const groupId = tabStore.createGroup(contextMenuTab.id);
    closeContextMenu();
    await tick();
    const chip = document.querySelector<HTMLElement>(`[data-group-chip="${groupId}"]`);
    if (chip) await openGroupMenu(chip, groupId);
  }

  function handleMoveToGroupFromMenu(groupId: string) {
    if (!contextMenuTab) return;
    tabStore.moveToGroup(contextMenuTab.id, groupId);
    closeContextMenu();
  }

  function handleRemoveFromGroupFromMenu() {
    if (!contextMenuTab) return;
    tabStore.removeFromGroup(contextMenuTab.id);
    closeContextMenu();
  }

  function handleToggleGroupFromMenu() {
    if (!groupMenuId) return;
    const id = groupMenuId;
    closeContextMenu();
    tabStore.toggleGroup(id);
  }

  function handleUngroupFromMenu() {
    if (!groupMenuId) return;
    const id = groupMenuId;
    closeContextMenu();
    tabStore.ungroup(id);
  }

  // One tab at a time through the same close as the X, so each tab with
  // unsaved changes asks first, and "Keep Editing" stops there. The active tab
  // goes last, so the tabs shown in between are not other tabs of the group.
  async function handleCloseGroupFromMenu() {
    if (!groupMenuId) return;
    const id = groupMenuId;
    closeContextMenu();
    const members = get(tabs).filter((t) => t.groupId === id);
    members.sort((a, b) => Number(a.id === get(activeTabId)) - Number(b.id === get(activeTabId)));
    for (const tab of members) {
      if ((await onCloseTab(tab.id)) === false) break;
    }
  }

  // Leaves the feedback up long enough to read before the menu closes.
  const closeAfterFeedback = createDelayedCall(closeContextMenu, 900);

  async function handleCopy(item: "path" | "name") {
    if (!contextMenuTab) return;
    const copy = item === "path" ? copyPath : copyFileName;
    const success = await copy(contextMenuTab.filePath);
    copyFeedback = { item, text: success ? translate("common.copied") : translate("common.copyFailed") };
    closeAfterFeedback.schedule();
  }

  // On success the file manager window is the feedback, so the menu just
  // closes. It fails when the file was moved or deleted since it was opened.
  async function handleReveal() {
    if (!contextMenuTab) return;
    try {
      await revealInFileManager(contextMenuTab.filePath);
      closeContextMenu();
    } catch (err) {
      console.error("revealItemInDir failed:", err);
      copyFeedback = { item: "reveal", text: translate("tabbar.openFileLocationFailed") };
      closeAfterFeedback.schedule();
    }
  }

  // Escape dismisses the menu and nothing else. The page's own Escape handler
  // listens on window too, but in the bubble phase, so without this it would
  // also close the active tab (close-on-Escape setting).
  function handleMenuKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || (!contextMenuTab && !groupMenuId)) return;
    e.preventDefault();
    e.stopPropagation();
    closeContextMenu();
  }

  function handleCloseFromMenu() {
    if (!contextMenuTab) return;
    const id = contextMenuTab.id;
    closeContextMenu();
    onCloseTab(id);
  }

  // Close Other Tabs / Tabs to the Right (Below) / All Tabs (#127).
  function handleCloseManyFromMenu(scope: CloseScope) {
    if (!contextMenuTab) return;
    const anchor = contextMenuTab.id;
    const ids = tabsToClose($tabs, anchor, scope);
    closeContextMenu();
    // As in a browser, the tab the menu was opened on takes the place of the one
    // on show when that one is about to go.
    if (scope !== "all" && $activeTabId !== null && ids.includes($activeTabId)) {
      tabStore.switchTab(anchor);
    }
    onCloseTabs(ids);
  }

  function handleTogglePositionFromMenu() {
    closeContextMenu();
    toggleTabsPosition();
  }
</script>

<svelte:window onkeydowncapture={handleMenuKeydown} onresize={revealActiveTab} />

{#snippet tabName(tab: Tab)}
  {#if tab.diskChanged}<span class="tab-disk" title={$t('tabbar.diskChanged')}>⟳</span>{:else if tab.dirty}<span class="tab-dirty" title={$t('tabbar.unsaved')}>•</span>{/if}{tab.fileName}
{/snippet}

<!-- `idx` is the tab's place in the whole tab list, which drag and drop works on. -->
{#snippet fileTab(tab: Tab, idx: number)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    data-index={idx}
    data-tab-id={tab.id}
    onmousedown={handleMouseDown}
    onpointerdown={(e) => handlePointerDown(e, "tab", tab.id)}
    onauxclick={(e) => handleAuxClick(e, tab.id)}
    onclick={() => handleTabClick(tab.id)}
    oncontextmenu={(e) => handleContextMenu(e, tab)}
    class="tab"
    class:active={$activeTabId === tab.id}
    class:placeholder={draggingId === tab.id}
    title={side && isFileTab(tab) ? stripVerbatimPrefix(tab.filePath) : undefined}
  >
    {#if side && withFolder.has(tab.id)}
      <span class="tab-text">
        <span class="tab-label">{@render tabName(tab)}</span>
        <span class="tab-folder">{tabFolderLabel(tab.filePath, $t)}</span>
      </span>
    {:else}
      <span class="tab-label">{@render tabName(tab)}</span>
    {/if}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span
      role="button"
      tabindex="-1"
      onclick={(e) => handleClose(e, tab.id)}
      onkeydown={() => {}}
      class="tab-close"
    >
      <svg width="9" height="9" viewBox="0 0 9 9" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><line x1="1.5" y1="1.5" x2="7.5" y2="7.5"/><line x1="7.5" y1="1.5" x2="1.5" y2="7.5"/></svg>
    </span>
  </div>
{/snippet}

<div class="tabbar" class:side bind:this={barEl}>
  <div class="tabbar-inner">
    <!-- Home tab -->
    <div
      class="tab home-tab"
      class:active={$activeTabId === HOME_TAB_ID}
      onclick={() => tabStore.goHome()}
      role="button"
      tabindex="0"
      onkeydown={(e) => e.key === 'Enter' && tabStore.goHome()}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2 6.5L7 2l5 4.5V12H9V9H5v3H2V6.5z"/>
      </svg>
      {#if side}<span class="tab-label">{$t('tabbar.home')}</span>{/if}
    </div>

    <!-- File tabs, and the groups some of them are in -->
    <div class="tabbar-files">
      {#each runs as run (run.tabs[0].tab.id)}
        {#if run.group}
          {@const group = run.group}
          <div
            class="tab-group"
            class:collapsed={group.collapsed}
            class:placeholder={draggingId === group.id}
            data-group-id={group.id}
            style="--group-color: var(--tab-group-{group.color})"
          >
            <!-- Click folds or unfolds the group, dragging moves it, right-click
                 edits it. -->
            <div
              class="group-chip"
              data-group-chip={group.id}
              role="button"
              tabindex="0"
              aria-expanded={!group.collapsed}
              title={groupLabel(group, $tabs)}
              onmousedown={handleMouseDown}
              onpointerdown={(e) => handlePointerDown(e, "group", group.id)}
              onclick={() => handleGroupChipClick(group.id)}
              onkeydown={(e) => handleGroupChipKeydown(e, group.id)}
              oncontextmenu={(e) => handleGroupContextMenu(e, group.id)}
            >
              {#if side}
                <span class="group-chevron"><ChevronRight size={12} /></span>
                <span class="group-dot"></span>
                <span class="group-name" class:unnamed={!group.name.trim()}>{groupLabel(group, $tabs)}</span>
                {#if group.collapsed}<span class="group-count">{run.tabs.length}</span>{/if}
              {:else}
                <span
                  class="group-pill"
                  class:dot={!group.name.trim() && !group.collapsed}
                  class:ink-dark={group.color === "yellow" || group.color === "orange"}
                >
                  {group.name.trim()}{#if group.collapsed}<span class="group-count" class:alone={!group.name.trim()}>{run.tabs.length}</span>{/if}
                </span>
              {/if}
            </div>
            {#if !group.collapsed}
              {#each run.tabs as { tab, index } (tab.id)}
                {@render fileTab(tab, index)}
              {/each}
            {/if}
          </div>
        {:else}
          {#each run.tabs as { tab, index } (tab.id)}
            {@render fileTab(tab, index)}
          {/each}
        {/if}
      {/each}
    </div>

    <!-- New tab button -->
    <button class="new-tab-btn" onclick={handleNewTab} title={$t('tabbar.newTab')}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
        <line x1="6" y1="2" x2="6" y2="10"/>
        <line x1="2" y1="6" x2="10" y2="6"/>
      </svg>
      {#if side}<span>{$t('tabbar.newTab')}</span>{/if}
    </button>
    <button
      class="layout-btn"
      onclick={toggleTabsPosition}
      title={side ? $t('tabbar.showTabsTopTitle') : $t('tabbar.showTabsSideTitle')}
      aria-label={side ? $t('tabbar.showTabsTopTitle') : $t('tabbar.showTabsSideTitle')}
    >
      {#if side}<PanelTop size={14} />{:else}<PanelLeft size={14} />{/if}
    </button>
  </div>
</div>
{#if side}
  <!-- z-index 15 like the panel itself. `--tabs-w` is owned by +page.svelte,
       which re-publishes it whenever the stored value changes. -->
  <PanelResizer
    width={$settings.tabsWidth}
    min={MIN_TABS_WIDTH}
    defaultWidth={DEFAULT_TABS_WIDTH}
    clampWidth={(value) => clampTabsWidth(value, availableWidth())}
    maxWidth={() => maxTabsWidthFor(availableWidth())}
    cssVar="--tabs-w"
    resizingClass="tabs-resizing"
    label={$t('tabbar.resize')}
    left="calc(var(--tabs-w, 220px) - 3px)"
    top="var(--chrome-top, 44px)"
    zIndex={15}
    onCommit={(width) => settings.update((s) => ({ ...s, tabsWidth: width }))}
  />
{/if}

{#if contextMenuTab}
  {@const inGroup = contextMenuTab.groupId}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-[9]" onclick={closeContextMenu} onkeydown={() => {}}></div>
  <div bind:this={contextMenuEl} class="dropdown" style="left: {contextMenuPos.x}px; top: {contextMenuPos.y}px;">
    {#if isFileTab(contextMenuTab)}
      <button onclick={() => handleCopy("name")} class="dropdown-item">
        <span>{copyFeedback?.item === "name" ? copyFeedback.text : $t('tabbar.copyFileName')}</span>
      </button>
      <button onclick={() => handleCopy("path")} class="dropdown-item">
        <span>{copyFeedback?.item === "path" ? copyFeedback.text : $t('tabbar.copyPath')}</span>
      </button>
      <button onclick={handleReveal} class="dropdown-item">
        <span>{copyFeedback?.item === "reveal" ? copyFeedback.text : $t('tabbar.openFileLocation')}</span>
      </button>
      <div class="dropdown-separator"></div>
    {/if}
    <button onclick={handleNewGroupFromMenu} class="dropdown-item">
      <span>{inGroup ? $t('tabbar.moveToNewGroup') : $t('tabbar.addToNewGroup')}</span>
    </button>
    {#each $groups.filter((g) => g.id !== inGroup) as group (group.id)}
      <button onclick={() => handleMoveToGroupFromMenu(group.id)} class="dropdown-item">
        <span class="group-swatch-dot" style="--group-color: var(--tab-group-{group.color})"></span>
        <span class="menu-group-label">{$t(inGroup ? 'tabbar.moveToGroup' : 'tabbar.addToGroup', { group: groupLabel(group, $tabs) })}</span>
      </button>
    {/each}
    {#if inGroup}
      <button onclick={handleRemoveFromGroupFromMenu} class="dropdown-item">
        <span>{$t('tabbar.removeFromGroup')}</span>
      </button>
    {/if}
    <div class="dropdown-separator"></div>
    <button onclick={handleCloseFromMenu} class="dropdown-item">
      <span>{$t('menu.closeTab')}</span>
    </button>
    <button
      onclick={() => handleCloseManyFromMenu("others")}
      class="dropdown-item"
      disabled={$tabs.length < 2}
    >
      <span>{$t('tabbar.closeOtherTabs')}</span>
    </button>
    <button
      onclick={() => handleCloseManyFromMenu("after")}
      class="dropdown-item"
      disabled={$tabs[$tabs.length - 1]?.id === contextMenuTab.id}
    >
      <span>{side ? $t('tabbar.closeTabsBelow') : $t('tabbar.closeTabsToRight')}</span>
    </button>
    <button onclick={() => handleCloseManyFromMenu("all")} class="dropdown-item">
      <span>{$t('menu.closeAllTabs')}</span>
    </button>
    <div class="dropdown-separator"></div>
    <button onclick={handleTogglePositionFromMenu} class="dropdown-item">
      <span>{side ? $t('tabbar.showTabsTop') : $t('tabbar.showTabsSide')}</span>
    </button>
  </div>
{:else if menuGroup}
  {@const group = menuGroup}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="fixed inset-0 z-[9]" onclick={closeContextMenu} onkeydown={() => {}}></div>
  <div bind:this={contextMenuEl} class="dropdown group-editor" style="left: {contextMenuPos.x}px; top: {contextMenuPos.y}px;">
    <input
      bind:this={groupNameInput}
      class="group-name-input"
      type="text"
      value={group.name}
      placeholder={$t('tabbar.groupNamePlaceholder')}
      aria-label={$t('tabbar.groupName')}
      spellcheck="false"
      oninput={(e) => tabStore.updateGroup(group.id, { name: e.currentTarget.value })}
      onkeydown={(e) => e.key === "Enter" && closeContextMenu()}
    />
    <div class="group-swatches" role="radiogroup" aria-label={$t('tabbar.groupColor')}>
      {#each GROUP_COLORS as color (color)}
        <button
          class="group-swatch"
          class:selected={group.color === color}
          style="--group-color: var(--tab-group-{color})"
          role="radio"
          aria-checked={group.color === color}
          aria-label={$t(COLOR_NAMES[color])}
          title={$t(COLOR_NAMES[color])}
          onclick={() => tabStore.updateGroup(group.id, { color })}
        ></button>
      {/each}
    </div>
    <div class="dropdown-separator"></div>
    <button onclick={handleToggleGroupFromMenu} class="dropdown-item">
      <span>{group.collapsed ? $t('tabbar.expandGroup') : $t('tabbar.collapseGroup')}</span>
    </button>
    <button onclick={handleUngroupFromMenu} class="dropdown-item">
      <span>{$t('tabbar.ungroup')}</span>
    </button>
    <button onclick={handleCloseGroupFromMenu} class="dropdown-item">
      <span>{$t('tabbar.closeGroup')}</span>
    </button>
  </div>
{/if}

<style>
  /* Sticks right under the toolbar, whose height it measures (see
     --toolbar-h in utils/layout.ts). */
  .tabbar {
    position: sticky;
    top: var(--toolbar-h, 44px);
    z-index: 15;
    background: #dee1e6;
    padding: 6px 8px 0;
    overflow-x: auto;
  }

  :global(html.dark) .tabbar {
    background: #111113;
  }

  .tabbar::-webkit-scrollbar {
    height: 0;
  }

  .tabbar-inner {
    display: flex;
    align-items: flex-end;
    gap: 2px;
  }

  .tabbar-files {
    display: flex;
    align-items: flex-end;
    gap: 2px;
  }

  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    font-size: 12px;
    color: #5f6368;
    background: transparent;
    border: none;
    border-radius: 8px 8px 0 0;
    cursor: pointer;
    white-space: nowrap;
    max-width: 200px;
    min-width: 80px;
    transition: background var(--duration-fast), color var(--duration-fast);
    position: relative;
    -webkit-user-select: none;
    user-select: none;
  }

  .tab:hover {
    background: rgba(255, 255, 255, 0.5);
  }

  :global(html.dark) .tab {
    color: #8e8e93;
  }

  :global(html.dark) .tab:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  .tab.active {
    background: #fafafa;
    color: var(--text);
    font-weight: 600;
    box-shadow: 0 -1px 3px rgba(0,0,0,0.06);
    border-bottom: 2px solid var(--accent);
  }

  :global(html.dark) .tab.active {
    background: #1e1e20;
    color: #e5e5e7;
    font-weight: 600;
    box-shadow: 0 -1px 3px rgba(0,0,0,0.2);
  }

  /* Home tab */
  .home-tab {
    min-width: auto;
    padding: 7px 10px;
    flex-shrink: 0;
  }

  .home-tab svg {
    flex-shrink: 0;
  }

  .tab-label {
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    text-align: left;
  }

  .tab-disk {
    color: #d97706;
    margin-right: 4px;
    font-size: 0.9em;
  }

  .tab-dirty {
    color: var(--accent);
    font-weight: 700;
    margin-right: 4px;
  }

  .tab-close {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    color: #999;
    opacity: 0;
    transition: opacity var(--duration-fast), background var(--duration-fast), color var(--duration-fast);
    flex-shrink: 0;
  }

  .tab:hover .tab-close {
    opacity: 1;
  }

  .tab-close:hover {
    background: rgba(0, 0, 0, 0.08);
    color: #333;
  }

  :global(html.dark) .tab-close:hover {
    background: rgba(255, 255, 255, 0.1);
    color: #e5e5e7;
  }

  /* New tab button */
  .new-tab-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-left: 2px;
    margin-bottom: 2px;
    background: none;
    border: none;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: background var(--duration-fast), color var(--duration-fast);
  }

  .new-tab-btn:hover {
    background: rgba(255, 255, 255, 0.5);
    color: var(--accent);
  }

  :global(html.dark) .new-tab-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  /* Moves the tabs between the top row and the side panel. At the far end of
     the row; in the panel, on a header line of its own above Home. */
  .layout-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    margin-left: auto;
    margin-bottom: 2px;
    background: none;
    border: none;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    cursor: pointer;
    flex-shrink: 0;
    transition: background var(--duration-fast), color var(--duration-fast);
  }

  .layout-btn:hover {
    background: rgba(255, 255, 255, 0.5);
    color: var(--accent);
  }

  :global(html.dark) .layout-btn:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  /* Side tabs: a fixed panel under the toolbar, as wide as `--tabs-w`. */
  .tabbar.side {
    position: fixed;
    top: var(--chrome-top, 44px);
    left: 0;
    bottom: 0;
    width: var(--tabs-w, 220px);
    padding: 4px 6px 12px;
    overflow-x: hidden;
    overflow-y: auto;
    border-right: 1px solid #d2d5da;
  }

  :global(html.dark) .tabbar.side {
    border-right-color: #2c2c2e;
  }

  .tabbar.side .tabbar-inner,
  .tabbar.side .tabbar-files {
    flex-direction: column;
    align-items: stretch;
  }

  .tabbar.side .layout-btn {
    order: -1;
    align-self: flex-end;
    margin: 0 0 2px;
  }

  .tabbar.side .tab {
    max-width: none;
    min-width: 0;
    padding: 6px 6px 6px 10px;
    border-radius: var(--radius-md);
  }

  .tabbar.side .home-tab {
    padding: 7px 10px;
    margin-bottom: 4px;
  }

  /* The accent moves from under the tab to its leading edge. */
  .tabbar.side .tab.active {
    border-bottom: none;
    box-shadow: inset 3px 0 0 #0891B2, 0 1px 3px rgba(0,0,0,0.06);
  }

  :global(html.dark) .tabbar.side .tab.active {
    box-shadow: inset 3px 0 0 #22D3EE, 0 1px 3px rgba(0,0,0,0.2);
  }

  .tab-text {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }

  .tab-folder {
    font-size: 11px;
    font-weight: 400;
    color: #8e8e93;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :global(html.dark) .tab-folder {
    color: #6e6e73;
  }

  .tabbar.side .new-tab-btn {
    width: auto;
    justify-content: flex-start;
    gap: 8px;
    margin: 4px 0 0;
    padding: 0 10px;
    font-size: 12px;
  }

  /* Tab group colours, Chrome's: deeper on the light interface, lighter on
     the dark one. On `html` because the group editor sits outside the bar. */
  :global(html) {
    --tab-group-grey: #5f6368;
    --tab-group-blue: #1a73e8;
    --tab-group-red: #d93025;
    --tab-group-yellow: #f9ab00;
    --tab-group-green: #1e8e3e;
    --tab-group-pink: #d01884;
    --tab-group-purple: #9334e6;
    --tab-group-cyan: #007b83;
    --tab-group-orange: #fa903e;
  }

  :global(html.dark) {
    --tab-group-grey: #dadce0;
    --tab-group-blue: #8ab4f8;
    --tab-group-red: #f28b82;
    --tab-group-yellow: #fdd663;
    --tab-group-green: #81c995;
    --tab-group-pink: #ff8bcb;
    --tab-group-purple: #c58af9;
    --tab-group-cyan: #78d9ec;
    --tab-group-orange: #fcad70;
  }

  /* A tab group at the top: its chip, then its tabs over a line in its colour. */
  .tab-group {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    position: relative;
  }

  .tab-group::after {
    content: "";
    position: absolute;
    left: 4px;
    right: 0;
    bottom: 0;
    height: 2px;
    border-radius: 1px;
    background: var(--group-color);
    pointer-events: none;
  }

  .tab-group.collapsed {
    align-self: stretch;
  }

  .tab-group.collapsed::after {
    display: none;
  }

  /* While a tab or group is dragged, its slot stays open where it would land;
     a floating copy follows the pointer (see "Live drag"). */
  .tab.placeholder,
  .tab-group.placeholder {
    visibility: hidden;
  }

  .group-chip {
    display: flex;
    align-items: center;
    align-self: center;
    flex-shrink: 0;
    margin: 0 2px 0 4px;
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    border-radius: var(--radius-sm);
  }

  .group-chip:focus-visible {
    outline: 2px solid var(--group-color);
    outline-offset: 2px;
  }

  .group-pill {
    display: inline-block;
    max-width: 140px;
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    background: var(--group-color);
    color: #fff;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .group-pill.ink-dark,
  :global(html.dark) .group-pill {
    color: #202124;
  }

  /* An unnamed, open group shows as a dot, as in Chrome. */
  .group-pill.dot {
    width: 12px;
    height: 12px;
    padding: 0;
    border-radius: 50%;
  }

  .group-pill .group-count {
    margin-left: 5px;
    font-weight: 500;
    opacity: 0.85;
  }

  .group-pill .group-count.alone {
    margin-left: 0;
  }

  /* On the side: a header line (chevron, colour, name), then the tabs,
     indented along a rail in the group's colour. */
  .tabbar.side .tab-group,
  .tabbar.side .tab-group.collapsed {
    flex-direction: column;
    align-items: stretch;
  }

  .tabbar.side .tab-group::after {
    left: 9px;
    right: auto;
    top: 28px;
    bottom: 4px;
    width: 2px;
    height: auto;
  }

  .tabbar.side .tab-group > .tab {
    margin-left: 16px;
  }

  .tabbar.side .group-chip {
    align-self: stretch;
    gap: 6px;
    margin: 0;
    padding: 5px 6px 5px 4px;
    font-size: 12px;
    font-weight: 600;
    color: #3c4043;
    border-radius: var(--radius-md);
    transition: background var(--duration-fast);
  }

  .tabbar.side .group-chip:hover {
    background: rgba(255, 255, 255, 0.5);
  }

  :global(html.dark) .tabbar.side .group-chip {
    color: #c7c7cc;
  }

  :global(html.dark) .tabbar.side .group-chip:hover {
    background: rgba(255, 255, 255, 0.05);
  }

  .group-chevron {
    display: flex;
    flex-shrink: 0;
    width: 12px;
    color: var(--text-muted);
    transform: rotate(90deg);
    transition: transform var(--duration-fast);
  }

  .tab-group.collapsed .group-chevron {
    transform: none;
  }

  .group-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--group-color);
    flex-shrink: 0;
  }

  .group-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* No name: the header shows its tabs instead ("a.md + 2"), dimmed. */
  .group-name.unnamed {
    font-weight: 400;
    color: var(--text-muted);
  }

  .tabbar.side .group-count {
    margin-left: auto;
    font-size: 11px;
    font-weight: 400;
    color: var(--text-muted);
  }

  /* The group editor: name, colour, then the actions. */
  .group-editor {
    padding-top: 8px;
  }

  .group-name-input {
    display: block;
    width: calc(100% - 12px);
    margin: 0 6px 8px;
    padding: 5px 8px;
    font-size: 12px;
    color: var(--text);
    background: #fff;
    border: 1px solid #d2d5da;
    border-radius: var(--radius-sm);
    outline: none;
  }

  .group-name-input:focus {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px rgba(8, 145, 178, 0.2);
  }

  :global(html.dark) .group-name-input {
    background: #1e1e20;
    border-color: #3a3a3c;
  }

  :global(html.dark) .group-name-input:focus {
    border-color: #22D3EE;
    box-shadow: 0 0 0 2px rgba(34, 211, 238, 0.2);
  }

  .group-swatches {
    display: flex;
    gap: 6px;
    padding: 0 6px 6px;
  }

  .group-swatch {
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--group-color);
    cursor: pointer;
    flex-shrink: 0;
  }

  .group-swatch.selected {
    box-shadow: 0 0 0 2px #fff, 0 0 0 4px var(--group-color);
  }

  :global(html.dark) .group-swatch.selected {
    box-shadow: 0 0 0 2px #2c2c2e, 0 0 0 4px var(--group-color);
  }

  .group-swatch:focus-visible {
    outline: 2px solid var(--accent-solid);
    outline-offset: 4px;
  }

  /* The colour of a group named in the tab menu. */
  .group-swatch-dot {
    width: 10px;
    height: 10px;
    margin-right: 8px;
    border-radius: 50%;
    background: var(--group-color);
    flex-shrink: 0;
  }

  .menu-group-label {
    max-width: 240px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dropdown {
    position: fixed;
    /* As wide as the longest entry, so translated labels stay on one line. */
    min-width: 160px;
    width: max-content;
    background: var(--bg-overlay);
    border: 1px solid #e5e5e5;
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-menu);
    z-index: 50;
    padding: 4px;
    overflow: hidden;
  }

  :global(html.dark) .dropdown {
    border-color: #3a3a3c;
  }

  .dropdown-item {
    display: flex;
    align-items: center;
    width: 100%;
    padding: 7px 10px;
    font-size: 12px;
    color: var(--text);
    background: none;
    border: none;
    border-radius: 5px;
    cursor: pointer;
    text-align: left;
  }

  .dropdown-item:hover:not(:disabled) {
    background: var(--bg-overlay-hover);
  }

  /* An entry with nothing to act on, e.g. Close Other Tabs with a single tab. */
  .dropdown-item:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .dropdown-separator {
    height: 1px;
    margin: 4px 6px;
    background: #e5e5e5;
  }

  :global(html.dark) .dropdown-separator {
    background: #3a3a3c;
  }

  @media print {
    .tabbar { display: none !important; }
  }

  /* The floating copy of a dragged tab or group, lifted above the row. It is a
     clone made in beginDrag, so Svelte sees no element with this class. */
  .tabbar :global(.tab-drag-ghost) {
    position: fixed;
    margin: 0;
    z-index: 1000;
    pointer-events: none;
    background: var(--bg-overlay);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-menu);
    transition: none;
  }
</style>
