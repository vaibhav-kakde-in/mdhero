import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// Right-clicking a blank area must not open the webview's browser menu on
// macOS and Linux. Windows is the exception: #138 adds Show Menu Bar to that
// menu when the menu bar is hidden, so it has to keep working there.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\nSome text.\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

async function launchAs(page: Page, platform: string) {
  await page.addInitScript((p) => {
    Object.defineProperty(navigator, "platform", { get: () => p, configurable: true });
  }, platform);
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
}

/** Dispatch a right-click on `selector`; true when the default was prevented. */
function rightClickPrevented(page: Page, selector: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`no element matches ${sel}`);
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
    });
    return !el.dispatchEvent(event);
  }, selector);
}

for (const [name, platform] of [
  ["macOS", "MacIntel"],
  ["Linux", "Linux x86_64"],
] as const) {
  test(`a right-click on a blank area is prevented on ${name}`, async ({ page }) => {
    await launchAs(page, platform);
    expect(await rightClickPrevented(page, ".doc-area")).toBe(true);
  });
}

test("a right-click on a blank area is left to the webview on Windows", async ({ page }) => {
  await launchAs(page, "Win32");
  expect(await rightClickPrevented(page, ".doc-area")).toBe(false);
});

test("a right-click in an editable field keeps its native menu", async ({ page }) => {
  await launchAs(page, "MacIntel");
  await page.keyboard.press("ControlOrMeta+KeyE");
  const editor = page.locator("textarea.editor");
  await expect(editor).toBeVisible();
  expect(await rightClickPrevented(page, "textarea.editor")).toBe(false);
});
