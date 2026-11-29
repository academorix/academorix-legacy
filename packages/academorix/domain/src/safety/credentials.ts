/**
 * Verified coaches: background check, coaching licence and first aid, each with
 * an expiry. An expired required credential blocks assignment to a team or
 * session; all valid ⇒ the "Verified coach" badge.
 */
import type { Id, IsoDate } from "../core/ids";

export type CredentialKind = "background_check" | "licence" | "first_aid" | "safeguarding_training";

export const CREDENTIAL_LABELS: Record<CredentialKind, string> = {
  background_check: "Background check",
  licence: "Coaching licence",
  first_aid: "First aid",
  safeguarding_training: "Safeguarding training",
};

/** Required for anyone working with children. */
export const REQUIRED_CREDENTIALS: readonly CredentialKind[] = [
  "background_check",
  "licence",
  "first_aid",
];

/** Days before expiry that a credential shows as expiring. */
export const CREDENTIAL_EXPIRING_DAYS = 30;

export interface StaffCredential {
  id: string; // crd_…
  staffId: Id<"staff">;
  kind: CredentialKind;
  issuer: string;
  /** Masked reference (last 4) — the full certificate number stays in the document store. */
  referenceLast4: string | null;
  issuedOn: IsoDate;
  expiresOn: IsoDate;
  verifiedBy: Id<"user"> | null;
}

export type CredentialStatus = "valid" | "expiring" | "expired" | "missing" | "unverified";

export function credentialStatus(c: StaffCredential | undefined, today: IsoDate): CredentialStatus {
  if (!c) return "missing";
  if (c.expiresOn < today) return "expired";
  if (!c.verifiedBy) return "unverified";
  const days = (Date.parse(c.expiresOn) - Date.parse(today)) / 86_400_000;
  return days <= CREDENTIAL_EXPIRING_DAYS ? "expiring" : "valid";
}

/** The latest credential of each kind for one staff member. */
export function latestCredentials(
  creds: readonly StaffCredential[],
  staffId: string,
): Map<CredentialKind, StaffCredential> {
  const out = new Map<CredentialKind, StaffCredential>();
  for (const c of creds) {
    if (c.staffId !== staffId) continue;
    const cur = out.get(c.kind);
    if (!cur || c.expiresOn > cur.expiresOn) out.set(c.kind, c);
  }
  return out;
}

export interface AssignmentCheck {
  ok: boolean;
  verified: boolean;
  blocking: { kind: CredentialKind; status: CredentialStatus }[];
  expiring: { kind: CredentialKind; expiresOn: IsoDate }[];
}

/** May this staff member be assigned to work with children today? */
export function checkStaffAssignment(
  creds: readonly StaffCredential[],
  staffId: string,
  today: IsoDate,
  required: readonly CredentialKind[] = REQUIRED_CREDENTIALS,
): AssignmentCheck {
  const latest = latestCredentials(creds, staffId);
  const blocking: AssignmentCheck["blocking"] = [];
  const expiring: AssignmentCheck["expiring"] = [];
  for (const kind of required) {
    const c = latest.get(kind);
    const status = credentialStatus(c, today);
    if (status === "expired" || status === "missing" || status === "unverified")
      blocking.push({ kind, status });
    else if (status === "expiring") expiring.push({ kind, expiresOn: c!.expiresOn });
  }
  return { ok: blocking.length === 0, verified: blocking.length === 0, blocking, expiring };
}

export function assignmentBlockedMessage(name: string, check: AssignmentCheck): string | null {
  if (check.ok) return null;
  const parts = check.blocking.map((b) => `${CREDENTIAL_LABELS[b.kind].toLowerCase()} ${b.status}`);
  return `${name} can't be assigned: ${parts.join(", ")}`;
}
