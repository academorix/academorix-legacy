import { withTenant } from "@academorix/db";

import { api, type Header } from "encore.dev/api";

import { can, tenantCaller } from "../../lib/authz";
import type { AuthData } from "../../lib/auth-data";
import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { PROVIDERS, providerConfig } from "./config";
import { publishBusy, schedulingSink } from "./core";
import {
  CalendarConnectionRow,
  CalendarPrefRow,
  StaffLinkRow,
  type CalendarConnection,
} from "./entities";
import { getOrm } from "./orm";

/*
 * The calendar-sync STATE the settings screen reads — one call for "who is connected, what may
 * I do, is the overlay on" (the app's `calendarSync()` / `setCalendarSyncPrefs()`).
 *
 *   - a coach sees their own connections; a manager (`events.manage`) also sees the status of
 *     everyone's (provider, state, last sync, switches — never tokens, never an event);
 *   - only the owner changes a connection's switches (`not_found` for anyone else's link);
 *   - `canConnect` = the caller is a staff member (a `staff_links` row, fed by tenancy);
 *   - `overlayEnabled` is the caller's own preference for the console agenda's busy blocks.
 */

export interface CalendarLinkWire {
  id: string;
  staffId: string;
  staffName: string;
  provider: string;
  /** connected | needs_reauth | disconnected */
  status: string;
  /** What we know of the linked account: the provider (the OAuth grant stores no address). */
  accountHint: string;
  connectedAt: string | null;
  lastSyncedAt: string | null;
  pushSessions: boolean;
  readFreeBusy: boolean;
  channelExpiresAt: string | null;
  error: string | null;
  /** The caller's own link — only this one can be switched or disconnected. */
  mine: boolean;
}

export interface CalendarSyncStateWire {
  links: CalendarLinkWire[];
  overlayEnabled: boolean;
  canConnect: boolean;
  providers: { provider: string; label: string; available: boolean }[];
}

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
  const manager = can(a, "events.manage", null);
  return withTenant(orm, a, async (em) => {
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
    const pref = await em.findOne(CalendarPrefRow, { userId: a.userID as never });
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
      overlayEnabled: pref?.overlayEnabled ?? true,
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
  });
}

/** The caller's calendar state: connections, whether they may connect, the overlay switch. */
export const calendarSync = api(
  { expose: true, auth: true, method: "GET", path: "/calendar-sync" },
  async (): Promise<CalendarSyncStateWire> => guard(async () => calendarState(tenantCaller())),
);

interface PrefsRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  /** The caller's own console preference. */
  overlayEnabled?: boolean;
  /** One of the caller's own connections (`calendarSync().links[].id`) … */
  linkId?: string;
  /** … and its switches: write our sessions into it / read its free-busy. */
  pushSessions?: boolean;
  readFreeBusy?: boolean;
}

/** Change the overlay preference and / or one own connection's switches; answers the new state. */
export const setCalendarSyncPrefs = api(
  { expose: true, auth: true, method: "PUT", path: "/calendar-sync/preferences" },
  async (req: PrefsRequest): Promise<CalendarSyncStateWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (
        req.linkId === undefined &&
        (req.pushSessions !== undefined || req.readFreeBusy !== undefined)
      )
        throw coded.invalidArgument(
          "calendar_sync_pushsessions_readfreebusy_need_linkid",
          "pushSessions / readFreeBusy need a linkId",
        );
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "setCalendarSyncPrefs", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const changed = await withTenant(orm, a, async (em) => {
            if (req.overlayEnabled !== undefined) {
              const pref = await em.findOne(CalendarPrefRow, { userId: a.userID as never });
              if (pref) {
                pref.overlayEnabled = req.overlayEnabled;
                pref.updatedAt = now;
              } else
                em.create(CalendarPrefRow, {
                  tenantId: a.tenantID as never,
                  userId: a.userID as never,
                  overlayEnabled: req.overlayEnabled,
                  updatedAt: now,
                });
            }
            let link: { row: CalendarConnection; busy: boolean } | null = null;
            if (req.linkId !== undefined) {
              const row = await em.findOne(CalendarConnectionRow, {
                id: req.linkId as never,
                userId: a.userID as never,
              });
              if (!row || row.status === "pending")
                throw coded.notFound(
                  "calendar_sync_calendar_link_not_found",
                  "calendar link not found",
                );
              if (req.pushSessions !== undefined) row.pushEnabled = req.pushSessions;
              if (req.readFreeBusy !== undefined) row.freeBusyEnabled = req.readFreeBusy;
              row.updatedAt = now;
              link = { row, busy: req.readFreeBusy !== undefined && row.status === "connected" };
            }
            await em.flush();
            return link;
          });
          if (changed?.busy) await publishBusy(a.tenantID, changed.row, schedulingSink);
          await recordAudit(a, a.tenantID, {
            action: "calendar_connection.updated",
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
            idempotencyKey: req.idempotencyKey ?? null,
          });
          return calendarState(a);
        },
      );
    }),
);
