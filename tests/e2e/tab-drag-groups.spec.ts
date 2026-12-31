import { test, expect, type Page } from "@playwright/test";
import { launch, openPath } from "./support/app";

// Live drag with tab groups. Moving right, a tab joins a group once its leading
// edge passes the middle of the group's first tab, and leaves it again past the
// group's end. Moving left, it joins past the middle of the group's last tab,
// and goes before the whole group past the middle of the group's chip. A
// group dragged by its chip moves as one block, and a folded group is passed
// whole. The row shows each of these slots while the pointer is still down.

const NAMES = ["alpha.md", "bravo.md", "charlie.md", "delta.md", "echo.md"];
const pathOf = (name: string) => `/notes/${name}`;

type Box = { x: number; y: number; width: number; height: number };
const tab = (page: Page, name: string) => page.locator(".tabbar-files .tab", { hasText: name });
const order = (page: Page) => page.locator(".tabbar-files .tab .tab-label").allTextContents();
const inGroup = (page: Page) => page.locator(".tabbar-files .tab-group .tab .tab-label").allTextContents();
const chip = (page: Page) => page.locator(".tabbar-files .group-chip");
const group = (page: Page) => page.locator(".tabbar-files .tab-group");
const ghost = (page: Page) => page.locator(".tab-drag-ghost");
const boxOf = async (loc: ReturnType<Page["locator"]>) => (await loc.boundingBox())!;
const mid = (b: Box) => b.x + b.width / 2;

/** Five tabs, with bravo, charlie and delta in one group. */
async function openWithGroup(page: Page) {
  await launch(page, {
    files: Object.fromEntries(NAMES.map((name) => [pathOf(name), `# ${name}\n`])),
    openAtLaunch: [pathOf(NAMES[0])],
  });
  for (const name of NAMES.slice(1)) await openPath(page, pathOf(name));

  await tab(page, "bravo.md").click({ button: "right" });
  await page.locator(".dropdown-item", { hasText: "Add Tab to New Group" }).click();
  await page.keyboard.press("Escape"); // the new group's editor
  for (const name of ["charlie.md", "delta.md"]) {
    await tab(page, name).click({ button: "right" });
    await page.getByRole("button", { name: /^Add to / }).click();
  }
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
}

/** Press on the middle of `handle`, which drags `dragged` (a tab, or a group by its chip). */
async function press(page: Page, handle: Box) {
  await page.mouse.move(mid(handle), handle.y + handle.height / 2);
  await page.mouse.down();
}

/** Move the pointer so that the leading edge of `dragged` is at `lead`. */
async function leadTo(page: Page, handle: Box, dragged: Box, lead: number, forward: boolean) {
  const edge = forward ? dragged.x + dragged.width : dragged.x;
  await page.mouse.move(mid(handle) + lead - edge, handle.y + handle.height / 2, { steps: 6 });
}

test("moving right, a tab joins a group past the middle of its first tab", async ({ page }) => {
  await openWithGroup(page);
  const a = await boxOf(tab(page, "alpha.md"));
  const b = await boxOf(tab(page, "bravo.md"));
  await press(page, a);
  await leadTo(page, a, a, mid(b) - 3, true);
  await expect(ghost(page)).toHaveCount(1);
  expect(await order(page)).toEqual(NAMES);

  await leadTo(page, a, a, mid(b) + 3, true);
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md"]);
  await expect(page.locator(".tab-group .tab.placeholder")).toHaveCount(1);

  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md", "echo.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "alpha.md", "charlie.md", "delta.md"]);
});

test("moving right, past the middle of a group's last tab it joins at the end, and past the group's end it leaves", async ({ page }) => {
  await openWithGroup(page);
  const a = await boxOf(tab(page, "alpha.md"));
  const d = await boxOf(tab(page, "delta.md"));
  const g = await boxOf(group(page));
  await press(page, a);

  await leadTo(page, a, a, mid(d) + 3, true);
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md", "alpha.md"]);

  await leadTo(page, a, a, g.x + g.width + 1, true);
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "delta.md", "alpha.md", "echo.md"]);

  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "delta.md", "alpha.md", "echo.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
});

