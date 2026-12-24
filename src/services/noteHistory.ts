import { create } from 'zustand';
import { useStore } from '@/store';
import { openHandle } from './documentActions';

/**
 * Back and forward through the notes opened by following links or from the
 * folder panel, like a browser's history. Only these moves are recorded;
 * switching tabs by hand is not.
 */
const MAX_ENTRIES = 50;
const entries: FileSystemFileHandle[] = [];
let index = -1;

export const useNavHistory = create<{ canBack: boolean; canForward: boolean }>()(() => ({
  canBack: false,
  canForward: false,
}));

const publish = () =>
  useNavHistory.setState({ canBack: index > 0, canForward: index < entries.length - 1 });

async function same(a: FileSystemFileHandle, b: FileSystemFileHandle): Promise<boolean> {
  if (a === b) return true;
  try {
    return (await a.isSameEntry?.(b)) ?? false;
  } catch {
    return false;
  }
}

/**
 * Opens a note and, once it is open, records the move. The note already open
 * is the first entry. False when it could not be opened (a toast says why).
 */
export async function navigateToNote(handle: FileSystemFileHandle): Promise<boolean> {
  const current = useStore.getState().fileHandle;
  if (!(await openHandle(handle))) return false;
  if (entries.length === 0 && current) {
    entries.push(current);
    index = 0;
  }
  entries.length = index + 1;
  const last = entries[index];
  if (!last || !(await same(last, handle))) {
    entries.push(handle);
    if (entries.length > MAX_ENTRIES) entries.shift();
    index = entries.length - 1;
  }
  publish();
  return true;
}

/** A step still opening its note: a held Alt+Left repeats faster than notes open. */
let stepping = false;

/**
 * Moves only once the note is open. One that cannot be (deleted, moved,
 * permission refused) leaves the history where it was and is dropped from
 * it, so the next step goes past it instead of failing on it again.
 */
async function step(by: -1 | 1): Promise<void> {
  let at = index + by;
  const target = entries[at];
  if (!target || stepping) return;
  stepping = true;
  try {
    const opened = await openHandle(target);
    // A link followed meanwhile may have shifted or cut the list.
    if (entries[at] !== target) at = entries.indexOf(target);
    if (at < 0) return;
    if (opened) index = at;
    else {
      entries.splice(at, 1);
      if (at < index) index--;
    }
    publish();
  } finally {
    stepping = false;
  }
}

export const goBack = (): Promise<void> => step(-1);
export const goForward = (): Promise<void> => step(1);

export function resetHistoryForTest(): void {
  entries.length = 0;
  index = -1;
  stepping = false;
  publish();
}
