import type { FindingSeverity, TextRef } from "../contracts/common";
import type {
  ChecklistAnswer,
  ChecklistItem,
  ChecklistSectionKey,
  CorrectiveActionDetail,
  CorrectiveActionRow,
  CorrectiveActionsView,
  CorrectiveEntry,
  CorrectiveStatus,
  FieldApi,
  FieldDevice,
  InspectorDeviceKey,
  InspectorHome,
  OutboxEntry,
  RouteLeg,
  RouteStop,
  RouteView,
  VisitChecklist,
  VisitFinding,
} from "../contracts/field";
import { ApiError } from "../core/errors";
import { sha256Hex } from "../core/sha256";
import { decodeCursor, encodeCursor } from "./paging";
import { bumpRevision } from "./revisions";
import { attachFiles, claimFile, fileRef, officialUploader } from "./files";
import { filesOf } from "./files-data";
import { refuseAPerson } from "./academy-notes";
import {
  ACADEMY_KEYS,
  LEAF_OFFICE,
  LEAVES,
  LOCAL_NOW,
  LOCAL_TODAY,
  OFFICES,
  type AcademyKey,
  type LeafSlot,
} from "./base";
import { PACK } from "./academies-data";
import { caseIdOf, casesOfAcademy } from "./cases";
import {
  answerOf,
  CORRECTIVE_SPLIT,
  correctiveActions,
  DEVICE_DOCUMENTS,
  DEVICE_DOWNLOADED_AT,
  fieldVisit,
  PERSON_IN_PHOTO,
  REPLY_DAYS,
  reportSent,
  SEVERITY_RULES,
  visitItems,
  type CorrectiveStanding,
  type StoredCorrectiveEvent,
  type StoredFieldVisit,
} from "./field-data";
import { figuresOf } from "./figures";
import { inspectionRow, visibleInspections } from "./inspections";
import {
  allInspections,
  hiddenUntilArrival,
  inspectionLeaf,
  type InspectionRecord,
} from "./inspections-data";
import { privacyFor } from "./privacy";
import { notesOf, pendingNotes, sendNotes } from "./quicknote-data";
import { addDays, notFound } from "./reach";
import type { Caller, FixtureRuntime } from "./runtime";

/*
 * INSPECTIONS in the field, on sample data: the day's routes, the visit's checklist, findings,
 * closing a visit and the corrective actions that follow. Every call starts from the caller's
 * reach; a visit or an action outside it answers `not_found`.
 */

const NOW_TIME = LOCAL_NOW.slice(11, 16);
/** Hex to base64url, for the demo's device key. */
function hexToBase64Url(hex: string): string {
  const bytes = hex.match(/../g)!.map((h) => Number.parseInt(h, 16));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
const SEVERITIES = ["critical", "major", "minor"] as const;
const ANSWERS: readonly ChecklistAnswer[] = ["met", "not_met", "not_seen", "not_applicable"];
const SECTIONS: readonly ChecklistSectionKey[] = [
  "open_findings",
  "licensing",
  "people",
  "safeguarding",
  "health_safety",
  "facilities",
];

function check(condition: boolean, field: string, message: string) {
  if (!condition) throw new ApiError("invalid_argument", message, [{ field, message }]);
}
const precondition = (reason: string, message: string) =>
  new ApiError("failed_precondition", message, [], reason);
const isDate = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/* ------------------------------------------------------------------------- routes */

/** The sample day's route, as the board draws it. */
const ROUTE_NOTES: Record<
  string,
  {
    leg?: Omit<RouteLeg, "officeId">;
    moved?: { from: string; agreedOn: string };
    approximate?: true;
    endedAt?: string;
    toldOn?: string;
    noticeWorkingDays?: number;
  }
> = {
  ins_today_1: { endedAt: "10:00" },
  ins_today_2: {
    leg: { minutes: 55, via: "direct", from: "10:00", to: "10:55" },
    approximate: true,
    endedAt: "12:30",
  },
  ins_today_3: {
    leg: { minutes: 75, via: "office", to: "15:05" },
    moved: { from: "14:00", agreedOn: "2026-11-13" },
    toldOn: "2026-11-12",
    noticeWorkingDays: 2,
  },
  ins_today_4: { leg: { minutes: 25, via: "office", from: "17:05" } },
};
const TRAVEL_AS_OF = "16:35";

/** Minutes by road between two places the fixture has no travel time for: a plain estimate. */
function estimate(a: readonly [number, number], b: readonly [number, number]): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const x = rad(b[0] - a[0]) * Math.cos(rad((a[1] + b[1]) / 2));
  const y = rad(b[1] - a[1]);
  const km = Math.sqrt(x * x + y * y) * 6371;
  return Math.max(5, Math.round(((km / 40) * 60 + 10) / 5) * 5);
}

