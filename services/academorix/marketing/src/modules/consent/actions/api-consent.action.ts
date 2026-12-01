import {
  CONSENT_SOURCES,
  effectiveConsent,
  isMarketingChannel,
  MARKETING_CHANNELS,
  type MarketingChannel,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { error } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { people } from "~encore/clients";

import {
  deliveryUpdated,
  inboundKeyword,
} from "../../../../../../platform/notifications/src/infra/topics";
import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotencyActor, idempotent } from "#lib/idempotency";
import { hitIp, retryAfterOf } from "#lib/rate-limit";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import {
  recordAudit,
  recordSystemAudit,
  rootPathOf,
} from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { academyName } from "../../campaigns/services/campaigns.service";
import { appendConsent, ledgerOf, type ConsentRecord } from "../services/consent.service";
import { gate } from "../../marketing/functions/gate.function";
import { getOrm } from "../../../database/orm";
import { readSettings } from "../../campaigns/services/settings.service";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { tid } from "../../campaigns/services/tenant-sql.service";
import type {
  ConsentChannelStateWire,
  ConsentLedgerPageWire,
  ConsentLedgerRowWire,
  MyConsentWire,
  PersonConsentViewWire,
} from "../../marketing/functions/wire.function";

/*
 * Consent (Requirement 6): staff capture (console household page / registration), the
 * recipient's own toggles (mobile), one-click unsubscribe links (public, token-addressed) and
 * opt-out keywords (notifications' signed webhooks → `inbound-keyword`). Every change is an
 * appended record with source, text version, actor and time (6.7) and reaches the next
 * evaluation at once (6.3).
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

function channelStates(recs: readonly ConsentRecord[]): ConsentChannelStateWire[] {
  return MARKETING_CHANNELS.map((channel) => {
    const latest = [...recs].reverse().find((r) => r.channel === channel) ?? null;
    return {
      channel,
      value: effectiveConsent(recs, channel),
      changedAt: latest?.at ?? null,
      textVersion: latest?.textVersion ?? null,
    };
  });
}

/** Whether a user is a Recipient here (guardian / adult athlete), with their CRM blocker. */
async function recipientInfo(
  userId: string,
  authData: AuthData,
): Promise<{ recipient: boolean; blocker: string | null }> {
  const r = await people.marketingRecipients(
    { scopeIds: [], teamIds: [], sportKeys: [], personas: [], userIds: [userId] },
    { authData },
  );
  const x = r.recipients[0];
  return { recipient: !!x, blocker: x?.marketingBlocker ?? null };
}

async function personView(
  em: EntityManager,
  a: Caller,
  userId: string,
): Promise<PersonConsentViewWire> {
  const ledger = (await ledgerOf(em, [userId])).get(userId) ?? [];
  const settings = await readSettings(em);
  const names = await namesOf([userId, ...ledger.map((r) => r.actorUserId)]);
  const info = await recipientInfo(userId, a);
  // Only guardians and adult athletes of this academy (another academy's person is not found).
  if (!info.recipient && ledger.length === 0)
    throw coded.notFound("marketing_person_not_found", "person not found");
  return {
    userId,
    name: names.get(userId) ?? "A family member",
    channels: channelStates(ledger),
    marketingBlocker: info.blocker,
    history: [...ledger].reverse().map((r) => ({
      id: r.id,
      channel: r.channel,
      value: r.value,
      source: r.source,
      textVersion: r.textVersion,
      // Link and keyword opt-outs have no member behind them.
      actorName: r.actorUserId ? (names.get(r.actorUserId) ?? "A member") : null,
      at: r.at,
    })),
    consentText: { version: settings.consentTextVersion, ...settings.consentText },
  };
}

const staffMayRead = (a: Caller) =>
  can(a, "marketing.view", null) || can(a, "registrations.review", null);
/**
 * Recording a person's marketing consent writes the academy's own consent ledger (a person has no
 * branch here): on the academy root, never from a branch grant (ACA-2649).
 */
const staffMayRecord = (a: Caller) =>
  can(a, "marketing.manage", academyRootOf(a)) || can(a, "registrations.review", academyRootOf(a));

const LEDGER_PAGE_MAX = 200;
const LEDGER_BATCH = 200;
const LEDGER_VALUES = ["opt_in", "opt_out", "pending_double_opt_in"];

