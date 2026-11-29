/*
 * How a client recognises a stable error code without the catalogue. The catalogue
 * (`error-codes.ts`, ~2,000 codes) is for the services and the tests; a client bundle that imported
 * it would ship every code in its first load. Keep this module free of any catalogue import.
 */

/** The pseudo field a stable code rides in: `details.fields[{ field: "code", message: <code> }]`. */
export const ERROR_CODE_FIELD = "code";

/**
 * The shape every stable code has: snake_case with at least one underscore. A real form field
 * named `code` never sends a message of this shape (a reply-to code's "wait" / "format" /
 * "mismatch", a discount code's sentence, "auth.twoFactor.invalid"), so a client can tell the
 * stable-code pseudo field apart even for a code newer than its bundled list.
 */
export const ERROR_CODE_SHAPE = /^[a-z][a-z0-9]*_[a-z0-9_]+$/;

/** Whether a `{ field: "code" }` message is a stable code (known to this build or not). */
export function hasErrorCodeShape(v: unknown): v is string {
  return typeof v === "string" && ERROR_CODE_SHAPE.test(v);
}

/**
 * The stable code carried in an error's `details` (`{ fields: [...] }` or a bare array), by shape:
 * a code newer than this build is returned too, and a client then finds no copy for it and shows
 * the server's message. Use `errorCodeOf` (error-codes.ts) where only catalogue codes may pass.
 */
export function stableCodeIn(details: unknown): string | undefined {
  const list = Array.isArray(details)
    ? details
    : details &&
        typeof details === "object" &&
        Array.isArray((details as { fields?: unknown }).fields)
      ? (details as { fields: unknown[] }).fields
      : [];
  for (const d of list) {
    const f = d as { field?: unknown; message?: unknown } | null;
    if (f && f.field === ERROR_CODE_FIELD && hasErrorCodeShape(f.message)) return f.message;
  }
  return undefined;
}
