import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { systemAuditMessage } from "../../../../../../platform/service-kit/system-audit";
import { actorNames } from "../actions/caller-names";

/** Publish `audit.recorded` v1 for one of this service's academy writes (API keys). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** Who an account change's audit line names: the person, or the system that saw it (a sign-in). */
export type AccountAuditActor = { userId: string; name: string } | { system: string };

/**
 * ACA-2772: one account change's line in one academy's log (account-change.ts). There is no
 * AuthData (Better Auth's hooks, a sign-in that failed), so the actor is the person whose account it
 * is, or the system for what happened TO the account. The target is the account (`user`, its public
 * id); the label is the event word. Never an address, a credential id, a code, a device or a place.
 */
export async function recordAccountAudit(
  tenantId: string,
  actor: AccountAuditActor,
  input: { action: string; userId: string; event: string; dedupeKey: string },
): Promise<void> {
  const message = systemAuditMessage(tenantId, "system" in actor ? actor.system : "Academorix", {
    action: input.action,
    scopePath: "academy",
    target: { type: "user", id: input.userId, label: input.event },
    dedupeKey: input.dedupeKey,
  });
  await auditRecorded.publish(
    "system" in actor
      ? message
      : {
          ...message,
          actor: {
            userId: actor.userId,
            personId: null,
            name: actor.name,
            role: "member",
            onBehalfOf: null,
          },
        },
  );
}

/**
 * The same, with the caller's IP and user agent as salted hashes (`ipHash` / `uaHash`, the audit
 * package's columns): for the security lines that must say which client acted (ACA-2901 f4, the
 * email unlock and "This wasn't me"). The raw values never reach the audit log.
 */
export async function recordAuditWithClient(
  a: AuthData,
  tenantId: string,
  input: AuditInput,
  client: { ipHash: string | null; uaHash: string | null },
): Promise<void> {
  await auditRecorded.publish({
    ...auditMessage(a, tenantId, input, await actorNames(a)),
    ipHash: client.ipHash,
    uaHash: client.uaHash,
  });
}
