// Geometry shared by the fixed-position parts of the window.
//
// The toolbar always runs across the top. The tabs are either a row under it
// or a resizable panel on the left. +page.svelte publishes the result as two
// CSS variables that the fixed elements position themselves from:
// `--chrome-top`, the height of everything above the document, and `--tabs-w`,
// the width of the side tabs panel (0 when the tabs are on top).

import type { ReaderSettings } from "$lib/stores/settings";

/** Height of the tab row that sits under the toolbar, when the tabs are on
 *  top. The row itself has no idea how tall the toolbar above it is. */
export const TABS_ROW_HEIGHT = 44;
/** The toolbar's single-row height — what it renders as since the
 *  View/Split/Edit switcher (#19), and the value it starts from before it
 *  has measured itself. */
export const TOOLBAR_HEIGHT = 44;

/** Width of the side tabs panel for these settings, 0 when tabs are on top. */
export function sideTabsWidth(s: Pick<ReaderSettings, "tabsPosition" | "tabsWidth">): number {
  return s.tabsPosition === "side" ? s.tabsWidth : 0;
}

/** Height of the chrome above the document, as currently published. */
export function chromeTop(): number {
  const value = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--chrome-top"),
  );
  return Number.isFinite(value) ? value : TOOLBAR_HEIGHT + TABS_ROW_HEIGHT;
}

/** Chrome height for a measured toolbar height and tab position. */
export function chromeHeight(toolbarH: number, tabsOnSide: boolean): number {
  return toolbarH + (tabsOnSide ? 0 : TABS_ROW_HEIGHT);
}
