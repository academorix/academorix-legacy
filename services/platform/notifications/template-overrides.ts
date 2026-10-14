import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { getOrm } from "./orm";
import { NOTIFICATION_TEMPLATES } from "./templates";
import { TemplateOverrideRow, TemplateOverrideVersionRow } from "./entities";

const hasControl = (t: string) => [...t].some((c) => c.charCodeAt(0) < 32);

/*
 * Template overrides: per-locale text replacements (title and body) saved as append-only
 * versions. An academy can override any template's text for a locale; only a published
 * version is applied by delivery. Drafts are not applied.
 */

type Caller = ReturnType<typeof tenantCaller>;
type Idem = { idempotencyKey: Header<"Idempotency-Key"> };
const me = (): Caller => tenantCaller();
const read = async <T>(a: Caller, fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), a, fn);
const rootOf = (a: Caller) => a.grantedPaths[0]?.split(".")[0] ?? "unknown";

// ───────────────────────────── validation ─────────────────────────────

/**
 * Variables each template kind may use. Names match the `data` field in
 * `packages/academorix/domain/src/notifications.ts`. Never a child's full name beyond
 * what the built-in text already carries.
 */
const TEMPLATE_VARIABLES: Record<string, readonly string[]> = {
  "schedule.session_created": ["eventId", "startsAt", "title"],
  "schedule.session_changed": ["eventId", "startsAt", "previousStartsAt", "venue", "title"],
  "schedule.session_cancelled": ["eventId", "startsAt", "title", "reason"],
  "rsvp.rsvp_reminder": ["eventId", "startsAt", "title", "respondBy"],
  "attendance.marked_absent": ["eventId", "title"],
  "attendance.marked_late": ["eventId", "title"],
  "attendance.checked_in": ["eventId", "title", "at"],
  "attendance.session_update": ["eventId", "athleteId", "stage", "at"],
  "progress.assessment_published": ["assessmentId", "athleteId"],
  "progress.goal_updated": ["goalId", "athleteId"],
  "progress.report_ready": ["reportId", "athleteId"],
  "progress.award_issued": ["awardId", "athleteId", "level"],
  "progress.wearable_reconnect": ["connectionId", "athleteId", "provider"],
  "payments.invoice_issued": ["invoiceId", "amountMinor", "currency", "dueOn"],
  "payments.payment_due": ["invoiceId", "amountMinor", "currency", "dueOn"],
  "payments.payment_failed": ["invoiceId", "amountMinor", "currency", "reason"],
  "payments.payment_received": ["invoiceId", "paymentId", "amountMinor", "currency", "number"],
  "payments.refund_issued": ["invoiceId", "amountMinor", "currency"],
  "payments.refund_requested": ["refundId", "orderId", "amountMinor", "currency"],
  "payments.refund_decided": ["refundId", "approved", "amountMinor", "currency"],
  "payments.refund_failed": ["refundId", "orderId", "amountMinor", "currency"],
  "payments.wallet_credit_added": ["grantId", "amountMinor", "currency", "expiresOn", "reason"],
  "payments.order_updated": ["orderId", "status"],
  "payments.return_updated": ["returnId", "orderId", "status"],
  "payments.case_updated": ["caseId", "status"],
  "payments.dispute_opened": ["disputeId", "amountMinor", "currency", "dueBy"],
  "announcements.announcement": ["announcementId"],
  "announcements.place_offer": ["offerId", "teamName", "status", "expiresAt"],
  "documents.document_expiring": [
    "documentId",
    "athleteId",
    "expiresOn",
    "threshold",
    "athleteFirstName",
    "documentLabel",
  ],
  "documents.document_rejected": ["documentId", "athleteId", "athleteFirstName", "documentLabel"],
  "documents.signature_requested": [
    "requestId",
    "athleteId",
    "athleteFirstName",
    "documentLabel",
    "dueOn",
  ],
  "messages.message": ["threadId", "fromName"],
  "messages.mention": ["threadId", "fromName"],
  "safeguarding.pickup_notice": [
    "athleteId",
    "eventId",
    "pickupBy",
    "at",
    "athleteFirstName",
    "localTime",
  ],
  "safeguarding.incident_reported": ["incidentId", "athleteId"],
  "safeguarding.concern_update": ["concernId", "athleteId"],
  "safeguarding.welfare_check": ["athleteId"],
  "safeguarding.pickup_blocked": ["athleteId", "eventId", "pickupEventId", "at"],
  "safeguarding.emergency_alert": ["broadcastId", "requiresAck"],
  "safeguarding.concern_raised": ["caseId", "severity"],
  "account.new_sign_in": ["device", "at"],
  "account.password_changed": ["at"],
  "account.access_changed": ["summary"],
  "account.trial_reminder": ["day", "daysLeft", "trialEndsAt"],
  "account.provider_paused": ["channel", "provider"],
  "account.file_quarantined": ["fileId", "purpose", "verdict"],
  "marketing.promotion": ["campaignId", "sendId", "url", "unsubscribeUrl"],
};

