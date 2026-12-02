import {
  batchDigests,
  CATEGORY_INFO,
  defaultMatrix,
  defaultPreference,
  formatMoney,
  MESSAGE_EMAIL_WINDOW_MS,
  NOTIFICATION_CATEGORIES,
  notificationPersona,
  buildIcs,
  nextRetryAt,
  quietHoursGoverned,
  recordDelivery,
  shouldDeliver,
  textRule,
  toNotification,
  TRIAL_DAYS,
  validateBlocks,
  withShortLink,
  type DeliveryRecord,
  type DeliveryStatus,
  type EmailBlock,
  type NotificationIntent,
  type Preference,
} from "@academorix/domain";
import type { EmailPalette } from "@academorix/theming/email";
import {
  emailLocale,
  renderEmail,
  type Academy,
  type AcademyContact,
  type EmailLocale,
  type EventNoticeKind,
  type FullCopy,
  type InvoiceFacts,
  type RenderedEmail,
  type SafeguardingNoticeKind,
  type StaffTaskKind,
} from "@academorix/emails";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { LockMode } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { APIError } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { assistant, commerce, iam, identity, people, settings, tenancy } from "~encore/clients";

import { consoleRoleOf } from "#lib/audit";
import { envConfig } from "#lib/env-config";
import { authAs } from "#lib/synthetic-auth";
import type { DispatchLane } from "./dispatch-request.service";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import {
  NO_PUSH_DEVICE,
  sendEmail,
  sendPush,
  sendPushBatch,
  type SendOutcome,
} from "./channels.service";
import { emailHash, emailSuppressed } from "./suppressions.service";
import { textSuppressed } from "./text-suppressions.service";
import { ERASED, erasedRecipients, linkContact, recipientErased } from "./contact-members.service";
import {
  deliveryUpdated,
  emergencyDeliveryFailed,
  type DeliveryUpdatedV1,
  type EmergencyDeliveryFailedV1,
} from "../../../infra/topics";
import { ProviderError } from "../../providers/services/sms.service";
import { smsProvider } from "../../providers/functions/registry.function";
import { credentialsFor, loadSmsConfig, setSmsStatus } from "./sms-config.service";
import {
  DEFAULT_SENDING_STUCK_MINUTES,
  SENDING_STUCK_MINUTES_RANGE,
} from "../functions/settings-definitions.function";
import { fixedTextWording, managedQuotaReached, unmetered } from "./quota.service";
import { MESSAGE_LINK_DAYS, shorten } from "../actions/short-links.action";
import { renderCopy } from "./copy.service";
import {
  DEFAULT_TIME_ZONE,
  familyCopy,
  hasFamilyCopy,
  inLocale,
  localeTag,
  type FamilyContext,
} from "../functions/family-copy.function";
import { staffCopy } from "../functions/templates.function";
import {
  isMemberRecoveryNotice,
  kindOnlyPush,
  memberRecoveryTextLink,
  pushNotice,
  smsText,
  textNotice,
} from "../functions/text-copy.function";
import { financeEmailPolicyFrom } from "../functions/finance-email.function";
import {
  callbackDataFor,
  sendWhatsApp,
  whatsappAvailable,
} from "../../whatsapp/services/whatsapp-send.service";
import {
  DeliveryRow,
  NotificationRow,
  PushDeviceRow,
  type DeliveryE,
  type NotificationE,
  type PushDeviceE,
} from "../../../database/entities/entities";
import { announce, memberChange } from "#lib/realtime/changes";
import { batchScope, mapLimit } from "../functions/batch-reads.function";
import { recordChanged } from "../../../../../live/src/infra/topics";
import { getOrm, ORM_POOL_MAX } from "../../../database/orm";
import {
  DISPATCH_CONCURRENCY_KEY,
  isBackpressure,
  noteAnswer,
  paceFor,
  PROVIDER_RATE_DEFAULTS,
  providerRateKey,
  takeSendToken,
  takeToken,
  withPrepaidToken,
  type ProviderKey,
} from "./rate-limits.service";
import { driveFallbacks, startFallbackIn, registerFallbackHops } from "./workflows.service";
import { groupAnswer, planSendUnits, settleGroupFailure } from "../actions/push-batch";
import { oneClickUrl } from "../../../../../service-kit/fragment-link";

/*
 * The pipeline: intent → shouldDeliver(recipient's preferences) → one inbox row (deduped on
 * (recipient, dedupeKey)) + one delivery row per channel that isn't skipped → dispatch now
 * (instant), at quiet-hours end (deferred) or with the daily digest. Failed deliveries retry
 * on RETRY_POLICY (1m → 5m → 30m → 2h, 5 attempts) from the retry cron.
 */

/**
 * The console origin notification links point at: local dev, or this environment's own console
 * from the one host map (ADR 0014 §1, env-config `consoleUrl`: `console.academorix.com` in
 * production, the staging console on staging, the workers.dev console on dev and in a preview).
 * The same source identity's account emails use (`mailer.ts` `consolePage`).
 */
export const APP_URL = ((): string => {
  const env = appMeta().environment;
  if (env.cloud === "local") return "http://localhost:3200";
  return envConfig().consoleUrl;
})();

/**
 * The sign-in host (ADR 0014 §1: `auth.` in production serves every sign-in screen), for the
 * sign-in, forgot-password and reset links in notification emails (identity's `authPage`).
 */
export const AUTH_URL = ((): string => {
  const env = appMeta().environment;
  if (env.cloud === "local") return "http://localhost:3200";
  return envConfig().authUrl;
})();

/**
 * Where a notification link points (row 11.21). The family app's own invoice and signing routes
 * (`/pay/inv_…`, `/documents/sign/…`) are claimed as universal links on the public site, so they
 * go out on `<site>`: the app opens them, and without it the site says to get the app. The
 * console has no such routes. Everything else stays on the console.
 */
export function notificationLink(path: string): string {
  const site = path.startsWith("/pay/inv_") || path.startsWith("/documents/sign/");
  return `${site ? envConfig().siteUrl : APP_URL}${path}`;
}

export interface AcademyDefaults {
  matrix: Preference["matrix"];
  mode: Preference["mode"];
  quietHours: Preference["quietHours"];
  digestAt: string;
  timezone: string;
  /** Backlog 13.8: the hops after a failed WhatsApp send, in order (empty = no fallback). */
  fallback: FallbackChannel[];
}

/** Spelled out (not `typeof …[number]`): Encore's schema parser reads wire types. */
export type FallbackChannel = "sms" | "email";
export const FALLBACK_CHANNELS = ["sms", "email"] as const satisfies readonly FallbackChannel[];

/** A stored or requested fallback order, cleaned: known hops only, each once; missing ⇒ the default. */
export function fallbackOrder(v: unknown): FallbackChannel[] {
  if (!Array.isArray(v)) return [...FALLBACK_CHANNELS];
  return [...new Set(v)].filter((c): c is FallbackChannel =>
    (FALLBACK_CHANNELS as readonly unknown[]).includes(c),
  );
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
    fallback: fallbackOrder(stored?.fallback),
  };
}

export async function loadDefaults(em: EntityManager): Promise<AcademyDefaults> {
  const rows = await em.execute<{ settings: Partial<AcademyDefaults> }[]>(
    `SELECT settings FROM academy_defaults WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return defaultsFrom(rows[0]?.settings ?? null);
}

/** A user's effective preference: their own row over the academy's defaults. */
export async function preferenceOf(em: EntityManager, userId: string): Promise<Preference> {
  const d = await loadDefaults(em);
  const rows = await em.execute<{ preference: Partial<Preference> }[]>(
    `SELECT preference FROM preferences WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND user_id = ?`,
    [fromPublicId("user", userId)],
  );
  return mergePreference(d, rows[0]?.preference, userId);
}

/** Pure: a user's stored preference (absent = none) over the academy's defaults. */
export function mergePreference(
  d: AcademyDefaults,
  own: Partial<Preference> | undefined,
  userId: string,
): Preference {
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

/**
 * A sandbox academy (tenancy/sandbox.ts, row 20.28) or one still in setup mode (not live yet) sends outside the inbox only to its staff —
 * a recipient holding a console role there. A live academy answers false without asking iam.
 */
export async function sandboxNonStaffRecipient(tenantId: string, userId: string): Promise<boolean> {
  // One request's batch reads the academy's row once (batch-reads.ts); otherwise one call each.
  const scope = batchScope(tenantId);
  const t = scope
    ? await (scope.summary ??= tenancy
        .tenantSummaries({ ids: [tenantId] })
        .then((r) => r.tenants[0])
        .catch((e: unknown) => {
          scope.summary = undefined; // a failed read is not kept: the next recipient asks again
          throw e;
        }))
    : (await tenancy.tenantSummaries({ ids: [tenantId] })).tenants[0];
  if (!t?.sandbox && !t?.setupMode) return false;
  return consoleRoleOf(await iam.resolve({ userID: userId, tenantID: tenantId })) === null;
}

/**
 * Has this member already been queued a message email for the same thread within the last hour?
 * (Inside withTenant: RLS scopes the read to the academy.) Any status counts, so a failed send
 * waiting to retry still holds the next one back; the retry is the same single message.
 */
async function messageEmailRecent(
  em: EntityManager,
  intent: NotificationIntent,
  now: Date,
): Promise<boolean> {
  const threadId = (intent.data as { threadId?: unknown }).threadId;
  if (typeof threadId !== "string") return false;
  // Atomic: two messages in one thread reach here at once, each in its own transaction, and both
  // would count zero. A transaction-scoped lock per (academy, member, thread) makes the second
  // wait until the first has committed its delivery row, so it counts one and sends none. The
  // check and the delivery insert are the same transaction (`deliverIntent`), and the lock lets go
  // at commit.
  await em.execute(
    `SELECT pg_advisory_xact_lock(
       hashtextextended('message-email:' || coalesce(current_setting('app.tenant_id', true), '') || ':' || ?, 0))`,
    [`${intent.recipientUserId}:${threadId}`],
  );
  const rows = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n
       FROM deliveries d
       JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
      WHERE d.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND d.recipient_user_id = ?
        AND d.channel = 'email'
        AND n.category = 'messages'
        AND n.data->>'threadId' = ?
        AND d.created_at > ?::timestamptz - (? || ' milliseconds')::interval`,
    [
      fromPublicId("user", intent.recipientUserId),
      threadId,
      now.toISOString(),
      String(MESSAGE_EMAIL_WINDOW_MS),
    ],
  );
  return (rows[0]?.n ?? 0) > 0;
}

/**
 * "Let AI draft this" (plan ai-full-scope §5): the hint the inbox item carries, only when the
 * producer asked for one AND the assistant allows it for this recipient (`ai.hints`, the academy's
 * AI switch, the recipient's grants, the child's guardian "yes" for AI). Stored on the inbox row
 * only: push, email, SMS and WhatsApp never read it. Any failure answers no hint.
 */
export async function aiHintFor(
  tenantId: string,
  intent: Pick<NotificationIntent, "ai" | "recipientUserId" | "athleteId" | "category" | "kind">,
): Promise<{ kind: string; capability: string; recordRef: string | null } | null> {
  if (!intent.ai?.kind) return null;
  try {
    const r = await assistant.aiHintAllowed(
      {
        recipientUserId: intent.recipientUserId,
        kind: intent.ai.kind,
        recordRef: intent.ai.recordRef ?? null,
        athleteId: intent.athleteId ?? null,
        category: intent.category,
        notificationKind: intent.kind,
      },
      { authData: system(tenantId) },
    );
    return r.ai;
  } catch (e) {
    warn("ai hint check failed; delivered without a hint", { err: String(e) });
    return null;
  }
}

/** The academy's notification switches `shouldDeliver` reads (FOLLOWUP-B, NS11). */
export interface AcademySwitches {
  /** "Urgent account notices ignore quiet hours" (default on). */
  urgentAccountIgnoresQuietHours: boolean;
  /** Family invites by text, per channel (default off). */
  familyInvites: { sms: boolean; whatsapp: boolean };
}

/** Pure: the switches from the academy's effective settings (absent = the defaults). */
export function academySwitchesFrom(entries: { key: string; value: unknown }[]): AcademySwitches {
  const v = (k: string) => entries.find((e) => e.key === k)?.value;
  return {
    urgentAccountIgnoresQuietHours: v("notifications.urgentAccountIgnoresQuietHours") !== false,
    familyInvites: {
      sms: v("notifications.familyInvites.sms") === true,
      whatsapp: v("notifications.familyInvites.whatsapp") === true,
    },
  };
}

/**
 * The academy's switches, read only for an intent they govern. Unreadable settings keep today's
 * behaviour: urgent notices go through, family invites stay off (fail closed).
 */
export async function academySwitches(
  tenantId: string,
  intent: NotificationIntent,
): Promise<AcademySwitches | null> {
  const invite =
    textRule(intent, "sms") === "academy" || textRule(intent, "whatsapp") === "academy";
  if (!invite && !quietHoursGoverned(intent)) return null;
  return tenantSettingEntries(tenantId)
    .then((entries) => academySwitchesFrom(entries))
    .catch(() => academySwitchesFrom([]));
}

/**
 * The academy's effective tenant-scope settings (entries). Inside one request's batch it is read
 * once and shared (batch-reads.ts); a failed read is not kept, so the next caller asks again.
 */
function tenantSettingEntries(tenantId: string): Promise<{ key: string; value: unknown }[]> {
  const read = () =>
    settings
      .effectiveInternal({ scope: "tenant" }, { authData: system(tenantId) })
      .then((r) => r.entries);
  const scope = batchScope(tenantId);
  if (!scope) return read();
  return (scope.settings ??= read().catch((e: unknown) => {
    scope.settings = undefined;
    throw e;
  }));
}

