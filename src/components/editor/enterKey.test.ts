import { defaultValueCtx, Editor, editorViewCtx, rootCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { TextSelection } from '@milkdown/kit/prose/state';
import { afterEach, expect, it } from 'vitest';
import { enterOverBlocks } from './enterKey';

let editor: Editor | null = null;
afterEach(async () => {
  await editor?.destroy();
  editor = null;
});

async function enter(markdown: string, from: number, to: number) {
  const root = document.createElement('div');
  document.body.append(root);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, markdown);
    })
    .use(commonmark)
    .create();
  return editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    const handled = enterOverBlocks(view.state, view.dispatch);
    return { handled, doc: view.state.doc.toString(), at: view.state.selection.from };
  });
}

it('leaves an empty paragraph where a whole list above a rule was selected', async () => {
  const { handled, doc, at } = await enter('- one\n  1. two\n\n***\n', 3, 13);
  expect(handled).toBe(true);
  expect(doc).toBe('doc(paragraph, hr)');
  expect(at).toBe(1);
});

it('leaves every other selection to the editor', async () => {
  expect((await enter('one\n\ntwo\n', 2, 7)).handled).toBe(false);
  await editor?.destroy();
  expect((await enter('one\n\ntwo\n', 1, 3)).handled).toBe(false);
});
