import type MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";

/**
 * Collapsible sections (#266): `<details>` … `</details>` with an optional
 * `<summary>`, as GitHub renders them, with raw HTML still off.
 *
 * Exactly these lines are recognised; what is between them is ordinary
 * Markdown. #security: nothing typed in a tag reaches the output. The only
 * attribute ever emitted is a bare `open`; every other tag and attribute in the
 * document stays escaped text, and DOMPurify still runs on the result.
 *
 * A document is attacker-controlled and rendered on the UI thread, so the work
 * stays linear: the tags are paired in one pass over the lines, sections nest
 * at most MAX_DEPTH deep, and the patterns have no overlapping quantifiers and
 * see only MAX_TAG or MAX_SUMMARY characters. A `<details>` without its closing
 * line stays text, so it can't swallow the rest of the document.
 */
const MAX_DEPTH = 20;
const MAX_TAG = 256;
const MAX_SUMMARY = 4096;
const MAX_SUMMARY_LINES = 20;

const OPEN_TAG = /^<details(\s[^>]*)?>/i;
const CLOSE_LINE = /^<\/details\s*>$/i;
const SUMMARY = /^<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary\s*>([\s\S]*)$/i;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
/** Plain formatting tags allowed inside a summary, without attributes. */
const SUMMARY_TAG = /<(\/?)(b|strong|i|em|code|h[1-6])>/gi;

/** Which line closes each `<details>` line, skipping fenced code. */
function pairLines(src: string): Map<number, number> {
  const pairs = new Map<number, number>();
  if (!/<details/i.test(src)) return pairs;
  const open: number[] = [];
  let fence = "";
  src.split("\n").forEach((raw, n) => {
    const line = raw.trim();
    const mark = FENCE.exec(line);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = "";
      return;
    }
    if (mark) {
      if (mark[1][0] === "~" || !mark[2].includes("`")) fence = mark[1];
      return;
    }
    if (OPEN_TAG.test(line.slice(0, MAX_TAG)) && !/<\/details/i.test(line)) open.push(n);
    else if (line.length <= MAX_TAG && CLOSE_LINE.test(line) && open.length > 0) pairs.set(open.pop()!, n);
  });
  return pairs;
}

const pairsOf = new WeakMap<StateBlock, Map<number, number>>();
const depthOf = new WeakMap<StateBlock, number>();