/**
 * Sample data for preview. IDs are fake placeholders.
 */
const SAMPLE_DATA: Record<string, Record<string, string | number | boolean>> = {
  "schedule.session_created": {
    eventId: "evt_sample",
    startsAt: "2026-10-15T16:00:00Z",
    title: "U10 Training",
  },
  "schedule.session_changed": {
    eventId: "evt_sample",
    startsAt: "2026-10-15T17:00:00Z",
    previousStartsAt: "2026-10-15T16:00:00Z",
    venue: "Pitch 2",
    title: "U10 Training",
  },
  "schedule.session_cancelled": {
    eventId: "evt_sample",
    startsAt: "2026-10-15T16:00:00Z",
    title: "U10 Training",
    reason: "Weather",
  },
  "rsvp.rsvp_reminder": {
    eventId: "evt_sample",
    startsAt: "2026-10-15T16:00:00Z",
    title: "Match vs rivals",
    respondBy: "2026-10-14T12:00:00Z",
  },
  "attendance.marked_absent": { eventId: "evt_sample", title: "Training" },
  "attendance.marked_late": { eventId: "evt_sample", title: "Training" },
  "attendance.checked_in": { eventId: "evt_sample", title: "Training", at: "2026-10-15T15:58:00Z" },
  "attendance.session_update": {
    eventId: "evt_sample",
    athleteId: "ath_sample",
    stage: "arrived",
    at: "2026-10-15T15:55:00Z",
  },
  "progress.assessment_published": { assessmentId: "asm_sample", athleteId: "ath_sample" },
  "progress.goal_updated": { goalId: "gol_sample", athleteId: "ath_sample" },
  "progress.report_ready": { reportId: "srp_sample", athleteId: "ath_sample" },
  "progress.award_issued": {
    awardId: "awd_sample",
    athleteId: "ath_sample",
    level: "Gold",
  },
  "progress.wearable_reconnect": {
    connectionId: "xcn_sample",
    athleteId: "ath_sample",
    provider: "footbar",
  },
  "payments.invoice_issued": {
    invoiceId: "inv_sample",
    amountMinor: 18900,
    currency: "AED",
    dueOn: "2026-10-20",
  },
  "payments.payment_due": {
    invoiceId: "inv_sample",
    amountMinor: 18900,
    currency: "AED",
    dueOn: "2026-10-20",
  },
  "payments.payment_failed": {
    invoiceId: "inv_sample",
    amountMinor: 18900,
    currency: "AED",
    reason: "Card declined",
  },
  "payments.payment_received": {
    invoiceId: "inv_sample",
    paymentId: "pay_sample",
    amountMinor: 18900,
    currency: "AED",
    number: "INV-001",
  },
  "payments.refund_issued": { invoiceId: "inv_sample", amountMinor: 18900, currency: "AED" },
  "payments.refund_requested": {
    refundId: "rfd_sample",
    orderId: "ord_sample",
    amountMinor: 18900,
    currency: "AED",
  },
  "payments.refund_decided": {
    refundId: "rfd_sample",
    approved: true,
    amountMinor: 18900,
    currency: "AED",
  },
  "payments.refund_failed": {
    refundId: "rfd_sample",
    orderId: "ord_sample",
    amountMinor: 18900,
    currency: "AED",
  },
  "payments.wallet_credit_added": {
    grantId: "wcg_sample",
    amountMinor: 5000,
    currency: "AED",
    expiresOn: "2027-01-01",
    reason: "Refund",
  },
  "payments.order_updated": { orderId: "ord_sample", status: "paid" },
  "payments.return_updated": { returnId: "rtn_sample", orderId: "ord_sample", status: "received" },
  "payments.case_updated": { caseId: "cas_sample", status: "open" },
  "payments.dispute_opened": {
    disputeId: "dsp_sample",
    amountMinor: 18900,
    currency: "AED",
    dueBy: "2026-10-20T00:00:00Z",
  },
  "announcements.announcement": { announcementId: "ann_sample" },
  "announcements.place_offer": {
    offerId: "ofr_sample",
    teamName: "U12 Lions",
    status: "offered",
    expiresAt: "2026-10-20T00:00:00Z",
  },
  "documents.document_expiring": {
    documentId: "doc_sample",
    athleteId: "ath_sample",
    expiresOn: "2026-11-01",
    threshold: 14,
    athleteFirstName: "Alex",
    documentLabel: "Passport",
  },
  "documents.document_rejected": {
    documentId: "doc_sample",
    athleteId: "ath_sample",
    athleteFirstName: "Alex",
    documentLabel: "Passport",
  },
  "documents.signature_requested": {
    requestId: "sgr_sample",
    athleteId: "ath_sample",
    athleteFirstName: "Alex",
    documentLabel: "Waiver",
    dueOn: "2026-10-20",
  },
  "messages.message": { threadId: "thr_sample", fromName: "Coach Sarah" },
  "messages.mention": { threadId: "thr_sample", fromName: "Coach Sarah" },
  "safeguarding.pickup_notice": {
    athleteId: "ath_sample",
    eventId: "evt_sample",
    pickupBy: "Grandma",
    at: "2026-10-15T17:00:00Z",
    athleteFirstName: "Alex",
    localTime: "17:00",
  },
  "safeguarding.incident_reported": { incidentId: "inc_sample", athleteId: "ath_sample" },
  "safeguarding.concern_update": { concernId: "cns_sample", athleteId: "ath_sample" },
  "safeguarding.welfare_check": { athleteId: "ath_sample" },
  "safeguarding.pickup_blocked": {
    athleteId: "ath_sample",
    eventId: "evt_sample",
    pickupEventId: "pke_sample",
    at: "2026-10-15T17:00:00Z",
  },
  "safeguarding.emergency_alert": { broadcastId: "emb_sample", requiresAck: true },
  "safeguarding.concern_raised": { caseId: "sgc_sample", severity: "medium" },
  "account.new_sign_in": { device: "iPhone 15, Dubai", at: "2026-10-15T10:00:00Z" },
  "account.password_changed": { at: "2026-10-15T10:00:00Z" },
  "account.access_changed": { summary: "Added as coach to U12 Lions" },
  "account.trial_reminder": { day: 10, daysLeft: 5, trialEndsAt: "2026-10-20" },
  "account.provider_paused": { channel: "sms", provider: "twilio" },
  "account.file_quarantined": { fileId: "fil_sample", purpose: "upload", verdict: "infected" },
  "marketing.promotion": {
    campaignId: "mca_sample",
    sendId: "msd_sample",
    url: "https://example.com",
    unsubscribeUrl: "https://example.com/unsub",
  },
};

