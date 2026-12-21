import { Editor, parserCtx, remarkPluginsCtx, rootCtx, serializerCtx } from '@milkdown/kit/core';
import { commonmark } from '@milkdown/kit/preset/commonmark';
import { gfm } from '@milkdown/kit/preset/gfm';
import { afterEach, describe, expect, it } from 'vitest';
import { boundedMarkerCheck, MAX_CHECKED_MARKS } from './boundedMarkerCheck';

let editor: Editor | undefined;

afterEach(async () => {
  await editor?.destroy();
  editor = undefined;
});

async function roundTrip(md: string, bounded: boolean): Promise<string> {
  const root = document.createElement('div');
  document.body.append(root);
  const made = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      if (bounded) ctx.update(remarkPluginsCtx, (plugins) => [...plugins, boundedMarkerCheck]);
    })
    .use(commonmark)
    .use(gfm)
    .create();
  editor = made;
  return made.action((ctx) => ctx.get(serializerCtx)(ctx.get(parserCtx)(md)));
}

describe('boundedMarkerCheck', () => {
  it('leaves an ordinary block exactly as Milkdown writes it, own markers kept', async () => {
    const md = 'An _underscored_ and a __strong__ word.\n\n# A _heading_\n';
    const plain = await roundTrip(md, false);
    expect(plain).toBe(md);
    await editor?.destroy();
    expect(await roundTrip(md, true)).toBe(plain);
  });

  it('writes a block with too many marks with remark’s own handler, as the user wrote it', async () => {
    // Remark's handler prefers the node's own marker too, so this one is not even restyled. The
    // time it saves is held by serializerScaling.test.ts, which fails without this plugin.
    const md = `${'a _b_ '.repeat(MAX_CHECKED_MARKS + 1).trim()}\n`;
    expect(await roundTrip(md, true)).toBe(md);
  });
});
