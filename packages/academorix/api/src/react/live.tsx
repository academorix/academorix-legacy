import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useRealtime } from "./collaboration";

/*
 * Live tables. The server's `/live/changes` feed says "resource X, id Y changed" (ids only,
 * already filtered to the caller's tenant and granted scopes); this maps the resource to the
 * react-query key prefixes that show it and invalidates them, debounced. react-query refetches
 * only the queries on screen and marks the rest stale, so every list built on these hooks
 * updates without per-table work.
 *
 *   useLiveInvalidation(tenantId)   mount once, inside the signed-in app (null = off)
 *
 * Without a realtime connection (fixture builds, tests) it does nothing.
 */

/** Query-key prefixes to refresh, per resource key of `record-changed` v1 (services/platform/live). */
export type LiveResourceKeys = Readonly<Record<string, readonly (readonly string[])[]>>;

export const LIVE_RESOURCE_KEYS: LiveResourceKeys = {
  athlete: [
    ["admin", "athletes"],
    ["admin", "athletePage"],
    ["admin", "athlete"],
    ["admin", "households"],
    ["admin", "overview"],
    ["athlete"],
    ["family"],
    ["rosters"],
    ["data"],
  ],
  event: [
    ["schedule", "board"],
    ["events"],
    ["event"],
    ["admin", "events"],
    ["facilities", "venues"], // the live Venue page: what is on now
    ["admin", "overview"],
    ["coachToday"],
    ["team"],
    ["family"],
    ["data"],
  ],
  season: [
    ["admin", "seasons"],
    ["admin", "season"],
    ["admin", "structure"],
    ["admin", "rollover"],
    ["tenant"],
    ["tenancy"],
    ["rosters"],
    ["data"],
  ],
  scope: [
    ["tenancy"],
    ["tenant"],
    ["regions"],
    ["admin", "structure"],
    ["admin", "branch-staff"],
    ["admin", "overview"],
    ["data"],
  ],
  team: [
    ["admin", "teams"],
    ["admin", "structure"],
    ["team"],
    ["myTeams"],
    ["rosters"],
    ["tenancy"],
    ["data"],
  ],
  // Tenancy: the sport overlay (enable, terminology, attributes) and staff records.
  sport: [["admin", "sports"], ["admin", "structure"], ["tenant"], ["events"], ["event"]],
  // Staff official photos (2026-11-14): a review, a new photo or a leaver refreshes the links and
  // the review queue.
  staff: [
    ["admin", "staff"],
    ["admin", "branch-staff"],
    ["admin", "staffPhotos"],
    ["staffPhoto"],
    ["team"],
    ["myTeams"],
  ],
  // People: transfer requests and decisions.
  transfer: [["admin", "transfers"], ["admin", "athlete"], ["admin", "athletePage"], ["rosters"]],
  // People: family invites (sent, accepted, declined, resent, revoked, on paper).
  family_invite: [["invites"], ["admin", "athlete"], ["admin", "athletePage"], ["family"]],
  // Scheduling: private-session bookings and coach availability.
  private_booking: [["privateSessions"]],
  private_coach: [["privateSessions"]],
  // Tenancy: the academy theme and commercial (billing) regions.
  theme: [["theming"], ["tenant"], ["config", "member"]],
  region: [["regions"], ["tenancy"], ["data"], ["commerce"]],
  // Finance › Invoices is a Refine list (`["data", …, "invoices", "list"]`), so it needs "data" too.
  invoice: [["admin", "invoices"], ["admin", "overview"], ["commerce"], ["data"]],
  // The live Venue page and wall screen show "13 of 14 in": a register or check-in change refreshes them.
  attendance: [
    ["registers"],
    ["coachToday"],
    ["event"],
    ["admin", "overview"],
    ["facilities", "venues"],
  ],
  enrollment: [
    ["rosters"],
    ["admin", "athletes"],
    ["admin", "athletePage"],
    ["admin", "athlete"],
    ["admin", "teams"],
    ["team"],
    ["data"],
  ],
  checkin: [["frontDesk"], ["registers"], ["facilities", "venues"]],
  visitor: [["frontDesk"]],
  day_pass: [["frontDesk"]],
  approval: [["frontDesk"]],
  // A venue's shape published or restored (`venue`): the model and the live state redraw.
  // The model and the versions are generated reads, keyed under their own names (facilities.tsx).
  venue: [
    ["facilities", "venues"],
    ["facilities", "venueModel"],
    ["facilities", "venueVersions"],
  ],
  facility: [["facilities"]],
  facility_block: [["facilities"]],
  facility_booking: [["facilities"]],
  // Row 2.34: recurring hires, ladders, gradings, curricula.
  facility_hire_series: [["facilities"]],
  ladder: [["competition"]],
  grading: [["development"], ["athlete"]],
  curriculum: [["studio"]],
  document: [["documents"]],
  document_template: [["documents"]],
  signature_request: [["documents"]],
  competition: [["competition"]],
  fixture: [["competition"], ["family"]],
  // Family feed (row 2.63): matches and standings for their athletes' teams.
  // Match Day (plan §16): the match log, the role-shaped live view and the match reports too.
  match: [
    ["competition"],
    ["events"],
    ["event"],
    ["family"],
    ["matchLog"],
    ["matchLive"],
    ["matchReports"],
  ],
  standing: [["competition"]],
  registration_window: [
    ["admin", "structure"],
    ["admin", "seasons"],
    ["admin", "season"],
  ],
  age_rule: [
    ["admin", "structure"],
    ["admin", "seasons"],
    ["admin", "season"],
  ],
  expense: [["finance"]],
  expense_category: [["finance"]],
  vendor: [["finance"]],
  pay_run: [["finance"]],
  recurring_expense: [["finance"]],
  goal: [["goals"], ["development"]],
  award: [["development"]],
  pathway: [["development"]],
  scouting_note: [["development"]],
  development_card: [["development"]],
  player_card: [["development"]],
  campaign: [["marketing"]],
  audience: [["marketing"]],
  automation: [["marketing"]],
  marketing_template: [["marketing"]],
  support_ticket: [["support"]],
  // Member-targeted (`memberChange`): only the recipient's own connection hears these.
  // The notification inbox, its unread badge and the member's alerts.
  notification: [["notifications"]],
  // One of the member's own background jobs moved (V2): the jobs centre and the bell's group.
  background_job: [["notifications", "jobs"]],
  // A payer's own invoice or payment changed (family pay screens, wallet, receipts).
  payer_invoice: [["commerce"], ["family"]],
};

