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
  TRIAL_DAYS,
  validateBlocks,
  type DeliveryRecord,
  type DeliveryStatus,
  type EmailBlock,
  type NotificationIntent,
  type Preference,
} from "@academorix/domain";
import { academyEmailPalette } from "@academorix/backend-kit/academy-email-palette";
import type { EmailPalette } from "@academorix/theming/email";
import { emailLocale, renderEmail, type EmailLocale, type RenderedEmail } from "@academorix/emails";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { error, warn } from "encore.dev/log";
import { identity, people, tenancy } from "~encore/clients";

import { envConfig } from "../../lib/env-config";
import { authAs } from "../../lib/synthetic-auth";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { sendEmail, sendPush, type SendOutcome } from "./channels";
import { emailSuppressed } from "./suppressions";
import { deliveryUpdated, type DeliveryUpdatedV1 } from "./events";
import { ProviderError } from "./providers/sms";
import { smsProvider } from "./providers/registry";
import { recordOutboxQuietly } from "./test-outbox";
import { fakeProvidersSelected } from "../../lib/fakes";
import { credentialsFor, loadSmsConfig, setSmsStatus } from "./sms-config";
import { callbackDataFor, sendWhatsApp, whatsappAvailable } from "./whatsapp-send";
import {
  DeliveryRow,
  NotificationRow,
  PushDeviceRow,
  type DeliveryE,
  type NotificationE,
} from "./entities";
import { getOrm } from "./orm";
import { storedDefaults } from "./settings";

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
  return defaultsFrom(await storedDefaults(em));
}

