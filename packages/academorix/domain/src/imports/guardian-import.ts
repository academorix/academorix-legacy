import {
  isEmail,
  parseCsv,
  PHONE,
  RELATIONSHIP_ALIASES,
  RELATIONSHIPS,
  type FieldError,
} from "../people/athlete-drafts";
import type { Relationship } from "../people/people";
import { formatDisplayId, parseDisplayId } from "../people/records";

/*
 * Guardian CSV import (row 12.28): the same Upload → Map → Validate → Confirm flow as athletes,
 * linking a guardian to an athlete already in the academy. The athlete is named by its public
 * id (`ath_…`), its display id (ATH-000123, as the athlete export carries it) or its full name
 * when exactly one athlete the caller may manage has it. Pure — the server re-runs it with the
 * athletes the caller may manage guardians of and their current links, and links only rows
 * without errors. An address already linked to that athlete is an error, so retrying a
 * half-finished import never links twice.
 */

export const GUARDIAN_IMPORT_COLUMNS = [
  "athlete",
  "first_name",
  "last_name",
  "email",
  "phone",
  "relationship",
  "primary",
  "can_pick_up",
] as const;
export type GuardianImportColumn = (typeof GUARDIAN_IMPORT_COLUMNS)[number];
export const REQUIRED_GUARDIAN_IMPORT_COLUMNS: readonly GuardianImportColumn[] = [
  "athlete",
  "first_name",
  "last_name",
  "email",
];
export const MAX_GUARDIAN_IMPORT_ROWS = 500;

/** Example rows are fictional. */
export const GUARDIAN_IMPORT_TEMPLATE_CSV = [
  GUARDIAN_IMPORT_COLUMNS.join(","),
  "ATH-000001,Sara,Haddad,sara.haddad@example.com,+971 50 000 0001,mother,yes,yes",
  "ATH-000001,Omar,Haddad,omar.haddad@example.com,,father,no,yes",
].join("\r\n");

export interface GuardianImportRow {
  athleteId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  relationship: Relationship;
  isPrimary: boolean;
  canPickUp: boolean;
}

export interface GuardianImportRowResult {
  line: number;
  raw: Partial<Record<GuardianImportColumn, string>>;
  row: GuardianImportRow | null;
  errors: readonly FieldError[];
  warnings: readonly FieldError[];
}

export interface GuardianImportReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly GuardianImportRowResult[];
  total: number;
  valid: number;
  invalid: number;
}

