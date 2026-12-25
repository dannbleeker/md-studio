import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  remarkPluginsCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { Fragment } from '@milkdown/kit/prose/model';
import { afterEach, expect, it } from 'vitest';
import { configureTableStringify, fullTableRows } from './fullTableRows';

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

it('keeps the text under a table in a tight list item out of the table', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, 'x\n');
      configureTableStringify(ctx);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  editor.action((ctx) => {
    const parse = ctx.get(parserCtx);
    const { doc } = ctx.get(editorViewCtx).state;
    const list = parse('- one\n').child(0);
    const table = parse('| a |\n| - |\n| 1 |\n').child(0);
    const item = list.child(0);
    const full = item.copy(item.content.addToEnd(table).append(parse('after\n').content));
    const out = ctx.get(serializerCtx)(doc.copy(Fragment.from(list.copy(Fragment.from(full)))));
    expect(out).toContain('| 1 |\n\n  after');
    // The same under a nested list that ends in one.
    const nested = item.copy(
      item.content.addToEnd(list.copy(Fragment.from(item.copy(item.content.addToEnd(table)))))
    );
    const outer = nested.copy(nested.content.append(parse('after\n').content));
    const deep = doc.copy(Fragment.from(list.copy(Fragment.from([outer, item]))));
    expect(ctx.get(serializerCtx)(deep)).toContain('| 1 |\n\n  after\n- one');
  });
});
