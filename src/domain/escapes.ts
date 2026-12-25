/**
 * Whether the character at `at` is literal: an odd number of backslashes stands before it.
 * An even number is backslashes escaping one another.
 */
export function escapedAt(text: string, at: number): boolean {
  let n = 0;
  while (at - n - 1 >= 0 && text[at - n - 1] === '\\') n++;
  return n % 2 === 1;
}
