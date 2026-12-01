import type { AgeBand } from "../../contracts/common";
import type {
  PortalApi,
  PortalApiGuide,
  PortalAthleteRow,
  PortalCredentialKey,
  PortalHome,
  PortalIncidentFigures,
  PortalReceipt,
  PortalReportForm,
  PortalReportStatus,
  PortalStaffFigures,
  PortalSuppressedTable,
  SubmitPortalReportInput,
} from "../../contracts/portal";
import { PORTAL_IMPORT_COLUMNS } from "../../contracts/portal";
import { ApiError, type ApiFieldError } from "../errors";
import { portalAppealsFixture } from "./portal-appeals";
import { BRANCHES, PACK, REQUIREMENTS_TOTAL } from "./academies-data";
import { BASE_ACADEMIES, LOCAL_NOW, LOCAL_TODAY, type AcademyKey } from "./base";
import { privacyFor } from "./privacy";
import { attachFiles, claimFile } from "./files";
import { objectStoreOf } from "./files-data";
import type { FixtureRuntime, FixtureState } from "./runtime";
import type { World } from "./world";

/*
 * PORTAL domain on sample data. The portal's own sign-in is outside this contract: the demo
 * opens it as the owner of the sample academy that reports through the portal. Its calls never
 * read the officials' session.
 */

/** The sample academy the demo opens the portal as. */
const PORTAL_ACADEMY: AcademyKey = "football_portal";

const PERIOD = { from: "2026-10-01", to: "2026-12-31" } as const;
const DUE_ON = "2026-12-31";
const AGE_BANDS: readonly AgeBand[] = ["u8", "8_11", "12_15", "16_17"];
const CREDENTIALS: readonly PortalCredentialKey[] = [
  "background_check",
  "coaching_licence",
  "first_aid",
  "safeguarding_training",
];
const INCIDENT_KINDS = ["injury", "illness", "behaviour", "nearMiss"] as const;

/** Last quarter's numbers, which the form opens with (board PortalSubmit: 240 athletes). */
const LAST_ATHLETES: readonly PortalAthleteRow[] = [
  { sport: "football", ageBand: "u8", girls: 14, boys: 52 },
  { sport: "football", ageBand: "8_11", girls: 18, boys: 71 },
  { sport: "football", ageBand: "12_15", girls: 10, boys: 51 },
  { sport: "football", ageBand: "16_17", girls: 3, boys: 21 },
];
const LAST_STAFF: PortalStaffFigures = {
  total: 18,
  fullyVerified: 16,
  credentials: {
    background_check: 18,
    coaching_licence: 17,
    first_aid: 16,
    safeguarding_training: 17,
  },
};
const LAST_INCIDENTS: PortalIncidentFigures = { injury: 5, illness: 1, behaviour: 1, nearMiss: 0 };

export interface StoredPortalReport {
  athletes: { rows: PortalAthleteRow[]; total: number };
  staff: PortalStaffFigures;
  incidents: PortalIncidentFigures;
  signedBy: string;
  receivedAt: string;
  importedFrom?: { fileId: string; name: string };
}

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const referenceOf = (world: World) =>
  `${world.def.refs.portalReport}-${BASE_ACADEMIES[PORTAL_ACADEMY].licence.serial.replace(/^\d{4}-/, "2026-")}-Q4`;

