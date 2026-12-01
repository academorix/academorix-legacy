// Academorix file contract:
// Purpose: the text embedding of the Vision search (ADR 0080 decision 6): `hash-256-v1`, words and character trigrams hashed into 256 dimensions, L2-normalised; in-process, deterministic, any language.
// Boundary: pure; TEXT ONLY: anything that is not plain text (a data URI, a base64 blob, control or binary characters) is refused, so no image, frame or face can ever be embedded; no model, no network.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

/*
 * No model is involved: nothing leaves the service, so the search needs no AI consent, no region
 * decision and no cost. A query and an entry are embedded the same way; cosine distance in pgvector's
 * HNSW index then finds entries that share words and spellings ("press" finds "pressing"; Arabic
 * text works the same as English). A semantic model through the AI gate can replace this later by
 * re-embedding every entry (the `embedder` column names the method), as an owner decision.
 */

export const EMBEDDER = "hash-256-v1";
export const EMBEDDING_DIMENSIONS = 256;
/** The longest text embedded (an entry's body is shorter; a query far shorter). */
export const MAX_EMBED_CHARS = 2000;

/** A C0 control character other than tab, newline and carriage return, or DEL. */
function hasControlCharacter(t: string): boolean {
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if ((c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0x7f) return true;
  }
  return false;
}

/** Why a value is refused for embedding, or null for plain text. */
export function textOnlyRefusal(value: unknown): string | null {
  if (typeof value !== "string") return "only text is embedded";
  const t = value.trim();
  if (!t) return "the text is empty";
  if (t.length > MAX_EMBED_CHARS) return "the text is too long";
  // A data URI (an image, a frame, any file) is never text to embed.
  if (/^data:/i.test(t) || /;base64,/i.test(t)) return "only text is embedded";
  // Binary or control characters (NUL, escapes; tabs and newlines are fine).
  if (hasControlCharacter(t)) return "only text is embedded";
  // A long unbroken run of base64 is an encoded file, not words.
  if (/[A-Za-z0-9+/=]{120,}/.test(t)) return "only text is embedded";
  return null;
}

/** The words of a text: Unicode letters and digits, NFKC, lower case. */
export function words(text: string): string[] {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** FNV-1a, 32 bit, over the UTF-16 code units of a string. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function add(v: number[], feature: string, weight: number): void {
  const h = fnv1a(feature);
  const slot = h % EMBEDDING_DIMENSIONS;
  // One hash bit picks the sign, so collisions cancel out on average.
  const sign = (h >>> 31) & 1 ? -1 : 1;
  v[slot] = (v[slot] ?? 0) + sign * weight;
}

/**
 * The `hash-256-v1` vector of a text: each word (weight 1) and each of its character trigrams
 * (weight 0.5, the word padded with spaces) hashed into 256 dimensions, then L2-normalised. Throws
 * for anything but plain text (`textOnlyRefusal`). A text with no word gives the zero vector.
 */
export function embedText(value: string): number[] {
  const refused = textOnlyRefusal(value);
  if (refused) throw new Error(refused);
  const v: number[] = Array.from({ length: EMBEDDING_DIMENSIONS }, () => 0);
  for (const w of words(value)) {
    add(v, `w:${w}`, 1);
    const padded = ` ${w} `;
    for (let i = 0; i + 3 <= padded.length; i++) add(v, `g:${padded.slice(i, i + 3)}`, 0.5);
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return norm > 0 ? v.map((x) => x / norm) : v;
}

/** The vector as pgvector's text form (`[0.1,0.2,…]`), rounded to 6 decimals. */
export function vectorLiteral(v: readonly number[]): string {
  if (v.length !== EMBEDDING_DIMENSIONS || v.some((x) => !Number.isFinite(x)))
    throw new Error("a search vector has 256 finite numbers");
  return `[${v.map((x) => (Math.round(x * 1e6) / 1e6).toString()).join(",")}]`;
}

/** Cosine similarity of two normalised vectors (tests, and ranking a handful in memory). */
export function cosine(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
}
