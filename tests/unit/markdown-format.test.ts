import { describe, expect, it } from "vitest";
import { formatForShortcut, insertLink, toggleEmphasis, type FormatEdit } from "../../src/lib/utils/markdown-format";

const sel = (start: number, end = start) => ({ start, end });

/** The document after `edit`, with `«` and `»` marking the selection it leaves. */
function apply(doc: string, edit: FormatEdit): string {
  const next = doc.slice(0, edit.start) + edit.text + doc.slice(edit.end);
  const { start, end } = edit.selection;
  return next.slice(0, start) + "«" + next.slice(start, end) + "»" + next.slice(end);
}

describe("toggleEmphasis", () => {
  it("wraps the selection and keeps the same words selected", () => {
    expect(apply("make it bold", toggleEmphasis("make it bold", sel(8, 12), "**"))).toBe("make it **«bold»**");
  });

  it("inserts an empty pair with the caret inside when nothing is selected", () => {
    expect(apply("a  b", toggleEmphasis("a  b", sel(2), "_"))).toBe("a _«»_ b");
  });

  it("removes the markers around the selection when pressed again", () => {
    expect(apply("make it **bold**", toggleEmphasis("make it **bold**", sel(10, 14), "**"))).toBe("make it «bold»");
  });

  it("removes the markers when they are part of the selection", () => {
    expect(apply("make it **bold**", toggleEmphasis("make it **bold**", sel(8, 16), "**"))).toBe("make it «bold»");
  });

  it("removes an empty pair around the caret", () => {
    expect(apply("a ~~~~ b", toggleEmphasis("a ~~~~ b", sel(4), "~~"))).toBe("a «» b");
  });

  it("leaves the spaces at the ends of the selection outside the markers", () => {
    // A double-click on Windows selects a word with its trailing space, and `**word **` is not bold.
    expect(apply("one two three", toggleEmphasis("one two three", sel(4, 8), "**"))).toBe("one **«two»** three");
  });

  it("italicises the text inside a bold run without touching the bold markers", () => {
    expect(apply("**bold**", toggleEmphasis("**bold**", sel(2, 6), "_"))).toBe("**_«bold»_**");
  });
});

describe("insertLink", () => {
  it("makes the selection the link text and selects the url placeholder", () => {
    expect(apply("see the docs", insertLink("see the docs", sel(8, 12)))).toBe("see the [docs](«url»)");
  });

  it("puts the caret in the empty link text when nothing is selected", () => {
    expect(apply("see ", insertLink("see ", sel(4)))).toBe("see [«»](url)");
  });
});

describe("formatForShortcut", () => {
  const doc = "word";
  const all = sel(0, 4);
  const result = (letter: string, shift: boolean) => {
    const format = formatForShortcut(letter, shift);
    return format && apply(doc, format(doc, all));
  };

  it("maps B, I, K and Shift+X to bold, italic, link and strikethrough", () => {
    expect(result("b", false)).toBe("**«word»**");
    expect(result("i", false)).toBe("_«word»_");
    expect(result("k", false)).toBe("[word](«url»)");
    expect(result("x", true)).toBe("~~«word»~~");
  });

  it("leaves every other shortcut alone", () => {
    expect(formatForShortcut("x", false)).toBeUndefined();
    expect(formatForShortcut("b", true)).toBeUndefined();
    expect(formatForShortcut("z", false)).toBeUndefined();
  });
});
