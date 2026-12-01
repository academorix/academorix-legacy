import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP } from "node:net";

import {
  isSavedWidgetKind,
  normaliseWidgetSite,
  widgetCount,
  widgetKeyKind,
  widgetKeyPrefix,
  widgetOriginMatches,
  widgetSiteHost,
  WIDGET_EVENTS,
  WIDGET_KEY_GRACE_DAYS,
  WIDGET_KEY_KEEP_DAYS,
  WIDGET_KEY_LIMIT,
  WIDGET_KEY_NAME_MAX,
  WIDGET_KEY_REGION,
  WIDGET_KEY_SITE_LIMIT,
  WIDGET_LOADER_VERSION,
  type WidgetAccessWire,
  type WidgetCheckWire,
  type WidgetConnectionWire,
  type WidgetConnectPlatform,
  type WidgetEvent,
  type WidgetKeyKind,
  type WidgetKeysWire,
  type WidgetKeyWire,
  type WidgetOldKeyWire,
  type WidgetSiteProblem,
  type WidgetUsageWire,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error } from "encore.dev/log";
import { config, tenancy } from "~encore/clients";

import { can, requirePermission } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { clientIp, hit, hitIp } from "../../lib/rate-limit";
import { requireFreshSecondFactor } from "../../lib/step-up";
import { recordAudit } from "./audit-publish";
import { idempotencyStore, sendLimits } from "./cache";
import { knownTenants } from "./campaigns";
import { getOrm } from "./orm";
import { inTenant, me, namesOf, rootOf, type Caller } from "./shared";
import { requireBodyWithin, SITE_SEEN_BODY_LIMIT, sitesWorkerAuthorised } from "./site-worker-auth";
import { tid } from "./tenant-sql";

/*
 * Publishable widget keys and their allowed sites (sites revamp, study 03-embed-widgets §8 to §10,
 * canvas EmbedKeys / EmbedSnippet / EmbedUsage / EmbedMap / EmbedFallback). Beside the website in
 * marketing, not with identity's secret API keys: a publishable key is public, belongs to the
 * academy's website and can do nothing but let its public widgets open on the sites listed on it.
 *
 * Console (`site.content.edit`, behind `sites.widgets`; tenant from the session):
 *   GET   /marketing/site/widget-keys                    working keys, old keys (90 days), limits
 *   POST  /marketing/site/widget-keys                    a new key (5 working at most)
 *   PATCH /marketing/site/widget-keys/:id/sites          add or remove one allowed site (10 at most)
 *   POST  /marketing/site/widget-keys/:id/rotate         a new key with the same sites; the old one
 *                                                        works 7 more days, or stops now
 *   POST  /marketing/site/widget-keys/:id/revoke         stops at once (a fresh second factor)
 *   POST  /marketing/site/widget-keys/:id/dismiss        "Not ours": no "seen on" warning for a host
 *   POST  /marketing/site/widget-check                   "Check my site": our server opens the page
 *                                                        and looks for the code
 *   GET   /marketing/site/widget-usage?days=7|30         views and requests by site and by widget
 *
 * Public, for the sites Worker (tenant from the site host; the same not_found for every miss):
 *   GET   /sites/widget-access?host=&key=                the key's allowed sites while it works
 *   POST  /sites/widget-seen                             count one frame render (or a step)
 *
 * Create, rotate, revoke, site changes and "Not ours" are audited with the key's first
 * characters, the sites and who: never the whole key. Counting stores totals per embedding site
 * and day: no IP, no visitor id, nothing about a person (study §10).
 */

// --- limits ---------------------------------------------------------------------------------------

export const KEY_WRITE = { bucket: "widget-key-write", max: 200, windowMs: 600_000 };
const CHECK_TENANT = { bucket: "widget-check-tenant", max: 30, windowMs: 3_600_000 };
const ACCESS_IP = { bucket: "widget-access-ip", max: 600, windowMs: 60_000 };
/**
 * Per key AND visitor address: a publishable key is public (it sits in every embedding page's
 * snippet), so a counter on the key alone would let anyone burn it and make every legitimate
 * frame-permission lookup answer 429 (audit 16 Nov). The per-address counter above still caps
 * one source; our Worker's calls carry the visitor's own address (edge proof).
 */
const ACCESS_KEY = { bucket: "widget-access-key", max: 120, windowMs: 60_000 };
const SEEN_IP = { bucket: "widget-seen-ip", max: 600, windowMs: 60_000 };
const SEEN_KEY = { bucket: "widget-seen-key", max: 240, windowMs: 60_000 };

/** Distinct origins a key counts a day that are not a site named exactly on its list (unlisted, or only matching a wildcard site), per key; the rest are one bucket. The three values below, and COUNTS_KEEP_DAYS, are repeated in the table's own trigger (migration site_widget_counts_cap, ACA-925): change them together; widget-counts-cap-pins.test.ts pins them. */
export const UNLISTED_ORIGINS_PER_DAY = 50;
/** The same ceiling for the whole academy, over all its keys: a stranger holding the keys' names cannot grow the table, wildcard or not. */
export const UNLISTED_ORIGINS_PER_DAY_ACADEMY = 200;
/** The bucket every further capped origin of a key is counted under that day (with the row's own listed flag). */
export const OTHER_ORIGIN = "other";

const DAY_MS = 86_400_000;
/** Days of usage counts the daily sweep keeps; the table refuses a row older than this or for a future day (migration site_widget_counts_cap). */
const COUNTS_KEEP_DAYS = 400;

// --- rows -----------------------------------------------------------------------------------------

export interface KeyRow {
  id: string;
  name: string;
  kind: WidgetKeyKind;
  key: string;
  sites: string[];
  dismissed: string[];
  grace_until: Date | null;
  rotated_at: Date | null;
  rotated_to: string | null;
  rotated_by: string | null;
  revoked_at: Date | null;
  revoked_by: string | null;
  last_used_at: Date | null;
  created_by: string;
  created_at: Date;
  /** The plugin or app that made this key through a connect (null: made by hand). */
  connect_platform?: WidgetConnectPlatform | null;
  connect_shop?: string | null;
  connect_by?: string | null;
  connect_at?: Date | null;
  connect_left_at?: Date | null;
  /** True only when the shop's `left` call carried the connection's left proof (ACA-2625). */
  connect_left_proven?: boolean;
}

