import { randomUUID } from "node:crypto";
import { withTenant } from "@academorix/db";

import { can } from "../../lib/authz";
import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import type { ActionContext, ActionResult, Caller, Em } from "../../lib/kit/action";
import { PROVIDERS, providerConfig } from "./config";
import { publishBusy, schedulingSink } from "./core";
import { CalendarConnectionRow, StaffLinkRow, type CalendarConnection } from "./entities";
import { getOrm } from "./orm";
import { overlayEnabled, setOverlayEnabled } from "./settings-read";
import type { CalendarSyncStateWire, PrefsRequest } from "./wire";

/*
 * The calendar-sync STATE the settings screen reads — one call for "who is connected, what may
 * I do, is the overlay on" (the app's `calendarSync()` / `setCalendarSyncPrefs()`).
 *
 *   - a coach sees their own connections; a manager (`events.manage`) also sees the status of
 *     everyone's (provider, state, last sync, switches — never tokens, never an event);
 *   - only the owner changes a connection's switches (`not_found` for anyone else's link);
 *   - `canConnect` = the caller is a staff member (a `staff_links` row, fed by tenancy);
 *   - `overlayEnabled` is the caller's own preference for the console agenda's busy blocks.
 *
 * Both endpoints are generated (service.declaration.ts); what is here is the plain functions the
 * generated wrappers call. The wire types are in wire.ts.
 */

const LABEL: Record<string, string> = { google: "Google Calendar", microsoft: "Outlook Calendar" };

const STATUS: Record<string, string> = {
  connected: "connected",
  needs_reconnect: "needs_reauth",
  revoked: "disconnected",
};

/** The caller's calendar state in the active tenant. Exported for the preferences endpoint and tests. */
export async function calendarState(
  a: AuthData & { tenantID: string },
): Promise<CalendarSyncStateWire> {
  const orm = await getOrm();
  const overlay = await overlayEnabled(a);
  return withTenant(orm, a, (em) => readCalendarState(em, a, overlay));
}

/** The state read inside a tenant transaction; `overlay` was read before it (the settings call). */
async function readCalendarState(
  em: Em,
  a: AuthData & { tenantID: string },
  overlay: boolean,
): Promise<CalendarSyncStateWire> {
  const manager = can(a, "events.manage", null);
  const rows = await em.find(
    CalendarConnectionRow,
    manager
      ? { status: { $ne: "pending" } }
      : { userId: a.userID as never, status: { $ne: "pending" } },
    { orderBy: { createdAt: "asc" } },
  );
  const staff = await em.find(StaffLinkRow, {}, { orderBy: { staffId: "asc" } });
  const staffOf = new Map<string, { id: string; name: string }>();
  for (const s of staff)
    if (!staffOf.has(s.userId as string))
      staffOf.set(s.userId as string, { id: s.staffId as string, name: s.staffName });
  return {
    links: rows.map((c) => {
      const s = staffOf.get(c.userId as string);
      return {
        id: c.id as string,
        staffId: s?.id ?? "",
        staffName: s?.name || "Coach",
        provider: c.provider,
        status: STATUS[c.status] ?? "disconnected",
        accountHint: LABEL[c.provider] ?? c.provider,
        connectedAt: c.createdAt.toISOString(),
        lastSyncedAt: c.lastSyncAt?.toISOString() ?? null,
        pushSessions: c.pushEnabled,
        readFreeBusy: c.freeBusyEnabled,
        channelExpiresAt: c.channelExpiresAt?.toISOString() ?? null,
        error: c.statusReason ?? null,
        mine: (c.userId as string) === a.userID,
      };
    }),
    overlayEnabled: overlay,
    canConnect: staffOf.has(a.userID),
    providers: PROVIDERS.map((p) => {
      const cfg = providerConfig(p);
      return {
        provider: p,
        label: LABEL[p] ?? p,
        available: Boolean(cfg.clientId && cfg.redirectUri),
      };
    }),
  };
}

