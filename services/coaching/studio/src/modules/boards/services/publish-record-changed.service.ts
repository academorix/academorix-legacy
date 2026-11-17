// Academorix file contract:
// Purpose: Publishes studio-record-changed after a committed write, best effort, so other participants are offered a reload.
// Boundary: what publish-record-changed.service declares and nothing the rest of the boards module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { AuthData } from "../../../../../../lib/auth-data";
import { recordChanged, type RecordChangedV1 } from "../events/record-changed.event";

/**
 * Publish `studio.record-changed` after a committed write. Best effort: the write already
 * happened and every later write is still version-guarded, so a lost publish only delays other
 * Participants' "Reload" prompt (spec 047 design, partial-failure ordering).
 */
export async function publishRecordChanged(
  a: AuthData & { tenantID: string },
  recordType: RecordChangedV1["recordType"],
  recordId: string,
  recordVersion: number,
): Promise<void> {
  try {
    await recordChanged.publish({
      version: 1,
      dedupeKey: `${recordType}:${recordId}:${recordVersion}`,
      tenantId: a.tenantID,
      recordType,
      recordId,
      recordVersion,
      byUserId: a.userID,
      byName: a.displayName,
      occurredAt: new Date().toISOString(),
    });
  } catch {
    // see above
  }
}
