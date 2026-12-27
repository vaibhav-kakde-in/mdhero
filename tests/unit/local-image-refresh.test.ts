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
  tabStore: { addTab, reloadFromDisk, setEditing: vi.fn(), saveScrollPosition: vi.fn(), getActiveTab: () => null },
}));

const DOC = "![diagram](captures/diagram.svg)\n\n![photo](captures/photo.png)";
const DIAGRAM = "/notes/captures/diagram.svg";
const PHOTO = "/notes/captures/photo.png";
const urls = (html: unknown) => [...String(html).matchAll(/<img src="([^"]+)"/g)].map((m) => m[1]);

/** When each image on the fake disk was modified. */
let modified: Record<string, number>;
let renderFull: typeof import("../../src/lib/renderer/pipeline").renderFull;
let openFile: typeof import("../../src/lib/tauri/files").openFile;
let reloadFile: typeof import("../../src/lib/tauri/files").reloadFile;

beforeEach(async () => {
  vi.clearAllMocks();
  // The recorded versions live as long as the app does: start each test anew.
  vi.resetModules();
  ({ renderFull } = await import("../../src/lib/renderer/pipeline"));
  ({ openFile, reloadFile } = await import("../../src/lib/tauri/files"));
  modified = { [DIAGRAM]: 1000, [PHOTO]: 1000 };
  invoke.mockImplementation(async (cmd: string, args: { path?: string }) => {
    if (cmd === "resolve_path") return args.path;
    if (cmd === "read_markdown_file") return DOC;
    if (cmd === "allow_assets") return { rejected: [], modified: { ...modified } };
    return undefined;
  });
});

const opened = (call: number) => urls(addTab.mock.calls[call][3]);
const reloaded = (call: number) => urls(reloadFromDisk.mock.calls[call][2]);

// The asset protocol sends no caching headers, so the webview serves a local
// image again from memory for as long as its URL is unchanged: an image edited
// on disk showed its old picture, even after reopening the document.
describe("local image URLs", () => {
  it("point at the file through the asset protocol, with a version", () => {
    const [src] = urls(renderFull(DOC, "/notes").html);
    expect(src).toMatch(/^http:\/\/asset\.localhost\/%2Fnotes%2Fcaptures%2Fdiagram\.svg\?v=\d+$/);
  });

  it("stay the same when the document is read again and no image changed", async () => {
    await openFile("/notes/prep.md");
    await openFile("/notes/prep.md");
    await reloadFile("/notes/prep.md");
    expect(opened(0)).toHaveLength(2);
    expect(opened(1)).toEqual(opened(0));
    expect(reloaded(0)).toEqual(opened(0));
  });

  it("change for the edited image only when the document is opened again", async () => {
    await openFile("/notes/prep.md");
    modified[DIAGRAM] = 2000;
    await openFile("/notes/prep.md");
    expect(opened(1)[0]).not.toBe(opened(0)[0]);
    expect(opened(1)[1]).toBe(opened(0)[1]);
  });

  it("change for the edited image only when the watcher reloads the document", async () => {
    await openFile("/notes/prep.md");
    modified[PHOTO] = 2000;
    await reloadFile("/notes/prep.md");
    expect(reloaded(0)[0]).toBe(opened(0)[0]);
    expect(reloaded(0)[1]).not.toBe(opened(0)[1]);
  });

  it("change when a file goes back to an older date, as a checkout does", async () => {
    await openFile("/notes/prep.md");
    modified[DIAGRAM] = 2000;
    await openFile("/notes/prep.md");
    modified[DIAGRAM] = 1000;
    await openFile("/notes/prep.md");
    expect(new Set([opened(0)[0], opened(1)[0], opened(2)[0]]).size).toBe(3);
  });

  it("change when a missing image appears", async () => {
    delete modified[DIAGRAM];
    await openFile("/notes/prep.md");
    modified[DIAGRAM] = 1000;
    await reloadFile("/notes/prep.md");
    expect(reloaded(0)[0]).not.toBe(opened(0)[0]);
  });

  it("keep the new version in later renders, as when typing in the editor", async () => {
    await openFile("/notes/prep.md");
    modified[DIAGRAM] = 2000;
    await reloadFile("/notes/prep.md");
    expect(urls(renderFull(DOC, "/notes").html)).toEqual(reloaded(0));
  });
});
