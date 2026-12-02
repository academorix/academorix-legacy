import { fromPublicId, toPublicId, uuidv7, withGlobal, withTenant } from "@academorix/db";
import {
  APP_REQUEST_RETENTION_DAYS,
  appRequestReference,
  appsStoreOpen,
  checkAppRequest,
  type AppRequest,
} from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import type { MaxLen } from "encore.dev/validate";
import { notifications } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { alertOnLastAttempt } from "../../../../../service-kit/account-erased-retry";
import { caller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import {
  clientIp,
  hit,
  limitNetworkOf,
  skipIp,
  type RateLimitRule,
} from "../../../../../service-kit/rate-limit";
import { isProductionEnv } from "../../../../../service-kit/stripe-mode";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { idempotencyStore } from "../../../infra/cache";
import { appRequestLimits } from "./limits";
import { getOrm } from "../../../database/orm";
import { refuseInsideSession } from "../functions/policy.function";
import { supportSettings } from "../../support_chat/services/settings-read.service";
import { withPrivileged } from "../services/store.service";

/*
 * Request an app the Apps store does not list (ACA-2607; board AppsStoreRequest, F5 option 1;
 * apps/academorix/docs/src/internal/standards/ui.md "Request an app"). It replaces the store's old email to hello@: the request
 * is kept here and mailed to the support mailbox, with the requester's email as the reply-to.
 *
 *   POST /public/support/app-requests   a signed-out visitor: which tool, what it should do, their
 *                                       email. Never tied to a session, even when one is sent.
 *   POST /support/app-requests          a signed-in member: the same words; the user and, unless
 *                                       they removed it (`withAcademy: false`), the academy come
 *                                       from AuthData (the session), never from the request.
 *
 * Threat model (HIGH, tenant isolation): a client can name no tenant, user or academy (the request
 * types have no such field and the rule keeps five fields only); a member's academy is the session's
 * active one (`AuthData.tenantID`, set by switchTenant after a membership check). The table is RLS
 * ENABLE + FORCE: an academy's requests answer only inside that academy, a request without one
 * answers to no tenant, and a read without a tenant set sees nothing (fail closed). The only
 * cross-academy readers are the team mail retry and the retention sweep (`withPrivileged`). Abuse:
 * per network, per email, per member, per academy and overall sliding limits; the public path fails
 * closed while the counters are down (it mails the team), and a filled honeypot is accepted and
 * dropped. The email becomes a reply-to header only after the shared rule refused any line break.
 * Production answers `not_found` while the Apps store is closed there (`appsStoreOpen`).
 *
 * PII (AGENTS.md): the email is kept only to answer: every row is deleted 90 days after it was sent
 * (`support-app-request-retention`), an erased account's rows go with it, and an erased academy's
 * with the academy. Logs carry the reference and counts, never the email or the words. No child
 * data is asked; analytics never see a request.
 */

/** The limits (sliding windows of an hour). Exported for the tests. */
export const APP_REQUEST_RULES = {
  /** Per network (an IPv6 client is its /64): a visitor or a member. */
  network: { bucket: "app-request-ip", max: 5, windowMs: 3_600_000, sliding: true },
  /** Per email to answer: one inbox is not flooded from many networks. */
  email: { bucket: "app-request-email", max: 3, windowMs: 3_600_000, sliding: true },
  /** Per signed-in member. */
  member: { bucket: "app-request-user", max: 5, windowMs: 3_600_000, sliding: true },
  /** Per academy, across its members. */
  academy: { bucket: "app-request-tenant", max: 20, windowMs: 3_600_000, sliding: true },
  /** Everyone together: the team inbox's ceiling. */
  all: { bucket: "app-request-all", max: 200, windowMs: 3_600_000, sliding: true },
} satisfies Record<string, RateLimitRule>;

/** Mail attempts before a request waits for a person (the row stays until its retention ends). */
const MAX_MAIL_ATTEMPTS = 12;
const RETRY_BATCH = 50;
const DAY_MS = 86_400_000;

/** The words a request carries as they arrive (bounded; `checkAppRequest` decides). */
export interface AppRequestWords {
  tool: string & MaxLen<400>;
  purpose: string & MaxLen<4000>;
  email: string & MaxLen<320>;
  /** "search" (an empty search) or "store" (the header, the footer, the slab). */
  source: string & MaxLen<16>;
  /** The page's language: "en", "ar" or "ru". */
  locale: string & MaxLen<8>;
}

export interface PublicAppRequestBody extends AppRequestWords {
  /** Honeypot: people never fill it. A filled one is accepted and dropped. */
  website?: string & MaxLen<400>;
}

export interface MemberAppRequestBody extends AppRequestWords {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Attach the session's academy (the dialog's academy row); false when the member removed it. */
  withAcademy: boolean;
}

