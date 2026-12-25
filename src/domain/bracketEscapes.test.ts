import { describe, expect, it } from 'vitest';
import { dropBackslashes, safeBracketUnescapes } from './bracketEscapes';

/** The text with every safe `\[` turned back into `[`. */
const unescaped = (md: string, alsoDefinedIn = ''): string =>
  dropBackslashes(md, safeBracketUnescapes(md, alsoDefinedIn));

describe('safe bracket unescapes', () => {
  it('drops the escape remark puts on a plain bracketed word', () => {
    expect(unescaped('\\[TODO] **c** end\n')).toBe('[TODO] **c** end\n');
    expect(unescaped('a \\[TODO] b and \\[x] c\n')).toBe('a [TODO] b and [x] c\n');
    expect(unescaped('> \\[!tip] text\n')).toBe('> [!tip] text\n');
  });

  it('leaves text without an escaped bracket alone', () => {
    expect(safeBracketUnescapes('plain [text] and [a](b)\n')).toEqual([]);
  });

  it('keeps the escape where dropping it could make a link or an image', () => {
    for (const md of [
      '\\[a](b)\n',
      '\\[a][b]\n',
      '\\[a]: b\n',
      '!\\[a] x\n',
      '\\[a]\n\n[a]: https://x.dk\n',
    ])
      expect(unescaped(md), md).toBe(md);
    // Definitions match whatever the case and spacing of the label.
    expect(unescaped('\\[Two  Words]\n\n[two words]: u\n')).toBe(
      '\\[Two  Words]\n\n[two words]: u\n'
    );
    // A definition the serializer inlined still counts, from the source it worked from.
    expect(unescaped('\\[a] x\n', '[a]: https://x.dk\n')).toBe('\\[a] x\n');
  });

  it('keeps footnotes, nested brackets, unclosed brackets and escaped backslashes', () => {
    for (const md of [
      '\\[^1] x\n',
      '[a \\[b] c](u)\n',
      '\\[open\n',
      '\\\\[a] x\n',
      '\\[a\\]b] x\n',
      '\\[] x\n',
    ])
      expect(unescaped(md), md).toBe(md);
  });

  it('keeps a task marker at the start of a list item, and only there', () => {
    for (const md of ['- \\[ ] a\n', '* \\[x] a\n', '1. \\[X] a\n', '> - \\[x] a\n'])
      expect(unescaped(md), md).toBe(md);
    expect(unescaped('- a \\[x] b\n')).toBe('- a [x] b\n');
    expect(unescaped('\\[x] **c**\n')).toBe('[x] **c**\n');
    expect(unescaped('- \\[TODO] a\n')).toBe('- [TODO] a\n');
  });

  it('never touches code', () => {
    for (const md of ['`\\[a]` x\n', '```\n\\[a] x\n```\n', '    \\[a] x\n'])
      expect(unescaped(md), md).toBe(md);
    expect(unescaped('`code` \\[a]\n')).toBe('`code` [a]\n');
  });

  it('treats each line on its own', () => {
    expect(unescaped('[a\n\\[b] c\n')).toBe('[a\n[b] c\n');
  });

  it('takes about twice as long for twice the text', { tags: ['stress'] }, () => {
    const timeOf = (n: number): number => {
      const md = `${'\\[a] [b \\[c '.repeat(n)}\n${'\\['.repeat(n)}\n`;
      const started = performance.now();
      safeBracketUnescapes(md);
      return performance.now() - started;
    };
    timeOf(5_000);
    let small = Number.POSITIVE_INFINITY;
    let large = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 5; i++) {
      small = Math.min(small, timeOf(20_000));
      large = Math.min(large, timeOf(40_000));
    }
    expect(large / small).toBeLessThan(3);
  });

  it('leaves the brackets of a formula alone, blank lines and all', () => {
    expect(safeBracketUnescapes('$$\na\n\n\\[esc] t\n$$\n')).toEqual([]);
    expect(safeBracketUnescapes('$\\[x]y$ and \\[esc] t\n')).toEqual([12]);
  });
});
