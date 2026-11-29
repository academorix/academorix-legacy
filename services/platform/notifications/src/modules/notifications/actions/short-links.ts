import { randomInt } from "node:crypto";

import {
  isAllowedShortTarget,
  isShortCode,
  isShortLinkChannel,
  parseIsoDateTime,
  SECURE_SHORT_CODE_LENGTH,
  SHORT_CODE_LENGTH,
  scanDay,
  shortLinkStatus,
  type ShortLinkChannel,
} from "@academorix/domain";
import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { error } from "encore.dev/log";

import { requirePermission, tenantCaller } from "../../../../../../lib/authz";
import { envConfig, shortLinkUrl } from "../../../../../../lib/env-config";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { hitIp } from "../../../../../../lib/rate-limit";
import { goLimits, idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";

/*
 * Short links on go.academorix.com (row 20.21, extends 11.7): SMS, WhatsApp, push and QR only —
 * email keeps full branded links (owner decision). Targets are Academorix hosts only, so the
 * short host can never become an open redirect. A scan records a (code, UTC day) count and
 * nothing else.
 *
 *   GET  /go/:code                               PUBLIC — 302 to the target; 410 expired/revoked
 *   POST /notifications/short-links              marketing.manage — a link for a QR / message
 *   PUT  /notifications/short-links/:code/revoke marketing.manage — idempotent
 *
 * `<shortLinkOrigin>/<code>` reaches `GET /go/<code>` through a Cloudflare rewrite (owner set-up);
 * without an origin the API host's `/go/` path is the short host. Marketing's links share the
 * origin under `/l/<code>` (#15: one domain for every public link).
 *
 * One link rule (ACA-2146, ui.md 5g.16): only a public QR link counts its scans. A link in a
 * message to a person (SMS, WhatsApp, push) or a secure code (its target holds an invite, pay or
 * sign token) is never tracked: it redirects and records nothing. Every resolve is rate-limited
 * per IP, so neither kind of code can be walked.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const newCode = (length: number) => Array.from({ length }, () => ALPHABET[randomInt(62)]).join("");

/** Where a code is served: the one short-link origin (#15), `https://go.academorix.com/<code>`. */
export const shortUrl = (code: string): string => shortLinkUrl(envConfig(), code);

const allowedTarget = (url: string) => isAllowedShortTarget(url, envConfig().passkeyRpId);

/** Inside withTenant: store a new short link and return its public URL. */
export async function shorten(
  em: EntityManager,
  input: {
    target: string;
    channel: ShortLinkChannel;
    expiresAt: Date | null;
    /** #15: the target carries a secret (pay / invite / sign token) — a ~131-bit code. */
    secure?: boolean;
  },
): Promise<string> {
  if (!allowedTarget(input.target))
    throw coded.invalidArgument(
      "notifications_that_address_cannot_be_shortened",
      "That address can't be shortened",
    );
  for (let i = 0; i < 3; i++) {
    const code = newCode(input.secure ? SECURE_SHORT_CODE_LENGTH : SHORT_CODE_LENGTH);
    const rows = await em.execute<{ code: string }[]>(
      `INSERT INTO short_links (code, tenant_id, target, channel, created_at, expires_at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, now(), ?)
       ON CONFLICT (code) DO NOTHING RETURNING code`,
      [code, input.target, input.channel, input.expiresAt],
    );
    if (rows.length) return shortUrl(code);
  }
  throw APIError.unavailable("Try again");
}

/** How long a link sent in a message stays live. */
export const MESSAGE_LINK_DAYS = 30;

/**
 * The single cross-academy read: which academy owns a code. It sets the bypass clause for one
 * transaction and reads only `tenant_id`; the redirect itself runs in that tenant's context.
 */
async function tenantOfCode(code: string): Promise<string | null> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>("SELECT tenant_id FROM short_links WHERE code = ?", [
      code,
    ]);
  });
  return rows[0] ? toPublicId("tenant", rows[0].tenant_id) : null;
}

/**
 * ACA-2146: whether a resolve counts a scan. Only a public QR code (a poster, a flyer) does; a
 * personal message link or a secure code is never tracked.
 */
export const countsScans = (code: string, channel: string): boolean =>
  channel === "qr" && code.length !== SECURE_SHORT_CODE_LENGTH;

/** Per resolving IP: generous for a poster in a busy reception, tight enough to stop walking codes. */
const RESOLVE_LIMIT = { bucket: "go-ip", max: 60, windowMs: 60_000 };

export type Resolution = { status: 302; location: string } | { status: 404 | 410; location: null };

/**
 * What `GET /go/:code` answers; an active hit on a public QR code bumps today's scan count
 * (`countsScans`; exported for tests).
 */
