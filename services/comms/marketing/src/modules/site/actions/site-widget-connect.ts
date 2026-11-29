import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { toPublicId, withGlobal, withTenant } from "@academorix/db";
import {
  WIDGET_CONNECT_KEY_NAME,
  WIDGET_CONNECT_MINUTES,
  WIDGET_CONNECT_SECRET_PATTERN,
  WIDGET_KEY_LIMIT,
  connectReturnPath,
  isWidgetConnectPlatform,
  normaliseConnectShop,
  widgetKeyKind,
  widgetKeyPrefix,
  type WidgetConnectionWire,
  type WidgetConnectPlatform,
  type WidgetConnectPollWire,
  type WidgetConnectPreviewWire,
  type WidgetConnectProblem,
  type WidgetConnectStartWire,
  type WidgetKeysWire,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { tenancy } from "~encore/clients";

import { coded, guard } from "../../../../../../lib/errors";
import { envConfig } from "../../../../../../lib/env-config";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { edgeCountryName } from "../../../../../../lib/edge-country";
import { clientIp, hit, hitIp } from "../../../../../../lib/rate-limit";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { platformInteger } from "../functions/platform-settings";
import {
  audit,
  COLUMNS,
  editor,
  isWorking,
  KEY_WRITE,
  keyFor,
  listView,
  mayEdit,
  newId,
  newWidgetKey,
  notFound,
  pgArray,
  provenShopLeftAt,
  readKey,
  requireWidgets,
  userId,
  userRef,
  WORKING_SQL,
  type KeyRow,
} from "./site-widget-keys";
import { inTenant, me, namesOf } from "../../campaigns/services/shared";
import {
  requireBodyWithin,
  SITE_CONNECT_BODY_LIMIT,
  SITE_POLL_BODY_LIMIT,
} from "../services/site-worker-auth";
import { tid } from "../../campaigns/services/tenant-sql";

/*
 * Connecting a WordPress plugin or a Shopify app (sites revamp wave 10; canvas EmbedWordPress,
 * EmbedShopify, EmbedUsage, EmbedKeys; the addresses and states are fixed in
 * docs/integrations/CONNECT-CONTRACT.md, which the two plugin builders read).
 *
 * The plugin asks to connect ONE shop address; an academy admin says yes in the CONSOLE (the
 * approval page is a console route, so a public site host never needs the console's session);
 * yes adds the address to the allowed sites of a NEW publishable key, in the same transaction as
 * the request's answer, audited. The plugin then holds only the publishable key.
 *
 * Public (no sign-in; the plugin's server calls them, never a visitor's browser):
 *   POST  /sites/connect/requests    ask: a code for the approval address and a poll value
 *   POST  /sites/connect/poll        read the answer (needs code AND poll value)
 *   POST  /sites/connect/left        "the shop disconnected": recorded; shown on the console's card
 *                                    only once proven (a plugin release brings the proof)
 *
 * Console (`site.content.edit`, behind `sites.widgets`; tenant from the session):
 *   POST  /marketing/site/widget-connect/preview   what the approval page asks before Allow
 *   POST  /marketing/site/widget-connect/approve   Allow: a new key with the shop's address
 *   POST  /marketing/site/widget-connect/decline   Cancel
 *   POST  /marketing/site/widget-connections/:id/disconnect   remove the shop's address from its key
 *
 * The request code is 32 random bytes in the approval address, single use, ending 10 minutes after
 * it is made; the poll value is a second 32 random bytes only the plugin holds, so a copied address
 * cannot read the answer. Only SHA-256 of each is stored. Nothing here can be reached with a
 * publishable key alone: the public calls do not take one to act (`left` only marks, it never
 * removes an address, because the key and the shop's address are both public).
 */

const START_IP = { bucket: "connect-start-ip", max: 20, windowMs: 3_600_000 };
/**
 * Per shop address AND asking address: a counter on the shop alone would let anyone spend a shop's
 * allowance and keep its real plugin from connecting (audit 16 Nov).
 */
const START_SHOP = { bucket: "connect-start-shop", max: 6, windowMs: 600_000 };
/**
 * A ceiling on all asks together (follow-up 16): the per-address limits above are defeated by rotating
 * addresses, and every ask is a row. NOT per shop: a counter on one shop from every source would let anyone
 * spend that shop's allowance and keep its real plugin from connecting (the audit's own warning above).
 * The rows end in minutes and go a day later, so this bounds the table. Exported for the test.
 */
export const START_ALL = { bucket: "connect-start-all", max: 3000, windowMs: 600_000 };
const POLL_CODE = { bucket: "connect-poll-code", max: 400, windowMs: 600_000 };
const POLL_IP = { bucket: "connect-poll-ip", max: 1200, windowMs: 600_000 };
const LEFT_IP = { bucket: "connect-left-ip", max: 60, windowMs: 3_600_000 };

const MINUTE_MS = 60_000;
/** Waiting requests of one shop (platform setting, Ops): the default and its key. */
const MAX_PENDING_SETTING = "marketing.website.connect.maxPendingPerShop";
const MAX_PENDING_DEFAULT = 5;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const secret = () => randomBytes(32).toString("base64url");

const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));

