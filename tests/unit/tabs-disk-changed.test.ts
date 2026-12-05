import { describe, expect, it, vi } from "vitest";

async function freshStore() {
  vi.resetModules();
  const map = new Map<string, string>();
  (globalThis as any).localStorage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
  (globalThis as any).window = { scrollY: 0 };
  return (await import("../../src/lib/stores/tabs")).tabStore;
}

// #97: when a file changes on disk under a tab with unsaved edits, the edits
// are kept and the tab is marked so Save can ask before overwriting.
describe.each(["updateTabContent", "reloadFromDisk"] as const)("diskChanged via %s", (fn) => {
  it("is raised when the disk moves under unsaved edits, and the edits survive", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    store.updateEditContent(id, "v1 plus my typing");

    store[fn]("/docs/a.md", "v2 from someone else", "");

    const tab = store.getActiveTab()!;
    expect(tab.editContent).toBe("v1 plus my typing");
    expect(tab.content).toBe("v2 from someone else");
    expect(tab.dirty).toBe(true);
    expect(tab.diskChanged).toBe(true);
  });

  it("is not raised when the tab is not editing, or when the disk now matches the edits", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store[fn]("/docs/a.md", "v2", "");
    expect(store.getActiveTab()!.diskChanged).toBe(false);

    store.setEditing(id, true);
    store.updateEditContent(id, "v3");
    store[fn]("/docs/a.md", "v3", ""); // someone saved exactly what I typed
    expect(store.getActiveTab()!.dirty).toBe(false);
    expect(store.getActiveTab()!.diskChanged).toBe(false);
  });

  it("clears on save", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    store.updateEditContent(id, "mine");
    store[fn]("/docs/a.md", "theirs", "");
    expect(store.getActiveTab()!.diskChanged).toBe(true);

    store.markSaved(id);
    expect(store.getActiveTab()!.diskChanged).toBe(false);
    expect(store.getActiveTab()!.dirty).toBe(false);
  });

  it("stays raised across a second disk change while still dirty", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    store.updateEditContent(id, "mine");
    store[fn]("/docs/a.md", "theirs 1", "");
    store[fn]("/docs/a.md", "theirs 2", "");
    expect(store.getActiveTab()!.diskChanged).toBe(true);
  });
});

// #177: a tab in Edit or Split with no unsaved edits kept showing the old
// text when the file changed on disk, and was marked as changed, because the
// reload never touched editContent while editing.
describe("a reload from disk under Edit mode with nothing unsaved", () => {
  it("takes the new text and stays clean", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);

    store.reloadFromDisk("/docs/a.md", "v2 from an agent", "");

    const tab = store.getActiveTab()!;
    expect(tab.editContent).toBe("v2 from an agent");
    expect(tab.content).toBe("v2 from an agent");
    expect(tab.dirty).toBe(false);
    expect(tab.diskChanged).toBe(false);
  });

  it("also after edits that were undone back to the saved text", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    store.updateEditContent(id, "v1 typed");
    store.updateEditContent(id, "v1");

    store.reloadFromDisk("/docs/a.md", "v2", "");

    const tab = store.getActiveTab()!;
    expect(tab.editContent).toBe("v2");
    expect(tab.dirty).toBe(false);
    expect(tab.diskChanged).toBe(false);
  });

  it("tells the editor through diskRevision, only when it replaced the text", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    const rev = () => store.getActiveTab()!.diskRevision ?? 0;
    store.reloadFromDisk("/docs/a.md", "v2", "");
    expect(rev()).toBe(1);
    store.reloadFromDisk("/docs/a.md", "v2", ""); // same text again: nothing to tell
    expect(rev()).toBe(1);
    store.updateEditContent(id, "v2 typed"); // typing never moves it
    expect(rev()).toBe(1);
    store.reloadFromDisk("/docs/a.md", "v3", ""); // unsaved edits kept: no replace
    expect(rev()).toBe(1);
    expect(store.getActiveTab()!.editContent).toBe("v2 typed");
  });

  it("keeps following each change on disk", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    store.reloadFromDisk("/docs/a.md", "v2", "");
    store.reloadFromDisk("/docs/a.md", "v3", "");
    expect(store.getActiveTab()!.editContent).toBe("v3");
    expect(store.getActiveTab()!.dirty).toBe(false);
  });
});

// Save relies on updateTabContent keeping the editor's text: markSaved makes
// the tab look clean, and text typed while the save was writing must survive.
describe("updateTabContent after a save", () => {
  it("keeps text typed while the save was writing", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "");
    store.setEditing(id, true);
    store.updateEditContent(id, "v1 saved");
    // The save writes "v1 saved"; meanwhile the user types more.
    store.updateEditContent(id, "v1 saved and more");
    store.markSaved(id);
    store.updateTabContent("/docs/a.md", "v1 saved", "");

    const tab = store.getActiveTab()!;
    expect(tab.editContent).toBe("v1 saved and more");
    expect(tab.dirty).toBe(true);
  });
});
