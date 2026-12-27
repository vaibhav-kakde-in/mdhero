import { test, expect, type Page } from "@playwright/test";
import { launch, activeTab, typeAtEnd, fake } from "./support/app";

// Ticking off a task by clicking its checkbox in View mode saves the file,
// changing only the character between the brackets.

const A = "/docs/todo.md";
const TODO = "---\ntitle: Todo\n---\n# Todo\n\n- [ ] write tests\n  - [x] read the code\n- [ ] ship it\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

// By the item's own label: a parent item's text includes its children's.
const box = (page: Page, text: string) =>
  page.locator("article.md-content li.task-list-item > label", { hasText: text }).locator("> input");
const writes = (page: Page) => fake.callsTo(page, "write_markdown_file");

test("a click ticks the task off and saves only that change", async ({ page }) => {
  await launch(page, { files: { [A]: TODO }, openAtLaunch: [A] });
  await expect(box(page, "ship it")).toBeEnabled();

  await box(page, "ship it").click();

  await expect(box(page, "ship it")).toBeChecked();
  expect((await fake.files(page))[A]).toBe(TODO.replace("- [ ] ship it", "- [x] ship it"));
  expect(await writes(page)).toHaveLength(1);
  // Saved, so the tab is clean.
  await expect(page.locator(".tab.active .tab-dirty")).toHaveCount(0);

  // A nested task, unchecked again.
  await box(page, "read the code").click();
  await expect(box(page, "read the code")).not.toBeChecked();
  expect((await fake.files(page))[A]).toBe(TODO.replace("- [ ] ship it", "- [x] ship it").replace("[x] read", "[ ] read"));
});

test("a click on the task's text does not tick it", async ({ page }) => {
  await launch(page, { files: { [A]: TODO }, openAtLaunch: [A] });
  await page.locator("article.md-content li.task-list-item > label", { hasText: "ship it" }).getByText("ship it").click();
  await expect(box(page, "ship it")).not.toBeChecked();
  expect(await writes(page)).toHaveLength(0);
});

test("a file changed on disk is reloaded, not overwritten", async ({ page }) => {
  await launch(page, { files: { [A]: TODO }, openAtLaunch: [A] });
  const changed = TODO.replace("# Todo", "# Todo, edited by an agent");
  // Changed under the tab, before the watcher's event arrives.
  await fake.setFile(page, A, changed);

  await box(page, "ship it").click();

  await expect(page.locator("article.md-content h1")).toHaveText("Todo, edited by an agent");
  await expect(page.locator(".toast", { hasText: "changed on disk" })).toBeVisible();
  await expect(page.locator(".toast", { hasText: "changed on disk" })).toHaveClass(/toast-info/);
  await expect(box(page, "ship it")).not.toBeChecked();
  expect(await writes(page)).toHaveLength(0);
  expect((await fake.files(page))[A]).toBe(changed);
});

test("with the setting off, the checkboxes stay read-only", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mdhero-settings", JSON.stringify({ clickableTasks: false })));
  await launch(page, { files: { [A]: TODO }, openAtLaunch: [A] });
  await expect(box(page, "ship it")).toBeDisabled();
});

test("with unsaved edits, a click changes the edits and writes nothing", async ({ page }) => {
  await launch(page, { files: { [A]: TODO }, openAtLaunch: [A] });
  await typeAtEnd(page, "- [ ] typed, not saved\n");
  await page.keyboard.press("ControlOrMeta+KeyE");
  await expect(page.locator("textarea.editor")).toHaveCount(0);

  await box(page, "typed, not saved").click();

  await expect(box(page, "typed, not saved")).toBeChecked();
  expect(await writes(page)).toHaveLength(0);
  await expect(page.locator(".tab.active .tab-dirty")).toHaveCount(1);
  await page.keyboard.press("ControlOrMeta+KeyE");
  await expect(page.locator("textarea.editor")).toHaveValue(TODO + "- [x] typed, not saved\n");
  await expect(activeTab(page)).toContainText("todo.md");
});
