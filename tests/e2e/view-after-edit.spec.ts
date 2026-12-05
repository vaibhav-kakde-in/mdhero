import { test, expect, type Page } from "@playwright/test";
import { launch, typeAtEnd, activeTab, fake } from "./support/app";

// Leaving Edit mode re-renders the View from the editor's text, so it shows
// unsaved changes. That re-render only ran while the tab was dirty: when the
// edits went back to exactly what is on disk (typing then deleting, undo, or a
// formatting shortcut pressed twice), the tab was clean again and the View
// kept showing the last unsaved render.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\nplain text\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const article = (page: Page) => page.locator("article.md-content").first();

async function toView(page: Page) {
  await page.keyboard.press("ControlOrMeta+KeyE");
  await expect(page.locator("textarea.editor")).toHaveCount(0);
}

test("View follows edits that go back to the saved text", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  // An unsaved change shows in the View.
  await typeAtEnd(page, " EXTRA");
  await toView(page);
  await expect(article(page)).toContainText("plain text EXTRA");
  await expect(activeTab(page)).not.toHaveText("notes.md");

  // Delete it again: the text matches the file, so the tab is clean.
  await page.keyboard.press("ControlOrMeta+KeyE");
  const editor = page.locator("textarea.editor");
  await expect(editor).toBeVisible();
  await editor.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
  // typeAtEnd typed after the file's final newline, so delete from the end.
  for (let i = 0; i < " EXTRA".length; i++) await page.keyboard.press("Backspace");
  await expect(editor).toHaveValue(NOTES);
  await toView(page);

  await expect(activeTab(page)).toHaveText("notes.md");
  await expect(article(page)).not.toContainText("EXTRA");
  await expect(article(page)).toContainText("plain text");
});

test("View follows an undo back to the saved text", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  await typeAtEnd(page, "EXTRA");
  await toView(page);
  await expect(article(page)).toContainText("EXTRA");

  await page.keyboard.press("ControlOrMeta+KeyE");
  const editor = page.locator("textarea.editor");
  await expect(editor).toBeVisible();
  await editor.focus();
  await page.keyboard.press("ControlOrMeta+KeyZ");
  await expect(editor).toHaveValue(NOTES);
  await toView(page);

  await expect(activeTab(page)).toHaveText("notes.md");
  await expect(article(page)).not.toContainText("EXTRA");
});
