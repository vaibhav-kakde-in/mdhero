import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// #228: a pinned folder's file list was read once and never again until a
// restart, so files that an agent or another tool created later didn't show.
// The list is now read again whenever the Open dialog opens and whenever the
// window regains focus.

const FOLDER = "/work/notes";
const OLD = `${FOLDER}/old.md`;
const NEW = `${FOLDER}/added-by-agent.md`;

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** Pin FOLDER once, before the app loads (not again on a reload). */
async function pinFolder(page: Page) {
  await page.addInitScript((folder) => {
    if (!sessionStorage.getItem("__pinned_seeded")) {
      localStorage.setItem("mdhero_pinned_folders", JSON.stringify([folder]));
      sessionStorage.setItem("__pinned_seeded", "1");
    }
  }, FOLDER);
}

/** What the window gets when the user switches back to MDHero. */
const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("the complete home tree and the flat Open list share a scan without sharing the cap", async ({ page }) => {
  await pinFolder(page);
  const files = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [
    FOLDER + "/sub/note-" + i + ".md", "# Note\n",
  ]));
  await launch(page, { files });
  const home = page.locator(".section", { hasText: "notes" });
  await expect(home.locator(".section-count")).toHaveText("65");
  await page.evaluate(() => (window as any).__mdhero_open_file());
  await page.locator("button.dialog-tab", { hasText: "Folders" }).click();
  await expect(page.locator(".folder-file-count")).toHaveText("50");
  await page.keyboard.press("Escape");
  await expect(home.locator(".section-count")).toHaveText("65");
  expect((await fake.callsTo(page, "scan_pinned_folders")).every(call => call.maxFiles === 0)).toBe(true);
});

test("the home screen picks up a file added to a pinned folder when the window regains focus", async ({ page }) => {
  await pinFolder(page);
  await launch(page, { files: { [OLD]: "# Old\n" } });
  const home = page.locator(".section", { hasText: "notes" });
  await expect(home).toContainText("old.md");
  await expect(home).not.toContainText("added-by-agent.md");

  await fake.setFile(page, NEW, "# New\n");
  await refocus(page);

  await expect(home).toContainText("added-by-agent.md");
});

test("the Open dialog reads the folder again each time it opens", async ({ page }) => {
  await pinFolder(page);
  await launch(page, { files: { [OLD]: "# Old\n" } });

  const openDialog = async () => {
    // What File > Open (Cmd/Ctrl+O, a native menu item) calls.
    await page.waitForFunction(() => typeof (window as any).__mdhero_open_file === "function");
    await page.evaluate(() => (window as any).__mdhero_open_file());
    await page.locator("button.dialog-tab", { hasText: "Folders" }).click();
  };
  await openDialog();
  const listing = page.locator(".folder-section", { hasText: "notes" });
  await expect(listing).toContainText("old.md");
  await page.keyboard.press("Escape");

  await fake.setFile(page, NEW, "# New\n");
  await openDialog();
  await expect(listing).toContainText("added-by-agent.md");
});

test("a file removed from the folder disappears too", async ({ page }) => {
  await pinFolder(page);
  await launch(page, { files: { [OLD]: "# Old\n", [NEW]: "# New\n" } });
  const home = page.locator(".section", { hasText: "notes" });
  await expect(home).toContainText("added-by-agent.md");

  await page.evaluate((p) => (window as any).__fake.removeFile(p), NEW);
  await refocus(page);

  await expect(home).not.toContainText("added-by-agent.md");
  await expect(home).toContainText("old.md");
});

test("pinning a folder in the Open dialog stays on the Folders tab and shows its files", async ({ page }) => {
  await launch(page, { files: { [OLD]: "# Old\n" } });
  // Answer the folder picker.
  await page.evaluate((folder) => {
    const tauri = (window as any).__TAURI_INTERNALS__;
    const real = tauri.invoke;
    tauri.invoke = (cmd: string, args: any) => (cmd === "plugin:dialog|open" ? Promise.resolve(folder) : real(cmd, args));
  }, FOLDER);
  await page.waitForFunction(() => typeof (window as any).__mdhero_open_file === "function");
  await page.evaluate(() => (window as any).__mdhero_open_file());
  await page.locator("button.dialog-tab", { hasText: "Folders" }).click();
  await page.locator("button.add-folder-btn").click();

  const listing = page.locator(".folder-section", { hasText: "notes" });
  await expect(listing).toContainText("old.md");
  await expect(page.locator("button.dialog-tab.active")).toContainText("Folders");

  // Opening the dialog again starts on Recent, as before.
  await page.locator(".dialog-close").click();
  await page.evaluate(() => (window as any).__mdhero_open_file());
  await expect(page.locator("button.dialog-tab.active")).toContainText("Recent");
});

// Pinning from the empty list removes the button that was clicked, so the focus
// falls to the page, and Escape went there instead of to the dialog.
test("Escape closes the Open dialog when nothing in it has the focus, and keeps the tab", async ({ page }) => {
  await launch(page, { files: { [OLD]: "# Old\n" }, openAtLaunch: [OLD] });
  const dialog = page.locator(".dialog-backdrop");
  const openDialog = () => page.evaluate(() => (window as any).__mdhero_open_file());

  await openDialog();
  await expect(dialog).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await openDialog();
  await page.locator(".url-input-sm").focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".tab-label", { hasText: "old.md" })).toHaveCount(1);
});
