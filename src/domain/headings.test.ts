import { marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { findHeadings } from './headings';

describe('findHeadings', () => {
  it('finds ATX headings with level and text', () => {
    const md = '# Title\n\ntext\n\n### Third ###\n';
    expect(findHeadings(md)).toEqual([
      { line: 0, level: 1, text: 'Title' },
      { line: 4, level: 3, text: 'Third' },
    ]);
  });

  it('ignores headings inside fenced code', () => {
    const md = '```md\n# not a heading\n```\n# real\n~~~\n## nope\n~~~';
    expect(findHeadings(md).map((h) => h.text)).toEqual(['real']);
  });

  it('ignores indented code, block quotes and list items', () => {
    const md = '    # code\n> # quote\n- # item\n#hashtag';
    expect(findHeadings(md)).toEqual([]);
  });

  it('treats a paragraph underlined with = or - as a setext heading', () => {
    const md = 'Big\n===\n\nTwo lines\nof title\n---\n';
    expect(findHeadings(md)).toEqual([
      { line: 0, level: 1, text: 'Big' },
      { line: 3, level: 2, text: 'Two lines of title' },
    ]);
  });

  it('does not treat a thematic break after a blank line as a heading', () => {
    expect(findHeadings('text\n\n---\n')).toEqual([]);
  });

  // The visual pane shows front matter as a metadata block, not headings.
  it('skips front matter, whose closing fence is not an underline', () => {
    const md = '---\ntitle: Post\n# not: a heading\n---\n\n# Real\nIntro\n---\n';
    expect(findHeadings(md)).toEqual([
      { line: 5, level: 1, text: 'Real' },
      { line: 6, level: 2, text: 'Intro' },
    ]);
    // Not at the start: a rule, then a setext heading.
    expect(findHeadings('Intro\n\n---\ntitle: Post\n---\n').map((h) => h.text)).toEqual([
      'title: Post',
    ]);
  });

  it('accepts an empty ATX heading', () => {
    expect(findHeadings('#\n')).toEqual([{ line: 0, level: 1, text: '' }]);
  });

  // The visual pane pairs headings by index, so the scanner must agree with
  // a real CommonMark parser on what counts as a top-level heading.
  const parserHeadings = (md: string) =>
    marked
      .lexer(md)
      .filter((t) => t.type === 'heading')
      .map((t) => (t as { text: string }).text);
  const cases: Record<string, string> = {
    inlineTripleBackticks: '# One\n\n```npm install``` runs it\n\n# Two\n\n# Three\n',
    fenceWithInfoInside: '# One\n\n```\n```js\n# not a heading\n```\n\n# Two\n',
    lazySetextAfterList: '# One\n\n- item\n  more text\n---\n\n# Two\n',
    setextInsideListItem: '# One\n\n1. item\n\n   sub para\n   ---\n\n# Two\n',
    htmlBlock: '# One\n\n<div>\n# inside html\n</div>\n\n# Two\n',
    htmlComment: '# One\n\n<!--\n# x\n-->\n\n# Two\n',
    atxAfterList: '- a\n# Heading\n',
    fenceAfterList: '- a\n```\n# code\n```\n\n# Real\n',
    quote: '> # quoted\n> text\n\n# Real\n',
  };
  for (const [name, md] of Object.entries(cases)) {
    it(`agrees with the parser: ${name}`, () => {
      expect(findHeadings(md).map((h) => h.text)).toEqual(parserHeadings(md));
    });
  }

  it('reads prose that merely starts with *, # or a number as a setext heading', () => {
    expect(findHeadings('*Intro* text\n---')).toEqual([
      { line: 0, level: 2, text: '*Intro* text' },
    ]);
    expect(findHeadings('#tag\n===')).toEqual([{ line: 0, level: 1, text: '#tag' }]);
    expect(findHeadings('1.5 m\n---')).toEqual([{ line: 0, level: 2, text: '1.5 m' }]);
  });

  it('does not read a thematic break as the start of a paragraph', () => {
    expect(findHeadings('***\n---')).toEqual([]);
    expect(findHeadings('- - -\n===')).toEqual([]);
  });

  it('reads closing hashes and trailing blanks off an ATX heading', () => {
    expect(findHeadings('## Title ##  ')).toEqual([{ line: 0, level: 2, text: 'Title' }]);
    expect(findHeadings('# C#')).toEqual([{ line: 0, level: 1, text: 'C#' }]);
    expect(findHeadings('# a #b')).toEqual([{ line: 0, level: 1, text: 'a #b' }]);
    expect(findHeadings('#')).toEqual([{ line: 0, level: 1, text: '' }]);
    expect(findHeadings('####### seven')).toEqual([]);
  });

  it('reads a heading with a very long run of blanks in linear time', { tags: ['stress'] }, () => {
    for (const line of [`# a${' '.repeat(30_000)}b`, `# a${' '.repeat(30_000)}#x`]) {
      const t0 = performance.now();
      const found = findHeadings(line);
      expect(performance.now() - t0).toBeLessThan(400);
      expect(found).toHaveLength(1);
    }
  });

  it('reads headings in linear time', { tags: ['stress'] }, () => {
    // The best of a few runs: one garbage collection would double a single short one.
    const time = (n: number) => {
      const md = '# a\n\npara `x\n\n- item\n  - more\n\ntext\n---\n'.repeat(n);
      let best = Number.POSITIVE_INFINITY;
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        expect(findHeadings(md)).toHaveLength(2 * n);
        best = Math.min(best, performance.now() - t0);
      }
      return best;
    };
    time(1000);
    expect(time(8000)).toBeLessThan(time(4000) * 3 + 50);
  });
});
