import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core';
import { clipboard } from '@milkdown/kit/plugin/clipboard';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import type { Node } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import { CellSelection } from '@milkdown/kit/prose/tables';
import { afterEach, describe, expect, it } from 'vitest';
import { fillEmptyRows, selectWholeCells, tablePaste } from './tablePaste';

const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n';
const cells = (...rows: string[][]) =>
  `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;

let editor: Editor | null = null;
afterEach(async () => {
  await editor?.destroy();
  editor = null;
});

/** Pastes at the start of the text `at` (or over the cells from `at` to `to`). */
async function paste(
  data: { html?: string; text?: string },
  at: string,
  to?: string,
  markdown = TABLE
): Promise<string> {
  const root = document.createElement('div');
  document.body.append(root);
  editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, markdown);
    })
    .use(commonmark)
    .use(tablePaste)
    .use(gfm)
    .use(clipboard)
    .create();
  return editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const find = (text: string) => {
      let found = 0;
      view.state.doc.descendants((node, pos) => {
        if (node.isText && node.text === text) found = pos;
      });
      return found;
    };
    const { doc } = view.state;
    view.dispatch(
      view.state.tr.setSelection(
        to
          ? CellSelection.create(doc, find(at) - 2, find(to) - 2)
          : TextSelection.create(doc, find(at))
      )
    );
    const event = Object.assign(new Event('paste'), {
      clipboardData: {
        getData: (type: string) => (type === 'text/html' ? data.html : data.text) ?? '',
        files: [],
      },
    }) as unknown as ClipboardEvent;
    if (data.html) view.pasteHTML(data.html, event);
    else view.pasteText(data.text ?? '', event);
    // Rows as `x|y`, whatever the padding of the source.
    const out = ctx.get(serializerCtx)(view.state.doc);
    expect(ctx.get(parserCtx)(out).toString()).toBe(view.state.doc.toString());
    return out
      .trim()
      .split('\n')
      .filter((line) => !/^\|[ :|-]+\|$/.test(line) || !line.includes('-'))
      .map((line) =>
        line
          .replace(/^\| ?| ?\|$/g, '')
          .replace(/ *\| */g, '|')
          .trimEnd()
      )
      .join('\n');
  });
}

describe('pasting into a table', () => {
  it('puts a cell where the cursor is, in the header and the body', async () => {
    expect(await paste({ html: cells(['X']) }, 'a')).toBe('X|b\n1|2\n3|4');
    await editor?.destroy();
    expect(await paste({ html: cells(['X']) }, '1')).toBe('a|b\nX|2\n3|4');
    await editor?.destroy();
    expect(await paste({ html: cells(['X']) }, '4')).toBe('a|b\n1|2\n3|X');
  });

  it('takes header cells too', async () => {
    const html = '<table><tr><th>X</th><th>Y</th></tr></table>';
    expect(await paste({ html }, 'a')).toBe('X|Y\n1|2\n3|4');
    await editor?.destroy();
    expect(await paste({ html }, '1')).toBe('a|b\nX|Y\n3|4');
  });

  it('takes a copied column with its header', async () => {
    const html =
      '<table data-pm-slice="1 1 -2 []"><tbody><tr data-is-header="true"><th><p>X</p></th></tr><tr><td><p>Y</p></td></tr><tr><td><p>Z</p></td></tr></tbody></table>';
    expect(await paste({ html }, 'a')).toBe('X|b\nY|2\nZ|4');
    await editor?.destroy();
    expect(await paste({ html }, 'text', undefined, 'text\n')).toContain('X\nY\nZ');
  });

  it('adds the rows and columns that are missing', async () => {
    expect(await paste({ html: cells(['X', 'Y'], ['P', 'Q']) }, '4')).toBe(
      'a|b|\n1|2|\n3|X|Y\n|P|Q'
    );
  });

  it('repeats a smaller paste over the selected cells, and lets a larger one go past them', async () => {
    expect(await paste({ html: cells(['X']) }, 'a', '1')).toBe('X|b\nX|2\n3|4');
    await editor?.destroy();
    expect(await paste({ html: cells(['X', 'Y'], ['P', 'Q']) }, '1', '3')).toBe('a|b\nX|Y\nP|Q');
    await editor?.destroy();
    expect(await paste({ html: '<p>X</p>' }, '1', '4')).toBe('a|b\nX|X\nX|X');
  });

  it('reads a Markdown table in plain text', async () => {
    expect(await paste({ text: '| X | Y |\n| - | - |\n| P | Q |' }, '1')).toBe('a|b\nX|Y\nP|Q');
  });

  it('keeps paragraphs, lists and code in the one cell', async () => {
    for (const html of [
      '<p>u</p><p>v</p>',
      '<ul><li>u</li><li>v</li></ul>',
      '<pre><code>u\nv</code></pre>',
      '<h2>u</h2><blockquote>v</blockquote>',
      'u<br>v',
    ]) {
      expect(await paste({ html }, '1')).toBe('a|b\nu v1|2\n3|4');
      await editor?.destroy();
    }
    expect(await paste({ text: 'u\nv' }, '1')).toBe('a|b\nu v1|2\n3|4');
  });
});

it('keeps header cells pasted outside a table', async () => {
  const html = '<table><tr><th>X</th><th>Y</th></tr></table>';
  expect(await paste({ html }, 'text', undefined, 'text\n')).toContain('X|Y');
});

it('leaves the cursor behind the last pasted cell', async () => {
  await paste({ html: cells(['X', 'Y'], ['P', 'Q']) }, '1');
  editor?.action((ctx) => {
    const { state } = ctx.get(editorViewCtx);
    expect(state.selection.empty).toBe(true);
    expect(state.selection.$from.parent.textContent).toBe('Q');
    expect(state.selection.$from.parentOffset).toBe(1);
  });
});

it('keeps a web table whole, whatever its cells hold', async () => {
  const html =
    '<table><tr><th>A</th><th>B</th></tr><tr><th>r</th><td><p>1</p><p>2</p></td></tr></table>';
  expect(await paste({ html }, 'text', undefined, 'text\n')).toContain('A|B\nr|1 2');
});

describe('selections and tables', () => {
  async function open(markdown: string) {
    const root = document.createElement('div');
    document.body.append(root);
    editor = await Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root);
        ctx.set(defaultValueCtx, markdown);
      })
      .use(commonmark)
      .use(gfm)
      .create();
    return editor.action((ctx) => ctx.get(editorViewCtx).state);
  }
  const at = (doc: Node, text: string) => {
    let found = 0;
    doc.descendants((node, pos) => {
      if (node.text === text) found = pos;
    });
    return found;
  };

  it('selects the cells a text selection runs across', async () => {
    const state = await open(TABLE);
    const across = (from: number, to: number) =>
      selectWholeCells(
        state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)))
      )?.selection;
    const cell = (text: string) => at(state.doc, text) - 2;
    expect(across(at(state.doc, '1'), at(state.doc, '4') + 1)?.toJSON()).toEqual({
      type: 'cell',
      anchor: cell('1'),
      head: cell('4'),
    });
    // Within one cell, or only up to the start of the next: left alone.
    expect(across(at(state.doc, '1'), at(state.doc, '1') + 1)).toBeUndefined();
    expect(across(at(state.doc, '1'), at(state.doc, '2'))).toBeUndefined();
  });

  it('gives a header row cut into from outside its cells back', async () => {
    const old = await open(`text\n\n${TABLE}`);
    const cut = old.apply(old.tr.delete(2, at(old.doc, 'b') + 1));
    const state = cut.apply(fillEmptyRows(old, cut) ?? cut.tr);
    const widths: number[] = [];
    state.doc.descendants((node) => {
      if (node.type.name.endsWith('row')) widths.push(node.childCount);
    });
    expect(new Set(widths)).toEqual(new Set([2]));
    expect(fillEmptyRows(old, old)).toBeNull();
  });
});
