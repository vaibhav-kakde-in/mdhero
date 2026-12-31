/**
 * A fake of MDHero's Rust backend, for driving the real frontend in a plain
 * browser (Playwright). It stands in for Tauri's IPC the same way the official
 * `mockIPC` / `mockWindows` from `@tauri-apps/api/mocks` do (same internals,
 * same event-plugin handling), plus:
 *
 * - an in-memory disk, behind the same extension rule as `commands.rs`;
 * - scripted answers for the native dialogs (save, open, ask, message);
 * - a log of every call, so a test can assert what reached the "backend";
 * - a list of commands it does not know, which the specs assert is empty, so
 *   a new backend command can never be silently answered with `null`.
 *
 * `installFakeBackend` runs inside the page (Playwright `addInitScript`), so it
 * must stay self-contained: no imports, no references to module scope.
 *
 * Nothing here ships: it lives under tests/, and only Playwright loads it.
 * `tests/unit/e2e-fake-contract.test.ts` keeps it honest against the Rust side.
 */

export interface FakeSeed {
  /** Files on the fake disk, by absolute path. */
  files?: Record<string, string>;
  /** Paths the app is asked to open at launch (as with "Open With"). */
  openAtLaunch?: string[];
  /** Answers for the save dialog, used in order. `null` means Cancel. */
  saveAnswers?: (string | null)[];
  /** Start as a brand-new user, with the first-run language picker showing.
   *  Off by default: tests start as someone who already chose English. */
  firstRun?: boolean;
  /** Make local images fetchable by the page: their asset URLs point at
   *  `/__asset/` on the dev server's own origin, for the spec to answer with
   *  `page.route`. Off by default, because the real `asset:` scheme does not
   *  load in a browser and most specs have no use for the pictures. */
  serveAssets?: boolean;
}

export interface FakeCall {
  cmd: string;
  args: any;
}