export const COLUMNS = `id, name, kind, key, sites, dismissed, grace_until, rotated_at, rotated_to,
  rotated_by::text AS rotated_by, revoked_at, revoked_by::text AS revoked_by, last_used_at,
  created_by::text AS created_by, created_at, connect_platform, connect_shop,
  connect_by::text AS connect_by, connect_at, connect_left_at, connect_left_proven`;

/**
 * When the shop said it left, for the console's card: ONLY a proven signal (CTO 28 Nov). The public
 * `POST /sites/connect/left` is unauthenticated, so an unproven call is recorded
 * (`connect_left_at`) and shows nothing: no warning nudges an admin to cut a shop off on a call
 * anyone could send. Proven means the call carried the connection's left proof, which the approved
 * poll handed to the plugin and of which only the SHA-256 is kept (ACA-2625,
 * `site-widget-connect.ts`); a connection made before plugin release 1.1.0 has no proof and stays
 * null.
 */
export const provenShopLeftAt = (
  r: Pick<KeyRow, "connect_left_at" | "connect_left_proven">,
): string | null =>
  r.connect_left_proven === true && r.connect_left_at
    ? new Date(r.connect_left_at).toISOString()
    : null;

/** Works now: not revoked, and either never rotated or still inside its grace. */
export const WORKING_SQL = `revoked_at IS NULL AND (rotated_at IS NULL OR grace_until > now())`;

export const isWorking = (
  r: Pick<KeyRow, "revoked_at" | "rotated_at" | "grace_until">,
  now = Date.now(),
) =>
  !r.revoked_at && (!r.rotated_at || (!!r.grace_until && new Date(r.grace_until).getTime() > now));

const iso = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString() : null);

export const newId = () => `wk_${randomBytes(9).toString("base64url")}`;

/** A fresh key: `pk_<kind>_ae1_` + 24 random bytes (32 base64url characters). */
export const newWidgetKey = (kind: WidgetKeyKind) =>
  `pk_${kind}_${WIDGET_KEY_REGION}_${randomBytes(24).toString("base64url")}`;

export const userId = (a: Caller) => fromPublicId("user", a.userID);
export const userRef = (uuid: string | null) => (uuid ? toPublicId("user", uuid) : null);

// --- who may -------------------------------------------------------------------------------------

export function editor(): Caller {
  const a = me();
  requirePermission(a, "site.content.edit", null);
  return a;
}

/** Whether the caller may edit the website: the `canManage` answer (writes gate with `editor()`). */
export function mayEdit(a: Caller): boolean {
  return can(a, "site.content.edit", null);
}

export async function requireWidgets(): Promise<void> {
  const [widgets, builder] = await Promise.all([
    config.capabilityFlag({ key: "sites.widgets" }),
    config.capabilityFlag({ key: "sites.builder" }),
  ]);
  if (!widgets.on || !builder.on)
    throw coded.failedPrecondition(
      "marketing_website_widgets_are_not_available",
      "Website widgets aren't available for this academy",
    );
}

const SITE_PROBLEMS: Record<WidgetSiteProblem, string> = {
  empty: "Type the address of the site",
  address: "That isn't a web address",
  https: "Use an address that starts with https",
  path: "Use the site's address only, without a page path",
  host: "Use the public address of a site you run",
  wildcard: "Only one level of wildcard works, like https://*.example.com",
};

/** The site normalised for this key, or `invalid_argument` with the field's words. */
function siteOrThrow(raw: string, kind: WidgetKeyKind): string {
  const r = normaliseWidgetSite(raw, kind);
  if ("problem" in r)
    throw coded.invalidArgument(`marketing_widget_site_${r.problem}`, SITE_PROBLEMS[r.problem]);
  return r.site;
}

function nameOrThrow(raw: string): string {
  const name = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || name.length > WIDGET_KEY_NAME_MAX)
    throw coded.invalidArgument(
      "marketing_widget_key_name",
      `Give the key a name of up to ${WIDGET_KEY_NAME_MAX} characters`,
    );
  return name;
}

export const notFound = () => coded.notFound("marketing_widget_key_not_found", "key not found");

export async function readKey(em: EntityManager, id: string, lock = false): Promise<KeyRow> {
  if (!/^wk_[A-Za-z0-9_-]{12}$/.test(id)) throw notFound();
  const [r] = await em.execute<KeyRow[]>(
    `SELECT ${COLUMNS} FROM site_widget_keys WHERE tenant_id = ?::uuid AND id = ?${lock ? " FOR UPDATE" : ""}`,
    [tid(em), id],
  );
  if (!r) throw notFound();
  return r;
}

export async function audit(
  a: Caller,
  action: string,
  r: Pick<KeyRow, "id" | "name" | "key">,
  idem: string,
  changes: { field: string; before?: string | null; after: string | null }[],
  reason?: string,
): Promise<void> {
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "site", id: r.id, label: `${r.name} (${widgetKeyPrefix(r.key)}…)` },
    changes: [
      { field: "key", before: null, after: `${widgetKeyPrefix(r.key)}…`, class: "public" as const },
      ...changes.map((c) => ({
        field: c.field,
        before: c.before ?? null,
        after: c.after,
        class: "public" as const,
      })),
    ],
    ...(reason ? { reason } : {}),
    idempotencyKey: `${idem}:${action}`,
  });
}

// --- the Keys tab ----------------------------------------------------------------------------------

interface SeenRow {
  key_id: string;
  origin: string;
  listed: boolean;
  last_seen_at: Date;
  week: number;
}

