// Academorix file contract:
// Purpose: provider rule, part of this unit.
// Boundary: what provider-rule declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { LOCALES } from "./promotion-rule";

/*
 * Provider site fields, the pure part: what an operator may write and what a subprocessor needs.
 * The product status is never written here (it is read from the code, provider-catalogue.ts).
 */

export const WORDING_MAX = 80;
export const PURPOSE_MAX = 200;
export const LOCATION_MAX = 120;

export type LocaleText = Partial<Record<"en" | "ar" | "ru", string>>;

/** Problems with a per-locale text block (empty = fine). */
export function localeTextProblems(v: unknown, what: string, max: number): string[] {
  if (v === undefined) return [];
  if (!v || typeof v !== "object" || Array.isArray(v))
    return [`${what} is an object with en, ar and ru text`];
  const out: string[] = [];
  for (const [k, t] of Object.entries(v)) {
    if (!(LOCALES as readonly string[]).includes(k))
      out.push(`${what}.${k} is not a language (en, ar, ru)`);
    else if (typeof t !== "string" || [...t].length > max)
      out.push(`${what}.${k} is text of at most ${max} characters`);
  }
  return out;
}

/** Drop empty strings so "cleared" fields fall back to the provider's name. */
export const cleanLocaleText = (v: LocaleText): LocaleText =>
  Object.fromEntries(
    Object.entries(v).flatMap(([k, t]) => (t?.trim() ? [[k, t.trim()]] : [])),
  ) as LocaleText;

/**
 * What the row would be after the edit: a subprocessor feeds the trust pages, so it must say where
 * the data is processed and why (in English; the other languages fall back to it).
 */
export function providerProblems(next: {
  subprocessor: boolean;
  processingLocation: string | null;
  purpose: LocaleText;
}): string[] {
  if (!next.subprocessor) return [];
  const out: string[] = [];
  if (!next.processingLocation?.trim()) out.push("a subprocessor needs a processing location");
  if (!next.purpose.en?.trim()) out.push("a subprocessor needs its purpose in English");
  return out;
}
