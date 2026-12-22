import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// With "close on Escape" on (the default), Escape closed the tab while a
// toolbar menu was open, and left the menu there. It closes the menu now, and
// what Escape does everywhere else stays the same.

const A = "/docs/notes.md";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const NOTES = `# Notes\n\nSome text.\n\n![dot](${PNG})\n`;
const DECK = "/docs/deck.md";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const tab = (page: Page) => page.locator(".tab-label", { hasText: ".md" });

const menus = [
  { name: "More", width: 900, button: "More", open: ".more-dropdown" },
  { name: "Copy", width: 1280, button: "Copy content", open: ".dropdown" },
  { name: "Aa", width: 1280, button: "Reading preferences (Aa)", open: ".rc-panel" },
];

for (const { name, width, button, open } of menus) {
  test(`Escape closes the ${name} menu, and only then the tab`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
    await page.getByTitle(button, { exact: true }).click();
    await expect(page.locator(open)).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(page.locator(open)).toHaveCount(0);
    await expect(tab(page)).toHaveCount(1);

    await page.keyboard.press("Escape");
    await expect(tab(page)).toHaveCount(0);
  });
}

test("Escape still leaves zen mode, the search bar and the lightbox without closing the tab", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  await page.keyboard.press("ControlOrMeta+Shift+KeyF");
  await expect(page.locator("header.toolbar")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator("header.toolbar")).toHaveCount(1);

  await page.evaluate(() => (window as any).__mdhero_find());
  await expect(page.locator(".search-bar input")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".search-bar")).toHaveCount(0);

  await page.locator("article img").click();
  const lightbox = page.locator(".lightbox");
  await expect(lightbox).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(lightbox).toHaveCount(0);

  await expect(tab(page)).toHaveCount(1);
});

test("Escape still leaves the slides and keeps the tab", async ({ page }) => {
  await launch(page, { files: { [DECK]: "---\nmarp: true\n---\n\n# One\n\n---\n\n# Two\n" }, openAtLaunch: [DECK] });
  const slides = page.locator(".present-root"); // a Marp file opens as slides
  await expect(slides).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(slides).toHaveCount(0);
  await expect(tab(page)).toHaveCount(1);
});
