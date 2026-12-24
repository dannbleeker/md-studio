import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocument } from '@/domain/document';
import { resetStoreForTest, syncedTabs, useStore } from '@/store';
import { registerFlush } from '@/store/flush';
import { useUiStore } from '@/store/ui';
import {
  checkDiskChanges,
  closeTab,
  newDocument,
  openDroppedFile,
  openHandle,
  openRecent,
  openUserGuide,
  restoreDocumentHandle,
  saveDocument,
  switchTab,
} from './documentActions';

const adoptAttachmentFolder = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./attachments', () => ({ adoptAttachmentFolder }));

const handles = new Map<string, FileSystemFileHandle>();
vi.mock('./handleStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./handleStore')>()),
  FOLDER_OWNER: 'folder-mode',
  getHandle: async (id: string) => handles.get(id) ?? null,
  // Like the real store: the same file keeps its id.
  putHandle: async (h: FileSystemFileHandle) => {
    for (const [known, stored] of handles) if (stored === h) return known;
    const id = `id-${handles.size + 1}`;
    handles.set(id, h);
    return id;
  },
  pruneHandles: async () => {},
  ensurePermission: async (h: FileSystemFileHandle & { granted?: boolean }) => h.granted !== false,
}));

type FakeHandle = FileSystemFileHandle & {
  /** The file's text read as UTF-8. */
  content: string;
  /** The file's raw bytes, when set (they win over `content`). */
  bytes?: Uint8Array | undefined;
  granted?: boolean;
  missing?: boolean;
};

function fakeHandle(name: string, content: string, opts: Partial<FakeHandle> = {}): FakeHandle {
  const h = {
    kind: 'file',
    name,
    content,
    ...opts,
    async getFile() {
      if (h.missing) throw new DOMException('gone', 'NotFoundError');
      return new File([(h.bytes as BlobPart | undefined) ?? h.content], name);
    },
    async createWritable() {
      return {
        write: async (data: string | Uint8Array) => {
          h.bytes = typeof data === 'string' ? undefined : data;
          h.content =
            typeof data === 'string'
              ? data
              : new TextDecoder('utf-8', { ignoreBOM: true }).decode(data);
        },
        close: async () => {},
      };
    },
  };
  return h as unknown as FakeHandle;
}

const recent = (handleId?: string) => ({
  fileName: 'notes.md',
  title: 'Notes',
  markdown: '# Snapshot',
  openedAt: 1,
  ...(handleId ? { handleId } : {}),
});

describe('recent files with handles', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
  });

  it('opens one tab for a recent file clicked twice', async () => {
    handles.set('id-1', fakeHandle('notes.md', '# Disk'));
    await Promise.all([openRecent(recent('id-1')), openRecent(recent('id-1'))]);
    expect(
      syncedTabs(useStore.getState()).filter((t) => t.doc.fileName === 'notes.md')
    ).toHaveLength(1);
  });

  it('reopens the file from disk, current content, linked for Save', async () => {
    const h = fakeHandle('notes.md', '# On disk now');
    handles.set('h1', h);
    await openRecent(recent('h1'));
    const s = useStore.getState();
    expect(s.doc.markdown).toBe('# On disk now');
    expect(s.fileHandle).toBe(h);
    expect(s.handleId).toBe('h1');

    s.setMarkdown('# Edited', 'text');
    await saveDocument();
    expect(h.content).toBe('# Edited');
  });

  it('falls back to the snapshot when the file is gone', async () => {
    handles.set('h1', fakeHandle('notes.md', 'x', { missing: true }));
    await openRecent(recent('h1'));
    expect(useStore.getState().doc.markdown).toBe('# Snapshot');
    expect(useStore.getState().fileHandle).toBeNull();
  });

  it('falls back to the snapshot when permission is refused', async () => {
    handles.set('h1', fakeHandle('notes.md', 'x', { granted: false }));
    await openRecent(recent('h1'));
    expect(useStore.getState().doc.markdown).toBe('# Snapshot');
    expect(useStore.getState().fileHandle).toBeNull();
  });

  it('opens snapshot-only entries as before', async () => {
    await openRecent(recent());
    expect(useStore.getState().doc.markdown).toBe('# Snapshot');
  });

  it('re-attaches the open document’s file after a reload', async () => {
    const h = fakeHandle('a.md', '# A');
    handles.set('h9', h);
    localStorage.setItem('md-studio:document:v1', JSON.stringify(createDocument('# A', 'a.md')));
    localStorage.setItem('md-studio:document-handle:v1', JSON.stringify('h9'));
    resetStoreForTest();
    expect(useStore.getState().fileHandle).toBeNull();
    await restoreDocumentHandle();
    expect(useStore.getState().fileHandle).toBe(h);
  });

  it('does not write to a file whose permission was refused', async () => {
    const h = fakeHandle('a.md', 'original', { granted: false });
    useStore.getState().loadDocument(createDocument('new', 'a.md'), h, 'h1');
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    // jsdom has no object URLs.
    Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:x', configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, configurable: true });
    await saveDocument();
    expect(h.content).toBe('original');
    expect(click).toHaveBeenCalled(); // fell back to a download
    click.mockRestore();
  });
});