/** The academy's keys as the console shows them (pure but for names; exported for tests). */
export function keysView(
  rows: readonly KeyRow[],
  seen: readonly SeenRow[],
  names: ReadonlyMap<string, string>,
  canManage: boolean,
  now = Date.now(),
): WidgetKeysWire {
  const name = (uuid: string | null) => names.get(userRef(uuid) ?? "") ?? "";
  const seenOf = (id: string) => seen.filter((s) => s.key_id === id);
  const keys: WidgetKeyWire[] = rows
    .filter((r) => !r.revoked_at && !r.rotated_at)
    .map((r) => {
      const mine = seenOf(r.id);
      const elsewhere = new Map<string, number>();
      for (const s of mine)
        if (!s.listed && s.week > 0 && !r.sites.some((x) => widgetOriginMatches(x, s.origin))) {
          const host = widgetSiteHost(s.origin);
          if (!r.dismissed.includes(host)) elsewhere.set(host, (elsewhere.get(host) ?? 0) + s.week);
        }
      return {
        id: r.id,
        name: r.name,
        kind: r.kind,
        key: r.key,
        prefix: widgetKeyPrefix(r.key),
        sites: r.sites.map((site) => {
          const at = mine
            .filter((s) => s.listed && widgetOriginMatches(site, s.origin))
            .map((s) => new Date(s.last_seen_at).getTime());
          return { site, lastSeenAt: at.length ? new Date(Math.max(...at)).toISOString() : null };
        }),
        status: r.kind === "test" ? "test" : r.last_used_at ? "working" : "unused",
        lastUsedAt: iso(r.last_used_at),
        createdAt: iso(r.created_at)!,
        createdByName: name(r.created_by),
        createdById: userRef(r.created_by),
        seenElsewhere: [...elsewhere]
          .sort((x, y) => y[1] - x[1])
          .slice(0, 3)
          .map(([host, n]) => ({ host, times: widgetCount(n) })),
      };
    });
  const old: WidgetOldKeyWire[] = rows
    .filter((r) => r.revoked_at || r.rotated_at)
    .map((r) => {
      const ending = isWorking(r, now);
      const stopAt = ending
        ? null
        : Math.min(
            ...[r.revoked_at, r.grace_until]
              .filter((d): d is Date => !!d)
              .map((d) => new Date(d).getTime()),
          );
      const after = stopAt
        ? seenOf(r.id).find((s) => new Date(s.last_seen_at).getTime() > stopAt)
        : undefined;
      return {
        id: r.id,
        name: r.name,
        prefix: widgetKeyPrefix(r.key),
        status: ending ? "ending" : "stopped",
        rotatedAt: iso(r.rotated_at),
        revokedAt: iso(r.revoked_at),
        byName: name(r.revoked_by ?? r.rotated_by),
        byId: userRef(r.revoked_by ?? r.rotated_by),
        endsAt: iso(r.grace_until),
        stillOn: after ? widgetSiteHost(after.origin) : null,
        replacedBy: r.rotated_to,
      };
    });
  const connections: WidgetConnectionWire[] = rows
    .filter((r) => r.connect_platform && r.connect_shop && r.connect_at && isWorking(r, now))
    .map((r) => ({
      keyId: r.id,
      keyName: r.name,
      keyPrefix: widgetKeyPrefix(r.key),
      platform: r.connect_platform!,
      shop: r.connect_shop!,
      approvedByName: name(r.connect_by ?? r.created_by),
      approvedById: userRef(r.connect_by ?? r.created_by),
      approvedAt: iso(r.connect_at)!,
      shopLeftAt: provenShopLeftAt(r),
      ending: !!r.rotated_at,
    }));
  return {
    keys,
    old,
    connections,
    limit: WIDGET_KEY_LIMIT,
    siteLimit: WIDGET_KEY_SITE_LIMIT,
    canManage,
  };
}

async function readAll(em: EntityManager): Promise<{ rows: KeyRow[]; seen: SeenRow[] }> {
  const rows = await em.execute<KeyRow[]>(
    `SELECT ${COLUMNS} FROM site_widget_keys
      WHERE tenant_id = ?::uuid
        AND (revoked_at IS NULL OR revoked_at > now() - make_interval(days => ?))
        AND (rotated_at IS NULL OR coalesce(grace_until, rotated_at) > now() - make_interval(days => ?))
      ORDER BY created_at ASC`,
    [tid(em), WIDGET_KEY_KEEP_DAYS, WIDGET_KEY_KEEP_DAYS],
  );
  const seen = await em.execute<SeenRow[]>(
    `SELECT key_id, origin, listed, max(last_seen_at) AS last_seen_at,
            coalesce(sum(n) FILTER (WHERE day > current_date - 7), 0)::int AS week
       FROM site_widget_counts
      WHERE tenant_id = ?::uuid AND event = 'view' AND day > current_date - ?
      GROUP BY key_id, origin, listed`,
    [tid(em), WIDGET_KEY_KEEP_DAYS],
  );
  return { rows, seen };
}

export async function listView(a: Caller): Promise<WidgetKeysWire> {
  const { rows, seen } = await inTenant(a, readAll);
  const names = await namesOf(
    rows.flatMap((r) => [
      userRef(r.created_by),
      userRef(r.rotated_by),
      userRef(r.revoked_by),
      userRef(r.connect_by ?? null),
    ]),
  );
  return keysView(rows, seen, names, mayEdit(a));
}

/** `GET /marketing/site/widget-keys` */
export const listWidgetKeys = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/site/widget-keys" },
  async (): Promise<WidgetKeysWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      return listView(a);
    }),
);

interface WidgetKeyCreateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  kind: WidgetKeyKind;
  /** Allowed sites to start with (0 to 10). */
  sites?: string[];
}

