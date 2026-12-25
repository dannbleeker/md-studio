/** Elements whose content stands on lines of its own. */
const BLOCKS = new Set(
  (
    'ADDRESS ARTICLE ASIDE BLOCKQUOTE BR CAPTION CENTER DD DETAILS DIV DL DT FIGCAPTION FIGURE ' +
    'FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P PRE SECTION SUMMARY UL'
  ).split(' ')
);
/** Merged cells are filled up with empty ones; past this many they no longer are. */
const MAX_FILLED = 10_000;

/** Copies what is in `from` as one line: a block, or a line break, becomes a space. */
function copyInline(from: Node, to: Node, state = { text: false }): void {
  for (const child of from.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      to.appendChild(child.cloneNode());
      if (child.textContent?.trim()) state.text = true;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      if (!BLOCKS.has(child.nodeName)) {
        const copy = child.cloneNode();
        to.appendChild(copy);
        if (child.nodeName === 'IMG') state.text = true;
        copyInline(child, copy, state);
        continue;
      }
      const space = () => {
        if (state.text) to.appendChild(document.createTextNode(' '));
      };
      space();
      copyInline(child, to, state);
      space();
    }
  }
}

/** A table that lays out a page, as mails are built, not one that holds data. */
function isLayout(table: HTMLTableElement): boolean {
  if (table.querySelector('table') || table.getAttribute('role') === 'presentation') return true;
  const [first] = table.rows;
  return (
    !first ||
    (table.rows.length === 1 &&
      first.cells.length === 1 &&
      first.cells[0]?.nodeName === 'TD' &&
      !!first.cells[0].querySelector('p, div, ul, ol, h1, h2, h3, pre'))
  );
}

/** The table with one header row at most, one line in each cell and no merged cells. */
function straighten(table: HTMLTableElement, budget: { filled: number }): Node[] {
  const doc = table.ownerDocument;
  const result = doc.createElement('table');
  const body = result.appendChild(doc.createElement('tbody'));
  /** How many more rows the cell above reaches down, by column. */
  const covered: number[] = [];
  const rows = [...table.rows].filter((row) => row.cells.length > 0);
  rows.forEach((row, index) => {
    const isHeader =
      index === 0 &&
      (row.parentElement?.nodeName === 'THEAD' ||
        [...row.cells].every((cell) => cell.nodeName === 'TH' || !cell.textContent?.trim()));
    const out = body.appendChild(doc.createElement('tr'));
    let col = 0;
    const add = () => {
      col++;
      return out.appendChild(doc.createElement(isHeader ? 'th' : 'td'));
    };
    const skipCovered = () => {
      for (let left = covered[col] ?? 0; left > 0; left = covered[col] ?? 0) {
        covered[col] = left - 1;
        add();
      }
    };
    for (const cell of row.cells) {
      skipCovered();
      const down = Math.min(cell.rowSpan, rows.length - index) - 1;
      let across = cell.colSpan;
      if (budget.filled < across * (down + 1)) across = 1;
      const reaches = budget.filled < across * (down + 1) ? 0 : down;
      budget.filled -= across * (reaches + 1) - 1;
      for (let i = 0; i < across; i++) {
        covered[col] = reaches;
        const copy = add();
        if (i > 0) continue;
        const align = cell.style.textAlign || cell.align;
        if (align) copy.style.textAlign = align;
        copyInline(cell, copy);
      }
    }
    skipCovered();
  });
  // A header row alone is no table to the editor, which would drop it.
  const [first] = result.rows;
  if (result.rows.length === 1 && first?.cells[0]?.nodeName === 'TH') {
    const empty = body.appendChild(doc.createElement('tr'));
    for (const _ of first.cells) empty.appendChild(doc.createElement('td'));
  }
  const caption = table.caption?.textContent?.trim();
  if (!caption) return [result];
  const above = doc.createElement('p');
  above.textContent = caption;
  return [above, result];
}

/**
 * Rewrites the tables of pasted HTML to what a Markdown table can hold. The
 * editor's own parser gives up on anything else (a paragraph, a list or a line
 * break in a cell, a header cell in front of a row) and leaves the cells
 * behind as loose paragraphs, or without the ones a merged cell covers.
 */
export function straightenPastedTables(html: string): string {
  if (!/<table[\s>]/i.test(html)) return html;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  const budget = { filled: MAX_FILLED };
  for (const table of body.querySelectorAll('table'))
    if (!isLayout(table)) table.replaceWith(...straighten(table, budget));
  return body.innerHTML;
}
