/**
 * The few lines of YAML front matter a reader cares about, for the card Read
 * view shows in place of the raw block: a title, tags and plain fields.
 * Not a YAML parser. Nested maps, block scalars and anything else that is not
 * `key: value` or a list are left out, never guessed at.
 */

export type FrontMatterCard = {
  title: string | null;
  tags: string[];
  fields: { key: string; value: string }[];
};

const MAX_LINES = 200;
const MAX_FIELDS = 12;
const MAX_VALUE = 200;
const TAG_KEYS = new Set(['tags', 'tag', 'keywords', 'categories']);

const KEY_LINE = /^([A-Za-z_][\w -]{0,40}):[ \t]*(.*)$/;
/** YAML lets a key's list stand at the key's own indent. */
const LIST_ITEM = /^[ \t]*-[ \t]+(.*)$/;

function unquote(raw: string): string {
  const value = raw.trim();
  const end = quoteEnd(value, 0);
  // Only a comment may follow the closing quote; anything else is not a quoted value.
  if (end > 0 && /^(?:\s+#.*)?$/.test(value.slice(end))) {
    const inner = value.slice(1, end - 1);
    return value[0] === "'" ? inner.replaceAll("''", "'") : inner.replace(/\\(["\\])/g, '$1');
  }
  const comment = value.search(/[ \t]#/);
  return (comment < 0 ? value : value.slice(0, comment)).trim();
}

/** Just past the quoted text starting at `at`, or -1 when none does (or it is never closed). */
function quoteEnd(text: string, at: number): number {
  const quote = text[at];
  if (quote !== "'" && quote !== '"') return -1;
  for (let i = at + 1; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') i++;
    else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i++;
      else return i + 1;
    }
  }
  return -1;
}

/**
 * The items of `[a, "b, c"] # comment`, or null when the text is not such a
 * list. Commas and brackets inside quotes belong to the item.
 */
function splitInline(text: string): string[] | null {
  if (!text.startsWith('[')) return null;
  const items: string[] = [];
  let from = 1;
  // Only blanks so far in this item: a quote here opens a quoted one, later it is an apostrophe.
  let empty = true;
  for (let i = 1; i < text.length; i++) {
    const ch = text[i];
    if (ch !== ',' && ch !== ']') {
      if (empty && (ch === "'" || ch === '"')) {
        const end = quoteEnd(text, i);
        if (end > 0) i = end - 1;
      }
      if (ch !== ' ' && ch !== '\t') empty = false;
      continue;
    }
    items.push(unquote(text.slice(from, i)));
    from = i + 1;
    empty = true;
    if (ch === ']')
      return /^\s*(?:#.*)?$/.test(text.slice(from)) ? items.filter((item) => item !== '') : null;
  }
  return null;
}

/** A `[` list that goes on over the next lines: too much YAML for a card. */
const isOpenList = (value: string): boolean => value.startsWith('[') && !value.includes(']');

/** Null when the block holds nothing worth a card. */
export function parseFrontMatterCard(yaml: string): FrontMatterCard | null {
  const lines = yaml.split(/\r?\n/, MAX_LINES);
  let title: string | null = null;
  const tags: string[] = [];
  const fields: { key: string; value: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = KEY_LINE.exec(lines[i] ?? '');
    if (!match) continue;
    const key = (match[1] ?? '').trim();
    const rest = (match[2] ?? '').trim();
    let values: string[];
    const inline = splitInline(rest);
    if (rest === '' || rest.startsWith('#')) {
      values = [];
      while (i + 1 < lines.length) {
        const item = LIST_ITEM.exec(lines[i + 1] ?? '');
        if (!item) break;
        values.push(unquote(item[1] ?? ''));
        i++;
      }
    } else if (inline) {
      values = inline;
    } else if (/^[|>][-+0-9]*(?:\s+#.*)?$/.test(rest) || rest.startsWith('{') || isOpenList(rest)) {
      continue;
    } else {
      values = [unquote(rest)];
    }
    values = values.filter((v) => v !== '');
    if (values.length === 0) continue;
    const lower = key.toLowerCase();
    if (lower === 'title') {
      title ??= (values[0] ?? '').slice(0, MAX_VALUE);
    } else if (TAG_KEYS.has(lower)) {
      for (const v of values.length === 1 ? (values[0] ?? '').split(/[\s,]+/) : values)
        if (v !== '') tags.push(v.replace(/^#/, ''));
    } else if (fields.length < MAX_FIELDS) {
      fields.push({ key, value: values.join(', ').slice(0, MAX_VALUE) });
    }
  }
  return title === null && tags.length === 0 && fields.length === 0
    ? null
    : { title, tags: [...new Set(tags)], fields };
}
