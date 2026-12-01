/**
 * A page's reading time for the rail ("5 min read"): the words of its text and headings, as
 * Fumadocs' structured data holds them, at 200 words a minute, rounded up, never under a minute.
 * Words are runs between spaces, so Arabic and Russian count the same way as English.
 */
export const WORDS_PER_MINUTE = 200;

export interface StructuredText {
  headings: readonly { content: string }[];
  contents: readonly { content: string }[];
}

export function wordCount(data: StructuredText): number {
  let n = 0;
  for (const part of [...data.headings, ...data.contents]) {
    n += part.content.split(/\s+/).filter(Boolean).length;
  }
  return n;
}

export function readingMinutes(data: StructuredText): number {
  return Math.max(1, Math.ceil(wordCount(data) / WORDS_PER_MINUTE));
}
