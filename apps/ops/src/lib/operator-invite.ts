/*
 * Inviting an operator by work email (Operators → Add operator; support `inviteOperator`,
 * `POST /support/operator/roster/invite`). The server decides and checks again: roster
 * `roster`, a fresh second factor, a reason, an address and a name. This only says which field
 * still needs something before the request is sent, with the server's own limits.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface OperatorInviteDraft {
  email: string;
  name: string;
  capabilities: readonly string[];
  reason: string;
}

export type OperatorInviteField = "email" | "name" | "capabilities" | "reason";

/** The fields that are not ready yet, in form order (empty = send it). */
export function operatorInviteProblems(d: OperatorInviteDraft): OperatorInviteField[] {
  const out: OperatorInviteField[] = [];
  const email = d.email.trim();
  if (!EMAIL.test(email) || email.length > 254) out.push("email");
  const name = d.name.trim();
  if (!name || name.length > 120) out.push("name");
  if (d.capabilities.length === 0) out.push("capabilities");
  const reason = d.reason.trim();
  if (reason.length < 10 || reason.length > 500) out.push("reason");
  return out;
}

/** The request body (trimmed; the address in lower case, as the server keeps it). */
export function operatorInviteInput(d: OperatorInviteDraft): {
  email: string;
  name: string;
  capabilities: string[];
  reason: string;
} {
  return {
    email: d.email.trim().toLowerCase(),
    name: d.name.trim().replace(/\s+/g, " "),
    capabilities: [...d.capabilities],
    reason: d.reason.trim(),
  };
}
