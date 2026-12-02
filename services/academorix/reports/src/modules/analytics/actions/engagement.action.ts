import {
  announcementReadRate,
  appActiveFamilies,
  deliveryOutcomes,
  overallDelivery,
  readTime,
  responseTime,
  type ChannelDelivery,
} from "@academorix/domain";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { activity, messaging, notifications, people } from "~encore/clients";

import { can, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import type {
  ChannelDeliveryWire,
  EngagementStatsWire,
  MetricWire,
} from "../../reports/functions/wire.function";
import { gate } from "../../reports/functions/gate.function";

/*
 * Engagement analytics (row 2.20, ANALYTICS.md section 8 and `engagementStats`): how fast
 * families are answered and read, whether notifications arrive, whether announcements are read
 * and whether guardians open the app. Each owner keeps its own facts (messaging, notifications,
 * activity); this endpoint asks them through `/internal/*` reads for the last 60 days (the last
 * 30 and the 30 before), turns them into figures with the pure @academorix/domain functions
 * and returns counts, rates and medians only.
 *
 * Who may ask: `reports.view` at the academy root (owners, admins, branch managers). The tenant
 * comes from the session, never the request. These figures are academy-wide: the owners keep no
 * branch on a message, a delivery or an app session, so there is no branch filter to honour.
 * A source that is down or answers an error gives null figures; the rest still shows.
 */

const DAY = 86_400_000;

const metric = (value: number | null, previous: number | null): MetricWire => ({
  value,
  previous,
});

const channelWire = (
  cur: ChannelDelivery,
  prev: ChannelDelivery | undefined,
): ChannelDeliveryWire => ({
  channel: cur.channel,
  attempted: cur.attempted,
  failed: cur.failed,
  rate: metric(cur.rate, prev?.rate ?? null),
});

/** Run one source read; a failure is logged (the source's name only) and becomes null. */
async function source<T>(name: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    warn("engagement source unavailable", {
      source: name,
      error: e instanceof Error ? e.message.slice(0, 120) : "unknown",
    });
    return null;
  }
}

/** `GET /reports/analytics/engagement` — `reports.view`. */
export const engagementStats = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/reports/analytics/engagement",
  },
  async (): Promise<EngagementStatsWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("reports", a.tenantID);
      if (!can(a, "reports.view", null))
        throw coded.permissionDenied(
          "reports_your_role_cannot_see_these_figures",
          "Your role can't see these figures",
        );
      const tenantId = a.tenantID;
      const now = new Date();
      const t = now.getTime();
      const to = new Date(t + 1).toISOString();
      const mid = new Date(t - 30 * DAY).toISOString();
      const since = new Date(t - 60 * DAY).toISOString();

      const [chat, notes, active, links] = await Promise.all([
        source("messaging", () => messaging.engagementForReports({ tenantId, since })),
        source("notifications", () => notifications.engagementForReports({ tenantId, since })),
        source("activity", () => activity.appActiveForReports({ tenantId, since, mid })),
        source("people", () => people.guardianChildrenInternal({ tenantId })),
      ]);

      const respCur = chat ? responseTime(chat.episodes, mid, to) : null;
      const respPrev = chat ? responseTime(chat.episodes, since, mid) : null;
      const readCur = chat ? readTime(chat.reads, mid, to) : null;
      const readPrev = chat ? readTime(chat.reads, since, mid) : null;

      const annCur = notes ? announcementReadRate(notes.announcements, mid, to) : null;
      const annPrev = notes ? announcementReadRate(notes.announcements, since, mid) : null;

      const delCur = notes ? deliveryOutcomes(notes.deliveries, mid, to) : [];
      const delPrev = notes ? deliveryOutcomes(notes.deliveries, since, mid) : [];
      const prevBy = new Map(delPrev.map((c) => [c.channel, c]));

      // Guardians with an active child link today; the earlier window is measured against the
      // same families (the read keeps no history of links).
      const guardians = links
        ? [...new Set(links.links.filter((l) => l.active).map((l) => l.userId))]
        : null;
      const famCur = guardians && active ? appActiveFamilies(guardians, active.current) : null;
      const famPrev = guardians && active ? appActiveFamilies(guardians, active.previous) : null;

      return {
        asOf: now.toISOString(),
        responseTime: metric(respCur?.medianSeconds ?? null, respPrev?.medianSeconds ?? null),
        waitingForReply: respCur?.waiting ?? 0,
        messageReadTime: metric(readCur?.medianSeconds ?? null, readPrev?.medianSeconds ?? null),
        announcementReadRate: metric(annCur?.rate ?? null, annPrev?.rate ?? null),
        appActiveFamilies: metric(famCur?.rate ?? null, famPrev?.rate ?? null),
        notificationDelivery: {
          overall: channelWire(overallDelivery(delCur), overallDelivery(delPrev)),
          channels: delCur.map((c) => channelWire(c, prevBy.get(c.channel))),
        },
      };
    }),
);
