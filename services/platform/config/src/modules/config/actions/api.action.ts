import type { IncomingMessage, ServerResponse } from "node:http";

import { isVersion } from "@academorix/api";
import { ACADEMORIX_PERMISSIONS, type AcademorixPermission } from "@academorix/iam";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";
import { getAuthData } from "~encore/auth";
import { commerce, iam, identity, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, scopeWithinGrants } from "#lib/authz";
import { clientIpFrom, RATE_LIMITED } from "#lib/rate-limit";
import { hintCounters } from "../../../infra/cache";
import {
  composeBootstrap,
  composeMember,
  configuredPublishableKey,
  type BootstrapSources,
  type MemberSources,
} from "../../bootstrap/services/compose.service";
import { etagOf, notModified } from "../../bootstrap/functions/etag.function";
import {
  CONTRIBUTION_REGISTRY,
  CONTRIBUTION_REGISTRY_HASH,
} from "../../bootstrap/generated/contributions.registry";
import { visibleContributions } from "../../bootstrap/services/contributions.service";
import {
  BOOTSTRAP_RULE,
  hintAllowed,
  pickHint,
  withinLimit,
  type HintOwners,
} from "../../bootstrap/services/hints.service";
import { SecretLeakError, assertNoSecret } from "../../bootstrap/services/sentinel.service";
import {
  effectiveFlags,
  isPlatform,
  platformStatus,
  releasePolicies,
} from "../../flags/services/store.service";

/*
 *   GET /config/bootstrap?platform=ios|android|web&version=1.4.0[&workspace=…|&host=…]
 *       ACA-2952 (gap G3): an `invite=<token>` is never read: a credential in the query of a public,
 *       cacheable URL lands in CDN and proxy logs. The console exchanges its invite instead.
 *       PUBLIC by necessity: a client needs it before anyone signs in (release policy, platform
 *       status, locales, global flags, hinted academy branding). Reads no cookie, no bearer and
 *       no AuthData. `Cache-Control: public, max-age=60`.
 *   GET /me/config
 *       Signed in. The active academy comes from AuthData only. `Cache-Control: private,
 *       no-store`.
 *
 *       ADR 0084 section 5 (ACA-2961): an optional `scope=<path>` (the shell's active scope, already
 *       resolved through `resolveActiveScope`) is honoured only inside the caller's grants
 *       (`scopeWithinGrants`); anything else answers for the whole academy. It only narrows the
 *       visible contribution ids; the shell refetches on every tenant and scope switch.
 *
 * Both are `api.raw` so the response can be exactly a 304 with an empty body when
 * `If-None-Match` names the current ETag (Requirement 5.2). The wire types are
 * `BootstrapConfig` / `MemberConfig` in `@academorix/api` (config.ts), which this service
 * compiles against; the http adapter in that package is the one client.
 */

export interface Served {
  status: number;
  headers: Record<string, string>;
  body: string | null;
}

const BOOTSTRAP_CACHE = "public, max-age=60";
const MEMBER_CACHE = "private, no-store";

const errorBody = (code: string, message: string) =>
  JSON.stringify({ code, message, details: null });

function respond(
  payload: { generatedAt: string },
  ifNoneMatch: string | string[] | undefined,
  cache: string,
): Served {
  assertNoSecret(payload);
  const etag = etagOf(payload);
  const headers = { ETag: etag, "Cache-Control": cache, Vary: "Accept-Encoding" };
  if (notModified(ifNoneMatch, etag)) return { status: 304, headers, body: null };
  return {
    status: 200,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  };
}

function failure(e: unknown, what: string): Served {
  if (e instanceof SecretLeakError)
    return { status: 500, headers: {}, body: errorBody("internal", "internal error") };
  error(`config: ${what} failed`, { error: e instanceof Error ? e.name : "unknown" });
  return { status: 500, headers: {}, body: errorBody("internal", "internal error") };
}

// --- owners, bound to the generated service clients ---------------------------------------

const hintOwners: HintOwners = {
  inviteAcademy: async (token) => (await iam.inviteAcademy({ token })).tenantId,
  academyBySlug: async (slug) => (await tenancy.academyProfile({ slug })).academy,
  academyByHost: async (host) => (await tenancy.academyProfile({ host })).academy,
  academyById: async (tenantId) => (await tenancy.academyProfile({ tenantId })).academy,
};

export const bootstrapSources: BootstrapSources = {
  status: platformStatus,
  releases: releasePolicies,
  flags: () => effectiveFlags(null),
  owners: hintOwners,
};

const PERMISSION_KEYS: ReadonlySet<string> = new Set<string>(ACADEMORIX_PERMISSIONS.keys);
const isPermissionKey = (p: string): p is AcademorixPermission => PERMISSION_KEYS.has(p);

