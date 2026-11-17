import type { Iso } from "./ids";

/*
 * The staff declaration of the Website editor's Coaches section (finding 49, sites revamp wave 17).
 * Only adult staff (18 or over) may appear on a public page, and the person in charge confirms it
 * before the section can show anyone. The confirmation is recorded by the server: WHO and WHEN, as
 * an audit event (`site.staff_declaration_confirmed`) and as the academy's latest confirmation
 * (`site_staff_declarations` in marketing). It is never part of the site document: the published
 * document is public, and no member id or name may ever go into it.
 *
 * Pure: the service (one confirmation per academy per UTC day) and the screen (what the checkbox
 * starts as) share it.
 */

/** What the editor reads: whether the academy confirmed, when, and who (their name today). */
export interface StaffDeclarationStatus {
  confirmed: boolean;
  /** The server's clock at the latest confirmation (ISO 8601); null before any. */
  confirmedAt: Iso | null;
  /** The confirming member's name now; null when nobody confirmed, or the account is erased. */
  confirmedByName: string | null;
}

/** What confirming answers. */
export interface StaffDeclarationConfirmed {
  confirmedAt: Iso;
}

/** Before any confirmation. */
export const NO_STAFF_DECLARATION: StaffDeclarationStatus = Object.freeze({
  confirmed: false,
  confirmedAt: null,
  confirmedByName: null,
});

/** The status of the academy's latest confirmation (`null` row: none yet). Pure. */
export function toStaffDeclarationStatus(
  row: { confirmedAt: Date | Iso } | null | undefined,
  name: string | null | undefined,
): StaffDeclarationStatus {
  if (!row) return NO_STAFF_DECLARATION;
  const at = new Date(row.confirmedAt);
  if (Number.isNaN(at.getTime())) return NO_STAFF_DECLARATION;
  return {
    confirmed: true,
    confirmedAt: at.toISOString(),
    confirmedByName: name?.trim() ? name.trim() : null,
  };
}

/** The UTC day of an instant (`YYYY-MM-DD`): the unit "once a day" counts in. */
export function declarationDay(at: Date | Iso): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** Two instants fall on the same UTC day: a second confirmation that day changes nothing. */
export function sameDeclarationDay(a: Date | Iso, b: Date | Iso): boolean {
  return declarationDay(a) === declarationDay(b);
}

/**
 * Whether the checkbox starts ticked: the academy already confirmed, or the section already shows
 * staff (they were chosen under an earlier confirmation, before it was recorded).
 */
export function declarationStartsTicked(
  status: Pick<StaffDeclarationStatus, "confirmed"> | null | undefined,
  staffShown: number,
): boolean {
  return staffShown > 0 || status?.confirmed === true;
}
