import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// Footnotes (#187), through the real sanitizer in WebKit: the unit tests run
// without a DOM, so DOMPurify is a pass-through there.

const A = "/docs/fn.md";
const LOREM = "Lorem ipsum dolor sit amet. ".repeat(40);

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const chromeTop = (page: Page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")));
const topOf = (page: Page, id: string) =>
  page.evaluate((id) => Math.round(document.getElementById(id)!.getBoundingClientRect().top), id);

test("a footnote's text can't carry HTML or script", async ({ page }) => {
  const doc =
    "# Notes\n\nA claim[^1] and a hostile label[^x\"><img src=x onerror=window.__pwned=1>].\n\n" +
    '[^1]: First <script>window.__pwned=2</script> note <img src=x onerror="window.__pwned=3">.\n' +
    '[^x"><img src=x onerror=window.__pwned=1>]: Label payload.\n';
  await launch(page, { files: { [A]: doc }, openAtLaunch: [A] });
  await expect(page.locator("article .footnotes")).toHaveCount(1);

  const found = await page.evaluate(() => {
    const art = document.querySelector("article.md-content")!;
    return {
      pwned: (window as any).__pwned ?? null,
      scripts: art.querySelectorAll("script").length,
      images: art.querySelectorAll("img").length,
      handlers: art.querySelectorAll("[onerror]").length,
      ids: [...art.querySelectorAll(".footnote-ref a, .footnote-item")].map((el) => el.id),
    };
  });
  expect(found).toEqual({ pwned: null, scripts: 0, images: 0, handlers: 0, ids: ["fnref1", "fn1"] });
  // The would-be markup is shown as text, as everywhere with `html: false`.
  await expect(page.locator("#fn1")).toContainText("<script>");
});

test("the back-link lands the reference below the toolbar, not under it", async ({ page }) => {
  const doc =
    "# Notes\n\n" + Array(6).fill(LOREM).join("\n\n") + "\n\nA claim[^1] in the middle.\n\n" +
    Array(12).fill(LOREM).join("\n\n") + "\n\n[^1]: First note.\n";
  await launch(page, { files: { [A]: doc }, openAtLaunch: [A] });

  await page.locator("sup.footnote-ref a").first().click();
  await expect.poll(() => topOf(page, "fn1")).toBeGreaterThanOrEqual((await chromeTop(page)) - 1);

  await page.locator("a.footnote-backref").first().click();
  await expect.poll(() => topOf(page, "fnref1")).toBeGreaterThanOrEqual((await chromeTop(page)) - 1);
});
