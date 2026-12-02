import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { auditMessage, type AuditInput } from "#lib/audit";
import type { AuthData } from "#lib/auth-data";
import { settingsChanged, type SettingsChangedV1 } from "../../../infra/topics";
import { actorNames } from "../services/caller-name";

/** Publish `audit.recorded` v1 for one of this service's writes. */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** Publish `settings-changed` v1 (after the write committed). */
export async function publishChanged(e: SettingsChangedV1): Promise<void> {
  await settingsChanged.publish(e);
}
