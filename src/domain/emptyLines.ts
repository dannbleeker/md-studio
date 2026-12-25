import { codeRanges, inCode } from './codeRegions';
import { frontMatterLines } from './frontMatter';
import { splitBlocks } from './preserveBlocks';

/**
 * The visual pane keeps empty paragraphs and list items (Enter twice) by
 * serializing them as a literal `<br />`, which would then land in the
 * user's Markdown. Markdown has no empty paragraph: these markers are
 * dropped from what the visual pane reports. The editor keeps its empty
 * paragraph meanwhile, so the cursor stays where the user put it.
 *
 * A `<br>` paragraph the user wrote is read as the same empty paragraph, so
 * the ones the source already had are passed in `keep` (see `ownMarkers`).
 */
// One blank run on each side of the slash's group: two adjacent ones are quadratic to reject.
const MARKER = /^<br\s*(?:\/\s*)?>$/i;
// An item can open with a nested one on the same line: `- - <br />`. Only the serializer's own
// spelling counts: a `<br>` here is text of the user's (a paragraph of its own became `<br />`).
const LIST_ITEM_MARKER =
  /^(\s*(?:[-*+]|\d{1,9}[.)])(?:[ \t]+(?:[-*+]|\d{1,9}[.)]))*)[ \t]+<br \/>[ \t]*$/;
/** Quotes nested deeper keep their markers: each level reads its lines again. */
const MAX_QUOTES = 20;

/** Start offsets of the blocks that are nothing but a marker. */
function markerBlocks(markdown: string): Set<number> {
  const starts = new Set<number>();
  for (const { start, end } of splitBlocks(markdown))
    if (
      end - start < MAX_MARKER &&
      MARKER.test(markdown.slice(start, end).trim()) &&
      blankBelow(markdown, end)
    )
      starts.add(start);
  return starts;
}
/**
 * Whether nothing stands on the line under the one `end` is in (or ends). Text right under a
 * `<br>`, a heading too, is part of the same HTML block: neither may be dropped.
 */
function blankBelow(markdown: string, end: number): boolean {
  const newline = markdown.indexOf('\n', Math.max(0, end - 1));
  if (newline < 0) return true;
  const next = markdown.indexOf('\n', newline + 1);
  return markdown.slice(newline + 1, next < 0 ? undefined : next).trim() === '';
}
/** No marker is longer; skips copying every long block to test it. */
const MAX_MARKER = 200;

export function dropEmptyLineMarkers(
  markdown: string,
  keep: ReadonlySet<number> = new Set(),
  /** How many levels of quotes to look into; 0 also leaves the markers indented in a list item. */
  quotes = MAX_QUOTES
): string {
  if (!/<br/i.test(markdown)) return markdown;
  const markers = markerBlocks(markdown);
  const lines = markdown.split('\n');
  // Front matter is metadata, not paragraphs: kept as written.
  const front = frontMatterLines(markdown);
  const out: string[] = [];
  const bodyStart = lines.slice(0, front).reduce((n, line) => n + line.length + 1, 0);
  const code = codeRanges(markdown, bodyStart).filter((range) => range.block);
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const start = pos;
    pos += line.length + 1;
    if (i < front || inCode(code, start)) {
      out.push(line);
      continue;
    }
    if (quotes > 0 && line.startsWith('>')) {
      // The serializer starts every line of a quote with `>`: what is behind it is read the same way.
      let next = i + 1;
      while (lines[next]?.startsWith('>')) pos += (lines[next++]?.length ?? 0) + 1;
      const inner = lines.slice(i, next).map((l) => l.replace(/^> ?/, ''));
      const text = inner.join('\n');
      const cleaned = dropEmptyLineMarkers(text, undefined, quotes - 1);
      const kept = cleaned.split('\n');
      // The blank line before a dropped last paragraph goes with it.
      if (cleaned !== text) while (kept.length > 1 && kept.at(-1) === '') kept.pop();
      for (const l of kept) out.push(l === '' ? '>' : `> ${l}`);
      i = next - 1;
      continue;
    }
    if (quotes > 0 && !keep.has(start)) {
      const after = lines[i + 1] ?? '';
      // A paragraph of its own in a list item: text right above or below would make it a break in that.
      if (INDENTED_MARKER.test(line) && (after.trim() === '' || LIST_LINE.test(after))) {
        const last = out.at(-1) ?? '';
        const above = last.trim();
        const indent = (l: string) => l.length - l.trimStart().length;
        // Under a list nested in the item, whose text stands further in.
        const underNested = LIST_LINE.test(last)
          ? indent(last) >= indent(line)
          : indent(last) > indent(line);
        if (above === '' || underNested || (start > 0 && inCode(code, start - 2))) {
          if (above === '' && after === '' && i + 1 < lines.length) {
            i++;
            pos += 1;
          }
          continue;
        }
      }
      // A quote inside a list item.
      const quote = QUOTE_IN_ITEM.exec(line)?.[1];
      if (quote !== undefined && !/^[ \t>]*>[ \t]*[^ \t>]/.test(after)) {
        out.push(quote);
        continue;
      }
    }
    // A marker that is a whole paragraph: drop it and one blank line around it.
    const inItem = quotes === 0 && /^[ \t]/.test(line);
    if (markers.has(start) && !keep.has(start) && !inItem) {
      const after = lines[i + 1];
      if (after !== undefined) {
        i++;
        pos += after.length + 1;
      }
      continue;
    }
    const item = LIST_ITEM_MARKER.exec(line)?.[1];
    if (item === undefined) {
      out.push(line);
      continue;
    }
    // What follows in the same item takes the marker's place. Left behind a blank line it would
    // no longer belong to the item: Markdown gives an item that starts empty none of it.
    const column = item.length + 1;
    let next = i + 1;
    let nextPos = pos;
    while (
      next < lines.length &&
      (lines[next]?.trim() === '' || (markers.has(nextPos) && !keep.has(nextPos)))
    )
      nextPos += (lines[next++]?.length ?? 0) + 1;
    const content = lines[next] ?? '';
    const blanksBetween = next > i + 1;
    if (blanksBetween && content.length > column && content.slice(0, column).trim() === '') {
      const joined = `${item} ${content.slice(column)}`;
      if (RULE.test(joined)) {
        // `* ***` would be a rule, not an item holding one: that content goes on the next line.
        out.push(item);
      } else {
        // Read again in the next round, as long as before: it may be code or a nested item.
        lines[next] = joined;
      }
      i = next - 1;
      pos = nextPos;
      continue;
    }
    // Right under the text of the item it is nested in, a bare marker would be read as part of
    // that text, and `-` as the underline of a heading.
    if (underText(out.at(-1), item)) out.push('');
    out.push(item);
  }
  return out.join('\n');
}