/** A user's effective preference: their own row over the academy's defaults. */
export async function preferenceOf(em: EntityManager, userId: string): Promise<Preference> {
  const d = await loadDefaults(em);
  const rows = await em.execute<{ preference: Partial<Preference> }[]>(
    `SELECT preference FROM preferences WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND user_id = ?`,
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

/**
 * The second consent layer (spec 048): marketing's latest consent per channel for a user, from
 * the read model marketing keeps in sync (`syncMarketingConsent`). Absent ⇒ not consented.
 */
export async function marketingConsentOf(
  em: EntityManager,
  userId: string,
): Promise<Partial<Record<string, boolean>>> {
  const rows = await em.execute<{ channel: string; value: string }[]>(
    `SELECT channel, value FROM marketing_consents
      WHERE user_id = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [fromPublicId("user", userId)],
  );
  return Object.fromEntries(rows.map((r) => [r.channel, r.value === "opt_in"]));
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
    const plan = shouldDeliver(intent, prefs, now, {
      pushPermitted: devices > 0,
      channelAvailable: await channelAvailability(em),
      marketingConsent:
        intent.category === "marketing"
          ? await marketingConsentOf(em, intent.recipientUserId)
          : undefined,
    });
    const inApp = plan.decisions.find((d) => d.channel === "in_app");
    const n = toNotification(intent, newPublicId("notification"));

    // The academy's published override for this kind, in the recipient's language. The
    // recipient's locale is looked up (two service calls) only when the academy has one.
    const kindKey = `${intent.category}.${intent.kind}`;
    if (await hasPublishedOverride(em, kindKey)) {
      const locale = await recipientLocale(
        tenantId,
        intent.recipientUserId,
        await academyOf(tenantId),
      );
      const overridden = await applyOverride(em, kindKey, locale, {
        title: n.title,
        body: n.body,
        data: n.data as Record<string, unknown>,
      });
      n.title = overridden.title;
      n.body = overridden.body;
    }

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

/**
 * Channel availability for this academy (inside withTenant) — every reader uses this, never the
 * static `CHANNEL_INFO.available`: SMS once the academy's provider is verified (spec 048),
 * WhatsApp once Academorix's WhatsApp number is configured in this environment.
 */
export async function channelAvailability(
  em: EntityManager,
): Promise<{ sms: boolean; whatsapp: boolean }> {
  const sms = await loadSmsConfig(em);
  return { sms: sms?.status === "verified", whatsapp: whatsappAvailable() };
}

// --- dispatch ------------------------------------------------------------------------------------

const system = (tenantID: string) => authAs({ tenantID, name: "Notifications" });

export interface AcademyInfo {
  name: string;
  logoUrl: string | null;
  /** Spec 043: the academy's email band / keyline (null = the Academorix frame). */
  palette?: EmailPalette | null;
  /** The academy's working language (en | ar), the fallback for its emails. */
  defaultLocale: string | null;
}

export async function academyOf(tenantId: string): Promise<AcademyInfo> {
  try {
    const t = (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
    return {
      name: t?.name ?? "Your academy",
      logoUrl: t?.logoUrl ?? null,
      defaultLocale: t?.defaultLocale ?? null,
      palette: academyEmailPalette(t?.theme ?? null),
    };
  } catch {
    return { name: "Your academy", logoUrl: null, defaultLocale: null };
  }
}

/**
 * A recipient's locale for this academy (same resolution as emailRecipient, without the email address):
 * people contactLanguages → identity contacts locale → academy default → "en".
 */
export async function recipientLocale(
  tenantId: string,
  userId: string,
  academy: AcademyInfo,
): Promise<string> {
  const as = { authData: system(tenantId) };
  try {
    const guardian = await people
      .contactLanguages({ userIds: [userId] }, as)
      .then((r) => r.languages[0]?.language ?? null)
      .catch(() => null);
    if (guardian) return guardian;
    const c = (await identity.contacts({ userIds: [userId] }, as)).contacts[0];
    if (c?.locale) return c.locale;
  } catch {
    // Fall through
  }
  return academy.defaultLocale ?? "en";
}

/** Whether the academy published an override of this kind in any language. */
async function hasPublishedOverride(em: EntityManager, kindKey: string): Promise<boolean> {
  const rows = await em.execute<{ found: boolean }[]>(
    `SELECT EXISTS (
       SELECT 1 FROM template_overrides
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
          AND template_key = ? AND published_version IS NOT NULL
     ) AS found`,
    [kindKey],
  );
  return rows[0]?.found === true;
}

/**
 * Apply a published override (if any) to a notification's title and body.
 * Called inside deliverIntent after toNotification().
 */
export async function applyOverride(
  em: EntityManager,
  kindKey: string,
  locale: string,
  notification: { title: string; body: string; data: Record<string, unknown> },
): Promise<{ title: string; body: string }> {
  const rows = await em.execute<
    {
      title: string | null;
      body: string;
    }[]
  >(
    `SELECT v.title, v.body
       FROM template_override_versions v
       JOIN template_overrides o ON o.id = v.override_id
      WHERE o.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND o.template_key = ? AND o.locale = ?
        AND o.published_version = v.version
      LIMIT 1`,
    [kindKey, locale],
  );
  if (rows.length === 0) return notification;

  const override = rows[0]!;
  const data = notification.data as Record<string, string | number | boolean | null>;
  const title = override.title
    ? override.title.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, name: string) => {
        const v = data[name];
        return v !== null && v !== undefined ? String(v) : "";
      })
    : notification.title;
  const body = override.body.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, name: string) => {
    const v = data[name];
    return v !== null && v !== undefined ? String(v) : "";
  });

  return { title, body };
}

/**
 * The structured blocks a marketing send carries, or null. Marketing validated them when the
 * campaign was saved; they are checked again here because `data` is a loose record, and a
 * list that fails falls back to the plain-text body.
 */
function emailBlocksOf(v: unknown): EmailBlock[] | null {
  if (typeof v !== "string" || !v) return null;
  try {
    const blocks: unknown = JSON.parse(v);
    if (!Array.isArray(blocks) || blocks.length === 0) return null;
    return validateBlocks(blocks as EmailBlock[]).length === 0 ? (blocks as EmailBlock[]) : null;
  } catch {
    return null;
  }
}

export interface EmailRecipient {
  email: string;
  name: string;
  locale: EmailLocale;
}

/**
 * The address, name and language for one user of this academy (null when the user has no
 * address here). Language: the guardian's choice for this academy (people
 * `communication.language`) → the account's sign-up language → the academy's language → en.
 * Used to send, never stored.
 */
export async function emailRecipient(
  tenantId: string,
  userId: string,
  academy: AcademyInfo,
): Promise<EmailRecipient | null> {
  const as = { authData: system(tenantId) };
  const c = (await identity.contacts({ userIds: [userId] }, as)).contacts[0];
  if (!c) return null;
  const guardian = await people
    .contactLanguages({ userIds: [userId] }, as)
    .then((r) => r.languages[0]?.language ?? null)
    .catch(() => null);
  return {
    email: c.email,
    name: c.name,
    locale: emailLocale(guardian ?? c.locale ?? academy.defaultLocale),
  };
}

function money(data: Record<string, unknown>) {
  const amount = Number(data.amountMinor ?? 0);
  const currency = String(data.currency ?? "AED");
  return formatMoney({ amountMinor: amount, currency });
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** A date-only ISO string as "8 Oct 2026" / "٨ أكتوبر ٢٠٢٦"; anything else unchanged. */
function day(v: unknown, locale: EmailLocale): string {
  const s = str(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return s ?? "";
  const d = new Date(`${s.slice(0, 10)}T12:00:00Z`);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar" : locale === "ru" ? "ru" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

const FAMILY = { en: "your family", ar: "عائلتك", ru: "ваша семья" } as const;
const CHILD = { en: "your child", ar: "طفلك", ru: "ваш ребёнок" } as const;

/**
 * The email for a notification: a purpose-built template where one fits, else the announcement
 * one — rendered in the recipient's language. Safeguarding incidents never carry the child's
 * name or any detail (the template has no field for them).
 */
export async function emailFor(
  n: Pick<NotificationE, "category" | "kind" | "title" | "body" | "data" | "deepLink">,
  academy: { name: string; logoUrl: string | null; palette?: EmailPalette | null },
  recipient: { name: string; locale: EmailLocale },
): Promise<RenderedEmail> {
  const url = `${APP_URL}${n.deepLink?.mobile ?? "/notifications"}`;
  const preferencesUrl = `${APP_URL}/notifications/preferences`;
  const locale = recipient.locale;
  const first = recipient.name.trim().split(/\s+/)[0] || recipient.name;
  const d = n.data as Record<string, unknown>;
  const frame = {
    academy: { name: academy.name, logoUrl: academy.logoUrl, palette: academy.palette ?? null },
    locale,
  };
  const key = `${n.category}.${n.kind}`;
  switch (key) {
    case "payments.invoice_issued":
    case "payments.payment_due":
      return renderEmail("payment-due", {
        ...frame,
        payerFirstName: first,
        invoiceNumber: String(d.number ?? d.invoiceId ?? ""),
        athleteName: str(d.athleteName) ?? FAMILY[locale],
        amount: money(d),
        dueOn: day(d.dueOn, locale),
        payUrl: url,
        preferencesUrl,
      });
    case "payments.payment_failed":
      return renderEmail("payment-failed", {
        ...frame,
        payerFirstName: first,
        invoiceNumber: String(d.number ?? d.invoiceId ?? ""),
        athleteName: str(d.athleteName) ?? FAMILY[locale],
        amount: money(d),
        reason:
          str(d.reason) ??
          (locale === "ar"
            ? "رُفضت البطاقة"
            : locale === "ru"
              ? "Карта была отклонена"
              : "The card was declined"),
        pausesOn: null,
        updateCardUrl: `${APP_URL}/payment-methods`,
        preferencesUrl,
      });
    case "payments.payment_received":
      return renderEmail("payment-receipt", {
        ...frame,
        payerFirstName: first,
        kind: "payment",
        amount: money(d),
        reference: str(d.number) ?? str(d.invoiceId),
        url,
        preferencesUrl,
      });
    case "payments.refund_decided":
      return renderEmail("payment-receipt", {
        ...frame,
        payerFirstName: first,
        kind: d.approved === true ? "refund_approved" : "refund_declined",
        amount: money(d),
        reference: str(d.refundId),
        url,
        preferencesUrl,
      });
    case "payments.wallet_credit_added":
      return renderEmail("payment-receipt", {
        ...frame,
        payerFirstName: first,
        kind: "wallet_credit",
        amount: money(d),
        note: str(d.reason),
        on: d.expiresOn ? day(d.expiresOn, locale) : null,
        url,
        preferencesUrl,
      });
    case "schedule.session_changed":
    case "schedule.session_cancelled":
      return renderEmail("session-change", {
        ...frame,
        change: n.kind === "session_cancelled" ? "cancelled" : "moved",
        athleteName: str(d.athleteName) ?? CHILD[locale],
        sessionTitle: String(d.title ?? n.title),
        when: String(d.startsAt ?? ""),
        previousWhen: str(d.previousStartsAt),
        venue: String(d.venue ?? ""),
        reason: str(d.reason),
        url,
        preferencesUrl,
      });
    case "documents.document_expiring":
    case "documents.document_rejected":
    case "documents.signature_requested":
      return renderEmail("document-request", {
        ...frame,
        recipientFirstName: first,
        kind:
          n.kind === "document_expiring"
            ? "expiring"
            : n.kind === "document_rejected"
              ? "rejected"
              : "signature",
        athleteFirstName: str(d.athleteFirstName) ?? CHILD[locale],
        documentLabel: str(d.documentLabel) ?? n.title,
        dateLabel:
          n.kind === "document_expiring"
            ? day(d.expiresOn, locale)
            : d.dueOn
              ? day(d.dueOn, locale)
              : null,
        reason: n.kind === "document_rejected" ? n.body : null,
        url,
        preferencesUrl,
      });
    case "safeguarding.pickup_notice":
      return renderEmail("pickup-notice", {
        ...frame,
        athleteName: str(d.athleteFirstName) ?? CHILD[locale],
        collectedBy: String(d.pickupBy ?? ""),
        at: str(d.localTime) ?? String(d.at ?? "").slice(11, 16),
        url,
        preferencesUrl,
      });
    case "safeguarding.incident_reported":
      // No child name, no detail — only a pointer into the app (AGENTS.md safeguarding PII).
      return renderEmail("incident-report", {
        ...frame,
        recipientFirstName: first,
        url,
        preferencesUrl,
      });
    case "marketing.promotion":
      // Spec 048: the academy's own words (already personalised by marketing) with the
      // unsubscribe link every marketing email carries.
      return renderEmail("marketing-campaign", {
        ...frame,
        subject: n.title,
        body: n.body,
        blocks: emailBlocksOf(d.blocks),
        cta: str(d.url)
          ? {
              label:
                locale === "ar"
                  ? "اعرف المزيد"
                  : locale === "ru"
                    ? "Узнать больше"
                    : "Find out more",
              url: String(d.url),
            }
          : null,
        unsubscribeUrl: str(d.unsubscribeUrl) ?? preferencesUrl,
        preferencesUrl,
      });
    case "account.trial_reminder":
      return renderEmail("trial-reminder", {
        locale,
        academyName: academy.name,
        recipientFirstName: first,
        daysLeft: Number(d.daysLeft ?? 0),
        endsOn: day(d.trialEndsAt, locale),
        trialDays: TRIAL_DAYS,
        choosePlanUrl: `${APP_URL}/settings/billing`,
      });
    case "account.new_sign_in":
      // Normally sent by identity directly (sign-in-alert.ts); here if an intent ever carries it.
      return renderEmail("new-sign-in", {
        locale,
        firstName: first,
        device: String(d.device ?? ""),
        at: String(d.at ?? "")
          .replace("T", " ")
          .slice(0, 16),
        reviewUrl: `${APP_URL}/settings/security`,
        resetUrl: `${APP_URL}/forgot-password`,
      });
    default:
      return renderEmail("announcement", {
        ...frame,
        title: n.title,
        body: n.body,
        author: academy.name,
        url,
        preferencesUrl,
      });
  }
}

type FallbackRow = Pick<
  DeliveryE,
  "channel" | "attempts" | "provider" | "accountModel" | "toHash" | "units"
>;

/**
 * Backlog 13.2: a WhatsApp send that fails or bounces (no WhatsApp on the number) falls back to
 * SMS, then email — transactional only (a marketing fallback would skip that channel's consent).
 * Runs in order until one is sent; the first success ends the chain, so one message is charged
 * once. Each failed hop is a line in the delivery log's attempts, tagged with its channel, and the
 * row's channel always names the hop that last ran (so SMS receipts and STOP replies find it).
 */
export async function withFallback(
  dl: FallbackRow,
  category: string,
  now: Date,
  run: (channel: string) => Promise<SendOutcome>,
): Promise<SendOutcome> {
  const out = await run(dl.channel);
  if (dl.channel !== "whatsapp" || category === "marketing") return out;
  return continueFallback(dl, now, run, out);
}

/** The SMS → email hops after a failed WhatsApp outcome (also used by the async status webhook). */
async function continueFallback(
  dl: FallbackRow,
  now: Date,
  run: (channel: string) => Promise<SendOutcome>,
  first: SendOutcome,
): Promise<SendOutcome> {
  let out = first;
  let from = dl.channel;
  for (const next of ["sms", "email"]) {
    // WhatsApp itself only falls back on failed/bounced; a hop that is merely unconfigured (skipped) moves on.
    if (out.status === "sent" || (out.status === "skipped" && from === "whatsapp")) break;
    dl.attempts = [
      ...dl.attempts,
      { at: now.toISOString(), status: out.status, error: `${from}: ${out.error}` },
    ];
    // The previous hop's provider facts must not describe the next channel's send.
    dl.channel = next;
    dl.provider = null;
    dl.accountModel = null;
    dl.toHash = null;
    dl.units = null;
    out = await run(next);
    from = next;
  }
  return out;
}

/**
 * Meta reported "not on WhatsApp" (or another undeliverable error) after the send returned
 * `sent`: run the SMS → email chain for that delivery now. Only for a transactional delivery
 * still `sent`; the caller keeps the final-failure path otherwise.
 */
export async function fallbackAfterAsyncFailure(
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  n: NotificationE,
  now: Date,
  reason: string,
): Promise<SendOutcome> {
  dl.status = "queued"; // failed → queued is the retry transition dispatchDue uses
  let out: SendOutcome;
  try {
    out = await continueFallback(
      dl,
      now,
      (channel) => attemptOn(channel, em, tenantId, dl, n, now),
      {
        status: "failed",
        error: reason,
      },
    );
  } catch (e) {
    out = { status: "failed", error: e instanceof Error ? e.message.slice(0, 120) : "error" };
  }
  applyOutcome(dl, out, now);
  return out;
}

const attempt = (em: EntityManager, tenantId: string, dl: DeliveryE, n: NotificationE, now: Date) =>
  withFallback(dl, n.category, now, (channel) => attemptOn(channel, em, tenantId, dl, n, now));

async function attemptOn(
  channel: string,
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  n: NotificationE,
  now: Date,
): Promise<SendOutcome> {
  if (channel === "push") {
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
  if (channel === "email") {
    const academy = await academyOf(tenantId);
    const c = await emailRecipient(tenantId, dl.recipientUserId, academy);
    if (!c)
      return { status: "bounced", error: "no email address for the recipient in this academy" };
    const suppressed = await emailSuppressed(em, c.email, n.category);
    if (suppressed) return { status: "bounced", error: `suppressed: ${suppressed}` };
    const mail = await emailFor(n, academy, c);
    const d = n.data as Record<string, unknown>;
    const unsubscribe = n.category === "marketing" ? str(d.unsubscribeUrl) : null;
    return sendEmail({
      to: c.email,
      ...mail,
      idempotencyKey: dl.id,
      fromName: n.category === "marketing" ? (str(d.fromName) ?? academy.name) : null,
      replyTo: n.category === "marketing" ? str(d.replyTo) : null,
      // RFC 8058 one-click unsubscribe on every marketing email (6.2).
      headers: unsubscribe
        ? {
            "List-Unsubscribe": `<${unsubscribe}>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : undefined,
      // Resend echoes these on its webhooks (email-webhooks.ts): delivered / opened / bounced.
      tags: { tenant: tenantId, delivery: dl.id },
    });
  }
  if (channel === "sms") return attemptSms(em, tenantId, dl, n.body, dl.id);
  if (channel === "whatsapp")
    return attemptWhatsApp(
      em,
      tenantId,
      dl,
      n.body,
      n.category === "marketing" ? "marketing" : "utility",
    );
  return { status: "sent", providerRef: n.id };
}

