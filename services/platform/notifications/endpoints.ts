import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import {
  describeAudience,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  parseIsoDateTime,
  type NotificationIntent,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";

import { requirePermission } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { audienceNames, fanOut, resolveAudience, type AudienceWire } from "./announcements";
import { me, namesOf, read, rootOf } from "./context";
import { deliverIntent, dispatchDue, forEachTenant, rememberTenant, sendDigests } from "./core";
import { logRow } from "./delivery-log";
import { AnnouncementRow, DeliveryRow, NotificationRow, PushDeviceRow } from "./entities";
import { heartbeats } from "./heartbeats";
import { getOrm } from "./orm";
import { EXPO_TOKEN } from "./preferences";
import { ANNOUNCEMENT_PERSONA_LABELS } from "./templates";
import { isWebPushToken } from "./web-push";
import type { DeliveryLogRowWire, IntentWire } from "./wire";

/*
 * The endpoints of the notifications module that the generator cannot write yet (each with its
 * reason in service.declaration.ts, `handWritten`): the internal intents and the cron targets, the
 * device sign-out, the audience preview and the announcement send, and the delivery retry. They sat
 * in api.ts with the inbox and preferences endpoints, which are generated now.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/**
 * `DELETE /notifications/push-devices/:token` — revoke the caller's push device (sign-out,
 * spec 050 14.2). Owner-scoped: another user's token is a silent no-op. Naturally idempotent.
 */
export const unregisterPushDevice = api(
  {
    expose: true,
    auth: true,
    method: "DELETE",
    path: "/notifications/push-devices/:token",
    tags: ["safety-always"],
  },
  async (req: { token: string }): Promise<{ devices: number }> =>
    guard(async () => {
      if (!EXPO_TOKEN.test(req.token) && !isWebPushToken(req.token))
        throw coded.invalidArgument("notifications_not_push_token", "Not a push token");
      const a = me();
      return read(a, async (em) => {
        const row = await em.findOne(PushDeviceRow, {
          token: req.token,
          userId: a.userID as never,
          revokedAt: null,
        });
        if (row) {
          row.revokedAt = new Date();
          await em.flush();
        }
        return {
          devices: await em.count(PushDeviceRow, { userId: a.userID as never, revokedAt: null }),
        };
      });
    }),
);

/** `POST /notifications/admin/audience/preview` — recipient count by persona. */
export const previewAudience = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/admin/audience/preview" },
  async (
    req: AudienceWire,
  ): Promise<{
    recipients: number;
    byPersona: Record<string, number>;
    description: string;
    sample: string[];
  }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "announcements.send", null);
      const r = await resolveAudience(a, req);
      const names = await namesOf(r.userIds.slice(0, 5));
      return {
        recipients: r.userIds.length,
        byPersona: r.byPersona,
        description: describeAudience(req as never, await audienceNames()),
        // Up to 5 recipient names for the review step (names only; never stored).
        sample: r.userIds
          .slice(0, 5)
          .map((u) => names.get(u))
          .filter((n): n is string => !!n),
      };
    }),
);

interface AnnouncementInputWire extends Idem {
  audience: AudienceWire;
  channels: string[];
  title: string;
  body: string;
  translations?: Record<string, { title: string; body: string }>;
  pinned?: boolean;
  sendAt: string | null;
}

