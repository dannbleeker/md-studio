import { describe, expect, it } from 'vitest';
import { straightenPastedTables as straighten } from './pastedTables';

/** The rows as `a|b`, header cells in capitals only where they are `<th>`: `[a]`. */
function rows(html: string): string[] {
  const { body } = new DOMParser().parseFromString(straighten(html), 'text/html');
  return [...body.querySelectorAll('tr')].map((row) =>
    [...row.cells]
      .map((c) => {
        const text = (c.textContent ?? '').replace(/\s+/g, ' ').trim();
        return c.nodeName === 'TH' ? `[${text}]` : text;
      })
      .join('|')
  );
}

describe('straightenPastedTables', () => {
  it('leaves HTML without a table alone', () => {
    const html = '<meta charset="utf-8"><p>a <b>b</b></p>';
    expect(straighten(html)).toBe(html);
  });

  it('has header cells in the first row only', () => {
    expect(
      rows('<table><tr><th>A</th><th>B</th></tr><tr><th>r</th><td>1</td></tr></table>')
    ).toEqual(['[A]|[B]', 'r|1']);
    expect(
      rows('<table><tr><th>r</th><td>1</td></tr><tr><th>s</th><td>2</td></tr></table>')
    ).toEqual(['r|1', 's|2']);
    expect(rows('<table><thead><tr><td>A</td></tr></thead><tr><td>1</td></tr></table>')).toEqual([
      '[A]',
      '1',
    ]);
  });

  it('gives a header row that stands alone a row under it', () => {
    expect(rows('<table><tr><th>A</th><th>B</th></tr></table>')).toEqual(['[A]|[B]', '|']);
  });

  it('puts blocks and line breaks in a cell on one line and keeps the formatting', () => {
    const html =
      '<table><tr><td><p>x</p><p><b>y</b></p></td><td>k<br>l</td></tr><tr><td><ul><li>m</li><li>n</li></ul></td><td>o</td></tr></table>';
    expect(rows(html)).toEqual(['x y|k l', 'm n|o']);
    expect(straighten(html)).toContain('<b>y</b>');
  });

  it('fills the place of merged cells, so the others stay in their column', () => {
    expect(
      rows(
        '<table><tr><td rowspan="2">a</td><td colspan="2">b</td></tr><tr><td>c</td><td>d</td></tr></table>'
      )
    ).toEqual(['a|b|', '|c|d']);
    expect(
      rows('<table><tr><td>a</td><td rowspan="9">b</td></tr><tr><td>c</td></tr></table>')
    ).toEqual(['a|b', 'c|']);
  });

  it('keeps the caption and the alignment', () => {
    const html = straighten(
      '<table><caption>Sales</caption><tr><td align="right">1</td><td>2</td></tr></table>'
    );
    expect(html).toContain('<p>Sales</p><table>');
    expect(html).toContain('<td style="text-align: right;">1</td>');
  });

  it('leaves tables that lay out a page alone', () => {
    const mail = '<table><tbody><tr><td><p>Hi</p><p>there</p></td></tr></tbody></table>';
    expect(straighten(mail)).toBe(mail);
    expect(
      straighten(`<table role="presentation"><tbody><tr><td>${mail}</td></tr></tbody></table>`)
    ).toContain('<p>Hi</p><p>there</p>');
  });

  it('does not blow up on merged cells made to', () => {
    const cell = '<td colspan="1000" rowspan="60000">x</td>';
    const html = straighten(`<table>${`<tr>${cell.repeat(50)}</tr>`.repeat(50)}</table>`);
    expect(html.length).toBeLessThan(400_000);
  });

  it('takes time in proportion to the size', { tags: ['stress'] }, () => {
    const time = (n: number) => {
      const wide = `<table>${`<tr>${'<td>x</td>'.repeat(n)}</tr>`.repeat(2)}</table>`;
      const t0 = performance.now();
      straighten(wide);
      return performance.now() - t0;
    };
    time(1_000);
    expect(time(8_000)).toBeLessThan(time(4_000) * 4 + 50);
  });
});
