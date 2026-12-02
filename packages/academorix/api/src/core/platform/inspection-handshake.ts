/*
 * The inspection handshake's academy side (services/oversight/handshake, ACA-859; the presence proof:
 * ACA-1975, ACA-2486). An inspector's phone shows a short code; the academy's person on duty types it
 * in the academy's app, names themselves as the academy's representative, and may send the presence
 * proof their bound phone just made (`WorkforceApi.proveWorkforcePresence`, purpose `inspection_visit`).
 * The academy is the session's active one, never a parameter; the role must hold `inspections.confirm`
 * and the server decides that. The inspector sees the presence's yes / no and time, never a phone id.
 */

import type { Idempotent } from "../idempotency";

/** Who confirms the visit for the academy, as the inspector's record shows them. */
export type InspectionRepresentativeRole =
  | "owner"
  | "manager"
  | "coach"
  | "reception"
  | "security"
  | "other";

/** The roles in the order a picker shows them. */
export const INSPECTION_REPRESENTATIVE_ROLES: readonly InspectionRepresentativeRole[] = [
  "owner",
  "manager",
  "coach",
  "reception",
  "security",
  "other",
];

export interface InspectionRepresentative {
  role: InspectionRepresentativeRole;
  /** The name the inspector's record shows (1 to 80 characters). */
  displayName: string;
}

export type InspectionHandshakePhase = "start" | "close" | "reveal";

/** The presence that backed a confirmation: a yes / no and the server's time. */
export interface InspectionHandshakePresence {
  method: "device" | "manual";
  verified: boolean;
  at: string;
}

export interface InspectionHandshakeConfirmation {
  handshakeId: string;
  phase: InspectionHandshakePhase;
  confirmedAt: string;
  representative: InspectionRepresentative;
  /** Present when the confirmation spent a presence proof. */
  presence?: InspectionHandshakePresence;
}

export interface InspectionHandshakeApi {
  /**
   * `POST /inspections/handshake/confirm` — the academy confirms the inspector's code. With
   * `presenceProofId` (`wpp_…`) the person's presence proof is spent once the code matched an open
   * handshake. The server replays a confirmed handshake to the same person (a retry spends nothing),
   * so the idempotency key travels for the shared write path only.
   */
  confirmInspectionHandshake(
    input: Idempotent & {
      code: string;
      representative: InspectionRepresentative;
      presenceProofId?: string;
    },
  ): Promise<InspectionHandshakeConfirmation>;
}
