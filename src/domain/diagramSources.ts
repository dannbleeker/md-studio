/**
 * Whether drawing this Mermaid source could load something from the web.
 *
 * Mermaid builds the drawing in the page before it is turned into a picture,
 * so an image shape (`A@{ img: "https://…" }`), a style with `url(…)` or an
 * `<img>` in a label contacts its server right then. With web images off
 * (the default) such a diagram is not drawn: that would tell the server the
 * reader's address, just as a web image would.
 *
 * It looks for the ways to load something, not for addresses: a plain URL
 * in a label or a `click` link loads nothing, and an address can be spelled
 * in too many ways to recognise. When in doubt the answer is yes.
 */

/** CSS that fetches (a `url(#id)` stays inside the drawing), and HTML that does. */
const FETCHES = [
  /url\s*\((?!\s*["']?#)/i,
  /\bsrc\s*\(/i,
  /image-set/i,
  /@import/i,
  /\b(?:src|srcset|poster|background|style)\s*=/i,
  /<\s*(?:image|feimage|use|link|object|embed|iframe)\b/i,
];
/** Mermaid's image shape: `img` as a key in a `@{ … }` block. */
const SHAPE_DATA = /@\s*\{/;
const IMAGE_KEY = /\bimg\b/i;
/** Places where a value is read as CSS or YAML, which can spell any of the above with escapes. */
const STYLED = /@\s*\{|%%\s*\{|^[ \t]*---|\b(?:style|classdef|linkstyle)\b/im;

export function mayLoadFromWeb(source: string): boolean {
  if (FETCHES.some((pattern) => pattern.test(source))) return true;
  if (SHAPE_DATA.test(source) && IMAGE_KEY.test(source)) return true;
  return source.includes('\\') && STYLED.test(source);
}
