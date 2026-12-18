import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// #152: Tauri's window.print() prints with no page margins on macOS, so there
// the app prints through its own command. Elsewhere window.print() is right.

const A = "/docs/a.md";

async function start(page: Page, platform: string) {
  await page.addInitScript((p) => {
    Object.defineProperty(navigator, "platform", { get: () => p });
    (window as any).__prints = 0;
    window.print = () => void (window as any).__prints++;
  }, platform);
  await launch(page, { files: { [A]: "# A\n\nText.\n" }, openAtLaunch: [A] });
}

const printed = async (page: Page) => ({
  command: (await fake.callsTo(page, "print_page")).length,
  windowPrint: await page.evaluate(() => (window as any).__prints as number),
});

const ways = {
  "the shortcut": (page: Page) => page.keyboard.press("ControlOrMeta+KeyP"),
  "the toolbar button": (page: Page) => page.getByTitle(/PDF/).click(),
};

for (const [way, print] of Object.entries(ways)) {
  test(`${way} prints with margins on macOS`, async ({ page }) => {
    await start(page, "MacIntel");
    await print(page);
    await expect.poll(() => printed(page)).toEqual({ command: 1, windowPrint: 0 });
    expect(await fake.unknown(page)).toEqual([]);
  });

  test(`${way} uses the web view's own printing on Windows and Linux`, async ({ page }) => {
    await start(page, "Win32");
    await print(page);
    await expect.poll(() => printed(page)).toEqual({ command: 0, windowPrint: 1 });
    expect(await fake.unknown(page)).toEqual([]);
  });
}

test("a printed document starts at the top of the page", async ({ page }) => {
  await start(page, "MacIntel");
  await page.emulateMedia({ media: "print" });
  await expect
    .poll(() => page.locator("article h1").evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY)))
    .toBe(0);
});

test("print drops the room left for the side tabs", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("mdhero-settings", JSON.stringify({ tabsPosition: "side" })));
  await start(page, "MacIntel");
  const left = () => page.locator("article").evaluate((el) => Math.round(el.getBoundingClientRect().left));
  expect(await left()).toBeGreaterThan(100);

  await page.emulateMedia({ media: "print" });
  await expect.poll(left).toBe(0);
});
