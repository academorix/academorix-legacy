import type {
  AlertDetail,
  AlertDismissReason,
  AlertRow,
  AlertsApi,
  AlertsQuery,
  AlertsView,
} from "../contracts/alerts";
import type { AlertEntity } from "../contracts/entities";
import type { AlertLevel, OfficialRef } from "../contracts/common";
import { ApiError } from "../core/errors";
import { decodeCursor, encodeCursor } from "./paging";
import { refuseAPerson } from "./academy-notes";
import { PACK } from "./academies-data";
import { recordAudit } from "./admin-state";
import {
  ALERT_SEEDS,
  raisedSeed,
  isDismissed,
  seedLeaf,
  type AlertSeed,
  type StoredAlert,
} from "./alerts-data";
import { BASE_ACADEMIES, LEAF_OFFICE, LOCAL_NOW, type LeafSlot, type OfficialKey } from "./base";
import { allInspections } from "./inspections-data";
import { privacyFor } from "./privacy";
import { notFound } from "./reach";
import type { Caller, FixtureRuntime, FixtureState } from "./runtime";
import { triageTimesShared } from "./shows";
import type { World } from "./world";

/*
 * ALERTS domain on sample data (board CcAlerts). Every call starts with the section and cuts to
 * the caller's reach before it counts or filters. A safeguarding alert is a row that says only
 * that it exists, unless the caller is the safeguarding role; for anyone else its academy is never
 * sent, never matched by a search and never opens (`not_found`).
 */

const RANK: Record<AlertLevel, number> = { serious: 0, warning: 1, info: 2 };
const REASONS: readonly AlertDismissReason[] = [
  "handled_in_case",
  "figures_wrong",
  "not_a_risk",
  "other",
];
const NOTE_MIN = 20;

/** The alerts this authority's links can raise: none about a triage time where it is not shared. */
const raisable = (state: FixtureState): readonly AlertSeed[] => [
  ...(triageTimesShared(state) ? ALERT_SEEDS : ALERT_SEEDS.filter((a) => !a.triageTime)),
  ...(state.raisedAlerts ?? []).map(raisedSeed),
];

const storedOf = (state: FixtureState, id: string): StoredAlert => state.alerts[id] ?? {};

const numberOf = (world: World, seed: AlertSeed) =>
  `${world.def.refs.alert}-${seed.since.slice(0, 4)}-${seed.serial}`;

const restrictedFor = ({ official }: Caller, seed: AlertSeed) =>
  Boolean(seed.safeguarding) && !official.can.viewSafeguardingByAcademy;

function assigneeOf(world: World, seed: AlertSeed, state: FixtureState): OfficialRef | null {
  const stored = storedOf(state, seed.id);
  const key = stored.assignedTo !== undefined ? stored.assignedTo : (seed.assignedTo ?? null);
  return key ? world.officialRef(key as OfficialKey) : null;
}

function dismissedOf(world: World, seed: AlertSeed, state: FixtureState) {
  const demo = storedOf(state, seed.id).dismissed;
  if (demo)
    return { by: world.officialRef(demo.by as OfficialKey), at: demo.at, reason: demo.reason };
  if (seed.dismissed)
    return {
      by: world.officialRef(seed.dismissed.by),
      at: world.at(seed.dismissed.at),
      reason: seed.dismissed.reason,
    };
  return null;
}

export function alertRow(caller: Caller, seed: AlertSeed, state: FixtureState): AlertRow {
  const { world, official } = caller;
  const restricted = restrictedFor(caller, seed);
  const academy = seed.academy && !restricted ? world.academy(seed.academy) : null;
  const leaf = seedLeaf(seed);
  const stored = storedOf(state, seed.id);
  const dismissed = dismissedOf(world, seed, state);
  const acknowledged = stored.acknowledged
    ? { by: world.officialRef(stored.acknowledged.by as OfficialKey), at: stored.acknowledged.at }
    : null;
  const manage = official.can.manageAlerts && !restricted && !dismissed;
  return {
    id: seed.id,
    number: numberOf(world, seed),
    level: seed.level,
    signal: seed.signal,
    academy: academy ? { id: academy.id, name: academy.name } : null,
    params: seed.params(world),
    since: world.at(seed.since),
    restricted,
    canOpen: !restricted && official.can.sections.includes("alerts"),
    pinned: Boolean(seed.pinned),
    areaId: restricted ? null : world.areaOf[leaf].id,
    officeId: restricted ? null : world.officeOf[officeSlotOf(leaf)].id,
    assignedTo: assigneeOf(world, seed, state),
    acknowledged,
    dismissed,
    can: { acknowledge: manage && !acknowledged, assign: manage, dismiss: manage },
  };
}

const officeSlotOf = (leaf: LeafSlot) => LEAF_OFFICE[leaf];

