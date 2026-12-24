import { describe, expect, it } from 'vitest';
import { inlineFootnotes } from './footnotes';

describe('inlineFootnotes', () => {
  it('leaves documents without footnotes untouched', () => {
    const md = '# Title\n\nNo notes [here](x).\n';
    expect(inlineFootnotes(md)).toBe(md);
  });

  it('numbers references by first use and lists the notes at the end', () => {
    const md =
      'A claim.[^b] Another.[^a] Again.[^b]\n\n[^a]: First defined.\n[^b]: Second defined.\n';
    expect(inlineFootnotes(md)).toBe(
      'A claim.\\[1\\] Another.\\[2\\] Again.\\[1\\]\n\n---\n\n1. Second defined.\n2. First defined.\n'
    );
  });

  it('keeps multi-paragraph notes together', () => {
    const md =
      'Text.[^n]\n\n[^n]: Line one\n    still the note.\n\n    Second paragraph.\n\nAfter.\n';
    expect(inlineFootnotes(md)).toBe(
      'Text.\\[1\\]\n\n\nAfter.\n\n---\n\n1. Line one\n   still the note.\n\n   Second paragraph.\n'
    );
  });

  it('ignores code, unknown references and unused definitions', () => {
    const md = [
      'Use `[^x]` literally, see [^missing] and this.[^x]',
      '',
      '```',
      '[^x]: not a definition inside code',
      '```',
      '',
      '[^x]: Real note.',
      '[^unused]: Never referenced.',
    ].join('\n');
    expect(inlineFootnotes(md)).toBe(
      [
        'Use `[^x]` literally, see [^missing] and this.\\[1\\]',
        '',
        '```',
        '[^x]: not a definition inside code',
        '```',
        '',
        '---',
        '',
        '1. Real note.',
        '',
      ].join('\n')
    );
  });

  it('matches labels case-insensitively, as GFM does', () => {
    expect(inlineFootnotes('Text[^Note]\n\n[^note]: n\n')).toBe('Text\\[1\\]\n\n---\n\n1. n\n');
  });

  it('leaves indented code alone, at the top level and in list items', () => {
    const md = [
      'Text.[^1]',
      '',
      '    code [^1] here',
      '',
      '- item',
      '',
      '      nested code [^1]',
      '',
      '  - deeper',
      '',
      '    ```',
      '    fenced [^1]',
      '    ```',
      '',
      '[^1]: Note.',
    ].join('\n');
    const out = inlineFootnotes(md);
    expect(out).toContain('    code [^1] here');
    expect(out).toContain('      nested code [^1]');
    expect(out).toContain('    fenced [^1]');
    expect(out).toContain('Text.\\[1\\]');
  });

  it('still numbers references in list continuations and paragraph continuations', () => {
    const md = '1. item\n\n    more.[^a]\n\nPara\n    lazy.[^a]\n\n[^a]: A.\n';
    expect(inlineFootnotes(md)).toBe(
      '1. item\n\n    more.\\[1\\]\n\nPara\n    lazy.\\[1\\]\n\n---\n\n1. A.\n'
    );
  });

  it('handles a long run of "[^" in linear time', { tags: ['stress'] }, () => {
    const md = `[^a]: d\n\n${'[^'.repeat(64_000)} [^a]`;
    const started = performance.now();
    const out = inlineFootnotes(md);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(out).toContain('\\[1\\]');
  });

  it('numbers the same references as the label pattern it replaced', () => {
    // 3 000 distinct notes: numbering must not rescan the list per reference.
    const ids = Array.from({ length: 3000 }, (_, i) => `n${i}`);
    const md = `${ids.map((id) => `[^${id}]`).join(' ')}\n\n${ids.map((id) => `[^${id}]: ${id}`).join('\n')}\n`;
    expect(inlineFootnotes(md).startsWith('\\[1\\] \\[2\\] \\[3\\]')).toBe(true);
  });

  it('matches labels exactly as before around brackets, carets and blanks', () => {
    const md =
      '[^a[^b] [^] [^ x] [^a] [^^] [^a\n[^b]: one\n[^a[^b]: two\n[^^]: three\n[^a]: four\n';
    expect(inlineFootnotes(md).split('\n---\n')[0]).toBe('\\[1\\] [^] [^ x] \\[2\\] \\[3\\] [^a\n');
  });

  it('keeps escaped references and code that a fence with a language would seem to close', () => {
    const md = 'Typed \\[^1] and real[^1].\n\n```\n```js\n[^1]: in code\n```\n\n[^1]: Note.\n';
    expect(inlineFootnotes(md)).toBe(
      'Typed \\[^1] and real\\[1\\].\n\n```\n```js\n[^1]: in code\n```\n\n---\n\n1. Note.\n'
    );
  });

  it('leaves a code span that wraps over a line alone', () => {
    const md = 'A `b\n[^1] c` d[^1]\n\n[^1]: Note.\n';
    expect(inlineFootnotes(md)).toContain('A `b\n[^1] c` d\\[1\\]');
  });

  it('indents the later paragraphs of note 10 under its text', () => {
    const labels = Array.from({ length: 10 }, (_, i) => `[^${i + 1}]`);
    const notes = labels.map((l) => `${l}: First.\n\n    Second.`).join('\n\n');
    const out = inlineFootnotes(`${labels.join(' ')}\n\n${notes}\n`);
    expect(out).toContain('\n9. First.\n\n   Second.');
    expect(out).toContain('\n10. First.\n\n    Second.');
  });
});
