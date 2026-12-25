import { type Command, Plugin, TextSelection } from '@milkdown/kit/prose/state';

/**
 * Enter over a selection that covers a whole block with nothing to type in
 * next to it (a list above a horizontal rule, say): deleting it leaves no
 * paragraph to split, and ProseMirror's own Enter fails on that. This leaves
 * an empty paragraph in its place, and any other case to ProseMirror.
 */
export const enterOverBlocks: Command = (state, dispatch) => {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || selection.$from.sameParent(selection.$to))
    return false;
  const tr = state.tr.deleteSelection();
  const { $from } = tr.selection;
  const paragraph = state.schema.nodes.paragraph;
  if ($from.depth > 0 || !paragraph) return false;
  const at = Math.min(tr.mapping.map(selection.from, -1), $from.pos);
  const index = tr.doc.resolve(at).index(0);
  if (!tr.doc.canReplaceWith(index, index, paragraph)) return false;
  tr.insert(at, paragraph.create());
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  return true;
};

export const enterKey = new Plugin({
  props: {
    handleKeyDown: (view, event) =>
      event.key === 'Enter' &&
      !(event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || view.composing) &&
      enterOverBlocks(view.state, view.dispatch),
  },
});
