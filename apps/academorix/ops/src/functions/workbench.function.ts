import type {
  OperatorChange,
  OperatorJobs,
  OperatorRequestLogEntry,
  OperatorTenantDetail,
  OperatorTicket,
} from "@academorix/api";

import { academyAttention, type AttentionKind } from "./dashboard.function.ts";

/*
 * The Ops workbench (R1-108a), pure: one academy's technical facts and what needs an operator's
 * eye there, plus a read-only diagnostics record an engineer can copy into a ticket. The facts come
 * from the academy's detail read and from reads the console already has (jobs and dead letters,
 * the support inbox, the flag change history), each cut to this academy.
 *
 * The diagnostics keep ids, codes, states, counts and times only: no owner or staff name, no
 * address, no reason text, no note body, no ticket text or route, no provider error, no setting
 * value and no amount (all are free text a person wrote, or may name someone). The request log
 * (ACA-2445) goes in as method, path pattern, outcome code and times only: every id or value in a
 * path becomes `:id`, and no session, grant, member or operator is named.
 */

/** The usage meters an academy's plan limits. */
export const METERS = ["branches", "athletes", "staffLogins"] as const;
export type Meter = (typeof METERS)[number];

/** Ticket states that still wait on someone. */
const OPEN_TICKET = new Set(["open", "waiting_on_member"]);

/** What the workbench reads beside the academy's detail; null = that read is not there (yet). */
export interface WorkbenchReads {
  jobs?: OperatorJobs | null;
  /** One page of the support inbox (every academy's): only this academy's are kept. */
  tickets?: readonly OperatorTicket[] | null;
  /** This academy's flag changes (Change history, source `flags`). */
  changes?: readonly OperatorChange[] | null;
  /** The pages of this academy's request log read so far (the read is for one academy). */
  requests?: readonly OperatorRequestLogEntry[] | null;
}

/** A path segment kept as written: a lowercase word of the route itself (`athletes`, `go-live`). */
const ROUTE_WORD = /^[a-z][a-z-]*[a-z]$|^[a-z]$/;
/** A public id (`ath_…`), a UUID or any other value that stands for one record. */
const ID_LIKE =
  /^[a-z]{2,8}_[0-9a-z]{26}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A served path as its pattern: the route's own words stay, every other segment (an id, a number,
 * a slug, a date, an email or anything else typed into a path) becomes `:id`; the query is dropped.
 * A special-category route already arrives as `/<service>/…` and keeps its ellipsis.
 */
