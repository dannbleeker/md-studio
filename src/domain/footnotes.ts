/**
 * Footnotes for export. The visual pane renders GFM footnotes, but the
 * exporters (marked with gfm) have no footnote support and would print
 * `[^1]` literally. This rewrites them into plain Markdown every exporter
 * already handles: references become "[1]" in order of first use, and the
 * notes become a numbered list after a rule at the end. Definitions that
 * are never referenced are dropped, as GFM renderers do.
 */

import { codeRanges, inCode } from './codeRegions';

const DEFINITION = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?(.*)$/;
const CONTINUATION = /^(?: {4}|\t)/;

/**
 * Replaces each `[^label]` in `text` with `replace(label, match)`. A hand scan
 * and not a regex: a label may hold `[` and `^`, so a regex retries every `[^`
 * inside one long run (`[^[^[^...`) and goes quadratic. A start that fails
 * because the run ends in a blank or the end of the text makes every later
 * start inside the same run fail too, so the scan resumes after the run.
 */
function replaceReferences(
  text: string,
  replace: (label: string, match: string, at: number) => string
): string {
  let out = '';
  let from = 0;
  let at = text.indexOf('[^');
  while (at !== -1) {
    let end = at + 2;
    while (end < text.length && text[end] !== ']' && !/\s/.test(text[end] as string)) end++;
    if (text[end] === ']' && end > at + 2) {
      out += text.slice(from, at) + replace(text.slice(at + 2, end), text.slice(at, end + 1), at);
      from = end + 1;
      at = text.indexOf('[^', from);
    } else {
      // `[^]` fails on its label being empty, not on the run, so only step past it.
      at = text.indexOf('[^', text[end] === ']' ? at + 1 : end);
    }
  }
  return out + text.slice(from);
}

function escapedAt(text: string, at: number): boolean {
  let n = 0;
  while (at - n - 1 >= 0 && text[at - n - 1] === '\\') n++;
  return n % 2 === 1;
}

export function inlineFootnotes(markdown: string): string {
  if (!markdown.includes('[^')) return markdown;
  const source = markdown.replaceAll('\r\n', '\n');
  const lines = source.split('\n');
  const sourceCode = codeRanges(source);
  const definitions = new Map<string, string[]>();
  const body: string[] = [];
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const lineStart = offset;
    offset += line.length + 1;
    const def = inCode(sourceCode, lineStart) ? null : DEFINITION.exec(line);
    if (!def?.[1]) {
      body.push(line);
      continue;
    }
    // A definition runs on through indented lines, blank lines included
    // when more indented text follows them.
    const content = [def[2] ?? ''];
    let j = i + 1;
    while (j < lines.length) {
      const next = lines[j] ?? '';
      if (CONTINUATION.test(next)) content.push(next.replace(CONTINUATION, ''));
      else if (next.trim() === '' && CONTINUATION.test(lines[j + 1] ?? '')) content.push('');
      else break;
      offset += next.length + 1;
      j++;
    }
    // Labels match case-insensitively, as in GFM: [^Note] refers to [^note].
    const label = def[1].toLowerCase();
    if (!definitions.has(label)) definitions.set(label, content);
    i = j - 1;
  }

  const order: string[] = [];
  const numbers = new Map<string, number>();
  const number = (ref: string) => {
    const id = ref.toLowerCase();
    if (!definitions.has(id)) return null;
    let n = numbers.get(id);
    if (n === undefined) {
      order.push(id);
      n = order.length;
      numbers.set(id, n);
    }
    return n;
  };
  // By the shared code scanner, so export and the panes agree on what is code.
  const refs = (text: string) => {
    const code = codeRanges(text);
    return replaceReferences(text, (id, match, at) => {
      // `\[^1]` is typed text, not a reference.
      if (inCode(code, at) || escapedAt(text, at)) return match;
      const n = number(id);
      return n === null ? match : `\\[${n}\\]`;
    });
  };

  const out = refs(body.join('\n'));
  if (order.length === 0) return out;

  // Notes may reference other notes; number those too, in order of use.
  const notes: string[] = [];
  for (let k = 0; k < order.length; k++) {
    const id = order[k] as string;
    const item = refs((definitions.get(id) ?? []).join('\n')).split('\n');
    const marker = `${k + 1}. `;
    // Under the note's own text, which starts one column further in from note 10 on.
    const indent = ' '.repeat(marker.length);
    notes.push(marker + item.map((l, i) => (i > 0 && l ? indent + l : l)).join('\n'));
  }
  const text = out.trimEnd();
  return `${text}\n\n---\n\n${notes.join('\n')}\n`;
}
