import { describe, expect, it } from "vitest";
import { highlightMarkdownLines } from "../../src/lib/utils/markdown-highlight";

/**
 * Every inline construct looks ahead for its closer, so a line of openers with
 * no closers used to cost quadratic time. The whole document is highlighted on
 * every keystroke, and 20 such lines (195 KB) froze editing for 2–4 s per key.
 * The scan now runs under a per-line work budget (STEPS_PER_CHAR).
 *
 * A fixed millisecond limit was flaky: each case was timed once, cold, while
 * the rest of the suite ran in parallel, and took 500–750 ms that way against
 * 20–60 ms on its own. So each case is now timed against ordinary text of the
 * same length, warmed up, fastest of five runs each. The two are measured in
 * turn, ordinary then pathological, five times over: timing all of one and then
 * all of the other let a burst of load land on the longer measurement alone,
 * and that still failed about 1 run in 8. These run at 1–15× ordinary text; the
 * old quadratic behaviour runs at 290× and more.
 */
const SLOWER_THAN_ORDINARY = 40;
const ORDINARY = "Some **bold** and _em_ with `code` and [a link](https://x.org). ";

/** Fastest of five runs each, alternating, so load hits both texts alike. */
function slowdown(text: string, ordinary: string): number {
  highlightMarkdownLines(ordinary);
  highlightMarkdownLines(text);
  let bestText = Infinity;
  let bestOrdinary = Infinity;
  for (let i = 0; i < 5; i++) {
    let start = performance.now();
    highlightMarkdownLines(ordinary);
    bestOrdinary = Math.min(bestOrdinary, performance.now() - start);
    start = performance.now();
    highlightMarkdownLines(text);
    bestText = Math.min(bestText, performance.now() - start);
  }
  return bestText / bestOrdinary;
}
const PATHOLOGICAL: [string, string][] = [
  ["unmatched [", "[".repeat(9999)],
  ["[ with one ] at the end", "[".repeat(9998) + "]"],
  ["unclosed link destinations", "[a](".repeat(2499)],
  ["* openers", "*a ".repeat(3333)],
  ["* openers with a mismatched closer", "*a ".repeat(3332) + "a**"],
  ["_ openers", "_a ".repeat(3333)],
  ["~~ openers", "~~a ".repeat(2499)],
  ["$ math openers", "$a ".repeat(3333)],
];

describe("pathological lines stay fast", () => {
  it.each(PATHOLOGICAL)("%s", (_label, line) => {
    const text = Array(20).fill(line).join("\n");
    const ordinary = Array(20).fill(ORDINARY.repeat(Math.ceil(line.length / ORDINARY.length)).slice(0, line.length)).join("\n");
    expect(highlightMarkdownLines(text)).toHaveLength(20);
    expect(slowdown(text, ordinary)).toBeLessThan(SLOWER_THAN_ORDINARY);
  });
});

describe("a line that runs out of budget", () => {
  const line = "# " + "*a ".repeat(3333);
  const [html] = highlightMarkdownLines(line);

  it("keeps its block syntax coloured", () => {
    expect(html.startsWith('<span class="md-heading">')).toBe(true);
  });

  it("still contains every character of the source, escaped", () => {
    const text = html.replace(/<\/?[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    expect(text).toBe(line);
  });
});

describe("ordinary text is untouched by the budget", () => {
  it("highlights a long realistic paragraph in full", () => {
    const line = "Some **bold** and _em_ with `code` and [a link](https://x.org). ".repeat(150);
    const [html] = highlightMarkdownLines(line);
    expect(html.match(/md-strong/g)).toHaveLength(150);
    expect(html.match(/md-code/g)).toHaveLength(150);
  });
});
