import type { FindingSeverity, TextRef } from "../contracts/common";
import type { ProofStamp } from "../contracts/presence";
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
  InspectorDeviceKey,
  InspectorHome,
  RouteLeg,
  RouteStop,
  RouteStopState,
  RouteView,
  VisitChecklist,
  VisitFinding,
  VisitPhoto,
} from "../contracts/field";
import { ApiError } from "../core/errors";
import { severityRaises, visitKindOf } from "../checklist";
import { sha256Hex } from "../core/sha256";
import { deviceEventsFixture } from "./device-events";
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
import { PACK, STANDARDS } from "./academies-data";
import { closePreviewOf } from "./packs";
import {
  auditVisit,
  itemsOfPin,
  notReassigned,
  peekSpine,
  pinOf,
  placeOf,
  rulesOf,
  spineOf,
} from "./spine";
import { caseIdOf, casesOfAcademy } from "./cases";
import {
  answerOf,
  CORRECTIVE_SPLIT,
  correctiveActions,
  fieldVisit,
  PERSON_IN_PHOTO,
  REPLY_DAYS,
  reportSent,
  SEVERITY_RULES,
  UNPLACED_STANDARD,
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
const ACADEMY_ROLES: readonly string[] = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
];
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
    const spine = peekSpine(rt, i.id);
    const rules = rulesOf(rt);
    const startStamp = spine?.stamps.find((x) => x.stampId === spine.startStampId);
    // Where the stop stands for the inspector, in the order the words are said: taken away, closed, on site, then the day and the lock.
    const state: RouteStopState = spine?.reassignedAt
      ? "reassigned"
      : v.closed
        ? "closed"
        : v.startedAt
          ? spine?.pauses.some((x) => x.to === undefined)
            ? "paused"
            : "started"
          : i.date !== LOCAL_TODAY
            ? "not_today"
            : rules.presenceLock === "on" && !startStamp?.startAllowed
              ? "locked"
              : "ready";
    const lastAmendment = spine?.amendments.at(-1);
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
      endedAt: v.closed ? v.closed.at : undefined,
      checklist: { items: items.length, fromRecords: items.filter((x) => x.onFile).length },
      placeApproximate: Boolean(note?.approximate),
      moved: note?.moved,
      legBefore: leg,
      canOpenChecklist: true,
      ...(spine?.reassignedAt ? { reassignedAt: spine.reassignedAt } : {}),
      lock: {
        state,
        presenceLock: rules.presenceLock,
        ...(lastAmendment && spine
          ? { amended: { count: spine.amendments.length, lastAt: lastAmendment.at } }
          : {}),
      },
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

/**
 * The photos of an item or a finding as objects. The demo keeps the names (the uploaded files' own
 * names last) and the file ids; each id becomes `{ name, fileId, state }` with the scan as it is now,
 * the other names are photos the device recorded with no file (`clean`, no `fileId`).
 */
function photoListOf(
  rt: FixtureRuntime,
  names: readonly string[] | undefined,
  fileIds: readonly string[] | undefined,
): VisitPhoto[] {
  const ids = fileIds ?? [];
  const all = names ?? [];
  const plain = all.slice(0, Math.max(0, all.length - ids.length));
  const files = ids.flatMap((fileId) => {
    const f = filesOf(rt).files[fileId];
    if (!f || f.deleted) return [];
    return [{ name: f.name, fileId, state: fileRef(rt, f).scanState }];
  });
  return [...plain.map((name) => ({ name, state: "clean" as const })), ...files];
}

