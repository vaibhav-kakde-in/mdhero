import { test, expect, type Page } from "@playwright/test";
import { launch, activeTab, fake } from "./support/app";

// The theme picked with the toolbar button or the View menu is remembered
// across a restart (#176). Before, it was held only in memory, so every launch
// went back to following the system: on a dark system, Light never stayed.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\nSome text.\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const themeButton = (page: Page) => page.getByTitle("Toggle theme");
const html = (page: Page) => page.locator("html");

/** Press the toolbar's theme button until it shows `icon` (☀ light, ☾ dark, ◑ system). */
async function pickTheme(page: Page, icon: string) {
  for (let i = 0; i < 3 && (await themeButton(page).textContent())?.trim() !== icon; i++) {
    await themeButton(page).click();
  }
  await expect(themeButton(page)).toHaveText(icon);
}

async function restart(page: Page) {
  await page.reload();
  await expect(activeTab(page)).toHaveText("notes.md");
}

test("Light stays Light after a restart on a dark system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await expect(html(page)).toHaveClass(/\bdark\b/);

  await pickTheme(page, "☀");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);

  await restart(page);
  await expect(themeButton(page)).toHaveText("☀");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

test("Dark stays Dark after a restart on a light system", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  await pickTheme(page, "☾");
  await expect(html(page)).toHaveClass(/\bdark\b/);

  await restart(page);
  await expect(themeButton(page)).toHaveText("☾");
  await expect(html(page)).toHaveClass(/\bdark\b/);
});

test("a theme picked from the View menu is remembered too", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  // System → Light, the way View → Toggle Theme does it.
  await page.evaluate(() => (window as any).__mdhero_toggle_theme());
  await expect(themeButton(page)).toHaveText("☀");

  await restart(page);
  await expect(themeButton(page)).toHaveText("☀");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

test("System is remembered, and still follows the system after a restart", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await pickTheme(page, "☾");
  await pickTheme(page, "◑");

  await restart(page);
  await expect(themeButton(page)).toHaveText("◑");
  await expect(html(page)).not.toHaveClass(/\bdark\b/);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html(page)).toHaveClass(/\bdark\b/);
});