/** Input read of `calendarSync`: the caller's overlay switch, a settings call made before the transaction. */
export function prepareCalendarSync(a: Caller): Promise<boolean> {
  return overlayEnabled(a);
}

/** Body of `calendarSync`: the caller's calendar state (connections, whether they may connect, the overlay). */
export function calendarSyncHandler(
  { a, em }: ActionContext,
  overlay: boolean,
): Promise<CalendarSyncStateWire> {
  return readCalendarState(em, a, overlay);
}

/** Input check of `setCalendarSyncPrefs`: a switch needs a link, after the permission and before the replay. */
export function prepareSetCalendarSyncPrefs(req: PrefsRequest): void {
  if (
    req.linkId === undefined &&
    (req.pushSessions !== undefined || req.readFreeBusy !== undefined)
  )
    throw coded.invalidArgument(
      "calendar_sync_pushsessions_readfreebusy_need_linkid",
      "pushSessions / readFreeBusy need a linkId",
    );
}

/** First step inside the replay of `setCalendarSyncPrefs`: the caller's overlay switch (a settings call). */
export async function saveOverlayPref(a: Caller, req: PrefsRequest): Promise<void> {
  if (req.overlayEnabled !== undefined)
    await setOverlayEnabled(
      a,
      req.overlayEnabled,
      req.idempotencyKey ?? `calendar-overlay-${randomUUID()}`,
    );
}

/** What the transaction of `setCalendarSyncPrefs` changed: the link, and whether busy times must be republished. */
export type PrefsChange = { row: CalendarConnection; busy: boolean } | null;

/** Body of `setCalendarSyncPrefs`: one own connection's switches; the audit line is the draft. */
export async function setCalendarSyncPrefsHandler(
  { a, em }: ActionContext,
  req: PrefsRequest,
  _checked?: void,
  _saved?: void,
): Promise<ActionResult<PrefsChange>> {
  const now = new Date();
  let link: PrefsChange = null;
  if (req.linkId !== undefined) {
    const row = await em.findOne(CalendarConnectionRow, {
      id: req.linkId as never,
      userId: a.userID as never,
    });
    if (!row || row.status === "pending")
      throw coded.notFound("calendar_sync_calendar_link_not_found", "calendar link not found");
    if (req.pushSessions !== undefined) row.pushEnabled = req.pushSessions;
    if (req.readFreeBusy !== undefined) row.freeBusyEnabled = req.readFreeBusy;
    row.updatedAt = now;
    link = { row, busy: req.readFreeBusy !== undefined && row.status === "connected" };
  }
  await em.flush();
  return {
    out: link,
    audit: {
      scopePath: "root",
      target: {
        type: "calendar_connection",
        id: req.linkId ?? a.userID,
        label: req.linkId ? "switches" : "overlay",
      },
      changes: [
        ...(req.overlayEnabled !== undefined
          ? [
              {
                field: "overlayEnabled",
                after: String(req.overlayEnabled),
                class: "internal" as const,
              },
            ]
          : []),
        ...(req.pushSessions !== undefined
          ? [
              {
                field: "pushSessions",
                after: String(req.pushSessions),
                class: "internal" as const,
              },
            ]
          : []),
        ...(req.readFreeBusy !== undefined
          ? [
              {
                field: "readFreeBusy",
                after: String(req.readFreeBusy),
                class: "internal" as const,
              },
            ]
          : []),
      ],
    },
  };
}

/** After the commit and before the audit line of `setCalendarSyncPrefs`: republish the busy times. */
export async function publishPrefsBusy(
  a: Caller,
  _req: PrefsRequest,
  out: PrefsChange,
): Promise<void> {
  if (out?.busy) await publishBusy(a.tenantID, out.row, schedulingSink);
}

/** After the audit line of `setCalendarSyncPrefs`: the new state. */
export function finishSetCalendarSyncPrefs(
  _out: PrefsChange,
  a: Caller,
): Promise<CalendarSyncStateWire> {
  return calendarState(a);
}