/**
 * Validate an override:
 * - title ≤ 120, body 1..1000 characters
 * - No `<` or `>` (no markup/scripts)
 * - No control characters
 * - Only variables from TEMPLATE_VARIABLES[key]
 * - Unknown variable → invalid_argument
 */
export function validateOverride(key: string, title: string | null, body: string): void {
  if (title !== null) {
    if (title.length === 0 || title.length > 120)
      throw APIError.invalidArgument("Title must be 1–120 characters");
    if (/<|>/.test(title)) throw APIError.invalidArgument("Title may not contain < or >");
    if (hasControl(title))
      throw APIError.invalidArgument("Title may not contain control characters");
  }
  if (body.length === 0 || body.length > 1000)
    throw APIError.invalidArgument("Body must be 1–1000 characters");
  if (/<|>/.test(body)) throw APIError.invalidArgument("Body may not contain < or >");
  if (hasControl(body)) throw APIError.invalidArgument("Body may not contain control characters");

  const allowed = TEMPLATE_VARIABLES[key];
  if (!allowed) throw APIError.invalidArgument(`Unknown template key: ${key}`);

  const varPattern = /\{\{([a-zA-Z0-9_]+)\}\}/g;
  let match: RegExpExecArray | null;
  const text = `${title ?? ""} ${body}`;
  while ((match = varPattern.exec(text)) !== null) {
    const name = match[1]!;
    if (!allowed.includes(name)) throw APIError.invalidArgument(`Unknown variable: {{${name}}}`);
  }
}