/** A recipient's mobile number in this academy (people), used to send and never stored. */
export async function phoneOf(tenantId: string, userId: string): Promise<string | null> {
  try {
    const r = await people.contactPhones({ userIds: [userId] }, { authData: system(tenantId) });
    return r.phones[0]?.phone ?? null;
  } catch {
    return null;
  }
}

/** The public webhook URL a provider reports delivery status to (signed; see webhooks.ts). */
export const smsCallbackUrl = (provider: string, tenantId: string) =>
  `${envConfig().apiBaseUrl}/notifications/webhooks/sms/${provider}/${tenantId}`;

/** What one SMS attempt did, with the provider facts the delivery log / campaign results keep. */
export interface SmsAttempt {
  outcome: SendOutcome;
  provider: string | null;
  accountModel: string | null;
  toHash: string | null;
  units: number | null;
}

/**
 * One SMS through the academy's provider (the SMS port), inside withTenant. Not configured / not
 * verified / paused ⇒ skipped. A BYO authentication failure pauses the channel and tells the
 * admin who set it up (7.7); nothing more is sent on SMS until it is verified again. Shared by
 * deliveries, digests and CRM lead messages (`to` is E.164, read by the caller and never stored; null = the person has no number).
 */
export async function sendSmsText(
  em: EntityManager,
  tenantId: string,
  input: {
    to: string | null;
    body: string;
    idempotencyKey: string;
    /** CRM leads have no consent ledger: a number that replied STOP is skipped (sms_opt_outs). */
    honourOptOut?: boolean;
  },
): Promise<SmsAttempt> {
  const none = (outcome: SendOutcome): SmsAttempt => ({
    outcome,
    provider: null,
    accountModel: null,
    toHash: null,
    units: null,
  });
  const cfg = await loadSmsConfig(em);
  if (!cfg || cfg.status !== "verified")
    return none({ status: "skipped", error: "sms is not set up for this academy" });
  const creds = await credentialsFor(em, tenantId, cfg);
  if (!creds) return none({ status: "skipped", error: "sms provider credentials are missing" });
  if (!input.to)
    return none({ status: "bounced", error: "no mobile number for the recipient in this academy" });
  if (input.honourOptOut) {
    const out = await em.execute<{ to_hash: string }[]>(
      `SELECT to_hash FROM sms_opt_outs
        WHERE to_hash = ? AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
      [sha256Hex(input.to)],
    );
    if (out.length) return none({ status: "skipped", error: "recipient replied STOP on SMS" });
  }
  const facts = {
    provider: cfg.provider as string,
    accountModel: cfg.accountModel as string,
    toHash: sha256Hex(input.to),
  };
  try {
    const r = await smsProvider(cfg.provider).send(
      {
        to: input.to,
        from: cfg.sender,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
        statusCallbackUrl: smsCallbackUrl(cfg.provider, tenantId),
      },
      creds,
    );
    // A PR preview's inbox shows what the person would have read (test-outbox.ts).
    if (fakeProvidersSelected())
      await recordOutboxQuietly({
        tenantId,
        channel: "sms",
        provider: cfg.provider,
        to: input.to,
        body: input.body,
        metadata: {
          providerRef: r.providerMessageId,
          idempotencyKey: input.idempotencyKey,
          units: r.units,
        },
      });
    return {
      outcome: { status: "sent", providerRef: r.providerMessageId },
      ...facts,
      units: r.units,
    };
  } catch (e) {
    const fail = (outcome: SendOutcome): SmsAttempt => ({ outcome, ...facts, units: null });
    if (!(e instanceof ProviderError))
      return fail({ status: "failed", error: `${cfg.provider}:error` });
    if (e.code === "AUTH" && cfg.accountModel === "byo") {
      await setSmsStatus(em, "paused", e.providerCode);
      await notifyProviderPaused(tenantId, cfg.updatedBy, cfg.provider);
    }
    if (e.code === "RECIPIENT_INVALID") return fail({ status: "bounced", error: e.providerCode });
    return fail({ status: "failed", error: e.providerCode });
  }
}

/** SMS for one delivery: the recipient's number from people, facts recorded on the row. */
async function attemptSms(
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  body: string,
  idempotencyKey: string,
): Promise<SendOutcome> {
  const to = await phoneOf(tenantId, dl.recipientUserId);
  const r = await sendSmsText(em, tenantId, { to, body, idempotencyKey });
  if (r.provider) {
    dl.provider = r.provider;
    dl.accountModel = r.accountModel;
    dl.toHash = r.toHash;
    dl.units = r.units;
  }
  return r.outcome;
}

/** WhatsApp through Academorix's WhatsApp number (whatsapp.ts); facts recorded like SMS. */
async function attemptWhatsApp(
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  text: string,
  purpose: "utility" | "marketing" = "utility",
): Promise<SendOutcome> {
  const to = await phoneOf(tenantId, dl.recipientUserId);
  if (!to)
    return { status: "bounced", error: "no mobile number for the recipient in this academy" };
  const academy = await academyOf(tenantId);
  const r = await sendWhatsApp(em, {
    to,
    text,
    academyName: academy.name,
    locale: academy.defaultLocale,
    callbackData: callbackDataFor(tenantId, dl.id),
    purpose,
  });
  dl.provider = "whatsapp_cloud";
  dl.accountModel = "managed";
  dl.toHash = r.toHash;
  // One message = one unit (Meta bills per conversation / template message, not per segment).
  if (r.outcome.status === "sent") dl.units = 1;
  return r.outcome;
}

async function notifyProviderPaused(
  tenantId: string,
  adminUserId: string | null,
  provider: string,
) {
  if (!adminUserId) return;
  const at = new Date();
  try {
    await deliverIntent(tenantId, {
      category: "account",
      kind: "provider_paused",
      dedupeKey: `provider-paused:sms:${provider}:${at.toISOString().slice(0, 13)}`,
      recipientUserId: adminUserId,
      title: "SMS is paused",
      body: `${provider === "twilio" ? "Twilio" : "Unifonic"} refused your academy's credentials. Replace them in Marketing → Settings and verify again; no SMS is sent until then.`,
      createdAt: at.toISOString(),
      channels: ["in_app", "email"],
      data: { channel: "sms", provider },
    } as NotificationIntent);
  } catch (e) {
    warn("provider-paused notice failed", {
      error: e instanceof Error ? e.message : "error",
    });
  }
}

