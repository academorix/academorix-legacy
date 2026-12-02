import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { boostAudienceChoices, maskAdAccountId } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { can, requirePermission } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import {
  hit,
  refusedRaw,
  type RateLimitRule,
} from "../../../../../../platform/service-kit/rate-limit";
import { recordAudit } from "../../marketing/functions/audit-publish.function";
import { boostApprovalOf } from "./boost-approval";
import { stopSpending } from "./boost-core";
import { idempotencyStore, sendLimits } from "../../../infra/cache";
import { gate } from "../../marketing/functions/gate.function";
import {
  chooseMetaAccount,
  handleMetaCallback,
  loadMetaConnection,
  metaAdsConfigured,
  openMetaToken,
  purgeMetaConnection,
  startMetaConnect,
  storeMetaInstagramName,
  type MetaCallbackOutcome,
  type MetaConnectionRow,
  type MetaUse,
} from "./meta-ads-core";
import { assertAdsApp, boostOn, hasAdsApp, metaAdsOn } from "./meta-ads-gates";
import { metaPageInstagramName, revokeMetaGrant } from "./meta-ads-graph";
import {
  inTenant,
  me,
  namesOf,
  rootOf,
  type Caller,
} from "../../campaigns/services/shared.service";
import { tid } from "../../campaigns/services/tenant-sql.service";
import type { MetaAdChoiceWire, MetaAdsWire } from "./wire-boost";

/*
 * The Meta ad-account connector (ACA-1521). Staff with `marketing.view` see the connection;
 * `marketing.manage` connects, chooses the ad account and page, and disconnects.
 *
 *   connect     needs the marketing module, the Ops switch `marketing.metaAds` for the academy, the
 *               Ads connector add-on and a configured Meta app → Meta's consent screen
 *   callback    PUBLIC (Meta sends the browser here): meta-ads-core.ts `handleMetaCallback`
 *   account     choose the ad account and page by the random choice ids the read gave
 *   disconnect  never gated by a switch, the add-on or the module: pauses every running advert,
 *               purges the token and removes the grant at Meta (best effort)
 *   in use      while a boost may be spending in the ad account, the account can't be changed
 *               (choose refuses; a new connect keeps it), so Academorix can always pause that advert
 *
 * The token, the ad account id and the page id never leave the server; tenant and member come
 * from AuthData only.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Connect presses per academy: a person needs one or two. */
const CONNECT_RULE: RateLimitRule = { bucket: "meta-ads-connect", max: 10, windowMs: 10 * 60_000 };

/** OAuth callbacks per network: a person needs one or two; a state guesser is stopped. */
export const META_CALLBACK_RULE: RateLimitRule = {
  bucket: "meta-ads-callback-ip",
  max: 30,
  windowMs: 10 * 60_000,
};

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

async function wireOf(a: Caller, c: MetaConnectionRow | null): Promise<MetaAdsWire> {
  const [available, boostAvailable, app, boostApproval] = await Promise.all([
    metaAdsOn(a.tenantID),
    boostOn(a.tenantID),
    hasAdsApp(a.tenantID),
    boostApprovalOf(a),
  ]);
  const names = await namesOf([c?.connectedBy ?? null]);
  const connected = c?.status === "connected";
  const choice = (kind: "account" | "page"): MetaAdChoiceWire[] =>
    connected
      ? (c?.choices ?? [])
          .filter((x) => x.kind === kind)
          .map((x) => ({
            choice: x.choice,
            name: x.name,
            currency: kind === "account" ? x.currency : null,
            maskedId: kind === "account" ? maskAdAccountId(x.id) : null,
            active: x.active,
          }))
      : [];
  return {
    available,
    boostAvailable,
    configured: metaAdsConfigured(),
    hasApp: app,
    canManage: can(a, "marketing.manage", null),
    status: c ? c.status : "never",
    statusReason: c?.statusReason ?? null,
    adAccount:
      connected && c?.adAccountId && c.adAccountName && c.adAccountCurrency
        ? {
            name: c.adAccountName,
            currency: c.adAccountCurrency,
            maskedId: maskAdAccountId(c.adAccountId),
          }
        : null,
    page: connected && c?.pageId && c.pageName ? { name: c.pageName } : null,
    instagram: connected && c?.pageId && c.instagramName ? { name: c.instagramName } : null,
    accounts: choice("account"),
    pages: choice("page"),
    connectedByName: c?.connectedBy ? (names.get(c.connectedBy) ?? "") : "",
    connectedAt: iso(c?.connectedAt ?? null),
    accessEndsAt: connected ? iso(c?.tokenExpiresAt ?? null) : null,
    boostApproval,
    boostAudiences: boostAudienceChoices(),
    version: c?.version ?? 0,
  };
}

