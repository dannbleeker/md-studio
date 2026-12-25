import type { EditorView } from '@milkdown/kit/prose/view';

/** The plugin key prosemirror-history registers under; the package does not export it. */
const HISTORY_KEY = 'history$';

/**
 * Forgets the visual pane's undo history. One editor shows every tab in turn,
 * so without this Ctrl+Z after a tab switch could put text of the last
 * document into this one. The plugin takes a ready-made history from its own
 * transaction meta (that is how undo itself works), so it is handed the one
 * it starts out with; rebuilding the editor's state would recreate every
 * plugin view.
 */
export function clearVisualHistory(view: EditorView): void {
  const plugin = view.state.plugins.find((p) => 'key' in p && p.key === HISTORY_KEY);
  const state = plugin?.spec.state;
  if (!plugin || !state) return;
  const historyState = state.init.call(plugin, {}, view.state);
  view.dispatch(view.state.tr.setMeta(plugin, { historyState }).setMeta('addToHistory', false));
}
