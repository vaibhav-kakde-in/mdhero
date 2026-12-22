import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// Long file paths used to stretch the home page's columns. With a folder pinned
// and a window of 720px or less, the whole page scrolled sideways; with none
// pinned, the times were pushed out of the card at any width. A path that
// doesn't fit is shortened with "…" instead.

const LONG = "/work/client-work/2026/quarterly-planning/engineering/design-documents/architecture-decisions/accepted";
const PINNED = "/work/notes";
// 400 is the smallest window the app allows; 720/721 is where the layout changes.
const WIDTHS = [400, 600, 720, 721, 900, 1280];

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

async function openHome(page: Page, pinned: string[]) {
  await page.addInitScript(
    ([dir, folders]) => {
      const recents = Array.from({ length: 6 }, (_, i) => ({
        path: `${dir}/note-${i + 1}.md`,
        name: `note-${i + 1}.md`,
        openedAt: Date.now() - i * 60_000,
      }));
      localStorage.setItem("mdhero-recent-files", JSON.stringify(recents));
      localStorage.setItem("mdhero_pinned_folders", JSON.stringify(folders));
    },
    [LONG, pinned] as const
  );
  await launch(page, { files: { [`${PINNED}/a.md`]: "# A\n", [`${LONG}/deep.md`]: "# Deep\n" } });
  await expect(page.locator(".empty-root .item", { hasText: "note-6.md" })).toHaveCount(1);
  for (const folder of pinned) {
    const file = folder === PINNED ? "a.md" : "deep.md";
    await expect(page.locator(".panels-grid .item", { hasText: file })).toHaveCount(1);
  }
}

/** How far the page scrolls sideways, and the rows whose time is out of view. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const root = document.scrollingElement!;
    const cutOff = [...document.querySelectorAll(".empty-root .card")].flatMap((card) => {
      const edge = Math.min(card.getBoundingClientRect().right, window.innerWidth);
      return [...card.querySelectorAll(".item")]
        .filter((item) => item.querySelector(".item-time")!.getBoundingClientRect().right > edge + 1)
        .map((item) => item.querySelector(".item-name")!.textContent);
    });
    return { sideways: root.scrollWidth - root.clientWidth, cutOff };
  });

for (const [name, pinned] of [
  ["no folder pinned", []],
  ["a folder pinned", [PINNED]],
  ["a folder with a long path pinned", [LONG]],
] as const) {
  test(`long paths fit the home page with ${name}`, async ({ page }) => {
    await openHome(page, [...pinned]);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 700 });
      await expect.poll(() => measure(page), { message: `at ${width}px` }).toEqual({ sideways: 0, cutOff: [] });
    }
    // The path gives way, not the time.
    await page.setViewportSize({ width: 600, height: 700 });
    const path = page.locator(".item", { hasText: "note-1.md" }).locator(".item-path");
    expect(await path.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  });
}
