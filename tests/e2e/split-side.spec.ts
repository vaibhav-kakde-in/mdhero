import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// #233: Split mode always put the editor on the left and the preview on the
// right. A setting under Settings → Editor now chooses the preview's side;
// it applies at once, works with side tabs, and is remembered.

const A = "/docs/notes.md";
const NOTES = "# Notes\n\nSome text.\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;

async function enterSplit(page: Page) {
  await page.locator("button", { hasText: /^Split$/ }).click();
  await expect(page.locator("main.split-preview")).toBeVisible();
  await expect(page.locator(".editor-wrap.split")).toBeVisible();
}

async function chooseSide(page: Page, side: "Left" | "Right") {
  await page.keyboard.press("ControlOrMeta+Comma");
  const select = page.locator("label.setting-row", { hasText: "Preview side in Split" }).locator("select");
  await select.selectOption({ label: side });
  await page.locator(".dialog-close").click();
}

/** The preview and the editor each take one half, side by side, without overlapping. */
async function expectHalves(page: Page, previewSide: "left" | "right", startX = 0) {
  const preview = await box(page, "main.split-preview");
  const editor = await box(page, ".editor-wrap.split");
  const [first, second] = previewSide === "left" ? [preview, editor] : [editor, preview];
  expect(Math.abs(first.x - startX)).toBeLessThanOrEqual(2);
  expect(Math.abs(first.x + first.width - second.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(preview.width - editor.width)).toBeLessThanOrEqual(2);
}

test("the preview is on the right by default", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await enterSplit(page);
  await expectHalves(page, "right");
});

test("choosing Left moves the preview at once, and it is remembered", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await enterSplit(page);
  await chooseSide(page, "Left");
  await expectHalves(page, "left");
  await expect(page.locator("main.split-preview")).toContainText("Some text.");

  await page.reload();
  await expect(page.locator(".tab.active .tab-label").first()).toHaveText("notes.md");
  await enterSplit(page);
  await expectHalves(page, "left");

  await chooseSide(page, "Right");
  await expectHalves(page, "right");
});

test("with tabs on the side, both halves share what the tab panel leaves", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("mdhero-settings", JSON.stringify({ tabsPosition: "side", splitPreviewSide: "left" }));
      sessionStorage.setItem("seeded", "1");
    }
  });
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await enterSplit(page);
  const tabsW = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tabs-w")));
  expect(tabsW).toBeGreaterThan(100);
  await expectHalves(page, "left", tabsW);
});
