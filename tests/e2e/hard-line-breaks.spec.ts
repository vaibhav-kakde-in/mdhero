import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, activeTab, typeAtEnd, fake } from "./support/app";

// Settings → "Keep single line breaks" (#161), driven through the real
// frontend: off by default, applies at once to every open tab, keeps unsaved
// edits, survives a restart.

const A = "/docs/notes.md";
const B = "/docs/other.md";
const NOTES = "# Notes\n\nfirst item\nsecond item\nthird item\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** Line breaks inside the paragraph that holds `text`, on screen. */
function breaksIn(page: Page, text: string) {
  return page.locator("p", { hasText: text }).first().locator("br");
}

async function setLineBreaks(page: Page, on: boolean) {
  await page.keyboard.press("ControlOrMeta+Comma");
  const toggle = page.locator("label.setting-row", { hasText: "Keep single line breaks" }).locator("input");
  await expect(toggle).toBeVisible();
  if ((await toggle.isChecked()) !== on) await toggle.click();
  await expect(toggle).toBeChecked({ checked: on });
  await page.locator(".dialog-close").click();
  await expect(toggle).toBeHidden();
}

test("is off by default: lines written one per line join into one paragraph", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await expect(page.getByText("first item")).toBeVisible();
  await expect(breaksIn(page, "first item")).toHaveCount(0);
});

test("turning it on re-renders the open document at once", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });

  await setLineBreaks(page, true);
  await expect(breaksIn(page, "first item")).toHaveCount(2);

  await setLineBreaks(page, false);
  await expect(breaksIn(page, "first item")).toHaveCount(0);
});

test("re-renders tabs in the background too", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES, [B]: "alpha\nbeta\n" }, openAtLaunch: [A] });
  await openPath(page, B);

  await setLineBreaks(page, true);
  await page.locator(".tab", { hasText: "notes.md" }).click();

  await expect(activeTab(page)).toHaveText("notes.md");
  await expect(breaksIn(page, "first item")).toHaveCount(2);
});

test("keeps edits left unsaved in View mode", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await typeAtEnd(page, "fourth item\nfifth item");
  await page.keyboard.press("ControlOrMeta+KeyE"); // back to View, unsaved
  await expect(activeTab(page)).toHaveText(/•\s*notes\.md/);

  await setLineBreaks(page, true);

  // The typed lines continue the same paragraph: five lines, four breaks.
  await expect(page.getByText("fifth item")).toBeVisible();
  await expect(breaksIn(page, "fourth item")).toHaveCount(4);
  await expect(activeTab(page)).toHaveText(/•\s*notes\.md/); // still unsaved
  expect(await fake.callsTo(page, "write_markdown_file")).toEqual([]);
});

test("re-renders the split preview", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await page.getByRole("button", { name: "Split", exact: true }).click();
  const preview = page.locator(".split-preview");
  await expect(preview.getByText("first item")).toBeVisible();
  await expect(preview.locator("p", { hasText: "first item" }).locator("br")).toHaveCount(0);

  await setLineBreaks(page, true);

  await expect(preview.locator("p", { hasText: "first item" }).locator("br")).toHaveCount(2);
});

test("stays on after a restart, and applies from the first render", async ({ page }) => {
  await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
  await setLineBreaks(page, true);

  await page.reload();

  await expect(activeTab(page)).toHaveText("notes.md");
  await expect(breaksIn(page, "first item")).toHaveCount(2);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`looks right with line breaks on (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await launch(page, { files: { [A]: NOTES }, openAtLaunch: [A] });
    await setLineBreaks(page, true);
    await expect(breaksIn(page, "first item")).toHaveCount(2);

    await expect(page).toHaveScreenshot(`hard-line-breaks-${colorScheme}.png`);
  });
}