export interface AppRequestReceipt {
  /** "AR-…": what the sender may quote when they write to us. */
  reference: string;
}

/** Who a request belongs to: the session's user and academy, or nobody (signed out). */
export interface AppRequestOwner {
  /** `ten_…` of the session's academy, or null. */
  tenantId: string | null;
  /** `usr_…` of the member, or null. */
  userId: string | null;
}

/**
 * Pure: the owner of a member's request. Only AuthData decides: the session's user, and its active
 * academy when the member kept it. Nothing the client sent can name either.
 */
export function memberOwner(
  a: Pick<AuthData, "userID" | "tenantID">,
  withAcademy: boolean,
): AppRequestOwner {
  return { tenantId: withAcademy && a.tenantID ? a.tenantID : null, userId: a.userID };
}

/** The signed-out owner: nobody, whatever the request or the connection carried. */
export const PUBLIC_OWNER: AppRequestOwner = { tenantId: null, userId: null };

/** The store is closed in production until the owner opens it: the endpoints are not there. */
export function assertAppRequestsOpen(production: boolean = isProductionEnv()): void {
  if (!appsStoreOpen(production)) throw coded.notFound("support_app_requests_closed", "not found");
}

/** The request after the shared rule, or `invalid_argument` naming the fields. */
export function cleanedRequest(words: AppRequestWords): AppRequest {
  const check = checkAppRequest(words);
  if (!check.ok)
    throw coded.invalidArgument(
      "support_app_request_invalid",
      `check these fields: ${check.problems.join(", ")}`,
    );
  return check.request;
}

/**
 * Count one request against every limit that applies, before anything is stored. A member is
 * counted per member and per academy; everyone per network (skipped for the address-less calls of
 * `encore test`), per email and overall. `failClosed`: refuse while the counters are down.
 */
export async function meterAppRequest(
  m: { ip: string; email: string; owner: AppRequestOwner },
  failClosed: boolean,
  now = Date.now(),
): Promise<void> {
  if (m.owner.userId) await hit(appRequestLimits, APP_REQUEST_RULES.member, m.owner.userId, now);
  if (m.owner.tenantId)
    await hit(appRequestLimits, APP_REQUEST_RULES.academy, m.owner.tenantId, now);
  if (!skipIp(m.ip))
    await hit(appRequestLimits, APP_REQUEST_RULES.network, limitNetworkOf(m.ip), now, failClosed);
  await hit(appRequestLimits, APP_REQUEST_RULES.email, m.email, now, failClosed);
  await hit(appRequestLimits, APP_REQUEST_RULES.all, "all", now, failClosed);
}

/** One stored request, as the mail and the sweeps read it. */
interface AppRequestRow {
  id: string;
  tenant_id: string | null;
  user_id: string | null;
  tool: string;
  purpose: string;
  reply_to: string;
  source: string;
  locale: string;
  attempts: number;
}

const INSERT = `INSERT INTO app_requests
  (id, tenant_id, user_id, tool, purpose, reply_to, source, locale, created_at, next_attempt_at)
  VALUES (?::uuid, ?::uuid, ?::uuid, ?, ?, ?, ?, ?, now(), now())`;

/**
 * Store one request. An academy's request is written inside that academy (`withTenant`, RLS WITH
 * CHECK on app.tenant_id); one without an academy with no tenant set (the unattached insert policy).
 */
export async function storeAppRequest(
  owner: AppRequestOwner,
  request: AppRequest,
): Promise<AppRequestRow> {
  const id = uuidv7();
  const tenantUuid = owner.tenantId ? fromPublicId("tenant", owner.tenantId) : null;
  const userUuid = owner.userId ? fromPublicId("user", owner.userId) : null;
  const params = [
    id,
    tenantUuid,
    userUuid,
    request.tool,
    request.purpose,
    request.email,
    request.source,
    request.locale,
  ];
  const orm = await getOrm();
  if (owner.tenantId) {
    await withTenant(orm, { tenantID: owner.tenantId }, (em) => em.execute(INSERT, params, "run"));
  } else {
    await withGlobal(orm, (em) => em.execute(INSERT, params, "run"));
  }
  return {
    id,
    tenant_id: owner.tenantId,
    user_id: owner.userId,
    tool: request.tool,
    purpose: request.purpose,
    reply_to: request.email,
    source: request.source,
    locale: request.locale,
    attempts: 0,
  };
}

