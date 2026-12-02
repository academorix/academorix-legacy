import {
  isShortenableTarget,
  scanDay,
  shortTargetCarriesSecret,
  shortLinkStatus,
  withUtm,
  type ShortLinkStatus,
  type UtmParams,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import type { IncomingMessage, ServerResponse } from "node:http";
import { api, APIError, type Header, type Query } from "encore.dev/api";
import type { MaxLen, MinLen } from "encore.dev/validate";

import { requirePermission } from "#lib/authz";
import { envConfig, shortLinkUrl } from "#lib/env-config";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hitIp } from "#lib/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { gate } from "../../marketing/functions/gate.function";
import { getOrm } from "../../../database/orm";
import { inTenant, me, rootOf, type Caller } from "../../campaigns/services/shared.service";
import { isSignedShortCode, newShortCode } from "../services/short-link-codes.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * Short links + QR (backlog 11.7, slice 2): an academy makes a signed, optionally expiring,
 * revocable short link to an http(s) page, with the house UTM convention applied at creation
 * (`withUtm`). Scanning it redirects and bumps a (link, UTC day) counter — the only thing a
 * scan records, so scan analytics can never identify a person. Reads: `marketing.view`;
 * create / revoke: `marketing.manage`.
 *
 * The public resolver has no tenant: it checks the code's signature first (a guessed code
 * costs no database read), finds the tenant in the global `short_link_codes` index, and then
 * reads the link inside `withTenant` like any other request.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const view = (a: Caller) => requirePermission(a, "marketing.view", null);
const manage = (a: Caller) => requirePermission(a, "marketing.manage", null);

/** Per scanning IP: generous for a poster in a busy reception, tight enough to stop inflation. */
const SCAN_LIMIT = { bucket: "short-link-scan-ip", max: 60, windowMs: 60_000 };

/** #15: on the one short-link origin, next to the notification links (`/go/l/:code` below). */
const publicUrl = (code: string) => shortLinkUrl(envConfig(), `l/${code}`);

export interface ShortLinkWire {
  id: string;
  label: string;
  code: string;
  /** What to share or print as a QR. */
  url: string;
  /** The destination, UTM included. */
  targetUrl: string;
  status: ShortLinkStatus;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  /** All-time scans (sum of the day counters). */
  scans: number;
}

export interface ShortLinkScanDayWire {
  /** UTC day, `YYYY-MM-DD`. */
  day: string;
  scans: number;
}

interface LinkSqlRow {
  id: string;
  label: string;
  code: string;
  target_url: string;
  expires_at: Date | null;
  revoked_at: Date | null;
  created_at: Date;
  scans: number;
}

const LINK_COLUMNS = `l.id::text AS id, l.label, l.code, l.target_url, l.expires_at, l.revoked_at,
  l.created_at, COALESCE((SELECT sum(s.scans) FROM short_link_scans s
    WHERE s.tenant_id = ?::uuid AND s.link_id = l.id), 0)::int AS scans`;

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

function toWire(r: LinkSqlRow, now: Date): ShortLinkWire {
  const expiresAt = r.expires_at ? new Date(r.expires_at) : null;
  const revokedAt = r.revoked_at ? new Date(r.revoked_at) : null;
  return {
    id: toPublicId("shortLink", r.id),
    label: r.label,
    code: r.code,
    url: publicUrl(r.code),
    targetUrl: r.target_url,
    status: shortLinkStatus({ expiresAt, revokedAt }, now),
    expiresAt: iso(expiresAt),
    revokedAt: iso(revokedAt),
    createdAt: new Date(r.created_at).toISOString(),
    scans: r.scans,
  };
}

async function linkRow(em: EntityManager, linkId: string): Promise<LinkSqlRow | undefined> {
  let id: string;
  try {
    id = fromPublicId("shortLink", linkId);
  } catch {
    return undefined;
  }
  const t = tid(em);
  const rows = await em.execute<LinkSqlRow[]>(
    `SELECT ${LINK_COLUMNS} FROM short_links l WHERE l.id = ?::uuid AND l.tenant_id = ?::uuid`,
    [t, id, t],
  );
  return rows[0];
}

/** `GET /marketing/short-links` — the academy's short links, newest first. */
export const shortLinks = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/short-links" },
  async (): Promise<{ items: ShortLinkWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const now = new Date();
      return inTenant(a, async (em) => {
        const t = tid(em);
        const rows = await em.execute<LinkSqlRow[]>(
          `SELECT ${LINK_COLUMNS} FROM short_links l
            WHERE l.tenant_id = ?::uuid ORDER BY l.created_at DESC, l.id DESC LIMIT 200`,
          [t, t],
        );
        return { items: rows.map((r) => toWire(r, now)) };
      });
    }),
);