function reportStatus(world: World, state: FixtureState): PortalReportStatus {
  const sent = state.portalReport;
  return {
    period: PERIOD,
    dueOn: DUE_ON,
    daysLeft: daysBetween(LOCAL_TODAY, DUE_ON),
    status: sent ? "in_review" : "open",
    sent: sent
      ? { at: world.at(sent.receivedAt), signedBy: sent.signedBy, reference: referenceOf(world) }
      : undefined,
  };
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function home(world: World, state: FixtureState): PortalHome {
  const a = world.academy(PORTAL_ACADEMY);
  const owner = world.def.owners[PORTAL_ACADEMY];
  const second = a.branches[1]!;
  return {
    authority: world.authority,
    academy: {
      id: a.id,
      name: a.name,
      areaId: a.areaId,
      sports: a.sports,
      branches: a.branches.length,
      licence: { number: a.licence.number, status: a.licence.status, validTo: a.licence.validTo },
      band: a.band,
      score: a.score,
      selfDeclared: 4,
      registerSlug: slug(a.name.en),
    },
    owner: {
      name: owner.name,
      initials: owner.initials,
      picture: world.pictureOf(owner.name),
      role: "owner",
      verified: true,
    },
    nextReport: reportStatus(world, state),
    lastReport: {
      period: { from: "2026-07-01", to: "2026-09-30" },
      sentOn: "2026-10-12",
      acceptedOn: "2026-10-15",
    },
    requirements: {
      packVersion: PACK.version,
      total: REQUIREMENTS_TOTAL,
      needsYou: 1,
      inReview: 1,
      selfDeclared: 4,
      items: [
        {
          standardKey: "people.first_aid",
          pillar: "people",
          status: "needs_you",
          detail: { key: "certificates_expire_upload", params: { count: 2, date: "2026-12-12" } },
          action: "upload",
        },
        {
          standardKey: "facilities.premises_approved",
          pillar: "facilities",
          status: "in_review",
          detail: { key: "sent_usually_answered", params: { date: "2026-11-10", days: 2 } },
        },
        {
          standardKey: "licensing.policies_published",
          pillar: "licensing",
          status: "self_declared",
          detail: { key: "counts_half_until_document_checked" },
          action: "send_document",
        },
        {
          standardKey: "safeguarding.lead_named",
          pillar: "safeguarding",
          status: "self_declared",
          detail: { key: "counts_half_until_checked" },
          action: "send_proof",
        },
        {
          standardKey: "licensing.insurance",
          pillar: "licensing",
          status: "approved",
          detail: { key: "valid_to", params: { date: "2027-01-30" } },
        },
        {
          standardKey: "licensing.trade_licence",
          pillar: "licensing",
          status: "approved",
          detail: { key: "valid_to_checked_registry", params: { date: "2027-03-14" } },
        },
      ],
    },
    findings: [
      {
        id: "fnd_portal_1",
        severity: "minor",
        title: { key: "first_aid_kit_incomplete" },
        branch: a.branches[0]!.name,
        inspectionDate: "2026-11-04",
        replyBy: "2026-12-04",
      },
    ],
    licence: {
      renewalOpens: "2027-03-01",
      branches: a.branches.map((b, i) => ({
        name: b.name,
        premises:
          (BRANCHES[PORTAL_ACADEMY]?.[i]?.premises.status ?? "approved") === "approved"
            ? "approved"
            : "in_review",
      })),
    },
    documents: [
      ...(state.portalReport
        ? [
            {
              id: "doc_report_q4",
              titleKey: "quarterly_report",
              sentOn: state.portalReport.receivedAt.slice(0, 10),
              status: "in_review" as const,
            },
          ]
        : []),
      {
        id: "doc_premises",
        titleKey: "premises_approval",
        branch: second.name,
        sentOn: "2026-11-10",
        status: "in_review",
      },
      { id: "doc_trade", titleKey: "trade_licence", sentOn: "2026-11-02", status: "approved" },
      {
        id: "doc_report_q3",
        titleKey: "quarterly_report",
        sentOn: "2026-10-12",
        status: "accepted",
      },
      {
        id: "doc_insurance",
        titleKey: "insurance_certificate",
        sentOn: "2026-10-02",
        status: "approved",
      },
    ],
    workedOutAt: world.workedOutAt,
    academorixNote: true,
  };
}

function form(world: World, state: FixtureState): PortalReportForm {
  const sent = state.portalReport;
  const rows = sent?.athletes.rows ?? LAST_ATHLETES;
  return {
    period: PERIOD,
    dueOn: DUE_ON,
    status: sent ? "in_review" : "open",
    steps: ["athletes", "staff", "incidents", "declaration"],
    athletes: {
      sports: world.academy(PORTAL_ACADEMY).sports,
      ageBands: AGE_BANDS,
      agesOn: LOCAL_TODAY,
      rows,
      total: sent?.athletes.total ?? rows.reduce((n, r) => n + r.girls + r.boys, 0),
    },
    staff: sent?.staff ?? LAST_STAFF,
    incidents: { since: PERIOD.from, byKind: sent?.incidents ?? LAST_INCIDENTS },
    declaration: {
      signer: world.def.owners[PORTAL_ACADEMY].name,
      role: "owner",
      takenOn: LOCAL_TODAY,
    },
    floor: Math.max(6, world.profile.minCount),
  };
}

/** Field names that can only hold a person: a submission carrying one is refused whole. */
const PERSON_FIELD =
  /name|player|athlete|child|pupil|student|birth|dob|identity|passport|phone|address|guardian|parent/i;

/** The first field of a submission that could hold a child as a person, or `null`. */
function personField(
  value: unknown,
  path: string,
  known: (path: string) => boolean,
): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const found = personField(value[i], `${path}[${i}]`, known);
      if (found) return found;
    }
    return null;
  }
  if (value === null || typeof value !== "object") return null;
  for (const [k, v] of Object.entries(value)) {
    const at = path ? `${path}.${k}` : k;
    if (!known(at) && PERSON_FIELD.test(k)) return at;
    const found = personField(v, at, known);
    if (found) return found;
  }
  return null;
}