describe('Open files in Read view', () => {
  beforeEach(() => {
    resetStoreForTest();
    useStore.getState().setViewMode('split');
  });

  it('opens a file in Read view when the setting is on', async () => {
    useStore.getState().updateSettings({ openInReadView: true });
    await openDroppedFile(new File(['# Hi'], 'hi.md'));
    expect(useStore.getState().viewMode).toBe('read');
  });

  it('leaves the view alone when it is off', async () => {
    useStore.getState().updateSettings({ openInReadView: false });
    await openDroppedFile(new File(['# Hi'], 'hi.md'));
    expect(useStore.getState().viewMode).toBe('split');
  });

  it('is on by default', async () => {
    await openDroppedFile(new File(['# Hi'], 'hi.md'));
    expect(useStore.getState().viewMode).toBe('read');
  });

  it('opens a new document for editing, in the layout last used', async () => {
    useStore.getState().setViewMode('text');
    useStore.getState().setViewMode('read');
    await newDocument();
    expect(useStore.getState().viewMode).toBe('text');
  });
});

describe('opening a file that is already open', () => {
  beforeEach(() => resetStoreForTest());
  const fileNames = () => useStore.getState().tabs.map((t) => t.doc.fileName);

  it('switches to the tab of a file dropped twice, keeping its edits', async () => {
    await openDroppedFile(new File(['# Same'], 'same.md'));
    useStore.getState().setMarkdown('# Same, edited', 'text');
    await openDroppedFile(new File(['other'], 'other.md'));
    await openDroppedFile(new File(['# Same'], 'same.md'));
    expect(fileNames()).toEqual(['same.md', 'other.md']);
    expect(useStore.getState().doc.markdown).toBe('# Same, edited');
  });

  it('opens a new tab when the dropped content differs', async () => {
    await openDroppedFile(new File(['v1'], 'same.md'));
    await openDroppedFile(new File(['v2'], 'same.md'));
    expect(fileNames()).toEqual(['same.md', 'same.md']);
  });

  it('switches to an open snapshot instead of opening it again', async () => {
    const entry = { fileName: 'snap.md', title: '', markdown: 'snap', openedAt: 0 };
    await openRecent(entry);
    await openDroppedFile(new File(['x'], 'x.md'));
    await openRecent(entry);
    expect(fileNames()).toEqual(['snap.md', 'x.md']);
    expect(useStore.getState().doc.fileName).toBe('snap.md');
  });
});

