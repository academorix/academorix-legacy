/*
 * Per-user dismissals (row 15.36): the user-scope setting `ui.dismissals` lists the ids of
 * notices a person closed (the onboarding checklist per academy, an academy notice per support
 * grant), so a dismissal follows them across browsers and devices. Ids are coded strings
 * (`onboarding:<tenantId>`, `support-notice:<grantId>`), never free text.
 */

export interface DismissalsValue {
  v: 1;
  ids: string[];
}

export const DISMISSALS_MAX = 100;
export const EMPTY_DISMISSALS: DismissalsValue = { v: 1, ids: [] };

/** Shape check for `ui.dismissals` (the server validator and the clients share it). */
export function validateDismissals(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return "must be an object";
  const v = value as { v?: unknown; ids?: unknown };
  if (v.v !== 1) return "must have v: 1";
  if (!Array.isArray(v.ids)) return "must have an ids list";
  if (v.ids.length > DISMISSALS_MAX) return "has too many entries";
  for (const id of v.ids)
    if (typeof id !== "string" || id.length < 1 || id.length > 120) return "has an invalid id";
  return null;
}

/** `value` plus `id`; the oldest ids drop off past the cap (only recent notices matter). */
export function addDismissal(value: DismissalsValue, id: string): DismissalsValue {
  if (value.ids.includes(id)) return value;
  return { v: 1, ids: [...value.ids, id].slice(-DISMISSALS_MAX) };
}