/** Marketing results (spec 048): publish a delivery's status when the intent carries a sendId. */
export async function publishDelivery(
  tenantId: string,
  dl: Pick<DeliveryE, "id" | "recipientUserId" | "channel" | "provider" | "accountModel" | "units">,
  n: Pick<NotificationE, "category" | "data">,
  status: DeliveryUpdatedV1["status"],
  error: string | null,
  at = new Date(),
) {
  const d = n.data as Record<string, unknown>;
  if (n.category !== "marketing" || typeof d.sendId !== "string") return;
  try {
    await deliveryUpdated.publish({
      version: 1,
      tenantId,
      deliveryId: dl.id,
      sendId: d.sendId,
      campaignId: typeof d.campaignId === "string" ? d.campaignId : null,
      recipientUserId: dl.recipientUserId,
      channel: dl.channel,
      status,
      error,
      provider: dl.provider ?? null,
      accountModel: dl.accountModel ?? null,
      units: dl.units ?? null,
      occurredAt: at.toISOString(),
    });
  } catch (e) {
    warn("delivery-updated publish failed", {
      error: e instanceof Error ? e.message : "error",
    });
  }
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
 * What happens after a transactional WhatsApp send the provider accepted: workflows.ts registers
 * the receipt wait (backlog 14.15) here at load, so this module never imports the workflow
 * definitions that build on it (no import cycle).
 */
export interface WhatsAppSentHook {
  /** Start the wait inside the delivery's transaction; returns the run id. */
  start(
    em: EntityManager,
    tenantId: string,
    input: { deliveryId: string; notificationId: string },
  ): Promise<string>;
  /** Drive the started runs once that transaction has committed. */
  kick(tenantId: string, runIds: string[]): Promise<void>;
}

let whatsappSent: WhatsAppSentHook | null = null;

export function onWhatsAppSent(hook: WhatsAppSentHook): void {
  whatsappSent = hook;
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
  const waits: string[] = [];
  const sent = await withTenant(orm, { tenantID: tenantId }, async (em) => {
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
      // Backlog 13.2 / 14.15: a transactional WhatsApp the provider accepted waits for its receipt
      // (workflows.ts) — no receipt in 10 minutes, or a failed one, falls back to SMS → email.
      // Started in this transaction, so the wait exists exactly when the `sent` commits.
      if (
        whatsappSent &&
        dl.channel === "whatsapp" &&
        out.status === "sent" &&
        note.category !== "marketing"
      )
        waits.push(
          await whatsappSent.start(em, tenantId, { deliveryId: dl.id, notificationId: note.id }),
        );
      await publishDelivery(
        tenantId,
        dl,
        note,
        out.status,
        out.status === "sent" ? null : out.error,
        now,
      );
      n++;
    }
    await em.flush();
    return n;
  });
  if (waits.length && whatsappSent) await whatsappSent.kick(tenantId, waits);
  return sent;
}