const whole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

function validate(world: World, input: SubmitPortalReportInput): ApiFieldError[] {
  const problems: ApiFieldError[] = [];
  const sports = world.academy(PORTAL_ACADEMY).sports;
  const rows = input.athletes?.rows;
  if (!Array.isArray(rows) || rows.length === 0)
    return [{ field: "athletes.rows", message: "Fill in the athletes table." }];
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const at = `athletes.rows[${i}]`;
    if (!sports.includes(r.sport))
      problems.push({ field: `${at}.sport`, message: "Not one of your sports." });
    if (!AGE_BANDS.includes(r.ageBand))
      problems.push({ field: `${at}.ageBand`, message: "Unknown age band." });
    if (!whole(r.girls))
      problems.push({ field: `${at}.girls`, message: "A whole number, 0 or more." });
    if (!whole(r.boys))
      problems.push({ field: `${at}.boys`, message: "A whole number, 0 or more." });
    const cell = `${r.sport}/${r.ageBand}`;
    if (seen.has(cell))
      problems.push({
        field: at,
        message: "This row is there twice.",
        reason: "duplicate_rows",
        row: i + 1,
      });
    seen.add(cell);
  });
  if (!whole(input.athletes.total))
    problems.push({ field: "athletes.total", message: "A whole number, 0 or more." });
  const staff = input.staff;
  if (!staff || !whole(staff.total))
    problems.push({ field: "staff.total", message: "A whole number, 0 or more." });
  else {
    if (!whole(staff.fullyVerified) || staff.fullyVerified > staff.total)
      problems.push({ field: "staff.fullyVerified", message: "Not more than your staff." });
    for (const c of CREDENTIALS)
      if (!whole(staff.credentials?.[c]) || staff.credentials[c] > staff.total)
        problems.push({ field: `staff.credentials.${c}`, message: "Not more than your staff." });
  }
  for (const k of INCIDENT_KINDS)
    if (!whole(input.incidents?.[k]))
      problems.push({ field: `incidents.${k}`, message: "A whole number, 0 or more." });
  if (input.declaration?.confirmed !== true)
    problems.push({ field: "declaration.confirmed", message: "Confirm the figures are true." });
  if (!input.declaration?.signedBy?.trim())
    problems.push({ field: "declaration.signedBy", message: "Who signs for the academy." });
  return problems;
}

/**
 * Reads the portal's CSV and refuses it with typed field errors (`row` 1 is the header): a column
 * that could hold a person, a header that lacks a column of the form or has one it does not know,
 * a sport and age band twice, a `period` column outside the form's period.
 */
function readImport(text: string, world: World): void {
  const lines = text.split(/\r?\n/).map((line, i) => ({ line, n: i + 1 }));
  const header = (lines[0]?.line ?? "").split(",").map((c) => c.trim());
  const at = (reason: string, message: string, extra: { row: number; column?: string }) => ({
    field: "importFileId",
    message,
    reason,
    ...extra,
  });
  const person = header.find((c) => PERSON_FIELD.test(c));
  if (person !== undefined)
    throw new ApiError(
      "failed_precondition",
      "Names are not accepted. Send counts only.",
      [
        at("names_not_accepted", "A column of the file could hold a name.", {
          row: 1,
          column: person,
        }),
      ],
      "names_not_accepted",
    );
  const known = [...PORTAL_IMPORT_COLUMNS, "period"] as readonly string[];
  const header_problems = [
    ...PORTAL_IMPORT_COLUMNS.filter((c) => !header.includes(c)).map((c) =>
      at("bad_header", `The header lacks the column ${c}.`, { row: 1, column: c }),
    ),
    ...header
      .filter((c) => !known.includes(c))
      .map((c) =>
        at("bad_header", `The form does not know the column ${c}.`, { row: 1, column: c }),
      ),
  ];
  if (header_problems.length)
    throw new ApiError(
      "invalid_argument",
      "The file's header does not match the form.",
      header_problems,
      "bad_header",
    );
  const col = (name: string) => header.indexOf(name);
  const problems: ApiFieldError[] = [];
  const seen = new Set<string>();
  for (const { line, n } of lines.slice(1)) {
    if (!line.trim()) continue;
    const cells = line.split(",").map((c) => c.trim());
    const cell = `${cells[col("sport")]}/${cells[col("age_band")]}`;
    if (seen.has(cell))
      problems.push(at("duplicate_rows", "This row is there twice.", { row: n, column: "sport" }));
    seen.add(cell);
    const period = col("period") >= 0 ? cells[col("period")] : undefined;
    if (
      period &&
      /^\d{4}-\d{2}-\d{2}$/.test(period) &&
      (period < PERIOD.from || period > PERIOD.to)
    )
      problems.push(
        at("out_of_period", `This row is for ${period}, not for the form's period.`, {
          row: n,
          column: "period",
        }),
      );
  }
  void world;
  if (problems.length)
    throw new ApiError(
      "invalid_argument",
      "Some rows of the file need another look.",
      problems,
      problems[0]!.reason,
    );
}