/**
 * Render override text with actual data. Replaces known variables from string/number values;
 * removes unknown ones.
 */
export function renderOverride(
  text: string,
  data: Record<string, string | number | boolean | null>,
): string {
  return text.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, name: string) => {
    const v = data[name];
    if (v === null || v === undefined) return "";
    return String(v);
  });
}

// ───────────────────────────── endpoints ─────────────────────────────

export interface TemplateRowWire {
  key: string;
  category: string;
  name: string;
  description: string;
  channels: string[];
  emailTemplate: string | null;
  mandatory: boolean;
  sent30d: number;
  overrides: { locale: string; publishedVersion: number | null; latestVersion: number | null }[];
}

async function sentByTemplate(em: EntityManager, tenantUuid: string): Promise<Map<string, number>> {
  const rows = await em.execute<{ key: string; n: string }[]>(
    `SELECT n.category || '.' || n.kind AS key, COUNT(*)::text AS n
       FROM deliveries d JOIN notifications n ON n.id = d.notification_id
      WHERE n.tenant_id = ?::uuid AND d.created_at > now() - interval '30 days'
      GROUP BY 1`,
    [tenantUuid],
  );
  return new Map(rows.map((r) => [r.key, Number(r.n)]));
}

/**
 * GET /notifications/admin/templates — list templates with search, filter, and paging.
 * Paging is cursor-based over (sortKey, name) for stability.
 */
