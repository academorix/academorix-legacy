import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { scheduling } from "~encore/clients";

import { sessionChanged, type SessionChangedV1 } from "../../../../../scheduling/src/infra/topics";
import { authAs } from "../../../../../../lib/synthetic-auth";
import type { Provider } from "../services/config";
import {
  accessToken,
  calendarSyncRequested,
  channelTarget,
  openChannel,
  ReconnectRequired,
  runSync,
} from "../services/core";
import {
  CalendarConnectionRow,
  PushedEventRow,
  StaffLinkRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { deleteEvent, renewMicrosoft, upsertEvent, type PushEvent } from "../functions/providers";

/*
 * The moving parts: push notifications in (Google channel / Graph subscription → the sync
 * queue), the sync worker, the session writer (scheduling's session-changed → the coach's
 * calendar) and the renewal cron for channels close to expiry.
 */

// --- push notifications (PUBLIC by necessity: the providers call them) --------------------------------

async function readBody(req: AsyncIterable<Buffer | string>): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : c;
    size += b.length;
    if (size > 256_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Google: headers only. `sync` is the handshake; anything else means "something changed". */
export async function acceptGoogleNotification(h: {
  channelId?: string;
  channelToken?: string;
  resourceState?: string;
}): Promise<"queued" | "ignored"> {
  if (!h.channelId || !h.channelToken) return "ignored";
  const t = await channelTarget(h.channelId, h.channelToken);
  if (!t || h.resourceState === "sync") return "ignored";
  await calendarSyncRequested.publish({ ...t, reason: "notification" });
  return "queued";
}

/** Graph: `validationToken` echo on create; otherwise `value[]` checked against clientState. */
export async function acceptMicrosoftNotification(body: string): Promise<number> {
  let parsed: { value?: { subscriptionId?: string; clientState?: string }[] };
  try {
    parsed = JSON.parse(body) as typeof parsed;
  } catch {
    return 0;
  }
  let queued = 0;
  const seen = new Set<string>();
  for (const n of parsed.value ?? []) {
    if (!n.subscriptionId || !n.clientState) continue;
    const t = await channelTarget(n.subscriptionId, n.clientState);
    if (!t || seen.has(t.connectionId)) continue;
    seen.add(t.connectionId);
    await calendarSyncRequested.publish({ ...t, reason: "notification" });
    queued++;
  }
  return queued;
}

const header = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export const googleNotify = api.raw(
  { expose: true, auth: false, method: "POST", path: "/integrations/calendar/google/notify" },
  async (req, resp) => {
    try {
      await acceptGoogleNotification({
        channelId: header(req.headers["x-goog-channel-id"]),
        channelToken: header(req.headers["x-goog-channel-token"]),
        resourceState: header(req.headers["x-goog-resource-state"]),
      });
    } catch (e) {
      warn("google calendar notification failed", {
        error: e instanceof Error ? e.name : "unknown",
      });
    }
    resp.statusCode = 200;
    resp.end();
  },
);

export const microsoftNotify = api.raw(
  { expose: true, auth: false, method: "POST", path: "/integrations/calendar/microsoft/notify" },
  async (req, resp) => {
    const url = new URL(req.url ?? "/", "http://notify.local");
    const validation = url.searchParams.get("validationToken");
    if (validation) {
      resp.statusCode = 200;
      resp.setHeader("content-type", "text/plain");
      resp.end(validation.slice(0, 1024));
      return;
    }
    try {
      await acceptMicrosoftNotification(await readBody(req));
    } catch (e) {
      warn("graph notification failed", { error: e instanceof Error ? e.name : "unknown" });
    }
    resp.statusCode = 202;
    resp.end();
  },
);

// --- the sync worker -------------------------------------------------------------------------------------

export const _sync = new Subscription(calendarSyncRequested, "calendar-sync-worker", {
  handler: async (msg) => {
    try {
      await runSync(msg.tenantId, msg.connectionId);
    } catch (e) {
      if (e instanceof ReconnectRequired) return;
      throw e;
    }
  },
  retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 5 },
});

// --- writing our sessions into coaches' calendars ---------------------------------------------------------

export interface SessionFacts {
  title: string;
  startsAt: string;
  endsAt: string;
  venue: string | null;
  status: string;
  coachStaffIds: string[];
}

export type SessionLookup = (tenantId: string, eventId: string) => Promise<SessionFacts | null>;

export const schedulingLookup: SessionLookup = async (tenantId, eventId) => {
  try {
    const s = await scheduling.sessionInfo(
      { eventId },
      { authData: authAs({ tenantID: tenantId, name: "Calendar sync" }) },
    );
    return {
      title: s.event.title,
      startsAt: s.event.startsAt,
      endsAt: s.event.endsAt,
      venue: s.event.venue || null,
      status: s.event.status,
      coachStaffIds: s.coachStaffIds,
    };
  } catch {
    return null;
  }
};

/** Mirror one session into every connected, push-enabled calendar of its coaches. */
export async function pushSession(
  msg: Pick<SessionChangedV1, "tenantId" | "eventId" | "kind">,
  lookup: SessionLookup = schedulingLookup,
): Promise<{ written: number; removed: number }> {
  if (msg.kind === "rsvp_reminder") return { written: 0, removed: 0 };
  const facts = await lookup(msg.tenantId, msg.eventId);
  const orm = await getOrm();
  const targets = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    const pushed = await em.find(PushedEventRow, { eventId: msg.eventId as never });
    const staffIds = facts?.coachStaffIds ?? [];
    const links = staffIds.length
      ? await em.find(StaffLinkRow, { staffId: { $in: staffIds as never[] } })
      : [];
    const users = [...new Set(links.map((l) => l.userId as string))];
    const conns = users.length
      ? await em.find(CalendarConnectionRow, {
          userId: { $in: users as never[] },
          status: "connected",
          pushEnabled: true,
        })
      : [];
    return { pushed, conns };
  });
  const cancelled = !facts || msg.kind === "cancelled" || facts.status === "cancelled";
  let written = 0;
  let removed = 0;
  const keep = new Set(cancelled ? [] : targets.conns.map((c) => c.id as string));
  // Remove from calendars that no longer should have it (cancelled, coach changed, push off).
  for (const p of targets.pushed) {
    if (keep.has(p.connectionId)) continue;
    const c = await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
      em.findOne(CalendarConnectionRow, { id: p.connectionId as never }),
    );
    try {
      if (c && c.status === "connected")
        await deleteEvent(
          c.provider as Provider,
          await accessToken(msg.tenantId, c.id),
          p.externalId,
        );
    } catch (e) {
      if (!(e instanceof ReconnectRequired)) throw e;
    }
    await withTenant(orm, { tenantID: msg.tenantId }, (em) =>
      em.nativeDelete(PushedEventRow, {
        connectionId: p.connectionId as never,
        eventId: msg.eventId as never,
      }),
    );
    removed++;
  }
  if (cancelled || !facts) return { written, removed };
  const event: PushEvent = {
    title: facts.title,
    startsAt: facts.startsAt,
    endsAt: facts.endsAt,
    location: facts.venue,
  };
  for (const c of targets.conns) {
    const existing = targets.pushed.find((p) => p.connectionId === c.id);
    let token: string;
    try {
      token = await accessToken(msg.tenantId, c.id);
    } catch (e) {
      if (e instanceof ReconnectRequired) continue;
      throw e;
    }
    const externalId = await upsertEvent(
      c.provider as Provider,
      token,
      existing?.externalId ?? null,
      event,
    );
    await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      const row = await em.findOne(PushedEventRow, {
        connectionId: c.id as never,
        eventId: msg.eventId as never,
      });
      if (row) Object.assign(row, { externalId, updatedAt: new Date() });
      else
        em.create(PushedEventRow, {
          connectionId: c.id as never,
          eventId: msg.eventId as never,
          tenantId: msg.tenantId as never,
          externalId,
          updatedAt: new Date(),
        });
      await em.flush();
    });
    written++;
  }
  return { written, removed };
}

