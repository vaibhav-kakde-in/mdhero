import { invoke } from "@tauri-apps/api/core";
import { get } from "svelte/store";
import { open, save } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { document } from "../stores/document";
import { tabStore } from "../stores/tabs";
import { recordLocalAssets, renderFull, type RenderResult } from "../renderer/pipeline";
import { addRecentFile } from "../stores/recents";
import { pinnedFolders } from "../stores/pinned";
import { basename } from "../utils/path";
import { translate } from "../i18n";

export async function readMarkdownFile(path: string): Promise<string> {
  return invoke<string>("read_markdown_file", { path });
}

export async function saveFile(path: string, content: string): Promise<void> {
  await invoke("write_markdown_file", { path, content });
}

/**
 * Render a document just read from disk, showing its images as they are on disk
 * now. Whitelists them with the asset protocol before the HTML hits the DOM, so
 * images outside the static $HOME scope load (#31).
 */
async function renderFromDisk(content: string, baseDir: string, absolutePath: string): Promise<RenderResult> {
  const result = renderFull(content, baseDir);
  const imagesChanged = await allowAssets(result.assetPaths, absolutePath);
  return imagesChanged ? renderFull(content, baseDir) : result;
}

export async function openFile(path: string): Promise<void> {
  const absolutePath = await resolvePath(path);
  const fileName = basename(absolutePath);
  const baseDir = getBaseDir(absolutePath);

  // Clearing the page for the loading state sends it to the top, so the place
  // in the current tab is saved first. Opening the file already on screen
  // doesn't clear it: no tab switch follows that would restore the place (#265).
  tabStore.saveScrollPosition();
  if (tabStore.getActiveTab()?.filePath !== absolutePath) {
    document.set({
      filePath: absolutePath,
      fileName,
      content: "",
      renderedHtml: "",
      frontmatter: null,
      wordCount: 0,
      loading: true,
      error: null,
    });
  }

  try {
    const content = await readMarkdownFile(absolutePath);
    const result = await renderFromDisk(content, baseDir, absolutePath);

    const tabId = tabStore.addTab(absolutePath, fileName, content, result.html, result.frontmatter, result.wordCount);
    watchFile(absolutePath);

    // An empty file has nothing to read — drop straight into the editor so the
    // user can start writing, instead of staring at a blank viewer (#52).
    if (content.trim() === "") tabStore.setEditing(tabId, true);

    document.set({
      filePath: absolutePath,
      fileName,
      content,
      renderedHtml: result.html,
      frontmatter: result.frontmatter,
      wordCount: result.wordCount,
      loading: false,
      error: null,
    });

    addRecentFile(absolutePath, fileName);
    getCurrentWindow().setTitle(`${fileName} — MDHero`).catch(() => {});
  } catch (err) {
    document.set({
      filePath: absolutePath,
      fileName,
      content: "",
      renderedHtml: "",
      frontmatter: null,
      wordCount: 0,
      loading: false,
      error: translate("files.openFailed", { err: String(err) }),
    });
  }
}

let newDocCounter = 0;

/**
 * Start a fresh, unsaved markdown document in a new tab, opened straight into
 * the editor — the "new tab" behavior the UI already advertised (#63). It has
 * no filesystem path yet (a `new://` sentinel, like `paste://`); the location
 * is chosen on the first save via `saveAsNewDocument`. The watcher and
 * copy-path/link resolution skip `new://` tabs until they're saved.
 */
export function newDocument(): void {
  const filePath = `new://${Date.now()}-${newDocCounter++}`;
  const result = renderFull("");
  const tabId = tabStore.addTab(
    filePath,
    translate("files.untitled"),
    "",
    result.html,
    result.frontmatter,
    result.wordCount
  );
  tabStore.setEditing(tabId, true);
}

/**
 * First-save flow for a `new://` document: prompt for a location, write the
 * content, then re-point the tab at the chosen real path (watch + recents +
 * title). Returns the chosen absolute path, or null if the user cancelled the
 * dialog (caller should leave the tab dirty and in the editor).
 */
export async function saveAsNewDocument(tabId: string, content: string): Promise<string | null> {
  const chosen = await chooseSaveAsPath(suggestSaveAsName(translate("files.untitled")));
  if (!chosen) return null;
  return saveTabAs(tabId, null, chosen, content);
}

