import { beforeAll, describe, expect, it } from "vitest";
import { messaging } from "~encore/clients";

import { idem } from "../../lib/testing";
import { careWorld, type CareWorld } from "../../care/safety/test-world";

/*
 * Spec 057 V.30, the account export's messaging part: the member's threads and the bodies THEY
 * sent (with revisions), never another member's message.
 */

let w: CareWorld;
let threadId: string;

beforeAll(async () => {
  w = await careWorld("msgx");
  const t = await messaging.startThread(
    {
      idempotencyKey: idem(),
      subject: "Export check",
      userIds: [w.headCoach.userID],
      body: "First draft from the parent",
    },
    { authData: w.guardian },
  );
  threadId = t.id;
  await messaging.editMessage(
    { idempotencyKey: idem(), messageId: t.messages[0]!.id, body: "Edited by the parent" },
    { authData: w.guardian },
  );
  await messaging.sendMessage(
    { idempotencyKey: idem(), threadId, body: "Coach reply, not the parent's data" },
    { authData: w.headCoach },
  );
});

describe("messaging account export", () => {
  it("holds the member's threads and own messages with revisions only", async () => {
    const out = await messaging.accountExportInternal({
      tenantId: w.tenantId,
      userId: w.guardian.userID,
      exportId: idem(),
    });
    expect(out.threads.map((t) => t.id)).toContain(threadId);
    const mine = out.messages.filter((m) => m.threadId === threadId);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.revisions.map((r) => r.body)).toContain("Edited by the parent");
    expect(JSON.stringify(out)).not.toMatch(/Coach reply/);
    expect(out.truncated).toBe(false);
  });

  it("another family's export holds none of it", async () => {
    const out = await messaging.accountExportInternal({
      tenantId: w.tenantId,
      userId: w.otherGuardian.userID,
      exportId: idem(),
    });
    expect(out.threads.map((t) => t.id)).not.toContain(threadId);
    expect(JSON.stringify(out)).not.toMatch(/First draft|Edited by the parent/);
  });
});
