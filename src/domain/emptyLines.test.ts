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
