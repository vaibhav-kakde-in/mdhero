import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, activeTab, fake } from "./support/app";

// Collapsible sections (#266), through the real sanitizer in WebKit.

const A = "/docs/a.md";
const B = "/docs/b.md";
const filler = (n: number) => Array.from({ length: n }, (_, i) => `Filler ${i + 1}.`).join("\n\n");
const DOC =
  `# Top\n\n[Go](#inside)\n\n${filler(40)}\n\n<details>\n<summary>First</summary>\n\n## Inside\n\nNeedle text.\n\n` +
  `<details>\n<summary>Nested</summary>\n\nDeep secret.\n\n</details>\n\n</details>\n\n<details>\n<summary>Second</summary>\n\nOther.\n\n</details>\n\n${filler(40)}\n`;

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const section = (page: Page, name: string) =>
  page.locator("article details", { has: page.locator(`:scope > summary:text-is("${name}")`) });
const isOpen = (page: Page, name: string) => section(page, name).evaluate((d: HTMLDetailsElement) => d.open);
const start = (page: Page, doc = DOC) => launch(page, { files: { [A]: doc, [B]: "# Other\n\nText.\n" }, openAtLaunch: [A] });

test("opens and closes with a click", async ({ page }) => {
  await start(page);
  await expect(page.getByText("Needle text.")).toBeHidden();
  await section(page, "First").locator("summary").first().click();
  await expect(page.getByText("Needle text.")).toBeVisible();
  await expect(page.getByText("Deep secret.")).toBeHidden();
});

test("a hostile section can't carry script, handlers or styles", async ({ page }) => {
  await start(
    page,
    '<details open ontoggle="window.__pwned=1" style="position:fixed;inset:0" id="x" class="toolbar">\n' +
      '<summary onclick="window.__pwned=2"><img src=x onerror="window.__pwned=3"><b>T</b></summary>\n\n' +
      "Body <script>window.__pwned=4</script>\n\n</details>\n"
  );
  await page.locator("article summary").click();
  await page.locator("article summary").click();
  const found = await page.evaluate(() => {
    const d = document.querySelector("article details")!;
    return {
      pwned: (window as any).__pwned ?? null,
      attrs: d.getAttributeNames().sort(),
      summary: d.querySelector("summary")!.getAttributeNames().sort(),
      elements: d.querySelectorAll("img, script, [onclick], [ontoggle], [onerror], [style]").length,
      bold: d.querySelector("summary strong")?.textContent,
    };
  });
  expect(found).toEqual({ pwned: null, attrs: ["data-source-line", "open"], summary: ["dir"], elements: 0, bold: "T" });
});

test("an in-page link opens the section its target is in", async ({ page }) => {
  await start(page);
  await page.locator('article a[href="#inside"]').click();
  await expect(page.locator("#inside")).toBeInViewport();
  expect(await isOpen(page, "Second")).toBe(false);
});

test("the table of contents opens the section too", async ({ page }) => {
  await start(page);
  await page.getByTitle("Table of Contents", { exact: true }).click();
  await page.locator(".toc-item", { hasText: "Inside" }).click();
  await expect(page.locator("#inside")).toBeInViewport();
});

test("search opens the section a match is in, nested ones as well", async ({ page }) => {
  await start(page);
  // What Edit > Find (Cmd/Ctrl+F, a native menu item) calls.
  await page.waitForFunction(() => typeof (window as any).__mdhero_find === "function");
  await page.evaluate(() => (window as any).__mdhero_find());
  await page.locator(".search-input").fill("Deep secret");
  await expect(page.locator("mark.mdv-search-highlight")).toBeInViewport();
  expect([await isOpen(page, "First"), await isOpen(page, "Nested"), await isOpen(page, "Second")]).toEqual([true, true, false]);
});

test("a reload from disk keeps sections open and the page where it was", async ({ page }) => {
  await start(page);
  await section(page, "First").locator("summary").first().click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const y = await page.evaluate(() => Math.round(window.scrollY));

  await fake.setFile(page, A, DOC + "\nAdded by an agent.\n");
  await fake.emit(page, "file-changed", { path: A });
  await expect(page.locator("article")).toContainText("Added by an agent.");

  expect(await isOpen(page, "First")).toBe(true);
  expect(await isOpen(page, "Second")).toBe(false);
  expect(await page.evaluate(() => Math.round(window.scrollY))).toBe(y);
});

test("sections are as you left them after visiting another tab", async ({ page }) => {
  await start(page);
  await section(page, "Second").locator("summary").click();
  await openPath(page, B);
  await page.locator(".tab", { hasText: "a.md" }).first().click();
  await expect(activeTab(page)).toHaveText("a.md");
  await expect.poll(() => isOpen(page, "Second")).toBe(true);
  expect(await isOpen(page, "First")).toBe(false);
});

test("printing opens every section, and closes them again after", async ({ page }) => {
  await start(page);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.getByText("Deep secret.")).toBeVisible();
  await expect(page.getByText("Other.", { exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  expect([await isOpen(page, "First"), await isOpen(page, "Nested"), await isOpen(page, "Second")]).toEqual([false, false, false]);
});

test("a right-to-left section reads from the right", async ({ page }) => {
  await start(page, "<details open>\n<summary>بخش اول</summary>\n\n- یک\n\n</details>\n\n<details open>\n<summary>English</summary>\n\nText.\n\n</details>\n");
  const directions = await page.locator("article summary").evaluateAll((all) => all.map((el) => getComputedStyle(el).direction));
  expect(directions).toEqual(["rtl", "ltr"]);
});
