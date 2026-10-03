import {
  batchDigests,
  CATEGORY_INFO,
  defaultMatrix,
  defaultPreference,
  formatMoney,
  NOTIFICATION_CATEGORIES,
  nextRetryAt,
  recordDelivery,
  shouldDeliver,
  toNotification,
  type DeliveryRecord,
  type DeliveryStatus,
  type NotificationIntent,
  type Preference,
} from "@academorix/domain";
import { renderEmail, type EmailTemplateName, type EmailTemplates } from "@academorix/emails";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import log from "encore.dev/log";
import { identity, tenancy } from "~encore/clients";

import { authAs } from "../lib/synthetic-auth";
import { sendEmail, sendPush, sendStub, type SendOutcome } from "./channels";
import {
  DeliveryRow,
  NotificationRow,
  PushDeviceRow,
  type DeliveryE,
  type NotificationE,
} from "./entities";
import { getOrm } from "./orm";

/*
 * The pipeline: intent → shouldDeliver(recipient's preferences) → one inbox row (deduped on
 * (recipient, dedupeKey)) + one delivery row per channel that isn't skipped → dispatch now
 * (instant), at quiet-hours end (deferred) or with the daily digest. Failed deliveries retry
 * on RETRY_POLICY (1m → 5m → 30m → 2h, 5 attempts) from the retry cron.
 */

/** The console origin notification links point at: production, staging, or local dev. */
export const APP_URL = ((): string => {
  const env = appMeta().environment;
  if (env.cloud === "local") return "http://localhost:3200";
  return env.type === "production"
    ? "https://console.academorix.com"
    : "https://staging.console.academorix.com";
})();

export interface AcademyDefaults {
  matrix: Preference["matrix"];
  mode: Preference["mode"];
  quietHours: Preference["quietHours"];
  digestAt: string;
  timezone: string;
}

export function defaultsFrom(stored: Partial<AcademyDefaults> | null): AcademyDefaults {
  const base = defaultPreference("usr_default");
  const matrix = { ...defaultMatrix(), ...stored?.matrix } as Preference["matrix"];
  // Categories added after the defaults were saved start from the product defaults.
  for (const c of NOTIFICATION_CATEGORIES) matrix[c] = { ...defaultMatrix()[c], ...matrix[c] };
  return {
    matrix,
    mode: { ...base.mode, ...stored?.mode },
    quietHours: stored?.quietHours ?? base.quietHours,
    digestAt: stored?.digestAt ?? base.digestAt,
    timezone: stored?.timezone ?? base.timezone,
  };
}

export async function loadDefaults(em: EntityManager): Promise<AcademyDefaults> {
  const rows = await em.execute<{ settings: Partial<AcademyDefaults> }[]>(
    `SELECT settings FROM academy_defaults`,
  );
  return defaultsFrom(rows[0]?.settings ?? null);
}

/** A user's effective preference: their own row over the academy's defaults. */
export async function preferenceOf(em: EntityManager, userId: string): Promise<Preference> {
  const d = await loadDefaults(em);
  const rows = await em.execute<{ preference: Partial<Preference> }[]>(
    `SELECT preference FROM preferences WHERE user_id = ?`,
    [fromPublicId("user", userId)],
  );
  const own = rows[0]?.preference;
  const matrix = { ...d.matrix } as Preference["matrix"];
  for (const c of NOTIFICATION_CATEGORIES) matrix[c] = { ...d.matrix[c], ...own?.matrix?.[c] };
  return {
    userId,
    timezone: own?.timezone ?? d.timezone,
    matrix,
    quietHours: own?.quietHours ?? d.quietHours,
    mode: { ...d.mode, ...own?.mode },
    digestAt: own?.digestAt ?? d.digestAt,
    children: own?.children ?? {},
  };
}

export async function rememberTenant(em: EntityManager, tenantId: string) {
  await em.execute(
    `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING`,
    [fromPublicId("tenant", tenantId)],
  );
}

export interface DeliverResult {
  notificationId: string | null;
  duplicate: boolean;
  decisions: { channel: string; action: string; reason: string }[];
}

