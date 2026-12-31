import MarkdownIt from "markdown-it";
import DOMPurify from "dompurify";
import taskLists from "markdown-it-task-lists";
import anchor from "markdown-it-anchor";
import texmath from "markdown-it-texmath";
import footnote from "markdown-it-footnote";
import katex from "katex";
import hljs from "highlight.js/lib/core";
import { convertFileSrc } from "@tauri-apps/api/core";
import { addDetails } from "./details";

// Register common languages
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import go from "highlight.js/lib/languages/go";
import bash from "highlight.js/lib/languages/bash";
import json from "highlight.js/lib/languages/json";
import yaml from "highlight.js/lib/languages/yaml";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import sql from "highlight.js/lib/languages/sql";
import markdown from "highlight.js/lib/languages/markdown";
import java from "highlight.js/lib/languages/java";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import shell from "highlight.js/lib/languages/shell";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import ini from "highlight.js/lib/languages/ini";
import swift from "highlight.js/lib/languages/swift";
import kotlin from "highlight.js/lib/languages/kotlin";
import ruby from "highlight.js/lib/languages/ruby";
import php from "highlight.js/lib/languages/php";
import plaintext from "highlight.js/lib/languages/plaintext";

/**
 * Heading id, the way GitHub and VS Code build it, so a `[text](#id)` table of
 * contents written for either one resolves here too. Unicode letters and digits
 * are kept: an ASCII-only `\w` stripped every accent, so `## Suites prévues`
 * became `suites-prvues` and its `#suites-prévues` link went nowhere.
 */
