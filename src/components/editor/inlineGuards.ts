import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { isHistoryTransaction } from '@milkdown/kit/prose/history';
import type { Mark, Node as PmNode } from '@milkdown/kit/prose/model';
import { Plugin, type Transaction } from '@milkdown/kit/prose/state';
import { $prose } from '@milkdown/kit/utils';
import { EMBED_NODE_NAME } from '@/domain/embeds';
import { embedMarks } from './embedNode';

/** What to do with one line break (`size` characters); `null` leaves it out. */
type BreakFix = {
  pos: number;
  size: number;
  marks: readonly Mark[];
  to: 'space' | 'break' | 'new' | null;
};

const inCell = (doc: PmNode, pos: number): boolean => {
  const $pos = doc.resolve(pos);
  return $pos.depth > 1 && /cell/.test(String($pos.node(-1).type.spec.tableRole));
};

/**
 * Whether the serializer has to open `mark` again at the break `node`, though the text
 * before has it too: there it stands inside formatting that began earlier and ends
 * before the break (`~~de*l*~~` and then the break).
 */
function startsAnew(mark: Mark, node: PmNode, parent: PmNode, index: number): boolean {
  const before = parent.child(index - 1);
  const ended = before.marks.filter((m) => !m.isInSet(node.marks));
  if (ended.length === 0) return false;
  const startOf = (m: Mark): number => {
    let at = index - 1;
    while (at > 0 && m.isInSet(parent.child(at - 1).marks)) at--;
    return at;
  };
  const start = startOf(mark);
  return ended.some((m) => {
    const from = startOf(m);
    return from < start || (from === start && before.marks.indexOf(m) < before.marks.indexOf(mark));
  });
}

/**
 * The serializer has no way to write some inline nodes where an edit can leave them.
 *
 * Inline code holds text only. Applied over an image, a line break, a footnote
 * reference or an HTML tag, it was written as an empty code span: the image was
 * gone from the file and the backticks ran together. The mark is taken off
 * everything but text, so the code stops before such a node and starts again
 * after it. Embeds have their own rule (`fixEmbeds`).
 *
 * A soft line break is written as `&#xA;` where Markdown cannot hold one: at the
 * start of a paragraph (Enter at the end of a line inside one), at the edge of
 * bold or italic text, and in a heading below the second level or a table cell. It
 * is left out, put outside the formatting, and made a space there. The lines of a code block
 * joined to a paragraph hold plain `\n` characters, which become such breaks.
 * A hard break has the same trouble at the edge of bold or italic text.
 */
function fixInline(before: PmNode, tr: Transaction): Transaction | null {
  const { doc } = tr;
  const start = before.content.findDiffStart(doc.content);
  const ends = before.content.findDiffEnd(doc.content);
  if (start == null || !ends) return null;
  const size = doc.content.size;
  const breaks: BreakFix[] = [];
  // One position wider: a break beside the change may be at an edge only now.
  const from = Math.max(0, Math.min(start, ends.b) - 1);
  const to = Math.min(size, Math.max(start, ends.b) + 1);
  doc.nodesBetween(from, to, (node, pos, parent, index) => {
    if (node.isText && parent && !parent.type.spec.code && node.text?.includes('\n')) {
      if (node.marks.some((mark) => mark.type.spec.code)) return;
      for (const run of node.text.matchAll(/\n+/g))
        breaks.push({ pos: pos + run.index, size: run[0].length, marks: node.marks, to: 'new' });
      return;
    }
    if (!node.isInline || node.isText || node.type.name === EMBED_NODE_NAME) return;
    const code = node.marks.filter((mark) => mark.type.spec.code);
    if (node.type.name === 'hardbreak' && parent) {
      const soft = Boolean(node.attrs.isInline);
      const next = parent.maybeChild(index + 1);
      // An embed never carries a link mark, also inside link text: it says nothing about that one.
      const inside = (mark: Mark, beside: PmNode | null) =>
        beside !== null &&
        (mark.isInSet(beside.marks) ||
          (beside.type.name === EMBED_NODE_NAME && embedMarks([mark]).length === 0));
      const marks = node.marks.filter(
        (mark) =>
          !mark.type.spec.code &&
          inside(mark, parent.maybeChild(index - 1)) &&
          inside(mark, next) &&
          !startsAnew(mark, node, parent, index)
      );
      if (soft && index === 0 && next) breaks.push({ pos, size: 1, marks, to: null });
      else if (soft && (Number(parent.attrs.level) > 2 || inCell(doc, pos)))
        breaks.push({ pos, size: 1, marks, to: 'space' });
      else if (marks.length < node.marks.length) breaks.push({ pos, size: 1, marks, to: 'break' });
      return;
    }
    for (const mark of code) tr.removeNodeMark(pos, mark);
  });
  // Back to front, so earlier positions stay valid.
  const { schema } = doc.type;
  for (const { pos, size: length, marks, to: kind } of breaks.reverse()) {
    if (kind === null) tr.delete(pos, pos + length);
    else if (kind === 'space') tr.replaceWith(pos, pos + length, schema.text(' ', marks));
    else if (kind === 'break') tr.setNodeMarkup(pos, null, doc.nodeAt(pos)?.attrs, marks);
    else {
      const made = schema.nodes.hardbreak?.create({ isInline: true }, null, marks);
      tr.replaceWith(pos, pos + length, made ?? schema.text(' ', marks));
    }
  }
  return tr.docChanged ? tr : null;
}

export const inlineGuards: MilkdownPlugin = $prose(
  () =>
    new Plugin({
      // What the text pane or a load brought in is the user's source, read as it stands, and
      // undo goes back to a state that was fixed or was such a source.
      appendTransaction: (trs, oldState, newState) =>
        trs.some(
          (tr) => tr.docChanged && tr.getMeta('addToHistory') !== false && !isHistoryTransaction(tr)
        )
          ? fixInline(oldState.doc, newState.tr)
          : null,
    })
);
