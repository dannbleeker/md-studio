import { defaultValueCtx, Editor, editorViewCtx, rootCtx, serializerCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { setBlockType, toggleMark } from '@milkdown/kit/prose/commands';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { afterEach, describe, expect, it } from 'vitest';
import { inlineGuards } from './inlineGuards';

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
    .use(inlineGuards)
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

describe('a paragraph of several lines made into a small heading', () => {
  it('is written on one line', async () => {
    expect(await toggled('one\ntwo\n', 0)).toBe('one\ntwo\n');
    const written = editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const heading = view.state.schema.nodes.heading;
      if (heading) setBlockType(heading, { level: 3 })(view.state, view.dispatch);
      return ctx.get(serializerCtx)(view.state.doc);
    });
    expect(written).toBe('### one two\n');
  });
});

describe('a line break inside a paragraph', () => {
  /** The Markdown of `one⏎two⏎three` after `edit`, given the position after `one`. */
  const edited = async (edit: (view: EditorView, after: number) => void) => {
    await toggled('one\ntwo\nthree\n', 0);
    return editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      edit(view, 4);
      return ctx.get(serializerCtx)(view.state.doc);
    });
  };

  it('goes when Enter splits the paragraph in front of it', async () => {
    expect(await edited((view, after) => view.dispatch(view.state.tr.split(after)))).toBe(
      'one\n\ntwo\nthree\n'
    );
  });

  it('stays outside bold text that begins or ends with it', async () => {
    const bold = (from: number, to: number) => (view: EditorView) => {
      const strong = view.state.schema.marks.strong;
      if (strong) view.dispatch(view.state.tr.addMark(from, to, strong.create()));
    };
    expect(await edited(bold(4, 8))).toBe('one\n**two**\nthree\n');
    expect(await edited(bold(5, 9))).toBe('one\n**two**\nthree\n');
    expect(await edited(bold(1, 8))).toBe('**one\ntwo**\nthree\n');
  });

  it('is what a newline character in the text becomes', async () => {
    expect(await edited((view) => view.dispatch(view.state.tr.insertText('x\n\ny', 4)))).toBe(
      'onex\ny\ntwo\nthree\n'
    );
  });

  it('is left as the source has it when the text pane or a load brings it in', async () => {
    const written = await edited((view) =>
      view.dispatch(view.state.tr.split(4).setMeta('addToHistory', false))
    );
    expect(written).toBe('one\n\n&#xA;two\nthree\n');
  });

  it('keeps the formatting around a break beside inline code', async () => {
    await toggled('*`a`\nb*\n', 0);
    const written = editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.insertText('c', 4));
      return ctx.get(serializerCtx)(view.state.doc);
    });
    expect(written).toBe('*`a`\nbc*\n');
  });

  it('stays outside bold text that ends with a hard one', async () => {
    const written = await edited((view) => {
      const { hardbreak } = view.state.schema.nodes;
      const strong = view.state.schema.marks.strong?.create();
      if (!hardbreak || !strong) throw new Error('schema');
      const tr = view.state.tr.replaceWith(4, 5, hardbreak.create());
      view.dispatch(tr.addMark(1, 5, strong));
    });
    expect(written).toBe('**one**\\\ntwo\nthree\n');
  });
});

describe('a line break where other formatting ends', () => {
  const formatted = async (markdown: string, from: number, to: number) => {
    await toggled(markdown, 0);
    return editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { emphasis } = view.state.schema.marks;
      if (!emphasis) throw new Error('no emphasis mark');
      view.dispatch(view.state.tr.addMark(from, to, emphasis.create()));
      return ctx.get(serializerCtx)(view.state.doc);
    });
  };

  it('stays a line break when italics start inside struck text above it', async () => {
    expect(await formatted('~~del~~\nabc\n', 3, 8)).toBe('~~de*l*~~\n*abc*\n');
  });

  it('stays inside italics that began before the other formatting', async () => {
    expect(await formatted('x ~~del~~\nabc\n', 1, 10)).toBe('*x ~~del~~\nabc*\n');
  });

  it('is a space in a table cell', async () => {
    await toggled('| a | b |\n| - | - |\n| 1 | 2 |\n', 0);
    const written = editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const br = view.state.schema.nodes.hardbreak?.create({ isInline: true });
      let at = 0;
      view.state.doc.descendants((node, pos) => {
        if (node.text === 'a') at = pos + 1;
      });
      if (br) view.dispatch(view.state.tr.insert(at, [br, view.state.schema.text('c')]));
      return ctx.get(serializerCtx)(view.state.doc);
    });
    expect(written).toContain('| a c | b |');
  });
});
