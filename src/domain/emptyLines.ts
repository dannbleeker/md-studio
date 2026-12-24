import { closesFence, openFence } from './fences';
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
const LIST_ITEM_MARKER = /^(\s*(?:[-*+]|\d{1,9}[.)]))[ \t]+<br\s*(?:\/\s*)?>[ \t]*$/i;

/** Start offsets of the blocks that are nothing but a marker. */
function markerBlocks(markdown: string): Set<number> {
  const starts = new Set<number>();
  for (const { start, end } of splitBlocks(markdown))
    if (end - start < MAX_MARKER && MARKER.test(markdown.slice(start, end).trim()))
      starts.add(start);
  return starts;
}
/** No marker is longer; skips copying every long block to test it. */
const MAX_MARKER = 200;

export function dropEmptyLineMarkers(
  markdown: string,
  keep: ReadonlySet<number> = new Set()
): string {
  if (!/<br/i.test(markdown)) return markdown;
  const markers = markerBlocks(markdown);
  const lines = markdown.split('\n');
  // Front matter is metadata, not paragraphs: kept as written.
  const front = frontMatterLines(markdown);
  const out: string[] = [];
  let fence: string | null = null;
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const start = pos;
    pos += line.length + 1;
    if (i < front) {
      out.push(line);
      continue;
    }
    if (fence) {
      if (closesFence(line, fence)) fence = null;
      out.push(line);
      continue;
    }
    fence = openFence(line);
    if (fence) {
      out.push(line);
      continue;
    }
    // A marker that is a whole paragraph: drop it and one blank line around it.
    if (markers.has(start) && !keep.has(start)) {
      const after = lines[i + 1];
      if (after !== undefined) {
        i++;
        pos += after.length + 1;
      }
      continue;
    }
    out.push(line.replace(LIST_ITEM_MARKER, '$1'));
  }
  return out.join('\n');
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
