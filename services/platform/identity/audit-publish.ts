import { auditRecorded } from "../audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";

/** Publish `audit.recorded` v1 for one of this service's academy writes (API keys). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input));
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
    ...auditMessage(a, tenantId, input),
    ipHash: client.ipHash,
    uaHash: client.uaHash,
  });
}
