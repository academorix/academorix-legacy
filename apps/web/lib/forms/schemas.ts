/**
 * The landing's four forms, keyed by endpoint. Schemas and messages come from
 * `@academorix/forms/schemas` (one schema for the client form and the route handler); this
 * file only adds the endpoint map and the honeypot field name.
 */
import { betaSchema, demoSchema, dpaSchema, waitlistSchema } from "@academorix/forms/schemas";

/** Honeypot input name. Visually hidden, `tabIndex={-1}`, `autoComplete="off"`. */
export const HONEYPOT = "website";

export const FORM_SCHEMAS = {
  demo: demoSchema,
  waitlist: waitlistSchema,
  dpa: dpaSchema,
  beta: betaSchema,
} as const;
export type FormKind = keyof typeof FORM_SCHEMAS;
export type FormValues<K extends FormKind> = ReturnType<(typeof FORM_SCHEMAS)[K]["parse"]>;