export function slugifyHeading(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, "")
    .replace(/\s/g, "-");
}

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("go", go);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("json", json);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("css", css);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("java", java);
hljs.registerLanguage("c", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("shell", shell);
hljs.registerLanguage("diff", diff);
hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("toml", ini);
hljs.registerLanguage("ini", ini);
hljs.registerLanguage("swift", swift);
hljs.registerLanguage("kotlin", kotlin);
hljs.registerLanguage("ruby", ruby);
hljs.registerLanguage("php", php);
hljs.registerLanguage("jsx", javascript);
hljs.registerLanguage("tsx", typescript);
// Also registers the `text` and `txt` aliases. Unregistered, those fences fell
// through to highlightAuto, which guessed a language and coloured prose.
hljs.registerLanguage("plaintext", plaintext);

export interface RenderResult {
  html: string;
  frontmatter: Record<string, unknown> | null;
  wordCount: number;
  /**
   * Absolute on-disk paths of every local image the document references, after
   * resolution against `baseDir`. The caller hands these to the `allow_assets`
   * command, which is the only way a file becomes fetchable by the webview's
   * asset protocol (issue #31) — and which serves only files inside the
   * document's own folder tree or a pinned folder, whatever this list says.
   */
  assetPaths: string[];
  /** True when the frontmatter declares `marp: true` — a Marp slide deck (#44). */
  isMarp: boolean;
}

/**
 * Whether a parsed frontmatter block marks the document as a Marp deck. The
 * naive frontmatter parser stores values as strings, so `marp: true` arrives as
 * the string `"true"`; accept both that and a real boolean.
 */
export function isMarpDoc(frontmatter: Record<string, unknown> | null): boolean {
  const v = frontmatter?.marp;
  return v === true || v === "true";
}

/** Matches a leading `---\n…\n---\n` frontmatter block (same shape renderFull strips). */
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/;

/**
 * Drop a byte-order mark at offset 0.
 *
 * U+FEFF there is an encoding *signature*, not document content — Notepad's
 * "UTF-8 with BOM" and many Windows tools prepend it. It is valid UTF-8, so
 * Rust's `read_to_string` and Swift's `String(contentsOf:)` both hand it
 * through untouched. markdown-it then sees `\uFEFF# Heading`, a line that no
 * longer begins with `#`, and *every* leading block construct degrades to a
 * paragraph — heading, list, blockquote, fenced code — taking frontmatter
 * parsing and Marp detection down with it (#122).
 *
 * Only offset 0 is stripped. Anywhere else U+FEFF is a legitimate zero-width
 * no-break space that belongs to the document.
 *
 * This lives in the pipeline rather than in the Rust read command because the
 * Quick Look extension never calls that command — it reads the file itself in
 * `quicklook/Preview.swift` and shares only this module. Stripping here is what
 * fixes both hosts at once.
 */
function stripBom(markdown: string): string {
  return markdown.charCodeAt(0) === 0xfeff ? markdown.slice(1) : markdown;
}

/**
 * Return the markdown body with any leading YAML-ish frontmatter block removed.
 * `renderFull` strips frontmatter internally, but the stored document content
 * keeps it — Marp slide splitting needs the body without it (#44).
 */
export function stripFrontmatter(markdown: string): string {
  const source = stripBom(markdown);
  const m = source.match(FRONTMATTER_RE);
  return m ? m[2] : source;
}

let md: MarkdownIt | null = null;
let initialized = false;

/**
 * Render a single newline as a line break (markdown-it `breaks`, #161), for
 * LLM output and notes written one item per line. Off by default, which is
 * standard Markdown: the app turns it on from the user's setting, and the
 * Quick Look extension, which never reads settings, always renders without it.
 * The `<br>` comes from markdown-it's own renderer, so `html: false` still
 * escapes any `<br>` typed in the document.
 */
let hardBreaks = false;

/** Turn hard line breaks on or off. Returns true when the value changed, so a
 *  caller knows whether already-rendered documents need rendering again. */
export function setHardLineBreaks(on: boolean): boolean {
  if (on === hardBreaks) return false;
  hardBreaks = on;
  md?.set({ breaks: on });
  return true;
}

/**
 * Stamp top-level block elements with `data-source-line="N"` (0-indexed line in
 * source markdown). Used by the scroll-sync logic to map view ↔ raw ↔ editor.
 */
function addSourceLinePlugin(mdInstance: MarkdownIt) {
  mdInstance.core.ruler.push("source-line", (state) => {
    for (const token of state.tokens) {
      if (token.map && token.level === 0 && token.type.endsWith("_open")) {
        token.attrSet("data-source-line", String(token.map[0]));
      }
    }
  });
}

/**
 * Stamp each task-list item with `data-task-line="N"`: the 0-indexed line of
 * its `[ ]` marker in the document as stored, frontmatter included
 * (`env.lineOffset` is the number of lines `renderFull` stripped before the
 * body). Clicking a checkbox in View mode rewrites only that line (see
 * utils/task-toggle.ts). Unlike `data-source-line`, this covers nested items,
 * which the toggle needs too.
 */
function addTaskLinePlugin(mdInstance: MarkdownIt) {
  mdInstance.core.ruler.push("task-line", (state) => {
    const offset: number = state.env?.lineOffset ?? 0;
    const tokens = state.tokens;
    for (let i = 0; i + 1 < tokens.length; i++) {
      const item = tokens[i];
      if (item.type !== "list_item_open" || !item.attrGet("class")?.includes("task-list-item")) continue;
      // The plugin only marks an item whose first child is the paragraph that
      // starts with the marker, so that paragraph's first line holds it.
      const map = tokens[i + 1].map;
      if (map) item.attrSet("data-task-line", String(map[0] + offset));
    }
  });
}

// Text-bearing blocks that should auto-detect direction. Code and math are
// deliberately excluded — they must stay LTR regardless of surrounding text.
const DIR_AUTO_BLOCKS = new Set([
  "paragraph_open",
  "heading_open",
  "blockquote_open",
  "list_item_open",
  "summary_open",
  "footnote_open",
  "td_open",
  "th_open",
]);

// A paragraph whose whole content is `<div dir="rtl">` / `<div dir="ltr">` (any
// other attributes tolerated and ignored) or `</div>`. Raw HTML is disabled in
// the renderer, so these arrive as ordinary paragraphs of text; we recognise
// exactly these two shapes and nothing else.
//
// Two guards keep this linear in the input, because the renderer runs on the
// UI thread and a document is attacker-controlled: the tag shape is checked
// with a pattern that has no overlapping quantifiers, and the `dir` value is
// then read from the attribute text by a second bounded search. A wrapper line
// is a few dozen characters, so anything longer is not even inspected.
const DIR_WRAPPER_MAX_LEN = 256;
const DIR_WRAPPER_TAG = /^<div(?:\s[^>]*)?>$/i;
const DIR_WRAPPER_VALUE = /(?:^|\s)dir\s*=\s*["']?(rtl|ltr)["']?(?=\s|>|$)/i;
const DIR_WRAPPER_CLOSE = /^<\/div\s*>$/i;

/** "rtl" / "ltr" when `content` is exactly a direction wrapper line, else null. */
function wrapperDirection(content: string): "rtl" | "ltr" | null {
  if (content.length > DIR_WRAPPER_MAX_LEN || !DIR_WRAPPER_TAG.test(content)) return null;
  const m = content.slice(4, -1).match(DIR_WRAPPER_VALUE);
  return m ? (m[1].toLowerCase() as "rtl" | "ltr") : null;
}

/**
 * Whether `token` is the paragraph a list item, footnote or quote starts with.
 * It gets no `dir` of its own: `auto` looks past children that have one, so an
 * item whose text was all in such paragraphs always came out left-to-right,
 * with its bullet, number or bar on the wrong side (#220). Without it the
 * container reads this paragraph's text, and the paragraph inherits the answer.
 */
function opensContainer(previous: { type: string } | undefined, token: { type: string }): boolean {
  return (
    token.type === "paragraph_open" &&
    (previous?.type === "list_item_open" ||
      previous?.type === "footnote_open" ||
      previous?.type === "blockquote_open")
  );
}

/**
 * Give each text-bearing block a direction (#64, #95).
 *
 * By default that is `dir="auto"`: the block picks its own base direction from
 * its first strong-directional character, so RTL paragraphs (Hebrew/Arabic)
 * right-align on their own, like the browser and VSCode, without forcing a
 * whole-document direction. Mixed LTR/RTL docs resolve per block.
 *
 * Authors of RTL documents also write `<div dir="rtl">` … `</div>` around
 * sections, the way GitHub renders them. Raw HTML stays off in this renderer,
 * so those lines would otherwise print as literal text; instead a paragraph
 * that is exactly such a wrapper line is dropped and every block inside gets
 * that explicit direction. That also covers what `auto` gets wrong on its own —
 * a Persian paragraph beginning with a product name or a number. Nothing else
 * about HTML changes. `dir` is a standard global attribute, so DOMPurify keeps
 * it. A `</div>` with no open wrapper stays as text.
 */
function addDirPlugin(mdInstance: MarkdownIt) {
  mdInstance.core.ruler.push("dir", (state) => {
    const tokens = state.tokens;
    const kept: typeof tokens = [];
    const stack: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      // A wrapper is a paragraph of its own. `hidden` paragraphs are the
      // implicit ones inside tight list items; a `<div>` typed as a bullet is
      // text, not a wrapper, so bullets never vanish.
      if (
        token.type === "paragraph_open" &&
        !token.hidden &&
        tokens[i + 1]?.type === "inline" &&
        tokens[i + 2]?.type === "paragraph_close"
      ) {
        const content = tokens[i + 1].content.trim();
        const open = wrapperDirection(content);
        if (open) {
          stack.push(open);
          i += 2;
          continue;
        }
        if (
          stack.length > 0 &&
          content.length <= DIR_WRAPPER_MAX_LEN &&
          DIR_WRAPPER_CLOSE.test(content)
        ) {
          stack.pop();
          i += 2;
          continue;
        }
      }
      if (DIR_AUTO_BLOCKS.has(token.type)) {
        if (stack.length > 0) token.attrSet("dir", stack[stack.length - 1]);
        else if (!opensContainer(kept[kept.length - 1], token)) token.attrSet("dir", "auto");
      }
      kept.push(token);
    }
    state.tokens = kept;
  });
}

function addFootnotes(mdInstance: MarkdownIt) {
  mdInstance.use(footnote);
  // A bare superscript number, as GitHub shows it, rather than the plugin's `[1]`
  // or `[1:1]` for a note cited twice.
  mdInstance.renderer.rules.footnote_caption = (tokens, idx) => String(tokens[idx].meta.id + 1);
  // The plugin writes the note's <li> itself and leaves out the token's
  // attributes, so add the direction addDirPlugin gave it (auto, rtl or ltr).
  const openNote = mdInstance.renderer.rules.footnote_open!;
  mdInstance.renderer.rules.footnote_open = (tokens, idx, ...rest) =>
    openNote(tokens, idx, ...rest).replace(/>$/, ` dir="${tokens[idx].attrGet("dir") ?? "auto"}">`);
}

/**
 * Build the one markdown-it instance every render goes through. There used to
 * be two copies of this setup (here and a fallback in `renderFull`), so an
 * option added to one could silently be missing from the other.
 */
function buildRenderer(): MarkdownIt {
  const instance = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: hardBreaks,
    highlight: (str, lang) => {
      if (lang && lang !== "mermaid" && hljs.getLanguage(lang)) {
        try {
          return hljs.highlight(str, { language: lang }).value;
        } catch {}
      }
      // No language, or one with no registered grammar: shown plain, as GitHub
      // does (#158). Returning "" lets markdown-it escape the block as text.
      // highlightAuto guessed instead, and read prose as Rust (apostrophes as
      // lifetimes) and short snippets as anything.
      return "";
    },
  });

  instance.use(texmath, {
    engine: katex,
    delimiters: "dollars",
  });

  instance.use(taskLists, { enabled: false, label: true });
  addFootnotes(instance);
  addDetails(instance);
  instance.use(anchor, { permalink: false, slugify: slugifyHeading });
  addSourceLinePlugin(instance);
  addTaskLinePlugin(instance);
  addDirPlugin(instance);
  return instance;
}

