import { Editor, remarkCtx, rootCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { expect, it } from 'vitest';
import { findHeadings } from '@/domain/headings';

/** Lines whose order decides what is a heading: markers, containers, lazy lines, HTML. */
const LINES = [
  '',
  '',
  'a',
  '# h',
  '## h ##',
  '    # h',
  '\t# h',
  '> # h',
  '- # h',
  '- a',
  '  # h',
  '1. a',
  '   # h',
  '> a',
  '---',
  '===',
  '  ---',
  '    ---',
  '> ---',
  '```',
  '~~~',
  '<div>',
  '</div>',
  '<!--',
  '-->',
  '[a]: /u',
  '| a |',
  '| - |',
  '#h',
  '***',
];

type Node = { type: string; depth?: number; children?: Node[]; position?: Pos };
type Pos = { start: { line: number } };

it('finds the headings the visual pane shows', async () => {
  const editor = await Editor.make()
    .config((ctx) => ctx.set(rootCtx, document.createElement('div')))
    .use(commonmark)
    .use(gfm)
    .create();
  // The parser alone: the plugins rewrite the tree, never which blocks are headings.
  const remark = editor.action((ctx) => ctx.get(remarkCtx));
  const truth = (md: string): string => {
    const out: string[] = [];
    // Top level only: a heading inside a quote or a list is not a section of the document.
    for (const node of (remark.parse(md) as Node).children ?? [])
      if (node.type === 'heading')
        out.push(`${(node.position?.start.line ?? 0) - 1}:${node.depth}`);
    return out.join(' ');
  };
  let seed = 7;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const wrong: string[] = [];
  for (let i = 0; i < 6000; i++) {
    const size = 2 + Math.floor(next() * 6);
    const md = Array.from({ length: size }, () => LINES[Math.floor(next() * LINES.length)]).join(
      '\n'
    );
    // Unclosed front matter is read by our own rule, not remark's.
    if (md.startsWith('---')) continue;
    const found = findHeadings(md)
      .map((h) => `${h.line}:${h.level}`)
      .join(' ');
    // remark starts a heading at a definition written right above it; ours is the text's line.
    const lines = (s: string) => (md.includes('[a]:') ? s.replace(/\d+:/g, '') : s);
    if (lines(found) !== lines(truth(md)))
      wrong.push(`${JSON.stringify(md)} ${found} | ${truth(md)}`);
  }
  await editor.destroy();
  expect(wrong).toEqual([]);
}, 60_000);
