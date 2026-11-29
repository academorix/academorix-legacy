/*
 * A fake Meta Graph API for the ad-account connector and Boost (ACA-1521). Tests route every
 * Graph call here through `setMetaAdsFetchForTests`; a preview environment answers from it too
 * (meta-ads-config.ts). It never reaches Meta. It keeps the parts of Graph's contract the
 * connector relies on, so a test fails where real Meta would:
 *
 *   - the code exchange is a POST with the app secret and the PKCE verifier in the body, never in
 *     the URL; a code works once;
 *   - every other call carries the token as `Authorization: Bearer …` plus an `appsecret_proof`;
 *     a token that was revoked (or never issued) answers Graph's OAuthException code 190;
 *   - listing ad accounts and pages answers more fields than the connector asked for (a page
 *     access token, an owner), so the parsers' dropping is tested;
 *   - what Boost makes (campaign, ad set, creative, ad) is kept with the parameters sent, so a test
 *     can read the targeting and the budget Meta would have received.
 *
 * No real token, account or person: every value is an obvious fixture.
 */

export interface FakeGraphCall {
  method: string;
  /** The path after the version, e.g. `/act_100200300400/adsets`. */
  path: string;
  /** Query and form parameters together (the access token never appears in them). */
  params: Record<string, string>;
  /** Whether the call carried `Authorization: Bearer …`. */
  bearer: boolean;
  /** Whether the URL itself carried a token or the app secret (must never be true). */
  secretInUrl: boolean;
}

export interface FakeGraphObject {
  kind: "campaign" | "adset" | "adcreative" | "ad";
  id: string;
  account: string;
  params: Record<string, string>;
  status: string;
  deleted: boolean;
}

export interface FakeMetaGraph {
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  calls: FakeGraphCall[];
  objects: Map<string, FakeGraphObject>;
  /** A one-time authorization code, as Meta would hand the callback. */
  issueCode(): string;
  /** Revoke every token (the member removed the app in Meta, or the token expired). */
  revokeTokens(): void;
  /** The next call whose path contains `match` answers this Graph error. */
  failNext(match: string, error: { code: number; message: string; status?: number }): void;
  /** Set the spend and counts the insights read answers for a campaign. */
  setInsights(campaignId: string, v: { spend: string; impressions: string; clicks: string }): void;
}

export const FAKE_AD_ACCOUNT_ID = "act_100200300400";
export const FAKE_PAGE_ID = "500600700800";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const graphError = (code: number, message: string, status = 400) =>
  json(status, {
    error: { message, type: code === 190 ? "OAuthException" : "GraphMethodException", code },
  });

function paramsOf(url: URL, body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    out[k] = v;
  });
  if (typeof body === "string") new URLSearchParams(body).forEach((v, k) => (out[k] = v));
  else if (body instanceof URLSearchParams) body.forEach((v, k) => (out[k] = v));
  return out;
}

function bearerOf(init: RequestInit | undefined): string | null {
  const h = new Headers(init?.headers);
  const v = h.get("authorization") ?? "";
  return v.startsWith("Bearer ") ? v.slice(7) : null;
}