const INDENTED_MARKER = /^[ \t]+<br \/>$/;
const QUOTE_IN_ITEM = /^((?:[ \t]*(?:>|[-*+]|\d{1,9}[.)]))*[ \t]*>)[ \t]*<br \/>$/;
const LIST_LINE = /^[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const RULE = /^\s*([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const MARKERS = /^\s*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*/;

/** Whether `line` is text the list item `item` (its indentation and marker) is nested under. */
function underText(line: string | undefined, item: string): boolean {
  if (line === undefined || line.trim() === '') return false;
  const column = MARKERS.exec(line)?.[0].length ?? 0;
  return column < line.length && item.length - item.trimStart().length >= column && column > 0;
}

/** The blocks that are not markers, and the markers standing before each (and after the last). */
function gaps(markdown: string): { blocks: string[]; markers: number[][] } {
  const own = markerBlocks(markdown);
  const blocks: string[] = [];
  const markers: number[][] = [[]];
  for (const { start, end } of splitBlocks(markdown)) {
    if (own.has(start)) markers.at(-1)?.push(start);
    else {
      blocks.push(markdown.slice(start, end));
      markers.push([]);
    }
  }
  return { blocks, markers };
}

/**
 * Offsets in `serialized` of the markers that stand for a `<br>` paragraph of
 * `source`, so an edit elsewhere does not delete what the user wrote. The
 * blocks around them are lined up from both ends (`same` compares two
 * blocks), and each gap keeps as many markers as the source has there.
 */
export function ownMarkers(
  source: string,
  serialized: string,
  same: (a: string, b: string) => boolean
): Set<number> {
  const keep = new Set<number>();
  if (!/<br/i.test(source)) return keep;
  const old = gaps(source);
  if (old.markers.every((m) => m.length === 0)) return keep;
  const now = gaps(serialized);
  const oldN = old.blocks.length;
  const newN = now.blocks.length;
  const shortest = Math.min(oldN, newN);
  let head = 0;
  while (head < shortest && same(old.blocks[head] ?? '', now.blocks[head] ?? '')) head++;
  let tail = 0;
  while (
    tail < shortest - head &&
    same(old.blocks[oldN - 1 - tail] ?? '', now.blocks[newN - 1 - tail] ?? '')
  )
    tail++;
  now.markers.forEach((found, gap) => {
    // Between two edits the gaps only line up when no block was added or removed.
    const at = gap <= head || oldN === newN ? gap : newN - gap <= tail ? oldN - (newN - gap) : -1;
    for (const start of found.slice(0, old.markers[at]?.length ?? 0)) keep.add(start);
  });
  return keep;
}
