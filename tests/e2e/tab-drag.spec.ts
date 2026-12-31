import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, activeTab } from "./support/app";

// Live tab drag. Past 4px a pressed tab lifts into a floating copy that
// follows the pointer, and the row shows the order it would have if dropped
// now: its slot moves past a tab when the copy's leading edge crosses that
// tab's middle, and the other tabs slide aside. On release the copy glides into the
// slot and the order stays. Escape puts it back. Before, the tab stayed put,
// a line showed where it would go, and the row jumped on release.

const NAMES = ["alpha.md", "bravo.md", "charlie.md", "delta.md"];
const pathOf = (name: string) => `/notes/${name}`;

async function openFour(page: Page, side = false) {
  if (side) {
    await page.addInitScript(() => localStorage.setItem("mdhero-settings", JSON.stringify({ tabsPosition: "side" })));
  }
  await launch(page, {
    files: Object.fromEntries([...NAMES, "late.md"].map((name) => [pathOf(name), `# ${name}\n`])),
    openAtLaunch: [pathOf(NAMES[0])],
  });
  for (const name of NAMES.slice(1)) await openPath(page, pathOf(name));
}

type Box = { x: number; y: number; width: number; height: number };
const tab = (page: Page, name: string) => page.locator(".tabbar-files .tab", { hasText: name });
const order = (page: Page) => page.locator(".tabbar-files .tab .tab-label").allTextContents();
const ghost = (page: Page) => page.locator(".tab-drag-ghost");
const box = async (page: Page, name: string) => (await tab(page, name).boundingBox())!;
const mid = (b: Box, side = false) => (side ? b.y + b.height / 2 : b.x + b.width / 2);

/** Press on the middle of `name`. */
async function press(page: Page, name: string) {
  const b = await box(page, name);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  return b;
}

/** Move the pointer, pressed on `from`, to `to` along the bar. */
async function moveTo(page: Page, from: Box, to: number, side = false) {
  const x = side ? from.x + from.width / 2 : to;
  const y = side ? to : from.y + from.height / 2;
  await page.mouse.move(x, y, { steps: 6 });
}

/** Move the pointer, pressed on the middle of `from`, so that the copy's
 *  leading edge (its end moving forward, its start moving back) is at `lead`. */
async function leadTo(page: Page, from: Box, lead: number, forward: boolean, side = false) {
  const start = side ? (forward ? from.y + from.height : from.y) : forward ? from.x + from.width : from.x;
  await moveTo(page, from, mid(from, side) + lead - start, side);
}

/** How many animations are running on a tab: its slide aside. */
const sliding = (page: Page, name: string) =>
  tab(page, name).evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length);

test("a press that moves less than 4px is a click: it switches tabs and drags nothing", async ({ page }) => {
  await openFour(page);
  const b = await press(page, "bravo.md");
  await page.mouse.move(b.x + b.width / 2 + 3, b.y + b.height / 2);
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(activeTab(page)).toHaveText("bravo.md");
  expect(await order(page)).toEqual(NAMES);
});

