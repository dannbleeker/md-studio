import { lazy, useCallback, useEffect, useRef } from 'react';
import {
  type AnchorPosition,
  buildAnchors,
  fromAnchorPosition,
  toAnchorPosition,
} from '@/domain/scrollMap';
import { t } from '@/i18n';
import { perfMeasure } from '@/services/perfMarks';
import { useStore } from '@/store';
import type { ViewMode } from '@/store/settings';
import { LazyBoundary } from '../ui/LazyBoundary';
import { editors, isHidden } from './editorRegistry';
import type { ScrollAdapter } from './scrollAdapter';
import { TextPane } from './TextPane';
import { VisualPane } from './VisualPane';

type PaneId = 'text' | 'visual';

// Loaded on demand: a same-height placeholder holds its place, so nothing
// shifts, and the start-up chunk stays small.
const FormatToolbar = lazy(() =>
  import('./FormatToolbar').then((m) => ({ default: m.FormatToolbar }))
);

/** Scrolled to the end; a pane that shows all of its document is at its start, not its end. */
const atBottom = (el: HTMLElement) =>
  el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2;

/** Where a pane is in the document; 'end' when it is scrolled all the way down. */
type Place = AnchorPosition | 'end';

const placeOf = ({ scroller, headingOffsets }: ScrollAdapter): Place =>
  atBottom(scroller)
    ? 'end'
    : toAnchorPosition(buildAnchors(headingOffsets(), scroller.scrollHeight), scroller.scrollTop);

function goTo({ scroller, headingOffsets }: ScrollAdapter, place: Place): void {
  scroller.scrollTop =
    place === 'end'
      ? scroller.scrollHeight
      : fromAnchorPosition(buildAnchors(headingOffsets(), scroller.scrollHeight), place);
}

/** The pane a view shows; in split view, the one that leads. */
const shownPane = (mode: ViewMode, leader: PaneId): PaneId =>
  mode === 'split' ? leader : mode === 'text' ? 'text' : 'visual';

/** Scroll `to` so it shows the same place in the document `from` shows. */
function syncScroll(from: ScrollAdapter, to: ScrollAdapter) {
  const started = performance.now();
  goTo(to, placeOf(from));
  perfMeasure('linked-scroll', started);
}

/**
 * Both panes stay mounted in every view mode; text-only and visual-only
 * just hide one. That keeps both editors live (no re-parse when switching
 * modes, sync never pauses) and lets HTML export read the visual pane even
 * when it is hidden.
 */
export function SplitView() {
  const viewMode = useStore((s) => s.viewMode);
  const linkedScroll = useStore((s) => s.settings.linkedScroll);
  const { readWidth, readFont, readSpacing, readTheme } = useStore((s) => s.settings);
  const adapters = useRef<Record<PaneId, ScrollAdapter | null>>({ text: null, visual: null });
  // Only the pane the user is interacting with drives the other; this is
  // what stops the programmatic scroll on the follower from bouncing back.
  const leader = useRef<PaneId>('text');

  const setText = useCallback((a: ScrollAdapter | null) => {
    adapters.current.text = a;
  }, []);
  const setVisual = useCallback((a: ScrollAdapter | null) => {
    adapters.current.visual = a;
  }, []);

  // A view change can bring up a pane that was hidden, and so stayed where it was. It goes to
  // the place the pane on screen was showing, which has to be read before React hides that one:
  // the store tells its subscribers first.
  const carried = useRef<{ from: PaneId; place: Place } | null>(null);
  useEffect(
    () =>
      useStore.subscribe((state, prev) => {
        if (state.viewMode === prev.viewMode) return;
        const from = shownPane(prev.viewMode, leader.current);
        const pane = adapters.current[from];
        carried.current = pane && !isHidden(pane.scroller) ? { from, place: placeOf(pane) } : null;
      }),
    []
  );
  useEffect(() => {
    const left = carried.current;
    carried.current = null;
    if (!left || !linkedScroll) return;
    const { from, place } = left;
    // Entering split view: the pane that was on screen leads (the effect below lines them up).
    if (viewMode === 'split') leader.current = from;
    const to = adapters.current[shownPane(viewMode, from)];
    if (viewMode === 'split' || shownPane(viewMode, from) === from || !to) return;
    editors.linkedScrollPausedUntil = performance.now() + 400;
    goTo(to, place);
    // Again once the pane is laid out: the editor only guesses line heights while hidden.
    const frame = requestAnimationFrame(() => goTo(to, place));
    return () => cancelAnimationFrame(frame);
  }, [viewMode, linkedScroll]);

  useEffect(() => {
    if (viewMode !== 'split' || !linkedScroll) return;
    const { text, visual } = adapters.current;
    if (!text || !visual) return;

    const cleanups: Array<() => void> = [];
    for (const [id, self, other] of [
      ['text', text, visual],
      ['visual', visual, text],
    ] as const) {
      const claim = () => {
        leader.current = id;
      };
      let frame = 0;
      const onScroll = () => {
        if (leader.current !== id || performance.now() < editors.linkedScrollPausedUntil) return;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => syncScroll(self, other));
      };
      const el = self.scroller;
      const parent = el.closest('[data-pane]') ?? el;
      parent.addEventListener('pointerenter', claim);
      parent.addEventListener('pointerdown', claim);
      parent.addEventListener('focusin', claim);
      parent.addEventListener('wheel', claim, { passive: true });
      parent.addEventListener('touchstart', claim, { passive: true });
      el.addEventListener('scroll', onScroll, { passive: true });
      cleanups.push(() => {
        cancelAnimationFrame(frame);
        parent.removeEventListener('pointerenter', claim);
        parent.removeEventListener('pointerdown', claim);
        parent.removeEventListener('focusin', claim);
        parent.removeEventListener('wheel', claim);
        parent.removeEventListener('touchstart', claim);
        el.removeEventListener('scroll', onScroll);
      });
    }
    // Line the panes up immediately when linking is switched on or split view opens.
    const lineUp = () =>
      leader.current === 'visual' ? syncScroll(visual, text) : syncScroll(text, visual);
    lineUp();
    const settled = requestAnimationFrame(lineUp);
    cleanups.push(() => cancelAnimationFrame(settled));
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [viewMode, linkedScroll]);

  return (
    <div
      className="split"
      data-view={viewMode}
      data-read-width={readWidth}
      data-read-font={readFont}
      data-read-spacing={readSpacing}
      data-read-theme={readTheme}
    >
      <section
        className="pane pane-text"
        data-pane="text"
        aria-label={t('pane.text')}
        hidden={viewMode === 'visual' || viewMode === 'read'}
      >
        <TextPane onAdapter={setText} />
      </section>
      <section
        className="pane pane-visual"
        data-pane="visual"
        aria-label={t('pane.visual')}
        hidden={viewMode === 'text'}
      >
        {viewMode === 'read' ? null : (
          <LazyBoundary fallback={<div className="format-toolbar" aria-hidden="true" />}>
            <FormatToolbar />
          </LazyBoundary>
        )}
        <VisualPane onAdapter={setVisual} />
      </section>
    </div>
  );
}
