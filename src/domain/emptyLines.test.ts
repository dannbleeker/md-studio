import { describe, expect, it } from 'vitest';
import { dropEmptyLineMarkers, ownMarkers } from './emptyLines';

describe('dropEmptyLineMarkers', () => {
  it('drops empty paragraphs the visual pane wrote as <br />', () => {
    expect(dropEmptyLineMarkers('a\n\n<br />\n\nX\n\nb\n')).toBe('a\n\nX\n\nb\n');
    expect(dropEmptyLineMarkers('a\n\n<br />\n\n<br />\n\nb\n')).toBe('a\n\nb\n');
    expect(dropEmptyLineMarkers('a\n\n<br />\n')).toBe('a\n');
  });

  it('leaves empty list items empty', () => {
    expect(dropEmptyLineMarkers('* a\n* <br />\n* b\n')).toBe('* a\n*\n* b\n');
    expect(dropEmptyLineMarkers('1. <br />\n   * c\n')).toBe('1.\n   * c\n');
  });

  it('puts what follows an empty first line back beside the list marker', () => {
    expect(dropEmptyLineMarkers('- <br />\n\n  ```\n  <br />\n  ```\n\nb\n')).toBe(
      '- ```\n  <br />\n  ```\n\nb\n'
    );
    expect(dropEmptyLineMarkers('1. <br />\n\n   <br />\n\n   two\n')).toBe('1. two\n');
    expect(dropEmptyLineMarkers('- <br />\n\n  - <br />\n\n    x\n')).toBe('- - x\n');
    expect(dropEmptyLineMarkers('- - <br />\n')).toBe('- -\n');
    expect(dropEmptyLineMarkers('* <br />\n\n  ***\n')).toBe('*\n  ***\n');
    // The next paragraph is not part of the item.
    expect(dropEmptyLineMarkers('- <br />\n\nnext\n')).toBe('-\n\nnext\n');
  });

  it('does not make a heading of the text above an empty nested item', () => {
    expect(dropEmptyLineMarkers('- a\n  - <br />\n  - b\n')).toBe('- a\n\n  -\n  - b\n');
  });

  it('drops the markers in a quote, but not in code there', () => {
    expect(dropEmptyLineMarkers('> <br />\n\na\n')).toBe('>\n\na\n');
    expect(dropEmptyLineMarkers('> a\n>\n> <br />\n>\n> b\n')).toBe('> a\n>\n> b\n');
    expect(dropEmptyLineMarkers('> a\n>\n> <br />\n\nb\n')).toBe('> a\n\nb\n');
    expect(dropEmptyLineMarkers('> > - <br />\n> >\n> >   x\n')).toBe('> > - x\n');
    const code = '> ```\n> <br />\n> ```\n\n```\n> <br />\n```\n';
    expect(dropEmptyLineMarkers(code)).toBe(code);
    expect(dropEmptyLineMarkers('> <br />\n', undefined, 0)).toBe('> <br />\n');
  });

  it('drops the markers after a list item that opens with a code block', () => {
    expect(dropEmptyLineMarkers('- ```\n  x\n  ```\n\n<br />\n\nb\n')).toBe(
      '- ```\n  x\n  ```\n\nb\n'
    );
  });

  it('drops a marker at the end of a list item', () => {
    expect(dropEmptyLineMarkers('- a\n\n  <br />\n- b\n')).toBe('- a\n\n- b\n');
    const code = '- ```\n  x\n  ```\n';
    expect(dropEmptyLineMarkers(`${code}  <br />\n`)).toBe(code);
  });

  it('drops a marker in a nested list item', () => {
    expect(dropEmptyLineMarkers('1. a\n   1. b\n\n      <br />\n\n      * c\n')).toBe(
      '1. a\n   1. b\n\n      * c\n'
    );
  });

  it('drops a marker right under a list nested in the item', () => {
    expect(dropEmptyLineMarkers('- a\n  1. b\n  <br />\n\nc\n')).toBe('- a\n  1. b\n\nc\n');
    expect(dropEmptyLineMarkers('- a\n  1. b\n     d\n  <br />\n')).toBe('- a\n  1. b\n     d\n');
  });

  it('drops a marker in a quote inside a list item', () => {
    expect(dropEmptyLineMarkers('- > <br />\n\nb\n')).toBe('- >\n\nb\n');
    expect(dropEmptyLineMarkers('- a\n\n  > <br />\n')).toBe('- a\n\n  >\n');
  });

  it('keeps a break inside the text of a list item or its quote', () => {
    for (const md of ['- a\n  <br />\n  b\n', '- a\n\n  <br />\n  b\n', '- > <br />\n  > b\n'])
      expect(dropEmptyLineMarkers(md)).toBe(md);
  });

  it('keeps a <br> the user wrote at the start of a list item', () => {
    expect(dropEmptyLineMarkers('* <br>\n  text\n')).toBe('* <br>\n  text\n');
  });

  it('keeps <br /> the user wrote inside text or code', () => {
    expect(dropEmptyLineMarkers('line<br />\nnext\n')).toBe('line<br />\nnext\n');
    expect(dropEmptyLineMarkers('```html\n\n<br />\n\n```\n')).toBe('```html\n\n<br />\n\n```\n');
  });

  it('leaves front matter as written', () => {
    expect(dropEmptyLineMarkers('---\na: 1\n\n<br />\n\n---\n\n<br />\n\nText\n')).toBe(
      '---\na: 1\n\n<br />\n\n---\n\nText\n'
    );
  });

  it('keeps the markers it is told are the user’s own', () => {
    const source = 'a\n\n<br>\n\nb\n\nc\n';
    const now = 'a\n\n<br />\n\nb\n\n<br />\n\nc edited\n';
    const own = ownMarkers(source, now, (x, y) => x === y);
    expect([...own]).toEqual([3]);
    expect(dropEmptyLineMarkers(now, own)).toBe('a\n\n<br />\n\nb\n\nc edited\n');
  });

  it('finds the user’s own markers around an added or edited block', () => {
    const same = (x: string, y: string) => x === y;
    const kept = (source: string, now: string) =>
      dropEmptyLineMarkers(now, ownMarkers(source, now, same));
    expect(kept('a\n\n<br />\n\nb\n', 'new\n\na\n\n<br />\n\nb\n')).toBe(
      'new\n\na\n\n<br />\n\nb\n'
    );
    expect(kept('a\n\n<br />\n\nb\n', 'a\n\n<br />\n\nb x\n')).toBe('a\n\n<br />\n\nb x\n');
    // No marker in the source: an empty paragraph made by Enter still goes.
    expect(kept('a\n\nb\n', 'a\n\n<br />\n\nb\n')).toBe('a\n\nb\n');
    // One in the source, two now: the second is a new empty paragraph.
    expect(kept('a\n\n<br />\n\nb\n', 'a\n\n<br />\n\n<br />\n\nb\n')).toBe('a\n\n<br />\n\nb\n');
  });

  it('never drops a line that stands right under a `<br>`', () => {
    for (const md of ['<br>\n# Title\n\ntext\n', 'a\n\n<br />\n#\n\nb\n'])
      expect(dropEmptyLineMarkers(md)).toBe(md);
  });

  it('leaves a marker in a list item alone when told to', () => {
    const md = '- a\n\n  <br />\n\nz\n';
    expect(dropEmptyLineMarkers(md, undefined, 0)).toBe(md);
    expect(dropEmptyLineMarkers(md)).toBe('- a\n\nz\n');
  });

  it('rejects a long run of blanks in linear time', { tags: ['stress'] }, () => {
    const time = (n: number) => {
      const md = `- <br${' '.repeat(n)}x\n\n<br${' '.repeat(n)}x\n`;
      const t0 = performance.now();
      for (let i = 0; i < 20; i++) dropEmptyLineMarkers(md);
      return performance.now() - t0;
    };
    time(20_000);
    expect(time(200_000)).toBeLessThan(time(100_000) * 3 + 20);
  });
});