function stops(caller: Caller, rt: FixtureRuntime, visits: readonly InspectionRecord[]) {
  const { world, official } = caller;
  const all = allInspections(rt.state);
  return visits.map((i, n): RouteStop => {
    const note = ROUTE_NOTES[i.id];
    const v = fieldVisit(rt.state, i);
    const items = visitItems(i);
    const row = inspectionRow(world, i, all);
    const previous = visits[n - 1];
    const office = official.officeIds[0] ?? row.officeId;
    const leg: RouteLeg | undefined = note?.leg
      ? { ...note.leg, officeId: note.leg.via === "office" ? row.officeId || office : undefined }
      : previous
        ? {
            minutes: estimate(
              world.academy(previous.academy).branches[previous.branch]!.at,
              row.branch.at,
            ),
            via: "direct",
          }
        : undefined;
    return {
      order: n + 1,
      inspection: note?.approximate
        ? { ...row, branch: { ...row.branch, at: world.areaOf[inspectionLeaf(i)].centre } }
        : row,
      startedAt: v.startedAt,
      endedAt: v.closed && !v.closed.pending ? v.closed.at : undefined,
      checklist: { items: items.length, fromRecords: items.filter((x) => x.onFile).length },
      placeApproximate: Boolean(note?.approximate),
      moved: note?.moved,
      legBefore: leg,
      canOpenChecklist: true,
    };
  });
}

/* ------------------------------------------------------------------------- checklist */

const PHONE_ENDS: Partial<Record<AcademyKey, string>> = { ace_tennis: "42", elite: "17" };

/** What an on-site answer of the sample world rests on. */
const EVIDENCE: Record<string, Record<string, "counted" | "record_at_head_office">> = {
  ins_today_3: { ratio_on_site: "counted", emergency_drill: "record_at_head_office" },
};
const ASKS: Record<string, Record<string, TextRef>> = {
  ins_today_3: {
    emergency_drill: { key: "send_drill_record", params: { date: "2026-03-12" } },
    lead_met_on_site: { key: "lead_away" },
  },
};
const COUNTED = { coaches: 2, athletes: 14 };

function pendingOf(v: StoredFieldVisit | undefined) {
  if (!v) return { answers: 0, photos: 0, findings: 0, report: 0 };
  const answers = Object.values(v.answers).filter((a) => a.pending);
  return {
    answers: answers.length,
    photos:
      answers.reduce((n, a) => n + (a.photos?.length ?? 0), 0) +
      v.findings.filter((f) => f.pending).reduce((n, f) => n + f.photos.length, 0),
    findings: v.findings.filter((f) => f.pending).length,
    report: v.closed?.pending ? 1 : 0,
  };
}

export function device(caller: Caller, rt: FixtureRuntime, of?: InspectionRecord): FieldDevice {
  const { official } = caller;
  const mine = allInspections(rt.state).filter((i) => i.inspector === official.key);
  const today = mine.filter((i) => i.date === (of?.date ?? LOCAL_TODAY));
  const pending = mine
    .map((i) => pendingOf(rt.state.fieldVisits[i.id]))
    .reduce((n, p) => n + p.answers + p.findings + p.report, 0);
  const waiting = pending + pendingNotes(rt.state, official.key);
  const subject = of ?? today.find((i) => i.status === "on_site") ?? today[0];
  const items = subject ? visitItems(subject) : [];
  return {
    offline: Boolean(rt.state.fieldOffline[official.id]),
    pending: waiting,
    downloadedAt: DEVICE_DOWNLOADED_AT,
    visits: today.length,
    items: items.length,
    openFindings: items.filter((i) => i.recheck).length,
    documents: DEVICE_DOCUMENTS,
  };
}

function findingsOf(i: InspectionRecord, v: StoredFieldVisit): VisitFinding[] {
  const items = visitItems(i);
  return v.findings.flatMap((f) => {
    const it = items.find((x) => x.id === f.itemId);
    if (!it) return [];
    return [
      {
        id: f.id,
        itemId: f.itemId,
        textKey: it.key,
        severity: f.severity,
        what: f.what,
        replyBy: addDays(LOCAL_TODAY, REPLY_DAYS[f.severity]),
        standardKey: it.standard,
        photos: f.photos,
        ...(f.photoFileIds?.length ? { photoFileIds: f.photoFileIds } : {}),
        pending: Boolean(f.pending),
        correctiveActionId: reportSent(v) ? `ca_${f.id}` : undefined,
      },
    ];
  });
}

