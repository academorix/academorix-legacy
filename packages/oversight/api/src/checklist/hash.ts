/*
 * A content hash for a frozen pack: the same content always gives the same id, so a visit that
 * pinned a snapshot can be told from one pinned after a module was republished. Pure and
 * deterministic; two 32-bit FNV-1a passes (different bases) over the canonical JSON of the value,
 * written as 16 hexadecimal characters. It names content, it is not a security hash: the platform's
 * store holds the real digest of a form version (ask A5).
 */

/** The canonical JSON of a value: object keys sorted, `undefined` dropped. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function fnv1a(text: string, basis: number): number {
  let h = basis >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const hex8 = (n: number) => n.toString(16).padStart(8, "0");

/** Sixteen hexadecimal characters naming the content of `value`. */
export function contentHashOf(value: unknown): string {
  const text = canonicalJson(value);
  return hex8(fnv1a(text, 0x811c9dc5)) + hex8(fnv1a(text, 0x01000193 ^ 0x5bd1e995));
}