/** Record an intent for its recipient (inbox + delivery rows) and dispatch what is due now. */
export async function deliverIntent(
  tenantId: string,
  intent: NotificationIntent,
  now = new Date(),
): Promise<DeliverResult> {
  fromPublicId("user", intent.recipientUserId);
  const sandboxNonStaff = await sandboxNonStaffRecipient(tenantId, intent.recipientUserId);
  const hint = await aiHintFor(tenantId, intent);
  // U3: a family notice is stored (the inbox row) in the recipient's language, with its times in
  // the academy's zone; the producer's text stays when no built-in copy fits.
  const words = await familyWords(tenantId, intent);
  const switches = await academySwitches(tenantId, intent);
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
      messageEmailRecent:
        intent.category === "messages" && devices === 0
          ? await messageEmailRecent(em, intent, now)
          : undefined,
      channelAvailable: await channelAvailability(em),
      marketingConsent:
        intent.category === "marketing"
          ? await marketingConsentOf(em, intent.recipientUserId)
          : undefined,
      sandboxNonStaff,
      urgentAccountIgnoresQuietHours: switches?.urgentAccountIgnoresQuietHours,
      academyText: switches?.familyInvites,
    });
    const inApp = plan.decisions.find((d) => d.channel === "in_app");
    const n = toNotification(words ? { ...intent, ...words } : intent, newPublicId("notification"));
    const inserted = await em.execute<{ id: string }[]>(
      `INSERT INTO notifications (id, tenant_id, recipient_user_id, category, kind, title, body, athlete_id, data, deep_link,
                                  actions, mandatory, in_inbox, dedupe_key, created_at, ai)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?::jsonb)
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
        hint ? JSON.stringify(hint) : null,
      ],
    );
    const decisions = plan.decisions.map((d) => ({
      channel: d.channel,
      action: d.action,
      reason: d.reason,
    }));
    if (inserted.length === 0)
      return { notificationId: null, duplicate: true, decisions, due: false };
    // Whether any row written here is for sending now (not the inbox, not a digest, not deferred):
    // only then is there anything for `dispatchDue` to look for.
    let due = false;
    for (const d of plan.decisions) {
      if (d.action === "skip") continue;
      const inbox = d.channel === "in_app";
      const mode = d.action === "digest" ? "digest" : d.action === "defer" ? "deferred" : "instant";
      const sendAt = d.sendAt ? new Date(d.sendAt) : now;
      if (!inbox && mode !== "digest" && sendAt.getTime() <= now.getTime()) due = true;
      em.create(DeliveryRow, {
        id: newPublicId("delivery"),
        tenantId: tenantId as never,
        notificationId: n.id as never,
        recipientUserId: n.recipientUserId as never,
        channel: d.channel,
        mode,
        status: inbox ? "delivered" : "queued",
        attempts: inbox ? [{ at: now.toISOString(), status: "delivered" }] : [],
        providerRef: inbox ? n.id : null,
        sendAt,
        nextRetryAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
        priority: deliveryPriority(n.category, d.channel),
      });
    }
    await recordNoDevicePushes(
      em,
      [
        {
          notificationId: n.id,
          recipientUserId: n.recipientUserId,
          category: n.category,
          kind: n.kind,
          data: n.data,
          plan,
        },
      ],
      now,
    );
    await em.flush();
    return { notificationId: n.id, duplicate: false, decisions, due };
  });
  // Their open console and app refetch the inbox and the badge at once: the recipient's own
  // connections only, an id and nothing else (live/events.ts, `userId`). Best effort.
  if (r.notificationId)
    await announce(
      recordChanged.publish(
        memberChange(tenantId, intent.recipientUserId, "notification", r.notificationId, "create"),
      ),
    );
  if (r.notificationId && r.due)
    await dispatchDue(tenantId, { notificationId: r.notificationId, now });
  return { notificationId: r.notificationId, duplicate: r.duplicate, decisions: r.decisions };
}

/**
 * The order a dispatcher takes a delivery in, lowest first (ACA-2242, migration 25). A safeguarding
 * notice (an emergency alert, a concern, a pickup alarm) is urgent: its push first (0), then its
 * email / SMS / WhatsApp (1); the urgent lane takes only these. Bulk (announcements, marketing) is
 * last. Every delivery row is written with it (`deliverIntent`, fanout.ts `recordChunk`).
 */
export function deliveryPriority(category: string, channel: string): number {
  if (category === "safeguarding") return channel === "push" ? 0 : 1;
  if (category === "announcements" || category === "marketing") return 8;
  return 5;
}

/** An emergency alert: safety's broadcast (`emergency_alert` with a `broadcastId`, ACA-2251). */
export const isEmergencyAlert = (n: { category: string; kind: string; data?: unknown }) =>
  n.category === "safeguarding" &&
  n.kind === "emergency_alert" &&
  typeof (n.data as Record<string, unknown> | null | undefined)?.broadcastId === "string";

/** What `recordNoDevicePushes` needs of one notice written here. */
type NoDeviceCandidate = {
  notificationId: string;
  recipientUserId: string;
  category: string;
  kind: string;
  data?: unknown;
  plan: ReturnType<typeof shouldDeliver>;
};

/** Skipped push rows per statement. */
const NO_DEVICE_CHUNK = 500;

/**
 * ACA-2251: an emergency alert's push to a member with no working device is still written, as a
 * skipped push row ("no registered device", priority 0): the outbox `reportUndeliveredEmergencies`
 * reads, so the roll-call shows them "not delivered, no working device" and staff phone them.
 * Nothing is sent; the SMS fallback is unchanged. Called for the notices written in this
 * transaction only (a duplicate writes nothing), by `deliverIntent` and fanout.ts `recordChunk`.
 */
export async function recordNoDevicePushes(
  em: EntityManager,
  written: readonly NoDeviceCandidate[],
  now: Date,
): Promise<void> {
  const rows: unknown[][] = [];
  for (const w of written) {
    if (!isEmergencyAlert(w)) continue;
    const push = w.plan.decisions.find((d) => d.channel === "push");
    if (push?.action !== "skip" || push.reason !== "no_push_permission") continue;
    rows.push([
      fromPublicId("delivery", newPublicId("delivery")),
      fromPublicId("notification", w.notificationId),
      fromPublicId("user", w.recipientUserId),
      JSON.stringify([{ at: now.toISOString(), status: "skipped", error: NO_PUSH_DEVICE }]),
      now.toISOString(),
      NO_PUSH_DEVICE,
      now.toISOString(),
      now.toISOString(),
    ]);
  }
  for (let c = 0; c < rows.length; c += NO_DEVICE_CHUNK) {
    const part = rows.slice(c, c + NO_DEVICE_CHUNK);
    await em.execute(
      `INSERT INTO deliveries (id, tenant_id, notification_id, recipient_user_id, channel, mode, status,
                               attempts, provider_ref, send_at, next_retry_at, last_error, created_at,
                               updated_at, priority)
       VALUES ${part
         .map(
           () =>
             `(?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 'push', 'instant', 'skipped', ?::jsonb, NULL, ?::timestamptz, NULL, ?, ?::timestamptz, ?::timestamptz, 0)`,
         )
         .join(", ")}`,
      part.flat(),
    );
  }
}

/** Highest priority the urgent lane takes. */
export const URGENT_MAX_PRIORITY = 1;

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
  /** #16: the background `logoUrl` was made for (absent = light). */
  logoOn?: "light" | "dark";
  /** Spec 043: the academy's email band / keyline (null = the Academorix frame). */
  palette?: EmailPalette | null;
  /** #65: the dark-background logo the email band shows (null = `logoUrl`). */
  logoDarkUrl?: string | null;
  /** #65: public contact details + social links for the email footer. */
  contact?: AcademyContact | null;
  /** The academy's working language (en | ar), the fallback for its emails. */
  defaultLocale: string | null;
  /** Spec 057 V.13: the From display name for academy mail (null = plain Academorix). */
  fromName?: string | null;
  /** Spec 057 V.7: the academy's verified reply-to address (null = no Reply-To). */
  replyTo?: string | null;
  /** Spec 057 V.18: the name push shows for members of 2+ academies (short name, else name). */
  shortName?: string | null;
  /** Spec 057 V.18: `branding.push.academyName`; false = never label push. */
  pushAcademyName?: boolean;
}

const FALLBACK_ACADEMY: AcademyInfo = { name: "Your academy", logoUrl: null, defaultLocale: null };
/** Spec 057 §4.2: branding that doesn't answer in time gives the Academorix frame; the send goes on. */
const BRANDING_DEADLINE_MS = 2_000;
/**
 * How long one batch keeps a branding read that fell back before it asks again: as long as one
 * read may wait, so a single slow answer leaves only the sends of the next two seconds unbranded,
 * not a whole alert run, and a tenancy that stays slow costs at most half the time in waiting.
 */
const FALLBACK_KEPT_MS = BRANDING_DEADLINE_MS;

export function academyOf(tenantId: string): Promise<AcademyInfo> {
  // One request's batch frames every send with the same branding: read it once (batch-reads.ts).
  const scope = batchScope(tenantId);
  if (!scope) return readAcademy(tenantId);
  if (scope.academy) return scope.academy;
  const read = readAcademy(tenantId);
  scope.academy = read;
  // A read that fell back (slow or failed) is kept for a short while only: the sends of the next
  // FALLBACK_KEPT_MS use the plain frame without waiting again, then the batch asks once more.
  // One timer per read, set where the read starts.
  void read.then((a) => {
    if (a !== FALLBACK_ACADEMY) return;
    setTimeout(() => {
      if (scope.academy === read) scope.academy = undefined;
    }, FALLBACK_KEPT_MS).unref();
  });
  return read;
}

async function readAcademy(tenantId: string): Promise<AcademyInfo> {
  try {
    const { branding: b } = await Promise.race([
      tenancy.brandingFor({ tenantId }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("branding deadline")), BRANDING_DEADLINE_MS).unref(),
      ),
    ]);
    return academyInfoOf(b);
  } catch {
    return FALLBACK_ACADEMY;
  }
}

type Branding = Awaited<ReturnType<typeof tenancy.brandingFor>>["branding"];

/**
 * Pure: what a send takes from `brandingFor`. The plan gate is tenancy's (`source: "fallback"`
 * already carries no logo, palette or sender name), so nothing here re-checks the plan.
 */
export function academyInfoOf(b: Branding | null): AcademyInfo {
  if (!b) return FALLBACK_ACADEMY;
  return {
    name: b.academy.name,
    logoUrl: b.logoUrl,
    logoOn: b.logoOn,
    defaultLocale: b.defaultLocale,
    palette: b.palette,
    logoDarkUrl: b.logoDarkUrl ?? null,
    contact: b.contact ?? null,
    fromName: b.email.fromName,
    replyTo: b.email.replyTo,
    shortName: b.academy.shortName ?? b.academy.name,
    pushAcademyName: b.pushAcademyName,
  };
}

/**
 * ACA-2179: the Reply-To on a marketing campaign email. The campaign's `marketing.emailReplyTo`
 * is honoured only when it is the address the academy verified by code (`verified`, branding's
 * `email.replyTo`, which tenancy answers only after the V.7 verification); any other address is
 * dropped for the verified one, else none. An unverified address never becomes a Reply-To.
 */
export function marketingReplyTo(requested: string | null, verified: string | null): string | null {
  if (!verified) return null;
  if (!requested) return verified;
  return requested.trim().toLowerCase() === verified.trim().toLowerCase()
    ? requested.trim()
    : verified;
}

/** #65: the email frame for an academy — logo pair, palette and footer contact, one shape everywhere. */
export function emailAcademy(academy: AcademyInfo): Academy {
  return {
    name: academy.name,
    logoUrl: academy.logoUrl,
    logoOn: academy.logoOn ?? null,
    logoDarkUrl: academy.logoDarkUrl ?? null,
    palette: academy.palette ?? null,
    contact: academy.contact ?? null,
  };
}

/** Pure (V.18): the push label, or null — only when the academy allows it and the member has 2+. */
export function pushLabelFor(academy: AcademyInfo, multiAcademy: boolean): string | null {
  if (!multiAcademy || academy.pushAcademyName === false) return null;
  return academy.shortName?.trim() || null;
}

/** V.18: the academy label for one recipient's push; any failure = no label, the push still goes. */
async function pushLabel(tenantId: string, userId: string): Promise<string | null> {
  const academy = await academyOf(tenantId);
  if (academy.pushAcademyName === false || !academy.shortName) return null;
  // Read for the whole claim at once when a batch is running (`prefetchMultiAcademy`).
  const known = batchScope(tenantId)?.multiAcademy?.get(userId);
  const multi =
    known ??
    (await identity
      .multiAcademyMembers({ userIds: [userId] }, { authData: system(tenantId) })
      .then((r) => r.userIds.includes(userId))
      .catch(() => false));
  return pushLabelFor(academy, multi);
}

/** identity's `multiAcademyMembers` answers at most this many users a call. */
const MULTI_ACADEMY_PER_CALL = 100;

/**
 * V.18 for a batch (ACA-2249): whether each of these push recipients belongs to two or more
 * academies, read in one call per 100 into the batch scope, instead of one identity round trip per
 * push inside its send slot. Nothing is read outside a batch scope, or when the academy's pushes
 * carry no label. A failed call leaves its recipients unread: each is then asked on its own, as
 * before.
 */
export async function prefetchMultiAcademy(
  tenantId: string,
  userIds: readonly string[],
): Promise<void> {
  const scope = batchScope(tenantId);
  if (!scope) return;
  const want = [...new Set(userIds)].filter((u) => !scope.multiAcademy?.has(u));
  if (!want.length) return;
  // A read that fails here only skips the prefetch: each push reads its label as before.
  const academy = await academyOf(tenantId).catch(() => null);
  if (!academy || academy.pushAcademyName === false || !academy.shortName) return;
  for (let i = 0; i < want.length; i += MULTI_ACADEMY_PER_CALL) {
    const ids = want.slice(i, i + MULTI_ACADEMY_PER_CALL);
    const r = await identity
      .multiAcademyMembers({ userIds: ids }, { authData: system(tenantId) })
      .catch(() => null);
    if (!r) continue;
    const yes = new Set(r.userIds);
    scope.multiAcademy ??= new Map();
    for (const u of ids) scope.multiAcademy.set(u, yes.has(u));
  }
}

export interface EmailRecipient {
  email: string;
  name: string;
  locale: EmailLocale;
  /** Spec 057 V.16: the recipient's `appearance.digits` — dates and amounts follow it. */
  digits?: Digits;
}

export type Digits = "latn" | "arab";

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";

/** Pure: `text` with its digits in the recipient's system (Latin ↔ Arabic-Indic). */
export function applyDigits(text: string, digits: Digits): string {
  return digits === "arab"
    ? text.replace(/[0-9]/g, (c) => ARABIC_INDIC[Number(c)]!)
    : text.replace(/[٠-٩]/g, (c) => String(ARABIC_INDIC.indexOf(c)));
}

/** The recipient's effective `appearance.digits` (theirs, else the academy's); Latin when unreadable. */
export function recipientDigits(tenantId: string, userId: string): Promise<Digits> {
  // Read once per recipient inside one request's batch (batch-reads.ts).
  const scope = batchScope(tenantId);
  if (!scope) return readRecipientDigits(tenantId, userId);
  let p = scope.digits.get(userId);
  if (!p) scope.digits.set(userId, (p = readRecipientDigits(tenantId, userId)));
  return p;
}

async function readRecipientDigits(tenantId: string, userId: string): Promise<Digits> {
  try {
    const set = await settings.effectiveInternal(
      { scope: "user" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Notifications" }) },
    );
    const v = set.entries.find((e) => e.key === "appearance.digits")?.value;
    return v === "arab" ? "arab" : "latn";
  } catch {
    return "latn";
  }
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
  // Inside one request's batch the contacts and languages of its recipients were read in one
  // call each (fanout.ts); a recipient not in those maps is read here, one by one, as always.
  const scope = batchScope(tenantId);
  const c = scope?.contacts?.has(userId)
    ? scope.contacts.get(userId)
    : (await identity.contacts({ userIds: [userId] }, as)).contacts[0];
  if (!c) return null;
  const guardian = scope?.languages?.has(userId)
    ? scope.languages.get(userId)!
    : await people
        .contactLanguages({ userIds: [userId] }, as)
        .then((r) => r.languages[0]?.language ?? null)
        .catch(() => null);
  return {
    email: c.email,
    name: c.name,
    locale: emailLocale(guardian ?? c.locale ?? academy.defaultLocale),
    digits: await recipientDigits(tenantId, userId),
  };
}

/**
 * True only when this request's batch read the recipient's contacts and they have no address in
 * this academy: exactly `emailRecipient`'s null, without a read (ACA-2249). Outside a batch, or
 * for anyone the batch did not read, false (the send reads as always).
 */
function knownWithoutAddress(tenantId: string, userId: string): boolean {
  const contacts = batchScope(tenantId)?.contacts;
  return Boolean(contacts?.has(userId) && !contacts.get(userId));
}

/** The language for one user of this academy, by the same order as `emailRecipient`. */
export async function recipientLocale(
  tenantId: string,
  userId: string,
  academy: AcademyInfo,
): Promise<EmailLocale> {
  const as = { authData: system(tenantId) };
  const scope = batchScope(tenantId);
  const guardian = scope?.languages?.has(userId)
    ? scope.languages.get(userId)!
    : await people
        .contactLanguages({ userIds: [userId] }, as)
        .then((r) => r.languages[0]?.language ?? null)
        .catch(() => null);
  const account = guardian
    ? null
    : scope?.contacts?.has(userId)
      ? (scope.contacts.get(userId)?.locale ?? null)
      : await identity
          .contacts({ userIds: [userId] }, as)
          .then((r) => r.contacts[0]?.locale ?? null)
          .catch(() => null);
  return emailLocale(guardian ?? account ?? academy.defaultLocale);
}

const ZONE_TTL_MS = 5 * 60_000;
const zoneCache = new Map<string, { zone: string; until: number }>();

/**
 * The academy's IANA time zone (tenancy `academyProfile`: its first region's, else its country's).
 * Unreadable ⇒ the pilot country's zone (`DEFAULT_TIME_ZONE`, Asia/Dubai). Cached for minutes:
 * it changes rarely and a burst of notices for one academy asks once.
 */
export async function academyZone(tenantId: string): Promise<string> {
  const hit = zoneCache.get(tenantId);
  if (hit && hit.until > Date.now()) return hit.zone;
  const zone = await tenancy
    .academyProfile({ tenantId })
    .then((r) => r.academy?.timezone ?? null)
    .catch(() => null);
  if (!zone) return DEFAULT_TIME_ZONE; // not cached: try again next time
  zoneCache.set(tenantId, { zone, until: Date.now() + ZONE_TTL_MS });
  return zone;
}

/** The language, digits and zone a family notice is rendered with for one recipient (never throws). */
export async function familyContext(
  tenantId: string,
  userId: string,
  academy?: AcademyInfo,
): Promise<FamilyContext> {
  const info = academy ?? (await academyOf(tenantId));
  const [locale, digits, timeZone] = await Promise.all([
    recipientLocale(tenantId, userId, info).catch(() => emailLocale(info.defaultLocale)),
    recipientDigits(tenantId, userId),
    academyZone(tenantId),
  ]);
  return { locale, digits, timeZone };
}

/** The built-in family wording for an intent, in its recipient's language; null = keep the producer's. */
export async function familyWords(
  tenantId: string,
  intent: NotificationIntent,
): Promise<{ title: string; body: string } | null> {
  if (!hasFamilyCopy(intent.category, intent.kind)) return null;
  try {
    return familyCopy(
      intent.category,
      intent.kind,
      intent.data,
      await familyContext(tenantId, intent.recipientUserId),
    );
  } catch {
    return null;
  }
}

/** A campaign's email blocks from intent data (JSON); anything invalid falls back to the body. */
export function campaignBlocks(raw: unknown): EmailBlock[] | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const blocks: unknown = JSON.parse(raw);
    if (!Array.isArray(blocks) || !blocks.length) return null;
    return validateBlocks(blocks as EmailBlock[]).length ? null : (blocks as EmailBlock[]);
  } catch {
    return null;
  }
}

function money(data: Record<string, unknown>, digits: Digits = "latn") {
  const amount = Number(data.amountMinor ?? 0);
  const currency = String(data.currency ?? "AED");
  return applyDigits(formatMoney({ amountMinor: amount, currency }), digits);
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/**
 * The money of an invoice notification as integer minor units plus the ISO currency, and its due
 * date, for the email's Gmail Invoice markup (ACA-2874). The visible amount keeps `money()`
 * (`formatMoney`); this is the machine-readable twin. Null unless both amount and currency are
 * really on the notification: markup never guesses a currency.
 */
function invoiceFacts(d: Record<string, unknown>): InvoiceFacts | null {
  const amountMinor = d.amountMinor;
  const currency = str(d.currency);
  if (typeof amountMinor !== "number" || !Number.isSafeInteger(amountMinor) || amountMinor < 0)
    return null;
  if (!currency) return null;
  return {
    amountMinor,
    currency,
    dueOn: str(d.dueOn),
    balanceMinor: typeof d.balanceMinor === "number" ? d.balanceMinor : null,
  };
}

/** A requirement kind in the reader's language (ACA-2444): a system value, never typed text. */
const REQUIREMENT_WORDS: Record<EmailLocale, Readonly<Record<string, string>>> = {
  en: {
    trade_licence: "Trade licence",
    proof_of_address: "Proof of address",
    background_check: "Background check",
    sms_sender_letter: "Sender name letter",
  },
  ar: {
    trade_licence: "الرخصة التجارية",
    proof_of_address: "إثبات العنوان",
    background_check: "فحص السجل",
    sms_sender_letter: "خطاب اسم المرسل",
  },
  ru: {
    trade_licence: "Торговая лицензия",
    proof_of_address: "Подтверждение адреса",
    background_check: "Проверка биографии",
    sms_sender_letter: "Письмо об имени отправителя",
  },
  hi: {
    trade_licence: "ट्रेड लाइसेंस",
    proof_of_address: "पते का प्रमाण",
    background_check: "पृष्ठभूमि जाँच",
    sms_sender_letter: "प्रेषक नाम पत्र",
  },
  ur: {
    trade_licence: "تجارتی لائسنس",
    proof_of_address: "پتے کا ثبوت",
    background_check: "پس منظر کی جانچ",
    sms_sender_letter: "بھیجنے والے کے نام کا خط",
  },
  bn: {
    trade_licence: "ট্রেড লাইসেন্স",
    proof_of_address: "ঠিকানার প্রমাণ",
    background_check: "পটভূমি যাচাই",
    sms_sender_letter: "প্রেরকের নামের চিঠি",
  },
  ml: {
    trade_licence: "ട്രേഡ് ലൈസൻസ്",
    proof_of_address: "വിലാസത്തിന്റെ തെളിവ്",
    background_check: "പശ്ചാത്തല പരിശോധന",
    sms_sender_letter: "അയയ്ക്കുന്നയാളുടെ പേരിനുള്ള കത്ത്",
  },
  fil: {
    trade_licence: "Trade license",
    proof_of_address: "Patunay ng address",
    background_check: "Background check",
    sms_sender_letter: "Sulat para sa sender name",
  },
  fa: {
    trade_licence: "مجوز تجاری",
    proof_of_address: "مدرک نشانی",
    background_check: "بررسی سوابق",
    sms_sender_letter: "نامه نام فرستنده",
  },
  "zh-Hans": {
    trade_licence: "营业执照",
    proof_of_address: "地址证明",
    background_check: "背景调查",
    sms_sender_letter: "发件人名称函",
  },
  fr: {
    trade_licence: "Licence commerciale",
    proof_of_address: "Justificatif de domicile",
    background_check: "Vérification des antécédents",
    sms_sender_letter: "Lettre de nom d'expéditeur",
  },
  es: {
    trade_licence: "Licencia comercial",
    proof_of_address: "Comprobante de domicilio",
    background_check: "Verificación de antecedentes",
    sms_sender_letter: "Carta de nombre de remitente",
  },
  "pt-BR": {
    trade_licence: "Licença comercial",
    proof_of_address: "Comprovante de endereço",
    background_check: "Verificação de antecedentes",
    sms_sender_letter: "Carta de nome do remetente",
  },
  de: {
    trade_licence: "Gewerbelizenz",
    proof_of_address: "Adressnachweis",
    background_check: "Hintergrundprüfung",
    sms_sender_letter: "Schreiben zum Absendernamen",
  },
  tr: {
    trade_licence: "Ticari lisans",
    proof_of_address: "Adres belgesi",
    background_check: "Geçmiş taraması",
    sms_sender_letter: "Gönderici adı yazısı",
  },
};
const requirementWord = (v: unknown, locale: EmailLocale): string | null => {
  const kind = str(v);
  return kind ? (REQUIREMENT_WORDS[locale][kind] ?? REQUIREMENT_WORDS.en[kind] ?? null) : null;
};

/** A date-only ISO string as "8 Oct 2026" / "٨ أكتوبر ٢٠٢٦"; anything else unchanged. */
function day(v: unknown, locale: EmailLocale, digits: Digits = "latn"): string {
  const s = str(v);
  if (!s || !/^\d{4}-\d{2}-\d{2}/.test(s)) return s ?? "";
  const d = new Date(`${s.slice(0, 10)}T12:00:00Z`);
  return applyDigits(
    new Intl.DateTimeFormat(
      locale === "ar" ? "ar" : locale === "en" ? "en-GB" : localeTag(locale),
      {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      },
    ).format(d),
    digits,
  );
}

// The stand-in when a notice carries no name, in all fifteen (ACA-2072, LANG-L04).
const FAMILY: FullCopy<string> = {
  en: "your family",
  ar: "عائلتك",
  hi: "आपका परिवार",
  ur: "آپ کا خاندان",
  bn: "আপনার পরিবার",
  ml: "നിങ്ങളുടെ കുടുംബം",
  fil: "iyong pamilya",
  fa: "خانوادهٔ شما",
  ru: "ваша семья",
  "zh-Hans": "您的家庭",
  fr: "votre famille",
  es: "su familia",
  "pt-BR": "sua família",
  de: "Ihre Familie",
  tr: "aileniz",
};
const CHILD: FullCopy<string> = {
  en: "your child",
  ar: "طفلك",
  hi: "आपका बच्चा",
  ur: "آپ کا بچہ",
  bn: "আপনার সন্তান",
  ml: "നിങ്ങളുടെ കുട്ടി",
  fil: "iyong anak",
  fa: "فرزند شما",
  ru: "ваш ребёнок",
  "zh-Hans": "您的孩子",
  fr: "votre enfant",
  es: "su hijo o hija",
  "pt-BR": "seu filho ou filha",
  de: "Ihr Kind",
  tr: "çocuğunuz",
};

/**
 * The email for a notification: a purpose-built template where one fits, else the announcement
 * one — rendered in the recipient's language. Safeguarding incidents never carry the child's
 * name or any detail (the template has no field for them).
 */
/**
 * The `.ics` of a session notification (created / moved / cancelled), or null for any other kind
 * or when the event carries no valid times. Same UID as the member's feed, so a calendar app
 * updates the one entry instead of adding a second. Title and venue only: no child's name.
 */
export function sessionIcs(
  n: Pick<NotificationE, "category" | "kind" | "data" | "createdAt">,
  now: Date,
): { filename: string; content: string; content_type: string } | null {
  if (n.category !== "schedule") return null;
  const cancelled = n.kind === "session_cancelled";
  if (!cancelled && n.kind !== "session_created" && n.kind !== "session_changed") return null;
  const d = n.data as Record<string, unknown>;
  const id = str(d.eventId);
  const start = str(d.startsAt);
  const end = str(d.endsAt);
  if (!id || !start || !end || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end)))
    return null;
  const at = new Date(n.createdAt).toISOString();
  const method = cancelled ? "CANCEL" : "PUBLISH";
  const ics = buildIcs({
    name: "Academorix",
    timeZone: "UTC",
    now,
    method,
    events: [
      {
        uid: `${id}@academorix.app`,
        start,
        end,
        summary: str(d.title) ?? "Session",
        location: str(d.venue),
        status: cancelled ? "CANCELLED" : "CONFIRMED",
        // Grows with each notification of the same event, so the newest copy wins.
        sequence: Math.floor(Date.parse(at) / 1000),
        updatedAt: at,
      },
    ],
  });
  return {
    filename: "session.ics",
    content: Buffer.from(ics).toString("base64"),
    content_type: `text/calendar; charset=utf-8; method=${method}`,
  };
}

/**
 * Which invoice PDF to attach to an e-mail, or null: only `payments.invoice_issued` with an
 * invoice id. Arabic for an Arabic reader, English otherwise (the PDF has no Russian layout).
 */
export function invoicePdfRequest(
  n: Pick<NotificationE, "category" | "kind" | "data">,
  locale: EmailLocale,
): { invoiceId: string; lang: "en" | "ar" } | null {
  if (n.category !== "payments" || n.kind !== "invoice_issued") return null;
  const invoiceId = str((n.data as Record<string, unknown>).invoiceId);
  return invoiceId ? { invoiceId, lang: locale === "ar" ? "ar" : "en" } : null;
}

/** The invoice PDF from commerce as a Resend attachment; best-effort — the e-mail still goes. */
async function invoicePdfAttachment(
  tenantId: string,
  n: Pick<NotificationE, "category" | "kind" | "data">,
  locale: EmailLocale,
): Promise<{ filename: string; content: string; content_type: string } | null> {
  const req = invoicePdfRequest(n, locale);
  if (!req) return null;
  try {
    const f = await commerce.invoicePdfAttachment(req, { authData: system(tenantId) });
    return { filename: f.filename, content: f.content, content_type: f.contentType };
  } catch (err) {
    warn("invoice PDF attachment skipped", { invoiceId: req.invoiceId, err: String(err) });
    return null;
  }
}

/**
 * The hosted pay link (`<site>/pay/<token>`, row 2.59) a `payments.payment_due` reminder carries,
 * so a payer without the app can pay; minted by commerce only when a send is really going out.
 * Best-effort: null (nothing payable, or commerce unreachable) keeps the app's link.
 */
async function reminderPayLink(
  tenantId: string,
  n: Pick<NotificationE, "category" | "kind" | "data" | "recipientUserId">,
): Promise<{ url: string; expiresAt: Date } | null> {
  if (n.category !== "payments" || n.kind !== "payment_due") return null;
  const invoiceId = str((n.data as Record<string, unknown>).invoiceId);
  if (!invoiceId?.startsWith("inv_")) return null;
  try {
    const r = await commerce.reminderPayLink(
      { invoiceId, payerUserId: n.recipientUserId },
      { authData: system(tenantId) },
    );
    return r.url && r.expiresAt ? { url: r.url, expiresAt: new Date(r.expiresAt) } : null;
  } catch (err) {
    warn("reminder pay link skipped", { invoiceId, err: String(err) });
    return null;
  }
}

/** Kinds whose email an academy's copy override can never replace (message text, incident). */
export const NO_EMAIL_OVERRIDE: ReadonlySet<string> = new Set([
  "messages.message",
  "messages.mention",
  "staff.incident_reported_staff",
  // Safeguarding: the mandatory email says only what kind of notice it is (no child, no detail).
  "safeguarding.emergency_alert",
  "safeguarding.concern_raised",
  "safeguarding.pickup_blocked",
  "safeguarding.late_pickup",
  "safeguarding.welfare_check",
  "safeguarding.concern_update",
  // "No safeguarding lead" (child safety): fixed wording, never an academy's.
  "account.no_safeguarding_lead",
  // System notices: the email is fixed by the kind, never an academy's wording.
  "account.trial_ended",
  "account.subscription_payment_failed",
  "account.operator_action",
  "account.closure_update",
  "account.role_changed",
  "account.organization_member_changed",
  "account.ownership_transfer",
  "account.requirement_requested",
  "payments.dispute_opened",
  "payments.invoice_voided",
  "payments.plan_cancelled",
  "payments.membership_paused",
]);

/**
 * Which `event-notice` email a notification becomes, and the one system value it shows. Pure so it
 * is tested; the detail is a plan key, a date, an amount or a role key, never typed text.
 */
export function eventNoticeOf(
  key: string,
  d: Record<string, unknown>,
  locale: EmailLocale,
  digits: Digits = "latn",
): { kind: EventNoticeKind; detail: string | null; path: string; mandatory: boolean } {
  const role = str(d.role)?.replace(/_/g, " ") ?? null;
  switch (key) {
    case "account.trial_ended":
      return { kind: "trial_ended", detail: null, path: "/settings/billing", mandatory: true };
    case "account.subscription_payment_failed":
      return {
        kind: "subscription_payment_failed",
        detail: null,
        path: "/settings/billing",
        mandatory: true,
      };
    case "account.operator_action": {
      const action = str(d.action);
      if (action === "trial_extended")
        return {
          kind: "trial_extended",
          detail: str(d.trialEndsAt) ? day(d.trialEndsAt, locale, digits) : null,
          path: "/settings/billing",
          mandatory: true,
        };
      if (action === "plan_changed")
        return {
          kind: "plan_changed",
          detail: str(d.plan),
          path: "/settings/billing",
          mandatory: true,
        };
      if (action === "founding_first_charge")
        return {
          kind: "founding_first_charge",
          detail: str(d.trialEndsAt) ? day(d.trialEndsAt, locale, digits) : null,
          path: "/settings/billing",
          mandatory: true,
        };
      if (action === "credit_applied")
        return {
          kind: "credit_applied",
          detail: typeof d.amountMinor === "number" ? money(d, digits) : null,
          path: "/settings/billing",
          mandatory: true,
        };
      // ACA-2165: a requirement was decided; the detail is the item's name from a fixed key, never
      // the reviewer's reason, and the button opens that item on the Requirements page.
      if (action === "requirement_approved" || action === "requirement_changes") {
        const requirement = str(d.requirement);
        return {
          kind: action === "requirement_approved" ? "requirement_approved" : "requirement_changes",
          detail: requirement ? requirement.replace(/_/g, " ") : null,
          path: `/settings/requirements${requirement ? `#${requirement}` : ""}`,
          mandatory: true,
        };
      }
      return { kind: "went_live", detail: null, path: "/", mandatory: true };
    }
    case "account.closure_update":
      return d.change === "cancelled"
        ? { kind: "closure_cancelled", detail: null, path: "/settings", mandatory: true }
        : {
            kind: "closure_started",
            detail: str(d.eraseAfter) ? day(d.eraseAfter, locale, digits) : null,
            path: "/settings",
            mandatory: true,
          };
    case "account.role_changed":
      return {
        kind:
          d.change === "revoked"
            ? "role_revoked"
            : d.change === "changed"
              ? "role_changed"
              : "role_granted",
        detail: role,
        path: "/",
        mandatory: true,
      };
    case "account.organization_member_changed":
      return d.change === "removed"
        ? { kind: "organization_removed", detail: null, path: "/", mandatory: true }
        : { kind: "organization_added", detail: role, path: "/", mandatory: true };
    // ACA-2774: an ownership offer moved; words only (never a name). The console's Settings holds it.
    case "account.ownership_transfer":
      return {
        kind:
          d.stage === "declined"
            ? "ownership_declined"
            : d.stage === "cancelled"
              ? "ownership_cancelled"
              : "ownership_offered",
        detail: null,
        path: "/settings",
        mandatory: true,
      };
    case "account.requirement_requested":
      // The kind of document asked for (a system value), never the reviewer's reason.
      return {
        kind: "requirement_requested",
        detail: requirementWord(d.kind, locale),
        path: "/settings/requirements",
        mandatory: false,
      };
    case "payments.dispute_opened":
      return {
        kind: "dispute_opened",
        detail: str(d.dueBy) ? day(d.dueBy, locale, digits) : null,
        path: "/",
        mandatory: false,
      };
    case "payments.invoice_voided":
      return { kind: "invoice_voided", detail: null, path: "/", mandatory: false };
    case "payments.plan_cancelled":
      return { kind: "plan_cancelled", detail: null, path: "/", mandatory: false };
    default:
      return {
        kind: "membership_paused",
        detail:
          str(d.from) && str(d.until)
            ? `${day(d.from, locale, digits)} – ${day(d.until, locale, digits)}`
            : null,
        path: "/",
        mandatory: false,
      };
  }
}

export async function emailFor(
  n: Pick<NotificationE, "category" | "kind" | "title" | "body" | "data" | "deepLink">,
  academy: AcademyInfo | Omit<AcademyInfo, "defaultLocale">,
  recipient: { name: string; locale: EmailLocale; digits?: Digits },
  /** A reminder's hosted pay link (reminderPayLink); wins over the app's pay screen. */
  hostedPayUrl: string | null = null,
): Promise<RenderedEmail> {
  const url = notificationLink(n.deepLink?.mobile ?? "/notifications");
  const preferencesUrl = `${APP_URL}/notifications/preferences`;
  const locale = recipient.locale;
  const digits = recipient.digits ?? "latn";
  const first = recipient.name.trim().split(/\s+/)[0] || recipient.name;
  const d = n.data as Record<string, unknown>;
  const frame = { academy: emailAcademy({ defaultLocale: null, ...academy }), locale };
  const key = `${n.category}.${n.kind}`;
  switch (key) {
    case "payments.invoice_issued":
    case "payments.payment_due":
      return renderEmail("payment-due", {
        ...frame,
        payerFirstName: first,
        invoiceNumber: String(d.number ?? d.invoiceId ?? ""),
        athleteName: str(d.athleteName) ?? inLocale(FAMILY, locale),
        amount: money(d, digits),
        // Billing day 1 (item 10, review L3): the due date before it is overdue ("due soon",
        // "due today"); the "Pay by" day (due + grace) only once it is overdue — as the push says.
        dueOn: day(d.phase === "overdue" && d.payBy ? d.payBy : d.dueOn, locale, digits),
        // The invoice's own due date (not the "Pay by" day), as ISO, for the Invoice markup.
        invoice: invoiceFacts(d),
        // The app's pay screen (`/pay/inv_…`, a universal link on the site), not the inbox link.
        payUrl:
          hostedPayUrl ??
          (str(d.invoiceId)?.startsWith("inv_")
            ? notificationLink(`/pay/${String(d.invoiceId)}`)
            : url),
        preferencesUrl,
      });
    case "payments.payment_failed":
      return renderEmail("payment-failed", {
        ...frame,
        payerFirstName: first,
        invoiceNumber: String(d.number ?? d.invoiceId ?? ""),
        athleteName: str(d.athleteName) ?? inLocale(FAMILY, locale),
        amount: money(d, digits),
        reason:
          str(d.reason) ??
          (locale === "ar"
            ? "رُفضت البطاقة"
            : locale === "ru"
              ? "Карта была отклонена"
              : "The card was declined"),
        pausesOn: null,
        invoice: invoiceFacts(d),
        updateCardUrl: `${APP_URL}/payment-methods`,
        preferencesUrl,
      });
    case "payments.payment_received":
      return renderEmail("payment-receipt", {
        ...frame,
        payerFirstName: first,
        kind: "payment",
        amount: money(d, digits),
        // A part payment's receipt: the balance still owed (money audit J-L10).
        balance:
          typeof d.balanceMinor === "number" && d.balanceMinor > 0
            ? money({ amountMinor: d.balanceMinor, currency: d.currency }, digits)
            : null,
        reference: str(d.number) ?? str(d.invoiceId),
        invoice: invoiceFacts(d),
        url,
        preferencesUrl,
      });
    case "payments.refund_decided":
      return renderEmail("payment-receipt", {
        ...frame,
        payerFirstName: first,
        kind: d.approved === true ? "refund_approved" : "refund_declined",
        amount: money(d, digits),
        reference: str(d.creditNoteNumber) ?? str(d.refundId),
        url,
        preferencesUrl,
      });
    case "payments.wallet_credit_added":
      return renderEmail("payment-receipt", {
        ...frame,
        payerFirstName: first,
        kind: "wallet_credit",
        amount: money(d, digits),
        note: str(d.reason),
        on: d.expiresOn ? day(d.expiresOn, locale, digits) : null,
        url,
        preferencesUrl,
      });
    case "schedule.session_changed":
    case "schedule.session_cancelled":
      return renderEmail("session-change", {
        ...frame,
        change: n.kind === "session_cancelled" ? "cancelled" : "moved",
        athleteName: str(d.athleteName) ?? inLocale(CHILD, locale),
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
        athleteFirstName: str(d.athleteFirstName) ?? inLocale(CHILD, locale),
        documentLabel: str(d.documentLabel) ?? n.title,
        dateLabel:
          n.kind === "document_expiring"
            ? day(d.expiresOn, locale, digits)
            : d.dueOn
              ? day(d.dueOn, locale, digits)
              : null,
        reason: n.kind === "document_rejected" ? n.body : null,
        url,
        preferencesUrl,
      });
    case "safeguarding.pickup_notice":
      return renderEmail("pickup-notice", {
        ...frame,
        athleteName: str(d.athleteFirstName) ?? inLocale(CHILD, locale),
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
    case "staff.registration_submitted":
    case "staff.incident_reported_staff":
      // Kind only, like the staff push: no child, no session, no detail. Staff open the record in
      // the console, so the link is the console route (not the mobile one).
      return renderEmail("staff-notice", {
        ...frame,
        kind: n.kind as "registration_submitted" | "incident_reported_staff",
        recipientFirstName: first,
        url: `${APP_URL}${n.deepLink?.console ?? "/notifications"}`,
        preferencesUrl,
      });
    case "messages.message":
    case "messages.mention":
      // Only that a message is waiting. The title names the sender and the thread, the body is
      // the text preview: neither may reach an email (messages can be safeguarding evidence).
      return renderEmail("new-message", {
        ...frame,
        recipientFirstName: first,
        url,
        preferencesUrl,
      });
    case "payments.membership_suspended":
      return renderEmail("membership-suspended", {
        ...frame,
        payerFirstName: first,
        bookingsCancelled: Number(d.bookingsCancelled ?? 0),
        membershipCount: Number(d.membershipCount ?? 1),
        payUrl: str(d.invoiceId)?.startsWith("inv_")
          ? notificationLink(`/pay/${String(d.invoiceId)}`)
          : url,
      });
    case "safeguarding.emergency_alert":
    case "safeguarding.concern_raised":
    case "safeguarding.pickup_blocked":
    case "safeguarding.late_pickup":
    case "safeguarding.welfare_check":
    case "safeguarding.concern_update":
      // Mandatory on email like every safeguarding notice, and kind only: the title and body
      // (a child's name, a time, a count, the alert's text) stay in the app, where access is
      // checked and logged. No preferences link: it can't be turned off.
      return renderEmail("staff-notice", {
        ...frame,
        kind: n.kind as SafeguardingNoticeKind,
        recipientFirstName: first,
        url,
        preferencesUrl: null,
      });
    case "staff.approval_requested":
    case "staff.expense_submitted":
      // Kind only, like the staff push: nothing about who asked or what for.
      return renderEmail("staff-notice", {
        ...frame,
        kind: n.kind as "approval_requested" | "expense_submitted",
        recipientFirstName: first,
        url: `${APP_URL}${n.deepLink?.console ?? "/notifications"}`,
        preferencesUrl,
      });
    case "account.trial_ended":
    case "account.subscription_payment_failed":
    case "account.operator_action":
    case "account.closure_update":
    case "account.role_changed":
    case "account.organization_member_changed":
    case "account.ownership_transfer":
    case "account.requirement_requested":
    case "payments.dispute_opened":
    case "payments.invoice_voided":
    case "payments.plan_cancelled":
    case "payments.membership_paused": {
      // The generic notice: system values only (a plan, a date, an amount, a role key); the
      // notice's own title and body (which an academy's copy could shape) never ride along.
      const e = eventNoticeOf(key, d, locale, digits);
      return renderEmail("event-notice", {
        ...frame,
        kind: e.kind,
        detail: e.detail,
        recipientFirstName: first,
        url:
          e.kind === "invoice_voided" ||
          e.kind === "plan_cancelled" ||
          e.kind === "membership_paused"
            ? url
            : `${APP_URL}${e.kind === "dispute_opened" ? (n.deepLink?.console ?? "/notifications") : e.path}`,
        preferencesUrl: e.mandatory ? null : preferencesUrl,
      });
    }
    case "staff.clearance_due":
      // Spec 054 B5: kind-only, in the recipient's language; the record opens in the console.
      return renderEmail("staff-task", {
        ...frame,
        recipientFirstName: first,
        kind: n.kind as StaffTaskKind,
        url: `${APP_URL}${n.deepLink?.console ?? "/notifications"}`,
        preferencesUrl,
      });
    case "marketing.promotion":
      // Spec 048: the academy's own words (already personalised by marketing) with the
      // unsubscribe link every marketing email carries.
      return renderEmail("marketing-campaign", {
        ...frame,
        subject: n.title,
        body: n.body,
        blocks: campaignBlocks(d.blocks),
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
        endsOn: day(d.trialEndsAt, locale, digits),
        trialDays: Number(d.trialDays ?? TRIAL_DAYS),
        choosePlanUrl: `${APP_URL}/settings/billing`,
        // Legal v2.2 T11: the notices after the end name the export window and the deletion day.
        ...(d.stage === "ended" || d.stage === "archived" || d.stage === "deleting"
          ? { stage: d.stage }
          : {}),
        ...(str(d.exportUntil) ? { exportUntil: day(d.exportUntil, locale, digits) } : {}),
        ...(str(d.deletesOn) ? { deletesOn: day(d.deletesOn, locale, digits) } : {}),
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
        resetUrl: `${AUTH_URL}/forgot-password`,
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
 * SMS, then email (the academy can reorder or drop hops, 13.8) — transactional only (a marketing fallback would skip that channel's consent).
 * Runs in order until one is sent; the first success ends the chain, so one message is charged
 * once. Each failed hop is a line in the delivery log's attempts, tagged with its channel, and the
 * row's channel always names the hop that last ran (so SMS receipts and STOP replies find it).
 */
export async function withFallback(
  dl: FallbackRow,
  category: string,
  now: Date,
  run: (channel: string) => Promise<SendOutcome>,
  order: readonly FallbackChannel[] = FALLBACK_CHANNELS,
): Promise<SendOutcome> {
  const out = await run(dl.channel);
  if (dl.channel !== "whatsapp" || category === "marketing") return out;
  return continueFallback(dl, now, run, out, order);
}

/** The fallback hops after a failed WhatsApp outcome (also used by the async status webhook). */
async function continueFallback(
  dl: FallbackRow,
  now: Date,
  run: (channel: string) => Promise<SendOutcome>,
  first: SendOutcome,
  order: readonly FallbackChannel[],
): Promise<SendOutcome> {
  let out = first;
  let from = dl.channel;
  for (const next of order) {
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
 * A WhatsApp send that returned `sent` was not delivered — Meta reported "not on WhatsApp" (or
 * another undeliverable error; a send with no receipt never falls back): run the SMS → email chain
 * for that delivery now. Called only by the `message-fallback` workflow's `fallback` step
 * (workflows.ts, BL 14.15), inside the run's transaction, for a transactional delivery.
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
      fallbackHopsFor(n, (await loadDefaults(em)).fallback),
    );
  } catch (e) {
    out = { status: "failed", error: e instanceof Error ? e.message.slice(0, 120) : "error" };
  }
  applyOutcome(dl, out, now);
  return out;
}

/**
 * The words one channel sends: the academy's published copy for the recipient's language (2.47),
 * else — for a staff kind — the kind-only staff copy in that language (row 15.12, templates.ts),
 * else the producer's text. `context` resolves the language once, only when it is needed.
 *
 * A push of a safeguarding, attendance, document or progress kind (spec 050 Requirement 15.2,
 * `kindOnlyPush`) never sends the producer's text, which may name the child or the person who
 * collected them: it sends the kind-only words (`pushNotice`), and an academy's own push wording
 * fills its `{{defaultTitle}}` / `{{defaultBody}}` with those words and reads none of the notice's
 * data. Built-in family copy (name-free) still wins where the kind has it. A team family's goal
 * push (`schedule.match_goal`) sends its own words, team and score with no child's name or id, and
 * an academy's wording for it may place only the common slots (`copy.ts` `LISTED_VARIABLES_ONLY`);
 * only the scorer's own guardians and the scorer themself are addressed the named
 * `schedule.match_goal_own_child` (`matchIntents`, ACA-368 CTO ruling 28 Nov).
 */
export async function channelText(
  em: EntityManager,
  n: Pick<NotificationE, "category" | "kind" | "title" | "body" | "data">,
  channel: string,
  context: Parameters<typeof renderCopy>[3],
  /** The academy `em` is scoped to: a batch's sends then read its copy once (ACA-2249). */
  tenantId?: string,
): Promise<{ title: string; body: string; overridden: boolean }> {
  let resolved: Awaited<ReturnType<typeof context>> | undefined;
  const once = async () => (resolved ??= await context());
  const source =
    channel === "push" && kindOnlyPush(n)
      ? { ...n, ...pushNotice(n, (await once()).locale), data: {} }
      : n;
  const copy = await renderCopy(em, source, channel, once, tenantId);
  if (copy.overridden) return copy;
  if (n.category !== "staff") {
    // U3: the built-in family wording in the recipient's language, times in the academy's zone.
    if (!hasFamilyCopy(n.category, n.kind)) return copy;
    const c = await once();
    const family = familyCopy(n.category, n.kind, n.data, {
      locale: c.locale,
      timeZone: c.timeZone ?? DEFAULT_TIME_ZONE,
      digits: c.digits ?? "latn",
    });
    return family ? { ...family, overridden: false } : copy;
  }
  const staff = staffCopy(n.category, n.kind, (await once()).locale);
  return staff ? { ...staff, overridden: false } : copy;
}

/**
 * A push's `data` (spec 050 16.4, spec 054 B5): ids only, never a name. The app opens
 * `deepLink`; `tenantId` is the academy it came from (the app switches to it only when the
 * member belongs there, checked against `/identity/me` and again by `identity.switchTenant`) and
 * `persona` the experience that owns the screen (`staff` for a staff kind, none for a video
 * analysis notice: a coach opens it in the persona they are in).
 */
export function pushData(
  tenantId: string,
  n: Pick<NotificationE, "id" | "category" | "kind" | "deepLink">,
): Record<string, string | null> {
  return {
    notificationId: n.id,
    deepLink: n.deepLink?.mobile ?? null,
    consoleLink: n.deepLink?.console ?? null,
    tenantId,
    persona: notificationPersona(n.category as Parameters<typeof notificationPersona>[0], n.kind),
  };
}
registerFallbackHops(fallbackAfterAsyncFailure, (em) => takeAfterSend(em));

const attempt = async (
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  n: NotificationE,
  now: Date,
) =>
  withFallback(
    dl,
    n.category,
    now,
    (channel) => attemptOn(channel, em, tenantId, dl, n, now),
    // Only a WhatsApp send can fall back, so only then read the academy's order.
    dl.channel === "whatsapp"
      ? fallbackHopsFor(n, (await loadDefaults(em)).fallback)
      : FALLBACK_CHANNELS,
  );

/**
 * FOLLOWUP-G: the fallback hops a kind may take after a failed WhatsApp send. SMS only where the
 * kind may go by SMS; a family invite (NS11) takes SMS only when the academy turned SMS invites
 * on (recorded on the notice as `smsFallback`) and never an email hop (people sent its email).
 */
export function fallbackHopsFor(
  n: Pick<NotificationE, "category" | "kind" | "data">,
  order: readonly FallbackChannel[],
): FallbackChannel[] {
  const sms = textRule(n as NotificationIntent, "sms");
  if (sms === "academy")
    return (n.data as { smsFallback?: unknown }).smsFallback === true ? ["sms"] : [];
  return order.filter((c) => c !== "sms" || sms !== "never");
}

/** The email provider this environment sends through (envConfig), as a rate-limit key. */
export const emailProviderKey = (): ProviderKey =>
  envConfig().email.provider === "ses" ? "ses" : "resend";

/** An SMS provider's rate-limit key (null: not paced). */
const smsProviderKey = (p: string): ProviderKey | null =>
  p === "twilio" || p === "unifonic" ? p : null;

/**
 * One provider call inside the provider's limit (rate-limits.ts): wait for its token, send, and
 * let a "too many requests" / server-error answer pause the provider for the sends after it.
 */
export async function limited<T extends { status: string; error?: string }>(
  p: ProviderKey,
  send: () => Promise<T>,
): Promise<T> {
  await takeSendToken(p, paceFor(p, await dispatchPaceEntries()));
  const out = await send();
  noteAnswer(p, out);
  return out;
}

/**
 * A recipient's copy context (2.47): their language and digits, the academy's name and zone, read
 * only when a render asks for it. One send's, and each row's of a grouped push send.
 */
const recipientContext = (tenantId: string, userId: string) => async () => {
  const academy = await academyOf(tenantId);
  const c = await emailRecipient(tenantId, userId, academy).catch(() => null);
  return {
    locale: c?.locale ?? emailLocale(academy.defaultLocale),
    academyName: academy.name,
    timeZone: await academyZone(tenantId),
    digits: c?.digits ?? ("latn" as const),
  };
};

async function attemptOn(
  channel: string,
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  n: NotificationE,
  now: Date,
): Promise<SendOutcome> {
  // 2.47: the recipient's language + academy name, looked up only when an override exists.
  const context = recipientContext(tenantId, dl.recipientUserId);
  if (channel === "push") {
    const devices = await em.find(PushDeviceRow, {
      userId: dl.recipientUserId as never,
      revokedAt: null,
    });
    const copy = await timed("render", () => channelText(em, n, "push", context, tenantId));
    const out = await timed("providerSend", () =>
      limited("expo", async () => {
        if (devices.length) dispatchHooks.providerCall(dl.id, "push", dl.id);
        return sendPush({
          // One key per recipient × channel: the delivery id (the same on a re-send, ACA-2242).
          idempotencyKey: dl.id,
          tokens: devices.map((x) => x.token),
          title: copy.title,
          academyLabel: devices.length ? await pushLabel(tenantId, dl.recipientUserId) : null,
          platforms: Object.fromEntries(devices.map((x) => [x.token, x.platform])),
          body: copy.body,
          data: pushData(tenantId, n),
          inbox: { tenantId, userId: dl.recipientUserId as string },
        });
      }),
    );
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
    // The hash only (never the address): a delivery event names its recipients, and only the one
    // whose hash matches this row may move it (a Bcc bouncing is not the guardian's bounce).
    dl.toHash = emailHash(c.email);
    // These two emails are fixed by the privacy rules: an academy's own wording (which may place
    // `{{defaultBody}}`, the message preview) never replaces them.
    const copy = NO_EMAIL_OVERRIDE.has(`${n.category}.${n.kind}`)
      ? { title: n.title, body: n.body, overridden: false }
      : await renderCopy(
          em,
          n,
          "email",
          async () => ({
            locale: c.locale,
            academyName: academy.name,
            timeZone: await academyZone(tenantId),
            digits: c.digits ?? ("latn" as const),
          }),
          tenantId,
        );
    // An academy's own email copy goes out in the announcement frame (headline + intro) instead
    // of the kind's built-in layout; attachments (calendar invite, invoice PDF) are unchanged.
    const mail = await emailFor(
      copy.overridden
        ? {
            ...n,
            category: "announcements",
            kind: "announcement",
            title: copy.title,
            body: copy.body,
          }
        : n,
      academy,
      c,
      copy.overridden ? null : ((await reminderPayLink(tenantId, n))?.url ?? null),
    );
    const d = n.data as Record<string, unknown>;
    const unsubscribe = n.category === "marketing" ? str(d.unsubscribeUrl) : null;
    // Registry policy (tenant scope; shortcut: no branch override): a failed read = no copy + PDF.
    const fin = await tenantSettingEntries(tenantId)
      .then((entries) => financeEmailPolicyFrom(entries, n, c.email))
      .catch(() => financeEmailPolicyFrom([], n, c.email));
    dispatchHooks.providerCall(dl.id, "email", dl.id);
    return limited(emailProviderKey(), async () =>
      sendEmail({
        to: c.email,
        bcc: fin.bcc,
        ...mail,
        idempotencyKey: dl.id,
        attachments: [
          sessionIcs(n, now),
          fin.attachPdf ? await invoicePdfAttachment(tenantId, n, c.locale) : null,
        ].flatMap((a) => (a ? [a] : [])),
        // Academy mail carries the academy's From name (V.13); the trial reminder is Academorix
        // billing the academy, so it stays Academorix-framed.
        fromName:
          n.category === "marketing"
            ? (str(d.fromName) ?? academy.name)
            : `${n.category}.${n.kind}` === "account.trial_reminder"
              ? null
              : (academy.fromName ?? null),
        // Sender class (ACA-2163): academy mail leaves from the sending subdomain; Academorix's own
        // `account` notices (trial, subscription, operator) stay on the root domain.
        sender: n.category === "account" ? "account" : "academy",
        // The academy's verified reply-to (spec 057). Marketing may name its own, but only the
        // address the academy proved by code is used (ACA-2179, `marketingReplyTo`). None: the
        // sender class falls back to notifications@<root> (providers/email.ts `replyToFor`).
        replyTo:
          n.category === "marketing"
            ? marketingReplyTo(str(d.replyTo), academy.replyTo ?? null)
            : n.category === "account"
              ? null
              : (academy.replyTo ?? null),
        // RFC 8058 one-click unsubscribe on every marketing email (6.2).
        headers: unsubscribe
          ? {
              // The emailed link keeps its token in the fragment; the one-click POST can't send a
              // fragment, so the header carries it in the query (trace leak f2, fragment-link.ts).
              "List-Unsubscribe": `<${oneClickUrl(unsubscribe)}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            }
          : undefined,
        // Resend and SES echo these on their webhooks (email-webhooks.ts, ses-webhook.ts).
        tags: { tenant: tenantId, delivery: dl.id },
      }),
    );
  }
  // Lazy: the academy's copy and the short link are made only once a send is really going out.
  if (channel === "sms")
    return attemptSms(
      em,
      tenantId,
      dl,
      () => messageText(em, tenantId, n, "sms", context),
      dl.id,
      n,
    );
  if (channel === "whatsapp")
    return attemptWhatsApp(
      em,
      tenantId,
      dl,
      () => messageText(em, tenantId, n, "whatsapp", context),
      n,
    );
  return { status: "sent", providerRef: n.id };
}