describe('files changed on disk outside MD Studio', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
  });
  const openOnDisk = (h: FakeHandle) =>
    useStore.getState().loadDocument(createDocument(h.content, h.name), h, 'id-x');

  it('reloads a tab without unsaved changes', async () => {
    const h = fakeHandle('a.md', 'v1');
    openOnDisk(h);
    h.content = 'v2 from another app';
    await checkDiskChanges();
    expect(useStore.getState().doc).toMatchObject({
      markdown: 'v2 from another app',
      savedMarkdown: 'v2 from another app',
    });
  });

  it('takes the new line endings and encoding with the reloaded text', async () => {
    const h = fakeHandle('a.md', 'v1\n');
    openOnDisk(h);
    h.content = 'v2\r\nmore\r\n';
    await checkDiskChanges();
    expect(useStore.getState().doc.markdown).toBe('v2\nmore\n');
    useStore.getState().setMarkdown('v3\nmore\n', 'text');
    await saveDocument();
    expect(h.content).toBe('v3\r\nmore\r\n');
  });

  it('checks the tab that shows once the one before it is closed', async () => {
    const a = fakeHandle('a.md', 'A');
    const b = fakeHandle('b.md', 'B');
    useStore.getState().loadDocument(createDocument('A', 'a.md'), a, 'id-a');
    useStore.getState().loadDocument(createDocument('B', 'b.md'), b, 'id-b');
    a.content = 'A from another app';
    await closeTab();
    expect(useStore.getState().doc).toMatchObject({
      fileName: 'a.md',
      markdown: 'A from another app',
    });
  });

  it('counts a visual edit not yet reported as unsaved work, not reloading over it', async () => {
    const h = fakeHandle('a.md', 'v1');
    openOnDisk(h);
    let pending = true;
    const off = registerFlush(() => {
      if (pending) useStore.getState().setMarkdown('v1 typed', 'visual');
      pending = false;
    });
    h.content = 'v2 from another app';
    await checkDiskChanges();
    off();
    expect(useStore.getState().doc.markdown).toBe('v1 typed');
  });

  it('keeps unsaved work and asks before Save overwrites the newer file', async () => {
    const h = fakeHandle('a.md', 'v1');
    openOnDisk(h);
    useStore.getState().setMarkdown('my edit', 'text');
    h.content = 'v2 from another device';
    await checkDiskChanges();
    expect(useStore.getState().doc.markdown).toBe('my edit');

    const saving = saveDocument();
    await vi.waitFor(() => expect(useUiStore.getState().confirm).not.toBeNull());
    useUiStore.getState().confirm?.resolve(false);
    await saving;
    expect(h.content).toBe('v2 from another device');

    const again = saveDocument();
    await vi.waitFor(() => expect(useUiStore.getState().confirm).not.toBeNull());
    useUiStore.getState().confirm?.resolve(true);
    await again;
    expect(h.content).toBe('my edit');
  });

  it('writes a deleted file back without the "newer file" prompt', async () => {
    useUiStore.setState({ confirm: null, toasts: [] });
    const h = fakeHandle('a.md', 'v1');
    openOnDisk(h);
    useStore.getState().setMarkdown('v2', 'text');
    h.missing = true;
    const saving = saveDocument();
    await vi.waitFor(() => expect(h.content).toBe('v2'));
    expect(useUiStore.getState().confirm).toBeNull();
    await saving;
    expect(useStore.getState().doc.savedMarkdown).toBe('v2');
  });

  it('saves without asking when the file is as we left it', async () => {
    const h = fakeHandle('a.md', 'v1');
    openOnDisk(h);
    useStore.getState().setMarkdown('v1 edited', 'text');
    await saveDocument();
    expect(useUiStore.getState().confirm).toBeNull();
    expect(h.content).toBe('v1 edited');
  });
});

