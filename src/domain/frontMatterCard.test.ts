import { describe, expect, it } from 'vitest';
import { parseFrontMatterCard } from './frontMatterCard';

describe('parseFrontMatterCard', () => {
  it('reads a title, plain fields and both list forms of tags', () => {
    const card = parseFrontMatterCard(
      ['title: "My: note"', 'date: 2026-10-21', 'tags: [a, "b c", #d]', 'author: Dann # me'].join(
        '\n'
      )
    );
    expect(card).toEqual({
      title: 'My: note',
      tags: ['a', 'b c', 'd'],
      fields: [
        { key: 'date', value: '2026-10-21' },
        { key: 'author', value: 'Dann' },
      ],
    });
  });

  it('reads block lists and comma-separated tags', () => {
    expect(parseFrontMatterCard('tags:\n  - one\n  - two\nkeywords: x, y')?.tags).toEqual([
      'one',
      'two',
      'x',
      'y',
    ]);
  });

  it('reads the list forms YAML allows', () => {
    const tags = (text: string) => parseFrontMatterCard(text)?.tags;
    expect(tags('tags:\n- one\n- two\ntitle: x')).toEqual(['one', 'two']);
    expect(tags('tags: ["a, b", c] # both')).toEqual(['a, b', 'c']);
    expect(tags("tags: ['it''s', d]")).toEqual(["it's", 'd']);
    expect(tags('tags: # mine\n  - one')).toEqual(['one']);
    expect(tags("tags: [don't, won't]")).toEqual(["don't", "won't"]);
  });

  it('drops a comment after a quoted value', () => {
    expect(parseFrontMatterCard('title: "A # B" # note')?.title).toBe('A # B');
  });

  it('leaves out block scalars, maps and empty values', () => {
    expect(parseFrontMatterCard('summary: |\n  long\nmeta: {a: 1}\nempty:\n')).toBeNull();
  });

  it('keeps the first title and caps long values and many fields', () => {
    const many = Array.from({ length: 30 }, (_, i) => `k${i}: v`).join('\n');
    const card = parseFrontMatterCard(`title: A\ntitle: B\nlong: ${'x'.repeat(500)}\n${many}`);
    expect(card?.title).toBe('A');
    expect(card?.fields).toHaveLength(12);
    expect(card?.fields[0]?.value).toHaveLength(200);
  });

  it('returns null for text with nothing in it', () => {
    expect(parseFrontMatterCard('')).toBeNull();
    expect(parseFrontMatterCard('just words')).toBeNull();
  });

  it('stays linear on a huge block', { tags: ['stress'] }, () => {
    const time = (n: number) => {
      const yaml = Array.from({ length: n }, () => `a: ${'x'.repeat(100)}`).join('\n');
      const start = performance.now();
      parseFrontMatterCard(yaml);
      return performance.now() - start;
    };
    time(1000);
    const small = Math.max(time(20_000), 1);
    const large = time(80_000);
    expect(large).toBeLessThan(small * 10);
  });

  it('leaves out a list written over several lines', () => {
    expect(parseFrontMatterCard('tags: [a,\n  b]')).toBeNull();
  });

  it('reads a long inline list in linear time', { tags: ['stress'] }, () => {
    const time = (n: number) => {
      const yaml = `tags: [${' '.repeat(n)}'x${"''".repeat(n)}, b]`;
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) parseFrontMatterCard(yaml);
      return performance.now() - t0;
    };
    time(10_000);
    expect(time(100_000)).toBeLessThan(time(50_000) * 3 + 20);
  });
});
