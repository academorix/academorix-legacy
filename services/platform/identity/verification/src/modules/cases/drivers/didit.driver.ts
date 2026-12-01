// Academorix file contract:
// Purpose: Adapts Didit to the provider interfaces: creates KYC and KYB sessions, verifies webhook signatures, maps Didit statuses and key people to Academorix words, and deletes evidence.
// Boundary: what didit.driver declares and nothing the rest of the cases module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { createHmac } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";

import type {
  BusinessVerificationProvider,
  CaseStatus,
  CreateIndividualSessionInput,
  IndividualVerificationProvider,
  KybPerson,
  PartyRole,
  ProviderSession,
  Reason,
  VerifiedProviderEvent,
} from "../../verification/functions/domain.function";

/*
 * Didit KYC adapter (POC provider, 17.2 pending). Assumes Didit's v2 session API (create, and
 * `DELETE /v2/session/{id}/delete/` for retention) and the
 * `X-Signature-Simple` webhook signature (HMAC-SHA256 hex over `timestamp:session_id:status:
 * webhook_type`, 5-minute replay window). Re-check both against Didit's current docs and the
 * written answers from 17.2 before the first live call: nothing outside this file knows them.
 * Provider status names are mapped here and never leave.
 */

const BASE = "https://verification.didit.me";

/**
 * Didit cannot start a session because of how THIS environment is set up (a missing key or
 * workflow id, or Didit refusing the key / workflow), not because it is down. Callers answer the
 * person with a set-up message instead of "try again later" (backlog S8). Carries no personal data.
 */
export class ProviderSetupError extends Error {
  constructor(readonly reason: string) {
    super(`didit is not set up: ${reason}`);
    this.name = "ProviderSetupError";
  }
}

/** Didit answers that mean the key or workflow is wrong; anything else (429, 5xx) is transient. */
const SETUP_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 404]);
const REPLAY_WINDOW_S = 300;

export interface DiditCredentials {
  apiKey: string | undefined;
  webhookSecret: string | undefined;
  kycWorkflowId: string | undefined;
  kybWorkflowId?: string | undefined;
}

const STATUS: Record<string, { status: CaseStatus; reason: Reason | null }> = {
  "not started": { status: "session_created", reason: null },
  "in progress": { status: "in_progress", reason: null },
  "in review": { status: "needs_review", reason: "manual_review_required" },
  approved: { status: "verified", reason: null },
  declined: { status: "rejected", reason: null },
  abandoned: { status: "cancelled", reason: "abandoned" },
  expired: { status: "expired", reason: null },
};

export function mapDiditStatus(s: string): { status: CaseStatus; reason: Reason | null } | null {
  return STATUS[s.trim().toLowerCase()] ?? null;
}

interface DiditWebhook {
  session_id?: string;
  status?: string;
  webhook_type?: string;
  vendor_data?: string;
  timestamp?: number;
  decision?: Record<string, unknown>;
}

/*
 * KYB people. A Didit business decision lists the entity's key people under
 * `decision.key_people` (assumed shape: `{ id?, full_name?, email?, roles: string[] | role: string,
 * source?: "registry" | "document" }`; `people` / `persons` / `company_key_people` are accepted as
 * aliases). Re-check the shape and the role vocabulary against Didit's current KYB docs before the
 * first live call (17.2): only this block knows them. A person is reduced to an opaque keyed ref
 * (HMAC of the provider's person id, else the normalised name; the name itself is not kept), a
 * role and, transiently, an email to match a member.
 */
const ROLE_WORDS: [RegExp, PartyRole][] = [
  [/(ubo|beneficial|ultimate)/, "ubo"],
  [/(authori[sz]ed|represent|signator|signatory|attorney)/, "authorized_representative"],
  [/(shareholder|stockholder|owner|partner)/, "shareholder"],
  [/(director|board|chair)/, "director"],
  [/(officer|secretary|manager|ceo|cfo|president|treasurer)/, "officer"],
];

/** The party role a provider role word means, or null when it is none of ours. */
export function mapDiditRole(word: string): PartyRole | null {
  const w = word.trim().toLowerCase();
  for (const [re, role] of ROLE_WORDS) if (re.test(w)) return role;
  return null;
}

