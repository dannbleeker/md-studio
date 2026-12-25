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
 *
 * A heading below the second level is one line in Markdown: a paragraph of
 * several lines made into one would be written with `&#xA;` between them. Its
 * line breaks become the spaces they are shown as.
 */
function fixInline(before: PmNode, tr: Transaction): Transaction | null {
  const { doc } = tr;
  const start = before.content.findDiffStart(doc.content);
  const ends = before.content.findDiffEnd(doc.content);
  if (start == null || !ends) return null;
  const softBreaks: number[] = [];
  doc.nodesBetween(Math.min(start, ends.b), Math.max(start, ends.b), (node, pos, parent) => {
    if (node.type.name === 'hardbreak' && node.attrs.isInline && Number(parent?.attrs.level) > 2)
      softBreaks.push(pos);
    if (!node.isInline || node.isText || node.type.name === EMBED_NODE_NAME) return;
    for (const mark of node.marks) if (mark.type.spec.code) tr.removeNodeMark(pos, mark);
  });
  for (const pos of softBreaks.reverse())
    tr.replaceWith(pos, pos + 1, doc.type.schema.text(' ', doc.nodeAt(pos)?.marks));
  return tr.docChanged ? tr : null;
}

export const inlineGuards: MilkdownPlugin = $prose(
  () =>
    new Plugin({
      appendTransaction: (trs, oldState, newState) =>
        trs.some((tr) => tr.docChanged) ? fixInline(oldState.doc, newState.tr) : null,
    })
);
