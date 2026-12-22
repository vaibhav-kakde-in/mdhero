/**
 * Close a dialog on Escape wherever the focus is. Call it from a captured
 * keydown listener on window: a dialog can open with the focus still on the
 * page, where its own keydown handler never hears the key.
 *
 * Dialogs can be stacked (Settings opens over Paste), so only the front one,
 * the last in the document, closes. The key then goes no further: not to the
 * dialog behind it, and not to the page, where Escape closes the tab.
 */
export function closeOnEscape(e: KeyboardEvent, backdrop: HTMLElement | undefined, close: () => void): void {
  if (e.key !== "Escape" || !backdrop) return;
  const open = document.querySelectorAll(".dialog-backdrop, .modal-backdrop");
  if (open[open.length - 1] !== backdrop) return;
  e.stopImmediatePropagation();
  close();
}
