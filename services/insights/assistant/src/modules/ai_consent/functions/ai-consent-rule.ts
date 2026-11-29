/*
 * Per-child AI consent (C9), the pure part. A child's data reaches Academorix AI only with a
 * current "yes" in the Consent Centre (kind "ai"; a guardian decides, an adult athlete for
 * themself; no decision = no). Builders keep the athletes with a yes and count the rest, or the
 * capability refuses with AI_CONSENT_MISSING when the one athlete it is about has no yes.
 */
export const AI_CONSENT_MISSING =
  "Academorix AI isn't allowed for this athlete: a guardian (or the athlete, from 18) can allow it in the Consent Centre";

/** The child's family has not given the first-use consent yet (owner decision of 27 Nov 2026). */
export const FAMILY_CONSENT_MISSING =
  "Academorix AI is off for this athlete until their family gives the first-use consent in the app";

/** Keep the items whose athlete has a yes; count the ones held back (a count is not child data). */
export function splitByConsent<T>(
  items: readonly T[],
  idOf: (t: T) => string | null,
  allowed: ReadonlySet<string>,
): { kept: T[]; withheld: number } {
  const kept: T[] = [];
  let withheld = 0;
  for (const t of items) {
    const id = idOf(t);
    if (id !== null && allowed.has(id)) kept.push(t);
    else withheld++;
  }
  return { kept, withheld };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The names to look for: trimmed, distinct, longest first (a full name before its first name). */
const nameList = (names: readonly string[]) =>
  [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length);

/**
 * Replace each name (longest first, in any letter case) with a neutral word, so free text can't
 * carry it: "OMAR" and "omar" go as well as "Omar".
 */
export function withoutNames(text: string, names: readonly string[], word = "a child"): string {
  return nameList(names).reduce(
    (t, n) => t.replace(new RegExp(escapeRe(n), "giu"), () => word),
    text,
  );
}

/** Does the text name any of these people, in any letter case? */
export function namesAny(text: string, names: readonly string[]): boolean {
  return nameList(names).some((n) => new RegExp(escapeRe(n), "iu").test(text));
}