interface LedgerRowSql {
  id: string;
  user_id: string;
  channel: string;
  value: string;
  source: string;
  text_version: string | null;
  actor_user_id: string | null;
  at: Date;
  at_cursor: string;
}

const CURSOR_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
const CURSOR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ListConsentRequest {
  channel?: Query<string>;
  value?: Query<string>;
  source?: Query<string>;
  search?: Query<string>;
  cursor?: Query<string>;
  limit?: Query<number>;
}

/**
 * `GET /marketing/consent` — the ledger across people, newest first (row R1-96). Recipients
 * only: a record whose person is not a guardian / adult athlete here (a minor's own login)
 * is dropped by people's recipient rule. No evidence text. Names are read per request.
 */
export const marketingConsentLedger = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/consent", sensitive: true },
  async (req: ListConsentRequest): Promise<ConsentLedgerPageWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      if (!staffMayRead(a))
        throw coded.permissionDenied(
          "marketing_missing_permission_marketing_view",
          "missing permission marketing.view",
        );
      const limit = Math.min(Math.max(Number(req.limit) || 50, 1), LEDGER_PAGE_MAX);
      if (req.channel && !isMarketingChannel(req.channel))
        throw coded.invalidArgument("marketing_unknown_channel", "unknown channel");
      if (req.value && !LEDGER_VALUES.includes(req.value))
        throw coded.invalidArgument("marketing_unknown_status", "unknown value");
      if (req.source && !(CONSENT_SOURCES as readonly string[]).includes(req.source))
        throw coded.invalidArgument("marketing_unknown_status", "unknown source");
      const search = (req.search ?? "").trim().toLowerCase();
      let after: [string, string] | null = null;
      if (req.cursor) {
        const [at, id] = Buffer.from(req.cursor, "base64url").toString().split("|");
        if (
          !at ||
          !id ||
          !CURSOR_TIME.test(at) ||
          Number.isNaN(Date.parse(at)) ||
          !CURSOR_ID.test(id)
        )
          throw coded.invalidArgument("marketing_bad_cursor", "bad cursor");
        after = [at, id];
      }
      return inTenant(a, async (em) => {
        const t = tid(em);
        const items: ConsentLedgerRowWire[] = [];
        let exhausted = false;
        // Scan in batches: rows of non-recipients (or not matching the name search) are skipped.
        scan: for (let round = 0; round < 10; round++) {
          const where: string[] = [];
          const args: unknown[] = [t];
          if (req.channel) {
            where.push("channel = ?");
            args.push(req.channel);
          }
          if (req.value) {
            where.push("value = ?");
            args.push(req.value);
          }
          if (req.source) {
            where.push("source = ?");
            args.push(req.source);
          }
          if (after) {
            where.push("(at, id) < (?::timestamptz, ?::uuid)");
            args.push(...after);
          }
          const rows = await em.execute<LedgerRowSql[]>(
            `SELECT id::text AS id, user_id::text AS user_id, channel, value, source, text_version,
                    actor_user_id::text AS actor_user_id, at,
                    to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_cursor
               FROM consent_records
              WHERE tenant_id = ?::uuid ${where.map((w) => "AND " + w).join(" ")}
              ORDER BY at DESC, id DESC LIMIT ?`,
            [...args, LEDGER_BATCH],
          );
          const userIds = [...new Set(rows.map((r) => toPublicId("user", r.user_id)))];
          const allowed = new Set<string>();
          for (let i = 0; i < userIds.length; i += 500) {
            const r = await people.marketingRecipients(
              {
                scopeIds: [],
                teamIds: [],
                sportKeys: [],
                personas: [],
                userIds: userIds.slice(i, i + 500),
              },
              { authData: a },
            );
            for (const x of r.recipients) allowed.add(x.userId);
          }
          const names = await namesOf([
            ...userIds,
            ...rows.map((r) => (r.actor_user_id ? toPublicId("user", r.actor_user_id) : null)),
          ]);
          for (const r of rows) {
            if (items.length >= limit) break scan;
            after = [r.at_cursor, r.id];
            const userId = toPublicId("user", r.user_id);
            if (!allowed.has(userId)) continue;
            const name = names.get(userId) ?? "A family member";
            if (search && !name.toLowerCase().includes(search)) continue;
            items.push({
              id: toPublicId("marketingConsent", r.id),
              userId,
              name,
              channel: r.channel,
              value: r.value,
              source: r.source,
              textVersion: r.text_version,
              actorName: r.actor_user_id
                ? (names.get(toPublicId("user", r.actor_user_id)) ?? "A member")
                : null,
              at: new Date(r.at).toISOString(),
            });
          }
          if (rows.length < LEDGER_BATCH) {
            exhausted = true;
            break;
          }
        }
        const nextCursor =
          !exhausted && after ? Buffer.from(`${after[0]}|${after[1]}`).toString("base64url") : null;
        return { items, nextCursor };
      });
    }),
);