/**
 * Ask Meta for the chosen page's Instagram account and keep its @username only (round 2, D5). The token
 * is opened and used here on the server and never leaves it; Meta is asked outside any transaction;
 * nothing fails when Meta has no answer (the card then says no account was shared).
 */
async function rememberInstagramName(a: Caller): Promise<void> {
  const target = await inTenant(a, async (em) => {
    const c = await loadMetaConnection(em);
    const token = c?.status === "connected" && c.pageId ? openMetaToken(tid(em), c) : null;
    return c?.pageId && token ? { pageId: c.pageId, token: token.accessToken } : null;
  });
  if (!target) return;
  const name = await metaPageInstagramName(target.token, target.pageId);
  await inTenant(a, (em) => storeMetaInstagramName(em, target.pageId, name));
}

/** `GET /marketing/meta-ads` — the academy's Meta ad-account connection. `marketing.view`. */
export const metaAdsConnection = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/marketing/meta-ads" },
  async (): Promise<MetaAdsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.view", null);
      const c = await inTenant(a, (em) => loadMetaConnection(em));
      return wireOf(a, c);
    }),
);

/** The refusals connect and choosing share: the switch, the add-on, a configured app. */
async function requireConnectable(a: Caller): Promise<void> {
  if (!(await metaAdsOn(a.tenantID)))
    throw coded.failedPrecondition(
      "marketing_meta_ads_switched_off",
      "The Meta ad-account connector isn't switched on for this academy",
    );
  await assertAdsApp(a);
  if (!metaAdsConfigured())
    throw coded.failedPrecondition(
      "marketing_meta_ads_not_configured",
      "The Meta connection isn't set up here yet",
    );
}

/**
 * `POST /marketing/meta-ads/connect` — start connecting the academy's Meta ad account: returns
 * Meta's consent address (10 minutes). `marketing.manage`.
 */
export const connectMetaAds = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/marketing/meta-ads/connect",
    sensitive: true,
  },
  async (req: Idem): Promise<{ authorizeUrl: string; expiresAt: string }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.manage", null);
      await requireConnectable(a);
      await hit(sendLimits, CONNECT_RULE, a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "connectMetaAds",
          key: req.idempotencyKey,
        },
        () => startMetaConnect(a.tenantID, a.userID),
      );
    }),
);

async function callbackEndpoint(
  req: { url?: string; headers: IncomingHttpHeaders },
  resp: ServerResponse,
): Promise<void> {
  if (await refusedRaw(sendLimits, META_CALLBACK_RULE, req.headers, resp)) return;
  const url = new URL(req.url ?? "/", "http://callback.local");
  let r: MetaCallbackOutcome;
  try {
    r = await handleMetaCallback({
      code: url.searchParams.get("code"),
      state: url.searchParams.get("state"),
      error: url.searchParams.get("error"),
    });
  } catch (e) {
    warn("meta ads callback failed", { error: e instanceof Error ? e.name : "unknown" });
    r = { status: 400, location: null, outcome: "invalid" };
  }
  resp.setHeader("cache-control", "no-store");
  resp.setHeader("referrer-policy", "no-referrer");
  if (r.location) {
    resp.statusCode = 302;
    resp.setHeader("location", r.location);
    resp.end();
  } else {
    resp.statusCode = 400;
    resp.setHeader("content-type", "text/plain; charset=utf-8");
    resp.end("This Meta link has expired. Start again from Academorix.");
  }
}

/** PUBLIC by necessity: Meta sends the browser here after its consent screen. */
export const metaAdsCallback = api.raw(
  {
    expose: true,
    auth: false,
    method: "GET",
    path: "/integrations/meta-ads/callback",
    sensitive: true,
  },
  async (req, resp) => callbackEndpoint(req, resp),
);

interface ChooseRequest extends Idem {
  /** The `choice` of an account from `GET /marketing/meta-ads`. */
  accountChoice: string;
  /** The `choice` of a page from `GET /marketing/meta-ads`. */
  pageChoice: string;
  version: number;
}

