import { createHmac } from "node:crypto";

import { safeEqual } from "@academorix/backend-kit/token-crypto";

import type {
  BusinessVerificationProvider,
  CaseStatus,
  CreateIndividualSessionInput,
  IndividualVerificationProvider,
  ProviderSession,
  Reason,
  VerifiedProviderEvent,
} from "../domain";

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