test("moving left, a tab joins a group past the middle of its last tab, and goes before it past the chip", async ({ page }) => {
  await openWithGroup(page);
  const e = await boxOf(tab(page, "echo.md"));
  const b = await boxOf(tab(page, "bravo.md"));
  const d = await boxOf(tab(page, "delta.md"));
  const c = await boxOf(chip(page));
  await press(page, e);

  await leadTo(page, e, e, mid(d) - 3, false);
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "charlie.md", "echo.md", "delta.md"]);

  await leadTo(page, e, e, mid(b) - 3, false);
  await expect.poll(() => inGroup(page)).toEqual(["echo.md", "bravo.md", "charlie.md", "delta.md"]);

  await leadTo(page, e, e, mid(c) - 1, false);
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
  expect(await order(page)).toEqual(["alpha.md", "echo.md", "bravo.md", "charlie.md", "delta.md"]);

  await page.mouse.up();
  expect(await order(page)).toEqual(["alpha.md", "echo.md", "bravo.md", "charlie.md", "delta.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
});

test("a group's last tab dragged right leaves the group once it is past the group's end", async ({ page }) => {
  await openWithGroup(page);
  const d = await boxOf(tab(page, "delta.md"));
  const g = await boxOf(group(page));
  const past = Math.min(d.width / 2, 32);
  await press(page, d);
  await leadTo(page, d, d, g.x + g.width + past - 4, true);
  await expect(ghost(page)).toHaveCount(1);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);

  await leadTo(page, d, d, g.x + g.width + past + 2, true);
  await expect.poll(() => inGroup(page)).toEqual(["bravo.md", "charlie.md"]);
  expect(await order(page)).toEqual(NAMES);

  await page.mouse.up();
  expect(await order(page)).toEqual(NAMES);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md"]);
});

test("a group dragged by its chip moves as one block, and the drag does not fold it", async ({ page }) => {
  await openWithGroup(page);
  const c = await boxOf(chip(page));
  const g = await boxOf(group(page));
  const e = await boxOf(tab(page, "echo.md"));
  await press(page, c);

  await leadTo(page, c, g, mid(e) - 3, true);
  await expect(ghost(page)).toHaveCount(1);
  await expect(group(page)).toHaveClass(/placeholder/);
  expect(await order(page)).toEqual(NAMES);

  await leadTo(page, c, g, mid(e) + 3, true);
  await expect.poll(() => order(page)).toEqual(["alpha.md", "echo.md", "bravo.md", "charlie.md", "delta.md"]);

  await page.mouse.up();
  await expect(ghost(page)).toHaveCount(0);
  expect(await order(page)).toEqual(["alpha.md", "echo.md", "bravo.md", "charlie.md", "delta.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
  await expect(group(page)).not.toHaveClass(/collapsed/);

  // A click on the chip, with no drag, still folds the group.
  await chip(page).click();
  await expect(group(page)).toHaveClass(/collapsed/);
});

test("a folded group is passed whole", async ({ page }) => {
  await openWithGroup(page);
  await chip(page).click();
  await expect(group(page)).toHaveClass(/collapsed/);
  const a = await boxOf(tab(page, "alpha.md"));
  const c = await boxOf(chip(page));
  await press(page, a);
  // Short of the folded chip's middle alpha stays before it; past it, its slot
  // is after the whole group.
  await leadTo(page, a, a, mid(c) - 3, true);
  await expect(ghost(page)).toHaveCount(1);
  expect((await boxOf(tab(page, "alpha.md"))).x).toBeLessThan(c.x);
  await leadTo(page, a, a, mid(c) + 3, true);
  await expect.poll(async () => (await boxOf(tab(page, "alpha.md"))).x > (await boxOf(chip(page))).x).toBe(true);
  await page.mouse.up();

  await chip(page).click(); // unfold, to see where alpha went
  await expect(group(page)).not.toHaveClass(/collapsed/);
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "delta.md", "alpha.md", "echo.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
});
