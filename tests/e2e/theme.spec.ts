import { test, expect, type Page } from "@playwright/test";
import { launch, activeTab, fake } from "./support/app";

// The theme picked in Settings or the View menu is remembered across a
// restart (#176). Before, it was held only in memory, so every launch went
// back to following the system: on a dark system, Light never stayed.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\nSome text.\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const html = (page: Page) => page.locator("html");
const themeSelect = (page: Page) =>
  page.locator(".setting-row", { hasText: "Theme" }).locator("select");

async function openSettings(page: Page) {
  await page.keyboard.press("ControlOrMeta+Comma");
  await expect(themeSelect(page)).toBeVisible();
}

async function pickTheme(page: Page, mode: "system" | "light" | "dark") {
  await openSettings(page);
  await themeSelect(page).selectOption(mode);
  await page.locator(".dialog-close").click();
}

async function expectTheme(page: Page, mode: string) {
  await openSettings(page);
  await expect(themeSelect(page)).toHaveValue(mode);
  await page.locator(".dialog-close").click();
}

async function restart(page: Page) {
  await page.reload();
  await expect(activeTab(page)).toHaveText("notes.md");
}

test("Light stays Light after a restart on a dark system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await expect(html(page)).toHaveClass(/\bdark\b/);

  await pickTheme(page, "light");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);

  await restart(page);
  await expectTheme(page, "light");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

test("Dark stays Dark after a restart on a light system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  await pickTheme(page, "dark");
  await expect(html(page)).toHaveClass(/\bdark\b/);

  await restart(page);
  await expectTheme(page, "dark");
  await expect(html(page)).toHaveClass(/\bdark\b/);
});

test("a theme picked from the View menu is remembered too", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  // System → Light, the way View → Toggle Theme does it.
  await page.evaluate(() => (window as any).__mdhero_toggle_theme());
  await expect(html(page)).not.toHaveClass(/\bdark\b/);

  await restart(page);
  await expectTheme(page, "light");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

// Cmd+Shift+T is View → Toggle Theme (menu.rs). The page's own Cmd+T (new
// document) didn't check Shift, and with Cmd held macOS WebKit reports the key
// as "t", so it opened an untitled tab and swallowed the key before the menu
// saw it. The menu itself is native and outside the browser; what the page can
// be held to is leaving Cmd+Shift+T alone.
const fileTabs = (page: Page) => page.locator(".tabbar-files .tab[data-index]");

/** Send Cmd+Shift+T exactly as macOS WebKit delivers it: key "t", not "T". */
async function cmdShiftT(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const e = new KeyboardEvent("keydown", {
      key: "t", code: "KeyT", metaKey: true, shiftKey: true, bubbles: true, cancelable: true,
    });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
}

test("Cmd+Shift+T is left to the View menu, not taken as Cmd+T", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await expect(fileTabs(page)).toHaveCount(1);

  expect(await cmdShiftT(page)).toBe(false);
  await page.keyboard.press("Meta+Shift+KeyT");
  await page.waitForTimeout(300);
  await expect(fileTabs(page)).toHaveCount(1);
  await expect(activeTab(page)).toHaveText("notes.md");

  // Plain Cmd+T still opens a new document.
  await page.keyboard.press("Meta+KeyT");
  await expect(fileTabs(page)).toHaveCount(2);
});

test("System is remembered, and still follows the system after a restart", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await pickTheme(page, "dark");
  await pickTheme(page, "system");

  await restart(page);
  await expectTheme(page, "system");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html(page)).toHaveClass(/\bdark\b/);
});
