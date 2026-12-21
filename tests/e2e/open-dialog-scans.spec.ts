import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// The Open dialog used to read the pinned folders and the plans twice for one
// click on their tab, and twice again when it was reopened after being left on
// that tab. Each action reads each list once. A document is open throughout,
// so the home page, which reads the same folders, is not on screen.

const A = "/work/a";
const B = "/work/b";
const FILES = { "/doc.md": "# Doc\n", [`${A}/one.md`]: "# One\n", [`${B}/two.md`]: "# Two\n" };

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

async function start(page: Page, pinned: string[]) {
  await page.addInitScript((f) => localStorage.setItem("mdhero_pinned_folders", JSON.stringify(f)), pinned);
  await launch(page, { files: FILES, openAtLaunch: ["/doc.md"] });
  await page.waitForFunction(() => typeof (window as any).__mdhero_open_file === "function");
}

/** The folders and plans read while `action` runs, once the page has settled. */
async function readsDuring(page: Page, action: () => Promise<unknown>) {
  const reads = async () => ({
    folders: (await fake.callsTo(page, "scan_pinned_folders")).flatMap((a) => a.folders as string[]),
    batches: (await fake.callsTo(page, "scan_pinned_folders")).length,
    plans: (await fake.callsTo(page, "list_claude_plans")).length,
  });
  const before = await reads();
  await action();
  // Effects and the calls they make are done within a frame.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await reads();
  return { folders: after.folders.slice(before.folders.length).sort(), batches: after.batches - before.batches, plans: after.plans - before.plans };
}

const openDialog = async (page: Page) => {
  await page.evaluate(() => (window as any).__mdhero_open_file());
  await expect(page.locator("button.dialog-tab.active")).toContainText("Recent");
};
const closeDialog = async (page: Page) => {
  await page.locator(".dialog-close").click();
  await expect(page.locator(".dialog-backdrop")).toHaveCount(0);
};
const clickTab = async (page: Page, name: string) => {
  await page.locator("button.dialog-tab", { hasText: name }).click();
  await expect(page.locator("button.dialog-tab.active")).toContainText(name);
};

test("opening the dialog and clicking a tab each read a list once", async ({ page }) => {
  await start(page, [A, B]);
  expect(await readsDuring(page, () => openDialog(page))).toEqual({ folders: [A, B], batches: 1, plans: 1 });
  expect(await readsDuring(page, () => clickTab(page, "Folders"))).toEqual({ folders: [A, B], batches: 1, plans: 0 });
  expect(await readsDuring(page, () => clickTab(page, "Plans"))).toEqual({ folders: [], batches: 0, plans: 1 });
  expect(await readsDuring(page, () => clickTab(page, "Recent"))).toEqual({ folders: [], batches: 0, plans: 0 });
});

for (const tab of ["Folders", "Plans"]) {
  test(`reopening the dialog after leaving it on ${tab} reads each list once`, async ({ page }) => {
    await start(page, [A]);
    await openDialog(page);
    await clickTab(page, tab);
    await closeDialog(page);
    expect(await readsDuring(page, () => openDialog(page))).toEqual({ folders: [A], batches: 1, plans: 1 });
  });
}

test("pinning a folder in the dialog reads each folder once and lists its files", async ({ page }) => {
  await start(page, [A]);
  // Answer the folder picker.
  await page.evaluate((folder) => {
    const tauri = (window as any).__TAURI_INTERNALS__;
    const real = tauri.invoke;
    tauri.invoke = (cmd: string, args: any) => (cmd === "plugin:dialog|open" ? Promise.resolve(folder) : real(cmd, args));
  }, B);
  await openDialog(page);
  await clickTab(page, "Folders");
  const pin = async () => {
    await page.locator("button.add-folder-inline").click();
    await expect(page.locator(".folder-section", { hasText: B })).toContainText("two.md");
  };
  expect(await readsDuring(page, pin)).toEqual({ folders: [A, B], batches: 1, plans: 0 });
});

test("the selected storage mode is used and a cancelled scan cannot replace fresh results", async ({ page }) => {
  await start(page, [A]);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const mode = page.getByLabel("Storage mode");
  await expect(mode).toHaveValue("auto");
  await mode.selectOption("hdd");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  // Hold the first scan's response even after the cancel request, to exercise
  // a result arriving after the next scan has already completed.
  await page.evaluate(() => {
    const w = window as any;
    const tauri = w.__TAURI_INTERNALS__;
    const invoke = tauri.invoke;
    let held = false;
    tauri.invoke = async (command: string, args: any) => {
      const result = await invoke(command, args);
      if (command === "scan_pinned_folders" && !held) {
        held = true;
        return new Promise(resolve => { w.__finishFirstScan = () => resolve(result); });
      }
      return result;
    };
  });
  await openDialog(page);
  await clickTab(page, "Folders");
  await page.waitForFunction(() => typeof (window as any).__finishFirstScan === "function");
  expect((await fake.callsTo(page, "scan_pinned_folders")).at(-1).mode).toBe("hdd");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Scan cancelled");
  await fake.setFile(page, `${A}/new.md`, "# New\n");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const listing = page.locator(".folder-section", { hasText: A });
  await expect(listing).toContainText("new.md");
  await page.evaluate(() => (window as any).__finishFirstScan());
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(listing).toContainText("new.md");
  expect((await fake.callsTo(page, "cancel_pinned_scan")).length).toBeGreaterThan(0);
});
