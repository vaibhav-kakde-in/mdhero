import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// #220: each paragraph picks its direction from its first letters, so a
// Persian note that starts with an English word reads left-to-right. The Aa
// panel now sets the direction for the whole document.

const A = "/docs/note.md";
const DOC = "# Note\n\nHello سلام، این یک یادداشت فارسی است.\n\n```\ncode stays left to right\n```\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const directionOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => getComputedStyle(el).direction);
const paragraph = "article.md-content p";
const code = "article.md-content pre";

async function chooseDirection(page: Page, label: "Auto" | "RTL" | "LTR") {
  await page.getByTitle("Reading preferences (Aa)").click();
  await page.locator(".rc-group", { hasText: "Text direction" }).locator("button", { hasText: label }).click();
  await page.getByTitle("Reading preferences (Aa)").click();
}

test("Auto keeps today's per-paragraph direction", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  expect(await directionOf(page, paragraph)).toBe("ltr"); // starts with an English word
});

test("RTL turns such a paragraph right-to-left, leaves code alone, and is remembered", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await chooseDirection(page, "RTL");
  expect(await directionOf(page, paragraph)).toBe("rtl");
  expect(await directionOf(page, code)).toBe("ltr");

  await page.reload();
  await expect(page.locator(paragraph).first()).toBeVisible();
  expect(await directionOf(page, paragraph)).toBe("rtl");

  await chooseDirection(page, "Auto");
  expect(await directionOf(page, paragraph)).toBe("ltr");
});

test("LTR turns an RTL paragraph left-to-right", async ({ page }) => {
  await launch(page, { files: { [A]: "# Note\n\nسلام، این متن فارسی است.\n" }, openAtLaunch: [A] });
  expect(await directionOf(page, paragraph)).toBe("rtl");
  await chooseDirection(page, "LTR");
  expect(await directionOf(page, paragraph)).toBe("ltr");
});