export function routePattern(route: string): string {
  const path = route.split(/[?#]/, 1)[0] ?? "";
  const segments = path
    .split("/")
    .filter((s) => s !== "")
    .map((s) => (s === "…" ? s : !ID_LIKE.test(s) && ROUTE_WORD.test(s) ? s : ":id"));
  return `/${segments.join("/")}`;
}

export type WorkbenchSignalKind =
  | AttentionKind
  | "at_limit"
  | "dead_letters"
  | "failed_jobs"
  | "open_tickets"
  | "special_access";

export interface WorkbenchSignal {
  id: string;
  kind: WorkbenchSignalKind;
  severity: "danger" | "warning";
  /** How many (dead letters, failed jobs, open tickets, special grants); null otherwise. */
  count: number | null;
  /** Days left / overdue / in setup, as on the dashboard; null otherwise. */
  days: number | null;
  /** The meter at or over its limit (`at_limit` only). */
  meter: Meter | null;
}

/** This academy's rows of a list that holds every academy's. */
const mine = <T extends { tenantId: string }>(rows: readonly T[] | null | undefined, id: string) =>
  rows ? rows.filter((r) => r.tenantId === id) : null;

/** The workbench's lists, each cut to this academy (null where the read is missing). */
export function workbenchLists(d: OperatorTenantDetail, r: WorkbenchReads = {}) {
  const id = d.tenant.id;
  return {
    deadLetters: mine(r.jobs?.deadLetters, id),
    jobs: mine(r.jobs?.jobs, id),
    tickets: mine(r.tickets, id),
    changes: r.changes ? r.changes.filter((c) => c.tenantId === id) : null,
  };
}

const ORDER: readonly WorkbenchSignalKind[] = [
  "no_safeguarding_lead",
  "trial_ended",
  "past_due",
  "suspended",
  "dead_letters",
  "special_access",
  "at_limit",
  "failed_jobs",
  "open_tickets",
  "trial_ending",
  "read_only",
  "cancelling",
  "closing",
  "stuck_setup",
];

/**
 * What needs attention in this one academy, most serious first. The account states are the
 * dashboard's own (`academyAttention`, so the two pages never disagree); the rest are this
 * academy's dead letters, failed jobs, open tickets, a meter at its plan limit and open
 * special-category support access.
 */
export function workbenchAttention(
  d: OperatorTenantDetail,
  r: WorkbenchReads,
  now: number,
): WorkbenchSignal[] {
  const a = d.tenant;
  const out: WorkbenchSignal[] = academyAttention(
    [a],
    d.subscription ? [d.subscription] : [],
    now,
  ).map((x) => ({
    id: x.id,
    kind: x.kind,
    severity: x.severity,
    count: null,
    days: x.days,
    meter: null,
  }));
  const add = (
    kind: WorkbenchSignalKind,
    severity: "danger" | "warning",
    count: number | null,
    meter: Meter | null = null,
  ) =>
    out.push({ id: meter ? `${kind}:${meter}` : kind, kind, severity, count, days: null, meter });

  const lists = workbenchLists(d, r);
  if (lists.deadLetters?.length) add("dead_letters", "danger", lists.deadLetters.length);
  const failed = lists.jobs?.filter((j) => j.status === "failed").length ?? 0;
  if (failed) add("failed_jobs", "warning", failed);
  const open = lists.tickets?.filter((t) => OPEN_TICKET.has(t.status)).length ?? 0;
  if (open) add("open_tickets", "warning", open);
  const special = d.grants.filter((g) => g.special).length;
  if (special) add("special_access", "warning", special);
  for (const m of METERS) {
    const used = a.usage[m];
    const limit = a.limits[m];
    if (used !== null && limit !== null && used >= limit) add("at_limit", "warning", null, m);
  }
  return out.sort(
    (x, y) =>
      ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind) ||
      METERS.indexOf(x.meter ?? "branches") - METERS.indexOf(y.meter ?? "branches"),
  );
}

export interface Diagnostics {
  academy: {
    id: string;
    slug: string;
    status: string;
    plan: string | null;
    planStatus: string | null;
    trialEndsAt: string | null;
    country: string | null;
    dataRegion: string;
    createdAt: string;
    live: boolean | null;
    liveAt: string | null;
  };
  usage: OperatorTenantDetail["tenant"]["usage"];
  limits: OperatorTenantDetail["tenant"]["limits"];
  flags: { key: string; value: boolean | number | string | null; updatedAt: string }[];
  grants: { id: string; scope: string; special: boolean; expiresAt: string }[];
  /** The operator trail as action codes and times; a note is only "note". */
  trail: { kind: string; action: string | null; at: string }[];
  /** The signal kinds the workbench shows, most serious first. */
  attention: { kind: string; severity: string; count: number | null; meter: string | null }[];
  /** Dead letters: channel and codes, never the recipient, title or provider error. */
  deadLetters:
    | {
        id: string;
        channel: string;
        kind: string;
        category: string;
        attempts: number;
        failedAt: string;
      }[]
    | null;
  /** Background jobs of the last 24 hours: kind, state and progress, never the error. */
  jobs:
    | {
        id: string;
        kind: string;
        status: string;
        done: number;
        total: number | null;
        startedAt: string;
        updatedAt: string;
      }[]
    | null;
  /** Support tickets: codes, app version and times, never the text or the route. */
  tickets:
    | {
        id: string;
        status: string;
        category: string;
        surface: string;
        appVersion: string;
        locale: string;
        createdAt: string;
        updatedAt: string;
      }[]
    | null;
  /** Flag changes: which key on which layer and when, never the values, reason or who. */
  changes: { key: string | null; layer: string | null; at: string }[] | null;
  /**
   * The request log support served here (ACA-2445): method, path pattern, outcome code and
   * times, never a session, grant, member or operator; null when it was not read.
   */
  requests:
    | {
        method: string;
        route: string;
        outcome: string | null;
        at: string;
        endedAt: string | null;
        durationMs: number | null;
      }[]
    | null;
}

/** The workbench cut down to the diagnostics record (see the header for what is left out). */
export function diagnostics(
  d: OperatorTenantDetail,
  r: WorkbenchReads = {},
  now: number = Date.now(),
): Diagnostics {
  const a = d.tenant;
  const lists = workbenchLists(d, r);
  return {
    academy: {
      id: a.id,
      slug: a.slug,
      status: a.status,
      plan: a.plan,
      planStatus: a.planStatus,
      trialEndsAt: a.trialEndsAt,
      country: a.country,
      dataRegion: a.dataRegion,
      createdAt: a.createdAt,
      live: a.live,
      liveAt: a.liveAt,
    },
    usage: a.usage,
    limits: a.limits,
    flags: d.flags.map((f) => ({ key: f.key, value: f.value, updatedAt: f.updatedAt })),
    grants: d.grants.map((g) => ({
      id: g.id,
      scope: g.scope,
      special: g.special,
      expiresAt: g.expiresAt,
    })),
    trail: d.log.map((e) => ({ kind: e.kind, action: e.action, at: e.at })),
    attention: workbenchAttention(d, r, now).map((s) => ({
      kind: s.kind,
      severity: s.severity,
      count: s.count,
      meter: s.meter,
    })),
    deadLetters:
      lists.deadLetters?.map((x) => ({
        id: x.id,
        channel: x.channel,
        kind: x.kind,
        category: x.category,
        attempts: x.attempts,
        failedAt: x.failedAt,
      })) ?? null,
    jobs:
      lists.jobs?.map((j) => ({
        id: j.id,
        kind: j.kind,
        status: j.status,
        done: j.done,
        total: j.total,
        startedAt: j.startedAt,
        updatedAt: j.updatedAt,
      })) ?? null,
    tickets:
      lists.tickets?.map((t) => ({
        id: t.id,
        status: t.status,
        category: t.category,
        surface: t.surface,
        appVersion: t.appVersion,
        locale: t.locale,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      })) ?? null,
    changes: lists.changes?.map((c) => ({ key: c.key, layer: c.layer, at: c.at })) ?? null,
    requests:
      r.requests?.map((x) => ({
        method: x.method,
        route: routePattern(x.route),
        outcome: x.outcome,
        at: x.at,
        endedAt: x.endedAt,
        durationMs: x.endedAt ? Math.max(0, Date.parse(x.endedAt) - Date.parse(x.at)) : null,
      })) ?? null,
  };
}

/** The diagnostics as the text the Copy button puts on the clipboard. */
export const diagnosticsText = (
  d: OperatorTenantDetail,
  r: WorkbenchReads = {},
  now: number = Date.now(),
): string => JSON.stringify(diagnostics(d, r, now), null, 2);