describe('saves that take a while', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
  });

  /** A handle whose write waits until `release()` is called. */
  function slowHandle(name: string, content: string) {
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const h = fakeHandle(name, content);
    const createWritable = h.createWritable.bind(h);
    Object.assign(h, {
      async createWritable() {
        const w = await createWritable();
        return { write: w.write, close: async () => gate.then(w.close) };
      },
    });
    return { h, release: () => release() };
  }

  it('keeps edits made during a save marked as unsaved', async () => {
    const { h, release } = slowHandle('a.md', 'v1');
    useStore.getState().loadDocument(createDocument('v1', 'a.md'), h, 'id-a');
    useStore.getState().setMarkdown('v2', 'text');
    const saving = saveDocument();
    await vi.waitFor(() => expect(h.content).toBe('v2'));
    useStore.getState().setMarkdown('v3 typed during the save', 'text');
    release();
    await saving;
    expect(useStore.getState().doc).toMatchObject({
      markdown: 'v3 typed during the save',
      savedMarkdown: 'v2',
    });
  });

  it('does not report its own write as a change on disk', async () => {
    useUiStore.setState({ confirm: null, toasts: [] });
    const { h, release } = slowHandle('a.md', 'v1');
    useStore.getState().loadDocument(createDocument('v1', 'a.md'), h, 'id-a');
    useStore.getState().setMarkdown('v2', 'text');
    const saving = saveDocument();
    await vi.waitFor(() => expect(h.content).toBe('v2'));
    // The window regains focus (a file picker closing) while the save is
    // still finishing: the file on disk is our own new text.
    await checkDiskChanges();
    release();
    await saving;
    const messages = useUiStore.getState().toasts.map((toast) => toast.message);
    expect(messages.some((m) => m.includes('changed on disk'))).toBe(false);
  });

  it('runs a second save after the first, without mistaking it for another app’s', async () => {
    useUiStore.setState({ confirm: null, toasts: [] });
    const { h, release } = slowHandle('a.md', 'v1');
    useStore.getState().loadDocument(createDocument('v1', 'a.md'), h, 'id-a');
    useStore.getState().setMarkdown('v2', 'text');
    const first = saveDocument();
    await vi.waitFor(() => expect(h.content).toBe('v2'));
    useStore.getState().setMarkdown('v3', 'text');
    const second = saveDocument();
    const third = saveDocument();
    release();
    await Promise.all([first, second, third]);
    expect(useUiStore.getState().confirm).toBeNull();
    expect(h.content).toBe('v3');
    expect(useStore.getState().doc.savedMarkdown).toBe('v3');
  });

  it('does not ask again for a save pressed while the first was called off', async () => {
    useUiStore.setState({ confirm: null, toasts: [] });
    const h = fakeHandle('a.md', 'theirs');
    useStore.getState().loadDocument(createDocument('v1', 'a.md'), h, 'id-a');
    useStore.getState().setMarkdown('mine', 'text');
    const first = saveDocument();
    const second = saveDocument();
    await vi.waitFor(() => expect(useUiStore.getState().confirm).not.toBeNull());
    useUiStore.getState().confirm?.resolve(false);
    await Promise.all([first, second]);
    expect(useUiStore.getState().confirm).toBeNull();
    expect(h.content).toBe('theirs');
  });

  it('does not save the next tab when the switch beats the file handle', async () => {
    const b = fakeHandle('b.md', 'B');
    useStore.getState().loadDocument(createDocument('A', 'a.md'), null, 'id-gone');
    const tabA = useStore.getState().activeTabId;
    useStore.getState().loadDocument(createDocument('B', 'b.md'), b, 'id-b');
    useStore.getState().setMarkdown('B unsaved', 'text');
    const tabB = useStore.getState().activeTabId;
    await switchTab(tabA);
    const saving = saveDocument();
    await switchTab(tabB);
    await saving;
    expect(b.content).toBe('B');
  });

  it('records the save on the tab it started in, even after a tab switch', async () => {
    const { h, release } = slowHandle('a.md', 'A');
    useStore.getState().loadDocument(createDocument('A', 'a.md'), h, 'id-a');
    const tabA = useStore.getState().activeTabId;
    useStore.getState().setMarkdown('A edited', 'text');
    useStore.getState().loadDocument(createDocument('B', 'b.md'), null);
    const tabB = useStore.getState().activeTabId;
    await switchTab(tabA);
    const saving = saveDocument();
    await vi.waitFor(() => expect(h.content).toBe('A edited'));
    await switchTab(tabB);
    release();
    await saving;
    const s = useStore.getState();
    expect(s.doc).toMatchObject({ fileName: 'b.md', markdown: 'B' });
    expect(s.fileHandle).toBeNull();
    expect(s.tabs.find((t) => t.id === tabA)?.doc).toMatchObject({
      markdown: 'A edited',
      savedMarkdown: 'A edited',
    });
  });
});

describe('bundled documents', () => {
  beforeEach(() => resetStoreForTest());

  it('opens the user guide once, then switches back to its tab', async () => {
    await openUserGuide();
    const guide = useStore.getState().doc;
    expect(guide.fileName).toBe('User-Guide.md');
    expect(guide.markdown).toMatch(/^# /);
    await openDroppedFile(new File(['x'], 'x.md'));
    await openUserGuide();
    expect(useStore.getState().tabs.map((t) => t.doc.fileName)).toEqual(['User-Guide.md', 'x.md']);
    expect(useStore.getState().doc.fileName).toBe('User-Guide.md');
  });
});

describe('Save As onto a file another tab has open', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
  });

  async function saveBAs(h: FakeHandle) {
    useStore.getState().loadDocument(createDocument('# B', 'b.md'), null);
    useStore.getState().setMarkdown('# B, written over a.md', 'text');
    Object.assign(window, { showSaveFilePicker: async () => h });
    await saveDocument(true);
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  }

  it('closes the other tab when it has no unsaved changes', async () => {
    const h = fakeHandle('a.md', '# A');
    handles.set('id-a', h);
    useStore.getState().loadDocument(createDocument('# A', 'a.md'), h, 'id-a');
    await saveBAs(h);
    const tabs = syncedTabs(useStore.getState());
    expect(tabs.map((t) => [t.doc.fileName, t.handleId])).toEqual([['a.md', 'id-a']]);
    expect(h.content).toBe('# B, written over a.md');
  });

  it('keeps unsaved changes in the other tab as an unlinked copy', async () => {
    const h = fakeHandle('a.md', '# A');
    handles.set('id-a', h);
    useStore.getState().loadDocument(createDocument('# A', 'a.md'), h, 'id-a');
    useStore.getState().setMarkdown('# A, edited', 'text');
    await saveBAs(h);
    const tabs = syncedTabs(useStore.getState());
    expect(tabs.map((t) => [t.doc.markdown, t.handleId])).toEqual([
      ['# A, edited', null],
      ['# B, written over a.md', 'id-a'],
    ]);
  });
});

