/*
 * Per-child AI consent (C9), the pure part. A child's data reaches Academorix AI only with a
 * current "yes" in the Consent Centre (kind "ai"; a guardian decides, an adult athlete for
 * themself; no decision = no). Builders keep the athletes with a yes and count the rest, or the
 * capability refuses with AI_CONSENT_MISSING when the one athlete it is about has no yes.
 */
export const AI_CONSENT_MISSING =
  "Academorix AI isn't allowed for this athlete: a guardian (or the athlete, from 18) can allow it in the Consent Centre";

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

/** Replace each name (longest first) with a neutral word, so free text can't carry it. */
export function withoutNames(text: string, names: readonly string[], word = "a child"): string {
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .reduce((t, n) => t.split(n).join(word), text);
}
