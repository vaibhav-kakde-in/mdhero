import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// The Aa panel's sliders (#213). Text size went 14–24 while the zoom keys go
// 10–32, so after Cmd+= past 24 the slider couldn't show the real size and
// dragging it snapped the text back. Line spacing went only 1.4–2.0.

const A = "/docs/notes.md";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

async function openReaderPanel(page: Page) {
  await page.getByTitle("Reading preferences (Aa)").click();
  await expect(page.locator("input.rc-range").first()).toBeVisible();
}
const sizeSlider = (page: Page) => page.locator("input.rc-range").nth(0);
const spacingSlider = (page: Page) => page.locator("input.rc-range").nth(1);

test("text size covers the zoom keys' whole range, 10 to 32", async ({ page }) => {
  await launch(page, { files: { [A]: "# Notes\n\nText.\n" }, openAtLaunch: [A] });
  await openReaderPanel(page);
  await expect(sizeSlider(page)).toHaveAttribute("min", "10");
  await expect(sizeSlider(page)).toHaveAttribute("max", "32");

  // Zoom past the old 24 limit: the slider follows instead of pinning at 24.
  for (let i = 0; i < 12; i++) await page.keyboard.press("ControlOrMeta+Equal");
  await expect(sizeSlider(page)).toHaveValue("29");
});

test("line spacing goes from 1.0 to 3.0", async ({ page }) => {
  await launch(page, { files: { [A]: "# Notes\n\nText.\n" }, openAtLaunch: [A] });
  await openReaderPanel(page);
  await expect(spacingSlider(page)).toHaveAttribute("min", "1");
  await expect(spacingSlider(page)).toHaveAttribute("max", "3");

  await spacingSlider(page).fill("1");
  await expect(page.locator(".rc-value").nth(1)).toHaveText("1.0");
  await spacingSlider(page).fill("3");
  await expect(page.locator(".rc-value").nth(1)).toHaveText("3.0");
});