describe('Save As and the attachment folder', () => {
  beforeEach(() => {
    handles.clear();
    adoptAttachmentFolder.mockClear();
    resetStoreForTest();
  });

  it('hands the old folder to the new file', async () => {
    const a = fakeHandle('a.md', '# A');
    handles.set('id-a', a);
    useStore.getState().loadDocument(createDocument('# A', 'a.md'), a, 'id-a');
    const b = fakeHandle('b.md', '');
    Object.assign(window, { showSaveFilePicker: async () => b });
    await saveDocument(true);
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    await vi.waitFor(() => expect(adoptAttachmentFolder).toHaveBeenCalledTimes(1));
    expect(adoptAttachmentFolder).toHaveBeenCalledWith('id-a', useStore.getState().handleId, b);
  });

  it('does nothing on a plain Save, and survives a failing migration', async () => {
    const a = fakeHandle('a.md', '# A');
    handles.set('id-a', a);
    useStore.getState().loadDocument(createDocument('# A', 'a.md'), a, 'id-a');
    useStore.getState().setMarkdown('# A2', 'text');
    await saveDocument();
    expect(adoptAttachmentFolder).not.toHaveBeenCalled();

    adoptAttachmentFolder.mockRejectedValueOnce(new Error('denied'));
    const b = fakeHandle('b.md', '');
    Object.assign(window, { showSaveFilePicker: async () => b });
    await saveDocument(true);
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    await vi.waitFor(() => expect(adoptAttachmentFolder).toHaveBeenCalledTimes(1));
    expect(useStore.getState().doc.fileName).toBe('b.md');
  });
});

describe('closing a tab right after a visual edit', () => {
  beforeEach(() => resetStoreForTest());

  it('asks first: the pending edit counts as unsaved', async () => {
    useStore.getState().loadDocument(createDocument('saved', 'a.md'), null);
    useStore.getState().loadDocument(createDocument('other', 'b.md'), null);
    // The visual pane holds an edit its debounce hasn't reported yet.
    const off = registerFlush(() => useStore.getState().setMarkdown('saved, edited', 'visual'));
    const closing = closeTab();
    await vi.waitFor(() => expect(useUiStore.getState().confirm).not.toBeNull());
    useUiStore.getState().confirm?.resolve(false);
    await closing;
    off();
    expect(useStore.getState().tabs).toHaveLength(2);
  });
});

describe('Windows files', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
  });

  it('are edited as LF and saved back with CRLF and their BOM', async () => {
    const h = fakeHandle('win.md', '\uFEFF# Title\r\n\r\nline one\r\n');
    await openHandle(h);
    expect(useStore.getState().doc.markdown).toBe('# Title\n\nline one\n');
    useStore.getState().setMarkdown('# Title\n\nline one!\nline two\n', 'text');
    await saveDocument();
    expect(h.content).toBe('\uFEFF# Title\r\n\r\nline one!\r\nline two\r\n');
    // Saved as CRLF, the file is not "changed on disk" afterwards.
    await checkDiskChanges();
    expect(useUiStore.getState().confirm).toBeNull();
    expect(useStore.getState().doc.markdown).toBe('# Title\n\nline one!\nline two\n');
  });
});