const iso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

// --- rows ------------------------------------------------------------------------------------------

interface RequestRow {
  code_hash: string;
  poll_hash: string;
  platform: WidgetConnectPlatform;
  shop: string;
  return_path: string | null;
  state: "pending" | "approved" | "declined";
  expires_at: Date;
  tenant_id: string | null;
  key_id: string | null;
  approved_by: string | null;
  request_region: string | null;
  show_approver_name: boolean;
  created_at: Date;
}

const REQUEST_COLUMNS = `code_hash, poll_hash, platform, shop, return_path, state, expires_at,
  tenant_id::text AS tenant_id, key_id, approved_by::text AS approved_by,
  request_region, show_approver_name, created_at`;

const ended = (r: Pick<RequestRow, "expires_at">, now = Date.now()) =>
  new Date(r.expires_at).getTime() <= now;

/** What the request is, as the page and the poll say it. */
const stateOf = (
  r: Pick<RequestRow, "state" | "expires_at">,
  now = Date.now(),
): "pending" | "approved" | "declined" | "expired" => (ended(r, now) ? "expired" : r.state);

const SHOP_PROBLEMS: Record<WidgetConnectProblem, string> = {
  empty: "Send the address of the shop",
  address: "That isn't a web address",
  https: "Use an address that starts with https",
  path: "Use the shop's address only, without a page path",
  host: "Use the public address of the shop",
  wildcard: "A connection is for one shop address, without a wildcard",
};

const requestNotFound = () =>
  coded.notFound("marketing_connect_request_not_found", "request not found");

/** A request's code as the caller sent it, or `not_found` (the same for a wrong shape). */
function codeHash(raw: unknown): string {
  const code = String(raw ?? "");
  if (!WIDGET_CONNECT_SECRET_PATTERN.test(code)) throw requestNotFound();
  return sha256(code);
}

// --- ask (public) ----------------------------------------------------------------------------------

interface StartRequest {
  platform: string;
  shop: string;
  /** A path on the shop for "Back to your site" (optional). */
  returnPath?: string;
}

/**
 * `POST /sites/connect/requests` — PUBLIC on purpose, for a plugin's server: ask to connect one
 * shop address. Answers the code for the approval address (`approveUrl`, a console page) and the
 * poll value. Nothing is granted by this call; an admin's yes is what changes anything, and the
 * approval page shows the shop's host and when it asked. The plugin flow cannot carry a Turnstile
 * or a signed token, so the compensating controls are the limits per network (`START_IP`), per
 * shop and network (`START_SHOP`) and on all asks together (`START_ALL`), the per-shop cap on
 * waiting asks, and the body cap (`SITE_CONNECT_BODY_LIMIT`).
 */
