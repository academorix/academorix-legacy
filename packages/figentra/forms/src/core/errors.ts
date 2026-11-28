import type { z } from "zod/mini";

/*
 * One error shape for every source: a flat map of dot paths to messages.
 *
 *   zod issue path ["guardians", 0, "email"]         → "guardians.0.email"
 *   ApiError.details { field: "guardians.0.email" }  → "guardians.0.email"
 *   an issue with an empty path (a cross-field rule)  → FORM_ERROR
 *
 * The same path is what react-hook-form's `setError` / `errors` use, so a server error lands
 * on the exact input that caused it.
 */

/** Key for an error that belongs to the whole form, not one field. */
export const FORM_ERROR = "_form";

export type FieldErrors = Readonly<Record<string, string>>;

/** The structural part of `ApiError` a form needs (no dependency on @academorix/api). */
export interface ServerErrorLike {
  message?: string;
  details?: readonly { field: string; message: string }[];
}

export const pathToKey = (path: readonly PropertyKey[]) =>
  path.length === 0 ? FORM_ERROR : path.map((p) => String(p)).join(".");

/** zod issues → `{ path: message }`. The first issue on a path wins (zod orders by rule). */
export function zodIssuesToFieldErrors(issues: readonly z.core.$ZodIssue[]): FieldErrors {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = pathToKey(issue.path);
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

/**
 * A server error → field errors. `details` paths are kept as they are (`guardians.0.email`);
 * a detail whose field the form does not know about, and an error without details, become
 * the form-level message so nothing the server said is dropped.
 */
export function serverErrorToFieldErrors(
  err: unknown,
  knownRoots?: ReadonlySet<string>,
): FieldErrors {
  const e = (err ?? {}) as ServerErrorLike;
  const out: Record<string, string> = {};
  const details = Array.isArray(e.details) ? e.details : [];
  for (const d of details) {
    if (!d || typeof d.field !== "string") continue;
    const key = d.field.trim() === "" ? FORM_ERROR : d.field;
    const known = key === FORM_ERROR || !knownRoots || knownRoots.has(key.split(".")[0]!);
    const target = known ? key : FORM_ERROR;
    if (!(target in out)) out[target] = d.message;
  }
  if (Object.keys(out).length === 0 && typeof e.message === "string" && e.message)
    out[FORM_ERROR] = e.message;
  return out;
}

/** Errors under a path prefix: `errorsUnder(e, "guardians.0")` → `{ email: "…" }`. */
export function errorsUnder(errors: FieldErrors, prefix: string): FieldErrors {
  const out: Record<string, string> = {};
  const p = `${prefix}.`;
  for (const [k, v] of Object.entries(errors)) if (k.startsWith(p)) out[k.slice(p.length)] = v;
  return out;
}
