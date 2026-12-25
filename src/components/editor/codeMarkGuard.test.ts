import { defaultValueCtx, Editor, editorViewCtx, rootCtx, serializerCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { toggleMark } from '@milkdown/kit/prose/commands';
import { TextSelection } from '@milkdown/kit/prose/state';
import { afterEach, describe, expect, it } from 'vitest';
import { codeMarkGuard } from './codeMarkGuard';

let editor: Editor | null = null;
afterEach(async () => {
  await editor?.destroy();
  editor = null;
});

/** The Markdown after turning the whole first paragraph into inline code, `times` times. */
async function toggled(markdown: string, times = 1): Promise<string> {
  const root = document.createElement('div');
  document.body.append(root);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, markdown);
    })
    .use(commonmark)
    .use(gfm)
    .use(codeMarkGuard)
    .create();
  return editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const code = view.state.schema.marks.inlineCode;
    if (!code) throw new Error('no inline code mark');
    const end = (view.state.doc.firstChild?.nodeSize ?? 2) - 1;
    for (let i = 0; i < times; i++) {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, end)));
      toggleMark(code)(view.state, view.dispatch);
    }
    return ctx.get(serializerCtx)(view.state.doc);
  });
}

describe('inline code over something that is not text', () => {
  it('keeps an image, a footnote and HTML', async () => {
    expect(await toggled('x ![i](a.png) y\n')).toBe('`x `![i](a.png)` y`\n');
    expect(await toggled('a[^1] b\n\n[^1]: n\n')).toContain('`a`[^1]` b`');
    expect(await toggled('a <b>x</b> c\n')).toBe('`a `<b>`x`</b>` c`\n');
  });

  it('keeps a line break inside a paragraph', async () => {
    expect(await toggled('one\ntwo\n')).toBe('`one`\n`two`\n');
  });

  it('can be turned off again', async () => {
    expect(await toggled('x ![i](a.png) y\n', 2)).toBe('x ![i](a.png) y\n');
  });
});
