import { test, expect, type Page } from "@playwright/test";
import { launch, activeTab, typeAtEnd, fake } from "./support/app";

// #177: another program (an AI agent, an editor) changes the open file. In
// View mode the page follows. In Edit and Split it didn't: the editor kept the
// old text and the tab was marked as changed, though nothing had been typed.
// With unsaved edits the edits must still win, and the tab says the file
// changed on disk (#97).

const A = "/docs/notes.md";
const V1 = "# Notes\n\nfirst version\n";
const V2 = "# Notes\n\nsecond version, written by an agent\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const editor = (page: Page) => page.locator("textarea.editor");
const tabMark = (page: Page) => page.locator(".tab.active .tab-dirty, .tab.active .tab-disk");

/** Write `content` to the file and send the watcher's event for it. */
async function changeOnDisk(page: Page, content: string) {
  await fake.setFile(page, A, content);
  await fake.emit(page, "file-changed", { path: A });
}

async function enterEditWithCursorInside(page: Page) {
  await page.keyboard.press("ControlOrMeta+KeyE");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  // Put the caret on "first" so a reload can be checked for not jumping.
  await editor(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(11, 11));
}

test("Edit mode with nothing unsaved shows the new text, and the tab stays clean", async ({ page }) => {
  await launch(page, { files: { [A]: V1 }, openAtLaunch: [A] });
  await enterEditWithCursorInside(page);

  await changeOnDisk(page, V2);

  await expect(editor(page)).toHaveValue(V2);
  await expect(tabMark(page)).toHaveCount(0);
  await expect(activeTab(page)).toHaveText("notes.md");
  // The caret stayed where it was instead of jumping to the end.
  expect(await editor(page).evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(11);
});

test("Split mode updates both the editor and the preview", async ({ page }) => {
  await launch(page, { files: { [A]: V1 }, openAtLaunch: [A] });
  await page.locator("button", { hasText: /^Split$/ }).click();
  await expect(editor(page)).toBeVisible();
  await editor(page).click();

  await changeOnDisk(page, V2);

  await expect(editor(page)).toHaveValue(V2);
  await expect(page.locator("main.split-preview")).toContainText("second version, written by an agent");
  await expect(tabMark(page)).toHaveCount(0);
});

test("unsaved edits are kept, and the tab says the file changed on disk", async ({ page }) => {
  await launch(page, { files: { [A]: V1 }, openAtLaunch: [A] });
  await typeAtEnd(page, "my own line");
  // Typing registers: the editor keeps it and the tab is marked unsaved.
  await expect(editor(page)).toHaveValue(V1 + "my own line");
  await expect(page.locator(".tab.active .tab-dirty")).toHaveCount(1);

  await changeOnDisk(page, V2);

  await expect(page.locator(".tab.active .tab-disk")).toHaveCount(1);
  await expect(editor(page)).toHaveValue(V1 + "my own line");
});

test("View mode follows the file, as before", async ({ page }) => {
  await launch(page, { files: { [A]: V1 }, openAtLaunch: [A] });
  await changeOnDisk(page, V2);
  await expect(page.locator("article.md-content").first()).toContainText("second version, written by an agent");
  await expect(tabMark(page)).toHaveCount(0);
});

test("typing right after a reload goes into the new text", async ({ page }) => {
  await launch(page, { files: { [A]: V1 }, openAtLaunch: [A] });
  await enterEditWithCursorInside(page);
  await changeOnDisk(page, V2);
  await expect(editor(page)).toHaveValue(V2);

  await editor(page).evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.keyboard.type("mine");
  await expect(editor(page)).toHaveValue(V2 + "mine");
  await expect(page.locator(".tab.active .tab-dirty")).toHaveCount(1);
  // One undo takes back the typing, not the reload.
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(editor(page)).toHaveValue(V2);
});
