import type { AgeBand, Count, SportKey } from "../../contracts/common";
import type {
  MinisterReport,
  ReportCard,
  ReportExport,
  ReportFormat,
  ReportGroupKey,
  ReportRecipient,
  ReportRecipientInput,
  ReportSchedule,
  ReportsApi,
  ScheduledReport,
} from "../../contracts/reports";
import { REPORT_EXPORT_FILTERS } from "../../contracts/exports";
import type { OfficialRole } from "../../contracts/session";
import { ApiError } from "../errors";
import { adminOf, recordAudit } from "./admin-state";
import { LEAVES, LOCAL_NOW, LOCAL_TODAY, OFFICES, type OfficialKey } from "./base";
import { caseFigures } from "./cases-data";
import { figuresOf, MORE_SPORTS, officeFigures, TOP_SPORTS } from "./figures";
import { allInspections, inspectionFigures } from "./inspections-data";
import { decodeCursor, encodeCursor } from "./paging";
import { privacyFor } from "./privacy";
import { notFound } from "./reach";
import { bumpRevision, checkRevision, revisionOf } from "./revisions";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import type { World, WorldOfficial } from "./world";
import { holdsAPerson } from "../privacy";
import { invitationPlan, lastSendOf, maskAddress, startRun, type RunRecipient } from "./deliveries";
import { exportLineFields } from "./exports";
import { REPORT_BODY_IDS, reportDocument } from "./reports-docs";
import { triageTimesShared } from "./shows";
import { surfaceExportOf } from "./surface-exports";

/*
 * REPORTS domain on sample data. Every figure is the same suppressed figure the screens show;
 * an export is a line in the record of exports and nothing else (the demo makes no file).
 */

interface ReportSeed {
  id: string;
  group: ReportGroupKey | null;
  formats: readonly ReportFormat[];
  childrenFigures: boolean;
  /** What suppression does to an export of it (the fixture's own figures). */
  suppression?: { underFloor: number; hidden: number };
  starred?: boolean;
  lastRun?: string;
  /** For the safeguarding role only. */
  safeguardingOnly?: boolean;
  target?: string;
}

const ALL: readonly ReportFormat[] = ["pdf", "csv", "xlsx"];

/** The catalogue (board CcReports): fifteen reports in five groups, and two made from others. */
const REPORTS: readonly ReportSeed[] = [
  {
    id: "minister_monthly",
    group: null,
    formats: ["pdf"],
    childrenFigures: true,
    suppression: { underFloor: 1, hidden: 3 },
    starred: true,
    lastRun: "2026-11-13T09:05:00",
    target: "/reports/minister",
  },
  {
    id: "licences_expiring",
    group: null,
    formats: ALL,
    childrenFigures: false,
    starred: true,
    lastRun: "2026-11-14T11:20:00",
  },
  { id: "licences_renewals", group: "licensing", formats: ALL, childrenFigures: false },
  { id: "applications", group: "licensing", formats: ALL, childrenFigures: false },
  {
    id: "bands_by_office",
    group: "licensing",
    formats: ALL,
    childrenFigures: false,
    starred: true,
    lastRun: "2026-11-10T08:40:00",
  },
  { id: "staff_credentials", group: "people", formats: ALL, childrenFigures: false },
  { id: "coach_register", group: "people", formats: ALL, childrenFigures: false },
  { id: "training_coverage", group: "people", formats: ALL, childrenFigures: false },
  { id: "safety_numbers", group: "safety", formats: ALL, childrenFigures: false },
  {
    id: "safeguarding_timeliness",
    group: "safety",
    formats: ["pdf"],
    childrenFigures: false,
    safeguardingOnly: true,
  },
  { id: "emergency_alerts", group: "safety", formats: ALL, childrenFigures: false },
  {
    id: "participation_sport_age",
    group: "participation",
    formats: ALL,
    childrenFigures: true,
    suppression: { underFloor: 2, hidden: 6 },
    lastRun: "2026-11-14T15:52:00",
  },
  {
    id: "retention_12_months",
    group: "participation",
    formats: ALL,
    childrenFigures: true,
    suppression: { underFloor: 3, hidden: 7 },
  },
  {
    id: "pathway_counts",
    group: "participation",
    formats: ALL,
    childrenFigures: true,
    suppression: { underFloor: 4, hidden: 9 },
  },
  {
    id: "girls_in_sport",
    group: "participation",
    formats: ALL,
    childrenFigures: true,
    suppression: { underFloor: 0, hidden: 0 },
    lastRun: "2026-11-11T10:14:00",
  },
  { id: "inspections_findings", group: "inspections_cases", formats: ALL, childrenFigures: false },
  { id: "cases_enforcement", group: "inspections_cases", formats: ALL, childrenFigures: false },
];

const GROUPS: readonly ReportGroupKey[] = [
  "licensing",
  "people",
  "safety",
  "participation",
  "inspections_cases",
];

/** Exports of the month before anything is exported in the demo (the four listed included). */
const EXPORTS_THIS_MONTH = 26;
const KEPT_YEARS = 7;

export interface StoredReportExport {
  reportId: string;
  format: ReportFormat;
  by: string;
  at: string;
  /** What suppression did to the file the demo made (absent for the sample exports). */
  suppression?: { underFloor: number; hidden: number } | null;
  /** The export job of this line (`requestExport`), when the file was made by the server. */
  jobId?: string;
}

