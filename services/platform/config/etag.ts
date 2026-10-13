import { createHash } from "node:crypto";

/*
 * Config ETag (Requirement 5): a strong validator over the canonical JSON of a payload — sorted
 * keys, no whitespace, `undefined` dropped — with `generatedAt` left out so an unchanged config
 * keeps its tag between requests. Equal canonical JSON ⇔ equal tag (Property 5; SHA-256, 128 bits
 * kept).
 */

export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value))
    return `[${value.map((v) => canonical(v === undefined ? null : v)).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}

/** The ETag of a payload (quoted, strong). `generatedAt` is not part of the content. */
export function etagOf(payload: object): string {
  const { generatedAt: _ignored, ...content } = payload as { generatedAt?: unknown };
  const hash = createHash("sha256").update(canonical(content)).digest("hex").slice(0, 32);
  return `"${hash}"`;
}

/**
 * Whether `If-None-Match` names `etag` (RFC 9110 §13.1.2: weak comparison, a list, or `*`).
 */
export function notModified(ifNoneMatch: string | string[] | undefined, etag: string): boolean {
  const raw = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(",") : ifNoneMatch;
  if (!raw) return false;
  const want = etag.replace(/^W\//, "");
  return raw
    .split(",")
    .map((t) => t.trim())
    .some((t) => t === "*" || t.replace(/^W\//, "") === want);
}