/** The distinct key prefixes for `resources` (unknown resources contribute nothing). */
export function liveKeysFor(
  resources: Iterable<string>,
  map: LiveResourceKeys = LIVE_RESOURCE_KEYS,
): string[][] {
  const seen = new Map<string, string[]>();
  for (const r of resources) {
    if (!Object.hasOwn(map, r)) continue;
    for (const k of map[r]!) {
      const id = JSON.stringify(k);
      if (!seen.has(id)) seen.set(id, [...k]);
    }
  }
  return [...seen.values()];
}

export interface InvalidationBatcher {
  /** One resource changed. */
  add(resource: string): void;
  /** Everything the map knows may have changed (after a reconnect). */
  addAll(): void;
  /** Drop anything pending and stop. */
  dispose(): void;
}

export interface BatcherOptions {
  flush(keys: string[][]): void;
  map?: LiveResourceKeys;
  /** Quiet period before a flush. */
  delayMs?: number;
  /** A burst never holds a flush back longer than this. */
  maxWaitMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  now?: () => number;
}

/**
 * Collects changed resources and flushes their key prefixes once the burst is quiet for
 * `delayMs` (default 400 ms), or at the latest `maxWaitMs` (2 s) after the first change.
 */
export function createInvalidationBatcher(o: BatcherOptions): InvalidationBatcher {
  const map = o.map ?? LIVE_RESOURCE_KEYS;
  const delay = o.delayMs ?? 400;
  const maxWait = o.maxWaitMs ?? 2_000;
  const set = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clear = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const now = o.now ?? Date.now;
  const pending = new Set<string>();
  let timer: unknown = null;
  let burstStart = 0;
  let disposed = false;

  const flush = () => {
    timer = null;
    const keys = liveKeysFor(pending, map);
    pending.clear();
    if (keys.length) o.flush(keys);
  };
  // Each change restarts the quiet period, but never past `maxWait` from the burst's first.
  const arm = () => {
    const t = now();
    if (timer === null) burstStart = t;
    else clear(timer);
    timer = set(flush, Math.max(0, Math.min(delay, burstStart + maxWait - t)));
  };

  return {
    add(resource) {
      if (disposed || !Object.hasOwn(map, resource)) return;
      pending.add(resource);
      arm();
    },
    addAll() {
      if (disposed) return;
      for (const r of Object.keys(map)) pending.add(r);
      arm();
    },
    dispose() {
      disposed = true;
      if (timer !== null) clear(timer);
      timer = null;
      pending.clear();
    },
  };
}

/**
 * Invalidate the queries a change touches, while `tenantId` is set and a realtime connection
 * exists. Switching tenant reopens the feed (the server reads the tenant from the session).
 */
export function useLiveInvalidation(
  tenantId: string | null | undefined,
  map: LiveResourceKeys = LIVE_RESOURCE_KEYS,
): void {
  const realtime = useRealtime();
  const qc = useQueryClient();
  useEffect(() => {
    if (!realtime || !tenantId) return;
    const batcher = createInvalidationBatcher({
      map,
      flush: (keys) => {
        for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
      },
    });
    let off: () => void = () => undefined;
    try {
      off = realtime.changes().subscribe({
        change: (c) => batcher.add(c.resource),
        reconnected: () => batcher.addAll(),
      });
    } catch {
      // no live feed on this build: tables refresh on their own fetches
    }
    return () => {
      off();
      batcher.dispose();
    };
  }, [realtime, tenantId, qc, map]);
}
