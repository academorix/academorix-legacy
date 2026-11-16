/*
 * What a provider's push may and may not do to a member (single sign-on, a just-in-time account, a
 * group sync and SCIM alike). Pure, no state: the sync of the fixture runs it, and so will the
 * identity service. The owner's rules (16 Nov 2026, ADR 0057):
 *
 *  - single sign-on and SCIM **never make an administrator** (a new member is never one, and no
 *    group gives administration) and **never change one** (role, reach, suspension: an
 *    administrator's decisions are another administrator's);
 *  - a sync **never lifts a suspension** (a provider that says "active" again changes nothing for
 *    a member an administrator suspended).
 */

/** What the rules need to know of a member. */
export interface MemberFacts {
  id: string;
  admin: boolean;
  suspended: boolean;
}

/** One change the provider asks for. */
export type DirectoryPush =
  | { member: MemberFacts; change: "role" }
  | { member: MemberFacts; change: "reach" }
  | { member: MemberFacts; change: "activate" }
  | { member: MemberFacts; change: "deactivate" }
  | { member: MemberFacts; change: "department" };

export type PushOutcome =
  | { applied: true; effect: "none" | "role" | "reach" | "suspend" }
  | { applied: false; skipped: "administrator" | "suspended" };

/** Whether the provider's push is applied, and what it does. */
export function decidePush(push: DirectoryPush): PushOutcome {
  // An administrator's account is never changed by a provider, whatever it asks.
  if (push.member.admin) return { applied: false, skipped: "administrator" };
  // A suspension is an administrator's: a push never lifts it, and nothing else is applied to it.
  if (push.member.suspended) return { applied: false, skipped: "suspended" };
  switch (push.change) {
    case "role":
      return { applied: true, effect: "role" };
    case "reach":
      return { applied: true, effect: "reach" };
    case "deactivate":
      return { applied: true, effect: "suspend" };
    case "activate":
    case "department":
      return { applied: true, effect: "none" };
  }
}

/** The facts of a member made by a provider (a just-in-time account or a SCIM joiner): never an administrator. */
export const newMemberFacts = (id: string): MemberFacts => ({ id, admin: false, suspended: false });

/** What a batch of pushes did, in counts. */
export interface PushTally {
  applied: number;
  skipped: { administrators: number; suspended: number };
}

export function tally(pushes: readonly DirectoryPush[]): PushTally {
  const out: PushTally = { applied: 0, skipped: { administrators: 0, suspended: 0 } };
  for (const push of pushes) {
    const r = decidePush(push);
    if (r.applied) out.applied += 1;
    else if (r.skipped === "administrator") out.skipped.administrators += 1;
    else out.skipped.suspended += 1;
  }
  return out;
}
