import { newPublicId } from "@academorix/db";
import { tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, testSlug } from "../../lib/testing";
import type { ProviderUpdate } from "./domain";
import { didit, diditRawSignature, type DiditProvider } from "./providers/didit";

/*
 * Test world for verification: an academy with an owner, an admin, a coach and a guardian
 * (AuthData built the way the authHandler would), and the real Didit adapter wired to an in-memory
 * fake of Didit's HTTP API — so tests exercise the adapter's parsing and signatures with no
 * credential and no network. Test secrets are sentinels.
 */

export const TEST_WEBHOOK_SECRET = "sentinel-verification-webhook-7d3e1a-never-printed";

export interface VerificationWorld {
  tenantId: string;
  rootPath: string;
  owner: AuthData & { tenantID: string };
  admin: AuthData & { tenantID: string };
  coach: AuthData & { tenantID: string };
  guardian: AuthData & { tenantID: string };
}

export async function verificationWorld(prefix: string): Promise<VerificationWorld> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${prefix} group`,
    slug: testSlug(prefix),
    name: `${prefix} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  const as = (role: string, name: string) =>
    authAs({
      tenantID: t.tenantId,
      userID: newPublicId("user"),
      name,
      grants: [grant(role, t.rootPath)],
    }) as AuthData & { tenantID: string };
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: as("owner", "Reem Owner"),
    admin: as("admin", "Ali Admin"),
    coach: as("coach", "Coach Carter"),
    guardian: as("guardian", "Gina Guardian"),
  };
}

/** In-memory Didit: sessions it created, decisions it will return, sessions deleted. */
export interface FakeDidit {
  provider: DiditProvider;
  decisions: Map<string, Record<string, unknown>>;
  deleted: string[];
  created: Record<string, unknown>[];
  /** Session ids handed out, in order. */
  sessions: string[];
}

export function fakeDidit(): FakeDidit {
  let n = 0;
  const decisions = new Map<string, Record<string, unknown>>();
  const deleted: string[] = [];
  const created: Record<string, unknown>[] = [];
  const next = () => `sess-${Date.now().toString(36)}-${++n}-${Math.random().toString(36).slice(2, 8)}`;
  const sessions: string[] = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (init.method === "POST" && u.pathname === "/v3/session/") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      created.push(body);
      const id = next();
      sessions.push(id);
      return new Response(JSON.stringify({ session_id: id, url: `https://verify.didit.me/session/${id}` }), {
        status: 201,
      });
    }
    const m = /^\/v3\/session\/([^/]+)\/(decision|delete)\/$/.exec(u.pathname);
    if (m && m[2] === "decision") {
      const d = decisions.get(decodeURIComponent(m[1]!));
      return d ? new Response(JSON.stringify(d), { status: 200 }) : new Response("{}", { status: 404 });
    }
    if (m && m[2] === "delete") {
      deleted.push(decodeURIComponent(m[1]!));
      return new Response(JSON.stringify({ face_retention_outcome: "deleted" }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const provider = didit(
    () => ({
      apiKey: "sentinel-verification-api-4c8b2f-never-printed",
      webhookSecret: TEST_WEBHOOK_SECRET,
      kycWorkflowId: "wf-kyc-test",
      kybWorkflowId: "wf-kyb-test",
    }),
    fetchFn,
  );
  return {
    provider,
    decisions,
    deleted,
    created,
    sessions,
  };
}

/** A signed Didit webhook (raw-body signature) for a session. */
export function signedEvent(
  sessionId: string,
  status: string,
  opts: { createdAt?: number; decision?: Record<string, unknown>; business?: boolean; eventId?: string; now?: Date } = {},
): { headers: Record<string, string>; raw: string } {
  const ts = Math.floor((opts.now ?? new Date()).getTime() / 1000);
  const body = {
    event_id: opts.eventId ?? newPublicId("event"),
    webhook_type: "status.updated",
    timestamp: ts,
    created_at: opts.createdAt ?? ts,
    session_id: sessionId,
    status,
    ...(opts.business ? { session_kind: "business", business_session_id: sessionId } : {}),
    ...(opts.decision ? { decision: opts.decision } : {}),
  };
  const raw = JSON.stringify(body);
  return { headers: { "x-signature": diditRawSignature(TEST_WEBHOOK_SECRET, raw), "x-timestamp": String(ts) }, raw };
}

export type { ProviderUpdate };
