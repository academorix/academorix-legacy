import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { careWorld, type CareWorld } from "../../../../../../care/safety/src/__tests__/test-world";

/*
 * Thread admission: a Member is readable, a non-member (including DSL oversight) is not.
 * Cross-tenant threads are unreadable (no existence leak).
 */

let A: CareWorld;
let B: CareWorld;
let threadA = "";

beforeAll(async () => {
  A = await careWorld("accessa");
  B = await careWorld("accessb");
  const t = await messaging.startThread(
    { idempotencyKey: idem(), subject: "A's thread", userIds: [A.guardian.userID], body: "Hello" },
    { authData: A.headCoach },
  );
  threadA = t.id;
});

describe("thread access", () => {
  it("member is readable", async () => {
    const r = await messaging.threadAccess({ threadId: threadA }, { authData: A.guardian });
    expect(r.readable).toBe(true);
  });

  it("another member of another thread is not readable", async () => {
    const other = await messaging.startThread(
      { idempotencyKey: idem(), subject: "Other", userIds: [B.guardian.userID], body: "Hi" },
      { authData: B.headCoach },
    );
    const r = await messaging.threadAccess({ threadId: other.id }, { authData: A.guardian });
    expect(r.readable).toBe(false);
  });

  it("other tenant is not readable", async () => {
    const r = await messaging.threadAccess({ threadId: threadA }, { authData: B.guardian });
    expect(r.readable).toBe(false);
  });

  it("DSL oversight reader is not readable", async () => {
    const r = await messaging.threadAccess({ threadId: threadA }, { authData: A.dsl });
    expect(r.readable).toBe(false);
  });

  it("garbage id is not readable (no existence leak)", async () => {
    const r = await messaging.threadAccess({ threadId: "garbage" }, { authData: A.guardian });
    expect(r.readable).toBe(false);
  });
});