export const listTemplates = api(
  { expose: true, auth: true, method: "GET", path: "/notifications/admin/templates" },
  async (req: {
    q?: Query<"q">;
    category?: Query<"category">;
    channel?: Query<"channel">;
    mandatory?: Query<"mandatory">;
    sort?: Query<"sort">;
    cursor?: Query<"cursor">;
    limit?: Query<number, "limit">;
  }): Promise<{ items: TemplateRowWire[]; nextCursor: string | null }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "console.access", null);
      const limit = Math.max(1, Math.min(100, req.limit ?? 50));
      const sort = req.sort === "sent30d" ? "sent30d" : "name";
      const q = req.q?.trim().toLowerCase() || null;
      const mandatory = req.mandatory === "true" ? true : req.mandatory === "false" ? false : null;

      return read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const sent = await sentByTemplate(em, tenantUuid);

        const overrideRows = await em.execute<
          {
            template_key: string;
            locale: string;
            published_version: number | null;
            latest_version: number | null;
          }[]
        >(
          `SELECT o.template_key, o.locale, o.published_version,
                  (SELECT MAX(v.version) FROM template_override_versions v WHERE v.override_id = o.id) AS latest_version
             FROM template_overrides o WHERE o.tenant_id = ?::uuid`,
          [tenantUuid],
        );
        const overridesBy = new Map<
          string,
          Map<string, { published: number | null; latest: number | null }>
        >();
        for (const r of overrideRows) {
          let inner = overridesBy.get(r.template_key);
          if (!inner) {
            inner = new Map();
            overridesBy.set(r.template_key, inner);
          }
          inner.set(r.locale, { published: r.published_version, latest: r.latest_version });
        }

        const catalog = NOTIFICATION_TEMPLATES.map((t) => ({
          ...t,
          key: t.key,
          category: t.category,
          name: t.name,
          description: t.description,
          channels: [...t.channels],
          emailTemplate: t.emailTemplate,
          mandatory:
            t.key === "payments.payment_failed" ||
            (CATEGORY_INFO[t.category as NotificationCategory]?.mandatory ?? false),
          sent30d: sent.get(t.key) ?? 0,
        }));

        let filtered = catalog.filter((t) => {
          if (q && !t.name.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q))
            return false;
          if (req.category && t.category !== req.category) return false;
          if (req.channel && !t.channels.includes(req.channel as NotificationChannel)) return false;
          if (mandatory !== null && t.mandatory !== mandatory) return false;
          return true;
        });

        if (sort === "sent30d") {
          filtered = filtered.sort((a, b) => b.sent30d - a.sent30d || a.name.localeCompare(b.name));
        } else {
          filtered = filtered.sort((a, b) => a.name.localeCompare(b.name));
        }

        if (req.cursor) {
          const decoded = JSON.parse(Buffer.from(req.cursor, "base64").toString("utf-8"));
          const idx = filtered.findIndex(
            (t) =>
              (sort === "sent30d" ? t.sent30d : t.name) === decoded.sortKey &&
              t.name === decoded.name,
          );
          if (idx >= 0) filtered = filtered.slice(idx + 1);
        }

        const page = filtered.slice(0, limit);
        const items = page.map((t) => ({
          key: t.key,
          category: t.category,
          name: t.name,
          description: t.description,
          channels: t.channels,
          emailTemplate: t.emailTemplate,
          mandatory: t.mandatory,
          sent30d: t.sent30d,
          overrides: ["en", "ar", "ru"].map((locale) => {
            const o = overridesBy.get(t.key)?.get(locale);
            return {
              locale,
              publishedVersion: o?.published ?? null,
              latestVersion: o?.latest ?? null,
            };
          }),
        }));

        const nextCursor =
          filtered.length > limit
            ? Buffer.from(
                JSON.stringify({
                  sortKey:
                    sort === "sent30d"
                      ? page[page.length - 1]!.sent30d
                      : page[page.length - 1]!.name,
                  name: page[page.length - 1]!.name,
                }),
              ).toString("base64")
            : null;

        return { items, nextCursor };
      });
    }),
);

// Import CATEGORY_INFO for mandatory check
import {
  CATEGORY_INFO,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";

export interface OverrideVersionWire {
  version: number;
  locale: string;
  title: string | null;
  body: string;
  createdBy: string;
  createdAt: string;
}

/**
 * GET /notifications/admin/templates/:key/overrides — all versions per locale.
 */
export const getTemplateOverrides = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/notifications/admin/templates/:key/overrides",
  },
  async (req: { key: string }): Promise<{ versions: OverrideVersionWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "console.access", null);

      if (!NOTIFICATION_TEMPLATES.some((t) => t.key === req.key))
        throw APIError.notFound("Template not found");

      return read(a, async (em) => {
        const tenantUuid = fromPublicId("tenant", a.tenantID);
        const rows = await em.execute<
          {
            version: number;
            locale: string;
            title: string | null;
            body: string;
            created_by: string;
            created_at: Date;
          }[]
        >(
          `SELECT v.version, o.locale, v.title, v.body, v.created_by::text AS created_by, v.created_at
             FROM template_override_versions v
             JOIN template_overrides o ON o.id = v.override_id
            WHERE o.tenant_id = ?::uuid AND o.template_key = ?
            ORDER BY o.locale, v.version DESC`,
          [tenantUuid, req.key],
        );
        return {
          versions: rows.map((r) => ({
            version: r.version,
            locale: r.locale,
            title: r.title,
            body: r.body,
            createdBy: toPublicId("user", r.created_by),
            createdAt: r.created_at.toISOString(),
          })),
        };
      });
    }),
);

