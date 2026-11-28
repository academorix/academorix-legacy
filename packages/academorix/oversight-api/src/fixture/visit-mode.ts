import type { AgeBand, Page } from "../contracts/common";
import type {
  DecideVisitReviewInput,
  HelpRequest,
  IncidentAction,
  IncidentKind,
  IncidentPlace,
  IncidentRecord,
  InvolvedRole,
  InspectorTimeRow,
  InspectorTimes,
  PackTimings,
  PauseReason,
  TimelineIncident,
  VisitTimeRow,
  RecordVisitEventsResult,
  ReviewFlag,
  VisitEventKind,
  VisitModeApi,
  VisitModeState,
  VisitReview,
  VisitRules,
  VisitTime,
  VisitTimeline,
} from "../contracts/visit-mode";
import { VISIT_RULES_LIMITS } from "../contracts/visit-mode";
import {
  analyseEvents,
  inRandomSample,
  presenceLockMayBeOn,
  reviewDecisionNeedsReason,
  reviewFlagsOf,
  timeOutlierOf,
  timeRatioOf,
  visitKindOf,
  weakensVisitRules,
  type TimedEvent,
} from "../checklist";
import { ApiError } from "../core/errors";
import { dutyOfficerAlertedOf, incidentFieldNotAccepted, incidentRouteOf } from "../enforcement";
import { refuseAPerson } from "./academy-notes";
import { adminOf } from "./admin-state";
import { LOCAL_NOW, LOCAL_TODAY, type AcademyKey } from "./base";
import { BASE_PACKS, itemsOfVersion } from "./checklist-packs";
import { fieldVisit } from "./field-data";
import {
  allInspections,
  inspectionLeaf,
  VISIT_MINUTES,
  type InspectionRecord,
} from "./inspections-data";
import { decodeCursor, encodeCursor } from "./paging";
import { addDays } from "./reach";
import { bumpRevision, checkRevision } from "./revisions";
import type { Caller, FixtureRuntime } from "./runtime";
import { minutesOf, closePreviewOf } from "./packs";
import {
  auditVisit,
  invalid,
  myVisit,
  nextId,
  notReassigned,
  nowIso,
  peekSpine,
  isDate,
  precondition,
  reviewer,
  rulesOf,
  spineOf,
  visitInReach,
} from "./spine";
import { DEFAULT_RULES, type StoredException, type StoredSpineVisit } from "./spine-data";
import type { VisitKind } from "../contracts/visit-kinds";

/*
 * Visit mode, time accounting, "+ Add" incidents, the office's review of visits and the authority's rules
 * for visits, on sample data (`contracts/visit-mode.ts`). The app takes the time; the fixture keeps the
 * events it sends (deduplicated by device and sequence number) and reads them with the pure rules in
 * `src/checklist/timeline.ts`. The inspector reads only the time on site; the office reads the rest.
 */

const EVENT_KINDS: readonly VisitEventKind[] = [
  "section_opened",
  "answer_given",
  "answer_changed",
  "evidence_added",
  "pause",
  "resume",
  "app_left",
  "app_returned",
  "help_requested",
];
const PAUSE_REASONS: readonly PauseReason[] = ["incident", "break", "office_call", "other"];
const INCIDENT_KINDS: readonly IncidentKind[] = [
  "injury",
  "fight",
  "immediate_danger",
  "child_safety_worry",
  "threat_to_inspector",
];
const ROLES: readonly InvolvedRole[] = [
  "coach",
  "staff",
  "athlete",
  "parent",
  "visitor",
  "unknown",
];
const ACTIONS: readonly IncidentAction[] = [
  "first_aid_given",
  "emergency_called",
  "activity_stopped",
  "area_cleared",
  "academy_told",
  "left_the_place",
  "nothing_needed",
];
const PLACES: readonly IncidentPlace[] = [
  "pitch",
  "pool",
  "hall",
  "changing_area",
  "entrance",
  "car_park",
  "other",
];
const AGE_BANDS: readonly AgeBand[] = ["u8", "8_11", "12_15", "16_17"];
const EVENTS_MAX = 200;
const REF = /^[A-Za-z0-9_.:-]{1,64}$/;
/** The academy's published group keys: under-N groups, mixed, adult. Never a free word. */
const GROUP_KEY = /^(?:u\d{1,2}|mixed|adult)$/;
const minutesOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

/**
 * A pause or resume made on the phone carries the device's time. A time older than the authority's `pressWindowHours` (default 24) is refused. A time
 * ahead of the server's clock (a phone that runs fast) is NOT refused, because a refusal would stop every item
 * behind it, the close included: it is taken at the moment it arrives.
 */