export const startWidgetConnect = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/connect/requests",
    bodyLimit: 4096, // 2 × SITE_CONNECT_BODY_LIMIT (a literal: Encore reads the options statically)
  },
  async (req: StartRequest): Promise<WidgetConnectStartWire> =>
    guard(async () => {
      requireBodyWithin(req, SITE_CONNECT_BODY_LIMIT);
      await hitIp(sendLimits, START_IP);
      const platform = String(req.platform ?? "");
      if (!isWidgetConnectPlatform(platform))
        throw coded.invalidArgument(
          "marketing_connect_platform",
          "The platform is wordpress or shopify",
        );
      const s = normaliseConnectShop(String(req.shop ?? ""));
      if ("problem" in s)
        throw coded.invalidArgument(
          `marketing_connect_shop_${s.problem}` as "marketing_connect_shop_empty",
          SHOP_PROBLEMS[s.problem],
        );
      const rawPath = req.returnPath == null || req.returnPath === "" ? null : req.returnPath;
      const returnPath = rawPath === null ? null : connectReturnPath(rawPath);
      if (rawPath !== null && returnPath === null)
        throw coded.invalidArgument(
          "marketing_connect_return_path",
          "The way back is a path on the shop that starts with one /",
        );
      await hit(sendLimits, START_SHOP, `${s.shop}:${clientIp()}`);
      await hit(sendLimits, START_ALL, "all");
      // A coarse country name from the edge's header, kept for the approval page; never the address.
      const region = edgeCountryName();
      const code = secret();
      const poll = secret();
      const expiresAt = new Date(Date.now() + WIDGET_CONNECT_MINUTES * MINUTE_MS);
      // At most `cap` requests of one shop wait for a yes at the same time (ACA-929, the platform
      // setting `marketing.website.connect.maxPendingPerShop`, default 5). The audit's warning above
      // holds: a refusal would let anyone fill a shop's places and keep its real plugin from
      // connecting, so the OLDEST waiting requests of that shop end now and the new one always gets in.
      const cap = await platformInteger(MAX_PENDING_SETTING, MAX_PENDING_DEFAULT, {
        min: 1,
        max: 20,
      });
      await withGlobal(await getOrm(), async (em) => {
        await em.execute(
          `UPDATE site_connect_requests SET expires_at = now()
            WHERE code_hash IN (
              SELECT code_hash FROM site_connect_requests
               WHERE shop = ? AND state = 'pending' AND expires_at > now()
               ORDER BY created_at DESC OFFSET ?)`,
          [s.shop, cap - 1],
        );
        await em.execute(
          `INSERT INTO site_connect_requests
             (code_hash, poll_hash, platform, shop, return_path, expires_at, request_region)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [sha256(code), sha256(poll), platform, s.shop, returnPath, expiresAt, region],
        );
      });
      return {
        code,
        poll,
        approveUrl: `${envConfig().consoleUrl.replace(/\/$/, "")}/connect/${platform}?code=${code}`,
        expiresAt: expiresAt.toISOString(),
      };
    }),
);

// --- the answer (public) ---------------------------------------------------------------------------

/**
 * `POST /sites/connect/poll` — PUBLIC on purpose: the plugin reads the answer with its code AND its
 * poll value. A wrong code, a wrong poll value and an ended request all answer `expired`, so
 * nothing can be learned by guessing. An approved answer carries the publishable key (public by
 * design), the academy's name and the website's address until the request ends, and who said yes
 * (`approvedByName`) only when the approver chose to show their name (`showApproverName`). The
 * academy is the one whose admin said yes in the console (the request row), never a value in the
 * body; the body is capped at `SITE_POLL_BODY_LIMIT`.
 */
export const pollWidgetConnect = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/connect/poll",
    bodyLimit: 4096, // 2 × SITE_POLL_BODY_LIMIT (a literal: Encore reads the options statically)
  },
  async (req: { code: string; poll: string }): Promise<WidgetConnectPollWire> =>
    guard(async () => {
      requireBodyWithin(req, SITE_POLL_BODY_LIMIT);
      await hitIp(sendLimits, POLL_IP);
      const gone: WidgetConnectPollWire = { state: "expired" };
      const code = String(req.code ?? "");
      const poll = String(req.poll ?? "");
      if (!WIDGET_CONNECT_SECRET_PATTERN.test(code) || !WIDGET_CONNECT_SECRET_PATTERN.test(poll))
        return gone;
      const hash = sha256(code);
      await hit(sendLimits, POLL_CODE, hash);
      const [row] = await withGlobal(await getOrm(), (em) =>
        em.execute<RequestRow[]>(
          `SELECT ${REQUEST_COLUMNS} FROM site_connect_requests WHERE code_hash = ?`,
          [hash],
        ),
      );
      if (!row || !sameHash(row.poll_hash, sha256(poll))) return gone;
      const state = stateOf(row);
      if (state !== "approved") return { state };
      if (!row.tenant_id || !row.key_id || !row.approved_by) return gone;
      const tenantPublicId = toPublicId("tenant", row.tenant_id);
      const key = await withTenant(await getOrm(), { tenantID: tenantPublicId }, async (em) => {
        const [k] = await em.execute<KeyRow[]>(
          `SELECT ${COLUMNS} FROM site_widget_keys
            WHERE tenant_id = ?::uuid AND id = ? AND ${WORKING_SQL}`,
          [tid(em), row.key_id],
        );
        return k ?? null;
      });
      // A key stopped since the yes is no answer at all.
      if (!key || !isWorking(key)) return gone;
      const [{ academy }, hosts, names] = await Promise.all([
        tenancy.academyProfile({ tenantId: tenantPublicId }),
        tenancy.academySiteHosts({ tenantId: tenantPublicId }).catch(() => ({ primary: null })),
        // The approver's name goes to the shop's side only when they chose so on Allow.
        row.show_approver_name ? namesOf([userRef(row.approved_by)]) : Promise.resolve(null),
      ]);
      return {
        state: "approved",
        key: key.key,
        kind: key.kind,
        shop: row.shop,
        academyName: academy?.name ?? "",
        siteHost: hosts.primary ?? null,
        ...(names ? { approvedByName: names.get(userRef(row.approved_by) ?? "") ?? "" } : {}),
        approvedAt: iso(key.connect_at ?? null) ?? new Date().toISOString(),
      };
    }),
);

// --- the approval page (console) -------------------------------------------------------------------

async function connectedKey(
  em: EntityManager,
  platform: WidgetConnectPlatform,
  shop: string,
): Promise<KeyRow | null> {
  const [k] = await em.execute<KeyRow[]>(
    `SELECT ${COLUMNS} FROM site_widget_keys
      WHERE tenant_id = ?::uuid AND connect_platform = ? AND connect_shop = ?
        AND revoked_at IS NULL AND rotated_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    [tid(em), platform, shop],
  );
  return k ?? null;
}

/**
 * `POST /marketing/site/widget-connect/preview` — what the approval page asks before Allow: the
 * shop, when it asked (`requestedAt`), the academy the person is signed in to, the key's name, and
 * whether it is still open. The ask itself is unauthenticated (a plugin's server cannot carry a
 * Turnstile or a signed token today), so the admin sees the shop's host and when it asked before
 * granting anything.
 * Read-only; the code is the capability, so any signed-in member holding it may read it, and the
 * server says whether this member may answer (`canManage`).
 */
export const previewWidgetConnect = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/widget-connect/preview" },
  async (req: { code: string }): Promise<WidgetConnectPreviewWire> =>
    guard(async () => {
      const a = me();
      await requireWidgets();
      const hash = codeHash(req.code);
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      const [row] = await withGlobal(await getOrm(), (em) =>
        em.execute<RequestRow[]>(
          `SELECT ${REQUEST_COLUMNS} FROM site_connect_requests WHERE code_hash = ?`,
          [hash],
        ),
      );
      if (!row) throw requestNotFound();
      const [{ academy }, already] = await Promise.all([
        tenancy.academyProfile({ tenantId: a.tenantID }),
        inTenant(a, (em) => connectedKey(em, row.platform, row.shop)),
      ]);
      return {
        platform: row.platform,
        shop: row.shop,
        state: stateOf(row),
        requestedAt: new Date(row.created_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
        academyName: academy?.name ?? "",
        keyName: WIDGET_CONNECT_KEY_NAME[row.platform],
        alreadyConnected: !!already,
        backTo: row.return_path ? `${row.shop}${row.return_path}` : null,
        canManage: mayEdit(a),
        requestRegion: row.request_region ?? null,
      };
    }),
);

interface DecideRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  code: string;
}

interface ApproveWidgetConnectRequest extends DecideRequest {
  /** Let the shop's side (the plugin's poll answer) show the approver's name. Default false. */
  showApproverName?: boolean;
}

/**
 * `POST /marketing/site/widget-connect/approve` — Allow: adds the shop's address to the allowed
 * sites of a NEW live key named for the platform ("WordPress site", "Shop"), made by the person
 * who said yes, in the same transaction that closes the request. Five working keys at most
 * (`marketing_widget_key_limit`). A shop already connected on a working key of this academy gets
 * that connection back, with no second key. The approver's name reaches the shop's side (the poll
 * answer) only when `showApproverName` is true (default false). Single use: a request answered by another academy
 * answers `marketing_connect_request_closed`.
 */
export const approveWidgetConnect = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/widget-connect/approve" },
  async (req: ApproveWidgetConnectRequest): Promise<WidgetConnectionWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      const hash = codeHash(req.code);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "approveWidgetConnect",
          key: req.idempotencyKey,
        },
        async () => {
          const done = await inTenant(a, async (em) => {
            const [row] = await em.execute<RequestRow[]>(
              `SELECT ${REQUEST_COLUMNS} FROM site_connect_requests WHERE code_hash = ? FOR UPDATE`,
              [hash],
            );
            if (!row) throw requestNotFound();
            const closed = () =>
              coded.failedPrecondition(
                "marketing_connect_request_closed",
                "This request was already answered or has run out. Connect again from your site.",
              );
            if (row.state === "approved") {
              // The same academy pressing Allow twice: the same answer, no second key.
              if (row.tenant_id !== tid(em) || !row.key_id) throw closed();
              const [k] = await em.execute<KeyRow[]>(
                `SELECT ${COLUMNS} FROM site_widget_keys WHERE tenant_id = ?::uuid AND id = ?`,
                [tid(em), row.key_id],
              );
              if (!k) throw closed();
              return { key: k, created: false };
            }
            if (row.state !== "pending" || ended(row)) throw closed();
            // One writer at a time per academy, so two Allows can't both pass the limit.
            await em.execute(`SELECT pg_advisory_xact_lock(hashtext(?))`, [
              `widget-keys:${tid(em)}`,
            ]);
            let key = await connectedKey(em, row.platform, row.shop);
            let created = false;
            if (!key) {
              const [n] = await em.execute<{ n: number }[]>(
                `SELECT count(*)::int AS n FROM site_widget_keys
                  WHERE tenant_id = ?::uuid AND revoked_at IS NULL AND rotated_at IS NULL`,
                [tid(em)],
              );
              if ((n?.n ?? 0) >= WIDGET_KEY_LIMIT)
                throw coded.failedPrecondition(
                  "marketing_widget_key_limit",
                  `You have ${WIDGET_KEY_LIMIT} of ${WIDGET_KEY_LIMIT} keys. Revoke a key you no longer use to make a new one.`,
                );
              const [made] = await em.execute<KeyRow[]>(
                `INSERT INTO site_widget_keys
                   (tenant_id, id, name, kind, key, sites, created_by,
                    connect_platform, connect_shop, connect_by, connect_at)
                 VALUES (?::uuid, ?, ?, 'live', ?, ?::text[], ?, ?, ?, ?, now())
                 RETURNING ${COLUMNS}`,
                [
                  tid(em),
                  newId(),
                  WIDGET_CONNECT_KEY_NAME[row.platform],
                  newWidgetKey("live"),
                  pgArray([row.shop]),
                  userId(a),
                  row.platform,
                  row.shop,
                  userId(a),
                ],
              );
              key = made!;
              created = true;
            }
            await em.execute(
              `UPDATE site_connect_requests
                  SET state = 'approved', tenant_id = ?::uuid, key_id = ?, approved_by = ?::uuid,
                      show_approver_name = ?, decided_at = now()
                WHERE code_hash = ?`,
              [tid(em), key.id, userId(a), req.showApproverName === true, hash],
            );
            return { key, created };
          });
          if (done.created)
            await audit(a, "site.widget_connection_approved", done.key, req.idempotencyKey, [
              { field: "platform", after: done.key.connect_platform ?? null },
              { field: "shop", after: done.key.connect_shop ?? null },
            ]);
          const names = await namesOf([userRef(done.key.connect_by ?? done.key.created_by)]);
          return connectionWire(done.key, names);
        },
      );
    }),
);