function isOpenAttr(attrs: string): boolean {
  return /(?:^|\s)open(?=[\s=/]|$)/i.test(attrs.replace(/"[^"]*"|'[^']*'/g, '""'));
}

function detailsRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  const start = state.bMarks[startLine] + state.tShift[startLine];
  if (state.src.charCodeAt(start) !== 0x3c /* < */) return false;
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code

  let pairs = pairsOf.get(state);
  if (!pairs) pairsOf.set(state, (pairs = pairLines(state.src)));
  const closeLine = pairs.get(startLine);
  if (closeLine === undefined || closeLine >= endLine) return false;
  if (silent) return true;

  const depth = depthOf.get(state) ?? 0;
  if (depth >= MAX_DEPTH) return false;
  // Inside a list item, all of it has to belong to that item.
  for (let l = startLine; l <= closeLine; l++) {
    if (!state.isEmpty(l) && state.sCount[l] < state.blkIndent) return false;
  }

  const text = (l: number) => state.src.slice(state.bMarks[l] + state.tShift[l], state.eMarks[l]).trim();
  const first = text(startLine);
  const tag = OPEN_TAG.exec(first.slice(0, MAX_TAG));
  if (!tag) return false;

  // The summary follows on the same line or on the next one that isn't blank.
  let rest = first.slice(tag[0].length).trim();
  let next = startLine + 1;
  let summary: string | null = null;
  let from = startLine;
  if (!rest) {
    while (next < closeLine && state.isEmpty(next)) next++;
    from = next;
  }
  let candidate = rest || (from < closeLine ? text(from) : "");
  if (/^<summary[\s>]/i.test(candidate)) {
    let last = from;
    while (
      !/<\/summary/i.test(candidate) &&
      last + 1 < closeLine &&
      last - from < MAX_SUMMARY_LINES &&
      candidate.length <= MAX_SUMMARY &&
      !state.isEmpty(last + 1)
    ) {
      candidate += "\n" + text(++last);
    }
    const found = candidate.length <= MAX_SUMMARY ? SUMMARY.exec(candidate) : null;
    if (found) {
      summary = found[1].trim();
      rest = found[2].trim();
      next = last + 1;
    }
  }

  const open = state.push("details_open", "details", 1);
  open.block = true;
  open.map = [startLine, closeLine + 1];
  if (isOpenAttr(tag[1] ?? "")) open.attrSet("open", "");

  if (summary) {
    state.push("summary_open", "summary", 1).map = [startLine, next];
    const content = state.push("summary_text", "", 0);
    content.content = summary;
    content.children = [];
    state.push("summary_close", "summary", -1);
  }
  if (rest) {
    state.push("paragraph_open", "p", 1).map = [startLine, next];
    const inline = state.push("inline", "", 0);
    inline.content = rest;
    inline.map = [startLine, next];
    inline.children = [];
    state.push("paragraph_close", "p", -1);
  }

  if (next < closeLine) {
    const { parentType, lineMax } = state;
    state.lineMax = closeLine;
    depthOf.set(state, depth + 1);
    state.md.block.tokenize(state, next, closeLine);
    depthOf.set(state, depth);
    state.parentType = parentType;
    state.lineMax = lineMax;
  }
  state.push("details_close", "details", -1).block = true;
  state.line = closeLine + 1;
  return true;
}

/** Inline Markdown plus the few formatting tags above. An unpaired tag is text. */
function parseSummary(content: string, md: MarkdownIt, env: unknown, make: typeof Token): Token[] {
  const tags = [...content.matchAll(SUMMARY_TAG)].map((m) => ({
    close: m[1] === "/",
    name: m[2].toLowerCase(),
    from: m.index!,
    to: m.index! + m[0].length,
    pair: -1,
  }));
  const open: number[] = [];
  tags.forEach((t, i) => {
    if (!t.close) open.push(i);
    else if (open.length > 0 && tags[open[open.length - 1]].name === t.name) {
      const o = open.pop()!;
      tags[o].pair = i;
      t.pair = o;
    }
  });

  const out: Token[] = [];
  const addText = (s: string) => {
    if (!s) return;
    const children: Token[] = [];
    md.inline.parse(s, md, env, children);
    out.push(...children);
  };
  let at = 0;
  for (let i = 0; i < tags.length; i++) {
    const t = tags[i];
    if (t.pair === -1) continue;
    addText(content.slice(at, t.from));
    at = t.to;
    if (t.name === "code") {
      const end = tags[t.pair];
      const code = new make("code_inline", "code", 0);
      code.content = content.slice(t.to, end.from);
      out.push(code);
      at = end.to;
      i = t.pair;
      continue;
    }
    // A heading inside a summary is shown bold: it must not become an anchor.
    const type = t.name === "i" || t.name === "em" ? "em" : "strong";
    out.push(new make(`${type}_${t.close ? "close" : "open"}`, type, t.close ? -1 : 1));
  }
  addText(content.slice(at));
  return out;
}

export function addDetails(md: MarkdownIt): void {
  // Like raw HTML blocks in CommonMark, these lines may directly follow a
  // paragraph or a list.
  md.block.ruler.before("html_block", "details", detailsRule, { alt: ["paragraph", "reference", "blockquote"] });
  // After the inline pass, so links defined anywhere in the document resolve;
  // from then on it is an ordinary inline token.
  md.core.ruler.after("inline", "details_summary", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "summary_text") continue;
      token.type = "inline";
      token.children = parseSummary(token.content, state.md, state.env, state.Token);
    }
  });
}
