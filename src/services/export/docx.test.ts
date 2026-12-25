import { Packer } from 'docx';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { markdownToDocxDocument } from './docx';

async function documentXml(markdown: string, part = 'word/document.xml'): Promise<string> {
  const zip = await JSZip.loadAsync(await Packer.toBuffer(markdownToDocxDocument(markdown, 'T')));
  return (await zip.file(part)?.async('string')) ?? '';
}

/** The `<w:p>` elements of the document, as XML strings. */
const paragraphs = (xml: string) => xml.match(/<w:p>[\s\S]*?<\/w:p>|<w:p [\s\S]*?<\/w:p>/g) ?? [];

describe('markdownToDocx', () => {
  it('maps headings to Word heading styles', async () => {
    const xml = await documentXml('# Title\n\n### Small');
    expect(xml).toContain('w:val="Heading1"');
    expect(xml).toContain('w:val="Heading3"');
    expect(xml).toContain('Title');
  });

  it('keeps bold, italic, code and links as Word formatting', async () => {
    const xml = await documentXml('A **b** _i_ `c` [x](https://x.dk)');
    expect(xml).toContain('<w:b/>');
    expect(xml).toContain('<w:i/>');
    expect(xml).toContain('Consolas');
    expect(xml).toContain('w:hyperlink');
  });

  it('writes lists, tables and code blocks', async () => {
    const xml = await documentXml(
      '- one\n  - nested\n\n1. first\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```\nline1\nline2\n```'
    );
    expect(xml).toContain('w:numPr');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('line1');
    expect(xml).toContain('line2');
  });

  it('embeds images it is given and keeps alt text for the rest', async () => {
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
      ),
      (c) => c.charCodeAt(0)
    );
    const images = new Map([
      ['dot.png', { type: 'png' as const, bytes: png, width: 1, height: 1 }],
    ]);
    const zip = await JSZip.loadAsync(
      await Packer.toBuffer(markdownToDocxDocument('![dot](dot.png) ![gone](web.png)', 'T', images))
    );
    expect(Object.keys(zip.files).some((f) => f.startsWith('word/media/'))).toBe(true);
    const xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
    expect(xml).toContain('descr="dot"');
    expect(xml).toContain('[gone]');
  });

  it('sizes an image by displayWidth, capped, and keeps the aspect ratio', async () => {
    const png = Uint8Array.from(
      atob(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
      ),
      (c) => c.charCodeAt(0)
    );
    const extent = async (extra: { displayWidth?: number; displayHeight?: number }) => {
      const images = new Map([
        ['a.png', { type: 'png' as const, bytes: png, width: 400, height: 200, ...extra }],
      ]);
      const zip = await JSZip.loadAsync(
        await Packer.toBuffer(markdownToDocxDocument('![a](a.png)', 'T', images))
      );
      const xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
      const m = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(xml);
      // EMU: 9525 per pixel.
      return [Number(m?.[1]) / 9525, Number(m?.[2]) / 9525];
    };
    expect(await extent({})).toEqual([400, 200]);
    expect(await extent({ displayWidth: 100 })).toEqual([100, 50]);
    expect(await extent({ displayWidth: 100, displayHeight: 80 })).toEqual([100, 80]);
    expect(await extent({ displayWidth: 1200 })).toEqual([600, 300]);
  });

  it('prints the alt text of an attachment image that was not loaded', async () => {
    const xml = await documentXml('![a photo](attachment:img/a.png#size=300)');
    expect(xml).toContain('[a photo]');
    expect(xml).not.toContain('attachment:');
  });

  it('keeps task item text in its bullet', async () => {
    const xml = await documentXml('- [x] done item\n- [ ] todo item');
    expect(xml).toMatch(/☑ <\/w:t>.*?done item/s);
    // One paragraph per item: the text is not split off into its own paragraph.
    expect(xml.match(/<w:p>|<w:p /g)?.length).toBe(2);
  });

  it('numbers each ordered list on its own, from its start', async () => {
    const zip = await JSZip.loadAsync(
      await Packer.toBuffer(
        markdownToDocxDocument('1. a\n2. b\n\npara\n\n1. c\n\nmore\n\n5. five', 'T')
      )
    );
    const xml = (await zip.file('word/document.xml')?.async('string')) ?? '';
    const numIds = [...xml.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
    expect(new Set(numIds).size).toBe(3);
    const numbering = (await zip.file('word/numbering.xml')?.async('string')) ?? '';
    expect(numbering).toContain('<w:start w:val="5"/>');
  });

  it('decodes named HTML entities', async () => {
    const xml = await documentXml('A &copy; B &mdash; C');
    expect(xml).toContain('A © B — C');
  });

  it('writes tabs in code as Word tabs', async () => {
    const xml = await documentXml('```\n\tif (a) {\n\t\treturn 1;\n```\n\n`a\tb`');
    expect(xml).toContain('<w:tab/>');
    expect(xml).not.toMatch(/<w:t[^>]*>[^<]*\t/);
  });

  it('keeps lists, headings and code inside a quote indented with the quote bar', async () => {
    const xml = await documentXml('> intro\n>\n> - a\n>   - b\n>\n> # H\n>\n> ```\n> code\n> ```');
    for (const text of ['>a<', '>b<', '>H<', '>code<']) {
      const p = paragraphs(xml).find((para) => para.includes(text));
      expect(p, text).toContain('w:pBdr');
    }
    const item = paragraphs(xml).find((para) => para.includes('>a<')) ?? '';
    expect(item).toContain('w:numPr');
    expect(Number(item.match(/w:ind w:left="(\d+)"/)?.[1])).toBeGreaterThan(720);
  });

  it('starts a nested ordered list at its own number', async () => {
    const numbering = await documentXml('1. a\n   5. x\n   6. y', 'word/numbering.xml');
    expect(numbering).toContain('w:start w:val="5"');
  });

  it('aligns table columns as the delimiter row says', async () => {
    const xml = await documentXml('| l | c | r |\n| :- | :-: | -: |\n| 1 | 2 | 3 |');
    expect(xml).toContain('<w:jc w:val="center"/>');
    expect(xml).toContain('<w:jc w:val="end"/>');
  });

  it('keeps code exactly as written, entities included', async () => {
    const xml = await documentXml('Use `&amp;` for &copy;\n\n```\n&lt;x&gt;\n```');
    expect(xml).toContain('&amp;amp;');
    expect(xml).toContain('©');
    expect(xml).toContain('&amp;lt;x&amp;gt;');
  });

  it('keeps a list item whose first block is a code block', async () => {
    const xml = await documentXml('- ```\n  CODEX\n  ```\n- two');
    expect(xml).toContain('CODEX');
    expect(xml).toContain('two');
  });

  it('keeps bold text and pictures inside a link', async () => {
    const xml = await documentXml('[a **b** c](https://x.dk)');
    const link = /<w:hyperlink[\s\S]*?<\/w:hyperlink>/.exec(xml)?.[0] ?? '';
    expect(link).toContain('<w:b/>');
    expect(link.match(/w:val="Hyperlink"/g)).toHaveLength(3);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
    const zip = await JSZip.loadAsync(
      await Packer.toBuffer(
        markdownToDocxDocument(
          '[![Logo](a.png)](https://x.dk)',
          'T',
          new Map([['a.png', { type: 'png' as const, width: 4, height: 4, bytes: png }]])
        )
      )
    );
    const picture = (await zip.file('word/document.xml')?.async('string')) ?? '';
    expect(picture).toMatch(/<w:hyperlink[\s\S]*<w:drawing>[\s\S]*<\/w:hyperlink>/);
  });
});