/** `POST /marketing/site/widget-connect/decline` — Cancel: the plugin's poll then says declined. */
export const declineWidgetConnect = api(
  { expose: true, auth: true, method: "POST", path: "/marketing/site/widget-connect/decline" },
  async (req: DecideRequest): Promise<{ declined: boolean }> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      const hash = codeHash(req.code);
      const rows = await withGlobal(await getOrm(), (em) =>
        em.execute<{ code_hash: string }[]>(
          `UPDATE site_connect_requests SET state = 'declined', decided_at = now()
            WHERE code_hash = ? AND state = 'pending' AND expires_at > now()
            RETURNING code_hash`,
          [hash],
        ),
      );
      return { declined: rows.length > 0 };
    }),
);

function connectionWire(k: KeyRow, names: ReadonlyMap<string, string>): WidgetConnectionWire {
  const by = userRef(k.connect_by ?? k.created_by);
  return {
    keyId: k.id,
    keyName: k.name,
    keyPrefix: widgetKeyPrefix(k.key),
    platform: k.connect_platform!,
    shop: k.connect_shop!,
    approvedByName: names.get(by ?? "") ?? "",
    approvedById: by,
    approvedAt: iso(k.connect_at)!,
    shopLeftAt: provenShopLeftAt(k),
    ending: !!k.rotated_at,
  };
}