const SOURCE_WORDS: Record<string, string> = {
  search: "an empty search in the Apps store",
  store: "the Apps store",
};

/** Pure: the team's email for one request (plain words; the reply goes to the requester). */
export function teamMail(row: AppRequestRow): { subject: string; text: string; html: string } {
  const reference = appRequestReference(row.id);
  const academy = row.tenant_id
    ? `${row.tenant_id} (from the member's session)`
    : row.user_id
      ? "none (the member removed it)"
      : "none (signed out)";
  const lines = [
    `App request ${reference}`,
    `Tool: ${row.tool}`,
    `From: ${SOURCE_WORDS[row.source] ?? row.source}`,
    `Academy: ${academy}`,
    `Member: ${row.user_id ?? "none (signed out)"}`,
    `Language: ${row.locale}`,
    `Reply to: ${row.reply_to}`,
    "",
    "What it should do:",
    row.purpose,
    "",
    `Kept ${APP_REQUEST_RETENTION_DAYS} days, only to answer this request.`,
  ];
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return {
    subject: `App request ${reference}: ${row.tool}`,
    text: lines.join("\n"),
    html: lines.map((l) => (l ? `<p>${esc(l)}</p>` : "")).join(""),
  };
}

/**
 * One attempt to mail the support mailbox. Sent: `mailed_at` is set. Otherwise the next try waits
 * 5, 10, 20 … minutes (at most 6 hours). Never throws; logs the reference and the status only.
 */
export async function mailAppRequest(row: AppRequestRow): Promise<boolean> {
  const reference = appRequestReference(row.id);
  let status = "failed";
  try {
    const { mailbox } = await supportSettings(null);
    const mail = teamMail(row);
    status = (
      await notifications.sendTransactionalEmail({
        to: mailbox,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        replyTo: row.reply_to,
        idempotencyKey: `support-app-request:${row.id}`,
      })
    ).status;
  } catch (e) {
    warn("support: app request mail threw", {
      reference,
      error: e instanceof Error ? e.name : "error",
    });
  }
  const attempts = row.attempts + 1;
  const delayMin = Math.min(5 * 2 ** (attempts - 1), 360);
  await withPrivileged((em) =>
    status === "sent"
      ? em.execute(
          `UPDATE app_requests SET mailed_at = now(), attempts = ? WHERE id = ?::uuid`,
          [attempts, row.id],
          "run",
        )
      : em.execute(
          `UPDATE app_requests SET attempts = ?, next_attempt_at = now() + (? * interval '1 minute')
            WHERE id = ?::uuid`,
          [attempts, delayMin, row.id],
          "run",
        ),
  );
  if (status === "sent") info("support: app request mailed", { reference });
  else warn("support: app request not mailed yet", { reference, attempts, status });
  return status === "sent";
}

/** Store, then mail at once (best effort: the retry job keeps trying). */
async function receive(owner: AppRequestOwner, request: AppRequest): Promise<AppRequestReceipt> {
  const row = await storeAppRequest(owner, request);
  try {
    await mailAppRequest(row);
  } catch (e) {
    warn("support: app request mail not recorded", {
      reference: appRequestReference(row.id),
      error: e instanceof Error ? e.name : "error",
    });
  }
  info("support: app request received", {
    reference: appRequestReference(row.id),
    member: owner.userId !== null,
    academy: owner.tenantId !== null,
    source: request.source,
  });
  return { reference: appRequestReference(row.id) };
}

/** A signed-out visitor's request: never tied to a session, even when the call carries one. */
export const requestAppPublic = api(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "POST",
    path: "/public/support/app-requests",
  },
  async (req: PublicAppRequestBody): Promise<AppRequestReceipt> =>
    guard(async () => {
      assertAppRequestsOpen();
      const request = cleanedRequest(req);
      // The honeypot: a bot's request looks accepted and goes nowhere (no row, no mail).
      if (req.website && req.website.trim() !== "")
        return { reference: appRequestReference(uuidv7()) };
      await meterAppRequest({ ip: clientIp(), email: request.email, owner: PUBLIC_OWNER }, true);
      return receive(PUBLIC_OWNER, request);
    }),
);