/** `POST /marketing/site/widget-keys` — a new key (at most 5 working ones). */
export const createWidgetKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/widget-keys",
  },
  async (req: WidgetKeyCreateRequest): Promise<WidgetKeyWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      if (req.kind !== "live" && req.kind !== "test")
        throw coded.invalidArgument("marketing_widget_key_kind", "A key is live or test");
      const name = nameOrThrow(req.name);
      const sites = [...new Set((req.sites ?? []).map((s) => siteOrThrow(s, req.kind)))];
      if (sites.length > WIDGET_KEY_SITE_LIMIT) throw tooManySites();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createWidgetKey",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            // One writer at a time per academy, so two creates can't both pass the limit.
            await em.execute(`SELECT pg_advisory_xact_lock(hashtext(?))`, [
              `widget-keys:${tid(em)}`,
            ]);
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
            const [r] = await em.execute<KeyRow[]>(
              `INSERT INTO site_widget_keys (tenant_id, id, name, kind, key, sites, created_by)
               VALUES (?::uuid, ?, ?, ?, ?, ?::text[], ?) RETURNING ${COLUMNS}`,
              [tid(em), newId(), name, req.kind, newWidgetKey(req.kind), pgArray(sites), userId(a)],
            );
            return r!;
          });
          await audit(a, "site.widget_key_created", row, req.idempotencyKey, [
            { field: "kind", after: row.kind },
            { field: "sites", after: row.sites.join(", ") || "none" },
          ]);
          return oneView(a, row.id);
        },
      );
    }),
);

export const tooManySites = () =>
  coded.failedPrecondition(
    "marketing_widget_site_limit",
    `One key can hold up to ${WIDGET_KEY_SITE_LIMIT} sites`,
  );

/** One working key as the list shows it. */
async function oneView(a: Caller, id: string): Promise<WidgetKeyWire> {
  const v = await listView(a);
  const k = v.keys.find((x) => x.id === id);
  if (!k) throw notFound();
  return k;
}

interface SitesRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** A site to add (normalised: https, or http://localhost on a test key). */
  add?: string;
  /** A site to remove, exactly as listed. */
  remove?: string;
}

/** `PATCH /marketing/site/widget-keys/:id/sites` — add or remove one allowed site. */
export const changeWidgetKeySites = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/marketing/site/widget-keys/:id/sites",
  },
  async (req: SitesRequest): Promise<WidgetKeyWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      if (!req.add === !req.remove)
        throw coded.invalidArgument("marketing_widget_site_change", "Add or remove one site");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "changeWidgetKeySites",
          key: req.idempotencyKey,
        },
        async () => {
          const { row, before } = await inTenant(a, async (em) => {
            const r = await readKey(em, req.id, true);
            if (r.revoked_at || r.rotated_at) throw notFound();
            let sites = r.sites;
            if (req.add) {
              const site = siteOrThrow(req.add, r.kind);
              if (!sites.includes(site)) {
                if (sites.length >= WIDGET_KEY_SITE_LIMIT) throw tooManySites();
                sites = [...sites, site];
              }
            } else sites = sites.filter((s) => s !== req.remove);
            const [u] = await em.execute<KeyRow[]>(
              `UPDATE site_widget_keys SET sites = ?::text[] WHERE tenant_id = ?::uuid AND id = ?
               RETURNING ${COLUMNS}`,
              [pgArray(sites), tid(em), r.id],
            );
            return { row: u!, before: r.sites };
          });
          if (before.join() !== row.sites.join())
            await audit(a, "site.widget_key_sites_changed", row, req.idempotencyKey, [
              {
                field: "sites",
                before: before.join(", ") || "none",
                after: row.sites.join(", ") || "none",
              },
            ]);
          return oneView(a, row.id);
        },
      );
    }),
);

interface RotateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** true: the old key keeps working 7 days; false: it stops now. */
  grace: boolean;
}

/** `POST /marketing/site/widget-keys/:id/rotate` — a new key with the same name and sites. */
export const rotateWidgetKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/widget-keys/:id/rotate",
  },
  async (req: RotateRequest): Promise<WidgetKeyWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "rotateWidgetKey",
          key: req.idempotencyKey,
        },
        async () => {
          const { old, fresh } = await inTenant(a, async (em) => {
            const r = await readKey(em, req.id, true);
            if (r.revoked_at || r.rotated_at) throw notFound();
            const [f] = await em.execute<KeyRow[]>(
              `INSERT INTO site_widget_keys (tenant_id, id, name, kind, key, sites, dismissed, created_by)
               VALUES (?::uuid, ?, ?, ?, ?, ?::text[], ?::text[], ?) RETURNING ${COLUMNS}`,
              [
                tid(em),
                newId(),
                r.name,
                r.kind,
                newWidgetKey(r.kind),
                pgArray(r.sites),
                pgArray(r.dismissed),
                userId(a),
              ],
            );
            await em.execute(
              `UPDATE site_widget_keys
                  SET rotated_at = now(), rotated_to = ?, rotated_by = ?,
                      grace_until = CASE WHEN ? THEN now() + make_interval(days => ?) ELSE NULL END,
                      revoked_at = CASE WHEN ? THEN NULL ELSE now() END,
                      revoked_by = CASE WHEN ? THEN NULL ELSE ?::uuid END
                WHERE tenant_id = ?::uuid AND id = ?`,
              [
                f!.id,
                userId(a),
                req.grace,
                WIDGET_KEY_GRACE_DAYS,
                req.grace,
                req.grace,
                userId(a),
                tid(em),
                r.id,
              ],
            );
            return { old: r, fresh: f! };
          });
          await audit(a, "site.widget_key_rotated", old, req.idempotencyKey, [
            { field: "rotatedTo", after: `${widgetKeyPrefix(fresh.key)}…` },
            { field: "grace", after: req.grace ? `${WIDGET_KEY_GRACE_DAYS} days` : "none" },
          ]);
          return oneView(a, fresh.id);
        },
      );
    }),
);

interface RevokeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** Why (optional): kept in the audit log with the key's first characters. */
  reason?: string;
}

/**
 * `POST /marketing/site/widget-keys/:id/revoke` — stops at once, no grace, never back on (also
 * "Stop it now" on a rotated key running out). Needs a second factor proved in the last 10
 * minutes (`step_up_required` otherwise): keys decide where the academy's forms can appear.
 */
