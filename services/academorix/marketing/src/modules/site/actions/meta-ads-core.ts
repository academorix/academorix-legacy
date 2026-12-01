import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { pkcePair, randomToken, sha256Hex } from "@academorix/backend-kit/token-crypto";

import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { metaAdsConfig, metaAdsKeyring, metaAdsReturnUrl } from "./meta-ads-config";
import { hasAdsApp, metaAdsOn } from "./meta-ads-gates";
import {
  exchangeMetaCode,
  listMetaAdAccounts,
  listMetaPages,
  metaAuthorizeUrl,
  metaPageInstagramName,
  type MetaAdAccount,
  type MetaToken,
} from "./meta-ads-graph";
import { getOrm } from "../../../database/orm";
import { tid } from "../../campaigns/services/tenant-sql.service";

/*
 * The Meta ad-account connector's engine (ACA-1521): the OAuth state, the sealed token, the
 * connection row and the choice of ad account and page. One connection per academy.
 *
 *   connect   state (32 random bytes; only its SHA-256 is stored) + PKCE verifier sealed beside it,
 *             10 minutes, bound to the academy and the member → Meta's consent screen
 *   callback  PUBLIC: the state is consumed once (atomic UPDATE … RETURNING), the switch and the
 *             add-on are asked again for that academy, the code is exchanged server side, the
 *             long-lived token is sealed (AES-256-GCM, associated data = academy + a fresh
 *             connection key), the ad accounts and pages are listed (ids kept server side, each
 *             behind a random choice id), 302 → the console's Marketing settings; an ad account a
 *             boost may be spending in is kept (refused, `in_use`, when this login can't reach it)
 *   instagram the chosen page's Instagram account by its @username only (round 2, D5), asked of Meta
 *             when the page is chosen, best effort; cleared when the page changes and on disconnect
 *   token     only through `metaTokenFor`: a missing, expired or refused token flags the
 *             connection `needs_reconnect` and purges what was stored
 *   purge     disconnect, Meta's code 190 and tenant erasure leave no token behind
 *
 * Tenant and member always come from AuthData or from the stored state, never from a request.
 */

export const STATE_TTL_MS = 10 * 60_000;

export type MetaConnectionStatus = "pending" | "connected" | "needs_reconnect" | "disconnected";

export interface MetaChoice {
  choice: string;
  kind: "account" | "page";
  id: string;
  name: string;
  currency: string | null;
  active: boolean;
}

export interface MetaConnectionRow {
  status: MetaConnectionStatus;
  statusReason: string | null;
  connectionKey: string;
  tokenKeyId: string | null;
  tokenBlob: string | null;
  tokenExpiresAt: Date | null;
  choices: MetaChoice[];
  adAccountId: string | null;
  adAccountName: string | null;
  adAccountCurrency: string | null;
  pageId: string | null;
  pageName: string | null;
  /** The chosen page's Instagram account, its @username only (migration 56), or null. */
  instagramName: string | null;
  connectedBy: string | null;
  connectedAt: Date | null;
  disconnectedBy: string | null;
  disconnectedAt: Date | null;
  version: number;
}

interface ConnectionSql {
  status: string;
  status_reason: string | null;
  connection_key: string;
  token_key_id: string | null;
  token_blob: string | null;
  token_expires_at: Date | string | null;
  choices: unknown;
  ad_account_id: string | null;
  ad_account_name: string | null;
  ad_account_currency: string | null;
  page_id: string | null;
  page_name: string | null;
  instagram_name: string | null;
  connected_by: string | null;
  connected_at: Date | string | null;
  disconnected_by: string | null;
  disconnected_at: Date | string | null;
  version: number;
}

const COLUMNS = `status, status_reason, connection_key, token_key_id, token_blob, token_expires_at, choices,
  ad_account_id, ad_account_name, ad_account_currency, page_id, page_name, instagram_name,
  connected_by::text AS connected_by, connected_at, disconnected_by::text AS disconnected_by,
  disconnected_at, version`;

const STATUSES: readonly MetaConnectionStatus[] = [
  "pending",
  "connected",
  "needs_reconnect",
  "disconnected",
];

const statusOf = (s: string): MetaConnectionStatus =>
  STATUSES.find((x) => x === s) ?? "disconnected";

