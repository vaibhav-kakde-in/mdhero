import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// #260: in a narrow window the View/Split/Edit switcher covered the buttons on
// both sides. Every toolbar button must stay whole and uncovered at any width
// the window allows (400px and up), in every language: German and French
// labels are the widest.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\nSome text.\n\n" + "Line.\n\n".repeat(80);
const WIDTHS = [400, 460, 520, 541, 560, 580, 600, 641, 660, 700, 721, 760, 801, 830, 861, 900, 961, 1000, 1280];

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** Buttons that are covered by another, cut off by their group, or off-screen. */
const hiddenButtons = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector("header.toolbar")!;
    const left = bar.querySelector(".toolbar-left")!.getBoundingClientRect();
    const buttons = [...bar.querySelectorAll<HTMLElement>("button")].filter((b) => b.offsetParent !== null);
    const name = (b: HTMLElement) => b.textContent!.trim() || b.title;
    const bad: string[] = [];
    buttons.forEach((b, i) => {
      const r = b.getBoundingClientRect();
      if (r.left < -0.5 || r.right > innerWidth + 0.5) bad.push(`${name(b)} is off-screen`);
      if (b.closest(".toolbar-left") && r.right > left.right + 0.5) bad.push(`${name(b)} is cut off`);
      for (const other of buttons.slice(i + 1)) {
        const o = other.getBoundingClientRect();
        const x = Math.min(r.right, o.right) - Math.max(r.left, o.left);
        const y = Math.min(r.bottom, o.bottom) - Math.max(r.top, o.top);
        if (x > 0.5 && y > 0.5) bad.push(`${name(b)} and ${name(other)} overlap`);
      }
    });
    return bad;
  });

for (const locale of ["en", "de", "es", "fr", "zh-CN"]) {
  test(`${locale}: every toolbar button stays whole at every width`, async ({ page }) => {
    await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
    await page.evaluate((l) => localStorage.setItem("mdhero_locale", l), locale);
    await page.reload();
    await expect(page.locator("article h1")).toBeVisible();

    const problems: Record<number, string[]> = {};
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 600 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const bad = await hiddenButtons(page);
      if (bad.length) problems[width] = bad;
    }
    expect(problems).toEqual({});
  });
}

test("the tab row and the editor sit under a toolbar that wrapped to two rows", async ({ page }) => {
  await page.setViewportSize({ width: 420, height: 600 });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  const edges = () =>
    page.evaluate(() => {
      const box = (s: string) => document.querySelector(s)?.getBoundingClientRect();
      return { toolbar: Math.round(box("header.toolbar")!.bottom), tabs: Math.round(box(".tabbar")!.top), tabsEnd: Math.round(box(".tabbar")!.bottom), editor: Math.round(box(".editor-wrap")?.top ?? -1) };
    });

  await page.keyboard.press("ControlOrMeta+KeyE");
  await expect(page.locator("textarea.editor")).toBeVisible();
  await expect.poll(async () => (await edges()).toolbar).toBeGreaterThan(60); // two rows
  const e = await edges();
  expect(e.tabs).toBe(e.toolbar);
  expect(e.editor).toBe(e.tabsEnd);
});

test("what a narrow toolbar hides is in the More menu", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 600 });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await page.getByRole("button", { name: "More", exact: true }).click();
  const menu = page.locator(".more-dropdown");
  for (const item of ["Open URL", "Reading preferences (Aa)", "Export PDF", "Copy as Markdown"]) {
    await expect(menu.getByText(item)).toBeVisible();
  }
  // Widening past the breakpoint closes it, with the backdrop that blocks clicks.
  await page.setViewportSize({ width: 1100, height: 600 });
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".fixed.inset-0")).toHaveCount(0);
});
