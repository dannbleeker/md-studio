import { expect, type Page, test } from '@playwright/test';
import {
  edit,
  layout,
  menu,
  moreFormatting,
  newDocument,
  setText,
  textContent,
  textPane,
  visualPane,
} from './helpers';

test('text pane edits render in the visual pane', async ({ page }) => {
  await newDocument(page);
  await setText(page, '# Hello\n\nSome **bold** and a list:\n\n- one\n- two\n');

  const visual = visualPane(page);
  await expect(visual.locator('h1')).toHaveText('Hello');
  await expect(visual.locator('strong')).toHaveText('bold');
  await expect(visual.locator('li')).toHaveCount(2);
});

test('visual pane edits flow back into the Markdown source', async ({ page }) => {
  await newDocument(page);
  await setText(page, 'make me bold\n');
  const visual = visualPane(page);
  await expect(visual.locator('p')).toHaveText('make me bold');

  // Select the last word in the visual pane and bold it.
  await visual.locator('p').dblclick({ position: { x: 5, y: 5 } });
  // ProseMirror adopts the DOM selection on the async `selectionchange`
  // event; a keystroke dispatched before that lands on a collapsed cursor.
  await page.waitForFunction(() => getSelection()?.toString() === 'make');
  await page.waitForTimeout(50);
  await page.keyboard.press('ControlOrMeta+B');
  await expect(visual.locator('strong')).toHaveCount(1);
  await expect.poll(() => textContent(page)).toMatch(/\*\*make\*\* me bold/);

  // Typing a new block in the visual pane also syncs.
  await visual.locator('p').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## Added');
  await expect.poll(() => textContent(page)).toContain('## Added');
});

test('edits in one pane do not echo back and reformat the other', async ({ page }) => {
  await newDocument(page);
  // `*` bullets and `__` emphasis are styles the visual serializer would
  // normalise; text-pane edits must reach the visual pane without the
  // source being rewritten.
  const source = '* star bullet\n* another\n\n__underscored__ text\n';
  await setText(page, source);
  await expect(visualPane(page).locator('li')).toHaveCount(2);
  await page.waitForTimeout(500);
  expect(await textContent(page)).toBe(source);
});

test('view modes hide and show panes', async ({ page }) => {
  await newDocument(page);
  const textSection = page.locator('[data-pane="text"]');
  const visualSection = page.locator('[data-pane="visual"]');

  await layout(page, 'Markdown');
  await expect(textSection).toBeVisible();
  await expect(visualSection).toBeHidden();

  await layout(page, 'Visual');
  await expect(textSection).toBeHidden();
  await expect(visualSection).toBeVisible();

  await layout(page, 'Split');
  await expect(textSection).toBeVisible();
  await expect(visualSection).toBeVisible();
});

test('command palette runs commands', async ({ page }) => {
  await newDocument(page);
  await page.keyboard.press('ControlOrMeta+K');
  const input = page.getByRole('combobox', { name: 'Commands' });
  await expect(input).toBeFocused();
  await input.fill('markdown only');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-pane="visual"]')).toBeHidden();
});

