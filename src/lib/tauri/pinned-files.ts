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
 * hidden and build folders skipped (commands.rs). A
 * folder that can't be read lists nothing rather than failing the rest.
 *
 * `maxFiles` matches the Rust command: the default caps the flat lists (Open
 * dialog) at the 50 newest files; the home screen's folder tree passes 0 for
 * no cap.
 */
export async function scanPinnedFolders(folders: readonly string[], maxFiles = 50): Promise<Record<string, MdFile[]>> {
  const entries = await Promise.all(
    folders.map(async (folder) => {
      try {
        return [folder, await invoke<MdFile[]>("list_folder_md_files", { folder, maxFiles })] as const;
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
