/**
 * Gate check-in credentials (blueprint §13.7, row 2.42): a wristband / card / QR a member
 * taps at a gate. The UID is not a secret, but only its last 4 ever reach a client.
 * Served by `services/academorix/operations/attendance/src/modules/attendance/actions/credentials.action.ts`.
 */
import type { Id, Iso } from "@academorix/domain";

import type { Idempotent } from "../idempotency";

export type AccessCredentialKind = "nfc" | "qr";
export type AccessCredentialStatus = "issued" | "active" | "lost" | "revoked" | "replaced";

export interface AccessCredential {
  id: Id<"accessCredential">;
  kind: AccessCredentialKind;
  holderKind: "athlete" | "staff";
  /** `ath_…` or `stf_…`. */
  holderId: string;
  status: AccessCredentialStatus;
  /** The last 4 characters of the UID (never the whole value). */
  uidLast4: string;
  replacedBy: Id<"accessCredential"> | null;
  createdAt: Iso;
  updatedAt: Iso;
}

export type AccessCredentialMove = "reportLost" | "revoke";

/**
 * The desk moves offered for a credential in `status` — mirrors the server's
 * issued → active → lost / revoked → replaced rules (the server re-checks every move).
 */
export function accessCredentialMoves(
  status: AccessCredentialStatus,
): readonly AccessCredentialMove[] {
  if (status === "issued" || status === "active") return ["reportLost", "revoke"];
  if (status === "lost") return ["revoke"];
  return [];
}

export interface GateCredentialsApi {
  /** The academy's credentials (optionally one holder's), newest first. */
  accessCredentials(query?: { holderId?: string }): Promise<readonly AccessCredential[]>;
  /** Taps are refused from now on; history stays. A second call is a no-op. */
  reportAccessCredentialLost(
    input: Idempotent & { credentialId: Id<"accessCredential"> },
  ): Promise<AccessCredential>;
  /** Taps are refused from now on; history stays. A second call is a no-op. */
  revokeAccessCredential(
    input: Idempotent & { credentialId: Id<"accessCredential"> },
  ): Promise<AccessCredential>;
}