/** A schedule made in the "Schedule a report" sheet. */
export interface StoredReportSchedule {
  id: string;
  reportId: string;
  schedule: ReportSchedule;
  /** Who it goes to. A schedule saved before recipients had kinds has `recipientIds` (officials) only. */
  recipients?: ReportRecipientInput[];
  recipientIds?: string[];
  format: ReportFormat;
  editions: string[];
  by: string;
  at: string;
}

/** What a change to a schedule keeps: everything the form sends but the report. */
export interface StoredScheduleEdit {
  schedule: ReportSchedule;
  recipients: ReportRecipientInput[];
  format: ReportFormat;
  editions: string[];
}

/** Recipients one schedule may have. */
const MAX_RECIPIENTS = 10;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The exports the board lists, newest first. */
const EXPORT_SEEDS: readonly (StoredReportExport & { by: OfficialKey })[] = [
  { reportId: "participation_sport_age", format: "csv", by: "analyst", at: "2026-11-14T15:52:00" },
  { reportId: "licences_expiring", format: "csv", by: "licensing", at: "2026-11-14T11:20:00" },
  { reportId: "minister_monthly", format: "pdf", by: "chair", at: "2026-11-13T09:05:00" },
  { reportId: "girls_in_sport", format: "xlsx", by: "analyst", at: "2026-11-11T10:14:00" },
];

const MINISTER_MONTH = LOCAL_TODAY.slice(0, 7);

function card(caller: Caller, seed: ReportSeed, state: FixtureState): ReportCard {
  const { world, official } = caller;
  const locked = Boolean(seed.safeguardingOnly) && !official.can.viewSafeguardingByAcademy;
  const mine = state.reportStars[official.id]?.[seed.id];
  // The sample "last run" times are the head of licensing's own afternoon; nobody else has any.
  const ran = [...state.reportExports]
    .reverse()
    .find((e) => e.reportId === seed.id && e.by === official.key);
  return {
    id: seed.id,
    titleKey: seed.id,
    descriptionKey: seed.id,
    group: seed.group,
    starred: mine ?? Boolean(seed.starred),
    lastRun: ran
      ? world.at(ran.at)
      : seed.lastRun && official.key === "licensing"
        ? world.at(seed.lastRun)
        : null,
    locked,
    restrictedTo: locked ? world.officialRef("safeguarding") : undefined,
    formats: seed.formats,
    childrenFigures: seed.childrenFigures,
    target: locked
      ? undefined
      : (seed.target ?? (REPORT_BODY_IDS.includes(seed.id) ? `/reports/${seed.id}` : undefined)),
  };
}

/** Whether an official may open a report (the link needs sign-in, so the section and the report's role). */
function mayOpen(o: WorldOfficial, seed: ReportSeed | undefined): boolean {
  return (
    o.can.sections.includes("reports") &&
    !(seed?.safeguardingOnly && !o.can.viewSafeguardingByAcademy)
  );
}

/** The officials a role stands for now, who may open the report (all of the role when none is given). */
function officialsOfRole(
  world: World,
  role: OfficialRole,
  seed?: ReportSeed,
): readonly WorldOfficial[] {
  return world.officials.filter((o) => o.role === role && mayOpen(o, seed));
}

const recipientKey = (r: ReportRecipientInput): string =>
  r.kind === "official"
    ? `official:${r.id}`
    : r.kind === "role"
      ? `role:${r.role}`
      : `address:${r.address.trim().toLowerCase()}`;

/** The recipients of a schedule as they are read back. */
function recipientsOut(world: World, inputs: readonly ReportRecipientInput[]): ReportRecipient[] {
  const out: ReportRecipient[] = [];
  for (const r of inputs) {
    if (r.kind === "official") {
      const o = world.officials.find((x) => x.id === r.id);
      if (o) out.push({ kind: "official", official: world.officialRef(o.key) });
    } else if (r.kind === "role")
      out.push({ kind: "role", role: r.role, officials: officialsOfRole(world, r.role).length });
    else out.push({ kind: "address", address: r.address });
  }
  return out;
}

/** The messages one send makes: each official once (named, or by a role), each address masked. */
function runRecipientsOf(
  world: World,
  inputs: readonly ReportRecipientInput[],
  seed: ReportSeed | undefined,
): RunRecipient[] {
  const officials = new Map<string, RunRecipient>();
  const addresses: RunRecipient[] = [];
  const add = (id: string) =>
    officials.set(id, { to: { kind: "official", id }, plan: "ok" as const });
  for (const r of inputs) {
    if (r.kind === "official") add(r.id);
    else if (r.kind === "role") for (const o of officialsOfRole(world, r.role, seed)) add(o.id);
    else
      addresses.push({
        to: { kind: "address", masked: maskAddress(r.address) },
        plan: invitationPlan(r.address),
      });
  }
  return [...officials.values(), ...addresses];
}

/** A schedule's line with the inputs it was made from (the sample ones, then the demo's own). */
interface Plan {
  line: ScheduledReport;
  inputs: readonly ReportRecipientInput[];
}

