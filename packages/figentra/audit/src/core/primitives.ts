/**
 * The audit log's own primitives. Product-free: a product's branded ids and ISO strings are
 * structurally the same types, so they pass straight in and come straight back out.
 */

/** An ISO-8601 instant (`2026-09-28T09:00:00.000Z`). */
export type AuditIso = string;

/** A public id branded by kind (`AuditId<"user">` is `usr_…`); structurally a string. */
export type AuditId<K extends string> = string & { readonly __kind?: K; readonly __brand?: K };

/** The actor's role key in the product's catalog, or `"system"` for a job or a webhook. */
export type AuditRole = string;
