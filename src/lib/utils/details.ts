/** Helpers for collapsible sections (`<details>`, #266) in a rendered document. */

/** Open every closed section around `el`, so that scrolling to it can work. */
export function revealInDetails(el: Element): void {
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) {
    // A section's own summary is visible while it is closed.
    const summary = el.closest("summary");
    if (summary?.parentElement !== d) d.open = true;
  }
}

/** Whether `el` is inside a closed section, so it takes no space on the page. */
export function isInClosedDetails(el: Element): boolean {
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) {
    if (!d.open && el.closest("summary")?.parentElement !== d) return true;
  }
  return false;
}

/** Each section with a name that survives a re-render: its summary, and which one of that name. */
function named(root: ParentNode): [string, HTMLDetailsElement][] {
  const seen = new Map<string, number>();
  return [...root.querySelectorAll("details")].map((d) => {
    const label = d.querySelector(":scope > summary")?.textContent?.trim() ?? "";
    const n = seen.get(label) ?? 0;
    seen.set(label, n + 1);
    return [`${n}:${label}`, d];
  });
}

/** The sections' state per document path, for as long as the app runs. */
export const openSections = new Map<string, Map<string, boolean>>();

/** Which sections are open, by name. */
export function readOpenSections(root: ParentNode): Map<string, boolean> {
  return new Map(named(root).map(([name, d]) => [name, d.open]));
}

/** Open and close sections as they were. New ones keep what the document says. */
export function applyOpenSections(root: ParentNode, state: Map<string, boolean>): void {
  for (const [name, d] of named(root)) {
    const open = state.get(name);
    if (open !== undefined && open !== d.open) d.open = open;
  }
}

/** Open every section, so nothing is missing on paper. Returns the way back. */
export function openAllDetails(root: ParentNode): () => void {
  const closed = [...root.querySelectorAll<HTMLDetailsElement>("details:not([open])")];
  closed.forEach((d) => (d.open = true));
  return () => closed.forEach((d) => (d.open = false));
}