/**
 * FOLLOWUP-G: the words of an SMS / WhatsApp notice. Kind-only in the recipient's language
 * (`text-copy.ts`): the notice's own title and body may name a child, so they never reach a text.
 * An academy's published SMS / WhatsApp copy (2.47) still wins, with `{{defaultTitle}}` /
 * `{{defaultBody}}` filled by the same kind-only line. An SMS names the academy first; WhatsApp's
 * template carries it as its own parameter. A never-metered kind (safety, check-in; quota.ts) always
 * uses this fixed wording: an academy override stored for it is ignored.
 */
export async function textNoticeBody(
  em: EntityManager,
  n: Pick<NotificationE, "category" | "kind" | "title" | "body" | "data">,
  channel: "sms" | "whatsapp",
  context: Parameters<typeof renderCopy>[3],
): Promise<string> {
  const c = await context();
  const line = textNotice(n, c.locale);
  if (!fixedTextWording(`${n.category}.${n.kind}`, channel)) {
    const copy = await renderCopy(em, { ...n, title: line, body: line }, channel, async () => c);
    if (copy.overridden) return copy.body;
  }
  return channel === "sms" ? smsText(c.academyName, line) : line;
}

/**
 * SMS / WhatsApp text: the kind-only body plus a go.academorix.com short link to the
 * notification's screen (row 20.21) — for a payment reminder, to the hosted pay page instead (row
 * 2.59), living no longer than that link; for a family invite (NS11), the invite's own short link.
 * Email keeps its full branded links. A failed shorten sends the body alone.
 */