export interface GuardianImportContext {
  /** Athletes the caller may manage guardians of. */
  athletes: readonly { id: string; name: string }[];
  /** Display id (ATH-000123) → public id, for the display ids the file carries. */
  displayIds: ReadonlyMap<string, string>;
  /** Current links (duplicate check on athlete + email). */
  linked: readonly { athleteId: string; email: string }[];
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const header = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
const YES = new Set(["yes", "y", "true", "1"]);
const NO = new Set(["no", "n", "false", "0"]);

/** The athlete display ids (normalised) in a guardian file's `athlete` column. */
export function guardianImportDisplayIds(text: string): string[] {
  const parsed = parseCsv(text);
  const col = parsed[0]?.cells.findIndex((h) => header(h) === "athlete") ?? -1;
  if (col < 0) return [];
  const out = new Set<string>();
  for (const { cells } of parsed.slice(1)) {
    const ref = parseDisplayId(cells[col] ?? "");
    if (ref?.type === "athlete") out.add(formatDisplayId("athlete", ref.seq));
  }
  return [...out];
}

export function validateGuardianImport(
  text: string,
  ctx: GuardianImportContext,
): GuardianImportReport {
  const parsed = parseCsv(text);
  const empty = (fileErrors: string[], ignoredColumns: string[] = []): GuardianImportReport => ({
    fileErrors,
    ignoredColumns,
    rows: [],
    total: 0,
    valid: 0,
    invalid: 0,
  });
  if (parsed.length === 0) return empty(["The file is empty"]);
  const index = new Map<GuardianImportColumn, number>();
  const ignored: string[] = [];
  parsed[0]!.cells.forEach((cell, i) => {
    const h = header(cell);
    if (
      (GUARDIAN_IMPORT_COLUMNS as readonly string[]).includes(h) &&
      !index.has(h as GuardianImportColumn)
    )
      index.set(h as GuardianImportColumn, i);
    else ignored.push(cell);
  });
  const missing = REQUIRED_GUARDIAN_IMPORT_COLUMNS.filter((c) => !index.has(c));
  const body = parsed.slice(1);
  const fileErrors: string[] = [];
  if (missing.length)
    fileErrors.push(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  if (body.length === 0) fileErrors.push("No guardians below the header row");
  if (body.length > MAX_GUARDIAN_IMPORT_ROWS)
    fileErrors.push(
      `At most ${MAX_GUARDIAN_IMPORT_ROWS} guardians per file — this one has ${body.length}`,
    );
  if (fileErrors.length) return empty(fileErrors, ignored);

  const byId = new Map(ctx.athletes.map((a) => [a.id, a]));
  const byName = new Map<string, { id: string; name: string }[]>();
  for (const a of ctx.athletes) byName.set(norm(a.name), [...(byName.get(norm(a.name)) ?? []), a]);
  const taken = new Set(ctx.linked.map((l) => `${l.athleteId}|${l.email.trim().toLowerCase()}`));
  const primaryIn = new Set<string>();

  const rows = body.map(({ line, cells }): GuardianImportRowResult => {
    const raw: Partial<Record<GuardianImportColumn, string>> = {};
    for (const [col, i] of index) raw[col] = cells[i] ?? "";
    const get = (c: GuardianImportColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];
    const warnings: FieldError[] = [];

    const athleteCell = get("athlete");
    let athlete: { id: string; name: string } | undefined;
    if (!athleteCell) errors.push({ field: "athlete", message: "Name the athlete" });
    else {
      const ref = parseDisplayId(athleteCell);
      const id =
        ref?.type === "athlete"
          ? ctx.displayIds.get(formatDisplayId("athlete", ref.seq))
          : athleteCell.startsWith("ath_")
            ? athleteCell
            : undefined;
      const named =
        ref || athleteCell.startsWith("ath_") ? [] : (byName.get(norm(athleteCell)) ?? []);
      athlete = id ? byId.get(id) : named.length === 1 ? named[0] : undefined;
      if (!athlete)
        errors.push({
          field: "athlete",
          message:
            named.length > 1
              ? `${named.length} athletes are called "${athleteCell}" — use the athlete ID (ATH-000123)`
              : `No athlete "${athleteCell}" whose guardians you can manage`,
        });
    }

    const firstName = get("first_name");
    const lastName = get("last_name");
    if (!firstName) errors.push({ field: "first_name", message: "First name is required" });
    else if (firstName.length > 40)
      errors.push({ field: "first_name", message: "At most 40 characters" });
    if (!lastName) errors.push({ field: "last_name", message: "Last name is required" });
    else if (lastName.length > 40)
      errors.push({ field: "last_name", message: "At most 40 characters" });

    const email = get("email").toLowerCase();
    if (!isEmail(email))
      errors.push({
        field: "email",
        message: email ? `"${get("email")}" isn't an email` : "Email is required",
      });

    const phone = get("phone");
    if (phone && !PHONE.test(phone))
      errors.push({ field: "phone", message: "Check the phone number" });

    const relKey = header(get("relationship"));
    const relRaw = RELATIONSHIP_ALIASES[relKey] ?? relKey;
    // A missing or unknown relationship never implies legal authority: it is saved as "other".
    const known = (RELATIONSHIPS as readonly string[]).includes(relRaw);
    const relationship = known ? (relRaw as Relationship) : "other";
    if (relRaw && !known)
      warnings.push({
        field: "relationship",
        message: `"${get("relationship")}" isn't a relationship — saved as other`,
      });

    const flag = (c: GuardianImportColumn, fallback: boolean): boolean | null => {
      const v = get(c).toLowerCase();
      if (!v) return fallback;
      if (YES.has(v)) return true;
      if (NO.has(v)) return false;
      errors.push({ field: c, message: `"${get(c)}" — use yes or no` });
      return null;
    };
    const isPrimary = flag("primary", false);
    const canPickUp = flag("can_pick_up", true);

    if (athlete && isEmail(email)) {
      const key = `${athlete.id}|${email}`;
      if (taken.has(key))
        errors.push({
          field: "email",
          message: `${email} is already a guardian of ${athlete.name}`,
        });
      else taken.add(key); // a second row for the same pair in the file is a duplicate too
    }
    if (athlete && isPrimary) {
      if (primaryIn.has(athlete.id))
        errors.push({
          field: "primary",
          message: `Only one primary guardian per athlete in a file (${athlete.name})`,
        });
      else primaryIn.add(athlete.id);
    }

    return {
      line,
      raw,
      errors,
      warnings,
      row:
        errors.length || !athlete || isPrimary === null || canPickUp === null
          ? null
          : {
              athleteId: athlete.id,
              firstName,
              lastName,
              email,
              phone: phone || null,
              relationship,
              isPrimary,
              canPickUp,
            },
    };
  });
  const valid = rows.filter((r) => r.row).length;
  return {
    fileErrors: [],
    ignoredColumns: ignored,
    rows,
    total: rows.length,
    valid,
    invalid: rows.length - valid,
  };
}