/** What the authority sees of the athletes table: age bands by gender, suppressed on receipt. */
function suppressed(world: World, rows: readonly PortalAthleteRow[]): PortalSuppressedTable {
  const p = privacyFor(world.profile);
  const sum = (band: AgeBand, who: "girls" | "boys") =>
    rows.filter((r) => r.ageBand === band).reduce((n, r) => n + r[who], 0);
  const table = AGE_BANDS.map((band) => [sum(band, "girls"), sum(band, "boys")] as const);
  const cells = p.table(table);
  const hidden = cells.flat().filter((c) => c.kind === "suppressed");
  const girls = table.reduce((n, r) => n + r[0], 0);
  const boys = table.reduce((n, r) => n + r[1], 0);
  return {
    ageBands: AGE_BANDS,
    rows: AGE_BANDS.map((ageBand, i) => ({
      ageBand,
      girls: cells[i]![0]!,
      boys: cells[i]![1]!,
      total: p.count(table[i]![0] + table[i]![1]),
    })),
    totals: { girls: p.count(girls), boys: p.count(boys), total: p.count(girls + boys) },
    hidden: {
      underFloor: hidden.filter((c) => c.kind === "suppressed" && c.reason === "floor").length,
      secondary: hidden.filter((c) => c.kind === "suppressed" && c.reason === "secondary").length,
    },
  };
}

/** The sample authority's numbers for the import API's guide (board PortalApi). */
const IMPORT_DOORS = { api: 22, portal: 151, academorix: 41 } as const;
const IMPORT_VENDORS = [
  { name: { en: "Academorix" }, kind: "academy_software", how: "built_in", academies: 41 },
  {
    name: { en: "Sandline Club Office" },
    kind: "club_management",
    how: "import_api",
    academies: 14,
  },
  {
    name: { en: "Qamar Academy Suite" },
    kind: "academy_management",
    how: "import_api",
    academies: 8,
  },
] as const;

function apiGuide(world: World): PortalApiGuide {
  const volleyball = world.academy("volleyball");
  const total = IMPORT_DOORS.api + IMPORT_DOORS.portal + IMPORT_DOORS.academorix;
  return {
    authority: { shortName: world.authority.shortName, name: world.authority.name },
    schema: `${world.authority.shortName.toLowerCase()}.submission/1`,
    doors: { ...IMPORT_DOORS, total },
    limits: { perMinute: 60, keyMonths: 12, overlapDays: 30, breakingChangeMonths: 12 },
    pack: { version: PACK.version, next: { version: "4", from: "2027-02-01" } },
    idScheme: world.def.onboarding.idScheme,
    floor: world.profile.minCount,
    rateBase: world.profile.rateBase,
    errors: [
      { code: "names_not_accepted", http: 422, params: {} },
      { code: "unknown_field", http: 422, params: { field: "coach_notes" } },
      { code: "totals_mismatch", http: 422, params: { rows: 240, total: 242 } },
      { code: "wrong_academy", http: 403, params: {} },
      { code: "key_revoked", http: 401, params: { date: "2026-11-02" } },
      { code: "key_expired", http: 401, params: { date: "2026-11-09" } },
      { code: "already_reviewed", http: 409, params: {} },
      { code: "late", http: 202, params: {} },
      { code: "duplicate", http: 200, params: { date: LOCAL_TODAY, time: "02:04" } },
    ],
    hardCase: {
      academy: world.academyRef("volleyball"),
      licenceNumber: volleyball.licence.number,
      field: "athletes[0].name",
      keyId: "9F2A",
    },
    late: {
      academy: world.academyRef("volleyball"),
      figuresFrom: volleyball.figuresFrom ?? "2026-09-30",
      daysLate: 9,
    },
    sandbox: { academies: world.academies.length },
    vendors: IMPORT_VENDORS.map((v) => ({ ...v })),
  };
}