describe('saving right after a tab switch', () => {
  beforeEach(() => handles.clear());

  it('waits for the tab’s file to be re-attached and saves in place', async () => {
    const h = fakeHandle('a.md', 'a');
    handles.set('h1', h);
    const doc = (markdown: string, fileName: string) => ({ markdown, fileName, updatedAt: 1 });
    localStorage.setItem(
      'md-studio:tabs:v1',
      JSON.stringify({
        activeId: 't2',
        tabs: [
          { id: 't1', doc: doc('a', 'a.md'), handleId: 'h1' },
          { id: 't2', doc: doc('b', 'b.md'), handleId: null },
        ],
      })
    );
    resetStoreForTest();
    const picker = vi.fn();
    Object.assign(window, { showSaveFilePicker: picker });
    // Ctrl+S while the switch still reads the handle from IndexedDB.
    const switching = switchTab('t1');
    useStore.getState().setMarkdown('a edited', 'text');
    await saveDocument();
    await switching;
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    expect(picker).not.toHaveBeenCalled();
    expect(h.content).toBe('a edited');
  });
});

describe('files not in UTF-8', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
    useUiStore.setState({ toasts: [] });
  });
  // "Æble på\r\n" in Windows-1252.
  const cp1252 = () => new Uint8Array([0xc6, 0x62, 0x6c, 0x65, 0x20, 0x70, 0xe5, 0x0d, 0x0a]);
  const toasts = () => useUiStore.getState().toasts.map((t) => t.message);

  it('open as Windows-1252 and are saved back in it, unchanged on disk afterwards', async () => {
    const h = fakeHandle('old.md', '', { bytes: cp1252() });
    await openHandle(h);
    expect(useStore.getState().doc.markdown).toBe('Æble på\n');
    useStore.getState().setMarkdown('Æble på\nmore\n', 'text');
    await saveDocument();
    expect([...(h.bytes ?? [])]).toEqual([...cp1252(), 0x6d, 0x6f, 0x72, 0x65, 0x0d, 0x0a]);
    await checkDiskChanges();
    expect(useUiStore.getState().confirm).toBeNull();
    expect(useStore.getState().doc.savedMarkdown).toBe('Æble på\nmore\n');
  });

  it('save as UTF-8, with a notice, once the text has a character the encoding lacks', async () => {
    const h = fakeHandle('old.md', '', { bytes: cp1252() });
    await openHandle(h);
    useStore.getState().setMarkdown('Æble ✓\n', 'text');
    await saveDocument();
    expect(h.content).toBe('Æble ✓\r\n');
    expect(toasts()).toContain(
      'old.md was saved as UTF-8: it now holds characters its encoding can’t store.'
    );
    expect(useStore.getState().doc.format?.encoding).toBeUndefined();
    // The next save is plain UTF-8, without the notice again.
    useUiStore.setState({ toasts: [] });
    useStore.getState().setMarkdown('Æble ✓ æ\n', 'text');
    await saveDocument();
    expect(h.content).toBe('Æble ✓ æ\r\n');
    expect(toasts()).toEqual(['Saved old.md']);
  });

  it('open as UTF-16 by their BOM and are saved back in UTF-16', async () => {
    const text = '﻿# Æble\r\n';
    const le = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i++) {
      le[i * 2] = text.charCodeAt(i) & 0xff;
      le[i * 2 + 1] = text.charCodeAt(i) >> 8;
    }
    const h = fakeHandle('wide.md', '', { bytes: le });
    await openHandle(h);
    expect(useStore.getState().doc.markdown).toBe('# Æble\n');
    useStore.getState().setMarkdown('# Æble!\n', 'text');
    await saveDocument();
    expect([...(h.bytes ?? [])].slice(0, 6)).toEqual([0xff, 0xfe, 0x23, 0x00, 0x20, 0x00]);
    expect(h.bytes?.length).toBe('﻿# Æble!\r\n'.length * 2);
  });

  it('dropped onto the window open in their encoding too', async () => {
    await openDroppedFile(new File([cp1252()], 'dropped.md'));
    expect(useStore.getState().doc.markdown).toBe('Æble på\n');
    expect(useStore.getState().doc.format?.encoding).toBe('windows-1252');
  });
});

describe('recent files that can’t be reopened from disk', () => {
  beforeEach(() => {
    handles.clear();
    resetStoreForTest();
  });

  it('open their snapshot without adding a second, unlinked entry', async () => {
    handles.set('h1', fakeHandle('notes.md', 'x', { granted: false }));
    localStorage.setItem('md-studio:recents:v1', JSON.stringify([recent('h1')]));
    resetStoreForTest();
    await openRecent(recent('h1'));
    expect(useStore.getState().doc.markdown).toBe('# Snapshot');
    expect(useStore.getState().recents.map((r) => r.handleId ?? null)).toEqual(['h1']);
  });
});
