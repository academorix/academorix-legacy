/*
 * The set-up step's "already protected" rows (ACA-2627, as the `Account` board): one row per sign-in
 * method, newest passkey first, then the authenticator app. Pure, so it is tested without a DOM.
 */

export interface PasskeyLike {
  id: string;
  name?: string | null;
  createdAt: string | null;
}

export type MethodRow =
  | { kind: "passkey"; id: string; name: string | null; addedAt: string | null }
  | { kind: "totp"; id: "totp" };

/** Passkeys newest first (undated last), then the authenticator app when two-step is on. */
export function methodRows(passkeys: readonly PasskeyLike[], totp: boolean): MethodRow[] {
  const time = (p: PasskeyLike) => (p.createdAt ? Date.parse(p.createdAt) : Number.NaN);
  const keys = [...passkeys].sort((a, b) => {
    const ta = time(a);
    const tb = time(b);
    if (Number.isNaN(ta)) return Number.isNaN(tb) ? 0 : 1;
    if (Number.isNaN(tb)) return -1;
    return tb - ta;
  });
  const rows: MethodRow[] = keys.map((p) => ({
    kind: "passkey",
    id: p.id,
    name: p.name?.trim() ? p.name.trim() : null,
    addedAt: p.createdAt,
  }));
  if (totp) rows.push({ kind: "totp", id: "totp" });
  return rows;
}

/**
 * What the step offers next: another passkey wherever one can be made (never in the desktop app),
 * and a backup method (two-step verification) while two-step is off.
 */
export function methodActions(input: { totp: boolean; passkeyAvailable: boolean }): {
  addPasskey: boolean;
  addBackup: boolean;
} {
  return { addPasskey: input.passkeyAvailable, addBackup: !input.totp };
}

/**
 * "23 Nov 2026": the day, the month as a short word and the year, in that order whatever the
 * language (ui.md 5g.9), with the language's own month name. Empty for a missing or broken date.
 */
export function dayMonthYear(iso: string | null, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("day")} ${part("month")} ${part("year")}`.replace(/\s+/g, " ").trim();
}