export const revokeWidgetKey = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/widget-keys/:id/revoke",
  },
  async (req: RevokeRequest): Promise<WidgetKeysWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      requireFreshSecondFactor(a);
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      const reason = String(req.reason ?? "")
        .trim()
        .slice(0, 200);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "revokeWidgetKey",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            const r = await readKey(em, req.id, true);
            if (r.revoked_at) return null;
            await em.execute(
              `UPDATE site_widget_keys SET revoked_at = now(), revoked_by = ?, grace_until =
                 CASE WHEN grace_until IS NOT NULL AND grace_until > now() THEN now() ELSE grace_until END
               WHERE tenant_id = ?::uuid AND id = ?`,
              [userId(a), tid(em), r.id],
            );
            return r;
          });
          if (row)
            await audit(
              a,
              "site.widget_key_revoked",
              row,
              req.idempotencyKey,
              [
                { field: "sites", after: row.sites.join(", ") || "none" },
                { field: "confirmedWith", after: "second factor" },
              ],
              reason || undefined,
            );
          return listView(a);
        },
      );
    }),
);

interface DismissRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  host: string;
}

/** `POST /marketing/site/widget-keys/:id/dismiss` — "Not ours": stop warning about a host. */
export const dismissWidgetHost = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/widget-keys/:id/dismiss",
  },
  async (req: DismissRequest): Promise<WidgetKeyWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      await hit(sendLimits, KEY_WRITE, a.tenantID);
      const host = String(req.host ?? "")
        .trim()
        .toLowerCase();
      if (!/^[a-z0-9.-]{1,253}(:\d{1,5})?$/.test(host))
        throw coded.invalidArgument("marketing_widget_host", "That isn't a site address");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "dismissWidgetHost",
          key: req.idempotencyKey,
        },
        async () => {
          const row = await inTenant(a, async (em) => {
            const r = await readKey(em, req.id, true);
            if (r.revoked_at || r.rotated_at) throw notFound();
            if (!r.dismissed.includes(host))
              await em.execute(
                `UPDATE site_widget_keys SET dismissed = (array_append(dismissed, ?))[greatest(1, cardinality(dismissed) - 48):]
                  WHERE tenant_id = ?::uuid AND id = ?`,
                [host, tid(em), r.id],
              );
            return r;
          });
          await audit(a, "site.widget_host_dismissed", row, req.idempotencyKey, [
            { field: "host", after: host },
          ]);
          return oneView(a, row.id);
        },
      );
    }),
);

// --- usage -----------------------------------------------------------------------------------------

interface CountRow {
  origin: string;
  widget: string;
  listed: boolean;
  event: WidgetEvent;
  n: number;
  last_seen_at: Date;
  before: boolean;
}

/** The Usage tab from the period's counts (pure; exported for tests). */
export function usageView(
  days: 7 | 30,
  rows: readonly CountRow[],
  sitesAllowed: number,
  now = Date.now(),
): WidgetUsageWire {
  const sum = (f: (r: CountRow) => boolean) => rows.filter(f).reduce((t, r) => t + r.n, 0);
  const now_ = rows.filter((r) => !r.before);
  const sites = new Map<string, CountRow[]>();
  for (const r of now_)
    sites.set(widgetSiteHost(r.origin), [...(sites.get(widgetSiteHost(r.origin)) ?? []), r]);
  const bySite = [...sites].map(([host, rs]) => {
    const t = (f: (r: CountRow) => boolean) => rs.filter(f).reduce((s, r) => s + r.n, 0);
    const views = t((r) => r.listed && r.event === "view");
    const shown = t((r) => !r.listed && r.event === "view");
    return {
      host,
      widgets: [...new Set(rs.filter((r) => r.event === "view").map((r) => r.widget))],
      views: widgetCount(views),
      requests: widgetCount(t((r) => r.listed && r.event === "sent")),
      lastSeenAt: new Date(
        Math.max(...rs.map((r) => new Date(r.last_seen_at).getTime())),
      ).toISOString(),
      listed: views > 0 || shown === 0,
      linkShown: widgetCount(shown),
      _views: views,
    };
  });
  bySite.sort((x, y) => y._views - x._views || x.host.localeCompare(y.host));
  const widgets = [...new Set(now_.map((r) => r.widget))];
  const byWidget = widgets
    .map((widget) => {
      const t = (e: WidgetEvent) =>
        sum((r) => !r.before && r.listed && r.widget === widget && r.event === e);
      return {
        widget,
        views: t("view"),
        started: t("started"),
        sent: t("sent"),
        filtered: t("filter"),
        booked: t("book"),
      };
    })
    .sort((x, y) => y.views - x.views)
    .map((w) => ({
      widget: w.widget,
      views: widgetCount(w.views),
      started: widgetCount(w.started),
      sent: widgetCount(w.sent),
      filtered: widgetCount(w.filtered),
      booked: widgetCount(w.booked),
    }));
  const total = (before: boolean, e: WidgetEvent) =>
    widgetCount(sum((r) => r.before === before && r.listed && r.event === e));
  return {
    days,
    from: new Date(now - (days - 1) * DAY_MS).toISOString().slice(0, 10),
    to: new Date(now).toISOString().slice(0, 10),
    views: total(false, "view"),
    viewsBefore: total(true, "view"),
    requests: total(false, "sent"),
    requestsBefore: total(true, "sent"),
    confirmed: total(false, "confirmed"),
    filtered: total(false, "filter"),
    filteredBefore: total(true, "filter"),
    booked: total(false, "book"),
    bookedBefore: total(true, "book"),
    sitesShowing: bySite.filter((s) => s._views > 0).length,
    sitesAllowed,
    bySite: bySite.map(({ _views: _, ...s }) => s),
    byWidget,
  };
}

