import type { IncomingMessage, ServerResponse } from "node:http";

import { tryFromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { hitIp, type RateLimitRule } from "#lib/rate-limit";
import { signupAttempts } from "../../../infra/cache";
import { db } from "../../../infra/database";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";
import {
  beginSso,
  completePage,
  mintHandoff,
  recordTest,
  samlFor,
  settleClaims,
  verifyOidc,
  verifySaml,
} from "./sso.action";
import { finishSsoStepUp } from "../../identity/actions/sso-step-up";

/*
 * The browser's trips to and from a realm's identity provider (sign-in by realm, step d). Raw
 * endpoints: each answers a redirect. Every refusal lands on the auth page's single-sign-on step
 * with a reason word and a short reference; never a provider error text, an email or a token.
 */

const START_IP = {
  bucket: "sso-start-ip",
  max: 30,
  windowMs: 60_000,
} as const satisfies RateLimitRule;
const ANSWER_IP = {
  bucket: "sso-answer-ip",
  max: 60,
  windowMs: 60_000,
} as const satisfies RateLimitRule;

const MAX_BODY = 512 * 1024;

async function readForm(req: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new Error("body_too_large");
    chunks.push(c as Buffer);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

const queryOf = (req: IncomingMessage) =>
  Object.fromEntries(new URL(req.url ?? "/", "http://x").searchParams) as Record<string, string>;

function redirect(resp: ServerResponse, to: string) {
  resp.statusCode = 303;
  resp.setHeader("location", to);
  resp.setHeader("cache-control", "no-store");
  resp.setHeader("referrer-policy", "no-referrer");
  resp.end();
}

const reference = () => Math.random().toString(36).slice(2, 8);

/** The verified answer → a hand-off (sign-in) or a recorded test, then back to the auth page. */
async function finish(
  resp: ServerResponse,
  verified: Awaited<ReturnType<typeof verifySaml>>,
  failure: string | null,
) {
  if (!verified)
    return redirect(resp, completePage({ error: failure ?? "sso_failed", ref: reference() }));
  const { conn, state, claims } = verified;
  // A step-up before a named record confirms the session that asked; it signs no one in.
  if (state.purpose === "step_up")
    return redirect(resp, await finishSsoStepUp(conn, state, claims));
  if (state.purpose === "test") {
    const passed = await recordTest(conn, claims, null);
    await recordSecurityEvent({
      action: "sso.connection.tested",
      actorId: state.started_by,
      realm: { kind: conn.realm_kind, id: conn.realm_id },
      details: { passed, protocol: conn.protocol },
    });
    return redirect(resp, completePage({ test: passed ? "passed" : "failed" }));
  }
  const out = await settleClaims(conn, claims);
  if (!out.ok) {
    await recordSecurityEvent({
      action: "sso.sign_in.refused",
      realm: { kind: conn.realm_kind, id: conn.realm_id },
      details: { reason: out.reason, protocol: conn.protocol },
    });
    return redirect(resp, completePage({ error: out.reason, ref: reference() }));
  }
  const code = await mintHandoff({
    userId: out.userId,
    connectionId: conn.id,
    mfa: out.mfa,
    returnHost: state.return_host,
  });
  return redirect(resp, completePage({ code }));
}

/** `GET /public/sso/start` — to the provider (a sign-in from discovery, or an admin's test). */
export const ssoStart = api.raw(
  { expose: true, sensitive: true, auth: false, method: "GET", path: "/public/sso/start" },
  async (req, resp) => {
    try {
      await hitIp(signupAttempts, START_IP);
      const to = await beginSso(queryOf(req));
      redirect(resp, to ?? completePage({ error: "sso_failed", ref: reference() }));
    } catch (e) {
      warn("sso start failed", { error: e instanceof Error ? e.name : "error" });
      redirect(resp, completePage({ error: "sso_failed", ref: reference() }));
    }
  },
);

/** `POST /public/sso/saml/acs` — the provider's signed SAML answer (HTTP-POST binding). */
export const ssoSamlAcs = api.raw(
  { expose: true, auth: false, method: "POST", path: "/public/sso/saml/acs", sensitive: true },
  async (req, resp) => {
    let verified: Awaited<ReturnType<typeof verifySaml>> = null;
    let failure: string | null = null;
    try {
      await hitIp(signupAttempts, ANSWER_IP);
      verified = await verifySaml(await readForm(req));
    } catch (e) {
      failure = "sso_failed";
      warn("sso saml answer refused", { error: e instanceof Error ? e.name : "error" });
    }
    try {
      await finish(resp, verified, failure);
    } catch (e) {
      warn("sso saml finish failed", { error: e instanceof Error ? e.name : "error" });
      redirect(resp, completePage({ error: "sso_failed", ref: reference() }));
    }
  },
);

/** `GET /public/sso/oidc/callback` — the provider's OIDC answer (authorization code). */
export const ssoOidcCallback = api.raw(
  { expose: true, auth: false, method: "GET", path: "/public/sso/oidc/callback", sensitive: true },
  async (req, resp) => {
    let verified: Awaited<ReturnType<typeof verifyOidc>> = null;
    let failure: string | null = null;
    try {
      await hitIp(signupAttempts, ANSWER_IP);
      const q = queryOf(req);
      verified = q["error"] ? null : await verifyOidc(q);
      if (q["error"]) failure = "sso_refused";
    } catch (e) {
      failure = "sso_failed";
      warn("sso oidc answer refused", { error: e instanceof Error ? e.name : "error" });
    }
    try {
      await finish(resp, verified, failure);
    } catch (e) {
      warn("sso oidc finish failed", { error: e instanceof Error ? e.name : "error" });
      redirect(resp, completePage({ error: "sso_failed", ref: reference() }));
    }
  },
);

/** `GET /public/sso/saml/metadata/:id` — our service-provider metadata for the realm's provider. */
export const ssoSamlMetadata = api.raw(
  {
    expose: true,
    sensitive: true,
    auth: false,
    method: "GET",
    path: "/public/sso/saml/metadata/:id",
  },
  async (req, resp) => {
    const id = (req.url ?? "").split("/").pop()?.split("?")[0] ?? "";
    const uuid = tryFromPublicId("ssoConnection", id);
    const conn = uuid
      ? await db.queryRow<Parameters<typeof samlFor>[0]>`
          SELECT * FROM sso_connections WHERE id = ${uuid} AND protocol = 'saml'`
      : null;
    if (!conn) {
      resp.statusCode = 404;
      resp.end();
      return;
    }
    const xml = samlFor(conn).generateServiceProviderMetadata(null, null);
    resp.statusCode = 200;
    resp.setHeader("content-type", "application/samlmetadata+xml");
    resp.end(xml);
  },
);

export { finish as finishSsoAnswer };
