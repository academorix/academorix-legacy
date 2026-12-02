import type { AuthData } from "#lib/auth-data";
import { recordChanged, type RecordChangedV1 } from "../../../infra/topics";
import { callerName } from "../../studio/actions/caller-name";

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
      byName: await callerName(a),
      occurredAt: new Date().toISOString(),
    });
  } catch {
    // see above
  }
}