/** `GET /marketing/site/widget-usage?days=7|30` */
export const widgetUsage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/marketing/site/widget-usage",
  },
  async (req: { days?: Query<"days"> }): Promise<WidgetUsageWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      const days = Number(req.days) === 7 ? 7 : 30;
      const { rows, keys } = await inTenant(a, async (em) => ({
        rows: await em.execute<CountRow[]>(
          `SELECT origin, widget, listed, event, sum(n)::int AS n, max(last_seen_at) AS last_seen_at,
                  day <= current_date - ? AS before
             FROM site_widget_counts
            WHERE tenant_id = ?::uuid AND day > current_date - ?
            GROUP BY origin, widget, listed, event, day <= current_date - ?`,
          [days, tid(em), days * 2, days],
        ),
        keys: await em.execute<{ sites: string[] }[]>(
          `SELECT sites FROM site_widget_keys WHERE tenant_id = ?::uuid AND ${WORKING_SQL}`,
          [tid(em)],
        ),
      }));
      return usageView(days, rows, new Set(keys.flatMap((k) => k.sites)).size);
    }),
);

// --- Check my site ---------------------------------------------------------------------------------

/** The loader on a page, its version and the key beside it (pure; exported for tests). */
export function inspectPage(html: string): { version: string; key: string | null }[] {
  const out: { version: string; key: string | null }[] = [];
  for (const tag of html.slice(0, 2_000_000).matchAll(/<script\b[^>]*>/gi)) {
    const src = /\ssrc\s*=\s*["']?([^"'\s>]+)/i.exec(tag[0])?.[1] ?? "";
    const m = /\/embed\/v(1(?:\.\d+\.\d+)?)\/loader\.js(?:[?#]|$)/.exec(src);
    if (!m) continue;
    const key = /\sdata-key\s*=\s*["']?([^"'\s>]+)/i.exec(tag[0])?.[1] ?? null;
    out.push({
      version: m[1] === "1" ? WIDGET_LOADER_VERSION : m[1]!,
      key: widgetKeyKind(key) ? key : null,
    });
  }
  return out;
}

/** The ranges our server must never open (private, loopback, link-local, reserved): v4 and v6. */
const FORBIDDEN = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  FORBIDDEN.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const)
  FORBIDDEN.addSubnet(net, prefix, "ipv6");

/**
 * True for an address our server must never open. IPv4-mapped IPv6 addresses in any spelling
 * (`::ffff:127.0.0.1`, `::ffff:7f00:1`, `0:0:0:0:0:ffff:7f00:1`) are read as the IPv4 address they
 * carry; anything that is not an IP address at all is refused.
 */
export function privateAddress(ip: string): boolean {
  const v = ip.trim().replace(/^\[|\]$/g, "");
  const kind = isIP(v);
  if (kind === 0) return true;
  return FORBIDDEN.check(v, kind === 4 ? "ipv4" : "ipv6");
}

const PAGE_MAX_BYTES = 1_000_000;
const PAGE_TIMEOUT_MS = 6_000;

/**
 * Open a page from our server: https on the default port only, a public address only (checked
 * on the address actually connected to, so a name can't be pointed elsewhere between the check
 * and the request), no cookies sent, at most 1 MB read, 6 s, up to 3 redirects to https pages.
 */
/** The network calls the page reader makes (a holder, so the tests can answer without a network). */
export const pageNet = { request: httpsRequest, lookup };

/**
 * The connection's address lookup: every address the name has must be public, and the answer has
 * the shape Node asked for (`all: true` an array, otherwise address + family).
 */
export function publicLookup(host: string, opts: unknown, cb: unknown): void {
  pageNet
    .lookup(host, { all: true })
    .then((addrs) => {
      const ok = addrs.find((x) => !privateAddress(x.address));
      if (!ok || addrs.some((x) => privateAddress(x.address)))
        return (cb as (e: Error) => void)(new Error("address not allowed"));
      // Node asks for every address (`all: true`) on a connection that tries more than one
      // family, and for one otherwise; the answer has the shape that was asked for.
      if ((opts as { all?: boolean } | undefined)?.all)
        return (cb as (e: null, a: { address: string; family: number }[]) => void)(null, [
          { address: ok.address, family: ok.family },
        ]);
      (cb as (e: null, a: string, f: number) => void)(null, ok.address, ok.family);
    })
    .catch((e: Error) => (cb as (e: Error) => void)(e));
}

async function readPage(url: string, hops = 0): Promise<string | null> {
  const u = new URL(url);
  // An IP literal is never opened, in any spelling: `new URL` keeps an IPv6 literal in brackets
  // (`[::1]`), which `isIP` does not recognise, so the brackets come off first (SI23).
  if (
    u.protocol !== "https:" ||
    (u.port && u.port !== "443") ||
    isIP(u.hostname.replace(/^\[|\]$/g, ""))
  )
    return null;
  return new Promise((resolve) => {
    const req = pageNet.request(
      u,
      {
        method: "GET",
        timeout: PAGE_TIMEOUT_MS,
        headers: { "user-agent": "Academorix site check", accept: "text/html" },
        lookup: publicLookup,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location && hops < 3) {
          res.resume();
          let next: string;
          try {
            next = new URL(res.headers.location, u).toString();
          } catch {
            return resolve(null);
          }
          return void readPage(next, hops + 1).then(resolve, () => resolve(null));
        }
        if (status !== 200) {
          res.resume();
          return resolve(null);
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > PAGE_MAX_BYTES) {
            res.destroy();
            return resolve(Buffer.concat(chunks).toString("utf8"));
          }
          chunks.push(c);
        });
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        res.on("error", () => resolve(null));
      },
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
    req.end();
  });
}

/** How "Check my site" opens a page (a holder, so the tests can answer for the internet). */
export const pageReader = { read: readPage };

/** `POST /marketing/site/widget-check` — "Check my site". */
export const checkWidgetPage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/site/widget-check",
  },
  async (req: { url: string }): Promise<WidgetCheckWire> =>
    guard(async () => {
      const a = editor();
      await requireWidgets();
      const raw = String(req.url ?? "").trim();
      let url: URL;
      try {
        url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
      } catch {
        throw coded.invalidArgument("marketing_widget_check_address", "That isn't a web address");
      }
      if (url.protocol !== "https:" || url.username || url.password || raw.length > 2000)
        throw coded.invalidArgument("marketing_widget_check_address", SITE_PROBLEMS.https);
      url.hash = "";
      url.search = "";
      const site = normaliseWidgetSite(url.origin, "live");
      if ("problem" in site)
        throw coded.invalidArgument("marketing_widget_check_address", SITE_PROBLEMS[site.problem]);
      await hit(sendLimits, CHECK_TENANT, a.tenantID);
      const keys = await inTenant(a, (em) =>
        em.execute<KeyRow[]>(
          `SELECT ${COLUMNS} FROM site_widget_keys WHERE tenant_id = ?::uuid AND ${WORKING_SQL}`,
          [tid(em)],
        ),
      );
      const html = await pageReader.read(url.toString()).catch(() => null);
      const base = { url: url.toString(), site: site.site, checkedAt: new Date().toISOString() };
      if (html === null)
        return { ...base, outcome: "unreachable", version: null, kind: null, keyId: null };
      const found = inspectPage(html)
        .map((f) => ({ ...f, row: keys.find((k) => k.key === f.key) }))
        .filter((f) => f.row);
      const hit_ =
        found.find((f) => f.row!.sites.some((s) => widgetOriginMatches(s, url.origin))) ?? found[0];
      if (!hit_) return { ...base, outcome: "not_found", version: null, kind: null, keyId: null };
      const listed = hit_.row!.sites.some((s) => widgetOriginMatches(s, url.origin));
      return {
        ...base,
        outcome: listed ? "found" : "not_listed",
        version: hit_.version,
        kind: hit_.row!.kind,
        keyId: hit_.row!.id,
      };
    }),
);

