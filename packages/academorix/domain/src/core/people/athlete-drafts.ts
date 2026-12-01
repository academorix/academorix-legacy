/**
 * Athlete input validation shared by the console's stepped create flow, the
 * mobile forms and the server: `validateAthleteDraft(step, draft)` and the CSV
 * bulk import (`parseCsv` + `validateAthleteImport` → a per-row report).
 *
 * Context-free only — formats and required fields. Rules that need the
 * academy's data (team capacity, duplicates, eligibility) run server-side
 * (`adminEligibilityPreview`, `createAthlete`, `importAthletes`).
 */
import {
  type COMMUNICATION_CHANNELS,
  isIsoDate,
  isMinor,
  MAX_JERSEY,
  validateCommunicationPrefs,
  validateDocumentDraft,
  type DocumentDraft,
} from "./athletes";
import type { Id, IsoDate } from "../ids";
import { formatDisplayId, parseDisplayId } from "./records";
import type {
  CommunicationPrefs,
  ConsentKind,
  Gender,
  Relationship,
  SquadRole,
  Team,
} from "./people";

export interface FieldError {
  /** Dotted path into the draft ("guardians.0.email"), or "" for the whole step. */
  field: string;
  message: string;
  /** Stable reason a client translates; `message` stays the English fallback. */
  code?: string;
  params?: Record<string, string>;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE = /^\+?[0-9 ()-]{7,20}$/;
export const isEmail = (s: string): boolean => EMAIL.test(s.trim());
/** In form order. `"guardian"` is the stored value for a legal guardian. */
export const RELATIONSHIPS: readonly Relationship[] = [
  "mother",
  "father",
  "grandparent",
  "guardian",
  "other_relative",
  "carer",
  "other",
];

/** Spreadsheet spellings that mean a stored relationship ("Legal guardian" → `guardian`). */
export const RELATIONSHIP_ALIASES: Readonly<Record<string, Relationship>> = {
  legal_guardian: "guardian",
  relative: "other_relative",
  grandmother: "grandparent",
  grandfather: "grandparent",
};
export const SQUAD_ROLES: readonly SquadRole[] = ["player", "captain", "trialist"];

// --- the create flow ---------------------------------------------------------------

export type AthleteDraftStep = "athlete" | "guardians" | "documents" | "enrollment" | "membership";
export const ATHLETE_DRAFT_STEPS: readonly AthleteDraftStep[] = [
  "athlete",
  "guardians",
  "documents",
  "enrollment",
  "membership",
];

export interface AthleteProfileDraft {
  firstName: string;
  lastName: string;
  dateOfBirth: IsoDate;
  gender: Gender;
  medicalNotes?: string | null;
}

/** An existing user (`userId`) or a new guardian account (name + email). */
export type GuardianIdentity =
  | { userId: Id<"user"> }
  | { firstName: string; lastName: string; email: string; phone?: string | null };

export type GuardianDraft = GuardianIdentity & {
  relationship: Relationship;
  isPrimary?: boolean;
  consents?: Partial<Record<ConsentKind, boolean>>;
  custodyNote?: string | null;
  canPickUp?: boolean;
  communication?: CommunicationPrefs;
};

export interface AthleteDraft {
  athlete: AthleteProfileDraft;
  guardians: readonly GuardianDraft[];
  documents: readonly DocumentDraft[];
  enrollment: { teamId: Id<"team">; squadRole?: SquadRole; jerseyNumber?: number | null } | null;
  /** First membership + invoice (full billing is M6/M7). `payer` indexes into `guardians`. */
  membership: { planId: Id<"plan">; payer: number } | null;
}

// Apostrophes and hyphens as phones type them (’ ʼ ‑) and the zero-width non-joiner Persian
// names use are accepted alongside the plain ones.
const NAME = /^[\p{L}][\p{L}\p{M}'\u2019\u02BC .\-\u2011\u200C]{0,39}$/u;

/** The person-name rule (athlete import, drafts): letters in any script, spaces, `'` `.` `-`; up to 40. */
export const isPersonName = (v: string): boolean => NAME.test(v.trim());

/**
 * The same rule for names typed on a public form: also refuses a letter-dot-letter run
 * (`evil.com`), so a name can never read as a web address.
 */
export const isPlainPersonName = (v: string): boolean =>
  isPersonName(v) && !/[\p{L}\p{M}]\.[\p{L}\p{M}]/u.test(v);

function athleteStep(a: AthleteProfileDraft, today: IsoDate): FieldError[] {
  const e: FieldError[] = [];
  if (!a.firstName?.trim())
    e.push({ field: "athlete.firstName", message: "First name is required" });
  else if (!NAME.test(a.firstName.trim()))
    e.push({ field: "athlete.firstName", message: "Use letters only (up to 40)" });
  if (!a.lastName?.trim()) e.push({ field: "athlete.lastName", message: "Last name is required" });
  else if (!NAME.test(a.lastName.trim()))
    e.push({ field: "athlete.lastName", message: "Use letters only (up to 40)" });
  if (!a.dateOfBirth || !isIsoDate(a.dateOfBirth))
    e.push({ field: "athlete.dateOfBirth", message: "Date of birth is required (YYYY-MM-DD)" });
  else if (a.dateOfBirth >= today)
    e.push({ field: "athlete.dateOfBirth", message: "Date of birth must be in the past" });
  else if (Number(today.slice(0, 4)) - Number(a.dateOfBirth.slice(0, 4)) > 80)
    e.push({ field: "athlete.dateOfBirth", message: "Check the year of birth" });
  if (a.gender !== "male" && a.gender !== "female")
    e.push({ field: "athlete.gender", message: "Choose a gender" });
  if ((a.medicalNotes?.length ?? 0) > 500)
    e.push({ field: "athlete.medicalNotes", message: "Keep medical notes under 500 characters" });
  return e;
}

function guardiansStep(d: AthleteDraft, today: IsoDate): FieldError[] {
  const e: FieldError[] = [];
  const minor =
    d.athlete.dateOfBirth && isIsoDate(d.athlete.dateOfBirth)
      ? isMinor(d.athlete.dateOfBirth, new Date(`${today}T12:00:00Z`))
      : true;
  if (minor && d.guardians.length === 0)
    e.push({ field: "guardians", message: "Add at least one guardian for an athlete under 18" });
  if (d.guardians.filter((g) => g.isPrimary).length > 1)
    e.push({ field: "guardians", message: "Only one guardian can be the primary contact" });
  const emails = new Set<string>();
  d.guardians.forEach((g, i) => {
    const p = `guardians.${i}`;
    if ("userId" in g) {
      if (!g.userId) e.push({ field: `${p}.userId`, message: "Pick a guardian" });
    } else {
      if (!g.firstName?.trim())
        e.push({ field: `${p}.firstName`, message: "First name is required" });
      if (!g.lastName?.trim()) e.push({ field: `${p}.lastName`, message: "Last name is required" });
      if (!g.email?.trim() || !isEmail(g.email))
        e.push({ field: `${p}.email`, message: "A valid email is required" });
      else {
        const k = g.email.trim().toLowerCase();
        if (emails.has(k))
          e.push({ field: `${p}.email`, message: "This guardian is already listed" });
        emails.add(k);
      }
      if (g.phone && !PHONE.test(g.phone.trim()))
        e.push({ field: `${p}.phone`, message: "Check the phone number" });
    }
    if (!RELATIONSHIPS.includes(g.relationship))
      e.push({ field: `${p}.relationship`, message: "Choose a relationship" });
    if ((g.custodyNote?.length ?? 0) > 300)
      e.push({ field: `${p}.custodyNote`, message: "Keep the custody note under 300 characters" });
    if (g.communication) {
      const why = validateCommunicationPrefs(g.communication);
      if (why) e.push({ field: `${p}.communication`, message: why });
    }
  });
  return e;
}

function documentsStep(d: AthleteDraft, today: IsoDate): FieldError[] {
  const e: FieldError[] = [];
  d.documents.forEach((doc, i) => {
    const why = validateDocumentDraft(doc, today);
    if (why) e.push({ field: `documents.${i}`, message: why });
  });
  return e;
}

function enrollmentStep(d: AthleteDraft): FieldError[] {
  const en = d.enrollment;
  if (!en) return [];
  const e: FieldError[] = [];
  if (!en.teamId) e.push({ field: "enrollment.teamId", message: "Choose a team" });
  if (en.squadRole && !SQUAD_ROLES.includes(en.squadRole))
    e.push({ field: "enrollment.squadRole", message: "Unknown squad role" });
  const j = en.jerseyNumber;
  if (j != null && (!Number.isInteger(j) || j < 0 || j > MAX_JERSEY))
    e.push({ field: "enrollment.jerseyNumber", message: `Jersey numbers are 0–${MAX_JERSEY}` });
  return e;
}

function membershipStep(d: AthleteDraft): FieldError[] {
  const m = d.membership;
  if (!m) return [];
  const e: FieldError[] = [];
  if (!m.planId) e.push({ field: "membership.planId", message: "Choose a plan" });
  if (!Number.isInteger(m.payer) || m.payer < 0 || m.payer >= d.guardians.length)
    e.push({ field: "membership.payer", message: "Choose which guardian pays" });
  if (!d.enrollment)
    e.push({ field: "membership", message: "A membership needs a team enrolment" });
  return e;
}

/**
 * Field errors for one step of the create flow, or for every step (`"all"`,
 * the review step). Empty = the step may advance. Pure — the console and the
 * mobile forms call it on every change; the server calls it again.
 */
export function validateAthleteDraft(
  step: AthleteDraftStep | "all",
  draft: AthleteDraft,
  today: IsoDate,
): FieldError[] {
  switch (step) {
    case "athlete":
      return athleteStep(draft.athlete, today);
    case "guardians":
      return guardiansStep(draft, today);
    case "documents":
      return documentsStep(draft, today);
    case "enrollment":
      return enrollmentStep(draft);
    case "membership":
      return membershipStep(draft);
    case "all":
      return [
        ...athleteStep(draft.athlete, today),
        ...guardiansStep(draft, today),
        ...documentsStep(draft, today),
        ...enrollmentStep(draft),
        ...membershipStep(draft),
      ];
  }
}

// --- CSV bulk import ---------------------------------------------------------------

/**
 * RFC 4180-ish: quoted fields, `""` escapes, commas and newlines inside quotes,
 * CRLF or LF. Blank lines are dropped. Returns rows with their 1-based line.
 */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const out: { line: number; cells: string[] }[] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const src = text.replace(/^﻿/, "");
  const push = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    push();
    if (row.some((c) => c.trim() !== ""))
      out.push({ line: rowLine, cells: row.map((c) => c.trim()) });
    row = [];
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (ch === ",") push();
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
    } else cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return out;
}

