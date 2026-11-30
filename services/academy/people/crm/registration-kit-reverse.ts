/**
 * Kit handed out at registration (ACA-1912): putting it back when the registration is cancelled.
 * The registration flow (member-standard lane) asks the inventory ledger in commerce through its
 * service client, never its tables; commerce writes one compensating `issue_reversed` movement per
 * line still handed out and never deletes the issued one. Kept in its own file so the decision
 * flow (`registrations.ts`) and the hand-out (`registration-kit.ts`) share it without importing
 * each other.
 */
import { commerce } from "~encore/clients";

import { reverseKitKey, type KitReversalPhase } from "./registration-kit-rules";

/**
 * Put back every line of kit still handed out for this registration, as the caller (tenant from
 * their session). Safe to repeat: a line is reversed at most once, and nothing left to put back
 * writes nothing. Answers how many lines went back.
 */
export async function putRegistrationKitBack(
  registrationId: string,
  clientKey: string,
  phase: KitReversalPhase,
): Promise<number> {
  const { reversed } = await commerce.reverseRegistrationKit({
    key: reverseKitKey(registrationId, phase, clientKey),
    registrationId,
  });
  return reversed;
}