/**
 * PUT /notifications/admin/templates/:key/overrides — save a new version (does not publish).
 */
export const saveTemplateOverride = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/notifications/admin/templates/:key/overrides",
  },
  async (
    req: Idem & { key: string; locale: "en" | "ar" | "ru"; title?: string | null; body: string },
  ): Promise<{ overrideId: string; version: number }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "notifications.settings.edit", null);

      if (!NOTIFICATION_TEMPLATES.some((t) => t.key === req.key))
        throw APIError.notFound("Template not found");

      const title = req.title ?? null;
      validateOverride(req.key, title, req.body);

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "saveTemplateOverride", key: req.idempotencyKey },
        async () => {
          const result = await read(a, async (em) => {
            const tenantUuid = fromPublicId("tenant", a.tenantID);

            let override = await em.findOne(TemplateOverrideRow, {
              tenantId: a.tenantID as never,
              templateKey: req.key,
              locale: req.locale,
            });

            if (!override) {
              override = em.create(TemplateOverrideRow, {
                id: newPublicId("notificationOverride"),
                tenantId: a.tenantID as never,
                templateKey: req.key,
                locale: req.locale,
                publishedVersion: null,
                createdAt: new Date(),
                updatedAt: new Date(),
              });
              await em.flush(); // the version row's FK needs the parent inserted first
            }

            const versionRow = await em.execute<{ max: number | null }[]>(
              `SELECT MAX(v.version) AS max FROM template_override_versions v
                 JOIN template_overrides o ON o.id = v.override_id
                WHERE o.tenant_id = ?::uuid AND o.template_key = ? AND o.locale = ?`,
              [tenantUuid, req.key, req.locale],
            );
            const version = (versionRow[0]?.max ?? 0) + 1;

            em.create(TemplateOverrideVersionRow, {
              overrideId: override.id as never,
              version,
              tenantId: a.tenantID as never,
              title,
              body: req.body,
              createdBy: a.userID as never,
              createdAt: new Date(),
            });

            override.updatedAt = new Date();
            await em.flush();

            return { overrideId: override.id, version };
          });

          await recordAudit(a, a.tenantID, {
            action: "template_override.saved",
            scopePath: rootOf(a),
            target: { type: "template_override", id: result.overrideId, label: req.key },
            changes: [
              { field: "locale", after: req.locale, class: "public" },
              { field: "version", after: result.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });

          return result;
        },
      );
    }),
);

/**
 * PUT /notifications/admin/templates/:key/overrides/publish — publish a version.
 */
export const publishTemplateOverride = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/notifications/admin/templates/:key/overrides/publish",
  },
  async (
    req: Idem & { key: string; locale: "en" | "ar" | "ru"; version: number },
  ): Promise<{ overrideId: string; publishedVersion: number }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "notifications.settings.edit", null);

      if (!NOTIFICATION_TEMPLATES.some((t) => t.key === req.key))
        throw APIError.notFound("Template not found");

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "publishTemplateOverride", key: req.idempotencyKey },
        async () => {
          const result = await read(a, async (em) => {
            const override = await em.findOne(TemplateOverrideRow, {
              tenantId: a.tenantID as never,
              templateKey: req.key,
              locale: req.locale,
            });
            if (!override) throw APIError.notFound("Override not found");

            const version = await em.findOne(TemplateOverrideVersionRow, {
              overrideId: override.id as never,
              version: req.version,
            });
            if (!version) throw APIError.notFound("Version not found");

            override.publishedVersion = req.version;
            override.updatedAt = new Date();
            await em.flush();
            return { overrideId: override.id, publishedVersion: req.version };
          });

          await recordAudit(a, a.tenantID, {
            action: "template_override.published",
            scopePath: rootOf(a),
            target: { type: "template_override", id: result.overrideId, label: req.key },
            changes: [
              { field: "locale", after: req.locale, class: "public" },
              { field: "publishedVersion", after: req.version, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });

          return result;
        },
      );
    }),
);