/** `POST /marketing/meta-ads/account` — use one listed ad account and page. `marketing.manage`. */
export const chooseMetaAdAccount = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/meta-ads/account",
  },
  async (req: ChooseRequest): Promise<MetaAdsWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("marketing", a.tenantID);
      requirePermission(a, "marketing.manage", null);
      await requireConnectable(a);
      if (typeof req.accountChoice !== "string" || typeof req.pageChoice !== "string")
        throw coded.invalidArgument(
          "marketing_meta_ads_pick_account_and_page",
          "Pick the ad account and the page",
        );
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "chooseMetaAdAccount",
          key: req.idempotencyKey,
        },
        async () => {
          const chosen = await inTenant(a, async (em) => {
            const r = await chooseMetaAccount(em, req.accountChoice, req.pageChoice, req.version);
            if (r === "changed")
              throw coded.aborted(
                "marketing_meta_ads_changed_reload",
                "The Meta connection changed — reload and try again",
              );
            if (r === "not_connected")
              throw coded.failedPrecondition(
                "marketing_meta_ads_not_connected",
                "Connect the Meta ad account first",
              );
            if (r === "unknown_choice")
              throw coded.invalidArgument(
                "marketing_meta_ads_pick_account_and_page",
                "Pick the ad account and the page",
              );
            if (r === "in_use")
              throw coded.failedPrecondition(
                "marketing_meta_ads_account_in_use",
                "A boost is running in the current ad account — pause or end it before you change the account",
              );
            if (r === "inactive")
              throw coded.failedPrecondition(
                "marketing_meta_ads_account_inactive",
                "Meta says this ad account can't run adverts",
              );
            const after = await loadMetaConnection(em);
            await recordAudit(a, a.tenantID, {
              action: "meta_ads.account_chosen",
              scopePath: rootOf(a),
              target: { type: "meta_ad_connection", id: "meta", label: "Meta" },
              changes: [
                { field: "adAccount", after: after?.adAccountName ?? null, class: "public" },
                { field: "page", after: after?.pageName ?? null, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
            return { ok: true };
          });
          // The chosen page's Instagram account, by name only, for the Meta card (best effort).
          await rememberInstagramName(a);
          return chosen;
        },
      );
      return wireOf(a, await inTenant(a, (em) => loadMetaConnection(em)));
    }),
);

/**
 * `POST /marketing/meta-ads/disconnect` — stop using the academy's Meta ad account: every running
 * advert is paused first, the token is purged, anything a launch switched on meanwhile is paused
 * with the token in hand, then the grant is removed at Meta (best effort). Never
 * gated by a switch, the add-on or the module: an academy can always stop. `marketing.manage`.
 */
export const disconnectMetaAds = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/marketing/meta-ads/disconnect",
  },
  async (req: Idem): Promise<MetaAdsWire> =>
    guard(async () => {
      const a = me();
      requirePermission(a, "marketing.manage", null);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "disconnectMetaAds",
          key: req.idempotencyKey,
        },
        async () => {
          // 1. Stop with the stored token: a crash after this keeps the token, so pressing again works.
          let paused = await stopSpending(a.tenantID, "disconnected", a.userID);
          // 2. Purge, keeping the token in hand. The purge waits for a launch's switch-on in flight
          //    (its share lock on the connection row), and no launch switches on after it.
          const before = await inTenant(a, async (em) => {
            const c = await loadMetaConnection(em);
            const token = c ? openMetaToken(tid(em), c) : null;
            const changed = await purgeMetaConnection(em, a.userID);
            return { c, token, changed };
          });
          const held: MetaUse | null =
            before.c && before.token
              ? { token: before.token.accessToken, connection: before.c }
              : null;
          // 3. A launch that switched on between 1 and 2 is stopped with the token in hand.
          paused += await stopSpending(a.tenantID, "disconnected", a.userID, held);
          // 4. Remove the grant at Meta last, once nothing needs the token.
          if (held)
            await revokeMetaGrant(held.token).catch((e: unknown) =>
              warn("meta ads grant removal failed", {
                error: e instanceof Error ? e.name : "unknown",
              }),
            );
          if (before.changed)
            await recordAudit(a, a.tenantID, {
              action: "meta_ads.disconnected",
              scopePath: rootOf(a),
              target: { type: "meta_ad_connection", id: "meta", label: "Meta" },
              changes: [
                {
                  field: "status",
                  before: before.c?.status ?? "never",
                  after: "disconnected",
                  class: "public",
                },
                { field: "boostsPaused", after: paused, class: "public" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          return { ok: true };
        },
      );
      return wireOf(a, await inTenant(a, (em) => loadMetaConnection(em)));
    }),
);