// --- disconnect (console) --------------------------------------------------------------------------

interface DisconnectRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** The key's id (`wk_…`) the connection made. */
  id: string;
}

/**
 * `POST /marketing/site/widget-connections/:id/disconnect` — remove the shop's address from the
 * key it made. A key left with no site is stopped (it frees its place among the five); a key an
 * admin added other sites to keeps working for them. The connection is over either way. Removing
 * an address only reduces where the widgets can open, so no second factor is asked (revoking is
 * the step-up action). Audited with the key's first characters, the shop and who.
 */
export const disconnectWidgetConnection = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/widget-connections/:id/disconnect",
  },
  async (req: DisconnectRequest): Promise<WidgetKeysWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "disconnectWidgetConnection",
          key: req.idempotencyKey,
        },
        async () => {
          const out = await inTenant(a, async (em) => {
            const r = await readKey(em, req.id, true);
            if (r.revoked_at) throw notFound();
            if (!r.connect_platform || !r.connect_shop)
              throw coded.failedPrecondition(
                "marketing_connect_key_not_connected",
                "No shop is connected through this key",
              );
            const sites = r.sites.filter((s) => s !== r.connect_shop);
            const stops = sites.length === 0;
            await em.execute(
              `UPDATE site_widget_keys
                  SET sites = ?::text[],
                      connect_platform = NULL, connect_shop = NULL, connect_by = NULL,
                      connect_at = NULL, connect_left_at = NULL, connect_left_proven = false,
                      revoked_at = CASE WHEN ? THEN now() ELSE revoked_at END,
                      revoked_by = CASE WHEN ? THEN ?::uuid ELSE revoked_by END,
                      grace_until = CASE WHEN ? AND grace_until IS NOT NULL AND grace_until > now()
                                         THEN now() ELSE grace_until END
                WHERE tenant_id = ?::uuid AND id = ?`,
              [pgArray(sites), stops, stops, userId(a), stops, tid(em), r.id],
            );
            return { row: r, stops };
          });
          await audit(a, "site.widget_connection_removed", out.row, req.idempotencyKey, [
            { field: "platform", after: out.row.connect_platform ?? null },
            { field: "shop", before: out.row.connect_shop ?? null, after: null },
            { field: "keyStopped", after: out.stops ? "yes" : "no" },
          ]);
          return listView(a);
        },
      );
    }),
);