function plansOf({ world, official }: Caller, state: FixtureState): Plan[] {
  const title = (id: string) => id;
  const can = { edit: official.can.exportReports, sendNow: official.can.exportReports };
  const canRemove = official.can.exportReports;
  const named = (...keys: OfficialKey[]): ReportRecipientInput[] =>
    keys.map((k) => ({ kind: "official" as const, id: world.officialRef(k).id }));
  const seeds: (Omit<ScheduledReport, "recipients" | "revision" | "can"> & {
    inputs: ReportRecipientInput[];
  })[] = [
    {
      id: "sch_minister_monthly",
      reportId: "minister_monthly",
      titleKey: title("minister_monthly"),
      savedBy: null,
      scheduledBy: null,
      canRemove,
      officeIds: [],
      schedule: { every: "month", dayOfMonth: 1, time: "06:00" },
      inputs: named("chair"),
      format: "pdf",
      editions: world.profile.languages,
      nextSend: world.at("2026-12-01T06:00:00"),
      lastSend: {
        at: world.at("2026-11-01T06:10:00"),
        recipients: 1,
        retried: { failedAt: world.at("2026-11-01T06:00:00"), reasonKey: "mail_service_no_answer" },
      },
    },
    {
      id: "sch_licences_expiring",
      reportId: "licences_expiring",
      titleKey: title("licences_expiring"),
      savedBy: world.officialRef("licensing"),
      scheduledBy: null,
      canRemove,
      officeIds: [],
      schedule: { every: "week", weekday: 1, time: "07:00" },
      inputs: named("licensing"),
      format: "csv",
      editions: [world.profile.languages[0]!],
      nextSend: world.at("2026-11-16T07:00:00"),
      lastSend: { at: world.at("2026-11-09T07:00:00"), recipients: 1 },
    },
    {
      id: "sch_inspections_week",
      reportId: "inspections_findings",
      titleKey: "inspections_this_week",
      savedBy: world.officialRef("inspector_b"),
      scheduledBy: null,
      canRemove,
      officeIds: [world.officeOf.b.id, world.officeOf.c.id],
      schedule: { every: "week", weekday: 7, time: "07:00" },
      inputs: named("inspector_b", "inspector_c"),
      format: "pdf",
      editions: [world.profile.languages[0]!],
      nextSend: world.at("2026-11-15T07:00:00"),
      lastSend: { at: world.at("2026-11-08T07:00:00"), recipients: 2 },
    },
  ];
  const edits = state.reportScheduleEdits ?? {};
  const sample: Plan[] = seeds
    .filter((r) => !state.reportSchedulesRemoved.includes(r.id))
    .map(({ inputs, ...r }) => {
      const edit = edits[r.id];
      const kept = edit?.recipients ?? inputs;
      return {
        inputs: kept,
        line: {
          ...r,
          ...(edit
            ? {
                schedule: edit.schedule,
                format: edit.format,
                editions: edit.editions,
                nextSend: world.at(nextSendLocal(edit.schedule)),
              }
            : {}),
          recipients: recipientsOut(world, kept),
          revision: revisionOf(state, `schedule:${r.id}`),
          can,
        },
      };
    });
  return [...sample, ...state.reportSchedules.map((r) => scheduleLine(world, official, r, state))];
}

const scheduled = (caller: Caller, state: FixtureState): ScheduledReport[] =>
  plansOf(caller, state).map((p) => p.line);

const pad = (n: number) => String(n).padStart(2, "0");

