import { codeRanges, inCode } from './codeRegions';
import { findMath } from './math';

/**
 * Milkdown serializes through remark (`mdast-util-to-markdown`), which
 * escapes every `[` in text: `[TODO] call Anna` comes back as
 * `\[TODO] call Anna` once its paragraph is edited in the visual pane. Remark
 * does this because a bare `[label]` turns into a link when a definition
 * `[label]: url` exists anywhere in the document. Milkdown 7.25 made it
 * consistent (7.23 skipped it when a mark followed in the paragraph).
 *
 * This finds the backslashes that can go without changing what the document
 * means, so a visual edit writes `[TODO]` the way the user typed it. It is a
 * syntactic first pass only: keepSourceStyle drops them block by block and
 * keeps a block's change only when Milkdown parses it to the same document.
 *
 * A `\[` stays when it is in code or a formula, escaped itself, after `!`, inside an open
 * bracket, unclosed on its line, closed by a `]` followed by `(`, `[` or `:`,
 * a footnote (`^`), a label any definition names, or a task marker (` `, `x`
 * or `X`) at the start of a list item.
 */

/**
 * A line that starts a link reference definition; group 1 is the label. A definition inside a
 * quote or a list item counts for the whole document too, so their markers may come first.
 */
const DEFINITION = /^[ \t>*+\-.)\d]*\[([^\]\n]+)\]:/gm;
/** What comes before a list item's content on its line: quotes, then the marker. */
const LIST_ITEM_START = /^ *(?:> ?)*(?:[-*+]|\d{1,9}[.)])[ \t]+$/;
const TASK_LABEL = /^[ xX]$/;

/** Labels are matched case-insensitively with their whitespace collapsed, as CommonMark does. */
const normalizeLabel = (label: string): string => label.trim().replace(/\s+/g, ' ').toLowerCase();

function definedLabels(text: string): Set<string> {
  const labels = new Set<string>();
  for (const match of text.matchAll(DEFINITION)) {
    const label = match[1];
    if (label !== undefined) labels.add(normalizeLabel(label));
  }
  return labels;
}

/**
 * The positions (of the backslash) of every `\[` in `md` that may be dropped.
 * `alsoDefinedIn` is more text whose definitions count, such as the source the
 * serializer worked from, which still carries definitions the output inlined.
 * One pass over the text, with a binary search into the code ranges per character.
 */
export function safeBracketUnescapes(md: string, alsoDefinedIn = ''): number[] {
  if (!md.includes('\\[')) return [];
  const labels = definedLabels(md);
  if (alsoDefinedIn) for (const label of definedLabels(alsoDefinedIn)) labels.add(label);
  const code = codeRanges(md);
  // A formula is written back as it stands, whatever its brackets look like.
  const math = findMath(md);
  const found: number[] = [];
  let lineStart = 0;
  let depth = 0;
  let i = 0;
  while (i < md.length) {
    const ch = md[i];
    if (ch === '\n') {
      lineStart = i + 1;
      depth = 0;
      i++;
      continue;
    }
    if (inCode(code, i) || inCode(math, i)) {
      i++;
      continue;
    }
    if (ch === '[') depth++;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    if (ch !== '\\') {
      i++;
      continue;
    }
    if (md[i + 1] !== '[') {
      // Any other escape, `\\` included, is a pair: its second character is never a bracket or an escape.
      i += 2;
      continue;
    }
    // A label runs to the first `]`; a bracket, a backslash or the end of the line first means no.
    let j = i + 2;
    while (j < md.length && md[j] !== ']' && md[j] !== '[' && md[j] !== '\\' && md[j] !== '\n') j++;
    const label = md.slice(i + 2, j);
    const after = md[j + 1];
    const safe =
      depth === 0 &&
      md[j] === ']' &&
      label.trim() !== '' &&
      !label.startsWith('^') &&
      md[i - 1] !== '!' &&
      after !== '(' &&
      after !== '[' &&
      after !== ':' &&
      !labels.has(normalizeLabel(label)) &&
      !(TASK_LABEL.test(label) && LIST_ITEM_START.test(md.slice(lineStart, i))) &&
      !inCode(code, j);
    if (safe) found.push(i);
    // Labels do not nest, so the scan goes on after the label (at the stop character, which may start another escape).
    i = j;
  }
  return found;
}

/** `md` without the backslashes at `positions` (as returned by `safeBracketUnescapes`, ascending). */
export function dropBackslashes(md: string, positions: readonly number[]): string {
  let out = '';
  let from = 0;
  for (const at of positions) {
    out += md.slice(from, at);
    from = at + 1;
  }
  return out + md.slice(from);
}
