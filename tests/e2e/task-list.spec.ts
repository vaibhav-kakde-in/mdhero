import { test, expect } from "@playwright/test";
import { launch, fake } from "./support/app";

// #263: the checkbox is drawn with a background, and browsers leave backgrounds
// out when printing, so a checked box would come out empty on paper and in PDFs.

test("a checked task keeps its tick in print", async ({ page }) => {
  await launch(page, { files: { "/docs/a.md": "- [x] Done\n- [ ] Open\n" }, openAtLaunch: ["/docs/a.md"] });
  await page.emulateMedia({ media: "print" });
  const done = await page.locator(".task-list-item input").first().evaluate((el) => {
    const style = getComputedStyle(el);
    return { tick: style.backgroundImage.startsWith("url("), printed: style.getPropertyValue("print-color-adjust") };
  });

  expect(done).toEqual({ tick: true, printed: "exact" });
  expect(await fake.unknown(page)).toEqual([]);
});