async function messageText(
  em: EntityManager,
  tenantId: string,
  n: NotificationE,
  channel: "sms" | "whatsapp",
  context: Parameters<typeof renderCopy>[3],
): Promise<string> {
  // Marketing keeps the academy's own campaign words (consent in both layers, personalised
  // without a child's name by marketing); every other kind is kind-only.
  const body =
    n.category === "marketing"
      ? (await channelText(em, n, channel, context)).body
      : await textNoticeBody(em, n, channel, context);
  const invite = (n.data as { link?: unknown }).link;
  if (`${n.category}.${n.kind}` === "announcements.family_invite")
    return withShortLink(body, typeof invite === "string" ? invite : null);
  // ACA-2768: a member's recovery text carries its own "This wasn't me" page (a credential: a
  // secure short link that lapses with the notice), never the app's notification screen.
  if (isMemberRecoveryNotice(n)) return withShortLink(body, await recoveryLink(em, n, channel));
  const pay = await reminderPayLink(tenantId, n);
  if (!n.deepLink && !pay) return body;
  try {
    const link = await shorten(em, {
      target: pay?.url ?? notificationLink(n.deepLink!.mobile),
      channel,
      expiresAt: pay?.expiresAt ?? new Date(Date.now() + MESSAGE_LINK_DAYS * 86_400_000),
      secure: Boolean(pay),
    });
    return withShortLink(body, link);
  } catch (e) {
    warn("short link failed; sending without it", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return body;
  }
}

/**
 * The secure short link of a member's recovery text (ACA-2768), or the page's own link when the
 * shortener fails (the same credential, longer: the member must still be able to stop it). Null
 * when the notice's link isn't the sign-in host's recovery page. Never logs the link.
 */
async function recoveryLink(
  em: EntityManager,
  n: NotificationE,
  channel: "sms" | "whatsapp",
): Promise<string | null> {
  const link = memberRecoveryTextLink(n.data, envConfig().authUrl, new Date());
  if (!link) return null;
  try {
    return await shorten(em, {
      target: link.target,
      channel,
      expiresAt: link.expiresAt,
      secure: true,
    });
  } catch (e) {
    warn("recovery short link failed; sending the page's own link", {
      error: e instanceof Error ? e.name : "unknown",
    });
    return link.target;
  }
}

type Text = string | (() => Promise<string>);
const textOf = (t: Text) => (typeof t === "string" ? t : t());

/**
 * A recipient's mobile number in this academy, used to send and never stored: the number the
 * academy entered for that guardian (people), else the number the member verified on their own
 * account (identity). Never a number from another record (FOLLOWUP-G, NS11).
 */
export async function phoneOf(tenantId: string, userId: string): Promise<string | null> {
  const as = { authData: system(tenantId) };
  const entered = await people
    .contactPhones({ userIds: [userId] }, as)
    .then((r) => r.phones.find((p) => p.userId === userId)?.phone ?? null)
    .catch(() => null);
  if (entered) return entered;
  // Inside one request's batch identity's contacts were read in one call (fanout.ts).
  const scope = batchScope(tenantId);
  if (scope?.contacts?.has(userId)) return scope.contacts.get(userId)?.verifiedPhone ?? null;
  return identity
    .contacts({ userIds: [userId] }, as)
    .then((r) => r.contacts.find((c) => c.userId === userId)?.verifiedPhone ?? null)
    .catch(() => null);
}

/** Inside withTenant: did this number reply STOP to this academy's SMS (and not START since)? */
async function smsStopped(em: EntityManager, toHash: string): Promise<boolean> {
  const rows = await em.execute<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM sms_contacts
      WHERE to_hash = ? AND opted_out_at IS NOT NULL
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    [toHash],
  );
  return (rows[0]?.n ?? 0) > 0;
}

