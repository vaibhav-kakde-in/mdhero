import { test, expect, type Page, type Route } from "@playwright/test";
import { launch, openPath, fake } from "./support/app";

// An image edited on disk kept showing its old picture, even after reopening
// the document: its URL never changed, and the asset protocol sends no caching
// headers, so the web view served the picture it had already decoded.
// Reading the document again must fetch the images that changed, only those,
// and must not move the page while it does.

const DOC = "/notes/prep.md";
const IMAGE = "/notes/captures/diagram.svg";
const MARKDOWN = "# Prep\n\n![diagram](captures/diagram.svg)\n";
/** Three tall pictures above enough text to read at the end. */
const LONG = "# Prep\n\n" + "![diagram](captures/diagram.svg)\n\n".repeat(3) + "Line.\n\n".repeat(60);

/** An SVG whose width tells which version the page is showing. */
const svg = (width: number, height = 20) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="teal"/></svg>`;

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** Answer the page's image requests with whatever is on the fake disk at the
 *  time. While `hold` is on, requests wait for `release`. */
async function serveImage(page: Page) {
  const state = { requests: 0, hold: false, missing: false };
  const waiting: Route[] = [];
  const answer = async (route: Route) => {
    if (state.missing) return route.fulfill({ status: 404 });
    const body = await page.evaluate((p) => (window as any).__fake.files()[p], IMAGE);
    await route.fulfill({ contentType: "image/svg+xml", body });
  };
  await page.route("**/__asset/**", async (route) => {
    expect(decodeURIComponent(new URL(route.request().url()).pathname)).toBe(`/__asset/${IMAGE}`);
    state.requests += 1;
    if (state.hold) waiting.push(route);
    else await answer(route);
  });
  const release = async () => {
    state.hold = false;
    for (const route of waiting.splice(0)) await answer(route);
  };
  return Object.assign(state, { release, waiting });
}

const image = (page: Page) => page.locator("img[alt='diagram']").first();
const shownWidth = (page: Page) =>
  image(page).evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0));
const shownHeight = (page: Page) => image(page).evaluate((img) => Math.round(img.getBoundingClientRect().height));
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** The watcher reports a new version of the document. */
async function changeDocument(page: Page, content: string, added: string) {
  await fake.setFile(page, DOC, `${content}\n${added}\n`);
  await fake.emit(page, "file-changed", { path: DOC });
  await expect(page.locator("main")).toContainText(added);
}

/** Open LONG and read at its end. The web view must not correct the scroll by
 *  itself, as WebKit on macOS 15 does not. */
async function readAtTheEnd(page: Page) {
  await launch(page, { files: { [DOC]: LONG, [IMAGE]: svg(40, 700) }, openAtLaunch: [DOC], serveAssets: true });
  await page.addStyleTag({ content: "* { overflow-anchor: none !important; }" });
  await expect.poll(() => shownWidth(page)).toBe(40);
  await expect.poll(() => shownHeight(page)).toBe(700);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const place = await scrollY(page);
  expect(place).toBeGreaterThan(2100);
  return place;
}

test("reopening the document shows an image edited since", async ({ page }) => {
  const served = await serveImage(page);
  await launch(page, { files: { [DOC]: MARKDOWN, [IMAGE]: svg(40) }, openAtLaunch: [DOC], serveAssets: true });
  await expect.poll(() => shownWidth(page)).toBe(40);

  await fake.setFile(page, IMAGE, svg(80));
  await openPath(page, DOC);

  await expect.poll(() => shownWidth(page)).toBe(80);
  expect(served.requests).toBe(2);
});

test("a reload from disk by the watcher shows an image edited since", async ({ page }) => {
  await serveImage(page);
  await launch(page, { files: { [DOC]: MARKDOWN, [IMAGE]: svg(40) }, openAtLaunch: [DOC], serveAssets: true });
  await expect.poll(() => shownWidth(page)).toBe(40);

  await fake.setFile(page, IMAGE, svg(80));
  await changeDocument(page, MARKDOWN, "A line added next to the new picture.");

  await expect.poll(() => shownWidth(page)).toBe(80);
});

test("a reload fetches no image that did not change, and the page stays put", async ({ page }) => {
  const served = await serveImage(page);
  const place = await readAtTheEnd(page);
  const before = served.requests;

  await changeDocument(page, LONG, "Added by a tool.");

  expect(await shownHeight(page)).toBe(700);
  expect(await scrollY(page)).toBe(place);
  expect(served.requests).toBe(before);
});

test("the page stays put while an edited image loads, through two reloads in a row", async ({ page }) => {
  const served = await serveImage(page);
  const place = await readAtTheEnd(page);

  served.hold = true;
  await fake.setFile(page, IMAGE, svg(80, 700));
  await changeDocument(page, LONG, "First change.");
  await expect.poll(() => served.waiting.length).toBeGreaterThan(0);
  expect(await shownWidth(page)).toBe(0); // still loading
  expect(await shownHeight(page)).toBe(700);
  expect(await scrollY(page)).toBe(place);

  await changeDocument(page, LONG, "Second change.");
  expect(await shownWidth(page)).toBe(0);
  expect(await shownHeight(page)).toBe(700);
  expect(await scrollY(page)).toBe(place);

  await served.release();
  await expect.poll(() => shownWidth(page)).toBe(80);
  expect(await scrollY(page)).toBe(place);
});

test("a loaded image takes its own new height, and a missing one keeps none", async ({ page }) => {
  const served = await serveImage(page);
  await readAtTheEnd(page);

  await fake.setFile(page, IMAGE, svg(80, 300));
  await changeDocument(page, LONG, "Shorter picture.");
  await expect.poll(() => shownWidth(page)).toBe(80);
  expect(await shownHeight(page)).toBe(300);

  served.missing = true;
  await fake.setFile(page, IMAGE, svg(90, 300));
  await changeDocument(page, LONG, "Broken picture.");
  await expect.poll(() => shownHeight(page)).toBeLessThan(100);
});
