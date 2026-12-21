import type { RemarkPlugin } from '@milkdown/kit/transformer';
import { defaultHandlers, type Handle } from 'mdast-util-to-markdown';

/**
 * From Milkdown 7.25, preset-commonmark's `remarkMarker` writes each paragraph
 * and heading that holds emphasis with the user's own marker (`_` or `*`), then
 * parses the result back with micromark to prove it still means the same.
 * micromark resolves a paragraph's emphasis in more than linear time, so one
 * paragraph with thousands of marks made serializing superlinear
 * (serializerScaling.test.ts), and crafted notes reach the serializer
 * (SECURITY.md).
 *
 * This keeps that check for every ordinary block and skips it past
 * `MAX_CHECKED_MARKS` emphasis and strong nodes, where remark's own handler
 * writes the block: correct Markdown, and it still prefers the node's own
 * marker, only without the proof.
 * A block the user did not edit is kept as written by keepSourceStyle anyway.
 */
export const MAX_CHECKED_MARKS = 200;

type Mdast = { type: string; children?: readonly Mdast[] };
type Extension = { handlers?: Record<string, Handle | undefined> };

/** How many emphasis and strong nodes `node` holds, counting no further than `limit` + 1. */
function marksIn(node: Mdast, limit: number): number {
  let count = 0;
  const stack: Mdast[] = [node];
  while (stack.length > 0 && count <= limit) {
    const next = stack.pop();
    if (!next) break;
    if (next.type === 'emphasis' || next.type === 'strong') count++;
    if (next.children) stack.push(...next.children);
  }
  return count;
}

export const boundedMarkerCheck: RemarkPlugin = {
  plugin: function (this: { data(): { toMarkdownExtensions?: unknown[] } }) {
    const data = this.data();
    const extensions = data.toMarkdownExtensions ?? [];
    const mine: Extension = {};
    /**
     * The handler this extension stands in front of: the last one before it in the list, read
     * when first needed, because remark-stringify reads the list only when it serializes and
     * plugins may still be adding to it now. Later extensions win, and `remarkMarker` puts its
     * handlers at the front.
     */
    const before = (type: 'paragraph' | 'heading'): Handle => {
      const list = (data.toMarkdownExtensions ?? []) as Extension[];
      const at = list.indexOf(mine);
      for (let i = (at < 0 ? list.length : at) - 1; i >= 0; i--) {
        const handle = list[i]?.handlers?.[type];
        if (handle) return handle;
      }
      return defaultHandlers[type] as Handle;
    };
    const bounded =
      (type: 'paragraph' | 'heading'): Handle =>
      (node, parent, state, info) =>
        marksIn(node as Mdast, MAX_CHECKED_MARKS) > MAX_CHECKED_MARKS
          ? (defaultHandlers[type] as Handle)(node, parent, state, info)
          : before(type)(node, parent, state, info);
    mine.handlers = { paragraph: bounded('paragraph'), heading: bounded('heading') };
    extensions.push(mine);
    data.toMarkdownExtensions = extensions;
  },
  options: {},
};
