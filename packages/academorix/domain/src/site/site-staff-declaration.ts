import type { Iso } from "../core/ids";

/*
 * The staff declaration of the Website editor's Coaches section (finding 49, sites revamp wave 17).
 * Only adult staff (18 or over) may appear on a public page, and the person in charge confirms it
 * before the section can show anyone. The confirmation is recorded by the server: WHO and WHEN, as
 * an audit event (`site.staff_declaration_confirmed`) and as the academy's latest confirmation
 * (`site_staff_declarations` in marketing). It is never part of the site document: the published
 * document is public, and no member id or name may ever go into it.
 *
 * The server ENFORCES it (staff date of birth is not held, so this is the age control), in two
 * places and never on the client's word: a publish (or a schedule, and its run) is refused while a
 * visible Coaches section lists staff and the academy has no confirmation
 * (`staffDeclarationProblem`, code `marketing_staff_declaration_required`), and the public read
 * shows no staff at all (`coachesLive`) until the academy has confirmed, so the section then draws
 * its empty state. The row is the academy's latest confirmation only; it is never removed by a
 * later day's confirmation, so once confirmed the gate stays open.
 *
 * Pure: the service (one confirmation per academy per UTC day, the two gates) and the screen (what
 * the checkbox starts as) share it.
 */

/** The code of the publish refusal (the console words it, `publish-refusal.ts`). */
export const STAFF_DECLARATION_REQUIRED_CODE = "marketing_staff_declaration_required" as const;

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

/** The sentence after the path in the refusal; the console reads the place from the path. */
export const STAFF_DECLARATION_PROBLEM = "confirm that only staff aged 18 or over are shown";

/** A page or section as far as the declaration looks at it. */
interface DeclarationDoc {
  pages: ReadonlyArray<{
    hidden?: boolean;
    sections: ReadonlyArray<{ kind: string; hidden?: boolean; items?: unknown }>;
  }>;
}

/**
 * Where a document would show staff by name on the public page: the visible Coaches sections (on a
 * visible page) that choose at least one person, as `pages[i].sections[j]`. Pure.
 */
export function staffSectionPaths(doc: DeclarationDoc): string[] {
  const out: string[] = [];
  doc.pages.forEach((p, i) => {
    if (p.hidden) return;
    p.sections.forEach((s, j) => {
      if (s.kind !== "coaches" || s.hidden) return;
      if (Array.isArray(s.items) && s.items.length > 0) out.push(`pages[${i}].sections[${j}]`);
    });
  });
  return out;
}

/**
 * The publish problem of the declaration, or null: a document that shows staff while the academy
 * has not confirmed. "where: what", the same form as the publish check's problems, naming the first
 * Coaches section so the console can open it. Pure.
 */
export function staffDeclarationProblem(doc: DeclarationDoc, declared: boolean): string | null {
  if (declared) return null;
  const first = staffSectionPaths(doc)[0];
  return first ? `${first}: ${STAFF_DECLARATION_PROBLEM}` : null;
}
