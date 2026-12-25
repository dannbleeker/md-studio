/**
 * CommonMark fenced code boundaries, shared by the heading scanner and the
 * block splitter so both agree with the parser. Getting this wrong swallows
 * the rest of the document as "code": a line like "```npm i```" is inline
 * code, not a fence, and "```js" inside a ``` block doesn't close it.
 */

/** The fence a line opens ("```", "~~~~"…), or null. */
export function openFence(line: string): string | null {
  const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!m?.[1]) return null;
  // A backtick fence's info string may not contain a backtick.
  if (m[1].startsWith('`') && m[2]?.includes('`')) return null;
  return m[1];
}

/** True when `line` closes `fence`: same character, at least as long, nothing else on the line. */
export function closesFence(line: string, fence: string): boolean {
  const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  return !!m?.[1] && m[1][0] === fence[0] && m[1].length >= fence.length;
}

// Up to four blanks: with more, the text behind a list marker is indented code.
const ITEM_MARKERS = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]{1,4})+(?=```|~~~)/;

/** The column after the blank or marker character `ch` at column `from`, tabs running to the next multiple of four. */
const columnAfter = (ch: string, from: number): number =>
  ch === '\t' ? from + 4 - (from % 4) : from + 1;

/** `line` without its first `columns` columns of indentation; null when it has text before that. */
function dedent(line: string, columns: number): string | null {
  let i = 0;
  let column = 0;
  while (column < columns && i < line.length) {
    const ch = line[i] ?? '';
    if (ch !== ' ' && ch !== '\t') return null;
    column = columnAfter(ch, column);
    i++;
  }
  return line.slice(i);
}

/** `open` and `close` are the fence lines themselves; `none` is a line outside fenced code. */
export type FenceLine = 'none' | 'open' | 'in' | 'close';

/**
 * Reads a document's lines in order and tells which are fenced code, a fence that starts on the
 * line of its list marker (`- ```js`) included. Missing that one takes its closing fence for an
 * opening one, and the rest of the document for code.
 */
export function fenceScanner(): (line: string) => FenceLine {
  let fence: string | null = null;
  let columns = 0;
  return (line) => {
    if (fence !== null) {
      // Text left of the list item's own ends the item, and the code in it.
      const inner = dedent(line, columns);
      if (inner !== null) {
        if (!closesFence(inner, fence)) return 'in';
        fence = null;
        return 'close';
      }
    }
    const markers = ITEM_MARKERS.exec(line)?.[0] ?? '';
    fence = openFence(line.slice(markers.length));
    columns = 0;
    for (const ch of markers) columns = columnAfter(ch, columns);
    return fence === null ? 'none' : 'open';
  };
}
