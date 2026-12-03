import { test, expect } from "@playwright/test";
import { launch, openPath, activeTab, typeAtEnd, saveAs, collectAlerts, fake } from "./support/app";

// File → Save As… (#164), driven through the real frontend. These are the
// manual smoke steps for the parts that live in the web view; the native menu,
// the macOS dialog and the real file watcher stay in the manual smoke.

const A = "/docs/a.md";
const B = "/docs/b.md";
const ORIGINAL = "# Original\n\nThe first file.\n";

test.afterEach(async ({ page }) => {
  // Any backend command the fake doesn't know would have been answered with
  // null; fail rather than let a test pass on a silent stub.
  expect(await fake.unknown(page)).toEqual([]);
});

test("writes the edits to the new file, moves the tab there and leaves the old file alone", async ({ page }) => {
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [B] });
  await typeAtEnd(page, "\nAn edit.");
  await expect(activeTab(page)).toHaveText(/•\s*a\.md/); // unsaved marker

  await saveAs(page);

  await expect(activeTab(page)).toHaveText("b.md"); // renamed, no marker
  const files = await fake.files(page);
  expect(files[B]).toBe(ORIGINAL + "\nAn edit.");
  expect(files[A]).toBe(ORIGINAL);
  const titles = await fake.callsTo(page, "plugin:window|set_title");
  expect(titles.at(-1)?.value).toBe("b.md — MDHero");
  expect(await fake.watched(page)).toEqual([B]);
});

test("follows changes to the new file on disk", async ({ page }) => {
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [B] });
  await saveAs(page);
  await expect(activeTab(page)).toHaveText("b.md");

  // Our own write is ignored for 1.5 s (watcher.ts); wait it out, as a
  // person would, then change the file "from outside".
  await page.waitForTimeout(1_700);
  await fake.setFile(page, B, ORIGINAL + "\nAdded from outside.\n");
  await fake.emit(page, "file-changed", { path: B });

  await expect(page.getByText("Added from outside.")).toBeVisible();
  await expect(activeTab(page)).toHaveText("b.md");
});

test("refuses a name without a text extension and writes nothing", async ({ page }) => {
  const alerts = collectAlerts(page);
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: ["/docs/notes"] });

  await saveAs(page);

  await expect.poll(() => alerts).toEqual([
    'MDHero can only save Markdown or text files. Add .md to the end of "notes" and try again.',
  ]);
  expect(await fake.callsTo(page, "write_markdown_file")).toEqual([]);
  await expect(activeTab(page)).toHaveText("a.md");
});

test("refuses a file that another tab has open", async ({ page }) => {
  const alerts = collectAlerts(page);
  await launch(page, { files: { [A]: ORIGINAL, [B]: "# B\n" }, openAtLaunch: [A], saveAnswers: [A] });
  await openPath(page, B);

  await saveAs(page);

  await expect.poll(() => alerts).toEqual([
    '"a.md" is already open in another tab. Close that tab first, or choose a different name.',
  ]);
  expect(await fake.callsTo(page, "write_markdown_file")).toEqual([]);
  await expect(activeTab(page)).toHaveText("b.md");
});

test("cancelling changes nothing", async ({ page }) => {
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [null] });
  await typeAtEnd(page, "\nAn edit.");

  await saveAs(page);

  await expect.poll(() => fake.callsTo(page, "plugin:dialog|save")).toHaveLength(1);
  expect(await fake.callsTo(page, "write_markdown_file")).toEqual([]);
  await expect(activeTab(page)).toHaveText(/•\s*a\.md/); // still unsaved
});

test("picking the tab's own file is a plain save", async ({ page }) => {
  const alerts = collectAlerts(page);
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [A] });
  await typeAtEnd(page, "\nAn edit.");

  await saveAs(page);

  await expect(activeTab(page)).toHaveText("a.md");
  expect((await fake.files(page))[A]).toBe(ORIGINAL + "\nAn edit.");
  expect(alerts).toEqual([]);
});

test("offers the file's own path, and Untitled.md for a new document", async ({ page }) => {
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [null, "/docs/new.md"] });

  await saveAs(page);
  await expect.poll(() => fake.callsTo(page, "plugin:dialog|save")).toHaveLength(1);

  await page.keyboard.press("ControlOrMeta+KeyT");
  await expect(activeTab(page)).toHaveText(/Untitled/);
  await page.keyboard.type("Fresh text");
  await saveAs(page);

  const dialogs = await fake.callsTo(page, "plugin:dialog|save");
  expect(dialogs.map((d) => d.options.defaultPath)).toEqual([A, "Untitled.md"]);
  await expect(activeTab(page)).toHaveText("new.md");
  expect((await fake.files(page))["/docs/new.md"]).toBe("Fresh text");
});

test("one keystroke opens one dialog", async ({ page }) => {
  await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [B] });

  await saveAs(page);
  await expect(activeTab(page)).toHaveText("b.md");

  expect(await fake.callsTo(page, "plugin:dialog|save")).toHaveLength(1);
  expect(await fake.callsTo(page, "write_markdown_file")).toHaveLength(1);
});

test("does nothing on the home tab", async ({ page }) => {
  await launch(page, {});

  await saveAs(page);
  await page.waitForTimeout(300);

  expect(await fake.callsTo(page, "plugin:dialog|save")).toEqual([]);
});

test("relative images follow the file to its new folder", async ({ page }) => {
  const doc = "# Pictures\n\n![logo](pic.png)\n";
  await launch(page, { files: { [A]: doc }, openAtLaunch: [A], saveAnswers: ["/docs/other/c.md"] });

  await saveAs(page);
  await expect(activeTab(page)).toHaveText("c.md");

  const allowed = await fake.callsTo(page, "allow_assets");
  expect(allowed.at(-1)).toMatchObject({ documentPath: "/docs/other/c.md", paths: ["/docs/other/pic.png"] });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`looks right after Save As (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await launch(page, { files: { [A]: ORIGINAL }, openAtLaunch: [A], saveAnswers: [B] });

    await saveAs(page);
    await expect(activeTab(page)).toHaveText("b.md");

    await expect(page).toHaveScreenshot(`save-as-${colorScheme}.png`);
  });
}
