import { test, expect, type Page } from "@playwright/test";
import { launch, openPath } from "./support/app";

// Dragging a tab onto a tab group. Dropped on a group's tab, it joins the group
// next to that tab, after it when moving right; the line shows that side. Past
// the half of the group's last tab that faces the way it is moving, it goes
// past the whole group, and the line is drawn after the group instead.

const NAMES = ["alpha.md", "bravo.md", "charlie.md", "delta.md", "echo.md"];
const pathOf = (name: string) => `/notes/${name}`;

const tab = (page: Page, name: string) => page.locator(".tabbar-files .tab", { hasText: name });
const order = (page: Page) => page.locator(".tabbar-files .tab .tab-label").allTextContents();
const inGroup = (page: Page) => page.locator(".tab-group .tab .tab-label").allTextContents();
const tabMarks = (page: Page) =>
  page.locator(".tabbar-files .tab").evaluateAll((tabs) =>
    tabs
      .filter((el) => el.classList.contains("drop-before") || el.classList.contains("drop-after"))
      .map((el) => `${el.querySelector(".tab-label")?.textContent}:${el.classList.contains("drop-after") ? "after" : "before"}`)
  );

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

async function dragOnto(page: Page, from: string, to: string, share: number) {
  const a = (await tab(page, from).boundingBox())!;
  const b = (await tab(page, to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * share, b.y + b.height / 2, { steps: 8 });
}

test("onto a tab inside a group: the line is on the side it lands, and it joins the group", async ({ page }) => {
  await openWithGroup(page);
  await dragOnto(page, "alpha.md", "charlie.md", 0.25);
  expect(await tabMarks(page)).toEqual(["charlie.md:after"]);
  await expect(page.locator(".tab-group.drop-before, .tab-group.drop-after")).toHaveCount(0);

  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md", "echo.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "alpha.md", "delta.md"]);
});

test("past a group's last tab: the line is after the group, and the tab stays outside it", async ({ page }) => {
  await openWithGroup(page);
  await dragOnto(page, "alpha.md", "delta.md", 0.75);
  expect(await tabMarks(page)).toEqual([]);
  await expect(page.locator(".tab-group.drop-after")).toHaveCount(1);

  await page.mouse.up();
  expect(await order(page)).toEqual(["bravo.md", "charlie.md", "delta.md", "alpha.md", "echo.md"]);
  expect(await inGroup(page)).toEqual(["bravo.md", "charlie.md", "delta.md"]);
});