/**
 * Extensions Save As will write. Mirrors `ALLOWED_TEXT_EXTENSIONS` in
 * src-tauri/src/commands.rs, which is the real guard (security invariant 3):
 * this copy only lets the app explain a refusal before the backend makes it.
 * Never widen this list without widening, and justifying, the Rust one.
 */
export const SAVE_AS_EXTENSIONS = ["md", "markdown", "mdown", "mkd", "mdx", "txt", "text"] as const;

/** Why a Save As target is refused, or "ok" / "same-file". */
export type SaveAsTargetCheck = "ok" | "same-file" | "open-in-other-tab" | "not-text";

/**
 * Decide what Save As may do with the path the user picked (#164).
 *
 * - `not-text`: the name has no Markdown/text extension. The backend would
 *   refuse the write anyway; refusing here gives a message the user can act on.
 *   The extension is never appended for them: the dialog's overwrite warning
 *   only covered the name they typed, so `notes` → `notes.md` could silently
 *   replace a file nobody agreed to replace.
 * - `same-file`: the picked path is the tab's own file, so this is a plain save.
 * - `open-in-other-tab`: another tab already shows that file. Saving over it
 *   would leave two tabs bound to one path, each able to overwrite the other.
 *
 * `chosen` must already be resolved the same way tab paths are (resolvePath).
 */
export function checkSaveAsTarget(
  chosen: string,
  currentPath: string | null,
  otherOpenPaths: readonly string[]
): SaveAsTargetCheck {
  const name = basename(chosen);
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  if (!(SAVE_AS_EXTENSIONS as readonly string[]).includes(ext)) return "not-text";
  if (currentPath !== null && chosen === currentPath) return "same-file";
  if (otherOpenPaths.includes(chosen)) return "open-in-other-tab";
  return "ok";
}

/** The name Save As offers for a tab with no file yet: its own name if that is
 *  already a Markdown/text file name, else that name (or Untitled) plus `.md`.
 *
 *  Characters Windows forbids in a file name are replaced with "-", along with
 *  trailing dots and spaces. A pasted tab is named after the time
 *  ("Pasted — 11:32 PM"), and offering that colon made every Save As of a
 *  pasted tab on Windows start from a name its dialog refuses. */
export function suggestSaveAsName(fileName: string): string {
  const cleaned = basename(fileName || "")
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/[. ]+$/, "")
    .trim();
  const name = cleaned || translate("files.untitled");
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return (SAVE_AS_EXTENSIONS as readonly string[]).includes(ext) ? name : `${name}.md`;
}

/** Ask where to save. Resolves to the picked absolute path, or null on cancel. */
export async function chooseSaveAsPath(defaultPath: string): Promise<string | null> {
  const chosen = await save({
    defaultPath,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd"] }],
  });
  return chosen || null;
}

/**
 * Write `content` to `chosen` and move the tab there (#164). The old file is
 * left exactly as it was on disk, which is what Save As means everywhere.
 * The write comes first: if it fails, the tab still points at its old file
 * and nothing else has changed.
 *
 * Returns the path the tab is now bound to. It is resolved again after the
 * write, because only an existing file canonicalizes: binding the dialog's
 * `/tmp/x.md` while openFile would bind `/private/tmp/x.md` lets the same file
 * open twice.
 */
export async function saveTabAs(
  tabId: string,
  oldPath: string | null,
  chosen: string,
  content: string
): Promise<string> {
  await saveFile(chosen, content);
  const bound = await resolvePath(chosen).catch(() => chosen);
  const fileName = basename(bound);
  if (oldPath !== null) unwatchFile(oldPath);
  tabStore.rebindPath(tabId, bound, fileName);
  watchFile(bound);
  addRecentFile(bound, fileName);
  getCurrentWindow().setTitle(`${fileName} — MDHero`).catch(() => {});
  return bound;
}

export async function openFileDialog(): Promise<void> {
  try {
    const selected = await open({
      multiple: true,
      filters: [
        {
          name: "Markdown",
          extensions: ["md", "markdown", "mdown", "mkd", "txt"],
        },
      ],
    });

    if (!selected) return;

    // The dialog returns one path when single-select is enabled and an array
    // when multi-select is enabled. Keep the single-path case for API
    // compatibility, and open sequentially so each file is added to a tab.
    const paths = Array.isArray(selected) ? selected : [selected];
    for (const path of paths) {
      await openFile(path);
    }
  } catch (err) {
    console.error("File dialog error:", err);
  }
}