/** `POST /notifications/admin/announcements` — send now or schedule (announcements.send). */
export const sendAnnouncement = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/admin/announcements" },
  async (
    req: AnnouncementInputWire,
  ): Promise<{
    announcementId: string;
    status: string;
    recipients: number;
    deliveries: number;
    sendAt: string;
  }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "announcements.send", null);
      if (req.title.trim().length < 3)
        throw coded.invalidArgument("notifications_add_title", "Add a title");
      if (req.body.trim().length < 3)
        throw coded.invalidArgument("notifications_write_message", "Write the message");
      // Validate translations: each locale must have both title and body, or neither
      const translations: Record<string, { title: string; body: string }> = {};
      for (const [locale, t] of Object.entries(req.translations ?? {})) {
        if (locale !== "ar" && locale !== "ru")
          throw coded.invalidArgument(
            "notifications_unsupported_locale",
            `unsupported locale ${locale}`,
          );
        const hasTitle = t.title && t.title.trim().length >= 3;
        const hasBody = t.body && t.body.trim().length >= 3;
        if ((hasTitle && !hasBody) || (!hasTitle && hasBody))
          throw coded.invalidArgument(
            "notifications_translation_for_must_have_both_title",
            `translation for ${locale} must have both title and body`,
          );
        if (hasTitle && hasBody) {
          if (t.title.trim().length > 200)
            throw coded.invalidArgument(
              "notifications_translation_title_for_is_too_long",
              `translation title for ${locale} is too long`,
            );
          if (t.body.trim().length > 1000)
            throw coded.invalidArgument(
              "notifications_translation_body_for_is_too_long",
              `translation body for ${locale} is too long`,
            );
          translations[locale] = { title: t.title.trim(), body: t.body.trim() };
        }
      }
      for (const c of req.channels)
        if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(c))
          throw coded.invalidArgument("notifications_unknown_channel", `unknown channel ${c}`);
      if (!req.channels.length)
        throw coded.invalidArgument(
          "notifications_pick_at_least_one_channel",
          "Pick at least one channel",
        );
      for (const p of req.audience.personas)
        if (!Object.hasOwn(ANNOUNCEMENT_PERSONA_LABELS, p))
          throw coded.invalidArgument("notifications_unknown_persona", `unknown persona ${p}`);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "sendAnnouncement",
          key: req.idempotencyKey,
        },
        async () => {
          const { userIds } = await resolveAudience(a, req.audience);
          const audienceLabel = describeAudience(req.audience as never, await audienceNames());
          const now = new Date();
          const sendAt = req.sendAt ? new Date(parseIsoDateTime(req.sendAt, "sendAt")) : now;
          const scheduled = sendAt.getTime() > now.getTime() + 60_000;
          const ann = await read(a, async (em) => {
            await rememberTenant(em, a.tenantID);
            const row = em.create(AnnouncementRow, {
              id: newPublicId("announcement"),
              tenantId: a.tenantID as never,
              audience: req.audience,
              channels: req.channels,
              title: req.title.trim(),
              body: req.body.trim(),
              translations,
              pinned: req.pinned ?? false,
              sendAt,
              status: scheduled ? "scheduled" : "sent",
              recipients: userIds.length,
              recipientIds: userIds.map((u) => fromPublicId("user", u)),
              audienceLabel,
              createdBy: a.userID as never,
              createdAt: now,
            });
            await em.flush();
            return row;
          });
          const deliveries = scheduled
            ? 0
            : await fanOut(a.tenantID, { ...ann, channels: [...ann.channels] }, userIds);
          await recordAudit(a, a.tenantID, {
            action: "announcement.sent",
            scopePath: rootOf(a),
            target: { type: "announcement", id: ann.id, label: ann.title },
            changes: [
              { field: "recipients", after: userIds.length, class: "public" },
              { field: "channels", after: req.channels, class: "public" },
              { field: "sendAt", after: sendAt.toISOString(), class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return {
            announcementId: ann.id,
            status: ann.status,
            recipients: userIds.length,
            deliveries,
            sendAt: sendAt.toISOString(),
          };
        },
      );
    }),
);

/** `POST /notifications/admin/deliveries/:id/retry` — retry a failed delivery now. */
export const retryDelivery = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/admin/deliveries/:id/retry" },
  async (req: Idem & { id: string }): Promise<DeliveryLogRowWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "notifications.deliveries.retry", null);
      fromPublicId("delivery", req.id);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "retryDelivery",
          key: req.idempotencyKey,
        },
        async () => {
          const d0 = await read(a, (em) => em.findOne(DeliveryRow, { id: req.id as never }));
          if (!d0) throw coded.notFound("notifications_delivery_not_found", "delivery not found");
          if (d0.status !== "failed")
            throw coded.failedPrecondition(
              "notifications_only_failed_delivery_can_be_retried",
              "Only a failed delivery can be retried",
            );
          await dispatchDue(a.tenantID, { deliveryId: d0.id });
          const name = (await namesOf([d0.recipientUserId as string])).get(
            d0.recipientUserId as string,
          );
          return read(a, async (em) => {
            const d = (await em.findOne(DeliveryRow, { id: req.id as never }))!;
            return logRow(
              d,
              (await em.findOne(NotificationRow, { id: d.notificationId as never })) ?? undefined,
              name ?? "",
            );
          });
        },
      );
    }),
);

