import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, activeTab } from "./support/app";

// With more tabs than fit, the bar scrolls (sideways at the top, down the panel
// on the side). The active tab must always be in view: a file opened in a new
// tab, and a tab chosen with Cmd+1…9, used to stay off-screen.

const NAMES = Array.from({ length: 15 }, (_, i) => `meeting-notes-2026-12-${String(i + 1).padStart(2, "0")}.md`);
const pathOf = (name: string) => `/notes/${name}`;

async function openFifteen(page: Page, side = false) {
  if (side) {
    await page.addInitScript(() => localStorage.setItem("mdhero-settings", JSON.stringify({ tabsPosition: "side" })));
  }
  await launch(page, {
    files: Object.fromEntries(NAMES.map((name) => [pathOf(name), `# ${name}\n`])),
    openAtLaunch: [pathOf(NAMES[0])],
  });
  for (const name of NAMES.slice(1)) await openPath(page, pathOf(name));
}

/** Whether the bar has more tabs than it shows, so the test means something. */
const overflows = (page: Page) =>
  page.locator(".tabbar").evaluate((bar) => bar.scrollWidth > bar.clientWidth || bar.scrollHeight > bar.clientHeight);

/** Whether the whole of an element is inside the bar's visible box. */
const inView = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const bar = document.querySelector(".tabbar")!.getBoundingClientRect();
    const el = document.querySelector(sel)!.getBoundingClientRect();
    return el.left >= bar.left - 0.5 && el.right <= bar.right + 0.5 && el.top >= bar.top - 0.5 && el.bottom <= bar.bottom + 0.5;
  }, selector);
const activeInView = (page: Page) => inView(page, ".tabbar-files .tab.active");

test("a file opened in a new tab is scrolled into view", async ({ page }) => {
  await openFifteen(page);
  expect(await overflows(page)).toBe(true);
  await expect(activeTab(page)).toHaveText(NAMES[14]);
  await expect.poll(() => activeInView(page)).toBe(true);
});

test("Cmd+1 and Cmd+9 bring the tab they choose into view", async ({ page }) => {
  await openFifteen(page);
  await page.keyboard.press("ControlOrMeta+1");
  await expect(activeTab(page)).toHaveText(NAMES[0]);
  await expect.poll(() => activeInView(page)).toBe(true);
  // Back at the first tab, the row is at its start: the Home tab shows too.
  await expect.poll(() => inView(page, ".tabbar .home-tab")).toBe(true);

  await page.keyboard.press("ControlOrMeta+9");
  await expect(activeTab(page)).toHaveText(NAMES[8]);
  await expect.poll(() => activeInView(page)).toBe(true);
});

test("the active tab stays in view when the window gets narrower", async ({ page }) => {
  await openFifteen(page);
  await page.keyboard.press("ControlOrMeta+9");
  await expect.poll(() => activeInView(page)).toBe(true);
  await page.setViewportSize({ width: 700, height: 800 });
  await expect.poll(() => activeInView(page)).toBe(true);
});

test("on the side, the active tab is scrolled into view too", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  await openFifteen(page, true);
  expect(await overflows(page)).toBe(true);
  await expect.poll(() => activeInView(page)).toBe(true);

  await page.keyboard.press("ControlOrMeta+1");
  await expect(activeTab(page)).toHaveText(NAMES[0]);
  await expect.poll(() => activeInView(page)).toBe(true);
  await expect.poll(() => inView(page, ".tabbar .home-tab")).toBe(true);
});