/** The public webhook URL a provider reports delivery status to (signed; see webhooks.ts). */
export const smsCallbackUrl = (provider: string, tenantId: string) =>
  `${envConfig().apiBaseUrl}/notifications/webhooks/sms/${provider}/${tenantId}`;

/** The notice a text is for (its kind decides the managed allowance); null = metered (a digest). */
type TextNotice = Pick<NotificationE, "category" | "kind"> | null;

/**
 * SMS through the academy's provider (the SMS port). Not configured / not verified / paused ⇒
 * skipped. A BYO authentication failure pauses the channel and tells the admin who set it up
 * (7.7); nothing more is sent on SMS until it is verified again. The admin's notice is a send of
 * its own, so it is never made here, inside the send's transaction (ACA-2272): it is handed to
 * `afterSend` and the caller makes it once that transaction is over. Over the managed monthly
 * allowance ⇒ skipped, except a never-metered notice (safety, check-in; quota.ts).
 */
async function attemptSms(
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  body: Text,
  idempotencyKey: string,
  n: TextNotice,
): Promise<SendOutcome> {
  const cfg = await loadSmsConfig(em);
  if (!cfg || cfg.status !== "verified")
    return { status: "skipped", error: "sms is not set up for this academy" };
  const creds = await credentialsFor(em, tenantId, cfg);
  if (!creds) return { status: "skipped", error: "sms provider credentials are missing" };
  if (cfg.accountModel === "managed" && (await managedQuotaReached(em, tenantId, "sms", n)))
    return { status: "skipped", error: "monthly managed sms limit reached" };
  const to = await phoneOf(tenantId, dl.recipientUserId);
  if (!to)
    return { status: "bounced", error: "no mobile number for the recipient in this academy" };
  // The hash is recorded before the STOP check: a STOP-skipped delivery still links its member to
  // the number, so an erasure sees a number shared with this member (member-erasure.ts).
  dl.toHash = sha256Hex(to);
  // The member ↔ number link outlives a fallback hop that replaces this hash (ACA-2211).
  await linkContact(em, "sms", dl.toHash, dl.recipientUserId);
  // The suppression list (ACA-2203: kept through any member's erasure), then the contact row's STOP
  // (one recorded before the list existed).
  if ((await textSuppressed(em, "sms", to)) || (await smsStopped(em, dl.toHash)))
    return { status: "skipped", error: "recipient replied STOP by SMS" };
  const provider = smsProvider(cfg.provider);
  dl.provider = cfg.provider;
  dl.accountModel = cfg.accountModel;
  const text = await textOf(body);
  const pace = smsProviderKey(cfg.provider);
  if (pace) await takeSendToken(pace, paceFor(pace, await dispatchPaceEntries()));
  dispatchHooks.providerCall(dl.id, "sms", idempotencyKey);
  try {
    const r = await provider.send(
      {
        to,
        from: cfg.sender,
        body: text,
        idempotencyKey,
        statusCallbackUrl: smsCallbackUrl(cfg.provider, tenantId),
      },
      creds,
    );
    dl.units = r.units;
    if (pace) noteAnswer(pace, { status: "sent" });
    return { status: "sent", providerRef: r.providerMessageId };
  } catch (e) {
    if (!(e instanceof ProviderError)) return { status: "failed", error: `${cfg.provider}:error` };
    if (pace)
      noteAnswer(pace, {
        status: "failed",
        error: e.code === "RATE_LIMIT" ? "429" : e.providerCode,
      });
    if (e.code === "AUTH" && cfg.accountModel === "byo") {
      await setSmsStatus(em, "paused", e.providerCode);
      const { updatedBy, provider: name } = cfg;
      afterSend(em, () => notifyProviderPaused(tenantId, updatedBy, name));
    }
    if (e.code === "RECIPIENT_INVALID") return { status: "bounced", error: e.providerCode };
    return { status: "failed", error: e.providerCode };
  }
}

/**
 * WhatsApp through Academorix's WhatsApp number (whatsapp.ts); facts recorded like SMS. Over the
 * managed monthly allowance ⇒ skipped, except a never-metered notice (quota.ts). WhatsApp never
 * carries the child-safety kinds today (`TEXT_POLICY`), so for them this is a backstop; the
 * opted-in attendance / check-in notices do reach it.
 */
async function attemptWhatsApp(
  em: EntityManager,
  tenantId: string,
  dl: DeliveryE,
  text: Text,
  n: TextNotice,
): Promise<SendOutcome> {
  if (await managedQuotaReached(em, tenantId, "whatsapp", n))
    return { status: "skipped", error: "monthly managed whatsapp limit reached" };
  const to = await phoneOf(tenantId, dl.recipientUserId);
  if (!to)
    return { status: "bounced", error: "no mobile number for the recipient in this academy" };
  const academy = await academyOf(tenantId);
  const body = await textOf(text);
  await takeSendToken("whatsapp", paceFor("whatsapp", await dispatchPaceEntries()));
  const r = await sendWhatsApp(em, {
    to,
    text: body,
    academyName: academy.name,
    locale: academy.defaultLocale,
    callbackData: callbackDataFor(tenantId, dl.id),
  });
  noteAnswer("whatsapp", r.outcome);
  dl.provider = "whatsapp_cloud";
  dl.accountModel = "managed";
  dl.toHash = r.toHash;
  // Kept apart from the row: an email fallback hop replaces `to_hash` (ACA-2211).
  await linkContact(em, "whatsapp", r.toHash, dl.recipientUserId);
  return r.outcome;
}