function checklist(caller: Caller, rt: FixtureRuntime, i: InspectionRecord): VisitChecklist {
  const { world, official } = caller;
  const a = world.academy(i.academy);
  const v = fieldVisit(rt.state, i);
  const items = visitItems(i);
  const p = privacyFor(world.profile);
  const owner = world.def.owners[i.academy];
  const note = ROUTE_NOTES[i.id];
  const canAnswer = official.can.conductInspections && i.inspector === official.key;

  const view = items.map((it): ChecklistItem => {
    const stored = v.answers[it.id];
    const answer = answerOf(v, it);
    const kind = EVIDENCE[i.id]?.[it.key];
    const athletes = p.count(COUNTED.athletes);
    const evidence: TextRef | undefined = it.recheck
      ? undefined
      : it.onFile
        ? { key: "on_file" }
        : kind === "counted"
          ? athletes.kind === "value"
            ? { key: "counted_on_site", params: { coaches: COUNTED.coaches, athletes: athletes.n } }
            : { key: "counted_on_site_hidden", params: { coaches: COUNTED.coaches } }
          : kind
            ? { key: kind }
            : answer && answer !== "not_seen"
              ? { key: "seen_on_site" }
              : undefined;
    return {
      id: it.id,
      textKey: it.key,
      source: it.onFile ? "on_file" : "on_site",
      fromRecords: it.onFile,
      evidence,
      ask: answer === "not_seen" ? ASKS[i.id]?.[it.key] : undefined,
      answer,
      note: stored?.note,
      photos: stored?.photos ?? [],
      ...(stored?.photoFileIds?.length ? { photoFileIds: stored.photoFileIds } : {}),
      recheck: it.recheck
        ? {
            severity: it.recheck.severity,
            raisedOn: it.recheck.raisedOn,
            replyBy: it.recheck.replyBy,
            reply:
              it.recheck.repliedOn && it.recheck.reply
                ? { on: it.recheck.repliedOn, text: it.recheck.reply }
                : undefined,
            correctiveActionId: it.recheck.id,
          }
        : undefined,
      findingId: v.findings.find((f) => f.itemId === it.id)?.id,
      pending: Boolean(stored?.pending),
    };
  });

  const counts = { met: 0, not_met: 0, not_seen: 0, not_applicable: 0 };
  for (const it of view) if (it.answer) counts[it.answer] += 1;
  const started = Boolean(v.startedAt);
  return {
    inspection: inspectionRow(
      world,
      // The visit as it stands now: a write that just started or closed it changed its status.
      allInspections(rt.state).find((x) => x.id === i.id) ?? i,
      allInspections(rt.state),
    ),
    academy: {
      licence: { number: a.licence.number, status: a.licence.status, validTo: a.licence.validTo },
      band: a.band,
      score: a.score,
    },
    contact: owner
      ? {
          name: owner.name,
          initials: owner.initials,
          picture: world.pictureOf(owner.name),
          role: "owner",
          phone: `${world.def.ownerPhonePrefix}${
            PHONE_ENDS[i.academy] ?? String(20 + ACADEMY_KEYS.indexOf(i.academy))
          }`,
        }
      : null,
    state: v.closed ? "closed" : started ? "in_progress" : "not_started",
    startedAt: v.startedAt,
    moved: note?.moved,
    academyToldOn: i.noticeToAcademy ? note?.toldOn : undefined,
    noticeWorkingDays: i.noticeToAcademy ? note?.noticeWorkingDays : undefined,
    packVersion: PACK.version,
    sections: SECTIONS.map((key) => ({
      key,
      items: view.filter((_, n) => items[n]!.section === key),
    })).filter((s) => s.items.length > 0),
    totals: {
      items: view.length,
      answered: view.filter((x) => x.answer !== null).length,
      fromRecords: view.filter((x) => x.fromRecords).length,
      openFindings: view.filter((x) => x.recheck).length,
    },
    findings: findingsOf(i, v),
    severityRules: SEVERITY_RULES,
    device: device(caller, rt, i),
    canAnswer,
    startBlocked: canAnswer && !started && i.date !== LOCAL_TODAY ? "not_today" : undefined,
    report: v.closed
      ? {
          closedAt: v.closed.at,
          counts,
          closes: view.filter((x) => x.recheck && x.answer === "met").map((x) => x.id),
          signature: v.closed.signature,
          representativeNote: v.closed.note,
          pending: Boolean(v.closed.pending),
        }
      : undefined,
  };
}

/* ------------------------------------------------------------------------- corrective */

const STATUS_ORDER: Record<CorrectiveStatus, number> = {
  overdue: 0,
  replied: 1,
  waiting: 2,
  accepted: 3,
};

function actionsIn(caller: Caller, rt: FixtureRuntime, leaves: readonly LeafSlot[]) {
  // On an authority's first day no visit has been made, so nothing was found yet.
  if (rt.state.shows.firstRun) return [];
  return correctiveActions(rt.state, allInspections(rt.state))
    .filter((a) => leaves.includes(caller.world.academy(a.academy).leaf))
    .sort(
      (x, y) =>
        STATUS_ORDER[x.status] - STATUS_ORDER[y.status] ||
        SEVERITIES.indexOf(x.severity) - SEVERITIES.indexOf(y.severity) ||
        y.raisedOn.localeCompare(x.raisedOn) ||
        x.serial.localeCompare(y.serial),
    );
}

function actionRow({ world, official }: Caller, a: CorrectiveStanding): CorrectiveActionRow {
  const academy = world.academy(a.academy);
  return {
    id: a.id,
    number: `${world.def.refs.corrective}-${a.serial}`,
    title: { key: a.title },
    academy: { id: academy.id, name: academy.name },
    officeId: academy.officeId,
    severity: a.severity,
    raisedOn: a.raisedOn,
    replyBy: a.replyBy,
    status: a.status,
    overdueDays: a.status === "overdue" ? daysBetween(a.replyBy, LOCAL_TODAY) : undefined,
    inspector: world.officialRef(a.inspector),
    canDecide: official.can.reviewCorrectiveActions,
  };
}

/** The head's figures of a set of areas: the sample world's, moved by what the demo did. */
function correctiveSummary(
  leaves: readonly LeafSlot[],
  named: readonly CorrectiveStanding[],
): CorrectiveActionsView["summary"] {
  const f = figuresOf(leaves);
  let replied = 0;
  let accepted = 0;
  for (const o of OFFICES) {
    const own = LEAVES.filter((l) => LEAF_OFFICE[l] === o);
    const share = own.filter((l) => leaves.includes(l)).length / own.length;
    replied += Math.round(CORRECTIVE_SPLIT[o].replied * share);
    accepted += Math.round(CORRECTIVE_SPLIT[o].accepted * share);
  }
  const bySeverity: Record<FindingSeverity, number> = {
    critical: f.findings.critical,
    major: f.findings.major,
    minor: f.findings.minor,
  };
  const open = bySeverity.critical + bySeverity.major + bySeverity.minor;
  const bucket = {
    overdue: f.correctiveOverdue,
    replied,
    waiting: Math.max(0, open - f.correctiveOverdue - replied),
  };
  for (const a of named) {
    if (a.seedStatus) {
      bucket[a.seedStatus] -= 1;
      bySeverity[a.severity] -= 1;
    }
    if (a.status === "accepted") accepted += 1;
    else {
      bucket[a.status] += 1;
      bySeverity[a.severity] += 1;
    }
  }
  return {
    open: bySeverity.critical + bySeverity.major + bySeverity.minor,
    bySeverity,
    waiting: bucket.waiting,
    replied: bucket.replied,
    overdue: bucket.overdue,
    acceptedThisMonth: accepted,
  };
}

