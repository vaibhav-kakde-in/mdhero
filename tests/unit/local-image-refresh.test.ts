import { beforeEach, describe, expect, it, vi } from "vitest";

// The unit env has no DOM, so DOMPurify is a passthrough here, as in
// footnotes.test.ts.
vi.mock("dompurify", () => ({ default: { sanitize: (html: string) => html } }));

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke,
  convertFileSrc: (p: string) => `http://asset.localhost/${encodeURIComponent(p)}`,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ setTitle: async () => {} }) }));
vi.mock("../../src/lib/stores/pinned", () => ({ pinnedFolders: { subscribe: (run: (v: string[]) => void) => (run([]), () => {}) } }));
vi.mock("../../src/lib/stores/recents", () => ({ addRecentFile: vi.fn() }));
vi.mock("../../src/lib/stores/document", () => ({ document: { set: vi.fn() } }));
const addTab = vi.fn((..._args: unknown[]) => "tab-1");
const reloadFromDisk = vi.fn();
vi.mock("../../src/lib/stores/tabs", () => ({
  tabStore: { addTab, reloadFromDisk, setEditing: vi.fn(), getActiveTab: () => null },
}));

const { renderFull, refreshLocalAssets } = await import("../../src/lib/renderer/pipeline");
const { openFile, reloadFile } = await import("../../src/lib/tauri/files");

const DOC = "![diagram](captures/diagram.svg)";
const srcOf = (html: string) => html.match(/<img src="([^"]+)"/)?.[1];

beforeEach(() => {
  vi.clearAllMocks();
  invoke.mockImplementation(async (cmd: string, args: { path?: string }) => {
    if (cmd === "resolve_path") return args.path;
    if (cmd === "read_markdown_file") return DOC;
    if (cmd === "allow_assets") return [];
    return undefined;
  });
});

// The asset protocol sends no caching headers, so the webview serves a local
// image again from memory for as long as its URL is unchanged: an image edited
// on disk showed its old picture, even after reopening the document.
describe("local image URLs", () => {
  it("point at the file through the asset protocol, with a version", () => {
    const src = srcOf(renderFull(DOC, "/notes").html);
    expect(src).toMatch(/^http:\/\/asset\.localhost\/%2Fnotes%2Fcaptures%2Fdiagram\.svg\?v=\d+$/);
  });

  it("stay the same from one render to the next, so editing does not reload images", () => {
    expect(srcOf(renderFull(DOC, "/notes").html)).toBe(srcOf(renderFull(DOC, "/notes").html));
  });

  it("change once local assets are refreshed", () => {
    const before = srcOf(renderFull(DOC, "/notes").html);
    refreshLocalAssets();
    expect(srcOf(renderFull(DOC, "/notes").html)).not.toBe(before);
  });

  it("change when a document is opened again, so an edited image is fetched anew", async () => {
    await openFile("/notes/prep.md");
    await openFile("/notes/prep.md");
    const [first, second] = addTab.mock.calls.map((call) => srcOf(call[3] as string));
    expect(first).toBeDefined();
    expect(second).not.toBe(first);
  });

  it("change when the watcher reloads a document from disk", async () => {
    await openFile("/notes/prep.md");
    await reloadFile("/notes/prep.md");
    const opened = srcOf(addTab.mock.calls[0][3] as string);
    const reloaded = srcOf(reloadFromDisk.mock.calls[0][2] as string);
    expect(reloaded).toBeDefined();
    expect(reloaded).not.toBe(opened);
  });
});