/**
 * Work a send hands on until its transaction is over (ACA-2272). A send runs holding its row lock,
 * its database connection and its send slot; a notice made from there (`deliverIntent`) needs a
 * connection and a send of its own, so a burst of sends failing together (a BYO provider refusing
 * the academy's credentials fails every one of them) could hold every connection while each waits
 * for one more. Kept per transaction (`em`), taken by the caller once the send is recorded.
 */
const pendingAfterSend = new WeakMap<EntityManager, Array<() => Promise<void>>>();

function afterSend(em: EntityManager, task: () => Promise<void>): void {
  const tasks = pendingAfterSend.get(em);
  if (tasks) tasks.push(task);
  else pendingAfterSend.set(em, [task]);
}

/**
 * Take what the sends in this transaction handed on; the caller runs the returned function after
 * the transaction is over (never inside it). Each task reports its own failure (it never throws).
 */
export function takeAfterSend(em: EntityManager): () => Promise<void> {
  const tasks = pendingAfterSend.get(em) ?? [];
  pendingAfterSend.delete(em);
  return async () => {
    for (const task of tasks) await task();
  };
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
  failure: string | null,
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
      error: failure,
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

/** What a thrown error is recorded as: its name only, never the (ORM / provider) message text. */
const errName = (e: unknown) => (e instanceof Error ? e.name || "Error" : "error");

/** What a log line names an error by: an API error's code, else its name; never the message. */
export const errLabel = (e: unknown) =>
  e instanceof APIError ? e.code : e instanceof Error ? e.name || "Error" : "error";

/**
 * The placeholder an announcement leaves for a recipient it never reached (a lost one): hidden
 * from the inbox, empty body, with a failed delivery row for the log. Its content is not the
 * announcement's, so it must never be sent or retried as if it were.
 */
export const isLostPlaceholder = (n: Pick<NotificationE, "category" | "kind">) =>
  n.category === "announcements" && n.kind === "announcement_lost";

/**
 * A delivery the claim took: its id, the status it was claimed from, its channel, priority and
 * recipient (an email's address check before its provider token, ACA-2249).
 */
interface Claimed {
  id: string;
  prior: "queued" | "failed";
  channel: string;
  priority: number;
  recipientUserId: string;
}

/**
 * A claim holds its rows this long (ACA-2242). A row still `sending` after it with no
 * `provider_call_at` (the process died between the claim and the provider call) goes back to
 * `queued` (`releaseInterruptedClaims`) and the next run sends it, once.
 */
export const CLAIM_LEASE_MS = 2 * 60_000;

/**
 * The claim: ONE statement in one short transaction takes up to `limit` due rows
 * (FOR UPDATE SKIP LOCKED, priority first, then oldest) and marks them `sending` with a lease and
 * no provider mark, so no other dispatcher can take them, and returns what it took. A row another
 * dispatcher holds is skipped, never waited for. `deliveryId` names one row to retry whatever its
 * schedule; otherwise a row is due when it is queued (not a digest) and its time has come, or
 * failed and its retry is due. The urgent lane takes only urgent rows (`URGENT_MAX_PRIORITY`:
 * safeguarding).
 *
 * The claim time and its lease are the database's clock, the same clock the reaper's cutoff is
 * taken on, so a dispatcher whose clock runs behind never makes a fresh claim look interrupted
 * (ACA-1157). It is `clock_timestamp()`, the moment the row is taken, not `now()` (the
 * transaction's start) nor the run's start time, so the reaper's stuck window counts from the
 * claim itself (ACA-2187). `now` only decides what is due.
 */
async function claimDue(
  tenantId: string,
  opts: {
    notificationId?: string;
    notificationIds?: readonly string[];
    deliveryId?: string;
    lane?: DispatchLane;
    maxPriority?: number;
  },
  now: Date,
  seen: readonly string[],
  limit: number,
): Promise<Claimed[]> {
  const at = now.toISOString();
  const params: unknown[] = [fromPublicId("tenant", tenantId)];
  let due: string;
  if (opts.deliveryId) {
    due = "id = ?::uuid AND status IN ('queued', 'failed')";
    params.push(fromPublicId("delivery", opts.deliveryId));
  } else {
    due = `((status = 'queued' AND mode <> 'digest' AND send_at <= ?::timestamptz)
            OR (status = 'failed' AND next_retry_at <= ?::timestamptz))`;
    params.push(at, at);
    if (seen.length) {
      due += " AND id <> ALL(?::uuid[])";
      params.push(`{${seen.map((id) => fromPublicId("delivery", id)).join(",")}}`);
    }
  }
  if (opts.notificationId) {
    due += " AND notification_id = ?::uuid";
    params.push(fromPublicId("notification", opts.notificationId));
  } else if (opts.notificationIds?.length) {
    due += " AND notification_id = ANY(?::uuid[])";
    params.push(
      `{${opts.notificationIds.map((id) => fromPublicId("notification", id)).join(",")}}`,
    );
  }
  if (opts.lane === "urgent") {
    due += " AND priority <= ?";
    params.push(URGENT_MAX_PRIORITY);
  }
  if (opts.maxPriority !== undefined) {
    due += " AND priority <= ?";
    params.push(opts.maxPriority);
  }
  params.push(limit, String(CLAIM_LEASE_MS));
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<
      {
        id: string;
        prior: string;
        priority: number;
        send_at: Date;
        notification_id: string;
        channel: string;
        recipient_user_id: string;
      }[]
    >(
      `WITH due AS (
         SELECT id, status, priority, send_at FROM deliveries
          WHERE tenant_id = ?::uuid AND ${due}
          ORDER BY priority ASC, send_at ASC LIMIT ? FOR UPDATE SKIP LOCKED)
       UPDATE deliveries d
          SET status = 'sending', updated_at = clock_timestamp(),
              claimed_until = clock_timestamp() + (? || ' milliseconds')::interval,
              provider_call_at = NULL
         FROM due WHERE d.id = due.id
       RETURNING d.id::text AS id, due.status AS prior, due.priority AS priority,
                 due.send_at AS send_at, d.notification_id::text AS notification_id,
                 d.channel AS channel, d.recipient_user_id::text AS recipient_user_id`,
      params,
    ),
  );
  // Urgent rows first (an emergency's pushes before its emails); a group is then sent in the order
  // of its list (the fan-out's recipient order), then by time.
  const place = new Map(
    (opts.notificationId ? [] : (opts.notificationIds ?? [])).map((id, i) => [
      fromPublicId("notification", id),
      i,
    ]),
  );
  return rows
    .sort(
      (x, y) =>
        x.priority - y.priority ||
        (place.get(x.notification_id) ?? 0) - (place.get(y.notification_id) ?? 0) ||
        new Date(x.send_at).getTime() - new Date(y.send_at).getTime(),
    )
    .map((r) => ({
      id: toPublicId("delivery", r.id),
      prior: r.prior as Claimed["prior"],
      channel: r.channel,
      priority: r.priority,
      recipientUserId: toPublicId("user", r.recipient_user_id),
    }));
}

/**
 * Claims whose lease ran out before their provider call (the dispatcher died, or was stopped,
 * between the claim and the call) go back to `queued`: nothing reached a provider, so the next run
 * sends them, once (ACA-2242). A row with `provider_call_at` set is never released: it may have
 * gone out, and the reaper decides. The database's clock, as the claim's (ACA-1157). Returns how
 * many.
 */
