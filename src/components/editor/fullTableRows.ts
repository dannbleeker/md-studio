import { remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import type { RemarkPlugin } from '@milkdown/kit/transformer';

type MdNode = { type: string; children?: MdNode[] };

/**
 * Gives every row of a table as many cells as its longest one. Markdown lets a
 * row leave out its last cells; ProseMirror needs them all and adds what is
 * missing itself, but where the last two rows are short it takes them for a
 * pasted block and puts the empty cell of the last one in front. Its text then
 * stood under the wrong heading, and an edit in the table wrote it there.
 */
function fillRows(node: MdNode): void {
  if (node.type === 'table') {
    const rows = node.children ?? [];
    const width = rows.reduce((most, row) => Math.max(most, row.children?.length ?? 0), 0);
    for (const row of rows) {
      row.children ??= [];
      while (row.children.length < width) row.children.push({ type: 'tableCell', children: [] });
    }
    return;
  }
  for (const child of node.children ?? []) fillRows(child);
}

export const fullTableRows: RemarkPlugin = {
  plugin: () => (tree) => fillRows(tree as MdNode),
  options: {},
};

/** Whether the last line of `node` is one of a table, in a nested list too. */
function endsInTable(node: MdNode | undefined): boolean {
  let last = node;
  while (last && last.type !== 'table') last = last.children?.at(-1);
  return last !== undefined;
}

/**
 * Keeps a blank line under a table in a list item without blank lines: text
 * right under a table is its next row. The next item needs none.
 */
export function configureTableStringify(ctx: Ctx): void {
  ctx.update(remarkStringifyOptionsCtx, (options) => ({
    ...options,
    join: [
      ...(options.join ?? []),
      (left, right) => (right.type !== 'listItem' && endsInTable(left as MdNode) ? 1 : undefined),
    ],
  }));
}
