/**
 * Markdown formatting shortcuts for the editor (#208): Cmd/Ctrl+B, I, K and
 * Shift+X. Each one turns the document and selection into a single
 * replacement, so the editor can apply it as one undoable edit.
 */

import type { TextSelection } from "./edit-history";

/** Replace `start`..`end` with `text`, then select `selection`. */
export interface FormatEdit {
  start: number;
  end: number;
  text: string;
  selection: TextSelection;
}

type Format = (doc: string, selection: TextSelection) => FormatEdit;

/** The selection without the whitespace at its ends. */
function trimmed(doc: string, { start, end }: TextSelection): TextSelection {
  while (start < end && /\s/.test(doc[start]!)) start++;
  while (end > start && /\s/.test(doc[end - 1]!)) end--;
  return { start, end };
}

/** Wraps the selection in `marker`, or removes the marker if the selection already has it. */
export function toggleEmphasis(doc: string, selection: TextSelection, marker: string): FormatEdit {
  // A double-click on Windows selects a word with its trailing space, and `**word **` is not bold.
  const { start, end } = trimmed(doc, selection);
  const length = marker.length;
  const selected = doc.slice(start, end);

  if (start >= length && doc.slice(start - length, start) === marker && doc.slice(end, end + length) === marker) {
    return { start: start - length, end: end + length, text: selected, selection: { start: start - length, end: end - length } };
  }
  if (selected.length >= 2 * length && selected.startsWith(marker) && selected.endsWith(marker)) {
    const inner = selected.slice(length, -length);
    return { start, end, text: inner, selection: { start, end: start + inner.length } };
  }
  return { start, end, text: marker + selected + marker, selection: { start: start + length, end: end + length } };
}

/** Makes the selection the text of a link and selects the url placeholder, ready to type over. */
export function insertLink(doc: string, selection: TextSelection): FormatEdit {
  const { start, end } = trimmed(doc, selection);
  const label = doc.slice(start, end);
  if (!label) return { start, end, text: "[](url)", selection: { start: start + 1, end: start + 1 } };
  const urlAt = start + label.length + "[](".length;
  return { start, end, text: `[${label}](url)`, selection: { start: urlAt, end: urlAt + "url".length } };
}

/** The formatting a Cmd/Ctrl shortcut applies, by the letter it was typed with. */
export function formatForShortcut(letter: string, shift: boolean): Format | undefined {
  if (shift) return letter === "x" ? (doc, selection) => toggleEmphasis(doc, selection, "~~") : undefined;
  if (letter === "b") return (doc, selection) => toggleEmphasis(doc, selection, "**");
  if (letter === "i") return (doc, selection) => toggleEmphasis(doc, selection, "_");
  if (letter === "k") return insertLink;
  return undefined;
}