function pressTime(
  rt: FixtureRuntime,
  at: unknown,
  notBeforeMs?: number,
): { ms: number; iso: string } {
  if (at === undefined) return { ms: rt.nowMs(), iso: new Date(rt.nowMs()).toISOString() };
  if (!isIso(at)) invalid("at", "The device's time of the press is expected.");
  const ms = Date.parse(at);
  const windowHours = rulesOf(rt).pressWindowHours;
  if (ms < rt.nowMs() - windowHours * 3_600_000)
    invalid("at", `The time of the press is more than ${windowHours} hours old.`);
  const received = Math.min(ms, rt.nowMs());
  // A press cannot come before the one it follows.
  const at_ = notBeforeMs !== undefined ? Math.max(received, notBeforeMs) : received;
  return { ms: at_, iso: new Date(at_).toISOString() };
}

/** The time a visit has been on site, and its mode, from the older record and the pauses. */
function modeOf(rt: FixtureRuntime, visit: InspectionRecord): VisitModeState {
  const v = fieldVisit(rt.state, visit);
  const sp = peekSpine(rt, visit.id);
  const open = sp?.pauses.find((p) => p.to === undefined);
  const endTime = v.closed?.at ?? LOCAL_NOW.slice(11, 16);
  const onSite = v.startedAt
    ? Math.max(0, (minutesOfDay(endTime) - minutesOfDay(v.startedAt)) * 60)
    : 0;
  const paused = (sp?.pauses ?? []).reduce(
    (n, p) => n + Math.max(0, ((p.toMs ?? rt.nowMs()) - p.fromMs) / 1000),
    0,
  );
  return {
    inspectionId: visit.id,
    mode: v.closed ? "closed" : !v.startedAt ? "not_started" : open ? "paused" : "active",
    ...(open ? { since: open.from, pauseReason: open.reason } : {}),
    onSiteSeconds: Math.max(0, Math.round(onSite - paused)),
  };
}

const timed = (events: StoredSpineVisit["events"]): TimedEvent[] =>
  events.map((e) => ({
    seq: e.seq,
    atMs: Date.parse(e.at),
    kind: e.kind,
    ...(e.ref ? { ref: e.ref } : {}),
  }));

const TAMPER_FLAGS = new Set([
  "mock_location",
  "attestation_failed",
  "clock_off",
  "biometrics_changed",
]);

/** The flags a closed visit carries, from what the spine kept of it (a visit of the sample world has none of its own). */
function flagsOf(rt: FixtureRuntime, caller: Caller, visit: InspectionRecord): ReviewFlag[] {
  const sp = peekSpine(rt, visit.id);
  if (sp && (sp.stamps.length || sp.events.length || sp.typed)) {
    const analysis = analyseEvents(timed(sp.events), undefined, undefined);
    const start = sp.stamps.find((s) => s.kind === "start");
    return reviewFlagsOf({
      analysis,
      offSiteStart: start?.place === "off_site" || start?.place === "declined",
      evidenceMissing: closePreviewOf(rt, caller, visit).missing.some(
        (m) => m.kind === "evidence_missing",
      ),
      tamperSignal: sp.stamps.some((s) => s.flags.some((f) => TAMPER_FLAGS.has(f))),
    });
  }
  // The sample world's own visits: a few are flagged, by their id, so the queue has something to show.
  const n = Number.parseInt(visit.id.replace(/\D/g, "") || "0", 10) % 7;
  return n === 0 ? ["off_site_start"] : n === 3 ? ["fast_answers", "evidence_missing"] : [];
}