/** The first moment after the sample world's "now" a schedule sends at, as a local time. */
export function nextSendLocal(schedule: ReportSchedule): string {
  const now = new Date(`${LOCAL_NOW}Z`);
  const [h, m] = schedule.time.split(":").map(Number) as [number, number];
  const at = (d: Date) =>
    new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m));
  let next: Date;
  if (schedule.every === "month") {
    next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), schedule.dayOfMonth, h, m));
    if (next <= now)
      next = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, schedule.dayOfMonth, h, m),
      );
  } else {
    // `weekday`: 1 is Monday, 7 is Sunday; JavaScript counts Sunday as 0.
    const today = (now.getUTCDay() + 6) % 7;
    const ahead = (schedule.weekday - 1 - today + 7) % 7;
    next = at(new Date(now.getTime() + ahead * 86_400_000));
    if (next <= now) next = at(new Date(next.getTime() + 7 * 86_400_000));
  }
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}T${pad(next.getUTCHours())}:${pad(next.getUTCMinutes())}:00`;
}

/** A schedule's line with what became of its last send (the sample runs, or the first copy sent at once). */
function withDeliveries(rt: FixtureRuntime, line: ScheduledReport): ScheduledReport {
  const last = lastSendOf(rt, line.id);
  if (!last) return line;
  return {
    ...line,
    lastSend: line.lastSend
      ? { ...line.lastSend, deliveries: last.deliveries }
      : { at: last.at, recipients: last.recipients, deliveries: last.deliveries },
  };
}

function scheduleLine(
  world: Caller["world"],
  official: Caller["official"],
  stored: StoredReportSchedule,
  state: FixtureState,
): Plan {
  const edit = state.reportScheduleEdits?.[stored.id];
  const r = { ...stored, ...edit };
  const inputs: ReportRecipientInput[] =
    edit?.recipients ??
    stored.recipients ??
    (stored.recipientIds ?? []).map((id) => ({ kind: "official" as const, id }));
  return {
    inputs,
    line: {
      id: r.id,
      revision: revisionOf(state, `schedule:${r.id}`),
      reportId: r.reportId,
      titleKey: r.reportId,
      savedBy: null,
      scheduledBy: world.officialRef(r.by as OfficialKey),
      canRemove: official.can.exportReports,
      can: { edit: official.can.exportReports, sendNow: official.can.exportReports },
      officeIds: [],
      schedule: r.schedule,
      recipients: recipientsOut(world, inputs),
      format: r.format,
      editions: r.editions,
      nextSend: world.at(nextSendLocal(r.schedule)),
      lastSend: null,
    },
  };
}

/** A catalogue report, or the export of a screen (./surface-exports.ts, no card of its own). */
function exportSeedOf(reportId: string): ReportSeed | undefined {
  const surface = surfaceExportOf(reportId);
  return (
    REPORTS.find((r) => r.id === reportId) ?? (surface ? { ...surface, group: null } : undefined)
  );
}

function exportLine({ world }: Caller, e: StoredReportExport, id: string): ReportExport {
  const seed = exportSeedOf(e.reportId)!;
  return {
    id,
    at: world.at(e.at),
    by: world.officialRef(e.by as OfficialKey),
    reportId: seed.id,
    titleKey: seed.id,
    format: e.format,
    suppression:
      e.suppression !== undefined
        ? e.suppression
        : seed.childrenFigures
          ? (seed.suppression ?? { underFloor: 0, hidden: 0 })
          : null,
  };
}

const AGE_BANDS: readonly AgeBand[] = ["u8", "8_11", "12_15", "16_17"];

/**
 * Girls in the four smallest sports (board CcMinisterReport): the true numbers. The board gives
 * each sport's total and its age bands; the 12 to 15 band is what is left of the total.
 */
const SMALL_SPORTS: readonly { sport: SportKey; girls: readonly number[] }[] = (
  [
    ["athletics", 301, [52, 109, 36]],
    ["volleyball", 275, [31, 98, 34]],
    ["padel", 160, [22, 58, 19]],
    ["handball", 68, [9, 31, 4]],
  ] as const
).map(([sport, total, [u8, from8, from16]]) => ({
  sport,
  girls: [u8, from8, total - u8 - from8 - from16, from16],
}));

function ministerReport(caller: Caller, state: FixtureState): MinisterReport {
  const { world } = caller;
  const p = privacyFor(world.profile);
  const f = figuresOf(LEAVES);
  const cases = caseFigures(state, LEAVES);
  const visits = inspectionFigures(state, LEAVES);
  const sportRows = [
    ...TOP_SPORTS.map((sport) => ({ sport, n: f.sports[sport as keyof typeof f.sports] })),
    { sport: null, n: f.sports.rest },
  ];
  const sportCounts = p.line(sportRows.map((r) => r.n));
  const ageCounts = p.line(AGE_BANDS.map((a) => f.ages[a]));
  const [girls, boys] = p.line([f.girls, f.athletes - f.girls]) as [Count, Count];
  const swimming = sportCounts[TOP_SPORTS.indexOf("swimming")]!;
  const worst = OFFICES.map((o) => ({ o, n: officeFigures(o).correctiveOverdue })).sort(
    (x, y) => y.n - x.n,
  )[0]!;
  const trail = world.academy("trail");
  const karate = world.academy("karate");
  const small = p.table(SMALL_SPORTS.map((s) => s.girls));
  const hidden = small.flat().filter((c) => c.kind === "suppressed");
  const incidentTotal =
    f.incidents.injury + f.incidents.illness + f.incidents.behaviour + f.incidents.nearMiss;
  const safety = (n: number) => p.banded(n, true);
  const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
  return {
    reportId: "minister_monthly",
    month: MINISTER_MONTH,
    period: { from: "2026-10-14", to: "2026-11-13" },
    issuedOn: LOCAL_TODAY,
    workedOutAt: world.workedOutAt,
    editions: world.profile.languages,
    headline: {
      academies: f.academies,
      licensed: f.licensed,
      athletes: p.count(f.athletes),
      staffVerifiedPct: Math.round((f.staff.verified / f.staff.of) * 100),
      medianScore: f.median,
    },
    headlines: [
      {
        id: "brief_licences",
        kind: "licences_expiring",
        params: {
          count: f.expiringIn30Days,
          date: "2026-12-14",
          inReview: 1,
          notStarted: f.expiringIn30Days - 1,
          academyId: trail.id,
        },
      },
      {
        id: "brief_corrective",
        kind: "corrective_overdue_office",
        params: {
          officeId: world.officeOf[worst.o].id,
          count: worst.n,
          total: f.correctiveOverdue,
        },
      },
      // A count of children is said only when it may be shown.
      ...(swimming.kind === "value"
        ? [
            {
              id: "brief_growth",
              kind: "sport_growth" as const,
              params: { sport: "swimming", pct: 6, athletes: swimming.n, academies: 38 },
            },
          ]
        : []),
    ],
    bands: {
      meets: f.bands.meets,
      improving: f.bands.improving,
      below: f.bands.below,
      provisional: f.provisional,
      scored: f.scored,
      belowByGate: f.belowByGate,
    },
    bandsByOffice: OFFICES.map((o) => {
      const of = officeFigures(o);
      return {
        officeId: world.officeOf[o].id,
        meets: of.bands.meets,
        improving: of.bands.improving,
        below: of.bands.below,
        provisional: of.provisional,
        notScored: of.academies - of.scored - of.provisional,
        academies: of.academies,
      };
    }),
    expiring: {
      total: f.expiringIn30Days,
      buckets: (["2026-11-21", "2026-11-28", "2026-12-05", "2026-12-14"] as const).map((to, i) => ({
        to,
        count: f.expiringBuckets[i]!,
      })),
      nearest: {
        academy: world.academyRef("trail"),
        expires: trail.licence.validTo!,
        renewal: "in_review",
      },
    },
    licences: {
      licensed: f.licensed,
      withConditions: f.withConditions,
      expiringIn30Days: f.expiringIn30Days,
      lapsed: f.lapsed,
      pausedOrSuspended: f.pausedOrSuspended,
      applications: f.applicants,
      reportsThrough: { academorix: 41, portal: 151, import: 22 },
    },
    inspections: {
      thisMonth: visits.thisMonth,
      done: visits.done,
      today: visits.today,
      unannounced: visits.unannounced,
      openFindings: {
        total: f.findings.critical + f.findings.major + f.findings.minor,
        critical: f.findings.critical,
        major: f.findings.major,
        minor: f.findings.minor,
      },
      correctiveOverdue: {
        total: f.correctiveOverdue,
        byOffice: OFFICES.map((o) => ({
          officeId: world.officeOf[o].id,
          count: officeFigures(o).correctiveOverdue,
        })).sort((x, y) => y.count - x.count),
      },
      onIssueDay: allInspections(state)
        .filter((i) => i.date === LOCAL_TODAY)
        .map((i) => ({
          id: i.id,
          time: i.time,
          academy: world.academyRef(i.academy),
          kind: i.kind,
          inspector: world.officialRef(i.inspector),
          status: i.status,
          findings: i.findings,
        })),
    },
    participation: {
      bySport: sportRows.map((r, i) => ({
        sport: r.sport,
        ...(r.sport === null ? { moreSports: MORE_SPORTS } : {}),
        athletes: sportCounts[i]!,
        share: p.share(sportCounts[i]!, f.athletes),
      })),
      byAge: AGE_BANDS.map((band, i) => ({
        band,
        athletes: ageCounts[i]!,
        share: p.share(ageCounts[i]!, f.athletes),
      })),
      byGender: {
        girls,
        boys,
        girlsShare: p.share(girls, f.athletes),
        boysShare: p.share(boys, f.athletes),
      },
      girlsInSmallSports: {
        ageBands: AGE_BANDS,
        rows: SMALL_SPORTS.map((s, i) => ({
          sport: s.sport,
          cells: small[i]!,
          total: p.count(sum(s.girls)),
        })),
        // The totals are true: a hidden cell is never one that a total alone gives away.
        totals: AGE_BANDS.map((_, c) => p.count(sum(SMALL_SPORTS.map((s) => s.girls[c]!)))),
        total: p.count(sum(SMALL_SPORTS.flatMap((s) => s.girls))),
        hidden: {
          underFloor: hidden.filter((c) => c.kind === "suppressed" && c.reason === "floor").length,
          secondary: hidden.filter((c) => c.kind === "suppressed" && c.reason === "secondary")
            .length,
        },
      },
    },
    safety: {
      incidents: {
        total: safety(incidentTotal),
        injury: safety(f.incidents.injury),
        illness: safety(f.incidents.illness),
        behaviour: safety(f.incidents.behaviour),
        nearMiss: safety(f.incidents.nearMiss),
      },
      signedOffInTime: p.rate(f.incidents.signedOff, incidentTotal),
      sessionsWithinRatio: p.rate(f.ratio.within, f.ratio.sessions, 1),
      reportingAcademies: f.live.reportingAcademies,
      concernsRaised30Days: safety(f.concerns30Days),
      triagedOnTime: triageTimesShared(state) ? p.rate(f.triage.onTime, f.triage.of) : null,
      referrals: {
        made: safety(f.referrals),
        allWithinTime: triageTimesShared(state) ? true : null,
      },
      academiesWithLead: { withLead: f.withLead, of: f.academies },
      trainingCoveragePct: Math.round((f.trained / f.staff.of) * 100),
      emergencyAlerts: {
        count: safety(f.emergencyAlertsToday),
        on: LOCAL_TODAY,
        officeId: world.officeOf.a.id,
      },
    },
    cases: {
      open: cases.open,
      byStep: {
        notice: cases.notice,
        warning: cases.warning,
        fine_reference: cases.fineReference,
        measure: cases.measure,
      },
      measuresInForce: {
        total: cases.measure,
        pauses: Math.min(1, cases.measure),
        suspensions: Math.max(0, cases.measure - 1),
      },
      appeals: {
        count: cases.appeals,
        featured: cases.appeals
          ? { academy: world.academyRef("karate"), decisionDue: "2026-12-06" }
          : null,
      },
      onRegister:
        karate.licence.status === "paused" && karate.licence.date
          ? {
              academy: world.academyRef("karate"),
              pausedUntil: karate.licence.date,
              standardKey: "people.background_check",
              appealInProgress: cases.appeals > 0,
            }
          : null,
    },
    nextMonth: {
      pack: {
        version: "4",
        inForceFrom: "2027-02-01",
        graceDays: 60,
        changeKey: "safeguarding_training_yearly",
        academiesAffected: 38,
      },
      licences: {
        expiring: f.expiringIn30Days,
        by: "2026-12-14",
        inReview: 1,
        notStarted: f.expiringIn30Days - 1,
      },
      inspections: { month: "2026-12", planned: 21, followUps: 6 },
    },
    preparedBy: world.officialRef("analyst"),
    checkedBy: world.officialRef("licensing"),
    footer: {
      aggregatedOnly: true,
      noChildNamed: true,
      floor: Math.max(6, world.profile.minCount),
      sampleData: true,
    },
  };
}

/** Why a schedule's input is refused, field by field (`recipients.<index>` names one recipient). */
function checkSchedule(
  world: World,
  seed: ReportSeed,
  input: {
    schedule: ReportSchedule;
    recipients: readonly ReportRecipientInput[];
    format: ReportFormat;
    editions: readonly string[];
  },
): StoredScheduleEdit {
  const problems: { field: string; message: string }[] = [];
  const bad = (field: string, message: string) => problems.push({ field, message });
  const { schedule } = input;
  const clockOk = typeof schedule?.time === "string" && CLOCK.test(schedule.time);
  if (!schedule || (schedule.every !== "month" && schedule.every !== "week"))
    bad("schedule", "Choose how often.");
  else if (!clockOk) bad("schedule", "Choose a time of day.");
  else if (
    schedule.every === "month" &&
    !(
      Number.isInteger(schedule.dayOfMonth) &&
      schedule.dayOfMonth >= 1 &&
      schedule.dayOfMonth <= 28
    )
  )
    bad("schedule", "Choose a day from 1 to 28.");
  else if (
    schedule.every === "week" &&
    !(Number.isInteger(schedule.weekday) && schedule.weekday >= 1 && schedule.weekday <= 7)
  )
    bad("schedule", "Choose a weekday.");
  if (!seed.formats.includes(input.format)) bad("format", seed.formats.join(", "));

  // Recipients: the same one twice is one; each kind is checked on its own and named by its place.
  const given = Array.isArray(input.recipients) ? input.recipients : [];
  const seen = new Set<string>();
  const recipients: ReportRecipientInput[] = [];
  const domains = world.def.access.emailDomains;
  given.forEach((r, i) => {
    const at = `recipients.${i}`;
    if (r?.kind === "official") {
      const o = world.officials.find((x) => x.id === r.id);
      if (!o || !mayOpen(o, seed)) return bad(at, "Someone listed cannot open this report.");
    } else if (r?.kind === "role") {
      if (!officialsOfRole(world, r.role, seed).length)
        return bad(at, "Nobody with this role can open this report.");
    } else if (r?.kind === "address") {
      const address = String(r.address ?? "")
        .trim()
        .toLowerCase();
      const [local = "", domain = "", ...more] = address.split("@");
      if (!local || !domain || more.length || /\s/.test(address) || address.length > 254)
        return bad(at, "Write an address like name@domain.");
      if (!domains.includes(domain)) return bad(at, "This address is not at an allowed domain.");
      // A mailbox is shared and named for what it is: never for a person (words never hold one).
      if (holdsAPerson(local)) return bad(at, "An address never names a person.");
      if (seed.safeguardingOnly) return bad(at, "A shared mailbox cannot receive this report.");
      r = { kind: "address", address };
    } else return bad(at, "Choose who receives it.");
    const key = recipientKey(r);
    if (seen.has(key)) return;
    seen.add(key);
    recipients.push(r);
  });
  if (!given.length) bad("recipients", "Choose who receives it.");
  else if (recipients.length > MAX_RECIPIENTS)
    bad("recipients", `At most ${MAX_RECIPIENTS} recipients.`);

  const editions = [...new Set(input.editions ?? [])];
  if (!editions.length || editions.some((e) => !world.profile.languages.includes(e)))
    bad("editions", "Choose a language the authority works in.");
  if (problems.length)
    throw new ApiError("invalid_argument", "Check the highlighted fields.", problems);
  return { schedule, recipients, format: input.format, editions };
}

/** Refuses a schedule that is the same as another one (`except` is the one being changed). */
function throwIfScheduled(
  caller: Caller,
  state: FixtureState,
  reportId: string,
  clean: StoredScheduleEdit,
  except: string | undefined,
): void {
  const wanted = clean.recipients.map(recipientKey).sort().join();
  const same = plansOf(caller, state).find(
    (p) =>
      p.line.id !== except &&
      p.line.reportId === reportId &&
      p.line.format === clean.format &&
      JSON.stringify(p.line.schedule) === JSON.stringify(clean.schedule) &&
      p.inputs.map(recipientKey).sort().join() === wanted,
  );
  if (same)
    throw new ApiError(
      "failed_precondition",
      "This report is already scheduled the same way.",
      [],
      "already_scheduled",
    );
}

export function reportsFixture(rt: FixtureRuntime): ReportsApi {
  const seedOf = (caller: Caller, reportId: string): ReportSeed => {
    const seed = REPORTS.find((r) => r.id === reportId);
    if (!seed) throw notFound();
    return seed;
  };
  return {
    listReports: () =>
      rt.read("listReports", () => {
        const caller = rt.caller("reports");
        const cards = REPORTS.map((r) => card(caller, r, rt.state));
        const inGroups = cards.filter((c) => c.group !== null);
        const all = scheduled(caller, rt.state).map((line) => withDeliveries(rt, line));
        return {
          groups: GROUPS.map((group) => ({
            group,
            reports: inGroups.filter((c) => c.group === group),
          })),
          composed: cards.filter((c) => c.group === null),
          scheduled: all,
          counts: {
            reports: inGroups.length,
            starred: cards.filter((c) => c.starred).length,
            scheduled: all.length,
            exportsThisMonth: EXPORTS_THIS_MONTH + rt.state.reportExports.length,
          },
          canExport: caller.official.can.exportReports,
        };
      }),

    getReport: ({ reportId, scope }) =>
      rt.read("getReport", () => {
        const caller = rt.caller("reports");
        const seed = seedOf(caller, reportId);
        if (seed.safeguardingOnly && !caller.official.can.viewSafeguardingByAcademy)
          throw new ApiError("permission_denied", "This report is for the safeguarding lead.");
        if (scope !== undefined && !REPORT_EXPORT_FILTERS[reportId]?.includes("scope"))
          throw new ApiError(
            "invalid_argument",
            "This report cannot be narrowed to a place.",
            [{ field: "scope", message: "This report takes no scope." }],
            "unknown_filter",
          );
        const doc = reportDocument(
          caller,
          rt.state,
          reportId,
          seed,
          scope === undefined ? undefined : rt.leavesFor(caller, scope),
        );
        // The minister's report has its own call; any other id without a body is unknown here.
        if (!doc) throw notFound();
        return doc;
      }),

    getReportScheduleOptions: () =>
      rt.read("getReportScheduleOptions", () => {
        const caller = rt.caller("reports");
        const { world, official } = caller;
        if (!official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot schedule reports.");
        const reports = REPORTS.filter(
          (r) => !r.safeguardingOnly || official.can.viewSafeguardingByAcademy,
        ).map((r) => ({
          id: r.id,
          titleKey: r.id,
          formats: r.formats,
          childrenFigures: r.childrenFigures,
        }));
        const readers = world.officials.filter((o) => o.can.sections.includes("reports"));
        const roles = [...new Set(readers.map((o) => o.role))].map((role) => ({
          role,
          officials: readers.filter((o) => o.role === role).length,
        }));
        return {
          reports,
          recipients: readers.map((o) => world.officialRef(o.key)),
          roles,
          addressDomains: world.def.access.emailDomains,
          editions: world.profile.languages,
          timeZone: world.profile.timeZone,
          maxRecipients: MAX_RECIPIENTS,
        };
      }),

    scheduleReport: (input) =>
      rt.write("scheduleReport", input.idempotencyKey, () => {
        const caller = rt.caller("reports");
        const { world, official } = caller;
        if (!official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot schedule reports.");
        if (!input.reportId)
          throw new ApiError("invalid_argument", "Choose a report.", [
            { field: "reportId", message: "Choose a report." },
          ]);
        const seed = seedOf(caller, input.reportId);
        if (seed.safeguardingOnly && !official.can.viewSafeguardingByAcademy)
          throw new ApiError("permission_denied", "This report is for the safeguarding lead.");

        const clean = checkSchedule(world, seed, input);
        throwIfScheduled(caller, rt.state, input.reportId, clean, undefined);

        const serial =
          1 +
          Math.max(
            0,
            ...rt.state.reportSchedules.map((r) => Number(r.id.replace("sch_demo_", "")) || 0),
          );
        const stored: StoredReportSchedule = {
          id: `sch_demo_${serial}`,
          reportId: input.reportId,
          schedule: clean.schedule,
          recipients: clean.recipients,
          format: clean.format,
          editions: clean.editions,
          by: official.key,
          at: LOCAL_NOW,
        };
        rt.state.reportSchedules = [...rt.state.reportSchedules, stored];
        // The first copy at once, when asked: a run with a delivery per recipient.
        if (input.sendNow)
          startRun(
            rt,
            caller,
            stored.id,
            input.reportId,
            clean.format,
            runRecipientsOf(world, clean.recipients, seed),
          );
        const line = scheduled(caller, rt.state).find((r) => r.id === stored.id)!;
        return withDeliveries(rt, line);
      }),

    updateReportSchedule: ({ scheduleId, revision, idempotencyKey, ...input }) =>
      rt.write("updateReportSchedule", idempotencyKey, () => {
        const caller = rt.caller("reports");
        const { world, official } = caller;
        if (!official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot change schedules.");
        const now = plansOf(caller, rt.state).find((p) => p.line.id === scheduleId);
        if (!now) throw notFound();
        const seed = seedOf(caller, now.line.reportId);
        if (seed.safeguardingOnly && !official.can.viewSafeguardingByAcademy)
          throw new ApiError("permission_denied", "This report is for the safeguarding lead.");
        checkRevision(rt.state, `schedule:${scheduleId}`, revision);

        const clean = checkSchedule(world, seed, input);
        throwIfScheduled(caller, rt.state, now.line.reportId, clean, scheduleId);

        const same =
          JSON.stringify(now.line.schedule) === JSON.stringify(clean.schedule) &&
          now.line.format === clean.format &&
          JSON.stringify(now.line.editions) === JSON.stringify(clean.editions) &&
          now.inputs.map(recipientKey).join() === clean.recipients.map(recipientKey).join();
        if (!same) {
          rt.state.reportScheduleEdits = {
            ...rt.state.reportScheduleEdits,
            [scheduleId]: clean,
          };
          bumpRevision(rt.state, `schedule:${scheduleId}`);
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "decision",
            what: { key: "changed_report_schedule", params: { report: now.line.reportId } },
            academy: "all",
          });
        }
        const line = scheduled(caller, rt.state).find((r) => r.id === scheduleId)!;
        return withDeliveries(rt, line);
      }),

    sendReportNow: ({ scheduleId, idempotencyKey }) =>
      rt.write("sendReportNow", idempotencyKey, () => {
        const caller = rt.caller("reports");
        const { world, official } = caller;
        if (!official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot send schedules.");
        const now = plansOf(caller, rt.state).find((p) => p.line.id === scheduleId);
        if (!now) throw notFound();
        const seed = seedOf(caller, now.line.reportId);
        if (seed.safeguardingOnly && !official.can.viewSafeguardingByAcademy)
          throw new ApiError("permission_denied", "This report is for the safeguarding lead.");
        const to = runRecipientsOf(world, now.inputs, seed);
        if (!to.length)
          throw new ApiError(
            "failed_precondition",
            "Nobody receives this schedule now.",
            [],
            "no_recipients",
          );
        return startRun(rt, caller, scheduleId, now.line.reportId, now.line.format, to);
      }),

    removeReportSchedule: ({ scheduleId, idempotencyKey }) =>
      rt.write("removeReportSchedule", idempotencyKey, () => {
        const caller = rt.caller("reports");
        if (!caller.official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot change schedules.");
        const own = rt.state.reportSchedules.some((r) => r.id === scheduleId);
        const known = scheduled(caller, rt.state).some((r) => r.id === scheduleId);
        if (!known) throw notFound();
        if (own)
          rt.state.reportSchedules = rt.state.reportSchedules.filter((r) => r.id !== scheduleId);
        else rt.state.reportSchedulesRemoved = [...rt.state.reportSchedulesRemoved, scheduleId];
        // What was changed on it goes with it, so an id is never reused with another's edits.
        const { [scheduleId]: _edit, ...kept } = rt.state.reportScheduleEdits ?? {};
        rt.state.reportScheduleEdits = kept;
        return { scheduleId };
      }),

    getMinisterReport: (query = {}) =>
      rt.read("getMinisterReport", () => {
        const caller = rt.caller("reports");
        // The report is the whole jurisdiction's: an official who sees a part of it has none.
        if (!caller.official.all) throw notFound();
        if (query.month !== undefined && query.month !== MINISTER_MONTH) throw notFound();
        return ministerReport(caller, rt.state);
      }),

    recordReportExport: ({ reportId, format, idempotencyKey }) =>
      rt.write("recordReportExport", idempotencyKey, () => {
        const caller = rt.caller("reports");
        if (!caller.official.can.exportReports)
          throw new ApiError("permission_denied", "Your role cannot export reports.");
        const seed = exportSeedOf(reportId);
        if (!seed) throw notFound();
        if (seed.safeguardingOnly && !caller.official.can.viewSafeguardingByAcademy)
          throw new ApiError("permission_denied", "This report is for the safeguarding lead.");
        if (!seed.formats.includes(format))
          throw new ApiError("invalid_argument", "This report is not made in that format.", [
            { field: "format", message: seed.formats.join(", ") },
          ]);
        // What suppression does to the file: counted on the report as the caller sees it.
        const doc = reportDocument(caller, rt.state, reportId, seed);
        const stored: StoredReportExport = {
          reportId,
          format,
          by: caller.official.key,
          at: LOCAL_NOW,
          ...(doc ? { suppression: doc.suppression } : {}),
        };
        rt.state.reportExports = [...rt.state.reportExports, stored];
        // An export is also a line of the audit log: who, what, when and what it holds.
        const exportLines = adminOf(rt).auditLog.filter((l) => l.kind === "export").length;
        const surface = surfaceExportOf(reportId);
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "export",
          what: {
            key: "exported_report",
            params: { report: reportId, format: format.toUpperCase() },
          },
          detail: {
            key: surface?.countsAndTimesOnly
              ? "export_counts_and_times"
              : seed.childrenFigures
                ? "export_small_cells_cut"
                : "export_no_children",
          },
          academy: "all",
          reference: `EXP-2026-${String(221 + exportLines).padStart(4, "0")}`,
        });
        return exportLine(caller, stored, `exp_demo_${rt.state.reportExports.length}`);
      }),

    listReportExports: ({ cursor, limit = 25, reportIds } = {}) =>
      rt.read("listReportExports", () => {
        const caller = rt.caller("reports");
        if (limit < 1 || limit > 100)
          throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
            { field: "limit", message: "1 to 100" },
          ]);
        const demo = rt.state.reportExports
          .map((e, i) => ({
            ...exportLine(caller, e, `exp_demo_${i + 1}`),
            ...exportLineFields(rt, e.jobId),
          }))
          .reverse();
        const all = [
          ...demo,
          ...EXPORT_SEEDS.map((e, i) => exportLine(caller, e, `exp_${i + 1}`)),
        ].filter((e) => !reportIds || reportIds.includes(e.reportId));
        const start = decodeCursor(cursor, all.length);
        return {
          items: all.slice(start, start + limit),
          nextCursor: start + limit < all.length ? encodeCursor(start + limit) : undefined,
          total: all.length,
          thisMonth: EXPORTS_THIS_MONTH + demo.length,
          keptYears: KEPT_YEARS,
        };
      }),

    setReportStarred: ({ reportId, starred, idempotencyKey }) =>
      rt.write("setReportStarred", idempotencyKey, () => {
        const caller = rt.caller("reports");
        seedOf(caller, reportId);
        const id = caller.official.id;
        rt.state.reportStars = {
          ...rt.state.reportStars,
          [id]: { ...rt.state.reportStars[id], [reportId]: Boolean(starred) },
        };
        return { reportId, starred: Boolean(starred) };
      }),
  };
}
