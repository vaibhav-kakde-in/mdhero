import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// Settings, Paste and About open with the focus still on the page, so Escape
// never reached them until something inside was clicked.

const A = "/docs/notes.md";

test.beforeEach(async ({ page }) => {
  await launch(page, { files: { [A]: "# Notes\n" }, openAtLaunch: [A] });
});

test.afterEach(async ({ page }) => {
  await expect(page.locator(".tab-label", { hasText: "notes.md" })).toHaveCount(1); // never the tab
  expect(await fake.unknown(page)).toEqual([]);
});

const openSettings = (page: Page) => page.keyboard.press("ControlOrMeta+Comma");
const settings = (page: Page) => page.locator(".dialog-backdrop", { hasText: "Behavior" });
const paste = (page: Page) => page.locator(".modal-backdrop");

const dialogs = [
  { name: "Settings", open: openSettings, shown: settings },
  { name: "Paste", open: (page: Page) => page.evaluate(() => (window as any).__mdhero_paste()), shown: paste },
  { name: "About", open: (page: Page) => page.evaluate(() => (window as any).__mdhero_about()), shown: (page: Page) => page.locator(".dialog-backdrop") },
];

for (const { name, open, shown } of dialogs) {
  test(`Escape closes ${name} as soon as it opens, and with the focus inside`, async ({ page }) => {
    await open(page);
    await expect(shown(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await expect(shown(page)).toHaveCount(0);

    await open(page);
    await shown(page).locator("button").first().focus();
    await page.keyboard.press("Escape");
    await expect(shown(page)).toHaveCount(0);
  });
}

test("Escape closes only the dialog in front, so pasted text behind it is kept", async ({ page }) => {
  await page.evaluate(() => (window as any).__mdhero_paste());
  await paste(page).locator("textarea").fill("text I pasted");
  await openSettings(page);
  await expect(settings(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(settings(page)).toHaveCount(0);
  await expect(paste(page).locator("textarea")).toHaveValue("text I pasted");

  await page.keyboard.press("Escape");
  await expect(paste(page)).toHaveCount(0);
});