export const IMPORT_COLUMNS = [
  "first_name",
  "last_name",
  "date_of_birth",
  "gender",
  "guardian_first_name",
  "guardian_last_name",
  "guardian_email",
  "guardian_phone",
  "relationship",
  "team",
  "jersey",
  /** The athlete's display id (ATH-000123) from an export: marks a row that already exists. */
  "id",
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export const REQUIRED_IMPORT_COLUMNS: readonly ImportColumn[] = [
  "first_name",
  "last_name",
  "date_of_birth",
  "gender",
];
/**
 * The athlete import template: the console's "Download template" and the sales copy in
 * `apps/academorix/help/src/internal/product/sales/athletes-import-template.csv` (keep them identical). Example rows are fictional and
 * leave `team` empty, because team names are the academy's own.
 */
export const ATHLETE_IMPORT_TEMPLATE_CSV = [
  IMPORT_COLUMNS.join(","),
  "Omar,Haddad,2014-03-09,male,Rania,Haddad,rania.haddad@example.com,+971500000001,mother,,,",
  "Lina,Haddad,09/11/2016,female,Rania,Haddad,rania.haddad@example.com,+971500000001,mother,,,",
  "Sami,Nasser,2005-06-21,male,,,,,,,,",
].join("\r\n");
/** One file is at most this many athletes; split bigger rosters. */
export const MAX_IMPORT_ROWS = 500;

export interface AthleteImportRow {
  firstName: string;
  lastName: string;
  dateOfBirth: IsoDate;
  gender: Gender;
  guardian: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    relationship: Relationship;
  } | null;
  teamId: Id<"team"> | null;
  jerseyNumber: number | null;
}