const dateOf = (v: Date | string | null): Date | null => (v ? new Date(v) : null);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The stored choices, read defensively (a row written by an older build parses or is dropped). */
export function parseChoices(raw: unknown): MetaChoice[] {
  const list = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(list)) return [];
  const out: MetaChoice[] = [];
  for (const c of list) {
    if (!isRecord(c)) continue;
    const kind = c.kind === "account" || c.kind === "page" ? c.kind : null;
    if (!kind || typeof c.choice !== "string" || typeof c.id !== "string") continue;
    out.push({
      choice: c.choice,
      kind,
      id: c.id,
      name: typeof c.name === "string" ? c.name : "",
      currency: typeof c.currency === "string" ? c.currency : null,
      active: c.active === true,
    });
  }
  return out;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function toRow(r: ConnectionSql): MetaConnectionRow {
  return {
    status: statusOf(r.status),
    statusReason: r.status_reason,
    connectionKey: r.connection_key,
    tokenKeyId: r.token_key_id,
    tokenBlob: r.token_blob,
    tokenExpiresAt: dateOf(r.token_expires_at),
    choices: parseChoices(r.choices),
    adAccountId: r.ad_account_id,
    adAccountName: r.ad_account_name,
    adAccountCurrency: r.ad_account_currency,
    pageId: r.page_id,
    pageName: r.page_name,
    instagramName: r.instagram_name,
    connectedBy: r.connected_by ? toPublicId("user", r.connected_by) : null,
    connectedAt: dateOf(r.connected_at),
    disconnectedBy: r.disconnected_by ? toPublicId("user", r.disconnected_by) : null,
    disconnectedAt: dateOf(r.disconnected_at),
    version: r.version,
  };
}

/** The academy's connection row (inside `withTenant`), or null before the first connect. */
export async function loadMetaConnection(em: EntityManager): Promise<MetaConnectionRow | null> {
  const rows = await em.execute<ConnectionSql[]>(
    `SELECT ${COLUMNS} FROM meta_ad_connections WHERE tenant_id = ?::uuid`,
    [tid(em)],
  );
  const r = rows[0];
  return r ? toRow(r) : null;
}

/** Ready to run an advert: connected, a token, an active ad account and a page chosen. */
export const metaReady = (c: MetaConnectionRow | null): boolean =>
  !!c &&
  c.status === "connected" &&
  !!c.tokenBlob &&
  !!c.adAccountId &&
  !!c.pageId &&
  !!c.adAccountCurrency;

// --- tokens ------------------------------------------------------------------------------------------

const aad = (tenantUuid: string, connectionKey: string) =>
  `meta-ads:${tenantUuid}:${connectionKey}`;

export function sealMetaToken(tenantUuid: string, connectionKey: string, t: MetaToken) {
  const s = metaAdsKeyring().seal(JSON.stringify(t), aad(tenantUuid, connectionKey));
  return { keyId: s.keyId, blob: s.blob, expiresAt: new Date(t.expiresAt) };
}

export function openMetaToken(tenantUuid: string, c: MetaConnectionRow): MetaToken | null {
  if (!c.tokenBlob || !c.tokenKeyId) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(
      metaAdsKeyring().open(
        { keyId: c.tokenKeyId, blob: c.tokenBlob },
        aad(tenantUuid, c.connectionKey),
      ),
    );
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.accessToken !== "string") return null;
  const expiresAt = typeof parsed.expiresAt === "number" ? parsed.expiresAt : 0;
  return { accessToken: parsed.accessToken, expiresAt };
}

export class MetaReconnectRequired extends Error {
  constructor() {
    super("the Meta ad account needs to be connected again");
    this.name = "MetaReconnectRequired";
  }
}

export interface MetaUse {
  token: string;
  connection: MetaConnectionRow;
}

/**
 * The academy's usable token and connection. An expired or unreadable token flags the connection
 * `needs_reconnect` (and purges it) before refusing; `requireReady` also needs an account and page.
 */
export async function metaTokenFor(tenantId: string, requireReady = true): Promise<MetaUse> {
  const orm = await getOrm();
  const found = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    c: await loadMetaConnection(em),
    tenantUuid: tid(em),
  }));
  const c = found.c;
  if (!c || c.status !== "connected") throw new MetaReconnectRequired();
  const t = openMetaToken(found.tenantUuid, c);
  if (!t || t.expiresAt <= Date.now()) {
    await flagMetaReconnect(tenantId, "Meta access ended: connect the ad account again");
    throw new MetaReconnectRequired();
  }
  if (requireReady && !metaReady(c)) throw new MetaReconnectRequired();
  return { token: t.accessToken, connection: c };
}