// --- the shop left (public) ------------------------------------------------------------------------

/**
 * `POST /sites/connect/left` — PUBLIC on purpose, for a plugin's server when the admin presses
 * Disconnect there or the Shopify app is uninstalled. ADVISORY ONLY: it records the mark
 * (`connect_left_at`) and nothing else; removing the address stays an admin's action, because the
 * key and the shop's address are both public and a public call that removed it would let anyone cut
 * an academy's site off. The call proves nothing today, so the mark stays unproven
 * (`connect_left_proven` false) and the console's card shows no warning for it
 * (`provenShopLeftAt`, CTO 28 Nov): a warning would nudge an admin to cut a shop off on a call
 * anyone could send. The proof (SHA-256 of a per-connection secret from the approved poll) needs a
 * plugin release. Rate limited per network (`LEFT_IP`); the academy comes from the site host and
 * the key must be that academy's; answers the same whatever it was given within
 * `SITE_CONNECT_BODY_LIMIT`.
 */
export const widgetConnectionLeft = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/connect/left",
    bodyLimit: 4096, // 2 × SITE_CONNECT_BODY_LIMIT (a literal: Encore reads the options statically)
  },
  async (req: { host: string; key: string; shop: string }): Promise<{ ok: true }> =>
    guard(async () => {
      requireBodyWithin(req, SITE_CONNECT_BODY_LIMIT);
      await hitIp(sendLimits, LEFT_IP);
      const key = String(req.key ?? "");
      const s = normaliseConnectShop(String(req.shop ?? ""));
      if (!widgetKeyKind(key) || "problem" in s) return { ok: true };
      const found = await keyFor(String(req.host ?? "").toLowerCase(), key, false);
      if (!found || found.row.connect_shop !== s.shop) return { ok: true };
      await withTenant(await getOrm(), { tenantID: found.tenantId }, (em) =>
        em.execute(
          // Recorded, unproven: the console shows nothing for it until the plugin can prove it.
          `UPDATE site_widget_keys SET connect_left_at = now(), connect_left_proven = false
            WHERE tenant_id = ?::uuid AND id = ? AND connect_shop = ? AND connect_left_at IS NULL`,
          [tid(em), found.row.id, s.shop],
        ),
      );
      return { ok: true };
    }),
);

// --- clean-up --------------------------------------------------------------------------------------

/** Delete requests that ended more than a day ago. */
export async function sweepConnectRequests(): Promise<number> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ code_hash: string }[]>(
      `DELETE FROM site_connect_requests WHERE expires_at < now() - interval '1 day'
       RETURNING code_hash`,
    ),
  );
  return rows.length;
}

export const runConnectRequestSweep = api(
  { expose: false, method: "POST", path: "/internal/marketing/widget-connect/sweep" },
  async (): Promise<{ deleted: number }> => ({ deleted: await sweepConnectRequests() }),
);

export const _connectRequestSweep = new CronJob("marketing-widget-connect-sweep", {
  title: "Website widget connect: delete requests that ended a day ago",
  every: "24h",
  endpoint: runConnectRequestSweep,
});
