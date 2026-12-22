import { expect, type Page } from "@playwright/test";
import { installFakeBackend, type FakeSeed } from "./fake-backend";

/**
 * Load MDHero in the page with the fake backend in place of Tauri, and with
 * every request that would leave the machine refused, so a test can never
 * reach the network. When `seed.openAtLaunch` names a file, wait for its tab:
 * that also means the renderer is ready.
 */
export async function launch(page: Page, seed: FakeSeed = {}): Promise<void> {
  await page.route(
    (url) => url.hostname !== "localhost",
    (route) => route.abort()
  );
  await page.addInitScript(installFakeBackend, seed);
  await page.goto("/");
  const first = seed.openAtLaunch?.[0];
  if (first) await expect(activeTab(page)).toHaveText(basename(first));
  else await expect(page.locator(".tab, .home-tab, body")).not.toHaveCount(0);
}

/** Open another file the way the OS hands one to the app. */
export async function openPath(page: Page, path: string): Promise<void> {
  await page.evaluate((p) => (window as any).__mdhero_open_path(p), path);
  await expect(activeTab(page)).toHaveText(basename(path));
}

/** The active tab's label (its name, plus a marker when unsaved or changed on disk). */
export function activeTab(page: Page) {
  return page.locator(".tab.active .tab-label").first();
}

/** Switch the active tab into the editor and type at the end of the document. */
export async function typeAtEnd(page: Page, text: string): Promise<void> {
  await page.keyboard.press("ControlOrMeta+KeyE");
  const editor = page.locator("textarea.editor");
  await expect(editor).toBeVisible();
  await editor.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
  await page.keyboard.type(text);
}

export async function saveAs(page: Page): Promise<void> {
  await page.keyboard.press("ControlOrMeta+Shift+KeyS");
}

/** Every alert() the app shows, accepted as a person would. */
export function collectAlerts(page: Page): string[] {
  const seen: string[] = [];
  page.on("dialog", async (d) => {
    seen.push(d.message());
    await d.accept();
  });
  return seen;
}

/** Read the fake backend's state. */
export const fake = {
  files: (page: Page) => page.evaluate(() => (window as any).__fake.files() as Record<string, string>),
  callsTo: (page: Page, cmd: string) => page.evaluate((c) => (window as any).__fake.callsTo(c) as any[], cmd),
  unknown: (page: Page) => page.evaluate(() => (window as any).__fake.unknown() as string[]),
  watched: (page: Page) => page.evaluate(() => (window as any).__fake.watched() as string[]),
  queueSave: (page: Page, answer: string | null) =>
    page.evaluate((a) => (window as any).__fake.queueSave(a), answer),
  setFile: (page: Page, path: string, content: string) =>
    page.evaluate(([p, c]) => (window as any).__fake.setFile(p, c), [path, content] as const),
  emit: (page: Page, event: string, payload: unknown) =>
    page.evaluate(([e, p]) => (window as any).__fake.emit(e, p), [event, payload] as const),
};

export function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}
