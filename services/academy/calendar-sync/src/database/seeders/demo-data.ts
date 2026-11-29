import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { coded } from "../../../../../lib/errors";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "../../../../../lib/seed/tenant-data";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { publishBusy, schedulingSink } from "../../modules/calendar_sync/services/core";
import { BusyItemRow, CalendarConnectionRow, PushedEventRow } from "../entities/entities";
import { getOrm } from "../orm";

/*
 * Demo-world bookkeeping on this service's own database (services/lib/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/calendar-sync/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return {
      service: "calendar-sync",
      tables: await countTenantRows(await getOrm(), req.tenantIds),
    };
  },
);

// --- demo writer -------------------------------------------------------------------------------

export interface DemoCalendarRequest {
  /** Public tenant id (`ten_…`) of a demo tenant (server-built by the demo-world run). */
  tenantId: string;
  /** The coach's user id (`usr_…`); calendar-sync must already link them to a staff record. */
  userId: string;
  /** Busy intervals the sandbox calendar "holds" (times only — never a title). */
  busy: { start: string; end: string }[];
  /** Our sessions the sandbox calendar shows as written into it. */
  pushedEventIds: string[];
}

/**
 * A sandbox calendar link for a demo coach, without OAuth: the demo world has no provider
 * credentials, so no token is ever stored. The link is `needs_reconnect` (token columns null —
 * exactly what `flagReconnect` leaves), so no worker ever tries to use it; it carries the busy
 * times it last synced (hashed sandbox ids), the sessions it holds, and feeds scheduling's
 * busy blocks through the real sink. Idempotent per (user, provider). Demo environments only.
 */
export const seedDemoCalendar = api(
  { expose: false, method: "POST", path: "/internal/calendar-sync/demo/sandbox" },
  async (
    req: DemoCalendarRequest,
  ): Promise<{ connectionId: string; busy: number; pushed: number; staff: number }> => {
    assertDemoSeedAllowed();
    fromPublicId("user", req.userId);
    for (const b of req.busy)
      if (!(Date.parse(b.end) > Date.parse(b.start)))
        throw coded.invalidArgument(
          "calendar_sync_busy_interval_must_end_after",
          "a busy interval must end after it starts",
        );
    const orm = await getOrm();
    const now = new Date();
    const c = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
      let link = await em.findOne(CalendarConnectionRow, {
        userId: req.userId as never,
        provider: "google",
      });
      if (!link) {
        link = em.create(CalendarConnectionRow, {
          id: newPublicId("calendarLink") as never,
          tenantId: req.tenantId as never,
          userId: req.userId as never,
          provider: "google",
          status: "needs_reconnect",
          pushEnabled: true,
          freeBusyEnabled: true,
          tokenKeyId: null,
          tokenBlob: null,
          tokenExpiresAt: null,
          syncToken: null,
          channelId: null,
          channelResourceId: null,
          channelExpiresAt: null,
          lastSyncAt: new Date(now.getTime() - 2 * 3_600_000),
          statusReason: "Demo sandbox calendar (demo-calendar@example.com) — reconnect to sync",
          createdAt: new Date(now.getTime() - 14 * 86_400_000),
          updatedAt: now,
        });
        await em.flush();
      }
      for (const [i, b] of req.busy.entries()) {
        const itemKey = sha256Hex(`demo-sandbox-${link.id}-${i}`);
        const row = await em.findOne(BusyItemRow, { connectionId: link.id, itemKey });
        if (row) Object.assign(row, { startsAt: new Date(b.start), endsAt: new Date(b.end) });
        else
          em.create(BusyItemRow, {
            connectionId: link.id,
            itemKey,
            tenantId: req.tenantId as never,
            startsAt: new Date(b.start),
            endsAt: new Date(b.end),
          });
      }
      for (const eventId of req.pushedEventIds) {
        const row = await em.findOne(PushedEventRow, {
          connectionId: link.id,
          eventId: eventId as never,
        });
        if (!row)
          em.create(PushedEventRow, {
            connectionId: link.id,
            eventId: eventId as never,
            tenantId: req.tenantId as never,
            externalId: `demo-sandbox-${sha256Hex(eventId).slice(0, 24)}`,
            updatedAt: now,
          });
      }
      await em.flush();
      return link;
    });
    const fed = await publishBusy(req.tenantId, c, schedulingSink);
    return {
      connectionId: c.id as string,
      busy: req.busy.length,
      pushed: req.pushedEventIds.length,
      staff: fed.staff,
    };
  },
);
