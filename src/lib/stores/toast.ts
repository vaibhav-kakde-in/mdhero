import { writable } from "svelte/store";

/** What a toast reports: something done, something to know, or a problem. */
export type ToastKind = "success" | "info" | "error";

export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

export const toasts = writable<Toast[]>([]);

let nextId = 1;

/**
 * Show a transient toast message. Minimal by design — a single line of text,
 * auto-dismissed. Used for non-blocking notices like "file not found" from the
 * local-file-link handler (issue #30). `kind` picks the icon and colour; every
 * toast used to wear the red warning, "Copied" included.
 */
export function showToast(message: string, durationMs = 3500, kind: ToastKind = "error"): void {
  const id = nextId++;
  toasts.update((list) => [...list, { id, message, kind }]);
  setTimeout(() => {
    toasts.update((list) => list.filter((t) => t.id !== id));
  }, durationMs);
}