export const _push = new Subscription(sessionChanged, "calendar-sync-push-sessions", {
  handler: async (msg) => {
    await pushSession(msg);
  },
  retryPolicy: { minBackoff: "30s", maxBackoff: "10m", maxRetries: 5 },
});

// --- channel renewal ---------------------------------------------------------------------------------------

/** Renew every channel expiring within 24 h (Graph: PATCH; Google: a new channel, then stop the old). */
export async function renewChannels(): Promise<{ renewed: number; failed: number }> {
  const orm = await getOrm();
  const due = await withGlobal(orm, (em) =>
    em.execute<
      { channel_id: string; provider: string; tenant_id: string; connection_id: string }[]
    >(
      `SELECT channel_id, provider, tenant_id::text, connection_id::text FROM calendar_channels
        WHERE expires_at < now() + interval '24 hours' ORDER BY expires_at LIMIT 200`,
    ),
  );
  let renewed = 0;
  let failed = 0;
  for (const ch of due) {
    const tenantId = toPublicId("tenant", ch.tenant_id);
    const connectionId = toPublicId("calendarLink", ch.connection_id);
    try {
      if (ch.provider === "microsoft") {
        const exp = await renewMicrosoft(await accessToken(tenantId, connectionId), ch.channel_id);
        await withGlobal(orm, (em) =>
          em.execute("UPDATE calendar_channels SET expires_at = ? WHERE channel_id = ?", [
            exp,
            ch.channel_id,
          ]),
        );
        await withTenant(orm, { tenantID: tenantId }, (em) =>
          em.nativeUpdate(
            CalendarConnectionRow,
            { id: connectionId as never },
            { channelExpiresAt: exp },
          ),
        );
      } else await openChannel(tenantId, connectionId);
      renewed++;
    } catch (e) {
      failed++;
      if (e instanceof ReconnectRequired)
        await withGlobal(orm, (em) =>
          em.execute("DELETE FROM calendar_channels WHERE channel_id = ?", [ch.channel_id]),
        );
      else
        warn("calendar channel renewal failed", {
          connectionId,
          error: e instanceof Error ? e.name : "unknown",
        });
    }
  }
  return { renewed, failed };
}

export const renewCalendarChannels = api(
  { expose: false, method: "POST", path: "/internal/calendar-sync/renew-channels" },
  async (): Promise<{ renewed: number; failed: number }> => renewChannels(),
);

export const _renew = new CronJob("calendar-sync-renew-channels", {
  title: "Renew calendar push channels / Graph subscriptions close to expiry",
  every: "1h",
  endpoint: renewCalendarChannels,
});
