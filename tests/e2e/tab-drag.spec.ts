import { test, expect, type Page } from "@playwright/test";
import { launch, openPath } from "./support/app";

// A dragged tab lands after the tab it is dropped on when it moves right (down
// on the side), and before it when it moves left (up), whichever half of that
// tab the pointer is on. The line shown during the drag must be on that side,
// and drawing it must not move the other tabs. The line used to sit on the
// target's left edge whatever the direction, as a 2px border that widened it.

const NAMES = ["alpha.md", "bravo.md", "charlie.md", "delta.md"];
const pathOf = (name: string) => `/notes/${name}`;

async function openFour(page: Page, side = false) {
  if (side) {
    await page.addInitScript(() => localStorage.setItem("mdhero-settings", JSON.stringify({ tabsPosition: "side" })));
  }
  await launch(page, {
    files: Object.fromEntries(NAMES.map((name) => [pathOf(name), `# ${name}\n`])),
    openAtLaunch: [pathOf(NAMES[0])],
  });
  for (const name of NAMES.slice(1)) await openPath(page, pathOf(name));
}

const tab = (page: Page, name: string) => page.locator(".tabbar-files .tab", { hasText: name });
const order = (page: Page) => page.locator(".tabbar-files .tab .tab-label").allTextContents();

/** The tabs showing a drop line, and on which side. */
const marks = (page: Page) =>
  page.locator(".tabbar-files .tab").evaluateAll((tabs) =>
    tabs
      .filter((el) => el.classList.contains("drop-before") || el.classList.contains("drop-after"))
      .map((el) => `${el.querySelector(".tab-label")?.textContent}:${el.classList.contains("drop-after") ? "after" : "before"}`)
  );

/** Every tab's box, to see that nothing moves while the line is drawn. */
const boxes = (page: Page) =>
  page.locator(".tabbar-files .tab").evaluateAll((tabs) =>
    tabs.map((el) => {
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 100) / 100);
    })
  );

/** Press on `from`, move onto `to` at `share` of its length along the bar, and hold. */
async function dragOnto(page: Page, from: string, to: string, share: number, side = false) {
  const a = (await tab(page, from).boundingBox())!;
  const b = (await tab(page, to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  const x = side ? b.x + b.width / 2 : b.x + b.width * share;
  const y = side ? b.y + b.height * share : b.y + b.height / 2;
  await page.mouse.move(x, y, { steps: 8 });
}

test("dragging right, the line is after the tab it lands after", async ({ page }) => {
  await openFour(page);
  await dragOnto(page, "alpha.md", "charlie.md", 0.25);
  expect(await marks(page)).toEqual(["charlie.md:after"]);

  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
});

test("dragging left, the line is before the tab it lands before", async ({ page }) => {
  await openFour(page);
  await dragOnto(page, "delta.md", "bravo.md", 0.75);
  expect(await marks(page)).toEqual(["bravo.md:before"]);

  await page.mouse.up();
  expect(await order(page)).toEqual(["alpha.md", "delta.md", "bravo.md", "charlie.md"]);
});

test("the drop line moves no tab", async ({ page }) => {
  await openFour(page);
  const before = await boxes(page);
  await dragOnto(page, "alpha.md", "charlie.md", 0.25);
  expect(await marks(page)).toEqual(["charlie.md:after"]);
  expect(await boxes(page)).toEqual(before);
  await page.mouse.up();
});

test("on the side, dragging down puts the line under the tab it lands after, and moves nothing", async ({ page }) => {
  await openFour(page, true);
  const before = await boxes(page);
  await dragOnto(page, "alpha.md", "charlie.md", 0.25, true);
  expect(await marks(page)).toEqual(["charlie.md:after"]);
  expect(await boxes(page)).toEqual(before);

  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
});

test("a right-click on a tab selects none of its name", async ({ page }) => {
  await openFour(page);
  const target = tab(page, "charlie.md");
  expect(await target.evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-user-select"))).toBe("none");

  await target.locator(".tab-label").click({ button: "right" });
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  await page.keyboard.press("Escape");
});
