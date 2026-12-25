import { Editor, parserCtx, rootCtx, serializerCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keepSourceStyle } from './keepSourceStyle';

let editor: Editor;

beforeEach(async () => {
  const root = document.createElement('div');
  document.body.append(root);
  editor = await Editor.make()
    .config((ctx) => ctx.set(rootCtx, root))
    .use(commonmark)
    .use(gfm)
    .create();
});

afterEach(async () => {
  await editor.destroy();
});

/** What the visual pane reports after an edit that leaves the document reading as `edited`. */
const serialized = (edited: string): string =>
  editor.action((ctx) => ctx.get(serializerCtx)(ctx.get(parserCtx)(edited)));
const merge = (oldMd: string, edited: string): string =>
  editor.action((ctx) => keepSourceStyle(ctx, oldMd, serialized(edited)));

describe('keepSourceStyle and escaped brackets', () => {
  it('writes an edited [TODO] line without the escape remark adds', () => {
    expect(serialized('[TODO] **c** done\n')).toContain('\\[TODO]');
    expect(merge('[TODO] **c** end\n\nNext\n', '[TODO] **c** done\n\nNext\n')).toBe(
      '[TODO] **c** done\n\nNext\n'
    );
    expect(merge('Intro\n\n- [TODO] a\n', 'Intro\n\n- [TODO] b\n')).toBe('Intro\n\n- [TODO] b\n');
  });

  it('keeps an escape the user wrote in a block the edit did not touch', () => {
    expect(merge('\\[TODO] as typed\n\nSecond\n', '\\[TODO] as typed\n\nSecond edited\n')).toBe(
      '\\[TODO] as typed\n\nSecond edited\n'
    );
  });

  it('keeps the escape where a definition would make the bracket a link', () => {
    const old = 'a \\[todo] b\n\n[todo]: https://x.dk\n';
    expect(merge(old, 'a \\[todo] c\n\n[todo]: https://x.dk\n')).toContain('\\[todo] c');
  });

  it('keeps a literal [x] at the start of a list item escaped, so it does not turn into a task', () => {
    expect(merge('- \\[x] a\n', '- \\[x] b\n')).toBe('- \\[x] b\n');
  });

  it('keeps a <br> paragraph the user wrote when another block is edited', () => {
    expect(merge('a\n\n<br>\n\nb\n\nc\n', 'a\n\n<br>\n\nb\n\nc edited\n')).toBe(
      'a\n\n<br>\n\nb\n\nc edited\n'
    );
  });

  it('keeps the escape when the definition stands in a quote or a list item', () => {
    for (const marker of ['> ', '- ', '> 1. ']) {
      const definition = `${marker}[todo]: https://x.dk\n`;
      expect(merge(`a \\[todo] b\n\n${definition}`, `a \\[todo] c\n\n${definition}`)).toContain(
        '\\[todo] c'
      );
    }
  });
});

describe('keepSourceStyle and paragraphs of a list item', () => {
  it('reports a paragraph lifted out of its list item', () => {
    expect(merge('- a\n\n  para\n', '- a\n\npara\n')).toBe('- a\n\npara\n');
    expect(merge('* a\n\n  para\n\nend\n', '* a\n\npara\n\nend\n')).toBe('* a\n\npara\n\nend\n');
  });

  it('reports a paragraph moved from an inner item to the outer one', () => {
    const inner = '- a\n  - b\n\n    para\n';
    const outer = serialized('- a\n  - b\n\n  para\n');
    expect(serialized(merge(inner, outer))).toBe(outer);
  });

  it('keeps an untouched item whose own indentation is wider than the serializer writes', () => {
    const old = '1.  one\n\n    more\n\n__end__\n';
    expect(merge(old, `${old}\nnew\n`)).toBe(`${old}\nnew\n`);
    expect(merge(old, old.replace('end', 'fin'))).toBe(old.replace('end', 'fin'));
  });
});

describe('keepSourceStyle and empty paragraphs in a quote', () => {
  const report = (old: string, now: string) =>
    editor.action((ctx) => keepSourceStyle(ctx, old, now));

  it('does not write a <br /> into the file for an empty line in a quote', () => {
    expect(report('> a\n', '> a\n>\n> <br />\n')).not.toContain('<br');
  });

  it('keeps a <br> right under a quote or a list item when another block is edited', () => {
    for (const block of ['> - q\n> - r\n<br>\n', '- a\n<br>\n'])
      expect(merge(`${block}\n~~~\nx\n~~~\n`, `new\n\n${block}\n~~~\nxy\n~~~\n`)).toContain('<br');
  });

  it('keeps a <br> paragraph the user wrote in a quote that is edited', () => {
    expect(report('> a\n>\n> <br>\n>\n> b\n', '> a\n>\n> <br />\n>\n> bc\n')).toContain('<br');
  });
});