test('linked scroll follows headings, not pixel ratios', async ({ page }) => {
  await newDocument(page);
  const sections = Array.from(
    { length: 30 },
    (_, i) => `## Section ${i + 1}\n\n${'Paragraph text that wraps. '.repeat(12)}\n`
  );
  await setText(page, sections.join('\n'));
  const target = visualPane(page).locator('h2', { hasText: /^Section 20$/ });
  await expect(target).toBeVisible();

  // Scroll the text pane so "Section 20" sits at its top.
  await page.getByTestId('text-editor').hover();
  // CodeMirror only renders lines near the viewport, so step down until the
  // heading's line exists, then align it exactly.
  await page.getByTestId('text-editor').evaluate(async (el) => {
    const scroller = el.querySelector<HTMLElement>('.cm-scroller')!;
    const find = () =>
      Array.from(el.querySelectorAll<HTMLElement>('.cm-line')).find(
        (l) => l.textContent === '## Section 20'
      );
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    scroller.scrollTop = 0;
    await frame();
    // Bounded, so a layout problem fails fast instead of hanging the test.
    for (
      let step = 0;
      step < 200 && !find() && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight;
      step++
    ) {
      scroller.scrollTop += scroller.clientHeight / 2;
      await frame();
    }
    if (!find()) throw new Error('"## Section 20" never rendered in the text pane');
    for (let i = 0; i < 3; i++) {
      scroller.scrollTop +=
        find()!.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      await frame();
    }
  });

  const scroller = page.getByTestId('visual-editor').locator('..');
  await expect
    .poll(async () => {
      const [headingTop, paneTop] = await Promise.all([
        target.evaluate((el) => el.getBoundingClientRect().top),
        scroller.evaluate((el) => el.getBoundingClientRect().top),
      ]);
      return Math.abs(headingTop - paneTop);
    })
    .toBeLessThan(30);

  // Turning linked scroll off stops the visual pane following.
  await menu(page, 'Settings');
  await page.getByRole('checkbox', { name: /Scroll both panes/ }).uncheck();
  await page.getByRole('button', { name: 'Done' }).click();
  const before = await scroller.evaluate((el) => el.scrollTop);
  await page.getByTestId('text-editor').hover();
  await textPane(page).evaluate((el) => {
    el.closest<HTMLElement>('.cm-scroller')!.scrollTop = 0;
  });
  await page.waitForTimeout(200);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(before);
});

