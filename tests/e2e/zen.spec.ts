import { test, expect, type Page } from "@playwright/test";
import { launch, activeTab, fake } from "./support/app";

// Zen mode shows only the document (#216). It could only be reached with
// Cmd/Ctrl+Shift+F and was forgotten on restart. It is now in Settings and the
// View menu, and stays on until it is turned off.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\n## Part\n\nSome text.\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const toolbar = (page: Page) => page.locator("header");
const zenSwitch = (page: Page) =>
  page.locator("label.setting-row", { hasText: "Zen mode" }).locator("input");

async function restart(page: Page) {
  await page.reload();
  await expect(page.locator("article.md-content").first()).toContainText("Some text.");
}

test("the shortcut turns it on, it survives a restart, and Esc turns it off for good", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await expect(toolbar(page)).toHaveCount(1);

  await page.keyboard.press("ControlOrMeta+Shift+KeyF");
  await expect(toolbar(page)).toHaveCount(0);

  await restart(page);
  await expect(toolbar(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(toolbar(page)).toHaveCount(1);
  await expect(activeTab(page)).toHaveText("notes.md"); // Esc left zen, it didn't close the tab

  await restart(page);
  await expect(toolbar(page)).toHaveCount(1);
});

test("Settings has a Zen mode switch that follows and sets it", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  await page.keyboard.press("ControlOrMeta+Comma");
  await expect(zenSwitch(page)).not.toBeChecked();
  await zenSwitch(page).check();
  await expect(toolbar(page)).toHaveCount(0);
  await page.locator(".dialog-close").click();

  await restart(page);
  await expect(toolbar(page)).toHaveCount(0);

  await page.keyboard.press("ControlOrMeta+Comma");
  await expect(zenSwitch(page)).toBeChecked();
  await zenSwitch(page).uncheck();
  await expect(toolbar(page)).toHaveCount(1);
});

test("View → Zen Mode toggles it and it is remembered", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  // What the native View menu item calls (lib.rs).
  await page.evaluate(() => (window as any).__mdhero_zen());
  await expect(toolbar(page)).toHaveCount(0);

  await restart(page);
  await expect(toolbar(page)).toHaveCount(0);

  await page.evaluate(() => (window as any).__mdhero_zen());
  await expect(toolbar(page)).toHaveCount(1);
});
