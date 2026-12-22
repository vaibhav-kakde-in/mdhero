// Keeps the page still while images are fetched again.
//
// A reload from disk replaces the whole article. An image whose file changed
// comes back under a new URL, so until it has loaded it has no height: the page
// gets shorter, and a reader near the end is moved up to fit and left there.
// Some web views correct that themselves (scroll anchoring), WebKit on macOS 15
// does not. So each image that was on screen before the swap keeps the height
// it had until its new picture is in.

/** Heights by image, in document order: one image can be shown several times. */
export type ImageHeights = Map<string, number[]>;

/** Images currently held at an old height, still waiting for their picture. */
const held = new WeakSet<HTMLImageElement>();

/** What the image is, whatever version of its file the URL asks for. */
function imageKey(img: HTMLImageElement): string {
  return (img.getAttribute("src") ?? "").replace(/\?v=\d+$/, "");
}

/** The heights of the images shown in `root`. One that has not loaded yet
 *  counts only if it is held: two reloads in a row must not lose its height. */
export function readImageHeights(root: HTMLElement): ImageHeights {
  const heights: ImageHeights = new Map();
  for (const img of root.querySelectorAll("img")) {
    const shown = (img.complete && img.naturalWidth > 0) || held.has(img);
    const list = heights.get(imageKey(img)) ?? [];
    list.push(shown ? img.getBoundingClientRect().height : 0);
    heights.set(imageKey(img), list);
  }
  return heights;
}

/** Give the images of `root` that are still loading the height they had, until
 *  they load or fail. */
export function holdImageHeights(root: HTMLElement, heights: ImageHeights): void {
  const seen = new Map<string, number>();
  for (const img of root.querySelectorAll("img")) {
    const key = imageKey(img);
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    const height = heights.get(key)?.[index];
    if (!height || img.complete) continue;

    const own = img.style.height;
    const release = () => {
      held.delete(img);
      img.style.height = own;
      img.removeEventListener("load", release);
      img.removeEventListener("error", release);
    };
    held.add(img);
    img.style.height = `${height}px`;
    img.addEventListener("load", release);
    img.addEventListener("error", release);
  }
}