test('a visual edit leaves the source style of untouched blocks alone', async ({ page }) => {
  await newDocument(page);
  const source =
    'Title\n=====\n\n* star bullet\n* another\n\n__strong__ and *em*\n\nLast paragraph here.\n';
  await setText(page, source);
  const visual = visualPane(page);
  await expect(visual.locator('li')).toHaveCount(2);

  // Type at the end of the last paragraph in the visual pane.
  await visual.locator('p', { hasText: 'Last paragraph here.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Edited');

  await expect
    .poll(() => textContent(page))
    .toBe(
      'Title\n=====\n\n* star bullet\n* another\n\n__strong__ and *em*\n\nLast paragraph here. Edited\n'
    );
});

test('incremental visual updates match a full re-parse', async ({ page }) => {
  await page.addInitScript(() => {
    (window as { __MD_STUDIO_PERF__?: boolean }).__MD_STUDIO_PERF__ = true;
  });
  await newDocument(page);
  const blocks = Array.from(
    { length: 40 },
    (_, i) =>
      [
        `## Part ${i}`,
        `Text with **bold** and [a link](https://example.com/${i}).`,
        '- tight\n- list',
        '1. loose\n\n2. list',
        '> quote',
        '| a | b |\n| - | - |\n| 1 | 2 |',
        '```js\nlet x = 1;\n\nlet y = 2;\n```',
      ][i % 7]
  );
  await setText(page, blocks.join('\n\n'));
  await expect(visualPane(page).locator('h2')).toHaveCount(6);

  // Edit in several places: inside a paragraph, a list, a code block, and
  // add a new heading — each followed by a pause so the visual pane syncs.
  const edits: Array<[string, string]> = [
    ['Text with **bold** and [a link](https://example.com/8).', 'Text with **BOLD** edit.'],
    ['- tight\n- list', '- tight\n- list\n- more'],
    ['let y = 2;', 'let y = 3;'],
    ['> quote', '> quote\n\n## Inserted'],
  ];
  for (const [from, to] of edits) {
    await page.evaluate(
      ([a, b]) => {
        const el = document.querySelector<HTMLElement>('[data-testid="text-editor"] .cm-content')!;
        // What EditorView.findFromDOM does: CodeMirror tags its content node.
        // biome-ignore lint/suspicious/noExplicitAny: internal CodeMirror field.
        const view = (el as any).cmTile?.root?.view;
        const text: string = view.state.doc.toString();
        const at = text.indexOf(a!);
        view.dispatch({ changes: { from: at, to: at + a!.length, insert: b } });
      },
      [from, to]
    );
    await page.waitForTimeout(400);
  }
  const incremental = await visualPane(page).innerHTML();
  // The edits above took the incremental path (not the full-parse fallback).
  const incrementalSyncs = await page.evaluate(
    () => performance.getEntriesByName('visual-sync:incremental').length
  );
  expect(incrementalSyncs).toBeGreaterThanOrEqual(3);

  // A reload restores the same Markdown and renders it with one full parse.
  await page.waitForTimeout(400);
  await page.reload();
  // The reloaded document shows in Read view, with its fold and link buttons.
  await edit(page);
  await expect(visualPane(page).locator('h2')).toHaveCount(7);
  expect(await visualPane(page).innerHTML()).toBe(incremental);
});

test('the hidden visual pane catches up when shown again', async ({ page }) => {
  await newDocument(page);
  await setText(page, '# Before\n');
  await expect(visualPane(page).locator('h1')).toHaveText('Before');
  await layout(page, 'Markdown');
  await setText(page, '# After\n\nwritten while hidden\n');
  await page.waitForTimeout(400);
  await layout(page, 'Split');
  await expect(visualPane(page).locator('h1')).toHaveText('After');
  await expect(visualPane(page).locator('p')).toHaveText('written while hidden');
});

test('images without a title render, and survive a visual edit', async ({ page }) => {
  await newDocument(page);
  await setText(page, 'Before\n\n![a chart](https://example.com/chart.png)\n\nAfter\n');
  const img = visualPane(page).locator('img:not(.ProseMirror-separator)');
  await expect(img).toHaveAttribute('alt', 'a chart');

  // An edit elsewhere in the visual pane must not drop the image from the source.
  await visualPane(page).locator('p', { hasText: 'After' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' edited');
  await expect.poll(() => textContent(page)).toContain('After edited');
  expect(await textContent(page)).toContain('![a chart](https://example.com/chart.png)');
});

test('a text edit right after a visual edit is not reverted', async ({ page }) => {
  await newDocument(page);
  await setText(page, '# Alpha\n\nalpha text\n\nsecond para\n');
  const para = visualPane(page).locator('p').first();
  await expect(para).toHaveText('alpha text');
  await para.click();
  await page.keyboard.press('End');
  await page.keyboard.type('X');
  // Straight into the text pane, inside the visual pane's 200 ms window.
  await textPane(page).locator('.cm-line').nth(4).click();
  await page.keyboard.press('End');
  await page.keyboard.type('Y');
  await expect
    .poll(() => textContent(page), { timeout: 5000 })
    .toBe('# Alpha\n\nalpha textX\n\nsecond paraY\n');
  await page.waitForTimeout(800);
  expect(await textContent(page)).toBe('# Alpha\n\nalpha textX\n\nsecond paraY\n');
  await expect(visualPane(page).locator('p').nth(1)).toHaveText('second paraY');
});

test('switching tabs right after a visual edit keeps the edit in its own tab', async ({ page }) => {
  await newDocument(page);
  await setText(page, '# Alpha\n\nalpha text\n');
  await menu(page, 'New document');
  await setText(page, '# Beta\n\nbeta text\n');
  const tabs = page.getByRole('tablist', { name: 'Open documents' });
  await tabs.getByRole('tab').first().click();
  const para = visualPane(page).locator('p').first();
  await expect(para).toHaveText('alpha text');
  await para.click();
  await page.keyboard.press('End');
  await page.keyboard.type('X');
  await page.keyboard.press('Alt+PageDown');
  await expect(visualPane(page).locator('h1')).toHaveText('Beta');
  await page.waitForTimeout(800);
  expect(await textContent(page)).toBe('# Beta\n\nbeta text\n');
  await tabs.getByRole('tab').first().click();
  await expect.poll(() => textContent(page)).toBe('# Alpha\n\nalpha textX\n');
});

test('a text edit among repeated blocks lands on the right block', async ({ page }) => {
  await newDocument(page);
  let md = '';
  for (let i = 0; i < 5; i++) md += `# A${i}\npara${i}\n\n`;
  for (let i = 0; i < 10; i++) md += 'x\n\n';
  await setText(page, md);
  await expect(visualPane(page).locator('p')).toHaveCount(15);
  // Line 21 is the fourth "x" paragraph.
  await textPane(page).locator('.cm-line').nth(21).click();
  await page.keyboard.press('End');
  await page.keyboard.type('y');
  // Check after the 150 ms update but well before the 2.5 s full-parse
  // reconcile, which would hide a wrongly placed incremental update.
  await page.waitForTimeout(500);
  const texts = await visualPane(page).locator('p').allTextContents();
  expect(texts.filter((t) => /^xy?$/.test(t))).toEqual([
    'x',
    'x',
    'x',
    'xy',
    'x',
    'x',
    'x',
    'x',
    'x',
    'x',
  ]);
});

test('a reference definition typed far from its use links it, and survives a visual edit', async ({
  page,
}) => {
  await newDocument(page);
  let md = 'see [foo] here\n\n';
  for (let i = 0; i < 6; i++) md += `filler ${i}\n\n`;
  md += 'last\n';
  await setText(page, md);
  await expect(visualPane(page).locator('p')).toHaveCount(8);
  await textPane(page).locator('.cm-line').nth(14).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('[foo]: http://x.y');
  await expect(visualPane(page).locator('a')).toHaveCount(1);
  await visualPane(page).locator('p').nth(1).click();
  await page.keyboard.press('End');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toContain('filler 0Z');
  await page.waitForTimeout(800);
  expect(await textContent(page)).toContain('[foo]: http://x.y');
});

test('visual undo still works next to a block the text pane changed', async ({ page }) => {
  await newDocument(page);
  await setText(page, '# T\n\nfirst para\n\nsecond para\n\nthird para\n');
  const paras = visualPane(page).locator('p');
  await expect(paras).toHaveCount(3);
  await paras.nth(0).click();
  await page.keyboard.press('End');
  await page.keyboard.type('HELLO');
  await expect.poll(() => textContent(page)).toContain('first paraHELLO');
  await textPane(page).locator('.cm-line').nth(4).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' WORLD');
  await expect(paras.nth(1)).toHaveText('second para WORLD');
  await paras.nth(2).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(paras.nth(0)).toHaveText('first para');
  await expect.poll(() => textContent(page)).toContain('first para\n');
});

test('Ctrl+Z in the Markdown pane undoes only what was typed there', async ({ page }) => {
  await newDocument(page);
  await setText(page, 'hello world');
  await expect(visualPane(page).locator('p')).toHaveText('hello world');
  await page.waitForTimeout(600); // close the text pane's undo group
  await visualPane(page).locator('p').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' VIS');
  await expect.poll(() => textContent(page)).toContain('hello world VIS');

  await textPane(page).click();
  await page.keyboard.press('ControlOrMeta+Z');
  await page.waitForTimeout(300);
  // The visual edit stays; the text pane's own typing is what gets undone.
  expect(await textContent(page)).toContain('VIS');
});

