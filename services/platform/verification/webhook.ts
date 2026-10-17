import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { IncomingMessage } from "node:http";

import { isAuditAction } from "@academorix/audit";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { recordSystemAudit } from "./audit-publish";
import {
  canTransition,
  isTerminal,
  type CaseStatus,
  type IndividualVerificationProvider,
} from "./domain";
import {
  VerificationAttemptRow,
  VerificationCaseRow,
  VerificationEvidenceRow,
  WebhookEventRow,
} from "./entities";
import { caseDecided } from "./events";
import { getOrm } from "./orm";
import { kycProvider } from "./providers/registry";

/*
 * Provider webhook (backlog 17.4):
 *
 *   POST /verification/webhooks/didit   PUBLIC (Didit → us)
 *
 * Authenticated by the provider's signature over the raw body inside a replay window: an
 * unsigned, mis-signed or stale request answers 401 and changes nothing. A signed event is
 * processed once (ledger keyed by the provider's event) and idempotently (forward-only status).
 * The tenant comes from our own correlation id and is checked against the attempt's session id;
 * the ledger is global, everything else runs inside `withTenant`.
 *
 * Retention of provider-held evidence: a terminal result records an evidence *reference* with a
 * deletion deadline; `retention.ts` deletes it at the provider when the deadline passes. A terminal
 * result is also published as `verification.case-decided` v1 for the product services.
 */

interface WebhookResult {
  status: number;
  contentType: string;
  body: string;
}

const json = (status: number, body: unknown): WebhookResult => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = typeof c === "string" ? Buffer.from(c) : (c as Buffer);
    size += b.length;
    if (size > 200_000) throw new Error("payload too large");
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const lowerHeaders = (req: IncomingMessage): Record<string, string> =>
  Object.fromEntries(
    Object.entries(req.headers).map(([k, v]) => [
      k.toLowerCase(),
      Array.isArray(v) ? v[0]! : (v ?? ""),
    ]),
  );

/** Default retention of provider-held evidence; the real value is an open decision (17.1 / 17.2). */
export const EVIDENCE_RETENTION_DAYS = 30;

export async function handleVerificationWebhook(
  provider: IndividualVerificationProvider,
  headers: Record<string, string>,
  rawBody: string,
  now = new Date(),
): Promise<WebhookResult> {
  const ev = provider.verifyWebhook(headers, rawBody, now);
  if (!ev) return json(401, { error: "unauthorized" });

  const orm = await getOrm();
  const seen = await withGlobal(orm, (em) =>
    em.count(WebhookEventRow, { provider: provider.key, eventKey: ev.eventKey }),
  );
  if (seen > 0) return json(200, { ok: true, duplicate: true });

  const [tenantId, caseId] = (ev.correlation ?? "").split(":");
  try {
    fromPublicId("tenant", tenantId ?? "");
    fromPublicId("verificationCase", caseId ?? "");
  } catch {
    return json(200, { ok: true, ignored: true });
  }

  const changed = await withTenant(orm, { tenantID: tenantId! }, async (em) => {
    const attempt = await em.findOne(VerificationAttemptRow, {
      providerSessionId: ev.sessionId,
      provider: provider.key,
    });
    // The session must belong to the case the correlation names: a forged pairing changes nothing.
    if (!attempt || (attempt.caseId as string) !== caseId) return null;
    const c = await em.findOne(VerificationCaseRow, { id: caseId as never });
    if (!c) return null;
    const from = c.status as CaseStatus;
    if (isTerminal(ev.status)) {
      attempt.result = ev.status;
      attempt.reason = ev.reason;
      attempt.completedAt = ev.occurredAt;
    }
    let moved = false;
    if (canTransition(from, ev.status)) {
      c.status = ev.status;
      c.reason = ev.reason;
      c.updatedAt = now;
      if (ev.status === "verified") c.verifiedAt = ev.occurredAt;
      moved = true;
      if (isTerminal(ev.status))
        em.create(VerificationEvidenceRow, {
          id: newPublicId("verificationEvidence") as never,
          tenantId: tenantId as never,
          caseId: c.id as never,
          provider: provider.key,
          providerRef: ev.sessionId,
          evidenceType: "id_document",
          collectedAt: ev.occurredAt,
          deleteAfter: new Date(now.getTime() + EVIDENCE_RETENTION_DAYS * 86_400_000),
          deletedAt: null,
        });
    }
    await em.flush();
    return moved
      ? {
          from,
          rootPath: c.rootPath,
          subjectUserId: (c.subjectUserId as string | null) ?? null,
          purpose: c.purpose,
        }
      : null;
  });

  // Every reachable status is in the audit catalogue (domain.test.ts); an unknown action would
  // make the audit subscriber retry forever, so it is skipped rather than published.
  const action = `verification_case.${ev.status}`;
  if (changed && isAuditAction(action))
    await recordSystemAudit(tenantId!, "Verification provider", {
      action,
      scopePath: changed.rootPath,
      target: { type: "verification_case", id: caseId! },
      changes: [
        { field: "status", before: changed.from, after: ev.status, class: "public" },
        ...(ev.reason ? [{ field: "reason", after: ev.reason, class: "public" }] : []),
      ],
      dedupeKey: `verification:${provider.key}:${ev.eventKey}`,
    });

  if (changed && isTerminal(ev.status))
    await caseDecided.publish({
      version: 1,
      tenantId: tenantId!,
      caseId: caseId!,
      subjectUserId: changed.subjectUserId,
      purpose: changed.purpose,
      status: ev.status,
      reason: ev.reason,
      occurredAt: ev.occurredAt.toISOString(),
    });

  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO verification_webhook_events (provider, event_key, received_at)
       VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      [provider.key, ev.eventKey, now.toISOString()],
    ),
  );
  return json(200, { ok: true });
}

/** `POST /verification/webhooks/didit` — PUBLIC (Didit → us): signature-verified; 401 otherwise. */
export const diditWebhook = api.raw(
  { expose: true, auth: false, method: "POST", path: "/verification/webhooks/didit" },
  async (req, resp) => {
    let result: WebhookResult;
    try {
      result = await handleVerificationWebhook(
        kycProvider(),
        lowerHeaders(req),
        await readBody(req),
      );
    } catch (e) {
      error("verification webhook failed", { error: e instanceof Error ? e.message : "unknown" });
      result = json(500, { error: "temporarily unavailable" });
    }
    resp.statusCode = result.status;
    resp.setHeader("content-type", result.contentType);
    resp.end(result.body);
  },
);