/** Record an intent for its recipient (inbox + delivery rows) and dispatch what is due now. */
export async function deliverIntent(
  tenantId: string,
  intent: NotificationIntent,
  now = new Date(),
): Promise<DeliverResult> {
  fromPublicId("user", intent.recipientUserId);
  const orm = await getOrm();
  const r = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await rememberTenant(em, tenantId);
    const prefs = await preferenceOf(em, intent.recipientUserId);
    const devices = await em.count(PushDeviceRow, {
      userId: intent.recipientUserId as never,
      revokedAt: null,
    });
    const plan = shouldDeliver(intent, prefs, now, { pushPermitted: devices > 0 });
    const inApp = plan.decisions.find((d) => d.channel === "in_app");
    const n = toNotification(intent, newPublicId("notification"));
    const inserted = await em.execute<{ id: string }[]>(
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, athlete_id, data, deep_link,
                                  actions, mandatory, in_inbox, dedupe_key, created_at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, recipient_user_id, dedupe_key) DO NOTHING RETURNING id::text AS id`,
      [
        fromPublicId("notification", n.id),
        fromPublicId("user", n.recipientUserId),
        n.category,
        n.kind,
        n.title,
        n.body,
        n.athleteId && n.athleteId.startsWith("ath_") ? fromPublicId("athlete", n.athleteId) : null,
        JSON.stringify(n.data ?? {}),
        n.deepLink ? JSON.stringify(n.deepLink) : null,
        JSON.stringify(n.actions),
        n.mandatory,
        inApp?.action === "send",
        intent.dedupeKey,
        now.toISOString(),
      ],
    );
    const decisions = plan.decisions.map((d) => ({
      channel: d.channel,
      action: d.action,
      reason: d.reason,
    }));
    if (inserted.length === 0) return { notificationId: null, duplicate: true, decisions };
    for (const d of plan.decisions) {
      if (d.action === "skip") continue;
      const inbox = d.channel === "in_app";
      em.create(DeliveryRow, {
        id: newPublicId("delivery"),
        tenantId: tenantId as never,
        notificationId: n.id as never,
        recipientUserId: n.recipientUserId as never,
        channel: d.channel,
        mode: d.action === "digest" ? "digest" : d.action === "defer" ? "deferred" : "instant",
        status: inbox ? "delivered" : "queued",
        attempts: inbox ? [{ at: now.toISOString(), status: "delivered" }] : [],
        providerRef: inbox ? n.id : null,
        sendAt: d.sendAt ? new Date(d.sendAt) : now,
        nextRetryAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    await em.flush();
    return { notificationId: n.id, duplicate: false, decisions };
  });
  if (r.notificationId) await dispatchDue(tenantId, { notificationId: r.notificationId, now });
  return r;
}

// --- dispatch ------------------------------------------------------------------------------------

const system = (tenantID: string) => authAs({ tenantID, name: "Notifications" });

export async function academyOf(tenantId: string) {
  try {
    const t = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
    return { name: t?.name ?? "Your academy", logoUrl: t?.logoUrl ?? null };
  } catch {
    return { name: "Your academy", logoUrl: null };
  }
}

function money(data: Record<string, unknown>) {
  const amount = Number(data.amountMinor ?? 0);
  const currency = String(data.currency ?? "AED");
  return formatMoney({ amountMinor: amount, currency });
}

/** The email for a notification: a purpose-built template where one fits, else the announcement one. */
export async function emailFor(
  n: Pick<NotificationE, "category" | "kind" | "title" | "body" | "data" | "deepLink">,
  academy: { name: string; logoUrl: string | null },
  recipientName: string,
): Promise<{ subject: string; html: string; text: string }> {
  const url = `${APP_URL}${n.deepLink?.mobile ?? "/notifications"}`;
  const preferencesUrl = `${APP_URL}/notifications/preferences`;
  const first = recipientName.split(/\s+/)[0] ?? recipientName;
  const d = n.data as Record<string, unknown>;
  const pick = <K extends EmailTemplateName>(name: K, props: EmailTemplates[K]) =>
    renderEmail(name, props);
  if (n.category === "payments" && (n.kind === "invoice_issued" || n.kind === "payment_due"))
    return pick("payment-due", {
      academy,
      payerFirstName: first,
      invoiceNumber: String(d.number ?? d.invoiceId ?? ""),
      athleteName: String(d.athleteName ?? "your family"),
      amount: money(d),
      dueOn: String(d.dueOn ?? ""),
      payUrl: url,
      preferencesUrl,
    });
  if (n.category === "payments" && n.kind === "payment_failed")
    return pick("payment-failed", {
      academy,
      payerFirstName: first,
      invoiceNumber: String(d.number ?? d.invoiceId ?? ""),
      athleteName: String(d.athleteName ?? "your family"),
      amount: money(d),
      reason: String(d.reason ?? "The card was declined"),
      pausesOn: null,
      updateCardUrl: `${APP_URL}/payment-methods`,
      preferencesUrl,
    });
  if (n.category === "schedule" && (n.kind === "session_changed" || n.kind === "session_cancelled"))
    return pick("session-change", {
      academy,
      change: n.kind === "session_cancelled" ? "cancelled" : "moved",
      athleteName: String(d.athleteName ?? "your child"),
      sessionTitle: String(d.title ?? n.title),
      when: String(d.startsAt ?? ""),
      previousWhen: d.previousStartsAt ? String(d.previousStartsAt) : null,
      venue: String(d.venue ?? ""),
      reason: d.reason ? String(d.reason) : null,
      url,
      preferencesUrl,
    });
  return pick("announcement", {
    academy,
    title: n.title,
    body: n.body,
    author: academy.name,
    url,
    preferencesUrl,
  });
}

async function attempt(
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  n: NotificationE,
  now: Date,
): Promise<SendOutcome> {
  if (dl.channel === "push") {
    const devices = await em.find(PushDeviceRow, {
      userId: dl.recipientUserId as never,
      revokedAt: null,
    });
    const out = await sendPush({
      tokens: devices.map((x) => x.token),
      title: n.title,
      body: n.body,
      data: { notificationId: n.id, deepLink: n.deepLink?.mobile ?? null },
    });
    for (const x of devices) if (out.deadTokens.includes(x.token)) x.revokedAt = now;
    return out;
  }
  if (dl.channel === "email") {
    const contacts = await identity.contacts(
      { userIds: [dl.recipientUserId] },
      { authData: system(tenantId) },
    );
    const c = contacts.contacts[0];
    if (!c)
      return { status: "bounced", error: "no email address for the recipient in this academy" };
    const mail = await emailFor(n, await academyOf(tenantId), c.name);
    return sendEmail({ to: c.email, ...mail, idempotencyKey: dl.id });
  }
  if (dl.channel === "sms" || dl.channel === "whatsapp") return sendStub(dl.channel);
  return { status: "sent", providerRef: n.id };
}

/** Apply an outcome to a delivery row through the domain's transition rules. */
export function applyOutcome(dl: DeliveryE, out: SendOutcome, now: Date) {
  if (out.status === "skipped") {
    dl.status = "skipped";
    dl.attempts = [...dl.attempts, { at: now.toISOString(), status: "skipped", error: out.error }];
    dl.lastError = out.error;
    dl.nextRetryAt = null;
  } else {
    const rec: DeliveryRecord = {
      id: dl.id,
      notificationId: dl.notificationId,
      recipientUserId: dl.recipientUserId,
      channel: dl.channel as DeliveryRecord["channel"],
      status: dl.status as DeliveryStatus,
      attempts: dl.attempts.map((a) => ({
        at: a.at,
        status: a.status as DeliveryStatus,
        ...(a.error ? { error: a.error } : {}),
      })),
      providerRef: dl.providerRef ?? null,
      nextRetryAt: null,
      lastError: dl.lastError ?? null,
      createdAt: dl.createdAt.toISOString(),
    };
    const next = recordDelivery(
      rec,
      out.status,
      now,
      out.status === "sent" ? { providerRef: out.providerRef } : { error: out.error },
    );
    dl.status = next.status;
    dl.attempts = next.attempts.map((a) => ({ ...a }));
    dl.providerRef = next.providerRef;
    dl.lastError = next.lastError;
    dl.nextRetryAt = next.nextRetryAt ? new Date(next.nextRetryAt) : null;
  }
  dl.updatedAt = now;
}

/**
 * Send what is due for a tenant: queued instant / deferred deliveries whose time has come, and
 * failed ones whose retry is due (failed → queued → attempt). Digest rows are left to the digest cron.
 */
export async function dispatchDue(
  tenantId: string,
  opts: { notificationId?: string; now?: Date; deliveryId?: string } = {},
): Promise<number> {
  const now = opts.now ?? new Date();
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const where: Record<string, unknown> = opts.deliveryId
      ? { id: opts.deliveryId }
      : {
          $or: [
            { status: "queued", mode: { $ne: "digest" }, sendAt: { $lte: now } },
            { status: "failed", nextRetryAt: { $lte: now } },
          ],
        };
    if (opts.notificationId) where.notificationId = opts.notificationId;
    const due = await em.find(DeliveryRow, where, { limit: 100, orderBy: { sendAt: "asc" } });
    let n = 0;
    for (const dl of due) {
      if (dl.status === "failed") {
        if (!dl.nextRetryAt && !opts.deliveryId) continue;
        dl.status = "queued"; // failed → queued is the domain's retry transition
      }
      if (dl.status !== "queued") continue;
      const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
      if (!note) continue;
      let out: SendOutcome;
      try {
        out = await attempt(em, tenantId, dl, note, now);
      } catch (e) {
        out = { status: "failed", error: e instanceof Error ? e.message.slice(0, 120) : "error" };
      }
      applyOutcome(dl, out, now);
      n++;
    }
    await em.flush();
    return n;
  });
}

/** Send every digest whose time has come: one message per recipient × channel × send time. */
export async function sendDigests(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const due = await em.find(
      DeliveryRow,
      { status: "queued", mode: "digest", sendAt: { $lte: now } },
      { limit: 500 },
    );
    if (due.length === 0) return 0;
    const notes = new Map(
      (
        await em.find(NotificationRow, { id: { $in: due.map((d) => d.notificationId) as never[] } })
      ).map((x) => [x.id as string, x]),
    );
    const entries = due.flatMap((d) => {
      const n = notes.get(d.notificationId);
      if (!n) return [];
      return [
        {
          channel: d.channel as "email",
          sendAt: d.sendAt.toISOString(),
          intent: {
            category: n.category,
            kind: n.kind,
            dedupeKey: n.dedupeKey,
            recipientUserId: n.recipientUserId,
            title: n.title,
            body: n.body,
            createdAt: n.createdAt.toISOString(),
            data: n.data,
          } as unknown as NotificationIntent,
        },
      ];
    });
    const academy = await academyOf(tenantId);
    let sent = 0;
    for (const batch of batchDigests(entries)) {
      const rows = due.filter(
        (d) =>
          d.recipientUserId === batch.recipientUserId &&
          d.channel === batch.channel &&
          d.sendAt.toISOString() === batch.sendAt,
      );
      let out: SendOutcome;
      if (batch.channel === "email") {
        const c = (
          await identity.contacts(
            { userIds: [batch.recipientUserId] },
            { authData: system(tenantId) },
          )
        ).contacts[0];
        if (!c)
          out = { status: "bounced", error: "no email address for the recipient in this academy" };
        else {
          const mail = await renderEmail("digest", {
            academy,
            recipientFirstName: c.name.split(/\s+/)[0] ?? c.name,
            dateLabel: now.toISOString().slice(0, 10),
            sections: batch.sections.map((s) => ({
              label: s.label,
              items: s.items.map((i) => ({
                title: i.title,
                body: i.body,
                url: `${APP_URL}/notifications`,
                at: i.createdAt.slice(11, 16),
              })),
            })),
            inboxUrl: `${APP_URL}/notifications`,
            preferencesUrl: `${APP_URL}/notifications/preferences`,
          });
          out = await sendEmail({
            to: c.email,
            ...mail,
            idempotencyKey: `digest:${batch.recipientUserId}:${batch.sendAt}`,
          });
        }
      } else if (batch.channel === "push") {
        const devices = await em.find(PushDeviceRow, {
          userId: batch.recipientUserId as never,
          revokedAt: null,
        });
        out = await sendPush({
          tokens: devices.map((x) => x.token),
          title: `${batch.count} update${batch.count === 1 ? "" : "s"} from ${academy.name}`,
          body: batch.sections.map((s) => `${s.label}: ${s.items.length}`).join(" · "),
          data: { deepLink: "/notifications" },
        });
      } else out = await sendStub(batch.channel as "sms");
      for (const r of rows) applyOutcome(r, out, now);
      sent++;
    }
    await em.flush();
    return sent;
  });
}

export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>(`SELECT tenant_id::text AS tenant_id FROM known_tenants`);
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export async function forEachTenant(
  name: string,
  fn: (t: string) => Promise<number>,
): Promise<number> {
  let n = 0;
  for (const t of await knownTenants())
    try {
      n += await fn(t);
    } catch (e) {
      log.error(`${name} failed for a tenant`, {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return n;
}

export { CATEGORY_INFO, nextRetryAt };
