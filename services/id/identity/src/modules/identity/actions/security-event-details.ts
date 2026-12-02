/*
 * Reading a security event's details (ACA-2640). Pure: no Encore or database imports.
 *
 * Until ACA-2640 the writer (security-events-store.ts) bound the details as JSON text straight
 * to a jsonb parameter, so Postgres stored a jsonb STRING holding the object's JSON, and the
 * driver read it back as a JavaScript string. The writer now binds the text as text and lets
 * Postgres parse it, so new rows hold an object; migration 41 turns the old strings into objects.
 * A row written as a string can still exist (one written by a previous release while a deploy
 * rolls out, after the migration ran), so the reader accepts both shapes, for good:
 *
 *   - an object is used as it is;
 *   - a string is parsed once, and used when it holds an object;
 *   - anything else (unparsable text, an array, a number, null) reads as no details.
 *
 * It never throws: a listing never fails on one row's details.
 */

/** A plain JSON object (not an array, not null). */
export function isDetailsObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** A stored details value (object or legacy jsonb string) as an object; never throws. */
export function readDetails(raw: unknown): Record<string, unknown> {
  const value = typeof raw === "string" ? parsed(raw) : raw;
  return isDetailsObject(value) ? { ...value } : {};
}
