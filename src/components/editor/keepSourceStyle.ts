import { parserCtx, serializerCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import { dropBackslashes, safeBracketUnescapes } from '@/domain/bracketEscapes';
import { dropEmptyLineMarkers, ownMarkers } from '@/domain/emptyLines';
import { preserveUnchangedBlocks, splitBlocks } from '@/domain/preserveBlocks';
import {
  hasReferenceDefinition,
  placeDefinitions,
  splitDefinitions,
} from '@/domain/referenceDefinitions';
import { parseWithMath } from './mathNode';

/**
 * Canonical form of a block = Milkdown's own parse + serialize, cached by
 * source text: between two edits almost every block is unchanged, so each
 * sync only parses the blocks around the edit.
 */
const normCache = new Map<string, string>();
const MAX_CACHE = 4000;
const NESTED_BREAK = /^(?:[ \t]*>.*|[ \t]+)<br/im;
/** One right under a quote or a list item belongs to that too, without its marker. */
const LAZY_BREAK = /^[ \t]*(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]).*\n<br/im;

/**
 * Applies `preserveUnchangedBlocks` with Milkdown's parser/serializer, so a
 * visual edit rewrites only the blocks it touched. Falls back to the plain
 * serializer output if the merged text wouldn't mean the same document
 * (for example a block that depends on a link reference elsewhere). The
 * markers the serializer writes for empty paragraphs are dropped here, except
 * where the user's own source has a `<br>` paragraph.
 */
export function keepSourceStyle(ctx: Ctx, oldMd: string, serialized: string): string {
  // Markers in a quote or a list item cannot be told from a `<br>` the user wrote there, so then
  // all of them stay.
  const quotes = NESTED_BREAK.test(oldMd) || LAZY_BREAK.test(oldMd) ? 0 : undefined;
  let newMd = dropEmptyLineMarkers(serialized, undefined, quotes);
  try {
    const parse = parseWithMath(ctx.get(parserCtx));
    const serialize = ctx.get(serializerCtx);

    const canonical = (source: string): string => {
      const doc = parse(source);
      return doc ? serialize(doc).trim() : source.trim();
    };
    const { body, definitions, placed } = hasReferenceDefinition(oldMd)
      ? splitDefinitions(oldMd)
      : { body: oldMd, definitions: '', placed: [] };
    // Each block is judged with the definitions in scope, so `[foo]` and
    // the serializer's inlined `[foo](url)` count as the same block.
    const scoped = definitions
      ? (source: string) => `${source}\n\n${definitions}`
      : (s: string) => s;
    const norm = (source: string): string => {
      const key = scoped(source);
      let hit = normCache.get(key);
      if (hit === undefined) {
        hit = canonical(key);
        if (normCache.size >= MAX_CACHE) normCache.clear();
        normCache.set(key, hit);
      }
      return hit;
    };
    if (newMd !== serialized) {
      const own = ownMarkers(oldMd, serialized, (a, b) => norm(a) === norm(b));
      if (own.size > 0) newMd = dropEmptyLineMarkers(serialized, own, quotes);
    }
    // Remark escapes every `[` in text, so an edited `[TODO] call` would come
    // back as `\[TODO] call`. Each block the serializer wrote (never one the
    // user's own text was kept for) loses the escapes `safeBracketUnescapes`
    // allows, and keeps the change only if Milkdown reads it as the same block.
    const dropSafeEscapes = (md: string): string => {
      const cuts = safeBracketUnescapes(md, oldMd);
      if (cuts.length === 0) return md;
      let out = '';
      let from = 0;
      let next = 0;
      for (const block of splitBlocks(md)) {
        const mine: number[] = [];
        while (next < cuts.length && (cuts[next] ?? 0) < block.end) {
          const at = cuts[next++] ?? 0;
          if (at >= block.start) mine.push(at - block.start);
        }
        if (mine.length === 0) continue;
        const text = md.slice(block.start, block.end);
        if (oldMd.includes(text)) continue;
        const plain = dropBackslashes(text, mine);
        if (norm(plain) !== norm(text)) continue;
        out += md.slice(from, block.start) + plain;
        from = block.end;
      }
      return from === 0 ? md : out + md.slice(from);
    };

    const result = preserveUnchangedBlocks(body, newMd, splitBlocks, norm);
    const check = result.check;
    // Definitions go back where they stood, beside a block that was kept.
    const merged = definitions ? placeDefinitions(result.text, placed, result.kept) : result.text;
    if (merged === newMd || !check) return dropSafeEscapes(newMd);
    // Link reference definitions apply document-wide, so with any present
    // only a full comparison proves the merge (newMd is the serializer's
    // own output, hence already canonical). Otherwise context is local:
    // comparing the rewritten region with a neighbour on each side is
    // enough, and costs a few ms instead of a full re-parse.
    if (hasReferenceDefinition(oldMd) || hasReferenceDefinition(newMd)) {
      return dropSafeEscapes(canonical(merged) === newMd.trim() ? merged : newMd);
    }
    const region = merged.slice(check.text.start, check.text.end);
    const expected = newMd.slice(check.newMd.start, check.newMd.end);
    return dropSafeEscapes(canonical(region) === canonical(expected) ? merged : newMd);
  } catch {
    return newMd;
  }
}
