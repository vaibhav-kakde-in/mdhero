import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { save } from "@tauri-apps/plugin-dialog";

// File → Save As… (#164).

const invoke = vi.fn();
const rebindPath = vi.fn();
const addRecentFile = vi.fn();

vi.mock("dompurify", () => ({ default: { sanitize: (html: string) => html } }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: async () => {} }) }));
vi.mock("../../src/lib/stores/pinned", () => ({ pinnedFolders: { subscribe: (run: (v: string[]) => void) => (run([]), () => {}) } }));
vi.mock("../../src/lib/stores/recents", () => ({ addRecentFile }));
vi.mock("../../src/lib/stores/document", () => ({ document: { set: vi.fn() } }));
vi.mock("../../src/lib/stores/tabs", () => ({
  tabStore: { rebindPath, updateTabContent: vi.fn(), addTab: vi.fn(), setEditing: vi.fn(), getActiveTab: () => null },
}));

const { checkSaveAsTarget, suggestSaveAsName, saveTabAs, saveAsNewDocument, chooseSaveAsPath, SAVE_AS_EXTENSIONS } =
  await import("../../src/lib/tauri/files");

/** The order the backend saw commands in, as "cmd:path". */
const trail = () => invoke.mock.calls.map(([cmd, args]) => `${cmd}:${args?.path ?? ""}`);

beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockImplementation(async (cmd: string, args: any) => {
    // Only a file that exists canonicalizes, like std::fs::canonicalize.
    if (cmd === "resolve_path") return args.path.replace(/^\/tmp\//, "/private/tmp/");
    return undefined;
  });
});

describe("checkSaveAsTarget", () => {
  it("accepts a new Markdown file", () => {
    expect(checkSaveAsTarget("/docs/copy.md", "/docs/a.md", ["/docs/b.md"])).toBe("ok");
  });

  it("accepts every text extension the backend writes, in any case", () => {
    for (const ext of ["md", "MD", "markdown", "mdown", "mkd", "mdx", "txt", "Text"]) {
      expect(checkSaveAsTarget(`/docs/n.${ext}`, null, []), ext).toBe("ok");
    }
  });

  it("refuses a name without a text extension instead of adding one", () => {
    // Adding .md silently could replace a file the overwrite prompt never named.
    for (const p of ["/docs/notes", "/docs/notes.", "/docs/.md", "/docs/run.sh", "/home/u/.ssh/authorized_keys", "C:\\docs\\notes"]) {
      expect(checkSaveAsTarget(p, "/docs/a.md", []), p).toBe("not-text");
    }
  });

  it("treats the tab's own file as a plain save", () => {
    expect(checkSaveAsTarget("/docs/a.md", "/docs/a.md", ["/docs/b.md"])).toBe("same-file");
  });

  it("refuses a file another tab already has open", () => {
    expect(checkSaveAsTarget("/docs/b.md", "/docs/a.md", ["/docs/b.md"])).toBe("open-in-other-tab");
  });

  it("does not treat a tab with no file yet as being that file", () => {
    expect(checkSaveAsTarget("/docs/a.md", null, [])).toBe("ok");
  });

  it("checks the extension before anything else", () => {
    expect(checkSaveAsTarget("/docs/b", "/docs/b", ["/docs/b"])).toBe("not-text");
  });
});

