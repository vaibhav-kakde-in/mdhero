import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// An in-page link (`[text](#heading)`) jumps with the browser's own scroll. It
// put the heading at the very top of the window, under the sticky toolbar and
// tab row, and the toolbar's current-heading title missed it, because the
// observer that sets the title only watches from 80px down. The heading should
// land just below the chrome in every layout, with the title following.

const A = "/docs/plan.md";
const LOREM = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(6);
const SECTIONS = ["Suites prévues", "Привет мир", "Plain ASCII heading"];
const IDS = ["suites-prévues", "привет-мир", "plain-ascii-heading"];
const DOC =
  "# Plan\n\n## Contents\n\n" +
  SECTIONS.map((s, i) => `${i + 1}. [${s}](#${IDS[i]})`).join("\n") +
  "\n\n" +
  SECTIONS.map((s) => `## ${s}\n\n` + Array(10).fill(LOREM).join("\n\n")).join("\n\n") +
  "\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const contentsLink = (page: Page, n: number) => page.locator("article ol li a").nth(n);

/** Top of the heading, and the top of the area it should land at. */
async function landing(page: Page, id: string) {
  await page.waitForTimeout(400);
  return page.evaluate((id) => {
    const h = document.getElementById(id)!;
    const pane = h.closest(".split-preview");
    const chrome = document.querySelector("header") ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) : 0;
    return {
      heading: Math.round(h.getBoundingClientRect().top),
      expected: Math.round(pane ? pane.getBoundingClientRect().top : chrome),
    };
  }, id);
}

async function expectLandedBelowChrome(page: Page, id: string) {
  const { heading, expected } = await landing(page, id);
  expect(heading, "heading top vs. the top of the visible document").toBeGreaterThanOrEqual(expected - 1);
  expect(heading).toBeLessThanOrEqual(expected + 4);
}

for (const [n, title] of SECTIONS.entries()) {
  test(`View: link to "${title}" lands below the toolbar and sets the title`, async ({ page }) => {
    await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
    await contentsLink(page, n).click();
    await expectLandedBelowChrome(page, IDS[n]);
    await expect(page.locator(".current-heading")).toHaveText(title);
  });
}

test("Split: the preview pane lands the heading at its own top", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await page.locator("button", { hasText: /^Split$/ }).click();
  await expect(page.locator("main.split-preview")).toBeVisible();
  await page.locator("main.split-preview article ol li a").nth(1).click();
  await expectLandedBelowChrome(page, IDS[1]);
});

test("Zen: with no toolbar the heading lands at the top of the window", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await page.evaluate(() => (window as any).__mdhero_zen());
  await expect(page.locator("header")).toHaveCount(0);
  await contentsLink(page, 2).click();
  await expectLandedBelowChrome(page, IDS[2]);
});

test("Side tabs: lands below the shorter chrome", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("mdhero-settings", JSON.stringify({ tabsPosition: "side" }));
      sessionStorage.setItem("seeded", "1");
    }
  });
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await contentsLink(page, 1).click();
  await expectLandedBelowChrome(page, IDS[1]);
});