export function createFakeMetaGraph(): FakeMetaGraph {
  const calls: FakeGraphCall[] = [];
  const objects = new Map<string, FakeGraphObject>();
  const codes = new Set<string>();
  const shortTokens = new Set<string>();
  const longTokens = new Set<string>();
  const insights = new Map<string, { spend: string; impressions: string; clicks: string }>();
  const failures: { match: string; code: number; message: string; status?: number }[] = [];
  let seq = 0;
  const next = (prefix: string) => `${prefix}${++seq}`;
  const nextId = () => String(120_000_000_000 + ++seq);

  function create(kind: FakeGraphObject["kind"], account: string, params: Record<string, string>) {
    const id = nextId();
    objects.set(id, {
      kind,
      id,
      account,
      params,
      status: params.status ?? "ACTIVE",
      deleted: false,
    });
    return json(200, { id });
  }

  async function handle(input: string, init?: RequestInit): Promise<Response> {
    const url = new URL(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const path = url.pathname.replace(/^\/v\d+\.\d+/, "");
    const params = paramsOf(url, init?.body);
    const token = bearerOf(init);
    const secretInUrl =
      url.searchParams.has("access_token") ||
      url.searchParams.has("client_secret") ||
      url.searchParams.has("fb_exchange_token") ||
      url.searchParams.has("code");
    calls.push({ method, path, params, bearer: token !== null, secretInUrl });
    const failAt = failures.findIndex((f) => path.includes(f.match));
    if (failAt >= 0) {
      const [f] = failures.splice(failAt, 1);
      if (f) return graphError(f.code, f.message, f.status);
    }
    if (url.hostname !== "graph.facebook.com") return graphError(100, "Unknown host");
    if (secretInUrl) return graphError(100, "Secrets go in the body or a header");

    if (path === "/oauth/access_token" && method === "POST") {
      if (!params.client_id || !params.client_secret) return graphError(101, "Missing client");
      if (params.grant_type === "fb_exchange_token") {
        const short = params.fb_exchange_token ?? "";
        if (!shortTokens.delete(short)) return graphError(190, "Invalid token");
        const long = next("fake-long-token-");
        longTokens.add(long);
        return json(200, { access_token: long, token_type: "bearer", expires_in: 5_184_000 });
      }
      const code = params.code ?? "";
      if (!codes.delete(code)) return graphError(100, "This authorization code has been used");
      if (!params.code_verifier || !params.redirect_uri)
        return graphError(100, "Missing code_verifier or redirect_uri");
      const short = next("fake-short-token-");
      shortTokens.add(short);
      return json(200, { access_token: short, token_type: "bearer", expires_in: 3_600 });
    }

    if (!token || !longTokens.has(token)) return graphError(190, "Error validating access token");
    if (!params.appsecret_proof) return graphError(100, "appsecret_proof is required");

    if (path === "/me/adaccounts" && method === "GET")
      return json(200, {
        data: [
          {
            id: FAKE_AD_ACCOUNT_ID,
            name: "Demo Academy Ads",
            currency: "AED",
            account_status: 1,
            owner: "fake-owner-should-be-dropped",
            business: { id: "1", name: "Demo Academy LLC" },
          },
          { id: "act_900800700600", name: "Closed account", currency: "USD", account_status: 2 },
        ],
      });
    if (path === "/me/accounts" && method === "GET")
      return json(200, {
        data: [
          {
            id: FAKE_PAGE_ID,
            name: "Demo Academy",
            access_token: "fake-page-token-should-be-dropped",
            category: "Sports club",
          },
        ],
      });
    if (path === "/me/permissions" && method === "DELETE") {
      longTokens.delete(token);
      return json(200, { success: true });
    }

    const made = /^\/(act_\d+)\/(campaigns|adsets|adcreatives|ads)$/.exec(path);
    if (made && method === "POST") {
      const [, account = "", what = ""] = made;
      const kind =
        what === "campaigns"
          ? "campaign"
          : what === "adsets"
            ? "adset"
            : what === "adcreatives"
              ? "adcreative"
              : "ad";
      return create(kind, account, params);
    }

    const ins = /^\/(\d+)\/insights$/.exec(path);
    if (ins && method === "GET") {
      const v = insights.get(ins[1] ?? "");
      return json(200, { data: v ? [v] : [] });
    }

    const one = /^\/(\d+)$/.exec(path);
    if (one) {
      const obj = objects.get(one[1] ?? "");
      if (!obj || obj.deleted) return graphError(100, "Object does not exist", 404);
      if (method === "DELETE") {
        obj.deleted = true;
        for (const o of objects.values())
          if (o.params.campaign_id === obj.id || o.params.adset_id === obj.id) o.deleted = true;
        return json(200, { success: true });
      }
      if (method === "POST") {
        if (params.status) obj.status = params.status;
        return json(200, { success: true });
      }
      return json(200, { id: obj.id, effective_status: obj.status });
    }
    return graphError(100, `Unsupported request ${method} ${path}`);
  }

  return {
    fetch: handle,
    calls,
    objects,
    issueCode() {
      const c = next("fake-code-");
      codes.add(c);
      return c;
    },
    revokeTokens() {
      longTokens.clear();
      shortTokens.clear();
    },
    failNext(match, error) {
      failures.push({ match, ...error });
    },
    setInsights(campaignId, v) {
      insights.set(campaignId, v);
    },
  };
}
