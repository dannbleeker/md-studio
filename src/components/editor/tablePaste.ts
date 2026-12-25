import { parserCtx } from '@milkdown/kit/core';
import { Fragment, type Node, Slice } from '@milkdown/kit/prose/model';
import {
  type EditorState,
  Plugin,
  TextSelection,
  type Transaction,
} from '@milkdown/kit/prose/state';
import { CellSelection, isInTable, selectedRect } from '@milkdown/kit/prose/tables';
import { $prose } from '@milkdown/kit/utils';
import { straightenPastedTables } from './pastedTables';

const roleOf = (node: Node | null | undefined): unknown => node?.type.spec.tableRole;

/** The content as the one line of text a table cell holds. */
function inlineContent(content: Fragment): Fragment {
  const parts: Node[] = [];
  const add = (node: Node, parent: Node | null): void => {
    if (node.type.name === 'hardbreak') {
      parts.push(node.type.schema.text(' '));
    } else if (!node.isInline) {
      const space = node.isTextblock && parts.length > 0 ? node.type.schema.text(' ') : null;
      const at = parts.length;
      node.forEach((child) => {
        add(child, node);
      });
      if (space && parts.length > at) parts.splice(at, 0, space);
    } else if (parent?.type.spec.code && node.isText) {
      parts.push(node.type.schema.text((node.text ?? '').replace(/\n/g, ' ')));
    } else {
      parts.push(node);
    }
  };
  content.forEach((node) => {
    add(node, null);
  });
  return Fragment.from(parts);
}

/** The pasted cells, row by row; null when the clipboard holds something else. */
function pastedRows(slice: Slice): Fragment[][] | null {
  let { content, openStart, openEnd } = slice;
  while (
    content.childCount === 1 &&
    ((openStart > 0 && openEnd > 0) || roleOf(content.firstChild) === 'table')
  ) {
    openStart--;
    openEnd--;
    content = content.child(0).content;
  }
  const cellsOf = (row: Fragment): Fragment[] => row.content.map((c) => inlineContent(c.content));
  const role = roleOf(content.firstChild);
  if (role === 'cell' || role === 'header_cell') return [cellsOf(content)];
  if (role !== 'row' || content.content.some((row) => roleOf(row) !== 'row')) return null;
  const rows = content.content.filter((row) => row.childCount > 0);
  // A table cannot do without a header row and one more row, so the paste rules
  // add an empty one to cells copied without. It is not part of what was copied.
  const empty = (row: Node | undefined): boolean =>
    row?.content.content.every((cell) => cell.firstChild?.childCount === 0) ?? false;
  if (rows.length > 1 && rows[0]?.type.name === 'table_header_row') {
    if (empty(rows[0])) rows.shift();
    else if (rows.length === 2 && empty(rows[1])) rows.pop();
  }
  const found = rows.map((row) => cellsOf(row.content));
  return found.length > 0 ? found : null;
}

/** Whether the default paste, which also keeps the marks at the cursor, will do. */
function isOneParagraph(slice: Slice): boolean {
  // What the tables plugin would still take for cells is not plain text to it.
  if (pastedRows(slice)) return false;
  // A cell has no second line: a line break becomes a space.
  let breaks = false;
  slice.content.descendants((node) => {
    breaks ||= node.type.name === 'hardbreak';
    return !breaks;
  });
  if (breaks) return false;
  let { content } = slice;
  while (content.childCount === 1 && content.firstChild && !content.firstChild.isTextblock) {
    if (content.firstChild.isInline) return true;
    content = content.firstChild.content;
  }
  if (content.firstChild?.isInline) return true;
  return content.childCount === 1 && content.firstChild?.type.name === 'paragraph';
}

const asPaste = (tr: Transaction): Transaction =>
  tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView();

/**
 * Puts a paste over the cells of the table the selection is in. The tables
 * package does this too, but it knows one kind of row: with a header row that
 * takes only header cells, a paste there landed in the row below, and one in
 * any other row failed or cut the table in two.
 * `original` is the slice the editor's own handlers would paste. Null leaves
 * the paste to them.
 */