export interface ImportRowResult {
  /** 1-based line in the file (the header is line 1). */
  line: number;
  raw: Partial<Record<ImportColumn, string>>;
  row: AthleteImportRow | null;
  errors: readonly FieldError[];
  warnings: readonly FieldError[];
}

export interface ImportReport {
  /** File-level problems (no header, missing columns, too many rows). Nothing imports while present. */
  fileErrors: readonly string[];
  /** Recognised columns, in file order; unknown headers are ignored (and listed in `ignoredColumns`). */
  columns: readonly ImportColumn[];
  ignoredColumns: readonly string[];
  rows: readonly ImportRowResult[];
  total: number;
  valid: number;
  invalid: number;
}

export interface ImportContext {
  /** Teams a row may name, by id or (case-insensitive) name. */
  teams: readonly (Pick<Team, "id" | "name" | "capacity" | "status"> & {
    enrolled: number;
    jerseys: readonly number[];
  })[];
  /** Athletes already in the academy (duplicate check on name + date of birth). */
  existing: readonly { firstName: string; lastName: string; dateOfBirth: IsoDate }[];
  /** Display ids (ATH-000123) of this academy's athletes, for rows that carry an `id`. */
  existingDisplayIds?: ReadonlySet<string>;
  today: IsoDate;
}