export async function releaseInterruptedClaims(tenantId: string): Promise<number> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE deliveries SET status = 'queued', claimed_until = NULL, updated_at = clock_timestamp()
        WHERE tenant_id = ?::uuid AND status = 'sending' AND provider_call_at IS NULL
          AND claimed_until IS NOT NULL AND claimed_until < clock_timestamp()
        RETURNING id::text AS id`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  return rows.length;
}

export interface DispatchOptions {
  notificationId?: string;
  /**
   * Several notifications of one request in ONE claim (fanout.ts): the same deliveries as one
   * call per id, sent in the order of this list (urgent rows first), each outcome still committed
   * on its own.
   */
  notificationIds?: readonly string[];
  now?: Date;
  deliveryId?: string;
  /** The urgent lane takes only safeguarding rows; otherwise every due row, priority first. */
  lane?: DispatchLane;
  /**
   * Only rows of this priority or more urgent (a lower number; ACA-2249): the emergency fan-out
   * sends a request's emergency pushes (priority 0) before any of its other rows.
   */
  maxPriority?: number;
  /** Rows per claim (unscoped runs; default 1, the cron's backstop pace). */
  batch?: number;
  /**
   * Sends at once within a claim (default 1; the lanes and the emergency fan-out's groups use the
   * operator's setting, ACA-2249). A run scoped to one notification or one delivery sends in turn;
   * in a group, one notification's channels can be sent at the same time (each delivery row is
   * claimed and locked on its own, so none is sent twice).
   */
  concurrency?: number;
  /** Stop after this many sends (default 100). */
  maxRows?: number;
  /**
   * Reads the sends need that are still running when the claim is made (the fan-out's batch reads,
   * ACA-2249): the claim does not wait for them, the sends do. It never rejects (`readTogether`).
   */
  ready?: Promise<void>;
}

/**
 * Send what is due for a tenant: queued instant / deferred deliveries whose time has come, and
 * failed ones whose retry is due (failed → queued → attempt). Digest rows are left to the digest cron.
 *
 * Claim, then send, each in its own short transaction (ACA-2120): the claim takes rows with
 * FOR UPDATE SKIP LOCKED and marks them `sending` (with a lease) before the provider is called,
 * `provider_call_at` is committed just before each provider call (ACA-2185, every row since
 * ACA-2242), and each row's outcome is committed on its own. A row another dispatcher holds is
 * left to it. A run that dies after a claim but before a provider call leaves rows the next run
 * releases and sends; one that dies after the call can only leave the row `sending` (never back to
 * `queued`, which would send it twice), and `reapInterruptedDeliveries` decides (an emergency push
 * is sent once more, anything else is `failed` for a person to retry).
 *
 * Scoped to one notification or one delivery, the claim takes every due row of it at once (one
 * per channel) and that is all there is to look for, so a send is two transactions, not one claim
 * and one probe per row. A group of notifications (the emergency fan-out, `fanout.ts`) is scoped
 * the same way: one claim for the group's due rows, then each row's own outcome transaction. An
 * unscoped run claims `batch` rows at a time (priority first; the cron one) and sends up to
 * `concurrency` of them at once, each within the provider's rate (rate-limits.ts).
 */
export async function dispatchDue(tenantId: string, opts: DispatchOptions = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const fallbacks: string[] = [];
  // A group (fanout.ts) is scoped like one notification: one claim for all of its due rows.
  const group = opts.notificationId ? undefined : opts.notificationIds;
  if (group && !group.length) return 0; // an empty group is nothing to send, never the cron's run
  const scoped = Boolean(opts.deliveryId || opts.notificationId || group);
  const maxRows = opts.deliveryId ? 1 : (opts.maxRows ?? 100);
  // One notification (or one delivery) is a channel or two, sent in turn. A group (the emergency
  // fan-out) and an unscoped run send up to `concurrency` at once (ACA-2249), every send still in
  // its own send slot (`withSendSlot`, bounded by the pool) and its own transactions.
  const concurrency =
    opts.deliveryId || opts.notificationId ? 1 : Math.max(1, opts.concurrency ?? 1);
  const seen: string[] = [];
  let n = 0;
  if (!scoped)
    await releaseInterruptedClaims(tenantId).catch((e: unknown) =>
      warn("interrupted claims not released", { error: errName(e) }),
    );
  for (let i = 0; i < (scoped ? 1 : 200) && n < maxRows; i++) {
    // A notification has at most one delivery per channel (and a few fallback hops): room for all.
    const limit = group
      ? group.length * 10
      : scoped
        ? 50
        : Math.min(Math.max(1, opts.batch ?? 1), maxRows - n);
    const claimed = await timed("claim", () =>
      claimDue(tenantId, { ...opts, notificationIds: group }, now, seen, limit),
    );
    if (!claimed.length) break;
    for (const c of claimed) seen.push(c.id);
    // The batch's reads, made while the claim ran, are in before any send reads from the scope.
    const ready = opts.ready;
    if (ready) await timed("readsWait", () => ready);
    // The claim's push labels in one read (inside a batch), not one identity call per push.
    await prefetchMultiAcademy(
      tenantId,
      claimed.filter((c) => c.channel === "push").map((c) => c.recipientUserId),
    );
    // A group's push rows go together (ACA-2249, w2): one mark, one send transaction and one Expo
    // request per 100 messages for up to `PUSH_GROUP_MAX` rows, urgent and other rows apart; every
    // other row, and every row of a lane or a single notification, is sent on its own as before.
    const units = planSendUnits(claimed, {
      grouped: Boolean(group),
      urgentMax: URGENT_MAX_PRIORITY,
    });
    const sent = await mapLimit(units, concurrency, async (u) =>
      u.kind === "one"
        ? Number(await sendClaimed(tenantId, u.row, now, fallbacks))
        : sendPushGroup(tenantId, u.rows, now),
    );
    n += sent.reduce((sum, k) => sum + k, 0);
  }
  // Park each new run on its receipt now, so the 10 minutes count from the send.
  if (fallbacks.length) await driveFallbacks(fallbacks);
  return n;
}

/**
 * Test hooks (ACA-2242): `beforeSend` runs after the claim and before the provider call is marked
 * (a test stops a run there to stand for a dispatcher killed between claim and send);
 * `afterAttempt` sees every provider attempt (a test counts sends per delivery).
 */
export const dispatchHooks = {
  beforeSend: async (_deliveryId: string): Promise<void> => {},
  afterAttempt: (_deliveryId: string, _status: string): void => {},
  /** Every provider call (push, email, SMS) with the idempotency key it carries. */
  providerCall: (_deliveryId: string, _channel: string, _idempotencyKey: string): void => {},
  /** A test stands in for the provider's answer (identity outside tests). */
  outcome: (_deliveryId: string, out: SendOutcome): SendOutcome => out,
  /**
   * Test-only stage timings (ACA-2249): how many milliseconds one stage of a hand-off or of one
   * send took. A stage name and a number only (no id, no person, never logged); a no-op outside
   * tests.
   */
  stage: (_stage: DispatchStage, _ms: number): void => {},
  /** Test-only (ACA-2249, w2): a grouped push send of this many rows reached its send. A number only. */
  group: (_rows: number): void => {},
};

/**
 * The stages `dispatchHooks.stage` reports. Per chunk of a fan-out, one after the other:
 * `prepare` (the reads before the write), `inboxWrite` (the chunk's transaction), `dispatch` (the
 * inline sends, claim included), `tail` (what the chunk still waits for after its sends), `wake`
 * (waking the lanes). Alongside them: `realtime` (the inbox refresh publishes), `reads` (the
 * batch reads), `claim`, `readsWait` (a claim waiting for the reads). Per send, summed over sends
 * that run at once: `pacingWait` (the provider's token), `slotWait`, `mark` (the provider-call
 * mark), `sendTx` (the send's transaction), and inside it for a push `render` and `providerSend`.
 * A grouped push send (`sendPushGroup`) reports each of these once for its whole group.
 */
export type DispatchStage =
  | "prepare"
  | "inboxWrite"
  | "realtime"
  | "reads"
  | "dispatch"
  | "tail"
  | "wake"
  | "claim"
  | "readsWait"
  | "pacingWait"
  | "slotWait"
  | "mark"
  | "sendTx"
  | "render"
  | "providerSend";

/** `fn`, reported to `dispatchHooks.stage` as `stage`; its result and any throw are unchanged. */
export async function timed<T>(stage: DispatchStage, fn: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await fn();
  } finally {
    dispatchHooks.stage(stage, performance.now() - started);
  }
}

/**
 * Sends in flight per instance, across every dispatcher run (ACA-2242): half the connection pool.
 * A send holds one connection for its transaction and may take one more inside it (the preview's
 * recorded inbox), so with at most half the pool holding, a second connection is always free and
 * the pool can never run dry. A lane's own concurrency is bounded by this too.
 */
const SEND_SLOTS = Math.max(1, Math.floor(ORM_POOL_MAX / 2));

/**
 * Slots only an urgent (safeguarding) send may take (ACA-2242, read-6): bulk sends never hold every
 * slot, so an emergency push always finds one free or about to be. Together with the provider token
 * taken outside the slot (`sendClaimed`), a slow or paused bulk provider can't hold an emergency back.
 */
const URGENT_RESERVED_SLOTS = Math.min(2, SEND_SLOTS - 1);
let sendsInFlight = 0;
let bulkInFlight = 0;
const urgentWaiters: (() => void)[] = [];
const bulkWaiters: (() => void)[] = [];

const slotFree = (urgent: boolean) =>
  sendsInFlight < SEND_SLOTS && (urgent || bulkInFlight < SEND_SLOTS - URGENT_RESERVED_SLOTS);

function takeSlot(urgent: boolean): void {
  sendsInFlight += 1;
  if (!urgent) bulkInFlight += 1;
}

/** Hand freed slots to the waiters: urgent first, then bulk within its share. */
function passSlots(): void {
  while (urgentWaiters.length && slotFree(true)) {
    takeSlot(true);
    urgentWaiters.shift()!();
  }
  while (bulkWaiters.length && slotFree(false)) {
    takeSlot(false);
    bulkWaiters.shift()!();
  }
}

/** Run `fn` in a send slot; an urgent (safeguarding) send waits ahead of every other. */
async function withSendSlot<T>(urgent: boolean, fn: () => Promise<T>): Promise<T> {
  if (slotFree(urgent) && (urgent || !urgentWaiters.length)) takeSlot(urgent);
  // The waiter is woken holding its slot (`passSlots` took it).
  else await new Promise<void>((r) => (urgent ? urgentWaiters : bulkWaiters).push(r));
  try {
    return await fn();
  } finally {
    sendsInFlight -= 1;
    if (!urgent) bulkInFlight -= 1;
    passSlots();
  }
}

/** The provider a claimed row's send is paced by (null: not paced, or no SMS provider set up). */
async function sendPaceKey(tenantId: string, channel: string): Promise<ProviderKey | null> {
  if (channel === "push") return "expo";
  if (channel === "email") return emailProviderKey();
  if (channel === "whatsapp") return "whatsapp";
  if (channel !== "sms") return null;
  const cfg = await withTenant(await getOrm(), { tenantID: tenantId }, (em) => loadSmsConfig(em));
  return cfg ? smsProviderKey(cfg.provider) : null;
}

/** Send one claimed row and commit its outcome; true when it was attempted. */
async function sendClaimed(
  tenantId: string,
  { id, prior, priority, channel, recipientUserId }: Claimed,
  now: Date,
  fallbacks: string[],
): Promise<boolean> {
  // Set right before the send is attempted: until then a failure of this row's transaction means
  // nothing could have reached a provider, so the claim is handed back (ACA-1157).
  let reached = false;
  let marked = false;
  let afterCommit = null as (() => Promise<void>) | null;
  try {
    await dispatchHooks.beforeSend(id);
    // The provider's token first, holding no slot and no connection (ACA-2242 read-6): a provider
    // paused for 30 s keeps only its own sends waiting here. The call inside uses this token.
    // An email to a recipient this request's batch already knows has no address here never
    // reaches the provider (it ends "no email address"), so it takes no token (ACA-2249): a
    // thousand address-less emails no longer queue behind a 10 / s email rate, in front of the
    // next pushes. Should it reach the provider after all, the call takes its own token.
    const pace =
      channel === "email" && knownWithoutAddress(tenantId, recipientUserId)
        ? null
        : await sendPaceKey(tenantId, channel).catch(() => null);
    if (pace)
      await timed("pacingWait", async () =>
        takeToken(pace, paceFor(pace, await dispatchPaceEntries())),
      );
    const asked = performance.now();
    const sent = await withPrepaidToken(pace, () =>
      withSendSlot(priority <= URGENT_MAX_PRIORITY, async () => {
        dispatchHooks.stage("slotWait", performance.now() - asked);
        // "The provider is about to be called", committed in its own transaction BEFORE the send's
        // transaction opens and locks the row: if this process dies from here on, the reaper knows
        // the provider could have seen it (ACA-2185; every row since ACA-2242). Marked inside the
        // send's transaction, the mark's own update would wait for that lock, held by the
        // transaction that waits for the mark (ACA-2211), and one send would hold one connection
        // while waiting for another. A row taken back since the claim (its lease ran out) is not
        // marked and not sent.
        marked = await timed("mark", () => markProviderCall(tenantId, id, now));
        if (!marked) return false;
        const sendStarted = performance.now();
        return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
          // Locked for the send (ACA-2211): a member erasure waits for it, then clears what it
          // wrote; one that ran first left the row no longer `sending`, or the member erased.
          const dl = await em.findOne(
            DeliveryRow,
            { id: id as never },
            { lockMode: LockMode.PESSIMISTIC_WRITE },
          );
          if (!dl || dl.status !== "sending") return false;
          if (await recipientErased(em, dl.recipientUserId)) {
            applyOutcome(dl, { status: "skipped", error: ERASED }, now);
            dl.claimedUntil = null;
            dl.providerCallAt = null; // the provider is not called
            await em.flush();
            return false;
          }
          const note = await em.findOne(NotificationRow, { id: dl.notificationId as never });
          if (!note || isLostPlaceholder(note)) {
            // Nothing to send (or a lost-recipient placeholder, whose empty body must never go out
            // on any channel): give the row back unchanged, mark cleared (nothing was called).
            dl.status = prior;
            dl.claimedUntil = null;
            dl.providerCallAt = null;
            await em.flush();
            return false;
          }
          let out: SendOutcome; // `sending` → the outcome is the domain's transition
          reached = true;
          try {
            out = dispatchHooks.outcome(id, await attempt(em, tenantId, dl, note, now));
          } catch (e) {
            out = { status: "failed", error: errName(e) };
          }
          dispatchHooks.afterAttempt(id, out.status);
          applyOutcome(dl, out, now);
          dl.claimedUntil = null;
          // An emergency push already re-sent once by the reaper gets no further automatic retry: a
          // failed re-send is final, reported to safety's roll-call (`reportUndeliveredEmergencies`).
          // (`applyOutcome` moved the status on from `sending`.)
          if (dl.resentAt && (dl.status as string) === "failed") dl.nextRetryAt = null;
          // BL 14.15: a transactional WhatsApp send waits for its receipt in a durable run (10 min;
          // SMS / email only on a `failed` receipt) — started in this transaction, so it exists iff
          // the send is recorded.
          if (out.status === "sent" && dl.channel === "whatsapp" && note.category !== "marketing") {
            await startFallbackIn(em, tenantId, dl.id);
            fallbacks.push(dl.id);
          }
          await publishDelivery(
            tenantId,
            dl,
            note,
            out.status,
            out.status === "sent" ? null : out.error,
            now,
          );
          await em.flush();
          afterCommit = takeAfterSend(em);
          return true;
        }).finally(() => dispatchHooks.stage("sendTx", performance.now() - sendStarted));
      }),
    );
    // Committed and the connection given back: now the notices the send handed on (ACA-2272).
    if (afterCommit) await afterCommit();
    return sent;
  } catch (e) {
    if (!reached) {
      // Nothing was attempted (the row or its notice could not be read, or the mark failed): hand
      // the claim back to the status it was claimed from, so the next cycle sends it instead of the
      // reaper failing it. A mark this process made is cleared with it: the provider was not called.
      await releaseClaim(tenantId, id, prior, marked);
      warn("delivery claim released before the send", { deliveryId: id, error: errName(e) });
    } else {
      // The outcome could not be committed: the row stays `sending` (not re-sent); the reaper
      // decides. Never the message text (it can echo SQL).
      warn("delivery outcome not recorded; left sending", { deliveryId: id, error: errName(e) });
    }
    return false;
  }
}

/**
 * Send a group of claimed push rows together and commit their outcomes (ACA-2249, w2): what
 * `sendClaimed` does for one row, for up to `PUSH_GROUP_MAX` rows in ONE mark transaction, ONE
 * send transaction and one Expo request per 100 messages. The emergency hand-off sent 1,200 pushes
 * as 1,200 marks and 1,200 send transactions, ten at a time (about 150 ms a push on a loaded box);
 * now each hand-off call is one of each.
 *
 *   - The provider's tokens first, one per row, holding no slot and no connection, as each send
 *     takes its own (so the provider's pace is unchanged); then ONE send slot, urgent when the
 *     group is (a group never mixes urgent and other rows: `planSendUnits`).
 *   - ONE committed provider-call mark for every row still this claim's (`markProviderCalls`),
 *     before the send's transaction locks them; a row taken back since the claim is left out.
 *   - ONE transaction: the rows locked (id order), each checked as `sendClaimed` checks one (still
 *     `sending`, the member not erased, the notice there and not a lost placeholder), the pushes
 *     rendered and sent together (`sendPushBatch`: each row's outcome from its own Expo tickets,
 *     `sent` only when its own message was accepted), the same idempotency key per row (the
 *     delivery id), every outcome applied through the domain's transition and committed at once.
 *
 * A failure part-way leaves each row as `settleGroupFailure` says: before the provider call, back
 * to its claimed-from status with its mark cleared (the next run sends it, once); from the call
 * on, `sending` with its mark, the state the reaper already decides. Returns how many rows were
 * attempted.
 */
async function sendPushGroup(
  tenantId: string,
  rows: readonly Claimed[],
  now: Date,
): Promise<number> {
  const marked = new Set<string>();
  let markCommitted = false;
  let reached = false;
  try {
    await Promise.all(rows.map((r) => dispatchHooks.beforeSend(r.id)));
    // One token per push, as each push took its own (ACA-2242 read-6: before the slot).
    await timed("pacingWait", async () => {
      const rate = paceFor("expo", await dispatchPaceEntries());
      await Promise.all(rows.map(() => takeToken("expo", rate)));
    });
    const asked = performance.now();
    const urgent = rows.some((r) => r.priority <= URGENT_MAX_PRIORITY);
    return await withSendSlot(urgent, async () => {
      dispatchHooks.stage("slotWait", performance.now() - asked);
      const ids = await timed("mark", () =>
        markProviderCalls(
          tenantId,
          rows.map((r) => r.id),
          now,
        ),
      );
      markCommitted = true;
      for (const id of ids) marked.add(id);
      if (!marked.size) return 0;
      dispatchHooks.group(marked.size);
      const sendStarted = performance.now();
      let afterCommit = null as (() => Promise<void>) | null;
      const attempted = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
        // Locked for the send (ACA-2211), in id order: a member erasure waits for it.
        const locked = await em.find(
          DeliveryRow,
          { id: { $in: [...marked] } },
          {
            lockMode: LockMode.PESSIMISTIC_WRITE,
            orderBy: { id: "asc" },
          },
        );
        const byId = new Map(locked.map((d) => [String(d.id), d]));
        // In the claim's order (urgent first, then the fan-out's recipient order).
        const live = rows.flatMap((claim) => {
          const dl = byId.get(claim.id);
          return dl && dl.status === "sending" ? [{ claim, dl }] : [];
        });
        if (!live.length) return 0;
        const users = [...new Set(live.map((x) => String(x.dl.recipientUserId)))];
        const erased = await erasedRecipients(em, users);
        const notes = new Map(
          (
            await em.find(NotificationRow, {
              id: { $in: [...new Set(live.map((x) => String(x.dl.notificationId)))] },
            })
          ).map((n) => [String(n.id), n]),
        );
        const devicesOf = new Map<string, PushDeviceE[]>();
        for (const d of await em.find(PushDeviceRow, {
          userId: { $in: users },
          revokedAt: null,
        })) {
          const mine = devicesOf.get(String(d.userId));
          if (mine) mine.push(d);
          else devicesOf.set(String(d.userId), [d]);
        }
        const sending: {
          dl: DeliveryE;
          note: NotificationE;
          devices: PushDeviceE[];
          input: Parameters<typeof sendPushBatch>[0][number] | null;
          out: SendOutcome | null;
        }[] = [];
        for (const { claim, dl } of live) {
          if (erased.has(String(dl.recipientUserId))) {
            applyOutcome(dl, { status: "skipped", error: ERASED }, now);
            dl.claimedUntil = null;
            dl.providerCallAt = null; // the provider is not called
            continue;
          }
          const note = notes.get(String(dl.notificationId));
          if (!note || isLostPlaceholder(note)) {
            // Nothing to send: the row goes back unchanged, its mark cleared (nothing was called).
            dl.status = claim.prior;
            dl.claimedUntil = null;
            dl.providerCallAt = null;
            continue;
          }
          sending.push({
            dl,
            note,
            devices: devicesOf.get(String(dl.recipientUserId)) ?? [],
            input: null,
            out: null,
          });
        }
        if (sending.length) reached = true; // `sending` → each outcome is the domain's transition
        // Each push's words and label, as `attemptOn` makes them (one connection: one at a time).
        await timed("render", async () => {
          for (const s of sending)
            try {
              const userId = String(s.dl.recipientUserId);
              const copy = await channelText(
                em,
                s.note,
                "push",
                recipientContext(tenantId, userId),
                tenantId,
              );
              s.input = {
                // One key per recipient × channel: the delivery id (the same on a re-send, ACA-2242).
                idempotencyKey: s.dl.id,
                tokens: s.devices.map((x) => x.token),
                title: copy.title,
                academyLabel: s.devices.length ? await pushLabel(tenantId, userId) : null,
                platforms: Object.fromEntries(s.devices.map((x) => [x.token, x.platform])),
                body: copy.body,
                data: pushData(tenantId, s.note),
                inbox: { tenantId, userId },
              };
            } catch (e) {
              s.out = { status: "failed", error: errName(e) };
            }
        });
        const going = sending.filter((s) => s.input);
        for (const s of going)
          if (s.devices.length) dispatchHooks.providerCall(s.dl.id, "push", s.dl.id);
        const outs = going.length
          ? await timed("providerSend", () => sendPushBatch(going.map((s) => s.input!)))
          : [];
        const answer = groupAnswer(outs, isBackpressure);
        if (answer) noteAnswer("expo", answer);
        going.forEach((s, k) => {
          const raw = outs[k]!;
          for (const x of s.devices) if (raw.deadTokens.includes(x.token)) x.revokedAt = now;
          try {
            s.out = dispatchHooks.outcome(s.dl.id, raw);
          } catch (e) {
            s.out = { status: "failed", error: errName(e) };
          }
        });
        for (const s of sending) {
          const out = s.out!;
          dispatchHooks.afterAttempt(s.dl.id, out.status);
          applyOutcome(s.dl, out, now);
          s.dl.claimedUntil = null;
          // As `sendClaimed`: an emergency push already re-sent once by the reaper is final.
          if (s.dl.resentAt && (s.dl.status as string) === "failed") s.dl.nextRetryAt = null;
          await publishDelivery(
            tenantId,
            s.dl,
            s.note,
            out.status,
            out.status === "sent" ? null : out.error,
            now,
          );
        }
        await em.flush();
        afterCommit = takeAfterSend(em);
        return sending.length;
      }).finally(() => dispatchHooks.stage("sendTx", performance.now() - sendStarted));
      // Committed and the connection given back: now what the sends handed on (ACA-2272).
      if (afterCommit) await afterCommit();
      return attempted;
    });
  } catch (e) {
    const { release, leftSending } = settleGroupFailure(rows, marked, { markCommitted, reached });
    // Nothing was attempted: each claim goes back to the status it was claimed from, so the next
    // cycle sends it instead of the reaper failing it.
    for (const r of release) await releaseClaim(tenantId, r.id, r.prior, r.unmark);
    if (release.length)
      warn("delivery claims released before the send", {
        deliveries: release.length,
        error: errName(e),
      });
    // The outcomes could not be committed: the rows stay `sending` (not re-sent); the reaper
    // decides. Ids and a count only, never the message text (it can echo SQL).
    if (leftSending.length)
      warn("delivery outcomes not recorded; left sending", {
        deliveries: leftSending.length,
        deliveryIds: leftSending.slice(0, 50),
        error: errName(e),
      });
    return 0;
  }
}

/**
 * Give one claimed delivery back to the status it was claimed from, when nothing was attempted.
 * Conditional on `sending`, so it never undoes an outcome; a failure here leaves the row to the
 * reaper.
 */
async function releaseClaim(
  tenantId: string,
  deliveryId: string,
  prior: Claimed["prior"],
  /** This process marked the provider call and then did not make it: the mark goes too. */
  unmark = false,
): Promise<void> {
  try {
    await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.execute(
        `UPDATE deliveries SET status = ?, updated_at = clock_timestamp(), provider_call_at = NULL,
                claimed_until = NULL
          WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'sending'
            AND (provider_call_at IS NULL OR ?::boolean)`,
        [prior, fromPublicId("tenant", tenantId), fromPublicId("delivery", deliveryId), unmark],
      ),
    );
  } catch (e) {
    warn("delivery claim not released; left to the reaper", {
      deliveryId,
      error: errName(e),
    });
  }
}

export const SENDING_STUCK_MINUTES_KEY = "notifications.sending.stuckMinutes";
const STUCK_MINUTES_TTL_MS = 60_000;
let stuckMinutesCache: { at: number; minutes: number } | null = null;

/**
 * How long a delivery may stay `sending` (a crash after the claim) before the reaper gives it back
 * or to a person: the platform's `notifications.sending.stuckMinutes` (Ops only, 5 to 30, default
 * 15), read through the tenant-free platform read with the exact key and kept for a minute, as the
 * cron asks once per academy. The default when Settings can't answer or holds a value out of
 * range, so the reaper never stops for a settings outage.
 */
export async function sendingStuckMinutes(): Promise<number> {
  const now = Date.now();
  if (stuckMinutesCache && now - stuckMinutesCache.at < STUCK_MINUTES_TTL_MS)
    return stuckMinutesCache.minutes;
  let minutes = DEFAULT_SENDING_STUCK_MINUTES;
  try {
    const { values } = await settings.platformValues({ keys: [SENDING_STUCK_MINUTES_KEY] });
    const v = values[SENDING_STUCK_MINUTES_KEY];
    if (
      typeof v === "number" &&
      Number.isInteger(v) &&
      v >= SENDING_STUCK_MINUTES_RANGE.min &&
      v <= SENDING_STUCK_MINUTES_RANGE.max
    )
      minutes = v;
  } catch (e) {
    warn("sending stuck time not read; using the default", { error: errName(e) });
    return minutes; // not cached: the next academy's turn asks again
  }
  stuckMinutesCache = { at: now, minutes };
  return minutes;
}

/** Forget the cached stuck time (tests that change the platform value). */
export function resetSendingStuckMinutesCache(): void {
  stuckMinutesCache = null;
}

/** The operator's dispatch pace: each provider's sends per second and the lanes' concurrency. */
const PACE_KEYS = [
  ...(Object.keys(PROVIDER_RATE_DEFAULTS) as ProviderKey[]).map(providerRateKey),
  DISPATCH_CONCURRENCY_KEY,
];
const PACE_TTL_MS = 60_000;
let paceCache: { at: number; entries: { key: string; value: unknown }[] } | null = null;

/**
 * The dispatch pace settings (ACA-2242: `notifications.dispatch.*`, platform scope, Ops only) as
 * entries for `paceFor` / `concurrencyFrom`, read through the tenant-free platform read and kept for
 * a minute, so a send never asks Settings itself. None (each provider's default) when Settings
 * can't answer; not kept then, so the next send asks again.
 */
export async function dispatchPaceEntries(): Promise<{ key: string; value: unknown }[]> {
  const now = Date.now();
  if (paceCache && now - paceCache.at < PACE_TTL_MS) return paceCache.entries;
  try {
    const { values } = await settings.platformValues({ keys: PACE_KEYS });
    const entries = Object.entries(values).map(([key, value]) => ({ key, value }));
    paceCache = { at: now, entries };
    return entries;
  } catch (e) {
    warn("dispatch pace not read; using the provider defaults", { error: errName(e) });
    return [];
  }
}

/** Forget the cached dispatch pace (tests that change the platform values). */
export function resetDispatchPaceCache(): void {
  paceCache = null;
}

/**
 * Commit "the provider is about to be called" for one claimed delivery, in its own transaction,
 * before the send's transaction locks the row (ACA-2185's `provider_call_at`; since ACA-2242 for
 * every channel and category). Only a row still `sending` with no mark (this claim's) is marked;
 * false = it was taken back (its lease ran out and another run released or re-claimed it), so this
 * run must not send it.
 */
async function markProviderCall(tenantId: string, deliveryId: string, now: Date): Promise<boolean> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE deliveries SET provider_call_at = ?::timestamptz
        WHERE tenant_id = ?::uuid AND id = ?::uuid AND status = 'sending' AND provider_call_at IS NULL
        RETURNING id::text AS id`,
      [now.toISOString(), fromPublicId("tenant", tenantId), fromPublicId("delivery", deliveryId)],
    ),
  );
  return rows.length > 0;
}