/** `GET /marketing/consent/:userId` — a guardian / adult athlete's consent and history. */
export const personMarketingConsent = api(
  { expose: true, auth: true, method: "GET", path: "/marketing/consent/:userId", sensitive: true },
  async ({ userId }: { userId: string }): Promise<PersonConsentViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      if (!staffMayRead(a))
        throw coded.permissionDenied(
          "marketing_missing_permission_marketing_view",
          "missing permission marketing.view",
        );
      if (!userId.startsWith("usr_"))
        throw coded.notFound("marketing_person_not_found", "person not found");
      return inTenant(a, (em) => personView(em, a, userId));
    }),
);

interface ConsentCaptureWire extends Idem {
  userId: string;
  channels: string[];
  value: string;
  source: string;
  textVersion: string;
  evidence?: string | null;
}

/**
 * `POST /marketing/consent` — staff record a person's marketing OPT-OUT (a stop request made in
 * person or by phone). Recipients only — never a minor. ACA-2584 (CTO ruling, FIG-88): marketing
 * consent is never on paper and never given by staff, so an `opt_in` answers
 * `marketing_staff_cannot_record_opt_in`; the person opts in themselves (`PUT
 * /me/marketing-consent`, the confirmation link, the registration form's own tick). Recording a
 * withdrawal stays open to staff because honouring a stop request is never a consent.
 */
export const recordMarketingConsent = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/consent" },
  async (req: ConsentCaptureWire): Promise<PersonConsentViewWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      if (!staffMayRecord(a))
        throw coded.permissionDenied(
          "marketing_missing_permission_marketing_manage",
          "missing permission marketing.manage",
        );
      const channels = [...new Set(req.channels)].filter(isMarketingChannel);
      if (channels.length === 0)
        throw coded.invalidArgument(
          "marketing_pick_at_least_one_channel",
          "Pick at least one channel",
        );
      if (req.value !== "opt_in" && req.value !== "opt_out")
        throw coded.invalidArgument(
          "marketing_value_is_opt_in_or_opt_out",
          "value is opt_in or opt_out",
        );
      if (req.value === "opt_in")
        throw coded.permissionDenied(
          "marketing_staff_cannot_record_opt_in",
          "Staff can't record a marketing opt-in. The person opts in themselves; you can still record an opt-out they asked for.",
        );
      if (req.source !== "registration" && req.source !== "console_staff")
        throw coded.invalidArgument(
          "marketing_source_is_registration_or_console_staff",
          "source is registration or console_staff",
        );
      const evidence = req.evidence?.trim().slice(0, 200) || null;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordConsent",
          key: req.idempotencyKey,
        },
        async () => {
          if (!(await recipientInfo(req.userId, a)).recipient)
            throw coded.notFound("marketing_person_not_found", "person not found");
          return inTenant(a, async (em) => {
            const recs = await appendConsent(
              em,
              a.tenantID,
              a,
              channels.map((channel) => ({
                userId: req.userId,
                channel,
                value: "opt_out",
                source: req.source as "registration" | "console_staff",
                textVersion: req.textVersion,
                evidence,
              })),
            );
            await recordAudit(a, a.tenantID, {
              action: "marketing_consent.recorded",
              scopePath: rootOf(a),
              target: { type: "marketing_consent", id: recs[0]!.id, label: "Marketing consent" },
              changes: [
                { field: "userId", after: req.userId, class: "public" },
                { field: "channels", after: channels, class: "public" },
                { field: "value", after: req.value, class: "public" },
                { field: "source", after: req.source, class: "public" },
                { field: "textVersion", after: req.textVersion, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return personView(em, a, req.userId);
          });
        },
      );
    }),
);