export function pasteIntoTable(
  state: EditorState,
  slice: Slice,
  holdsCells: boolean,
  original = slice
): Transaction | null {
  if (!isInTable(state) || slice.size === 0) return null;
  const { selection } = state;
  const cellsSelected = selection instanceof CellSelection;
  // Reaching into the table from outside: an ordinary replacement, which is
  // what the other handlers do with anything the tables plugin leaves alone.
  if (!cellsSelected && !selection.$from.sameParent(selection.$to)) {
    return pastedRows(original) ? asPaste(state.tr.replaceSelection(slice)) : null;
  }
  const cells = holdsCells ? pastedRows(slice) : null;
  if (!cells && !cellsSelected) {
    if (isOneParagraph(slice) && isOneParagraph(original)) return null;
    // Blocks cannot stand in a cell: they would cut the table in two.
    return asPaste(state.tr.replaceSelection(new Slice(inlineContent(slice.content), 0, 0)));
  }
  const source = cells ?? [[inlineContent(slice.content)]];
  const { table, tableStart, top, left, right, bottom, map } = selectedRect(state);
  const { table_header_row, table_row, table_header, table_cell, paragraph } = state.schema.nodes;
  if (!(table_header_row && table_row && table_header && table_cell && paragraph)) return null;

  let height = source.length;
  let width = source.reduce((most, row) => Math.max(most, row.length), 0);
  // Several selected cells are filled, repeating or cutting off the paste.
  // One cell is only where it starts.
  if (cellsSelected && (right - left > 1 || bottom - top > 1)) {
    height = bottom - top;
    width = right - left;
  }
  const pasted = (row: number, col: number): Fragment | null => {
    if (row < top || row >= top + height || col < left || col >= left + width) return null;
    const cells = source[(row - top) % source.length] ?? [];
    const across = source.length === 1 || cellsSelected ? cells.length : width;
    return cells[(col - left) % Math.max(across, 1)] ?? Fragment.empty;
  };

  const rows: Node[] = [];
  const allCols = Math.max(map.width, left + width);
  for (let r = 0; r < Math.max(table.childCount, top + height); r++) {
    const old = table.maybeChild(r);
    const cellType = r === 0 ? table_header : table_cell;
    const cells: Node[] = [];
    for (let c = 0; c < allCols; c++) {
      const cell = old?.maybeChild(c);
      const content = pasted(r, c);
      if (cell && !content) {
        cells.push(cell);
        continue;
      }
      // A new cell is aligned like the rest of its column.
      const attrs = cell?.attrs ?? {
        alignment: table.firstChild?.maybeChild(c)?.attrs.alignment ?? 'left',
      };
      cells.push(cellType.create(attrs, paragraph.create(null, content)));
    }
    rows.push(old ? old.copy(Fragment.from(cells)) : table_row.create(null, cells));
  }

  const tr = state.tr.replaceWith(tableStart, tableStart + table.content.size, rows);
  // The cursor goes behind what was pasted. Selected, as the tables package
  // leaves them, the pasted cells would be emptied by the next key.
  let end = tableStart;
  for (let r = 0; r < top + height - 1; r++) end += rows[r]?.nodeSize ?? 0;
  end += 1;
  for (let c = 0; c < left + width; c++)
    end += rows[top + height - 1]?.maybeChild(c)?.nodeSize ?? 0;
  tr.setSelection(TextSelection.near(tr.doc.resolve(end - 1), -1));
  return asPaste(tr);
}

/** Goes before the GFM preset, whose tables plugin would take the paste first. */
export const tablePaste = $prose(
  (ctx) =>
    new Plugin({
      props: {
        transformPastedHTML: straightenPastedTables,
        handlePaste: (view, event, slice) => {
          const html = event.clipboardData?.getData('text/html') ?? '';
          const text = event.clipboardData?.getData('text/plain') ?? '';
          if (!isInTable(view.state) || (!html && !text)) return false;
          // Plain text is read as Markdown, as the clipboard plugin does.
          const content = html ? slice : new Slice(ctx.get(parserCtx)(text).content, 0, 0);
          const holdsCells = !html || /<(?:table|t[dhr])[\s>]/i.test(html);
          const tr = pasteIntoTable(view.state, content, holdsCells, slice);
          if (tr) view.dispatch(tr);
          return tr !== null;
        },
      },
    })
);
