import { parseCsv, type FieldError } from "../people/athlete-drafts";

/*
 * Staff CSV import (row 12.28): the shared Upload → Map → Validate → Confirm flow over staff
 * invites — the only way a staff login is made (the invitee accepts with their own account).
 * Pure: the server re-runs it with the roles the academy's business type grants and the
 * addresses that already hold an open invite, and invites only rows without errors. An open
 * invite for the address is an error, so retrying a half-finished import never invites twice.
 */

export const STAFF_IMPORT_COLUMNS = ["email", "name", "role"] as const;
export type StaffImportColumn = (typeof STAFF_IMPORT_COLUMNS)[number];
export const REQUIRED_STAFF_IMPORT_COLUMNS: readonly StaffImportColumn[] = ["email", "role"];
export const STAFF_IMPORT_ROLES = [
  "coach",
  "head_coach",
  "front_desk",
  "admin",
  "branch_manager",
  "finance",
  "medical",
] as const;
export type StaffImportRole = (typeof STAFF_IMPORT_ROLES)[number];
export const MAX_STAFF_IMPORT_ROWS = 100;

/** Example rows are fictional (`example.com` is reserved). */
export const STAFF_IMPORT_TEMPLATE_CSV = [
  STAFF_IMPORT_COLUMNS.join(","),
  "sam.coach@example.com,Sam Coach,coach",
  "rana.desk@example.com,Rana Desk,front_desk",
].join("\r\n");

export interface StaffImportRow {
  email: string;
  /** "" = the invitee sets their own (same as the single invite). */
  name: string;
  role: StaffImportRole;
}

export interface StaffImportRowResult {
  line: number;
  raw: Partial<Record<StaffImportColumn, string>>;
  row: StaffImportRow | null;
  errors: readonly FieldError[];
}

export interface StaffImportReport {
  fileErrors: readonly string[];
  ignoredColumns: readonly string[];
  rows: readonly StaffImportRowResult[];
  total: number;
  valid: number;
  invalid: number;
}

export interface StaffImportContext {
  /** Roles this academy may invite (its business type's, e.g. a gym has no head coach). */
  roles: readonly StaffImportRole[];
  /** Addresses with an open invite already. */
  openInvites: readonly string[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const key = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

export function validateStaffImport(text: string, ctx: StaffImportContext): StaffImportReport {
  const parsed = parseCsv(text);
  const empty = (fileErrors: string[], ignoredColumns: string[] = []): StaffImportReport => ({
    fileErrors,
    ignoredColumns,
    rows: [],
    total: 0,
    valid: 0,
    invalid: 0,
  });
  if (parsed.length === 0) return empty(["The file is empty"]);
  const index = new Map<StaffImportColumn, number>();
  const ignored: string[] = [];
  parsed[0]!.cells.forEach((cell, i) => {
    const h = key(cell);
    if (
      (STAFF_IMPORT_COLUMNS as readonly string[]).includes(h) &&
      !index.has(h as StaffImportColumn)
    )
      index.set(h as StaffImportColumn, i);
    else ignored.push(cell);
  });
  const missing = REQUIRED_STAFF_IMPORT_COLUMNS.filter((c) => !index.has(c));
  const body = parsed.slice(1);
  const fileErrors: string[] = [];
  if (missing.length)
    fileErrors.push(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  if (body.length === 0) fileErrors.push("No people below the header row");
  if (body.length > MAX_STAFF_IMPORT_ROWS)
    fileErrors.push(
      `At most ${MAX_STAFF_IMPORT_ROWS} people per file — this one has ${body.length}`,
    );
  if (fileErrors.length) return empty(fileErrors, ignored);

  const taken = new Set(ctx.openInvites.map((e) => e.trim().toLowerCase()));

  const rows = body.map(({ line, cells }): StaffImportRowResult => {
    const raw: Partial<Record<StaffImportColumn, string>> = {};
    for (const [col, i] of index) raw[col] = cells[i] ?? "";
    const get = (c: StaffImportColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];

    const email = get("email").toLowerCase();
    if (!email) errors.push({ field: "email", message: "An invite needs an email address" });
    else if (!EMAIL.test(email))
      errors.push({ field: "email", message: `"${email}" isn't an email address` });
    else if (taken.has(email))
      errors.push({ field: "email", message: `${email} already has an open invite` });
    else taken.add(email); // a second row with the same address in the file is a duplicate too

    const name = get("name");
    if (name && (name.length < 2 || name.length > 80))
      errors.push({ field: "name", message: "Keep the name between 2 and 80 characters" });

    const roleCell = get("role");
    const role = ctx.roles.find((r) => r === key(roleCell)) ?? null;
    if (!role)
      errors.push({
        field: "role",
        message: roleCell ? `Role is one of ${ctx.roles.join(", ")}` : "Name the role",
      });

    return { line, raw, errors, row: errors.length || !role ? null : { email, name, role } };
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
