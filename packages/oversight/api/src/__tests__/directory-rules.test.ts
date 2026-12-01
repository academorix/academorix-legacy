import { describe, expect, it } from "vitest";

import {
  decidePush,
  newMemberFacts,
  tally,
  type DirectoryPush,
  type MemberFacts,
} from "../core/fixture/directory-rules";

/*
 * What a provider's push may do to a member (single sign-on, just-in-time accounts, group sync,
 * SCIM): the rules are pure, so they are tested without a world. Never an administrator made,
 * never one changed, never a suspension lifted.
 */

const member = (over: Partial<MemberFacts> = {}): MemberFacts => ({
  id: "m",
  admin: false,
  suspended: false,
  ...over,
});
const CHANGES: DirectoryPush["change"][] = [
  "role",
  "reach",
  "activate",
  "deactivate",
  "department",
];

describe("a provider's push", () => {
  it("never changes an administrator, whatever it asks", () => {
    for (const change of CHANGES)
      expect(decidePush({ member: member({ admin: true }), change }), change).toEqual({
        applied: false,
        skipped: "administrator",
      });
    // Nor one an administrator also suspended: the administrator's account is still theirs.
    expect(
      decidePush({ member: member({ admin: true, suspended: true }), change: "activate" }),
    ).toEqual({ applied: false, skipped: "administrator" });
  });

  it("never lifts a suspension, and applies nothing else to a suspended member", () => {
    expect(decidePush({ member: member({ suspended: true }), change: "activate" })).toEqual({
      applied: false,
      skipped: "suspended",
    });
    for (const change of CHANGES)
      expect(decidePush({ member: member({ suspended: true }), change }).applied, change).toBe(
        false,
      );
  });

  it("applies a change to an ordinary member: a role, a reach, a leaver, a department", () => {
    expect(decidePush({ member: member(), change: "role" })).toEqual({
      applied: true,
      effect: "role",
    });
    expect(decidePush({ member: member(), change: "reach" })).toEqual({
      applied: true,
      effect: "reach",
    });
    expect(decidePush({ member: member(), change: "deactivate" })).toEqual({
      applied: true,
      effect: "suspend",
    });
    expect(decidePush({ member: member(), change: "department" })).toEqual({
      applied: true,
      effect: "none",
    });
  });

  it("makes a member who is never an administrator", () => {
    expect(newMemberFacts("new")).toEqual({ id: "new", admin: false, suspended: false });
  });

  it("counts what it skipped", () => {
    const out = tally([
      { member: member({ id: "a", admin: true }), change: "role" },
      { member: member({ id: "b", admin: true }), change: "reach" },
      { member: member({ id: "c", suspended: true }), change: "activate" },
      { member: member({ id: "d" }), change: "department" },
    ]);
    expect(out).toEqual({ applied: 1, skipped: { administrators: 2, suspended: 1 } });
  });
});