/** The alerts the caller can see at all: in reach, and on the authority's links. */
function visibleSeeds(caller: Caller, state: FixtureState): AlertSeed[] {
  return raisable(state).filter((a) => caller.official.leaves.includes(seedLeaf(a)));
}

function seedFor(caller: Caller, id: string, state: FixtureState): AlertSeed {
  const seed = visibleSeeds(caller, state).find((a) => a.id === id);
  if (!seed) throw notFound();
  return seed;
}

const compare = (_state: FixtureState) => (x: AlertSeed, y: AlertSeed) => {
  if (Boolean(x.pinned) !== Boolean(y.pinned)) return x.pinned ? -1 : 1;
  if (x.level !== y.level) return RANK[x.level] - RANK[y.level];
  return y.since.localeCompare(x.since) || x.id.localeCompare(y.id);
};

function listView(
  caller: Caller,
  state: FixtureState,
  query: AlertsQuery,
  scope: readonly LeafSlot[],
) {
  const { world, official } = caller;
  const inReach = visibleSeeds(caller, state);
  const mine = (a: AlertSeed) => assigneeOf(world, a, state)?.id === official.id;
  const open = inReach.filter((a) => !isDismissed(state, a));
  const counts = {
    open: open.length,
    serious: open.filter((a) => a.level === "serious").length,
    mine: open.filter(mine).length,
    dismissed: inReach.length - open.length,
  };
  const tab = query.tab ?? "open";
  const q = query.search?.trim().toLowerCase() ?? "";
  const rows = inReach
    .filter((a) => scope.includes(seedLeaf(a)))
    .filter((a) => (tab === "dismissed" ? isDismissed(state, a) : !isDismissed(state, a)))
    .filter((a) => (tab === "mine" ? mine(a) : true))
    .filter((a) => !query.level || a.level === query.level)
    .filter((a) => !query.signal || a.signal === query.signal)
    .filter((a) => {
      if (!query.assignee) return true;
      const who = assigneeOf(world, a, state);
      return query.assignee === "unassigned" ? !who : who?.id === query.assignee;
    })
    .filter((a) => {
      if (!q) return true;
      if (numberOf(world, a).toLowerCase().includes(q)) return true;
      // A restricted alert's academy is never matched: a search must not give it away.
      if (!a.academy || restrictedFor(caller, a)) return false;
      return Object.values(world.academy(a.academy).name).some((n) => n.toLowerCase().includes(q));
    })
    .sort(
      tab === "dismissed"
        ? (x, y) =>
            (dismissedOf(world, y, state)?.at ?? "").localeCompare(
              dismissedOf(world, x, state)?.at ?? "",
            )
        : compare(state),
    );
  return { rows, counts, inReach };
}

function listAlerts(rt: FixtureRuntime, query: AlertsQuery): AlertsView {
  const caller = rt.caller("alerts");
  const { world, official } = caller;
  const { cursor, limit = 25, scope } = query;
  const leaves = rt.leavesFor(caller, scope);
  if (limit < 1 || limit > 100)
    throw new ApiError("invalid_argument", "The limit is 1 to 100.", [
      { field: "limit", message: "1 to 100" },
    ]);
  const start = decodeCursor(cursor);
  const { rows, counts, inReach } = listView(caller, rt.state, query, leaves);
  if (start > rows.length) decodeCursor(encodeCursor(start), rows.length);
  const assignees = world.officials
    .filter((o) => o.can.manageAlerts && o.leaves.some((l) => official.leaves.includes(l)))
    .map((o) => world.officialRef(o.key));
  return {
    items: rows.slice(start, start + limit).map((a) => alertRow(caller, a, rt.state)),
    nextCursor: start + limit < rows.length ? encodeCursor(start + limit) : undefined,
    total: rows.length,
    counts,
    assignees,
    signals: [...new Set(inReach.map((a) => a.signal))],
    workedOutAt: world.workedOutAt,
  };
}

function manager(rt: FixtureRuntime): Caller {
  const caller = rt.caller("alerts");
  if (!caller.official.can.manageAlerts)
    throw new ApiError("permission_denied", "Your role cannot change alerts.");
  return caller;
}

const refused = (message: string, reason: string) =>
  new ApiError("failed_precondition", message, [], reason);

/** The alert for a write: in reach, not restricted for this caller, still open. */
function openAlertFor(caller: Caller, id: string, state: FixtureState): AlertSeed {
  const seed = seedFor(caller, id, state);
  if (restrictedFor(caller, seed)) throw notFound();
  if (isDismissed(state, seed)) throw refused("This alert was dismissed.", "already_dismissed");
  return seed;
}

function alertState(rt: FixtureRuntime, id: string): StoredAlert {
  rt.state.alerts = rt.state.alerts ?? {};
  rt.state.alerts[id] = rt.state.alerts[id] ?? {};
  return rt.state.alerts[id]!;
}