export async function resolveShortLink(code: string, now: Date): Promise<Resolution> {
  const gone = { status: 404, location: null } as const;
  if (!isShortCode(code)) return gone;
  const tenantID = await tenantOfCode(code);
  if (!tenantID) return gone;
  return withTenant(await getOrm(), { tenantID }, async (em) => {
    const [row] = await em.execute<
      { target: string; channel: string; expires_at: Date | null; revoked_at: Date | null }[]
    >("SELECT target, channel, expires_at, revoked_at FROM short_links WHERE code = ?", [code]);
    if (!row) return gone;
    const status = shortLinkStatus({ expiresAt: row.expires_at, revokedAt: row.revoked_at }, now);
    if (status !== "active") return { status: 410, location: null } as const;
    // Defence in depth: a row written before an allow-list change must not redirect off-site.
    if (!allowedTarget(row.target)) return gone;
    if (!countsScans(code, row.channel)) return { status: 302, location: row.target } as const;
    await em.execute(
      `INSERT INTO short_link_scans (tenant_id, code, day, scans)
       VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 1)
       ON CONFLICT (code, day) DO UPDATE SET scans = short_link_scans.scans + 1`,
      [code, scanDay(now)],
    );
    return { status: 302, location: row.target } as const;
  });
}

const GONE_TEXT: Record<404 | 410, string> = {
  404: "This link doesn't exist.\nهذا الرابط غير موجود.\nЭта ссылка не существует.",
  410: "This link has expired.\nانتهت صلاحية هذا الرابط.\nСрок действия этой ссылки истёк.",
};

const TOO_MANY_TEXT =
  "Too many requests. Try again in a minute.\nطلبات كثيرة جدًا. حاول مرة أخرى بعد دقيقة.\nСлишком много запросов. Повторите через минуту.";

/** `GET /go/:code` — PUBLIC by design (people tap it in SMS / WhatsApp or scan it). */
export const goRedirect = api.raw(
  { expose: true, auth: false, method: "GET", path: "/go/:code" },
  async (req, resp) => {
    try {
      await hitIp(goLimits, RESOLVE_LIMIT);
    } catch {
      resp.statusCode = 429;
      resp.setHeader("cache-control", "no-store");
      resp.setHeader("content-type", "text/plain; charset=utf-8");
      resp.end(TOO_MANY_TEXT);
      return;
    }
    let r: Resolution;
    try {
      const path = (req.url ?? "").split("?")[0] ?? "";
      r = await resolveShortLink(decodeURIComponent(path.split("/").pop() ?? ""), new Date());
    } catch (e) {
      error("short link resolve failed", { error: e instanceof Error ? e.message : "unknown" });
      resp.statusCode = 503;
      resp.end();
      return;
    }
    resp.setHeader("cache-control", "no-store");
    resp.setHeader("referrer-policy", "no-referrer");
    resp.setHeader("x-robots-tag", "noindex");
    if (r.status === 302) {
      resp.statusCode = 302;
      resp.setHeader("location", r.location);
      resp.end();
      return;
    }
    resp.statusCode = r.status;
    resp.setHeader("content-type", "text/plain; charset=utf-8");
    resp.end(GONE_TEXT[r.status]);
  },
);

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface CreateShortLinkRequest extends Idem {
  /** An http(s) URL on an Academorix host. */
  target: string;
  /** sms | whatsapp | push | qr — never email. */
  channel: string;
  /** ISO date-time; omitted = never expires. */
  expiresAt?: string;
}

export interface ShortLinkWire {
  url: string;
  expiresAt: string | null;
}

/** `POST /notifications/short-links` — a short link (e.g. for a printed QR). */
export const createShortLink = api(
  { expose: true, auth: true, method: "POST", path: "/notifications/short-links" },
  async (req: CreateShortLinkRequest): Promise<ShortLinkWire> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "marketing.manage", null);
      if (!isShortLinkChannel(req.channel))
        throw coded.invalidArgument(
          "notifications_short_links_are_for_sms_whatsapp",
          "Short links are for SMS, WhatsApp, push or QR",
        );
      const expiresAt = req.expiresAt
        ? new Date(parseIsoDateTime(req.expiresAt, "expiresAt"))
        : null;
      if (expiresAt && expiresAt.getTime() <= Date.now())
        throw coded.invalidArgument(
          "notifications_pick_expiry_in_future",
          "Pick an expiry in the future",
        );
      const channel = req.channel;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createShortLink",
          key: req.idempotencyKey,
        },
        async () => {
          const url = await withTenant(await getOrm(), a, (em) =>
            shorten(em, { target: req.target, channel, expiresAt }),
          );
          return { url, expiresAt: expiresAt?.toISOString() ?? null };
        },
      );
    }),
);

/** `PUT /notifications/short-links/:code/revoke` — stops a link; a second call is a no-op. */
export const revokeShortLink = api(
  { expose: true, auth: true, method: "PUT", path: "/notifications/short-links/:code/revoke" },
  async (req: Idem & { code: string }): Promise<{ revoked: true }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "marketing.manage", null);
      if (!isShortCode(req.code))
        throw coded.notFound("notifications_short_link_not_found", "short link not found");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeShortLink",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            // idem-sweep: checked. Authorised above; the not-found is the link's own existence.
            const rows = await em.execute<{ code: string }[]>(
              `UPDATE short_links SET revoked_at = COALESCE(revoked_at, now())
                WHERE code = ? RETURNING code`,
              [req.code],
            );
            if (!rows.length)
              throw coded.notFound("notifications_short_link_not_found", "short link not found");
            return { revoked: true as const };
          }),
      );
    }),
);