/** A digest as one short text (SMS / WhatsApp): counts per section, titles, the inbox link. */
export function digestText(
  academy: string,
  batch: { count: number; sections: { label: string; items: { title: string }[] }[] },
): string {
  const sections = batch.sections
    .map((s) => `${s.label}: ${s.items.map((i) => i.title).join(", ")}`)
    .join(" · ");
  const line = `${academy}: ${batch.count} update${batch.count === 1 ? "" : "s"} — ${sections}`;
  // Keep a digest to about two SMS segments; the inbox has the rest.
  return `${line.length > 240 ? `${line.slice(0, 239)}…` : line}\n${APP_URL}/notifications`;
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
        const c = await emailRecipient(tenantId, batch.recipientUserId, academy);
        if (!c)
          out = { status: "bounced", error: "no email address for the recipient in this academy" };
        else {
          const mail = await renderEmail("digest", {
            academy: { name: academy.name, logoUrl: academy.logoUrl },
            locale: c.locale,
            recipientFirstName: c.name.split(/\s+/)[0] ?? c.name,
            dateLabel: day(now.toISOString().slice(0, 10), c.locale),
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
      } else {
        // SMS / WhatsApp: one text per recipient × send time through the real provider path.
        const text = digestText(academy.name, batch);
        const first = rows[0]!;
        out =
          batch.channel === "whatsapp"
            ? await attemptWhatsApp(em, tenantId, first, text)
            : await attemptSms(
                em,
                tenantId,
                first,
                text,
                `digest:${batch.recipientUserId}:${batch.sendAt}`,
              );
        for (const r of rows.slice(1)) {
          r.provider = first.provider;
          r.accountModel = first.accountModel;
          r.toHash = first.toHash;
        }
      }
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
      error(`${name} failed for a tenant`, {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return n;
}

export { CATEGORY_INFO, nextRetryAt };