test('blank lines typed in the visual pane never become <br /> in the Markdown', async ({
  page,
}) => {
  await newDocument(page);
  await setText(page, 'a\n\n- one\n- two\n\nb\n');
  await expect(visualPane(page).locator('li')).toHaveCount(2);
  await visualPane(page).locator('p', { hasText: /^a$/ }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('X');
  await expect.poll(() => textContent(page)).toContain('X');
  // An empty list item, made by Enter at the end of the last item.
  await visualPane(page).locator('li p', { hasText: 'two' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('three');
  await expect.poll(() => textContent(page)).toContain('three');
  expect(await textContent(page)).not.toContain('<br');
});

test('front matter shows as one metadata block and edits as plain text', async ({ page }) => {
  const source = '---\ntitle: Post\ndate: 2024-01-01\n---\n\n# Title\n\nBody\n';
  await newDocument(page);
  await setText(page, source);
  const visual = visualPane(page);
  const block = visual.locator('pre.front-matter');
  await expect(block).toHaveText('title: Post\ndate: 2024-01-01');
  // Not a rule and a heading any more, and not in the outline.
  await expect(visual.locator('hr')).toHaveCount(0);
  await expect(visual.locator('h1, h2')).toHaveText(['Title']);

  // The cursor at the end of the block (End doesn't move within a <pre> line).
  await block.click();
  // ProseMirror puts its own selection back into the DOM 20 ms after focus, which on a slow
  // runner can land after the range is set, so set it until it survives a short wait.
  await expect
    .poll(() =>
      block.locator('code').evaluate(async (code) => {
        const range = document.createRange();
        range.selectNodeContents(code);
        range.collapse(false);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
        await new Promise((resolve) => setTimeout(resolve, 50));
        const now = getSelection();
        return (
          now?.rangeCount === 1 &&
          now.getRangeAt(0).compareBoundaryPoints(Range.END_TO_END, range) === 0 &&
          now.isCollapsed
        );
      })
    )
    .toBe(true);
  await page.keyboard.press('Enter');
  await page.keyboard.type('tags: [a]');
  await expect
    .poll(() => textContent(page))
    .toBe('---\ntitle: Post\ndate: 2024-01-01\ntags: [a]\n---\n\n# Title\n\nBody\n');
  await expect(visual.locator('pre.front-matter')).toHaveCount(1);
});

test('front matter follows Pandoc: `...` closes it, a blank line after `---` makes a rule', async ({
  page,
}) => {
  const report =
    '---\ntitle: Report\n...\n\n# Introduction\n\nKey findings.\n\n---\n\n# Appendix\n';
  await newDocument(page);
  await setText(page, report);
  const visual = visualPane(page);
  await expect(visual.locator('pre.front-matter')).toHaveText('title: Report');
  await expect(visual.locator('h1')).toHaveText(['Introduction', 'Appendix']);
  await expect(visual.locator('hr')).toHaveCount(1);
  // A visual edit writes the block back with its `...` fence.
  await visual.locator('p', { hasText: 'Key findings.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toBe(report.replace('findings.', 'findings.Z'));

  await setText(page, '---\n\nIntro paragraph.\n\n---\n\n# Title\n');
  await expect(visual.locator('p')).toHaveText('Intro paragraph.');
  await expect(visual.locator('pre.front-matter')).toHaveCount(0);
  await expect(visual.locator('hr')).toHaveCount(2);
});

test('front matter keeps its shape under block commands, Backspace and a typed fence', async ({
  page,
}) => {
  const source = '---\ntitle: Post\ndate: 2024\n---\n\nHello world\n';
  await newDocument(page);
  await setText(page, source);
  const visual = visualPane(page);
  const block = visual.locator('pre.front-matter');
  await expect(block).toHaveText('title: Post\ndate: 2024');
  /** The caret after "title: Post", the end of the block's first line. */
  const caretInBlock = async () => {
    await block.click();
    await block.locator('code').evaluate((code) => {
      const range = document.createRange();
      range.setStart(code.firstChild!, 'title: Post'.length);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
    });
    await page.waitForTimeout(80);
  };
  const toolbar = page.getByRole('toolbar', { name: 'Formatting' });

  await caretInBlock();
  await page.keyboard.press('ControlOrMeta+Shift+B');
  await moreFormatting(page);
  for (const name of ['Quote', 'Horizontal rule', 'Insert table', 'Code block']) {
    await toolbar.getByRole('button', { name: new RegExp(`^${name}`) }).click();
  }
  // Backspace at the start of the body neither selects nor removes the block.
  await visual.locator('p', { hasText: 'Hello world' }).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toBe(source.replace('Hello', 'ZHello'));
  await expect(visual.locator('blockquote, hr, table')).toHaveCount(0);
  await expect(block).toHaveText('title: Post\ndate: 2024');

  // A fence line can't be written inside front matter: it becomes YAML code.
  await caretInBlock();
  await page.keyboard.press('Enter');
  await page.keyboard.type('---');
  await expect
    .poll(() => textContent(page))
    .toBe('```yaml\ntitle: Post\n---\ndate: 2024\n```\n\nZHello world\n');
  await expect(block).toHaveCount(0);
});

test('typing over a selection from front matter into the body keeps the body out', async ({
  page,
}) => {
  await newDocument(page);
  await setText(page, '---\ntitle: Post\n---\n\nHello world\n');
  const visual = visualPane(page);
  await expect(visual.locator('pre.front-matter')).toHaveText('title: Post');
  await visual.locator('p').click();
  await visual.evaluate((root) => {
    const code = root.querySelector('pre.front-matter code')!.firstChild!;
    const para = root.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(code, 'title'.length);
    range.setEnd(para, 'Hello'.length);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
  });
  await page.waitForTimeout(80);
  await page.keyboard.type('Z');
  await expect(visual.locator('pre.front-matter')).toHaveText('titleZ');
  await expect(visual.locator('p')).toHaveText(' world');
  await expect.poll(() => textContent(page)).toMatch(/^---\ntitleZ\n---\n\n.*world\n$/);
});

test('pasting over a selection from front matter into the body keeps the body out', async ({
  page,
}) => {
  await newDocument(page);
  await setText(page, '---\ntitle: Post\n---\n\nHello world\n');
  const visual = visualPane(page);
  await expect(visual.locator('pre.front-matter')).toHaveText('title: Post');
  await visual.locator('p').click();
  await visual.evaluate((root) => {
    const code = root.querySelector('pre.front-matter code')!.firstChild!;
    const para = root.querySelector('p')!.firstChild!;
    const range = document.createRange();
    range.setStart(code, 'title'.length);
    range.setEnd(para, 'Hello'.length);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
  });
  await page.waitForTimeout(80);
  await visual.evaluate((root) => {
    const data = new DataTransfer();
    data.setData('text/plain', ': Pasted');
    root.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
  });
  await expect(visual.locator('pre.front-matter')).toHaveText('title: Pasted');
  await expect(visual.locator('p')).toHaveText(' world');
  await expect.poll(() => textContent(page)).toMatch(/^---\ntitle: Pasted\n---\n\n.*world\n$/);
});

test('cells pasted into a table go where the cursor is', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await newDocument(page);
  await setText(page, 'Top\n\n| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n\nEnd\n');
  const visual = visualPane(page);
  const rows = () =>
    visual
      .locator('tr')
      .evaluateAll((all) =>
        all.map((row) => [...row.children].map((cell) => cell.textContent?.trim()).join('|'))
      );
  const paste = (html: string) =>
    visual.evaluate((root, data) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/html', data);
      clipboardData.setData('text/plain', 'x');
      root.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true }));
    }, html);
  await visual.locator('td', { hasText: '1' }).click();
  await paste('<table><tr><td>P</td><td>Q</td></tr><tr><td>R</td><td>S</td></tr></table>');
  await expect.poll(rows).toEqual(['a|b', 'P|Q', 'R|S']);
  await visual.locator('th', { hasText: 'a' }).click();
  await paste('<table><tr><td>Name</td></tr></table>');
  await expect.poll(rows).toEqual(['Name|b', 'P|Q', 'R|S']);
  await visual.locator('td', { hasText: 'S' }).click();
  await paste('<p>one</p><p>two</p>');
  await expect.poll(async () => (await rows())[2]).toMatch(/^R\|.*one two.*$/);
  await expect(visual.locator('table')).toHaveCount(1);
  await expect.poll(() => textContent(page)).toMatch(/^Top\n\n\| Name .*one two.*\n\nEnd\n$/s);
  expect(errors).toEqual([]);
});

