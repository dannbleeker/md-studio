import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Node as PmNode } from '@milkdown/kit/prose/model';
import { Plugin, type Transaction } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';
import { EMBED_NODE_NAME } from '@/domain/embeds';

/**
 * Inline code holds text only. Applied over an image, a line break, a footnote
 * reference or an HTML tag, the serializer would write that node as an empty
 * code span: the image is gone from the file and the backticks run together.
 * The mark is taken off everything but text, so the code stops before such a
 * node and starts again after it. Embeds have their own rule (`fixEmbeds`).
 */
function uncodeNodes(before: PmNode, tr: Transaction): Transaction | null {
  const { doc } = tr;
  const start = before.content.findDiffStart(doc.content);
  const ends = before.content.findDiffEnd(doc.content);
  if (start == null || !ends) return null;
  doc.nodesBetween(Math.min(start, ends.b), Math.max(start, ends.b), (node, pos) => {
    if (!node.isInline || node.isText || node.type.name === EMBED_NODE_NAME) return;
    for (const mark of node.marks) if (mark.type.spec.code) tr.removeNodeMark(pos, mark);
  });
  return tr.docChanged ? tr : null;
}

export const codeMarkGuard: MilkdownPlugin = $prose(
  () =>
    new Plugin({
      appendTransaction: (trs, oldState, newState) =>
        trs.some((tr) => tr.docChanged) ? uncodeNodes(oldState.doc, newState.tr) : null,
    })
);