// --- the sites Worker --------------------------------------------------------------------------------

/** The academy of a site host and a working key of it, or null (the same for every miss). */
export async function keyFor(
  host: string,
  key: string,
  working: boolean,
): Promise<{ tenantId: string; row: KeyRow } | null> {
  if (!host || host.length > 253 || !widgetKeyKind(key)) return null;
  const { academy } = await tenancy.academyProfile({ siteHost: host });
  if (!academy) return null;
  const [row] = await withTenant(await getOrm(), { tenantID: academy.id }, (em) =>
    em.execute<KeyRow[]>(
      `SELECT ${COLUMNS} FROM site_widget_keys WHERE tenant_id = ?::uuid AND key = ?
         ${working ? `AND ${WORKING_SQL}` : ""}`,
      [tid(em), key],
    ),
  );
  return row ? { tenantId: academy.id, row } : null;
}

/**
 * `GET /sites/widget-access?host=&key=` — PUBLIC on purpose, for the sites Worker: the allowed
 * sites of a working key of the academy at `host` (study 03 §8). The Worker opens
 * `frame-ancestors` to the embedding page's origin only when it is on this list. not_found for
 * an unknown host or key, a key of another academy, a revoked key or one whose grace ended.
 * Holds nothing but public facts (the academy's own sites); never sets or reads a cookie.
 */
export const widgetAccess = api(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/sites/widget-access" },
  async (req: { host: Query<"host">; key: Query<"key"> }): Promise<WidgetAccessWire> =>
    guard(async () => {
      await hitIp(sendLimits, ACCESS_IP);
      const key = String(req.key ?? "");
      if (widgetKeyKind(key)) await hit(sendLimits, ACCESS_KEY, `${key}:${clientIp()}`);
      const found = await keyFor(String(req.host ?? "").toLowerCase(), key, true);
      if (!found) throw coded.notFound("marketing_widget_key_not_found", "not found");
      return { sites: found.row.sites, test: found.row.kind === "test" };
    }),
);

/** Count one widget event on an embedding origin (frames from the Worker; forms count steps). */
export async function countWidgetEvent(input: {
  host: string;
  key: string;
  widget: string;
  /** The embedding page's origin (`https://www.elitesports.example`). */
  parent: string;
  event: WidgetEvent;
}): Promise<void> {
  // Only the widgets that exist are counted: a stranger naming any 24 letters would keep a row 400 days (SI24).
  if (!WIDGET_EVENTS.includes(input.event) || !isSavedWidgetKind(input.widget)) return;
  let origin: string;
  try {
    const u = new URL(input.parent);
    if (u.protocol !== "https:" && u.protocol !== "http:") return;
    origin = u.origin;
  } catch {
    return;
  }
  if (origin.length > 260) return;
  // Counted for a stopped key too (within its 90 days): "still pasted on …" on the Keys tab.
  const found = await keyFor(input.host.toLowerCase(), input.key, false);
  if (!found) return;
  const { row } = found;
  const listed = isWorking(row) && row.sites.some((s) => widgetOriginMatches(s, origin));
  await withTenant(await getOrm(), { tenantID: found.tenantId }, async (em) => {
    // The key and the host are public, so anyone can name any origin: past 50 distinct origins a
    // day for one key, every further one is counted in one "other" bucket (the table can't be
    // grown without limit by a stranger; the Keys tab still shows "pasted elsewhere"). That holds
    // for an origin that only matches a wildcard site (`https://*.camps.example`, any label is
    // free to name) just as for an unlisted one (F8); a site named exactly is at most ten per
    // key and is never folded. Listed and unlisted origins are counted apart, like their rows.
    // The table holds the same rule itself (trigger site_widget_counts_cap, migration 53, under a
    // lock per academy and day), so requests at once or a write that skips this code cannot pass it.
    const exactSites = isWorking(row) ? row.sites.filter((s) => !s.includes("*")) : [];
    const exactlyListed = listed && exactSites.some((s) => widgetOriginMatches(s, origin));
    let at = origin;
    if (!exactlyListed) {
      const seen = await em.execute<{ one: number }[]>(
        `SELECT 1 AS one FROM site_widget_counts
          WHERE tenant_id = ?::uuid AND day = current_date AND key_id = ? AND listed = ?
            AND origin = ? LIMIT 1`,
        [tid(em), row.id, listed, origin],
      );
      if (seen.length === 0) {
        const today = await em.execute<{ origin: string }[]>(
          `SELECT DISTINCT origin FROM site_widget_counts
            WHERE tenant_id = ?::uuid AND day = current_date AND key_id = ? AND listed = ?
              AND origin <> ?`,
          [tid(em), row.id, listed, OTHER_ORIGIN],
        );
        // The key's exact sites are not part of the stranger's count.
        const n = today.filter(
          (r) => !exactSites.some((s) => widgetOriginMatches(s, r.origin)),
        ).length;
        if (n >= UNLISTED_ORIGINS_PER_DAY) at = OTHER_ORIGIN;
        else {
          // And across the academy's keys (F8): five keys of fifty is the most a day can hold.
          const [{ total } = { total: 0 }] = await em.execute<{ total: number }[]>(
            `SELECT count(DISTINCT (key_id, origin))::int AS total FROM site_widget_counts
              WHERE tenant_id = ?::uuid AND day = current_date AND listed = ? AND origin <> ?`,
            [tid(em), listed, OTHER_ORIGIN],
          );
          if (total >= UNLISTED_ORIGINS_PER_DAY_ACADEMY) at = OTHER_ORIGIN;
        }
      }
    }
    await em.execute(
      `INSERT INTO site_widget_counts (tenant_id, day, key_id, origin, widget, listed, event, n, last_seen_at)
       VALUES (?::uuid, current_date, ?, ?, ?, ?, ?, 1, now())
       ON CONFLICT (tenant_id, day, key_id, origin, widget, listed, event)
       DO UPDATE SET n = site_widget_counts.n + 1, last_seen_at = now()`,
      [tid(em), row.id, at, input.widget, listed, input.event],
    );
    if (listed && input.event === "view")
      await em.execute(
        `UPDATE site_widget_keys SET last_used_at = now()
          WHERE tenant_id = ?::uuid AND id = ?
            AND (last_used_at IS NULL OR last_used_at < now() - interval '5 minutes')`,
        [tid(em), row.id],
      );
  });
}