test('a visual edit keeps headings, tables and front matter it didn’t touch exactly as written', async ({
  page,
}) => {
  const source =
    '---\ntitle: Post\ndate: 2024-01-01\ntags: [a, b]\n---\n\n# Title\nIntro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nEdit me\n\nSetext\n===\n\n## End\nLast para\n';
  await newDocument(page);
  await setText(page, source);
  await expect(visualPane(page).locator('table')).toBeVisible();
  await visualPane(page).locator('p', { hasText: 'Edit me' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toContain('Edit meZ');
  expect(await textContent(page)).toBe(source.replace('Edit me', 'Edit meZ'));
});

test('keys pressed before the browser reports a click act where the user clicked', async ({
  page,
}) => {
  await newDocument(page);
  await setText(page, '# Title\n\nAlpha para\n\nDelta para\n');
  const visual = visualPane(page);
  await expect(visual.locator('p')).toHaveCount(2);
  // The Markdown pane has focus, so the click below lets the browser place
  // the cursor, and ProseMirror adopts it on selectionchange. Hold that
  // event back, as a busy main thread does (Chromium runs input first).
  await page.evaluate(() =>
    window.addEventListener('selectionchange', (e) => e.stopImmediatePropagation(), true)
  );
  await visual.locator('p', { hasText: 'Alpha' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toContain('Z');
  expect(await textContent(page)).toBe('# Title\n\nAlpha para\n\nZ\n\nDelta para\n');
});

/** The visual pane's top-level blocks as `TAG:text`, to see where an edit landed. */
const visualBlocks = (page: Page) =>
  visualPane(page).evaluate((pm) =>
    Array.from(pm.children).map((el) => `${el.tagName}:${el.textContent ?? ''}`)
  );

/**
 * Locates a format toolbar button now and returns a press that needs no
 * actionability waits, so it can follow a keystroke within milliseconds.
 */
async function formatButton(page: Page, name: RegExp): Promise<() => Promise<void>> {
  await moreFormatting(page);
  const box = await page
    .getByRole('toolbar', { name: 'Formatting' })
    .getByRole('button', { name })
    .boundingBox();
  if (!box) throw new Error('format button not visible');
  return async () => {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
  };
}

/**
 * Puts `hello world / second / filler…` in both panes, with the visual
 * pane last focused in "second". The filler keeps an edit to the first
 * line small enough for an incremental update.
 */
async function typedAfterVisualFocus(page: Page): Promise<void> {
  await newDocument(page);
  let md = 'hello world\n\nsecond';
  for (let i = 0; i < 8; i++) md += `\n\nfiller paragraph number ${i}`;
  await setText(page, md);
  const visual = visualPane(page);
  await expect(visual.locator('p')).toHaveCount(10);
  await visual.locator('p', { hasText: 'second' }).click();
  await page.waitForTimeout(3000);
}

async function typeXyzOnFirstLine(page: Page): Promise<void> {
  await textPane(page).click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('End');
  await page.keyboard.type('XYZ');
}

async function expectRuleAndXyzInBothPanes(page: Page): Promise<void> {
  await expect(visualPane(page).locator('hr')).toHaveCount(1);
  await page.waitForTimeout(600);
  const text = await textContent(page);
  expect(text).toContain('hello worldXYZ');
  expect(text).toMatch(/\n(\*\*\*|---)/);
  expect(await visualBlocks(page)).toEqual(
    expect.arrayContaining(['P:hello worldXYZ', 'P:second', 'HR:'])
  );
}

test('a format button right after a text edit keeps that edit', async ({ page }) => {
  await typedAfterVisualFocus(page);
  const rule = await formatButton(page, /^Horizontal rule/);
  await typeXyzOnFirstLine(page);
  // Before the 150 ms text-to-visual update has run.
  await rule();
  await expectRuleAndXyzInBothPanes(page);
});

test('a format button while a full re-parse is due keeps the text edit', async ({ page }) => {
  await typedAfterVisualFocus(page);
  const rule = await formatButton(page, /^Horizontal rule/);
  await typeXyzOnFirstLine(page);
  // After the incremental update, before the 2.5 s reconcile.
  await page.waitForTimeout(500);
  await rule();
  await expectRuleAndXyzInBothPanes(page);
});

test('a text edit after a list continuation paragraph lands on the right block', async ({
  page,
}) => {
  await newDocument(page);
  await setText(page, 'b\n\nc\n\n- a\n\n  b\n\nc');
  await expect(visualPane(page).locator('li')).toHaveCount(1);
  await page.waitForTimeout(3000);
  await textPane(page).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('x');
  // Before the 2.5 s reconcile, which would hide a misplaced update.
  await page.waitForTimeout(400);
  expect(await visualBlocks(page)).toEqual(['P:b', 'P:c', 'UL:ab', 'P:cx']);
});

test('a visual edit leaves an indented code block with a blank line alone', async ({ page }) => {
  await newDocument(page);
  const source = 'intro\n\n    code a\n\n    code b\n\nTitle\n=====\n\n+ plus\n\nmore\n';
  await setText(page, source);
  const visual = visualPane(page);
  await expect(visual.locator('li')).toHaveCount(1);
  await visual.locator('p', { hasText: 'more' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toContain('moreZ');
  expect(await textContent(page)).toBe(source.replace('more', 'moreZ'));
});

test('a visual edit keeps link reference definitions where they were', async ({ page }) => {
  await newDocument(page);
  const source = '[a]: http://x\n\nSee [a].\n\nmore\n';
  await setText(page, source);
  const visual = visualPane(page);
  await expect(visual.locator('a')).toHaveCount(1);
  await visual.locator('p', { hasText: 'more' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('Z');
  await expect.poll(() => textContent(page)).toContain('moreZ');
  expect(await textContent(page)).toBe(source.replace('more', 'moreZ'));
});

/** Sections long enough to scroll, each line naming its section. */
const sections = (n: number) =>
  Array.from({ length: n }, (_, i) => `## Section ${i}\n\n${`Text of ${i}.\n\n`.repeat(6)}`).join(
    ''
  );

/** The first heading at or below the top of the visual pane. */
const headingAtTop = (page: Page) =>
  page.getByTestId('visual-editor').evaluate((doc) => {
    const pane = doc.parentElement ?? doc;
    const top = pane.getBoundingClientRect().top;
    const heading = [...pane.querySelectorAll('h2')].find(
      (h) => h.getBoundingClientRect().bottom > top
    );
    return heading?.textContent ?? '';
  });

test('switching the view keeps the place in the document', async ({ page }) => {
  await newDocument(page);
  await setText(page, sections(40));
  await expect(visualPane(page).locator('h2')).toHaveCount(40);
  await layout(page, 'Visual');
  await page.getByTestId('visual-editor').evaluate((doc) => {
    const pane = doc.parentElement ?? doc;
    const h = [...pane.querySelectorAll('h2')][20];
    pane.scrollTop += (h?.getBoundingClientRect().top ?? 0) - pane.getBoundingClientRect().top;
  });
  await expect.poll(() => headingAtTop(page)).toBe('Section 20');

  const textTop = () =>
    page.getByTestId('text-editor').evaluate((el) => {
      const scroller = el.querySelector('.cm-scroller') ?? el;
      const top = scroller.getBoundingClientRect().top;
      return [...el.querySelectorAll('.cm-line')]
        .filter((l) => l.getBoundingClientRect().bottom > top + 1)
        .map((l) => l.textContent ?? '')
        .find((line) => /\d/.test(line));
    });
  await layout(page, 'Markdown');
  await expect.poll(textTop).toMatch(/\b(19|20)\b/);
  await layout(page, 'Visual');
  await expect.poll(() => headingAtTop(page)).toMatch(/Section (20|21)$/);
  await layout(page, 'Split');
  await expect.poll(textTop).toMatch(/\b(19|20)\b/);
  await expect.poll(() => headingAtTop(page)).toMatch(/Section (20|21)$/);
});

test('undo stays within the document it was typed in', async ({ page }) => {
  await newDocument(page);
  await setText(page, 'first document\n');
  await expect(visualPane(page)).toContainText('first document');
  await page.keyboard.press('Alt+n');
  await expect(visualPane(page)).not.toContainText('first document');
  await setText(page, 'second document\n');
  await expect(visualPane(page)).toContainText('second document');
  for (const pane of [textPane(page), visualPane(page)]) {
    await pane.click();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ControlOrMeta+Z');
    expect(await textContent(page)).not.toContain('first document');
    await expect(visualPane(page)).not.toContainText('first document');
  }
});

test('a <br> paragraph in the source survives a visual edit elsewhere', async ({ page }) => {
  await newDocument(page);
  await setText(page, 'one\n\n<br>\n\ntwo\n');
  const visual = visualPane(page);
  await expect(visual).toContainText('two');
  await visual.locator('p', { hasText: 'two' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' more');
  await expect.poll(() => textContent(page)).toBe('one\n\n<br>\n\ntwo more\n');
});

test('a visual edit back to an earlier text still reaches the Markdown', async ({ page }) => {
  await newDocument(page);
  await visualPane(page).click();
  await page.keyboard.type('one');
  await expect.poll(() => textContent(page)).toContain('one');
  await setText(page, 'two');
  await expect(visualPane(page)).toContainText('two');
  await visualPane(page).click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('one');
  await expect.poll(() => textContent(page)).toContain('one');
});