// ---------------------------------------------------------------------------------------------
// The drawer
// ---------------------------------------------------------------------------------------------

const RULE_KEY: Record<AlertSeed["signal"], string> = {
  sessions_below_ratio: "sessions_below_ratio",
  appeal_decision_due: "appeal_decision_due",
  licence_expiring: "licence_expiring",
  licence_lapsed: "licence_lapsed",
  report_late: "report_late",
  weather_alert: "weather_alert",
  corrective_overdue: "corrective_overdue",
  credential_expired: "credential_expired",
  safeguarding_alert: "safeguarding_alert",
  immediate_danger: "immediate_danger",
  evidence_overdue: "evidence_overdue",
  complaint_logged: "complaint_logged",
  unlicensed_operator: "unlicensed_operator",
};

function detailOf(caller: Caller, seed: AlertSeed, state: FixtureState): AlertDetail {
  const { world } = caller;
  const stored = storedOf(state, seed.id);
  const academy = seed.academy ? world.academy(seed.academy) : null;
  const base = academy ? BASE_ACADEMIES[academy.key] : null;
  const p = privacyFor(world.profile);
  const story: AlertDetail["story"][number][] = [];
  const dismissed = dismissedOf(world, seed, state);
  if (dismissed)
    story.push({
      at: dismissed.at,
      text: { key: "dismissed", params: { reason: dismissed.reason } },
      by: dismissed.by,
    });
  if (stored.assignedTo)
    story.push({
      at: world.at(LOCAL_NOW),
      text: { key: "assigned" },
      by: world.officialRef(stored.assignedTo as OfficialKey),
    });
  if (stored.acknowledged)
    story.push({
      at: stored.acknowledged.at,
      text: { key: "acknowledged" },
      by: world.officialRef(stored.acknowledged.by as OfficialKey),
    });

  let figures: AlertDetail["figures"] = [];
  let byAgeBand: AlertDetail["byAgeBand"] = [];
  let history: AlertDetail["history"] = [];
  if (seed.id === "alr_ratio_falcons") {
    figures = [
      {
        key: "sessions_run",
        value: 31,
        hint: { key: "range_of_days", params: { from: "2026-11-09", to: "2026-11-14" } },
      },
      {
        key: "below_ratio",
        value: 4,
        hint: { key: "pct_of_sessions", params: { pct: 13 } },
      },
      { key: "tolerance", value: 2, hint: { key: "pct_of_sessions", params: { pct: 5 } } },
    ];
    byAgeBand = [
      { band: "8_11", below: 3, of: 18 },
      { band: "12_15", below: 1, of: 13 },
    ];
    history = [
      ["2026-10-11", 0],
      ["2026-10-18", 1],
      ["2026-10-25", 3],
      ["2026-11-01", 2],
      ["2026-11-08", 3],
      ["2026-11-14", 4],
    ].map(([weekOf, value]) => ({ weekOf: weekOf as string, value: value as number }));
    const visit = allInspections(state).find(
      (i) =>
        i.academy === "falcons" && i.date === world.now.slice(0, 10) && i.kind === "unannounced",
    );
    if (visit && caller.official.can.sections.includes("inspections"))
      story.push({
        at: world.at("2026-11-12T10:00:00"),
        text: { key: "inspection_planned", params: { time: visit.time } },
        by: world.officialRef("inspector_c"),
        opens: { kind: "inspection", id: visit.id },
      });
    if (caller.official.can.sections.includes("cases"))
      story.push({
        at: world.at("2026-10-28T09:00:00"),
        text: { key: "warning_issued", params: { caseId: `${world.def.refs.case}-2026-031` } },
        by: world.officialRef("licensing"),
        opens: { kind: "case", id: `${world.def.refs.case}-2026-031` },
      });
    story.push({
      at: world.at("2026-10-20T02:00:00"),
      text: { key: "raised_sessions", params: { below: 3, of: 30 } },
      by: world.officialRef("inspector_c"),
    });
  } else {
    story.push({ at: world.at(seed.since), text: { key: "raised" } });
  }

  return {
    rule: {
      key: RULE_KEY[seed.signal],
      ...(seed.signal === "sessions_below_ratio" ? { params: { pct: 5 } } : {}),
    },
    ...(seed.signal === "sessions_below_ratio"
      ? {
          standardKey: "health_safety.sessions_within_ratio" as const,
          packVersion: PACK.version,
        }
      : {}),
    figures,
    byAgeBand,
    history,
    story,
    ...(academy && base
      ? {
          academy: { id: academy.id, name: academy.name },
          standing: {
            band: academy.band,
            score: academy.score,
            licenceStatus: academy.licence.status,
            sports: academy.sports,
            athletes: academy.athletes === null ? null : p.count(academy.athletes),
          },
        }
      : {}),
  };
}

