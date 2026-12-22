import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// The document leaves a left margin the width of the table of contents while
// the ToC is open (#123). The sidebar itself is hidden in zen mode and in
// print, but the margin stayed, so the page kept a blank strip where no
// sidebar was.

const A = "/docs/plan.md";
const DOC = "# Plan\n\n## One\n\nFirst.\n\n## Two\n\nSecond.\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const content = (page: Page) => page.locator("main.content-main").first();
const leftPadding = (page: Page) =>
  content(page).evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft));

async function openToc(page: Page) {
  await page.getByTitle("Table of Contents", { exact: true }).click();
  await expect(page.locator(".toc-sidebar")).toBeVisible();
  // The margin animates in; wait for it to settle.
  await expect.poll(() => leftPadding(page)).toBeGreaterThan(150);
}

test("the margin follows the open ToC", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  const closed = await leftPadding(page);
  await openToc(page);
  expect(await leftPadding(page)).toBeGreaterThan(closed + 100);
});

test("zen mode hides the sidebar and drops its margin", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await openToc(page);

  await page.evaluate(() => (window as any).__mdhero_zen());
  await expect(page.locator(".toc-sidebar")).toHaveCount(0);
  await expect.poll(() => leftPadding(page)).toBeLessThan(100);

  // Leaving zen brings both back: the choice to keep the ToC open survives.
  await page.evaluate(() => (window as any).__mdhero_zen());
  await expect(page.locator(".toc-sidebar")).toBeVisible();
  await expect.poll(() => leftPadding(page)).toBeGreaterThan(150);
});

test("print drops the margin of the hidden sidebar", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await openToc(page);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".toc-sidebar")).toBeHidden();
  await expect.poll(() => leftPadding(page)).toBeLessThan(100);
});