/** A signed-in member's request: their user and (unless removed) their session's academy. */
export const requestApp = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/support/app-requests" },
  async (req: MemberAppRequestBody): Promise<AppRequestReceipt> =>
    guard(async () => {
      const a = caller();
      refuseInsideSession(a);
      assertAppRequestsOpen();
      const request = cleanedRequest(req);
      const owner = memberOwner(a, req.withAcademy);
      return idempotent(
        idempotencyStore,
        {
          tenant: owner.tenantId,
          actor: idempotencyActor(a),
          op: `requestApp:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          await meterAppRequest({ ip: clientIp(), email: request.email, owner }, false);
          return receive(owner, request);
        },
      );
    }),
);

/** Cron (jobs.ts, every 15 minutes): mail the requests the team inbox does not have yet. */
export const appRequestMailRetry = api(
  { expose: false, method: "POST", path: "/internal/support/app-requests/mail-retry" },
  async (): Promise<{ mailed: number; waiting: number }> =>
    guard(async () => {
      // Across academies (and the requests with none): the migration-bypass clause.
      const rows = await withPrivileged((em) =>
        em.execute<AppRequestRow[]>(
          `SELECT id, tenant_id, user_id, tool, purpose, reply_to, source, locale, attempts
             FROM app_requests
            WHERE mailed_at IS NULL AND next_attempt_at <= now() AND attempts < ?
            ORDER BY next_attempt_at LIMIT ?`,
          [MAX_MAIL_ATTEMPTS, RETRY_BATCH],
        ),
      );
      let mailed = 0;
      for (const r of rows) {
        const row: AppRequestRow = {
          ...r,
          tenant_id: r.tenant_id ? toPublicId("tenant", r.tenant_id) : null,
          user_id: r.user_id ? toPublicId("user", r.user_id) : null,
          attempts: Number(r.attempts),
        };
        if (await mailAppRequest(row)) mailed += 1;
      }
      if (rows.length) info("support: app request mail retry", { mailed, tried: rows.length });
      return { mailed, waiting: rows.length - mailed };
    }),
);

/** Cron (jobs.ts, daily): every request is deleted 90 days after it was sent. Counts only. */
export const appRequestRetention = api(
  { expose: false, method: "POST", path: "/internal/support/app-requests/retention" },
  async (): Promise<{ deleted: number }> =>
    guard(async () => {
      const cutoff = new Date(Date.now() - APP_REQUEST_RETENTION_DAYS * DAY_MS).toISOString();
      const deleted = await withPrivileged(async (em) => {
        const r = await em.execute<{ n: string }[]>(
          `WITH d AS (DELETE FROM app_requests WHERE created_at < ?::timestamptz RETURNING 1)
           SELECT count(*) AS n FROM d`,
          [cutoff],
        );
        return Number(r[0]?.n ?? 0);
      });
      if (deleted) info("support: app requests past retention removed", { deleted });
      return { deleted };
    }),
);

/** An erased account takes its requests (and the emails in them) with it. Counts only. */
export async function onAccountErasedAppRequests(
  msg: AccountErasedV1,
): Promise<{ deleted: number }> {
  if (msg.version !== 1) return { deleted: 0 };
  const u = fromPublicId("user", msg.userId);
  const deleted = await withPrivileged(async (em) => {
    const r = await em.execute<{ n: string }[]>(
      `WITH d AS (DELETE FROM app_requests WHERE user_id = ?::uuid RETURNING 1)
       SELECT count(*) AS n FROM d`,
      [u],
    );
    return Number(r[0]?.n ?? 0);
  });
  if (deleted) info("support: an erased member's app requests removed", { deleted });
  return { deleted };
}

export const _appRequestsAccountErased = new Subscription(
  accountErased,
  "support-app-requests-account-erased",
  {
    handler: async (msg) => {
      await alertOnLastAttempt("support-app-requests-account-erased", msg.userId, () =>
        onAccountErasedAppRequests(msg),
      );
    },
    // ACCOUNT_ERASED_RETRY (service-kit/account-erased-policy.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);