function reviewRows(rt: FixtureRuntime, caller: Caller): VisitReview[] {
  const sampling = rulesOf(rt).reviewSamplePct;
  const since = addDays(LOCAL_TODAY, -45);
  return allInspections(rt.state)
    .filter(
      (i) =>
        i.status === "done" &&
        i.date >= since &&
        // A visit outside the caller's reach is not in the queue.
        caller.official.leaves.includes(inspectionLeaf(i)),
    )
    .flatMap((i): VisitReview[] => {
      const flags = flagsOf(rt, caller, i);
      const sampled = flags.length === 0 && inRandomSample(i.id, sampling);
      if (!flags.length && !sampled) return [];
      const stored = rt.state.spine.reviews[i.id];
      const v = fieldVisit(rt.state, i);
      const closedAt = caller.world.at(`${i.date}T${v.closed?.at ?? i.time}:00`);
      return [
        {
          id: `rev_${i.id}`,
          inspectionId: i.id,
          academy: caller.world.academyRef(i.academy),
          inspector: caller.world.officialRef(i.inspector),
          closedAt,
          flags: sampled ? ["random_sample"] : flags,
          state: stored ? "decided" : "waiting",
          ...(stored
            ? {
                decision: stored.decision,
                decidedBy: caller.world.officialRef(stored.by),
                decidedAt: stored.at,
              }
            : {}),
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(a.flags[0] === "random_sample") - Number(b.flags[0] === "random_sample") ||
        b.flags.length - a.flags.length ||
        b.closedAt.localeCompare(a.closedAt),
    );
}

/** An incident as the supervisor reads it. A worry about a child shows only that it was reported, and when. */
function incidentRow(
  rt: FixtureRuntime,
  x: FixtureRuntime["state"]["spine"]["incidents"][number],
): TimelineIncident {
  const measure = x.exceptionId
    ? rt.state.spine.exceptions.find((e) => e.id === x.exceptionId)?.measure
    : undefined;
  if (x.kind === "child_safety_worry")
    return {
      incidentId: x.id,
      kind: x.kind,
      at: x.at,
      actionTaken: [],
      involved: [],
      statutoryReport: {
        recorded: Boolean(x.statutoryReport),
        ...(x.statutoryReport ? { at: x.statutoryReport.at } : {}),
      },
    };
  return {
    incidentId: x.id,
    kind: x.kind,
    at: x.at,
    ...(x.where ? { where: x.where } : {}),
    actionTaken: x.actionTaken,
    involved: x.involved,
    ...(x.ageBand ? { ageBand: x.ageBand } : {}),
    ...(x.groupKey ? { groupKey: x.groupKey } : {}),
    ...(x.note ? { note: x.note } : {}),
    ...(measure
      ? {
          measure: {
            state: measure.state,
            ...(measure.endsAt ? { endsAt: measure.endsAt } : {}),
            ...(measure.secondPersonDueBy ? { secondPersonDueBy: measure.secondPersonDueBy } : {}),
          },
        }
      : {}),
  };
}

/** The pack a visit of this kind is made with, for its usual minutes (the first base pack of the kind, else the default). */
function packMinutesOf(kind: VisitKind): number {
  const pack = BASE_PACKS.find((p) => p.visitKind === kind);
  return pack ? minutesOf(itemsOfVersion(pack.versions[0]!)) : VISIT_MINUTES;
}

const secondsOfPauses = (rt: FixtureRuntime, visit: InspectionRecord): number =>
  Math.round(
    (peekSpine(rt, visit.id)?.pauses ?? []).reduce(
      (n, p) => n + Math.max(0, ((p.toMs ?? rt.nowMs()) - p.fromMs) / 1000),
      0,
    ),
  );

/** The visits of the caller's reach that were on site, with their time against the pack's usual time. */
function timeRows(
  rt: FixtureRuntime,
  caller: Caller,
  query: { from?: string; to?: string; inspectorId?: string },
): VisitTimeRow[] {
  const from = query.from ?? addDays(LOCAL_TODAY, -45);
  const to = query.to ?? LOCAL_TODAY;
  return allInspections(rt.state)
    .filter(
      (i) =>
        (i.status === "done" || i.status === "on_site") &&
        i.date >= from &&
        i.date <= to &&
        caller.official.leaves.includes(inspectionLeaf(i)) &&
        (!query.inspectorId || caller.world.officialRef(i.inspector).id === query.inspectorId),
    )
    .flatMap((i): VisitTimeRow[] => {
      const v = fieldVisit(rt.state, i);
      if (!v.startedAt) return [];
      const mode = modeOf(rt, i);
      const kind = i.visitKind ?? visitKindOf(i.kind);
      const packMinutes = packMinutesOf(kind);
      const ratio = timeRatioOf(mode.onSiteSeconds, packMinutes);
      const outlier = timeOutlierOf(ratio);
      const events = peekSpine(rt, i.id)?.events ?? [];
      return [
        {
          inspectionId: i.id,
          academy: caller.world.academyRef(i.academy),
          inspector: caller.world.officialRef(i.inspector),
          visitKind: kind,
          date: i.date,
          state: v.closed ? "closed" : "on_site",
          packMinutes,
          onSiteSeconds: mode.onSiteSeconds,
          pausedSeconds: secondsOfPauses(rt, i),
          outOfAppSeconds: analyseEvents(timed(events), undefined, undefined).outOfAppSeconds,
          ratio,
          ...(outlier ? { outlier } : {}),
        },
      ];
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.inspectionId.localeCompare(b.inspectionId));
}

/** The incidents that are taken on any of the inspector's own visits, started or not, open or closed. */
const URGENT_INCIDENTS: readonly string[] = [
  "child_safety_worry",
  "immediate_danger",
  "threat_to_inspector",
];

export function visitModeFixture(rt: FixtureRuntime): VisitModeApi {
  const started = (visit: InspectionRecord) => {
    const v = fieldVisit(rt.state, visit);
    if (!v.startedAt) throw precondition("not_started", "Start the visit first.");
    return v;
  };
  const open = (visit: InspectionRecord) => {
    notReassigned(rt, visit);
    const v = started(visit);
    if (v.closed) throw precondition("visit_closed", "The visit is closed.");
    return v;
  };
  const addException = (
    visit: InspectionRecord,
    caller: Caller,
    kind: StoredException["kind"],
    more: Partial<StoredException> = {},
  ) => {
    const e: StoredException = {
      id: nextId(rt, "exc"),
      kind,
      inspectionId: visit.id,
      inspector: visit.inspector,
      at: nowIso(rt),
      state: "open",
      raisedBy: caller.official.key,
      ...more,
    };
    rt.state.spine.exceptions = [...rt.state.spine.exceptions, e];
    auditVisit(rt, caller, visit, "visit_exception_recorded");
    return e;
  };

  return {
    recordVisitEvents: (input) =>
      rt.write("recordVisitEvents", input.idempotencyKey, (): RecordVisitEventsResult => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        started(visit);
        if (
          !Array.isArray(input.events) ||
          input.events.length === 0 ||
          input.events.length > EVENTS_MAX
        )
          invalid("events", `Send 1 to ${EVENTS_MAX} events.`);
        const device =
          input.deviceId ??
          rt.state.spine.devices.find(
            (d) => d.official === caller.official.key && d.state === "active",
          )?.id ??
          "unbound";
        const s = spineOf(rt, visit.id);
        for (const e of input.events) {
          if (!Number.isInteger(e?.seq) || e.seq < 0)
            invalid("events", "Each event has a sequence number.");
          if (!EVENT_KINDS.includes(e.kind)) invalid("events", "Each event has a kind.");
          if (!isIso(e.at)) invalid("events", "Each event has the device's time.");
          if (e.ref !== undefined && !REF.test(e.ref))
            invalid("events", "A reference is a key, never words.");
        }
        let accepted = 0;
        let duplicates = 0;
        for (const e of input.events) {
          if (s.events.some((x) => x.device === device && x.seq === e.seq)) {
            duplicates += 1;
            continue;
          }
          s.events = [
            ...s.events,
            {
              seq: e.seq,
              at: e.at,
              receivedAt: nowIso(rt),
              kind: e.kind,
              ...(e.ref ? { ref: e.ref } : {}),
              device,
            },
          ];
          accepted += 1;
        }
        return {
          accepted,
          duplicates,
          lastSeq: Math.max(-1, ...s.events.filter((x) => x.device === device).map((x) => x.seq)),
        };
      }),

    pauseVisit: (input) =>
      rt.write("pauseVisit", input.idempotencyKey, (): VisitModeState => {
        const { visit } = myVisit(rt, input.inspectionId);
        open(visit);
        if (!PAUSE_REASONS.includes(input.reason))
          invalid("reason", "Choose why the visit pauses.");
        const s = spineOf(rt, visit.id);
        if (s.pauses.some((p) => p.to === undefined))
          throw precondition("already_paused", "The visit is already paused.");
        const press = pressTime(rt, input.at);
        s.pauses = [...s.pauses, { from: press.iso, reason: input.reason, fromMs: press.ms }];
        return modeOf(rt, visit);
      }),

    resumeVisit: (input) =>
      rt.write("resumeVisit", input.idempotencyKey, (): VisitModeState => {
        const { visit } = myVisit(rt, input.inspectionId);
        open(visit);
        const s = spineOf(rt, visit.id);
        const paused = s.pauses.find((p) => p.to === undefined);
        if (!paused) throw precondition("not_paused", "The visit is not paused.");
        const press = pressTime(rt, input.at, paused.fromMs);
        paused.to = press.iso;
        paused.toMs = press.ms;
        return modeOf(rt, visit);
      }),

    requestHelp: (input) =>
      rt.write("requestHelp", input.idempotencyKey, (): HelpRequest => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        if (input.place !== undefined) {
          const at = input.place.at;
          if (
            !Array.isArray(at) ||
            at.length !== 2 ||
            typeof at[0] !== "number" ||
            typeof at[1] !== "number" ||
            typeof input.place.accuracyM !== "number"
          )
            invalid("place", "A position is expected.");
        }
        const e = addException(
          visit,
          caller,
          "help_requested",
          input.place
            ? { detail: { place: { at: input.place.at, accuracyM: input.place.accuracyM } } }
            : {},
        );
        const s = spineOf(rt, visit.id);
        s.stoppedReason = "help_requested";
        const v = fieldVisit(rt.state, visit);
        if (v.startedAt && !v.closed && !s.pauses.some((p) => p.to === undefined))
          s.pauses = [...s.pauses, { from: nowIso(rt), reason: "incident", fromMs: rt.nowMs() }];
        return {
          id: e.id,
          inspectionId: visit.id,
          at: e.at,
          supervisorTold: true,
          placeShared: input.place !== undefined,
          visitStopped: true,
        };
      }),

    getVisitTimeline: ({ inspectionId }) =>
      rt.read("getVisitTimeline", (): VisitTimeline => {
        const caller = reviewer(rt);
        const visit = visitInReach(rt, caller, inspectionId);
        const sp = peekSpine(rt, visit.id);
        const events = sp?.events ?? [];
        const analysis = analyseEvents(timed(events), undefined, undefined);
        const mode = modeOf(rt, visit);
        return {
          inspectionId: visit.id,
          academy: caller.world.academyRef(visit.academy),
          inspector: caller.world.officialRef(visit.inspector),
          visitKind: visit.visitKind ?? visitKindOf(visit.kind),
          entries: [...events]
            .sort((a, b) => a.seq - b.seq)
            .map((e) => ({
              seq: e.seq,
              at: e.at,
              receivedAt: e.receivedAt,
              kind: e.kind,
              ...(e.ref ? { ref: e.ref } : {}),
            })),
          stamps: sp?.stamps ?? [],
          handshake: {
            start: sp?.handshake.start ?? "not_started",
            close: sp?.handshake.close ?? "not_started",
          },
          amendments: sp?.amendments ?? [],
          incidents: (rt.state.spine.incidents ?? [])
            .filter((x) => x.inspectionId === visit.id)
            .map((x): TimelineIncident => incidentRow(rt, x)),
          pauses: (sp?.pauses ?? []).map(({ from, to, reason }) => ({
            from,
            ...(to ? { to } : {}),
            reason,
          })),
          outOfApp: analysis.outOfApp.map((o) => ({
            from: new Date(o.fromMs).toISOString(),
            ...(o.toMs ? { to: new Date(o.toMs).toISOString() } : {}),
            seconds: o.seconds,
          })),
          analysis: {
            answers: analysis.answers,
            fastAnswers: analysis.fastAnswers,
            medianSecondsPerAnswer: analysis.medianSecondsPerAnswer,
            outOfAppSeconds: analysis.outOfAppSeconds,
            onSiteSeconds: mode.onSiteSeconds,
          },
          flags: flagsOf(rt, caller, visit),
        };
      }),

    getVisitTime: ({ inspectionId }) =>
      rt.read("getVisitTime", (): VisitTime => {
        const { visit } = myVisit(rt, inspectionId);
        const v = fieldVisit(rt.state, visit);
        const mode = modeOf(rt, visit);
        return {
          inspectionId: visit.id,
          ...(v.startedAt ? { startedAt: v.startedAt } : {}),
          ...(v.closed ? { endedAt: v.closed.at } : {}),
          onSiteSeconds: mode.onSiteSeconds,
          paused: mode.mode === "paused",
          mode: mode.mode,
          ...(mode.pauseReason ? { pauseReason: mode.pauseReason } : {}),
          ...(mode.since ? { since: mode.since } : {}),
          timeAccounting: {
            retentionMonths: rulesOf(rt).timeAccountingMonths,
            keptForReview: true,
          },
        };
      }),

    getPackTimings: () =>
      rt.read("getPackTimings", (): PackTimings => {
        rt.caller("inspections");
        const all = allInspections(rt.state);
        return {
          timings: BASE_PACKS.map((p) => {
            const items = itemsOfVersion(p.versions[0]!);
            const kind: VisitKind | null = p.visitKind;
            return {
              packId: p.packId,
              visitKind: kind,
              items: items.length,
              usualMinutes: minutesOf(items),
              visits: kind
                ? all.filter(
                    (i) => i.status === "done" && (i.visitKind ?? visitKindOf(i.kind)) === kind,
                  ).length
                : 0,
            };
          }),
          defaultMinutes: VISIT_MINUTES,
        };
      }),

    listVisitTimes: (query = {}) =>
      rt.read("listVisitTimes", (): Page<VisitTimeRow> => {
        const caller = reviewer(rt);
        for (const field of ["from", "to"] as const)
          if (query[field] !== undefined && !isDate(query[field]))
            invalid(field, "A day (YYYY-MM-DD) is expected.");
        if (query.outlier !== undefined && query.outlier !== "short" && query.outlier !== "long")
          invalid("outlier", "Choose short or long.");
        const rows = timeRows(rt, caller, query).filter(
          (r) => !query.outlier || r.outlier === query.outlier,
        );
        const limit = Math.min(100, Math.max(1, query.limit ?? 25));
        const offset = decodeCursor(query.cursor, rows.length);
        return {
          items: rows.slice(offset, offset + limit),
          ...(offset + limit < rows.length ? { nextCursor: encodeCursor(offset + limit) } : {}),
          total: rows.length,
        };
      }),

    getInspectorTimes: (query = {}) =>
      rt.read("getInspectorTimes", (): InspectorTimes => {
        const caller = reviewer(rt);
        for (const field of ["from", "to"] as const)
          if (query[field] !== undefined && !isDate(query[field]))
            invalid(field, "A day (YYYY-MM-DD) is expected.");
        const rows = timeRows(rt, caller, query);
        const byInspector = new Map<string, InspectorTimeRow>();
        for (const r of rows) {
          const row = byInspector.get(r.inspector.id) ?? {
            inspector: r.inspector,
            visits: 0,
            onSiteSeconds: 0,
            packSeconds: 0,
            ratio: null,
            outliers: { short: 0, long: 0 },
          };
          row.visits += 1;
          row.onSiteSeconds += r.onSiteSeconds;
          row.packSeconds += r.packMinutes * 60;
          if (r.outlier) row.outliers[r.outlier] += 1;
          byInspector.set(r.inspector.id, row);
        }
        const inspectors = [...byInspector.values()]
          .map((r) => ({ ...r, ratio: timeRatioOf(r.onSiteSeconds, r.packSeconds / 60) }))
          .sort(
            (a, b) =>
              b.outliers.short + b.outliers.long - (a.outliers.short + a.outliers.long) ||
              b.visits - a.visits,
          );
        return {
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
          visits: rows.length,
          outliers: rows.filter((r) => r.outlier).length,
          retentionMonths: rulesOf(rt).timeAccountingMonths,
          inspectors,
        };
      }),

    reportIncident: (input) =>
      rt.write("reportIncident", input.idempotencyKey, (): IncidentRecord => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        // A danger seen at the gate, a threat, or a worry remembered after the close must never be lost to
        // "not started" or "closed": the three urgent kinds are taken on any of the inspector's own visits.
        // Every other kind still needs a visit that is under way.
        if (!URGENT_INCIDENTS.includes(input.kind)) open(visit);
        if (!INCIDENT_KINDS.includes(input.kind)) invalid("kind", "Choose what happened.");
        if (!isIso(input.at)) invalid("at", "When it happened is expected.");
        const worry = input.kind === "child_safety_worry";
        if (worry) {
          // Only the fact and the time of the report are kept: no detail of any kind is accepted (one rule with the
          // service, `incidentFieldNotAccepted`).
          const refused = incidentFieldNotAccepted(input);
          if (refused)
            invalid(
              refused.field,
              refused.reason === "text_not_accepted"
                ? "A worry about a child is not described here."
                : "A worry about a child takes no detail: say only whether the report was made.",
              refused.reason,
            );
        } else {
          const list = (v: unknown, from: readonly string[], field: string, max: number) => {
            if (
              !Array.isArray(v) ||
              v.length === 0 ||
              v.length > max ||
              !v.every((x) => from.includes(x))
            )
              invalid(field, "Choose from the list.");
          };
          list(input.actionTaken, ACTIONS, "actionTaken", ACTIONS.length);
          list(input.involved, ROLES, "involved", 6);
          if (input.ageBand !== undefined) {
            if (!AGE_BANDS.includes(input.ageBand)) invalid("ageBand", "Choose an age band.");
            if (!input.involved!.includes("athlete"))
              invalid("ageBand", "An age band goes with an athlete.");
          }
          if (input.groupKey !== undefined && !GROUP_KEY.test(input.groupKey))
            invalid(
              "groupKey",
              "Choose one of the academy's groups (such as u10, mixed or adult).",
            );
          if (input.where === undefined || !PLACES.includes(input.where))
            invalid("where", "Choose where it happened.");
          if (input.note !== undefined) {
            const note = String(input.note).trim();
            if (note.length > 300) invalid("note", "At most 300 characters.");
            refuseAPerson("note", note);
          }
        }
        if (input.statutoryReportMade !== undefined && !worry)
          invalid("statutoryReportMade", "This is only for a worry about a child.");
        const at = nowIso(rt);
        // The device's time is kept, but never later than the server's: it is not refused for being old (a worry noticed
        // offline may arrive days late) or ahead (a phone that runs fast), and `receivedAt` says when it really arrived.
        const deviceAt =
          Date.parse(input.at) > rt.nowMs() ? at : new Date(Date.parse(input.at)).toISOString();
        // The duty officer is alerted by a record that waits in the supervisors' exceptions inbox: the measure
        // for an immediate danger, a request for help for a threat to the inspector. Nothing else alerts them.
        const route = incidentRouteOf(input.kind);
        const e =
          route?.dutyOfficerException === "incident_measure"
            ? addException(visit, caller, "incident_measure", {
                measure: { state: "waiting_duty_officer" },
              })
            : route?.dutyOfficerException === "help_requested"
              ? addException(visit, caller, "help_requested")
              : undefined;
        const statutory =
          input.kind === "child_safety_worry" ? { by: caller.official.key, at } : undefined;
        const stored = {
          id: nextId(rt, "inc"),
          inspectionId: visit.id,
          kind: input.kind,
          official: caller.official.key,
          at: deviceAt,
          receivedAt: at,
          actionTaken: [...(input.actionTaken ?? [])] as IncidentAction[],
          involved: [...(input.involved ?? [])] as InvolvedRole[],
          ...(input.ageBand ? { ageBand: input.ageBand } : {}),
          ...(input.groupKey ? { groupKey: input.groupKey } : {}),
          ...(input.where ? { where: input.where } : {}),
          ...(input.note ? { note: String(input.note).trim() } : {}),
          ...(input.statutoryReportMade && statutory ? { statutoryReport: statutory } : {}),
          ...(e ? { exceptionId: e.id } : {}),
        };
        rt.state.spine.incidents = [...rt.state.spine.incidents, stored];
        // The line says only that an incident was reported on this visit: never its kind, a person or a detail.
        auditVisit(rt, caller, visit, "incident_reported");
        // A worry about a child's safety reaches the safeguarding lead as an alert: a count and the academy
        // (only that role learns which), nothing of the child or the report, which keeps only its fact and time.
        if (worry) {
          const raised = rt.state.raisedAlerts ?? [];
          rt.state.raisedAlerts = [
            ...raised,
            {
              id: nextId(rt, "alr"),
              serial: String(9000 + raised.length + 1),
              level: "serious",
              signal: "safeguarding_alert",
              academy: visit.academy as AcademyKey,
              // The sample world's own local time, as every alert's `since` is (the list appends the
              // authority's offset): never a UTC instant.
              since: LOCAL_NOW,
              params: { count: 1 },
              safeguarding: true,
              assignedTo: "safeguarding",
            },
          ];
        }
        // An immediate danger is also a row of the alerts domain: pinned, serious, given to the duty officer, holding
        // the academy and a count and never the note, a person or what was done. The measure still waits in the
        // exceptions inbox; the alert follows its rule, so an official who switched the rule off gets the measure only.
        if (
          input.kind === "immediate_danger" &&
          adminOf(rt).alertRules.immediate_danger?.enabled !== false
        ) {
          const raised = rt.state.raisedAlerts ?? [];
          rt.state.raisedAlerts = [
            ...raised,
            {
              id: nextId(rt, "alr"),
              serial: String(9000 + raised.length + 1),
              level: "serious",
              signal: "immediate_danger",
              academy: visit.academy as AcademyKey,
              since: LOCAL_NOW,
              params: { count: 1 },
              pinned: true,
              assignedTo: "licensing",
            },
          ];
        }
        return {
          incidentId: stored.id,
          inspectionId: visit.id,
          kind: input.kind,
          at: deviceAt,
          receivedAt: at,
          dutyOfficerAlerted: dutyOfficerAlertedOf(input.kind, e ? { exceptionId: e.id } : {}),
          ...(e?.measure ? { measure: { state: e.measure.state } } : {}),
          ...(input.kind === "child_safety_worry"
            ? {
                statutoryReport: input.statutoryReportMade
                  ? {
                      recorded: true,
                      by: caller.world.officialRef(caller.official.key),
                      at,
                    }
                  : { recorded: false },
              }
            : {}),
        };
      }),

    getVisitRules: () =>
      rt.read("getVisitRules", (): VisitRules => {
        const caller = rt.caller();
        return rulesOf(rt, caller.official.can.manageSettings);
      }),

    saveVisitRules: (input) =>
      rt.write("saveVisitRules", input.idempotencyKey, (): VisitRules => {
        const caller = rt.caller();
        if (!caller.official.can.manageSettings)
          throw new ApiError("permission_denied", "Your role cannot change the rules for visits.");
        checkRevision(rt.state, "visit_rules", input.revision);
        const int = (v: unknown, field: string, min: number, max: number) => {
          if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
            invalid(field, `A whole number from ${min} to ${max}.`);
          return v as number;
        };
        const next = { ...rt.state.spine.rules };
        if (input.presenceLock !== undefined) {
          if (input.presenceLock !== "on" && input.presenceLock !== "off")
            invalid("presenceLock", "Choose on or off.");
          // A lock is only as strong as the proof of the phone: with only the simulated proof it stays off.
          if (
            input.presenceLock === "on" &&
            rulesOf(rt).presenceLock !== "on" &&
            !presenceLockMayBeOn(rt.deviceProof)
          )
            throw precondition(
              "simulated_proof_only",
              "The presence lock needs a real proof of the device; this version only has the demo's simulated one.",
            );
          next.presenceLock = input.presenceLock;
        }
        for (const field of [
          "placeMarginMeters",
          "attemptsBeforeNotice",
          "reviewSamplePct",
          "mysteryRevealDays",
          "maxVisitsPerInspectorInARow",
          "reportDays",
          "licenceCodeValidMinutes",
          "mysteryExtensionMaxMinutes",
          "foreignUnsentMaxDays",
          "immediateMeasureHours",
          "immediateMeasureSecondPersonHours",
          "supervisorCodeMinutes",
          "codeAttempts",
          "pressWindowHours",
          "presenceChallengeMinutes",
          "deviceBindingMinutes",
        ] as const) {
          const value = input[field];
          if (value === undefined) continue;
          const { min, max } = VISIT_RULES_LIMITS[field];
          next[field] = int(value, field, min, max);
        }
        const changed = Object.keys(next).some(
          (k) =>
            (next as Record<string, unknown>)[k] !==
            (rt.state.spine.rules as Record<string, unknown>)[k],
        );
        // The numbers that are not saved here (kept months) are the same on both sides.
        const kept = { timeAccountingMonths: rulesOf(rt).timeAccountingMonths };
        // Loosening the control on a visit asks for a second factor; keeping or tightening it does not.
        if (
          changed &&
          weakensVisitRules(
            { ...DEFAULT_RULES, ...rt.state.spine.rules, ...kept },
            { ...DEFAULT_RULES, ...next, ...kept },
          )
        )
          rt.requireStepUpFor("security_setting");
        if (changed) {
          rt.state.spine.rules = next;
          bumpRevision(rt.state, "visit_rules");
          auditVisit(rt, caller, null, "visit_rules_saved");
        }
        return rulesOf(rt, true);
      }),

    listVisitReviews: (query = {}) =>
      rt.read("listVisitReviews", (): Page<VisitReview> => {
        const caller = reviewer(rt);
        const rows = reviewRows(rt, caller).filter(
          (r) =>
            (!query.state || r.state === query.state) &&
            (!query.flag || r.flags.includes(query.flag)),
        );
        const limit = Math.min(100, Math.max(1, query.limit ?? 25));
        const offset = decodeCursor(query.cursor, rows.length);
        return {
          items: rows.slice(offset, offset + limit),
          ...(offset + limit < rows.length ? { nextCursor: encodeCursor(offset + limit) } : {}),
          total: rows.length,
        };
      }),

    decideVisitReview: (input: DecideVisitReviewInput) =>
      rt.write("decideVisitReview", input.idempotencyKey, (): VisitReview => {
        const caller = reviewer(rt);
        const row = reviewRows(rt, caller).find((r) => r.id === input.reviewId);
        if (!row) throw new ApiError("not_found", "Not found.");
        if (
          allInspections(rt.state).find((i) => i.id === row.inspectionId)?.inspector ===
          caller.official.key
        )
          throw precondition("same_approver", "Nobody decides the review of their own visit.");
        if (row.state === "decided")
          throw precondition("already_decided", "That review was already decided.");
        if (!["accepted", "needs_follow_up", "escalated"].includes(input.decision))
          invalid("decision", "Choose a decision.");
        let reason: string | undefined;
        if (reviewDecisionNeedsReason(input.decision, row.flags) || input.reason !== undefined) {
          const text = String(input.reason ?? "").trim();
          if (text.length < 10 || text.length > 500)
            invalid("reason", "Say why, in 10 to 500 characters.");
          refuseAPerson("reason", text);
          reason = text;
        }
        rt.state.spine.reviews = {
          ...rt.state.spine.reviews,
          [row.inspectionId]: {
            decision: input.decision,
            by: caller.official.key,
            at: nowIso(rt),
            ...(reason ? { reason } : {}),
          },
        };
        auditVisit(rt, caller, visitInReach(rt, caller, row.inspectionId), "visit_review_decided");
        return reviewRows(rt, caller).find((r) => r.id === input.reviewId)!;
      }),
  };
}