/** The sample world's own story of one action (the board's drawer). */
function story(caller: Caller, a: CorrectiveStanding): CorrectiveEntry[] {
  const { world } = caller;
  if (a.id !== "ca_falcons_ratio") return [];
  const inspector = world.officialRef(a.inspector);
  return [
    {
      id: "reply",
      kind: "reply",
      on: "2026-11-03",
      time: "18:20",
      text: { key: "reply_assistant_coach", params: { date: "2026-11-10" } },
      attachments: [
        { name: { key: "attachment_register", params: { date: "2026-11-03" } }, state: "blocked" },
      ],
    },
    {
      id: "asked",
      kind: "asked_again",
      on: "2026-11-04",
      time: "09:10",
      by: inspector,
      text: { key: "ask_count_not_register", params: { date: "2026-11-10" } },
    },
    {
      id: "overdue",
      kind: "overdue_alert",
      on: "2026-11-07",
      text: { key: "no_reply_by", params: { date: a.replyBy } },
    },
    {
      id: "figure",
      kind: "figure",
      on: "2026-11-10",
      text: { key: "below_ratio_week", params: { part: 4, total: 31 } },
    },
    {
      id: "visit",
      kind: "visit_planned",
      on: LOCAL_TODAY,
      time: "17:30",
      by: inspector,
      text: { key: "recheck_on_site" },
      inspectionId: "ins_today_4",
      hiddenFromAcademy: true,
    },
  ];
}

function actionDetail(
  caller: Caller,
  rt: FixtureRuntime,
  a: CorrectiveStanding,
): CorrectiveActionDetail {
  const { world, official } = caller;
  const academy = world.academy(a.academy);
  const p = privacyFor(world.profile);
  const cases = casesOfAcademy(caller, a.academy, rt.state);
  const caseRef = (serial: string | undefined) => {
    const c = cases.find((x) => x.seed.serial === serial);
    return c ? caseIdOf(world, c.seed) : undefined;
  };
  // A visit an official may not know of yet is not named.
  const visible = (id: string | undefined) => {
    const visit = id ? allInspections(rt.state).find((i) => i.id === id) : undefined;
    if (!visit) return undefined;
    return hiddenUntilArrival(visit) && !official.can.planInspections ? undefined : visit.id;
  };
  const fromCase = caseRef(a.fromCase);
  const own = story(caller, a);
  const event = (e: StoredCorrectiveEvent, n: number): CorrectiveEntry =>
    // The academy's reply, written on its side of the demo: its words and what kind of files.
    e.kind === "academy_reply" || !e.by
      ? {
          id: `event_${n}`,
          kind: "reply",
          on: e.on,
          time: e.time,
          message: e.message,
          attachments: e.files?.map((f) => ({
            name: { key: f.kind === "photo" ? "attachment_photo" : "attachment_document" },
            state: "kept" as const,
          })),
        }
      : {
          id: `event_${n}`,
          kind: e.kind,
          on: e.on,
          time: e.time,
          by: world.officialRef(e.by),
          message: e.message,
          caseId: caseRef(e.caseSerial),
        };
  const history: CorrectiveEntry[] = [
    {
      id: "raised",
      kind: "raised",
      on: a.raisedOn,
      by: world.officialRef(a.fromBy ?? a.inspector),
      text: { key: a.fromCase ? "raised_in_case" : "raised_at_visit" },
      inspectionId: visible(a.fromInspection),
      caseId: fromCase,
    },
    ...(own.length
      ? own.map((e) => ({ ...e, inspectionId: visible(e.inspectionId) }))
      : [
          ...(a.repliedOn && a.reply
            ? [
                {
                  id: "reply",
                  kind: "reply" as const,
                  on: a.repliedOn,
                  text: a.reply,
                  attachments: [{ name: { key: "attachment_photo" }, state: "kept" as const }],
                },
              ]
            : []),
          ...(a.seedStatus === "overdue"
            ? [
                {
                  id: "overdue",
                  kind: "overdue_alert" as const,
                  on: addDays(a.replyBy, 1),
                  text: { key: "no_reply_by", params: { date: a.replyBy } },
                },
              ]
            : []),
        ]),
    ...(a.closedByVisit
      ? [
          {
            id: "closed",
            kind: "accepted" as const,
            on: LOCAL_TODAY,
            by: world.officialRef(a.inspector),
            text: { key: "closed_by_report" },
            inspectionId: visible(a.closedByVisit),
          },
        ]
      : []),
    ...a.events.map(event),
  ];
  const open = cases.find((c) => !c.closed);
  const added = [...a.events].reverse().find((e) => e.kind === "added_to_case");
  const addedId = caseRef(added?.caseSerial);
  const athletes = p.count(14);
  return {
    ...actionRow(caller, a),
    areaId: academy.areaId,
    what: a.what,
    photos: a.photos,
    from: {
      inspectionId: visible(a.fromInspection),
      caseId: fromCase,
      caseNumber: fromCase,
      on: a.raisedOn,
      by: a.fromBy ? world.officialRef(a.fromBy) : undefined,
    },
    standardKey: a.standard,
    packVersion: PACK.version,
    headline:
      a.id === "ca_falcons_ratio" && a.status === "overdue"
        ? {
            key: "overdue_no_count",
            params: { days: daysBetween(a.replyBy, LOCAL_TODAY), date: a.raisedOn },
          }
        : undefined,
    figures:
      a.id === "ca_falcons_ratio"
        ? {
            text:
              athletes.kind === "value"
                ? { key: "ratio_figures", params: { coaches: 1, athletes: athletes.n, ratio: 10 } }
                : { key: "ratio_figures_hidden", params: { coaches: 1, ratio: 10 } },
            source: { key: "ratio_source" },
          }
        : undefined,
    history,
    caseToAdd:
      official.can.issueCaseSteps && open
        ? { id: caseIdOf(world, open.seed), number: caseIdOf(world, open.seed) }
        : undefined,
    addedToCase: addedId ? { id: addedId, number: addedId } : undefined,
    canAddToCase: official.can.issueCaseSteps && Boolean(open) && !added && a.status !== "accepted",
  };
}