interface CreateShortLinkRequest extends Idem {
  label: string & MinLen<2> & MaxLen<80>;
  targetUrl: string & MaxLen<2000>;
  /** Applied to the target with the house convention; omitted = the target as given. */
  utm?: UtmParams;
  /** ISO time; omitted = never expires. */
  expiresAt?: string;
}

/** `POST /marketing/short-links` — make a signed short link (idempotent on the key). */
export const createShortLink = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/marketing/short-links" },
  async (req: CreateShortLinkRequest): Promise<ShortLinkWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      // Trace leak f2 (the CTO's short-link policy): a marketing code rides the URL path because it is
      // a NAME — it opens a public page and grants nothing. A target that carries a secret (a token,
      // a code, a fragment, a pay or invite page) would make it a capability: refused.
      if (!isShortenableTarget(req.targetUrl) || shortTargetCarriesSecret(req.targetUrl))
        throw coded.invalidArgument(
          "marketing_link_to_http_or_https_page",
          "Link to a public http or https page (no sign-in, payment or invite links)",
        );
      let target: string;
      try {
        target = req.utm ? withUtm(req.targetUrl, req.utm) : new URL(req.targetUrl).toString();
      } catch (e) {
        throw coded.invalidArgument(
          "marketing_short_links_invalid_input",
          e instanceof Error ? e.message : "Invalid UTM values",
        );
      }
      const now = new Date();
      const expiresAt = req.expiresAt ? new Date(req.expiresAt) : null;
      if (expiresAt && (Number.isNaN(expiresAt.getTime()) || expiresAt <= now))
        throw coded.invalidArgument(
          "marketing_choose_expiry_in_future",
          "Choose an expiry in the future",
        );
      const label = req.label.trim();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createShortLink",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const t = tid(em);
            const id = newPublicId("shortLink");
            const code = newShortCode();
            // The global index row first: if the tenant insert then fails, the code resolves
            // to no link (404), which is harmless.
            await (
              await getOrm()
            ).em
              .fork()
              .getConnection()
              .execute(`INSERT INTO short_link_codes (code, tenant_id) VALUES (?, ?::uuid)`, [
                code,
                t,
              ]);
            await em.execute(
              `INSERT INTO short_links
                 (id, tenant_id, code, label, target_url, expires_at, created_by, created_at)
               VALUES (?, ?::uuid, ?, ?, ?, ?::timestamptz, ?, now())`,
              [
                fromPublicId("shortLink", id),
                t,
                code,
                label,
                target,
                expiresAt?.toISOString() ?? null,
                fromPublicId("user", a.userID),
              ],
            );
            await recordAudit(a, a.tenantID, {
              action: "short_link.created",
              scopePath: rootOf(a),
              target: { type: "short_link", id, label },
              changes: [{ field: "targetUrl", after: target, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
            const row = await linkRow(em, id);
            if (!row) throw APIError.internal("short link not saved");
            return toWire(row, now);
          }),
      );
    }),
);

/** `PUT /marketing/short-links/:linkId/revoke` — stop a link resolving; a repeat is a no-op. */
export const revokeShortLink = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/marketing/short-links/:linkId/revoke",
  },
  async (req: { linkId: string } & Idem): Promise<ShortLinkWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      manage(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeShortLink",
          key: req.idempotencyKey,
        },
        () =>
          inTenant(a, async (em) => {
            const cur = await linkRow(em, req.linkId);
            if (!cur)
              throw coded.notFound("marketing_short_link_not_found", "short link not found");
            if (!cur.revoked_at) {
              await em.execute(
                `UPDATE short_links SET revoked_at = now()
                  WHERE id = ?::uuid AND tenant_id = ?::uuid AND revoked_at IS NULL`,
                [cur.id, tid(em)],
              );
              await recordAudit(a, a.tenantID, {
                action: "short_link.revoked",
                scopePath: rootOf(a),
                target: { type: "short_link", id: req.linkId, label: cur.label },
                idempotencyKey: req.idempotencyKey,
              });
            }
            const row = await linkRow(em, req.linkId);
            return toWire(row!, new Date());
          }),
      );
    }),
);

/** `GET /marketing/short-links/:linkId/scans` — scans per UTC day, oldest first. */
export const shortLinkScans = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/short-links/:linkId/scans",
  },
  async (req: {
    linkId: string;
    days?: Query<number>;
  }): Promise<{ items: ShortLinkScanDayWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      view(a);
      const days = Math.min(Math.max(Math.trunc(req.days ?? 90), 1), 366);
      return inTenant(a, async (em) => {
        const cur = await linkRow(em, req.linkId);
        if (!cur) throw coded.notFound("marketing_short_link_not_found", "short link not found");
        const rows = await em.execute<{ day: string; scans: number }[]>(
          `SELECT to_char(day, 'YYYY-MM-DD') AS day, scans FROM short_link_scans
            WHERE tenant_id = ?::uuid AND link_id = ?::uuid
              AND day > (now() AT TIME ZONE 'UTC')::date - ?::int
            ORDER BY day`,
          [tid(em), cur.id, days],
        );
        return { items: rows };
      });
    }),
);