async function myView(em: EntityManager, a: Caller): Promise<MyConsentWire> {
  const ledger = (await ledgerOf(em, [a.userID])).get(a.userID) ?? [];
  const settings = await readSettings(em);
  return {
    academyName: await academyName(a.tenantID),
    channels: channelStates(ledger),
    consentText: { version: settings.consentTextVersion, ...settings.consentText },
  };
}

/** `GET /me/marketing-consent` — the caller's own consent per channel with dates (6.6). */
export const myMarketingConsent = api(
  { expose: true, auth: true, method: "GET", path: "/me/marketing-consent", sensitive: true },
  async (): Promise<MyConsentWire> =>
    guard(async () => {
      const a = me();
      return inTenant(a, (em) => myView(em, a));
    }),
);

interface MyConsentInputWire extends Idem {
  channel: string;
  value: string;
  textVersion: string;
}

/** `PUT /me/marketing-consent` — the recipient's own toggle (mobile; source `mobile_self`). */
export const setMyMarketingConsent = api(
  { expose: true, auth: true, method: "PUT", path: "/me/marketing-consent" },
  async (req: MyConsentInputWire): Promise<MyConsentWire> =>
    guard(async () => {
      const a = me();
      if (!isMarketingChannel(req.channel))
        throw coded.invalidArgument("marketing_unknown_channel", "unknown channel");
      if (req.value !== "opt_in" && req.value !== "opt_out")
        throw coded.invalidArgument(
          "marketing_value_is_opt_in_or_opt_out",
          "value is opt_in or opt_out",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setMyConsent",
          key: req.idempotencyKey,
        },
        async () => {
          // Opting in is for Recipients only (a minor's own login can't opt in); opting out
          // is always allowed.
          if (req.value === "opt_in" && !(await recipientInfo(a.userID, a)).recipient)
            throw coded.failedPrecondition(
              "marketing_messages_go_to_guardians_and_adult",
              "Marketing messages go to guardians and adult athletes only",
            );
          return inTenant(a, async (em) => {
            const settings = await readSettings(em);
            if (req.value === "opt_in" && req.textVersion !== settings.consentTextVersion)
              throw coded.failedPrecondition(
                "marketing_consent_text_changed_reload_and_try",
                "The consent text changed — reload and try again",
              );
            const recs = await appendConsent(em, a.tenantID, a, [
              {
                userId: a.userID,
                channel: req.channel as MarketingChannel,
                value: req.value as "opt_in" | "opt_out",
                source: "mobile_self",
                textVersion: req.textVersion || null,
              },
            ]);
            await recordAudit(a, a.tenantID, {
              action: "marketing_consent.recorded",
              scopePath: rootOf(a),
              target: { type: "marketing_consent", id: recs[0]!.id, label: "Marketing consent" },
              changes: [
                { field: "channel", after: req.channel, class: "public" },
                { field: "value", after: req.value, class: "public" },
                { field: "source", after: "mobile_self", class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return myView(em, a);
          });
        },
      );
    }),
);

// --- one-click unsubscribe (public) --------------------------------------------------------------

const UNSUBSCRIBE_LIMIT = { bucket: "unsubscribe", max: 30, windowMs: 600_000 };

/** Opt the token's recipient out of that channel (idempotent). Exported for tests. */
export async function unsubscribeByToken(token: string): Promise<"done" | "unknown"> {
  const dot = token.indexOf(".");
  const tenantId = dot > 0 ? token.slice(0, dot) : "";
  try {
    fromPublicId("tenant", tenantId);
  } catch {
    return "unknown";
  }
  const hash = sha256Hex(token);
  const orm = await getOrm();
  const out = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<
      {
        id: string;
        user_id: string;
        channel: string;
        unsubscribed_at: Date | null;
        campaign_id: string;
      }[]
    >(
      `SELECT id::text AS id, user_id::text AS user_id, channel, unsubscribed_at, campaign_id::text AS campaign_id
         FROM sends WHERE unsubscribe_hash = ? AND tenant_id = ?::uuid LIMIT 1`,
      [hash, tid(em)],
    );
    const s = rows[0];
    if (!s) return null;
    if (s.unsubscribed_at) return { done: true as const, audit: null };
    const userId = toPublicId("user", s.user_id);
    const recs = await appendConsent(em, tenantId, null, [
      {
        userId,
        channel: s.channel as MarketingChannel,
        value: "opt_out",
        source: "link",
        textVersion: null,
        evidence: `campaign ${toPublicId("campaign", s.campaign_id)}`,
      },
    ]);
    await em.execute(
      `UPDATE sends SET unsubscribed_at = now(), updated_at = now()
        WHERE id = ? AND tenant_id = ?::uuid`,
      [s.id, tid(em)],
    );
    return {
      done: true as const,
      audit: { id: recs[0]!.id, channel: s.channel, root: await rootPathOf(em) },
    };
  });
  if (!out) return "unknown";
  if (out.audit)
    await recordSystemAudit(
      tenantId,
      {
        action: "marketing_consent.recorded",
        target: { type: "marketing_consent", id: out.audit.id, label: "Unsubscribe link" },
        changes: [
          { field: "value", after: "opt_out", class: "public" },
          { field: "source", after: "link", class: "public" },
          { field: "channel", after: out.audit.channel, class: "public" },
        ],
      },
      out.audit.root,
    );
  return "done";
}

const page = (title: string, body: string, form: string | null) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#1f2328;background:#fff}
@media (prefers-color-scheme:dark){body{color:#e6edf3;background:#0d1117}}
button{font:inherit;padding:.6rem 1.2rem;border-radius:.5rem;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}</style>
</head><body><h1>${title}</h1><p>${body}</p>${form ?? ""}</body></html>`;

/**
 * `GET|POST /marketing/unsubscribe/:token` — PUBLIC (the link in every marketing email, and the
 * `List-Unsubscribe` one-click POST, RFC 8058). GET only shows a confirmation button (link
 * scanners must not unsubscribe anyone); POST appends the opt-out. The token is random, stored
 * hashed, and addresses one send; nothing about the person is shown. Rate-limited per IP.
 */
export const unsubscribe = api.raw(
  {
    expose: true,
    auth: false,
    method: "*",
    path: "/marketing/unsubscribe/:token",
    sensitive: true,
  },
  async (req, resp) => {
    const token = decodeURIComponent((req.url ?? "").split("?")[0]!.split("/").pop() ?? "");
    resp.setHeader("cache-control", "no-store");
    try {
      await hitIp(sendLimits, UNSUBSCRIBE_LIMIT);
    } catch (e) {
      resp.statusCode = 429;
      resp.setHeader("Retry-After", String(retryAfterOf(e) ?? 60));
      resp.setHeader("content-type", "text/html; charset=utf-8");
      resp.end(page("Try again later", "Too many requests from this network.", null));
      return;
    }
    if (req.method === "GET") {
      resp.statusCode = 200;
      resp.setHeader("content-type", "text/html; charset=utf-8");
      resp.end(
        page(
          "Unsubscribe / إلغاء الاشتراك",
          "Stop marketing emails from this academy? Service messages about your family continue. — إيقاف الرسائل التسويقية من هذه الأكاديمية؟",
          `<form method="post"><button type="submit">Unsubscribe · إلغاء الاشتراك</button></form>`,
        ),
      );
      return;
    }
    if (req.method !== "POST") {
      resp.statusCode = 405;
      resp.end();
      return;
    }
    let result: "done" | "unknown" = "unknown";
    try {
      result = await unsubscribeByToken(token);
    } catch (e) {
      error("unsubscribe failed", { error: e instanceof Error ? e.message : "unknown" });
      resp.statusCode = 500;
      resp.setHeader("content-type", "text/html; charset=utf-8");
      resp.end(page("Something went wrong", "Please try the link again in a minute.", null));
      return;
    }
    resp.statusCode = result === "done" ? 200 : 404;
    resp.setHeader("content-type", "text/html; charset=utf-8");
    resp.end(
      result === "done"
        ? page(
            "You're unsubscribed / تم إلغاء الاشتراك",
            "You won't get marketing emails from this academy any more. — لن تصلك رسائل تسويقية من هذه الأكاديمية بعد الآن.",
            null,
          )
        : page("Link not recognised", "This unsubscribe link is not valid.", null),
    );
  },
);

// --- events from notifications -------------------------------------------------------------------

const STATUS_ORDER: Record<string, number> = {
  queued: 0,
  handed: 1,
  skipped: 2,
  sent: 2,
  failed: 3,
  bounced: 3,
  delivered: 4,
};

/** Delivery results → sends (5.1); SMS provider facts for metering (8.4 groundwork). */
export const _deliveries = new Subscription(deliveryUpdated, "marketing-delivery-updated", {
  handler: async (msg) => {
    if (!msg.sendId.startsWith("msd_")) return;
    const orm = await getOrm();
    await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      const id = fromPublicId("marketingSend", msg.sendId);
      const t = tid(em);
      const rows = await em.execute<{ status: string }[]>(
        `SELECT status FROM sends WHERE id = ? AND tenant_id = ?::uuid`,
        [id, t],
      );
      const cur = rows[0];
      if (!cur) return;
      const at = msg.occurredAt;
      if (msg.status === "opened" || msg.status === "clicked") {
        const col = msg.status === "opened" ? "opened_at" : "clicked_at";
        await em.execute(
          `UPDATE sends SET ${col} = COALESCE(${col}, ?::timestamptz), updated_at = now()
            WHERE id = ? AND tenant_id = ?::uuid`,
          [at, id, t],
        );
        return;
      }
      // Status only moves forward (a late "sent" never overwrites "delivered").
      const next =
        (STATUS_ORDER[msg.status] ?? 0) > (STATUS_ORDER[cur.status] ?? 0) ? msg.status : cur.status;
      await em.execute(
        `UPDATE sends SET status = ?, reason = COALESCE(?, reason),
                provider = COALESCE(?, provider), account_model = COALESCE(?, account_model),
                units = COALESCE(?, units),
                sent_at = CASE WHEN ? THEN COALESCE(sent_at, ?::timestamptz) ELSE sent_at END,
                delivered_at = CASE WHEN ? THEN COALESCE(delivered_at, ?::timestamptz) ELSE delivered_at END,
                updated_at = now()
          WHERE id = ? AND tenant_id = ?::uuid`,
        [
          next,
          msg.status === "failed" || msg.status === "bounced" || msg.status === "skipped"
            ? (msg.error ?? msg.status).slice(0, 80)
            : null,
          msg.provider,
          msg.accountModel,
          msg.units,
          msg.status === "sent" || msg.status === "delivered",
          at,
          msg.status === "delivered",
          at,
          id,
          t,
        ],
      );
    });
  },
});

/**
 * Inbound STOP / إيقاف → an SMS opt-out (`keyword`) within the minute (6.3, 6.4); a Resend spam
 * complaint on a marketing email → an email opt-out (evidence `complaint`).
 */
export const _keywords = new Subscription(inboundKeyword, "marketing-inbound-keyword", {
  handler: async (msg) => {
    const orm = await getOrm();
    const out = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      const recs = await appendConsent(em, msg.tenantId, null, [
        {
          userId: msg.recipientUserId,
          channel: msg.channel,
          value: "opt_out",
          source: "keyword",
          textVersion: null,
          evidence: msg.keyword.slice(0, 20),
        },
      ]);
      await em.execute(
        `UPDATE sends SET unsubscribed_at = COALESCE(unsubscribed_at, now()), updated_at = now()
          WHERE tenant_id = ?::uuid
            AND id = (SELECT id FROM sends
                       WHERE tenant_id = ?::uuid AND user_id = ? AND channel = ? AND sent_at IS NOT NULL
                       ORDER BY sent_at DESC LIMIT 1)`,
        [tid(em), tid(em), fromPublicId("user", msg.recipientUserId), msg.channel],
      );
      return { id: recs[0]!.id, root: await rootPathOf(em) };
    });
    await recordSystemAudit(
      msg.tenantId,
      {
        action: "marketing_consent.recorded",
        target: {
          type: "marketing_consent",
          id: out.id,
          label: msg.channel === "email" ? "Email spam complaint" : "SMS opt-out keyword",
        },
        changes: [
          { field: "value", after: "opt_out", class: "public" },
          { field: "source", after: "keyword", class: "public" },
        ],
        dedupeKey: `keyword:${msg.dedupeKey}`,
      },
      out.root,
    );
  },
});