/**
 * Internal: deliver intents emitted by another service's own flow (safety, identity). The tenant
 * is the caller's (AuthData), never a field of the intent. Every intent of the request is
 * delivered, one at a time (safety chunks its fan-outs into 500s; a longer request is processed in
 * full, never cut short with a 200 that hides the rest).
 */
export const emitIntents = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/notifications/intents",
    tags: ["writes-as-caller"],
  },
  async (req: { intents: IntentWire[] }): Promise<{ delivered: number; duplicates: number }> =>
    guard(async () => {
      const a = me();
      let delivered = 0;
      let duplicates = 0;
      // Every intent, however many: a request used to be cut at 500 with a 200 answer, so the
      // rest went nowhere and a retry couldn't tell.
      for (const i of req.intents) {
        if (!(NOTIFICATION_CATEGORIES as readonly string[]).includes(i.category))
          throw coded.invalidArgument(
            "notifications_unknown_category",
            `unknown category ${i.category}`,
          );
        const r = await deliverIntent(a.tenantID, {
          ...i,
          createdAt: i.createdAt ?? new Date().toISOString(),
        } as unknown as NotificationIntent);
        if (r.duplicate) duplicates++;
        else delivered++;
      }
      return { delivered, duplicates };
    }),
);

/**
 * Internal: how many of these intents (by dedupe key, in the caller's academy) were delivered to
 * someone's inbox. Safety asks after a failed emergency hand-off: if any alert went out, the alert
 * is live and must not be shown as "Not sent" or discarded. Keys only, no content; at most 500.
 */
export const deliveredIntents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/notifications/intents/delivered" },
  async (req: { dedupeKeys: string[] }): Promise<{ delivered: number }> =>
    guard(async () => {
      const a = me();
      const keys = [...new Set(req.dedupeKeys)].slice(0, 500);
      if (!keys.length) return { delivered: 0 };
      return read(a, async (em) => ({
        delivered: await em.count(NotificationRow, { dedupeKey: { $in: keys } }),
      }));
    }),
);

// --- crons ------------------------------------------------------------------------------------------------------

/** Internal: due deliveries (instant / quiet-hours deferred / retries) and scheduled announcements. */
export const runDeliveries = api(
  { expose: false, method: "POST", path: "/internal/notifications/deliveries/run" },
  async (): Promise<{ attempted: number; announcements: number }> => {
    let announcements = 0;
    const attempted = await forEachTenant("deliveries", async (t) => {
      const due = await withTenant(await getOrm(), { tenantID: t }, async (em) => {
        const rows = await em.find(AnnouncementRow, {
          status: "scheduled",
          sendAt: { $lte: new Date() },
        });
        for (const r of rows) r.status = "sent";
        await em.flush();
        return rows;
      });
      for (const ann of due) {
        await fanOut(
          t,
          {
            id: ann.id,
            title: ann.title,
            body: ann.body,
            translations: ann.translations ?? {},
            channels: [...ann.channels],
            createdAt: ann.createdAt,
          },
          ann.recipientIds.map((u) => toPublicId("user", u)),
        );
        announcements++;
      }
      return dispatchDue(t);
    });
    // Heartbeat for GET /health/deep: best effort, never fails the run.
    await heartbeats.set({ name: "deliveries" }, Date.now()).catch(() => undefined);
    return { attempted, announcements };
  },
);

export const _deliveries = new CronJob("notifications-deliveries", {
  title:
    "Send due / deferred notifications, retry failed deliveries, release scheduled announcements",
  every: "1m",
  endpoint: runDeliveries,
});

/** Internal: send every digest whose time has come. */
export const runDigests = api(
  { expose: false, method: "POST", path: "/internal/notifications/digests/run" },
  async (): Promise<{ digests: number }> => ({
    digests: await forEachTenant("digests", (t) => sendDigests(t)),
  }),
);

export const _digests = new CronJob("notifications-digests", {
  title: "Send daily digests at each recipient's digest time",
  every: "15m",
  endpoint: runDigests,
});