interface SeenRequest {
  /** The sites Worker's bearer (`SitesFormsToken`), as on the forms. */
  workerToken?: Header<"X-Sites-Forms-Token">;
  host: string;
  key: string;
  widget: string;
  parent: string;
  /** "filter": a timetable filter used; "book": "Book a place" pressed in the frame. */
  event?: "view" | "filter" | "book";
}

/**
 * `POST /sites/widget-seen` — no sign-in, for the sites Worker only: one frame render (or a
 * timetable filter) on an embedding site, counted per key, site, widget and day. Accepted only
 * with the Worker's bearer (`X-Sites-Forms-Token`, the forms' `SitesFormsToken`; anything else
 * answers not_found like an unknown site, CTO ruling 28 Nov), within `SITE_SEEN_BODY_LIMIT`, rate
 * limited per network and per key, the academy read from the site host. With the bearer it answers
 * the same whatever it was given (nothing to learn from it); never stores an IP or a visitor id.
 */
export const widgetSeen = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/sites/widget-seen",
    bodyLimit: 8192, // 2 × SITE_SEEN_BODY_LIMIT (a literal: Encore reads the options statically)
    sensitive: true,
  },
  async (req: SeenRequest): Promise<{ ok: true }> =>
    guard(async () => {
      if (!sitesWorkerAuthorised(req.workerToken))
        throw coded.notFound("marketing_site_not_found", "site not found");
      requireBodyWithin(req, SITE_SEEN_BODY_LIMIT);
      await hitIp(sendLimits, SEEN_IP);
      const key = String(req.key ?? "");
      if (!widgetKeyKind(key)) return { ok: true };
      await hit(sendLimits, SEEN_KEY, `${key}:${clientIp()}`);
      await countWidgetEvent({
        host: String(req.host ?? ""),
        key,
        widget: String(req.widget ?? ""),
        parent: String(req.parent ?? ""),
        event: req.event === "filter" || req.event === "book" ? req.event : "view",
      });
      return { ok: true };
    }),
);

// --- clean-up --------------------------------------------------------------------------------------

/** Delete keys stopped more than 90 days ago and counts older than 400 days (one academy). */
export async function sweepWidgetKeys(tenantId: string): Promise<{ keys: number; counts: number }> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const keys = await em.execute<{ id: string }[]>(
      `DELETE FROM site_widget_keys
        WHERE tenant_id = ?::uuid
          AND (revoked_at IS NOT NULL OR rotated_at IS NOT NULL)
          AND coalesce(revoked_at, grace_until, rotated_at) < now() - make_interval(days => ?)
        RETURNING id`,
      [tid(em), WIDGET_KEY_KEEP_DAYS],
    );
    const counts = await em.execute<{ n: number }[]>(
      `WITH d AS (DELETE FROM site_widget_counts WHERE tenant_id = ?::uuid
         AND (day < current_date - ? OR key_id = ANY(?::text[])) RETURNING 1)
       SELECT count(*)::int AS n FROM d`,
      [tid(em), COUNTS_KEEP_DAYS, pgArray(keys.map((k) => k.id))],
    );
    return { keys: keys.length, counts: counts[0]?.n ?? 0 };
  });
}

export const runWidgetKeySweep = api(
  { expose: false, method: "POST", path: "/internal/marketing/widget-keys/sweep" },
  async (): Promise<{ tenants: number }> => {
    let tenants = 0;
    for (const tenantId of await knownTenants())
      try {
        await sweepWidgetKeys(tenantId);
        tenants++;
      } catch (e) {
        error("widget keys: sweep failed for an academy", {
          tenant: tenantId,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { tenants };
  },
);

export const _widgetKeySweep = new CronJob("marketing-widget-keys-sweep", {
  title: "Website widget keys: delete keys stopped 90 days ago and old usage counts",
  every: "24h",
  endpoint: runWidgetKeySweep,
});

/** A Postgres text[] literal of plain values (sites, hosts and ids have no quote or comma). */
export function pgArray(values: readonly string[]): string {
  return `{${values.map((v) => `"${v.replace(/["\\]/g, "")}"`).join(",")}}`;
}
