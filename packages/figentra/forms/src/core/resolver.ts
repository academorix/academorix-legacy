import type { FieldValues, Resolver, UseFormSetError } from "react-hook-form";
import type { z } from "zod/mini";

import type { FormDefinition } from "./define-form";
import { FORM_ERROR, type FieldErrors } from "./errors";

/*
 * react-hook-form ↔ our error map. Written here rather than taken from @hookform/resolvers so
 * the zod → path mapping is the one tested in this package (and server `details` paths use
 * the same keys).
 */

type RhfError = { type: string; message: string };
type Nested = { [k: string]: Nested | RhfError };

/** `{ "guardians.0.email": "…" }` → `{ guardians: { 0: { email: { type, message } } } }`; FORM_ERROR → `root`. */
export function toRhfErrors(errors: FieldErrors, type = "validate"): Nested {
  const out: Nested = {};
  for (const [path, message] of Object.entries(errors)) {
    const parts = path === FORM_ERROR ? ["root"] : path.split(".");
    let node: Nested = out;
    parts.forEach((p, i) => {
      if (i === parts.length - 1) {
        if (!(p in node)) node[p] = { type, message };
      } else {
        const next = node[p];
        if (!next || "message" in next) node[p] = {};
        node = node[p] as Nested;
      }
    });
  }
  return out;
}

/** A react-hook-form resolver backed by the form's schema; errors on hidden fields are dropped. */
export function formResolver<V extends FieldValues, C, S extends z.ZodMiniType = z.ZodMiniType>(
  form: FormDefinition<S, C>,
  ctx: C,
): Resolver<V> {
  return async (values) => {
    const r = form.parse(values as never, ctx);
    if (r.ok) return { values: r.data as V, errors: {} };
    return { values: {}, errors: toRhfErrors(r.errors) as never };
  };
}

/** Read one path from react-hook-form's nested `errors` (`guardians.0.email`, or `root`). */
export function errorAt(errors: unknown, path: string): string | undefined {
  let node: unknown = errors;
  for (const p of path === FORM_ERROR ? ["root"] : path.split(".")) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[p];
  }
  const msg =
    node && typeof node === "object" ? (node as { message?: unknown }).message : undefined;
  return typeof msg === "string" ? msg : undefined;
}

/**
 * Put server errors (from `form.serverErrors(err)`) onto a react-hook-form instance:
 * `guardians.0.email` lands on that input, the rest on `root.server`. Returns the first path,
 * so the caller can focus it (or jump to its step).
 */
export function applyServerErrors<V extends FieldValues>(
  setError: UseFormSetError<V>,
  errors: FieldErrors,
): string | undefined {
  let first: string | undefined;
  for (const [path, message] of Object.entries(errors)) {
    const name = path === FORM_ERROR ? "root.server" : path;
    setError(name as never, { type: "server", message });
    first ??= path;
  }
  return first;
}