export function portalFixture(rt: FixtureRuntime): PortalApi {
  return {
    ...portalAppealsFixture(rt),
    getPortalApiGuide: () => rt.read("getPortalApiGuide", () => apiGuide(rt.world())),
    getPortalHome: () => rt.read("getPortalHome", () => home(rt.world(), rt.state)),
    getPortalReportForm: () => rt.read("getPortalReportForm", () => form(rt.world(), rt.state)),

    submitPortalReport: (input) =>
      rt.write("submitPortalReport", input.idempotencyKey, (): PortalReceipt => {
        const world = rt.world();
        // Names first: a submission that carries anything about a child as a person is refused
        // whole, before anything else is looked at, and nothing of it is kept.
        const known = (path: string) =>
          /^(idempotencyKey|athletes(\.(rows(\[\d+\](\.(sport|ageBand|girls|boys))?)?|total))?|staff(\.(total|fullyVerified|credentials(\.\w+)?))?|incidents(\.\w+)?|declaration(\.(confirmed|signedBy))?|importFileId)$/.test(
            path,
          );
        const person = personField(input, "", known);
        if (person)
          throw new ApiError(
            "failed_precondition",
            "Names are not accepted. Send counts only.",
            [{ field: person, message: "Names are not accepted.", reason: "names_not_accepted" }],
            "names_not_accepted",
          );
        // The figures are for the form's period, whatever the caller thinks the period is.
        if (input.period && (input.period.from !== PERIOD.from || input.period.to !== PERIOD.to))
          throw new ApiError(
            "invalid_argument",
            "These figures are for another period.",
            [
              {
                field: "period",
                message: `The report is for ${PERIOD.from} to ${PERIOD.to}.`,
                reason: "out_of_period",
              },
            ],
            "out_of_period",
          );
        const problems = validate(world, input);
        if (problems.length)
          throw new ApiError(
            "invalid_argument",
            "Some fields need another look.",
            problems,
            problems.find((p) => p.reason)?.reason,
          );
        let importedFrom: { fileId: string; name: string } | undefined;
        if (input.importFileId !== undefined) {
          const file = claimFile(
            rt,
            input.importFileId,
            { kind: "portal" },
            ["portal_import"],
            "importFileId",
          );
          const bytes = objectStoreOf(rt).bytesOf(file.id);
          if (bytes) readImport(new TextDecoder().decode(bytes), world);
          importedFrom = { fileId: file.id, name: file.name };
        }
        const added = input.athletes.rows.reduce((n, r) => n + r.girls + r.boys, 0);
        if (added !== input.athletes.total)
          throw new ApiError(
            "invalid_argument",
            `Rows add up to ${added}, but the total says ${input.athletes.total}.`,
            [
              {
                field: "athletes.total",
                message: `Rows add up to ${added}, but the total says ${input.athletes.total}.`,
              },
            ],
            "totals_mismatch",
          );
        const signedBy = input.declaration.signedBy.trim();
        // A corrected report replaces the first until the authority has checked it.
        rt.state.portalReport = {
          athletes: {
            rows: input.athletes.rows.map((r) => ({ ...r })),
            total: input.athletes.total,
          },
          staff: { ...input.staff, credentials: { ...input.staff.credentials } },
          incidents: { ...input.incidents },
          signedBy,
          receivedAt: LOCAL_NOW,
          ...(importedFrom ? { importedFrom } : {}),
        };
        attachFiles(rt, "portal:report", importedFrom ? [importedFrom.fileId] : []);
        return {
          reference: referenceOf(world),
          receivedAt: world.at(LOCAL_NOW),
          signedBy,
          status: "in_review",
          checkedWithinWorkingDays: 5,
          authoritySees: suppressed(world, input.athletes.rows),
          ...(importedFrom ? { importedFrom } : {}),
        };
      }),
  };
}
