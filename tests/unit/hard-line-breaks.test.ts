import { beforeEach, describe, expect, it, vi } from "vitest";

// "Keep single line breaks" (#161): an opt-in setting that renders a single
// newline as a line break (markdown-it `breaks`), for LLM output and notes
// written one item per line. Off by default, so every document renders as
// standard Markdown unless the user turns it on, and the Quick Look preview,
// which never reads settings, keeps standard behaviour.

// Node env, no DOM: DOMPurify only sanitizes, so a passthrough keeps the
// renderer's own output visible to the assertions.
vi.mock("dompurify", () => ({ default: { sanitize: (html: string) => html } }));

type Pipeline = typeof import("../../src/lib/renderer/pipeline");
let pipeline: Pipeline;

// A fresh module per test: the renderer is module state, and the order in
// which it is built and configured is part of what is under test.
beforeEach(async () => {
  vi.resetModules();
  pipeline = await import("../../src/lib/renderer/pipeline");
});

const NOTES = "first item\nsecond item\nthird item";

describe("hard line breaks", () => {
  it("are off by default: a single newline joins the lines (standard Markdown)", () => {
    const html = pipeline.render(NOTES);
    expect(html).not.toContain("<br");
    expect(html).toContain("first item\nsecond item");
  });

  it("turn each single newline into a line break when on", () => {
    pipeline.setHardLineBreaks(true);
    const html = pipeline.render(NOTES);
    expect(html.match(/<br>/g)).toHaveLength(2);
  });

  it("go back to standard Markdown when turned off again", () => {
    pipeline.setHardLineBreaks(true);
    pipeline.render(NOTES);
    pipeline.setHardLineBreaks(false);
    expect(pipeline.render(NOTES)).not.toContain("<br");
  });

  it("report whether the setting actually changed", () => {
    expect(pipeline.setHardLineBreaks(false)).toBe(false);
    expect(pipeline.setHardLineBreaks(true)).toBe(true);
    expect(pipeline.setHardLineBreaks(true)).toBe(false);
  });

  it("hold when set before the renderer is built on first render", () => {
    pipeline.setHardLineBreaks(true);
    expect(pipeline.render(NOTES)).toContain("<br>");
  });

  it("hold when set before initRenderer", async () => {
    pipeline.setHardLineBreaks(true);
    await pipeline.initRenderer();
    expect(pipeline.render(NOTES)).toContain("<br>");
  });

  it("leave code blocks alone", () => {
    pipeline.setHardLineBreaks(true);
    const html = pipeline.render("```\nline one\nline two\n```");
    expect(html).not.toContain("<br");
  });

  it("leave paragraphs apart: a blank line is still a new paragraph", () => {
    pipeline.setHardLineBreaks(true);
    const html = pipeline.render("one\n\ntwo");
    expect(html.match(/<p/g)).toHaveLength(2);
    expect(html).not.toContain("<br");
  });

  it("never let a typed <br> through as HTML, with the setting on", () => {
    // html: false must still escape raw HTML: the only <br> allowed is the
    // one markdown-it emits for a newline.
    pipeline.setHardLineBreaks(true);
    const html = pipeline.render("a <br> b\n<script>alert(1)</script>");
    expect(html).toContain("&lt;br&gt;");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
  });
});

// Turning the setting on re-renders every open tab. That must change only what
// a tab shows: edits left unsaved after switching back to View mode stay.
describe("tabStore.setRendered", () => {
  async function freshStore() {
    vi.resetModules();
    const map = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    (globalThis as any).window = { scrollY: 0 };
    return (await import("../../src/lib/stores/tabs")).tabStore;
  }

  it("replaces the rendered HTML and keeps unsaved edits made before leaving the editor", async () => {
    const store = await freshStore();
    const id = store.addTab("/docs/a.md", "a.md", "v1", "<p>v1</p>");
    store.setEditing(id, true);
    store.updateEditContent(id, "v1 plus my typing");
    store.setEditing(id, false); // back to View mode, still unsaved

    store.setRendered(id, "<p>re-rendered</p>", { title: "x" }, 3);

    const tab = store.getActiveTab()!;
    expect(tab.renderedHtml).toBe("<p>re-rendered</p>");
    expect(tab.frontmatter).toEqual({ title: "x" });
    expect(tab.wordCount).toBe(3);
    expect(tab.editContent).toBe("v1 plus my typing");
    expect(tab.content).toBe("v1");
    expect(tab.dirty).toBe(true);
  });

  it("touches no other tab", async () => {
    const store = await freshStore();
    const a = store.addTab("/docs/a.md", "a.md", "a", "<p>a</p>");
    store.addTab("/docs/b.md", "b.md", "b", "<p>b</p>");
    store.setRendered(a, "<p>A</p>", null, 1);
    const tabs = (await import("svelte/store")).get(store.tabs);
    expect(tabs.find((t) => t.filePath === "/docs/b.md")!.renderedHtml).toBe("<p>b</p>");
  });
});
