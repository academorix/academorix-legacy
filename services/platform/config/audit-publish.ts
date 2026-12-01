import { auditRecorded } from "../audit/events";
import { auditMessage, type AuditInput } from "../../lib/audit";
import type { AuthData } from "../../lib/auth-data";
import { flagOverrideChanged, type FlagOverrideChangedV1 } from "./events";
import { actorNames } from "./caller-name";

/** Publish `audit.recorded` v1 into one academy's audit log (tenant-layer override changes). */
export async function recordAudit(a: AuthData, tenantId: string, input: AuditInput): Promise<void> {
  await auditRecorded.publish(auditMessage(a, tenantId, input, await actorNames(a)));
}

/** Publish `config.flag-override-changed` v1. */
export async function publishOverrideChanged(msg: FlagOverrideChangedV1): Promise<void> {
  await flagOverrideChanged.publish(msg);
}
