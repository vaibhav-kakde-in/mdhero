// A task item's marker line: any blockquote `>` and list markers that open it
// (`- - [ ]` puts a nested item on its parent's line; an item whose text
// starts on the line after its `-` has none), then `[ ]`, `[x]` or `[X]` and
// the space markdown-it-task-lists requires after it.
const TASK_MARKER = /^(\uFEFF?(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*[ \t]*\[)([ xX])\](?=[ \t])/;

/**
 * `text` with the task on 0-indexed `line` set to `checked`, changing only the
 * one character between its brackets. Returns null when that line holds no
 * task marker, or one already in the other state than the click assumed: the
 * text is not what was rendered, and nothing should be written from it.
 */
export function toggleTaskLine(text: string, line: number, checked: boolean): string | null {
  if (!Number.isInteger(line) || line < 0) return null;
  let start = 0;
  for (let i = 0; i < line; i++) {
    const nl = text.indexOf("\n", start);
    if (nl === -1) return null;
    start = nl + 1;
  }
  const end = text.indexOf("\n", start);
  const m = text.slice(start, end === -1 ? text.length : end).match(TASK_MARKER);
  if (!m || (m[2] !== " ") === checked) return null;
  const at = start + m[1].length;
  return text.slice(0, at) + (checked ? "x" : " ") + text.slice(at + 1);
}