/**
 * `markProviderCall` for a group of claimed deliveries in ONE statement and transaction (ACA-2249,
 * w2, the grouped push send): each row still `sending` with no mark (this claim's) is marked; the
 * ids returned are the ones marked. A row missing from them was taken back since the claim (its
 * lease ran out and another run released or re-claimed it), so this run must not send it.
 */
async function markProviderCalls(
  tenantId: string,
  deliveryIds: readonly string[],
  now: Date,
): Promise<string[]> {
  if (!deliveryIds.length) return [];
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ id: string }[]>(
      `UPDATE deliveries SET provider_call_at = ?::timestamptz
        WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[]) AND status = 'sending'
          AND provider_call_at IS NULL
        RETURNING id::text AS id`,
      [
        now.toISOString(),
        fromPublicId("tenant", tenantId),
        `{${deliveryIds.map((id) => fromPublicId("delivery", id)).join(",")}}`,
      ],
    ),
  );
  return rows.map((r) => toPublicId("delivery", r.id));
}

/**
 * `sending` rows older than the platform's stuck time (`notifications.sending.stuckMinutes`,
 * default 15 minutes; the process died between the claim and the outcome):
 *
 *   - a row the provider was never called for (`provider_call_at` is null) goes back to `queued`
 *     and is sent by the next cycle, when it is a safeguarding notice (an emergency alert must not
 *     wait for a person when nothing was ever attempted, ACA-2185) or was claimed under a lease
 *     (ACA-2242: every leased send marks its provider call first, so no mark = never sent);
 *   - an emergency push (priority 0) the provider may have seen (marked, no outcome) and not yet
 *     re-sent goes back to `queued` ONCE, `resent_at` set (CTO ruling, 25 Nov): an emergency must
 *     not wait for a person, and the re-send carries the same delivery id as the provider's
 *     idempotency key. Found unfinished again (`resent_at` set), it becomes `failed` for good and is
 *     reported to safety (`reportUndeliveredEmergencies`);
 *   - every other row becomes `failed`, without an automatic retry: the provider may have sent it,
 *     so a person checks the delivery log and retries (one retry, through the claim, is one send).
 *
 * Expired leases are released first (`releaseInterruptedClaims`). A safeguarding row touched here
 * (put back, re-sent or failed) is reported once, as an error-level log of the academy, the
 * delivery ids and the counts only (never a recipient, a child or any text), so whoever is on call
 * is paged by the log alert. Returns how many rows were touched.
 */
export async function reapInterruptedDeliveries(tenantId: string): Promise<number> {
  await releaseInterruptedClaims(tenantId);
  // Both the claim time and this cutoff are the database's clock (ACA-1157); the claim stamps
  // clock_timestamp(), so a cutoff taken later never sees a fresh claim as stale (ACA-2187).
  const minutes = await sendingStuckMinutes();
  const tenant = fromPublicId("tenant", tenantId);
  const stale = `updated_at < now() - make_interval(mins => ?::int)`;
  const safeguarding = `notification_id IN (SELECT id FROM notifications WHERE category = 'safeguarding')`;
  const { requeued, resent, failed } = await withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => ({
      requeued: await em.execute<{ id: string; safeguarding: boolean }[]>(
        `UPDATE deliveries
          SET status = 'queued', next_retry_at = NULL, claimed_until = NULL, updated_at = now()
        WHERE tenant_id = ?::uuid AND status = 'sending' AND ${stale}
          AND provider_call_at IS NULL AND (${safeguarding} OR claimed_until IS NOT NULL)
        RETURNING id::text AS id, (${safeguarding}) AS safeguarding`,
        [tenant, minutes],
      ),
      // An emergency push the provider may have seen: sent once more (the claim clears the mark).
      resent: await em.execute<{ id: string }[]>(
        `UPDATE deliveries
          SET status = 'queued', next_retry_at = NULL, claimed_until = NULL, resent_at = now(),
              updated_at = now()
        WHERE tenant_id = ?::uuid AND status = 'sending' AND ${stale}
          AND priority = 0 AND provider_call_at IS NOT NULL AND resent_at IS NULL
        RETURNING id::text AS id`,
        [tenant, minutes],
      ),
      failed: await em.execute<{ id: string; safeguarding: boolean }[]>(
        `UPDATE deliveries
          SET status = 'failed', next_retry_at = NULL, claimed_until = NULL, updated_at = now(),
              last_error = 'interrupted: not retried automatically; check the provider, then retry'
        WHERE tenant_id = ?::uuid AND status = 'sending' AND ${stale}
        RETURNING id::text AS id, (${safeguarding}) AS safeguarding`,
        [tenant, minutes],
      ),
    }),
  );
  const heldBack = failed.filter((r) => r.safeguarding).map((r) => toPublicId("delivery", r.id));
  const putBack = requeued.filter((r) => r.safeguarding).map((r) => toPublicId("delivery", r.id));
  const again = resent.map((r) => toPublicId("delivery", r.id));
  if (heldBack.length || putBack.length || again.length)
    error("safeguarding delivery interrupted", {
      tenant: tenantId,
      requeued: putBack.length,
      resent: again.length,
      failed: heldBack.length,
      deliveryIds: [...putBack, ...again, ...heldBack].slice(0, 50),
    });
  return requeued.length + resent.length + failed.length;
}

/** An emergency push failed longer ago than this is no longer reported (safety's 24 h window). */
const UNDELIVERED_REPORT_WINDOW_MS = 24 * 60 * 60_000;

type UndeliveredPublish = (m: EmergencyDeliveryFailedV1) => Promise<unknown>;
let undeliveredOverride: UndeliveredPublish | null = null;

/** Test hook: observe or replace the `emergency-delivery-failed` publish (null restores the bus). */
export function overrideUndeliveredPublisher(fn: UndeliveredPublish | null): void {
  undeliveredOverride = fn;
}

/**
 * Report emergency pushes that failed for good (ACA-2242, CTO ruling): priority 0, `failed` with no
 * retry left (the re-send failed, the row was found unfinished twice, or the domain's retries ran
 * out), of an emergency alert (`emergency_alert` with a `broadcastId`), failed in the last 24 h and
 * not reported yet. Each is published on `emergency-delivery-failed` (safety: "not delivered" in the
 * roll-call, the emergency heartbeat unhealthy until acknowledged), then marked
 * `undelivered_reported_at`: the row is the outbox, so a publish that fails is tried again by the
 * next deliveries cron, and safety's handler is idempotent. Ids only. Returns how many.
 *
 * ACA-2251: a push that could not go at all is reported the same way with `reason: "no_device"`:
 * `bounced` (every token dead) or `skipped` with "no registered device" (no working device, at
 * planning or at send). Those never page whoever is on call (stale tokens are common) and never
 * hold safety's heartbeat; staff phone them from the roll-call.
 */
export async function reportUndeliveredEmergencies(
  tenantId: string,
  now = new Date(),
): Promise<number> {
  const since = new Date(now.getTime() - UNDELIVERED_REPORT_WINDOW_MS).toISOString();
  const tenant = fromPublicId("tenant", tenantId);
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<
      {
        id: string;
        user_id: string;
        channel: string;
        broadcast: string;
        at: Date;
        reason: "failed" | "no_device";
      }[]
    >(
      `SELECT d.id::text AS id, d.recipient_user_id::text AS user_id, d.channel,
              n.data->>'broadcastId' AS broadcast, d.updated_at AS at,
              CASE WHEN d.status = 'failed' THEN 'failed' ELSE 'no_device' END AS reason
         FROM deliveries d
         JOIN notifications n ON n.id = d.notification_id AND n.tenant_id = d.tenant_id
        WHERE d.tenant_id = ?::uuid AND d.priority = 0
          AND (d.status IN ('failed', 'bounced') OR (d.status = 'skipped' AND d.last_error = ?))
          AND d.next_retry_at IS NULL AND d.undelivered_reported_at IS NULL
          AND d.updated_at > ?::timestamptz
          AND n.kind = 'emergency_alert' AND n.data->>'broadcastId' IS NOT NULL
        ORDER BY d.updated_at LIMIT 500`,
      [tenant, NO_PUSH_DEVICE, since],
    ),
  );
  const reported: string[] = [];
  let failedCount = 0;
  for (const r of rows) {
    const msg: EmergencyDeliveryFailedV1 = {
      version: 1,
      tenantId,
      broadcastId: r.broadcast,
      recipientUserId: toPublicId("user", r.user_id),
      deliveryId: toPublicId("delivery", r.id),
      channel: r.channel,
      failedAt: new Date(r.at).toISOString(),
      reason: r.reason,
    };
    try {
      if (undeliveredOverride) await undeliveredOverride(msg);
      else await emergencyDeliveryFailed.publish(msg);
      reported.push(r.id);
      if (r.reason === "failed") failedCount++;
    } catch (e) {
      warn("emergency delivery failure not reported; the next cron retries", {
        deliveryId: msg.deliveryId,
        error: errName(e),
      });
    }
  }
  if (!reported.length) return 0;
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE deliveries SET undelivered_reported_at = ?::timestamptz
        WHERE tenant_id = ?::uuid AND id = ANY(?::uuid[])`,
      [now.toISOString(), tenant, `{${reported.join(",")}}`],
    ),
  );
  // A failure pages whoever is on call (the log alert): counts only, never a recipient or a child.
  // No working device is common (stale tokens): logged, never paged (ACA-2251).
  if (failedCount)
    error("emergency delivery failed", { tenant: tenantId, recipients: failedCount });
  if (reported.length > failedCount)
    warn("emergency delivery: no working device", {
      tenant: tenantId,
      recipients: reported.length - failedCount,
    });
  return reported.length;
}

/**
 * A digest as one short text (SMS / WhatsApp): counts per section and the inbox link. Never the
 * notices' titles (FOLLOWUP-G: a title may name a child).
 */
export function digestText(
  academy: string,
  batch: { count: number; sections: { label: string; items: unknown[] }[] },
): string {
  const sections = batch.sections.map((s) => `${s.label}: ${s.items.length}`).join(" · ");
  const line = `${academy}: ${batch.count} update${batch.count === 1 ? "" : "s"} — ${sections}`;
  // Keep a digest to about two SMS segments; the inbox has the rest.
  return `${line.length > 240 ? `${line.slice(0, 239)}…` : line}\n${APP_URL}/notifications`;
}

/** Send every digest whose time has come: one message per recipient × channel × send time. */
export async function sendDigests(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  let afterCommit = null as (() => Promise<void>) | null;
  const digests = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    // Locked (ACA-2211): a member erasure that cancels these rows first is waited for and its
    // rows drop out; one that comes later waits for this send and then clears what it wrote.
    const due = await em.find(
      DeliveryRow,
      { status: "queued", mode: "digest", sendAt: { $lte: now } },
      { limit: 500, lockMode: LockMode.PESSIMISTIC_WRITE },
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
            academy: emailAcademy(academy),
            locale: c.locale,
            recipientFirstName: c.name.split(/\s+/)[0] ?? c.name,
            dateLabel: day(now.toISOString().slice(0, 10), c.locale, c.digits),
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
            fromName: academy.fromName ?? null,
            sender: "academy",
            replyTo: academy.replyTo ?? null,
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
          inbox: { tenantId, userId: batch.recipientUserId as string },
        });
      } else {
        // SMS / WhatsApp: one text per recipient × send time through the real provider path.
        // A digest is metered unless every notice in it is on the never-metered list (a member who
        // digests attendance texts; an urgent kind is never digested). In the month's count each
        // row counts by its own kind (quota.ts).
        const text = digestText(academy.name, batch);
        const first = rows[0]!;
        const quotaNotice = rows.every((r) => unmetered(notes.get(r.notificationId) ?? null))
          ? (notes.get(first.notificationId) ?? null)
          : null;
        out =
          batch.channel === "whatsapp"
            ? await attemptWhatsApp(em, tenantId, first, text, quotaNotice)
            : await attemptSms(
                em,
                tenantId,
                first,
                text,
                `digest:${batch.recipientUserId}:${batch.sendAt}`,
                quotaNotice,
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
    afterCommit = takeAfterSend(em);
    return sent;
  });
  // Committed: the notices a digest's send handed on (ACA-2272).
  if (afterCommit) await afterCommit();
  return digests;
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
      // The code or name only: a message can echo SQL, a recipient or a provider reply.
      error(`${name} failed for a tenant`, { tenant: t, error: errLabel(e) });
    }
  return n;
}

export { CATEGORY_INFO, nextRetryAt };
