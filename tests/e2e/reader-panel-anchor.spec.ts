import { test, expect, type Page } from "@playwright/test";
import { launch } from "./support/app";

// The reading preferences (Aa) panel and its arrow sat at fixed offsets from
// the window's right edge, so the arrow pointed at Export PDF, 217px from Aa.
// They now point at the button that opened the panel: Aa, or More at the
// widths where Aa is in that menu.

const A = "/docs/notes.md";

/** Centre x of the arrow, and of the given button; and whether the panel fits the window. */
const geometry = (page: Page, button: string) =>
  page.evaluate((title) => {
    const arrow = document.querySelector(".rc-arrow")!.getBoundingClientRect();
    const panel = document.querySelector(".rc-panel")!.getBoundingClientRect();
    const opener = document.querySelector(`button[title="${title}"]`)!.getBoundingClientRect();
    return {
      arrow: arrow.left + arrow.width / 2,
      button: opener.left + opener.width / 2,
      inside: panel.left >= 0 && panel.right <= window.innerWidth,
    };
  }, button);

test("opened from Aa, the panel's arrow points at Aa", async ({ page }) => {
  await launch(page, { files: { [A]: "# Notes\n\nText.\n" }, openAtLaunch: [A] });
  await page.getByTitle("Reading preferences (Aa)", { exact: true }).click();
  await expect(page.locator(".rc-panel")).toBeVisible();
  const g = await geometry(page, "Reading preferences (Aa)");
  expect(Math.abs(g.arrow - g.button)).toBeLessThan(2);
  expect(g.inside).toBe(true);
});

test("opened from the More menu, the arrow points at More", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 600 });
  await launch(page, { files: { [A]: "# Notes\n\nText.\n" }, openAtLaunch: [A] });
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.locator(".more-dropdown").getByText("Reading preferences (Aa)").click();
  await expect(page.locator(".rc-panel")).toBeVisible();
  const g = await geometry(page, "More");
  expect(Math.abs(g.arrow - g.button)).toBeLessThan(2);
  expect(g.inside).toBe(true);
});
