import type { AgeBand, Page } from "../contracts/common";
import type {
  DecideVisitReviewInput,
  HelpRequest,
  IncidentAction,
  IncidentKind,
  IncidentPlace,
  IncidentRecord,
  InvolvedRole,
  PackTimings,
  PauseReason,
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
import {
  analyseEvents,
  inRandomSample,
  reviewFlagsOf,
  visitKindOf,
  type TimedEvent,
} from "../checklist";
import { ApiError } from "../core/errors";
import { refuseAPerson } from "./academy-notes";
import { LOCAL_NOW, LOCAL_TODAY } from "./base";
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
  nowIso,
  peekSpine,
  precondition,
  reviewer,
  rulesOf,
  spineOf,
  visitInReach,
} from "./spine";
import type { StoredException, StoredSpineVisit } from "./spine-data";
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

export function visitModeFixture(rt: FixtureRuntime): VisitModeApi {
  const started = (visit: InspectionRecord) => {
    const v = fieldVisit(rt.state, visit);
    if (!v.startedAt) throw precondition("not_started", "Start the visit first.");
    return v;
  };
  const open = (visit: InspectionRecord) => {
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
        s.pauses = [...s.pauses, { from: nowIso(rt), reason: input.reason, fromMs: rt.nowMs() }];
        return modeOf(rt, visit);
      }),

    resumeVisit: (input) =>
      rt.write("resumeVisit", input.idempotencyKey, (): VisitModeState => {
        const { visit } = myVisit(rt, input.inspectionId);
        open(visit);
        const s = spineOf(rt, visit.id);
        const paused = s.pauses.find((p) => p.to === undefined);
        if (!paused) throw precondition("not_paused", "The visit is not paused.");
        paused.to = nowIso(rt);
        paused.toMs = rt.nowMs();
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
            typeof at[1] !== "number"
          )
            invalid("place", "A position is expected.");
        }
        const e = addException(visit, caller, "help_requested");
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

    reportIncident: (input) =>
      rt.write("reportIncident", input.idempotencyKey, (): IncidentRecord => {
        const { caller, visit } = myVisit(rt, input.inspectionId);
        open(visit);
        if (!INCIDENT_KINDS.includes(input.kind)) invalid("kind", "Choose what happened.");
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
          if (!input.involved.includes("athlete"))
            invalid("ageBand", "An age band goes with an athlete.");
        }
        if (input.groupKey !== undefined && !GROUP_KEY.test(input.groupKey))
          invalid("groupKey", "Choose one of the academy's groups (such as u10, mixed or adult).");
        if (!isIso(input.at)) invalid("at", "When it happened is expected.");
        if (!PLACES.includes(input.where)) invalid("where", "Choose where it happened.");
        if (input.note !== undefined) {
          if (input.kind === "child_safety_worry")
            invalid("note", "A worry about a child is not described here.", "text_not_accepted");
          const note = String(input.note).trim();
          if (note.length > 300) invalid("note", "At most 300 characters.");
          refuseAPerson("note", note);
        }
        if (input.statutoryReportMade !== undefined && input.kind !== "child_safety_worry")
          invalid("statutoryReportMade", "This is only for a worry about a child.");
        const at = nowIso(rt);
        const alerts = input.kind === "immediate_danger" || input.kind === "threat_to_inspector";
        const e =
          input.kind === "immediate_danger"
            ? addException(visit, caller, "incident_measure", {
                measure: { state: "waiting_duty_officer" },
              })
            : undefined;
        const statutory =
          input.kind === "child_safety_worry" ? { by: caller.official.key, at } : undefined;
        const stored = {
          id: nextId(rt, "inc"),
          inspectionId: visit.id,
          kind: input.kind,
          official: caller.official.key,
          at: input.at,
          actionTaken: [...input.actionTaken] as IncidentAction[],
          involved: [...input.involved] as InvolvedRole[],
          ...(input.ageBand ? { ageBand: input.ageBand } : {}),
          ...(input.groupKey ? { groupKey: input.groupKey } : {}),
          where: input.where,
          ...(input.note ? { note: String(input.note).trim() } : {}),
          ...(input.statutoryReportMade && statutory ? { statutoryReport: statutory } : {}),
          ...(e ? { exceptionId: e.id } : {}),
        };
        rt.state.spine.incidents = [...rt.state.spine.incidents, stored];
        return {
          incidentId: stored.id,
          inspectionId: visit.id,
          kind: input.kind,
          at: input.at,
          dutyOfficerAlerted: alerts,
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
          next.presenceLock = input.presenceLock;
        }
        if (input.placeMarginMeters !== undefined)
          next.placeMarginMeters = int(input.placeMarginMeters, "placeMarginMeters", 20, 1000);
        if (input.attemptsBeforeNotice !== undefined)
          next.attemptsBeforeNotice = int(
            input.attemptsBeforeNotice,
            "attemptsBeforeNotice",
            1,
            10,
          );
        if (input.reviewSamplePct !== undefined)
          next.reviewSamplePct = int(input.reviewSamplePct, "reviewSamplePct", 0, 100);
        if (input.mysteryRevealDays !== undefined)
          next.mysteryRevealDays = int(input.mysteryRevealDays, "mysteryRevealDays", 1, 90);
        if (input.maxVisitsPerInspectorInARow !== undefined)
          next.maxVisitsPerInspectorInARow = int(
            input.maxVisitsPerInspectorInARow,
            "maxVisitsPerInspectorInARow",
            1,
            10,
          );
        if (input.reportDays !== undefined)
          next.reportDays = int(input.reportDays, "reportDays", 1, 60);
        const changed = Object.keys(next).some(
          (k) =>
            (next as Record<string, unknown>)[k] !==
            (rt.state.spine.rules as Record<string, unknown>)[k],
        );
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
        if (row.state === "decided")
          throw precondition("already_decided", "That review was already decided.");
        if (!["accepted", "needs_follow_up", "escalated"].includes(input.decision))
          invalid("decision", "Choose a decision.");
        let reason: string | undefined;
        if (input.decision !== "accepted" || input.reason !== undefined) {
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