export type ResolveResult =
  | { status: "active"; url: string }
  | { status: "expired" | "revoked" | "not_found" | "module_off" };

/**
 * Resolve a scanned code and, when it is active, count the scan for its UTC day. Exported for
 * tests; the public endpoint below is a thin HTTP wrapper.
 */
export async function resolveShortCode(code: string, now = new Date()): Promise<ResolveResult> {
  if (!isSignedShortCode(code)) return { status: "not_found" };
  const orm = await getOrm();
  // guard-queries: global short_link_codes is the global code index (ids only); the scan itself runs inside withTenant.
  const [idx] = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM short_link_codes WHERE code = ?`,
      [code],
    );
  if (!idx) return { status: "not_found" };
  const tenantID = toPublicId("tenant", idx.tenant_id);
  // The module gate (ACA-2583), from the academy's own answer: with `marketing` off a printed
  // link no longer resolves (410, like a revoked one) and no scan is counted.
  if (!(await gate.moduleOnForAcademy("marketing", tenantID))) return { status: "module_off" };
  return withTenant(orm, { tenantID }, async (em) => {
    const t = tid(em);
    const [link] = await em.execute<
      { id: string; target_url: string; expires_at: Date | null; revoked_at: Date | null }[]
    >(
      `SELECT id::text AS id, target_url, expires_at, revoked_at FROM short_links
        WHERE code = ? AND tenant_id = ?::uuid`,
      [code, t],
    );
    if (!link) return { status: "not_found" } as const;
    const status = shortLinkStatus(
      {
        expiresAt: link.expires_at ? new Date(link.expires_at) : null,
        revokedAt: link.revoked_at ? new Date(link.revoked_at) : null,
      },
      now,
    );
    if (status !== "active") return { status };
    await em.execute(
      `INSERT INTO short_link_scans (id, tenant_id, link_id, day, scans)
       VALUES (gen_random_uuid(), ?::uuid, ?::uuid, ?::date, 1)
       ON CONFLICT (link_id, day) DO UPDATE SET scans = short_link_scans.scans + 1`,
      [t, link.id, scanDay(now)],
    );
    return { status: "active", url: link.target_url } as const;
  });
}

const GONE_BODY = "This link is no longer available.";

/**
 * The HTTP status a resolved code answers with: 302 to the target when active, 404 for a code
 * nobody issued, 410 when expired, revoked or the academy has `marketing` off (ACA-2583, CTO
 * ruling Dev2). Exported for the gate test.
 */
export function shortLinkHttpStatus(r: ResolveResult): 302 | 404 | 410 {
  if (r.status === "active") return 302;
  return r.status === "not_found" ? 404 : 410;
}

/**
 * `GET /public/marketing/l/:code` — PUBLIC (no sign-in by design): a scanned or clicked short
 * link. The code is a NAME, not a credential (trace leak f2, policy `tokenPaths.reviewed`): it
 * only redirects to a public page (`createShortLink` refuses a target that carries a secret) and
 * grants no data or session; the answer is a bare 302 (no body, no cookie) or the gone text. 302 to the target when active; 410 when expired, revoked or the academy has the
 * `marketing` module off; 404 otherwise. Never
 * cached, so revocation and scan counts take effect at once. Rate-limited per IP.
 */
export const resolveShortLink = api.raw(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/public/marketing/l/:code" },
  (req, res) => serveShortLink(req, res),
);

/**
 * `GET /go/l/:code` — the same resolver on the shared short-link origin (#15); the old
 * `/public/marketing/l/` address keeps working for QR codes already printed.
 */
export const resolveShortLinkGo = api.raw(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/go/l/:code" },
  (req, res) => serveShortLink(req, res),
);

async function serveShortLink(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const code = decodeURIComponent((req.url ?? "").split("?")[0]!.split("/").pop() ?? "");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    await hitIp(sendLimits, SCAN_LIMIT);
  } catch {
    res.writeHead(429, { "Content-Type": "text/plain; charset=utf-8" }).end("Too many requests.");
    return;
  }
  const r = await resolveShortCode(code);
  if (r.status === "active") {
    res.writeHead(302, { Location: r.url }).end();
    return;
  }
  res
    .writeHead(shortLinkHttpStatus(r), { "Content-Type": "text/plain; charset=utf-8" })
    .end(GONE_BODY);
}
