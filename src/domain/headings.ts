/**
 * Top-level heading detection on raw Markdown, on top of the block scanner
 * the code regions use (codeRegions.ts), so there is one reading of the
 * CommonMark block rules and headingsParity.test.ts can hold it to the
 * visual pane's parser.
 *
 * Linked scroll pairs the N-th heading in the text pane with the N-th
 * top-level heading element the visual pane renders, so this has to agree
 * with what a CommonMark renderer turns into an `<h1>`–`<h6>` at the root:
 * ATX and setext headings, but nothing inside fenced code, indented code,
 * block quotes, lists, or front matter (whose closing `---` would
 * otherwise underline its last line into a heading).
 */

import { headingSpans } from './codeRegions';
import { frontMatterEnd, frontMatterLines } from './frontMatter';

export type Heading = {
  /** 0-based line index of the heading text. */
  line: number;
  level: number;
  text: string;
};

const ATX_OPEN = /^(#{1,6})(?:[ \t]|$)/;

const isSpaceTab = (ch: string | undefined): boolean => ch === ' ' || ch === '\t';

/**
 * Level and text of an ATX heading line, or null. Written as a scan: one
 * regex for the whole line (lazy text, optional closing hashes, trailing
 * blanks) is quadratic on a long run of blanks. A closing sequence needs a
 * blank before it inside the text, so `# ##` keeps `##` as its text.
 */
function atxHeading(line: string): { text: string } | null {
  const open = ATX_OPEN.exec(line);
  if (!open?.[1]) return null;
  let start = open[0].length;
  while (isSpaceTab(line[start])) start++;
  let end = line.length;
  while (end > start && isSpaceTab(line[end - 1])) end--;
  let hashes = end;
  while (hashes > start && line[hashes - 1] === '#') hashes--;
  if (hashes < end && hashes > start && isSpaceTab(line[hashes - 1])) {
    end = hashes;
    while (end > start && isSpaceTab(line[end - 1])) end--;
  }
  return { text: line.slice(start, end).trim() };
}

export function findHeadings(markdown: string): Heading[] {
  const front = frontMatterEnd(markdown);
  const skipped = frontMatterLines(markdown);
  return headingSpans(markdown, front < 0 ? 0 : front + 1).map(({ line, level, segs }) => {
    const lines = segs.map(([start, end]) => markdown.slice(start, end));
    const atx = lines.length === 1 ? atxHeading(lines[0] ?? '') : null;
    return {
      line: skipped + line,
      level,
      text: atx?.text ?? lines.map((l) => l.trim()).join(' '),
    };
  });
}