export async function initRenderer(): Promise<void> {
  if (initialized) return;
  md = buildRenderer();
  initialized = true;
}

export function render(markdown: string, baseDir?: string): string {
  return renderFull(markdown, baseDir).html;
}

export function renderFull(markdown: string, baseDir?: string): RenderResult {
  if (!md) {
    // Auto-init synchronously if not yet initialized
    md = buildRenderer();
    initialized = true;
  }

  // A leading BOM would make the first block unparseable; see stripBom (#122).
  // Dropping it cannot shift `data-source-line`, since it removes no newline.
  const source = stripBom(markdown);

  // Extract frontmatter
  let content = source;
  let frontmatter: Record<string, unknown> | null = null;
  const fmMatch = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (fmMatch) {
    try {
      const data: Record<string, unknown> = {};
      fmMatch[1].split("\n").forEach((line) => {
        const colonIdx = line.indexOf(":");
        if (colonIdx > 0) {
          const key = line.slice(0, colonIdx).trim();
          let val: unknown = line.slice(colonIdx + 1).trim();
          if (typeof val === "string" && val.startsWith("[") && val.endsWith("]")) {
            val = val.slice(1, -1).split(",").map((s) => s.trim());
          }
          if (typeof val === "string" && ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))) {
            val = val.slice(1, -1);
          }
          if (key) data[key] = val;
        }
      });
      if (Object.keys(data).length > 0) {
        frontmatter = data;
        content = fmMatch[2];
      }
    } catch {
      // Not valid frontmatter
    }
  }

  const wordCount = content.trim().split(/\s+/).filter(Boolean).length;

  const lineOffset = source.slice(0, source.length - content.length).split("\n").length - 1;
  const raw = md.render(content, { lineOffset });
  let html = DOMPurify.sanitize(raw, {
    ADD_TAGS: [
      "pre", "code", "math", "mrow", "mi", "mo", "mn", "msup", "msub",
      "mfrac", "mover", "munder", "msqrt", "mtable", "mtr", "mtd",
      "annotation", "semantics", "mspace", "mtext", "mpadded",
      "svg", "path", "line", "rect", "circle", "g", "text", "defs",
      "marker", "polygon", "polyline", "foreignObject",
    ],
    ADD_ATTR: [
      "class", "style", "xmlns", "viewBox", "d", "fill", "stroke",
      "stroke-width", "transform", "x", "y", "width", "height",
      "text-anchor", "dominant-baseline", "font-size", "font-family",
      "marker-end", "id", "aria-hidden", "focusable", "role",
      "mathvariant", "encoding",
    ],
  });

  const assetPaths: string[] = [];
  if (baseDir) {
    html = resolveRelativeImages(html, baseDir, assetPaths);
  }

  return { html, frontmatter, wordCount, assetPaths, isMarp: isMarpDoc(frontmatter) };
}

