import type { AuthData } from "#lib/auth-data";
import { recordAudit } from "../../identity/functions/audit-publish.function";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";

/*
 * Locking and unlocking a session leave ids and the way only (CTO 27 Nov 2026): a security event
 * always (Ops operators usually have no academy), and an audit line in the active academy's log
 * when there is one. Never a code, a credential id or a device. Best effort: a failure to record
 * never fails the lock or the unlock it describes.
 */

const rootOf = (a: { grantedPaths: string[] }) => a.grantedPaths[0]?.split(".")[0] ?? "root";

export async function recordLockEvent(
  a: AuthData,
  action: "session.locked" | "session.unlocked",
  /** `manual` / `idle` / `ops` for a lock; the factor for an unlock. */
  way: string,
  at: number,
): Promise<void> {
  await recordSecurityEvent({
    action,
    actorId: a.userID,
    realm: a.realm ?? null,
    details: { way },
  });
  if (!a.tenantID) return;
  await recordAudit(a, a.tenantID, {
    action,
    scopePath: rootOf(a),
    target: { type: "user", id: a.userID, label: way },
    dedupeKey: `${action}:${a.userID}:${at}`,
  }).catch(() => undefined);
}