/**
 * Re-read `path` from disk after the watcher saw it change (#97). The content
 * goes to the tab that owns the file — every open tab, not just the active one
 * — and the on-screen document is repainted only when that tab is the active
 * one. Before that guard a background file's reload was painted over whatever
 * the user was reading, the root of the #68 / #91 class of bugs.
 */
export async function reloadFile(path: string): Promise<void> {
  try {
    const absolutePath = await resolvePath(path);
    const content = await readMarkdownFile(absolutePath);
    const baseDir = getBaseDir(absolutePath);
    const result = await renderFromDisk(content, baseDir, absolutePath);
    const fileName = basename(absolutePath);

    tabStore.reloadFromDisk(absolutePath, content, result.html, result.frontmatter, result.wordCount);

    if (tabStore.getActiveTab()?.filePath !== absolutePath) return;

    document.set({
      filePath: absolutePath,
      fileName,
      content,
      renderedHtml: result.html,
      frontmatter: result.frontmatter,
      wordCount: result.wordCount,
      loading: false,
      error: null,
    });
  } catch (err) {
    console.error("Failed to reload file:", err);
  }
}

/** A path the file watcher can do something with: on disk, not a tab sentinel. */
export function isWatchablePath(path: string): boolean {
  return !!path
    && !path.startsWith("paste://")
    && !path.startsWith("new://")
    && !path.startsWith("url://");
}

/** Ask the backend to deliver `file-changed` events for this file (#97). */
export function watchFile(path: string): void {
  if (!isWatchablePath(path)) return;
  invoke("watch_file", { path }).catch(() => {});
}

/** Stop events for this file; the directory watch is released with its last file. */
export function unwatchFile(path: string): void {
  if (!isWatchablePath(path)) return;
  invoke("unwatch_file", { path }).catch(() => {});
}

export function getBaseDir(path: string): string {
  const isUnc = path.startsWith("\\\\");
  const normalized = path.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  if (idx < 0) return ".";
  const dir = normalized.slice(0, idx);
  if (isUnc) {
    // Keep the UNC prefix and backslashes so resolveLocalPath recognizes it as UNC.
    return dir.length <= 2 ? "\\\\" : `\\\\${dir.slice(2).replace(/\//g, "\\")}`;
  }
  return dir;
}

export async function resolvePath(path: string): Promise<string> {
  return invoke<string>("resolve_path", { path });
}

/** Whether a path exists on disk (for the local-file-link existence check, #30). */
export async function pathExists(path: string): Promise<boolean> {
  return invoke<boolean>("path_exists", { path });
}

/**
 * Open a supported document/image in the OS default app (#30).
 *
 * The capability allowlist is the backend guard; the caller also rejects
 * executable/script extensions before reaching this function.
 */
export async function openWithSystem(path: string): Promise<void> {
  const { openPath } = await import("@tauri-apps/plugin-opener");
  await openPath(path);
}

/**
 * Open the file's folder in the OS file manager (Explorer, Finder), with the
 * file selected. Throws if the file is no longer there.
 */
export async function revealInFileManager(path: string): Promise<void> {
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  await revealItemInDir(path);
}

/**
 * Whitelist a document's resolved local image paths with the webview's asset
 * protocol (issue #31). The Rust side serves only files inside the document's
 * own folder tree (its git checkout, if it is in one) or a pinned folder — see
 * `allow_assets` in commands.rs — and hands back whatever it refused, which is
 * logged so a broken image is diagnosable. A failure here must not block text
 * rendering — a broken image is acceptable degradation, a blank document is
 * not — so errors are swallowed.
 *
 * It also reports when each image was modified. Resolves to true when one
 * changed since the last call: a new render then points at its new version.
 */
export async function allowAssets(paths: string[], documentPath: string): Promise<boolean> {
  if (paths.length === 0) return false;
  try {
    const { rejected, modified } = await invoke<{ rejected: string[]; modified: Record<string, number> }>("allow_assets", {
      documentPath,
      pinnedFolders: get(pinnedFolders),
      paths,
    });
    if (rejected.length > 0) {
      console.warn(
        `MDHero will not serve ${rejected.length} image(s) outside the document's folder tree. Pin the folder they live in to allow them:`,
        rejected
      );
    }
    return recordLocalAssets(paths, modified);
  } catch {
    return false;
  }
}