/**
 * Versions stamped on local image URLs. The asset protocol answers with no
 * caching headers, so the webview keeps an image it has decoded and serves it
 * again for as long as the URL stays the same: an image edited on disk kept its
 * old picture through any number of reopens. An image gets a new version, and
 * so a new URL, only when its file changed: the others keep theirs and are not
 * fetched again. Versions start from the clock so a restart never reuses an old
 * URL.
 */
let latestVersion = Date.now();
const firstVersion = latestVersion;
const localAssets = new Map<string, { modified: number | null; version: number }>();

/**
 * Record when each local image was last modified (in ms, absent for a file that
 * can't be served). Returns true when one changed since it was last recorded:
 * HTML rendered before the call then holds an outdated URL for it.
 */
export function recordLocalAssets(paths: string[], modified: Record<string, number>): boolean {
  let changed = false;
  for (const path of new Set(paths)) {
    const now = modified[path] ?? null;
    const known = localAssets.get(path);
    if (known?.modified === now) continue;
    localAssets.set(path, { modified: now, version: known ? ++latestVersion : firstVersion });
    if (known) changed = true;
  }
  return changed;
}

/** The asset protocol URL for a local file, stamped with its version. Tauri
 *  resolves the file from the URL's path only, so the query is ignored. */
function localAssetUrl(imagePath: string): string {
  return `${convertFileSrc(imagePath)}?v=${localAssets.get(imagePath)?.version ?? firstVersion}`;
}

