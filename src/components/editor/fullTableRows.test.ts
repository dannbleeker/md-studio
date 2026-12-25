import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  remarkPluginsCtx,
  rootCtx,
} from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { afterEach, expect, it } from 'vitest';
import { fullTableRows } from './fullTableRows';

let editor: Editor | null = null;
afterEach(async () => {
  await editor?.destroy();
  editor = null;
});

it('puts the missing cells of short rows at their end, the last row too', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, 'x\n');
      ctx.update(remarkPluginsCtx, (plugins) => [...plugins, fullTableRows]);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  const rows = editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const doc = ctx.get(parserCtx)('| a | b |\n| - | - |\n| one |\n| two |\n');
    view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content));
    const found: string[][] = [];
    view.state.doc.firstChild?.forEach((row) => {
      const cells: string[] = [];
      row.forEach((cell) => {
        cells.push(cell.textContent);
      });
      found.push(cells);
    });
    return found;
  });
  expect(rows).toEqual([
    ['a', 'b'],
    ['one', ''],
    ['two', ''],
  ]);
});