/** The drawer's alert (ENTITIES domain). A restricted or unknown alert answers `not_found`. */
export function alertEntity(caller: Caller, id: string, state: FixtureState): AlertEntity {
  const { world } = caller;
  const seed = seedFor(caller, id, state);
  if (restrictedFor(caller, seed)) throw notFound();
  const row = alertRow(caller, seed, state);
  const leaf = seedLeaf(seed);
  const { official } = caller;
  const open = !row.dismissed;
  return {
    kind: "alert",
    id: seed.id,
    number: row.number,
    level: seed.level,
    signal: seed.signal,
    academy: row.academy,
    areaId: world.areaOf[leaf].id,
    params: row.params,
    since: row.since,
    restricted: false,
    assignedTo: row.assignedTo,
    acknowledged: row.acknowledged,
    dismissed: row.dismissed,
    detail: detailOf(caller, seed, state),
    related: [
      ...(seed.academy ? [{ kind: "academy" as const, id: world.academy(seed.academy).id }] : []),
      { kind: "area" as const, id: world.areaOf[leaf].id },
    ],
    can: {
      acknowledge: row.can.acknowledge,
      assign: row.can.assign,
      planInspection: open && official.can.planInspections && Boolean(seed.academy),
      openCase: open && official.can.issueCaseSteps && Boolean(seed.academy),
      dismiss: row.can.dismiss,
    },
  };
}

// ---------------------------------------------------------------------------------------------

export function alertsFixture(rt: FixtureRuntime): AlertsApi {
  return {
    listAlerts: (query = {}) => rt.read("listAlerts", () => listAlerts(rt, query)),

    acknowledgeAlert: ({ alertId, idempotencyKey }) =>
      rt.write("acknowledgeAlert", idempotencyKey, () => {
        const caller = manager(rt);
        const seed = openAlertFor(caller, alertId, rt.state);
        const stored = alertState(rt, seed.id);
        if (!stored.acknowledged) {
          stored.acknowledged = { by: caller.official.key, at: caller.world.at(LOCAL_NOW) };
          recordAudit(rt, caller, LOCAL_NOW, {
            kind: "decision",
            what: { key: "alert_acknowledged" },
            academy: seed.academy && !seed.safeguarding ? seed.academy : "all",
            reference: numberOf(caller.world, seed),
          });
        }
        return alertRow(caller, seed, rt.state);
      }),

    assignAlert: ({ alertId, officialId, idempotencyKey }) =>
      rt.write("assignAlert", idempotencyKey, () => {
        const caller = manager(rt);
        const seed = openAlertFor(caller, alertId, rt.state);
        let key: string | null = null;
        if (officialId !== null) {
          const to = caller.world.officials.find((o) => o.id === officialId);
          if (!to || !to.can.manageAlerts) throw notFound();
          // The assignee must be able to open it: in reach, and the lead for a safeguarding alert.
          if (!to.leaves.includes(seedLeaf(seed)))
            throw refused("This official cannot see this alert.", "assignee_out_of_reach");
          if (seed.safeguarding && !to.can.viewSafeguardingByAcademy)
            throw refused("Only the safeguarding lead takes this alert.", "assignee_not_lead");
          key = to.key;
        }
        alertState(rt, seed.id).assignedTo = key;
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "decision",
          what: { key: "alert_assigned" },
          academy: seed.academy && !seed.safeguarding ? seed.academy : "all",
          reference: numberOf(caller.world, seed),
        });
        return alertRow(caller, seed, rt.state);
      }),

    dismissAlert: ({ alertId, reason, note, ifReturns, idempotencyKey }) =>
      rt.write("dismissAlert", idempotencyKey, () => {
        const caller = manager(rt);
        const seed = openAlertFor(caller, alertId, rt.state);
        refuseAPerson("note", note);
        const details = [];
        if (!REASONS.includes(reason))
          details.push({ field: "reason", message: "Choose a reason" });
        if (ifReturns !== "next_week" && ifReturns !== "only_if_worse")
          details.push({ field: "ifReturns", message: "Choose what happens if it comes back" });
        if (note.trim().length < NOTE_MIN)
          details.push({ field: "note", message: `Write at least ${NOTE_MIN} characters` });
        if (details.length)
          throw new ApiError("invalid_argument", "The dismissal is incomplete.", details);
        alertState(rt, seed.id).dismissed = {
          by: caller.official.key,
          at: caller.world.at(LOCAL_NOW),
          reason,
          note: note.trim(),
          ifReturns,
        };
        recordAudit(rt, caller, LOCAL_NOW, {
          kind: "decision",
          what: { key: "alert_dismissed", params: { reason } },
          academy: seed.academy && !seed.safeguarding ? seed.academy : "all",
          reference: numberOf(caller.world, seed),
        });
        return alertRow(caller, seed, rt.state);
      }),
  };
}