/**
 * The owners for one caller. The caller's AuthData is passed on explicitly (it is also what
 * Encore would propagate from the request), so tenancy and commerce see the same tenant.
 */
export function memberSources(auth: AuthData, requestedScope: string | null = null): MemberSources {
  const opts = { authData: auth };
  // ADR 0084 section 5: a scope outside the caller's grants is never honoured.
  const scope = scopeWithinGrants(auth, requestedScope);
  return {
    flags: (who) => effectiveFlags(who),
    academyProfile: async (tenantId) => (await tenancy.academyProfile({ tenantId })).academy,
    academyPlan: async () => {
      const p = await tenancy.academyPlan(opts);
      return {
        plan: p.plan,
        status: p.status,
        trialEndsAt: p.trialEndsAt,
        limits: p.limits ? { ...p.limits } : null,
        usage: { ...p.usage },
      };
    },
    paymentConfig: () => commerce.paymentConfig(opts),
    appearance: async () => (await identity.myAppearance(opts)).appearance,
    publishableKey: configuredPublishableKey,
    contributions: (input) =>
      visibleContributions({
        ...input,
        registry: CONTRIBUTION_REGISTRY,
        registryHash: CONTRIBUTION_REGISTRY_HASH,
        scope,
        holds: (permission, at) => isPermissionKey(permission) && can(auth, permission, at),
      }),
  };
}

// --- handlers (exported for tests: the raw endpoints only adapt node's req / res) ----------

export async function serveBootstrap(
  query: URLSearchParams,
  headers: { ifNoneMatch?: string | string[] | undefined; address: string },
  sources: BootstrapSources = bootstrapSources,
): Promise<Served> {
  const platform = query.get("platform") ?? "";
  const version = query.get("version") ?? "";
  if (!isPlatform(platform))
    return {
      status: 400,
      headers: {},
      body: errorBody("invalid_argument", "platform must be ios, android or web"),
    };
  if (!isVersion(version))
    return {
      status: 400,
      headers: {},
      body: errorBody("invalid_argument", "version must be a version number"),
    };
  try {
    if (!(await withinLimit(hintCounters, BOOTSTRAP_RULE, headers.address)))
      return {
        status: 429,
        headers: { "Retry-After": "60" },
        body: errorBody("resource_exhausted", RATE_LIMITED),
      };
    // ACA-2952 (gap G3): no `invite` from the query, ever (a credential in a URL).
    let hint = pickHint({
      workspace: query.get("workspace"),
      host: query.get("host"),
    });
    if (hint && !(await hintAllowed(hintCounters, headers.address))) hint = null;
    const payload = await composeBootstrap({ platform, version, hint }, sources);
    return respond(payload, headers.ifNoneMatch, BOOTSTRAP_CACHE);
  } catch (e) {
    return failure(e, "bootstrap");
  }
}

export async function serveMember(
  auth: AuthData,
  ifNoneMatch: string | string[] | undefined,
  sources: MemberSources = memberSources(auth),
): Promise<Served> {
  try {
    const payload = await composeMember(auth, sources);
    return respond(payload, ifNoneMatch, MEMBER_CACHE);
  } catch (e) {
    return failure(e, "member config");
  }
}

function write(res: ServerResponse, s: Served): void {
  res.writeHead(
    s.status,
    s.status === 304
      ? s.headers
      : { "Content-Type": "application/json; charset=utf-8", ...s.headers },
  );
  res.end(s.body ?? undefined);
}

/** The caller's address for the bootstrap limits (lib/rate-limit's rule, else the socket). */
function addressOf(req: IncomingMessage): string {
  const ip = clientIpFrom(req.headers);
  return ip !== "unknown" ? ip : req.socket.remoteAddress || "unknown";
}

/** `GET /config/bootstrap` — PUBLIC by necessity (pre-sign-in); see the file header. */
export const bootstrap = api.raw(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/config/bootstrap" },
  async (req, res) => {
    const url = new URL(req.url ?? "/", "http://config.local");
    write(
      res,
      await serveBootstrap(url.searchParams, {
        ifNoneMatch: req.headers["if-none-match"],
        address: addressOf(req),
      }),
    );
  },
);

/** `GET /me/config` — the caller's Member Config for the active academy (AuthData only). */
export const myConfig = api.raw(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/me/config" },
  async (req, res) => {
    const a = getAuthData() as AuthData | null;
    if (!a) {
      write(res, { status: 401, headers: {}, body: errorBody("unauthenticated", "sign in first") });
      return;
    }
    const url = new URL(req.url ?? "/", "http://config.local");
    const scope = url.searchParams.get("scope");
    write(res, await serveMember(a, req.headers["if-none-match"], memberSources(a, scope)));
  },
);
