import { invoke } from "@tauri-apps/api/core";

/** A Markdown file found in a pinned folder (`list_folder_md_files`). */
export interface MdFile {
  name: string;
  path: string;
  rel_path: string;
  modified: number;
}

/**
 * Read each pinned folder's Markdown files from disk, every time (#228). The
 * lists used to be read once and kept, so files that an agent or another tool
 * added later only showed after a restart. A scan is cheap: eight levels deep,
 * hidden and build folders skipped, all Markdown files returned (commands.rs). A
 * folder that can't be read lists nothing rather than failing the rest.
 */
export async function scanPinnedFolders(folders: readonly string[]): Promise<Record<string, MdFile[]>> {
  const entries = await Promise.all(
    folders.map(async (folder) => {
      try {
        return [folder, await invoke<MdFile[]>("list_folder_md_files", { folder })] as const;
      } catch {
        return [folder, [] as MdFile[]] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

/**
 * Run `refresh` whenever the window regains focus: the moment someone comes
 * back to MDHero after another program changed their folders. Returns the
 * cleanup for an `$effect`.
 */
export function onWindowFocus(refresh: () => void): () => void {
  window.addEventListener("focus", refresh);
  return () => window.removeEventListener("focus", refresh);
}