/** Meta refused the token (code 190) or it ran out: purge it and ask for a new connect. */
export async function flagMetaReconnect(tenantId: string, reason: string): Promise<void> {
  const orm = await getOrm();
  const changed = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ version: number }[]>(
      `UPDATE meta_ad_connections
          SET status = 'needs_reconnect', status_reason = ?, token_key_id = NULL, token_blob = NULL,
              token_expires_at = NULL, updated_at = now(), version = version + 1
        WHERE tenant_id = ?::uuid AND status = 'connected'
        RETURNING version`,
      [reason.slice(0, 200), tid(em)],
    );
    return rows.length > 0;
  });
  if (!changed) return;
  await recordAudit(authAs({ tenantID: tenantId, name: "Meta ad-account connector" }), tenantId, {
    action: "meta_ads.flagged",
    scopePath: "root",
    target: { type: "meta_ad_connection", id: "meta", label: "Meta" },
    reason,
  });
}

// --- connect ------------------------------------------------------------------------------------------

/** Start a connect for the caller's academy: the state row and Meta's consent URL. */
export async function startMetaConnect(
  tenantId: string,
  userId: string,
): Promise<{ authorizeUrl: string; expiresAt: string }> {
  const orm = await getOrm();
  const state = randomToken();
  const hash = sha256Hex(state);
  const pk = pkcePair();
  const sealed = metaAdsKeyring().seal(pk.verifier, `meta-ads-verifier:${hash}`);
  const expiresAt = new Date(Date.now() + STATE_TTL_MS);
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO meta_ad_connections (tenant_id, status, connection_key, updated_at, version)
       VALUES (?::uuid, 'pending', ?, now(), 1)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tid(em), randomToken(18)],
    );
  });
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO meta_ad_oauth_states (state_hash, tenant_id, user_id, verifier_key_id, verifier_blob,
                                         expires_at, created_at)
       VALUES (?, ?::uuid, ?::uuid, ?, ?, ?, now())`,
      [
        hash,
        fromPublicId("tenant", tenantId),
        fromPublicId("user", userId),
        sealed.keyId,
        sealed.blob,
        expiresAt,
      ],
    ),
  );
  return {
    authorizeUrl: metaAuthorizeUrl(state, pk.challenge),
    expiresAt: expiresAt.toISOString(),
  };
}

export interface MetaCallbackOutcome {
  status: 302 | 400;
  location: string | null;
  outcome: "connected" | "failed" | "refused" | "invalid";
}

/** The console address the browser lands on, with a word for the screen (never a token or id). */
function back(word: "connected" | "failed" | "cancelled" | "unavailable" | "in_use"): string {
  return `${metaAdsReturnUrl()}?metaAds=${word}`;
}

/**
 * The ad accounts a boost may be spending in (inside `withTenant`): launching or running Meta
 * boosts. A launch that has not stored its account yet is building in `current`. While this is not
 * empty the academy's ad account must not change, or Academorix could no longer pause those adverts.
 */
export async function accountsInUse(em: EntityManager, current: string | null): Promise<string[]> {
  const rows = await em.execute<{ meta_ad_account_id: string | null }[]>(
    `SELECT DISTINCT meta_ad_account_id FROM boosts
      WHERE tenant_id = ?::uuid AND meta IS NOT NULL AND state IN ('launching', 'active')`,
    [tid(em)],
  );
  const out = new Set<string>();
  for (const r of rows) {
    const id = r.meta_ad_account_id ?? current;
    if (id) out.add(id);
  }
  return [...out];
}

/** The public callback's logic (exported for tests, which drive it with the fake Graph). */
export async function handleMetaCallback(q: {
  code?: string | null;
  state?: string | null;
  error?: string | null;
}): Promise<MetaCallbackOutcome> {
  const state = q.state ?? "";
  if (!state || state.length > 200) return { status: 400, location: null, outcome: "invalid" };
  const hash = sha256Hex(state);
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<
      { tenant_id: string; user_id: string; verifier_key_id: string; verifier_blob: string }[]
    >(
      `UPDATE meta_ad_oauth_states SET completed_at = now()
        WHERE state_hash = ? AND completed_at IS NULL AND expires_at > now()
        RETURNING tenant_id::text, user_id::text, verifier_key_id, verifier_blob`,
      [hash],
    ),
  );
  const s = rows[0];
  if (!s) return { status: 400, location: null, outcome: "invalid" };
  const finish = (o: "connected" | "failed" | "refused") =>
    withGlobal(orm, (em) =>
      em.execute("UPDATE meta_ad_oauth_states SET outcome = ? WHERE state_hash = ?", [o, hash]),
    );
  const tenantId = toPublicId("tenant", s.tenant_id);
  const userId = toPublicId("user", s.user_id);
  if (q.error || !q.code) {
    await finish("failed");
    return { status: 302, location: back("cancelled"), outcome: "failed" };
  }
  // The switch or the add-on may have ended in the ten minutes since the press: ask again.
  if (!(await metaAdsOn(tenantId)) || !(await hasAdsApp(tenantId))) {
    await finish("refused");
    return { status: 302, location: back("unavailable"), outcome: "refused" };
  }
  try {
    const verifier = metaAdsKeyring().open(
      { keyId: s.verifier_key_id, blob: s.verifier_blob },
      `meta-ads-verifier:${hash}`,
    );
    const token = await exchangeMetaCode(q.code, verifier);
    const [accounts, pages] = await Promise.all([
      listMetaAdAccounts(token.accessToken),
      listMetaPages(token.accessToken),
    ]);
    const choices: MetaChoice[] = [
      ...accounts.map((x): MetaChoice => ({
        choice: randomToken(12),
        kind: "account",
        id: x.id,
        name: x.name,
        currency: x.currency,
        active: x.active,
      })),
      ...pages.map((p): MetaChoice => ({
        choice: randomToken(12),
        kind: "page",
        id: p.id,
        name: p.name,
        currency: null,
        active: true,
      })),
    ];
    // One active account and one page: nothing to choose, use them.
    const activeAccounts = accounts.filter((x) => x.active);
    const page = pages.length === 1 ? pages[0] : undefined;
    // The used page's Instagram account, by name only; best effort (null never stops the connect).
    const instagramName = page ? await metaPageInstagramName(token.accessToken, page.id) : null;
    const stored = await withTenant(orm, { tenantID: tenantId }, async (em) => {
      // A boost may be spending in the academy's ad account: keep that account so its advert can
      // still be paused, and refuse the connect when this Meta login can't reach it.
      const was = await loadMetaConnection(em);
      const inUse = await accountsInUse(em, was?.adAccountId ?? null);
      let account: MetaAdAccount | undefined;
      if (inUse.length > 0) {
        account = inUse.length === 1 ? accounts.find((x) => x.id === inUse[0]) : undefined;
        if (!account) return false;
      } else account = activeAccounts.length === 1 ? activeAccounts[0] : undefined;
      const key = randomToken(18);
      const sealed = sealMetaToken(tid(em), key, token);
      await em.execute(
        `INSERT INTO meta_ad_connections (tenant_id, status, status_reason, connection_key, token_key_id,
                token_blob, token_expires_at, choices, ad_account_id, ad_account_name, ad_account_currency,
                page_id, page_name, instagram_name, connected_by, connected_at, updated_at, version)
         VALUES (?::uuid, 'connected', NULL, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?, ?, ?, ?::uuid, now(), now(), 1)
         ON CONFLICT (tenant_id) DO UPDATE SET
           status = 'connected', status_reason = NULL, connection_key = EXCLUDED.connection_key,
           token_key_id = EXCLUDED.token_key_id, token_blob = EXCLUDED.token_blob,
           token_expires_at = EXCLUDED.token_expires_at, choices = EXCLUDED.choices,
           ad_account_id = EXCLUDED.ad_account_id, ad_account_name = EXCLUDED.ad_account_name,
           ad_account_currency = EXCLUDED.ad_account_currency, page_id = EXCLUDED.page_id,
           page_name = EXCLUDED.page_name, instagram_name = EXCLUDED.instagram_name,
           connected_by = EXCLUDED.connected_by,
           connected_at = now(), updated_at = now(),
           version = meta_ad_connections.version + 1
         WHERE meta_ad_connections.tenant_id = ?::uuid`,
        [
          tid(em),
          key,
          sealed.keyId,
          sealed.blob,
          sealed.expiresAt,
          JSON.stringify(choices),
          account?.id ?? null,
          account?.name ?? null,
          account?.currency ?? null,
          page?.id ?? null,
          page?.name ?? null,
          instagramName,
          fromPublicId("user", userId),
          tid(em),
        ],
      );
      return true;
    });
    if (!stored) {
      await finish("refused");
      return { status: 302, location: back("in_use"), outcome: "refused" };
    }
    await finish("connected");
    await recordAudit(
      authAs({ tenantID: tenantId, userID: userId, name: "Meta ad-account connector" }),
      tenantId,
      {
        action: "meta_ads.connected",
        scopePath: "root",
        target: { type: "meta_ad_connection", id: "meta", label: "Meta" },
        changes: [
          { field: "status", after: "connected", class: "public" },
          { field: "adAccounts", after: accounts.length, class: "public" },
          { field: "pages", after: pages.length, class: "public" },
        ],
      },
    );
    return { status: 302, location: back("connected"), outcome: "connected" };
  } catch (e) {
    await finish("failed");
    warn("meta ads connect failed", { error: e instanceof Error ? e.name : "unknown" });
    return { status: 302, location: back("failed"), outcome: "failed" };
  }
}

/**
 * Use one of the listed ad accounts and pages (by the choice ids the console got). An account Meta
 * reported as not active can't be chosen, and the account can't change while a boost may be
 * spending in the current one (`in_use`). Returns `unknown_choice` when a choice is unknown.
 */
export async function chooseMetaAccount(
  em: EntityManager,
  accountChoice: string,
  pageChoice: string,
  version: number,
): Promise<"ok" | "unknown_choice" | "inactive" | "in_use" | "not_connected" | "changed"> {
  const c = await loadMetaConnection(em);
  if (!c || c.status !== "connected") return "not_connected";
  if (c.version !== version) return "changed";
  const account = c.choices.find((x) => x.kind === "account" && x.choice === accountChoice);
  const page = c.choices.find((x) => x.kind === "page" && x.choice === pageChoice);
  if (!account || !page || !account.currency) return "unknown_choice";
  const inUse = await accountsInUse(em, c.adAccountId);
  if (inUse.length > 0 && (inUse.length > 1 || inUse[0] !== account.id)) return "in_use";
  if (!account.active) return "inactive";
  const rows = await em.execute<{ version: number }[]>(
    `UPDATE meta_ad_connections
        SET ad_account_id = ?, ad_account_name = ?, ad_account_currency = ?, page_id = ?, page_name = ?,
            instagram_name = NULL, updated_at = now(), version = version + 1
      WHERE tenant_id = ?::uuid AND version = ? AND status = 'connected'
      RETURNING version`,
    [account.id, account.name, account.currency, page.id, page.name, tid(em), version],
  );
  return rows.length ? "ok" : "changed";
}

/**
 * Keep the chosen page's Instagram account name (or null) for the Meta card: only while that page is
 * still the one in use, so a name read for a page that was changed meanwhile is dropped. Display only:
 * it does not change the connection's version (a choose in flight is never refused over it).
 */
export async function storeMetaInstagramName(
  em: EntityManager,
  pageId: string,
  name: string | null,
): Promise<void> {
  await em.execute(
    `UPDATE meta_ad_connections SET instagram_name = ?
      WHERE tenant_id = ?::uuid AND page_id = ? AND status = 'connected'`,
    [name, tid(em), pageId],
  );
}

/** Purge the token and the choices; the row stays as the record of who disconnected and when. */
export async function purgeMetaConnection(
  em: EntityManager,
  userId: string | null,
): Promise<boolean> {
  const rows = await em.execute<{ version: number }[]>(
    `UPDATE meta_ad_connections
        SET status = 'disconnected', status_reason = NULL, token_key_id = NULL, token_blob = NULL,
            token_expires_at = NULL, choices = '[]'::jsonb, ad_account_id = NULL, ad_account_name = NULL,
            ad_account_currency = NULL, page_id = NULL, page_name = NULL, instagram_name = NULL,
            disconnected_by = ?::uuid, disconnected_at = now(), updated_at = now(), version = version + 1
      WHERE tenant_id = ?::uuid AND status <> 'disconnected'
      RETURNING version`,
    [userId ? fromPublicId("user", userId) : null, tid(em)],
  );
  return rows.length > 0;
}

/** Hourly: drop OAuth states a day past their end (consumed or not). */
export async function sweepMetaStates(): Promise<number> {
  const orm = await getOrm();
  const rows = await withGlobal(orm, (em) =>
    em.execute<{ state_hash: string }[]>(
      `DELETE FROM meta_ad_oauth_states WHERE expires_at < now() - interval '1 day' RETURNING state_hash`,
    ),
  );
  return rows.length;
}

/** Is the connector configured in this environment (an app id and a callback)? */
export function metaAdsConfigured(): boolean {
  const cfg = metaAdsConfig();
  return !!cfg.appId && !!cfg.redirectUri;
}