const GENDERS: Record<string, Gender> = {
  male: "male",
  m: "male",
  boy: "male",
  female: "female",
  f: "female",
  girl: "female",
};

function parseDate(s: string): IsoDate | null {
  if (isIsoDate(s)) return s;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
  return isIsoDate(iso) && new Date(`${iso}T00:00:00Z`).getUTCDate() === Number(m[1]) ? iso : null;
}

const dupKey = (first: string, last: string, dob: string) =>
  `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}|${dob}`;

/** The athlete display ids (normalised, ATH-000123) an import file's `id` column carries. */
export function importDisplayIds(text: string): string[] {
  const parsed = parseCsv(text);
  const col = parsed[0]?.cells.findIndex((h) => h.trim().toLowerCase() === "id") ?? -1;
  if (col < 0) return [];
  const out = new Set<string>();
  for (const { cells } of parsed.slice(1)) {
    const ref = parseDisplayId(cells[col] ?? "");
    if (ref?.type === "athlete") out.add(formatDisplayId("athlete", ref.seq));
  }
  return [...out];
}

/**
 * Parses and validates a CSV of athletes into typed rows plus per-row errors —
 * the dry-run report. Nothing here touches the network; the server re-runs it
 * and creates only rows without errors.
 */
export function validateAthleteImport(text: string, ctx: ImportContext): ImportReport {
  const parsed = parseCsv(text);
  const empty = (fileErrors: string[]): ImportReport => ({
    fileErrors,
    columns: [],
    ignoredColumns: [],
    rows: [],
    total: 0,
    valid: 0,
    invalid: 0,
  });
  if (parsed.length === 0) return empty(["The file is empty"]);
  const header = parsed[0]!.cells.map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  const index = new Map<ImportColumn, number>();
  const ignored: string[] = [];
  header.forEach((h, i) => {
    if ((IMPORT_COLUMNS as readonly string[]).includes(h) && !index.has(h as ImportColumn))
      index.set(h as ImportColumn, i);
    else ignored.push(parsed[0]!.cells[i]!);
  });
  const missing = REQUIRED_IMPORT_COLUMNS.filter((c) => !index.has(c));
  const body = parsed.slice(1);
  const fileErrors: string[] = [];
  if (missing.length)
    fileErrors.push(`Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`);
  if (body.length === 0) fileErrors.push("No athletes below the header row");
  if (body.length > MAX_IMPORT_ROWS)
    fileErrors.push(`At most ${MAX_IMPORT_ROWS} athletes per file — this one has ${body.length}`);
  if (fileErrors.length)
    return { ...empty(fileErrors), columns: [...index.keys()], ignoredColumns: ignored };

  const existing = new Set(ctx.existing.map((a) => dupKey(a.firstName, a.lastName, a.dateOfBirth)));
  const seen = new Map<string, number>();
  const teamLoad = new Map(ctx.teams.map((t) => [t.id as string, t.enrolled]));
  const teamJerseys = new Map(ctx.teams.map((t) => [t.id as string, new Set(t.jerseys)]));
  const now = new Date(`${ctx.today}T12:00:00Z`);

  const rows: ImportRowResult[] = body.map(({ line, cells }) => {
    const raw: Partial<Record<ImportColumn, string>> = {};
    for (const [col, i] of index) raw[col] = cells[i] ?? "";
    const get = (c: ImportColumn) => raw[c]?.trim() ?? "";
    const errors: FieldError[] = [];
    const warnings: FieldError[] = [];

    // An exported file carries each athlete's display id: such a row is already in the academy.
    const idCell = get("id");
    if (idCell) {
      const ref = parseDisplayId(idCell);
      const display = ref?.type === "athlete" ? formatDisplayId("athlete", ref.seq) : null;
      if (!display)
        errors.push({ field: "id", message: `"${idCell}" isn't an athlete ID (ATH-000123)` });
      else if (ctx.existingDisplayIds?.has(display))
        errors.push({
          field: "id",
          message: `${display} is already in the academy — edit the athlete instead`,
        });
      else
        errors.push({
          field: "id",
          message: `No athlete has the ID ${display} here — leave ID empty for a new athlete`,
        });
    }

    const firstName = get("first_name");
    const lastName = get("last_name");
    if (!firstName) errors.push({ field: "first_name", message: "First name is required" });
    if (!lastName) errors.push({ field: "last_name", message: "Last name is required" });
    const dob = parseDate(get("date_of_birth"));
    if (!dob)
      errors.push({
        field: "date_of_birth",
        message: `"${get("date_of_birth")}" isn't a date (YYYY-MM-DD or DD/MM/YYYY)`,
      });
    else if (dob >= ctx.today)
      errors.push({ field: "date_of_birth", message: "Date of birth must be in the past" });
    const gender = GENDERS[get("gender").toLowerCase()];
    if (!gender)
      errors.push({
        field: "gender",
        message: `"${get("gender")}" isn't a gender (male / female)`,
      });

    // Guardian
    const gEmail = get("guardian_email");
    const gFirst = get("guardian_first_name");
    const gLast = get("guardian_last_name") || lastName;
    const relKey = get("relationship")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
    const relRaw = RELATIONSHIP_ALIASES[relKey] ?? relKey;
    // A missing or unknown relationship never implies legal authority: it is saved as "other".
    const relationship = (RELATIONSHIPS as readonly string[]).includes(relRaw)
      ? (relRaw as Relationship)
      : "other";
    if (relRaw && !(RELATIONSHIPS as readonly string[]).includes(relRaw))
      warnings.push({
        field: "relationship",
        message: `"${get("relationship")}" isn't a relationship — saved as other`,
      });
    let guardian: AthleteImportRow["guardian"] = null;
    if (gEmail || gFirst) {
      if (!isEmail(gEmail))
        errors.push({
          field: "guardian_email",
          message: gEmail ? `"${gEmail}" isn't an email` : "Guardian email is required",
        });
      if (!gFirst)
        errors.push({ field: "guardian_first_name", message: "Guardian first name is required" });
      const phone = get("guardian_phone");
      if (phone && !PHONE.test(phone))
        errors.push({ field: "guardian_phone", message: "Check the phone number" });
      guardian = {
        firstName: gFirst,
        lastName: gLast,
        email: gEmail.toLowerCase(),
        phone: phone || null,
        relationship,
      };
    } else if (dob && isMinor(dob, now)) {
      errors.push({
        field: "guardian_email",
        message: "Athletes under 18 need a guardian (name + email)",
      });
    }

    // Team + jersey
    let teamId: Id<"team"> | null = null;
    const teamRaw = get("team");
    if (teamRaw) {
      const byId = ctx.teams.find((t) => t.id === teamRaw);
      const byName = ctx.teams.filter((t) => t.name.toLowerCase() === teamRaw.toLowerCase());
      const t = byId ?? (byName.length === 1 ? byName[0] : undefined);
      if (!t)
        errors.push({
          field: "team",
          message:
            byName.length > 1
              ? `"${teamRaw}" matches ${byName.length} teams — use the team id`
              : `No team called "${teamRaw}" in a season. If the team exists, give it a season first (Teams, then edit the team)`,
        });
      else if (t.status !== "active")
        errors.push({ field: "team", message: `${t.name} is archived` });
      else teamId = t.id;
    }
    let jerseyNumber: number | null = null;
    const jRaw = get("jersey");
    if (jRaw) {
      const j = Number(jRaw);
      if (!Number.isInteger(j) || j < 0 || j > MAX_JERSEY)
        errors.push({ field: "jersey", message: `Jersey numbers are 0–${MAX_JERSEY}` });
      else if (!teamId)
        warnings.push({ field: "jersey", message: "Jersey ignored without a team" });
      else if (teamJerseys.get(teamId)?.has(j))
        errors.push({ field: "jersey", message: `#${j} is already taken on that team` });
      else jerseyNumber = j;
    }

    // Duplicates
    if (firstName && lastName && dob) {
      const k = dupKey(firstName, lastName, dob);
      if (existing.has(k))
        errors.push({
          field: "",
          message: `${firstName} ${lastName} (${dob}) is already registered`,
        });
      else if (seen.has(k)) errors.push({ field: "", message: `Duplicate of line ${seen.get(k)}` });
      else seen.set(k, line);
    }

    // Capacity is consumed only by rows that would import.
    if (teamId && errors.length === 0) {
      const t = ctx.teams.find((x) => x.id === teamId)!;
      const load = teamLoad.get(teamId) ?? 0;
      if (load >= t.capacity)
        errors.push({ field: "team", message: `${t.name} is full (${t.capacity})` });
      else {
        teamLoad.set(teamId, load + 1);
        if (jerseyNumber !== null) teamJerseys.get(teamId)?.add(jerseyNumber);
      }
    }

    const row: AthleteImportRow | null =
      errors.length === 0
        ? {
            firstName,
            lastName,
            dateOfBirth: dob!,
            gender: gender!,
            guardian,
            teamId,
            jerseyNumber,
          }
        : null;
    return { line, raw, row, errors, warnings };
  });
  const valid = rows.filter((r) => r.row).length;
  return {
    fileErrors: [],
    columns: [...index.keys()],
    ignoredColumns: ignored,
    rows,
    total: rows.length,
    valid,
    invalid: rows.length - valid,
  };
}

/** Channels as a label list, for summaries. */
export const channelLabel = (c: (typeof COMMUNICATION_CHANNELS)[number]): string =>
  ({ push: "App notifications", email: "Email", sms: "SMS", whatsapp: "WhatsApp" })[c];
