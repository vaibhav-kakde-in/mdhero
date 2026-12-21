import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { get, writable } from "svelte/store";
import { settings } from "$lib/stores/settings";

/** A Markdown file found in a pinned folder (`list_folder_md_files`). */
export interface MdFile {
  name: string;
  path: string;
  rel_path: string;
  modified: number;
}

interface ScanProgress { scanId: string; completed: number; discovered: number }
interface ScanResult { groups: MdFile[][]; cancelled: boolean }
interface ScanView {
  files: Record<string, MdFile[]>;
  progress: ScanProgress | null;
  cancelled: boolean;
}

// Home and the open-file dialog share the current scan. A fresh request for
// changed folders supersedes the old one; repeated focus events while the same
// scan is running join it. Files stay visible until a complete result arrives.
function createPinnedScan() {
  const { subscribe, update } = writable<ScanView>({ files: {}, progress: null, cancelled: false });
  let active: { id: string; folders: string[]; cancelled: boolean } | undefined;

  function cancel() {
    if (!active) return;
    active.cancelled = true;
    void invoke("cancel_pinned_scan", { scanId: active.id }).catch(() => {});
    active = undefined;
    update(state => ({ ...state, progress: null, cancelled: true }));
  }

  async function refresh(folders: readonly string[]) {
    if (active && JSON.stringify(active.folders) === JSON.stringify(folders)) return;
    cancel();
    if (!folders.length) {
      update(state => ({ ...state, files: {}, progress: null, cancelled: false }));
      return;
    }
    const request = { id: crypto.randomUUID(), folders: [...folders], cancelled: false };
    const mode = get(settings).diskMode;
    active = request;
    update(state => ({ ...state, progress: { scanId: request.id, completed: 0, discovered: folders.length }, cancelled: false }));
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<ScanProgress>("pinned-scan-progress", ({ payload }) => {
        if (payload.scanId !== request.id) return;
        if (request.cancelled) {
          // Also catches cancellation issued before the async command registered.
          void invoke("cancel_pinned_scan", { scanId: request.id }).catch(() => {});
        } else if (active === request) {
          update(state => ({ ...state, progress: payload }));
        }
      });
      if (request.cancelled) return;
      const result = await invoke<ScanResult>("scan_pinned_folders", { folders: request.folders, mode, scanId: request.id });
      if (active === request && !result.cancelled) {
        update(state => ({ ...state, files: Object.fromEntries(request.folders.map((folder, i) => [folder, result.groups[i] ?? []])) }));
      }
    } catch {
      if (active === request) update(state => ({ ...state, files: Object.fromEntries(request.folders.map(folder => [folder, []])) }));
    } finally {
      unlisten?.();
      if (active === request) {
        active = undefined;
        update(state => ({ ...state, progress: null }));
      }
    }
  }

  return { subscribe, refresh, cancel };
}

export const pinnedScan = createPinnedScan();

/**
 * Run `refresh` whenever the window regains focus: the moment someone comes
 * back to MDHero after another program changed their folders. Returns the
 * cleanup for an `$effect`.
 */
export function onWindowFocus(refresh: () => void): () => void {
  window.addEventListener("focus", refresh);
  return () => window.removeEventListener("focus", refresh);
}