/**
 * PUT /notifications/admin/templates/:key/overrides/revert — revert to previous or built-in.
 */
export const revertTemplateOverride = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/notifications/admin/templates/:key/overrides/revert",
  },
  async (
    req: Idem & { key: string; locale: "en" | "ar" | "ru" },
  ): Promise<{ overrideId: string; publishedVersion: number | null }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "notifications.settings.edit", null);

      if (!NOTIFICATION_TEMPLATES.some((t) => t.key === req.key))
        throw APIError.notFound("Template not found");

      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "revertTemplateOverride", key: req.idempotencyKey },
        async () => {
          const result = await read(a, async (em) => {
            const override = await em.findOne(TemplateOverrideRow, {
              tenantId: a.tenantID as never,
              templateKey: req.key,
              locale: req.locale,
            });
            if (!override) throw APIError.notFound("Override not found");

            // Find the previous version
            const rows = await em.execute<{ version: number }[]>(
              `SELECT v.version FROM template_override_versions v
                 JOIN template_overrides o ON o.id = v.override_id
                WHERE o.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                  AND o.template_key = ? AND o.locale = ?
                  AND v.version < COALESCE(o.published_version, 999999999)
                ORDER BY v.version DESC LIMIT 1`,
              [req.key, req.locale],
            );

            const newPublished = rows[0]?.version ?? null;
            override.publishedVersion = newPublished;
            override.updatedAt = new Date();
            await em.flush();
            return { overrideId: override.id, publishedVersion: newPublished };
          });

          await recordAudit(a, a.tenantID, {
            action: "template_override.reverted",
            scopePath: rootOf(a),
            target: { type: "template_override", id: result.overrideId, label: req.key },
            changes: [
              { field: "locale", after: req.locale, class: "public" },
              { field: "publishedVersion", after: result.publishedVersion, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });

          return result;
        },
      );
    }),
);

export interface PreviewChannelWire {
  channel: string;
  title: string;
  body: string;
}

/**
 * POST /notifications/admin/templates/:key/preview — preview with sample or draft data.
 */
export const previewTemplateOverride = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/admin/templates/:key/preview" },
  async (req: {
    key: string;
    locale: "en" | "ar" | "ru";
    title?: string | null;
    body?: string;
  }): Promise<{ channels: PreviewChannelWire[] }> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "console.access", null);

      const template = NOTIFICATION_TEMPLATES.find((t) => t.key === req.key);
      if (!template) throw APIError.notFound("Template not found");

      let title = req.title ?? null;
      let body = req.body;

      // If body omitted, load the latest draft for this locale
      if (!body) {
        const rows = await read(a, async (em) => {
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          return em.execute<{ title: string | null; body: string }[]>(
            `SELECT v.title, v.body
               FROM template_override_versions v
               JOIN template_overrides o ON o.id = v.override_id
              WHERE o.tenant_id = ?::uuid AND o.template_key = ? AND o.locale = ?
              ORDER BY v.version DESC LIMIT 1`,
            [tenantUuid, req.key, req.locale],
          );
        });
        if (rows.length === 0) {
          // No draft; use built-in
          title = null;
          body = `${template.name} (${template.description})`;
        } else {
          title = rows[0]!.title;
          body = rows[0]!.body;
        }
      }

      if (title !== null || body) {
        validateOverride(req.key, title, body);
      }

      const sample = SAMPLE_DATA[req.key] ?? {};
      const renderedTitle = title ? renderOverride(title, sample) : template.name;
      const renderedBody = body ? renderOverride(body, sample) : template.description;

      const channels: PreviewChannelWire[] = [];
      for (const ch of template.channels) {
        if (ch === "in_app" || ch === "push") {
          channels.push({ channel: ch, title: renderedTitle, body: renderedBody });
        } else if (ch === "email") {
          channels.push({ channel: ch, title: renderedTitle, body: renderedBody });
        }
      }

      return { channels };
    }),
);
