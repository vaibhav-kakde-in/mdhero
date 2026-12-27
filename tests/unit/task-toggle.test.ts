import { describe, it, expect, vi } from "vitest";
import { toggleTaskLine } from "../../src/lib/utils/task-toggle";

// No DOM in the unit env, so DOMPurify is a passthrough, as in footnotes.test.ts.
vi.mock("dompurify", () => ({ default: { sanitize: (html: string) => html } }));

const { renderFull } = await import("../../src/lib/renderer/pipeline");

/** Each rendered task item: the line it names and whether its box is checked. */
function renderedTasks(text: string): { line: number; checked: boolean }[] {
  const html = renderFull(text).html;
  const items = [...html.matchAll(/<li class="task-list-item"[^>]*?data-task-line="(\d+)"[^>]*>(?:<label>)?<input class="task-list-item-checkbox"( checked="")?/g)];
  return items.map((m) => ({ line: Number(m[1]), checked: !!m[2] }));
}

describe("toggleTaskLine", () => {
  it("changes only the character between the brackets", () => {
    expect(toggleTaskLine("- [ ] a\n- [ ] b\n", 1, true)).toBe("- [ ] a\n- [x] b\n");
    expect(toggleTaskLine("- [x] a\n", 0, false)).toBe("- [ ] a\n");
  });

  it("unchecks an upper-case X", () => {
    expect(toggleTaskLine("* [X] a", 0, false)).toBe("* [ ] a");
  });

  it("keeps CRLF line endings and the rest of the file", () => {
    const text = "# T\r\n\r\n1. [ ] one\r\n2) [ ] two\r\n";
    expect(toggleTaskLine(text, 3, true)).toBe("# T\r\n\r\n1. [ ] one\r\n2) [x] two\r\n");
  });

  it("finds the marker behind blockquotes, indentation and a parent's marker", () => {
    expect(toggleTaskLine("> - [ ] quoted", 0, true)).toBe("> - [x] quoted");
    expect(toggleTaskLine(">> \t+ [ ] deep", 0, true)).toBe(">> \t+ [x] deep");
    expect(toggleTaskLine("    - [ ] nested", 0, true)).toBe("    - [x] nested");
    expect(toggleTaskLine("- - [ ] same line", 0, true)).toBe("- - [x] same line");
  });

  it("refuses a line that is not what was rendered", () => {
    // Already in the state the click asks for: the screen was out of date.
    expect(toggleTaskLine("- [x] a", 0, true)).toBeNull();
    expect(toggleTaskLine("- [ ] a", 0, false)).toBeNull();
    // No task marker on the line, or no such line.
    expect(toggleTaskLine("- plain item", 0, true)).toBeNull();
    expect(toggleTaskLine("- [ ]no space", 0, true)).toBeNull();
    expect(toggleTaskLine("- [ ] a", 1, true)).toBeNull();
    expect(toggleTaskLine("- [ ] a", -1, true)).toBeNull();
    expect(toggleTaskLine("- [ ] a", 0.5, true)).toBeNull();
  });

  it("leaves a link or code that only looks like a task alone", () => {
    expect(toggleTaskLine("- see `[ ] x` here", 0, true)).toBeNull();
    expect(toggleTaskLine("- a [ ] b", 0, true)).toBeNull();
  });
});

describe("data-task-line", () => {
  it("names each task's line in the stored text, frontmatter and nesting included", () => {
    const text = [
      "---", //            0
      "title: Plan", //    1
      "---", //            2
      "# Plan", //         3
      "", //               4
      "- [ ] top", //      5
      "  - [x] nested", // 6
      "- plain", //        7
      "", //               8
      "> 1. [X] quoted", //9
      "", //               10
      "```", //            11
      "- [ ] in code", //  12
      "```", //            13
      "- [ ] last", //     14
    ].join("\n");
    expect(renderedTasks(text)).toEqual([
      { line: 5, checked: false },
      { line: 6, checked: true },
      { line: 9, checked: true },
      { line: 14, checked: false },
    ]);
  });

  it("points at a line the toggle accepts, for every task in the fixtures", () => {
    const docs = [
      "\uFEFF- [ ] after a BOM\n- [x] two\n",
      "---\r\na: 1\r\n---\r\n\r\n- [ ] crlf\r\n  - [ ] nested crlf\r\n",
      "1. [ ] loose\n\n2. [x] list\n\n   - [ ] child\n",
      "- - [ ] parent's line\n",
      // The item's text starts on the line after its marker, which is the line
      // the parser gives, so the toggle takes a line without a list marker.
      "-\n  [ ] next line\n",
      "Text\n\n* [ ] star\n+ [X] plus\n",
    ];
    for (const doc of docs) {
      const tasks = renderedTasks(doc);
      expect(tasks.length).toBeGreaterThan(0);
      for (const { line, checked } of tasks) {
        const next = toggleTaskLine(doc, line, !checked);
        expect(next, `${JSON.stringify(doc)} line ${line}`).not.toBeNull();
        expect(next!.length).toBe(doc.length);
        expect(renderedTasks(next!).find((t) => t.line === line)?.checked).toBe(!checked);
      }
    }
  });

  it("is not set on an item that is not a task", () => {
    expect(renderFull("- [ ]no space\n- plain\n").html).not.toContain("data-task-line");
  });
});