describe("SAVE_AS_EXTENSIONS", () => {
  // The Rust list is the real guard (security invariant 3). This copy must
  // never drift wider than it, and should not drift narrower either.
  it("matches ALLOWED_TEXT_EXTENSIONS in commands.rs exactly", () => {
    const rust = readFileSync("src-tauri/src/commands.rs", "utf8");
    const m = rust.match(/const ALLOWED_TEXT_EXTENSIONS: &\[&str\] = &\[([^\]]*)\];/);
    expect(m, "ALLOWED_TEXT_EXTENSIONS not found in commands.rs").not.toBeNull();
    const fromRust = [...m![1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect([...SAVE_AS_EXTENSIONS].sort()).toEqual(fromRust.sort());
  });
});

describe("suggestSaveAsName", () => {
  it("adds .md to a name that has no text extension", () => {
    expect(suggestSaveAsName("Untitled")).toBe("Untitled.md");
    expect(suggestSaveAsName("Pasted notes")).toBe("Pasted notes.md");
  });

  it("keeps a name that is already a Markdown or text file", () => {
    expect(suggestSaveAsName("README.markdown")).toBe("README.markdown");
    expect(suggestSaveAsName("notes.txt")).toBe("notes.txt");
  });

  it("falls back to Untitled.md for an empty name", () => {
    expect(suggestSaveAsName("")).toBe("Untitled.md");
    expect(suggestSaveAsName("   ")).toBe("Untitled.md");
  });

  it("replaces characters Windows forbids, so a pasted tab's name is valid everywhere", () => {
    // A pasted tab is named after the time; the colon is illegal on Windows.
    expect(suggestSaveAsName("Pasted — 11:32 PM")).toBe("Pasted — 11-32 PM.md");
    expect(suggestSaveAsName('a<b>c"d|e?f*g')).toBe("a-b-c-d-e-f-g.md");
    expect(suggestSaveAsName("tab\u0001name")).toBe("tab-name.md");
  });

  it("drops trailing dots and spaces, which Windows also refuses", () => {
    expect(suggestSaveAsName("notes. . ")).toBe("notes.md");
    expect(suggestSaveAsName("...")).toBe("Untitled.md");
  });

  it("drops any folder part, so the dialog opens on a name and not a path", () => {
    expect(suggestSaveAsName("https://example.com/docs/guide.md")).toBe("guide.md");
  });
});

describe("chooseSaveAsPath", () => {
  it("offers the Markdown filter and the given default", async () => {
    vi.mocked(save).mockResolvedValue("/docs/x.md");
    expect(await chooseSaveAsPath("/docs/a.md")).toBe("/docs/x.md");
    expect(save).toHaveBeenCalledWith({
      defaultPath: "/docs/a.md",
      filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd"] }],
    });
  });

  it("returns null when the dialog is cancelled", async () => {
    vi.mocked(save).mockResolvedValue(null);
    expect(await chooseSaveAsPath("/docs/a.md")).toBeNull();
  });
});

describe("saveTabAs", () => {
  it("writes the new file, then moves the tab and its watch there", async () => {
    const bound = await saveTabAs("tab-1", "/docs/a.md", "/docs/copy.md", "# edited");

    expect(bound).toBe("/docs/copy.md");
    expect(invoke).toHaveBeenCalledWith("write_markdown_file", { path: "/docs/copy.md", content: "# edited" });
    expect(trail()).toEqual([
      "write_markdown_file:/docs/copy.md",
      "resolve_path:/docs/copy.md",
      "unwatch_file:/docs/a.md",
      "watch_file:/docs/copy.md",
    ]);
    expect(rebindPath).toHaveBeenCalledWith("tab-1", "/docs/copy.md", "copy.md");
    expect(addRecentFile).toHaveBeenCalledWith("/docs/copy.md", "copy.md");
  });

  it("never writes to the old file", async () => {
    await saveTabAs("tab-1", "/docs/a.md", "/docs/copy.md", "# edited");
    const writes = invoke.mock.calls.filter(([cmd]) => cmd === "write_markdown_file").map(([, a]) => a.path);
    expect(writes).toEqual(["/docs/copy.md"]);
  });

  it("leaves the tab on its old file when the write fails", async () => {
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "write_markdown_file") throw "Refusing to write a non-text file: /docs/copy";
      return undefined;
    });

    await expect(saveTabAs("tab-1", "/docs/a.md", "/docs/copy", "# edited")).rejects.toMatch(/Refusing/);
    expect(rebindPath).not.toHaveBeenCalled();
    expect(addRecentFile).not.toHaveBeenCalled();
    expect(trail()).toEqual(["write_markdown_file:/docs/copy"]);
  });

  it("binds the tab to the resolved path, so reopening the file finds this tab", async () => {
    const bound = await saveTabAs("tab-1", "/docs/a.md", "/tmp/copy.md", "x");
    expect(bound).toBe("/private/tmp/copy.md");
    expect(rebindPath).toHaveBeenCalledWith("tab-1", "/private/tmp/copy.md", "copy.md");
    expect(invoke).toHaveBeenCalledWith("watch_file", { path: "/private/tmp/copy.md" });
  });

  it("has nothing to unwatch for a tab that had no file", async () => {
    await saveTabAs("tab-1", "paste://1", "/docs/pasted.md", "x");
    expect(trail()).not.toContain("unwatch_file:paste://1");
  });
});

describe("saveAsNewDocument", () => {
  it("offers Untitled.md and binds the new tab to the resolved path", async () => {
    vi.mocked(save).mockResolvedValue("/tmp/draft.md");
    expect(await saveAsNewDocument("tab-1", "# draft")).toBe("/private/tmp/draft.md");
    expect(vi.mocked(save).mock.calls[0][0]).toMatchObject({ defaultPath: "Untitled.md" });
  });

  it("returns null and writes nothing when cancelled", async () => {
    vi.mocked(save).mockResolvedValue(null);
    expect(await saveAsNewDocument("tab-1", "# draft")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});