const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** Parses the people of a Didit KYB webhook body (already signature-verified). */
export function parseDiditKybPeople(secret: string, rawBody: string): KybPerson[] {
  let w: DiditWebhook;
  try {
    w = JSON.parse(rawBody) as DiditWebhook;
  } catch {
    return [];
  }
  const d = w.decision;
  if (!d || typeof d !== "object") return [];
  const list = [d.key_people, d.people, d.persons, d.company_key_people].find(Array.isArray) as
    | Record<string, unknown>[]
    | undefined;
  if (!list) return [];
  const out = new Map<string, KybPerson>();
  for (const raw of list.slice(0, 200)) {
    if (!raw || typeof raw !== "object") continue;
    const identity = str(raw.id) ?? str(raw.person_id) ?? str(raw.full_name) ?? str(raw.name);
    if (!identity) continue;
    const ref = createHmac("sha256", secret)
      .update(`kyb-person:${identity.toLowerCase().replace(/\s+/g, " ")}`)
      .digest("hex")
      .slice(0, 32);
    const words = Array.isArray(raw.roles)
      ? raw.roles.filter((x): x is string => typeof x === "string")
      : [str(raw.role)].filter((x): x is string => !!x);
    const source = str(raw.source)?.toLowerCase() === "document" ? "document" : "registry";
    const email = str(raw.email)?.toLowerCase() ?? null;
    for (const word of words) {
      const role = mapDiditRole(word);
      if (role) out.set(`${ref}:${role}`, { ref, role, source, email });
    }
  }
  return [...out.values()];
}

export function diditSignature(
  secret: string,
  w: Required<Pick<DiditWebhook, "session_id" | "status" | "webhook_type" | "timestamp">>,
): string {
  return createHmac("sha256", secret)
    .update(`${w.timestamp}:${w.session_id}:${w.status}:${w.webhook_type}`)
    .digest("hex");
}

async function createDiditSession(
  apiKey: string | undefined,
  workflowId: string | undefined,
  input: CreateIndividualSessionInput,
  fetchFn: typeof fetch,
): Promise<ProviderSession> {
  if (!apiKey) throw new ProviderSetupError("api key missing");
  if (!workflowId) throw new ProviderSetupError("workflow id missing");
  const res = await fetchFn(`${BASE}/v2/session/`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({
      workflow_id: workflowId,
      vendor_data: input.correlation,
      language: input.locale,
      ...(input.returnUrl ? { callback: input.returnUrl } : {}),
    }),
  });
  if (SETUP_STATUSES.has(res.status)) throw new ProviderSetupError(`session refused ${res.status}`);
  if (!res.ok) throw new Error(`didit session failed: ${res.status}`);
  const b = (await res.json()) as { session_id?: string; url?: string };
  if (!b.session_id || !b.url) throw new Error("didit session response incomplete");
  return { sessionId: b.session_id, launchUrl: b.url };
}

/**
 * Didit Business Verification (KYB): the same session API with the KYB workflow. Its webhooks
 * share the KYC endpoint and signature (`diditKyc().verifyWebhook`). Linked people (representative,
 * UBO …) verify through their own KYC cases, aggregated in `domain.ts` `aggregateKyb`.
 */
export function diditKyb(
  creds: () => DiditCredentials,
  fetchFn: typeof fetch = fetch,
): BusinessVerificationProvider {
  return {
    key: "didit",
    createSession: (input) => {
      const c = creds();
      return createDiditSession(c.apiKey, c.kybWorkflowId, input, fetchFn);
    },
  };
}

export function diditKyc(
  creds: () => DiditCredentials,
  fetchFn: typeof fetch = fetch,
): IndividualVerificationProvider {
  return {
    key: "didit",

    createSession(input: CreateIndividualSessionInput): Promise<ProviderSession> {
      const c = creds();
      return createDiditSession(c.apiKey, c.kycWorkflowId, input, fetchFn);
    },

    async deleteEvidence(sessionId: string): Promise<"deleted" | "not_found"> {
      const c = creds();
      if (!c.apiKey) throw new Error("didit is not configured");
      const res = await fetchFn(`${BASE}/v2/session/${encodeURIComponent(sessionId)}/delete/`, {
        method: "DELETE",
        headers: { "x-api-key": c.apiKey },
      });
      if (res.status === 404) return "not_found";
      if (!res.ok) throw new Error(`didit delete failed: ${res.status}`);
      return "deleted";
    },

    businessPeople(rawBody: string): KybPerson[] {
      const secret = creds().webhookSecret;
      return secret ? parseDiditKybPeople(secret, rawBody) : [];
    },

    verifyWebhook(headers, rawBody, now = new Date()): VerifiedProviderEvent | null {
      const secret = creds().webhookSecret;
      const sig = headers["x-signature-simple"];
      if (!secret || !sig) return null;
      let w: DiditWebhook;
      try {
        w = JSON.parse(rawBody) as DiditWebhook;
      } catch {
        return null;
      }
      const { session_id, status, webhook_type, timestamp } = w;
      if (!session_id || !status || !webhook_type || typeof timestamp !== "number") return null;
      if (Math.abs(now.getTime() / 1000 - timestamp) > REPLAY_WINDOW_S) return null;
      const expected = diditSignature(secret, { session_id, status, webhook_type, timestamp });
      if (!safeEqual(sig, expected)) return null;
      const mapped = mapDiditStatus(status);
      if (!mapped) return null;
      return {
        eventKey: `${session_id}:${status.toLowerCase()}:${timestamp}`,
        sessionId: session_id,
        correlation: w.vendor_data ?? null,
        status: mapped.status,
        reason: mapped.reason,
        occurredAt: new Date(timestamp * 1000),
      };
    },
  };
}
