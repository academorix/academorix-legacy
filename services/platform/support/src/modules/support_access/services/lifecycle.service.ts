// Academorix file contract:
// Purpose: Moves a grant from active to revoked or expired, ends the sessions under it, deletes their auth sessions, notifies the grantor and audits the change.
// Boundary: what lifecycle.service declares and nothing the rest of the support_access module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { error, warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { recordAudit, recordSystemAudit } from "../../support/functions/audit-publish.function";
import { notifyGrantor } from "./notify.service";
import {
  activeSessionsOf,
  endGrantRow,
  endSessionRows,
  type AnyGrant,
} from "../../support/services/store.service";

/*
 * Grant lifecycle (Property 4): status moves only active → revoked | expired; at the transition
 * every session under the grant ends (rows marked, Better Auth sessions deleted), the grantor is
 * notified and the change is audited. Ordering keeps a partial failure safe: the status flips
 * first, so even if identity's session delete fails the authHandler refuses the session on its
 * next request (it re-reads the grant within 3 s).
 */

/** Where a grant's audit events go: its academy, or the academy an account grant came from. */
export function auditTarget(g: AnyGrant): { tenantId: string; scopePath: string } | null {
  return g.tenantId && g.rootPath ? { tenantId: g.tenantId, scopePath: g.rootPath } : null;
}

export function grantTarget(g: AnyGrant) {
  return { type: "support_grant", id: g.id, label: `${g.scope} · ${g.hours} h` };
}

/** End every active session under a grant (rows + Better Auth sessions). */
export async function endSessionsOf(grantId: string, reason: string): Promise<number> {
  const sessions = await activeSessionsOf(grantId);
  const ids = sessions.map((s) => s.id as string);
  await endSessionRows(ids, reason);
  if (ids.length) {
    try {
      await identity.endImpersonation({ impersonationIds: ids });
    } catch (e) {
      // Enforced anyway: the authHandler refuses ended sessions (criterion 2.5).
      warn("support: identity sessions not deleted; refused on next request", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return ids.length;
}

/**
 * End one session whose own time ran out while its grant is still open (ACA-2638: a session started
 * from Ops lasts 30 minutes, 1 hour or 4 hours, often less than the grant). Only that session
 * closes; other sessions under the grant keep running. Rows first, then the Better Auth session.
 */
export async function endOneSession(id: string, reason: string): Promise<void> {
  await endSessionRows([id], reason);
  try {
    await identity.endImpersonation({ impersonationIds: [id] });
  } catch (e) {
    // Enforced anyway: the authHandler refuses an ended session (criterion 2.5).
    warn("support: identity session not deleted; refused on next request", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * Revoke (by a user) or expire (by the sweep) one grant. Returns false when it had already
 * ended — the call is then a no-op (idempotent revoke).
 */
export async function endGrant(
  g: AnyGrant,
  status: "revoked" | "expired",
  by: AuthData | null,
): Promise<boolean> {
  const changed = await endGrantRow(g, status, by?.userID ?? null);
  if (!changed) return false;
  await endSessionsOf(g.id, status);
  await notifyGrantor(g, status);
  const target = auditTarget(g);
  if (target) {
    const input = {
      action: status === "revoked" ? "support_grant.revoked" : "support_grant.expired",
      scopePath: target.scopePath,
      target: grantTarget(g),
      changes: [{ field: "status", before: "active", after: status, class: "public" }],
    };
    try {
      if (by) await recordAudit(by, target.tenantId, input);
      else await recordSystemAudit(target.tenantId, "Support access expiry", input);
    } catch (e) {
      error("support: grant end not audited", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return true;
}