function findingsOf(rt: FixtureRuntime, i: InspectionRecord, v: StoredFieldVisit): VisitFinding[] {
  const items = visitItems(i);
  return v.findings.flatMap((f) => {
    const it = items.find((x) => x.id === f.itemId);
    if (!it && f.outsideChecklist)
      return [
        {
          id: f.id,
          itemId: f.itemId,
          textKey: "outside_checklist",
          severity: f.severity,
          what: f.what,
          replyBy: addDays(LOCAL_TODAY, REPLY_DAYS[f.severity]),
          standardKey: f.standardKey ?? UNPLACED_STANDARD,
          photoList: photoListOf(rt, f.photos, f.photoFileIds),
          correctiveActionId: reportSent(v) ? `ca_${f.id}` : undefined,
          outsideChecklist: true,
          ...(f.severitySource ? { severitySource: f.severitySource } : {}),
          ...(f.fixedWhileThere !== undefined ? { fixedWhileThere: f.fixedWhileThere } : {}),
          ...(f.academyTold !== undefined ? { academyTold: f.academyTold } : {}),
          ...(f.space ? { space: f.space } : {}),
          ...(f.needsPlacing ? { needsPlacing: true } : {}),
        },
      ];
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
        photoList: photoListOf(rt, f.photos, f.photoFileIds),
        correctiveActionId: reportSent(v) ? `ca_${f.id}` : undefined,
        ...(f.severitySource ? { severitySource: f.severitySource } : {}),
        ...(f.fixedWhileThere !== undefined ? { fixedWhileThere: f.fixedWhileThere } : {}),
        ...(f.academyTold !== undefined ? { academyTold: f.academyTold } : {}),
        ...(f.space ? { space: f.space } : {}),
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
      photoList: photoListOf(rt, stored?.photos, stored?.photoFileIds),
      // Recorded through the older call before the evidence rule, and never edited since: kept as it was (ACA-865).
      ...(stored && !stored.underRule && !peekSpine(rt, i.id)?.answers[it.key]
        ? { recordedBeforeEvidenceRule: true as const }
        : {}),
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
    };
  });

  const counts = { met: 0, not_met: 0, not_seen: 0, not_applicable: 0 };
  for (const it of view) if (it.answer) counts[it.answer] += 1;
  const started = Boolean(v.startedAt);
  const sp = peekSpine(rt, i.id);
  const rules = rulesOf(rt);
  const startStamp = sp?.stamps.find((x) => x.stampId === sp.startStampId);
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
    findings: findingsOf(rt, i, v),
    severityRules: SEVERITY_RULES,
    canAnswer,
    startBlocked: canAnswer && !started && i.date !== LOCAL_TODAY ? "not_today" : undefined,
    report: v.closed
      ? {
          closedAt: v.closed.at,
          counts,
          closes: view.filter((x) => x.recheck && x.answer === "met").map((x) => x.id),
          signature: v.closed.signature,
          representativeNote: v.closed.note,
          ...(sp?.closure
            ? {
                receipt: sp.closure.receipt,
                ...(sp.closure.representative ? { representative: sp.closure.representative } : {}),
                assurance: sp.closure.assurance,
                ...(sp.closure.integrity ? { integrity: sp.closure.integrity } : {}),
                ...(sp.closure.closeStampId ? { closeStampId: sp.closure.closeStampId } : {}),
              }
            : {}),
        }
      : undefined,
    visitKind: i.visitKind ?? visitKindOf(i.kind),
    pack: pinOf(rt, caller, i).ref,
    mode: v.closed
      ? "closed"
      : !started
        ? "not_started"
        : sp?.pauses.some((x) => x.to === undefined)
          ? "paused"
          : "active",
    presence: {
      lock: rules.presenceLock,
      placeKind: placeOf(rt, i, world).kind,
      startAllowed: rules.presenceLock === "off" || Boolean(startStamp?.startAllowed),
      ...(startStamp ? { stampId: startStamp.stampId, place: startStamp.place } : {}),
    },
    ...(sp?.reassignedAt ? { reassignedAt: sp.reassignedAt } : {}),
    handshake: {
      start: sp?.handshake.start ?? "not_started",
      close: sp?.handshake.close ?? "not_started",
    },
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
  const open = (visit: InspectionRecord) => {
    notReassigned(rt, visit);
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

    ...deviceEventsFixture(rt),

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
        const findings: InspectorHome["findings"][number][] = [];
        const sent: InspectorHome["sent"][number][] = [];
        for (const i of today) {
          const academy = world.academyRef(i.academy);
          const own = rt.state.fieldVisits[i.id];
          const v = fieldVisit(rt.state, i);
          for (const f of findingsOf(rt, i, v)) {
            findings.push({ ...f, inspectionId: i.id, academy });
          }
          if (v.closed)
            sent.push({
              inspectionId: i.id,
              academy,
              at: v.closed.at,
              findings: own
                ? v.findings.length
                : Object.values(i.findings ?? {}).reduce((a, b) => a + b, 0),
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
        notReassigned(rt, visit);
        const v = fieldVisit(rt.state, visit);
        if (v.startedAt || v.closed)
          throw precondition("already_started", "The visit was already started.");
        if (visit.date !== LOCAL_TODAY)
          throw precondition("not_today", "A visit starts on its own day.");
        // With the presence lock on, a start needs a stamp that says the inspector is at the place (or a way through).
        const sp = peekSpine(rt, visit.id);
        let stamp: ProofStamp | undefined;
        if (input.stampId !== undefined) {
          stamp = sp?.stamps.find((x) => x.stampId === input.stampId);
          if (!stamp || stamp.kind !== "start")
            check(false, "stampId", "Use the start stamp of this visit.");
        }
        if (rulesOf(rt).presenceLock === "on" && !stamp?.startAllowed)
          throw precondition("place_not_confirmed", "Confirm the place before starting the visit.");
        stored(visit.id).startedAt = NOW_TIME;
        if (stamp) {
          spineOf(rt, visit.id).startStampId = stamp.stampId;
          const code = spineOf(rt, visit.id).supervisorCode;
          if (code && stamp.method === "supervisor_code") code.used = true;
        }
        auditVisit(rt, caller, visit, "visit_started");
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
          // A new answer, an edit or a resubmit is held to the evidence and reason rules at the close (ACA-865).
          underRule: true,
        };
        syncVisitFiles(visit.id);
        // An item that is no longer "not met" carries no finding.
        if (input.answer !== "not_met")
          mine.findings = mine.findings.filter((f) => f.itemId !== it!.id);
        return checklist(caller, rt, visit);
      }),

    recordFinding: (input) =>
      rt.write("recordFinding", input.idempotencyKey, () => {
        const { caller, visit } = myVisit(input.inspectionId);
        open(visit);
        // On an item, or outside the checklist with the standard it belongs to (or "other").
        const it =
          input.itemId === undefined
            ? undefined
            : visitItems(visit).find((x) => x.id === input.itemId);
        if (input.itemId !== undefined)
          check(Boolean(it), "itemId", "Choose an item of this checklist.");
        else
          check(
            typeof input.standardKey === "string" &&
              (input.standardKey === "other" || STANDARDS.some((s) => s.key === input.standardKey)),
            "standardKey",
            "Choose the standard it belongs to, or other.",
          );
        const belowPack = () =>
          new ApiError(
            "invalid_argument",
            "A severity can only be raised from the checklist's.",
            [{ field: "severity", message: "A severity can only be raised from the checklist's." }],
            "severity_below_pack",
          );
        // The pack's severity is the floor: the inspector may only raise it, whether or not the pack's version is named.
        let severity = input.severity;
        let severitySource: "pack" | "raised" | undefined;
        if (input.packVersionId !== undefined) {
          const pin = pinOf(rt, caller, visit);
          if (input.packVersionId !== pin.ref.packVersionId)
            throw precondition(
              "pack_version_mismatch",
              "This visit was made with another version of the checklist.",
            );
          const packSeverity = itemsOfPin(pin, visit).find((x) => x.key === input.itemId)?.severity;
          if (severity !== undefined)
            check(SEVERITIES.includes(severity), "severity", "Choose a severity.");
          if (packSeverity && severity !== undefined && !severityRaises(packSeverity, severity))
            throw belowPack();
          severity ??= packSeverity;
          check(severity !== undefined, "severity", "Choose a severity.");
          severitySource = packSeverity && severity === packSeverity ? "pack" : "raised";
        } else {
          check(
            severity !== undefined && SEVERITIES.includes(severity),
            "severity",
            "Choose a severity.",
          );
          // Not naming the pack's version does not lift its floor: the item's severity comes from the visit's own pack.
          const packSeverity =
            input.itemId === undefined
              ? undefined
              : itemsOfPin(pinOf(rt, caller, visit), visit).find((x) => x.key === input.itemId)
                  ?.severity;
          if (packSeverity && severity !== undefined && !severityRaises(packSeverity, severity))
            throw belowPack();
        }
        const what = text(input.what, "what");
        check(what.length > 0, "what", "Say what you saw.");
        const space = input.space;
        if (space !== undefined)
          check(
            typeof space.x === "number" &&
              typeof space.y === "number" &&
              space.x >= 0 &&
              space.x <= 1 &&
              space.y >= 0 &&
              space.y <= 1,
            "space",
            "A pin is 0 to 1 across and down.",
          );
        for (const flag of ["fixedWhileThere", "academyTold"] as const)
          check(
            input[flag] === undefined || typeof input[flag] === "boolean",
            flag,
            "Yes or no is expected.",
          );
        const uploaded = photoFiles(caller, input.photoFileIds, photos(input.photos));
        const names = uploaded.names;
        const mine = stored(visit.id);
        const extra = mine.findings.filter((f) => f.outsideChecklist).length + 1;
        const itemId = it ? it.id : `extra_${extra}`;
        mine.findings = [
          ...mine.findings.filter((f) => f.itemId !== itemId),
          {
            id: `f_${visit.id}_${itemId}`,
            itemId,
            severity: severity!,
            what,
            photos: names,
            photoFileIds: uploaded.ids,
            ...(it
              ? {}
              : {
                  outsideChecklist: true,
                  standardKey:
                    input.standardKey === "other" ? UNPLACED_STANDARD : input.standardKey,
                  ...(input.standardKey === "other" ? { needsPlacing: true } : {}),
                }),
            ...(severitySource ? { severitySource } : {}),
            ...(input.fixedWhileThere !== undefined
              ? { fixedWhileThere: input.fixedWhileThere }
              : {}),
            ...(input.academyTold !== undefined ? { academyTold: input.academyTold } : {}),
            ...(space ? { space } : {}),
          },
        ];
        if (it) mine.answers[it.id] = { ...mine.answers[it.id], answer: "not_met" };
        syncVisitFiles(visit.id);
        return checklist(caller, rt, visit);
      }),

    closeVisit: (input) =>
      rt.write("closeVisit", input.idempotencyKey, () => {
        const { caller, visit } = myVisit(input.inspectionId);
        open(visit);
        // What the academy did: the older `signed` / `declined`, or `received`, `declined`, `refused`.
        const receipt =
          input.receipt ??
          (input.signature === "signed"
            ? "received"
            : input.signature === "declined"
              ? "declined"
              : undefined);
        check(
          receipt === "received" || receipt === "declined" || receipt === "refused",
          "receipt",
          "Say whether the academy received it, declined or refused to sign.",
        );
        const note = text(input.representativeNote, "representativeNote");
        const representative = input.representative;
        if (representative !== undefined) {
          check(
            ACADEMY_ROLES.includes(representative.role),
            "representative",
            "Say who stood for the academy.",
          );
          const name = text(representative.displayName, "representative");
          check(
            name.length > 0 && name.length <= 60,
            "representative",
            "A name of at most 60 characters.",
          );
        }
        const integrity = input.integrity;
        if (integrity !== undefined) {
          check(
            integrity.offered === "none" || integrity.offered === "declared",
            "integrity",
            "Say whether anything was offered.",
          );
          const declaration = text(integrity.declaration, "integrity", 300);
          check(
            integrity.offered === "none" ? declaration.length === 0 : declaration.length > 0,
            "integrity",
            "Say what was offered, only when something was.",
          );
        }
        const sp = spineOf(rt, visit.id);
        let closeStamp: ProofStamp | undefined;
        if (input.stampId !== undefined) {
          closeStamp = sp.stamps.find((x) => x.stampId === input.stampId);
          check(closeStamp?.kind === "close", "stampId", "Use the close stamp of this visit.");
        }
        const preview = closePreviewOf(rt, caller, visit);
        const unanswered = preview.missing.find((m) => m.kind === "unanswered");
        if (unanswered) throw precondition("items_unanswered", "Answer every item before closing.");
        const evidence = preview.missing.find((m) => m.kind === "evidence_missing");
        if (evidence)
          throw precondition("evidence_missing", "An item that is not met needs its evidence.");
        const reason = preview.missing.find((m) => m.kind === "reason_missing");
        if (reason)
          throw precondition("reason_missing", "Say why an item was not seen or does not apply.");
        const finding = preview.missing.find((m) => m.kind === "finding_missing");
        if (finding)
          throw precondition("finding_missing", "An item that is not met needs its finding.");
        // A visit made with a pack asks the inspector's integrity line (`integrityRequired`): the screen asks it, the server too.
        if (sp.typed && integrity === undefined)
          throw precondition("integrity_missing", "Say whether anything was offered to you.");
        // A pause still open when the visit is closed ends with it: it must not keep growing after the close.
        const openPause = sp.pauses.find((x) => x.to === undefined);
        if (openPause) {
          openPause.to = new Date(rt.nowMs()).toISOString();
          openPause.toMs = rt.nowMs();
        }
        stored(visit.id).closed = {
          at: NOW_TIME,
          signature: receipt === "received" ? "signed" : "declined",
          note: note || undefined,
        };
        sp.closure = {
          receipt: receipt as "received" | "declined" | "refused",
          ...(representative
            ? {
                representative: {
                  role: representative.role,
                  displayName: representative.displayName.trim(),
                },
              }
            : {}),
          // Signed on the inspector's phone is the weakest form; the academy's own screen carries its own.
          assurance:
            input.handPhone || sp.receipt?.state !== "received"
              ? "hand_phone"
              : sp.receipt.assurance,
          ...(integrity
            ? {
                integrity: {
                  offered: integrity.offered,
                  ...(integrity.declaration?.trim()
                    ? { declaration: integrity.declaration.trim() }
                    : {}),
                },
              }
            : {}),
          ...(closeStamp ? { closeStampId: closeStamp.stampId } : {}),
          closedAtIso: new Date(rt.nowMs()).toISOString(),
        };
        if (closeStamp) sp.closeStampId = closeStamp.stampId;
        auditVisit(rt, caller, visit, "visit_closed");
        return checklist(caller, rt, visit);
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
        auditVisit(rt, caller, null, "corrective_action_decided");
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
        auditVisit(rt, caller, null, "corrective_action_added_to_case");
        return actionDetail(caller, rt, action(caller, a.id));
      }),
  };
}
