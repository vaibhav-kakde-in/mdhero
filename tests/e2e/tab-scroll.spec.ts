import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, activeTab, fake } from "./support/app";

// #265: opening another file sent the files already open back to the top. Every
// other way of leaving a tab kept its scroll position; opening a file did not.

const doc = (title: string) =>
  `# ${title}\n\n` + Array.from({ length: 150 }, (_, i) => `${title} paragraph ${i + 1}.`).join("\n\n") + "\n";
const A = "/docs/a.md";
const B = "/docs/b.md";
const C = "/docs/c.md";
const files = { [A]: doc("Alpha"), [B]: doc("Bravo"), [C]: doc("Charlie") };

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** Let reads take a few frames, as a real disk does, so the page can repaint meanwhile. */
const slowReads = (page: Page) =>
  page.evaluate(() => {
    const t = (window as any).__TAURI_INTERNALS__;
    const real = t.invoke;
    t.invoke = async (cmd: string, args: any) => {
      const answer = await real(cmd, args);
      if (cmd === "read_markdown_file") {
        for (let i = 0; i < 5; i++) await new Promise((r) => requestAnimationFrame(r));
      }
      return answer;
    };
  });

const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** Switching tabs restores the tab's place a frame later; wait until that is done. */
const frames = (page: Page, n: number) =>
  page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise((r) => requestAnimationFrame(r));
  }, n);

async function scrollTo(page: Page, y: number) {
  await frames(page, 5);
  await page.evaluate((top) => window.scrollTo(0, top), y);
  await expect.poll(() => scrollY(page)).toBe(y);
}

async function backTo(page: Page, name: string, y: number) {
  await page.locator(".tab", { hasText: name }).first().click();
  await expect(activeTab(page)).toHaveText(name);
  await expect.poll(() => scrollY(page), { timeout: 3000 }).toBe(y);
}

for (const slow of [false, true]) {
  const reads = slow ? "slow" : "instant";

  test(`opening files keeps the place in every open file (${reads} reads)`, async ({ page }) => {
    await launch(page, { files, openAtLaunch: [A] });
    if (slow) await slowReads(page);
    await scrollTo(page, 1500);
    await openPath(page, B);
    await scrollTo(page, 900);
    await openPath(page, C);

    await backTo(page, "a.md", 1500);
    await backTo(page, "b.md", 900);
  });

  test(`opening a file that is already open keeps both places (${reads} reads)`, async ({ page }) => {
    await launch(page, { files, openAtLaunch: [A] });
    if (slow) await slowReads(page);
    await scrollTo(page, 1500);
    await openPath(page, B);
    await scrollTo(page, 900);

    await openPath(page, A);
    await expect.poll(() => scrollY(page), { timeout: 3000 }).toBe(1500);
    await backTo(page, "b.md", 900);
  });
}

test("a new document keeps the place in the open file", async ({ page }) => {
  await launch(page, { files, openAtLaunch: [A] });
  await scrollTo(page, 1500);
  await page.keyboard.press("ControlOrMeta+KeyT");
  await expect(activeTab(page)).not.toHaveText("a.md");

  await backTo(page, "a.md", 1500);
});

test("a file that can't be opened leaves the open file where it was", async ({ page }) => {
  await launch(page, { files, openAtLaunch: [A] });
  await openPath(page, B);
  await backTo(page, "a.md", 0);
  await scrollTo(page, 1500);
  await page.evaluate(() => (window as any).__mdhero_open_path("/docs/missing.md"));
  await page.locator(".tab", { hasText: "b.md" }).first().click();

  await backTo(page, "a.md", 1500);
});

test("opening the file being read again keeps its place", async ({ page }) => {
  await launch(page, { files, openAtLaunch: [A] });
  await slowReads(page);
  await scrollTo(page, 1500);
  await page.evaluate((p) => (window as any).__mdhero_open_path(p), A);
  await expect.poll(async () => (await fake.callsTo(page, "read_markdown_file")).length).toBe(2);
  // Past the slow read and the repaint after it.
  await frames(page, 15);

  expect(await scrollY(page)).toBe(1500);
});