function resolveRelativeImages(html: string, baseDir: string, collected: string[]): string {
  return html.replace(
    /(<img\s[^>]*?\bsrc=")(?!https?:\/\/|data:|blob:|asset:|file:)([^"]+)(")/gi,
    (_match, before, src, after) => {
      const imagePath = resolveLocalPath(src, baseDir);
      try {
        const url = `${before}${localAssetUrl(imagePath)}${after}`;
        collected.push(imagePath);
        return url;
      } catch {
        return `${before}${src}${after}`;
      }
    }
  ).replace(
    /(<(?:img|source)\s[^>]*?\bsrcset=")([^"]+)(")/gi,
    (_match, before, srcset, after) => `${before}${resolveSrcset(srcset, baseDir, collected)}${after}`
  );
}

function resolveSrcset(srcset: string, baseDir: string, collected: string[]): string {
  return srcset
    .split(",")
    .map((candidate) => {
      const trimmed = candidate.trim();
      if (!trimmed) return trimmed;

      const [src, ...descriptor] = trimmed.split(/\s+/);
      if (isExternalSrc(src)) return trimmed;

      try {
        const imagePath = resolveLocalPath(src, baseDir);
        const converted = localAssetUrl(imagePath);
        collected.push(imagePath);
        return [converted, ...descriptor].join(" ");
      } catch {
        return trimmed;
      }
    })
    .join(", ");
}

function isExternalSrc(src: string): boolean {
  return /^(?:https?:\/\/|data:|blob:|asset:|file:)/i.test(src);
}
/**
 * Resolve a local path (image src or markdown link href) against `baseDir`.
 * Decodes `%20`, passes absolute/Windows paths through, and normalizes `./`,
 * `../`, and mixed separators. Shared by image rendering and local-file links
 * (issue #30) so there's a single resolution implementation.
 */
export function resolveLocalPath(src: string, baseDir: string): string {
  const decodedSrc = decodeImageSrc(src);
  if (isAbsolutePath(decodedSrc)) return decodedSrc;
  return normalizePath(`${baseDir}/${decodedSrc}`);
}

function decodeImageSrc(src: string): string {
  try {
    return decodeURI(src);
  } catch {
    return src;
  }
}

function isAbsolutePath(path: string): boolean {
  return path.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\");
}

function normalizePath(path: string): string {
  const isUnc = path.startsWith("\\\\");
  const isWindowsPath = isUnc || /^[a-zA-Z]:[\\/]/.test(path);
  const separator = isWindowsPath ? "\\" : "/";
  const normalized = path.replace(/[\\/]+/g, separator);
  const prefix = isUnc
    ? "\\\\"
    : normalized.startsWith(separator)
      ? separator
      : "";
  const parts = normalized.split(separator);
  const stack: string[] = [];
  // Do not pop server or share when normalizing `..` on a UNC path.
  const minDepth = isUnc ? 2 : 0;

  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === ".." && stack.length > minDepth && stack[stack.length - 1] !== "..") {
      stack.pop();
    } else if (part !== ".." || !prefix) {
      stack.push(part);
    }
  }

  return `${prefix}${stack.join(separator)}`;
}

export function isInitialized(): boolean {
  return initialized;
}