export function installFakeBackend(seed: FakeSeed): void {
  const w = window as any;

  // The first-run language picker opens until a locale has been chosen
  // (`mdhero_locale`, i18n/index.ts). Only on the first load of a test: a
  // reload must keep whatever the app itself stored since.
  if (!seed.firstRun && !sessionStorage.getItem("__fake_seeded")) {
    try {
      localStorage.setItem("mdhero_locale", "en");
      sessionStorage.setItem("__fake_seeded", "1");
    } catch {}
  }

  const files = new Map<string, string>(Object.entries(seed.files ?? {}));
  // Modification order, for list_folder_md_files' newest-first sort.
  const modified = new Map<string, number>([...files.keys()].map((p, i) => [p, i + 1]));
  let clock = files.size;
  const touch = (path: string) => modified.set(path, ++clock);
  const saveAnswers = [...(seed.saveAnswers ?? [])];
  const calls: { cmd: string; args: any }[] = [];
  const unknown: string[] = [];
  const watched = new Set<string>();

  // Mirrors ALLOWED_TEXT_EXTENSIONS in src-tauri/src/commands.rs (checked by
  // the contract test), so refusals behave as they do in the real app.
  // <allowed-extensions>
  const ALLOWED = ["md", "markdown", "mdown", "mkd", "mdx", "txt", "text"];
  // </allowed-extensions>
  const allowed = (p: string) => {
    const name = p.split(/[\\/]/).pop() ?? "";
    const dot = name.lastIndexOf(".");
    return dot > 0 && ALLOWED.includes(name.slice(dot + 1).toLowerCase());
  };

  // --- events: same as mockIPC({ shouldMockEvents: true }) -----------------
  const callbacks = new Map<number, (data: unknown) => unknown>();
  const listeners = new Map<string, number[]>();
  let nextId = 1;
  function registerCallback(cb: (d: unknown) => unknown, once = false) {
    const id = nextId++;
    callbacks.set(id, (data) => {
      if (once) callbacks.delete(id);
      return cb && cb(data);
    });
    return id;
  }
  function runCallback(id: number, data: unknown) {
    callbacks.get(id)?.(data);
  }
  function emit(event: string, payload: unknown) {
    for (const handler of listeners.get(event) ?? []) runCallback(handler, { event, payload, id: handler });
  }

  // --- the backend ---------------------------------------------------------
  type Handler = (args: any) => unknown;

  // App commands: every #[tauri::command] registered in src-tauri/src/lib.rs.
  // The contract test fails if this list and the Rust list ever differ.
  // <app-commands>
  const appCommands: Record<string, Handler> = {
    read_markdown_file: ({ path }) => {
      if (!allowed(path)) throw `Refusing to read a non-text file: ${path}`;
      if (!files.has(path)) throw `File not found: ${path}`;
      return files.get(path);
    },
    write_markdown_file: ({ path, content }) => {
      if (!allowed(path)) throw `Refusing to write a non-text file: ${path}`;
      files.set(path, content);
      touch(path);
      return null;
    },
    resolve_path: ({ path }) => path,
    path_exists: ({ path }) => files.has(path),
    allow_assets: ({ paths }) => ({
      rejected: [],
      modified: Object.fromEntries(paths.filter((p: string) => files.has(p)).map((p: string) => [p, modified.get(p)])),
    }),
    list_claude_plans: () => [],
    // Like the real scan: Markdown files under the folder, newest first.
    list_folder_md_files: ({ folder }) => {
      const root = String(folder).replace(/\/+$/, "") + "/";
      return [...files.keys()]
        .filter((p) => p.startsWith(root) && p.toLowerCase().endsWith(".md"))
        .map((p) => ({ name: p.split("/").pop(), path: p, rel_path: p.slice(root.length), modified: modified.get(p) ?? 0 }))
        .sort((a, b) => b.modified - a.modified);
    },
    scan_pinned_folders: ({ folders, maxFiles }) => ({
      groups: folders.map((folder: string) => {
        const files = appCommands.list_folder_md_files({ folder }) as unknown[];
        return maxFiles === 0 ? files : files.slice(0, 50);
      }),
      directories: 0, workers: 1, cancelled: false,
    }),
    cancel_pinned_scan: () => null,
    quit_app: () => null,
    show_ai_context_menu: () => null,
    watch_file: ({ path }) => {
      watched.add(path);
      return null;
    },
    unwatch_file: ({ path }) => {
      watched.delete(path);
      return null;
    },
    stop_watching: () => {
      watched.clear();
      return null;
    },
    get_open_in_existing_window: () => false,
    set_open_in_existing_window: () => null,
    set_menu_language: () => null,
    print_page: () => null,
    get_opened_files: () => [...(seed.openAtLaunch ?? [])],
  };
  // </app-commands>

  const pluginCommands: Record<string, Handler> = {
    "plugin:event|listen": ({ event, handler }) => {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event)!.push(handler);
      return handler;
    },
    "plugin:event|unlisten": ({ event, eventId }) => {
      const list = listeners.get(event);
      if (list) listeners.set(event, list.filter((h) => h !== eventId));
      return null;
    },
    "plugin:event|emit": ({ event, payload }) => {
      emit(event, payload);
      return null;
    },
    "plugin:dialog|save": () => (saveAnswers.length ? saveAnswers.shift() : null),
    "plugin:dialog|open": () => null,
    // The two unsaved-changes prompts: "Cancel" is the safe answer.
    "plugin:dialog|message": () => "Cancel",
    "plugin:dialog|ask": () => false,
    "plugin:dialog|confirm": () => false,
    "plugin:app|version": () => "0.0.0-e2e",
    "plugin:app|name": () => "MDHero",
    "plugin:cli|cli_matches": () => ({ args: {}, subcommand: null }),
  };
  // Whole plugins whose calls only need to succeed.
  const quietPrefixes = ["plugin:window|", "plugin:webview|", "plugin:opener|", "plugin:menu|"];

  async function invoke(cmd: string, args: any) {
    calls.push({ cmd, args: args === undefined ? undefined : JSON.parse(JSON.stringify(args ?? null)) });
    const handler = appCommands[cmd] ?? pluginCommands[cmd];
    if (handler) return handler(args ?? {});
    if (quietPrefixes.some((p) => cmd.startsWith(p))) return null;
    unknown.push(cmd);
    return null;
  }

  w.__TAURI_INTERNALS__ = w.__TAURI_INTERNALS__ ?? {};
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = w.__TAURI_EVENT_PLUGIN_INTERNALS__ ?? {};
  Object.assign(w.__TAURI_INTERNALS__, {
    invoke,
    transformCallback: registerCallback,
    unregisterCallback: (id: number) => callbacks.delete(id),
    runCallback,
    callbacks,
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    convertFileSrc: (p: string, protocol = "asset") =>
      seed.serveAssets
        ? `${location.origin}/__asset/${encodeURIComponent(p)}`
        : `${protocol}://localhost/${encodeURIComponent(p)}`,
  });
  w.__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener = (_event: string, id: number) => callbacks.delete(id);

  // What the specs use to look at and steer the fake.
  w.__fake = {
    files: () => Object.fromEntries(files),
    setFile: (path: string, content: string) => { files.set(path, content); touch(path); },
    removeFile: (path: string) => { files.delete(path); modified.delete(path); },
    calls: () => calls,
    callsTo: (cmd: string) => calls.filter((c) => c.cmd === cmd).map((c) => c.args),
    unknown: () => [...new Set(unknown)],
    watched: () => [...watched],
    queueSave: (answer: string | null) => saveAnswers.push(answer),
    emit,
  };
}
