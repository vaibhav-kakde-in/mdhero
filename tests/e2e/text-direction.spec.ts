import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// #220: each paragraph picks its direction from its first letters, so a
// Persian note that starts with an English word reads left-to-right. The Aa
// panel now sets the direction for the whole document.

const A = "/docs/note.md";
const DOC = "# Note\n\nHello سلام، این یک یادداشت فارسی است.\n\n```\ncode stays left to right\n```\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const directionOf = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => getComputedStyle(el).direction);
const paragraph = "article.md-content p";
const code = "article.md-content pre";

async function chooseDirection(page: Page, label: "Auto" | "RTL" | "LTR") {
  await page.getByTitle("Reading preferences (Aa)").click();
  await page.locator(".rc-group", { hasText: "Text direction" }).locator("button", { hasText: label }).click();
  await page.getByTitle("Reading preferences (Aa)").click();
}

test("Auto keeps today's per-paragraph direction", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  expect(await directionOf(page, paragraph)).toBe("ltr"); // starts with an English word
});

test("RTL turns such a paragraph right-to-left, leaves code alone, and is remembered", async ({ page }) => {
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await chooseDirection(page, "RTL");
  expect(await directionOf(page, paragraph)).toBe("rtl");
  expect(await directionOf(page, code)).toBe("ltr");

  await page.reload();
  await expect(page.locator(paragraph).first()).toBeVisible();
  expect(await directionOf(page, paragraph)).toBe("rtl");

  await chooseDirection(page, "Auto");
  expect(await directionOf(page, paragraph)).toBe("ltr");
});

test("LTR turns an RTL paragraph left-to-right", async ({ page }) => {
  await launch(page, { files: { [A]: "# Note\n\nسلام، این متن فارسی است.\n" }, openAtLaunch: [A] });
  expect(await directionOf(page, paragraph)).toBe("rtl");
  await chooseDirection(page, "LTR");
  expect(await directionOf(page, paragraph)).toBe("ltr");
});

// A right-to-left item had its bullet at the far right, outside the text
// column, and its text on the left; a quote had its bar on the left.
const LISTS = `- سلام یک
- سلام دو
  - سلام تو در تو

1. سلام اول

+ سلام باز

+ سلام باز دو

* [ ] سلام کار
* [x] سلام انجام

- Hello one
- سلام mixed

سلام[^1]

[^1]: سلام پانویس

> سلام نقل
`;

/** For each item and quote: the side it reads from, and the gaps from its
 *  start edge to its text (or checkbox) and to the document's text column. */
const items = (page: Page) =>
  page.evaluate(() => {
    const article = document.querySelector("article.md-content")!;
    const pad = parseFloat(getComputedStyle(article).paddingLeft);
    const a = article.getBoundingClientRect();
    return [...article.querySelectorAll("li, blockquote")].map((el) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode()!;
      while (!text.textContent!.trim()) text = walker.nextNode()!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const style = getComputedStyle(el);
      const rtl = style.direction === "rtl";
      const gap = (inner: DOMRect, outer: { left: number; right: number }) =>
        Math.round(rtl ? outer.right - inner.right : inner.left - outer.left);
      const box = el.getBoundingClientRect();
      const first = el.querySelector("input") ?? range;
      return {
        name: text.textContent!.trim(),
        rtl,
        toText: gap(first.getBoundingClientRect(), box),
        toColumn: gap(box, { left: a.left + pad, right: a.right - pad }),
        bars: [style.borderLeftWidth, style.borderRightWidth].map(parseFloat),
      };
    });
  });

async function expectLists(page: Page, rtlOf: (name: string) => boolean) {
  const all = await items(page);
  expect(all).toHaveLength(12);
  for (const item of all) {
    expect(item.rtl, `${item.name}: direction`).toBe(rtlOf(item.name));
    expect(item.toText, `${item.name}: text starts at the item's own side`).toBeLessThanOrEqual(24);
    // Room for the bullet or number. A task has a checkbox instead, a quote a bar.
    const room = /کار|انجام|نقل/.test(item.name) ? 0 : 20;
    expect(item.toColumn, `${item.name}: bullet inside the text column`).toBeGreaterThanOrEqual(room);
  }
  const quote = all.find((item) => item.name.includes("نقل"))!;
  expect(quote.bars, "one bar, on the side the quote reads from").toEqual(quote.rtl ? [0, 3] : [3, 0]);
}

test("Auto: each list item and quote sits on the side it reads from", async ({ page }) => {
  await launch(page, { files: { [A]: LISTS }, openAtLaunch: [A] });
  await expectLists(page, (name) => !name.startsWith("Hello"));
});

test("RTL and LTR move every list item and quote", async ({ page }) => {
  await launch(page, { files: { [A]: LISTS }, openAtLaunch: [A] });
  await chooseDirection(page, "RTL");
  await expectLists(page, () => true);
  await chooseDirection(page, "LTR");
  await expectLists(page, () => false);
});