/* ------------------------------------------------------------------------- the calls */

export function fieldFixture(rt: FixtureRuntime): FieldApi {
  /** A visit inside the caller's reach that they may know of, or `not_found`. */
  const visitOf = (caller: Caller, id: string): InspectionRecord => {
    const visit = visibleInspections(caller, caller.official.leaves, rt.state).find(
      (i) => i.id === id,
    );
    if (!visit) throw notFound();
    return visit;
  };
  /** The same, for the visit's own inspector: the only one who may write to it. */
  const myVisit = (id: string) => {
    const caller = rt.caller("inspections");
    const visit = visitOf(caller, id);
    if (!caller.official.can.conductInspections || visit.inspector !== caller.official.key)
      throw new ApiError("permission_denied", "Only the visit's inspector can do this.");
    return { caller, visit };
  };
  /** The demo's own record of a visit, made on the first write to it. */
  const stored = (id: string): StoredFieldVisit =>
    (rt.state.fieldVisits[id] ??= { answers: {}, findings: [] });
  const offline = (caller: Caller) => Boolean(rt.state.fieldOffline[caller.official.id]);
  const open = (visit: InspectionRecord) => {
    const v = fieldVisit(rt.state, visit);
    if (!v.startedAt) throw precondition("not_started", "Start the visit first.");
    if (v.closed) throw precondition("visit_closed", "The visit is closed.");
    return v;
  };
  const action = (caller: Caller, id: string) => {
    const a = actionsIn(caller, rt, caller.official.leaves).find((x) => x.id === id);
    if (!a) throw notFound();
    return a;
  };
  const text = (value: unknown, field: string, max = 500) => {
    check(value === undefined || typeof value === "string", field, "Text is expected.");
    const out = ((value as string | undefined) ?? "").trim();
    check(out.length <= max, field, `At most ${max} characters.`);
    // Words an inspector writes never hold a person (a file name is checked by its own rule).
    if (field !== "fileName") refuseAPerson(field, out);
    return out;
  };
  const photos = (value: unknown) => {
    check(value === undefined || Array.isArray(value), "photos", "File names are expected.");
    const out = ((value as unknown[] | undefined) ?? []).map((x) => String(x).trim());
    check(
      out.length <= 6 && out.every((x) => x.length > 0 && x.length <= 120),
      "photos",
      "At most 6 file names.",
    );
    check(!out.some((x) => PERSON_IN_PHOTO.test(x)), "photos", "A photo may show no person.");
    return out;
  };
  /** Uploaded photos of a visit: the caller's own, `visit_photo`, clean. Their names join the list. */
  const photoFiles = (caller: Caller, value: unknown, names: readonly string[]) => {
    check(
      value === undefined || (Array.isArray(value) && new Set(value).size === value.length),
      "photoFileIds",
      "Different file ids are expected.",
    );
    const ids = (value as string[] | undefined) ?? [];
    check(ids.length + names.length <= 6, "photoFileIds", "At most 6 photos.");
    const files = ids.map((id) =>
      claimFile(rt, id, officialUploader(caller), ["visit_photo"], "photoFileIds"),
    );
    return { ids, names: [...names, ...files.map((f) => f.name)] };
  };
  /** The visit's photos that are files: the only ones the visit holds. */
  const syncVisitFiles = (visitId: string) => {
    const v = stored(visitId);
    attachFiles(rt, `visit:${visitId}`, [
      ...Object.values(v.answers).flatMap((a) => a.photoFileIds ?? []),
      ...v.findings.flatMap((f) => f.photoFileIds ?? []),
    ]);
  };

  return {
    getInspectionRoute: ({ date, scope, inspectorId }) =>
      rt.read("getInspectionRoute", (): RouteView => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        const leaves = rt.leavesFor(caller, scope);
        check(isDate(date), "date", "A date is required.");
        const day = visibleInspections(caller, leaves, rt.state).filter(
          (i) => i.date === date && i.status !== "cancelled",
        );
        const keys = [...new Set(day.map((i) => i.inspector))];
        const routes = keys
          .map((key) => world.official(key))
          .filter((o) => !inspectorId || o.id === inspectorId)
          .map((o) => ({
            inspector: world.officialRef(o.key),
            officeIds: o.officeIds,
            stops: stops(
              caller,
              rt,
              day.filter((i) => i.inspector === o.key),
            ),
            sentToPhoneAt: rt.state.routesSent[`${o.id}:${date}`],
            canSendToPhone: official.can.planInspections,
          }));
        return {
          date,
          today: LOCAL_TODAY,
          routes,
          visits: routes.reduce((n, r) => n + r.stops.length, 0),
          travelAsOf: date === LOCAL_TODAY && routes.length ? TRAVEL_AS_OF : null,
        };
      }),

    sendRouteToPhone: (input) =>
      rt.write("sendRouteToPhone", input.idempotencyKey, () => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        if (!official.can.planInspections)
          throw new ApiError("permission_denied", "Your role cannot send a route.");
        check(isDate(input.date), "date", "A date is required.");
        const inspector = world.officials.find((o) => o.id === input.inspectorId);
        const has =
          inspector &&
          visibleInspections(caller, official.leaves, rt.state).some(
            (i) => i.inspector === inspector.key && i.date === input.date,
          );
        if (!inspector || !has) throw notFound();
        const sentAt = world.now;
        rt.state.routesSent = { ...rt.state.routesSent, [`${inspector.id}:${input.date}`]: sentAt };
        return { sentAt };
      }),

    getInspectorDeviceKey: () =>
      rt.read("getInspectorDeviceKey", (): InspectorDeviceKey => {
        const { world, official } = rt.caller("inspections");
        if (!official.can.conductInspections)
          throw new ApiError("permission_denied", "Your role does not carry out visits.");
        // The demo's key is worked out from the official's id so a reload gets the same one; the
        // server draws 32 random bytes per official and keeps them sealed (never this).
        const offset = world.now.slice(19);
        return {
          keyId: `dk_${sha256Hex(new TextEncoder().encode(`id:${official.id}`)).slice(0, 12)}`,
          key: hexToBase64Url(
            sha256Hex(new TextEncoder().encode(`demo-device-key:${official.id}`)),
          ),
          officialId: official.id,
          issuedAt: world.now,
          // The sample day's 16:40 plus the twelve hours a key is given for.
          expiresAt: `${addDays(LOCAL_TODAY, 1)}T04:40:00${offset}`,
        };
      }),

    getInspectorHome: () =>
      rt.read("getInspectorHome", (): InspectorHome => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        if (!official.can.conductInspections)
          throw new ApiError("permission_denied", "Your role does not carry out visits.");
        const all = allInspections(rt.state);
        const mine = all.filter((i) => i.inspector === official.key && i.status !== "cancelled");
        const today = mine.filter((i) => i.date === LOCAL_TODAY);
        const outbox: OutboxEntry[] = [];
        const findings: InspectorHome["findings"][number][] = [];
        const sent: InspectorHome["sent"][number][] = [];
        for (const i of today) {
          const academy = world.academyRef(i.academy);
          const own = rt.state.fieldVisits[i.id];
          const v = fieldVisit(rt.state, i);
          const pending = pendingOf(own);
          const entry = (kind: OutboxEntry["kind"], count: number, more?: Partial<OutboxEntry>) =>
            outbox.push({
              id: `${i.id}:${kind}:${more?.textKey ?? ""}`,
              inspectionId: i.id,
              academy,
              kind,
              count,
              ...more,
            });
          if (pending.answers) entry("answers", pending.answers);
          if (pending.photos) entry("photo", pending.photos);
          for (const f of findingsOf(i, v)) {
            findings.push({ ...f, inspectionId: i.id, academy });
            if (f.pending) entry("finding", 1, { severity: f.severity, textKey: f.textKey });
          }
          if (pending.report) entry("report", 1);
          if (v.closed && !v.closed.pending)
            sent.push({
              inspectionId: i.id,
              academy,
              at: v.closed.at,
              findings: own
                ? v.findings.length
                : Object.values(i.findings ?? {}).reduce((a, b) => a + b, 0),
            });
        }
        // Quick notes kept on the device wait with the rest, on today's visits or the next ones.
        for (const n of notesOf(rt.state, official.key).filter((x) => x.pending)) {
          const visit = all.find((x) => x.id === n.inspectionId);
          if (visit)
            outbox.push({
              id: `${visit.id}:note:${n.id}`,
              inspectionId: visit.id,
              academy: world.academyRef(visit.academy),
              kind: "note",
              count: 1,
            });
        }
        return {
          inspector: world.officialRef(official.key),
          officeIds: official.officeIds,
          today: LOCAL_TODAY,
          visits: stops(caller, rt, today),
          next: mine
            .filter((i) => i.date > LOCAL_TODAY)
            .slice(0, 2)
            .map((i) => inspectionRow(world, i, all)),
          device: device(caller, rt),
          outbox,
          sent,
          findings,
        };
      }),

    getVisitChecklist: ({ inspectionId }) =>
      rt.read("getVisitChecklist", () => {
        const caller = rt.caller("inspections");
        return checklist(caller, rt, visitOf(caller, inspectionId));
      }),

    startVisit: (input) =>
      rt.write("startVisit", input.idempotencyKey, () => {
        const { caller, visit } = myVisit(input.inspectionId);
        const v = fieldVisit(rt.state, visit);
        if (v.startedAt || v.closed)
          throw precondition("already_started", "The visit was already started.");
        if (visit.date !== LOCAL_TODAY)
          throw precondition("not_today", "A visit starts on its own day.");
        stored(visit.id).startedAt = NOW_TIME;
        return checklist(caller, rt, visit);
      }),

    answerChecklistItem: (input) =>
      rt.write("answerChecklistItem", input.idempotencyKey, () => {
        const { caller, visit } = myVisit(input.inspectionId);
        open(visit);
        const it = visitItems(visit).find((x) => x.id === input.itemId);
        check(Boolean(it), "itemId", "Choose an item of this checklist.");
        check(ANSWERS.includes(input.answer), "answer", "Choose an answer.");
        const note = text(input.note, "note");
        const uploaded = photoFiles(caller, input.photoFileIds, photos(input.photos));
        const names = uploaded.names;
        const mine = stored(visit.id);
        const before = mine.answers[it!.id];
        const touched = input.photos !== undefined || input.photoFileIds !== undefined;
        mine.answers[it!.id] = {
          answer: input.answer,
          note: note || (input.note === undefined ? before?.note : undefined),
          photos: touched ? names : before?.photos,
          photoFileIds: touched ? uploaded.ids : before?.photoFileIds,
          pending: offline(caller) || undefined,
        };
        syncVisitFiles(visit.id);
        // An item that is no longer "not met" carries no finding.
        if (input.answer !== "not_met")
          mine.findings = mine.findings.filter((f) => f.itemId !== it!.id);
        return checklist(caller, rt, visit);
      }),

    checkVisitPhoto: (input) =>
      rt.write("checkVisitPhoto", input.idempotencyKey, () => {
        const { caller } = myVisit(input.inspectionId);
        if (input.fileId !== undefined) {
          // The server's check of an uploaded photo: the scan has already decided.
          const f = filesOf(rt).files[input.fileId];
          check(
            Boolean(f) &&
              !f!.deleted &&
              f!.uploader.kind === "official" &&
              f!.uploader.id === caller.official.id,
            "fileId",
            "Choose a photo you sent.",
          );
          check(f!.purpose === "visit_photo", "fileId", "This file was sent for something else.");
          const ref = fileRef(rt, f!);
          if (ref.scanState === "pending")
            throw precondition("scan_pending", "The photo is still being checked.");
          if (ref.scanState === "rejected" && ref.reason !== "photo_refused")
            throw new ApiError(
              "invalid_argument",
              "This file was refused.",
              [{ field: "fileId", message: "This file was refused." }],
              ref.reason,
            );
          return {
            fileName: f!.name,
            fileId: f!.id,
            result: ref.scanState === "rejected" ? ("person_possible" as const) : ("kept" as const),
          };
        }
        const fileName = text(input.fileName, "fileName", 120);
        check(fileName.length > 0, "fileName", "A file name is required.");
        return {
          fileName,
          result: PERSON_IN_PHOTO.test(fileName) ? ("person_possible" as const) : ("kept" as const),
        };
      }),

    recordFinding: (input) =>
      rt.write("recordFinding", input.idempotencyKey, () => {
        const { caller, visit } = myVisit(input.inspectionId);
        open(visit);
        const it = visitItems(visit).find((x) => x.id === input.itemId);
        check(Boolean(it), "itemId", "Choose an item of this checklist.");
        check(SEVERITIES.includes(input.severity), "severity", "Choose a severity.");
        const what = text(input.what, "what");
        check(what.length > 0, "what", "Say what you saw.");
        const uploaded = photoFiles(caller, input.photoFileIds, photos(input.photos));
        const names = uploaded.names;
        const mine = stored(visit.id);
        const pending = offline(caller) || undefined;
        mine.findings = [
          ...mine.findings.filter((f) => f.itemId !== it!.id),
          {
            id: `f_${visit.id}_${it!.id}`,
            itemId: it!.id,
            severity: input.severity,
            what,
            photos: names,
            photoFileIds: uploaded.ids,
            pending,
          },
        ];
        mine.answers[it!.id] = { ...mine.answers[it!.id], answer: "not_met", pending };
        syncVisitFiles(visit.id);
        return checklist(caller, rt, visit);
      }),

    closeVisit: (input) =>
      rt.write("closeVisit", input.idempotencyKey, () => {
        const { caller, visit } = myVisit(input.inspectionId);
        const v = open(visit);
        check(
          input.signature === "signed" || input.signature === "declined",
          "signature",
          "Say whether the academy's representative signed.",
        );
        const note = text(input.representativeNote, "representativeNote");
        if (visitItems(visit).some((it) => answerOf(v, it) === null))
          throw precondition("items_unanswered", "Answer every item before closing.");
        stored(visit.id).closed = {
          at: NOW_TIME,
          signature: input.signature,
          note: note || undefined,
          pending: offline(caller) || undefined,
        };
        return checklist(caller, rt, visit);
      }),

    setInspectorDeviceOffline: (input) =>
      rt.write("setInspectorDeviceOffline", input.idempotencyKey, () => {
        const caller = rt.caller("inspections");
        const { official } = caller;
        if (!official.can.conductInspections)
          throw new ApiError("permission_denied", "Your role does not carry out visits.");
        check(typeof input.offline === "boolean", "offline", "On or off.");
        rt.state.fieldOffline = { ...rt.state.fieldOffline, [official.id]: input.offline };
        let sent = 0;
        if (!input.offline) {
          // Back online: everything kept on the device goes, the reports last.
          for (const i of allInspections(rt.state)) {
            const v = rt.state.fieldVisits[i.id];
            if (!v || i.inspector !== official.key) continue;
            const p = pendingOf(v);
            sent += p.answers + p.findings + p.report;
            for (const a of Object.values(v.answers)) delete a.pending;
            for (const f of v.findings) delete f.pending;
            if (v.closed) delete v.closed.pending;
          }
          sent += sendNotes(rt.state, official.key);
        }
        return { offline: input.offline, sent };
      }),

    listCorrectiveActions: (query = {}) =>
      rt.read("listCorrectiveActions", (): CorrectiveActionsView => {
        const caller = rt.caller("inspections");
        const { world, official } = caller;
        const leaves = rt.leavesFor(caller, query.scope);
        const named = actionsIn(caller, rt, leaves);
        const empty = rt.state.shows.firstRun;
        const summary = empty
          ? {
              open: 0,
              bySeverity: { critical: 0, major: 0, minor: 0 },
              waiting: 0,
              replied: 0,
              overdue: 0,
              acceptedThisMonth: 0,
            }
          : correctiveSummary(leaves, named);
        const q = query.q?.trim().toLowerCase() ?? "";
        const rows = named
          .filter((a) => (query.status ? a.status === query.status : a.status !== "accepted"))
          .filter((a) => !query.severity || a.severity === query.severity)
          .map((a) => actionRow(caller, a))
          .filter((r) => !query.inspectorId || r.inspector.id === query.inspectorId)
          .filter(
            (r) =>
              !q ||
              r.number.toLowerCase().includes(q) ||
              Object.values(r.academy.name).some((n) => n.toLowerCase().includes(q)),
          );
        const limit = Math.min(100, Math.max(1, query.limit ?? 20));
        const offset = decodeCursor(query.cursor, rows.length);
        const items = rows.slice(offset, offset + limit);
        // Academies the sample world does not name have actions too: they count, they have no row.
        const narrowed = Boolean(q || query.inspectorId);
        const both = query.status && query.severity;
        const total =
          narrowed || both || query.status === "accepted"
            ? rows.length
            : query.status
              ? summary[query.status]
              : query.severity
                ? summary.bySeverity[query.severity]
                : summary.open;
        return {
          summary,
          items,
          total: Math.max(total, rows.length),
          nextCursor: offset + limit < rows.length ? encodeCursor(offset + limit) : undefined,
          inspectors: world.officials
            .filter((o) => o.role === "inspector" && leaves.some((l) => o.leaves.includes(l)))
            .map((o) => world.officialRef(o.key)),
          canExport: official.can.exportReports,
        };
      }),

    getCorrectiveAction: ({ actionId }) =>
      rt.read("getCorrectiveAction", () => {
        const caller = rt.caller("inspections");
        return actionDetail(caller, rt, action(caller, actionId));
      }),

    decideCorrectiveAction: (input) =>
      rt.write("decideCorrectiveAction", input.idempotencyKey, () => {
        const caller = rt.caller("inspections");
        const { official } = caller;
        if (!official.can.reviewCorrectiveActions)
          throw new ApiError("permission_denied", "Your role cannot decide a corrective action.");
        const a = action(caller, input.actionId);
        check(
          ["accept", "ask_again", "reopen"].includes(input.decision),
          "decision",
          "Choose a decision.",
        );
        const message = text(input.message, "message");
        check(input.decision !== "ask_again" || message.length > 0, "message", "Say what to send.");
        const accepted = a.status === "accepted";
        if (input.decision === "reopen" ? !accepted : accepted)
          throw precondition("wrong_status", "The action is not in a state for this.");
        const kind =
          input.decision === "accept"
            ? "accepted"
            : input.decision === "reopen"
              ? "reopened"
              : "asked_again";
        rt.state.correctiveEvents = {
          ...rt.state.correctiveEvents,
          [a.id]: [
            ...(rt.state.correctiveEvents[a.id] ?? []),
            {
              kind,
              by: official.key,
              on: LOCAL_TODAY,
              time: NOW_TIME,
              message: message || undefined,
            },
          ],
        };
        return actionDetail(caller, rt, action(caller, a.id));
      }),

    addCorrectiveActionToCase: (input) =>
      rt.write("addCorrectiveActionToCase", input.idempotencyKey, () => {
        const caller = rt.caller("inspections");
        const { official } = caller;
        if (!official.can.issueCaseSteps)
          throw new ApiError("permission_denied", "Your role cannot add to a case.");
        const a = action(caller, input.actionId);
        const detail = actionDetail(caller, rt, a);
        if (!detail.canAddToCase)
          throw precondition("no_case", "There is no open case to add this action to.");
        const openCase = casesOfAcademy(caller, a.academy, rt.state).find((c) => !c.closed)!;
        rt.state.correctiveEvents = {
          ...rt.state.correctiveEvents,
          [a.id]: [
            ...(rt.state.correctiveEvents[a.id] ?? []),
            {
              kind: "added_to_case",
              by: official.key,
              on: LOCAL_TODAY,
              time: NOW_TIME,
              caseSerial: openCase.seed.serial,
            },
          ],
        };
        bumpRevision(rt.state, `case:${openCase.seed.serial}`);
        return actionDetail(caller, rt, action(caller, a.id));
      }),
  };
}