test("dragging right, the copy follows the pointer and the slot moves past a tab once the copy's right edge passes its middle", async ({ page }) => {
  await openFour(page);
  const a = await box(page, "alpha.md");
  const b = await box(page, "bravo.md");
  const c = await box(page, "charlie.md");
  await press(page, "alpha.md");

  // The copy's right edge short of bravo's middle: nothing moves yet, but the
  // copy follows the pointer.
  await leadTo(page, a, mid(b) - 3, true);
  await expect(ghost(page)).toHaveCount(1);
  const g = (await ghost(page).boundingBox())!;
  expect(Math.abs(g.x + g.width - (mid(b) - 3))).toBeLessThan(1.5);
  expect(await order(page)).toEqual(NAMES);

  // Past it: bravo slides left, and alpha's slot opens after it.
  await leadTo(page, a, mid(b) + 3, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md"]);
  expect(await sliding(page, "bravo.md")).toBeGreaterThan(0);
  await expect(tab(page, "alpha.md")).toHaveClass(/placeholder/);

  // Past charlie's middle too.
  await leadTo(page, a, mid(c) + 3, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);

  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  await expect(tab(page, "alpha.md")).not.toHaveClass(/placeholder/);
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
  await expect(activeTab(page)).toHaveText("delta.md"); // a drag is not a click
});

test("dragging left, the slot moves before a tab once the copy's left edge passes its middle", async ({ page }) => {
  await openFour(page);
  const d = await box(page, "delta.md");
  const b = await box(page, "bravo.md");
  const c = await box(page, "charlie.md");
  await press(page, "delta.md");
  await leadTo(page, d, mid(c) + 3, false);
  expect(await order(page)).toEqual(NAMES);
  await leadTo(page, d, mid(c) - 3, false);
  await expect.poll(() => order(page)).toEqual(["alpha.md", "bravo.md", "delta.md", "charlie.md"]);
  await leadTo(page, d, mid(b) - 3, false);
  await expect.poll(() => order(page)).toEqual(["alpha.md", "delta.md", "bravo.md", "charlie.md"]);
  await page.mouse.up();
  expect(await order(page)).toEqual(["alpha.md", "delta.md", "bravo.md", "charlie.md"]);
});

test("on release the copy glides into the slot, and the tab shows again where it landed", async ({ page }) => {
  await openFour(page);
  const a = await box(page, "alpha.md");
  const b = await box(page, "bravo.md");
  await press(page, "alpha.md");
  await leadTo(page, a, mid(b) + 10, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md"]);
  await page.mouse.up();
  // The glide takes about 150ms; then the copy is gone and the tab is in its slot.
  await expect(ghost(page)).toHaveCount(0);
  await expect(tab(page, "alpha.md")).toBeVisible();
  expect((await box(page, "alpha.md")).x).toBeGreaterThan((await box(page, "bravo.md")).x);
});

test("Escape puts the tab back where it was", async ({ page }) => {
  await openFour(page);
  const a = await box(page, "alpha.md");
  const c = await box(page, "charlie.md");
  await press(page, "alpha.md");
  await leadTo(page, a, mid(c) + 3, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => order(page)).toEqual(NAMES);
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await order(page)).toEqual(NAMES);
});

test("a tab opened mid-drag ends the drag where it started", async ({ page }) => {
  await openFour(page);
  const a = await box(page, "alpha.md");
  const c = await box(page, "charlie.md");
  await press(page, "alpha.md");
  await leadTo(page, a, mid(c) + 3, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);

  await openPath(page, pathOf("late.md"));
  await expect(ghost(page)).toHaveCount(0);
  expect((await order(page)).filter((n) => n !== "late.md")).toEqual(NAMES);
  await page.mouse.up();
  expect((await order(page)).filter((n) => n !== "late.md")).toEqual(NAMES);
});

test("switching to another window mid-drag puts the tab back", async ({ page }) => {
  await openFour(page);
  const a = await box(page, "alpha.md");
  const c = await box(page, "charlie.md");
  await press(page, "alpha.md");
  await leadTo(page, a, mid(c) + 3, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect.poll(() => order(page)).toEqual(NAMES);
  await expect(ghost(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await order(page)).toEqual(NAMES);
});

test("scrolling the bar mid-drag moves the slot under the copy", async ({ page }) => {
  const many = Array.from({ length: 14 }, (_, i) => `tab-${String(i + 1).padStart(2, "0")}.md`);
  await page.setViewportSize({ width: 900, height: 700 });
  await launch(page, {
    files: Object.fromEntries(many.map((name) => [pathOf(name), `# ${name}\n`])),
    openAtLaunch: [pathOf(many[0])],
  });
  for (const name of many.slice(1)) await openPath(page, pathOf(name));
  const bar = page.locator(".tabbar");
  await bar.evaluate((el) => (el.scrollLeft = 0));
  expect(await bar.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

  const first = await box(page, many[0]);
  await press(page, many[0]);
  await moveTo(page, first, mid(first) + 6); // lifted, not yet past the next tab
  await expect(ghost(page)).toHaveCount(1);
  expect((await order(page))[0]).toBe(many[0]);

  // Scroll the row two and a half tabs to the left under the still copy.
  const step = (await box(page, many[1])).x - first.x;
  await bar.evaluate((el, by) => (el.scrollLeft += by), step * 2.5);
  await expect.poll(async () => (await order(page)).indexOf(many[0])).toBeGreaterThanOrEqual(2);

  await page.mouse.up();
  expect((await order(page)).indexOf(many[0])).toBeGreaterThanOrEqual(2);
});

test("on the side, a tab drags down the panel the same way", async ({ page }) => {
  await openFour(page, true);
  const a = await box(page, "alpha.md");
  const b = await box(page, "bravo.md");
  const c = await box(page, "charlie.md");
  await press(page, "alpha.md");
  await leadTo(page, a, mid(b, true) - 3, true, true);
  expect(await order(page)).toEqual(NAMES);
  await leadTo(page, a, mid(c, true) + 3, true, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
  const g = (await ghost(page).boundingBox())!;
  expect(Math.abs(g.x - a.x)).toBeLessThan(1.5); // it moves along the panel only
  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
});

test("with reduced motion, nothing slides or glides, and the drop is the same", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openFour(page);
  const a = await box(page, "alpha.md");
  const b = await box(page, "bravo.md");
  await press(page, "alpha.md");
  await leadTo(page, a, mid(b) + 3, true);
  await expect.poll(() => order(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md"]);
  expect(await sliding(page, "bravo.md")).toBe(0);
  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  expect(await order(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md"]);
});

test("a right-click on a tab selects none of its name", async ({ page }) => {
  await openFour(page);
  const target = tab(page, "charlie.md");
  expect(await target.evaluate((el) => getComputedStyle(el).getPropertyValue("-webkit-user-select"))).toBe("none");

  await target.locator(".tab-label").click({ button: "right" });
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  await page.keyboard.press("Escape");
});
