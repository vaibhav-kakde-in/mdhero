import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, fake } from "./support/app";

// The contents panel highlights the heading being read, and the toolbar shows
// it. Only the scroll observer set it, when a heading crossed its band, and
// nothing reset it when the document changed: after switching tabs the
// highlight and the toolbar's heading went blank until a heading happened to
// cross the band again.

const A = "/docs/plan.md";
const B = "/docs/other.md";
const para = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `Paragraph ${from + i} of ordinary text.\n\n`).join("");
const LONG = `# Plan\n\n## One\n\n${para(40)}## Two\n\n${para(80, 41)}## Three\n\n${para(10, 121)}`;
/** Opens with no heading near the top: an intro first, as a long frontmatter bar does. */
const OTHER = `---\ntitle: Other notes\nstatus: Draft\n---\n\n${para(12)}# Other\n\nShort.\n\n## Alpha\n\nText.\n`;

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const highlighted = (page: Page) => page.locator(".toc-sidebar .toc-item.active");
const toolbarHeading = (page: Page) => page.locator(".current-heading");

async function openToc(page: Page) {
  await page.getByTitle("Table of Contents", { exact: true }).click();
  await expect(page.locator(".toc-sidebar")).toBeVisible();
}

/** Scroll so that the reader is in the middle of a section, with no heading near the top. */
async function readInsideTwo(page: Page) {
  await page.evaluate(() => {
    const two = [...document.querySelectorAll("article h2")].find((h) => h.textContent === "Two")!;
    window.scrollTo(0, two.getBoundingClientRect().top + window.scrollY + 900);
  });
}

test("back on a tab read halfway, the heading being read is highlighted and in the toolbar", async ({ page }) => {
  await launch(page, { files: { [A]: LONG, [B]: OTHER }, openAtLaunch: [A] });
  await openToc(page);
  await readInsideTwo(page);

  await openPath(page, B);
  await page.keyboard.press("ControlOrMeta+1");

  await expect(highlighted(page)).toHaveText("Two");
  await expect(toolbarHeading(page)).toHaveText("Two");
});

test("a document opened at the top highlights its first heading", async ({ page }) => {
  await launch(page, { files: { [A]: LONG, [B]: OTHER }, openAtLaunch: [A] });
  await openToc(page);
  await readInsideTwo(page);

  await openPath(page, B);
  await expect(highlighted(page)).toHaveText("Other");
  await expect(toolbarHeading(page)).toHaveText("Other");
});
